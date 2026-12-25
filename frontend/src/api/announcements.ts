import { requestData, requestPaged } from './client';
import { buildQueryString } from '../utils/format';
import type { Announcement, AnnouncementCategory } from '../types/entities';
import type { PagedResult } from '../types/api';

export interface ListAnnouncementsParams {
  page?: number;
  page_size?: number;
  category?: AnnouncementCategory;
  q?: string;
  pinned?: boolean;
  sort?: string;
}

export const announcementsApi = {
  list(params: ListAnnouncementsParams = {}, signal?: AbortSignal): Promise<PagedResult<Announcement>> {
    const qs = buildQueryString({
      page: params.page ?? 1,
      page_size: params.page_size ?? 20,
      category: params.category,
      q: params.q,
      pinned: params.pinned,
      sort: params.sort ?? '-is_pinned,-publish_at',
    });
    return requestPaged<Announcement>(`/announcements${qs}`, { auth: false, signal });
  },

  getById(id: string, signal?: AbortSignal): Promise<Announcement> {
    return requestData<Announcement>(`/announcements/${encodeURIComponent(id)}`, { auth: false, signal });
  },
};
