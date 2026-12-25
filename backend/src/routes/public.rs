use axum::extract::{Path, Query, State};
use axum::response::IntoResponse;
use axum::Extension;
use chrono::{DateTime, NaiveDate, NaiveTime, TimeZone, Utc};
use serde::Deserialize;
use serde_json::json;
use sqlx::{QueryBuilder, Row};
use std::sync::Arc;
use uuid::Uuid;

use crate::error::{error_with_req, ApiResult, AppError};
use crate::response::{ok, paged, sanitize_pagination, RequestId};
use crate::AppState;

#[derive(Debug, Deserialize)]
pub struct TeacherFilter {
    pub classroom_id: Option<Uuid>,
}

#[derive(Debug, Deserialize)]
pub struct FacilityFilter {
    pub zone: Option<String>,
}

#[derive(Debug, Deserialize)]
pub struct AnnouncementQuery {
    pub page: Option<i64>,
    pub page_size: Option<i64>,
    pub category: Option<String>,
    pub q: Option<String>,
    pub pinned: Option<bool>,
    pub sort: Option<String>,
}

#[derive(Debug, Deserialize)]
pub struct CalendarQuery {
    pub from: NaiveDate,
    pub to: NaiveDate,
    pub category: Option<String>,
}

fn public_asset_url(storage_key: Option<String>) -> Option<String> {
    storage_key.map(|k| format!("/api/v1/media/public/{k}"))
}

/// `GET /api/v1/public/philosophy`
pub async fn get_philosophy(
    State(state): State<Arc<AppState>>,
    Extension(req_id): Extension<RequestId>,
) -> ApiResult<impl IntoResponse> {
    let rows = sqlx::query(
        "SELECT p.id, p.slug, p.section_type, p.title, p.subtitle, p.body_md, p.meta_json, \
                p.cover_asset_id, m.storage_key AS cover_key, p.sort_order, p.updated_at \
         FROM philosophy_sections p \
         LEFT JOIN media_assets m ON m.id = p.cover_asset_id AND m.visibility = 'public' \
         WHERE p.status = 'published' \
         ORDER BY p.sort_order ASC, p.created_at ASC",
    )
    .fetch_all(&state.pool)
    .await
    .map_err(|e| error_with_req(&req_id.0, e.into()))?;

    let items: Vec<_> = rows
        .into_iter()
        .map(|r| {
            let cover_key: Option<String> = r.get("cover_key");
            json!({
                "id": r.get::<Uuid, _>("id"),
                "slug": r.get::<String, _>("slug"),
                "section_type": r.get::<String, _>("section_type"),
                "title": r.get::<String, _>("title"),
                "subtitle": r.get::<Option<String>, _>("subtitle"),
                "body_md": r.get::<Option<String>, _>("body_md"),
                "meta_json": r.get::<serde_json::Value, _>("meta_json"),
                "cover_asset_id": r.get::<Option<Uuid>, _>("cover_asset_id"),
                "cover_url": public_asset_url(cover_key),
                "sort_order": r.get::<i32, _>("sort_order"),
                "updated_at": r.get::<DateTime<Utc>, _>("updated_at"),
            })
        })
        .collect();

    Ok(ok(&req_id, items))
}

/// `GET /api/v1/public/classrooms`
pub async fn get_classrooms(
    State(state): State<Arc<AppState>>,
    Extension(req_id): Extension<RequestId>,
) -> ApiResult<impl IntoResponse> {
    let rows = sqlx::query(
        "SELECT id, code, name, age_group, capacity, school_year, sort_order \
         FROM classrooms \
         WHERE is_active = TRUE \
         ORDER BY sort_order ASC, name ASC",
    )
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
            })
        })
        .collect();

    Ok(ok(&req_id, items))
}

