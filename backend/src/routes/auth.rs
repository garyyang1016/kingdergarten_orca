use axum::extract::State;
use axum::http::{HeaderMap, StatusCode};
use axum::response::{IntoResponse, Response};
use axum::{Extension, Json};
use chrono::{DateTime, Duration, Utc};
use serde::{Deserialize, Serialize};
use serde_json::json;
use sqlx::Row;
use std::sync::Arc;
use std::time::Duration as StdDuration;
use uuid::Uuid;

use crate::audit::{extract_client_ip, extract_user_agent, record_audit};
use crate::error::{error_with_req, ApiResult, AppError};
use crate::response::{ok, RequestId};
use crate::security::auth_extractor::{AuthUser, UserRole};
use crate::security::cookies::{
    attach_set_cookie, build_clear_refresh_cookie, build_refresh_cookie, extract_cookie,
    REFRESH_COOKIE_NAME,
};
use crate::security::jwt::{issue_access_token, verify_access_token};
use crate::security::password::{hash_password, verify_password};
use crate::security::tokens::{generate_opaque_token, mask_email, sha256_hex};
use crate::AppState;

const MAX_FAILED_LOGINS: i16 = 5;
const LOCKOUT_MINUTES: i64 = 15;

#[derive(Debug, Deserialize)]
pub struct LoginRequest {
    pub email: String,
    pub password: String,
}

#[derive(Debug, Serialize)]
pub struct AuthUserSummary {
    pub id: Uuid,
    pub email: String,
    pub full_name: String,
    pub role: String,
}

#[derive(Debug, Serialize)]
pub struct AuthLoginData {
    pub access_token: String,
    pub expires_in_sec: u64,
    pub user: AuthUserSummary,
}

#[derive(Debug, Deserialize)]
pub struct VerifyInvitationRequest {
    pub token: String,
}

#[derive(Debug, Deserialize)]
pub struct AcceptInvitationRequest {
    pub token: String,
    pub password: String,
}

async fn create_refresh_token_row(
    state: &AppState,
    user_id: Uuid,
    headers: &HeaderMap,
) -> Result<(String, i64), AppError> {
    let raw_token = generate_opaque_token("rt", 32);
    let token_hash = sha256_hex(&raw_token);
    let ttl_days = state.config.refresh_token_ttl_days;
    let max_age_sec = ttl_days * 24 * 3600;
    let expires_at = Utc::now() + Duration::days(ttl_days);
    let device_info: Option<String> = extract_user_agent(headers)
        .map(|s| s.chars().take(160).collect());

    sqlx::query(
        "INSERT INTO refresh_tokens (id, user_id, token_hash, device_info, expires_at) \
         VALUES ($1, $2, $3, $4, $5)",
    )
    .bind(Uuid::now_v7())
    .bind(user_id)
    .bind(&token_hash)
    .bind(device_info)
    .bind(expires_at)
    .execute(&state.pool)
    .await?;

    Ok((raw_token, max_age_sec))
}

fn build_auth_response(
    status: StatusCode,
    req_id: &RequestId,
    data: AuthLoginData,
    refresh_cookie: Option<axum::http::HeaderValue>,
) -> Response {
    let mut res = (status, ok(req_id, data)).into_response();
    if let Some(cookie) = refresh_cookie {
        attach_set_cookie(res.headers_mut(), cookie);
    }
    res
}

