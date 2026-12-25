export type UserRole = 'admin' | 'teacher' | 'parent';
export type ContentStatus = 'draft' | 'published' | 'archived';
export type InviteStatus = 'pending' | 'accepted' | 'expired' | 'revoked';
export type MediaVisibility = 'public' | 'private';
export type FacilityZone = 'classroom' | 'outdoor' | 'library' | 'montessori' | 'garden' | 'safety';
export type AnnouncementCategory = 'general' | 'event' | 'curriculum' | 'health' | 'admission';
export type EventCategory = 'school_event' | 'festival' | 'holiday' | 'workshop' | 'tour';
export type TourStatus = 'pending' | 'confirmed' | 'cancelled' | 'completed' | 'no_show';
export type EntryStatus = 'draft' | 'published';

export type NotifKind =
  | 'contact_entry_published'
  | 'contact_entry_ack'
  | 'contact_message_new'
  | 'tour_booking_created'
  | 'tour_booking_updated'
  | 'announcement_published'
  | 'system';

export interface UserSummary {
  id: string;
  email: string;
  full_name: string;
  role: UserRole;
  phone?: string | null;
  is_active?: boolean;
  last_login_at?: string | null;
  classrooms?: Classroom[];
  students?: StudentSummary[];
}

export interface AuthTokenResponse {
  access_token: string;
  expires_in_sec: number;
  user: UserSummary;
}

export interface WsTicketResponse {
  ticket: string;
  expires_in_sec: number;
}

export interface InvitationVerifyResponse {
  masked_email?: string;
  full_name: string;
  relationship: string;
  expires_at?: string;
  students: Array<{
    id: string;
    display_name: string;
    classroom_name?: string;
  }>;
}

export interface PhilosophySection {
  id: string;
  slug: string;
  section_type: 'vision' | 'domain' | 'theme' | 'schedule_item' | string;
  title: string;
  subtitle?: string | null;
  body_md?: string | null;
  meta_json?: {
    time?: string;
    icon?: string;
    [key: string]: unknown;
  };
  cover_asset_id?: string | null;
  cover_url?: string | null;
  status: ContentStatus;
  sort_order: number;
  updated_at?: string;
}

export interface ClassroomTeacherSummary {
  id: string;
  name?: string;
  display_name?: string;
  title?: string;
  is_lead?: boolean;
}

export interface Classroom {
  id: string;
  code: string;
  name: string;
  age_group: string;
  capacity?: number;
  school_year?: string;
  sort_order?: number;
  is_active?: boolean;
  student_count?: number;
  published_today_count?: number;
  acked_today_count?: number;
  teachers?: ClassroomTeacherSummary[];
}

export interface TeacherClassroomRef {
  classroom_id?: string;
  id?: string;
  name?: string;
  classroom_name?: string;
  age_group?: string;
  is_lead?: boolean;
}

export interface Teacher {
  id: string;
  user_id?: string | null;
  display_name: string;
  title: string;
  credentials?: string | null;
  bio?: string | null;
  specialties: string[];
  years_experience: number;
  photo_asset_id?: string | null;
  photo_url?: string | null;
  status: ContentStatus;
  sort_order: number;
  classrooms?: TeacherClassroomRef[];
  updated_at?: string;
}

export interface Facility {
  id: string;
  zone: FacilityZone;
  name: string;
  area_label?: string | null;
  description: string;
  safety_badges: string[];
  cover_asset_id?: string | null;
  cover_url?: string | null;
  status: ContentStatus;
  sort_order: number;
  updated_at?: string;
}

export interface MediaAsset {
  id: string;
  visibility: MediaVisibility;
  original_name: string;
  mime_type: string;
  size_bytes: number;
  url?: string | null;
  public_url?: string | null;
  caption?: string | null;
  created_at?: string;
}

export interface SignedUrlResponse {
  signed_url: string;
  expires_in_sec: number;
}

export interface LinkedCalendarSummary {
  id: string;
  title: string;
  category?: EventCategory;
  starts_at: string;
  ends_at?: string;
  location?: string | null;
  linked_tour_slot_id?: string | null;
  remaining_seats?: number | null;
}

export interface Announcement {
  id: string;
  category: AnnouncementCategory;
  title: string;
  summary: string;
  body_md?: string;
  is_pinned: boolean;
  status: ContentStatus;
  publish_at?: string | null;
  unpublish_at?: string | null;
  view_count?: number;
  author_name?: string | null;
  cover_url?: string | null;
  attachments?: Array<{
    media_asset_id: string;
    display_name: string;
    size_bytes?: number;
    url?: string;
  }>;
  linked_events?: LinkedCalendarSummary[];
  linked_calendar_event?: LinkedCalendarSummary | null;
  created_at?: string;
  updated_at?: string;
}

export interface TourSlot {
  id: string;
  slot_date: string;
  start_time: string;
  end_time: string;
  capacity: number;
  booked_count: number;
  remaining?: number;
  is_open: boolean;
  location?: string | null;
  notes?: string | null;
  linked_event_id?: string | null;
}

