use axum::extract::{Path, Query, State};
use axum::http::{HeaderMap, StatusCode};
use axum::response::IntoResponse;
use axum::{Extension, Json};
use chrono::{DateTime, NaiveDate, NaiveTime, Utc};
use serde::Deserialize;
use serde_json::{json, Value};
use sqlx::Row;
use std::sync::Arc;
use uuid::Uuid;

use crate::audit::record_audit;
use crate::error::{error_with_req, ApiResult, AppError};
use crate::notifications::{create_in_app_notification, NewNotification};
use crate::response::{created, ok, RequestId};
use crate::security::auth_extractor::{
    can_read_student, is_guardian_for_student, is_teacher_for_student,
    list_student_guardian_user_ids, list_student_teacher_user_ids, AuthUser, UserRole,
};
use crate::services::contact_book::{
    ensure_thread, mark_thread_read, send_contact_message, SendMessageError,
};
use crate::ws::protocol::{taipei_today, EntryPublishedData, NotificationNewData, WsEnvelope};
use crate::AppState;

#[derive(Debug, Deserialize)]
pub struct GetEntryQuery {
    pub student_id: Uuid,
    pub date: NaiveDate,
}

#[derive(Debug, Deserialize)]
pub struct UpsertEntryRequest {
    pub student_id: Uuid,
    pub entry_date: NaiveDate,
    #[serde(default)]
    pub meals_json: Option<Value>,
    pub water_ml: Option<i32>,
    pub nap_start: Option<String>,
    pub nap_end: Option<String>,
    pub nap_quality: Option<String>,
    #[serde(default)]
    pub temperatures_json: Option<Value>,
    pub bowel_note: Option<String>,
    #[serde(default)]
    pub mood_tags: Option<Vec<String>>,
    pub health_note: Option<String>,
    pub pickup_info: Option<String>,
    pub teacher_note: Option<String>,
    #[serde(default)]
    pub attachment_asset_ids: Option<Vec<Uuid>>,
}

#[derive(Debug, Deserialize)]
pub struct AckEntryRequest {
    pub ack_note: Option<String>,
}

#[derive(Debug, Deserialize)]
pub struct ThreadMessagesQuery {
    pub since_seq_id: Option<i64>,
    pub limit: Option<i64>,
}

#[derive(Debug, Deserialize)]
pub struct SendMessageRequest {
    pub client_msg_id: String,
    pub body: Option<String>,
    pub attachment_asset_id: Option<Uuid>,
}

#[derive(Debug, Deserialize)]
pub struct MarkReadRequest {
    pub up_to_seq_id: i64,
}

fn parse_opt_time(raw: Option<&str>) -> Result<Option<NaiveTime>, &'static str> {
    let Some(s) = raw.map(str::trim).filter(|s| !s.is_empty()) else {
        return Ok(None);
    };
    NaiveTime::parse_from_str(s, "%H:%M")
        .or_else(|_| NaiveTime::parse_from_str(s, "%H:%M:%S"))
        .map(Some)
        .map_err(|_| "時間格式須為 HH:MM 或 HH:MM:SS")
}

