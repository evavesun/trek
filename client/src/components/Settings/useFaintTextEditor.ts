import { useEffect, useRef, useState } from 'react'
import { useSettingsStore } from '../../store/settingsStore'
import { applyAppearance } from '../../theme/applyAppearance'
import { normalizeFaintTextColors, type FaintTextColors } from '../../theme/faintTextColors'
import { useToast } from '../shared/Toast'
import { useTranslation } from '../../i18n'

/** Uses the existing per-account settings API; previews and saves are separate. */
export function useFaintTextEditor() {
  const { settings, updateSetting } = useSettingsStore()
  const toast = useToast()
  const { t } = useTranslation()
  const [value, setValue] = useState(() => normalizeFaintTextColors(settings.faint_text_colors))
  const timer = useRef<number | undefined>(undefined)
  const pending = useRef<{ value: FaintTextColors | null } | null>(null)

  useEffect(() => { setValue(normalizeFaintTextColors(settings.faint_text_colors)) }, [settings.faint_text_colors])
  useEffect(() => () => {
    if (timer.current) window.clearTimeout(timer.current)
    if (pending.current) updateSetting('faint_text_colors', pending.current.value).catch(() => {})
  }, [updateSetting])

  function update(colors: FaintTextColors | null, appearance: unknown = settings.appearance) {
    const next = normalizeFaintTextColors(colors)
    setValue(next)
    applyAppearance({ darkMode: settings.dark_mode, appearance, faintTextColors: next })
    if (timer.current) window.clearTimeout(timer.current)
    pending.current = { value: next }
    timer.current = window.setTimeout(() => {
      pending.current = null
      updateSetting('faint_text_colors', next).catch((error: unknown) =>
        toast.error(error instanceof Error ? error.message : t('common.error')))
    }, 350)
  }

  return { value, update }
}
