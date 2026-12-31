import { ChevronDown, TramFront } from 'lucide-react';
import { createElement, type MouseEvent } from 'react';
import { useTranslation } from '../../i18n';
import type { Assignment, Day, Place, Reservation } from '../../types';
import type { MergedItem } from '../../utils/dayMerge';
import { manualTransitForLeg, manualTransitSegment } from '../../utils/manualTransit';
import { fs } from '../shared/DialogShell';
import { routeModeIcon, type RouteModeOption } from './routeModes';

interface Props {
  day: Day;
  assignment: Assignment;
  place: Place;
  next?: MergedItem;
  reservations: Reservation[];
  routeProfile?: string;
  routeProfileOptions: RouteModeOption[];
  canEditDays: boolean;
  onTransit: (reservation: Reservation) => void;
  onOpen: (event: MouseEvent) => void;
}

function savedLeg({ place, day, reservations, assignment }: Props, dest: Place, targetId: number) {
  if (place.lat == null || place.lng == null || dest.lat == null || dest.lng == null) return {};
  const from = { lat: place.lat, lng: place.lng };
  const to = { lat: dest.lat, lng: dest.lng };
  const saved = manualTransitForLeg(reservations, day.id, from, to, { originId: assignment.id, targetId });
  return { saved, segment: saved ? manualTransitSegment(saved, from, to) : null };
}

function transitDuration(segment: ReturnType<typeof savedLeg>['segment'], zh: boolean) {
  return segment?.duration
    ? zh
      ? '約 ' + (segment.durationText ?? String(segment.duration) + ' min').replace(' min', ' 分鐘')
      : segment.durationText
    : zh
      ? '車程未設定'
      : 'Duration not set';
}

export function UnroutedLeg(props: Props) {
  const { next, day, assignment, routeProfile, routeProfileOptions, canEditDays, onTransit, onOpen } = props;
  const { t, locale } = useTranslation();
  if (next?.type !== 'place' || next.data.route_excluded || !next.data.place) return null;
  const { saved, segment } = savedLeg(props, next.data.place, next.data.id);
  const mode = assignment.leg_transport_mode ?? day.default_transport_mode ?? routeProfile ?? 'driving';
  const zh = locale.startsWith('zh');
  const duration = transitDuration(segment, zh);
  const departure = saved?.reservation_time?.match(/(?:^|T| )(\d{2}:\d{2})/)?.[1];
  const label = saved ? t('transit.title') : (routeProfileOptions.find((p) => p.key === mode)?.label ?? mode);
  return (
    <button
      type="button"
      disabled={!canEditDays}
      className="flex min-h-10 w-full items-center justify-center gap-2 text-content-secondary enabled:hover:text-content"
      style={fs(14, 'body')}
      title={t('dayplan.transportMode.change')}
      onClick={(e) => (saved ? onTransit(saved) : onOpen(e))}
    >
      {saved ? <TramFront size={16} /> : createElement(routeModeIcon(mode), { size: 16 })}
      {saved ? (
        <span className="flex flex-wrap items-center justify-center gap-x-2">
          <span>{label}</span>
          <span className="font-semibold">{duration}</span>
          {departure && (
            <span>
              {departure}
              {zh ? ' 出發' : ' departure'}
            </span>
          )}
        </span>
      ) : (
        <>
          {zh ? '前往下一站 · ' : ''}
          {label}
        </>
      )}
      {canEditDays && <ChevronDown size={14} />}
    </button>
  );
}
