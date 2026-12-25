use axum::extract::{Query, State};
use axum::http::{HeaderMap, StatusCode};
use axum::response::IntoResponse;
use axum::{Extension, Json};
use chrono::{DateTime, NaiveDate, NaiveTime, Utc};
use serde::Deserialize;
use serde_json::json;
use sqlx::{QueryBuilder, Row};
use std::sync::Arc;
use std::time::Duration;
use uuid::Uuid;

use crate::audit::{extract_client_ip, record_audit};
use crate::error::{error_with_req, ApiResult, AppError};
use crate::notifications::{create_in_app_notification, NewNotification};
use crate::response::{created, ok, RequestId};
use crate::services::tours::{
    new_booking_code, new_booking_id, status_occupies_seat, validate_booking_policy,
    verify_phone_last4, SlotBookingCheckError,
};
use crate::ws::protocol::{NotificationNewData, WsEnvelope};
use crate::AppState;

#[derive(Debug, Deserialize)]
pub struct TourSlotQuery {
    pub from: Option<NaiveDate>,
    pub to: Option<NaiveDate>,
}

#[derive(Debug, Deserialize)]
pub struct CreateTourBookingRequest {
    pub slot_id: Uuid,
    pub parent_name: String,
    pub phone: String,
    pub email: String,
    pub child_name: String,
    pub child_birth_date: NaiveDate,
    pub attendee_adults: i16,
    pub attendee_kids: i16,
    pub expected_enrollment: Option<String>,
    pub note: Option<String>,
}

#[derive(Debug, Deserialize)]
pub struct LookupTourBookingQuery {
    pub code: String,
    pub phone_last4: String,
}

#[derive(Debug, Deserialize)]
pub struct CancelTourBookingRequest {
    pub booking_code: String,
    pub phone_last4: String,
}

/// `GET /api/v1/tour-slots`
pub async fn list_tour_slots(
    State(state): State<Arc<AppState>>,
    Extension(req_id): Extension<RequestId>,
    Query(query): Query<TourSlotQuery>,
) -> ApiResult<impl IntoResponse> {
    let mut qb = QueryBuilder::new(
        "SELECT id, slot_date, start_time, end_time, capacity, booked_count, \
                is_open, location, notes \
         FROM tour_slots \
         WHERE is_open = TRUE ",
    );
    if let Some(from) = query.from {
        qb.push(" AND slot_date >= ").push_bind(from);
    }
    if let Some(to) = query.to {
        qb.push(" AND slot_date <= ").push_bind(to);
    }
    qb.push(" ORDER BY slot_date ASC, start_time ASC");

    let rows = qb
        .build()
        .fetch_all(&state.pool)
        .await
        .map_err(|e| error_with_req(&req_id.0, e.into()))?;

    let items: Vec<_> = rows
        .into_iter()
        .map(|r| {
            let cap: i16 = r.get("capacity");
            let booked: i16 = r.get("booked_count");
            let remaining = (cap - booked).max(0);
            json!({
                "id": r.get::<Uuid, _>("id"),
                "slot_date": r.get::<NaiveDate, _>("slot_date"),
                "start_time": r.get::<NaiveTime, _>("start_time").format("%H:%M").to_string(),
                "end_time": r.get::<NaiveTime, _>("end_time").format("%H:%M").to_string(),
                "capacity": cap,
                "booked_count": booked,
                "remaining": remaining,
                "is_full": remaining == 0,
                "is_open": r.get::<bool, _>("is_open"),
                "location": r.get::<String, _>("location"),
                "notes": r.get::<Option<String>, _>("notes"),
            })
        })
        .collect();

    Ok(ok(&req_id, items))
}