/// `POST /api/v1/auth/login`
pub async fn login(
    State(state): State<Arc<AppState>>,
    Extension(req_id): Extension<RequestId>,
    headers: HeaderMap,
    Json(body): Json<LoginRequest>,
) -> ApiResult<Response> {
    let ip = extract_client_ip(&headers).unwrap_or_else(|| "unknown".to_string());
    let email = body.email.trim().to_ascii_lowercase();
    if !state
        .rate_limiter
        .check(&format!("login:{ip}"), 20, StdDuration::from_secs(60))
    {
        return Err(error_with_req(
            &req_id.0,
            AppError::rate_limited("登入嘗試過於頻繁，請稍後再試"),
        ));
    }

    if email.is_empty() || body.password.len() < 8 {
        return Err(error_with_req(
            &req_id.0,
            AppError::unauthorized("INVALID_CREDENTIALS", "帳號或密碼錯誤"),
        ));
    }

    let row = sqlx::query(
        "SELECT id, email, password_hash, role::text AS role, full_name, is_active, \
                failed_login_count, locked_until \
         FROM users WHERE lower(email) = $1",
    )
    .bind(&email)
    .fetch_optional(&state.pool)
    .await
    .map_err(|e| error_with_req(&req_id.0, e.into()))?;

    let Some(r) = row else {
        return Err(error_with_req(
            &req_id.0,
            AppError::unauthorized("INVALID_CREDENTIALS", "帳號或密碼錯誤"),
        ));
    };

    let user_id: Uuid = r.get("id");
    let user_email: String = r.get("email");
    let password_hash: String = r.get("password_hash");
    let role: String = r.get("role");
    let full_name: String = r.get("full_name");
    let is_active: bool = r.get("is_active");
    let failed_count: i16 = r.get("failed_login_count");
    let locked_until: Option<DateTime<Utc>> = r.get("locked_until");

    if !is_active {
        return Err(error_with_req(
            &req_id.0,
            AppError::unauthorized("ACCOUNT_DISABLED", "帳號已停用，請聯繫園方"),
        ));
    }

    if let Some(until) = locked_until {
        if until > Utc::now() {
            return Err(error_with_req(
                &req_id.0,
                AppError::rate_limited("連續登入失敗次數過多，帳號暫時鎖定 15 分鐘"),
            ));
        }
    }

    if !verify_password(&body.password, &password_hash) {
        let new_count = failed_count.saturating_add(1);
        let new_lock = if new_count >= MAX_FAILED_LOGINS {
            Some(Utc::now() + Duration::minutes(LOCKOUT_MINUTES))
        } else {
            None
        };
        let _ = sqlx::query(
            "UPDATE users SET failed_login_count = $1, locked_until = $2 WHERE id = $3",
        )
        .bind(new_count)
        .bind(new_lock)
        .bind(user_id)
        .execute(&state.pool)
        .await;

        record_audit(
            &state.pool,
            Some(user_id),
            &role,
            "AUTH_LOGIN_FAILED",
            "users",
            Some(user_id),
            Some(json!({ "failed_login_count": new_count })),
            Some(&headers),
        )
        .await;

        return Err(error_with_req(
            &req_id.0,
            AppError::unauthorized("INVALID_CREDENTIALS", "帳號或密碼錯誤"),
        ));
    }

    sqlx::query(
        "UPDATE users SET failed_login_count = 0, locked_until = NULL, last_login_at = NOW() \
         WHERE id = $1",
    )
    .bind(user_id)
    .execute(&state.pool)
    .await
    .map_err(|e| error_with_req(&req_id.0, e.into()))?;

    let (access_token, _) = issue_access_token(
        &state.config.jwt_secret,
        user_id,
        &role,
        &user_email,
        &full_name,
        state.config.access_token_ttl_sec,
    )
    .map_err(|e| error_with_req(&req_id.0, AppError::internal(e)))?;

    let (refresh_raw, max_age_sec) = create_refresh_token_row(&state, user_id, &headers)
        .await
        .map_err(|e| error_with_req(&req_id.0, e))?;
    let cookie = build_refresh_cookie(&refresh_raw, max_age_sec, state.config.cookie_secure);

    record_audit(
        &state.pool,
        Some(user_id),
        &role,
        "AUTH_LOGIN_SUCCESS",
        "users",
        Some(user_id),
        None,
        Some(&headers),
    )
    .await;

    Ok(build_auth_response(
        StatusCode::OK,
        &req_id,
        AuthLoginData {
            access_token,
            expires_in_sec: state.config.access_token_ttl_sec,
            user: AuthUserSummary {
                id: user_id,
                email: user_email,
                full_name,
                role,
            },
        },
        Some(cookie),
    ))
}

