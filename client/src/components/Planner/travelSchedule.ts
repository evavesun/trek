import type { Assignment } from '../../types';
export type Leg = {
  next?: number;
  destination?: string;
  mode: string;
  minutes: string;
  configured?: boolean;
  note: string;
  links: { name: string; url: string }[];
  url: string;
};
function snapshot({ next, destination, mode, minutes, configured, note, links, url }: Leg): Leg {
  return { next, destination, mode, minutes, configured, note, links, url };
}
export function hasData(v: Leg) {
  return Boolean(v.note || v.links?.length || v.minutes || v.url || v.mode);
}
export function resolveLeg(old: Row | undefined, next: number | undefined, all: Assignment[]) {
  if (!old || !next) return;
  const match = [old, ...(old.history ?? [])].find((v) => v.next === next);
  if (match) return { ...snapshot(match), warning: '' };
  if (!hasData(old)) return;
  const name = old.destination || all.find((a) => a.id === old.next)?.place?.name || '原目的地';
  return { ...snapshot(old), warning: '下一站已變更，以下是前往「' + name + '」的舊資料，請確認後再套用。' };
}
export type Row = {
  history?: Leg[];
  destination?: string;
  warning?: string;
  id: number;
  next?: number;
  name: string;
  arrival: string;
  departure: string;
  stay: string;
  configured?: boolean;
  minutes: string;
  mode: string;
  url: string;
  note: string;
  links: { name: string; url: string }[];
  lastArrival?: string;
  lastDeparture?: string;
};
export const modes = ['大眾運輸', '巴士', '步行', '開車', '騎自行車'];
const mins = (v: string) => (v ? Number(v.slice(0, 2)) * 60 + Number(v.slice(3, 5)) : null);
const clock = (n: number | null) =>
  n == null ? '' : String(Math.floor(n / 60)).padStart(2, '0') + ':' + String(n % 60).padStart(2, '0');
export function referenceUrl(value: string) {
  try {
    const u = new URL(value);
    return ['https:', 'http:'].includes(u.protocol) && !u.username && !u.password ? u.href : '';
  } catch {
    return '';
  }
}
export function mapsLink(value: string) {
  try {
    const u = new URL(value.trim());
    return u.protocol === 'https:' &&
      !u.username &&
      !u.password &&
      !u.port &&
      (['maps.app.goo.gl', 'maps.google.com', 'maps.google.com.tw', 'maps.google.co.jp'].includes(u.hostname) ||
        (u.hostname === 'goo.gl' && u.pathname.startsWith('/maps/')) ||
        (/^(www\.)?google\.(com|com\.tw|co\.jp)$/.test(u.hostname) && /^\/maps(\/|$)/.test(u.pathname)))
      ? u.href
      : '';
  } catch {
    return '';
  }
}
export function calculateDay(rows: Pick<Row, 'arrival' | 'departure' | 'stay' | 'minutes'>[]) {
  let next: number | null = null;
  return rows.map((r, i) => {
    const arrival: number | null = mins(r.arrival) ?? next;
    const departure: number | null = mins(r.departure) ?? (arrival == null ? null : arrival + Number(r.stay));
    let error = '';
    if (arrival != null && next != null && arrival < next) error = '抵達時間早於上一段車程結束';
    if (arrival != null && departure != null && departure < arrival) error = '出發時間早於抵達時間';
    next = departure != null && r.minutes !== '' && i + 1 < rows.length ? departure + Number(r.minutes) : null;
    if ([arrival, departure, next].some((n) => n != null && n >= 1440)) error = '已跨日，請改排到隔天';
    return { arrival: clock(arrival), departure: clock(departure), error };
  });
}
export function read(key: string): Row[] {
  try {
    const rows = JSON.parse(localStorage.getItem(key) || '[]');
    return Array.isArray(rows) ? rows : [];
  } catch {
    return [];
  }
}
export const roads: Record<string, string> = { driving: '開車', walking: '步行', cycling: '騎自行車' };

export function visitFields(a: Assignment, old?: Row) {
  const arrival = a.place?.place_time?.slice(0, 5) || '';
  const departure = a.place?.end_time?.slice(0, 5) || '';
  const auto = old && arrival === (old.lastArrival || '') && departure === (old.lastDeparture || '');
  return {
    arrival: auto && old ? old.arrival : arrival,
    departure: auto && old ? old.departure : departure,
    lastArrival: old?.lastArrival,
    lastDeparture: old?.lastDeparture,
    stay: auto && old ? old.stay : '',
  };
}
export function legFields(leg: Leg | undefined, mode: string, estimate?: number) {
  return {
    mode: mode || leg?.mode || '',
    configured: leg?.configured,
    minutes: legMinutes(leg, estimate),
    note: leg?.note ?? '',
    links: leg?.links ?? [],
    url: leg?.url || '',
  };
}

function legMinutes(leg: Leg | undefined, estimate?: number) {
  return leg?.minutes || (!leg?.configured && estimate && estimate > 0 ? String(Math.ceil(estimate / 60)) : '');
}

export function updateLeg(updated: Row[], r: Row, editing: boolean, links: Row['links']) {
  const index = updated.findIndex((v) => v.id === r.id);
  const slot = index < 0 ? updated.length : index;
  const old = updated[slot];
  const history = old
    ? [old, ...(old.history ?? [])]
        .filter((v) => v.next && v.next !== r.next && (hasData(v) || v.configured))
        .map(snapshot)
    : [];
  const current = editing
    ? { ...r, warning: undefined, history, configured: true, links, note: r.note.trim() }
    : old
      ? { ...r, ...snapshot(old), history: old.history, warning: undefined }
      : r;
  updated[slot] = current;
  return slot;
}
