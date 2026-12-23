import { useEffect, useRef, useState } from 'react';
import { useTranslation } from '../../i18n';
import { useSettingsStore } from '../../store/settingsStore';
import { applyAppearance, type DarkModeSetting } from '../../theme/applyAppearance';
import { normalizeFaintTextColors, type FaintTextColors } from '../../theme/faintTextColors';
import { useToast } from '../shared/Toast';

/** Uses the existing per-account settings API; previews and saves are separate. */
export function useFaintTextEditor(darkMode: DarkModeSetting) {
  const settings = useSettingsStore((s) => s.settings);
  const updateSetting = useSettingsStore((s) => s.updateSetting);
  const toast = useToast();
  const { t } = useTranslation();
  const saved = settings.faint_text_colors;
  const [draft, setDraft] = useState<{ base: typeof saved; value: FaintTextColors | null } | null>(null);
  const value = draft && draft.base === saved ? draft.value : normalizeFaintTextColors(saved);
  if (draft && draft.base !== saved) setDraft(null);
  const timer = useRef<number | undefined>(undefined);
  const pending = useRef<{ value: FaintTextColors | null } | null>(null);

  useEffect(
    () => () => {
      if (timer.current) window.clearTimeout(timer.current);
      if (pending.current)
        updateSetting('faint_text_colors', pending.current.value).catch((error: unknown) =>
          console.error('Saving text colors failed', error)
        );
    },
    [updateSetting]
  );

  function update(colors: FaintTextColors | null, appearance: unknown = settings.appearance) {
    const next = normalizeFaintTextColors(colors);
    setDraft({ base: saved, value: next });
    applyAppearance({ darkMode, appearance, faintTextColors: next });
    if (timer.current) window.clearTimeout(timer.current);
    pending.current = { value: next };
    timer.current = window.setTimeout(() => {
      pending.current = null;
      updateSetting('faint_text_colors', next).catch((error: unknown) =>
        toast.error(error instanceof Error ? error.message : t('common.error'))
      );
    }, 350);
  }

  return { value, update };
}
