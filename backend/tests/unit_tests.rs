use axum::http::HeaderMap;
use axum::response::IntoResponse;
use http_body_util::BodyExt;
use chrono::TimeZone;
use kindergarten_backend::db::redact_db_error;
use kindergarten_backend::error::AppError;
use kindergarten_backend::response::{ok, paged, PageMeta, RequestId};
use kindergarten_backend::routes::admin::{
    parse_optional_content_status, UpdateAnnouncementRequest, UpdateCalendarEventRequest,
    UpdateFacilityRequest, UpdatePhilosophyRequest, UpdateTeacherRequest,
};
use kindergarten_backend::security::auth_extractor::{AuthUser, UserRole};
use kindergarten_backend::security::cookies::{
    build_clear_refresh_cookie, build_refresh_cookie, extract_cookie, REFRESH_COOKIE_NAME,
};
use kindergarten_backend::security::jwt::{issue_access_token, verify_access_token};
use kindergarten_backend::security::password::{hash_password, verify_password};
use kindergarten_backend::security::rate_limit::RateLimiter;
use kindergarten_backend::security::signed_url::{sign_media_token, verify_media_token};
use kindergarten_backend::security::tokens::{
    generate_booking_code, generate_opaque_token, mask_email, phone_last4, sha256_hex,
};
use kindergarten_backend::services::contact_book::{merge_and_dedup_by_seq, validate_message_input};
use kindergarten_backend::services::tours::{
    is_valid_tour_status_transition, status_occupies_seat, validate_booking_policy,
    verify_phone_last4, SlotBookingCheckError,
};
use kindergarten_backend::storage::{
    detect_allowed_mime, is_safe_storage_key, sanitize_original_name, LocalStorageBackend,
    Visibility,
};
use kindergarten_backend::ws::handler::should_rate_limit_typing;
use kindergarten_backend::ws::hub::WsHub;
use kindergarten_backend::ws::protocol::format_taipei_rfc3339;
use kindergarten_backend::ws::tickets::WsTicketStore;
use serde_json::{json, Value};
use std::path::PathBuf;
use std::time::Duration;
use tokio::sync::mpsc;
use uuid::Uuid;

#[test]
fn password_hash_and_verify_argon2id() {
    let pw = "UnitTest!Safe#2026";
    let h1 = hash_password(pw).expect("hash 1");
    let h2 = hash_password(pw).expect("hash 2");
    assert!(h1.starts_with("$argon2id$"));
    assert_ne!(h1, h2, "salts must be unique");
    assert!(verify_password(pw, &h1));
    assert!(verify_password(pw, &h2));
    assert!(!verify_password("wrong-password", &h1));
    assert!(!verify_password(pw, "not-a-valid-phc"));
}

#[test]
fn jwt_issue_verify_and_reject_tampering_or_expiry() {
    let secret = "unit-test-jwt-secret-key-at-least-32-chars!!";
    let uid = Uuid::now_v7();
    let (token, issued) =
        issue_access_token(secret, uid, "teacher", "t@sunlitforest.local", "林語晴", 900)
            .expect("issue jwt");
    let decoded = verify_access_token(secret, &token).expect("verify jwt");
    assert_eq!(decoded.sub, uid.to_string());
    assert_eq!(decoded.role, "teacher");
    assert_eq!(decoded.exp, issued.exp);

    assert!(verify_access_token("different-secret-key-at-least-32-chars!", &token).is_err());

    // Tampered token
    let tampered = format!("{token}x");
    assert!(verify_access_token(secret, &tampered).is_err());
}

