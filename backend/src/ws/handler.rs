use axum::extract::ws::{Message, WebSocket, WebSocketUpgrade};
use axum::extract::{FromRequestParts, Query, Request, State};
use axum::http::StatusCode;
use axum::response::{IntoResponse, Response};
use futures_util::{SinkExt, StreamExt};
use serde::Deserialize;
use serde_json::json;
use std::sync::Arc;
use std::time::{Duration, Instant};
use tokio::sync::mpsc;
use uuid::Uuid;

use crate::audit::record_audit;
use crate::security::auth_extractor::{can_read_student, UserRole};
use crate::services::contact_book::{mark_thread_read, send_contact_message, SendMessageError};
use crate::ws::protocol::{
    format_taipei_rfc3339, MessageAckData, MessageSendData, PresenceUpdateData, RawClientEnvelope,
    ReadMarkData, ThreadSubscribeData, ThreadUnsubscribeData, TypingUpdateClientData,
    TypingUpdateServerData, WsEnvelope, WsErrorData,
};
use crate::AppState;

/// Returns `true` when a `typing.update` event should be subject to rate limiting.
/// `is_typing: false` bypasses the limiter so stop-typing updates are never dropped.
pub fn should_rate_limit_typing(is_typing: bool) -> bool {
    is_typing
}

const PING_INTERVAL: Duration = Duration::from_secs(25);
const PONG_TIMEOUT: Duration = Duration::from_secs(10);
const MAX_MISSED_PONGS: u8 = 2;

#[derive(Debug, Deserialize)]
pub struct WsConnectQuery {
    pub ticket: Option<String>,
}

/// `GET /api/v1/ws?ticket=<opaque>`
/// Strictly requires a single-use opaque ticket issued by `POST /api/v1/auth/ws-ticket`.
/// Never accepts raw JWT in query parameters.
pub async fn ws_upgrade_handler(
    State(state): State<Arc<AppState>>,
    Query(query): Query<WsConnectQuery>,
    req: Request,
) -> Response {
    let Some(ticket) = query.ticket.as_deref().map(str::trim).filter(|s| !s.is_empty()) else {
        return (StatusCode::UNAUTHORIZED, "missing ws ticket").into_response();
    };
    let Some(entry) = state.ws_tickets.consume(ticket) else {
        return (StatusCode::UNAUTHORIZED, "invalid or expired ws ticket").into_response();
    };

    let (mut parts, _body) = req.into_parts();
    let ws = match WebSocketUpgrade::from_request_parts(&mut parts, &state).await {
        Ok(ws) => ws,
        Err(rej) => return rej.into_response(),
    };

    ws.on_upgrade(move |socket| handle_socket(state, socket, entry.user_id, entry.role, entry.full_name))
}

async fn handle_socket(
    state: Arc<AppState>,
    socket: WebSocket,
    user_id: Uuid,
    role: UserRole,
    full_name: String,
) {
    let conn_id = Uuid::now_v7();
    let (mut ws_tx, mut ws_rx) = socket.split();
    let (out_tx, mut out_rx) = mpsc::unbounded_channel::<String>();

    state.ws_hub.register(conn_id, user_id, out_tx.clone());
    tracing::debug!(%conn_id, %user_id, role = role.as_str(), "ws connected");

    // Control ping/pong channel separated from text payloads
    let (ctrl_tx, mut ctrl_rx) = mpsc::unbounded_channel::<Message>();
    let writer = tokio::spawn(async move {
        loop {
            tokio::select! {
                Some(text) = out_rx.recv() => {
                    if ws_tx.send(Message::Text(text.into())).await.is_err() {
                        break;
                    }
                }
                Some(ctrl) = ctrl_rx.recv() => {
                    if ws_tx.send(ctrl).await.is_err() {
                        break;
                    }
                }
                else => break,
            }
        }
    });

    let mut ping_interval = tokio::time::interval(PING_INTERVAL);
    ping_interval.tick().await; // skip immediate first tick
    let mut awaiting_pong_since: Option<Instant> = None;
    let mut missed_pongs: u8 = 0;

    loop {
        tokio::select! {
            _ = ping_interval.tick() => {
                if let Some(sent_at) = awaiting_pong_since {
                    if sent_at.elapsed() >= PONG_TIMEOUT {
                        missed_pongs += 1;
                        if missed_pongs >= MAX_MISSED_PONGS {
                            tracing::debug!(%conn_id, %user_id, "ws closed due to missed pong heartbeat");
                            break;
                        }
                    }
                }
                awaiting_pong_since = Some(Instant::now());
                if ctrl_tx.send(Message::Ping(Vec::new().into())).is_err() {
                    break;
                }
            }
            maybe_msg = ws_rx.next() => {
                match maybe_msg {
                    Some(Ok(Message::Text(raw_text))) => {
                        dispatch_text_frame(
                            &state,
                            conn_id,
                            user_id,
                            role,
                            &full_name,
                            &out_tx,
                            &raw_text,
                        ).await;
                    }
                    Some(Ok(Message::Pong(_))) => {
                        awaiting_pong_since = None;
                        missed_pongs = 0;
                    }
                    Some(Ok(Message::Ping(bytes))) => {
                        let _ = ctrl_tx.send(Message::Pong(bytes));
                    }
                    Some(Ok(Message::Close(_))) | None => {
                        break;
                    }
                    Some(Ok(Message::Binary(_))) => {
                        send_ws_error(&out_tx, "INVALID_PAYLOAD", "不支援二進位 Frame", None);
                    }
                    Some(Err(err)) => {
                        tracing::debug!(%conn_id, %err, "ws receive error");
                        break;
                    }
                }
            }
        }
    }

    // Cleanup all rooms and broadcast presence.update(offline) for threads where user went offline
    if let Some((uid, offline_threads)) = state.ws_hub.unregister(conn_id) {
        let now_str = crate::ws::protocol::now_taipei_rfc3339();
        for sid in offline_threads {
            let evt = WsEnvelope::server(
                "presence.update",
                PresenceUpdateData {
                    student_id: sid,
                    user_id: uid,
                    online: false,
                    last_seen_at: now_str.clone(),
                },
            );
            if let Ok(payload) = evt.to_json_string() {
                state.ws_hub.broadcast_to_thread(sid, &payload, None);
            }
        }
    }

    drop(out_tx);
    drop(ctrl_tx);
    let _ = writer.await;
    tracing::debug!(%conn_id, %user_id, "ws disconnected");
}

