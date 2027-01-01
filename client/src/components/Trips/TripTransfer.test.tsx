import userEvent from '@testing-library/user-event';
import { TRIP_SECTIONS, type TripTransferPreview } from '@trek/shared';
import { buildTrip } from '../../../tests/helpers/factories';
import { render, screen, waitFor } from '../../../tests/helpers/render';
import { tripTransferRepo } from '../../repo/tripTransferRepo';
import { saveBlob } from '../Planner/useTripExport';
import TripTransfer from './TripTransfer';

vi.mock('../../repo/tripTransferRepo', () => ({
  tripTransferRepo: { download: vi.fn(), preview: vi.fn(), apply: vi.fn() },
}));
vi.mock('../Planner/useTripExport', () => ({ saveBlob: vi.fn() }));
vi.mock('../../i18n', async (original) => ({
  ...(await original<typeof import('../../i18n')>()),
  useTranslation: () => ({ t: (s: string) => s }),
}));
const trips = [buildTrip({ id: 12, title: 'Kyoto' }), buildTrip({ id: 17, title: 'Osaka' })];
const archive = 'TREK-TRIP-1.' + 'z'.repeat(70);
const result: TripTransferPreview = {
  sections: ['plan', 'files'],
  source: 'Tokyo',
  targetId: 17,
  target: 'Osaka',
  mode: 'replace',
  receipt: 'd'.repeat(64),
  adds: 6,
  removes: 2,
  skips: 0,
  guests: 0,
  days: 1,
  places: 1,
  tours: 1,
  stays: 0,
  notes: 1,
  files: 1,
  todos: 0,
  reservations: 0,
  budget: 0,
  packing: 0,
  assignments: 1,
};
const button = (name: string) => {
  const buttons = screen.getAllByRole('button', { name });
  return buttons[buttons.length - 1];
};
const renderTransfer = async () => {
  const user = userEvent.setup();
  const refresh = vi.fn();
  render(<TripTransfer trips={trips} onImported={refresh} />);
  await user.click(button('dashboard.transfer.title'));
  await user.selectOptions(screen.getByRole('combobox'), '17');
  return { user, refresh };
};
beforeEach(() => vi.clearAllMocks());
it('lets a new owner create a destination before importing', async () => {
  const user = userEvent.setup();
  const create = vi.fn();
  render(<TripTransfer trips={[]} onImported={vi.fn()} onCreate={create} />);
  await user.click(button('dashboard.transfer.title'));
  expect(screen.queryByRole('combobox')).not.toBeInTheDocument();
  await user.click(button('dashboard.newTrip'));
  expect(create).toHaveBeenCalledOnce();
  expect(tripTransferRepo.apply).not.toHaveBeenCalled();
});
it('keeps personal sections opt-in and offers exporting everything', async () => {
  vi.mocked(tripTransferRepo.download).mockResolvedValue({ archive });
  const { user } = await renderTransfer();
  expect(screen.getByRole('checkbox', { name: /transfer.pictures/ })).toBeChecked();
  expect(screen.getByRole('checkbox', { name: /transfer.album/ })).not.toBeChecked();
  expect(screen.getByRole('checkbox', { name: /transfer.files/ })).not.toBeChecked();
  expect(screen.getByRole('checkbox', { name: /costs.payment/ })).not.toBeChecked();
  expect(screen.getByRole('checkbox', { name: /browser.private/ })).not.toBeChecked();
  await user.click(screen.getByRole('switch'));
  await user.click(button('common.selectAll'));
  expect(screen.getAllByRole('checkbox', { checked: true })).toHaveLength(TRIP_SECTIONS.length);
  await user.click(button('dayplan.export'));
  expect(tripTransferRepo.download).toHaveBeenCalledWith(17, [...TRIP_SECTIONS], false, undefined);
  expect(saveBlob).toHaveBeenCalledWith(expect.any(Blob), 'Osaka.trek');
});
it('can export a one-based batch of photos without changing itinerary settings', async () => {
  const { user } = await renderTransfer();
  vi.mocked(tripTransferRepo.download).mockResolvedValue({ archive });
  await user.click(button('common.selectAll'));
  await user.click(button('common.deselectAll'));
  await user.click(screen.getByRole('checkbox', { name: /transfer.album/ }));
  await user.click(screen.getByRole('switch'));
  await user.type(screen.getByLabelText('dashboard.fx.from'), '4');
  await user.type(screen.getByLabelText('dashboard.fx.to'), '2');
  expect(button('dayplan.export')).toBeDisabled();
  await user.clear(screen.getByLabelText('dashboard.fx.to'));
  await user.type(screen.getByLabelText('dashboard.fx.to'), '6');
  await user.click(button('dayplan.export'));
  expect(tripTransferRepo.download).toHaveBeenCalledWith(17, ['album'], false, [4, 6]);
  expect(saveBlob).toHaveBeenCalledWith(expect.any(Blob), 'Osaka-album-4-6.trek');
});

