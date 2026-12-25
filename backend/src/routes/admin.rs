use axum::extract::{Path, Query, State};
use axum::http::HeaderMap;
use axum::response::IntoResponse;
use axum::{Extension, Json};
use chrono::{DateTime, Duration, NaiveDate, NaiveTime, Utc};
use serde::Deserialize;
use serde_json::{json, Value};
use sqlx::{QueryBuilder, Row};
use std::collections::HashSet;
use std::sync::Arc;
use uuid::Uuid;

use crate::audit::record_audit;
use crate::error::{error_with_req, ApiResult, AppError};
use crate::response::{created, ok, paged, sanitize_pagination, RequestId};
use crate::security::auth_extractor::AuthUser;
use crate::security::tokens::{generate_opaque_token, sha256_hex};
use crate::services::contact_book::ensure_thread;
use crate::services::tours::{is_valid_tour_status_transition, status_occupies_seat};
use crate::ws::protocol::taipei_today;
use crate::AppState;

/// Deserializes a JSON field into `Option<Option<T>>` to distinguish:
/// - omitted field (`#[serde(default)]`) => `None` (preserve existing DB column)
/// - explicit `null`                     => `Some(None)` (set DB column to `NULL`)
/// - explicit value                      => `Some(Some(v))` (update DB column to `v`)
pub fn deserialize_nullable<'de, T, D>(deserializer: D) -> Result<Option<Option<T>>, D::Error>
where
    T: Deserialize<'de>,
    D: serde::Deserializer<'de>,
{
    Option::<T>::deserialize(deserializer).map(Some)
}

pub fn parse_optional_content_status(raw: Option<&str>) -> Result<Option<&str>, &'static str> {
    match raw.map(str::trim).filter(|s| !s.is_empty()) {
        None => Ok(None),
        Some(s) if validate_content_status(s) => Ok(Some(s)),
        Some(_) => Err("無效的狀態參數，僅支援 draft、published 或 archived"),
    }
}

#[derive(Debug, Deserialize)]
pub struct StatusFilterQuery {
    pub status: Option<String>,
}

// ---------------------------------------------------------------------------
// Philosophy
// ---------------------------------------------------------------------------

#[derive(Debug, Deserialize)]
pub struct CreatePhilosophyRequest {
    pub slug: String,
    pub section_type: String,
    pub title: String,
    pub subtitle: Option<String>,
    pub body_md: Option<String>,
    #[serde(default)]
    pub meta_json: Option<Value>,
    pub cover_asset_id: Option<Uuid>,
    pub status: Option<String>,
    pub sort_order: Option<i32>,
}

#[derive(Debug, Deserialize)]
pub struct UpdatePhilosophyRequest {
    pub section_type: Option<String>,
    pub title: Option<String>,
    #[serde(default, deserialize_with = "deserialize_nullable")]
    pub subtitle: Option<Option<String>>,
    #[serde(default, deserialize_with = "deserialize_nullable")]
    pub body_md: Option<Option<String>>,
    pub meta_json: Option<Value>,
    #[serde(default, deserialize_with = "deserialize_nullable")]
    pub cover_asset_id: Option<Option<Uuid>>,
    pub status: Option<String>,
    pub sort_order: Option<i32>,
}

fn validate_content_status(s: &str) -> bool {
    matches!(s, "draft" | "published" | "archived")
}

pub async fn list_philosophy(
    State(state): State<Arc<AppState>>,
    Extension(req_id): Extension<RequestId>,
    user: AuthUser,
    Query(filter): Query<StatusFilterQuery>,
) -> ApiResult<impl IntoResponse> {
    user.require_admin(&req_id.0)?;
    let status_filter = parse_optional_content_status(filter.status.as_deref())
        .map_err(|m| error_with_req(&req_id.0, AppError::bad_request("INVALID_STATUS", m)))?;

    let mut qb = QueryBuilder::new(
        "SELECT id, slug, section_type, title, subtitle, body_md, meta_json, \
                cover_asset_id, status::text AS status, sort_order, created_at, updated_at \
         FROM philosophy_sections ",
    );
    if let Some(status) = status_filter {
        qb.push(" WHERE status = ").push_bind(status).push("::content_status ");
    }
    qb.push(" ORDER BY sort_order ASC, created_at ASC");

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
                "slug": r.get::<String, _>("slug"),
                "section_type": r.get::<String, _>("section_type"),
                "title": r.get::<String, _>("title"),
                "subtitle": r.get::<Option<String>, _>("subtitle"),
                "body_md": r.get::<Option<String>, _>("body_md"),
                "meta_json": r.get::<Value, _>("meta_json"),
                "cover_asset_id": r.get::<Option<Uuid>, _>("cover_asset_id"),
                "status": r.get::<String, _>("status"),
                "sort_order": r.get::<i32, _>("sort_order"),
                "created_at": r.get::<DateTime<Utc>, _>("created_at"),
                "updated_at": r.get::<DateTime<Utc>, _>("updated_at"),
            })
        })
        .collect();
    Ok(ok(&req_id, items))
}

pub async fn create_philosophy(
    State(state): State<Arc<AppState>>,
    Extension(req_id): Extension<RequestId>,
    headers: HeaderMap,
    user: AuthUser,
    Json(body): Json<CreatePhilosophyRequest>,
) -> ApiResult<impl IntoResponse> {
    user.require_admin(&req_id.0)?;
    let status = body.status.as_deref().unwrap_or("draft");
    if !validate_content_status(status) {
        return Err(error_with_req(&req_id.0, AppError::bad_request("INVALID_STATUS", "無效的狀態")));
    }
    let id = Uuid::now_v7();
    let row = sqlx::query(
        "INSERT INTO philosophy_sections \
         (id, slug, section_type, title, subtitle, body_md, meta_json, cover_asset_id, status, sort_order, updated_by) \
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9::content_status, $10, $11) \
         RETURNING id, slug, section_type, title, status::text AS status, sort_order, created_at",
    )
    .bind(id)
    .bind(body.slug.trim())
    .bind(body.section_type.trim())
    .bind(body.title.trim())
    .bind(body.subtitle.as_deref())
    .bind(body.body_md.as_deref())
    .bind(body.meta_json.unwrap_or_else(|| json!({})))
    .bind(body.cover_asset_id)
    .bind(status)
    .bind(body.sort_order.unwrap_or(0))
    .bind(user.id)
    .fetch_one(&state.pool)
    .await
    .map_err(|e| error_with_req(&req_id.0, e.into()))?;

    record_audit(
        &state.pool,
        Some(user.id),
        user.role.as_str(),
        "PHILOSOPHY_CREATED",
        "philosophy_sections",
        Some(id),
        Some(json!({ "slug": body.slug.trim(), "status": status })),
        Some(&headers),
    )
    .await;

    Ok(created(
        &req_id,
        json!({
            "id": row.get::<Uuid, _>("id"),
            "slug": row.get::<String, _>("slug"),
            "section_type": row.get::<String, _>("section_type"),
            "title": row.get::<String, _>("title"),
            "status": row.get::<String, _>("status"),
            "sort_order": row.get::<i32, _>("sort_order"),
            "created_at": row.get::<DateTime<Utc>, _>("created_at"),
        }),
    ))
}

pub async fn update_philosophy(
    State(state): State<Arc<AppState>>,
    Extension(req_id): Extension<RequestId>,
    headers: HeaderMap,
    user: AuthUser,
    Path(id): Path<Uuid>,
    Json(body): Json<UpdatePhilosophyRequest>,
) -> ApiResult<impl IntoResponse> {
    user.require_admin(&req_id.0)?;
    if let Some(s) = body.status.as_deref() {
        if !validate_content_status(s) {
            return Err(error_with_req(&req_id.0, AppError::bad_request("INVALID_STATUS", "無效的狀態")));
        }
    }
    let mut qb = QueryBuilder::new("UPDATE philosophy_sections SET updated_by = ");
    qb.push_bind(user.id);
    if let Some(v) = body.section_type.as_deref() {
        qb.push(", section_type = ").push_bind(v.trim().to_string());
    }
    if let Some(v) = body.title.as_deref() {
        qb.push(", title = ").push_bind(v.trim().to_string());
    }
    if let Some(v) = body.subtitle {
        qb.push(", subtitle = ").push_bind(v);
    }
    if let Some(v) = body.body_md {
        qb.push(", body_md = ").push_bind(v);
    }
    if let Some(v) = body.meta_json {
        qb.push(", meta_json = ").push_bind(v);
    }
    if let Some(v) = body.cover_asset_id {
        qb.push(", cover_asset_id = ").push_bind(v);
    }
    if let Some(v) = body.status.as_deref() {
        qb.push(", status = ").push_bind(v).push("::content_status");
    }
    if let Some(v) = body.sort_order {
        qb.push(", sort_order = ").push_bind(v);
    }
    qb.push(" WHERE id = ")
        .push_bind(id)
        .push(
            " RETURNING id, slug, title, subtitle, body_md, cover_asset_id, \
              status::text AS status, sort_order, updated_at",
        );

    let row = qb
        .build()
        .fetch_optional(&state.pool)
        .await
        .map_err(|e| error_with_req(&req_id.0, e.into()))?
        .ok_or_else(|| error_with_req(&req_id.0, AppError::not_found("NOT_FOUND", "查無此教學方針區塊")))?;

    record_audit(
        &state.pool,
        Some(user.id),
        user.role.as_str(),
        "PHILOSOPHY_UPDATED",
        "philosophy_sections",
        Some(id),
        Some(json!({ "status": body.status })),
        Some(&headers),
    )
    .await;

    Ok(ok(
        &req_id,
        json!({
            "id": row.get::<Uuid, _>("id"),
            "slug": row.get::<String, _>("slug"),
            "title": row.get::<String, _>("title"),
            "subtitle": row.get::<Option<String>, _>("subtitle"),
            "body_md": row.get::<Option<String>, _>("body_md"),
            "cover_asset_id": row.get::<Option<Uuid>, _>("cover_asset_id"),
            "status": row.get::<String, _>("status"),
            "sort_order": row.get::<i32, _>("sort_order"),
            "updated_at": row.get::<DateTime<Utc>, _>("updated_at"),
        }),
    ))
}

pub async fn delete_philosophy(
    State(state): State<Arc<AppState>>,
    Extension(req_id): Extension<RequestId>,
    headers: HeaderMap,
    user: AuthUser,
    Path(id): Path<Uuid>,
) -> ApiResult<impl IntoResponse> {
    user.require_admin(&req_id.0)?;
    let res = sqlx::query("DELETE FROM philosophy_sections WHERE id = $1")
        .bind(id)
        .execute(&state.pool)
        .await
        .map_err(|e| error_with_req(&req_id.0, e.into()))?;
    if res.rows_affected() == 0 {
        return Err(error_with_req(&req_id.0, AppError::not_found("NOT_FOUND", "查無此教學方針區塊")));
    }
    record_audit(
        &state.pool,
        Some(user.id),
        user.role.as_str(),
        "PHILOSOPHY_DELETED",
        "philosophy_sections",
        Some(id),
        None,
        Some(&headers),
    )
    .await;
    Ok(ok(&req_id, json!({ "deleted": true, "id": id })))
}

