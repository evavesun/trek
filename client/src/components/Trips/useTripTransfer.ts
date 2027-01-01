import {
  isPermissionKey,
  LOCAL_TRIP_PREFIX,
  PORTABLE_TRIP_PREFIX,
  TRIP_ARCHIVE_LIMIT,
  TRIP_SECTIONS,
  type TripPhotoRange,
  type TripSection,
  type TripTransferMode,
  type TripTransferPreview,
} from '@trek/shared';
import { useRef, useState } from 'react';
import { useTranslation } from '../../i18n';
import { tripTransferRepo } from '../../repo/tripTransferRepo';
import type { Trip } from '../../types';
import { saveBlob } from '../Planner/useTripExport';
import { useToast } from '../shared/Toast';

interface TransferErrorData {
  permission?: string;
  error?: string;
}

function permissionError({ permission, error }: TransferErrorData, t: ReturnType<typeof useTranslation>['t']) {
  if (error === 'Uploads are disabled in demo mode')
    return t('demo.welcome.limitsTitle') + ' · ' + t('demo.limit.uploads');
  if (permission === 'add_guest') return t('perm.level.tripOwner') + ' · ' + t('members.addGuest');
  const denied = t('trip.journal.errorForbidden');
  return permission && isPermissionKey(permission) ? denied + ' ' + t(`perm.action.${permission}`) : denied;
}

function transferError(reason: unknown, needsCode: boolean, t: ReturnType<typeof useTranslation>['t']) {
  const message = reason instanceof Error ? reason.message : '';
  const response = (reason as { response?: { status?: number; data?: TransferErrorData } })?.response;
  const status = response?.status;
  if (status === 403) return permissionError(response?.data ?? {}, t);
  if (message === 'browser-settings') return t('dashboard.transfer.checkBrowser');
  if (message === 'offline') return t('common.needsConnection');
  else if (message === 'unsynced') return t('dashboard.transfer.pending');
  else if (status === 424) return t('admin.plugins.dep.addonDisabledToast', { addons: t('journey.title') });
  else if (status === 422) return t('dashboard.transfer.photoError');
  else if (status === 413) return t('dashboard.transfer.large');
  else if (status === 409) return t('dashboard.transfer.stale');
  else if (message === 'code' || (needsCode && status === 400)) return t('dashboard.transfer.invalidCode');
  else return t('dashboard.transfer.failed');
}

function useTransferFile(reset: () => void, setError: (message: string) => void) {
  const { t } = useTranslation();
  const [inputCode, setInputCode] = useState('');
  const [file, setFile] = useState<{ name: string; archive: string }>();
  const selection = useRef<File | undefined>(undefined);
  const needsCode = file?.archive.startsWith(PORTABLE_TRIP_PREFIX);
  const transferCode = inputCode.trim();
  async function readFile(next?: File) {
    selection.current = next;
    reset();
    setFile(undefined);
    setInputCode('');
    if (!next) return;
    if (next.size > TRIP_ARCHIVE_LIMIT) {
      setError(t('dashboard.transfer.large'));
      return;
    }
    try {
      const archive = await next.text();
      if (selection.current !== next) return;
      if (!archive.startsWith(LOCAL_TRIP_PREFIX) && !archive.startsWith(PORTABLE_TRIP_PREFIX))
        throw new Error('invalid');
      setFile({ name: next.name, archive });
    } catch {
      if (selection.current === next) setError(t('dashboard.transfer.failed'));
    }
  }
  return { file, needsCode, inputCode, transferCode, setInputCode, readFile };
}

function usePhotoRange(sections: TripSection[]) {
  const [first, setFirst] = useState('');
  const [last, setLast] = useState('');
  const enabled = sections.length === 1 && (sections[0] === 'pictures' || sections[0] === 'album');
  const range: TripPhotoRange | undefined =
    enabled && (first || last) ? [Number(first || 1), Number(last || 50000)] : undefined;
  const valid =
    !range ||
    (range.every((v) => typeof v === 'number' && Number.isInteger(v) && v >= 1 && v <= 50000) && range[0] <= range[1]);
  const clear = () => {
    setFirst('');
    setLast('');
  };
  return { enabled, range, first, last, setFirst, setLast, clear, valid };
}

async function exportFile(trip: Trip, sections: TripSection[], portable: boolean, range?: TripPhotoRange) {
  const { archive, transferCode: generated } = await tripTransferRepo.download(trip.id, sections, portable, range);
  if (portable && !generated) throw new Error('invalid');
  const name = trip.title.replace(/[^\p{L}\p{N}_-]+/gu, '_').slice(0, 72) || 'TREK';
  saveBlob(
    new Blob([archive], { type: 'application/octet-stream' }),
    name + (range ? '-' + sections[0] + '-' + range.join('-') : '') + '.trek'
  );
  return generated;
}
export function useTripTransfer(trips: Trip[], onClose: () => void, onImported: () => void) {
  const { t } = useTranslation();
  const toast = useToast();
  const [tripId, choose] = useState(trips.length === 1 ? trips[0].id : 0);
  const [importing, setImporting] = useState(false);
  const [sections, select] = useState<TripSection[]>(['plan', 'pictures', 'notes', 'packing', 'todos']);
  const photos = usePhotoRange(sections);
  const [mode, setMode] = useState<TripTransferMode>();
  const [portable, setPortable] = useState(true);
  const [savedCode, setSavedCode] = useState('');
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
  const { file, needsCode, readFile, inputCode, setInputCode, transferCode } = useTransferFile(reset, setError);
  const toggle = (key: TripSection) => {
    photos.clear();
    select((current) => (current.includes(key) ? current.filter((k) => k !== key) : [...current, key]));
  };
  const changeTab = (value: boolean) => {
    if (value === importing) return;
    setImporting(value);
    void readFile();
    setMode(undefined);
  };
  const ready =
    !!trip &&
    !busy &&
    (importing
      ? !!file && !!mode && (!needsCode || !!transferCode) && (!preview || mode === 'append' || confirmed)
      : sections.length > 0 && photos.valid);

  async function run() {
    if (!trip || !ready) return;
    setBusy(true);
    setError('');
    try {
      if (!importing) {
        const generated = await exportFile(trip, sections, portable, photos.range);
        if (generated) setSavedCode(generated);
        else onClose();
        return;
      }
      if (!file || !mode) return;
      if (needsCode && !/^[A-Za-z0-9_-]{43}$/.test(transferCode)) throw new Error('code');
      const body = { archive: file.archive, mode, ...(needsCode ? { transferCode } : {}) };
      if (!preview) {
        setPreview(await tripTransferRepo.preview(trip.id, body));
        return;
      }
      await tripTransferRepo.apply(trip.id, { ...body, receipt: preview.receipt }, () =>
        toast.warning(t('settings.offline.notice.loadFailed'))
      );
      toast.success(t('trip.toast.tripUpdated'));
      onClose();
      onImported();
    } catch (reason) {
      reset();
      setError(transferError(reason, !!needsCode, t));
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
    photos,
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
      photos.clear();
      choose(id);
    },
    selectAll: () => {
      photos.clear();
      select(sections.length === TRIP_SECTIONS.length ? [] : [...TRIP_SECTIONS]);
    },
    portable,
    setPortable,
    savedCode,
    needsCode,
    inputCode,
    readFile,
    setInputCode: (value: string) => {
      reset();
      setInputCode(value);
    },
    setMode: (m: TripTransferMode) => {
      reset();
      setMode(m);
    },
  };
}