/// `GET /api/v1/public/teachers`
pub async fn get_teachers(
    State(state): State<Arc<AppState>>,
    Extension(req_id): Extension<RequestId>,
    Query(filter): Query<TeacherFilter>,
) -> ApiResult<impl IntoResponse> {
    let mut qb = QueryBuilder::new(
        "SELECT t.id, t.display_name, t.title, t.credentials, t.bio, t.specialties, \
                t.years_experience, t.photo_asset_id, m.storage_key AS photo_key, t.sort_order, \
                COALESCE(json_agg(DISTINCT jsonb_build_object(\
                    'id', c.id, 'code', c.code, 'name', c.name, 'is_lead', ct.is_lead\
                )) FILTER (WHERE c.id IS NOT NULL), '[]'::json) AS classrooms \
         FROM teachers t \
         LEFT JOIN media_assets m ON m.id = t.photo_asset_id AND m.visibility = 'public' \
         LEFT JOIN classroom_teachers ct ON ct.teacher_id = t.id \
         LEFT JOIN classrooms c ON c.id = ct.classroom_id AND c.is_active = TRUE \
         WHERE t.status = 'published' ",
    );
    if let Some(cid) = filter.classroom_id {
        qb.push(
            " AND EXISTS (SELECT 1 FROM classroom_teachers f WHERE f.teacher_id = t.id AND f.classroom_id = ",
        );
        qb.push_bind(cid);
        qb.push(") ");
    }
    qb.push(" GROUP BY t.id, m.storage_key ORDER BY t.sort_order ASC, t.display_name ASC");

    let rows = qb
        .build()
        .fetch_all(&state.pool)
        .await
        .map_err(|e| error_with_req(&req_id.0, e.into()))?;

    let items: Vec<_> = rows
        .into_iter()
        .map(|r| {
            let photo_key: Option<String> = r.get("photo_key");
            json!({
                "id": r.get::<Uuid, _>("id"),
                "display_name": r.get::<String, _>("display_name"),
                "title": r.get::<String, _>("title"),
                "credentials": r.get::<Option<String>, _>("credentials"),
                "bio": r.get::<Option<String>, _>("bio"),
                "specialties": r.get::<Vec<String>, _>("specialties"),
                "years_experience": r.get::<i16, _>("years_experience"),
                "photo_asset_id": r.get::<Option<Uuid>, _>("photo_asset_id"),
                "photo_url": public_asset_url(photo_key),
                "sort_order": r.get::<i32, _>("sort_order"),
                "classrooms": r.get::<serde_json::Value, _>("classrooms"),
            })
        })
        .collect();

    Ok(ok(&req_id, items))
}

/// `GET /api/v1/public/teachers/{id}`
pub async fn get_teacher_detail(
    State(state): State<Arc<AppState>>,
    Extension(req_id): Extension<RequestId>,
    Path(id): Path<Uuid>,
) -> ApiResult<impl IntoResponse> {
    let row = sqlx::query(
        "SELECT t.id, t.display_name, t.title, t.credentials, t.bio, t.specialties, \
                t.years_experience, t.photo_asset_id, m.storage_key AS photo_key, t.sort_order, \
                COALESCE(json_agg(DISTINCT jsonb_build_object(\
                    'id', c.id, 'code', c.code, 'name', c.name, 'is_lead', ct.is_lead\
                )) FILTER (WHERE c.id IS NOT NULL), '[]'::json) AS classrooms \
         FROM teachers t \
         LEFT JOIN media_assets m ON m.id = t.photo_asset_id AND m.visibility = 'public' \
         LEFT JOIN classroom_teachers ct ON ct.teacher_id = t.id \
         LEFT JOIN classrooms c ON c.id = ct.classroom_id AND c.is_active = TRUE \
         WHERE t.id = $1 AND t.status = 'published' \
         GROUP BY t.id, m.storage_key",
    )
    .bind(id)
    .fetch_optional(&state.pool)
    .await
    .map_err(|e| error_with_req(&req_id.0, e.into()))?
    .ok_or_else(|| error_with_req(&req_id.0, AppError::not_found("NOT_FOUND", "查無此師資資料")))?;

    let photo_key: Option<String> = row.get("photo_key");
    Ok(ok(
        &req_id,
        json!({
            "id": row.get::<Uuid, _>("id"),
            "display_name": row.get::<String, _>("display_name"),
            "title": row.get::<String, _>("title"),
            "credentials": row.get::<Option<String>, _>("credentials"),
            "bio": row.get::<Option<String>, _>("bio"),
            "specialties": row.get::<Vec<String>, _>("specialties"),
            "years_experience": row.get::<i16, _>("years_experience"),
            "photo_asset_id": row.get::<Option<Uuid>, _>("photo_asset_id"),
            "photo_url": public_asset_url(photo_key),
            "sort_order": row.get::<i32, _>("sort_order"),
            "classrooms": row.get::<serde_json::Value, _>("classrooms"),
        }),
    ))
}

