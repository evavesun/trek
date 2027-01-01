import type { TripImportRequest, TripPreviewRequest, TripSection, TripTransferPreview } from '@trek/shared';
import apiClient from './client';

const url = (tripId: number) => `/trips/${tripId}/transfer`;

export const tripTransferApi = {
  async download(tripId: number, sections: TripSection[]) {
    const result = await apiClient.post<{ archive: string }>(
      url(tripId) + '/export',
      { sections },
      { timeout: 120000 }
    );
    return result.data.archive;
  },
  async preview(tripId: number, body: TripPreviewRequest) {
    const result = await apiClient.post<TripTransferPreview>(url(tripId) + '/preview', body, { timeout: 120000 });
    return result.data;
  },
  async apply(tripId: number, body: TripImportRequest) {
    const result = await apiClient.post<TripTransferPreview>(url(tripId) + '/import', body, { timeout: 120000 });
    return result.data;
  },
};