// ---------------------------------------------------------------------------
// Teachers
// ---------------------------------------------------------------------------

#[derive(Debug, Deserialize)]
pub struct TeacherClassroomAssignment {
    pub classroom_id: Uuid,
    #[serde(default)]
    pub is_lead: bool,
}

#[derive(Debug, Deserialize)]
pub struct CreateTeacherRequest {
    pub user_id: Option<Uuid>,
    pub display_name: String,
    pub title: String,
    pub credentials: Option<String>,
    pub bio: Option<String>,
    #[serde(default)]
    pub specialties: Vec<String>,
    pub years_experience: Option<i16>,
    pub photo_asset_id: Option<Uuid>,
    pub status: Option<String>,
    pub sort_order: Option<i32>,
    #[serde(default)]
    pub classrooms: Vec<TeacherClassroomAssignment>,
}

#[derive(Debug, Deserialize)]
pub struct UpdateTeacherRequest {
    pub display_name: Option<String>,
    pub title: Option<String>,
    #[serde(default, deserialize_with = "deserialize_nullable")]
    pub credentials: Option<Option<String>>,
    #[serde(default, deserialize_with = "deserialize_nullable")]
    pub bio: Option<Option<String>>,
    pub specialties: Option<Vec<String>>,
    pub years_experience: Option<i16>,
    #[serde(default, deserialize_with = "deserialize_nullable")]
    pub photo_asset_id: Option<Option<Uuid>>,
    pub status: Option<String>,
    pub sort_order: Option<i32>,
    pub classrooms: Option<Vec<TeacherClassroomAssignment>>,
}

pub async fn list_teachers(
    State(state): State<Arc<AppState>>,
    Extension(req_id): Extension<RequestId>,
    user: AuthUser,
    Query(filter): Query<StatusFilterQuery>,
) -> ApiResult<impl IntoResponse> {
    user.require_admin(&req_id.0)?;
    let status_filter = parse_optional_content_status(filter.status.as_deref())
        .map_err(|m| error_with_req(&req_id.0, AppError::bad_request("INVALID_STATUS", m)))?;

    let mut qb = QueryBuilder::new(
        "SELECT t.id, t.user_id, t.display_name, t.title, t.credentials, t.bio, t.specialties, \
                t.years_experience, t.photo_asset_id, t.status::text AS status, t.sort_order, \
                COALESCE(json_agg(DISTINCT jsonb_build_object(\
                    'classroom_id', c.id, 'name', c.name, 'is_lead', ct.is_lead\
                )) FILTER (WHERE c.id IS NOT NULL), '[]'::json) AS classrooms \
         FROM teachers t \
         LEFT JOIN classroom_teachers ct ON ct.teacher_id = t.id \
         LEFT JOIN classrooms c ON c.id = ct.classroom_id ",
    );
    if let Some(status) = status_filter {
        qb.push(" WHERE t.status = ").push_bind(status).push("::content_status ");
    }
    qb.push(" GROUP BY t.id ORDER BY t.sort_order ASC, t.display_name ASC");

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
                "user_id": r.get::<Option<Uuid>, _>("user_id"),
                "display_name": r.get::<String, _>("display_name"),
                "title": r.get::<String, _>("title"),
                "credentials": r.get::<Option<String>, _>("credentials"),
                "bio": r.get::<Option<String>, _>("bio"),
                "specialties": r.get::<Vec<String>, _>("specialties"),
                "years_experience": r.get::<i16, _>("years_experience"),
                "photo_asset_id": r.get::<Option<Uuid>, _>("photo_asset_id"),
                "status": r.get::<String, _>("status"),
                "sort_order": r.get::<i32, _>("sort_order"),
                "classrooms": r.get::<Value, _>("classrooms"),
            })
        })
        .collect();
    Ok(ok(&req_id, items))
}

pub async fn create_teacher(
    State(state): State<Arc<AppState>>,
    Extension(req_id): Extension<RequestId>,
    headers: HeaderMap,
    user: AuthUser,
    Json(body): Json<CreateTeacherRequest>,
) -> ApiResult<impl IntoResponse> {
    user.require_admin(&req_id.0)?;
    let status = body.status.as_deref().unwrap_or("draft");
    if !validate_content_status(status) {
        return Err(error_with_req(&req_id.0, AppError::bad_request("INVALID_STATUS", "無效的狀態")));
    }

    let mut tx = state.pool.begin().await.map_err(|e| error_with_req(&req_id.0, e.into()))?;
    let id = Uuid::now_v7();
    sqlx::query(
        "INSERT INTO teachers \
         (id, user_id, display_name, title, credentials, bio, specialties, years_experience, photo_asset_id, status, sort_order) \
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10::content_status, $11)",
    )
    .bind(id)
    .bind(body.user_id)
    .bind(body.display_name.trim())
    .bind(body.title.trim())
    .bind(body.credentials.as_deref())
    .bind(body.bio.as_deref())
    .bind(&body.specialties)
    .bind(body.years_experience.unwrap_or(0))
    .bind(body.photo_asset_id)
    .bind(status)
    .bind(body.sort_order.unwrap_or(0))
    .execute(&mut *tx)
    .await
    .map_err(|e| error_with_req(&req_id.0, e.into()))?;

    for c in &body.classrooms {
        sqlx::query(
            "INSERT INTO classroom_teachers (classroom_id, teacher_id, is_lead) \
             VALUES ($1, $2, $3) ON CONFLICT (classroom_id, teacher_id) DO UPDATE SET is_lead = EXCLUDED.is_lead",
        )
        .bind(c.classroom_id)
        .bind(id)
        .bind(c.is_lead)
        .execute(&mut *tx)
        .await
        .map_err(|e| error_with_req(&req_id.0, e.into()))?;
    }

    tx.commit().await.map_err(|e| error_with_req(&req_id.0, e.into()))?;

    record_audit(
        &state.pool,
        Some(user.id),
        user.role.as_str(),
        "TEACHER_CREATED",
        "teachers",
        Some(id),
        Some(json!({ "display_name": body.display_name.trim(), "status": status })),
        Some(&headers),
    )
    .await;

    Ok(created(&req_id, json!({ "id": id, "display_name": body.display_name.trim(), "status": status })))
}

pub async fn update_teacher(
    State(state): State<Arc<AppState>>,
    Extension(req_id): Extension<RequestId>,
    headers: HeaderMap,
    user: AuthUser,
    Path(id): Path<Uuid>,
    Json(body): Json<UpdateTeacherRequest>,
) -> ApiResult<impl IntoResponse> {
    user.require_admin(&req_id.0)?;
    if let Some(s) = body.status.as_deref() {
        if !validate_content_status(s) {
            return Err(error_with_req(&req_id.0, AppError::bad_request("INVALID_STATUS", "無效的狀態")));
        }
    }

    let mut tx = state.pool.begin().await.map_err(|e| error_with_req(&req_id.0, e.into()))?;
    let mut qb = QueryBuilder::new("UPDATE teachers SET updated_at = NOW()");
    if let Some(v) = body.display_name.as_deref() {
        qb.push(", display_name = ").push_bind(v.trim().to_string());
    }
    if let Some(v) = body.title.as_deref() {
        qb.push(", title = ").push_bind(v.trim().to_string());
    }
    if let Some(v) = body.credentials {
        qb.push(", credentials = ").push_bind(v);
    }
    if let Some(v) = body.bio {
        qb.push(", bio = ").push_bind(v);
    }
    if let Some(v) = body.specialties {
        qb.push(", specialties = ").push_bind(v);
    }
    if let Some(v) = body.years_experience {
        qb.push(", years_experience = ").push_bind(v);
    }
    if let Some(v) = body.photo_asset_id {
        qb.push(", photo_asset_id = ").push_bind(v);
    }
    if let Some(v) = body.status.as_deref() {
        qb.push(", status = ").push_bind(v).push("::content_status");
    }
    if let Some(v) = body.sort_order {
        qb.push(", sort_order = ").push_bind(v);
    }
    qb.push(" WHERE id = ")
        .push_bind(id)
        .push(
            " RETURNING id, user_id, display_name, credentials, bio, photo_asset_id, \
              status::text AS status, updated_at",
        );

    let row = qb
        .build()
        .fetch_optional(&mut *tx)
        .await
        .map_err(|e| error_with_req(&req_id.0, e.into()))?
        .ok_or_else(|| error_with_req(&req_id.0, AppError::not_found("NOT_FOUND", "查無此師資")))?;

    let teacher_user_id: Option<Uuid> = row.get("user_id");

    if let Some(assignments) = body.classrooms {
        let old_classes: Vec<Uuid> = sqlx::query_scalar(
            "SELECT classroom_id FROM classroom_teachers WHERE teacher_id = $1",
        )
        .bind(id)
        .fetch_all(&mut *tx)
        .await
        .map_err(|e| error_with_req(&req_id.0, e.into()))?;

        sqlx::query("DELETE FROM classroom_teachers WHERE teacher_id = $1")
            .bind(id)
            .execute(&mut *tx)
            .await
            .map_err(|e| error_with_req(&req_id.0, e.into()))?;

        let new_set: HashSet<Uuid> = assignments.iter().map(|c| c.classroom_id).collect();
        for c in assignments {
            sqlx::query(
                "INSERT INTO classroom_teachers (classroom_id, teacher_id, is_lead) \
                 VALUES ($1, $2, $3)",
            )
            .bind(c.classroom_id)
            .bind(id)
            .bind(c.is_lead)
            .execute(&mut *tx)
            .await
            .map_err(|e| error_with_req(&req_id.0, e.into()))?;
        }

        // Revoke active WS thread subscriptions if teacher removed from a classroom
        if let Some(uid) = teacher_user_id {
            for old_cid in old_classes {
                if !new_set.contains(&old_cid) {
                    if let Ok(sids) = sqlx::query_scalar::<_, Uuid>(
                        "SELECT id FROM students WHERE classroom_id = $1",
                    )
                    .bind(old_cid)
                    .fetch_all(&mut *tx)
                    .await
                    {
                        for sid in sids {
                            state.ws_hub.revoke_user_from_thread(uid, sid);
                        }
                    }
                }
            }
        }
    }

    tx.commit().await.map_err(|e| error_with_req(&req_id.0, e.into()))?;

    record_audit(
        &state.pool,
        Some(user.id),
        user.role.as_str(),
        "TEACHER_UPDATED",
        "teachers",
        Some(id),
        None,
        Some(&headers),
    )
    .await;

    Ok(ok(
        &req_id,
        json!({
            "id": row.get::<Uuid, _>("id"),
            "display_name": row.get::<String, _>("display_name"),
            "credentials": row.get::<Option<String>, _>("credentials"),
            "bio": row.get::<Option<String>, _>("bio"),
            "photo_asset_id": row.get::<Option<Uuid>, _>("photo_asset_id"),
            "status": row.get::<String, _>("status"),
            "updated_at": row.get::<DateTime<Utc>, _>("updated_at"),
        }),
    ))
}