/// `POST /api/v1/auth/refresh` — rotates Refresh Token stored in HttpOnly cookie.
pub async fn refresh(
    State(state): State<Arc<AppState>>,
    Extension(req_id): Extension<RequestId>,
    headers: HeaderMap,
) -> ApiResult<Response> {
    let Some(raw_cookie) = extract_cookie(&headers, REFRESH_COOKIE_NAME) else {
        return Err(error_with_req(
            &req_id.0,
            AppError::unauthorized("MISSING_REFRESH_TOKEN", "缺少更新憑證"),
        ));
    };
    let old_hash = sha256_hex(&raw_cookie);

    let mut tx = state
        .pool
        .begin()
        .await
        .map_err(|e| error_with_req(&req_id.0, e.into()))?;

    let row = sqlx::query(
        "SELECT rt.id, rt.user_id, rt.expires_at, rt.revoked_at, \
                u.email, u.full_name, u.role::text AS role, u.is_active \
         FROM refresh_tokens rt \
         JOIN users u ON u.id = rt.user_id \
         WHERE rt.token_hash = $1 \
         FOR UPDATE OF rt",
    )
    .bind(&old_hash)
    .fetch_optional(&mut *tx)
    .await
    .map_err(|e| error_with_req(&req_id.0, e.into()))?;

    let Some(r) = row else {
        return Err(error_with_req(
            &req_id.0,
            AppError::unauthorized("INVALID_REFRESH_TOKEN", "更新憑證無效"),
        ));
    };

    let rt_id: Uuid = r.get("id");
    let user_id: Uuid = r.get("user_id");
    let expires_at: DateTime<Utc> = r.get("expires_at");
    let revoked_at: Option<DateTime<Utc>> = r.get("revoked_at");
    let is_active: bool = r.get("is_active");
    let email: String = r.get("email");
    let full_name: String = r.get("full_name");
    let role: String = r.get("role");

    if revoked_at.is_some() || expires_at <= Utc::now() || !is_active {
        return Err(error_with_req(
            &req_id.0,
            AppError::unauthorized("INVALID_REFRESH_TOKEN", "更新憑證已失效或撤銷"),
        ));
    }

    // Revoke old refresh token and insert rotated replacement atomically
    sqlx::query("UPDATE refresh_tokens SET revoked_at = NOW() WHERE id = $1")
        .bind(rt_id)
        .execute(&mut *tx)
        .await
        .map_err(|e| error_with_req(&req_id.0, e.into()))?;

    let new_raw = generate_opaque_token("rt", 32);
    let new_hash = sha256_hex(&new_raw);
    let ttl_days = state.config.refresh_token_ttl_days;
    let max_age_sec = ttl_days * 24 * 3600;
    let new_exp = Utc::now() + Duration::days(ttl_days);
    let device_info: Option<String> = extract_user_agent(&headers).map(|s| s.chars().take(160).collect());

    sqlx::query(
        "INSERT INTO refresh_tokens (id, user_id, token_hash, device_info, expires_at) \
         VALUES ($1, $2, $3, $4, $5)",
    )
    .bind(Uuid::now_v7())
    .bind(user_id)
    .bind(&new_hash)
    .bind(device_info)
    .bind(new_exp)
    .execute(&mut *tx)
    .await
    .map_err(|e| error_with_req(&req_id.0, e.into()))?;

    tx.commit()
        .await
        .map_err(|e| error_with_req(&req_id.0, e.into()))?;

    let (access_token, _) = issue_access_token(
        &state.config.jwt_secret,
        user_id,
        &role,
        &email,
        &full_name,
        state.config.access_token_ttl_sec,
    )
    .map_err(|e| error_with_req(&req_id.0, AppError::internal(e)))?;

    let cookie = build_refresh_cookie(&new_raw, max_age_sec, state.config.cookie_secure);
    Ok(build_auth_response(
        StatusCode::OK,
        &req_id,
        AuthLoginData {
            access_token,
            expires_in_sec: state.config.access_token_ttl_sec,
            user: AuthUserSummary {
                id: user_id,
                email,
                full_name,
                role,
            },
        },
        Some(cookie),
    ))
}

/// `POST /api/v1/auth/logout` — revokes refresh cookie token and clears cookie (204).
pub async fn logout(
    State(state): State<Arc<AppState>>,
    headers: HeaderMap,
) -> Response {
    if let Some(raw_cookie) = extract_cookie(&headers, REFRESH_COOKIE_NAME) {
        let hash = sha256_hex(&raw_cookie);
        let _ = sqlx::query(
            "UPDATE refresh_tokens SET revoked_at = NOW() WHERE token_hash = $1 AND revoked_at IS NULL",
        )
        .bind(hash)
        .execute(&state.pool)
        .await;
    } else if let Some(bearer) = headers
        .get(axum::http::header::AUTHORIZATION)
        .and_then(|v| v.to_str().ok())
        .and_then(|s| s.strip_prefix("Bearer ").or_else(|| s.strip_prefix("bearer ")))
    {
        if let Ok(claims) = verify_access_token(&state.config.jwt_secret, bearer.trim()) {
            if let Ok(uid) = Uuid::parse_str(&claims.sub) {
                let _ = sqlx::query(
                    "UPDATE refresh_tokens SET revoked_at = NOW() \
                     WHERE user_id = $1 AND revoked_at IS NULL",
                )
                .bind(uid)
                .execute(&state.pool)
                .await;
            }
        }
    }

    let mut res = StatusCode::NO_CONTENT.into_response();
    attach_set_cookie(
        res.headers_mut(),
        build_clear_refresh_cookie(state.config.cookie_secure),
    );
    res
}

