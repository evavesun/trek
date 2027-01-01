import { beforeEach, expect, it, vi } from 'vitest';
import { persistPlan, storedLeg } from './planPersistence';
const api = vi.hoisted(() => ({
  days: vi.fn(),
  records: vi.fn(),
  create: vi.fn(),
  update: vi.fn(),
  detail: vi.fn(),
  note: vi.fn(),
  noteUpdate: vi.fn(),
}));
vi.mock('../api/client', () => ({
  daysApi: { list: api.days },
  dayNotesApi: { create: api.note, update: api.noteUpdate },
  toursApi: { detail: api.detail },
  reservationsApi: { list: api.records, create: api.create, update: api.update },
}));
vi.mock('../store/authStore', () => ({ useAuthStore: { getState: () => ({ user: { id: 7 } }) } }));
const key = 'trek-legs-v1:7:8:9';
const leg = {
  id: 1,
  next: 2,
  name: 'Alpha',
  destination: 'Beta',
  configured: true,
  mode: '巴士',
  arrival: '14:00',
  departure: '15:30',
  minutes: '70',
  stay: '90',
  note: 'platform',
  links: [
    { name: 'a', url: 'https://example.org/a' },
    { name: 'b', url: 'https://example.org/b' },
  ],
  url: '',
};
const assignments = [1, 2].map((i) => ({
  id: i,
  place_id: i,
  order_index: i,
  place: { name: i === 1 ? 'Alpha' : 'Beta', lat: i, lng: 2 },
}));
const day = { id: 9, date: '2027-01-01', assignments, notes_items: [] as { id: number; text: string }[] };
beforeEach(() => {
  localStorage.clear();
  vi.resetAllMocks();
  day.notes_items = [];
  api.days.mockResolvedValue({ days: [day] });
  api.records.mockResolvedValue({ reservations: [] });
});
it('ignores other users and trips', async () => {
  localStorage.setItem('trek-legs-v1:9:8:9', 'bad');
  localStorage.setItem('trek-legs-v1:7:80:9', 'bad');
  await persistPlan(8);
  expect(api.days).not.toHaveBeenCalled();
});
it('checks the database after save, remaps ids and keeps multiple links', async () => {
  localStorage.setItem(key, JSON.stringify([leg]));
  api.create.mockImplementation((_id, payload) =>
    api.records.mockResolvedValue({ reservations: [{ ...payload, id: 12 }] })
  );
  await persistPlan(8, { day: 9, id: 1 });
  const saved = api.create.mock.calls[0][1];
  expect(saved.reservation_end_time).toBe('2027-01-01T16:40');
  expect(saved.notes).toContain('https://example.org/b');
  expect(storedLeg([{ ...saved, assignment_id: 31 }], 9, 31, { ...assignments[1], id: 42 } as never)).toMatchObject({
    id: 31,
    next: 42,
    links: leg.links,
  });
  await persistPlan(8);
  expect(api.create).toHaveBeenCalledTimes(1);
  localStorage.setItem(key, JSON.stringify([{ ...leg, note: 'new' }]));
  await expect(persistPlan(8)).rejects.toThrow('browser-settings');
  expect(api.update).not.toHaveBeenCalled();
  api.update.mockImplementation((_id, _rid, payload) =>
    api.records.mockResolvedValue({ reservations: [{ ...payload, id: 12 }] })
  );
  await persistPlan(8, { day: 9, id: 1 });
  expect(api.update.mock.calls[0][2].notes).toContain('new');
});
it('does not accept an unconfirmed write', async () => {
  localStorage.setItem(key, JSON.stringify([leg]));
  await expect(persistPlan(8)).rejects.toThrow('browser-settings');
  expect(localStorage.getItem(key)).toBe(JSON.stringify([leg]));
});
it('saves an ordered tour as a day note and restores default order', async () => {
  const order = 'trek-stop-order:7:8:1:1';
  const base = JSON.stringify([
    ['a', 1, 1],
    ['b', 2, 2],
  ]);
  api.detail.mockResolvedValue({
    waypoints: [
      { key: 'a', lat: 1, lng: 1, name: 'First', sequence: 1 },
      { key: 'b', lat: 2, lng: 2, name: 'Second', sequence: 2 },
    ],
  });
  api.note.mockImplementation((_t, _d, n) => day.notes_items.push({ id: 55, ...n }));
  api.noteUpdate.mockImplementation((_t, _d, _i, n) => Object.assign(day.notes_items[0], n));
  localStorage.setItem(order, JSON.stringify({ ids: ['b', 'a'], base }));
  await persistPlan(8, { order });
  expect(day.notes_items[0].text).toContain('1. Second');
  localStorage.setItem(order, JSON.stringify({ ids: ['a', 'b'], base }));
  await persistPlan(8, { order });
  expect(day.notes_items[0].text).toContain('1. First');
});