pub async fn delete_teacher(
    State(state): State<Arc<AppState>>,
    Extension(req_id): Extension<RequestId>,
    headers: HeaderMap,
    user: AuthUser,
    Path(id): Path<Uuid>,
) -> ApiResult<impl IntoResponse> {
    user.require_admin(&req_id.0)?;
    let res = sqlx::query("DELETE FROM teachers WHERE id = $1")
        .bind(id)
        .execute(&state.pool)
        .await
        .map_err(|e| error_with_req(&req_id.0, e.into()))?;
    if res.rows_affected() == 0 {
        return Err(error_with_req(&req_id.0, AppError::not_found("NOT_FOUND", "查無此師資")));
    }
    record_audit(
        &state.pool,
        Some(user.id),
        user.role.as_str(),
        "TEACHER_DELETED",
        "teachers",
        Some(id),
        None,
        Some(&headers),
    )
    .await;
    Ok(ok(&req_id, json!({ "deleted": true, "id": id })))
}

// ---------------------------------------------------------------------------
// Facilities
// ---------------------------------------------------------------------------

#[derive(Debug, Deserialize)]
pub struct CreateFacilityRequest {
    pub zone: String,
    pub name: String,
    pub area_label: Option<String>,
    pub description: String,
    #[serde(default)]
    pub safety_badges: Option<Value>,
    pub cover_asset_id: Option<Uuid>,
    pub status: Option<String>,
    pub sort_order: Option<i32>,
}

#[derive(Debug, Deserialize)]
pub struct UpdateFacilityRequest {
    pub zone: Option<String>,
    pub name: Option<String>,
    #[serde(default, deserialize_with = "deserialize_nullable")]
    pub area_label: Option<Option<String>>,
    pub description: Option<String>,
    pub safety_badges: Option<Value>,
    #[serde(default, deserialize_with = "deserialize_nullable")]
    pub cover_asset_id: Option<Option<Uuid>>,
    pub status: Option<String>,
    pub sort_order: Option<i32>,
}

pub async fn list_facilities(
    State(state): State<Arc<AppState>>,
    Extension(req_id): Extension<RequestId>,
    user: AuthUser,
    Query(filter): Query<StatusFilterQuery>,
) -> ApiResult<impl IntoResponse> {
    user.require_admin(&req_id.0)?;
    let status_filter = parse_optional_content_status(filter.status.as_deref())
        .map_err(|m| error_with_req(&req_id.0, AppError::bad_request("INVALID_STATUS", m)))?;

    let mut qb = QueryBuilder::new(
        "SELECT id, zone::text AS zone, name, area_label, description, safety_badges, \
                cover_asset_id, status::text AS status, sort_order, updated_at \
         FROM facilities ",
    );
    if let Some(status) = status_filter {
        qb.push(" WHERE status = ").push_bind(status).push("::content_status ");
    }
    qb.push(" ORDER BY sort_order ASC, name ASC");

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
                "zone": r.get::<String, _>("zone"),
                "name": r.get::<String, _>("name"),
                "area_label": r.get::<Option<String>, _>("area_label"),
                "description": r.get::<String, _>("description"),
                "safety_badges": r.get::<Value, _>("safety_badges"),
                "cover_asset_id": r.get::<Option<Uuid>, _>("cover_asset_id"),
                "status": r.get::<String, _>("status"),
                "sort_order": r.get::<i32, _>("sort_order"),
                "updated_at": r.get::<DateTime<Utc>, _>("updated_at"),
            })
        })
        .collect();
    Ok(ok(&req_id, items))
}

pub async fn create_facility(
    State(state): State<Arc<AppState>>,
    Extension(req_id): Extension<RequestId>,
    headers: HeaderMap,
    user: AuthUser,
    Json(body): Json<CreateFacilityRequest>,
) -> ApiResult<impl IntoResponse> {
    user.require_admin(&req_id.0)?;
    if !matches!(
        body.zone.as_str(),
        "classroom" | "outdoor" | "library" | "montessori" | "garden" | "safety"
    ) {
        return Err(error_with_req(&req_id.0, AppError::bad_request("INVALID_ZONE", "無效的環境分區")));
    }
    let status = body.status.as_deref().unwrap_or("draft");
    if !validate_content_status(status) {
        return Err(error_with_req(&req_id.0, AppError::bad_request("INVALID_STATUS", "無效的狀態")));
    }
    let id = Uuid::now_v7();
    sqlx::query(
        "INSERT INTO facilities \
         (id, zone, name, area_label, description, safety_badges, cover_asset_id, status, sort_order, updated_by) \
         VALUES ($1, $2::facility_zone, $3, $4, $5, $6, $7, $8::content_status, $9, $10)",
    )
    .bind(id)
    .bind(&body.zone)
    .bind(body.name.trim())
    .bind(body.area_label.as_deref())
    .bind(body.description.trim())
    .bind(body.safety_badges.unwrap_or_else(|| json!([])))
    .bind(body.cover_asset_id)
    .bind(status)
    .bind(body.sort_order.unwrap_or(0))
    .bind(user.id)
    .execute(&state.pool)
    .await
    .map_err(|e| error_with_req(&req_id.0, e.into()))?;

    record_audit(
        &state.pool,
        Some(user.id),
        user.role.as_str(),
        "FACILITY_CREATED",
        "facilities",
        Some(id),
        Some(json!({ "zone": body.zone, "name": body.name.trim() })),
        Some(&headers),
    )
    .await;

    Ok(created(&req_id, json!({ "id": id, "zone": body.zone, "name": body.name.trim(), "status": status })))
}

pub async fn update_facility(
    State(state): State<Arc<AppState>>,
    Extension(req_id): Extension<RequestId>,
    headers: HeaderMap,
    user: AuthUser,
    Path(id): Path<Uuid>,
    Json(body): Json<UpdateFacilityRequest>,
) -> ApiResult<impl IntoResponse> {
    user.require_admin(&req_id.0)?;
    if let Some(z) = body.zone.as_deref() {
        if !matches!(
            z,
            "classroom" | "outdoor" | "library" | "montessori" | "garden" | "safety"
        ) {
            return Err(error_with_req(&req_id.0, AppError::bad_request("INVALID_ZONE", "無效的環境分區")));
        }
    }
    if let Some(s) = body.status.as_deref() {
        if !validate_content_status(s) {
            return Err(error_with_req(&req_id.0, AppError::bad_request("INVALID_STATUS", "無效的狀態")));
        }
    }

    let mut qb = QueryBuilder::new("UPDATE facilities SET updated_by = ");
    qb.push_bind(user.id);
    if let Some(v) = body.zone.as_deref() {
        qb.push(", zone = ").push_bind(v).push("::facility_zone");
    }
    if let Some(v) = body.name.as_deref() {
        qb.push(", name = ").push_bind(v.trim().to_string());
    }
    if let Some(v) = body.area_label {
        qb.push(", area_label = ").push_bind(v);
    }
    if let Some(v) = body.description.as_deref() {
        qb.push(", description = ").push_bind(v.trim().to_string());
    }
    if let Some(v) = body.safety_badges {
        qb.push(", safety_badges = ").push_bind(v);
    }
    if let Some(v) = body.cover_asset_id {
        qb.push(", cover_asset_id = ").push_bind(v);
    }
    if let Some(v) = body.status.as_deref() {
        qb.push(", status = ").push_bind(v).push("::content_status");
    }
    if let Some(v) = body.sort_order {
        qb.push(", sort_order = ").push_bind(v);
    }
    qb.push(" WHERE id = ")
        .push_bind(id)
        .push(
            " RETURNING id, name, area_label, cover_asset_id, status::text AS status, updated_at",
        );

    let row = qb
        .build()
        .fetch_optional(&state.pool)
        .await
        .map_err(|e| error_with_req(&req_id.0, e.into()))?
        .ok_or_else(|| error_with_req(&req_id.0, AppError::not_found("NOT_FOUND", "查無此環境資源")))?;

    record_audit(
        &state.pool,
        Some(user.id),
        user.role.as_str(),
        "FACILITY_UPDATED",
        "facilities",
        Some(id),
        None,
        Some(&headers),
    )
    .await;

    Ok(ok(
        &req_id,
        json!({
            "id": row.get::<Uuid, _>("id"),
            "name": row.get::<String, _>("name"),
            "area_label": row.get::<Option<String>, _>("area_label"),
            "cover_asset_id": row.get::<Option<Uuid>, _>("cover_asset_id"),
            "status": row.get::<String, _>("status"),
            "updated_at": row.get::<DateTime<Utc>, _>("updated_at"),
        }),
    ))
}

pub async fn delete_facility(
    State(state): State<Arc<AppState>>,
    Extension(req_id): Extension<RequestId>,
    headers: HeaderMap,
    user: AuthUser,
    Path(id): Path<Uuid>,
) -> ApiResult<impl IntoResponse> {
    user.require_admin(&req_id.0)?;
    let res = sqlx::query("DELETE FROM facilities WHERE id = $1")
        .bind(id)
        .execute(&state.pool)
        .await
        .map_err(|e| error_with_req(&req_id.0, e.into()))?;
    if res.rows_affected() == 0 {
        return Err(error_with_req(&req_id.0, AppError::not_found("NOT_FOUND", "查無此環境資源")));
    }
    record_audit(
        &state.pool,
        Some(user.id),
        user.role.as_str(),
        "FACILITY_DELETED",
        "facilities",
        Some(id),
        None,
        Some(&headers),
    )
    .await;
    Ok(ok(&req_id, json!({ "deleted": true, "id": id })))
}

// ---------------------------------------------------------------------------
// Announcements
// ---------------------------------------------------------------------------

#[derive(Debug, Deserialize)]
pub struct AnnouncementAttachmentInput {
    pub media_asset_id: Uuid,
    pub display_name: String,
    #[serde(default)]
    pub sort_order: i32,
}

#[derive(Debug, Deserialize)]
pub struct CreateAnnouncementRequest {
    pub category: Option<String>,
    pub title: String,
    pub summary: Option<String>,
    pub body_md: String,
    #[serde(default)]
    pub is_pinned: bool,
    pub status: Option<String>,
    pub publish_at: Option<DateTime<Utc>>,
    pub unpublish_at: Option<DateTime<Utc>>,
    pub cover_asset_id: Option<Uuid>,
    #[serde(default)]
    pub attachments: Vec<AnnouncementAttachmentInput>,
}

#[derive(Debug, Deserialize)]
pub struct UpdateAnnouncementRequest {
    pub category: Option<String>,
    pub title: Option<String>,
    pub summary: Option<String>,
    pub body_md: Option<String>,
    pub is_pinned: Option<bool>,
    pub status: Option<String>,
    #[serde(default, deserialize_with = "deserialize_nullable")]
    pub publish_at: Option<Option<DateTime<Utc>>>,
    #[serde(default, deserialize_with = "deserialize_nullable")]
    pub unpublish_at: Option<Option<DateTime<Utc>>>,
    #[serde(default, deserialize_with = "deserialize_nullable")]
    pub cover_asset_id: Option<Option<Uuid>>,
    pub attachments: Option<Vec<AnnouncementAttachmentInput>>,
}

#[derive(Debug, Deserialize)]
pub struct UpdateAnnouncementStatusRequest {
    pub status: String,
}

#[derive(Debug, Deserialize)]
pub struct PagedStatusQuery {
    pub page: Option<i64>,
    pub page_size: Option<i64>,
    pub status: Option<String>,
}

