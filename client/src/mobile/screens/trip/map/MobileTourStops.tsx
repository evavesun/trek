import { useMemo, useState } from 'react'
import { ArrowDown, ArrowUp, ChevronDown, ChevronUp, X } from 'lucide-react'
import MSheet from '../../../components/MSheet'
import { useAuthStore } from '../../../../store/authStore'
import type { TourMapFocus } from '../../../../pages/tripPlanner/useTourMapFocus'
import type { Place } from '../../../../types'

type Stop = TourMapFocus['stops'][number]

export function useMobileStopOrder(tripId: number, original: TourMapFocus | null | undefined) {
  const userId = useAuthStore(s => s.user?.id)
  const storageKey = ['trek-stop-order', userId, tripId, original?.placeId, original?.assignmentId].join(':')
  const source = original?.stops
  const [revision, refresh] = useState(0)
  const [failed, setFailed] = useState(false)
  const sorted = useMemo(() => {
    if (!source?.length) return null
    try {
      const raw = localStorage.getItem(storageKey)
      if (!raw) return null
      const { ids, base } = JSON.parse(raw)
      if (!Array.isArray(ids) || ids.length !== source.length || new Set(ids).size !== ids.length ||
          base !== JSON.stringify(source.map(s => [s.id, s.lat, s.lng]))) return null
      const byId = new Map(source.map(s => [s.id, s]))
      if (!ids.every(id => byId.has(id))) return null
      return ids.map((id, i) => ({ ...byId.get(id)!, label: String(i + 1) }))
    } catch { return null }
  }, [source, storageKey, revision])
  const focus = useMemo(() => {
    if (!original || !sorted) return original
    return { ...original, stops: sorted, route: [], routeColors: [],
      selectedStop: sorted.find(p => p.id === original.selectedStop?.id) ?? null,
      focusPoints: sorted.map(p => [p.lat, p.lng] as [number, number]) }
  }, [original, sorted])
  function save(stops: Stop[]) {
    if (!source) return
    try {
      if (!stops.length || stops.every((s, i) => s.id === source[i]?.id)) localStorage.removeItem(storageKey)
      else localStorage.setItem(storageKey, JSON.stringify({
        base: JSON.stringify(source.map(s => [s.id, s.lat, s.lng])), ids: stops.map(s => s.id),
      }))
      setFailed(false)
      refresh(n => n + 1)
    } catch { setFailed(true) }
  }
  return { focus, changed: !!sorted, save, failed }
}