it('requires a mode, previews the selected target, and needs a second confirmation to replace', async () => {
  const { user, refresh } = await renderTransfer();
  vi.mocked(tripTransferRepo.preview).mockResolvedValue(result);
  vi.mocked(tripTransferRepo.apply).mockResolvedValue(result);
  await user.click(button('common.import'));
  const file = new File([archive], 'source.trek');
  Object.defineProperty(file, 'text', { value: async () => archive });
  await user.upload(screen.getByLabelText('common.select .trek'), file);
  expect(button('common.preview')).toBeDisabled();
  await user.click(screen.getByRole('radio', { name: /transfer.replace/ }));
  await user.click(button('common.preview'));
  expect(await screen.findByText('Osaka · #17')).toBeInTheDocument();
  expect(tripTransferRepo.preview).toHaveBeenCalledWith(17, { archive, mode: 'replace' });
  expect(tripTransferRepo.apply).not.toHaveBeenCalled();
  expect(button('common.import')).toBeDisabled();
  await user.click(screen.getByRole('checkbox'));
  await user.click(button('common.import'));
  await waitFor(() => expect(refresh).toHaveBeenCalledOnce());
  expect(tripTransferRepo.apply).toHaveBeenCalledWith(
    17,
    { archive, mode: 'replace', receipt: result.receipt },
    expect.any(Function)
  );
});
it('allows cancelling the append preview without writing', async () => {
  const { user } = await renderTransfer();
  vi.mocked(tripTransferRepo.preview).mockResolvedValue({ ...result, mode: 'append', removes: 0 });
  await user.click(button('common.import'));
  const file = new File([archive], 'source.trek');
  Object.defineProperty(file, 'text', { value: async () => archive });
  await user.upload(screen.getByLabelText('common.select .trek'), file);
  await user.click(screen.getByRole('radio', { name: /transfer.append/ }));
  await user.click(button('common.preview'));
  await screen.findByText('Osaka · #17');
  await user.click(button('common.back'));
  await user.click(button('common.cancel'));
  expect(tripTransferRepo.apply).not.toHaveBeenCalled();
});

it('downloads a portable file by default and offers the separate transfer code until the dialog closes', async () => {
  const portable = 'TREK-TRIP-2.' + 'x'.repeat(70);
  const transferCode = 'k'.repeat(43);
  vi.mocked(tripTransferRepo.download).mockResolvedValue({ archive: portable, transferCode });
  const { user } = await renderTransfer();
  expect(screen.getByRole('switch')).toBeChecked();
  await user.click(button('dayplan.export'));
  expect(tripTransferRepo.download).toHaveBeenCalledWith(
    17,
    ['plan', 'pictures', 'notes', 'packing', 'todos'],
    true,
    undefined
  );
  expect(saveBlob).toHaveBeenCalledWith(expect.any(Blob), 'Osaka.trek');
  expect(await screen.findByDisplayValue(transferCode)).toBeInTheDocument();
  await user.click(button('common.copy'));
  expect(await navigator.clipboard.readText()).toBe(transferCode);
  await user.click(button('common.close'));
  expect(screen.queryByDisplayValue(transferCode)).not.toBeInTheDocument();
});

