use serde_json::Value;
use sqlx::{PgPool, Row};
use uuid::Uuid;

#[derive(Debug, Clone)]
pub struct NewNotification {
    pub user_id: Uuid,
    pub kind: &'static str,
    pub title: String,
    pub body: String,
    pub payload_json: Value,
}

#[derive(Debug, Clone)]
pub struct CreatedNotification {
    pub id: Uuid,
    pub user_id: Uuid,
    pub kind: String,
    pub title: String,
    pub body: String,
    pub payload_json: Value,
    pub unread_count: i64,
}

/// NotificationAdapter abstraction (in-app DB + mock/log email sink in Phase 2).
pub trait NotificationAdapter: Send + Sync {
    fn log_external_dispatch(&self, channel: &str, recipient: &str, subject: &str, summary: &str);
}

#[derive(Default)]
pub struct MockLogNotificationAdapter;

impl NotificationAdapter for MockLogNotificationAdapter {
    fn log_external_dispatch(&self, channel: &str, recipient: &str, subject: &str, summary: &str) {
        // Mask email lightly in logs while keeping operational visibility without leaking tokens.
        let masked_recipient = if recipient.contains('@') {
            crate::security::tokens::mask_email(recipient)
        } else {
            "***".to_string()
        };
        tracing::info!(
            channel = channel,
            recipient = %masked_recipient,
            subject = subject,
            summary = summary,
            "mock notification dispatched (no external SMTP/SMS configured)"
        );
    }
}

/// Persists an in-app notification row and returns the created record with updated unread count.
pub async fn create_in_app_notification(
    pool: &PgPool,
    n: NewNotification,
) -> Result<CreatedNotification, sqlx::Error> {
    let row = sqlx::query(
        "INSERT INTO notifications (id, user_id, kind, title, body, payload_json) \
         VALUES ($1, $2, $3::notif_kind, $4, $5, $6) \
         RETURNING id, user_id, kind::text AS kind, title, body, payload_json",
    )
    .bind(Uuid::now_v7())
    .bind(n.user_id)
    .bind(n.kind)
    .bind(&n.title)
    .bind(&n.body)
    .bind(&n.payload_json)
    .fetch_one(pool)
    .await?;

    let unread_count: i64 = sqlx::query_scalar(
        "SELECT COUNT(*) FROM notifications WHERE user_id = $1 AND is_read = FALSE",
    )
    .bind(n.user_id)
    .fetch_one(pool)
    .await?;

    Ok(CreatedNotification {
        id: row.get("id"),
        user_id: row.get("user_id"),
        kind: row.get("kind"),
        title: row.get("title"),
        body: row.get("body"),
        payload_json: row.get("payload_json"),
        unread_count,
    })
}
