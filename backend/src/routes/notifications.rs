use axum::extract::{Path, Query, State};
use axum::response::IntoResponse;
use axum::Extension;
use chrono::{DateTime, Utc};
use serde::Deserialize;
use serde_json::{json, Value};
use sqlx::{QueryBuilder, Row};
use std::sync::Arc;
use uuid::Uuid;

use crate::error::{error_with_req, ApiResult, AppError};
use crate::response::{ok, ok_with_meta, sanitize_pagination, PageMeta, RequestId};
use crate::security::auth_extractor::AuthUser;
use crate::AppState;

#[derive(Debug, Deserialize)]
pub struct NotificationsQuery {
    pub unread_only: Option<bool>,
    pub page: Option<i64>,
    pub page_size: Option<i64>,
}

/// `GET /api/v1/notifications`
pub async fn list_notifications(
    State(state): State<Arc<AppState>>,
    Extension(req_id): Extension<RequestId>,
    user: AuthUser,
    Query(query): Query<NotificationsQuery>,
) -> ApiResult<impl IntoResponse> {
    let (page, page_size, offset) = sanitize_pagination(query.page, query.page_size);
    let unread_only = query.unread_only.unwrap_or(false);

    let mut count_qb = QueryBuilder::new("SELECT COUNT(*) FROM notifications WHERE user_id = ");
    count_qb.push_bind(user.id);
    if unread_only {
        count_qb.push(" AND is_read = FALSE ");
    }
    let total: i64 = count_qb
        .build_query_scalar()
        .fetch_one(&state.pool)
        .await
        .map_err(|e| error_with_req(&req_id.0, e.into()))?;

    let unread_count: i64 = sqlx::query_scalar(
        "SELECT COUNT(*) FROM notifications WHERE user_id = $1 AND is_read = FALSE",
    )
    .bind(user.id)
    .fetch_one(&state.pool)
    .await
    .map_err(|e| error_with_req(&req_id.0, e.into()))?;

    let mut qb = QueryBuilder::new(
        "SELECT id, kind::text AS kind, title, body, payload_json, is_read, read_at, created_at \
         FROM notifications WHERE user_id = ",
    );
    qb.push_bind(user.id);
    if unread_only {
        qb.push(" AND is_read = FALSE ");
    }
    qb.push(" ORDER BY created_at DESC LIMIT ")
        .push_bind(page_size)
        .push(" OFFSET ")
        .push_bind(offset);

    let rows = qb
        .build()
        .fetch_all(&state.pool)
        .await
        .map_err(|e| error_with_req(&req_id.0, e.into()))?;

    let items: Vec<_> = rows
        .into_iter()
        .map(|r| {
            json!({
                "id": r.get::<Uuid, _>("id"),
                "kind": r.get::<String, _>("kind"),
                "title": r.get::<String, _>("title"),
                "body": r.get::<String, _>("body"),
                "payload_json": r.get::<Value, _>("payload_json"),
                "is_read": r.get::<bool, _>("is_read"),
                "read_at": r.get::<Option<DateTime<Utc>>, _>("read_at"),
                "created_at": r.get::<DateTime<Utc>, _>("created_at"),
            })
        })
        .collect();

    let pm = PageMeta::new(page, page_size, total);
    Ok(ok_with_meta(
        &req_id,
        items,
        json!({
            "page": pm.page,
            "page_size": pm.page_size,
            "total": pm.total,
            "total_pages": pm.total_pages,
            "unread_count": unread_count,
        }),
    ))
}

/// `PATCH /api/v1/notifications/{id}/read`
pub async fn mark_notification_read(
    State(state): State<Arc<AppState>>,
    Extension(req_id): Extension<RequestId>,
    user: AuthUser,
    Path(id): Path<Uuid>,
) -> ApiResult<impl IntoResponse> {
    let updated = sqlx::query(
        "UPDATE notifications SET is_read = TRUE, read_at = COALESCE(read_at, NOW()) \
         WHERE id = $1 AND user_id = $2 \
         RETURNING id, is_read, read_at",
    )
    .bind(id)
    .bind(user.id)
    .fetch_optional(&state.pool)
    .await
    .map_err(|e| error_with_req(&req_id.0, e.into()))?
    .ok_or_else(|| error_with_req(&req_id.0, AppError::not_found("NOT_FOUND", "查無此通知")))?;

    Ok(ok(
        &req_id,
        json!({
            "id": updated.get::<Uuid, _>("id"),
            "is_read": updated.get::<bool, _>("is_read"),
            "read_at": updated.get::<Option<DateTime<Utc>>, _>("read_at"),
        }),
    ))
}

/// `PATCH /api/v1/notifications/read-all`
pub async fn mark_all_notifications_read(
    State(state): State<Arc<AppState>>,
    Extension(req_id): Extension<RequestId>,
    user: AuthUser,
) -> ApiResult<impl IntoResponse> {
    let result = sqlx::query(
        "UPDATE notifications SET is_read = TRUE, read_at = NOW() \
         WHERE user_id = $1 AND is_read = FALSE",
    )
    .bind(user.id)
    .execute(&state.pool)
    .await
    .map_err(|e| error_with_req(&req_id.0, e.into()))?;

    Ok(ok(
        &req_id,
        json!({
            "updated_count": result.rows_affected(),
        }),
    ))
}
