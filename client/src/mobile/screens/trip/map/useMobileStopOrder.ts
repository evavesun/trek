import { useMemo, useState } from 'react';
import type { TourMapFocus } from '../../../../components/Tours/useTourMapFocus';
import { useAuthStore } from '../../../../store/authStore';
type Stop = TourMapFocus['stops'][number];
export function useMobileStopOrder(tripId: number, original: TourMapFocus | null | undefined) {
  const userId = useAuthStore((s) => s.user?.id);
  const storageKey = ['trek-stop-order', userId, tripId, original?.placeId, original?.assignmentId].join(':');
  const source = original?.stops;
  const [change, setChange] = useState<{ key: string; raw: string | null } | null>(null);
  const [failed, setFailed] = useState(false);
  const sorted = useMemo(() => {
    if (!source?.length) return null;
    try {
      const raw = change?.key === storageKey ? change.raw : localStorage.getItem(storageKey);
      if (!raw) return null;
      const { ids, base } = JSON.parse(raw);
      if (
        !Array.isArray(ids) ||
        ids.length !== source.length ||
        new Set(ids).size !== ids.length ||
        base !== JSON.stringify(source.map((s) => [s.id, s.lat, s.lng]))
      )
        return null;
      const byId = new Map(source.map((s) => [s.id, s]));
      const result: Stop[] = [];
      for (const id of ids) {
        const stop = byId.get(id);
        if (!stop) return null;
        result.push({ ...stop, label: String(result.length + 1) });
      }
      return result;
    } catch {
      return null;
    }
  }, [source, storageKey, change]);
  const focus = useMemo(() => {
    if (!original || !sorted) return original;
    return {
      ...original,
      stops: sorted,
      route: [],
      routeColors: [],
      selectedStop: sorted.find((p) => p.id === original.selectedStop?.id) ?? null,
      focusPoints: sorted.map((p) => [p.lat, p.lng] as [number, number]),
    };
  }, [original, sorted]);
  function save(stops: Stop[]) {
    if (!source) return;
    try {
      const raw =
        !stops.length || stops.every((s, i) => s.id === source[i]?.id)
          ? null
          : JSON.stringify({
              base: JSON.stringify(source.map((s) => [s.id, s.lat, s.lng])),
              ids: stops.map((s) => s.id),
            });
      if (raw) localStorage.setItem(storageKey, raw);
      else localStorage.removeItem(storageKey);
      setChange({ key: storageKey, raw });
      setFailed(false);
    } catch {
      setFailed(true);
    }
  }
  return { focus, changed: !!sorted, save, failed };
}
