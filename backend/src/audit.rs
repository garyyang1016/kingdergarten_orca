use axum::http::HeaderMap;
use serde_json::Value;
use sqlx::PgPool;
use std::net::IpAddr;
use uuid::Uuid;

/// Extracts a best-effort client IP string (validates parseable IP for PostgreSQL INET).
pub fn extract_client_ip(headers: &HeaderMap) -> Option<String> {
    let raw = headers
        .get("x-forwarded-for")
        .and_then(|v| v.to_str().ok())
        .and_then(|s| s.split(',').next())
        .or_else(|| headers.get("x-real-ip").and_then(|v| v.to_str().ok()))?;
    let trimmed = raw.trim();
    trimmed.parse::<IpAddr>().ok().map(|ip| ip.to_string())
}

pub fn extract_user_agent(headers: &HeaderMap) -> Option<String> {
    headers
        .get("user-agent")
        .and_then(|v| v.to_str().ok())
        .map(|s| s.chars().take(512).collect())
}

/// Appends an immutable record to `audit_logs`. Never logs secrets/passwords/tokens.
pub async fn record_audit(
    pool: &PgPool,
    actor_id: Option<Uuid>,
    actor_role: &str,
    action: &str,
    entity_type: &str,
    entity_id: Option<Uuid>,
    diff_json: Option<Value>,
    headers: Option<&HeaderMap>,
) {
    let ip = headers.and_then(extract_client_ip);
    let ua = headers.and_then(extract_user_agent);
    let res = sqlx::query(
        "INSERT INTO audit_logs \
         (id, actor_id, actor_role, action, entity_type, entity_id, diff_json, ip_addr, user_agent) \
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8::inet, $9)",
    )
    .bind(Uuid::now_v7())
    .bind(actor_id)
    .bind(actor_role)
    .bind(action)
    .bind(entity_type)
    .bind(entity_id)
    .bind(diff_json)
    .bind(ip)
    .bind(ua)
    .execute(pool)
    .await;

    if let Err(err) = res {
        tracing::error!(
            action = action,
            entity_type = entity_type,
            error = %crate::db::redact_db_error(&err.to_string()),
            "failed to append audit_logs entry"
        );
    }
}
