import { APPEARANCE_SCALE_MAX as max, APPEARANCE_SCALE_MIN as min, type AppearanceConfig } from '@trek/shared';
import { Minus, Plus } from 'lucide-react';
import type { CSSProperties } from 'react';
import { useTranslation } from '../../i18n';
import './ReadingControls.css';

const tiers = [
  ['title', 'large'],
  ['subtitle', 'medium'],
  ['body', 'normal'],
  ['caption', 'small'],
] as const;
interface ScaleProps {
  label: string;
  value: number;
  change: (n: number) => void;
  hint?: string;
}
function Scale({ label, value, change, hint }: ScaleProps) {
  const pct = Math.round(value * 100) + '%';
  const step = (delta: number) => change(Math.min(max, Math.max(min, Math.round(value * 100 + delta) / 100)));
  return (
    <div className="reading-scale">
      <div className="reading-label">
        <strong>{label}</strong>
        {hint && <span>{hint}</span>}
        <b>{pct}</b>
      </div>
      <div className="reading-rail">
        <button type="button" aria-label={label + ' −5%'} disabled={value <= min} onClick={() => step(-5)}>
          <Minus size={17} />
        </button>
        <input
          aria-label={label}
          aria-valuetext={pct}
          type="range"
          min={min}
          max={max}
          step={0.05}
          value={value}
          onChange={(e) => change(Number(e.target.value))}
          style={{ '--progress': ((value - min) / (max - min)) * 100 + '%' } as CSSProperties}
        />
        <button type="button" aria-label={label + ' +5%'} disabled={value >= max} onClick={() => step(5)}>
          <Plus size={17} />
        </button>
      </div>
    </div>
  );
}
export function ReadingControls({
  cfg,
  update,
}: {
  cfg: AppearanceConfig;
  update: (patch: Partial<AppearanceConfig>) => void;
}) {
  const { t } = useTranslation();
  return (
    <div className="reading-controls">
      <div className="reading-overview">
        <Scale
          label={t('settings.appearance.textSizeAll')}
          value={cfg.fontScale}
          change={(fontScale) => update({ fontScale })}
        />
        <div className="reading-preview">
          {tiers.map(([key, size]) => (
            <span
              key={key}
              className={'text-' + key}
              style={{ fontSize: 'calc(var(--sample-size) * ' + cfg.fontScale * cfg.typeScale[key] + ')' }}
            >
              {t('settings.appearance.preview.' + size)}
            </span>
          ))}
        </div>
      </div>
      <details className="reading-details" open>
        <summary>{t('settings.appearance.advancedTextSizes')}</summary>
        <div className="reading-grid">
          {tiers.map(([key, size]) => (
            <Scale
              key={key}
              label={t('settings.appearance.size.' + size)}
              hint={t('settings.appearance.example.' + size)}
              value={cfg.typeScale[key]}
              change={(v) => update({ typeScale: { ...cfg.typeScale, [key]: v } })}
            />
          ))}
        </div>
      </details>
    </div>
  );
}
