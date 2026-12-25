use chrono::{DateTime, Utc};
use serde::Serialize;
use serde_json::json;
use sqlx::{PgPool, Row};
use uuid::Uuid;

use crate::notifications::{create_in_app_notification, NewNotification};
use crate::security::auth_extractor::{
    list_student_guardian_user_ids, list_student_teacher_user_ids, UserRole,
};
use crate::ws::hub::WsHub;
use crate::ws::protocol::{
    format_taipei_rfc3339, AttachmentSummary, MessageNewData, NotificationNewData, ReadUpdatedData,
    WsEnvelope,
};

pub const MAX_MESSAGE_BODY_CHARS: usize = 2000;

#[derive(Debug, Clone, Serialize)]
pub struct ContactMessageView {
    pub id: Uuid,
    pub message_id: Uuid,
    pub thread_id: Uuid,
    pub student_id: Uuid,
    pub seq_id: i64,
    pub client_msg_id: String,
    pub sender_id: Uuid,
    pub sender_name: String,
    pub sender_role: String,
    pub body: String,
    pub attachment: Option<AttachmentSummary>,
    pub created_at: DateTime<Utc>,
    #[serde(skip_serializing_if = "std::ops::Not::not")]
    pub deduplicated: bool,
}

#[derive(Debug)]
pub enum SendMessageError {
    ReadOnlyRole,
    InvalidPayload(&'static str),
    InvalidAttachment(&'static str),
    Db(sqlx::Error),
}

impl From<sqlx::Error> for SendMessageError {
    fn from(v: sqlx::Error) -> Self {
        Self::Db(v)
    }
}

/// Validates message body and attachment constraints before persistence.
pub fn validate_message_input(
    client_msg_id: &str,
    body: Option<&str>,
    attachment_asset_id: Option<Uuid>,
) -> Result<(String, String), &'static str> {
    let cid = client_msg_id.trim();
    if cid.is_empty() || cid.len() > 64 {
        return Err("client_msg_id 長度須介於 1 到 64 字元");
    }
    let trimmed_body = body.unwrap_or("").trim();
    if trimmed_body.chars().count() > MAX_MESSAGE_BODY_CHARS {
        return Err("訊息內容不可超過 2000 字元");
    }
    if trimmed_body.is_empty() && attachment_asset_id.is_none() {
        return Err("訊息內容與附件至少須提供一項");
    }
    Ok((cid.to_string(), trimmed_body.to_string()))
}

/// Ensures a `contact_threads` row exists for the student and returns its `id`.
pub async fn ensure_thread(pool: &PgPool, student_id: Uuid) -> Result<Uuid, sqlx::Error> {
    let row = sqlx::query(
        "INSERT INTO contact_threads (id, student_id) VALUES ($1, $2) \
         ON CONFLICT (student_id) DO UPDATE SET student_id = EXCLUDED.student_id \
         RETURNING id",
    )
    .bind(Uuid::now_v7())
    .bind(student_id)
    .fetch_one(pool)
    .await?;
    Ok(row.get("id"))
}

/// Shared persistence service used by both WebSocket `message.send` and REST fallback `POST .../messages`.
/// Uses a transaction with `FOR UPDATE` on `contact_threads` to guarantee monotonic `seq_id`
/// and `UNIQUE (thread_id, sender_id, client_msg_id)` idempotency.
pub async fn send_contact_message(
    pool: &PgPool,
    hub: &WsHub,
    student_id: Uuid,
    sender_id: Uuid,
    sender_name: &str,
    sender_role: UserRole,
    client_msg_id: &str,
    body: Option<&str>,
    attachment_asset_id: Option<Uuid>,
    exclude_conn: Option<Uuid>,
) -> Result<ContactMessageView, SendMessageError> {
    if sender_role == UserRole::Admin {
        return Err(SendMessageError::ReadOnlyRole);
    }

    let (cid, trimmed_body) = validate_message_input(client_msg_id, body, attachment_asset_id)
        .map_err(SendMessageError::InvalidPayload)?;

    // Validate attachment belongs to uploader and is private
    let mut attachment_summary: Option<AttachmentSummary> = None;
    if let Some(asset_id) = attachment_asset_id {
        let row = sqlx::query(
            "SELECT id, visibility::text AS visibility, uploaded_by, original_name, mime_type \
             FROM media_assets WHERE id = $1",
        )
        .bind(asset_id)
        .fetch_optional(pool)
        .await?;

        let Some(r) = row else {
            return Err(SendMessageError::InvalidAttachment("附件不存在"));
        };
        let vis: String = r.get("visibility");
        let uploaded_by: Uuid = r.get("uploaded_by");
        if vis != "private" {
            return Err(SendMessageError::InvalidAttachment("聯絡簿附件必須為私密檔案"));
        }
        if uploaded_by != sender_id {
            return Err(SendMessageError::InvalidAttachment("無權引用他人上傳的附件"));
        }
        attachment_summary = Some(AttachmentSummary {
            asset_id: r.get("id"),
            original_name: r.get("original_name"),
            mime_type: r.get("mime_type"),
        });
    }

    // Ensure thread row exists before locking in tx
    let _ = ensure_thread(pool, student_id).await?;

    let mut tx = pool.begin().await?;
    let thread_row = sqlx::query(
        "SELECT id, last_seq_id FROM contact_threads WHERE student_id = $1 FOR UPDATE",
    )
    .bind(student_id)
    .fetch_one(&mut *tx)
    .await?;
    let thread_id: Uuid = thread_row.get("id");

    // Idempotency check for (thread_id, sender_id, client_msg_id)
    let existing = sqlx::query(
        "SELECT m.id, m.seq_id, m.client_msg_id, m.sender_id, m.sender_role::text AS sender_role, \
                m.body, m.created_at, \
                a.id AS att_id, a.original_name AS att_name, a.mime_type AS att_mime \
         FROM contact_messages m \
         LEFT JOIN media_assets a ON a.id = m.attachment_asset_id \
         WHERE m.thread_id = $1 AND m.sender_id = $2 AND m.client_msg_id = $3",
    )
    .bind(thread_id)
    .bind(sender_id)
    .bind(&cid)
    .fetch_optional(&mut *tx)
    .await?;

    if let Some(row) = existing {
        tx.commit().await?;
        let att_id: Option<Uuid> = row.get("att_id");
        let att = att_id.map(|id| AttachmentSummary {
            asset_id: id,
            original_name: row.get("att_name"),
            mime_type: row.get("att_mime"),
        });
        let msg_id: Uuid = row.get("id");
        return Ok(ContactMessageView {
            id: msg_id,
            message_id: msg_id,
            thread_id,
            student_id,
            seq_id: row.get("seq_id"),
            client_msg_id: row.get("client_msg_id"),
            sender_id: row.get("sender_id"),
            sender_name: sender_name.to_string(),
            sender_role: row.get("sender_role"),
            body: row.get("body"),
            attachment: att,
            created_at: row.get("created_at"),
            deduplicated: true,
        });
    }

    let new_seq: i64 = sqlx::query_scalar(
        "UPDATE contact_threads \
         SET last_seq_id = last_seq_id + 1, last_message_at = NOW() \
         WHERE id = $1 \
         RETURNING last_seq_id",
    )
    .bind(thread_id)
    .fetch_one(&mut *tx)
    .await?;

    let msg_id = Uuid::now_v7();
    let inserted = sqlx::query(
        "INSERT INTO contact_messages \
         (id, thread_id, seq_id, client_msg_id, sender_id, sender_role, body, attachment_asset_id) \
         VALUES ($1, $2, $3, $4, $5, $6::user_role, $7, $8) \
         RETURNING created_at",
    )
    .bind(msg_id)
    .bind(thread_id)
    .bind(new_seq)
    .bind(&cid)
    .bind(sender_id)
    .bind(sender_role.as_str())
    .bind(&trimmed_body)
    .bind(attachment_asset_id)
    .fetch_one(&mut *tx)
    .await?;
    let created_at: DateTime<Utc> = inserted.get("created_at");

    tx.commit().await?;

    // Broadcast message.new to other subscribers in thread:{student_id}
    let event = WsEnvelope::server(
        "message.new",
        MessageNewData {
            message_id: msg_id,
            thread_id,
            student_id,
            seq_id: new_seq,
            sender_id,
            sender_name: sender_name.to_string(),
            sender_role: sender_role.as_str().to_string(),
            body: trimmed_body.clone(),
            attachment: attachment_summary.clone(),
            created_at: format_taipei_rfc3339(created_at),
        },
    );
    if let Ok(payload) = event.to_json_string() {
        hub.broadcast_to_thread(student_id, &payload, exclude_conn);
    }

    // Create in-app notifications & emit notification.new to opposite participants
    let recipient_ids = match sender_role {
        UserRole::Teacher => list_student_guardian_user_ids(pool, student_id)
            .await
            .unwrap_or_default(),
        UserRole::Parent => list_student_teacher_user_ids(pool, student_id)
            .await
            .unwrap_or_default(),
        UserRole::Admin => Vec::new(),
    };

    let preview: String = if !trimmed_body.is_empty() {
        trimmed_body.chars().take(60).collect()
    } else {
        "傳送了一則附件".to_string()
    };

    for uid in recipient_ids {
        if uid == sender_id {
            continue;
        }
        if let Ok(notif) = create_in_app_notification(
            pool,
            NewNotification {
                user_id: uid,
                kind: "contact_message_new",
                title: format!("{sender_name} 傳送了新訊息"),
                body: preview.clone(),
                payload_json: json!({
                    "student_id": student_id,
                    "thread_id": thread_id,
                    "message_id": msg_id,
                    "seq_id": new_seq,
                }),
            },
        )
        .await
        {
            let ws_notif = WsEnvelope::server(
                "notification.new",
                NotificationNewData {
                    notification_id: notif.id,
                    kind: notif.kind,
                    title: notif.title,
                    body: notif.body,
                    unread_count: notif.unread_count,
                    payload: notif.payload_json,
                },
            );
            if let Ok(payload) = ws_notif.to_json_string() {
                hub.send_to_user(uid, &payload);
            }
        }
    }

    Ok(ContactMessageView {
        id: msg_id,
        message_id: msg_id,
        thread_id,
        student_id,
        seq_id: new_seq,
        client_msg_id: cid,
        sender_id,
        sender_name: sender_name.to_string(),
        sender_role: sender_role.as_str().to_string(),
        body: trimmed_body,
        attachment: attachment_summary,
        created_at,
        deduplicated: false,
    })
}

/// Marks messages in a student thread with `seq_id <= up_to_seq_id` as read by `user_id`
/// and broadcasts `read.updated` to `thread:{student_id}`.
pub async fn mark_thread_read(
    pool: &PgPool,
    hub: &WsHub,
    student_id: Uuid,
    user_id: Uuid,
    user_name: &str,
    up_to_seq_id: i64,
) -> Result<(Uuid, i64, DateTime<Utc>), sqlx::Error> {
    let thread_id = ensure_thread(pool, student_id).await?;
    let safe_seq = up_to_seq_id.max(0);
    let now = Utc::now();

    let count_row = sqlx::query(
        "WITH inserted AS ( \
            INSERT INTO message_read_receipts (message_id, user_id, read_at) \
            SELECT m.id, $2, $4 \
            FROM contact_messages m \
            WHERE m.thread_id = $1 AND m.seq_id <= $3 AND m.sender_id <> $2 \
            ON CONFLICT (message_id, user_id) DO NOTHING \
            RETURNING 1 \
         ) SELECT COUNT(*)::bigint AS affected FROM inserted",
    )
    .bind(thread_id)
    .bind(user_id)
    .bind(safe_seq)
    .bind(now)
    .fetch_one(pool)
    .await?;
    let _affected: i64 = count_row.get("affected");

    let evt = WsEnvelope::server(
        "read.updated",
        ReadUpdatedData {
            student_id,
            thread_id,
            user_id,
            user_name: user_name.to_string(),
            up_to_seq_id: safe_seq,
            read_at: format_taipei_rfc3339(now),
        },
    );
    if let Ok(payload) = evt.to_json_string() {
        hub.broadcast_to_thread(student_id, &payload, None);
    }

    Ok((thread_id, safe_seq, now))
}

/// Pure helper used in unit tests to verify deduplication & monotonic sequence ordering.
pub fn merge_and_dedup_by_seq<T: Clone>(
    existing: &[T],
    incoming: &[T],
    id_fn: impl Fn(&T) -> Uuid,
    seq_fn: impl Fn(&T) -> i64,
) -> Vec<T> {
    let mut seen = std::collections::HashSet::new();
    let mut out = Vec::with_capacity(existing.len() + incoming.len());
    for item in existing.iter().chain(incoming.iter()) {
        if seen.insert(id_fn(item)) {
            out.push(item.clone());
        }
    }
    out.sort_by_key(seq_fn);
    out
}
