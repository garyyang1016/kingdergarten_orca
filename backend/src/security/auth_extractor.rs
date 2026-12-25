use axum::extract::FromRequestParts;
use axum::http::header::AUTHORIZATION;
use axum::http::request::Parts;
use serde::{Deserialize, Serialize};
use sqlx::PgPool;
use std::sync::Arc;
use uuid::Uuid;

use crate::error::{error_with_req, AppError};
use crate::response::RequestId;
use crate::security::jwt::verify_access_token;
use crate::AppState;

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum UserRole {
    Admin,
    Teacher,
    Parent,
}

impl UserRole {
    pub fn as_str(&self) -> &'static str {
        match self {
            Self::Admin => "admin",
            Self::Teacher => "teacher",
            Self::Parent => "parent",
        }
    }

    pub fn parse(s: &str) -> Option<Self> {
        match s {
            "admin" => Some(Self::Admin),
            "teacher" => Some(Self::Teacher),
            "parent" => Some(Self::Parent),
            _ => None,
        }
    }
}

#[derive(Debug, Clone)]
pub struct AuthUser {
    pub id: Uuid,
    pub role: UserRole,
    pub email: String,
    pub full_name: String,
}

impl AuthUser {
    pub fn require_role(&self, allowed: &[UserRole], req_id: &str) -> Result<(), AppError> {
        if allowed.contains(&self.role) {
            Ok(())
        } else {
            Err(error_with_req(
                req_id,
                AppError::forbidden("FORBIDDEN", "您沒有執行此操作的權限"),
            ))
        }
    }

    pub fn require_admin(&self, req_id: &str) -> Result<(), AppError> {
        self.require_role(&[UserRole::Admin], req_id)
    }
}

impl FromRequestParts<Arc<AppState>> for AuthUser {
    type Rejection = AppError;

    async fn from_request_parts(
        parts: &mut Parts,
        state: &Arc<AppState>,
    ) -> Result<Self, Self::Rejection> {
        let req_id = parts
            .extensions
            .get::<RequestId>()
            .map(|r| r.0.clone())
            .unwrap_or_default();

        let header = parts
            .headers
            .get(AUTHORIZATION)
            .and_then(|v| v.to_str().ok())
            .ok_or_else(|| {
                error_with_req(
                    &req_id,
                    AppError::unauthorized("UNAUTHORIZED", "缺少認證憑證"),
                )
            })?;

        let token = header
            .strip_prefix("Bearer ")
            .or_else(|| header.strip_prefix("bearer "))
            .map(str::trim)
            .filter(|s| !s.is_empty())
            .ok_or_else(|| {
                error_with_req(
                    &req_id,
                    AppError::unauthorized("UNAUTHORIZED", "Bearer Token 格式錯誤"),
                )
            })?;

        let claims = verify_access_token(&state.config.jwt_secret, token).map_err(|_| {
            error_with_req(
                &req_id,
                AppError::unauthorized("INVALID_TOKEN", "登入憑證已過期或無效"),
            )
        })?;

        let id = Uuid::parse_str(&claims.sub).map_err(|_| {
            error_with_req(
                &req_id,
                AppError::unauthorized("INVALID_TOKEN", "憑證識別碼無效"),
            )
        })?;
        let role = UserRole::parse(&claims.role).ok_or_else(|| {
            error_with_req(
                &req_id,
                AppError::unauthorized("INVALID_TOKEN", "憑證角色無效"),
            )
        })?;

        Ok(Self {
            id,
            role,
            email: claims.email,
            full_name: claims.full_name,
        })
    }
}

/// Checks if a user has read access to a student's contact book / thread.
/// - `admin`: yes (read-only audit; caller must append `audit_logs`)
/// - `teacher`: yes iff assigned to student's classroom via `classroom_teachers`
/// - `parent`: yes iff linked to student via `student_guardians`
pub async fn can_read_student(
    pool: &PgPool,
    user_id: Uuid,
    role: UserRole,
    student_id: Uuid,
) -> Result<bool, sqlx::Error> {
    match role {
        UserRole::Admin => {
            let exists: bool =
                sqlx::query_scalar("SELECT EXISTS(SELECT 1 FROM students WHERE id = $1)")
                    .bind(student_id)
                    .fetch_one(pool)
                    .await?;
            Ok(exists)
        }
        UserRole::Teacher => {
            let ok: bool = sqlx::query_scalar(
                "SELECT EXISTS( \
                    SELECT 1 FROM students s \
                    JOIN classroom_teachers ct ON ct.classroom_id = s.classroom_id \
                    JOIN teachers t ON t.id = ct.teacher_id \
                    WHERE s.id = $1 AND t.user_id = $2 \
                )",
            )
            .bind(student_id)
            .bind(user_id)
            .fetch_one(pool)
            .await?;
            Ok(ok)
        }
        UserRole::Parent => {
            let ok: bool = sqlx::query_scalar(
                "SELECT EXISTS( \
                    SELECT 1 FROM student_guardians \
                    WHERE student_id = $1 AND guardian_user_id = $2 \
                )",
            )
            .bind(student_id)
            .bind(user_id)
            .fetch_one(pool)
            .await?;
            Ok(ok)
        }
    }
}

/// Checks if a teacher is assigned to the given student's classroom.
pub async fn is_teacher_for_student(
    pool: &PgPool,
    user_id: Uuid,
    student_id: Uuid,
) -> Result<bool, sqlx::Error> {
    can_read_student(pool, user_id, UserRole::Teacher, student_id).await
}

/// Checks if a parent is a guardian of the given student (optionally requiring sign permission).
pub async fn is_guardian_for_student(
    pool: &PgPool,
    user_id: Uuid,
    student_id: Uuid,
    require_sign: bool,
) -> Result<bool, sqlx::Error> {
    let sql = if require_sign {
        "SELECT EXISTS( \
            SELECT 1 FROM student_guardians \
            WHERE student_id = $1 AND guardian_user_id = $2 AND can_sign_contact_book = TRUE \
        )"
    } else {
        "SELECT EXISTS( \
            SELECT 1 FROM student_guardians \
            WHERE student_id = $1 AND guardian_user_id = $2 \
        )"
    };
    sqlx::query_scalar(sql)
        .bind(student_id)
        .bind(user_id)
        .fetch_one(pool)
        .await
}

/// Returns all guardian user IDs linked to a student.
pub async fn list_student_guardian_user_ids(
    pool: &PgPool,
    student_id: Uuid,
) -> Result<Vec<Uuid>, sqlx::Error> {
    sqlx::query_scalar(
        "SELECT guardian_user_id FROM student_guardians WHERE student_id = $1",
    )
    .bind(student_id)
    .fetch_all(pool)
    .await
}

/// Returns all teacher user IDs assigned to a student's classroom.
pub async fn list_student_teacher_user_ids(
    pool: &PgPool,
    student_id: Uuid,
) -> Result<Vec<Uuid>, sqlx::Error> {
    sqlx::query_scalar(
        "SELECT DISTINCT t.user_id FROM students s \
         JOIN classroom_teachers ct ON ct.classroom_id = s.classroom_id \
         JOIN teachers t ON t.id = ct.teacher_id \
         WHERE s.id = $1 AND t.user_id IS NOT NULL",
    )
    .bind(student_id)
    .fetch_all(pool)
    .await
}
