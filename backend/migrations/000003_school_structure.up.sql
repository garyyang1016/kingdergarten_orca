-- Domain 2: School Structure
-- Note: teachers.photo_asset_id and students.avatar_asset_id foreign keys
-- are added in 000004 after media_assets is created to avoid circular deps.

CREATE TABLE classrooms (
    id          UUID        PRIMARY KEY DEFAULT gen_random_uuid(),
    code        VARCHAR(32) NOT NULL UNIQUE,
    name        VARCHAR(60) NOT NULL,
    age_group   VARCHAR(32) NOT NULL,
    capacity    SMALLINT    NOT NULL DEFAULT 16 CHECK (capacity > 0),
    school_year VARCHAR(16) NOT NULL DEFAULT '115',
    sort_order  INT         NOT NULL DEFAULT 0,
    is_active   BOOLEAN     NOT NULL DEFAULT TRUE,
    created_at  TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at  TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TRIGGER trg_classrooms_updated_at
    BEFORE UPDATE ON classrooms
    FOR EACH ROW EXECUTE FUNCTION set_updated_at();

CREATE TABLE teachers (
    id               UUID           PRIMARY KEY DEFAULT gen_random_uuid(),
    user_id          UUID           NULL UNIQUE REFERENCES users(id) ON DELETE SET NULL,
    display_name     VARCHAR(80)    NOT NULL,
    title            VARCHAR(60)    NOT NULL,
    credentials      TEXT           NULL,
    bio              TEXT           NULL,
    specialties      TEXT[]         NOT NULL DEFAULT '{}',
    years_experience SMALLINT       NOT NULL DEFAULT 0 CHECK (years_experience >= 0),
    photo_asset_id   UUID           NULL,
    status           content_status NOT NULL DEFAULT 'draft',
    sort_order       INT            NOT NULL DEFAULT 0,
    created_at       TIMESTAMPTZ    NOT NULL DEFAULT NOW(),
    updated_at       TIMESTAMPTZ    NOT NULL DEFAULT NOW()
);

CREATE TRIGGER trg_teachers_updated_at
    BEFORE UPDATE ON teachers
    FOR EACH ROW EXECUTE FUNCTION set_updated_at();

CREATE TABLE classroom_teachers (
    classroom_id UUID        NOT NULL REFERENCES classrooms(id) ON DELETE CASCADE,
    teacher_id   UUID        NOT NULL REFERENCES teachers(id) ON DELETE CASCADE,
    is_lead      BOOLEAN     NOT NULL DEFAULT FALSE,
    assigned_at  TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    PRIMARY KEY (classroom_id, teacher_id)
);

CREATE TABLE students (
    id              UUID        PRIMARY KEY DEFAULT gen_random_uuid(),
    classroom_id    UUID        NOT NULL REFERENCES classrooms(id) ON DELETE RESTRICT,
    full_name       VARCHAR(80) NOT NULL,
    nickname        VARCHAR(40) NULL,
    birth_date      DATE        NOT NULL,
    allergies       TEXT        NULL,
    health_note     TEXT        NULL,
    avatar_asset_id UUID        NULL,
    is_active       BOOLEAN     NOT NULL DEFAULT TRUE,
    created_at      TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at      TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX idx_students_classroom_active
    ON students (classroom_id, is_active);

CREATE TRIGGER trg_students_updated_at
    BEFORE UPDATE ON students
    FOR EACH ROW EXECUTE FUNCTION set_updated_at();

CREATE TABLE student_guardians (
    student_id            UUID        NOT NULL REFERENCES students(id) ON DELETE CASCADE,
    guardian_user_id      UUID        NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    relationship          VARCHAR(32) NOT NULL,
    is_primary_pickup     BOOLEAN     NOT NULL DEFAULT FALSE,
    can_sign_contact_book BOOLEAN     NOT NULL DEFAULT TRUE,
    created_at            TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    PRIMARY KEY (student_id, guardian_user_id)
);

CREATE INDEX idx_student_guardians_user
    ON student_guardians (guardian_user_id);
