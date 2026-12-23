import type { Reservation } from '../../types';
import { readManualTransit } from '../../utils/manualTransit';
import type { PickedPlace } from './TransitSearchPanel';

type TransitPoint = { lat: number | null; lng: number | null };

export interface ManualTransitDraft {
  from: PickedPlace;
  to: PickedPlace;
  dayId: number;
  time: string;
  reference: string;
}

/** Public Maps URL: no API request or credential, and no unsupported date parameters. */
export function externalTransitUrl(from: TransitPoint | null, to: TransitPoint | null): string | null {
  if (!from || !to || ![from.lat, from.lng, to.lat, to.lng].every(Number.isFinite)) return null;
  const params = new URLSearchParams({
    api: '1',
    origin: `${from.lat},${from.lng}`,
    destination: `${to.lat},${to.lng}`,
    travelmode: 'transit',
  });
  return `https://www.google.com/maps/dir/?${params}`;
}

/** Rebuild from saved endpoints, so edited places never reuse a stale note URL. */
export function savedExternalTransitUrl(res: Reservation): string | null {
  if (!readManualTransit(res)) return null;
  const from = res.endpoints?.find((e) => e.role === 'from');
  const to = res.endpoints?.find((e) => e.role === 'to');
  return externalTransitUrl(from ?? null, to ?? null);
}
