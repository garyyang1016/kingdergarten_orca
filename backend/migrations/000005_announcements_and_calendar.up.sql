-- Domain 4a: Announcements & Calendar
-- Note: calendar_events.linked_tour_slot_id FK is added in 000006.

CREATE TABLE announcements (
    id             UUID           PRIMARY KEY DEFAULT gen_random_uuid(),
    category       ann_category   NOT NULL DEFAULT 'general',
    title          VARCHAR(180)   NOT NULL,
    summary        VARCHAR(300)   NOT NULL DEFAULT '',
    body_md        TEXT           NOT NULL,
    is_pinned      BOOLEAN        NOT NULL DEFAULT FALSE,
    status         content_status NOT NULL DEFAULT 'draft',
    publish_at     TIMESTAMPTZ    NULL,
    unpublish_at   TIMESTAMPTZ    NULL,
    view_count     INT            NOT NULL DEFAULT 0,
    cover_asset_id UUID           NULL REFERENCES media_assets(id) ON DELETE SET NULL,
    author_id      UUID           NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
    created_at     TIMESTAMPTZ    NOT NULL DEFAULT NOW(),
    updated_at     TIMESTAMPTZ    NOT NULL DEFAULT NOW()
);

CREATE INDEX idx_announcements_public
    ON announcements (status, is_pinned DESC, publish_at DESC);

CREATE TRIGGER trg_announcements_updated_at
    BEFORE UPDATE ON announcements
    FOR EACH ROW EXECUTE FUNCTION set_updated_at();

CREATE TABLE announcement_attachments (
    announcement_id UUID         NOT NULL REFERENCES announcements(id) ON DELETE CASCADE,
    media_asset_id  UUID         NOT NULL REFERENCES media_assets(id) ON DELETE RESTRICT,
    display_name    VARCHAR(160) NOT NULL,
    sort_order      INT          NOT NULL DEFAULT 0,
    PRIMARY KEY (announcement_id, media_asset_id)
);

CREATE TABLE calendar_events (
    id                     UUID           PRIMARY KEY DEFAULT gen_random_uuid(),
    category               event_category NOT NULL,
    title                  VARCHAR(160)   NOT NULL,
    location               VARCHAR(120)   NULL,
    starts_at              TIMESTAMPTZ    NOT NULL,
    ends_at                TIMESTAMPTZ    NOT NULL CHECK (ends_at >= starts_at),
    is_all_day             BOOLEAN        NOT NULL DEFAULT FALSE,
    description            TEXT           NULL,
    linked_announcement_id UUID           NULL REFERENCES announcements(id) ON DELETE SET NULL,
    linked_tour_slot_id    UUID           NULL,
    status                 content_status NOT NULL DEFAULT 'published',
    created_by             UUID           NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
    created_at             TIMESTAMPTZ    NOT NULL DEFAULT NOW(),
    updated_at             TIMESTAMPTZ    NOT NULL DEFAULT NOW()
);

CREATE INDEX idx_calendar_events_range
    ON calendar_events (starts_at, ends_at, category);

CREATE TRIGGER trg_calendar_events_updated_at
    BEFORE UPDATE ON calendar_events
    FOR EACH ROW EXECUTE FUNCTION set_updated_at();
