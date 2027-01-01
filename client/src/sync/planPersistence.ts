import { walkStationsOf } from '@trek/shared';
import { dayNotesApi, daysApi, reservationsApi, toursApi } from '../api/client';
import { useAuthStore } from '../store/authStore';
import type { Assignment, Reservation } from '../types';
import { referenceUrl, type Row } from '../utils/travelSchedule';

type Day = { id: number; date?: string | null; assignments: Assignment[]; notes_items: { id: number; text: string }[] };
type Edit = { day: number; id: number } | { order: string };
type Job = { key: string; raw: string };
function check(ok: unknown): asserts ok {
  if (!ok) throw Error('browser-settings');
}
function settings(id: number, user: number): Job[] {
  return Object.keys(localStorage)
    .filter((k) => ['trek-legs-v1', 'trek-stop-order'].some((p) => k.startsWith(p + ':' + user + ':' + id + ':')))
    .sort()
    .map((key) => ({ key, raw: localStorage.getItem(key) ?? '' }));
}
function meta(r: Reservation) {
  try {
    return typeof r.metadata === 'string' ? JSON.parse(r.metadata) || {} : r.metadata || {};
  } catch {
    return {};
  }
}
function same(a: unknown, b: unknown) {
  const stable = (v: unknown) =>
    JSON.stringify(v, (_, x) =>
      x && typeof x === 'object' && !Array.isArray(x)
        ? Object.fromEntries(Object.entries(x).sort(([a], [b]) => a.localeCompare(b)))
        : x
    );
  return stable(a) === stable(b);
}
function clean(r: Row) {
  check(
    typeof r.note === 'string' &&
      typeof r.mode === 'string' &&
      typeof r.url === 'string' &&
      (!r.url || referenceUrl(r.url))
  );
  check(
    Array.isArray(r.links) &&
      r.links.every((l) => typeof l.name === 'string' && typeof l.url === 'string' && referenceUrl(l.url))
  );
  check([r.minutes, r.stay].every((v) => typeof v === 'string' && /^\d{0,6}$/.test(v)));
  check(
    [r.arrival, r.departure, r.lastArrival, r.lastDeparture].every(
      (t) => t == null || t === '' || /^\d\d:\d\d$/.test(t)
    )
  );
  const {
    destination,
    name,
    arrival,
    departure,
    lastArrival,
    lastDeparture,
    stay,
    mode,
    configured,
    minutes,
    note,
    url,
  } = r;
  return {
    destination,
    name,
    arrival,
    departure,
    lastArrival,
    lastDeparture,
    stay,
    mode,
    configured,
    minutes,
    note,
    url,
    links: r.links.map(({ name, url }) => ({ name, url })),
  };
}
export function storedLeg(records: Reservation[], day: number, id: number, next?: Assignment): Row | undefined {
  if (!next?.place) return;
  for (const a of records) {
    if (a.day_id !== day || a.assignment_id !== id) continue;
    const leg = meta(a).trek_leg_v1;
    if (!leg || leg.destination !== next.place.name) continue;
    const endpoint = a.endpoints?.find((e) => e.role === 'to');
    if (
      !endpoint ||
      Math.abs(Number(endpoint.lat) - Number(next.place.lat)) > 1e-6 ||
      Math.abs(Number(endpoint.lng) - Number(next.place.lng)) > 1e-6
    )
      continue;
    try {
      return { ...clean(leg), id, next: next.id };
    } catch {
      continue;
    }
  }
}
function legTimes(r: Row, a: NonNullable<Assignment['place']>, date: Day['date']) {
  const duration = r.minutes === '' ? null : Number(r.minutes);
  const dep = r.departure || a.end_time?.slice(0, 5) || r.lastDeparture || '';
  const arr = r.arrival || a.place_time?.slice(0, 5) || r.lastArrival || '';
  const start = dep && date ? date + 'T' + dep : dep || null;
  const end =
    start && date && duration !== null
      ? new Date(Date.parse(start + ':00Z') + duration * 60000).toISOString().slice(0, 16)
      : null;
  const summary = [
    r.mode,
    duration !== null && '約 ' + duration + ' 分鐘',
    arr && '本站抵達 ' + arr,
    r.stay && '停留 ' + r.stay + ' 分鐘',
    dep && '出發 ' + dep,
  ]
    .filter(Boolean)
    .join(' · ');
  const notes = [summary, r.note, r.url, ...r.links.map((l) => [l.name, l.url].filter(Boolean).join(' '))]
    .filter(Boolean)
    .join('\n');
  return { duration, start, end, notes };
}
function record(day: Day, r: Row, from: Assignment, to: Assignment, prior?: Reservation) {
  const a = from.place,
    b = to.place;
  check(a && b && [a.lat, a.lng, b.lat, b.lng].every(Number.isFinite));
  const leg = clean(r);
  const { duration, start, end, notes } = legTimes(r, a, day.date);
  return {
    title: (r.mode || '交通') + '｜' + a.name + ' → ' + b.name,
    type: r.mode === '巴士' ? 'bus' : 'transport_other',
    day_id: day.id,
    end_day_id: day.id,
    assignment_id: from.id,
    reservation_time: start,
    reservation_end_time: end,
    notes,
    url: r.url || r.links[0]?.url || null,
    metadata: {
      ...(prior ? meta(prior) : {}),
      trek_leg_v1: leg,
      manual_transit: { version: 1, active: duration !== null, duration_minutes: duration, distance_meters: null },
    },
    endpoints: [a, b].map((p, i) => ({ role: i ? 'to' : 'from', sequence: i, name: p.name, lat: p.lat, lng: p.lng })),
  };
}
type Context = {
  id: number;
  days: Day[];
  reservations: Reservation[];
  edit?: Edit;
  writes: Array<() => Promise<unknown>>;
};
async function planOrder({ id, days, edit, writes }: Context, a: string, b: string, raw: string) {
  const place = Number(a);
  const matching = days.filter((d) => d.assignments.some((v) => v.place_id === place && (!b || v.id === Number(b))));
  check(matching.length === 1);
  const day = matching[0];
  check(day);
  const { ids, base } = JSON.parse(raw);
  const { waypoints } = await toursApi.detail(id, place);
  const stops = walkStationsOf([...waypoints].sort((a, b) => a.sequence - b.sequence));
  const keys = stops.map((v, i) => v.key || 'tour-stop-' + (v.sequence ?? i));
  check(
    Array.isArray(ids) &&
      ids.length === keys.length &&
      new Set(ids).size === ids.length &&
      ids.every((k) => keys.includes(k)) &&
      base === JSON.stringify(stops.map((v, i) => [keys[i], v.lat, v.lng]))
  );
  const title = day.assignments.find((v) => v.place_id === place)?.place?.name;
  check(title);
  const prefix = '遊程順序 🗺｜' + title + '\n';
  const text =
    prefix +
    ids
      .map((k, i) => i + 1 + '. ' + (stops[keys.indexOf(k)].name || '原第 ' + (keys.indexOf(k) + 1) + ' 站'))
      .join('\n');
  const notes = day.notes_items.filter((n) => n.text.startsWith(prefix));
  check(text.length <= 500 && notes.length <= 1);
  if (notes[0]?.text === text) return;
  check(!notes.length || edit);
  writes.push(() =>
    notes.length ? dayNotesApi.update(id, day.id, notes[0].id, { text }) : dayNotesApi.create(id, day.id, { text })
  );
}
function planLeg({ id, reservations, edit, writes }: Context, day: Day, r: Row, from: Assignment, next: Assignment) {
  const leg = clean(r);
  const found = reservations.filter(
    (v) =>
      v.day_id === day.id &&
      v.assignment_id === r.id &&
      meta(v).trek_leg_v1 &&
      meta(v).trek_leg_v1.destination === leg.destination
  );
  check(found.length <= 1);
  const prev = found[0];
  if (prev && same(meta(prev).trek_leg_v1, leg)) {
    const destination = prev.endpoints?.find((e) => e.role === 'to');
    const target = next.place;
    check(
      target &&
        destination &&
        Math.abs(Number(target.lat) - Number(destination.lat)) < 1e-6 &&
        Math.abs(Number(target.lng) - Number(destination.lng)) < 1e-6
    );
    return;
  }
  check(
    !prev ||
      edit ||
      same({ ...meta(prev).trek_leg_v1, lastArrival: leg.lastArrival, lastDeparture: leg.lastDeparture }, leg)
  );

  const payload = record(day, r, from, next, prev);
  writes.push(() => (prev ? reservationsApi.update(id, prev.id, payload) : reservationsApi.create(id, payload)));
}
function planDay(context: Context, a: string, raw: string) {
  const { days, edit } = context;
  const rows: Row[] = JSON.parse(raw);
  check(Array.isArray(rows) && new Set(rows.map((v) => v.id)).size === rows.length);
  const day = days.find((d) => d.id === Number(a));
  check(day);
  const all = day.assignments
    .filter((v) => v.place && v.accommodation_id == null && !v.route_excluded)
    .sort((a, b) => a.order_index - b.order_index);
  for (const r of rows) {
    if (!r.configured && !r.note && !r.links?.length && !r.url && !r.minutes && !r.mode) continue;
    if (edit && 'id' in edit && edit.id !== r.id) continue;
    const i = all.findIndex((v) => v.id === r.id);
    check(i >= 0 && all[i + 1] && all[i + 1].id === r.next);
    planLeg(context, day, r, all[i], all[i + 1]);
  }
}
async function sync(id: number, user: number, edit?: Edit, verify = false) {
  const jobs = settings(id, user);
  if (!jobs.length) {
    check(!edit);
    return;
  }
  const { days }: { days: Day[] } = await daysApi.list(id);
  const { reservations }: { reservations: Reservation[] } = await reservationsApi.list(id);
  const writes: Array<() => Promise<unknown>> = [];
  const context = { id, days, reservations, edit, writes };
  const userOk = () => check(useAuthStore.getState().user?.id === user && same(jobs, settings(id, user)));
  for (const { key, raw } of jobs) {
    const [, , , a, b] = key.split(':');
    if (key.startsWith('trek-stop-order:')) {
      if (edit && (!('order' in edit) || edit.order !== key)) continue;
      await planOrder(context, a, b, raw);
      continue;
    }
    if (edit && (!('day' in edit) || edit.day !== Number(a))) continue;
    planDay(context, a, raw);
  }
  userOk();
  if (verify) {
    check(!writes.length);
    return;
  }
  for (const write of writes) {
    userOk();
    await write();
  }
  userOk();
  if (writes.length) await sync(id, user, edit, true);
}
let pending = Promise.resolve();
export async function persistPlan(id: number, edit?: Edit) {
  const user = useAuthStore.getState().user?.id;
  if (!user) throw Error('browser-settings');
  const work = pending.then(() => sync(id, user, edit));
  // Keep the queue usable after a failure. The caller still awaits the original
  // request below and reports the error to the editor or export dialog.
  pending = work.then(
    () => undefined,
    () => undefined
  );
  try {
    await work;
  } catch {
    throw Error('browser-settings');
  }
}
