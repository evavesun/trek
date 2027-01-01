import { type Archive, type Target } from '../../../src/nest/trips/trip-archive';
import { mapTicket, planTransfer } from '../../../src/nest/trips/trip-transfer-plan';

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
