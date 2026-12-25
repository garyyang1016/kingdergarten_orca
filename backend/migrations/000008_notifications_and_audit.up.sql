-- Domain 6: Notifications & Audit (append-only audit_logs)

CREATE TABLE notifications (
    id           UUID         PRIMARY KEY DEFAULT gen_random_uuid(),
    user_id      UUID         NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    kind         notif_kind   NOT NULL,
    title        VARCHAR(160) NOT NULL,
    body         TEXT         NOT NULL,
    payload_json JSONB        NOT NULL DEFAULT '{}'::jsonb,
    is_read      BOOLEAN      NOT NULL DEFAULT FALSE,
    read_at      TIMESTAMPTZ  NULL,
    created_at   TIMESTAMPTZ  NOT NULL DEFAULT NOW()
);

CREATE INDEX idx_notifications_user_unread
    ON notifications (user_id, created_at DESC)
    WHERE is_read = FALSE;

CREATE TABLE audit_logs (
    id          UUID        PRIMARY KEY DEFAULT gen_random_uuid(),
    actor_id    UUID        NULL REFERENCES users(id) ON DELETE SET NULL,
    actor_role  VARCHAR(24) NOT NULL,
    action      VARCHAR(64) NOT NULL,
    entity_type VARCHAR(48) NOT NULL,
    entity_id   UUID        NULL,
    diff_json   JSONB       NULL,
    ip_addr     INET        NULL,
    user_agent  TEXT        NULL,
    created_at  TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX idx_audit_logs_created
    ON audit_logs (created_at DESC);

CREATE INDEX idx_audit_logs_actor
    ON audit_logs (actor_id, created_at DESC);
