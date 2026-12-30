import { Bus, Clock, TrainFront } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { useAuthStore } from '../../store/authStore';
import { useTripStore } from '../../store/tripStore';
import { readManualTransit, manualTimeMinutes } from '../../utils/manualTransit';
import type { Assignment, Reservation } from '../../types';

type Leg = {
  next?: number;
  destination?: string;
  mode: string;
  minutes: string;
  configured?: boolean;
  note: string;
  links: { name: string; url: string }[];
  url: string;
};
function snapshot({ next, destination, mode, minutes, configured, note, links, url }: Leg): Leg {
  return { next, destination, mode, minutes, configured, note, links, url };
}
function hasData(v: Leg) {
  return Boolean(v.note || v.links?.length || v.minutes || v.url || v.mode);
}
function resolveLeg(old: Row | undefined, next: number | undefined, all: Assignment[]) {
  if (!old || !next) return;
  const match = [old, ...(old.history ?? [])].find((v) => v.next === next);
  if (match) return { ...snapshot(match), warning: '' };
  if (!hasData(old)) return;
  const name = old.destination || all.find((a) => a.id === old.next)?.place?.name || '原目的地';
  return { ...snapshot(old), warning: '下一站已變更，以下是前往「' + name + '」的舊資料，請確認後再套用。' };
}
type Row = {
  history?: Leg[];
  destination?: string;
  warning?: string;
  id: number;
  next?: number;
  name: string;
  arrival: string;
  departure: string;
  stay: string;
  configured?: boolean;
  minutes: string;
  mode: string;
  url: string;
  note: string;
  links: { name: string; url: string }[];
  lastArrival?: string;
  lastDeparture?: string;
};
const modes = ['大眾運輸', '巴士', '步行', '開車', '騎自行車'];
const mins = (v: string) => (v ? Number(v.slice(0, 2)) * 60 + Number(v.slice(3, 5)) : null);
const clock = (n: number | null) =>
  n == null ? '' : String(Math.floor(n / 60)).padStart(2, '0') + ':' + String(n % 60).padStart(2, '0');
