use axum::body::Body;
use axum::extract::{Multipart, Path, State};
use axum::http::{header, HeaderMap, StatusCode};
use axum::response::{IntoResponse, Response};
use axum::Extension;
use chrono::{DateTime, Utc};
use serde_json::json;
use sqlx::Row;
use std::sync::Arc;
use uuid::Uuid;

use crate::audit::record_audit;
use crate::error::{error_with_req, ApiResult, AppError};
use crate::response::{created, ok, RequestId};
use crate::security::auth_extractor::{can_read_student, AuthUser, UserRole};
use crate::security::signed_url::{sign_media_token, verify_media_token};
use crate::security::tokens::sha256_bytes_hex;
use crate::storage::{
    detect_allowed_mime, is_safe_storage_key, make_storage_key, sanitize_original_name, Visibility,
};
use crate::AppState;

/// `POST /api/v1/media/upload`
pub async fn upload_media(
    State(state): State<Arc<AppState>>,
    Extension(req_id): Extension<RequestId>,
    user: AuthUser,
    mut multipart: Multipart,
) -> ApiResult<impl IntoResponse> {
    let max_bytes = state.config.max_upload_bytes;
    let mut visibility: Option<Visibility> = None;
    let mut file_name: Option<String> = None;
    let mut file_bytes: Option<Vec<u8>> = None;

    while let Some(field) = multipart.next_field().await.map_err(|_| {
        error_with_req(
            &req_id.0,
            AppError::bad_request("INVALID_MULTIPART", "上傳表單格式錯誤"),
        )
    })? {
        let field_name = field.name().unwrap_or("").to_string();
        match field_name.as_str() {
            "visibility" => {
                let text = field.text().await.map_err(|_| {
                    error_with_req(
                        &req_id.0,
                        AppError::bad_request("INVALID_VISIBILITY", "visibility 欄位讀取失敗"),
                    )
                })?;
                visibility = Visibility::parse(&text);
            }
            "file" => {
                file_name = field.file_name().map(sanitize_original_name);
                let data = field.bytes().await.map_err(|_| {
                    error_with_req(
                        &req_id.0,
                        AppError::bad_request("INVALID_FILE", "檔案讀取失敗或超過大小上限"),
                    )
                })?;
                if data.len() > max_bytes {
                    return Err(error_with_req(
                        &req_id.0,
                        AppError::payload_too_large("檔案超過單檔 10MB 上限"),
                    ));
                }
                file_bytes = Some(data.to_vec());
            }
            _ => {}
        }
    }

    let visibility = visibility.ok_or_else(|| {
        error_with_req(
            &req_id.0,
            AppError::bad_request("INVALID_VISIBILITY", "visibility 須為 public 或 private"),
        )
    })?;

    // Only admin can upload public website assets; authenticated roles can upload private files.
    if visibility == Visibility::Public && user.role != UserRole::Admin {
        return Err(error_with_req(
            &req_id.0,
            AppError::forbidden("FORBIDDEN", "僅園長管理員可上傳公開官網素材"),
        ));
    }

    let bytes = file_bytes.ok_or_else(|| {
        error_with_req(
            &req_id.0,
            AppError::bad_request("MISSING_FILE", "缺少上傳檔案"),
        )
    })?;
    if bytes.is_empty() {
        return Err(error_with_req(
            &req_id.0,
            AppError::bad_request("EMPTY_FILE", "不可上傳空檔案"),
        ));
    }

    let (mime_type, ext) = detect_allowed_mime(&bytes).ok_or_else(|| {
        error_with_req(
            &req_id.0,
            AppError::bad_request(
                "UNSUPPORTED_FILE_TYPE",
                "僅支援 JPEG / PNG / GIF / WebP 圖片或 PDF 文件",
            ),
        )
    })?;

    let original_name = file_name.unwrap_or_else(|| format!("upload.{ext}"));
    let storage_key = make_storage_key(ext);
    let sha256 = sha256_bytes_hex(&bytes);
    let size_bytes = bytes.len() as i64;

    state
        .storage
        .put(visibility, &storage_key, &bytes)
        .await
        .map_err(|e| error_with_req(&req_id.0, AppError::internal(e)))?;

    let asset_id = Uuid::now_v7();
    let created_at: DateTime<Utc> = sqlx::query_scalar(
        "INSERT INTO media_assets \
         (id, visibility, storage_driver, storage_key, original_name, mime_type, size_bytes, sha256, uploaded_by) \
         VALUES ($1, $2::media_visibility, $3, $4, $5, $6, $7, $8, $9) \
         RETURNING created_at",
    )
    .bind(asset_id)
    .bind(visibility.as_str())
    .bind(state.storage.driver_name())
    .bind(&storage_key)
    .bind(&original_name)
    .bind(mime_type)
    .bind(size_bytes)
    .bind(&sha256)
    .bind(user.id)
    .fetch_one(&state.pool)
    .await
    .map_err(|e| error_with_req(&req_id.0, e.into()))?;

    let public_url = if visibility == Visibility::Public {
        Some(format!("/api/v1/media/public/{storage_key}"))
    } else {
        None
    };

    Ok(created(
        &req_id,
        json!({
            "id": asset_id,
            "visibility": visibility.as_str(),
            "original_name": original_name,
            "mime_type": mime_type,
            "size_bytes": size_bytes,
            "sha256": sha256,
            "public_url": public_url,
            "created_at": created_at,
        }),
    ))
}

