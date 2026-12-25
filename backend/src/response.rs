use axum::extract::Request;
use axum::http::{header::HeaderName, HeaderValue, StatusCode};
use axum::middleware::Next;
use axum::response::Response;
use axum::Json;
use serde::Serialize;
use serde_json::Value;
use uuid::Uuid;

pub const REQUEST_ID_HEADER: &str = "x-request-id";

#[derive(Clone, Debug)]
pub struct RequestId(pub String);

#[derive(Debug, Serialize)]
pub struct ApiEnvelope<T: Serialize> {
    pub data: T,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub meta: Option<Value>,
    pub request_id: String,
}

#[derive(Debug, Serialize, Clone)]
pub struct PageMeta {
    pub page: i64,
    pub page_size: i64,
    pub total: i64,
    pub total_pages: i64,
}

impl PageMeta {
    pub fn new(page: i64, page_size: i64, total: i64) -> Self {
        let safe_size = page_size.max(1);
        let total_pages = if total <= 0 {
            0
        } else {
            (total + safe_size - 1) / safe_size
        };
        Self {
            page: page.max(1),
            page_size: safe_size,
            total: total.max(0),
            total_pages,
        }
    }
}

#[derive(Debug, Serialize)]
pub struct PagedEnvelope<T: Serialize> {
    pub data: Vec<T>,
    pub meta: PageMeta,
    pub request_id: String,
}

pub fn ok<T: Serialize>(req_id: &RequestId, data: T) -> Json<ApiEnvelope<T>> {
    Json(ApiEnvelope {
        data,
        meta: None,
        request_id: req_id.0.clone(),
    })
}

pub fn ok_with_meta<T: Serialize>(
    req_id: &RequestId,
    data: T,
    meta: Value,
) -> Json<ApiEnvelope<T>> {
    Json(ApiEnvelope {
        data,
        meta: Some(meta),
        request_id: req_id.0.clone(),
    })
}

pub fn created<T: Serialize>(req_id: &RequestId, data: T) -> (StatusCode, Json<ApiEnvelope<T>>) {
    (StatusCode::CREATED, ok(req_id, data))
}

pub fn paged<T: Serialize>(
    req_id: &RequestId,
    data: Vec<T>,
    page: i64,
    page_size: i64,
    total: i64,
) -> Json<PagedEnvelope<T>> {
    Json(PagedEnvelope {
        data,
        meta: PageMeta::new(page, page_size, total),
        request_id: req_id.0.clone(),
    })
}

pub async fn request_id_middleware(mut req: Request, next: Next) -> Response {
    let incoming = req
        .headers()
        .get(REQUEST_ID_HEADER)
        .and_then(|v| v.to_str().ok())
        .map(str::trim)
        .filter(|s| {
            !s.is_empty()
                && s.len() <= 64
                && s.chars()
                    .all(|c| c.is_ascii_alphanumeric() || c == '-' || c == '_')
        })
        .map(ToOwned::to_owned);

    let id = incoming.unwrap_or_else(|| format!("req_{}", Uuid::now_v7()));
    req.extensions_mut().insert(RequestId(id.clone()));

    let mut res = next.run(req).await;
    if let Ok(val) = HeaderValue::from_str(&id) {
        res.headers_mut()
            .insert(HeaderName::from_static(REQUEST_ID_HEADER), val);
    }
    res
}

pub fn sanitize_pagination(page: Option<i64>, page_size: Option<i64>) -> (i64, i64, i64) {
    let p = page.unwrap_or(1).max(1);
    let ps = page_size.unwrap_or(20).clamp(1, 100);
    let offset = (p - 1).saturating_mul(ps);
    (p, ps, offset)
}
