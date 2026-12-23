import { useTranslation } from '../../i18n';
import GoogleMapsRouteButton from './GoogleMapsRouteButton';

interface Props {
  routeUrl: string | null;
  linked: boolean;
  onLinkedChange: (value: boolean) => void;
  duration: string;
  distance: string;
  onDurationChange: (value: string) => void;
  onDistanceChange: (value: string) => void;
}

/** Figures entered by the traveller, shared by the desktop and phone editors. */
export default function ManualTransitFields({
  routeUrl,
  linked,
  onLinkedChange,
  duration,
  distance,
  onDurationChange,
  onDistanceChange,
}: Props) {
  const { t } = useTranslation();
  const inputClass =
    'mt-1 min-h-11 w-full rounded-xl border border-edge bg-surface-card px-3 py-2 text-body text-content';
  return (
    <section
      aria-label={t('transit.manual.title')}
      className="space-y-3 rounded-2xl border border-edge bg-surface-secondary p-4"
    >
      <p className="text-body font-semibold text-content">{t('transit.manual.title')}</p>
      <GoogleMapsRouteButton url={routeUrl} />
      <label className="flex items-center gap-2 text-body text-content">
        <input type="checkbox" checked={linked} onChange={(e) => onLinkedChange(e.target.checked)} />
        {t('transit.manual.linked')}
      </label>
      <div className="grid grid-cols-2 gap-3">
        <label className="text-caption text-content-muted">
          {t('transit.manual.duration')}
          <input
            type="number"
            min="1"
            step="1"
            inputMode="numeric"
            value={duration}
            placeholder="30"
            className={inputClass}
            onChange={(e) => onDurationChange(e.target.value)}
          />
        </label>
        <label className="text-caption text-content-muted">
          {t('transit.manual.distance')}
          <input
            type="number"
            min="0"
            step="0.1"
            inputMode="decimal"
            value={distance}
            placeholder={t('transit.manual.optional')}
            className={inputClass}
            onChange={(e) => onDistanceChange(e.target.value)}
          />
        </label>
      </div>
      <p className="text-caption leading-relaxed text-content-faint">{t('transit.manual.hint')}</p>
    </section>
  );
}
