pub mod audit;
pub mod config;
pub mod db;
pub mod error;
pub mod notifications;
pub mod response;
pub mod routes;
pub mod security;
pub mod services;
pub mod storage;
pub mod ws;

use axum::extract::DefaultBodyLimit;
use axum::http::{header, HeaderValue, Method};
use axum::middleware;
use axum::routing::{get, patch, post, put};
use axum::Router;
use sqlx::PgPool;
use std::sync::Arc;
use tower_http::cors::{AllowOrigin, CorsLayer};
use tower_http::trace::TraceLayer;

use crate::config::AppConfig;
use crate::notifications::NotificationAdapter;
use crate::response::request_id_middleware;
use crate::security::rate_limit::RateLimiter;
use crate::storage::StorageBackend;
use crate::ws::hub::WsHub;
use crate::ws::tickets::WsTicketStore;

pub struct AppState {
    pub config: AppConfig,
    pub pool: PgPool,
    pub storage: Arc<dyn StorageBackend>,
    pub notifier: Arc<dyn NotificationAdapter>,
    pub ws_hub: WsHub,
    pub ws_tickets: WsTicketStore,
    pub rate_limiter: RateLimiter,
}

pub fn build_router(state: Arc<AppState>) -> Router {
    let cors_origins: Vec<HeaderValue> = state
        .config
        .cors_origins
        .iter()
        .filter_map(|o| HeaderValue::from_str(o).ok())
        .collect();

    let cors = CorsLayer::new()
        .allow_origin(AllowOrigin::list(cors_origins))
        .allow_credentials(true)
        .allow_methods([
            Method::GET,
            Method::POST,
            Method::PUT,
            Method::PATCH,
            Method::DELETE,
            Method::OPTIONS,
        ])
        .allow_headers([
            header::AUTHORIZATION,
            header::CONTENT_TYPE,
            header::ACCEPT,
            header::HeaderName::from_static("x-request-id"),
        ]);

    let api = Router::new()
        // Health
        .route("/health", get(routes::health::health_check))
        // Auth (7 paths)
        .route("/auth/login", post(routes::auth::login))
        .route("/auth/refresh", post(routes::auth::refresh))
        .route("/auth/logout", post(routes::auth::logout))
        .route("/auth/me", get(routes::auth::me))
        .route("/auth/ws-ticket", post(routes::auth::issue_ws_ticket))
        .route(
            "/auth/invitations/verify",
            post(routes::auth::verify_invitation),
        )
        .route(
            "/auth/invitations/accept",
            post(routes::auth::accept_invitation),
        )
        // WebSocket
        .route("/ws", get(ws::handler::ws_upgrade_handler))
        // Public (5 paths)
        .route("/public/philosophy", get(routes::public::get_philosophy))
        .route("/public/classrooms", get(routes::public::get_classrooms))
        .route("/public/teachers", get(routes::public::get_teachers))
        .route(
            "/public/teachers/{id}",
            get(routes::public::get_teacher_detail),
        )
        .route("/public/facilities", get(routes::public::get_facilities))
        // Announcements (2 paths)
        .route("/announcements", get(routes::public::list_announcements))
        .route(
            "/announcements/{id}",
            get(routes::public::get_announcement_detail),
        )
        // Calendar (2 paths)
        .route(
            "/calendar/events",
            get(routes::public::list_calendar_events),
        )
        .route(
            "/calendar/events/{id}",
            get(routes::public::get_calendar_event_detail),
        )
        // Tours (4 paths)
        .route("/tour-slots", get(routes::tours::list_tour_slots))
        .route("/tour-bookings", post(routes::tours::create_tour_booking))
        .route(
            "/tour-bookings/lookup",
            get(routes::tours::lookup_tour_booking),
        )
        .route(
            "/tour-bookings/cancel",
            post(routes::tours::cancel_tour_booking),
        )
        // Contact Book (6 paths)
        .route(
            "/contact-book/students",
            get(routes::contact_book::list_accessible_students),
        )
        .route(
            "/contact-book/entries",
            get(routes::contact_book::get_entry).put(routes::contact_book::upsert_entry),
        )
        .route(
            "/contact-book/entries/{id}/publish",
            post(routes::contact_book::publish_entry),
        )
        .route(
            "/contact-book/entries/{id}/ack",
            post(routes::contact_book::ack_entry),
        )
        .route(
            "/contact-book/threads/{student_id}/messages",
            get(routes::contact_book::get_thread_messages)
                .post(routes::contact_book::post_thread_message),
        )
        .route(
            "/contact-book/threads/{student_id}/read",
            post(routes::contact_book::mark_read),
        )
        // Media (3 OpenAPI paths + public asset stream helper)
        .route("/media/upload", post(routes::media::upload_media))
        .route(
            "/media/{id}/signed-url",
            get(routes::media::get_signed_url),
        )
        .route(
            "/media/private/{token}",
            get(routes::media::serve_private_media),
        )
        .route(
            "/media/public/{storage_key}",
            get(routes::media::serve_public_media),
        )
        // Notifications (3 paths)
        .route(
            "/notifications",
            get(routes::notifications::list_notifications),
        )
        .route(
            "/notifications/{id}/read",
            patch(routes::notifications::mark_notification_read),
        )
        .route(
            "/notifications/read-all",
            patch(routes::notifications::mark_all_notifications_read),
        )
        // Admin (16 OpenAPI paths + companion GET/PATCH/DELETE noted in OpenAPI)
        .route(
            "/admin/philosophy",
            get(routes::admin::list_philosophy).post(routes::admin::create_philosophy),
        )
        .route(
            "/admin/philosophy/{id}",
            patch(routes::admin::update_philosophy).delete(routes::admin::delete_philosophy),
        )
        .route(
            "/admin/teachers",
            get(routes::admin::list_teachers).post(routes::admin::create_teacher),
        )
        .route(
            "/admin/teachers/{id}",
            patch(routes::admin::update_teacher).delete(routes::admin::delete_teacher),
        )
        .route(
            "/admin/facilities",
            get(routes::admin::list_facilities).post(routes::admin::create_facility),
        )
        .route(
            "/admin/facilities/{id}",
            patch(routes::admin::update_facility).delete(routes::admin::delete_facility),
        )
        .route(
            "/admin/announcements",
            get(routes::admin::list_announcements).post(routes::admin::create_announcement),
        )
        .route(
            "/admin/announcements/{id}",
            patch(routes::admin::update_announcement).delete(routes::admin::delete_announcement),
        )
        .route(
            "/admin/announcements/{id}/status",
            patch(routes::admin::update_announcement_status),
        )
        .route(
            "/admin/calendar/events",
            get(routes::admin::list_calendar_events).post(routes::admin::create_calendar_event),
        )
        .route(
            "/admin/calendar/events/{id}",
            patch(routes::admin::update_calendar_event)
                .delete(routes::admin::delete_calendar_event),
        )
        .route("/admin/tour-slots", post(routes::admin::create_tour_slot))
        .route(
            "/admin/tour-bookings",
            get(routes::admin::list_tour_bookings),
        )
        .route(
            "/admin/tour-bookings/{id}/status",
            patch(routes::admin::update_tour_booking_status),
        )
        .route("/admin/users", get(routes::admin::list_users))
        .route(
            "/admin/parent-invitations",
            post(routes::admin::create_parent_invitation),
        )
        .route("/admin/classrooms", get(routes::admin::list_classrooms))
        .route("/admin/students", post(routes::admin::create_student))
        .route(
            "/admin/students/{id}/guardians",
            put(routes::admin::replace_student_guardians),
        )
        .route("/admin/audit-logs", get(routes::admin::list_audit_logs));

    // Note: keep multipart upload limit slightly above MAX_UPLOAD_BYTES (10MB default + overhead)
    let body_limit = state.config.max_upload_bytes.saturating_add(1024 * 1024);

    Router::new()
        .route("/health", get(routes::health::health_check))
        .nest("/api/v1", api)
        .layer(DefaultBodyLimit::max(body_limit))
        .layer(cors)
        .layer(TraceLayer::new_for_http())
        .layer(middleware::from_fn(request_id_middleware))
        .with_state(state)
}
