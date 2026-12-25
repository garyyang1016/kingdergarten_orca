import { requestData } from './client';
import type { MediaAsset, MediaVisibility, SignedUrlResponse } from '../types/entities';

export const mediaApi = {
  upload(file: File, visibility: MediaVisibility): Promise<MediaAsset> {
    const form = new FormData();
    form.append('file', file);
    form.append('visibility', visibility);
    return requestData<MediaAsset>('/media/upload', {
      method: 'POST',
      isFormData: true,
      body: form,
    });
  },

  getSignedUrl(assetId: string, signal?: AbortSignal): Promise<SignedUrlResponse> {
    return requestData<SignedUrlResponse>(`/media/${encodeURIComponent(assetId)}/signed-url`, { signal });
  },

  /** Direct relative stream path when token is returned separately */
  privateStreamPath(token: string): string {
    return `/api/v1/media/private/${encodeURIComponent(token)}`;
  },
};
