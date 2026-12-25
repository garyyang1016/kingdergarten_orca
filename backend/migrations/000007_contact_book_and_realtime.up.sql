-- Domain 5: Contact Book & Realtime

CREATE TABLE contact_book_entries (
    id                UUID         PRIMARY KEY DEFAULT gen_random_uuid(),
    student_id        UUID         NOT NULL REFERENCES students(id) ON DELETE RESTRICT,
    classroom_id      UUID         NOT NULL REFERENCES classrooms(id) ON DELETE RESTRICT,
    entry_date        DATE         NOT NULL,
    status            entry_status NOT NULL DEFAULT 'draft',
    meals_json        JSONB        NOT NULL DEFAULT '{}'::jsonb,
    water_ml          INT          NULL CHECK (water_ml IS NULL OR (water_ml >= 0 AND water_ml <= 3000)),
    nap_start         TIME         NULL,
    nap_end           TIME         NULL,
    nap_quality       VARCHAR(40)  NULL,
    temperatures_json JSONB        NOT NULL DEFAULT '[]'::jsonb,
    bowel_note        VARCHAR(60)  NULL,
    mood_tags         TEXT[]       NOT NULL DEFAULT '{}',
    health_note       TEXT         NULL,
    pickup_info       TEXT         NULL,
    teacher_note      TEXT         NULL,
    author_teacher_id UUID         NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
    published_at      TIMESTAMPTZ  NULL,
    ack_by_user_id    UUID         NULL REFERENCES users(id) ON DELETE SET NULL,
    ack_note          TEXT         NULL,
    ack_at            TIMESTAMPTZ  NULL,
    created_at        TIMESTAMPTZ  NOT NULL DEFAULT NOW(),
    updated_at        TIMESTAMPTZ  NOT NULL DEFAULT NOW(),
    UNIQUE (student_id, entry_date)
);

CREATE TRIGGER trg_contact_book_entries_updated_at
    BEFORE UPDATE ON contact_book_entries
    FOR EACH ROW EXECUTE FUNCTION set_updated_at();

CREATE TABLE contact_book_attachments (
    id             UUID         PRIMARY KEY DEFAULT gen_random_uuid(),
    entry_id       UUID         NOT NULL REFERENCES contact_book_entries(id) ON DELETE CASCADE,
    media_asset_id UUID         NOT NULL REFERENCES media_assets(id) ON DELETE RESTRICT,
    caption        VARCHAR(120) NULL,
    sort_order     INT          NOT NULL DEFAULT 0,
    UNIQUE (entry_id, media_asset_id)
);

CREATE TABLE contact_threads (
    id              UUID        PRIMARY KEY DEFAULT gen_random_uuid(),
    student_id      UUID        NOT NULL UNIQUE REFERENCES students(id) ON DELETE RESTRICT,
    last_seq_id     BIGINT      NOT NULL DEFAULT 0,
    last_message_at TIMESTAMPTZ NULL,
    created_at      TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE contact_messages (
    id                  UUID        PRIMARY KEY DEFAULT gen_random_uuid(),
    thread_id           UUID        NOT NULL REFERENCES contact_threads(id) ON DELETE CASCADE,
    seq_id              BIGINT      NOT NULL,
    client_msg_id       VARCHAR(64) NOT NULL,
    sender_id           UUID        NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
    sender_role         user_role   NOT NULL,
    body                TEXT        NOT NULL DEFAULT '',
    attachment_asset_id UUID        NULL REFERENCES media_assets(id) ON DELETE SET NULL,
    created_at          TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    UNIQUE (thread_id, seq_id),
    UNIQUE (thread_id, sender_id, client_msg_id)
);

CREATE INDEX idx_contact_messages_thread_seq
    ON contact_messages (thread_id, seq_id DESC);

CREATE TABLE message_read_receipts (
    message_id UUID        NOT NULL REFERENCES contact_messages(id) ON DELETE CASCADE,
    user_id    UUID        NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    read_at    TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    PRIMARY KEY (message_id, user_id)
);
