import { TRIP_SECTIONS, type TripSection, type TripTransferPreview } from '@trek/shared';
import {
  ArrowDownToLine,
  ArrowLeftRight,
  ArrowRight,
  ArrowUpFromLine,
  Briefcase,
  CalendarDays,
  Check,
  CheckSquare,
  Copy,
  FileText,
  Image,
  Images,
  LockKeyhole,
  NotebookText,
  Paperclip,
  Wallet,
  type LucideIcon,
} from 'lucide-react';
import { useRef, useState } from 'react';
import { useTranslation } from '../../i18n';
import type { Trip } from '../../types';
import Modal from '../shared/Modal';
import { useTripTransfer } from './useTripTransfer';

interface Props {
  trips: Trip[];
  onImported: () => void;
  onCreate?: () => void;
}

const icons: Record<TripSection, LucideIcon> = {
  plan: CalendarDays,
  pictures: Image,
  album: Images,
  notes: NotebookText,
  money: Wallet,
  packing: Briefcase,
  private: LockKeyhole,
  todos: CheckSquare,
  files: Paperclip,
};

export default function TripTransfer({ trips, onImported, onCreate }: Props) {
  const { t } = useTranslation();
  const [open, setOpen] = useState(false);
  if (!trips) return null;
  return (
    <>
      <button
        type="button"
        onClick={() => setOpen(true)}
        className="inline-flex shrink-0 items-center gap-1.5 rounded-lg border border-edge-secondary bg-surface-card px-3 py-2 text-body font-medium text-content hover:bg-surface-hover"
      >
        <ArrowLeftRight size={15} aria-hidden />
        {t('dashboard.transfer.title')}
      </button>
      {open &&
        (trips.length ? (
          <TransferDialog trips={trips} onClose={() => setOpen(false)} onImported={onImported} />
        ) : (
          <Modal isOpen onClose={() => setOpen(false)} title={t('dashboard.transfer.title')}>
            <p className="text-body text-content-secondary">
              {t('dashboard.transfer.target')} · {t('dashboard.emptyTitle')}
            </p>
            <button
              type="button"
              className="mt-4 rounded-lg bg-accent px-4 py-2 text-body font-semibold text-accent-text"
              onClick={() => {
                setOpen(false);
                onCreate?.();
              }}
            >
              {t('dashboard.newTrip')}
            </button>
          </Modal>
        ))}
    </>
  );
}

function ExportCode({ code, close }: { code: string; close: () => void }) {
  const { t } = useTranslation();
  const [copied, setCopied] = useState(false);
  const field = useRef<HTMLTextAreaElement>(null);
  async function copy() {
    try {
      await navigator.clipboard.writeText(code);
      setCopied(true);
    } catch {
      field.current?.focus();
      field.current?.select();
    }
  }
  return (
    <Modal
      isOpen
      title={t('dashboard.transfer.code')}
      onClose={close}
      size="md"
      footer={
        <div className="flex items-center justify-end gap-2">
          <button type="button" onClick={close} className="rounded-lg border border-edge-secondary px-3 py-2 text-body">
            {t('common.close')}
          </button>
          <button
            type="button"
            onClick={() => void copy()}
            className="inline-flex items-center gap-2 rounded-lg bg-accent px-4 py-2 text-body font-medium text-accent-text"
          >
            {copied ? <Check size={16} aria-hidden /> : <Copy size={16} aria-hidden />}
            {copied ? t('common.copied') : t('common.copy')}
          </button>
        </div>
      }
    >
      <p className="text-body text-content-secondary">{t('dashboard.transfer.share')}</p>
      <textarea
        ref={field}
        readOnly
        value={code}
        rows={2}
        dir="ltr"
        spellCheck={false}
        autoComplete="off"
        aria-label={t('dashboard.transfer.code')}
        onFocus={(e) => e.currentTarget.select()}
        className="mt-4 w-full resize-none break-all rounded-xl border border-edge-secondary bg-surface-tertiary p-3 font-mono text-body text-content"
      />
    </Modal>
  );
}

