import { requestData } from './client';
import { buildQueryString } from '../utils/format';
import type { CreateTourBookingRequest, TourBooking, TourSlot } from '../types/entities';

export const toursApi = {
  listSlots(params?: { from?: string; to?: string }, signal?: AbortSignal): Promise<TourSlot[]> {
    const qs = buildQueryString({ from: params?.from, to: params?.to });
    return requestData<TourSlot[]>(`/tour-slots${qs}`, { auth: false, signal });
  },

  createBooking(payload: CreateTourBookingRequest): Promise<TourBooking> {
    return requestData<TourBooking>('/tour-bookings', {
      method: 'POST',
      auth: false,
      body: payload,
    });
  },

  lookupBooking(code: string, phoneLast4: string, signal?: AbortSignal): Promise<TourBooking> {
    const qs = buildQueryString({ code: code.trim(), phone_last4: phoneLast4.trim() });
    return requestData<TourBooking>(`/tour-bookings/lookup${qs}`, { auth: false, signal });
  },

  cancelBooking(bookingCode: string, phoneLast4: string): Promise<TourBooking> {
    return requestData<TourBooking>('/tour-bookings/cancel', {
      method: 'POST',
      auth: false,
      body: {
        booking_code: bookingCode.trim(),
        phone_last4: phoneLast4.trim(),
      },
    });
  },
};