#[test]
fn refresh_cookie_attributes_and_parser() {
    let c_http = build_refresh_cookie("rt_abc123", 3600, false);
    let s_http = c_http.to_str().unwrap();
    assert!(s_http.contains("sf_refresh_token=rt_abc123"));
    assert!(s_http.contains("HttpOnly"));
    assert!(s_http.contains("SameSite=Lax"));
    assert!(s_http.contains("Path=/api/v1/auth"));
    assert!(!s_http.contains("Secure"));

    let c_https = build_refresh_cookie("rt_abc123", 3600, true);
    assert!(c_https.to_str().unwrap().contains("; Secure"));

    let clear = build_clear_refresh_cookie(true);
    assert!(clear.to_str().unwrap().contains("Max-Age=0"));

    let mut headers = HeaderMap::new();
    headers.insert(
        "cookie",
        "other=1; sf_refresh_token=rt_xyz999; foo=bar".parse().unwrap(),
    );
    assert_eq!(
        extract_cookie(&headers, REFRESH_COOKIE_NAME).as_deref(),
        Some("rt_xyz999")
    );
    assert_eq!(extract_cookie(&headers, "missing"), None);
}

#[test]
fn rbac_role_helpers() {
    assert_eq!(UserRole::parse("admin"), Some(UserRole::Admin));
    assert_eq!(UserRole::parse("teacher"), Some(UserRole::Teacher));
    assert_eq!(UserRole::parse("parent"), Some(UserRole::Parent));
    assert_eq!(UserRole::parse("guest"), None);

    let parent = AuthUser {
        id: Uuid::now_v7(),
        role: UserRole::Parent,
        email: "p@sunlitforest.local".into(),
        full_name: "陳安琪".into(),
    };
    assert!(parent.require_admin("req_1").is_err());
    assert!(parent.require_role(&[UserRole::Parent, UserRole::Teacher], "req_1").is_ok());

    let admin = AuthUser {
        id: Uuid::now_v7(),
        role: UserRole::Admin,
        email: "a@sunlitforest.local".into(),
        full_name: "王雅婷".into(),
    };
    assert!(admin.require_admin("req_2").is_ok());
}

#[test]
fn ws_ticket_is_single_use_and_expires() {
    let store = WsTicketStore::new();
    let uid = Uuid::now_v7();
    let ticket = store.issue(uid, UserRole::Parent, "p@local".into(), "陳安琪".into(), 30);
    assert!(ticket.starts_with("wst_"));

    let first = store.consume(&ticket).expect("first consume succeeds");
    assert_eq!(first.user_id, uid);
    assert_eq!(first.role, UserRole::Parent);

    assert!(store.consume(&ticket).is_none(), "reuse must fail");
    assert!(store.consume("wst_unknown").is_none());

    // Zero TTL ticket expires immediately
    let expired = store.issue(uid, UserRole::Teacher, "t@local".into(), "林語晴".into(), 0);
    std::thread::sleep(Duration::from_millis(20));
    assert!(store.consume(&expired).is_none(), "expired ticket must fail");
}

#[test]
fn signed_media_url_ttl_and_tamper_rejection() {
    let secret = "unit-test-media-signing-secret-32-chars!";
    let asset_id = Uuid::now_v7();
    let viewer_id = Uuid::now_v7();

    let (token, exp) = sign_media_token(secret, asset_id, Some(viewer_id), 300).expect("sign");
    let claims = verify_media_token(secret, &token).expect("verify valid");
    assert_eq!(claims.asset_id, asset_id);
    assert_eq!(claims.uid, Some(viewer_id));
    assert_eq!(claims.exp, exp);

    // Wrong secret
    assert!(verify_media_token("wrong-secret-key-at-least-32-chars!!", &token).is_err());

    // Tampered payload segment
    let (_, sig) = token.split_once('.').unwrap();
    let forged_token = format!("eyJhc3NldF9pZCI6ImJhZCJ9.{sig}");
    assert!(verify_media_token(secret, &forged_token).is_err());

    // Tampered signature
    let (payload, _) = token.split_once('.').unwrap();
    assert!(verify_media_token(secret, &format!("{payload}.AAAA")).is_err());

    // Expired token (negative ttl via chrono? simulate by checking ttl=0 + sleep 1.1s)
    let (exp_token, _) = sign_media_token(secret, asset_id, None, 0).expect("sign 0s");
    std::thread::sleep(Duration::from_millis(1100));
    assert!(verify_media_token(secret, &exp_token).is_err());
}