/// `GET /api/v1/public/facilities`
pub async fn get_facilities(
    State(state): State<Arc<AppState>>,
    Extension(req_id): Extension<RequestId>,
    Query(filter): Query<FacilityFilter>,
) -> ApiResult<impl IntoResponse> {
    let mut qb = QueryBuilder::new(
        "SELECT f.id, f.zone::text AS zone, f.name, f.area_label, f.description, \
                f.safety_badges, f.cover_asset_id, m.storage_key AS cover_key, f.sort_order \
         FROM facilities f \
         LEFT JOIN media_assets m ON m.id = f.cover_asset_id AND m.visibility = 'public' \
         WHERE f.status = 'published' ",
    );
    if let Some(zone) = filter.zone.as_deref().filter(|s| !s.is_empty()) {
        if !matches!(
            zone,
            "classroom" | "outdoor" | "library" | "montessori" | "garden" | "safety"
        ) {
            return Err(error_with_req(
                &req_id.0,
                AppError::bad_request("INVALID_ZONE", "無效的環境分區"),
            ));
        }
        qb.push(" AND f.zone = ");
        qb.push_bind(zone);
        qb.push("::facility_zone ");
    }
    qb.push(" ORDER BY f.sort_order ASC, f.name ASC");

    let rows = qb
        .build()
        .fetch_all(&state.pool)
        .await
        .map_err(|e| error_with_req(&req_id.0, e.into()))?;

    let items: Vec<_> = rows
        .into_iter()
        .map(|r| {
            let cover_key: Option<String> = r.get("cover_key");
            json!({
                "id": r.get::<Uuid, _>("id"),
                "zone": r.get::<String, _>("zone"),
                "name": r.get::<String, _>("name"),
                "area_label": r.get::<Option<String>, _>("area_label"),
                "description": r.get::<String, _>("description"),
                "safety_badges": r.get::<serde_json::Value, _>("safety_badges"),
                "cover_asset_id": r.get::<Option<Uuid>, _>("cover_asset_id"),
                "cover_url": public_asset_url(cover_key),
                "sort_order": r.get::<i32, _>("sort_order"),
            })
        })
        .collect();

    Ok(ok(&req_id, items))
}

/// `GET /api/v1/announcements`
pub async fn list_announcements(
    State(state): State<Arc<AppState>>,
    Extension(req_id): Extension<RequestId>,
    Query(query): Query<AnnouncementQuery>,
) -> ApiResult<impl IntoResponse> {
    let (page, page_size, offset) = sanitize_pagination(query.page, query.page_size);

    let mut count_qb = QueryBuilder::new(
        "SELECT COUNT(*) FROM announcements a \
         WHERE a.status = 'published' \
           AND (a.publish_at IS NULL OR a.publish_at <= NOW()) \
           AND (a.unpublish_at IS NULL OR a.unpublish_at > NOW()) ",
    );
    let mut data_qb = QueryBuilder::new(
        "SELECT a.id, a.category::text AS category, a.title, a.summary, a.is_pinned, \
                a.publish_at, a.view_count, a.cover_asset_id, m.storage_key AS cover_key, \
                a.created_at, a.updated_at \
         FROM announcements a \
         LEFT JOIN media_assets m ON m.id = a.cover_asset_id AND m.visibility = 'public' \
         WHERE a.status = 'published' \
           AND (a.publish_at IS NULL OR a.publish_at <= NOW()) \
           AND (a.unpublish_at IS NULL OR a.unpublish_at > NOW()) ",
    );

    if let Some(cat) = query.category.as_deref().filter(|s| !s.is_empty()) {
        if !matches!(cat, "general" | "event" | "curriculum" | "health" | "admission") {
            return Err(error_with_req(
                &req_id.0,
                AppError::bad_request("INVALID_CATEGORY", "無效的公告分類"),
            ));
        }
        count_qb.push(" AND a.category = ").push_bind(cat).push("::ann_category ");
        data_qb.push(" AND a.category = ").push_bind(cat).push("::ann_category ");
    }
    if let Some(pinned) = query.pinned {
        count_qb.push(" AND a.is_pinned = ").push_bind(pinned);
        data_qb.push(" AND a.is_pinned = ").push_bind(pinned);
    }
    if let Some(q) = query.q.as_deref().map(str::trim).filter(|s| !s.is_empty()) {
        let pattern = format!("%{q}%");
        count_qb
            .push(" AND (a.title ILIKE ")
            .push_bind(pattern.clone())
            .push(" OR a.summary ILIKE ")
            .push_bind(pattern.clone())
            .push(" OR a.body_md ILIKE ")
            .push_bind(pattern.clone())
            .push(") ");
        data_qb
            .push(" AND (a.title ILIKE ")
            .push_bind(pattern.clone())
            .push(" OR a.summary ILIKE ")
            .push_bind(pattern.clone())
            .push(" OR a.body_md ILIKE ")
            .push_bind(pattern)
            .push(") ");
    }

    let order_clause = match query.sort.as_deref().unwrap_or("-is_pinned,-publish_at") {
        "-publish_at" => " ORDER BY COALESCE(a.publish_at, a.created_at) DESC ",
        "publish_at" => " ORDER BY COALESCE(a.publish_at, a.created_at) ASC ",
        "-view_count" => " ORDER BY a.view_count DESC, COALESCE(a.publish_at, a.created_at) DESC ",
        _ => " ORDER BY a.is_pinned DESC, COALESCE(a.publish_at, a.created_at) DESC ",
    };

    let total: i64 = count_qb
        .build_query_scalar()
        .fetch_one(&state.pool)
        .await
        .map_err(|e| error_with_req(&req_id.0, e.into()))?;

    data_qb.push(order_clause);
    data_qb.push(" LIMIT ").push_bind(page_size).push(" OFFSET ").push_bind(offset);

    let rows = data_qb
        .build()
        .fetch_all(&state.pool)
        .await
        .map_err(|e| error_with_req(&req_id.0, e.into()))?;

    let items: Vec<_> = rows
        .into_iter()
        .map(|r| {
            let cover_key: Option<String> = r.get("cover_key");
            json!({
                "id": r.get::<Uuid, _>("id"),
                "category": r.get::<String, _>("category"),
                "title": r.get::<String, _>("title"),
                "summary": r.get::<String, _>("summary"),
                "is_pinned": r.get::<bool, _>("is_pinned"),
                "publish_at": r.get::<Option<DateTime<Utc>>, _>("publish_at"),
                "view_count": r.get::<i32, _>("view_count"),
                "cover_asset_id": r.get::<Option<Uuid>, _>("cover_asset_id"),
                "cover_url": public_asset_url(cover_key),
                "created_at": r.get::<DateTime<Utc>, _>("created_at"),
                "updated_at": r.get::<DateTime<Utc>, _>("updated_at"),
            })
        })
        .collect();

    Ok(paged(&req_id, items, page, page_size, total))
}