/// `GET /api/v1/contact-book/students`
pub async fn list_accessible_students(
    State(state): State<Arc<AppState>>,
    Extension(req_id): Extension<RequestId>,
    headers: HeaderMap,
    user: AuthUser,
) -> ApiResult<impl IntoResponse> {
    let today_tpe = taipei_today();
    let is_parent = user.role == UserRole::Parent;

    let rows = match user.role {
        UserRole::Admin => {
            record_audit(
                &state.pool,
                Some(user.id),
                user.role.as_str(),
                "CONTACT_AUDIT_LIST_STUDENTS",
                "students",
                None,
                None,
                Some(&headers),
            )
            .await;
            sqlx::query(
                "SELECT s.id, s.full_name, s.nickname, s.birth_date, s.allergies, s.health_note, \
                        s.classroom_id, c.name AS classroom_name, c.age_group, \
                        COALESCE(t.last_seq_id, 0) AS last_seq_id, t.last_message_at, \
                        COALESCE(( \
                            SELECT json_agg(json_build_object( \
                                'user_id', u.id, \
                                'display_name', u.full_name, \
                                'email', u.email, \
                                'relationship', sg2.relationship \
                            ) ORDER BY sg2.is_primary_pickup DESC, u.full_name ASC) \
                            FROM student_guardians sg2 \
                            JOIN users u ON u.id = sg2.guardian_user_id \
                            WHERE sg2.student_id = s.id \
                        ), '[]'::json) AS guardians, \
                        ( \
                            SELECT te2.display_name \
                            FROM classroom_teachers ct2 \
                            JOIN teachers te2 ON te2.id = ct2.teacher_id \
                            WHERE ct2.classroom_id = s.classroom_id AND ct2.is_lead = TRUE \
                            ORDER BY te2.sort_order ASC, te2.display_name ASC \
                            LIMIT 1 \
                        ) AS lead_teacher_name, \
                        e.status::text AS today_entry_status, \
                        (e.ack_at IS NOT NULL) AS today_acked \
                 FROM students s \
                 JOIN classrooms c ON c.id = s.classroom_id \
                 LEFT JOIN contact_threads t ON t.student_id = s.id \
                 LEFT JOIN contact_book_entries e ON e.student_id = s.id AND e.entry_date = $1 \
                 WHERE s.is_active = TRUE \
                 ORDER BY c.sort_order, s.full_name",
            )
            .bind(today_tpe)
            .fetch_all(&state.pool)
            .await
        }
        UserRole::Teacher => {
            sqlx::query(
                "SELECT s.id, s.full_name, s.nickname, s.birth_date, s.allergies, s.health_note, \
                        s.classroom_id, c.name AS classroom_name, c.age_group, \
                        COALESCE(t.last_seq_id, 0) AS last_seq_id, t.last_message_at, \
                        COALESCE(( \
                            SELECT json_agg(json_build_object( \
                                'user_id', u.id, \
                                'display_name', u.full_name, \
                                'email', u.email, \
                                'relationship', sg2.relationship \
                            ) ORDER BY sg2.is_primary_pickup DESC, u.full_name ASC) \
                            FROM student_guardians sg2 \
                            JOIN users u ON u.id = sg2.guardian_user_id \
                            WHERE sg2.student_id = s.id \
                        ), '[]'::json) AS guardians, \
                        ( \
                            SELECT te2.display_name \
                            FROM classroom_teachers ct2 \
                            JOIN teachers te2 ON te2.id = ct2.teacher_id \
                            WHERE ct2.classroom_id = s.classroom_id AND ct2.is_lead = TRUE \
                            ORDER BY te2.sort_order ASC, te2.display_name ASC \
                            LIMIT 1 \
                        ) AS lead_teacher_name, \
                        e.status::text AS today_entry_status, \
                        (e.ack_at IS NOT NULL) AS today_acked \
                 FROM students s \
                 JOIN classrooms c ON c.id = s.classroom_id \
                 LEFT JOIN contact_threads t ON t.student_id = s.id \
                 LEFT JOIN contact_book_entries e ON e.student_id = s.id AND e.entry_date = $2 \
                 WHERE s.is_active = TRUE \
                   AND EXISTS ( \
                       SELECT 1 FROM classroom_teachers ct \
                       JOIN teachers te ON te.id = ct.teacher_id \
                       WHERE ct.classroom_id = s.classroom_id AND te.user_id = $1 \
                   ) \
                 ORDER BY s.full_name",
            )
            .bind(user.id)
            .bind(today_tpe)
            .fetch_all(&state.pool)
            .await
        }
        UserRole::Parent => {
            sqlx::query(
                "SELECT s.id, s.full_name, s.nickname, s.birth_date, s.allergies, s.health_note, \
                        s.classroom_id, c.name AS classroom_name, c.age_group, \
                        COALESCE(t.last_seq_id, 0) AS last_seq_id, t.last_message_at, \
                        COALESCE(( \
                            SELECT json_agg(json_build_object( \
                                'user_id', u.id, \
                                'display_name', u.full_name, \
                                'email', u.email, \
                                'relationship', sg2.relationship \
                            ) ORDER BY sg2.is_primary_pickup DESC, u.full_name ASC) \
                            FROM student_guardians sg2 \
                            JOIN users u ON u.id = sg2.guardian_user_id \
                            WHERE sg2.student_id = s.id \
                        ), '[]'::json) AS guardians, \
                        ( \
                            SELECT te2.display_name \
                            FROM classroom_teachers ct2 \
                            JOIN teachers te2 ON te2.id = ct2.teacher_id \
                            WHERE ct2.classroom_id = s.classroom_id AND ct2.is_lead = TRUE \
                            ORDER BY te2.sort_order ASC, te2.display_name ASC \
                            LIMIT 1 \
                        ) AS lead_teacher_name, \
                        CASE WHEN e.status = 'published' THEN 'published' ELSE NULL END AS today_entry_status, \
                        (e.status = 'published' AND e.ack_at IS NOT NULL) AS today_acked \
                 FROM students s \
                 JOIN classrooms c ON c.id = s.classroom_id \
                 JOIN student_guardians sg ON sg.student_id = s.id \
                 LEFT JOIN contact_threads t ON t.student_id = s.id \
                 LEFT JOIN contact_book_entries e ON e.student_id = s.id AND e.entry_date = $2 \
                 WHERE s.is_active = TRUE AND sg.guardian_user_id = $1 \
                 ORDER BY s.full_name",
            )
            .bind(user.id)
            .bind(today_tpe)
            .fetch_all(&state.pool)
            .await
        }
    }
    .map_err(|e| error_with_req(&req_id.0, e.into()))?;

    let items: Vec<_> = rows
        .into_iter()
        .map(|r| {
            let today_entry_status: Option<String> = r.get("today_entry_status");
            let today_acked: Option<bool> = r.get("today_acked");
            let safe_status = if is_parent && today_entry_status.as_deref() != Some("published") {
                None
            } else {
                today_entry_status
            };
            json!({
                "id": r.get::<Uuid, _>("id"),
                "full_name": r.get::<String, _>("full_name"),
                "nickname": r.get::<Option<String>, _>("nickname"),
                "birth_date": r.get::<NaiveDate, _>("birth_date"),
                "allergies": r.get::<Option<String>, _>("allergies"),
                "health_note": r.get::<Option<String>, _>("health_note"),
                "classroom_id": r.get::<Uuid, _>("classroom_id"),
                "classroom_name": r.get::<String, _>("classroom_name"),
                "age_group": r.get::<String, _>("age_group"),
                "last_seq_id": r.get::<i64, _>("last_seq_id"),
                "last_message_at": r.get::<Option<DateTime<Utc>>, _>("last_message_at"),
                "guardians": r.get::<Value, _>("guardians"),
                "lead_teacher_name": r.get::<Option<String>, _>("lead_teacher_name"),
                "today_entry_status": safe_status,
                "today_acked": today_acked.unwrap_or(false),
                "read_only": user.role == UserRole::Admin,
            })
        })
        .collect();

    Ok(ok(&req_id, items))
}