pub async fn list_announcements(
    State(state): State<Arc<AppState>>,
    Extension(req_id): Extension<RequestId>,
    user: AuthUser,
    Query(query): Query<PagedStatusQuery>,
) -> ApiResult<impl IntoResponse> {
    user.require_admin(&req_id.0)?;
    let status_filter = parse_optional_content_status(query.status.as_deref())
        .map_err(|m| error_with_req(&req_id.0, AppError::bad_request("INVALID_STATUS", m)))?;
    let (page, page_size, offset) = sanitize_pagination(query.page, query.page_size);

    let mut count_qb = QueryBuilder::new("SELECT COUNT(*) FROM announcements");
    let mut data_qb = QueryBuilder::new(
        "SELECT id, category::text AS category, title, summary, is_pinned, status::text AS status, \
                publish_at, unpublish_at, cover_asset_id, view_count, created_at, updated_at \
         FROM announcements",
    );
    if let Some(status) = status_filter {
        count_qb.push(" WHERE status = ").push_bind(status).push("::content_status");
        data_qb.push(" WHERE status = ").push_bind(status).push("::content_status");
    }
    data_qb
        .push(" ORDER BY is_pinned DESC, created_at DESC LIMIT ")
        .push_bind(page_size)
        .push(" OFFSET ")
        .push_bind(offset);

    let total: i64 = count_qb
        .build_query_scalar()
        .fetch_one(&state.pool)
        .await
        .map_err(|e| error_with_req(&req_id.0, e.into()))?;
    let rows = data_qb
        .build()
        .fetch_all(&state.pool)
        .await
        .map_err(|e| error_with_req(&req_id.0, e.into()))?;

    let items: Vec<_> = rows
        .into_iter()
        .map(|r| {
            json!({
                "id": r.get::<Uuid, _>("id"),
                "category": r.get::<String, _>("category"),
                "title": r.get::<String, _>("title"),
                "summary": r.get::<String, _>("summary"),
                "is_pinned": r.get::<bool, _>("is_pinned"),
                "status": r.get::<String, _>("status"),
                "publish_at": r.get::<Option<DateTime<Utc>>, _>("publish_at"),
                "unpublish_at": r.get::<Option<DateTime<Utc>>, _>("unpublish_at"),
                "cover_asset_id": r.get::<Option<Uuid>, _>("cover_asset_id"),
                "view_count": r.get::<i32, _>("view_count"),
                "created_at": r.get::<DateTime<Utc>, _>("created_at"),
                "updated_at": r.get::<DateTime<Utc>, _>("updated_at"),
            })
        })
        .collect();
    Ok(paged(&req_id, items, page, page_size, total))
}

pub async fn create_announcement(
    State(state): State<Arc<AppState>>,
    Extension(req_id): Extension<RequestId>,
    headers: HeaderMap,
    user: AuthUser,
    Json(body): Json<CreateAnnouncementRequest>,
) -> ApiResult<impl IntoResponse> {
    user.require_admin(&req_id.0)?;
    let category = body.category.as_deref().unwrap_or("general");
    if !matches!(category, "general" | "event" | "curriculum" | "health" | "admission") {
        return Err(error_with_req(&req_id.0, AppError::bad_request("INVALID_CATEGORY", "無效的公告分類")));
    }
    let status = body.status.as_deref().unwrap_or("draft");
    if !validate_content_status(status) {
        return Err(error_with_req(&req_id.0, AppError::bad_request("INVALID_STATUS", "無效的狀態")));
    }
    let publish_at = if status == "published" && body.publish_at.is_none() {
        Some(Utc::now())
    } else {
        body.publish_at
    };

    let mut tx = state.pool.begin().await.map_err(|e| error_with_req(&req_id.0, e.into()))?;
    let id = Uuid::now_v7();
    sqlx::query(
        "INSERT INTO announcements \
         (id, category, title, summary, body_md, is_pinned, status, publish_at, unpublish_at, cover_asset_id, author_id) \
         VALUES ($1, $2::ann_category, $3, $4, $5, $6, $7::content_status, $8, $9, $10, $11)",
    )
    .bind(id)
    .bind(category)
    .bind(body.title.trim())
    .bind(body.summary.as_deref().unwrap_or(""))
    .bind(body.body_md.trim())
    .bind(body.is_pinned)
    .bind(status)
    .bind(publish_at)
    .bind(body.unpublish_at)
    .bind(body.cover_asset_id)
    .bind(user.id)
    .execute(&mut *tx)
    .await
    .map_err(|e| error_with_req(&req_id.0, e.into()))?;

    for att in &body.attachments {
        sqlx::query(
            "INSERT INTO announcement_attachments (announcement_id, media_asset_id, display_name, sort_order) \
             VALUES ($1, $2, $3, $4)",
        )
        .bind(id)
        .bind(att.media_asset_id)
        .bind(att.display_name.trim())
        .bind(att.sort_order)
        .execute(&mut *tx)
        .await
        .map_err(|e| error_with_req(&req_id.0, e.into()))?;
    }
    tx.commit().await.map_err(|e| error_with_req(&req_id.0, e.into()))?;

    record_audit(
        &state.pool,
        Some(user.id),
        user.role.as_str(),
        "ANNOUNCEMENT_CREATED",
        "announcements",
        Some(id),
        Some(json!({ "category": category, "status": status, "title": body.title.trim() })),
        Some(&headers),
    )
    .await;

    Ok(created(&req_id, json!({ "id": id, "title": body.title.trim(), "status": status, "publish_at": publish_at })))
}

pub async fn update_announcement(
    State(state): State<Arc<AppState>>,
    Extension(req_id): Extension<RequestId>,
    headers: HeaderMap,
    user: AuthUser,
    Path(id): Path<Uuid>,
    Json(body): Json<UpdateAnnouncementRequest>,
) -> ApiResult<impl IntoResponse> {
    user.require_admin(&req_id.0)?;
    if let Some(cat) = body.category.as_deref() {
        if !matches!(cat, "general" | "event" | "curriculum" | "health" | "admission") {
            return Err(error_with_req(&req_id.0, AppError::bad_request("INVALID_CATEGORY", "無效的公告分類")));
        }
    }
    if let Some(s) = body.status.as_deref() {
        if !validate_content_status(s) {
            return Err(error_with_req(&req_id.0, AppError::bad_request("INVALID_STATUS", "無效的公告狀態")));
        }
    }

    let mut tx = state.pool.begin().await.map_err(|e| error_with_req(&req_id.0, e.into()))?;
    let mut qb = QueryBuilder::new("UPDATE announcements SET updated_at = NOW()");
    if let Some(v) = body.category.as_deref() {
        qb.push(", category = ").push_bind(v).push("::ann_category");
    }
    if let Some(v) = body.title.as_deref() {
        qb.push(", title = ").push_bind(v.trim().to_string());
    }
    if let Some(v) = body.summary.as_deref() {
        qb.push(", summary = ").push_bind(v.to_string());
    }
    if let Some(v) = body.body_md.as_deref() {
        qb.push(", body_md = ").push_bind(v.trim().to_string());
    }
    if let Some(v) = body.is_pinned {
        qb.push(", is_pinned = ").push_bind(v);
    }
    if let Some(v) = body.status.as_deref() {
        qb.push(", status = ").push_bind(v).push("::content_status");
    }
    match body.publish_at {
        Some(v) => {
            qb.push(", publish_at = ").push_bind(v);
        }
        None => {
            if body.status.as_deref() == Some("published") {
                qb.push(", publish_at = CASE WHEN publish_at IS NULL THEN NOW() ELSE publish_at END");
            }
        }
    }
    if let Some(v) = body.unpublish_at {
        qb.push(", unpublish_at = ").push_bind(v);
    }
    if let Some(v) = body.cover_asset_id {
        qb.push(", cover_asset_id = ").push_bind(v);
    }
    qb.push(" WHERE id = ")
        .push_bind(id)
        .push(
            " RETURNING id, category::text AS category, title, summary, body_md, is_pinned, \
              status::text AS status, publish_at, unpublish_at, cover_asset_id, updated_at",
        );

    let row = qb
        .build()
        .fetch_optional(&mut *tx)
        .await
        .map_err(|e| error_with_req(&req_id.0, e.into()))?
        .ok_or_else(|| error_with_req(&req_id.0, AppError::not_found("NOT_FOUND", "查無此公告")))?;

    if let Some(atts) = body.attachments {
        sqlx::query("DELETE FROM announcement_attachments WHERE announcement_id = $1")
            .bind(id)
            .execute(&mut *tx)
            .await
            .map_err(|e| error_with_req(&req_id.0, e.into()))?;
        for att in atts {
            sqlx::query(
                "INSERT INTO announcement_attachments (announcement_id, media_asset_id, display_name, sort_order) \
                 VALUES ($1, $2, $3, $4)",
            )
            .bind(id)
            .bind(att.media_asset_id)
            .bind(att.display_name.trim())
            .bind(att.sort_order)
            .execute(&mut *tx)
            .await
            .map_err(|e| error_with_req(&req_id.0, e.into()))?;
        }
    }

    tx.commit().await.map_err(|e| error_with_req(&req_id.0, e.into()))?;

    record_audit(
        &state.pool,
        Some(user.id),
        user.role.as_str(),
        "ANNOUNCEMENT_UPDATED",
        "announcements",
        Some(id),
        Some(json!({ "status": row.get::<String, _>("status") })),
        Some(&headers),
    )
    .await;

    Ok(ok(
        &req_id,
        json!({
            "id": row.get::<Uuid, _>("id"),
            "category": row.get::<String, _>("category"),
            "title": row.get::<String, _>("title"),
            "summary": row.get::<String, _>("summary"),
            "body_md": row.get::<String, _>("body_md"),
            "is_pinned": row.get::<bool, _>("is_pinned"),
            "status": row.get::<String, _>("status"),
            "publish_at": row.get::<Option<DateTime<Utc>>, _>("publish_at"),
            "unpublish_at": row.get::<Option<DateTime<Utc>>, _>("unpublish_at"),
            "cover_asset_id": row.get::<Option<Uuid>, _>("cover_asset_id"),
            "updated_at": row.get::<DateTime<Utc>, _>("updated_at"),
        }),
    ))
}

pub async fn delete_announcement(
    State(state): State<Arc<AppState>>,
    Extension(req_id): Extension<RequestId>,
    headers: HeaderMap,
    user: AuthUser,
    Path(id): Path<Uuid>,
) -> ApiResult<impl IntoResponse> {
    user.require_admin(&req_id.0)?;

    let mut tx = state.pool.begin().await.map_err(|e| error_with_req(&req_id.0, e.into()))?;
    // Explicitly unlink calendar events first (mirrors ON DELETE SET NULL) so we can report the count.
    let unlinked = sqlx::query(
        "UPDATE calendar_events SET linked_announcement_id = NULL WHERE linked_announcement_id = $1",
    )
    .bind(id)
    .execute(&mut *tx)
    .await
    .map_err(|e| error_with_req(&req_id.0, e.into()))?
    .rows_affected();

    let res = sqlx::query("DELETE FROM announcements WHERE id = $1")
        .bind(id)
        .execute(&mut *tx)
        .await
        .map_err(|e| error_with_req(&req_id.0, e.into()))?;
    if res.rows_affected() == 0 {
        return Err(error_with_req(&req_id.0, AppError::not_found("NOT_FOUND", "查無此公告")));
    }
    tx.commit().await.map_err(|e| error_with_req(&req_id.0, e.into()))?;

    record_audit(
        &state.pool,
        Some(user.id),
        user.role.as_str(),
        "ANNOUNCEMENT_DELETED",
        "announcements",
        Some(id),
        Some(json!({ "unlinked_calendar_events": unlinked })),
        Some(&headers),
    )
    .await;

    Ok(ok(
        &req_id,
        json!({
            "deleted": true,
            "id": id,
            "unlinked_calendar_events": unlinked,
        }),
    ))
}

