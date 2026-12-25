use base64::engine::general_purpose::URL_SAFE_NO_PAD;
use base64::Engine;
use chrono::Utc;
use hmac::{Hmac, Mac};
use serde::{Deserialize, Serialize};
use sha2::Sha256;
use uuid::Uuid;

type HmacSha256 = Hmac<Sha256>;

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
pub struct SignedMediaClaims {
    pub asset_id: Uuid,
    pub exp: i64,
    pub uid: Option<Uuid>,
}

/// Signs a short-lived private media access token using HMAC-SHA256.
pub fn sign_media_token(
    secret: &str,
    asset_id: Uuid,
    viewer_id: Option<Uuid>,
    ttl_sec: u64,
) -> Result<(String, i64), String> {
    let exp = Utc::now().timestamp() + ttl_sec as i64;
    let claims = SignedMediaClaims {
        asset_id,
        exp,
        uid: viewer_id,
    };
    let payload_bytes = serde_json::to_vec(&claims).map_err(|e| e.to_string())?;
    let payload_b64 = URL_SAFE_NO_PAD.encode(payload_bytes);

    let mut mac =
        HmacSha256::new_from_slice(secret.as_bytes()).map_err(|e| e.to_string())?;
    mac.update(payload_b64.as_bytes());
    let sig_b64 = URL_SAFE_NO_PAD.encode(mac.finalize().into_bytes());

    Ok((format!("{payload_b64}.{sig_b64}"), exp))
}

/// Verifies signature (constant-time via `hmac::Mac::verify_slice`) and expiration.
pub fn verify_media_token(secret: &str, token: &str) -> Result<SignedMediaClaims, String> {
    let (payload_b64, sig_b64) = token
        .split_once('.')
        .ok_or_else(|| "malformed token".to_string())?;
    if sig_b64.contains('.') {
        return Err("malformed token".to_string());
    }

    let sig_bytes = URL_SAFE_NO_PAD
        .decode(sig_b64.as_bytes())
        .map_err(|_| "invalid signature encoding".to_string())?;

    let mut mac =
        HmacSha256::new_from_slice(secret.as_bytes()).map_err(|e| e.to_string())?;
    mac.update(payload_b64.as_bytes());
    mac.verify_slice(&sig_bytes)
        .map_err(|_| "invalid signature".to_string())?;

    let payload_bytes = URL_SAFE_NO_PAD
        .decode(payload_b64.as_bytes())
        .map_err(|_| "invalid payload encoding".to_string())?;
    let claims: SignedMediaClaims =
        serde_json::from_slice(&payload_bytes).map_err(|_| "invalid payload".to_string())?;

    let now = Utc::now().timestamp();
    if claims.exp < now {
        return Err("token expired".to_string());
    }
    Ok(claims)
}