/// `GET /api/v1/announcements/{id}`
pub async fn get_announcement_detail(
    State(state): State<Arc<AppState>>,
    Extension(req_id): Extension<RequestId>,
    Path(id): Path<Uuid>,
) -> ApiResult<impl IntoResponse> {
    let row = sqlx::query(
        "UPDATE announcements SET view_count = view_count + 1 \
         WHERE id = $1 AND status = 'published' \
           AND (publish_at IS NULL OR publish_at <= NOW()) \
           AND (unpublish_at IS NULL OR unpublish_at > NOW()) \
         RETURNING id, category::text AS category, title, summary, body_md, is_pinned, status::text AS status, \
                   publish_at, unpublish_at, view_count, cover_asset_id, created_at, updated_at",
    )
    .bind(id)
    .fetch_optional(&state.pool)
    .await
    .map_err(|e| error_with_req(&req_id.0, e.into()))?
    .ok_or_else(|| error_with_req(&req_id.0, AppError::not_found("NOT_FOUND", "查無此公告")))?;

    let cover_asset_id: Option<Uuid> = row.get("cover_asset_id");
    let cover_url = if let Some(cid) = cover_asset_id {
        let key: Option<String> = sqlx::query_scalar(
            "SELECT storage_key FROM media_assets WHERE id = $1 AND visibility = 'public'",
        )
        .bind(cid)
        .fetch_optional(&state.pool)
        .await
        .ok()
        .flatten();
        public_asset_url(key)
    } else {
        None
    };

    let att_rows = sqlx::query(
        "SELECT aa.media_asset_id, aa.display_name, m.mime_type, m.size_bytes, m.storage_key \
         FROM announcement_attachments aa \
         JOIN media_assets m ON m.id = aa.media_asset_id \
         WHERE aa.announcement_id = $1 AND m.visibility = 'public' \
         ORDER BY aa.sort_order ASC",
    )
    .bind(id)
    .fetch_all(&state.pool)
    .await
    .map_err(|e| error_with_req(&req_id.0, e.into()))?;

    let attachments: Vec<_> = att_rows
        .into_iter()
        .map(|a| {
            let key: String = a.get("storage_key");
            json!({
                "media_asset_id": a.get::<Uuid, _>("media_asset_id"),
                "display_name": a.get::<String, _>("display_name"),
                "mime_type": a.get::<String, _>("mime_type"),
                "size_bytes": a.get::<i64, _>("size_bytes"),
                "url": format!("/api/v1/media/public/{key}"),
            })
        })
        .collect();

    let ev_rows = sqlx::query(
        "SELECT id, category::text AS category, title, location, starts_at, ends_at, \
                is_all_day, linked_tour_slot_id \
         FROM calendar_events \
         WHERE linked_announcement_id = $1 AND status = 'published' \
         ORDER BY starts_at ASC",
    )
    .bind(id)
    .fetch_all(&state.pool)
    .await
    .map_err(|e| error_with_req(&req_id.0, e.into()))?;

    let linked_events: Vec<_> = ev_rows
        .into_iter()
        .map(|e| {
            json!({
                "id": e.get::<Uuid, _>("id"),
                "category": e.get::<String, _>("category"),
                "title": e.get::<String, _>("title"),
                "location": e.get::<Option<String>, _>("location"),
                "starts_at": e.get::<DateTime<Utc>, _>("starts_at"),
                "ends_at": e.get::<DateTime<Utc>, _>("ends_at"),
                "is_all_day": e.get::<bool, _>("is_all_day"),
                "linked_tour_slot_id": e.get::<Option<Uuid>, _>("linked_tour_slot_id"),
            })
        })
        .collect();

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
            "view_count": row.get::<i32, _>("view_count"),
            "cover_asset_id": cover_asset_id,
            "cover_url": cover_url,
            "attachments": attachments,
            "linked_events": linked_events,
            "created_at": row.get::<DateTime<Utc>, _>("created_at"),
            "updated_at": row.get::<DateTime<Utc>, _>("updated_at"),
        }),
    ))
}

