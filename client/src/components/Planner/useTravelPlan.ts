import { Bus, Clock, TrainFront } from 'lucide-react';
import { createElement, useState } from 'react';
import { useTranslation } from '../../i18n';
import { useAuthStore } from '../../store/authStore';
import { useTripStore } from '../../store/tripStore';
import { persistPlan, storedLeg } from '../../sync/planPersistence';
import type { Assignment, Reservation } from '../../types';
import { manualTimeMinutes, readManualTransit } from '../../utils/manualTransit';
import {
  hasData,
  type Leg,
  legFields,
  mapsLink,
  read,
  resolveLeg,
  roads,
  type Row,
  visitFields,
} from '../../utils/travelSchedule';
import { ScheduleEditor } from './TravelPlan';
function readLegs(day: number, key: string, all: Assignment[]) {
  const local = read(key);
  const records = useTripStore.getState().reservations ?? [];
  for (const [i, a] of all.entries()) {
    if (local.some((v) => v.id === a.id)) continue;
    const row = storedLeg(records, day, a.id, all[i + 1]);
    if (row) local.push(row);
  }
  return local;
}

export function useTravelPlan(
  tripId: number | string,
  assignments: Record<string, Assignment[]>,
  applyMode?: (id: number, day: number, mode: string) => void
) {
  const { t } = useTranslation();
  const user = useAuthStore((s) => s.user?.id);
  const [draft, setDraft] = useState<{ day: number; id: number; originalMinutes: string; rows: Row[] } | null>(null);
  const key = (day: number) => ['trek-legs-v1', user, tripId, day].join(':');
  function list(day: number) {
    return (assignments?.[String(day)] || [])
      .filter((a) => a.place && a.accommodation_id == null && !a.route_excluded)
      .sort((a, b) => a.order_index - b.order_index);
  }
  const rowsFor = (day: number) => readLegs(day, key(day), list(day));
  function saved(day: number, id: number) {
    const row = rowsFor(day).find((r) => r.id === id);
    const all = list(day),
      i = all.findIndex((a) => a.id === id);
    if (i < 0 || !row) return;
    const leg = resolveLeg(row, all[i + 1]?.id, all);
    if (leg && hasData(leg)) return { ...row, ...leg };
  }
  function open(day: number, id: number, estimate: number | undefined, mode: string, source?: Reservation) {
    const all = list(day);
    const index = all.findIndex((a) => a.id === id);
    if (index < 0 || (source && !all[index + 1])) return false;
    const previous = rowsFor(day);
    const rows = all.map((a, i) => {
      const old = previous.find((r) => r.id === a.id);
      const next = all[i + 1]?.id;
      const candidate = resolveLeg(old, next, all);
      const leg = candidate?.warning && id !== a.id ? undefined : candidate;
      return {
        id: a.id,
        next,
        destination: all[i + 1]?.place?.name,
        warning: leg?.warning,
        name: a.place?.name || '',
        ...visitFields(a, old),
        ...legFields(leg, id === a.id ? mode : '', id === a.id ? estimate : undefined),
      };
    });
    const active = rows[index];
    if (source) {
      const data = readManualTransit(source);
      if (!data || (data.to_assignment_id != null && data.to_assignment_id !== active.next)) return false;
      const minutes = data.duration_minutes ?? manualTimeMinutes(source.reservation_time, source.reservation_end_time);
      active.minutes = minutes == null ? '' : String(Math.round(minutes));
      active.departure = source.reservation_time?.match(/(?:^|T| )(\d{2}:\d{2})/)?.[1] || active.departure;
      const notes = source.notes || '';
      const url = notes.match(/https:\/\/www\.google\.com\/maps\/dir\/\?api=1\S*/)?.[0];
      active.url = url && mapsLink(url) ? url : '';
      active.note = notes.replace(active.url, '').trim();
      active.links = [];
      active.warning = '已帶入交通紀錄。儲存後每日行程會優先使用本機設定，交通頁的原紀錄會保留。';
    }
    const originalMinutes = active.warning
      ? ''
      : (resolveLeg(
          previous.find((row) => row.id === id),
          active.next,
          all
        )?.minutes ?? '');
    setDraft({ day, id, rows, originalMinutes });
    return true;
  }
  function options(day: number, id: number, estimate?: number) {
    if (!list(day).some((a) => a.id === id)) return [];
    return [
      { label: '大眾運輸', icon: TrainFront, onClick: () => open(day, id, estimate, '大眾運輸') },
      { label: '巴士', icon: Bus, onClick: () => open(day, id, estimate, '巴士') },
      { label: '交通時間與停留設定', icon: Clock, onClick: () => open(day, id, estimate, '') },
    ];
  }
  function reset(day: number, id: number) {
    const rows = rowsFor(day);
    if (rows.length)
      localStorage.setItem(
        key(day),
        JSON.stringify(
          rows.map((r) => {
            const all = list(day),
              next = all[all.findIndex((a) => a.id === id) + 1]?.id;
            if (r.id !== id || !next) return r;
            const clear = (v: Leg) => (v.next === next ? { ...v, mode: '', minutes: '' } : v);
            return { ...r, ...clear(r), history: r.history?.map(clear) };
          })
        )
      );
    if (rows.length)
      void persistPlan(Number(tripId), { day, id }).catch(() => window.alert(t('dashboard.transfer.checkBrowser')));
  }
  return {
    saved,
    options,
    openTransit(day: number, id: number, source?: Reservation) {
      return open(day, id, undefined, '大眾運輸', source);
    },
    openRoad(day: number, id: number, mode: string | null, estimate?: number) {
      const all = list(day);
      const index = all.findIndex((a) => a.id === id);
      if (!mode || !Object.prototype.hasOwnProperty.call(roads, mode) || index < 0 || !all[index + 1]) return false;
      open(day, id, estimate, roads[mode]);
      return true;
    },
    reset,
    dialog:
      draft &&
      createElement(ScheduleEditor, {
        ...draft,
        applyMode,
        storageKey: key(draft.day),
        tripId,
        close: () => setDraft(null),
      }),
  };
}
