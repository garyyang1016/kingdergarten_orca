import { requestData } from './client';
import { buildQueryString } from '../utils/format';
import type { CalendarEvent, EventCategory } from '../types/entities';

export interface ListCalendarEventsParams {
  from: string;
  to: string;
  category?: EventCategory;
}

export const calendarApi = {
  list(params: ListCalendarEventsParams, signal?: AbortSignal): Promise<CalendarEvent[]> {
    const qs = buildQueryString({
      from: params.from,
      to: params.to,
      category: params.category,
    });
    return requestData<CalendarEvent[]>(`/calendar/events${qs}`, { auth: false, signal });
  },

  getById(id: string, signal?: AbortSignal): Promise<CalendarEvent> {
    return requestData<CalendarEvent>(`/calendar/events/${encodeURIComponent(id)}`, { auth: false, signal });
  },
};
