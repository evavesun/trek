import { MapPin } from 'lucide-react';
import { useTranslation } from '../../i18n';
import type { Place } from '../../types';
import { fs } from '../shared/DialogShell';
import type { TourMapFocus } from '../Tours/useTourMapFocus';
export default function InlineTour({
  focus,
  places,
  description,
  select,
}: {
  focus: TourMapFocus;
  places: Place[];
  description?: string | null;
  select: (id: string) => void;
}) {
  const { locale } = useTranslation();
  const zh = locale.startsWith('zh');
  return (
    <div className="mt-3 whitespace-normal break-words text-content" style={fs(14, 'body')}>
      {description && <p className="mb-2 whitespace-pre-wrap">{description}</p>}
      <ol>
        {focus.stops.map((stop) => {
          const linked = places.find((p) => p.id === stop.linkedPlaceId);
          const active = focus.selectedStop?.id === stop.id;
          return (
            <li key={stop.id}>
              <button
                type="button"
                aria-pressed={active}
                className="flex w-full items-start gap-2 rounded-lg px-1 py-2 text-start hover:bg-surface-secondary"
                style={{ backgroundColor: active ? 'var(--bg-selected)' : undefined, minHeight: 44 }}
                onClick={(event) => {
                  event.stopPropagation();
                  select(stop.id);
                }}
              >
                <span className="flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-accent font-semibold text-accent-text">
                  {stop.label}
                </span>
                <span className="min-w-0 flex-1">
                  <strong>{stop.name}</strong>
                  {!!stop.stay && (
                    <span className="ms-2">
                      {stop.stay} {zh ? '分鐘' : 'min'}
                    </span>
                  )}
                  {stop.hours && <span className="block">{stop.hours}</span>}
                  {linked?.address && <span className="block">{linked.address}</span>}
                  {active && !linked?.address && (
                    <span className="block text-content-muted">
                      {stop.lat.toFixed(5)}, {stop.lng.toFixed(5)}
                    </span>
                  )}
                </span>
                <MapPin size={16} className="mt-1 shrink-0" />
              </button>
            </li>
          );
        })}
      </ol>
      {!focus.stops.length && (
        <p role="status">
          {focus.loading
            ? '...'
            : focus.failed
              ? zh
                ? '讀取失敗，請收合後重試'
                : 'Reopen to retry'
              : zh
                ? '尚無停靠點'
                : 'No stops saved'}
        </p>
      )}
    </div>
  );
}