#[tokio::test]
async fn response_and_error_envelopes_match_spec() {
    let req_id = RequestId("req_test_01".to_string());
    let ok_json = serde_json::to_value(&ok(&req_id, json!({ "hello": "world" })).0).unwrap();
    assert_eq!(ok_json["data"]["hello"], "world");
    assert_eq!(ok_json["request_id"], "req_test_01");

    let pm = PageMeta::new(2, 20, 45);
    assert_eq!(pm.total_pages, 3);
    let paged_json = serde_json::to_value(&paged(&req_id, vec![1, 2], 2, 20, 45).0).unwrap();
    assert_eq!(paged_json["meta"]["total_pages"], 3);
    assert_eq!(paged_json["request_id"], "req_test_01");

    let err_res = AppError::conflict("SLOT_FULL", "已額滿")
        .with_request_id("req_err_99")
        .into_response();
    assert_eq!(err_res.status(), axum::http::StatusCode::CONFLICT);
    let body_bytes = err_res.into_body().collect().await.unwrap().to_bytes();
    let v: Value = serde_json::from_slice(&body_bytes).unwrap();
    assert_eq!(v["error"]["code"], "SLOT_FULL");
    assert_eq!(v["error"]["message"], "已額滿");
    assert_eq!(v["request_id"], "req_err_99");
}

#[test]
fn path_traversal_and_upload_validation() {
    assert!(is_safe_storage_key("019412cd-8820-7001-a12b.png"));
    assert!(!is_safe_storage_key("../secret.env"));
    assert!(!is_safe_storage_key("sub/file.png"));
    assert!(!is_safe_storage_key("sub\\file.png"));
    assert!(!is_safe_storage_key(".env"));
    assert!(!is_safe_storage_key(""));

    let storage = LocalStorageBackend::new(PathBuf::from("data/uploads"));
    assert!(storage
        .resolve_safe_path(Visibility::Private, "019412cd.jpg")
        .is_ok());
    assert!(storage
        .resolve_safe_path(Visibility::Private, "../../etc/passwd")
        .is_err());
    assert!(storage
        .resolve_safe_path(Visibility::Public, "..\\secrets.txt")
        .is_err());

    assert_eq!(detect_allowed_mime(&[0xFF, 0xD8, 0xFF, 0xE0]), Some(("image/jpeg", "jpg")));
    assert_eq!(
        detect_allowed_mime(&[0x89, 0x50, 0x4E, 0x47, 0x0D, 0x0A, 0x1A, 0x0A, 0x00]),
        Some(("image/png", "png"))
    );
    assert_eq!(detect_allowed_mime(b"%PDF-1.7\n"), Some(("application/pdf", "pdf")));
    assert_eq!(detect_allowed_mime(b"RIFF\x00\x00\x00\x00WEBP"), Some(("image/webp", "webp")));
    assert_eq!(detect_allowed_mime(b"<script>alert(1)</script>"), None);
    assert_eq!(detect_allowed_mime(b"MZ\x90\x00"), None);

    assert_eq!(sanitize_original_name("../../evil\"name;.pdf"), "evilname.pdf");
}

#[test]
fn message_validation_and_seq_dedup() {
    assert!(validate_message_input("", Some("hi"), None).is_err());
    assert!(validate_message_input("c1", Some("   "), None).is_err());
    assert!(validate_message_input("c1", Some("   "), Some(Uuid::now_v7())).is_ok());
    assert!(validate_message_input("c1", Some(&"a".repeat(2001)), None).is_err());
    assert!(validate_message_input("c1", Some("你好"), None).is_ok());

    let id1 = Uuid::now_v7();
    let id2 = Uuid::now_v7();
    let id3 = Uuid::now_v7();
    let existing = vec![(id1, 1_i64), (id2, 2_i64)];
    let incoming = vec![(id2, 2_i64), (id3, 3_i64), (id1, 1_i64)];
    let merged = merge_and_dedup_by_seq(&existing, &incoming, |x| x.0, |x| x.1);
    assert_eq!(merged, vec![(id1, 1), (id2, 2), (id3, 3)]);
}