it('requires the code for portable files, preserves the reviewed payload and clears it on file change', async () => {
  const { user, refresh } = await renderTransfer();
  vi.mocked(tripTransferRepo.preview).mockResolvedValue({ ...result, mode: 'append', removes: 0 });
  vi.mocked(tripTransferRepo.apply).mockResolvedValue(result);
  await user.click(button('common.import'));
  const archive = 'TREK-TRIP-2.' + 'a'.repeat(70);
  const transferCode = 'x'.repeat(43);
  const file = new File([archive], 'cross.trek');
  Object.defineProperty(file, 'text', { value: async () => archive });
  await user.upload(screen.getByLabelText('common.select .trek'), file);
  await user.click(screen.getByRole('radio', { name: /transfer.append/ }));
  expect(button('common.preview')).toBeDisabled();
  const code = await screen.findByLabelText('dashboard.transfer.code');
  await user.type(code, 'short');
  await user.click(button('common.preview'));
  expect(await screen.findByText('dashboard.transfer.invalidCode')).toBeInTheDocument();
  expect(tripTransferRepo.preview).not.toHaveBeenCalled();
  await user.clear(code);
  await user.type(code, transferCode);
  const next = new File([archive], 'new.trek');
  Object.defineProperty(next, 'text', { value: async () => archive });
  await user.upload(screen.getByLabelText('common.select .trek'), next);
  expect(await screen.findByLabelText('dashboard.transfer.code')).toHaveValue('');
  await user.type(screen.getByLabelText('dashboard.transfer.code'), transferCode);
  await user.click(button('common.preview'));
  await screen.findByText('Osaka · #17');
  const payload = { archive, mode: 'append', transferCode };
  expect(tripTransferRepo.preview).toHaveBeenCalledWith(17, payload);
  await user.click(button('common.import'));
  await waitFor(() => expect(refresh).toHaveBeenCalledOnce());
  expect(tripTransferRepo.apply).toHaveBeenCalledWith(
    17,
    { ...payload, receipt: result.receipt },
    expect.any(Function)
  );
});

it('supports both transfer directions even when the only trip is shared', async () => {
  const user = userEvent.setup();
  const shared = buildTrip({ id: 17, title: 'Osaka', is_owner: 0 });
  vi.mocked(tripTransferRepo.download).mockResolvedValue({ archive });
  vi.mocked(tripTransferRepo.preview).mockResolvedValue({ ...result, keepSettings: true, keepCover: true });
  vi.mocked(tripTransferRepo.apply).mockResolvedValue(result);
  const refresh = vi.fn();
  render(<TripTransfer trips={[shared]} onImported={refresh} />);
  await user.click(button('dashboard.transfer.title'));
  expect(screen.getByRole('option', { name: /Osaka.*dashboard.shared/ })).toBeInTheDocument();
  await user.click(screen.getByRole('switch'));
  await user.click(button('dayplan.export'));
  expect(tripTransferRepo.download).toHaveBeenCalledWith(17, expect.arrayContaining(['plan']), false, undefined);
  await user.click(button('dashboard.transfer.title'));
  await user.click(button('common.import'));
  const file = new File([archive], 'trip.trek');
  Object.defineProperty(file, 'text', { value: async () => archive });
  await user.upload(screen.getByLabelText('common.select .trek'), file);
  await user.click(screen.getByRole('radio', { name: /transfer.replace/ }));
  await user.click(button('common.preview'));
  expect(await screen.findByRole('note')).toHaveTextContent('trip.settings.title');
  expect(screen.getByRole('note')).toHaveTextContent('dashboard.coverImage');
  expect(button('common.import')).toBeDisabled();
  await user.click(screen.getByRole('checkbox'));
  await user.click(button('common.import'));
  expect(tripTransferRepo.apply).toHaveBeenCalledWith(
    17,
    { archive, mode: 'replace', receipt: result.receipt },
    expect.any(Function)
  );
  expect(refresh).toHaveBeenCalledOnce();
});

it('identifies the denied section without offering to apply a member import', async () => {
  vi.mocked(tripTransferRepo.preview).mockRejectedValueOnce({
    response: { status: 403, data: { permission: 'file_delete' } },
  });
  const { user } = await renderTransfer();
  await user.click(button('common.import'));
  const file = new File([archive], 'trip.trek');
  Object.defineProperty(file, 'text', { value: async () => archive });
  await user.upload(screen.getByLabelText('common.select .trek'), file);
  await user.click(screen.getByRole('radio', { name: /transfer.replace/ }));
  await user.click(button('common.preview'));
  expect(await screen.findByRole('alert')).toHaveTextContent('perm.action.file_delete');
  expect(tripTransferRepo.apply).not.toHaveBeenCalled();
});