/// `GET /api/v1/auth/me`
pub async fn me(
    State(state): State<Arc<AppState>>,
    Extension(req_id): Extension<RequestId>,
    user: AuthUser,
) -> ApiResult<impl IntoResponse> {
    let row = sqlx::query(
        "SELECT id, email, full_name, phone, role::text AS role, is_active, last_login_at \
         FROM users WHERE id = $1",
    )
    .bind(user.id)
    .fetch_optional(&state.pool)
    .await
    .map_err(|e| error_with_req(&req_id.0, e.into()))?
    .ok_or_else(|| error_with_req(&req_id.0, AppError::unauthorized("UNAUTHORIZED", "帳號不存在")))?;

    let mut classrooms = Vec::new();
    let mut students = Vec::new();

    if user.role == UserRole::Teacher {
        let rows = sqlx::query(
            "SELECT c.id, c.code, c.name, c.age_group, ct.is_lead \
             FROM teachers t \
             JOIN classroom_teachers ct ON ct.teacher_id = t.id \
             JOIN classrooms c ON c.id = ct.classroom_id \
             WHERE t.user_id = $1 AND c.is_active = TRUE \
             ORDER BY c.sort_order, c.name",
        )
        .bind(user.id)
        .fetch_all(&state.pool)
        .await
        .map_err(|e| error_with_req(&req_id.0, e.into()))?;
        for r in rows {
            classrooms.push(json!({
                "id": r.get::<Uuid, _>("id"),
                "code": r.get::<String, _>("code"),
                "name": r.get::<String, _>("name"),
                "age_group": r.get::<String, _>("age_group"),
                "is_lead": r.get::<bool, _>("is_lead"),
            }));
        }
    } else if user.role == UserRole::Parent {
        let rows = sqlx::query(
            "SELECT s.id, s.full_name, s.nickname, s.classroom_id, c.name AS classroom_name, \
                    sg.relationship, sg.is_primary_pickup, sg.can_sign_contact_book \
             FROM student_guardians sg \
             JOIN students s ON s.id = sg.student_id \
             JOIN classrooms c ON c.id = s.classroom_id \
             WHERE sg.guardian_user_id = $1 AND s.is_active = TRUE \
             ORDER BY s.full_name",
        )
        .bind(user.id)
        .fetch_all(&state.pool)
        .await
        .map_err(|e| error_with_req(&req_id.0, e.into()))?;
        for r in rows {
            students.push(json!({
                "id": r.get::<Uuid, _>("id"),
                "full_name": r.get::<String, _>("full_name"),
                "nickname": r.get::<Option<String>, _>("nickname"),
                "classroom_id": r.get::<Uuid, _>("classroom_id"),
                "classroom_name": r.get::<String, _>("classroom_name"),
                "relationship": r.get::<String, _>("relationship"),
                "is_primary_pickup": r.get::<bool, _>("is_primary_pickup"),
                "can_sign_contact_book": r.get::<bool, _>("can_sign_contact_book"),
            }));
        }
    }

    Ok(ok(
        &req_id,
        json!({
            "id": row.get::<Uuid, _>("id"),
            "email": row.get::<String, _>("email"),
            "full_name": row.get::<String, _>("full_name"),
            "phone": row.get::<Option<String>, _>("phone"),
            "role": row.get::<String, _>("role"),
            "is_active": row.get::<bool, _>("is_active"),
            "last_login_at": row.get::<Option<DateTime<Utc>>, _>("last_login_at"),
            "classrooms": classrooms,
            "students": students,
        }),
    ))
}

/// `POST /api/v1/auth/ws-ticket` — issues a 30s single-use opaque ticket.
pub async fn issue_ws_ticket(
    State(state): State<Arc<AppState>>,
    Extension(req_id): Extension<RequestId>,
    user: AuthUser,
) -> ApiResult<impl IntoResponse> {
    let ttl = state.config.ws_ticket_ttl_sec;
    let ticket = state
        .ws_tickets
        .issue(user.id, user.role, user.email, user.full_name, ttl);
    Ok(ok(
        &req_id,
        json!({
            "ticket": ticket,
            "expires_in_sec": ttl,
        }),
    ))
}

