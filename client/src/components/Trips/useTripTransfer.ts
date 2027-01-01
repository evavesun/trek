import {
  TRIP_ARCHIVE_LIMIT,
  TRIP_SECTIONS,
  type TripSection,
  type TripTransferMode,
  type TripTransferPreview,
} from '@trek/shared';
import { useState } from 'react';
import { useTranslation } from '../../i18n';
import { tripTransferRepo } from '../../repo/tripTransferRepo';
import type { Trip } from '../../types';
import { saveBlob } from '../Planner/useTripExport';
import { useToast } from '../shared/Toast';

export function useTripTransfer(trips: Trip[], onClose: () => void, onImported: () => void) {
  const { t } = useTranslation();
  const toast = useToast();
  const [tripId, choose] = useState(trips.length === 1 ? trips[0].id : 0);
  const [importing, setImporting] = useState(false);
  const [sections, select] = useState<TripSection[]>(['plan', 'notes', 'packing', 'todos']);
  const [mode, setMode] = useState<TripTransferMode>();
  const [file, setFile] = useState<File>();
  const [preview, setPreview] = useState<TripTransferPreview>();
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [confirmed, confirm] = useState(false);
  const trip = trips.find((item) => item.id === tripId);
  const reset = () => {
    setPreview(undefined);
    confirm(false);
    setError('');
  };
  const toggle = (key: TripSection) =>
    select((current) => (current.includes(key) ? current.filter((k) => k !== key) : [...current, key]));
  const changeTab = (value: boolean) => {
    if (value === importing) return;
    reset();
    setImporting(value);
    setFile(undefined);
    setMode(undefined);
  };
  const ready =
    !!trip &&
    !busy &&
    (importing ? !!file && !!mode && (!preview || mode === 'append' || confirmed) : sections.length > 0);

  async function run() {
    if (!trip || !ready) return;
    setBusy(true);
    setError('');
    try {
      if (!importing) {
        const archive = await tripTransferRepo.download(trip.id, sections);
        const name = trip.title.replace(/[^\p{L}\p{N}_-]+/gu, '_').slice(0, 72) || 'TREK';
        saveBlob(new Blob([archive], { type: 'application/octet-stream' }), name + '.trek');
        onClose();
        return;
      }
      if (!file || !mode) return;
      if (file.size > TRIP_ARCHIVE_LIMIT) throw new Error('size');
      const archive = await file.text();
      if (!archive.startsWith('TREK-TRIP-1.')) throw new Error('invalid');
      if (!preview) {
        setPreview(await tripTransferRepo.preview(trip.id, { archive, mode }));
        return;
      }
      await tripTransferRepo.apply(trip.id, { archive, mode, receipt: preview.receipt }, () =>
        toast.warning(t('settings.offline.notice.loadFailed'))
      );
      toast.success(t('trip.toast.tripUpdated'));
      onClose();
      onImported();
    } catch (reason) {
      const message = reason instanceof Error ? reason.message : '';
      const status = (reason as { response?: { status?: number } })?.response?.status;
      reset();
      if (message === 'offline') setError(t('common.needsConnection'));
      else if (message === 'unsynced') setError(t('dashboard.transfer.pending'));
      else if (message === 'size' || status === 413) setError(t('dashboard.transfer.large'));
      else if (status === 409) setError(t('dashboard.transfer.stale'));
      else setError(t('dashboard.transfer.failed'));
    } finally {
      setBusy(false);
    }
  }
  return {
    t,
    tripId,
    trip,
    importing,
    sections,
    mode,
    file,
    preview,
    error,
    busy,
    ready,
    confirmed,
    confirm,
    run,
    reset,
    toggle,
    changeTab,
    choose: (id: number) => {
      reset();
      choose(id);
    },
    selectAll: () => select(sections.length === TRIP_SECTIONS.length ? [] : [...TRIP_SECTIONS]),
    setFile: (f?: File) => {
      reset();
      setFile(f);
    },
    setMode: (m: TripTransferMode) => {
      reset();
      setMode(m);
    },
  };
}