pub async fn update_announcement_status(
    State(state): State<Arc<AppState>>,
    Extension(req_id): Extension<RequestId>,
    headers: HeaderMap,
    user: AuthUser,
    Path(id): Path<Uuid>,
    Json(body): Json<UpdateAnnouncementStatusRequest>,
) -> ApiResult<impl IntoResponse> {
    user.require_admin(&req_id.0)?;
    if !validate_content_status(&body.status) {
        return Err(error_with_req(&req_id.0, AppError::bad_request("INVALID_STATUS", "無效的公告狀態")));
    }

    let row = sqlx::query(
        "UPDATE announcements SET \
            status = $2::content_status, \
            publish_at = CASE WHEN $2 = 'published' AND publish_at IS NULL THEN NOW() ELSE publish_at END \
         WHERE id = $1 \
         RETURNING id, title, status::text AS status, publish_at, updated_at",
    )
    .bind(id)
    .bind(&body.status)
    .fetch_optional(&state.pool)
    .await
    .map_err(|e| error_with_req(&req_id.0, e.into()))?
    .ok_or_else(|| error_with_req(&req_id.0, AppError::not_found("NOT_FOUND", "查無此公告")))?;

    record_audit(
        &state.pool,
        Some(user.id),
        user.role.as_str(),
        "ANNOUNCEMENT_STATUS_CHANGED",
        "announcements",
        Some(id),
        Some(json!({ "status": body.status })),
        Some(&headers),
    )
    .await;

    Ok(ok(
        &req_id,
        json!({
            "id": row.get::<Uuid, _>("id"),
            "title": row.get::<String, _>("title"),
            "status": row.get::<String, _>("status"),
            "publish_at": row.get::<Option<DateTime<Utc>>, _>("publish_at"),
            "updated_at": row.get::<DateTime<Utc>, _>("updated_at"),
        }),
    ))
}

// ---------------------------------------------------------------------------
// Calendar Events
// ---------------------------------------------------------------------------

#[derive(Debug, Deserialize)]
pub struct CreateCalendarEventRequest {
    pub category: String,
    pub title: String,
    pub location: Option<String>,
    pub starts_at: DateTime<Utc>,
    pub ends_at: DateTime<Utc>,
    #[serde(default)]
    pub is_all_day: bool,
    pub description: Option<String>,
    pub linked_announcement_id: Option<Uuid>,
    pub linked_tour_slot_id: Option<Uuid>,
    pub status: Option<String>,
}

#[derive(Debug, Deserialize)]
pub struct UpdateCalendarEventRequest {
    pub category: Option<String>,
    pub title: Option<String>,
    #[serde(default, deserialize_with = "deserialize_nullable")]
    pub location: Option<Option<String>>,
    pub starts_at: Option<DateTime<Utc>>,
    pub ends_at: Option<DateTime<Utc>>,
    pub is_all_day: Option<bool>,
    #[serde(default, deserialize_with = "deserialize_nullable")]
    pub description: Option<Option<String>>,
    #[serde(default, deserialize_with = "deserialize_nullable")]
    pub linked_announcement_id: Option<Option<Uuid>>,
    #[serde(default, deserialize_with = "deserialize_nullable")]
    pub linked_tour_slot_id: Option<Option<Uuid>>,
    pub status: Option<String>,
}

pub async fn list_calendar_events(
    State(state): State<Arc<AppState>>,
    Extension(req_id): Extension<RequestId>,
    user: AuthUser,
    Query(filter): Query<StatusFilterQuery>,
) -> ApiResult<impl IntoResponse> {
    user.require_admin(&req_id.0)?;
    let status_filter = parse_optional_content_status(filter.status.as_deref())
        .map_err(|m| error_with_req(&req_id.0, AppError::bad_request("INVALID_STATUS", m)))?;

    let mut qb = QueryBuilder::new(
        "SELECT id, category::text AS category, title, location, starts_at, ends_at, \
                is_all_day, description, linked_announcement_id, linked_tour_slot_id, \
                status::text AS status, created_at, updated_at \
         FROM calendar_events ",
    );
    if let Some(status) = status_filter {
        qb.push(" WHERE status = ").push_bind(status).push("::content_status ");
    }
    qb.push(" ORDER BY starts_at ASC");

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
                "category": r.get::<String, _>("category"),
                "title": r.get::<String, _>("title"),
                "location": r.get::<Option<String>, _>("location"),
                "starts_at": r.get::<DateTime<Utc>, _>("starts_at"),
                "ends_at": r.get::<DateTime<Utc>, _>("ends_at"),
                "is_all_day": r.get::<bool, _>("is_all_day"),
                "description": r.get::<Option<String>, _>("description"),
                "linked_announcement_id": r.get::<Option<Uuid>, _>("linked_announcement_id"),
                "linked_tour_slot_id": r.get::<Option<Uuid>, _>("linked_tour_slot_id"),
                "status": r.get::<String, _>("status"),
                "created_at": r.get::<DateTime<Utc>, _>("created_at"),
                "updated_at": r.get::<DateTime<Utc>, _>("updated_at"),
            })
        })
        .collect();
    Ok(ok(&req_id, items))
}

pub async fn create_calendar_event(
    State(state): State<Arc<AppState>>,
    Extension(req_id): Extension<RequestId>,
    headers: HeaderMap,
    user: AuthUser,
    Json(body): Json<CreateCalendarEventRequest>,
) -> ApiResult<impl IntoResponse> {
    user.require_admin(&req_id.0)?;
    if !matches!(
        body.category.as_str(),
        "school_event" | "festival" | "holiday" | "workshop" | "tour"
    ) {
        return Err(error_with_req(&req_id.0, AppError::bad_request("INVALID_CATEGORY", "無效的活動類別")));
    }
    if body.ends_at < body.starts_at {
        return Err(error_with_req(&req_id.0, AppError::bad_request("INVALID_DATE_RANGE", "結束時間不可早於開始時間")));
    }
    let status = body.status.as_deref().unwrap_or("published");
    if !validate_content_status(status) {
        return Err(error_with_req(&req_id.0, AppError::bad_request("INVALID_STATUS", "無效的狀態")));
    }

    let id = Uuid::now_v7();
    sqlx::query(
        "INSERT INTO calendar_events \
         (id, category, title, location, starts_at, ends_at, is_all_day, description, \
          linked_announcement_id, linked_tour_slot_id, status, created_by) \
         VALUES ($1, $2::event_category, $3, $4, $5, $6, $7, $8, $9, $10, $11::content_status, $12)",
    )
    .bind(id)
    .bind(&body.category)
    .bind(body.title.trim())
    .bind(body.location.as_deref())
    .bind(body.starts_at)
    .bind(body.ends_at)
    .bind(body.is_all_day)
    .bind(body.description.as_deref())
    .bind(body.linked_announcement_id)
    .bind(body.linked_tour_slot_id)
    .bind(status)
    .bind(user.id)
    .execute(&state.pool)
    .await
    .map_err(|e| error_with_req(&req_id.0, e.into()))?;

    record_audit(
        &state.pool,
        Some(user.id),
        user.role.as_str(),
        "CALENDAR_EVENT_CREATED",
        "calendar_events",
        Some(id),
        Some(json!({
            "title": body.title.trim(),
            "linked_announcement_id": body.linked_announcement_id,
            "linked_tour_slot_id": body.linked_tour_slot_id,
        })),
        Some(&headers),
    )
    .await;

    Ok(created(
        &req_id,
        json!({
            "id": id,
            "category": body.category,
            "title": body.title.trim(),
            "linked_announcement_id": body.linked_announcement_id,
            "linked_tour_slot_id": body.linked_tour_slot_id,
            "status": status,
        }),
    ))
}

pub async fn update_calendar_event(
    State(state): State<Arc<AppState>>,
    Extension(req_id): Extension<RequestId>,
    headers: HeaderMap,
    user: AuthUser,
    Path(id): Path<Uuid>,
    Json(body): Json<UpdateCalendarEventRequest>,
) -> ApiResult<impl IntoResponse> {
    user.require_admin(&req_id.0)?;
    if let Some(cat) = body.category.as_deref() {
        if !matches!(
            cat,
            "school_event" | "festival" | "holiday" | "workshop" | "tour"
        ) {
            return Err(error_with_req(&req_id.0, AppError::bad_request("INVALID_CATEGORY", "無效的活動類別")));
        }
    }
    if let Some(s) = body.status.as_deref() {
        if !validate_content_status(s) {
            return Err(error_with_req(&req_id.0, AppError::bad_request("INVALID_STATUS", "無效的狀態")));
        }
    }

    let mut qb = QueryBuilder::new("UPDATE calendar_events SET updated_at = NOW()");
    if let Some(v) = body.category.as_deref() {
        qb.push(", category = ").push_bind(v).push("::event_category");
    }
    if let Some(v) = body.title.as_deref() {
        qb.push(", title = ").push_bind(v.trim().to_string());
    }
    if let Some(v) = body.location {
        qb.push(", location = ").push_bind(v);
    }
    if let Some(v) = body.starts_at {
        qb.push(", starts_at = ").push_bind(v);
    }
    if let Some(v) = body.ends_at {
        qb.push(", ends_at = ").push_bind(v);
    }
    if let Some(v) = body.is_all_day {
        qb.push(", is_all_day = ").push_bind(v);
    }
    if let Some(v) = body.description {
        qb.push(", description = ").push_bind(v);
    }
    if let Some(v) = body.linked_announcement_id {
        qb.push(", linked_announcement_id = ").push_bind(v);
    }
    if let Some(v) = body.linked_tour_slot_id {
        qb.push(", linked_tour_slot_id = ").push_bind(v);
    }
    if let Some(v) = body.status.as_deref() {
        qb.push(", status = ").push_bind(v).push("::content_status");
    }
    qb.push(" WHERE id = ")
        .push_bind(id)
        .push(
            " RETURNING id, category::text AS category, title, location, starts_at, ends_at, \
              is_all_day, description, linked_announcement_id, linked_tour_slot_id, \
              status::text AS status, updated_at",
        );

    let row = qb
        .build()
        .fetch_optional(&state.pool)
        .await
        .map_err(|e| error_with_req(&req_id.0, e.into()))?
        .ok_or_else(|| error_with_req(&req_id.0, AppError::not_found("NOT_FOUND", "查無此行事曆事件")))?;

    record_audit(
        &state.pool,
        Some(user.id),
        user.role.as_str(),
        "CALENDAR_EVENT_UPDATED",
        "calendar_events",
        Some(id),
        Some(json!({
            "linked_announcement_id": row.get::<Option<Uuid>, _>("linked_announcement_id"),
            "linked_tour_slot_id": row.get::<Option<Uuid>, _>("linked_tour_slot_id"),
            "status": row.get::<String, _>("status"),
        })),
        Some(&headers),
    )
    .await;

    Ok(ok(
        &req_id,
        json!({
            "id": row.get::<Uuid, _>("id"),
            "category": row.get::<String, _>("category"),
            "title": row.get::<String, _>("title"),
            "location": row.get::<Option<String>, _>("location"),
            "starts_at": row.get::<DateTime<Utc>, _>("starts_at"),
            "ends_at": row.get::<DateTime<Utc>, _>("ends_at"),
            "is_all_day": row.get::<bool, _>("is_all_day"),
            "description": row.get::<Option<String>, _>("description"),
            "linked_announcement_id": row.get::<Option<Uuid>, _>("linked_announcement_id"),
            "linked_tour_slot_id": row.get::<Option<Uuid>, _>("linked_tour_slot_id"),
            "status": row.get::<String, _>("status"),
            "updated_at": row.get::<DateTime<Utc>, _>("updated_at"),
        }),
    ))
}

