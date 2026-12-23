import type { Assignment, Reservation, RouteSegment } from '../types';
import { formatDistance } from './units';

export interface ManualTransitData {
  version: 1;
  active?: boolean;
  duration_minutes: number | null;
  distance_meters: number | null;
  from_assignment_id?: number;
  to_assignment_id?: number;
  ambiguous?: boolean;
}

type RecordLike = Pick<Reservation, 'type' | 'metadata' | 'notes' | 'reservation_time' | 'reservation_end_time'>;

function metadataOf(r: Pick<Reservation, 'metadata'>): Record<string, unknown> {
  try {
    const value = typeof r.metadata === 'string' ? JSON.parse(r.metadata) : r.metadata;
    return value && typeof value === 'object' && !Array.isArray(value) ? value : {};
  } catch {
    return {};
  }
}

const nonnegative = (n: unknown): n is number => typeof n === 'number' && Number.isFinite(n) && n >= 0;

/** Only a complete date-time pair or a same-day clock pair; never infer an overnight trip. */
export function manualTimeMinutes(start?: string | null, end?: string | null): number | null {
  if (!start || !end) return null;
  const clock = (s: string) => /^\d{2}:\d{2}$/.test(s);
  const a = Date.parse(clock(start) ? `2000-01-01T${start}:00Z` : `${start.slice(0, 16)}:00Z`);
  const b = Date.parse(clock(end) ? `2000-01-01T${end}:00Z` : `${end.slice(0, 16)}:00Z`);
  const minutes = (b - a) / 60000;
  return Number.isFinite(minutes) && minutes > 0 ? minutes : null;
}

/** Also recognises records created by the previous external-query form. */
export function readManualTransit(r: RecordLike): ManualTransitData | null {
  const value = metadataOf(r).manual_transit as Partial<ManualTransitData> | undefined;
  if (value?.version === 1)
    return {
      ...value,
      version: 1,
      duration_minutes:
        nonnegative(value.duration_minutes) && value.duration_minutes > 0 ? value.duration_minutes : null,
      distance_meters: nonnegative(value.distance_meters) ? value.distance_meters : null,
    };
  if (
    !['transport_other', 'train', 'bus', 'taxi', 'ferry', 'cable_car'].includes(r.type) ||
    !r.notes?.includes('https://www.google.com/maps/dir/?api=1')
  )
    return null;
  return {
    version: 1,
    duration_minutes: manualTimeMinutes(r.reservation_time, r.reservation_end_time),
    distance_meters: null,
  };
}

function sameTransitPoint(
  a: { lat?: number | null; lng?: number | null },
  b: { lat?: number | null; lng?: number | null }
): boolean {
  return (
    a.lat != null &&
    a.lng != null &&
    b.lat != null &&
    b.lng != null &&
    Math.abs(a.lat - b.lat) < 1e-6 &&
    Math.abs(a.lng - b.lng) < 1e-6
  );
}

/** Pin to assignment instances when there is exactly one adjacent pair, ignoring notes. */
export function manualTransitAnchors(
  assignments: Assignment[],
  from: { lat: number; lng: number },
  to: { lat: number; lng: number }
): Pick<ManualTransitData, 'from_assignment_id' | 'to_assignment_id' | 'ambiguous'> {
  const located = assignments
    .filter((a) => a.place?.lat != null && a.place?.lng != null)
    .slice()
    .sort((a, b) => a.order_index - b.order_index);
  const pairs = located
    .slice(0, -1)
    .flatMap((a, i) =>
      sameTransitPoint(a.place!, from) && sameTransitPoint(located[i + 1].place!, to) ? [[a.id, located[i + 1].id]] : []
    );
  return pairs.length === 1
    ? { from_assignment_id: pairs[0][0], to_assignment_id: pairs[0][1] }
    : pairs.length > 1
      ? { ambiguous: true }
      : {};
}

/** Saved manual figures belong to one day and one direction, never to a nearby or reverse leg. */
export function manualTransitForLeg(
  reservations: Reservation[],
  dayId: number,
  from: { lat: number; lng: number },
  to: { lat: number; lng: number },
  { originId, targetId }: { originId?: number; targetId?: number } = {}
): Reservation | undefined {
  return reservations
    .filter((r) => {
      const data = readManualTransit(r);
      if (!data || data.active === false || data.ambiguous || r.day_id !== dayId) return false;
      if (originId != null && data.from_assignment_id != null && originId !== data.from_assignment_id) return false;
      if (targetId != null && data.to_assignment_id != null && targetId !== data.to_assignment_id) return false;
      return (
        sameTransitPoint(r.endpoints?.find((e) => e.role === 'from') || {}, from) &&
        sameTransitPoint(r.endpoints?.find((e) => e.role === 'to') || {}, to)
      );
    })
    .sort((a, b) => b.id - a.id)[0];
}

export function manualTransitSegment(
  r: Reservation,
  from: { lat: number; lng: number },
  to: { lat: number; lng: number },
  unit?: string
): RouteSegment {
  const data = readManualTransit(r)!;
  const duration = data.duration_minutes ?? manualTimeMinutes(r.reservation_time, r.reservation_end_time);
  const meters = data.distance_meters;
  const distanceText = meters == null ? '' : formatDistance(meters / 1000, unit === 'imperial' ? 'imperial' : 'metric');
  return {
    from: [from.lat, from.lng],
    to: [to.lat, to.lng],
    mid: [(from.lat + to.lat) / 2, (from.lng + to.lng) / 2],
    mode: 'transit',
    duration: (duration ?? 0) * 60,
    distance: meters ?? 0,
    durationText: duration == null ? '—' : `${Number(duration.toFixed(1))} min`,
    walkingText: '',
    drivingText: '',
    distanceText,
    manualTransitReservationId: r.id,
  };
}