function ImportFields({ form }: { form: ReturnType<typeof useTripTransfer> }) {
  const { t, mode } = form;
  return (
    <>
      <label className="flex min-w-0 cursor-pointer items-center gap-3 rounded-xl border border-dashed border-edge-secondary bg-surface-tertiary p-4 focus-within:border-accent">
        <FileText size={20} className="shrink-0" aria-hidden />
        <span className="min-w-0 flex-1 truncate">{form.file?.name ?? t('common.select') + ' .trek'}</span>
        <input
          type="file"
          className="sr-only"
          aria-label={t('common.select') + ' .trek'}
          accept=".trek"
          onChange={(e) => void form.readFile(e.target.files?.[0])}
        />
      </label>
      {form.needsCode && (
        <label className="block space-y-1.5 font-medium">
          <span>{t('dashboard.transfer.code')}</span>
          <input
            type="password"
            dir="ltr"
            autoComplete="off"
            autoCapitalize="none"
            spellCheck={false}
            value={form.inputCode}
            onChange={(e) => form.setInputCode(e.target.value)}
            className="block w-full min-w-0 rounded-xl border border-edge-secondary bg-surface-card px-3 py-2 font-mono text-content"
          />
        </label>
      )}
      <div className="space-y-2">
        {(['append', 'replace'] as const).map((choice) => (
          <label
            key={choice}
            className={`flex cursor-pointer items-start gap-3 rounded-xl border p-3 ${mode === choice ? 'border-accent bg-surface-tertiary' : 'border-edge-secondary'}`}
          >
            <input
              type="radio"
              name="transfer-mode"
              checked={mode === choice}
              onChange={() => form.setMode(choice)}
              className="mt-1"
            />
            <span>
              <strong>{choice === 'append' ? t('dashboard.transfer.append') : t('dashboard.transfer.replace')}</strong>
              <span className="mt-1 block text-caption leading-relaxed text-content-secondary">
                {choice === 'append' ? t('dashboard.transfer.keep') : t('dashboard.transfer.warning')}
              </span>
            </span>
          </label>
        ))}
      </div>
    </>
  );
}

function PhotoRange({ form }: { form: ReturnType<typeof useTripTransfer> }) {
  const { t, photos } = form;
  if (!photos.enabled) return null;
  const field = (name: string, value: string, onChange: (v: string) => void) => (
    <label className="flex min-w-0 flex-1 items-center gap-2">
      <span>{name}</span>
      <input
        type="number"
        inputMode="numeric"
        min={1}
        max={50000}
        placeholder={t('common.all')}
        value={value}
        onChange={(e) => onChange(e.target.value)}
        className="min-w-0 flex-1 rounded-lg border border-edge-secondary bg-surface-card p-2"
      />
    </label>
  );
  return (
    <fieldset className="rounded-xl border border-edge-secondary p-3">
      <legend className="px-1">{t('journey.photos')} · 24 MB</legend>
      <div className="flex gap-3">
        {field(t('dashboard.fx.from'), photos.first, photos.setFirst)}
        {field(t('dashboard.fx.to'), photos.last, photos.setLast)}
      </div>
    </fieldset>
  );
}
function PortableOption({ form }: { form: ReturnType<typeof useTripTransfer> }) {
  const { t } = form;
  return (
    <label className="flex cursor-pointer items-center gap-3 rounded-xl bg-surface-tertiary p-3">
      <span className="flex-1">
        <strong>{t('dashboard.transfer.portable')}</strong>
        {form.sections.includes('plan') && (
          <span className="mt-1 block text-body">{t('dashboard.transfer.saveBrowser')}</span>
        )}
        <span className="mt-1 block text-caption leading-relaxed text-content-secondary">
          {form.portable ? t('dashboard.transfer.share') : t('dashboard.transfer.privacy')}
        </span>
      </span>
      <input
        role="switch"
        type="checkbox"
        checked={form.portable}
        onChange={(e) => form.setPortable(e.target.checked)}
        className="h-4 w-4 shrink-0"
      />
    </label>
  );
}

function PreservedTripFields({ preview }: { preview: TripTransferPreview }) {
  const { t } = useTranslation();
  const fields = [
    preview.keepSettings && t('trip.settings.title'),
    preview.keepCover && t('dashboard.coverImage'),
  ].filter(Boolean);
  if (!fields.length) return null;
  return (
    <div role="note" className="rounded-xl bg-surface-tertiary p-3">
      <p>{t('dashboard.transfer.kept')}</p>
      <strong>{fields.join(' · ')}</strong>
    </div>
  );
}

