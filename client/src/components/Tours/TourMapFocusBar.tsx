import { ArrowLeft, Info } from 'lucide-react';
import { useTranslation } from '../../i18n';

interface TourMapFocus {
  name: string;
  loading: boolean;
  failed: boolean;
  route: readonly unknown[];
  selectedStop: { label: string; name: string } | null;
}

export default function TourMapFocusBar({
  focus,
  onClose,
  onDetails,
}: {
  focus: TourMapFocus;
  onClose: () => void;
  onDetails: () => void;
}) {
  const { t } = useTranslation();
  return (
    <div
      data-testid="tour-map-focus"
      className="pointer-events-auto flex min-w-0 items-center gap-2 rounded-2xl border border-edge-faint bg-surface-elevated p-2 shadow-lg"
    >
      <button
        type="button"
        onClick={onClose}
        aria-label={t('tours.mapFocus.back')}
        title={t('tours.mapFocus.back')}
        className="flex min-h-11 min-w-11 items-center justify-center rounded-xl hover:bg-surface-hover focus-visible:outline focus-visible:outline-2 focus-visible:outline-accent"
      >
        <ArrowLeft size={20} />
      </button>
      <div className="min-w-0 flex-1" aria-live="polite">
        <p className="break-words text-body font-semibold">{focus.name}</p>
        <p className="break-words text-caption text-content-secondary">
          {focus.selectedStop
            ? `${focus.selectedStop.label}. ${focus.selectedStop.name}`
            : focus.loading
              ? t('common.loading')
              : focus.failed
                ? t('tours.mapFocus.stopsUnavailable')
                : !focus.route.length
                  ? t('tours.mapFocus.noRoute')
                  : t('tours.mapFocus.onlyTour')}
        </p>
      </div>
      <button
        type="button"
        onClick={onDetails}
        aria-label={t('tours.mapFocus.details')}
        className="flex min-h-11 min-w-11 shrink-0 items-center justify-center gap-1 rounded-xl px-2 text-body hover:bg-surface-hover focus-visible:outline focus-visible:outline-2 focus-visible:outline-accent"
      >
        <Info size={17} />
        <span>{t('tours.mapFocus.details')}</span>
      </button>
    </div>
  );
}
