import { useState } from 'react'
import { Palette } from 'lucide-react'
import { useAppearanceEditor } from '../../../../components/Settings/useAppearanceEditor'
import { APPEARANCE_SCHEMES } from '../../../../theme/schemes'
import { MSetSegments } from '../../settings/MSettingsUi'
import { ChevronRight, FileDown, Settings, Settings2, Sparkles } from 'lucide-react'
import type { LucideIcon } from 'lucide-react'
import MSheet from '../../../components/MSheet'
import type { MTripSheetsProps } from '../MTripShell'
import { dockTabIds } from '../dockTabs'
import { useTranslation } from '../../../../i18n'
import { useAssistantAsk } from '../../../../components/Assistant/useAssistantAsk'
import { useAssistantHints } from '../../../../components/Assistant/useAssistantHints'

/** Demo tile tints per legacy tab id; plugins share the files neutral. */
const TILE_COLORS: Record<string, string> = {
  roadtrip: '#0a84ff',
  transports: '#4A7DDB',
  buchungen: '#9B5DE5',
  listen: '#2FA9A0',
  finanzplan: '#E8A33D',
  dateien: '#68686F',
  collab: '#EC4899',
  journal: '#C2410C',
}

/**
 * "Mehr" dock-overflow sheet: bottom-anchored panel above the dock with a
 * transparent scrim. Grid of the trip sections that did not fit the dock
 * (files/collab/plugins, with short stats) plus the share/export/settings rows.
 */
export default function MMehrSheet({ planner, shell }: MTripSheetsProps) {
  const { t } = useTranslation()
  const [appearance, setAppearance] = useState(false)
  const open = shell.sheet?.id === 'mehr'
  const canEditTrip = planner.can('trip_edit', planner.trip)
  const assistant = useAssistantAsk(planner.tripId)
  // Warnings not shown yet turn the tile's line into a count; the dock gets no dot.
  const hints = useAssistantHints(planner.tripId, { withStays: false })

  // Derived from the same priority list the dock seats itself from, so a section
  // can never show up in both places at once.
  const mobileTabs = planner.TRIP_TABS.filter(tab => !tab.desktopOnly)
  const seated = dockTabIds(new Set(mobileTabs.map(tab => tab.id)))
  const gridTabs = mobileTabs.filter(tab => !seated.has(tab.id))

  const tileStat = (id: string): string | null => {
    if (id === 'dateien') {
      return t('mobileTrip.statDocuments', { count: planner.files.filter(f => !f.deleted_at).length })
    }
    if (id === 'collab') {
      return t('mobileTrip.statPeople', { count: planner.tripMembers.length })
    }
    return null
  }

  const openSection = (id: string) => {
    shell.closeSheet()
    shell.setTrTab(id)
  }

  const actions: { id: string; icon: LucideIcon; label: string; go: () => void }[] = [
    { id: 'appearance', icon: Palette, label: t('settings.tabs.appearance'), go: () => setAppearance(true) },
    { id: 'members', icon: Settings2, label: t('trip.settings.title'), go: () => shell.openSheet('members') },
    { id: 'export', icon: FileDown, label: t('mobileTrip.export'), go: () => shell.openSheet('export') },
    ...(canEditTrip
      ? [{ id: 'tripedit', icon: Settings, label: t('dashboard.editTrip'), go: () => shell.openSheet('tripedit') }]
      : []),
  ]

  if (appearance && open) return (
    <MSheet open material="opaque" onClose={() => { setAppearance(false); shell.closeSheet() }} variant="bottom" ariaLabel={t('settings.tabs.appearance')}>
      <QuickAppearance onBack={() => setAppearance(false)} />
    </MSheet>
  )

  return (
    <MSheet open={open} onClose={shell.closeSheet} variant="bottom" dimTransparent ariaLabel={t('mobileTrip.more')}>
      <div className="overflow-y-auto p-[10px]">
        {/* The assistant leads the sheet: the one way into it on the phone besides "Ask" on a place. */}
        {assistant.available && (
          <button
            type="button"
            onClick={() => {
              shell.closeSheet()
              hints.markWarnsSeen()
              assistant.open()
            }}
            className="mb-2 flex w-full items-center gap-[13px] rounded-[18px] bg-[color:var(--m-ic)] px-4 py-[14px] text-start"
          >
            <div className="flex h-[38px] w-[38px] flex-none items-center justify-center rounded-[11px] bg-m-act text-m-actfg">
              <Sparkles size={19} strokeWidth={1.9} />
            </div>
            <div className="min-w-0 flex-1">
              <div className="truncate text-body font-bold">{t('assistant.mobile.tile')}</div>
              <div className="truncate text-caption text-m-muted">
                {hints.unseenWarn > 0
                  ? t('assistant.mobile.tileHints', { count: hints.unseenWarn })
                  : t('assistant.mobile.tileHint')}
              </div>
            </div>
            <ChevronRight size={16} strokeWidth={2} className="flex-none text-m-faint" />
          </button>
        )}
        {gridTabs.length > 0 && (
          <div className="grid grid-cols-2 gap-2">
            {gridTabs.map(tab => {
              const Icon = tab.icon
              const color = TILE_COLORS[tab.id] ?? TILE_COLORS.dateien
              const stat = tileStat(tab.id)
              return (
                <button
                  key={tab.id}
                  type="button"
                  onClick={() => openSection(tab.id)}
                  className="rounded-[18px] bg-[color:var(--m-ic)] px-4 pb-[15px] pt-[14px] text-start"
                >
                  <div
                    className="flex h-[38px] w-[38px] items-center justify-center rounded-[11px]"
                    style={{ background: `${color}22`, color }}
                  >
                    {Icon && <Icon size={19} strokeWidth={1.9} />}
                  </div>
                  <div className="mt-3 truncate text-[0.90625rem] font-bold">{tab.label}</div>
                  {stat && <div className="truncate font-geist text-[0.65625rem] text-m-muted">{stat}</div>}
                </button>
              )
            })}
          </div>
        )}

        <div className={`flex flex-col gap-2 ${gridTabs.length > 0 ? 'mt-2' : ''}`}>
          {actions.map(action => (
            <button
              key={action.id}
              type="button"
              onClick={action.go}
              className="flex w-full items-center gap-[13px] rounded-[18px] bg-[color:var(--m-ic)] px-4 py-[14px] text-start"
            >
              <div className="flex h-[34px] w-[34px] flex-none items-center justify-center rounded-[10px] bg-[color:var(--m-ic)]">
                <action.icon size={17} strokeWidth={1.9} />
              </div>
              <span className="min-w-0 flex-1 truncate text-[0.875rem] font-semibold">{action.label}</span>
              <ChevronRight size={16} strokeWidth={2} className="flex-none text-m-faint" />
            </button>
          ))}
        </div>
      </div>
    </MSheet>
  )
}

