use axum::extract::State;
use axum::http::StatusCode;
use axum::response::IntoResponse;
use axum::Extension;
use serde_json::json;
use std::sync::Arc;

use crate::error::AppError;
use crate::response::{ok, RequestId};
use crate::AppState;

/// `GET /health` & `GET /api/v1/health` — checks PostgreSQL connectivity.
pub async fn health_check(
    State(state): State<Arc<AppState>>,
    Extension(req_id): Extension<RequestId>,
) -> impl IntoResponse {
    match sqlx::query_scalar::<_, i32>("SELECT 1")
        .fetch_one(&state.pool)
        .await
    {
        Ok(_) => (
            StatusCode::OK,
            ok(
                &req_id,
                json!({
                    "status": "ok",
                    "database": "ok",
                    "service": "kindergarten-backend",
                    "timestamp": chrono::Utc::now().to_rfc3339(),
                }),
            ),
        )
            .into_response(),
        Err(err) => {
            tracing::error!(error = %crate::db::redact_db_error(&err.to_string()), "health db check failed");
            AppError::new(
                StatusCode::SERVICE_UNAVAILABLE,
                "DB_UNAVAILABLE",
                "資料庫連線異常",
            )
            .with_request_id(req_id.0)
            .into_response()
        }
    }
}
