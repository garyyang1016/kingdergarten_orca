import { requestData, requestPaged } from './client';
import { buildQueryString } from '../utils/format';
import type { AppNotification } from '../types/entities';
import type { PagedResult } from '../types/api';

export const notificationsApi = {
  list(
    params: { unread_only?: boolean; page?: number; page_size?: number } = {},
    signal?: AbortSignal,
  ): Promise<PagedResult<AppNotification>> {
    const qs = buildQueryString({
      unread_only: params.unread_only,
      page: params.page ?? 1,
      page_size: params.page_size ?? 20,
    });
    return requestPaged<AppNotification>(`/notifications${qs}`, { signal });
  },

  markRead(id: string): Promise<void> {
    return requestData<void>(`/notifications/${encodeURIComponent(id)}/read`, {
      method: 'PATCH',
    });
  },

  markAllRead(): Promise<void> {
    return requestData<void>('/notifications/read-all', {
      method: 'PATCH',
    });
  },
};