/// `POST /api/v1/auth/invitations/verify`
pub async fn verify_invitation(
    State(state): State<Arc<AppState>>,
    Extension(req_id): Extension<RequestId>,
    Json(body): Json<VerifyInvitationRequest>,
) -> ApiResult<impl IntoResponse> {
    let raw = body.token.trim();
    if raw.is_empty() {
        return Err(error_with_req(
            &req_id.0,
            AppError::not_found("INVITATION_NOT_FOUND", "邀請碼無效"),
        ));
    }
    let token_hash = sha256_hex(raw);

    let row = sqlx::query(
        "SELECT id, email, full_name, relationship, student_ids, status::text AS status, expires_at \
         FROM parent_invitations WHERE token_hash = $1",
    )
    .bind(&token_hash)
    .fetch_optional(&state.pool)
    .await
    .map_err(|e| error_with_req(&req_id.0, e.into()))?
    .ok_or_else(|| {
        error_with_req(
            &req_id.0,
            AppError::not_found("INVITATION_NOT_FOUND", "邀請碼不存在或已失效"),
        )
    })?;

    let status: String = row.get("status");
    let expires_at: DateTime<Utc> = row.get("expires_at");
    if status != "pending" || expires_at <= Utc::now() {
        return Err(error_with_req(
            &req_id.0,
            AppError::not_found("INVITATION_EXPIRED", "邀請碼已過期或已使用"),
        ));
    }

    let email: String = row.get("email");
    let student_ids_val: serde_json::Value = row.get("student_ids");
    let student_ids: Vec<Uuid> = serde_json::from_value(student_ids_val).unwrap_or_default();

    let mut students = Vec::new();
    if !student_ids.is_empty() {
        let srows = sqlx::query(
            "SELECT s.id, s.full_name, s.nickname, c.name AS classroom_name \
             FROM students s JOIN classrooms c ON c.id = s.classroom_id \
             WHERE s.id = ANY($1)",
        )
        .bind(&student_ids)
        .fetch_all(&state.pool)
        .await
        .map_err(|e| error_with_req(&req_id.0, e.into()))?;
        for sr in srows {
            let full: String = sr.get("full_name");
            let masked_name: String = match full.chars().count() {
                0 | 1 => full,
                2 => format!("{}＊", full.chars().next().unwrap()),
                _ => {
                    let first = full.chars().next().unwrap();
                    let last = full.chars().last().unwrap();
                    format!("{first}＊{last}")
                }
            };
            students.push(json!({
                "id": sr.get::<Uuid, _>("id"),
                "display_name": masked_name,
                "nickname": sr.get::<Option<String>, _>("nickname"),
                "classroom_name": sr.get::<String, _>("classroom_name"),
            }));
        }
    }

    Ok(ok(
        &req_id,
        json!({
            "masked_email": mask_email(&email),
            "full_name": row.get::<String, _>("full_name"),
            "relationship": row.get::<String, _>("relationship"),
            "expires_at": expires_at,
            "students": students,
        }),
    ))
}