function TransferDialog({ trips, onClose, onImported }: Props & { onClose: () => void }) {
  const form = useTripTransfer(trips, onClose, onImported);
  const { t, preview, importing, busy, mode, sections } = form;
  if (form.savedCode) return <ExportCode code={form.savedCode} close={onClose} />;
  const join = (...parts: string[]) => parts.join(' · ');
  const labels: Record<TripSection, string> = {
    plan: t('dashboard.transfer.plan'),
    pictures: t('dashboard.transfer.pictures'),
    album: t('dashboard.transfer.album'),
    notes: join(t('dayplan.noteTitle'), t('collab.tabs.links')),
    money: join(t('budget.title'), t('costs.payment')),
    packing: join(t('packing.title'), t('dashboard.shared')),
    private: join(t('packing.title'), t('wanderer.browser.private')),
    todos: t('todo.subtab.todo'),
    files: t('dashboard.transfer.files'),
  };
  const replace = mode === 'replace';
  const tabs = [
    { key: false, text: t('dayplan.export'), Icon: ArrowDownToLine },
    { key: true, text: t('common.import'), Icon: ArrowUpFromLine },
  ];
  const submit = importing ? (preview ? t('common.import') : t('common.preview')) : t('dayplan.export');
  const badge = 'rounded-lg border border-edge-secondary px-3 py-2 text-body';
  const close = () => {
    if (!busy) onClose();
  };
  return (
    <Modal
      isOpen
      title={t('dashboard.transfer.title')}
      size="lg"
      onClose={close}
      footer={
        <div className="flex flex-wrap items-center justify-end gap-2">
          <button type="button" disabled={busy} onClick={preview ? form.reset : close} className={badge}>
            {preview ? t('common.back') : t('common.cancel')}
          </button>
          <button
            type="button"
            disabled={!form.ready}
            onClick={() => void form.run()}
            className={`inline-flex items-center gap-2 rounded-lg px-4 py-2 text-body font-semibold disabled:opacity-50 ${preview && replace ? 'border border-danger bg-danger-soft text-danger' : 'bg-accent text-accent-text'}`}
          >
            {busy ? t('common.loading') : submit}
            {!busy && <ArrowRight size={15} aria-hidden />}
          </button>
        </div>
      }
    >
      <fieldset disabled={busy} className="min-w-0 space-y-4 text-body text-content" aria-busy={busy}>
        {!preview ? (
          <>
            <div className="flex gap-1 rounded-xl bg-surface-tertiary p-1">
              {tabs.map(({ key, text, Icon }) => (
                <button
                  type="button"
                  key={text}
                  aria-pressed={importing === key}
                  className={`flex flex-1 items-center justify-center gap-2 rounded-lg px-3 py-2 font-semibold ${importing === key ? 'bg-surface-card shadow-sm' : 'text-content-secondary'}`}
                  onClick={() => form.changeTab(key)}
                >
                  <Icon size={16} aria-hidden />
                  {text}
                </button>
              ))}
            </div>
            <label className="block space-y-1.5 font-medium">
              <span>{importing ? t('dashboard.transfer.target') : t('dashboard.title')}</span>
              <select
                className="block w-full min-w-0 rounded-xl border border-edge-secondary bg-surface-card p-3 text-content"
                value={form.tripId}
                onChange={(e) => form.choose(Number(e.target.value))}
              >
                <option value={0} disabled>
                  {t('common.select')}
                </option>
                {trips.map((trip) => (
                  <option key={trip.id} value={trip.id}>
                    {trip.title} · #{trip.id}
                    {trip.is_owner === 0 ? ' · ' + t('dashboard.shared') : ''}
                    {trip.start_date ? ' · ' + trip.start_date : ''}
                  </option>
                ))}
              </select>
            </label>
            {importing ? (
              <ImportFields form={form} />
            ) : (
              <>
                <PortableOption form={form} />
                <div className="flex items-center justify-between">
                  <span className="text-caption text-content-secondary">
                    {sections.length} / {TRIP_SECTIONS.length}
                  </span>
                  <button type="button" className="font-semibold text-accent-on" onClick={form.selectAll}>
                    {sections.length === TRIP_SECTIONS.length ? t('common.deselectAll') : t('common.selectAll')}
                  </button>
                </div>
                <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                  {TRIP_SECTIONS.map((key) => {
                    const Icon = icons[key];
                    return (
                      <label
                        key={key}
                        className={`flex cursor-pointer items-center gap-2.5 rounded-xl border px-3 py-3 ${key === 'plan' ? 'sm:col-span-2' : ''} ${sections.includes(key) ? 'border-accent bg-surface-tertiary' : 'border-edge-secondary'}`}
                      >
                        <Icon size={17} className="shrink-0 text-content-secondary" aria-hidden />
                        <span className="flex-1 leading-snug">{labels[key]}</span>
                        <input
                          type="checkbox"
                          className="h-4 w-4 shrink-0"
                          checked={sections.includes(key)}
                          onChange={() => form.toggle(key)}
                        />
                      </label>
                    );
                  })}
                </div>
                <PhotoRange form={form} />
              </>
            )}
          </>
        ) : (
          <>
            <div className="flex flex-wrap items-center gap-2 break-words rounded-xl bg-surface-tertiary p-3">
              <span className="break-all">{preview.source}</span>
              <ArrowRight aria-hidden size={16} />
              <strong className="break-all">
                {preview.target} · #{preview.targetId}
              </strong>
            </div>
            <div className="space-y-1">
              <div className="font-semibold">
                {replace ? t('dashboard.transfer.replace') : t('dashboard.transfer.append')}
              </div>
              <p className="text-caption leading-relaxed text-content-secondary">
                {preview.sections.map((s) => labels[s]).join(' / ')}
              </p>
            </div>
            <PreservedTripFields preview={preview} />
            <dl className="grid grid-cols-2 gap-2">
              {[
                [t('budget.table.days'), preview.days],
                [t('poi.cat.sights'), preview.places],
                [t('tours.title'), preview.tours],
                [t('day.accommodation'), preview.stays],
                [t('day.reservations'), preview.reservations],
                [t('dayplan.noteTitle'), preview.notes],
                [t('budget.title'), preview.budget],
                [t('packing.title'), preview.packing],
                [t('todo.subtab.todo'), preview.todos],
                [labels.pictures, preview.pictures],
                [labels.album, preview.album],
                [join(t('journey.dayImport.statusSkipped'), t('journey.photos')), preview.skippedPhotos],
                [t('files.title'), preview.files],
              ]
                .filter(([, value]) => !!value)
                .map(([label, value]) => (
                  <div
                    key={label}
                    className="flex items-center justify-between gap-2 border-b border-edge-secondary py-1"
                  >
                    <dt>{label}</dt>
                    <dd className="font-semibold">{value}</dd>
                  </div>
                ))}
            </dl>
            <div className="flex flex-wrap gap-2">
              <span className={badge}>
                {t('common.add')} · {preview.adds}
              </span>
              <span className={badge}>
                {t('journey.dayImport.statusSkipped')} · {preview.skips}
              </span>
              {replace && (
                <span className={badge + ' text-danger'}>
                  {t('common.delete')} · {preview.removes}
                </span>
              )}
            </div>
            {preview.guests > 0 && (
              <p>
                {t('dashboard.transfer.guests')} · {preview.guests}
              </p>
            )}
            {replace ? (
              <label className="flex cursor-pointer items-start gap-2 rounded-xl bg-danger-soft p-3 text-danger">
                <input
                  type="checkbox"
                  className="mt-1 shrink-0"
                  checked={form.confirmed}
                  onChange={(e) => form.confirm(e.target.checked)}
                />
                <span>{t('dashboard.transfer.warning')}</span>
              </label>
            ) : (
              <p className="text-content-secondary">{t('dashboard.transfer.keep')}</p>
            )}
          </>
        )}
        {form.error && (
          <div role="alert" className="rounded-xl bg-danger-soft p-3 text-danger">
            {form.error}
          </div>
        )}
      </fieldset>
    </Modal>
  );
}
