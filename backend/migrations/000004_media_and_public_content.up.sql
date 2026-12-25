-- Domain 3: Media & Public Content

CREATE TABLE media_assets (
    id             UUID             PRIMARY KEY DEFAULT gen_random_uuid(),
    visibility     media_visibility NOT NULL DEFAULT 'private',
    storage_driver VARCHAR(16)      NOT NULL DEFAULT 'local',
    storage_key    TEXT             NOT NULL UNIQUE,
    original_name  VARCHAR(255)     NOT NULL,
    mime_type      VARCHAR(100)     NOT NULL,
    size_bytes     BIGINT           NOT NULL CHECK (size_bytes > 0),
    sha256         CHAR(64)         NOT NULL,
    uploaded_by    UUID             NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
    created_at     TIMESTAMPTZ      NOT NULL DEFAULT NOW()
);

-- Complete circular-free FKs from 000003
ALTER TABLE teachers
    ADD CONSTRAINT fk_teachers_photo_asset
    FOREIGN KEY (photo_asset_id) REFERENCES media_assets(id) ON DELETE SET NULL;

ALTER TABLE students
    ADD CONSTRAINT fk_students_avatar_asset
    FOREIGN KEY (avatar_asset_id) REFERENCES media_assets(id) ON DELETE SET NULL;

CREATE TABLE philosophy_sections (
    id             UUID           PRIMARY KEY DEFAULT gen_random_uuid(),
    slug           VARCHAR(64)    NOT NULL UNIQUE,
    section_type   VARCHAR(32)    NOT NULL,
    title          VARCHAR(160)   NOT NULL,
    subtitle       VARCHAR(200)   NULL,
    body_md        TEXT           NULL,
    meta_json      JSONB          NOT NULL DEFAULT '{}'::jsonb,
    cover_asset_id UUID           NULL REFERENCES media_assets(id) ON DELETE SET NULL,
    status         content_status NOT NULL DEFAULT 'draft',
    sort_order     INT            NOT NULL DEFAULT 0,
    updated_by     UUID           NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
    created_at     TIMESTAMPTZ    NOT NULL DEFAULT NOW(),
    updated_at     TIMESTAMPTZ    NOT NULL DEFAULT NOW()
);

CREATE TRIGGER trg_philosophy_sections_updated_at
    BEFORE UPDATE ON philosophy_sections
    FOR EACH ROW EXECUTE FUNCTION set_updated_at();

CREATE TABLE facilities (
    id             UUID           PRIMARY KEY DEFAULT gen_random_uuid(),
    zone           facility_zone  NOT NULL,
    name           VARCHAR(100)   NOT NULL,
    area_label     VARCHAR(40)    NULL,
    description    TEXT           NOT NULL,
    safety_badges  JSONB          NOT NULL DEFAULT '[]'::jsonb,
    cover_asset_id UUID           NULL REFERENCES media_assets(id) ON DELETE SET NULL,
    status         content_status NOT NULL DEFAULT 'draft',
    sort_order     INT            NOT NULL DEFAULT 0,
    updated_by     UUID           NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
    created_at     TIMESTAMPTZ    NOT NULL DEFAULT NOW(),
    updated_at     TIMESTAMPTZ    NOT NULL DEFAULT NOW()
);

CREATE TRIGGER trg_facilities_updated_at
    BEFORE UPDATE ON facilities
    FOR EACH ROW EXECUTE FUNCTION set_updated_at();
