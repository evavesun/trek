import { RotateCcw } from 'lucide-react';
import { useState } from 'react';
import { useTranslation } from '../../i18n';
import { defaultFaintTextColors, normalizeHexColor, type FaintTextColors } from '../../theme/faintTextColors';
import { contrastRatio } from './appearanceModel';
import { SETTINGS_BUTTON } from './settingsKit';

interface Props {
  value: FaintTextColors | null;
  schemeId: string;
  onChange: (value: FaintTextColors | null) => void;
}

/** Same accessible controls in the desktop and phone appearance shells. */
export default function FaintTextColorFields({ value, schemeId, onChange }: Props) {
  const { t } = useTranslation();
  const colors = value ?? defaultFaintTextColors(schemeId);
  return (
    <div className="min-w-0 space-y-3">
      <p className="text-body text-content-secondary">{t('settings.appearance.faintTextHint')}</p>
      <div className="grid min-w-0 grid-cols-1 gap-3 sm:grid-cols-2">
        {(['light', 'dark'] as const).map((mode) => (
          <TextColorField
            key={mode}
            mode={mode}
            value={colors[mode]}
            onChange={(color) => onChange({ ...colors, [mode]: color })}
          />
        ))}
      </div>
      <div className="flex flex-wrap items-center justify-between gap-3">
        <p className="text-caption text-content-secondary">{t('settings.appearance.faintTextSaved')}</p>
        <button type="button" className={SETTINGS_BUTTON} onClick={() => onChange(null)}>
          <RotateCcw size={14} />
          {t('settings.appearance.faintTextReset')}
        </button>
      </div>
    </div>
  );
}

function TextColorField({
  mode,
  value,
  onChange,
}: {
  mode: 'light' | 'dark';
  value: string;
  onChange: (value: string) => void;
}) {
  const { t } = useTranslation();
  const [draft, setDraft] = useState(value);
  const [invalid, setInvalid] = useState(false);
  const [previous, setPrevious] = useState(value);
  if (value !== previous) {
    setPrevious(value);
    setDraft(value);
    setInvalid(false);
  }
  const label = t(`settings.appearance.faintText.${mode}`);
  const background = mode === 'light' ? '#ffffff' : '#18181b';
  const ratio = contrastRatio(value, background);

  return (
    <fieldset className="min-w-0 rounded-xl border border-edge p-3">
      <legend className="px-1 text-body font-medium text-content">{label}</legend>
      <div className="flex min-w-0 items-center gap-2">
        <input
          type="color"
          aria-label={label}
          value={value}
          onChange={(e) => onChange(e.target.value)}
          className="h-10 w-12 flex-none cursor-pointer rounded border border-edge bg-surface-input p-1"
        />
        <input
          type="text"
          aria-label={`${label} HEX`}
          value={draft}
          maxLength={7}
          spellCheck={false}
          aria-invalid={invalid}
          placeholder="#RRGGBB"
          className="h-10 min-w-0 flex-1 rounded-lg border border-edge bg-surface-input px-3 font-mono text-body text-content"
          onChange={(e) => {
            const text = e.target.value;
            setDraft(text);
            setInvalid(false);
            // Commit six-digit input as it is completed. Shorthand commits on
            // blur so typing #abcdef does not prematurely expand #abc.
            if (/^#[\da-f]{6}$/i.test(text)) onChange(text.toLowerCase());
          }}
          onBlur={() => {
            const color = normalizeHexColor(draft);
            if (color) {
              setDraft(color);
              if (color !== value) onChange(color);
            } else setInvalid(true);
          }}
        />
      </div>
      {invalid && (
        <p role="alert" className="mt-2 text-caption text-content">
          {t('settings.appearance.faintTextInvalid')}
        </p>
      )}
      <div className="mt-3 rounded-lg border border-edge p-3" style={{ backgroundColor: background, color: value }}>
        <p className="text-caption font-medium">{t('settings.appearance.faintTextPreview')}</p>
        <p className="mt-1 break-words text-caption">{t('settings.appearance.faintTextSample')}</p>
      </div>
      <p className="mt-2 text-caption text-content-secondary">
        {ratio >= 4.5 ? t('settings.appearance.faintTextContrastOk') : t('settings.appearance.faintTextContrastLow')} (
        {ratio.toFixed(1)}:1)
      </p>
    </fieldset>
  );
}
