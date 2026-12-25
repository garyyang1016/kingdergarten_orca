use std::collections::{HashMap, VecDeque};
use std::sync::Mutex;
use std::time::{Duration, Instant};

/// Lightweight in-memory sliding-window rate limiter keyed by scope + client identifier.
pub struct RateLimiter {
    inner: Mutex<HashMap<String, VecDeque<Instant>>>,
}

impl RateLimiter {
    pub fn new() -> Self {
        Self {
            inner: Mutex::new(HashMap::new()),
        }
    }

    /// Returns `true` if allowed, `false` if rate limit exceeded.
    pub fn check(&self, key: &str, max_requests: usize, window: Duration) -> bool {
        let now = Instant::now();
        let cutoff = now.checked_sub(window).unwrap_or(now);

        let mut map = self.inner.lock().expect("rate limiter mutex poisoned");
        // Opportunistic pruning if map grows large
        if map.len() > 4096 {
            map.retain(|_, q| q.back().map(|t| *t >= cutoff).unwrap_or(false));
        }

        let bucket = map.entry(key.to_string()).or_default();
        while let Some(front) = bucket.front() {
            if *front < cutoff {
                bucket.pop_front();
            } else {
                break;
            }
        }

        if bucket.len() >= max_requests {
            return false;
        }
        bucket.push_back(now);
        true
    }
}

impl Default for RateLimiter {
    fn default() -> Self {
        Self::new()
    }
}
