-- Domain 1: Identity & RBAC

CREATE TABLE users (
    id                 UUID         PRIMARY KEY DEFAULT gen_random_uuid(),
    email              VARCHAR(255) NOT NULL,
    password_hash      TEXT         NOT NULL,
    role               user_role    NOT NULL,
    full_name          VARCHAR(80)  NOT NULL,
    phone              VARCHAR(30)  NULL,
    is_active          BOOLEAN      NOT NULL DEFAULT TRUE,
    failed_login_count SMALLINT     NOT NULL DEFAULT 0,
    locked_until       TIMESTAMPTZ  NULL,
    last_login_at      TIMESTAMPTZ  NULL,
    created_at         TIMESTAMPTZ  NOT NULL DEFAULT NOW(),
    updated_at         TIMESTAMPTZ  NOT NULL DEFAULT NOW()
);

CREATE UNIQUE INDEX uq_users_email_lower ON users (lower(email));

CREATE TRIGGER trg_users_updated_at
    BEFORE UPDATE ON users
    FOR EACH ROW EXECUTE FUNCTION set_updated_at();

CREATE TABLE refresh_tokens (
    id          UUID         PRIMARY KEY DEFAULT gen_random_uuid(),
    user_id     UUID         NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    token_hash  CHAR(64)     NOT NULL UNIQUE,
    device_info VARCHAR(160) NULL,
    expires_at  TIMESTAMPTZ  NOT NULL,
    revoked_at  TIMESTAMPTZ  NULL,
    created_at  TIMESTAMPTZ  NOT NULL DEFAULT NOW()
);

CREATE INDEX idx_refresh_tokens_user_active
    ON refresh_tokens (user_id)
    WHERE revoked_at IS NULL;

CREATE TABLE parent_invitations (
    id               UUID          PRIMARY KEY DEFAULT gen_random_uuid(),
    email            VARCHAR(255)  NOT NULL,
    full_name        VARCHAR(80)   NOT NULL,
    relationship     VARCHAR(32)   NOT NULL,
    token_hash       CHAR(64)      NOT NULL UNIQUE,
    student_ids      JSONB         NOT NULL DEFAULT '[]'::jsonb,
    status           invite_status NOT NULL DEFAULT 'pending',
    invited_by       UUID          NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
    accepted_user_id UUID          NULL REFERENCES users(id) ON DELETE SET NULL,
    expires_at       TIMESTAMPTZ   NOT NULL,
    accepted_at      TIMESTAMPTZ   NULL,
    created_at       TIMESTAMPTZ   NOT NULL DEFAULT NOW()
);

CREATE INDEX idx_parent_invitations_email_status
    ON parent_invitations (lower(email), status);