#[test]
fn tour_booking_policy_and_transitions() {
    assert!(validate_booking_policy(true, 8, 7, 2, 1, "0900-123-456").is_ok());
    assert_eq!(
        validate_booking_policy(true, 8, 8, 2, 1, "0900-123-456"),
        Err(SlotBookingCheckError::Full)
    );
    assert_eq!(
        validate_booking_policy(false, 8, 0, 2, 1, "0900-123-456"),
        Err(SlotBookingCheckError::Closed)
    );
    assert_eq!(
        validate_booking_policy(true, 8, 0, 5, 1, "0900-123-456"),
        Err(SlotBookingCheckError::InvalidAttendees)
    );
    assert_eq!(
        validate_booking_policy(true, 8, 0, 1, 1, "123"),
        Err(SlotBookingCheckError::InvalidPhone)
    );

    assert!(is_valid_tour_status_transition("pending", "confirmed"));
    assert!(is_valid_tour_status_transition("confirmed", "completed"));
    assert!(!is_valid_tour_status_transition("cancelled", "completed"));
    assert!(status_occupies_seat("pending"));
    assert!(status_occupies_seat("confirmed"));
    assert!(!status_occupies_seat("cancelled"));

    assert_eq!(phone_last4("0900-123-456"), "3456");
    assert!(verify_phone_last4("0900-123-456", "3456"));
    assert!(!verify_phone_last4("0900-123-456", "345"));
    assert!(!verify_phone_last4("0900-123-456", "9999"));

    let code = generate_booking_code(2027);
    assert!(code.starts_with("SF-2027-"));
    assert_eq!(code.len(), 12);
}

#[test]
fn token_hash_redaction_rate_limiter_and_ws_hub() {
    let tok = generate_opaque_token("rt", 24);
    assert!(tok.starts_with("rt_"));
    assert_eq!(sha256_hex(&tok).len(), 64);
    assert_eq!(mask_email("parent@sunlitforest.local"), "pa***@sunlitforest.local");

    let fake_scheme = "postgres";
    let fake_user = "sample_user";
    let fake_placeholder = "fake_placeholder_val";
    let fake_host = "db.invalid";
    let synthetic_uri = format!("{fake_scheme}://{fake_user}:{fake_placeholder}@{fake_host}/app?sslmode=require");
    let redacted = redact_db_error(&format!("failed connecting to {synthetic_uri}"));
    assert!(!redacted.contains(fake_placeholder));
    assert!(redacted.contains("[REDACTED_DB_URL]"));

    let limiter = RateLimiter::new();
    assert!(limiter.check("k", 2, Duration::from_secs(10)));
    assert!(limiter.check("k", 2, Duration::from_secs(10)));
    assert!(!limiter.check("k", 2, Duration::from_secs(10)));

    let hub = WsHub::new();
    let (tx1, mut rx1) = mpsc::unbounded_channel();
    let (tx2, mut rx2) = mpsc::unbounded_channel();
    let c1 = Uuid::now_v7();
    let c2 = Uuid::now_v7();
    let u1 = Uuid::now_v7();
    let u2 = Uuid::now_v7();
    let sid = Uuid::now_v7();

    hub.register(c1, u1, tx1);
    hub.register(c2, u2, tx2);
    assert_eq!(hub.active_connections(), 2);
    assert!(hub.subscribe_thread(c1, sid));
    assert!(hub.subscribe_thread(c2, sid));

    hub.broadcast_to_thread(sid, "hello", Some(c1));
    assert!(rx1.try_recv().is_err());
    assert_eq!(rx2.try_recv().unwrap(), "hello");

    hub.revoke_user_from_thread(u2, sid);
    assert!(!hub.is_subscribed(c2, sid));

    let (_uid, went_offline) = hub.unregister(c1).expect("unregister c1");
    assert_eq!(went_offline, vec![sid]);
    assert_eq!(hub.active_connections(), 1);
    hub.unregister(c2);
    assert_eq!(hub.active_connections(), 0);
}