function QuickAppearance({ onBack }: { onBack: () => void }) {
  const { t } = useTranslation()
  const { cfg, update, darkMode, setMode, isDark } = useAppearanceEditor()
  const mode = darkMode === true || darkMode === 'dark' ? 'dark' : darkMode === 'auto' ? 'auto' : 'light'
  return (
    <div className="trip-appearance overflow-y-auto p-4 text-m-ink">
      <div className="flex items-center justify-between">
        <h2 className="text-title font-bold">{t('settings.tabs.appearance')}</h2>
        <button type="button" className="px-3 font-semibold" onClick={onBack}>{t('common.back')}</button>
      </div>
      <h3 className="my-2 text-body font-semibold">{t('settings.colorMode')}</h3>
      <MSetSegments value={mode} onChange={value => void setMode(value)} options={[
        { value: 'light', label: t('settings.light') },
        { value: 'dark', label: t('settings.dark') },
        { value: 'auto', label: t('settings.auto') },
      ]} />
      <h3 className="my-2 text-body font-semibold">{t('settings.appearance.textSize')} · {Math.round(cfg.fontScale * 100)}%</h3>
      <MSetSegments value={String(cfg.fontScale)} onChange={value => update({ fontScale: Number(value) })}
        options={[0.9, 1, 1.1, 1.2].map(n => ({ value: String(n), label: Math.round(n * 100) + '%' }))} />
      <h3 className="my-2 text-body font-semibold">{t('settings.appearance.scheme')}</h3>
      <div className="grid grid-cols-2 gap-2">
        {APPEARANCE_SCHEMES.map(s => (
          <button key={s.id} type="button" aria-pressed={cfg.schemeId === s.id} onClick={() => update({ schemeId: s.id })}
            className={cfg.schemeId === s.id ? 'flex items-center gap-2 rounded-xl bg-m-act px-3 font-bold text-m-actfg' : 'flex items-center gap-2 rounded-xl bg-[color:var(--m-ic)] px-3'}>
            <span aria-hidden="true" className="h-4 w-4 rounded-full" style={{ background: isDark ? s.swatch.dark : s.swatch.light }} />
            {t('settings.appearance.scheme.' + s.id)}
            {cfg.schemeId === s.id && <span aria-hidden="true">✓</span>}
          </button>
        ))}
      </div>
    </div>
  )
}