/// `POST /api/v1/tour-bookings` — transaction + `FOR UPDATE` row lock prevents overbooking.
pub async fn create_tour_booking(
    State(state): State<Arc<AppState>>,
    Extension(req_id): Extension<RequestId>,
    headers: HeaderMap,
    Json(body): Json<CreateTourBookingRequest>,
) -> ApiResult<impl IntoResponse> {
    let ip = extract_client_ip(&headers).unwrap_or_else(|| "unknown".to_string());
    if !state
        .rate_limiter
        .check(&format!("tour_book:{ip}"), 10, Duration::from_secs(60))
    {
        return Err(error_with_req(
            &req_id.0,
            AppError::rate_limited("預約請求過於頻繁，請稍後再試"),
        ));
    }

    let parent_name = body.parent_name.trim();
    let phone = body.phone.trim();
    let email = body.email.trim().to_ascii_lowercase();
    let child_name = body.child_name.trim();
    if parent_name.is_empty()
        || child_name.is_empty()
        || !email.contains('@')
        || body.note.as_deref().map(|s| s.chars().count() > 1000).unwrap_or(false)
    {
        return Err(error_with_req(
            &req_id.0,
            AppError::bad_request("INVALID_INPUT", "請填寫正確的預約姓名、Email 與幼兒資料"),
        ));
    }

    let mut tx = state
        .pool
        .begin()
        .await
        .map_err(|e| error_with_req(&req_id.0, e.into()))?;

    let slot_row = sqlx::query(
        "SELECT id, slot_date, start_time, end_time, capacity, booked_count, is_open, location \
         FROM tour_slots WHERE id = $1 FOR UPDATE",
    )
    .bind(body.slot_id)
    .fetch_optional(&mut *tx)
    .await
    .map_err(|e| error_with_req(&req_id.0, e.into()))?
    .ok_or_else(|| {
        error_with_req(
            &req_id.0,
            AppError::not_found("SLOT_NOT_FOUND", "查無此參觀場次"),
        )
    })?;

    let slot_date: NaiveDate = slot_row.get("slot_date");
    let start_time: NaiveTime = slot_row.get("start_time");
    let end_time: NaiveTime = slot_row.get("end_time");
    let capacity: i16 = slot_row.get("capacity");
    let booked_count: i16 = slot_row.get("booked_count");
    let is_open: bool = slot_row.get("is_open");
    let location: String = slot_row.get("location");

    if let Err(err) = validate_booking_policy(
        is_open,
        capacity,
        booked_count,
        body.attendee_adults,
        body.attendee_kids,
        phone,
    ) {
        return Err(error_with_req(
            &req_id.0,
            match err {
                SlotBookingCheckError::Closed => {
                    AppError::conflict("SLOT_CLOSED", "此場次目前已關閉預約")
                }
                SlotBookingCheckError::Full => {
                    AppError::conflict("SLOT_FULL", "此參觀場次已額滿，請改選其他時段")
                }
                SlotBookingCheckError::InvalidAttendees => {
                    AppError::bad_request("INVALID_ATTENDEES", "同行大人與幼兒人數須介於 1 到 4 位")
                }
                SlotBookingCheckError::InvalidPhone => {
                    AppError::bad_request("INVALID_PHONE", "聯絡電話格式無效")
                }
            },
        ));
    }

    let booking_id = new_booking_id();
    let booking_code = new_booking_code(slot_date);

    let inserted = sqlx::query(
        "INSERT INTO tour_bookings \
         (id, booking_code, slot_id, parent_name, phone, email, child_name, child_birth_date, \
          attendee_adults, attendee_kids, expected_enrollment, note, status) \
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, 'pending') \
         RETURNING created_at",
    )
    .bind(booking_id)
    .bind(&booking_code)
    .bind(body.slot_id)
    .bind(parent_name)
    .bind(phone)
    .bind(&email)
    .bind(child_name)
    .bind(body.child_birth_date)
    .bind(body.attendee_adults)
    .bind(body.attendee_kids)
    .bind(body.expected_enrollment.as_deref().map(str::trim))
    .bind(body.note.as_deref().map(str::trim))
    .fetch_one(&mut *tx)
    .await
    .map_err(|e| error_with_req(&req_id.0, e.into()))?;

    let created_at: DateTime<Utc> = inserted.get("created_at");

    sqlx::query("UPDATE tour_slots SET booked_count = booked_count + 1 WHERE id = $1")
        .bind(body.slot_id)
        .execute(&mut *tx)
        .await
        .map_err(|e| error_with_req(&req_id.0, e.into()))?;

    tx.commit()
        .await
        .map_err(|e| error_with_req(&req_id.0, e.into()))?;

    // Notify admins in-app + WS, and dispatch mock confirmation email
    state.notifier.log_external_dispatch(
        "email",
        &email,
        "預約參觀申請已收到",
        &format!("booking_code={booking_code} slot_date={slot_date}"),
    );

    if let Ok(admin_ids) = sqlx::query_scalar::<_, Uuid>(
        "SELECT id FROM users WHERE role = 'admin' AND is_active = TRUE",
    )
    .fetch_all(&state.pool)
    .await
    {
        for admin_id in admin_ids {
            if let Ok(notif) = create_in_app_notification(
                &state.pool,
                NewNotification {
                    user_id: admin_id,
                    kind: "tour_booking_created",
                    title: format!("新預約參觀申請：{booking_code}"),
                    body: format!("{parent_name} 預約 {slot_date} {}", start_time.format("%H:%M")),
                    payload_json: json!({
                        "booking_id": booking_id,
                        "booking_code": booking_code,
                        "slot_id": body.slot_id,
                    }),
                },
            )
            .await
            {
                let ws_evt = WsEnvelope::server(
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
                if let Ok(payload) = ws_evt.to_json_string() {
                    state.ws_hub.send_to_user(admin_id, &payload);
                }
            }
        }
    }

    Ok(created(
        &req_id,
        json!({
            "id": booking_id,
            "booking_code": booking_code,
            "status": "pending",
            "slot": {
                "id": body.slot_id,
                "slot_date": slot_date,
                "start_time": start_time.format("%H:%M").to_string(),
                "end_time": end_time.format("%H:%M").to_string(),
                "location": location,
            },
            "parent_name": parent_name,
            "child_name": child_name,
            "attendee_adults": body.attendee_adults,
            "attendee_kids": body.attendee_kids,
            "created_at": created_at,
        }),
    ))
}

/// `GET /api/v1/tour-bookings/lookup?code=&phone_last4=`
pub async fn lookup_tour_booking(
    State(state): State<Arc<AppState>>,
    Extension(req_id): Extension<RequestId>,
    headers: HeaderMap,
    Query(query): Query<LookupTourBookingQuery>,
) -> ApiResult<impl IntoResponse> {
    let ip = extract_client_ip(&headers).unwrap_or_else(|| "unknown".to_string());
    if !state
        .rate_limiter
        .check(&format!("tour_lookup:{ip}"), 20, Duration::from_secs(60))
    {
        return Err(error_with_req(
            &req_id.0,
            AppError::rate_limited("查詢過於頻繁，請稍後再試"),
        ));
    }

    let code = query.code.trim().to_ascii_uppercase();
    let row = sqlx::query(
        "SELECT b.id, b.booking_code, b.slot_id, b.parent_name, b.phone, b.child_name, \
                b.attendee_adults, b.attendee_kids, b.expected_enrollment, b.status::text AS status, \
                b.admin_note, b.created_at, b.updated_at, \
                s.slot_date, s.start_time, s.end_time, s.location \
         FROM tour_bookings b \
         JOIN tour_slots s ON s.id = b.slot_id \
         WHERE upper(b.booking_code) = $1",
    )
    .bind(&code)
    .fetch_optional(&state.pool)
    .await
    .map_err(|e| error_with_req(&req_id.0, e.into()))?;

    let Some(r) = row else {
        return Err(error_with_req(
            &req_id.0,
            AppError::not_found("BOOKING_NOT_FOUND", "查無符合查詢碼與手機後 4 碼的預約"),
        ));
    };

    let stored_phone: String = r.get("phone");
    if !verify_phone_last4(&stored_phone, &query.phone_last4) {
        return Err(error_with_req(
            &req_id.0,
            AppError::not_found("BOOKING_NOT_FOUND", "查無符合查詢碼與手機後 4 碼的預約"),
        ));
    }

    Ok(ok(
        &req_id,
        json!({
            "id": r.get::<Uuid, _>("id"),
            "booking_code": r.get::<String, _>("booking_code"),
            "status": r.get::<String, _>("status"),
            "parent_name": r.get::<String, _>("parent_name"),
            "child_name": r.get::<String, _>("child_name"),
            "attendee_adults": r.get::<i16, _>("attendee_adults"),
            "attendee_kids": r.get::<i16, _>("attendee_kids"),
            "expected_enrollment": r.get::<Option<String>, _>("expected_enrollment"),
            "admin_note": r.get::<Option<String>, _>("admin_note"),
            "slot": {
                "id": r.get::<Uuid, _>("slot_id"),
                "slot_date": r.get::<NaiveDate, _>("slot_date"),
                "start_time": r.get::<NaiveTime, _>("start_time").format("%H:%M").to_string(),
                "end_time": r.get::<NaiveTime, _>("end_time").format("%H:%M").to_string(),
                "location": r.get::<String, _>("location"),
            },
            "created_at": r.get::<DateTime<Utc>, _>("created_at"),
            "updated_at": r.get::<DateTime<Utc>, _>("updated_at"),
        }),
    ))
}

/// `POST /api/v1/tour-bookings/cancel`
pub async fn cancel_tour_booking(
    State(state): State<Arc<AppState>>,
    Extension(req_id): Extension<RequestId>,
    headers: HeaderMap,
    Json(body): Json<CancelTourBookingRequest>,
) -> ApiResult<impl IntoResponse> {
    let code = body.booking_code.trim().to_ascii_uppercase();

    let mut tx = state
        .pool
        .begin()
        .await
        .map_err(|e| error_with_req(&req_id.0, e.into()))?;

    let row = sqlx::query(
        "SELECT id, slot_id, phone, status::text AS status \
         FROM tour_bookings WHERE upper(booking_code) = $1 FOR UPDATE",
    )
    .bind(&code)
    .fetch_optional(&mut *tx)
    .await
    .map_err(|e| error_with_req(&req_id.0, e.into()))?
    .ok_or_else(|| {
        error_with_req(
            &req_id.0,
            AppError::not_found("BOOKING_NOT_FOUND", "查無符合查詢碼與手機後 4 碼的預約"),
        )
    })?;

    let stored_phone: String = row.get("phone");
    if !verify_phone_last4(&stored_phone, &body.phone_last4) {
        return Err(error_with_req(
            &req_id.0,
            AppError::not_found("BOOKING_NOT_FOUND", "查無符合查詢碼與手機後 4 碼的預約"),
        ));
    }

    let booking_id: Uuid = row.get("id");
    let slot_id: Uuid = row.get("slot_id");
    let status: String = row.get("status");

    if !status_occupies_seat(&status) {
        return Err(error_with_req(
            &req_id.0,
            AppError::conflict("INVALID_STATUS_TRANSITION", "此筆預約目前狀態無法取消"),
        ));
    }

    sqlx::query("UPDATE tour_bookings SET status = 'cancelled' WHERE id = $1")
        .bind(booking_id)
        .execute(&mut *tx)
        .await
        .map_err(|e| error_with_req(&req_id.0, e.into()))?;

    sqlx::query(
        "UPDATE tour_slots SET booked_count = GREATEST(booked_count - 1, 0) WHERE id = $1",
    )
    .bind(slot_id)
    .execute(&mut *tx)
    .await
    .map_err(|e| error_with_req(&req_id.0, e.into()))?;

    tx.commit()
        .await
        .map_err(|e| error_with_req(&req_id.0, e.into()))?;

    record_audit(
        &state.pool,
        None,
        "guest",
        "TOUR_BOOKING_CANCELLED_BY_GUEST",
        "tour_bookings",
        Some(booking_id),
        Some(json!({ "booking_code": code, "previous_status": status })),
        Some(&headers),
    )
    .await;

    Ok((
        StatusCode::OK,
        ok(
            &req_id,
            json!({
                "id": booking_id,
                "booking_code": code,
                "status": "cancelled",
            }),
        ),
    ))
}