/// `GET /api/v1/media/{id}/signed-url`
pub async fn get_signed_url(
    State(state): State<Arc<AppState>>,
    Extension(req_id): Extension<RequestId>,
    headers: HeaderMap,
    user: AuthUser,
    Path(asset_id): Path<Uuid>,
) -> ApiResult<impl IntoResponse> {
    let row = sqlx::query(
        "SELECT id, visibility::text AS visibility, uploaded_by, original_name, mime_type \
         FROM media_assets WHERE id = $1",
    )
    .bind(asset_id)
    .fetch_optional(&state.pool)
    .await
    .map_err(|e| error_with_req(&req_id.0, e.into()))?
    .ok_or_else(|| error_with_req(&req_id.0, AppError::not_found("NOT_FOUND", "查無此媒體檔案")))?;

    let visibility: String = row.get("visibility");
    let uploaded_by: Uuid = row.get("uploaded_by");

    if visibility == "private" && user.role != UserRole::Admin && uploaded_by != user.id {
        // Check linked students across contact_book_attachments, contact_messages, and students.avatar_asset_id
        let student_ids: Vec<Uuid> = sqlx::query_scalar(
            "SELECT DISTINCT sid FROM ( \
                SELECT e.student_id AS sid \
                FROM contact_book_attachments ca \
                JOIN contact_book_entries e ON e.id = ca.entry_id \
                WHERE ca.media_asset_id = $1 AND ($2 <> 'parent' OR e.status = 'published') \
                UNION \
                SELECT ct.student_id AS sid \
                FROM contact_messages cm \
                JOIN contact_threads ct ON ct.id = cm.thread_id \
                WHERE cm.attachment_asset_id = $1 \
                UNION \
                SELECT s.id AS sid FROM students s WHERE s.avatar_asset_id = $1 \
             ) linked",
        )
        .bind(asset_id)
        .bind(user.role.as_str())
        .fetch_all(&state.pool)
        .await
        .map_err(|e| error_with_req(&req_id.0, e.into()))?;

        let mut permitted = false;
        for sid in student_ids {
            if can_read_student(&state.pool, user.id, user.role, sid)
                .await
                .unwrap_or(false)
            {
                permitted = true;
                break;
            }
        }
        if !permitted {
            return Err(error_with_req(
                &req_id.0,
                AppError::forbidden("FORBIDDEN_MEDIA", "您沒有權限存取此私密檔案"),
            ));
        }
    }

    if visibility == "private" && user.role == UserRole::Admin {
        record_audit(
            &state.pool,
            Some(user.id),
            user.role.as_str(),
            "PRIVATE_MEDIA_SIGNED_URL",
            "media_assets",
            Some(asset_id),
            None,
            Some(&headers),
        )
        .await;
    }

    let ttl_sec = state.config.media_signed_url_ttl_sec;
    let (token, exp) = sign_media_token(
        &state.config.media_signing_secret,
        asset_id,
        Some(user.id),
        ttl_sec,
    )
    .map_err(|e| error_with_req(&req_id.0, AppError::internal(e)))?;

    Ok(ok(
        &req_id,
        json!({
            "asset_id": asset_id,
            "signed_url": format!("/api/v1/media/private/{token}"),
            "expires_in_sec": ttl_sec,
            "expires_at": DateTime::<Utc>::from_timestamp(exp, 0).map(|d| d.to_rfc3339()),
        }),
    ))
}

