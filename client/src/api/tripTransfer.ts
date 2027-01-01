import type {
  TripExportResponse,
  TripImportRequest,
  TripPhotoRange,
  TripPreviewRequest,
  TripSection,
  TripTransferPreview,
} from '@trek/shared';
import apiClient from './client';

const url = (tripId: number) => `/trips/${tripId}/transfer`;

export const tripTransferApi = {
  async download(tripId: number, sections: TripSection[], portable: boolean, photoRange?: TripPhotoRange) {
    const result = await apiClient.post<TripExportResponse>(
      url(tripId) + '/export',
      { sections, portable, photoRange },
      { timeout: 120000 }
    );
    return result.data;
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
