import { parsePortableTrip } from '../../../src/nest/trips/portable-trip';
import { exportArchive, openTrip, type Archive, type Target } from '../../../src/nest/trips/trip-archive';
import { mapTicket, mapTransit, planTransfer } from '../../../src/nest/trips/trip-transfer-plan';
import { transferRights } from '../../../src/nest/trips/trip-transfer-rights';

import { describe, expect, it, vi } from 'vitest';

function source(rows: Archive['rows']): Archive {
  return {
    header: {
      id: 21,
      title: 'Source',
      start_date: null,
      end_date: null,
      currency: null,
      reminder_days: null,
      description: null,
    },
    sections: ['plan', 'money', 'notes', 'files'],
    rows,
    contents: {},
    people: [],
  };
}

function destination(rows: Target['rows'] = {}): Target {
  return {
    header: { ...source({}).header, id: 22, title: 'Destination', start_date: '2026-12-31' },
    owner: 7,
    members: [7, 8],
    links: [],
    rows,
  };
}

describe('planning an append without touching existing itinerary items', () => {
  it('appends in itinerary order after the last stop, using the destination day and dates', () => {
    const data = source({
      days: [
        { id: 1, day_number: 1 },
        { id: 2, day_number: 2, date: '2026-04-01' },
      ],
      places: [
        { id: 10, name: 'Port' },
        { id: 11, name: 'Station' },
      ],
      day_assignments: [
        { id: 50, day_id: 1, place_id: 11, order_index: 9 },
        { id: 51, day_id: 1, place_id: 10, order_index: 2 },
      ],
    });
    const target = destination({
      days: [{ id: 3, day_number: 1 }],
      places: [{ id: 4, name: ' Port ' }],
      day_assignments: [{ id: 5, day_id: 3, place_id: 4, order_index: 12, assignment_time: '06:00' }],
    });
    const before = structuredClone(target);
    const plan = planTransfer(data, target, 'append');
    expect(plan.removes).toBe(0);
    expect(plan.inserts.filter((r) => r.table === 'days').map((r) => r.data)).toEqual([
      { trip_id: 22, day_number: 2, date: '2027-01-01' },
    ]);
    expect(plan.inserts.filter((r) => r.table === 'day_assignments')).toMatchObject([
      { sourceId: 51, data: { day_id: 3, place_id: 4, order_index: 13 } },
      { sourceId: 50, data: { day_id: 3, order_index: 14 } },
    ]);
    expect(target).toEqual(before);
  });

  it('does not copy a date into an undated trip and starts an empty day at zero', () => {
    const data = source({
      days: [
        { id: 1, day_number: 1 },
        { id: 2, day_number: 2, date: '2026-04-01' },
      ],
      places: [{ id: 10, name: 'Port' }],
      day_assignments: [{ id: 50, day_id: 1, place_id: 10, order_index: 9 }],
    });
    const target = destination({ days: [{ id: 3, day_number: 1 }] });
    target.header.start_date = null;
    const { inserts } = planTransfer(data, target, 'append');
    expect(inserts.find((r) => r.table === 'days')?.data.date).toBeNull();
    expect(inserts.find((r) => r.table === 'day_assignments')?.data).toMatchObject({ day_id: 3, order_index: 0 });
  });

  it('skips missing relationships, keeping the file and standalone notes under the recipient', () => {
    const data = source({
      collab_notes: [{ id: 1, title: 'Train', content: 'Take exit A', user_id: 2 }],
      trip_files: [{ id: 2, original_name: 'ticket.txt', file_size: 1 }],
      file_links: [{ file_id: 2, reservation_id: 4 }],
      roadtrip_day_tracks: [{ day_id: 3, place_id: 5 }],
      roadtrip_day_boundaries: [{ day_number: 1, from_assignment_id: 6 }],
    });
    const plan = planTransfer(data, destination(), 'append');
    expect(plan.skips).toBe(3);
    expect(plan.inserts).toMatchObject([
      { table: 'collab_notes', data: { user_id: 7, trip_id: 22 } },
      { table: 'trip_files', data: { uploaded_by: 7, trip_id: 22 } },
    ]);
    expect(plan.files).toEqual(new Set([2]));
  });
});

