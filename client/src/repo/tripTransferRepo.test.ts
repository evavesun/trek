import { beforeEach, describe, expect, it, vi } from 'vitest';
import { tripTransferRepo } from './tripTransferRepo';

const api = vi.hoisted(() => ({
  download: vi.fn(),
  preview: vi.fn(),
  apply: vi.fn(),
  clear: vi.fn(),
  sync: vi.fn(),
  count: vi.fn(),
  offline: vi.fn(),
}));
vi.mock('../api/tripTransfer', () => ({ tripTransferApi: api }));
vi.mock('../sync/networkMode', () => ({ isEffectivelyOffline: api.offline }));
vi.mock('../sync/tripSyncManager', () => ({ tripSyncManager: { syncAll: api.sync } }));
vi.mock('../db/offlineDb', () => ({
  clearTripData: api.clear,
  offlineDb: { mutationQueue: { where: () => ({ equals: () => ({ count: api.count }) }) } },
}));

describe('online trip imports', () => {
  const data = { archive: 'sample', mode: 'append', receipt: 'reviewed' } as const;
  beforeEach(() => {
    vi.clearAllMocks();
    api.offline.mockReturnValue(false);
    api.count.mockResolvedValue(0);
    api.clear.mockResolvedValue(undefined);
    api.sync.mockResolvedValue({ status: 'done' });
  });
  it('does not submit operations offline or queue a destructive action for later', async () => {
    api.offline.mockReturnValue(true);
    await expect(tripTransferRepo.apply(1, data, vi.fn())).rejects.toThrow('offline');
    expect(api.apply).not.toHaveBeenCalled();
    expect(api.clear).not.toHaveBeenCalled();
  });
  it('protects unsynced changes during export, preview and import', async () => {
    api.count.mockResolvedValue(1);
    await expect(tripTransferRepo.download(1, ['files'])).rejects.toThrow('unsynced');
    await expect(tripTransferRepo.preview(1, { archive: data.archive, mode: data.mode })).rejects.toThrow('unsynced');
    await expect(tripTransferRepo.apply(1, data, vi.fn())).rejects.toThrow('unsynced');
    expect(api.download).not.toHaveBeenCalled();
    expect(api.preview).not.toHaveBeenCalled();
    expect(api.apply).not.toHaveBeenCalled();
  });
  it('reports a cache error without retrying or undoing the successful import', async () => {
    api.apply.mockResolvedValue({ targetId: 1 });
    api.clear.mockRejectedValueOnce(new Error('Unavailable'));
    const warn = vi.fn();
    await expect(tripTransferRepo.apply(1, data, warn)).resolves.toEqual({ targetId: 1 });
    expect(warn).toHaveBeenCalledOnce();
    expect(api.clear).toHaveBeenCalledWith(1);
    await vi.waitFor(() => expect(api.sync).toHaveBeenCalledOnce());
    expect(api.apply).toHaveBeenCalledOnce();
  });
});
