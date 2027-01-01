import { useEffect, useRef, useState } from 'react';
import { useTranslation } from '../../i18n';
import { useTripStore } from '../../store/tripStore';
import { persistPlan } from '../../sync/planPersistence';
import type { Assignment } from '../../types';
import {
  type Row,
  calculateDay,
  mapsLink,
  modes,
  read,
  referenceUrl,
  roads,
  updateLeg,
} from '../../utils/travelSchedule';
function useOpenDialog() {
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    if (typeof el.showModal === 'function') el.showModal();
    else el.setAttribute('open', '');
    return () => el.close?.();
  }, []);
  return ref;
}
function visitUpdate(a: Assignment, r: Row, t: ReturnType<typeof calculateDay>[number]) {
  const end = r.departure || Number(r.stay) > 0 ? t.departure : '';
  if (!t.arrival && !end && !r.lastArrival && !r.lastDeparture) return null;
  const changed =
    (a.place?.place_time?.slice(0, 5) || '') !== t.arrival || (a.place?.end_time?.slice(0, 5) || '') !== end;
  return { changed, arrival: t.arrival, end };
}

export function ScheduleEditor({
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
  const { t: translate } = useTranslation();
  const dialog = useOpenDialog();
  const [rows, setRows] = useState(initial);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState('');
  const times = calculateDay(rows);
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
      const raw = localStorage.getItem(storageKey);
      if (raw !== null && !Array.isArray(JSON.parse(raw))) throw Error('invalid browser data');
      const updated = read(storageKey);
      const start = i;
      for (const [i, r] of rows.entries()) {
        if (!affected(i)) continue;

        const slot = updateLeg(updated, r, i === start, links);
        const current = updated[slot];
        const a = all.find((a) => a.id === r.id);
        if (!a || r.id < 0) throw Error();
        const change = visitUpdate(a, r, times[i]);
        if (!change) continue;
        if (change.changed)
          await store.setAssignmentTimes(tripId, day, r.id, {
            place_time: change.arrival || null,
            end_time: change.end || null,
          });
        updated[slot] = { ...current, lastArrival: change.arrival, lastDeparture: change.end };
      }
      localStorage.setItem(storageKey, JSON.stringify(updated));
      await persistPlan(Number(tripId), { day, id });
      const profile = Object.keys(roads).find((key) => roads[key] === r.mode);
      if (profile) applyMode?.(id, day, profile);
      close();
    } catch {
      setBusy(false);
      setMessage('未全部儲存，部分時間可能已更新。請檢查連線和瀏覽器儲存空間後重試。');
    }
  }
  const field = 'block w-full min-w-0 rounded-lg bg-surface-secondary px-2 py-2 text-subtitle text-content';
  return (
    <dialog
      ref={dialog}
      onCancel={(e) => {
        e.preventDefault();
        if (!busy) close();
      }}
      className="m-auto w-[min(94vw,600px)] rounded-2xl bg-surface-card p-0 text-content shadow-xl backdrop:bg-[var(--overlay)]"
    >
      <form
        className="flex max-h-[88dvh] flex-col"
        onSubmit={(e) => {
          e.preventDefault();
          void save();
        }}
      >
        <header className="p-4">
          <strong className="text-subtitle">交通與時間安排</strong>
          <p className="text-body">時間留空會自動往下排。停留留空視為 0 分鐘，車程留空則停止推算。</p>
        </header>
        <div className="overflow-y-auto px-4">
          <fieldset disabled={busy} className="min-w-0 border-t border-edge-faint py-4 text-body">
            <strong className="block text-subtitle">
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
        <footer className="p-4 text-body">
          <p>{translate('dashboard.transfer.saveBrowser')}</p>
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
  const ref = useOpenDialog();
  const [size, setSize] = useState(18);
  return (
    <dialog
      ref={ref}
      aria-label="交通詳情"
      onCancel={close}
      className="m-auto w-[min(94vw,520px)] rounded-2xl bg-surface-card p-0 text-content shadow-xl backdrop:bg-[var(--overlay)]"
    >
      <div className="flex max-h-[85dvh] flex-col">
        <header className="flex shrink-0 items-center justify-between gap-1 px-3 py-2 text-subtitle">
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
            className="h-11 min-w-11 text-title disabled:opacity-40"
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
          className="overflow-y-auto overscroll-contain px-5 pb-6 text-start font-normal"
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
    <div className="flex flex-wrap items-center justify-center gap-3 py-2 text-body font-semibold">
      {row.warning && <p className="w-full px-3 text-body">{row.warning}</p>}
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