/// `GET /api/v1/contact-book/entries?student_id=&date=`
pub async fn get_entry(
    State(state): State<Arc<AppState>>,
    Extension(req_id): Extension<RequestId>,
    headers: HeaderMap,
    user: AuthUser,
    Query(query): Query<GetEntryQuery>,
) -> ApiResult<impl IntoResponse> {
    let allowed = can_read_student(&state.pool, user.id, user.role, query.student_id)
        .await
        .map_err(|e| error_with_req(&req_id.0, e.into()))?;
    if !allowed {
        return Err(error_with_req(
            &req_id.0,
            AppError::forbidden("FORBIDDEN_STUDENT", "您沒有權限查閱此幼生的聯絡簿"),
        ));
    }

    if user.role == UserRole::Admin {
        record_audit(
            &state.pool,
            Some(user.id),
            user.role.as_str(),
            "CONTACT_AUDIT_VIEW",
            "contact_book_entries",
            Some(query.student_id),
            Some(json!({ "entry_date": query.date })),
            Some(&headers),
        )
        .await;
    }

    let sql = if user.role == UserRole::Parent {
        "SELECT e.id, e.student_id, e.classroom_id, e.entry_date, e.status::text AS status, \
                e.meals_json, e.water_ml, e.nap_start, e.nap_end, e.nap_quality, \
                e.temperatures_json, e.bowel_note, e.mood_tags, e.health_note, \
                e.pickup_info, e.teacher_note, e.author_teacher_id, \
                u.full_name AS author_teacher_name, e.published_at, \
                e.ack_by_user_id, au.full_name AS ack_by_name, e.ack_note, e.ack_at, \
                e.created_at, e.updated_at \
         FROM contact_book_entries e \
         JOIN users u ON u.id = e.author_teacher_id \
         LEFT JOIN users au ON au.id = e.ack_by_user_id \
         WHERE e.student_id = $1 AND e.entry_date = $2 AND e.status = 'published'"
    } else {
        "SELECT e.id, e.student_id, e.classroom_id, e.entry_date, e.status::text AS status, \
                e.meals_json, e.water_ml, e.nap_start, e.nap_end, e.nap_quality, \
                e.temperatures_json, e.bowel_note, e.mood_tags, e.health_note, \
                e.pickup_info, e.teacher_note, e.author_teacher_id, \
                u.full_name AS author_teacher_name, e.published_at, \
                e.ack_by_user_id, au.full_name AS ack_by_name, e.ack_note, e.ack_at, \
                e.created_at, e.updated_at \
         FROM contact_book_entries e \
         JOIN users u ON u.id = e.author_teacher_id \
         LEFT JOIN users au ON au.id = e.ack_by_user_id \
         WHERE e.student_id = $1 AND e.entry_date = $2"
    };

    let row = sqlx::query(sql)
        .bind(query.student_id)
        .bind(query.date)
        .fetch_optional(&state.pool)
        .await
        .map_err(|e| error_with_req(&req_id.0, e.into()))?;

    let Some(r) = row else {
        return Ok(ok(&req_id, Value::Null));
    };

    let entry_id: Uuid = r.get("id");
    let att_rows = sqlx::query(
        "SELECT ca.id, ca.media_asset_id, ca.caption, ca.sort_order, \
                m.original_name, m.mime_type, m.size_bytes \
         FROM contact_book_attachments ca \
         JOIN media_assets m ON m.id = ca.media_asset_id \
         WHERE ca.entry_id = $1 \
         ORDER BY ca.sort_order ASC",
    )
    .bind(entry_id)
    .fetch_all(&state.pool)
    .await
    .map_err(|e| error_with_req(&req_id.0, e.into()))?;

    let attachments: Vec<_> = att_rows
        .into_iter()
        .map(|a| {
            json!({
                "id": a.get::<Uuid, _>("id"),
                "media_asset_id": a.get::<Uuid, _>("media_asset_id"),
                "caption": a.get::<Option<String>, _>("caption"),
                "sort_order": a.get::<i32, _>("sort_order"),
                "original_name": a.get::<String, _>("original_name"),
                "mime_type": a.get::<String, _>("mime_type"),
                "size_bytes": a.get::<i64, _>("size_bytes"),
            })
        })
        .collect();

    Ok(ok(
        &req_id,
        json!({
            "id": entry_id,
            "student_id": r.get::<Uuid, _>("student_id"),
            "classroom_id": r.get::<Uuid, _>("classroom_id"),
            "entry_date": r.get::<NaiveDate, _>("entry_date"),
            "status": r.get::<String, _>("status"),
            "meals_json": r.get::<Value, _>("meals_json"),
            "water_ml": r.get::<Option<i32>, _>("water_ml"),
            "nap_start": r.get::<Option<NaiveTime>, _>("nap_start").map(|t| t.format("%H:%M").to_string()),
            "nap_end": r.get::<Option<NaiveTime>, _>("nap_end").map(|t| t.format("%H:%M").to_string()),
            "nap_quality": r.get::<Option<String>, _>("nap_quality"),
            "temperatures_json": r.get::<Value, _>("temperatures_json"),
            "bowel_note": r.get::<Option<String>, _>("bowel_note"),
            "mood_tags": r.get::<Vec<String>, _>("mood_tags"),
            "health_note": r.get::<Option<String>, _>("health_note"),
            "pickup_info": r.get::<Option<String>, _>("pickup_info"),
            "teacher_note": r.get::<Option<String>, _>("teacher_note"),
            "author_teacher_id": r.get::<Uuid, _>("author_teacher_id"),
            "author_teacher_name": r.get::<String, _>("author_teacher_name"),
            "published_at": r.get::<Option<DateTime<Utc>>, _>("published_at"),
            "ack_by_user_id": r.get::<Option<Uuid>, _>("ack_by_user_id"),
            "ack_by_name": r.get::<Option<String>, _>("ack_by_name"),
            "ack_note": r.get::<Option<String>, _>("ack_note"),
            "ack_at": r.get::<Option<DateTime<Utc>>, _>("ack_at"),
            "attachments": attachments,
            "created_at": r.get::<DateTime<Utc>, _>("created_at"),
            "updated_at": r.get::<DateTime<Utc>, _>("updated_at"),
        }),
    ))
}