/// `GET /api/v1/media/private/{token}`
pub async fn serve_private_media(
    State(state): State<Arc<AppState>>,
    Extension(req_id): Extension<RequestId>,
    Path(token): Path<String>,
) -> ApiResult<Response> {
    let claims = verify_media_token(&state.config.media_signing_secret, &token).map_err(|_| {
        error_with_req(
            &req_id.0,
            AppError::forbidden("INVALID_SIGNED_URL", "簽名連結無效或已過期"),
        )
    })?;

    let row = sqlx::query(
        "SELECT storage_key, original_name, mime_type, visibility::text AS visibility \
         FROM media_assets WHERE id = $1",
    )
    .bind(claims.asset_id)
    .fetch_optional(&state.pool)
    .await
    .map_err(|e| error_with_req(&req_id.0, e.into()))?
    .ok_or_else(|| error_with_req(&req_id.0, AppError::not_found("NOT_FOUND", "查無此檔案")))?;

    let vis: String = row.get("visibility");
    if vis != "private" {
        return Err(error_with_req(
            &req_id.0,
            AppError::forbidden("FORBIDDEN_MEDIA", "檔案類型不符"),
        ));
    }

    let storage_key: String = row.get("storage_key");
    let mime_type: String = row.get("mime_type");
    let original_name: String = sanitize_original_name(&row.get::<String, _>("original_name"));

    let bytes = state
        .storage
        .get(Visibility::Private, &storage_key)
        .await
        .map_err(|_| error_with_req(&req_id.0, AppError::not_found("FILE_MISSING", "實體檔案不存在")))?;

    let disposition = format!("inline; filename=\"{}\"", original_name.replace('"', ""));
    Response::builder()
        .status(StatusCode::OK)
        .header(header::CONTENT_TYPE, mime_type)
        .header(header::CACHE_CONTROL, "private, max-age=60")
        .header("x-content-type-options", "nosniff")
        .header(header::CONTENT_DISPOSITION, disposition)
        .body(Body::from(bytes))
        .map_err(|_| error_with_req(&req_id.0, AppError::internal("回應建置失敗")))
}

/// `GET /api/v1/media/public/{storage_key}` — streams public assets only.
pub async fn serve_public_media(
    State(state): State<Arc<AppState>>,
    Extension(req_id): Extension<RequestId>,
    Path(storage_key): Path<String>,
) -> ApiResult<Response> {
    if !is_safe_storage_key(&storage_key) {
        return Err(error_with_req(
            &req_id.0,
            AppError::bad_request("INVALID_KEY", "無效的檔案鍵值"),
        ));
    }

    let row = sqlx::query(
        "SELECT mime_type, original_name FROM media_assets \
         WHERE storage_key = $1 AND visibility = 'public'",
    )
    .bind(&storage_key)
    .fetch_optional(&state.pool)
    .await
    .map_err(|e| error_with_req(&req_id.0, e.into()))?
    .ok_or_else(|| error_with_req(&req_id.0, AppError::not_found("NOT_FOUND", "查無此公開素材")))?;

    let mime_type: String = row.get("mime_type");
    let original_name: String = sanitize_original_name(&row.get::<String, _>("original_name"));

    let bytes = state
        .storage
        .get(Visibility::Public, &storage_key)
        .await
        .map_err(|_| error_with_req(&req_id.0, AppError::not_found("FILE_MISSING", "實體檔案不存在")))?;

    let disposition = format!("inline; filename=\"{}\"", original_name.replace('"', ""));
    Response::builder()
        .status(StatusCode::OK)
        .header(header::CONTENT_TYPE, mime_type)
        .header(header::CACHE_CONTROL, "public, max-age=3600")
        .header("x-content-type-options", "nosniff")
        .header(header::CONTENT_DISPOSITION, disposition)
        .body(Body::from(bytes))
        .map_err(|_| error_with_req(&req_id.0, AppError::internal("回應建置失敗")))
}
