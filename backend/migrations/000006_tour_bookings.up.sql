-- Domain 4b: Tour Slots & Tour Bookings

CREATE TABLE tour_slots (
    id           UUID         PRIMARY KEY DEFAULT gen_random_uuid(),
    slot_date    DATE         NOT NULL,
    start_time   TIME         NOT NULL,
    end_time     TIME         NOT NULL CHECK (end_time > start_time),
    capacity     SMALLINT     NOT NULL DEFAULT 8 CHECK (capacity > 0),
    booked_count SMALLINT     NOT NULL DEFAULT 0 CHECK (booked_count >= 0 AND booked_count <= capacity),
    is_open      BOOLEAN      NOT NULL DEFAULT TRUE,
    location     VARCHAR(120) NOT NULL DEFAULT '教學大樓 1F 接待廳',
    notes        TEXT         NULL,
    created_by   UUID         NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
    created_at   TIMESTAMPTZ  NOT NULL DEFAULT NOW(),
    updated_at   TIMESTAMPTZ  NOT NULL DEFAULT NOW(),
    UNIQUE (slot_date, start_time)
);

CREATE TRIGGER trg_tour_slots_updated_at
    BEFORE UPDATE ON tour_slots
    FOR EACH ROW EXECUTE FUNCTION set_updated_at();

-- Complete FK from 000005
ALTER TABLE calendar_events
    ADD CONSTRAINT fk_calendar_events_linked_tour_slot
    FOREIGN KEY (linked_tour_slot_id) REFERENCES tour_slots(id) ON DELETE SET NULL;

CREATE TABLE tour_bookings (
    id                  UUID         PRIMARY KEY DEFAULT gen_random_uuid(),
    booking_code        VARCHAR(16)  NOT NULL UNIQUE,
    slot_id             UUID         NOT NULL REFERENCES tour_slots(id) ON DELETE RESTRICT,
    parent_name         VARCHAR(80)  NOT NULL,
    phone               VARCHAR(30)  NOT NULL,
    email               VARCHAR(255) NOT NULL,
    child_name          VARCHAR(80)  NOT NULL,
    child_birth_date    DATE         NOT NULL,
    attendee_adults     SMALLINT     NOT NULL DEFAULT 1 CHECK (attendee_adults BETWEEN 1 AND 4),
    attendee_kids       SMALLINT     NOT NULL DEFAULT 1 CHECK (attendee_kids BETWEEN 1 AND 4),
    expected_enrollment VARCHAR(40)  NULL,
    note                TEXT         NULL,
    status              tour_status  NOT NULL DEFAULT 'pending',
    admin_note          TEXT         NULL,
    reviewed_by         UUID         NULL REFERENCES users(id) ON DELETE SET NULL,
    reviewed_at         TIMESTAMPTZ  NULL,
    created_at          TIMESTAMPTZ  NOT NULL DEFAULT NOW(),
    updated_at          TIMESTAMPTZ  NOT NULL DEFAULT NOW()
);

CREATE INDEX idx_tour_bookings_slot_active
    ON tour_bookings (slot_id, status)
    WHERE status IN ('pending', 'confirmed');

CREATE TRIGGER trg_tour_bookings_updated_at
    BEFORE UPDATE ON tour_bookings
    FOR EACH ROW EXECUTE FUNCTION set_updated_at();