/// `PUT /api/v1/contact-book/entries` — teacher-only upsert by `(student_id, entry_date)`.
pub async fn upsert_entry(
    State(state): State<Arc<AppState>>,
    Extension(req_id): Extension<RequestId>,
    headers: HeaderMap,
    user: AuthUser,
    Json(body): Json<UpsertEntryRequest>,
) -> ApiResult<impl IntoResponse> {
    if user.role != UserRole::Teacher {
        return Err(error_with_req(
            &req_id.0,
            AppError::forbidden("TEACHER_ONLY", "僅任教老師可建立或編輯聯絡簿"),
        ));
    }
    let assigned = is_teacher_for_student(&state.pool, user.id, body.student_id)
        .await
        .map_err(|e| error_with_req(&req_id.0, e.into()))?;
    if !assigned {
        return Err(error_with_req(
            &req_id.0,
            AppError::forbidden("FORBIDDEN_STUDENT", "您並非此幼生所屬班級老師"),
        ));
    }
    if let Some(ml) = body.water_ml {
        if !(0..=3000).contains(&ml) {
            return Err(error_with_req(
                &req_id.0,
                AppError::bad_request("INVALID_WATER_ML", "飲水量須介於 0 到 3000 ml"),
            ));
        }
    }
    let nap_start = parse_opt_time(body.nap_start.as_deref())
        .map_err(|m| error_with_req(&req_id.0, AppError::bad_request("INVALID_TIME", m)))?;
    let nap_end = parse_opt_time(body.nap_end.as_deref())
        .map_err(|m| error_with_req(&req_id.0, AppError::bad_request("INVALID_TIME", m)))?;

    let classroom_id: Uuid = sqlx::query_scalar("SELECT classroom_id FROM students WHERE id = $1")
        .bind(body.student_id)
        .fetch_one(&state.pool)
        .await
        .map_err(|e| error_with_req(&req_id.0, e.into()))?;

    let meals_json = body.meals_json.unwrap_or_else(|| json!({}));
    let temps_json = body.temperatures_json.unwrap_or_else(|| json!([]));
    let mood_tags = body.mood_tags.unwrap_or_default();

    let mut tx = state
        .pool
        .begin()
        .await
        .map_err(|e| error_with_req(&req_id.0, e.into()))?;

    let row = sqlx::query(
        "INSERT INTO contact_book_entries ( \
            id, student_id, classroom_id, entry_date, status, meals_json, water_ml, \
            nap_start, nap_end, nap_quality, temperatures_json, bowel_note, mood_tags, \
            health_note, pickup_info, teacher_note, author_teacher_id \
         ) VALUES ( \
            $1, $2, $3, $4, 'draft', $5, $6, $7, $8, $9, $10, $11, $12, $13, $14, $15, $16 \
         ) \
         ON CONFLICT (student_id, entry_date) DO UPDATE SET \
            classroom_id = EXCLUDED.classroom_id, \
            meals_json = EXCLUDED.meals_json, \
            water_ml = EXCLUDED.water_ml, \
            nap_start = EXCLUDED.nap_start, \
            nap_end = EXCLUDED.nap_end, \
            nap_quality = EXCLUDED.nap_quality, \
            temperatures_json = EXCLUDED.temperatures_json, \
            bowel_note = EXCLUDED.bowel_note, \
            mood_tags = EXCLUDED.mood_tags, \
            health_note = EXCLUDED.health_note, \
            pickup_info = EXCLUDED.pickup_info, \
            teacher_note = EXCLUDED.teacher_note, \
            author_teacher_id = EXCLUDED.author_teacher_id \
         RETURNING id, status::text AS status, updated_at",
    )
    .bind(Uuid::now_v7())
    .bind(body.student_id)
    .bind(classroom_id)
    .bind(body.entry_date)
    .bind(&meals_json)
    .bind(body.water_ml)
    .bind(nap_start)
    .bind(nap_end)
    .bind(body.nap_quality.as_deref())
    .bind(&temps_json)
    .bind(body.bowel_note.as_deref())
    .bind(&mood_tags)
    .bind(body.health_note.as_deref())
    .bind(body.pickup_info.as_deref())
    .bind(body.teacher_note.as_deref())
    .bind(user.id)
    .fetch_one(&mut *tx)
    .await
    .map_err(|e| error_with_req(&req_id.0, e.into()))?;

    let entry_id: Uuid = row.get("id");
    let status: String = row.get("status");
    let updated_at: DateTime<Utc> = row.get("updated_at");

    if let Some(asset_ids) = body.attachment_asset_ids {
        // Ensure all attachments are private media assets
        for asset_id in &asset_ids {
            let vis: Option<String> =
                sqlx::query_scalar("SELECT visibility::text FROM media_assets WHERE id = $1")
                    .bind(asset_id)
                    .fetch_optional(&mut *tx)
                    .await
                    .map_err(|e| error_with_req(&req_id.0, e.into()))?;
            if vis.as_deref() != Some("private") {
                return Err(error_with_req(
                    &req_id.0,
                    AppError::bad_request("INVALID_ATTACHMENT", "聯絡簿附件必須為已上傳的私密檔案"),
                ));
            }
        }
        sqlx::query("DELETE FROM contact_book_attachments WHERE entry_id = $1")
            .bind(entry_id)
            .execute(&mut *tx)
            .await
            .map_err(|e| error_with_req(&req_id.0, e.into()))?;
        for (idx, asset_id) in asset_ids.into_iter().enumerate() {
            sqlx::query(
                "INSERT INTO contact_book_attachments (id, entry_id, media_asset_id, sort_order) \
                 VALUES ($1, $2, $3, $4) \
                 ON CONFLICT (entry_id, media_asset_id) DO NOTHING",
            )
            .bind(Uuid::now_v7())
            .bind(entry_id)
            .bind(asset_id)
            .bind(idx as i32)
            .execute(&mut *tx)
            .await
            .map_err(|e| error_with_req(&req_id.0, e.into()))?;
        }
    }

    tx.commit()
        .await
        .map_err(|e| error_with_req(&req_id.0, e.into()))?;

    record_audit(
        &state.pool,
        Some(user.id),
        user.role.as_str(),
        "CONTACT_ENTRY_SAVED",
        "contact_book_entries",
        Some(entry_id),
        Some(json!({ "student_id": body.student_id, "entry_date": body.entry_date, "status": status })),
        Some(&headers),
    )
    .await;

    Ok(ok(
        &req_id,
        json!({
            "id": entry_id,
            "student_id": body.student_id,
            "classroom_id": classroom_id,
            "entry_date": body.entry_date,
            "status": status,
            "updated_at": updated_at,
        }),
    ))
}