/// `POST /api/v1/auth/invitations/accept`
pub async fn accept_invitation(
    State(state): State<Arc<AppState>>,
    Extension(req_id): Extension<RequestId>,
    headers: HeaderMap,
    Json(body): Json<AcceptInvitationRequest>,
) -> ApiResult<Response> {
    let raw = body.token.trim();
    if raw.is_empty() || body.password.len() < 8 {
        return Err(error_with_req(
            &req_id.0,
            AppError::bad_request("INVALID_INPUT", "邀請碼不可為空且密碼至少需 8 碼"),
        ));
    }

    let token_hash = sha256_hex(raw);
    let pw_hash = hash_password(&body.password)
        .map_err(|e| error_with_req(&req_id.0, AppError::internal(e)))?;

    let mut tx = state
        .pool
        .begin()
        .await
        .map_err(|e| error_with_req(&req_id.0, e.into()))?;

    let row = sqlx::query(
        "SELECT id, email, full_name, relationship, student_ids, status::text AS status, expires_at \
         FROM parent_invitations WHERE token_hash = $1 FOR UPDATE",
    )
    .bind(&token_hash)
    .fetch_optional(&mut *tx)
    .await
    .map_err(|e| error_with_req(&req_id.0, e.into()))?
    .ok_or_else(|| {
        error_with_req(
            &req_id.0,
            AppError::bad_request("INVALID_INVITATION", "邀請碼無效"),
        )
    })?;

    let inv_id: Uuid = row.get("id");
    let email: String = row.get("email");
    let full_name: String = row.get("full_name");
    let relationship: String = row.get("relationship");
    let status: String = row.get("status");
    let expires_at: DateTime<Utc> = row.get("expires_at");
    let student_ids_val: serde_json::Value = row.get("student_ids");
    let student_ids: Vec<Uuid> = serde_json::from_value(student_ids_val).unwrap_or_default();

    if status != "pending" {
        return Err(error_with_req(
            &req_id.0,
            AppError::conflict("INVITATION_USED", "此邀請碼已被使用或撤銷"),
        ));
    }
    if expires_at <= Utc::now() {
        let _ = sqlx::query("UPDATE parent_invitations SET status = 'expired' WHERE id = $1")
            .bind(inv_id)
            .execute(&mut *tx)
            .await;
        tx.commit().await.ok();
        return Err(error_with_req(
            &req_id.0,
            AppError::bad_request("INVITATION_EXPIRED", "邀請碼已過期，請聯繫園方重發"),
        ));
    }

    let existing_user: bool =
        sqlx::query_scalar("SELECT EXISTS(SELECT 1 FROM users WHERE lower(email) = lower($1))")
            .bind(&email)
            .fetch_one(&mut *tx)
            .await
            .map_err(|e| error_with_req(&req_id.0, e.into()))?;
    if existing_user {
        return Err(error_with_req(
            &req_id.0,
            AppError::conflict("EMAIL_EXISTS", "此 Email 已註冊帳號"),
        ));
    }

    let user_id = Uuid::now_v7();
    sqlx::query(
        "INSERT INTO users (id, email, password_hash, role, full_name, is_active, last_login_at) \
         VALUES ($1, $2, $3, 'parent', $4, TRUE, NOW())",
    )
    .bind(user_id)
    .bind(&email)
    .bind(&pw_hash)
    .bind(&full_name)
    .execute(&mut *tx)
    .await
    .map_err(|e| error_with_req(&req_id.0, e.into()))?;

    for sid in &student_ids {
        sqlx::query(
            "INSERT INTO student_guardians \
             (student_id, guardian_user_id, relationship, is_primary_pickup, can_sign_contact_book) \
             VALUES ($1, $2, $3, FALSE, TRUE) \
             ON CONFLICT (student_id, guardian_user_id) DO NOTHING",
        )
        .bind(sid)
        .bind(user_id)
        .bind(&relationship)
        .execute(&mut *tx)
        .await
        .map_err(|e| error_with_req(&req_id.0, e.into()))?;
    }

    sqlx::query(
        "UPDATE parent_invitations \
         SET status = 'accepted', accepted_user_id = $1, accepted_at = NOW() \
         WHERE id = $2",
    )
    .bind(user_id)
    .bind(inv_id)
    .execute(&mut *tx)
    .await
    .map_err(|e| error_with_req(&req_id.0, e.into()))?;

    tx.commit()
        .await
        .map_err(|e| error_with_req(&req_id.0, e.into()))?;

    let (access_token, _) = issue_access_token(
        &state.config.jwt_secret,
        user_id,
        "parent",
        &email,
        &full_name,
        state.config.access_token_ttl_sec,
    )
    .map_err(|e| error_with_req(&req_id.0, AppError::internal(e)))?;

    let (refresh_raw, max_age_sec) = create_refresh_token_row(&state, user_id, &headers)
        .await
        .map_err(|e| error_with_req(&req_id.0, e))?;
    let cookie = build_refresh_cookie(&refresh_raw, max_age_sec, state.config.cookie_secure);

    record_audit(
        &state.pool,
        Some(user_id),
        "parent",
        "PARENT_INVITATION_ACCEPTED",
        "parent_invitations",
        Some(inv_id),
        Some(json!({ "student_count": student_ids.len() })),
        Some(&headers),
    )
    .await;

    Ok(build_auth_response(
        StatusCode::CREATED,
        &req_id,
        AuthLoginData {
            access_token,
            expires_in_sec: state.config.access_token_ttl_sec,
            user: AuthUserSummary {
                id: user_id,
                email,
                full_name,
                role: "parent".to_string(),
            },
        },
        Some(cookie),
    ))
}
