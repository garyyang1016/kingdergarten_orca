use std::collections::HashMap;
use std::sync::Mutex;
use std::time::{Duration, Instant};
use uuid::Uuid;

use crate::security::auth_extractor::UserRole;
use crate::security::tokens::generate_opaque_token;

#[derive(Debug, Clone)]
pub struct TicketEntry {
    pub user_id: Uuid,
    pub role: UserRole,
    pub email: String,
    pub full_name: String,
    pub expires_at: Instant,
}

/// Thread-safe, single-use, short-lived opaque WebSocket ticket store.
/// Replaceable with Redis in multi-instance deployments.
pub struct WsTicketStore {
    inner: Mutex<HashMap<String, TicketEntry>>,
}

impl WsTicketStore {
    pub fn new() -> Self {
        Self {
            inner: Mutex::new(HashMap::new()),
        }
    }

    /// Issues an opaque single-use ticket valid for `ttl_sec`.
    pub fn issue(
        &self,
        user_id: Uuid,
        role: UserRole,
        email: String,
        full_name: String,
        ttl_sec: u64,
    ) -> String {
        let ticket = generate_opaque_token("wst", 24);
        let now = Instant::now();
        let entry = TicketEntry {
            user_id,
            role,
            email,
            full_name,
            expires_at: now + Duration::from_secs(ttl_sec),
        };
        let mut map = self.inner.lock().expect("ws ticket store poisoned");
        map.retain(|_, v| v.expires_at > now);
        map.insert(ticket.clone(), entry);
        ticket
    }

    /// Atomically consumes a ticket. Returns `None` if unknown, already used, or expired.
    pub fn consume(&self, ticket: &str) -> Option<TicketEntry> {
        let now = Instant::now();
        let mut map = self.inner.lock().expect("ws ticket store poisoned");
        map.retain(|_, v| v.expires_at > now);
        let entry = map.remove(ticket)?;
        if entry.expires_at > now {
            Some(entry)
        } else {
            None
        }
    }
}

impl Default for WsTicketStore {
    fn default() -> Self {
        Self::new()
    }
}