pub async fn delete_calendar_event(
    State(state): State<Arc<AppState>>,
    Extension(req_id): Extension<RequestId>,
    headers: HeaderMap,
    user: AuthUser,
    Path(id): Path<Uuid>,
) -> ApiResult<impl IntoResponse> {
    user.require_admin(&req_id.0)?;
    let res = sqlx::query("DELETE FROM calendar_events WHERE id = $1")
        .bind(id)
        .execute(&state.pool)
        .await
        .map_err(|e| error_with_req(&req_id.0, e.into()))?;
    if res.rows_affected() == 0 {
        return Err(error_with_req(&req_id.0, AppError::not_found("NOT_FOUND", "查無此行事曆事件")));
    }
    record_audit(
        &state.pool,
        Some(user.id),
        user.role.as_str(),
        "CALENDAR_EVENT_DELETED",
        "calendar_events",
        Some(id),
        None,
        Some(&headers),
    )
    .await;
    Ok(ok(&req_id, json!({ "deleted": true, "id": id })))
}

// ---------------------------------------------------------------------------
// Tour Slots & Tour Bookings
// ---------------------------------------------------------------------------

#[derive(Debug, Deserialize)]
pub struct CreateTourSlotRequest {
    pub slot_date: NaiveDate,
    pub start_time: String,
    pub end_time: String,
    pub capacity: Option<i16>,
    pub is_open: Option<bool>,
    pub location: Option<String>,
    pub notes: Option<String>,
}

#[derive(Debug, Deserialize)]
pub struct AdminTourBookingQuery {
    pub status: Option<String>,
    pub slot_id: Option<Uuid>,
    pub q: Option<String>,
    pub page: Option<i64>,
    pub page_size: Option<i64>,
}

#[derive(Debug, Deserialize)]
pub struct UpdateTourBookingStatusRequest {
    pub status: String,
    pub admin_note: Option<String>,
    #[serde(default = "default_true")]
    pub notify_parent: bool,
}

fn default_true() -> bool {
    true
}

pub async fn create_tour_slot(
    State(state): State<Arc<AppState>>,
    Extension(req_id): Extension<RequestId>,
    headers: HeaderMap,
    user: AuthUser,
    Json(body): Json<CreateTourSlotRequest>,
) -> ApiResult<impl IntoResponse> {
    user.require_admin(&req_id.0)?;
    let start_time = NaiveTime::parse_from_str(body.start_time.trim(), "%H:%M")
        .or_else(|_| NaiveTime::parse_from_str(body.start_time.trim(), "%H:%M:%S"))
        .map_err(|_| error_with_req(&req_id.0, AppError::bad_request("INVALID_TIME", "start_time 格式須為 HH:MM")))?;
    let end_time = NaiveTime::parse_from_str(body.end_time.trim(), "%H:%M")
        .or_else(|_| NaiveTime::parse_from_str(body.end_time.trim(), "%H:%M:%S"))
        .map_err(|_| error_with_req(&req_id.0, AppError::bad_request("INVALID_TIME", "end_time 格式須為 HH:MM")))?;
    if end_time <= start_time {
        return Err(error_with_req(&req_id.0, AppError::bad_request("INVALID_TIME", "結束時間必須晚於開始時間")));
    }
    let capacity = body.capacity.unwrap_or(8);
    if capacity <= 0 {
        return Err(error_with_req(&req_id.0, AppError::bad_request("INVALID_CAPACITY", "名額上限須大於 0")));
    }
    let is_open = body.is_open.unwrap_or(true);
    let location = body.location.as_deref().unwrap_or("教學大樓 1F 接待廳");

    let row = sqlx::query(
        "INSERT INTO tour_slots \
         (id, slot_date, start_time, end_time, capacity, is_open, location, notes, created_by) \
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9) \
         ON CONFLICT (slot_date, start_time) DO UPDATE SET \
            end_time = EXCLUDED.end_time, \
            capacity = GREATEST(EXCLUDED.capacity, tour_slots.booked_count), \
            is_open = EXCLUDED.is_open, \
            location = EXCLUDED.location, \
            notes = EXCLUDED.notes \
         RETURNING id, slot_date, start_time, end_time, capacity, booked_count, is_open, location",
    )
    .bind(Uuid::now_v7())
    .bind(body.slot_date)
    .bind(start_time)
    .bind(end_time)
    .bind(capacity)
    .bind(is_open)
    .bind(location)
    .bind(body.notes.as_deref())
    .bind(user.id)
    .fetch_one(&state.pool)
    .await
    .map_err(|e| error_with_req(&req_id.0, e.into()))?;

    let slot_id: Uuid = row.get("id");
    record_audit(
        &state.pool,
        Some(user.id),
        user.role.as_str(),
        "TOUR_SLOT_UPSERTED",
        "tour_slots",
        Some(slot_id),
        Some(json!({ "slot_date": body.slot_date, "capacity": capacity, "is_open": is_open })),
        Some(&headers),
    )
    .await;

    Ok(created(
        &req_id,
        json!({
            "id": slot_id,
            "slot_date": row.get::<NaiveDate, _>("slot_date"),
            "start_time": row.get::<NaiveTime, _>("start_time").format("%H:%M").to_string(),
            "end_time": row.get::<NaiveTime, _>("end_time").format("%H:%M").to_string(),
            "capacity": row.get::<i16, _>("capacity"),
            "booked_count": row.get::<i16, _>("booked_count"),
            "is_open": row.get::<bool, _>("is_open"),
            "location": row.get::<String, _>("location"),
        }),
    ))
}

pub async fn list_tour_bookings(
    State(state): State<Arc<AppState>>,
    Extension(req_id): Extension<RequestId>,
    user: AuthUser,
    Query(query): Query<AdminTourBookingQuery>,
) -> ApiResult<impl IntoResponse> {
    user.require_admin(&req_id.0)?;
    let (page, page_size, offset) = sanitize_pagination(query.page, query.page_size);

    let mut count_qb = QueryBuilder::new(
        "SELECT COUNT(*) FROM tour_bookings b WHERE 1=1 ",
    );
    let mut data_qb = QueryBuilder::new(
        "SELECT b.id, b.booking_code, b.slot_id, b.parent_name, b.phone, b.email, \
                b.child_name, b.child_birth_date, b.attendee_adults, b.attendee_kids, \
                b.expected_enrollment, b.note, b.status::text AS status, b.admin_note, \
                b.reviewed_by, b.reviewed_at, b.created_at, \
                s.slot_date, s.start_time, s.end_time, s.location \
         FROM tour_bookings b \
         JOIN tour_slots s ON s.id = b.slot_id \
         WHERE 1=1 ",
    );

    if let Some(status) = query.status.as_deref().filter(|s| !s.is_empty()) {
        if !matches!(status, "pending" | "confirmed" | "cancelled" | "completed" | "no_show") {
            return Err(error_with_req(&req_id.0, AppError::bad_request("INVALID_STATUS", "無效的預約狀態")));
        }
        count_qb.push(" AND b.status = ").push_bind(status).push("::tour_status ");
        data_qb.push(" AND b.status = ").push_bind(status).push("::tour_status ");
    }
    if let Some(slot_id) = query.slot_id {
        count_qb.push(" AND b.slot_id = ").push_bind(slot_id);
        data_qb.push(" AND b.slot_id = ").push_bind(slot_id);
    }
    if let Some(q) = query.q.as_deref().map(str::trim).filter(|s| !s.is_empty()) {
        let pattern = format!("%{q}%");
        count_qb
            .push(" AND (b.booking_code ILIKE ")
            .push_bind(pattern.clone())
            .push(" OR b.parent_name ILIKE ")
            .push_bind(pattern.clone())
            .push(" OR b.child_name ILIKE ")
            .push_bind(pattern.clone())
            .push(" OR b.phone ILIKE ")
            .push_bind(pattern.clone())
            .push(") ");
        data_qb
            .push(" AND (b.booking_code ILIKE ")
            .push_bind(pattern.clone())
            .push(" OR b.parent_name ILIKE ")
            .push_bind(pattern.clone())
            .push(" OR b.child_name ILIKE ")
            .push_bind(pattern.clone())
            .push(" OR b.phone ILIKE ")
            .push_bind(pattern)
            .push(") ");
    }

    let total: i64 = count_qb
        .build_query_scalar()
        .fetch_one(&state.pool)
        .await
        .map_err(|e| error_with_req(&req_id.0, e.into()))?;

    data_qb
        .push(" ORDER BY b.created_at DESC LIMIT ")
        .push_bind(page_size)
        .push(" OFFSET ")
        .push_bind(offset);

    let rows = data_qb
        .build()
        .fetch_all(&state.pool)
        .await
        .map_err(|e| error_with_req(&req_id.0, e.into()))?;

    let items: Vec<_> = rows
        .into_iter()
        .map(|r| {
            json!({
                "id": r.get::<Uuid, _>("id"),
                "booking_code": r.get::<String, _>("booking_code"),
                "slot_id": r.get::<Uuid, _>("slot_id"),
                "parent_name": r.get::<String, _>("parent_name"),
                "phone": r.get::<String, _>("phone"),
                "email": r.get::<String, _>("email"),
                "child_name": r.get::<String, _>("child_name"),
                "child_birth_date": r.get::<NaiveDate, _>("child_birth_date"),
                "attendee_adults": r.get::<i16, _>("attendee_adults"),
                "attendee_kids": r.get::<i16, _>("attendee_kids"),
                "expected_enrollment": r.get::<Option<String>, _>("expected_enrollment"),
                "note": r.get::<Option<String>, _>("note"),
                "status": r.get::<String, _>("status"),
                "admin_note": r.get::<Option<String>, _>("admin_note"),
                "reviewed_by": r.get::<Option<Uuid>, _>("reviewed_by"),
                "reviewed_at": r.get::<Option<DateTime<Utc>>, _>("reviewed_at"),
                "slot": {
                    "slot_date": r.get::<NaiveDate, _>("slot_date"),
                    "start_time": r.get::<NaiveTime, _>("start_time").format("%H:%M").to_string(),
                    "end_time": r.get::<NaiveTime, _>("end_time").format("%H:%M").to_string(),
                    "location": r.get::<String, _>("location"),
                },
                "created_at": r.get::<DateTime<Utc>, _>("created_at"),
            })
        })
        .collect();

    Ok(paged(&req_id, items, page, page_size, total))
}