/// `GET /api/v1/calendar/events`
pub async fn list_calendar_events(
    State(state): State<Arc<AppState>>,
    Extension(req_id): Extension<RequestId>,
    Query(query): Query<CalendarQuery>,
) -> ApiResult<impl IntoResponse> {
    if query.to < query.from {
        return Err(error_with_req(
            &req_id.0,
            AppError::bad_request("INVALID_DATE_RANGE", "結束日期不可早於開始日期"),
        ));
    }
    let from_dt = Utc.from_utc_datetime(&query.from.and_hms_opt(0, 0, 0).unwrap());
    let to_dt = Utc.from_utc_datetime(&query.to.and_hms_opt(23, 59, 59).unwrap());

    let mut qb = QueryBuilder::new(
        "SELECT e.id, e.category::text AS category, e.title, e.location, e.starts_at, e.ends_at, \
                e.is_all_day, e.description, e.linked_announcement_id, e.linked_tour_slot_id, \
                a.title AS linked_announcement_title, \
                ts.slot_date, ts.start_time, ts.end_time, ts.capacity, ts.booked_count, ts.is_open \
         FROM calendar_events e \
         LEFT JOIN announcements a ON a.id = e.linked_announcement_id AND a.status = 'published' \
         LEFT JOIN tour_slots ts ON ts.id = e.linked_tour_slot_id \
         WHERE e.status = 'published' \
           AND e.ends_at >= ",
    );
    qb.push_bind(from_dt)
        .push(" AND e.starts_at <= ")
        .push_bind(to_dt);

    if let Some(cat) = query.category.as_deref().filter(|s| !s.is_empty()) {
        if !matches!(cat, "school_event" | "festival" | "holiday" | "workshop" | "tour") {
            return Err(error_with_req(
                &req_id.0,
                AppError::bad_request("INVALID_CATEGORY", "無效的活動類別"),
            ));
        }
        qb.push(" AND e.category = ").push_bind(cat).push("::event_category ");
    }
    qb.push(" ORDER BY e.starts_at ASC");

    let rows = qb
        .build()
        .fetch_all(&state.pool)
        .await
        .map_err(|e| error_with_req(&req_id.0, e.into()))?;

    let items: Vec<_> = rows
        .into_iter()
        .map(|r| {
            let slot_id: Option<Uuid> = r.get("linked_tour_slot_id");
            let linked_tour_slot = slot_id.and_then(|sid| {
                let cap: Option<i16> = r.get("capacity");
                let booked: Option<i16> = r.get("booked_count");
                let cap = cap?;
                let booked = booked.unwrap_or(0);
                Some(json!({
                    "id": sid,
                    "slot_date": r.get::<Option<NaiveDate>, _>("slot_date"),
                    "start_time": r.get::<Option<NaiveTime>, _>("start_time").map(|t| t.format("%H:%M").to_string()),
                    "end_time": r.get::<Option<NaiveTime>, _>("end_time").map(|t| t.format("%H:%M").to_string()),
                    "capacity": cap,
                    "booked_count": booked,
                    "remaining": (cap - booked).max(0),
                    "is_open": r.get::<Option<bool>, _>("is_open").unwrap_or(false),
                }))
            });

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
                "linked_announcement_title": r.get::<Option<String>, _>("linked_announcement_title"),
                "linked_tour_slot_id": slot_id,
                "linked_tour_slot": linked_tour_slot,
            })
        })
        .collect();

    Ok(ok(&req_id, items))
}