function referenceUrl(value: string) {
  try {
    const u = new URL(value);
    return ['https:', 'http:'].includes(u.protocol) && !u.username && !u.password ? u.href : '';
  } catch {
    return '';
  }
}
export function mapsLink(value: string) {
  try {
    const u = new URL(value.trim());
    return u.protocol === 'https:' &&
      !u.username &&
      !u.password &&
      !u.port &&
      (['maps.app.goo.gl', 'maps.google.com', 'maps.google.com.tw', 'maps.google.co.jp'].includes(u.hostname) ||
        (u.hostname === 'goo.gl' && u.pathname.startsWith('/maps/')) ||
        (/^(www\.)?google\.(com|com\.tw|co\.jp)$/.test(u.hostname) && /^\/maps(\/|$)/.test(u.pathname)))
      ? u.href
      : '';
  } catch {
    return '';
  }
}
export function calculateDay(rows: Pick<Row, 'arrival' | 'departure' | 'stay' | 'minutes'>[]) {
  let next: number | null = null;
  return rows.map((r, i) => {
    const arrival: number | null = mins(r.arrival) ?? next;
    const departure: number | null = mins(r.departure) ?? (arrival == null ? null : arrival + Number(r.stay));
    let error = '';
    if (arrival != null && next != null && arrival < next) error = '抵達時間早於上一段車程結束';
    if (arrival != null && departure != null && departure < arrival) error = '出發時間早於抵達時間';
    next = departure != null && r.minutes !== '' && i + 1 < rows.length ? departure + Number(r.minutes) : null;
    if ([arrival, departure, next].some((n) => n != null && n >= 1440)) error = '已跨日，請改排到隔天';
    return { arrival: clock(arrival), departure: clock(departure), error };
  });
}
function read(key: string): Row[] {
  try {
    const rows = JSON.parse(localStorage.getItem(key) || '[]');
    return Array.isArray(rows) ? rows : [];
  } catch {
    return [];
  }
}
const roads: Record<string, string> = { driving: '開車', walking: '步行', cycling: '騎自行車' };
export function useTravelPlan(
  tripId: number | string,
  assignments: Record<string, Assignment[]>,
  applyMode?: (id: number, day: number, mode: string) => void
) {
  const user = useAuthStore((s) => s.user?.id);
  const [draft, setDraft] = useState<{ day: number; id: number; originalMinutes: string; rows: Row[] } | null>(null);
  const key = (day: number) => ['trek-legs-v1', user, tripId, day].join(':');
  function list(day: number) {
    return (assignments?.[String(day)] || [])
      .filter((a) => a.place && a.accommodation_id == null && !a.route_excluded)
      .sort((a, b) => a.order_index - b.order_index);
  }
  function saved(day: number, id: number) {
    const row = read(key(day)).find((r) => r.id === id);
    const all = list(day),
      i = all.findIndex((a) => a.id === id);
    if (i < 0 || !row) return;
    const leg = resolveLeg(row, all[i + 1]?.id, all);
    if (leg && hasData(leg)) return { ...row, ...leg };
  }
  function open(day: number, id: number, estimate: number | undefined, mode: string, source?: Reservation) {
    const all = list(day);
    const index = all.findIndex(a => a.id === id);
    if (index < 0 || (source && !all[index + 1])) return false;
    const previous = read(key(day));
    const rows = all.map((a, i) => {
      const old = previous.find((r) => r.id === a.id);
      const next = all[i + 1]?.id;
      const candidate = resolveLeg(old, next, all);
      const leg = candidate?.warning && id !== a.id ? undefined : candidate;
      const arrival = a.place?.place_time?.slice(0, 5) || '';
      const departure = a.place?.end_time?.slice(0, 5) || '';
      const auto = old && arrival === (old.lastArrival || '') && departure === (old.lastDeparture || '');
      return {
        id: a.id,
        next,
        destination: all[i + 1]?.place?.name,
        warning: leg?.warning,
        name: a.place?.name || '',
        arrival: auto ? old.arrival : arrival,
        departure: auto ? old.departure : departure,
        lastArrival: old?.lastArrival,
        lastDeparture: old?.lastDeparture,
        stay: auto ? old.stay : '',
        mode: (id === a.id && mode) || leg?.mode || '',
        configured: leg?.configured,
        minutes:
          leg?.minutes ||
          (!leg?.configured && id === a.id && estimate && estimate > 0 ? String(Math.ceil(estimate / 60)) : ''),
        note: leg?.note ?? '',
        links: leg?.links ?? [],
        url: leg?.url || '',
      };
    });
    const active = rows.find((row) => row.id === id)!;
    if (source) {
      const data = readManualTransit(source);
      if (!data || (data.to_assignment_id != null && data.to_assignment_id !== active.next)) return false;
      const minutes = data.duration_minutes ?? manualTimeMinutes(source.reservation_time, source.reservation_end_time);
      active.minutes = minutes == null ? '' : String(Math.round(minutes));
      active.departure = source.reservation_time?.match(/(?:^|T| )(\d{2}:\d{2})/)?.[1] || active.departure;
      const notes = source.notes || '';
      const url = notes.match(/https:\/\/www\.google\.com\/maps\/dir\/\?api=1\S*/)?.[0];
      active.url = url && mapsLink(url) ? url : '';
      active.note = notes.replace(active.url, '').trim();
      active.links = [];
      active.warning = '已帶入交通紀錄。儲存後每日行程會優先使用本機設定，交通頁的原紀錄會保留。';
    }
    const originalMinutes = active.warning
      ? ''
      : (resolveLeg(
          previous.find((row) => row.id === id),
          active.next,
          all
        )?.minutes ?? '');
    setDraft({ day, id, rows, originalMinutes });
    return true;
  }
  function options(day: number, id: number, estimate?: number) {
    if (!list(day).some((a) => a.id === id)) return [];
    return [
      { label: '大眾運輸', icon: TrainFront, onClick: () => open(day, id, estimate, '大眾運輸') },
      { label: '巴士', icon: Bus, onClick: () => open(day, id, estimate, '巴士') },
      { label: '交通時間與停留設定', icon: Clock, onClick: () => open(day, id, estimate, '') },
    ];
  }
  function reset(day: number, id: number) {
    const rows = read(key(day));
    if (rows.length)
      localStorage.setItem(
        key(day),
        JSON.stringify(
          rows.map((r) => {
            const all = list(day),
              next = all[all.findIndex((a) => a.id === id) + 1]?.id;
            if (r.id !== id || !next) return r;
            const clear = (v: Leg) => (v.next === next ? { ...v, mode: '', minutes: '' } : v);
            return { ...r, ...clear(r), history: r.history?.map(clear) };
          })
        )
      );
  }
  return {
    saved,
    options,
    openTransit(day: number, id: number, source?: Reservation) {
      return open(day, id, undefined, '大眾運輸', source);
    },
    openRoad(day: number, id: number, mode: string | null, estimate?: number) {
      const all = list(day);
      const index = all.findIndex((a) => a.id === id);
      if (!mode || !Object.prototype.hasOwnProperty.call(roads, mode) || index < 0 || !all[index + 1]) return false;
      open(day, id, estimate, roads[mode]);
      return true;
    },
    reset,
    dialog: draft && (
      <ScheduleEditor
        {...draft}
        applyMode={applyMode}
        storageKey={key(draft.day)}
        tripId={tripId}
        close={() => setDraft(null)}
      />
    ),
  };
}
function ScheduleEditor({
  applyMode,
  day,
  id,
  rows: initial,
  originalMinutes,
  storageKey,
  tripId,
  close,
}: {
  applyMode?: (id: number, day: number, mode: string) => void;
  day: number;
  id: number;
  originalMinutes: string;
  rows: Row[];
  storageKey: string;
  tripId: number | string;
  close: () => void;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  const [rows, setRows] = useState(initial);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState('');
  const times = calculateDay(rows);
  useEffect(() => {
    const el = dialog.current!;
    if (typeof el.showModal === 'function') el.showModal();
    else el.setAttribute('open', '');

    return () => el.close?.();
  }, []);
  const i = rows.findIndex((row) => row.id === id);
  const r = rows[i],
    t = times[i];
  const [duration, setDuration] = useState(() => ({
    hours: Number(r.minutes) >= 60 ? String(Math.floor(Number(r.minutes) / 60)) : '',
    minutes: r.minutes ? String(Number(r.minutes) % 60) : '',
  }));
  function updateDuration(change: Partial<typeof duration>) {
    const next = { ...duration, ...change };
    setDuration(next);
    patch({ minutes: next.hours || next.minutes ? String(Number(next.hours) * 60 + Number(next.minutes)) : '' });
  }
  const links = r.links.filter((l) => l.name.trim() || l.url);
  const before = calculateDay(initial.map((row) => (row.id === id ? { ...row, minutes: originalMinutes } : row)));
  const affected = (j: number) =>
    j === i ||
    (j > i &&
      (times[j].arrival !== before[j].arrival ||
        times[j].departure !== before[j].departure ||
        times[j].error !== before[j].error));
  function patch(change: Partial<Row>) {
    setRows((old) => old.map((v, j) => (i === j ? { ...v, ...change } : v)));
    setMessage('');
  }
  async function save() {
    if (busy) return;
    const conflict = times.findIndex((time, j) => affected(j) && time.error);
    if (conflict >= 0) return setMessage(rows[conflict].name + '：' + times[conflict].error);
    if (r.url && !mapsLink(r.url)) return setMessage('請確認 Google 地圖網址');
    if (links.some((l) => !l.name.trim() || !referenceUrl(l.url)))
      return setMessage('請填寫參考名稱與完整的 http 或 https 網址');
    setBusy(true);
    try {
      const store = useTripStore.getState();
      const all = store.assignments[String(day)] || [];
      const updated = read(storageKey);
      const start = i;
      for (const [i, r] of rows.entries()) {
        if (!affected(i)) continue;

        const index = updated.findIndex((v) => v.id === r.id);
        const slot = index < 0 ? updated.length : index;
        const old = updated[slot];
        const history = old
          ? [old, ...(old.history ?? [])]
              .filter((v) => v.next && v.next !== r.next && (hasData(v) || v.configured))
              .map(snapshot)
          : [];
        const current =
          i === start
            ? { ...r, warning: undefined, history, configured: true, links, note: r.note.trim() }
            : old
              ? { ...r, ...snapshot(old), history: old.history, warning: undefined }
              : r;
        updated[slot] = current;
        const a = all.find((a) => a.id === r.id);
        if (!a || r.id < 0) throw Error();
        const t = times[i];
        const end = r.departure || Number(r.stay) > 0 ? t.departure : '';
        if (!t.arrival && !end && !r.lastArrival && !r.lastDeparture) continue;
        if ((a.place?.place_time?.slice(0, 5) || '') !== t.arrival || (a.place?.end_time?.slice(0, 5) || '') !== end)
          await store.setAssignmentTimes(tripId, day, r.id, { place_time: t.arrival || null, end_time: end || null });
        updated[slot] = { ...current, lastArrival: t.arrival, lastDeparture: end };
      }
      localStorage.setItem(storageKey, JSON.stringify(updated));
      const profile = Object.keys(roads).find((key) => roads[key] === r.mode);
      if (profile) applyMode?.(id, day, profile);
      close();
    } catch {
      setBusy(false);
      setMessage('未全部儲存，部分時間可能已更新。請檢查連線和瀏覽器儲存空間後重試。');
    }
  }
  const field = 'block w-full min-w-0 rounded-lg bg-surface-secondary px-2 py-2 text-[16px] text-content';
  return (
    <dialog
      ref={dialog}
      onCancel={(e) => {
        e.preventDefault();
        if (!busy) close();
      }}
      className="m-auto w-[min(94vw,600px)] rounded-2xl bg-surface-card p-0 text-content shadow-xl backdrop:bg-black/50"
    >
      <form
        className="flex max-h-[88dvh] flex-col"
        onSubmit={(e) => {
          e.preventDefault();
          void save();
        }}
      >
        <header className="p-4">
          <strong className="text-lg">交通與時間安排</strong>
          <p className="text-sm">時間留空會自動往下排。停留留空視為 0 分鐘，車程留空則停止推算。</p>
        </header>
        <div className="overflow-y-auto px-4">
          <fieldset disabled={busy} className="min-w-0 border-t border-edge-faint py-4 text-[14px]">
            <strong className="block text-[16px]">
              {r.name} {rows[i + 1] && ' → ' + rows[i + 1].name}
            </strong>
            {r.warning && (
              <p role="status" className="py-2 font-semibold">
                {r.warning}
              </p>
            )}{' '}
            <p className="my-1 font-semibold text-content-secondary">
              抵達 {t.arrival || '待定'} → 出發 {t.departure || '待定'}
            </p>
            <div className="grid grid-cols-2 gap-2">
              <label>
                固定抵達
                <input
                  type="time"
                  className={field}
                  value={r.arrival}
                  onChange={(e) => patch({ arrival: e.target.value })}
                />
              </label>
              <label>
                停留（分鐘）
                <input
                  type="number"
                  min="0"
                  max="1439"
                  className={field}
                  value={r.stay}
                  onChange={(e) => patch({ stay: e.target.value, departure: '' })}
                />
              </label>
              <label>
                固定出發
                <input
                  type="time"
                  className={field}
                  value={r.departure}
                  onChange={(e) => patch({ departure: e.target.value, stay: '' })}
                />
              </label>
              <button
                type="button"
                className="self-end py-2 underline"
                onClick={() => patch({ arrival: '', departure: '' })}
              >
                改用自動時間
              </button>
            </div>
            {t.error && <p className="text-danger">{t.error}</p>}
            {r.next && (
              <div className="mt-3 grid grid-cols-2 gap-2">
                <label className="col-span-2">
                  前往下一站
                  <select className={field} value={r.mode} onChange={(e) => patch({ mode: e.target.value })}>
                    <option value="">沿用原設定</option>
                    {modes.map((m) => (
                      <option key={m}>{m}</option>
                    ))}
                  </select>
                </label>
                <fieldset className="col-span-2 min-w-0">
                  <legend>預估車程</legend>
                  <div className="grid grid-cols-2 gap-3">
                    <label className="flex items-center gap-2 whitespace-nowrap">
                      <input
                        aria-label="預估車程（小時）"
                        inputMode="numeric"
                        type="number"
                        min="0"
                        max="23"
                        placeholder="0"
                        className={field}
                        value={duration.hours}
                        onChange={(e) => updateDuration({ hours: e.target.value })}
                      />
                      小時
                    </label>
                    <label className="flex items-center gap-2 whitespace-nowrap">
                      <input
                        aria-label="預估車程（分鐘）"
                        inputMode="numeric"
                        type="number"
                        min="0"
                        max="59"
                        placeholder="0"
                        className={field}
                        value={duration.minutes}
                        onChange={(e) => updateDuration({ minutes: e.target.value })}
                      />
                      分鐘
                    </label>
                  </div>
                </fieldset>
                <p className="col-span-2 font-semibold">
                  下一站 {rows[i + 1]?.name} · 抵達 {times[i + 1]?.arrival || '待定'}
                </p>
                <label className="col-span-2">
                  交通備註
                  <textarea
                    className={field}
                    rows={2}
                    placeholder="車次、月台、出口或轉乘提醒"
                    value={r.note}
                    onChange={(e) => patch({ note: e.target.value })}
                  />
                </label>
                <label className="col-span-2">
                  Google 地圖網址
                  <input
                    type="url"
                    className={field}
                    placeholder="https://maps.app.goo.gl/…"
                    value={r.url}
                    onChange={(e) => patch({ url: e.target.value.trim() })}
                  />
                </label>
                {r.url && !mapsLink(r.url) && (
                  <p className="col-span-2 text-danger">請貼上有效的 Google 地圖 HTTPS 連結</p>
                )}
                {r.links.map((link, j) => {
                  function change(value: Partial<typeof link>) {
                    patch({ links: r.links.map((l, k) => (k === j ? { ...l, ...value } : l)) });
                  }
                  return (
                    <div key={j} className="col-span-2 grid min-w-0 gap-2">
                      <div className="flex items-end gap-2">
                        <label className="min-w-0 flex-1">
                          參考名稱 {j + 1}
                          <input
                            className={field}
                            value={link.name}
                            onChange={(e) => change({ name: e.target.value })}
                          />
                        </label>
                        <button
                          type="button"
                          className="p-2 text-danger"
                          aria-label={'移除參考連結 ' + (j + 1)}
                          onClick={() => patch({ links: r.links.filter((_, k) => j !== k) })}
                        >
                          移除
                        </button>
                      </div>
                      <label>
                        參考網址 {j + 1}
                        <input
                          className={field}
                          type="url"
                          placeholder="https://"
                          value={link.url}
                          onChange={(e) => change({ url: e.target.value.trim() })}
                        />
                      </label>
                    </div>
                  );
                })}
                <button
                  type="button"
                  className="col-span-2 py-3 font-semibold text-accent"
                  onClick={() => patch({ links: [...r.links, { name: '', url: '' }] })}
                >
                  ＋ 新增參考連結
                </button>
              </div>
            )}
          </fieldset>
        </div>
        <footer className="p-4 text-sm">
          <p>交通設定、備註和連結只存於此瀏覽器。時間會往後推算。</p>
          {message && <p role="alert">{message}</p>}
          <div className="mt-2 flex justify-end gap-3">
            <button type="button" disabled={busy} onClick={close}>
              取消
            </button>
            <button disabled={busy} className="rounded-xl bg-accent px-4 py-2 text-accent-text">
              {busy ? '儲存中…' : '儲存此段'}
            </button>
          </div>
        </footer>
      </form>
    </dialog>
  );
}
function formatDuration(total: number) {
  const hours = Math.floor(total / 60);
  const minutes = total % 60;
  return [hours ? hours + ' 小時' : '', minutes || !hours ? minutes + ' 分鐘' : ''].filter(Boolean).join(' ');
}
function NoteReader({ row, close }: { row: Row; close: () => void }) {
  const ref = useRef<HTMLDialogElement>(null);
  const [size, setSize] = useState(18);
  useEffect(() => {
    const el = ref.current!;
    if (typeof el.showModal === 'function') el.showModal();
    else el.setAttribute('open', '');
    return () => el.close?.();
  }, []);
  return (
    <dialog
      ref={ref}
      aria-label="交通詳情"
      onCancel={close}
      className="m-auto w-[min(94vw,520px)] rounded-2xl bg-surface-card p-0 text-content shadow-xl backdrop:bg-black/50"
    >
      <div className="flex max-h-[85dvh] flex-col">
        <header className="flex shrink-0 items-center justify-between gap-1 px-3 py-2 text-[16px]">
          <strong>交通詳情</strong>
          <button
            type="button"
            aria-label="縮小文字"
            className="h-11 min-w-11 disabled:opacity-40"
            disabled={size <= 14}
            onClick={() => setSize(size - 2)}
          >
            A−
          </button>
          <button
            type="button"
            aria-label="放大文字"
            className="h-11 min-w-11 text-xl disabled:opacity-40"
            disabled={size >= 32}
            onClick={() => setSize(size + 2)}
          >
            A+
          </button>
          <button type="button" className="h-11 px-2" onClick={close}>
            關閉
          </button>
        </header>
        <div
          className="overflow-y-auto overscroll-contain px-5 pb-6 text-left font-normal"
          style={{ fontSize: size + 'px', lineHeight: 1.7, overflowWrap: 'anywhere' }}
        >
          <strong>
            {row.mode || '交通'} {row.minutes && '約 ' + formatDuration(Number(row.minutes))}
          </strong>
          <p className="mt-3 whitespace-pre-wrap" style={{ fontSize: 'inherit', lineHeight: 'inherit' }}>
            {row.note}
          </p>
          {row.links?.map(
            (link, j) =>
              referenceUrl(link.url) && (
                <a
                  key={j}
                  className="mt-3 block underline"
                  href={referenceUrl(link.url)}
                  target="_blank"
                  rel="noopener noreferrer"
                >
                  {link.name} ↗
                </a>
              )
          )}
        </div>
      </div>
    </dialog>
  );
}
export function LegSummary({
  row,
  edit,
  mobile,
}: {
  mobile?: boolean;
  row: Row;
  edit?: React.MouseEventHandler<HTMLButtonElement>;
}) {
  const [reading, setReading] = useState(false);
  return (
    <div className="flex flex-wrap items-center justify-center gap-3 py-2 text-[14px] font-semibold">
      {row.warning && <p className="w-full px-3 text-sm">{row.warning}</p>}
      <button type="button" disabled={!edit} onClick={edit}>
        {row.mode || '前往下一站'} {row.minutes && '約 ' + formatDuration(Number(row.minutes))}
        {row.departure && ' · ' + row.departure + ' 出發'}
        {edit && ' ▾'}
      </button>
      {mapsLink(row.url) && (
        <a className="underline" target="_blank" rel="noopener noreferrer" href={mapsLink(row.url)}>
          Google 地圖 ↗
        </a>
      )}
      {mobile && (row.note || row.links?.some((link) => referenceUrl(link.url))) && (
        <>
          <button
            type="button"
            aria-haspopup="dialog"
            className="min-h-11 px-2 underline"
            onClick={() => setReading(true)}
          >
            查看詳情
          </button>
          {reading && <NoteReader row={row} close={() => setReading(false)} />}
        </>
      )}
      {!mobile && row.note && <p className="w-full whitespace-pre-wrap break-words px-3 font-normal">{row.note}</p>}
      {!mobile &&
        row.links?.map(
          (link, j) =>
            referenceUrl(link.url) && (
              <a
                key={j}
                className="max-w-full break-all underline"
                href={referenceUrl(link.url)}
                target="_blank"
                rel="noopener noreferrer"
              >
                {link.name} ↗
              </a>
            )
        )}
    </div>
  );
}
