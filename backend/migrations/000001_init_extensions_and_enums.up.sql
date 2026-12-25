CREATE EXTENSION IF NOT EXISTS pgcrypto;

-- Domain ENUM types (10 types referenced across the 23 tables)
CREATE TYPE user_role AS ENUM ('admin', 'teacher', 'parent');
CREATE TYPE invite_status AS ENUM ('pending', 'accepted', 'expired', 'revoked');
CREATE TYPE content_status AS ENUM ('draft', 'published', 'archived');
CREATE TYPE media_visibility AS ENUM ('public', 'private');
CREATE TYPE facility_zone AS ENUM ('classroom', 'outdoor', 'library', 'montessori', 'garden', 'safety');
CREATE TYPE ann_category AS ENUM ('general', 'event', 'curriculum', 'health', 'admission');
CREATE TYPE event_category AS ENUM ('school_event', 'festival', 'holiday', 'workshop', 'tour');
CREATE TYPE tour_status AS ENUM ('pending', 'confirmed', 'cancelled', 'completed', 'no_show');
CREATE TYPE entry_status AS ENUM ('draft', 'published');
CREATE TYPE notif_kind AS ENUM (
    'contact_entry_published',
    'contact_entry_ack',
    'contact_message_new',
    'tour_booking_created',
    'tour_booking_updated',
    'announcement_published',
    'system'
);

CREATE OR REPLACE FUNCTION set_updated_at()
RETURNS TRIGGER AS $$
BEGIN
    NEW.updated_at = NOW();
    RETURN NEW;
END;
$$ LANGUAGE plpgsql;
