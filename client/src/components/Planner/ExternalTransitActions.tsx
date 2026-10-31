import { PencilLine } from 'lucide-react'
import GoogleMapsRouteButton from './GoogleMapsRouteButton'
import { useTranslation } from '../../i18n'
import { externalTransitUrl, type ManualTransitDraft } from './externalTransit'
import type { PickedPlace } from './TransitSearchPanel'

interface Props {
  from: PickedPlace | null
  to: PickedPlace | null
  dayId: number
  time: string
  onManualRecord?: (draft: ManualTransitDraft) => void
}

export default function ExternalTransitActions({ from, to, dayId, time, onManualRecord }: Props) {
  const { t } = useTranslation()
  const url = externalTransitUrl(from, to)
  const buttonClass = 'flex min-h-11 w-full items-center justify-center gap-2 rounded-xl px-3 py-3 text-center text-sm font-semibold'
  return (
    <section aria-label={t('transit.external.title')} className="flex flex-col gap-3 rounded-2xl border border-edge bg-surface-secondary p-4">
      <p className="text-sm text-content-muted">{t('transit.external.hint')}</p>
      {url ? (
        <GoogleMapsRouteButton url={url} />
      ) : (
        <button type="button" disabled className={`${buttonClass} bg-accent text-accent-text opacity-50`}>{t('transit.external.open')}</button>
      )}
      {!url && <p className="text-xs text-content-faint">{t('transit.external.pick')}</p>}
      {onManualRecord && (
        <button type="button" disabled={!url} className={`${buttonClass} border border-edge bg-surface-card text-content disabled:opacity-50`}
          onClick={() => { if (url && from && to) onManualRecord({ from, to, dayId, time, reference: `${t('transit.external.reference')} ${url}` }) }}>
          <PencilLine size={16} className="shrink-0" />{t('transit.external.record')}
        </button>
      )}
      <p className="text-xs leading-relaxed text-content-faint">{t('transit.external.saveHint')}</p>
    </section>
  )
}
