import type { TripImportRequest, TripPhotoRange, TripPreviewRequest, TripSection } from '@trek/shared';
import { tripTransferApi } from '../api/tripTransfer';
import { clearTripData, offlineDb } from '../db/offlineDb';
import { isEffectivelyOffline } from '../sync/networkMode';

/** A reviewed snapshot must never queue for a later, possibly different trip state. */
async function requireSynced(id: number) {
  if (isEffectivelyOffline()) throw new Error('offline');
  if (await offlineDb.mutationQueue.where('tripId').equals(id).count()) throw new Error('unsynced');
}
export const tripTransferRepo = {
  async download(id: number, sections: TripSection[], portable = false, photoRange?: TripPhotoRange) {
    await requireSynced(id);
    if (sections.includes('plan')) {
      const { persistPlan } = await import('../sync/planPersistence');
      await persistPlan(id);
      await requireSynced(id);
    }
    return tripTransferApi.download(id, sections, portable, photoRange);
  },
  async preview(id: number, body: TripPreviewRequest) {
    await requireSynced(id);
    return tripTransferApi.preview(id, body);
  },
  async apply(id: number, body: TripImportRequest, onCacheFailure: () => void) {
    await requireSynced(id);
    const result = await tripTransferApi.apply(id, body);
    // A successful write must not be retried if the read cache is unavailable.
    await clearTripData(id).catch(onCacheFailure);
    void import('../sync/tripSyncManager')
      .then(({ tripSyncManager }) => tripSyncManager.syncAll())
      .catch(onCacheFailure);
    return result;
  },
};