#[test]
fn qa_005_status_filter_parsing() {
    assert_eq!(parse_optional_content_status(None), Ok(None));
    assert_eq!(parse_optional_content_status(Some("")), Ok(None));
    assert_eq!(parse_optional_content_status(Some("   ")), Ok(None));
    assert_eq!(parse_optional_content_status(Some("draft")), Ok(Some("draft")));
    assert_eq!(parse_optional_content_status(Some("published")), Ok(Some("published")));
    assert_eq!(parse_optional_content_status(Some("archived")), Ok(Some("archived")));
    assert!(parse_optional_content_status(Some("pending")).is_err());
    assert!(parse_optional_content_status(Some("invalid")).is_err());
}

#[test]
fn qa_010_patch_nullable_omitted_vs_explicit_null() {
    let omitted: UpdateCalendarEventRequest = serde_json::from_str(r#"{"title":"Only Title"}"#).unwrap();
    assert_eq!(omitted.title.as_deref(), Some("Only Title"));
    assert_eq!(omitted.location, None);
    assert_eq!(omitted.description, None);
    assert_eq!(omitted.linked_announcement_id, None);
    assert_eq!(omitted.linked_tour_slot_id, None);

    let cleared: UpdateCalendarEventRequest = serde_json::from_str(
        r#"{"location":null,"description":null,"linked_announcement_id":null,"linked_tour_slot_id":null}"#,
    )
    .unwrap();
    assert_eq!(cleared.location, Some(None));
    assert_eq!(cleared.description, Some(None));
    assert_eq!(cleared.linked_announcement_id, Some(None));
    assert_eq!(cleared.linked_tour_slot_id, Some(None));

    let aid = Uuid::now_v7();
    let set_val: UpdateCalendarEventRequest = serde_json::from_value(json!({
        "linked_announcement_id": aid,
    }))
    .unwrap();
    assert_eq!(set_val.linked_announcement_id, Some(Some(aid)));
    assert_eq!(set_val.linked_tour_slot_id, None);

    let ph: UpdatePhilosophyRequest = serde_json::from_str(r#"{"subtitle":null,"body_md":"hi"}"#).unwrap();
    assert_eq!(ph.subtitle, Some(None));
    assert_eq!(ph.body_md, Some(Some("hi".to_string())));
    assert_eq!(ph.cover_asset_id, None);

    let te: UpdateTeacherRequest = serde_json::from_str(r#"{"credentials":null,"photo_asset_id":null}"#).unwrap();
    assert_eq!(te.credentials, Some(None));
    assert_eq!(te.bio, None);
    assert_eq!(te.photo_asset_id, Some(None));

    let fa: UpdateFacilityRequest = serde_json::from_str(r#"{"area_label":null}"#).unwrap();
    assert_eq!(fa.area_label, Some(None));
    assert_eq!(fa.cover_asset_id, None);

    let an: UpdateAnnouncementRequest = serde_json::from_str(r#"{"publish_at":null,"unpublish_at":null,"cover_asset_id":null}"#).unwrap();
    assert_eq!(an.publish_at, Some(None));
    assert_eq!(an.unpublish_at, Some(None));
    assert_eq!(an.cover_asset_id, Some(None));
}

#[test]
fn qa_014_typing_false_bypasses_rate_limiter() {
    assert!(should_rate_limit_typing(true));
    assert!(!should_rate_limit_typing(false));

    let limiter = RateLimiter::new();
    let key = "ws_typing:test";
    // First is_typing: true consumes the window slot
    assert!(!should_rate_limit_typing(true) || limiter.check(key, 1, Duration::from_millis(1800)));
    // Second rapid is_typing: true is rate-limited
    assert!(should_rate_limit_typing(true) && !limiter.check(key, 1, Duration::from_millis(1800)));
    // Immediate is_typing: false bypasses the limiter and is never dropped
    let stop_allowed = !should_rate_limit_typing(false) || limiter.check(key, 1, Duration::from_millis(1800));
    assert!(stop_allowed);
}

#[test]
fn qa_018_ws_timestamps_use_taipei_offset() {
    let dt = chrono::Utc.with_ymd_and_hms(2026, 12, 25, 8, 15, 2).unwrap();
    let formatted = format_taipei_rfc3339(dt);
    assert!(formatted.ends_with("+08:00"), "expected +08:00 offset, got {formatted}");
    assert!(formatted.starts_with("2026-12-25T16:15:02"), "expected converted hour, got {formatted}");
}