describe('settlements and receipt participants', () => {
  it('reuses both a present member and a previously imported guest, including when matching a settlement', () => {
    const entry = { amount: 150, currency: 'JPY', settled_at: '2026-08-10', note: 'Bus' };
    const data = source({
      budget_settlements: [
        { ...entry, id: 1, from_user_id: 8, to_user_id: 2 },
        { ...entry, id: 2, from_user_id: 2, to_user_id: 8 },
      ],
    });
    const target = destination({ budget_settlements: [{ ...entry, id: 5, from_user_id: 8, to_user_id: 9 }] });
    target.members.push(9);
    target.links.push({ source_key: '21/payer/2', target_id: 9 });
    const plan = planTransfer(data, target, 'append');
    expect(plan.guests).toEqual([]);
    expect(plan.skips).toBe(1);
    expect(plan.inserts).toMatchObject([{ table: 'budget_settlements', data: { from_user_id: 9, to_user_id: 8 } }]);
  });

  it('refuses to assign an expense to a missing participant with a stale link', () => {
    const data = source({ budget_items: [{ id: 1, name: 'Bus', paid_by_user_id: 2 }] });
    const target = destination();
    target.links.push({ source_key: '21/payer/2', target_id: 9 });
    expect(() => planTransfer(data, target, 'append')).toThrow('A payment participant is unavailable');
  });

  it('only remaps split items and leaves receipts without line items intact', () => {
    const remap = vi.fn(() => 8);
    expect(mapTicket('{"total":30}', remap)).toBe('{"total":30}');
    expect(mapTicket('{"items":[{"name":"Bus"},{"parts":[4]}]}', remap)).toBe(
      '{"items":[{"name":"Bus"},{"parts":[8]}]}',
    );
    expect(remap).toHaveBeenCalledExactlyOnceWith(4);
  });

  it('rejects invalid receipt data instead of assigning it to the recipient', () => {
    const remap = vi.fn(() => 7);
    expect(() => mapTicket('{', remap)).toThrow('Invalid receipt');
    expect(() => mapTicket('{"items":[{"parts":["7"]}]}', remap)).toThrow('Invalid receipt participant');
    expect(remap).not.toHaveBeenCalled();
  });
});

describe('validation of portable files before planning changes', () => {
  const notes = {
    ...source({
      collab_notes: [],
      collab_links: [{ id: 1, title: 'Station', url: 'https://example.test', pinned: 0 }],
    }),
    origin: 'a'.repeat(64),
    sections: ['notes'],
  };
  it('requires the complete selected projection and rejects undeclared or repeated rows', () => {
    expect(parsePortableTrip(notes)).toEqual(notes);
    expect(() => parsePortableTrip({ ...notes, sections: ['notes', 'notes'] })).toThrow('Duplicate section');
    expect(() => parsePortableTrip({ ...notes, rows: { collab_notes: [] } })).toThrow('Inconsistent selection');
    expect(() => parsePortableTrip({ ...notes, rows: { ...notes.rows, days: [] } })).toThrow('Inconsistent selection');
    expect(() => parsePortableTrip({ ...notes, rows: { ...notes.rows, users: [] } })).toThrow();
    const link = notes.rows.collab_links?.[0];
    const withLinks = (links: unknown[]) =>
      parsePortableTrip({ ...notes, rows: { ...notes.rows, collab_links: links } });
    expect(() => withLinks([link, link])).toThrow('Duplicate item');
    expect(() => withLinks([{ ...link, trip_id: 8 }])).toThrow();
    expect(() => withLinks([{ ...link, url: 'file:///tmp/sample' }])).toThrow();
    expect(() => parsePortableTrip({ ...notes, contents: { '1': 'eA==' } })).toThrow('Unexpected attachment');
  });
  it('rejects a private item in a shared-only package and refuses missing attachment bytes', () => {
    const item = {
      id: 1,
      name: 'Bag',
      checked: 0,
      category: null,
      sort_order: 0,
      weight_grams: null,
      bag_id: null,
      quantity: 1,
      is_private: 1,
      packed_quantity: 0,
    };
    const packing = { ...notes, sections: ['packing'], rows: { packing_bags: [], packing_items: [item] } };
    expect(() => parsePortableTrip(packing)).toThrow('Unselected packing list');
    expect(parsePortableTrip({ ...packing, sections: ['private'] }).rows.packing_items).toEqual([item]);
    const file = {
      id: 1,
      original_name: 'pass.txt',
      file_size: 1,
      place_id: null,
      reservation_id: null,
      mime_type: null,
      description: null,
      note_id: null,
      starred: 0,
    };
    const files = { ...notes, sections: ['files'], rows: { trip_files: [file], file_links: [] } };
    expect(() => parsePortableTrip(files)).toThrow('Missing attachment');
    expect(() =>
      parsePortableTrip({
        ...files,
        rows: { ...files.rows, trip_files: [{ ...file, original_name: '../ticket.txt' }] },
      }),
    ).toThrow();
  });
  it('does not offer a download for a source with an incomplete projection', async () => {
    await expect(exportArchive(source({}), 1, true)).rejects.toThrow('Trip data cannot be exported');
  });
  it('rejects a malformed code without falling back to the local installation key', async () => {
    await expect(openTrip('TREK-TRIP-2.' + 'a'.repeat(60), 'short')).rejects.toThrow('Invalid trip archive');
    await expect(openTrip('TREK-TRIP-1.' + 'a'.repeat(60), 'a'.repeat(43))).rejects.toThrow('Invalid trip archive');
  });
});

