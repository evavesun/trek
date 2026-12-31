import { ArrowDown, ArrowUp, ChevronDown, ChevronUp, X } from 'lucide-react';
import { useState } from 'react';
import type { TourMapFocus } from '../../../../components/Tours/useTourMapFocus';
import type { Place } from '../../../../types';
import MSheet from '../../../components/MSheet';

type Stop = TourMapFocus['stops'][number];

export function MobileTourStops({
  focus,
  places,
  zh,
  select,
  inspect,
  changed,
  save,
  failed,
}: {
  focus: TourMapFocus;
  places: Place[];
  zh: boolean;
  select: (id: string) => void;
  inspect: (id: number) => void;
  changed: boolean;
  save: (stops: Stop[]) => void;
  failed: boolean;
}) {
  const [open, setOpen] = useState(false);
  const [editing, setEditing] = useState(false);
  const [expanded, setExpanded] = useState<string | null>(null);
  const { stops } = focus;
  const title = zh ? '站點清單' : 'Stops';
  const close = () => {
    setOpen(false);
    setEditing(false);
  };
  function move(i: number, offset: number) {
    const next = [...stops];
    next.splice(i + offset, 0, ...next.splice(i, 1));
    save(next);
  }
  return (
    <>
      <button
        type="button"
        onClick={() => {
          setExpanded(focus.selectedStop?.id ?? null);
          setOpen(true);
        }}
        className="pointer-events-auto mt-2 min-h-11 rounded-full bg-m-act px-4 text-body font-bold text-m-actfg shadow-md"
      >
        {title} · {stops.length} {changed && (zh ? ' · 自訂順序' : ' · Custom')}
      </button>
      <MSheet open={open} onClose={close} variant="bottom" material="opaque" ariaLabel={title}>
        <div className="flex shrink-0 items-center gap-2 px-4 pb-2 pt-5 text-m-ink">
          <h2 className="min-w-0 flex-1 break-words text-subtitle font-bold">{focus.name}</h2>
          {stops.length > 1 && (
            <button
              type="button"
              className="min-h-11 shrink-0 rounded-xl bg-m-act px-3 text-body font-bold text-m-actfg"
              onClick={() => setEditing((v) => !v)}
            >
              {editing ? (zh ? '完成' : 'Done') : zh ? '排序' : 'Reorder'}
            </button>
          )}
          <button
            type="button"
            className="grid h-11 w-11 shrink-0 place-items-center"
            aria-label={zh ? '關閉' : 'Close'}
            onClick={close}
          >
            <X size={20} />
          </button>
        </div>
        <div className="min-h-0 overflow-y-auto overscroll-contain px-4 pb-4 text-m-ink">
          {(editing || changed) && (
            <p className="text-body leading-relaxed text-m-muted">
              {zh
                ? '順序只存於此裝置。改序後會隱藏原路線，仍可逐站導航。'
                : 'Order is local to this device. Reordering hides the original route. Navigate one stop at a time.'}
              {changed && (
                <button type="button" className="min-h-11 font-bold text-m-ink underline" onClick={() => save([])}>
                  {zh ? '還原原順序' : 'Reset order'}
                </button>
              )}
            </p>
          )}
          {failed && <p role="alert">{zh ? '無法儲存，請檢查瀏覽器儲存空間。' : 'Could not save order.'}</p>}
          <ol>
            {stops.map((stop, i) => {
              const linked = places.find((p) => p.id === stop.linkedPlaceId);
              const active = expanded === stop.id;
              const Arrow = active ? ChevronUp : ChevronDown;
              return (
                <li key={stop.id} className="border-b border-[color:var(--m-rowbr)] py-1">
                  <div className="flex items-center">
                    <button
                      type="button"
                      aria-expanded={active}
                      className="flex min-h-12 min-w-0 flex-1 items-center gap-2 py-2 text-start"
                      onClick={() => setExpanded(active ? null : stop.id)}
                    >
                      <span className="grid h-7 w-7 shrink-0 place-items-center rounded-full bg-m-act text-body font-bold text-m-actfg">
                        {stop.label}
                      </span>
                      <span className="min-w-0 flex-1 text-subtitle font-semibold leading-snug [overflow-wrap:anywhere]">
                        {stop.name}
                      </span>
                      {!editing && <Arrow size={16} className="shrink-0" />}
                    </button>
                    {editing &&
                      [-1, 1].map((delta) => {
                        const Icon = delta < 0 ? ArrowUp : ArrowDown;
                        const label = delta < 0 ? (zh ? '上移' : 'Move up') : zh ? '下移' : 'Move down';
                        return (
                          <button
                            type="button"
                            key={delta}
                            disabled={!stops[i + delta]}
                            aria-label={label + ' ' + stop.name}
                            onClick={() => move(i, delta)}
                            className="grid h-11 w-11 shrink-0 place-items-center disabled:opacity-25"
                          >
                            <Icon size={19} />
                          </button>
                        );
                      })}
                  </div>
                  {active && (
                    <div className="ps-9 text-body leading-relaxed [overflow-wrap:anywhere]">
                      <p>{linked?.address || [stop.lat.toFixed(6), stop.lng.toFixed(6)].join(', ')}</p>
                      {!!stop.stay && (
                        <p>
                          {zh ? '停留 ' : 'Stay '}
                          {stop.stay}
                          {zh ? ' 分鐘' : ' min'}
                        </p>
                      )}
                      {stop.hours && <p>{stop.hours}</p>}
                      {linked?.phone && <p>{linked.phone}</p>}
                      {linked?.description && <p className="whitespace-pre-wrap">{linked.description}</p>}
                      {linked?.notes && <p className="whitespace-pre-wrap">{linked.notes}</p>}
                      <div className="flex flex-wrap gap-3 font-semibold">
                        <button
                          type="button"
                          className="min-h-11 underline"
                          onClick={() => {
                            select(stop.id);
                            close();
                          }}
                        >
                          {zh ? '地圖定位' : 'Show on map'}
                        </button>
                        {linked && (
                          <button
                            type="button"
                            className="min-h-11 underline"
                            onClick={() => {
                              close();
                              inspect(linked.id);
                            }}
                          >
                            {zh ? '地點詳情' : 'Place details'}
                          </button>
                        )}
                      </div>
                    </div>
                  )}
                </li>
              );
            })}
          </ol>
        </div>
      </MSheet>
    </>
  );
}
