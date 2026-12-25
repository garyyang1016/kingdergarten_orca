use chrono::{DateTime, FixedOffset, NaiveDate, Utc};
use serde::{Deserialize, Serialize};
use serde_json::Value;
use uuid::Uuid;

pub fn taipei_offset() -> FixedOffset {
    FixedOffset::east_opt(8 * 3600).expect("valid +08:00 offset")
}

pub fn format_taipei_rfc3339(dt: DateTime<Utc>) -> String {
    dt.with_timezone(&taipei_offset()).to_rfc3339()
}

pub fn taipei_today() -> NaiveDate {
    Utc::now().with_timezone(&taipei_offset()).date_naive()
}

pub fn now_taipei_rfc3339() -> String {
    format_taipei_rfc3339(Utc::now())
}

pub fn make_event_id(prefix: &str) -> String {
    format!("{prefix}_{}", Uuid::now_v7())
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct WsEnvelope<T> {
    #[serde(rename = "type")]
    pub event_type: String,
    pub event_id: String,
    pub ts: String,
    pub data: T,
}

impl<T: Serialize> WsEnvelope<T> {
    pub fn server(event_type: impl Into<String>, data: T) -> Self {
        Self {
            event_type: event_type.into(),
            event_id: make_event_id("evt_s"),
            ts: now_taipei_rfc3339(),
            data,
        }
    }

    pub fn to_json_string(&self) -> Result<String, serde_json::Error> {
        serde_json::to_string(self)
    }
}

#[derive(Debug, Clone, Deserialize)]
pub struct RawClientEnvelope {
    #[serde(rename = "type")]
    pub event_type: String,
    #[serde(default)]
    pub event_id: String,
    #[allow(dead_code)]
    #[serde(default)]
    pub ts: Option<String>,
    #[serde(default)]
    pub data: Value,
}

#[derive(Debug, Clone, Deserialize)]
pub struct ThreadSubscribeData {
    pub student_id: Uuid,
    #[allow(dead_code)]
    #[serde(default)]
    pub since_seq_id: Option<i64>,
}

#[derive(Debug, Clone, Deserialize)]
pub struct ThreadUnsubscribeData {
    pub student_id: Uuid,
}

#[derive(Debug, Clone, Deserialize)]
pub struct MessageSendData {
    pub student_id: Uuid,
    pub client_msg_id: String,
    #[serde(default)]
    pub body: Option<String>,
    #[serde(default)]
    pub attachment_asset_id: Option<Uuid>,
}

#[derive(Debug, Clone, Deserialize)]
pub struct TypingUpdateClientData {
    pub student_id: Uuid,
    pub is_typing: bool,
}

#[derive(Debug, Clone, Deserialize)]
pub struct ReadMarkData {
    pub student_id: Uuid,
    pub up_to_seq_id: i64,
}

#[derive(Debug, Clone, Serialize)]
pub struct WsErrorData {
    pub code: String,
    pub message: String,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub ref_event_id: Option<String>,
}

#[derive(Debug, Clone, Serialize)]
pub struct AttachmentSummary {
    pub asset_id: Uuid,
    pub original_name: String,
    pub mime_type: String,
}

#[derive(Debug, Clone, Serialize)]
pub struct MessageAckData {
    pub client_msg_id: String,
    pub message_id: Uuid,
    pub thread_id: Uuid,
    pub seq_id: i64,
    pub created_at: String,
}

#[derive(Debug, Clone, Serialize)]
pub struct MessageNewData {
    pub message_id: Uuid,
    pub thread_id: Uuid,
    pub student_id: Uuid,
    pub seq_id: i64,
    pub sender_id: Uuid,
    pub sender_name: String,
    pub sender_role: String,
    pub body: String,
    pub attachment: Option<AttachmentSummary>,
    pub created_at: String,
}

#[derive(Debug, Clone, Serialize)]
pub struct TypingUpdateServerData {
    pub student_id: Uuid,
    pub user_id: Uuid,
    pub user_name: String,
    pub is_typing: bool,
}

#[derive(Debug, Clone, Serialize)]
pub struct ReadUpdatedData {
    pub student_id: Uuid,
    pub thread_id: Uuid,
    pub user_id: Uuid,
    pub user_name: String,
    pub up_to_seq_id: i64,
    pub read_at: String,
}

#[derive(Debug, Clone, Serialize)]
pub struct EntryPublishedData {
    pub entry_id: Uuid,
    pub student_id: Uuid,
    pub entry_date: String,
    pub teacher_name: String,
    pub summary: String,
}

#[derive(Debug, Clone, Serialize)]
pub struct NotificationNewData {
    pub notification_id: Uuid,
    pub kind: String,
    pub title: String,
    pub body: String,
    pub unread_count: i64,
    pub payload: Value,
}

#[derive(Debug, Clone, Serialize)]
pub struct PresenceUpdateData {
    pub student_id: Uuid,
    pub user_id: Uuid,
    pub online: bool,
    pub last_seen_at: String,
}