/// `POST /api/v1/contact-book/entries/{id}/publish`
pub async fn publish_entry(
    State(state): State<Arc<AppState>>,
    Extension(req_id): Extension<RequestId>,
    headers: HeaderMap,
    user: AuthUser,
    Path(entry_id): Path<Uuid>,
) -> ApiResult<impl IntoResponse> {
    if user.role != UserRole::Teacher {
        return Err(error_with_req(
            &req_id.0,
            AppError::forbidden("TEACHER_ONLY", "僅任教老師可發布聯絡簿"),
        ));
    }

    let row = sqlx::query(
        "SELECT e.id, e.student_id, e.entry_date, s.full_name AS student_name \
         FROM contact_book_entries e \
         JOIN students s ON s.id = e.student_id \
         WHERE e.id = $1",
    )
    .bind(entry_id)
    .fetch_optional(&state.pool)
    .await
    .map_err(|e| error_with_req(&req_id.0, e.into()))?
    .ok_or_else(|| error_with_req(&req_id.0, AppError::not_found("NOT_FOUND", "查無此聯絡簿")))?;

    let student_id: Uuid = row.get("student_id");
    let entry_date: NaiveDate = row.get("entry_date");
    let student_name: String = row.get("student_name");

    let assigned = is_teacher_for_student(&state.pool, user.id, student_id)
        .await
        .map_err(|e| error_with_req(&req_id.0, e.into()))?;
    if !assigned {
        return Err(error_with_req(
            &req_id.0,
            AppError::forbidden("FORBIDDEN_STUDENT", "您並非此幼生所屬班級老師"),
        ));
    }

    let published_at: DateTime<Utc> = sqlx::query_scalar(
        "UPDATE contact_book_entries \
         SET status = 'published', published_at = NOW() \
         WHERE id = $1 \
         RETURNING published_at",
    )
    .bind(entry_id)
    .fetch_one(&state.pool)
    .await
    .map_err(|e| error_with_req(&req_id.0, e.into()))?;

    let entry_event = WsEnvelope::server(
        "entry.published",
        EntryPublishedData {
            entry_id,
            student_id,
            entry_date: entry_date.to_string(),
            teacher_name: user.full_name.clone(),
            summary: format!("{student_name} 今日聯絡簿已發布"),
        },
    );
    if let Ok(payload) = entry_event.to_json_string() {
        state.ws_hub.broadcast_to_thread(student_id, &payload, None);
    }

    let guardians = list_student_guardian_user_ids(&state.pool, student_id)
        .await
        .unwrap_or_default();
    for gid in guardians {
        if let Ok(payload) = entry_event.to_json_string() {
            state.ws_hub.send_to_user(gid, &payload);
        }
        if let Ok(notif) = create_in_app_notification(
            &state.pool,
            NewNotification {
                user_id: gid,
                kind: "contact_entry_published",
                title: "今日聯絡簿已發布".to_string(),
                body: format!("{student_name} · {entry_date} 作息與老師叮嚀已更新"),
                payload_json: json!({
                    "student_id": student_id,
                    "entry_id": entry_id,
                    "entry_date": entry_date,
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
                state.ws_hub.send_to_user(gid, &payload);
            }
        }
    }

    record_audit(
        &state.pool,
        Some(user.id),
        user.role.as_str(),
        "CONTACT_ENTRY_PUBLISHED",
        "contact_book_entries",
        Some(entry_id),
        Some(json!({ "student_id": student_id, "entry_date": entry_date })),
        Some(&headers),
    )
    .await;

    Ok(ok(
        &req_id,
        json!({
            "id": entry_id,
            "student_id": student_id,
            "entry_date": entry_date,
            "status": "published",
            "published_at": published_at,
        }),
    ))
}

/// `POST /api/v1/contact-book/entries/{id}/ack`
pub async fn ack_entry(
    State(state): State<Arc<AppState>>,
    Extension(req_id): Extension<RequestId>,
    headers: HeaderMap,
    user: AuthUser,
    Path(entry_id): Path<Uuid>,
    body: Option<Json<AckEntryRequest>>,
) -> ApiResult<impl IntoResponse> {
    if user.role != UserRole::Parent {
        return Err(error_with_req(
            &req_id.0,
            AppError::forbidden("PARENT_ONLY", "僅家長可簽名確認聯絡簿"),
        ));
    }

    let ack_note = body
        .and_then(|Json(b)| b.ack_note)
        .map(|s| s.trim().to_string());
    if ack_note.as_deref().map(|s| s.chars().count() > 1000).unwrap_or(false) {
        return Err(error_with_req(
            &req_id.0,
            AppError::bad_request("INVALID_INPUT", "家長回饋不可超過 1000 字元"),
        ));
    }

    let row = sqlx::query(
        "SELECT e.id, e.student_id, e.entry_date, e.status::text AS status, s.full_name AS student_name \
         FROM contact_book_entries e \
         JOIN students s ON s.id = e.student_id \
         WHERE e.id = $1",
    )
    .bind(entry_id)
    .fetch_optional(&state.pool)
    .await
    .map_err(|e| error_with_req(&req_id.0, e.into()))?
    .ok_or_else(|| error_with_req(&req_id.0, AppError::not_found("NOT_FOUND", "查無此聯絡簿")))?;

    let student_id: Uuid = row.get("student_id");
    let entry_date: NaiveDate = row.get("entry_date");
    let status: String = row.get("status");
    let student_name: String = row.get("student_name");

    if status != "published" {
        return Err(error_with_req(
            &req_id.0,
            AppError::conflict("ENTRY_NOT_PUBLISHED", "聯絡簿尚未發布，無法簽名"),
        ));
    }

    let can_sign = is_guardian_for_student(&state.pool, user.id, student_id, true)
        .await
        .map_err(|e| error_with_req(&req_id.0, e.into()))?;
    if !can_sign {
        return Err(error_with_req(
            &req_id.0,
            AppError::forbidden("FORBIDDEN_SIGN", "您沒有此幼生的聯絡簿簽名權限"),
        ));
    }

    let ack_at: DateTime<Utc> = sqlx::query_scalar(
        "UPDATE contact_book_entries \
         SET ack_by_user_id = $1, ack_note = $2, ack_at = NOW() \
         WHERE id = $3 \
         RETURNING ack_at",
    )
    .bind(user.id)
    .bind(ack_note.as_deref())
    .bind(entry_id)
    .fetch_one(&state.pool)
    .await
    .map_err(|e| error_with_req(&req_id.0, e.into()))?;

    let teacher_ids = list_student_teacher_user_ids(&state.pool, student_id)
        .await
        .unwrap_or_default();
    for tid in teacher_ids {
        if let Ok(notif) = create_in_app_notification(
            &state.pool,
            NewNotification {
                user_id: tid,
                kind: "contact_entry_ack",
                title: format!("{student_name} 家長已簽名確認"),
                body: ack_note
                    .clone()
                    .filter(|s| !s.is_empty())
                    .unwrap_or_else(|| format!("{entry_date} 聯絡簿已確認")),
                payload_json: json!({
                    "student_id": student_id,
                    "entry_id": entry_id,
                    "entry_date": entry_date,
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
                state.ws_hub.send_to_user(tid, &payload);
            }
        }
    }

    record_audit(
        &state.pool,
        Some(user.id),
        user.role.as_str(),
        "CONTACT_ENTRY_ACK",
        "contact_book_entries",
        Some(entry_id),
        Some(json!({ "student_id": student_id, "entry_date": entry_date })),
        Some(&headers),
    )
    .await;

    Ok(ok(
        &req_id,
        json!({
            "id": entry_id,
            "ack_by_user_id": user.id,
            "ack_note": ack_note,
            "ack_at": ack_at,
        }),
    ))
}

/// `GET /api/v1/contact-book/threads/{student_id}/messages?since_seq_id=&limit=`
pub async fn get_thread_messages(
    State(state): State<Arc<AppState>>,
    Extension(req_id): Extension<RequestId>,
    headers: HeaderMap,
    user: AuthUser,
    Path(student_id): Path<Uuid>,
    Query(query): Query<ThreadMessagesQuery>,
) -> ApiResult<impl IntoResponse> {
    let allowed = can_read_student(&state.pool, user.id, user.role, student_id)
        .await
        .map_err(|e| error_with_req(&req_id.0, e.into()))?;
    if !allowed {
        return Err(error_with_req(
            &req_id.0,
            AppError::forbidden("FORBIDDEN_THREAD", "您沒有權限存取此幼生聯絡簿對話"),
        ));
    }

    if user.role == UserRole::Admin {
        record_audit(
            &state.pool,
            Some(user.id),
            user.role.as_str(),
            "CONTACT_AUDIT_VIEW_MESSAGES",
            "contact_threads",
            Some(student_id),
            Some(json!({ "since_seq_id": query.since_seq_id })),
            Some(&headers),
        )
        .await;
    }

    let thread_id = ensure_thread(&state.pool, student_id)
        .await
        .map_err(|e| error_with_req(&req_id.0, e.into()))?;
    let last_seq_id: i64 =
        sqlx::query_scalar("SELECT last_seq_id FROM contact_threads WHERE id = $1")
            .bind(thread_id)
            .fetch_one(&state.pool)
            .await
            .map_err(|e| error_with_req(&req_id.0, e.into()))?;

    let limit = query.limit.unwrap_or(50).clamp(1, 100);
    let rows = if let Some(since_seq) = query.since_seq_id {
        sqlx::query(
            "SELECT m.id, m.thread_id, m.seq_id, m.client_msg_id, m.sender_id, \
                    u.full_name AS sender_name, m.sender_role::text AS sender_role, \
                    m.body, m.created_at, \
                    a.id AS att_id, a.original_name AS att_name, a.mime_type AS att_mime \
             FROM contact_messages m \
             JOIN users u ON u.id = m.sender_id \
             LEFT JOIN media_assets a ON a.id = m.attachment_asset_id \
             WHERE m.thread_id = $1 AND m.seq_id > $2 \
             ORDER BY m.seq_id ASC \
             LIMIT $3",
        )
        .bind(thread_id)
        .bind(since_seq.max(0))
        .bind(limit)
        .fetch_all(&state.pool)
        .await
    } else {
        sqlx::query(
            "SELECT * FROM ( \
                SELECT m.id, m.thread_id, m.seq_id, m.client_msg_id, m.sender_id, \
                       u.full_name AS sender_name, m.sender_role::text AS sender_role, \
                       m.body, m.created_at, \
                       a.id AS att_id, a.original_name AS att_name, a.mime_type AS att_mime \
                FROM contact_messages m \
                JOIN users u ON u.id = m.sender_id \
                LEFT JOIN media_assets a ON a.id = m.attachment_asset_id \
                WHERE m.thread_id = $1 \
                ORDER BY m.seq_id DESC \
                LIMIT $2 \
             ) sub ORDER BY sub.seq_id ASC",
        )
        .bind(thread_id)
        .bind(limit)
        .fetch_all(&state.pool)
        .await
    }
    .map_err(|e| error_with_req(&req_id.0, e.into()))?;

    let messages: Vec<_> = rows
        .into_iter()
        .map(|r| {
            let att_id: Option<Uuid> = r.get("att_id");
            let attachment = att_id.map(|id| {
                json!({
                    "asset_id": id,
                    "original_name": r.get::<String, _>("att_name"),
                    "mime_type": r.get::<String, _>("att_mime"),
                })
            });
            let mid: Uuid = r.get("id");
            json!({
                "id": mid,
                "message_id": mid,
                "thread_id": r.get::<Uuid, _>("thread_id"),
                "student_id": student_id,
                "seq_id": r.get::<i64, _>("seq_id"),
                "client_msg_id": r.get::<String, _>("client_msg_id"),
                "sender_id": r.get::<Uuid, _>("sender_id"),
                "sender_name": r.get::<String, _>("sender_name"),
                "sender_role": r.get::<String, _>("sender_role"),
                "body": r.get::<String, _>("body"),
                "attachment": attachment,
                "created_at": r.get::<DateTime<Utc>, _>("created_at"),
            })
        })
        .collect();

    Ok(ok(
        &req_id,
        json!({
            "thread_id": thread_id,
            "student_id": student_id,
            "last_seq_id": last_seq_id,
            "messages": messages,
        }),
    ))
}

/// `POST /api/v1/contact-book/threads/{student_id}/messages` (REST fallback)
pub async fn post_thread_message(
    State(state): State<Arc<AppState>>,
    Extension(req_id): Extension<RequestId>,
    user: AuthUser,
    Path(student_id): Path<Uuid>,
    Json(body): Json<SendMessageRequest>,
) -> ApiResult<impl IntoResponse> {
    if user.role == UserRole::Admin {
        return Err(error_with_req(
            &req_id.0,
            AppError::forbidden("READ_ONLY_ROLE", "管理員唯讀監控不可代發對話訊息"),
        ));
    }
    let allowed = can_read_student(&state.pool, user.id, user.role, student_id)
        .await
        .map_err(|e| error_with_req(&req_id.0, e.into()))?;
    if !allowed {
        return Err(error_with_req(
            &req_id.0,
            AppError::forbidden("FORBIDDEN_THREAD", "您沒有權限存取此幼生聯絡簿對話"),
        ));
    }

    match send_contact_message(
        &state.pool,
        &state.ws_hub,
        student_id,
        user.id,
        &user.full_name,
        user.role,
        &body.client_msg_id,
        body.body.as_deref(),
        body.attachment_asset_id,
        None,
    )
    .await
    {
        Ok(msg) => Ok(created(&req_id, msg)),
        Err(SendMessageError::ReadOnlyRole) => Err(error_with_req(
            &req_id.0,
            AppError::forbidden("READ_ONLY_ROLE", "管理員唯讀監控不可代發對話訊息"),
        )),
        Err(SendMessageError::InvalidPayload(m)) => Err(error_with_req(
            &req_id.0,
            AppError::bad_request("INVALID_PAYLOAD", m),
        )),
        Err(SendMessageError::InvalidAttachment(m)) => Err(error_with_req(
            &req_id.0,
            AppError::bad_request("INVALID_ATTACHMENT", m),
        )),
        Err(SendMessageError::Db(err)) => Err(error_with_req(&req_id.0, err.into())),
    }
}

/// `POST /api/v1/contact-book/threads/{student_id}/read`
pub async fn mark_read(
    State(state): State<Arc<AppState>>,
    Extension(req_id): Extension<RequestId>,
    user: AuthUser,
    Path(student_id): Path<Uuid>,
    Json(body): Json<MarkReadRequest>,
) -> ApiResult<impl IntoResponse> {
    if user.role == UserRole::Admin {
        return Err(error_with_req(
            &req_id.0,
            AppError::forbidden("READ_ONLY_ROLE", "管理員唯讀監控不可標記已讀"),
        ));
    }
    let allowed = can_read_student(&state.pool, user.id, user.role, student_id)
        .await
        .map_err(|e| error_with_req(&req_id.0, e.into()))?;
    if !allowed {
        return Err(error_with_req(
            &req_id.0,
            AppError::forbidden("FORBIDDEN_THREAD", "您沒有權限存取此幼生聯絡簿對話"),
        ));
    }

    let (thread_id, up_to_seq_id, read_at) = mark_thread_read(
        &state.pool,
        &state.ws_hub,
        student_id,
        user.id,
        &user.full_name,
        body.up_to_seq_id,
    )
    .await
    .map_err(|e| error_with_req(&req_id.0, e.into()))?;

    Ok((
        StatusCode::OK,
        ok(
            &req_id,
            json!({
                "thread_id": thread_id,
                "student_id": student_id,
                "up_to_seq_id": up_to_seq_id,
                "read_at": read_at,
            }),
        ),
    ))
}