async fn dispatch_text_frame(
    state: &Arc<AppState>,
    conn_id: Uuid,
    user_id: Uuid,
    role: UserRole,
    full_name: &str,
    out_tx: &mpsc::UnboundedSender<String>,
    raw_text: &str,
) {
    let Ok(env) = serde_json::from_str::<RawClientEnvelope>(raw_text) else {
        send_ws_error(out_tx, "INVALID_PAYLOAD", "JSON 格式錯誤", None);
        return;
    };
    let ref_id = if env.event_id.is_empty() {
        None
    } else {
        Some(env.event_id.as_str())
    };

    match env.event_type.as_str() {
        "thread.subscribe" => {
            let Ok(data) = serde_json::from_value::<ThreadSubscribeData>(env.data) else {
                send_ws_error(out_tx, "INVALID_PAYLOAD", "thread.subscribe 欄位錯誤", ref_id);
                return;
            };
            let allowed = can_read_student(&state.pool, user_id, role, data.student_id)
                .await
                .unwrap_or(false);
            if !allowed {
                send_ws_error(
                    out_tx,
                    "FORBIDDEN_THREAD",
                    "您沒有存取此幼生聯絡簿對話的權限",
                    ref_id,
                );
                return;
            }
            if role == UserRole::Admin {
                record_audit(
                    &state.pool,
                    Some(user_id),
                    role.as_str(),
                    "CONTACT_WS_AUDIT_SUBSCRIBE",
                    "students",
                    Some(data.student_id),
                    Some(json!({ "since_seq_id": data.since_seq_id })),
                    None,
                )
                .await;
            }
            let newly_online = state.ws_hub.subscribe_thread(conn_id, data.student_id);
            if newly_online {
                let evt = WsEnvelope::server(
                    "presence.update",
                    PresenceUpdateData {
                        student_id: data.student_id,
                        user_id,
                        online: true,
                        last_seen_at: crate::ws::protocol::now_taipei_rfc3339(),
                    },
                );
                if let Ok(payload) = evt.to_json_string() {
                    state
                        .ws_hub
                        .broadcast_to_thread(data.student_id, &payload, None);
                }
            }
        }
        "thread.unsubscribe" => {
            let Ok(data) = serde_json::from_value::<ThreadUnsubscribeData>(env.data) else {
                send_ws_error(out_tx, "INVALID_PAYLOAD", "thread.unsubscribe 欄位錯誤", ref_id);
                return;
            };
            let went_offline = state.ws_hub.unsubscribe_thread(conn_id, data.student_id);
            if went_offline {
                let evt = WsEnvelope::server(
                    "presence.update",
                    PresenceUpdateData {
                        student_id: data.student_id,
                        user_id,
                        online: false,
                        last_seen_at: crate::ws::protocol::now_taipei_rfc3339(),
                    },
                );
                if let Ok(payload) = evt.to_json_string() {
                    state
                        .ws_hub
                        .broadcast_to_thread(data.student_id, &payload, None);
                }
            }
        }
        "message.send" => {
            if !state
                .rate_limiter
                .check(&format!("ws_msg:{conn_id}"), 10, Duration::from_secs(10))
            {
                send_ws_error(out_tx, "RATE_LIMITED", "發送訊息過於頻繁，請稍後再試", ref_id);
                return;
            }
            let Ok(data) = serde_json::from_value::<MessageSendData>(env.data) else {
                send_ws_error(out_tx, "INVALID_PAYLOAD", "message.send 欄位錯誤", ref_id);
                return;
            };
            if role == UserRole::Admin {
                send_ws_error(
                    out_tx,
                    "READ_ONLY_ROLE",
                    "管理員唯讀監控不可代發對話訊息",
                    ref_id,
                );
                return;
            }
            let allowed = can_read_student(&state.pool, user_id, role, data.student_id)
                .await
                .unwrap_or(false);
            if !allowed {
                send_ws_error(
                    out_tx,
                    "FORBIDDEN_THREAD",
                    "您沒有存取此幼生聯絡簿對話的權限",
                    ref_id,
                );
                return;
            }
            match send_contact_message(
                &state.pool,
                &state.ws_hub,
                data.student_id,
                user_id,
                full_name,
                role,
                &data.client_msg_id,
                data.body.as_deref(),
                data.attachment_asset_id,
                Some(conn_id),
            )
            .await
            {
                Ok(msg) => {
                    let ack = WsEnvelope::server(
                        "message.ack",
                        MessageAckData {
                            client_msg_id: msg.client_msg_id,
                            message_id: msg.message_id,
                            thread_id: msg.thread_id,
                            seq_id: msg.seq_id,
                            created_at: format_taipei_rfc3339(msg.created_at),
                        },
                    );
                    if let Ok(payload) = ack.to_json_string() {
                        let _ = out_tx.send(payload);
                    }
                }
                Err(SendMessageError::ReadOnlyRole) => {
                    send_ws_error(out_tx, "READ_ONLY_ROLE", "管理員唯讀監控不可代發訊息", ref_id);
                }
                Err(SendMessageError::InvalidPayload(m)) => {
                    send_ws_error(out_tx, "INVALID_PAYLOAD", m, ref_id);
                }
                Err(SendMessageError::InvalidAttachment(m)) => {
                    send_ws_error(out_tx, "INVALID_ATTACHMENT", m, ref_id);
                }
                Err(SendMessageError::Db(err)) => {
                    tracing::error!(error = %crate::db::redact_db_error(&err.to_string()), "ws message.send db error");
                    send_ws_error(out_tx, "INTERNAL_ERROR", "訊息儲存失敗，請以相同 client_msg_id 重試", ref_id);
                }
            }
        }
        "typing.update" => {
            let Ok(data) = serde_json::from_value::<TypingUpdateClientData>(env.data) else {
                send_ws_error(out_tx, "INVALID_PAYLOAD", "typing.update 欄位錯誤", ref_id);
                return;
            };
            if should_rate_limit_typing(data.is_typing)
                && !state
                    .rate_limiter
                    .check(&format!("ws_typing:{conn_id}"), 1, Duration::from_millis(1800))
            {
                return;
            }
            if role == UserRole::Admin || !state.ws_hub.is_subscribed(conn_id, data.student_id) {
                return;
            }
            let evt = WsEnvelope::server(
                "typing.update",
                TypingUpdateServerData {
                    student_id: data.student_id,
                    user_id,
                    user_name: full_name.to_string(),
                    is_typing: data.is_typing,
                },
            );
            if let Ok(payload) = evt.to_json_string() {
                state
                    .ws_hub
                    .broadcast_to_thread(data.student_id, &payload, Some(conn_id));
            }
        }
        "read.mark" => {
            let Ok(data) = serde_json::from_value::<ReadMarkData>(env.data) else {
                send_ws_error(out_tx, "INVALID_PAYLOAD", "read.mark 欄位錯誤", ref_id);
                return;
            };
            if role == UserRole::Admin {
                send_ws_error(out_tx, "READ_ONLY_ROLE", "管理員唯讀監控不可標記已讀", ref_id);
                return;
            }
            let allowed = can_read_student(&state.pool, user_id, role, data.student_id)
                .await
                .unwrap_or(false);
            if !allowed {
                send_ws_error(out_tx, "FORBIDDEN_THREAD", "您沒有存取此幼生聯絡簿對話的權限", ref_id);
                return;
            }
            if let Err(err) = mark_thread_read(
                &state.pool,
                &state.ws_hub,
                data.student_id,
                user_id,
                full_name,
                data.up_to_seq_id,
            )
            .await
            {
                tracing::error!(error = %crate::db::redact_db_error(&err.to_string()), "ws read.mark db error");
                send_ws_error(out_tx, "INTERNAL_ERROR", "已讀狀態更新失敗", ref_id);
            }
        }
        _ => {
            send_ws_error(out_tx, "UNKNOWN_EVENT_TYPE", "未定義的 WebSocket 事件類型", ref_id);
        }
    }
}

fn send_ws_error(
    tx: &mpsc::UnboundedSender<String>,
    code: &str,
    message: &str,
    ref_event_id: Option<&str>,
) {
    let evt = WsEnvelope::server(
        "error",
        WsErrorData {
            code: code.to_string(),
            message: message.to_string(),
            ref_event_id: ref_event_id.map(ToOwned::to_owned),
        },
    );
    if let Ok(payload) = evt.to_json_string() {
        let _ = tx.send(payload);
    }
}