pub async fn update_tour_booking_status(
    State(state): State<Arc<AppState>>,
    Extension(req_id): Extension<RequestId>,
    headers: HeaderMap,
    user: AuthUser,
    Path(id): Path<Uuid>,
    Json(body): Json<UpdateTourBookingStatusRequest>,
) -> ApiResult<impl IntoResponse> {
    user.require_admin(&req_id.0)?;
    let next_status = body.status.trim();
    if !matches!(
        next_status,
        "pending" | "confirmed" | "cancelled" | "completed" | "no_show"
    ) {
        return Err(error_with_req(&req_id.0, AppError::bad_request("INVALID_STATUS", "無效的預約狀態")));
    }

    let mut tx = state.pool.begin().await.map_err(|e| error_with_req(&req_id.0, e.into()))?;
    let row = sqlx::query(
        "SELECT id, booking_code, slot_id, email, status::text AS status \
         FROM tour_bookings WHERE id = $1 FOR UPDATE",
    )
    .bind(id)
    .fetch_optional(&mut *tx)
    .await
    .map_err(|e| error_with_req(&req_id.0, e.into()))?
    .ok_or_else(|| error_with_req(&req_id.0, AppError::not_found("NOT_FOUND", "查無此預約")))?;

    let booking_code: String = row.get("booking_code");
    let slot_id: Uuid = row.get("slot_id");
    let email: String = row.get("email");
    let current_status: String = row.get("status");

    if !is_valid_tour_status_transition(&current_status, next_status) {
        return Err(error_with_req(
            &req_id.0,
            AppError::conflict(
                "INVALID_STATUS_TRANSITION",
                format!("不允許從 {current_status} 轉換至 {next_status}"),
            ),
        ));
    }

    let was_occupied = status_occupies_seat(&current_status);
    let now_occupied = status_occupies_seat(next_status);
    if was_occupied && !now_occupied {
        sqlx::query(
            "UPDATE tour_slots SET booked_count = GREATEST(booked_count - 1, 0) WHERE id = $1",
        )
        .bind(slot_id)
        .execute(&mut *tx)
        .await
        .map_err(|e| error_with_req(&req_id.0, e.into()))?;
    } else if !was_occupied && now_occupied {
        let slot_row = sqlx::query("SELECT capacity, booked_count FROM tour_slots WHERE id = $1 FOR UPDATE")
            .bind(slot_id)
            .fetch_one(&mut *tx)
            .await
            .map_err(|e| error_with_req(&req_id.0, e.into()))?;
        let cap: i16 = slot_row.get("capacity");
        let booked: i16 = slot_row.get("booked_count");
        if booked >= cap {
            return Err(error_with_req(&req_id.0, AppError::conflict("SLOT_FULL", "場次名額已滿")));
        }
        sqlx::query("UPDATE tour_slots SET booked_count = booked_count + 1 WHERE id = $1")
            .bind(slot_id)
            .execute(&mut *tx)
            .await
            .map_err(|e| error_with_req(&req_id.0, e.into()))?;
    }

    let reviewed_at: DateTime<Utc> = sqlx::query_scalar(
        "UPDATE tour_bookings SET \
            status = $2::tour_status, \
            admin_note = COALESCE($3, admin_note), \
            reviewed_by = $4, \
            reviewed_at = NOW() \
         WHERE id = $1 \
         RETURNING reviewed_at",
    )
    .bind(id)
    .bind(next_status)
    .bind(body.admin_note.as_deref())
    .bind(user.id)
    .fetch_one(&mut *tx)
    .await
    .map_err(|e| error_with_req(&req_id.0, e.into()))?;

    tx.commit().await.map_err(|e| error_with_req(&req_id.0, e.into()))?;

    if body.notify_parent {
        state.notifier.log_external_dispatch(
            "email",
            &email,
            &format!("預約參觀狀態更新：{next_status}"),
            &format!("booking_code={booking_code} status={next_status}"),
        );
    }

    record_audit(
        &state.pool,
        Some(user.id),
        user.role.as_str(),
        &format!("TOUR_{}", next_status.to_ascii_uppercase()),
        "tour_bookings",
        Some(id),
        Some(json!({
            "booking_code": booking_code,
            "from": current_status,
            "to": next_status,
        })),
        Some(&headers),
    )
    .await;

    Ok(ok(
        &req_id,
        json!({
            "id": id,
            "booking_code": booking_code,
            "status": next_status,
            "admin_note": body.admin_note,
            "reviewed_at": reviewed_at,
        }),
    ))
}

// ---------------------------------------------------------------------------
// Users & Parent Invitations
// ---------------------------------------------------------------------------

#[derive(Debug, Deserialize)]
pub struct AdminUsersQuery {
    pub role: Option<String>,
    pub page: Option<i64>,
    pub page_size: Option<i64>,
}

#[derive(Debug, Deserialize)]
pub struct CreateParentInvitationRequest {
    pub email: String,
    pub full_name: String,
    pub relationship: String,
    pub student_ids: Vec<Uuid>,
    pub expires_in_hours: Option<i64>,
}

pub async fn list_users(
    State(state): State<Arc<AppState>>,
    Extension(req_id): Extension<RequestId>,
    user: AuthUser,
    Query(query): Query<AdminUsersQuery>,
) -> ApiResult<impl IntoResponse> {
    user.require_admin(&req_id.0)?;
    let (page, page_size, offset) = sanitize_pagination(query.page, query.page_size);

    let mut count_qb = QueryBuilder::new("SELECT COUNT(*) FROM users WHERE 1=1 ");
    let mut data_qb = QueryBuilder::new(
        "SELECT id, email, role::text AS role, full_name, phone, is_active, \
                last_login_at, created_at \
         FROM users WHERE 1=1 ",
    );
    if let Some(role) = query.role.as_deref().filter(|s| !s.is_empty()) {
        if !matches!(role, "admin" | "teacher" | "parent") {
            return Err(error_with_req(&req_id.0, AppError::bad_request("INVALID_ROLE", "無效的角色")));
        }
        count_qb.push(" AND role = ").push_bind(role).push("::user_role ");
        data_qb.push(" AND role = ").push_bind(role).push("::user_role ");
    }

    let total: i64 = count_qb
        .build_query_scalar()
        .fetch_one(&state.pool)
        .await
        .map_err(|e| error_with_req(&req_id.0, e.into()))?;

    data_qb
        .push(" ORDER BY created_at DESC LIMIT ")
        .push_bind(page_size)
        .push(" OFFSET ")
        .push_bind(offset);

    let rows = data_qb
        .build()
        .fetch_all(&state.pool)
        .await
        .map_err(|e| error_with_req(&req_id.0, e.into()))?;

    let items: Vec<_> = rows
        .into_iter()
        .map(|r| {
            json!({
                "id": r.get::<Uuid, _>("id"),
                "email": r.get::<String, _>("email"),
                "role": r.get::<String, _>("role"),
                "full_name": r.get::<String, _>("full_name"),
                "phone": r.get::<Option<String>, _>("phone"),
                "is_active": r.get::<bool, _>("is_active"),
                "last_login_at": r.get::<Option<DateTime<Utc>>, _>("last_login_at"),
                "created_at": r.get::<DateTime<Utc>, _>("created_at"),
            })
        })
        .collect();
    Ok(paged(&req_id, items, page, page_size, total))
}

pub async fn create_parent_invitation(
    State(state): State<Arc<AppState>>,
    Extension(req_id): Extension<RequestId>,
    headers: HeaderMap,
    user: AuthUser,
    Json(body): Json<CreateParentInvitationRequest>,
) -> ApiResult<impl IntoResponse> {
    user.require_admin(&req_id.0)?;
    let email = body.email.trim().to_ascii_lowercase();
    let full_name = body.full_name.trim();
    let relationship = body.relationship.trim();
    if !email.contains('@') || full_name.is_empty() || relationship.is_empty() {
        return Err(error_with_req(&req_id.0, AppError::bad_request("INVALID_INPUT", "請提供完整的家長邀請資料")));
    }

    let hours = body
        .expires_in_hours
        .unwrap_or(state.config.invite_default_hours)
        .clamp(1, 24 * 14);
    let expires_at = Utc::now() + Duration::hours(hours);
    let raw_token = generate_opaque_token("inv", 24);
    let token_hash = sha256_hex(&raw_token);
    let id = Uuid::now_v7();
    let student_ids_json = json!(body.student_ids);

    sqlx::query(
        "INSERT INTO parent_invitations \
         (id, email, full_name, relationship, token_hash, student_ids, status, invited_by, expires_at) \
         VALUES ($1, $2, $3, $4, $5, $6, 'pending', $7, $8)",
    )
    .bind(id)
    .bind(&email)
    .bind(full_name)
    .bind(relationship)
    .bind(&token_hash)
    .bind(&student_ids_json)
    .bind(user.id)
    .bind(expires_at)
    .execute(&state.pool)
    .await
    .map_err(|e| error_with_req(&req_id.0, e.into()))?;

    let invite_url = format!(
        "{}/activate?token={raw_token}",
        state.config.frontend_base_url.trim_end_matches('/')
    );
    state.notifier.log_external_dispatch(
        "email",
        &email,
        "向日葵森林幼兒園 — 家長帳號啟用邀請",
        &format!("invitation_id={id} expires_in_hours={hours}"),
    );

    record_audit(
        &state.pool,
        Some(user.id),
        user.role.as_str(),
        "PARENT_INVITATION_CREATED",
        "parent_invitations",
        Some(id),
        Some(json!({ "student_count": body.student_ids.len(), "expires_in_hours": hours })),
        Some(&headers),
    )
    .await;

    Ok(created(
        &req_id,
        json!({
            "id": id,
            "email": email,
            "full_name": full_name,
            "relationship": relationship,
            "student_ids": body.student_ids,
            "status": "pending",
            "expires_at": expires_at,
            "invite_url": invite_url,
            "invitation_token": raw_token,
        }),
    ))
}

// ---------------------------------------------------------------------------
// Classrooms, Students & Guardians
// ---------------------------------------------------------------------------

#[derive(Debug, Deserialize)]
pub struct CreateStudentRequest {
    pub classroom_id: Uuid,
    pub full_name: String,
    pub nickname: Option<String>,
    pub birth_date: NaiveDate,
    pub allergies: Option<String>,
    pub health_note: Option<String>,
    pub avatar_asset_id: Option<Uuid>,
    pub is_active: Option<bool>,
}

#[derive(Debug, Deserialize)]
pub struct GuardianLinkInput {
    pub user_id: Uuid,
    pub relationship: String,
    #[serde(default)]
    pub is_primary_pickup: bool,
    #[serde(default = "default_true")]
    pub can_sign_contact_book: bool,
}