/// `GET /api/v1/calendar/events/{id}`
pub async fn get_calendar_event_detail(
    State(state): State<Arc<AppState>>,
    Extension(req_id): Extension<RequestId>,
    Path(id): Path<Uuid>,
) -> ApiResult<impl IntoResponse> {
    let r = sqlx::query(
        "SELECT e.id, e.category::text AS category, e.title, e.location, e.starts_at, e.ends_at, \
                e.is_all_day, e.description, e.linked_announcement_id, e.linked_tour_slot_id, \
                a.title AS linked_announcement_title, a.summary AS linked_announcement_summary, \
                ts.slot_date, ts.start_time, ts.end_time, ts.capacity, ts.booked_count, \
                ts.is_open, ts.location AS slot_location \
         FROM calendar_events e \
         LEFT JOIN announcements a ON a.id = e.linked_announcement_id AND a.status = 'published' \
         LEFT JOIN tour_slots ts ON ts.id = e.linked_tour_slot_id \
         WHERE e.id = $1 AND e.status = 'published'",
    )
    .bind(id)
    .fetch_optional(&state.pool)
    .await
    .map_err(|e| error_with_req(&req_id.0, e.into()))?
    .ok_or_else(|| error_with_req(&req_id.0, AppError::not_found("NOT_FOUND", "查無此行事曆活動")))?;

    let ann_id: Option<Uuid> = r.get("linked_announcement_id");
    let linked_announcement = ann_id.and_then(|aid| {
        let title: Option<String> = r.get("linked_announcement_title");
        title.map(|t| {
            json!({
                "id": aid,
                "title": t,
                "summary": r.get::<Option<String>, _>("linked_announcement_summary"),
            })
        })
    });

    let slot_id: Option<Uuid> = r.get("linked_tour_slot_id");
    let linked_tour_slot = slot_id.and_then(|sid| {
        let cap: Option<i16> = r.get("capacity");
        let booked: Option<i16> = r.get("booked_count");
        let cap = cap?;
        let booked = booked.unwrap_or(0);
        Some(json!({
            "id": sid,
            "slot_date": r.get::<Option<NaiveDate>, _>("slot_date"),
            "start_time": r.get::<Option<NaiveTime>, _>("start_time").map(|t| t.format("%H:%M").to_string()),
            "end_time": r.get::<Option<NaiveTime>, _>("end_time").map(|t| t.format("%H:%M").to_string()),
            "capacity": cap,
            "booked_count": booked,
            "remaining": (cap - booked).max(0),
            "is_open": r.get::<Option<bool>, _>("is_open").unwrap_or(false),
            "location": r.get::<Option<String>, _>("slot_location"),
        }))
    });

    Ok(ok(
        &req_id,
        json!({
            "id": r.get::<Uuid, _>("id"),
            "category": r.get::<String, _>("category"),
            "title": r.get::<String, _>("title"),
            "location": r.get::<Option<String>, _>("location"),
            "starts_at": r.get::<DateTime<Utc>, _>("starts_at"),
            "ends_at": r.get::<DateTime<Utc>, _>("ends_at"),
            "is_all_day": r.get::<bool, _>("is_all_day"),
            "description": r.get::<Option<String>, _>("description"),
            "linked_announcement_id": ann_id,
            "linked_announcement": linked_announcement,
            "linked_tour_slot_id": slot_id,
            "linked_tour_slot": linked_tour_slot,
        }),
    ))
}
