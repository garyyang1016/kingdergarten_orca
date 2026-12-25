import { requestData, requestPaged } from './client';
import { buildQueryString } from '../utils/format';
import type {
  AdminUserItem,
  Announcement,
  AnnouncementCategory,
  AuditLogItem,
  CalendarEvent,
  Classroom,
  ContentStatus,
  EventCategory,
  Facility,
  FacilityZone,
  GuardianInfo,
  ParentInvitationItem,
  PhilosophySection,
  StudentSummary,
  Teacher,
  TourBooking,
  TourSlot,
  TourStatus,
  UserRole,
} from '../types/entities';
import type { PagedResult } from '../types/api';

export interface TeacherClassroomAssignment {
  classroom_id: string;
  is_lead: boolean;
}

export const adminApi = {
  /* Philosophy */
  listPhilosophy(status?: ContentStatus, signal?: AbortSignal): Promise<PhilosophySection[]> {
    const qs = buildQueryString({ status });
    return requestData<PhilosophySection[]>(`/admin/philosophy${qs}`, { signal });
  },
  createPhilosophy(payload: Partial<PhilosophySection>): Promise<PhilosophySection> {
    return requestData<PhilosophySection>('/admin/philosophy', { method: 'POST', body: payload });
  },
  updatePhilosophy(id: string, payload: Partial<PhilosophySection>): Promise<PhilosophySection> {
    return requestData<PhilosophySection>(`/admin/philosophy/${encodeURIComponent(id)}`, {
      method: 'PATCH',
      body: payload,
    });
  },
  deletePhilosophy(id: string): Promise<void> {
    return requestData<void>(`/admin/philosophy/${encodeURIComponent(id)}`, { method: 'DELETE' });
  },

  /* Teachers */
  listTeachers(status?: ContentStatus, signal?: AbortSignal): Promise<Teacher[]> {
    const qs = buildQueryString({ status });
    return requestData<Teacher[]>(`/admin/teachers${qs}`, { signal });
  },
  createTeacher(
    payload: Omit<Partial<Teacher>, 'classrooms'> & { classrooms?: TeacherClassroomAssignment[] },
  ): Promise<Teacher> {
    return requestData<Teacher>('/admin/teachers', { method: 'POST', body: payload });
  },
  updateTeacher(
    id: string,
    payload: Omit<Partial<Teacher>, 'classrooms'> & { classrooms?: TeacherClassroomAssignment[] },
  ): Promise<Teacher> {
    return requestData<Teacher>(`/admin/teachers/${encodeURIComponent(id)}`, {
      method: 'PATCH',
      body: payload,
    });
  },
  deleteTeacher(id: string): Promise<void> {
    return requestData<void>(`/admin/teachers/${encodeURIComponent(id)}`, { method: 'DELETE' });
  },

  /* Facilities */
  listFacilities(status?: ContentStatus, signal?: AbortSignal): Promise<Facility[]> {
    const qs = buildQueryString({ status });
    return requestData<Facility[]>(`/admin/facilities${qs}`, { signal });
  },
  createFacility(payload: Partial<Facility> & { zone: FacilityZone }): Promise<Facility> {
    return requestData<Facility>('/admin/facilities', { method: 'POST', body: payload });
  },
  updateFacility(id: string, payload: Partial<Facility>): Promise<Facility> {
    return requestData<Facility>(`/admin/facilities/${encodeURIComponent(id)}`, {
      method: 'PATCH',
      body: payload,
    });
  },
  deleteFacility(id: string): Promise<void> {
    return requestData<void>(`/admin/facilities/${encodeURIComponent(id)}`, { method: 'DELETE' });
  },

  /* Announcements */
  listAnnouncements(
    params: { status?: ContentStatus; page?: number; page_size?: number } = {},
    signal?: AbortSignal,
  ): Promise<PagedResult<Announcement>> {
    const qs = buildQueryString({
      status: params.status,
      page: params.page ?? 1,
      page_size: params.page_size ?? 50,
    });
    return requestPaged<Announcement>(`/admin/announcements${qs}`, { signal });
  },
  createAnnouncement(payload: {
    category: AnnouncementCategory;
    title: string;
    summary?: string;
    body_md: string;
    is_pinned?: boolean;
    status?: ContentStatus;
    publish_at?: string | null;
    unpublish_at?: string | null;
  }): Promise<Announcement> {
    return requestData<Announcement>('/admin/announcements', { method: 'POST', body: payload });
  },
  updateAnnouncement(
    id: string,
    payload: Partial<{
      category: AnnouncementCategory;
      title: string;
      summary: string;
      body_md: string;
      is_pinned: boolean;
      status: ContentStatus;
      publish_at: string | null;
      unpublish_at: string | null;
    }>,
  ): Promise<Announcement> {
    return requestData<Announcement>(`/admin/announcements/${encodeURIComponent(id)}`, {
      method: 'PATCH',
      body: payload,
    });
  },
  deleteAnnouncement(id: string): Promise<void> {
    return requestData<void>(`/admin/announcements/${encodeURIComponent(id)}`, { method: 'DELETE' });
  },
  updateAnnouncementStatus(id: string, status: ContentStatus): Promise<Announcement> {
    return requestData<Announcement>(`/admin/announcements/${encodeURIComponent(id)}/status`, {
      method: 'PATCH',
      body: { status },
    });
  },

  /* Calendar Events */
  listCalendarEvents(
    params: { status?: ContentStatus; from?: string; to?: string } = {},
    signal?: AbortSignal,
  ): Promise<CalendarEvent[]> {
    const qs = buildQueryString({
      status: params.status,
      from: params.from,
      to: params.to,
    });
    return requestData<CalendarEvent[]>(`/admin/calendar/events${qs}`, { signal });
  },
  createCalendarEvent(payload: {
    category: EventCategory;
    title: string;
    location?: string;
    starts_at: string;
    ends_at: string;
    is_all_day?: boolean;
    description?: string;
    linked_announcement_id?: string | null;
    linked_tour_slot_id?: string | null;
  }): Promise<CalendarEvent> {
    return requestData<CalendarEvent>('/admin/calendar/events', { method: 'POST', body: payload });
  },
  updateCalendarEvent(
    id: string,
    payload: Partial<{
      category: EventCategory;
      title: string;
      location: string | null;
      starts_at: string;
      ends_at: string;
      is_all_day: boolean;
      description: string | null;
      linked_announcement_id: string | null;
      linked_tour_slot_id: string | null;
    }>,
  ): Promise<CalendarEvent> {
    return requestData<CalendarEvent>(`/admin/calendar/events/${encodeURIComponent(id)}`, {
      method: 'PATCH',
      body: payload,
    });
  },
  deleteCalendarEvent(id: string): Promise<void> {
    return requestData<void>(`/admin/calendar/events/${encodeURIComponent(id)}`, { method: 'DELETE' });
  },

  /* Tour Slots & Bookings */
  createTourSlot(payload: {
    slot_date: string;
    start_time: string;
    end_time: string;
    capacity: number;
    is_open?: boolean;
    location?: string;
    notes?: string;
  }): Promise<TourSlot> {
    return requestData<TourSlot>('/admin/tour-slots', { method: 'POST', body: payload });
  },
  listTourBookings(
    params: { status?: TourStatus; slot_id?: string; q?: string; page?: number; page_size?: number } = {},
    signal?: AbortSignal,
  ): Promise<PagedResult<TourBooking>> {
    const qs = buildQueryString({
      status: params.status,
      slot_id: params.slot_id,
      q: params.q,
      page: params.page ?? 1,
      page_size: params.page_size ?? 20,
    });
    return requestPaged<TourBooking>(`/admin/tour-bookings${qs}`, { signal });
  },
  updateTourBookingStatus(
    id: string,
    payload: { status: TourStatus; admin_note?: string; notify_parent?: boolean },
  ): Promise<TourBooking> {
    return requestData<TourBooking>(`/admin/tour-bookings/${encodeURIComponent(id)}/status`, {
      method: 'PATCH',
      body: payload,
    });
  },

  /* Users, Invitations, Classrooms, Students */
  listUsers(
    params: { role?: UserRole; page?: number; page_size?: number } = {},
    signal?: AbortSignal,
  ): Promise<PagedResult<AdminUserItem>> {
    const qs = buildQueryString({
      role: params.role,
      page: params.page ?? 1,
      page_size: params.page_size ?? 20,
    });
    return requestPaged<AdminUserItem>(`/admin/users${qs}`, { signal });
  },
  createParentInvitation(payload: {
    email: string;
    full_name: string;
    relationship: string;
    student_ids: string[];
    expires_in_hours?: number;
  }): Promise<ParentInvitationItem> {
    return requestData<ParentInvitationItem>('/admin/parent-invitations', {
      method: 'POST',
      body: payload,
    });
  },
  listClassrooms(signal?: AbortSignal): Promise<Classroom[]> {
    return requestData<Classroom[]>('/admin/classrooms', { signal });
  },
  createStudent(payload: {
    id?: string;
    classroom_id: string;
    full_name: string;
    nickname?: string;
    birth_date: string;
    allergies?: string;
    health_note?: string;
  }): Promise<StudentSummary> {
    return requestData<StudentSummary>('/admin/students', {
      method: 'POST',
      body: payload,
    });
  },
  setStudentGuardians(studentId: string, guardians: GuardianInfo[]): Promise<void> {
    return requestData<void>(`/admin/students/${encodeURIComponent(studentId)}/guardians`, {
      method: 'PUT',
      body: { guardians },
    });
  },

  /* Audit Logs */
  listAuditLogs(
    params: { actor_id?: string; action?: string; from?: string; to?: string; page?: number; page_size?: number } = {},
    signal?: AbortSignal,
  ): Promise<PagedResult<AuditLogItem>> {
    const qs = buildQueryString({
      actor_id: params.actor_id,
      action: params.action,
      from: params.from,
      to: params.to,
      page: params.page ?? 1,
      page_size: params.page_size ?? 20,
    });
    return requestPaged<AuditLogItem>(`/admin/audit-logs${qs}`, { signal });
  },
};
