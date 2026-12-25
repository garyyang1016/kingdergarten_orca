use std::collections::{HashMap, HashSet};
use std::sync::{Arc, RwLock};
use tokio::sync::mpsc;
use uuid::Uuid;

pub type ConnId = Uuid;
pub type OutboundSender = mpsc::UnboundedSender<String>;

struct ConnMeta {
    user_id: Uuid,
    tx: OutboundSender,
    threads: HashSet<Uuid>,
}

struct HubState {
    conns: HashMap<ConnId, ConnMeta>,
    user_rooms: HashMap<Uuid, HashSet<ConnId>>,
    thread_rooms: HashMap<Uuid, HashSet<ConnId>>,
}

/// Thread-safe WebSocket room hub supporting `user:{user_id}` and `thread:{student_id}` rooms.
/// Automatically cleans up all room indices on disconnect to prevent leaks.
#[derive(Clone, Default)]
pub struct WsHub {
    inner: Arc<RwLock<HubState>>,
}

impl Default for HubState {
    fn default() -> Self {
        Self {
            conns: HashMap::new(),
            user_rooms: HashMap::new(),
            thread_rooms: HashMap::new(),
        }
    }
}

impl WsHub {
    pub fn new() -> Self {
        Self::default()
    }

    /// Registers a connection and auto-subscribes it to `user:{user_id}`.
    pub fn register(&self, conn_id: ConnId, user_id: Uuid, tx: OutboundSender) {
        let mut st = self.inner.write().expect("ws hub poisoned");
        st.conns.insert(
            conn_id,
            ConnMeta {
                user_id,
                tx,
                threads: HashSet::new(),
            },
        );
        st.user_rooms.entry(user_id).or_default().insert(conn_id);
    }

    /// Removes a connection from all rooms and returns `(user_id, previously_subscribed_threads)`
    /// plus whether that user still has any other active connection in each thread room.
    pub fn unregister(&self, conn_id: ConnId) -> Option<(Uuid, Vec<Uuid>)> {
        let mut st = self.inner.write().expect("ws hub poisoned");
        let meta = st.conns.remove(&conn_id)?;
        let user_id = meta.user_id;

        if let Some(set) = st.user_rooms.get_mut(&user_id) {
            set.remove(&conn_id);
            if set.is_empty() {
                st.user_rooms.remove(&user_id);
            }
        }

        let mut went_offline = Vec::new();
        for sid in meta.threads {
            let mut remove_room = false;
            let mut remaining_cids = Vec::new();
            if let Some(set) = st.thread_rooms.get_mut(&sid) {
                set.remove(&conn_id);
                if set.is_empty() {
                    remove_room = true;
                } else {
                    remaining_cids.extend(set.iter().copied());
                }
            }
            if remove_room {
                st.thread_rooms.remove(&sid);
            }
            let still_present = remaining_cids
                .iter()
                .any(|cid| st.conns.get(cid).map(|m| m.user_id == user_id).unwrap_or(false));
            if !still_present {
                went_offline.push(sid);
            }
        }
        Some((user_id, went_offline))
    }

    /// Subscribes a connection to `thread:{student_id}`. Returns `true` if user wasn't already online in the thread.
    pub fn subscribe_thread(&self, conn_id: ConnId, student_id: Uuid) -> bool {
        let mut st = self.inner.write().expect("ws hub poisoned");
        let Some(user_id) = st.conns.get(&conn_id).map(|m| m.user_id) else {
            return false;
        };
        let was_online = st
            .thread_rooms
            .get(&student_id)
            .map(|set| {
                set.iter()
                    .any(|cid| st.conns.get(cid).map(|m| m.user_id == user_id).unwrap_or(false))
            })
            .unwrap_or(false);

        if let Some(meta) = st.conns.get_mut(&conn_id) {
            meta.threads.insert(student_id);
        }
        st.thread_rooms
            .entry(student_id)
            .or_default()
            .insert(conn_id);
        !was_online
    }

    /// Unsubscribes a connection from `thread:{student_id}`. Returns `true` if user is no longer in the thread.
    pub fn unsubscribe_thread(&self, conn_id: ConnId, student_id: Uuid) -> bool {
        let mut st = self.inner.write().expect("ws hub poisoned");
        let Some(user_id) = st.conns.get(&conn_id).map(|m| m.user_id) else {
            return false;
        };
        if let Some(meta) = st.conns.get_mut(&conn_id) {
            meta.threads.remove(&student_id);
        }
        let mut remove_room = false;
        let mut remaining_cids = Vec::new();
        if let Some(set) = st.thread_rooms.get_mut(&student_id) {
            set.remove(&conn_id);
            if set.is_empty() {
                remove_room = true;
            } else {
                remaining_cids.extend(set.iter().copied());
            }
        }
        if remove_room {
            st.thread_rooms.remove(&student_id);
        }
        let still_present = remaining_cids
            .iter()
            .any(|cid| st.conns.get(cid).map(|m| m.user_id == user_id).unwrap_or(false));
        !still_present
    }

    /// Revokes a specific user's subscriptions to a thread (e.g., when unassigned from a classroom/student).
    pub fn revoke_user_from_thread(&self, user_id: Uuid, student_id: Uuid) {
        let mut st = self.inner.write().expect("ws hub poisoned");
        let cids: Vec<ConnId> = st
            .user_rooms
            .get(&user_id)
            .map(|s| s.iter().copied().collect())
            .unwrap_or_default();
        for cid in cids {
            if let Some(meta) = st.conns.get_mut(&cid) {
                meta.threads.remove(&student_id);
            }
            if let Some(set) = st.thread_rooms.get_mut(&student_id) {
                set.remove(&cid);
                if set.is_empty() {
                    st.thread_rooms.remove(&student_id);
                }
            }
        }
    }

    /// Sends a serialized event frame to all active connections for a user (`user:{user_id}`).
    pub fn send_to_user(&self, user_id: Uuid, payload: &str) {
        let st = self.inner.read().expect("ws hub poisoned");
        if let Some(cids) = st.user_rooms.get(&user_id) {
            for cid in cids {
                if let Some(meta) = st.conns.get(cid) {
                    let _ = meta.tx.send(payload.to_string());
                }
            }
        }
    }

    /// Broadcasts a serialized event frame to all connections subscribed to `thread:{student_id}`,
    /// optionally excluding a connection ID (e.g. sender) or a user ID.
    pub fn broadcast_to_thread(
        &self,
        student_id: Uuid,
        payload: &str,
        exclude_conn: Option<ConnId>,
    ) {
        let st = self.inner.read().expect("ws hub poisoned");
        if let Some(cids) = st.thread_rooms.get(&student_id) {
            for cid in cids {
                if exclude_conn == Some(*cid) {
                    continue;
                }
                if let Some(meta) = st.conns.get(cid) {
                    let _ = meta.tx.send(payload.to_string());
                }
            }
        }
    }

    /// Checks whether a given connection is currently subscribed to `thread:{student_id}`.
    pub fn is_subscribed(&self, conn_id: ConnId, student_id: Uuid) -> bool {
        let st = self.inner.read().expect("ws hub poisoned");
        st.conns
            .get(&conn_id)
            .map(|m| m.threads.contains(&student_id))
            .unwrap_or(false)
    }

    /// Returns total active connection count (for diagnostics/tests).
    pub fn active_connections(&self) -> usize {
        self.inner.read().expect("ws hub poisoned").conns.len()
    }
}