export function MobileTourStops({ focus, places, zh, select, inspect, changed, save, failed }: {
  focus: TourMapFocus; places: Place[]; zh: boolean; select: (id: string) => void
  inspect: (id: number) => void; changed: boolean; save: (stops: Stop[]) => void; failed: boolean
}) {
  const [open, setOpen] = useState(false)
  const [editing, setEditing] = useState(false)
  const [expanded, setExpanded] = useState<string | null>(null)
  const { stops } = focus
  const title = zh ? '站點清單' : 'Stops'
  const close = () => { setOpen(false); setEditing(false) }
  function move(i: number, offset: number) {
    const next = [...stops]
    next.splice(i + offset, 0, ...next.splice(i, 1))
    save(next)
  }
  return (
    <>
      <button type="button" onClick={() => { setExpanded(focus.selectedStop?.id ?? null); setOpen(true) }}
        className="pointer-events-auto mt-2 min-h-11 rounded-full bg-m-act px-4 text-[14px] font-bold text-m-actfg shadow-md">
        {title} · {stops.length} {changed && (zh ? ' · 自訂順序' : ' · Custom')}
      </button>
      <MSheet open={open} onClose={close} variant="bottom" material="opaque" ariaLabel={title}>
        <div className="flex shrink-0 items-center gap-2 px-4 pb-2 pt-5 text-m-ink">
          <h2 className="min-w-0 flex-1 break-words text-[17px] font-bold">{focus.name}</h2>
          {stops.length > 1 && <button type="button" className="min-h-11 shrink-0 rounded-xl bg-m-act px-3 text-[15px] font-bold text-m-actfg"
            onClick={() => setEditing(v => !v)}>{editing ? (zh ? '完成' : 'Done') : (zh ? '排序' : 'Reorder')}</button>}
          <button type="button" className="grid h-11 w-11 shrink-0 place-items-center" aria-label={zh ? '關閉' : 'Close'} onClick={close}><X size={20} /></button>
        </div>
        <div className="min-h-0 overflow-y-auto overscroll-contain px-4 pb-4 text-m-ink">
          {(editing || changed) && <p className="text-[14px] leading-relaxed text-m-muted">
            {zh ? '順序只存於此裝置。改序後會隱藏原路線，仍可逐站導航。' : 'Order is local to this device. Reordering hides the original route. Navigate one stop at a time.'}
            {changed && <button type="button" className="min-h-11 font-bold text-m-ink underline" onClick={() => save([])}>{zh ? '還原原順序' : 'Reset order'}</button>}
          </p>}
          {failed && <p role="alert">{zh ? '無法儲存，請檢查瀏覽器儲存空間。' : 'Could not save order.'}</p>}
          <ol>
            {stops.map((stop, i) => {
              const linked = places.find(p => p.id === stop.linkedPlaceId)
              const active = expanded === stop.id
              const Arrow = active ? ChevronUp : ChevronDown
              return <li key={stop.id} className="border-b border-[color:var(--m-rowbr)] py-1">
                <div className="flex items-center">
                  <button type="button" aria-expanded={active} className="flex min-h-12 min-w-0 flex-1 items-center gap-2 py-2 text-start"
                    onClick={() => setExpanded(active ? null : stop.id)}>
                    <span className="grid h-7 w-7 shrink-0 place-items-center rounded-full bg-m-act text-[14px] font-bold text-m-actfg">{stop.label}</span>
                    <span className="min-w-0 flex-1 text-[16px] font-semibold leading-snug [overflow-wrap:anywhere]">{stop.name}</span>
                    {!editing && <Arrow size={16} className="shrink-0" />}
                  </button>
                  {editing && [-1, 1].map(delta => {
                    const Icon = delta < 0 ? ArrowUp : ArrowDown
                    const label = delta < 0 ? (zh ? '上移' : 'Move up') : (zh ? '下移' : 'Move down')
                    return <button type="button" key={delta} disabled={!stops[i + delta]} aria-label={label + ' ' + stop.name}
                      onClick={() => move(i, delta)} className="grid h-11 w-11 shrink-0 place-items-center disabled:opacity-25"><Icon size={19} /></button>
                  })}
                </div>
                {active && <div className="ps-9 text-[15px] leading-relaxed [overflow-wrap:anywhere]">
                  <p>{linked?.address || [stop.lat.toFixed(6), stop.lng.toFixed(6)].join(', ')}</p>
                  {!!stop.stay && <p>{zh ? '停留 ' : 'Stay '}{stop.stay}{zh ? ' 分鐘' : ' min'}</p>}
                  {stop.hours && <p>{stop.hours}</p>}
                  {linked?.phone && <p>{linked.phone}</p>}
                  {linked?.description && <p className="whitespace-pre-wrap">{linked.description}</p>}
                  {linked?.notes && <p className="whitespace-pre-wrap">{linked.notes}</p>}
                  <div className="flex flex-wrap gap-3 font-semibold">
                    <button type="button" className="min-h-11 underline" onClick={() => { select(stop.id); close() }}>{zh ? '地圖定位' : 'Show on map'}</button>
                    {linked && <button type="button" className="min-h-11 underline" onClick={() => { close(); inspect(linked.id) }}>{zh ? '地點詳情' : 'Place details'}</button>}
                  </div>
                </div>}
              </li>
            })}
          </ol>
        </div>
      </MSheet>
    </>
  )
}