describe('manual transit assignment references', () => {
  it.each(['append', 'replace'] as const)('maps both ends during %s and preserves times and notes', (mode) => {
    const metadata = JSON.stringify({
      extra: 'keep',
      manual_transit: { version: 1, from_assignment_id: 50, to_assignment_id: 51, duration_minutes: 40 },
    });
    const data = source({
      days: [{ id: 1, day_number: 1 }],
      places: [
        { id: 10, name: 'A' },
        { id: 11, name: 'B' },
      ],
      day_assignments: [
        { id: 50, day_id: 1, place_id: 10, order_index: 0 },
        { id: 51, day_id: 1, place_id: 11, order_index: 1 },
      ],
      reservations: [{ id: 5, day_id: 1, title: 'Transit', metadata, notes: 'platform', reservation_time: '09:00' }],
    });
    const plan = planTransfer(data, destination(), mode);
    const stops = plan.inserts.filter((i) => i.table === 'day_assignments');
    const row = plan.inserts.find((i) => i.table === 'reservations')?.data;
    if (!row) throw new Error('Missing remapped reservation');
    expect(row).toMatchObject({ notes: 'platform', reservation_time: '09:00' });
    const result = mapTransit(row.metadata, (id) => stops.findIndex((v) => v.temp === id) + 300);
    expect(JSON.parse(String(result))).toEqual({
      extra: 'keep',
      manual_transit: { version: 1, from_assignment_id: 300, to_assignment_id: 301, duration_minutes: 40 },
    });
    expect(data.rows.reservations?.[0].metadata).toBe(metadata);
  });
  it('leaves unanchored records intact and marks dangling references ambiguous', () => {
    const plain = '{"manual_transit":{"version":1,"duration_minutes":14}}';
    expect(mapTransit(plain, () => undefined)).toBe(plain);
    expect(
      JSON.parse(String(mapTransit('{"manual_transit":{"version":1,"from_assignment_id":2}}', () => undefined))),
    ).toEqual({ manual_transit: { version: 1, ambiguous: true } });
  });
});

describe('transfer permission checks', () => {
  it.each([
    ['plan', 'day_edit'],
    ['plan', 'place_edit'],
    ['plan', 'reservation_edit'],
    ['pictures', 'place_edit'],
    ['files', 'file_upload'],
    ['files', 'file_delete'],
    ['money', 'budget_edit'],
    ['notes', 'collab_edit'],
    ['todos', 'packing_edit'],
    ['packing', 'packing_edit'],
    ['private', 'packing_edit'],
  ] as const)('requires %s to respect %s before replacement', async (section, denied) => {
    const data = source({});
    data.sections = [section];
    if (section === 'pictures') data.pictures = [{ id: 7, url: 'https://example.test/photo.png' }];
    await expect(transferRights(data, 'replace', (key) => Promise.resolve(key !== denied))).rejects.toMatchObject({
      status: 403,
    });
  });

  it('requires reservation rights when appending bookings and checks the cover independently of places', async () => {
    const data = source({ reservations: [{ id: 1 }] });
    data.sections = ['plan'];
    await expect(
      transferRights(data, 'append', (key) => Promise.resolve(key !== 'reservation_edit')),
    ).rejects.toMatchObject({ status: 403 });
    data.sections = ['pictures'];
    data.pictures = [{ id: 0, url: 'https://example.test/cover.png' }];
    expect(await transferRights(data, 'append', (key) => Promise.resolve(key === 'trip_cover_upload'))).toMatchObject({
      keepCover: false,
    });
  });
});