export interface CalendarEvent {
  id: string;
  category: EventCategory;
  title: string;
  location?: string | null;
  starts_at: string;
  ends_at: string;
  is_all_day: boolean;
  description?: string | null;
  linked_announcement_id?: string | null;
  linked_announcement?: {
    id: string;
    title: string;
    category?: AnnouncementCategory;
    summary?: string;
  } | null;
  linked_tour_slot_id?: string | null;
  linked_tour_slot?: TourSlot | null;
  status?: ContentStatus;
}

export interface CreateTourBookingRequest {
  slot_id: string;
  parent_name: string;
  phone: string;
  email: string;
  child_name: string;
  child_birth_date: string;
  attendee_adults: number;
  attendee_kids: number;
  expected_enrollment?: string;
  note?: string;
}

export interface TourBooking {
  id: string;
  booking_code: string;
  slot_id: string;
  slot_date?: string;
  start_time?: string;
  end_time?: string;
  slot?: TourSlot | null;
  parent_name: string;
  phone?: string;
  phone_masked?: string;
  email?: string;
  child_name: string;
  child_birth_date?: string;
  attendee_adults: number;
  attendee_kids: number;
  expected_enrollment?: string | null;
  note?: string | null;
  status: TourStatus;
  admin_note?: string | null;
  created_at?: string;
  reviewed_at?: string | null;
}

export interface GuardianInfo {
  user_id: string;
  display_name?: string;
  full_name?: string;
  email?: string;
  relationship: string;
  is_primary_pickup?: boolean;
  can_sign_contact_book?: boolean;
}

export interface StudentSummary {
  id: string;
  classroom_id: string;
  classroom_name?: string;
  age_group?: string;
  full_name: string;
  nickname?: string | null;
  birth_date?: string;
  allergies?: string | null;
  health_note?: string | null;
  is_active?: boolean;
  today_entry_status?: EntryStatus | null;
  today_acked?: boolean;
  unread_count?: number;
  lead_teacher_name?: string | null;
  guardians?: GuardianInfo[];
}

export interface TemperatureRecord {
  at: string;
  c: number;
}

export interface MealsRecord {
  breakfast?: string;
  lunch?: string;
  snack?: string;
  note?: string;
}

export interface ContactBookAttachment {
  id?: string;
  media_asset_id: string;
  caption?: string | null;
  original_name?: string;
  mime_type?: string;
}

export interface ContactBookEntry {
  id: string;
  student_id: string;
  classroom_id?: string;
  entry_date: string;
  status: EntryStatus;
  meals_json: MealsRecord;
  water_ml?: number | null;
  nap_start?: string | null;
  nap_end?: string | null;
  nap_quality?: string | null;
  temperatures_json: TemperatureRecord[];
  bowel_note?: string | null;
  mood_tags: string[];
  health_note?: string | null;
  pickup_info?: string | null;
  teacher_note?: string | null;
  author_teacher_name?: string | null;
  published_at?: string | null;
  ack_by_user_id?: string | null;
  ack_by_name?: string | null;
  ack_note?: string | null;
  ack_at?: string | null;
  attachments?: ContactBookAttachment[];
  updated_at?: string;
}

export interface UpsertContactEntryRequest {
  student_id: string;
  entry_date: string;
  meals_json?: MealsRecord;
  water_ml?: number;
  nap_start?: string;
  nap_end?: string;
  nap_quality?: string;
  temperatures_json?: TemperatureRecord[];
  bowel_note?: string;
  mood_tags?: string[];
  health_note?: string;
  pickup_info?: string;
  teacher_note?: string;
  attachment_asset_ids?: string[];
}

export interface ChatAttachment {
  asset_id: string;
  original_name: string;
  mime_type: string;
}

export interface ContactMessage {
  message_id: string;
  thread_id?: string;
  student_id?: string;
  seq_id: number;
  client_msg_id?: string;
  sender_id: string;
  sender_name?: string;
  sender_role: UserRole;
  body: string;
  attachment?: ChatAttachment | null;
  attachment_asset_id?: string | null;
  created_at: string;
  status?: 'sending' | 'sent' | 'failed';
  read_by?: Array<{
    user_id: string;
    user_name?: string;
    read_at?: string;
  }>;
}

export interface ContactMessagesResponse {
  thread_id: string | null;
  student_id: string;
  last_seq_id: number;
  messages: ContactMessage[];
}

export interface AppNotification {
  id: string;
  kind: NotifKind;
  title: string;
  body: string;
  payload_json?: {
    student_id?: string;
    entry_date?: string;
    booking_code?: string;
    announcement_id?: string;
    [key: string]: unknown;
  };
  is_read: boolean;
  read_at?: string | null;
  created_at: string;
}

export interface AdminUserItem {
  id: string;
  email: string;
  full_name: string;
  role: UserRole;
  phone?: string | null;
  is_active: boolean;
  last_login_at?: string | null;
  related_summary?: string | null;
  created_at?: string;
}

export interface ParentInvitationItem {
  id: string;
  email: string;
  full_name: string;
  relationship: string;
  student_ids: string[];
  status: InviteStatus;
  expires_at: string;
  invitation_token?: string;
  created_at?: string;
}

export interface AuditLogItem {
  id: string;
  actor_id?: string | null;
  actor_name?: string | null;
  actor_role: string;
  action: string;
  entity_type: string;
  entity_id?: string | null;
  diff_json?: Record<string, unknown> | null;
  ip_addr?: string | null;
  created_at: string;
}