#[derive(Debug, Deserialize)]
pub struct ReplaceGuardiansRequest {
    pub guardians: Vec<GuardianLinkInput>,
}

pub async fn list_classrooms(
    State(state): State<Arc<AppState>>,
    Extension(req_id): Extension<RequestId>,
    user: AuthUser,
) -> ApiResult<impl IntoResponse> {
    user.require_admin(&req_id.0)?;
    let today_tpe = taipei_today();
    let rows = sqlx::query(
        "SELECT c.id, c.code, c.name, c.age_group, c.capacity, c.school_year, \
                c.sort_order, c.is_active, \
                (SELECT COUNT(*) FROM students s WHERE s.classroom_id = c.id AND s.is_active = TRUE) AS student_count, \
                (SELECT COUNT(*) FROM classroom_teachers ct WHERE ct.classroom_id = c.id) AS teacher_count, \
                COALESCE(( \
                    SELECT json_agg(json_build_object( \
                        'id', t.id, \
                        'name', t.display_name, \
                        'is_lead', ct2.is_lead \
                    ) ORDER BY ct2.is_lead DESC, t.sort_order ASC, t.display_name ASC) \
                    FROM classroom_teachers ct2 \
                    JOIN teachers t ON t.id = ct2.teacher_id \
                    WHERE ct2.classroom_id = c.id \
                ), '[]'::json) AS teachers, \
                ( \
                    SELECT COUNT(*) \
                    FROM contact_book_entries e \
                    JOIN students s2 ON s2.id = e.student_id AND s2.is_active = TRUE \
                    WHERE e.classroom_id = c.id AND e.entry_date = $1 AND e.status = 'published' \
                ) AS published_today_count, \
                ( \
                    SELECT COUNT(*) \
                    FROM contact_book_entries e \
                    JOIN students s2 ON s2.id = e.student_id AND s2.is_active = TRUE \
                    WHERE e.classroom_id = c.id AND e.entry_date = $1 AND e.ack_at IS NOT NULL \
                ) AS acked_today_count \
         FROM classrooms c \
         ORDER BY c.sort_order ASC, c.name ASC",
    )
    .bind(today_tpe)
    .fetch_all(&state.pool)
    .await
    .map_err(|e| error_with_req(&req_id.0, e.into()))?;

    let items: Vec<_> = rows
        .into_iter()
        .map(|r| {
            json!({
                "id": r.get::<Uuid, _>("id"),
                "code": r.get::<String, _>("code"),
                "name": r.get::<String, _>("name"),
                "age_group": r.get::<String, _>("age_group"),
                "capacity": r.get::<i16, _>("capacity"),
                "school_year": r.get::<String, _>("school_year"),
                "sort_order": r.get::<i32, _>("sort_order"),
                "is_active": r.get::<bool, _>("is_active"),
                "student_count": r.get::<i64, _>("student_count"),
                "teacher_count": r.get::<i64, _>("teacher_count"),
                "teachers": r.get::<Value, _>("teachers"),
                "published_today_count": r.get::<i64, _>("published_today_count"),
                "acked_today_count": r.get::<i64, _>("acked_today_count"),
            })
        })
        .collect();
    Ok(ok(&req_id, items))
}

pub async fn create_student(
    State(state): State<Arc<AppState>>,
    Extension(req_id): Extension<RequestId>,
    headers: HeaderMap,
    user: AuthUser,
    Json(body): Json<CreateStudentRequest>,
) -> ApiResult<impl IntoResponse> {
    user.require_admin(&req_id.0)?;
    let id = Uuid::now_v7();
    let is_active = body.is_active.unwrap_or(true);
    sqlx::query(
        "INSERT INTO students \
         (id, classroom_id, full_name, nickname, birth_date, allergies, health_note, avatar_asset_id, is_active) \
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9)",
    )
    .bind(id)
    .bind(body.classroom_id)
    .bind(body.full_name.trim())
    .bind(body.nickname.as_deref())
    .bind(body.birth_date)
    .bind(body.allergies.as_deref())
    .bind(body.health_note.as_deref())
    .bind(body.avatar_asset_id)
    .bind(is_active)
    .execute(&state.pool)
    .await
    .map_err(|e| error_with_req(&req_id.0, e.into()))?;

    let _ = ensure_thread(&state.pool, id).await;

    record_audit(
        &state.pool,
        Some(user.id),
        user.role.as_str(),
        "STUDENT_CREATED",
        "students",
        Some(id),
        Some(json!({ "classroom_id": body.classroom_id, "full_name": body.full_name.trim() })),
        Some(&headers),
    )
    .await;

    Ok(created(
        &req_id,
        json!({
            "id": id,
            "classroom_id": body.classroom_id,
            "full_name": body.full_name.trim(),
            "nickname": body.nickname,
            "birth_date": body.birth_date,
            "is_active": is_active,
        }),
    ))
}

pub async fn replace_student_guardians(
    State(state): State<Arc<AppState>>,
    Extension(req_id): Extension<RequestId>,
    headers: HeaderMap,
    user: AuthUser,
    Path(student_id): Path<Uuid>,
    Json(body): Json<ReplaceGuardiansRequest>,
) -> ApiResult<impl IntoResponse> {
    user.require_admin(&req_id.0)?;

    let mut tx = state.pool.begin().await.map_err(|e| error_with_req(&req_id.0, e.into()))?;
    let exists: bool = sqlx::query_scalar("SELECT EXISTS(SELECT 1 FROM students WHERE id = $1)")
        .bind(student_id)
        .fetch_one(&mut *tx)
        .await
        .map_err(|e| error_with_req(&req_id.0, e.into()))?;
    if !exists {
        return Err(error_with_req(&req_id.0, AppError::not_found("NOT_FOUND", "查無此幼生")));
    }

    let old_guardians: Vec<Uuid> = sqlx::query_scalar(
        "SELECT guardian_user_id FROM student_guardians WHERE student_id = $1",
    )
    .bind(student_id)
    .fetch_all(&mut *tx)
    .await
    .map_err(|e| error_with_req(&req_id.0, e.into()))?;

    sqlx::query("DELETE FROM student_guardians WHERE student_id = $1")
        .bind(student_id)
        .execute(&mut *tx)
        .await
        .map_err(|e| error_with_req(&req_id.0, e.into()))?;

    let new_set: HashSet<Uuid> = body.guardians.iter().map(|g| g.user_id).collect();
    for g in &body.guardians {
        sqlx::query(
            "INSERT INTO student_guardians \
             (student_id, guardian_user_id, relationship, is_primary_pickup, can_sign_contact_book) \
             VALUES ($1, $2, $3, $4, $5)",
        )
        .bind(student_id)
        .bind(g.user_id)
        .bind(g.relationship.trim())
        .bind(g.is_primary_pickup)
        .bind(g.can_sign_contact_book)
        .execute(&mut *tx)
        .await
        .map_err(|e| error_with_req(&req_id.0, e.into()))?;
    }

    tx.commit().await.map_err(|e| error_with_req(&req_id.0, e.into()))?;

    // Immediately revoke removed guardians from active WS thread rooms
    for old_uid in old_guardians {
        if !new_set.contains(&old_uid) {
            state.ws_hub.revoke_user_from_thread(old_uid, student_id);
        }
    }

    record_audit(
        &state.pool,
        Some(user.id),
        user.role.as_str(),
        "STUDENT_GUARDIANS_UPDATED",
        "student_guardians",
        Some(student_id),
        Some(json!({ "guardian_count": body.guardians.len() })),
        Some(&headers),
    )
    .await;

    Ok(ok(
        &req_id,
        json!({
            "student_id": student_id,
            "guardian_count": body.guardians.len(),
        }),
    ))
}

// ---------------------------------------------------------------------------
// Append-Only Audit Logs
// ---------------------------------------------------------------------------

#[derive(Debug, Deserialize)]
pub struct AuditLogQuery {
    pub actor_id: Option<Uuid>,
    pub action: Option<String>,
    pub from: Option<DateTime<Utc>>,
    pub to: Option<DateTime<Utc>>,
    pub page: Option<i64>,
    pub page_size: Option<i64>,
}

pub async fn list_audit_logs(
    State(state): State<Arc<AppState>>,
    Extension(req_id): Extension<RequestId>,
    user: AuthUser,
    Query(query): Query<AuditLogQuery>,
) -> ApiResult<impl IntoResponse> {
    user.require_admin(&req_id.0)?;
    let (page, page_size, offset) = sanitize_pagination(query.page, query.page_size);

    let mut count_qb = QueryBuilder::new("SELECT COUNT(*) FROM audit_logs a WHERE 1=1 ");
    let mut data_qb = QueryBuilder::new(
        "SELECT a.id, a.actor_id, u.full_name AS actor_name, a.actor_role, a.action, \
                a.entity_type, a.entity_id, a.diff_json, a.ip_addr::text AS ip_addr, \
                a.user_agent, a.created_at \
         FROM audit_logs a \
         LEFT JOIN users u ON u.id = a.actor_id \
         WHERE 1=1 ",
    );

    if let Some(actor_id) = query.actor_id {
        count_qb.push(" AND a.actor_id = ").push_bind(actor_id);
        data_qb.push(" AND a.actor_id = ").push_bind(actor_id);
    }
    if let Some(action) = query.action.as_deref().map(str::trim).filter(|s| !s.is_empty()) {
        count_qb.push(" AND a.action = ").push_bind(action);
        data_qb.push(" AND a.action = ").push_bind(action);
    }
    if let Some(from) = query.from {
        count_qb.push(" AND a.created_at >= ").push_bind(from);
        data_qb.push(" AND a.created_at >= ").push_bind(from);
    }
    if let Some(to) = query.to {
        count_qb.push(" AND a.created_at <= ").push_bind(to);
        data_qb.push(" AND a.created_at <= ").push_bind(to);
    }

    let total: i64 = count_qb
        .build_query_scalar()
        .fetch_one(&state.pool)
        .await
        .map_err(|e| error_with_req(&req_id.0, e.into()))?;

    data_qb
        .push(" ORDER BY a.created_at DESC LIMIT ")
        .push_bind(page_size)
        .push(" OFFSET ")
        .push_bind(offset);

    let rows = data_qb
        .build()
        .fetch_all(&state.pool)
        .await
        .map_err(|e| error_with_req(&req_id.0, e.into()))?;

    let items: Vec<_> = rows
        .into_iter()
        .map(|r| {
            json!({
                "id": r.get::<Uuid, _>("id"),
                "actor_id": r.get::<Option<Uuid>, _>("actor_id"),
                "actor_name": r.get::<Option<String>, _>("actor_name"),
                "actor_role": r.get::<String, _>("actor_role"),
                "action": r.get::<String, _>("action"),
                "entity_type": r.get::<String, _>("entity_type"),
                "entity_id": r.get::<Option<Uuid>, _>("entity_id"),
                "diff_json": r.get::<Option<Value>, _>("diff_json"),
                "ip_addr": r.get::<Option<String>, _>("ip_addr"),
                "user_agent": r.get::<Option<String>, _>("user_agent"),
                "created_at": r.get::<DateTime<Utc>, _>("created_at"),
            })
        })
        .collect();

    Ok(paged(&req_id, items, page, page_size, total))
}
