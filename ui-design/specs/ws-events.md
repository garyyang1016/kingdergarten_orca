# WebSocket 即時通訊協定規格（Contact Book Realtime）

> **對齊圖稿**：`05-sasd/websocket-spec-sequence.svg` · `03-contact-book/contact-parent.svg` · `03-contact-book/contact-teacher.svg`  
> **版本**：Phase 1 · v1.1（2026-12-25，對齊正式技術規格）  
> **技術基準**：Rust（`rustc/cargo 1.101.0`，`/backend/`，輕量架構原則）+ PostgreSQL + `sqlx` + 統一 WebSocket 即時通道；純 Web 瀏覽器 RWD（`/frontend/`，無原生 App）。

## 1. 端點與短效 Ticket 握手

- **WebSocket 端點**：`wss://<host>/api/v1/ws?ticket=<opaque_ticket>`（本機開發：`ws://localhost:8080/api/v1/ws?ticket=...`）
- **為何不用 Query 帶 JWT**：避免長期/中效 Access JWT 被寫入 Nginx/Proxy Access Log、瀏覽器歷史紀錄或錯誤追蹤平台。
- **握手流程**：
  1. 已登入前端以 `Authorization: Bearer <access_jwt>` 呼叫 `POST /api/v1/auth/ws-ticket`。
  2. 後端簽發 **30 秒有效、單次消費（one-time use）** 的隨機 ticket（建議存入伺服器記憶體 DashMap / 未來多實例可換 Redis），回傳 `{ "data": { "ticket": "wst_...", "expires_in_sec": 30 } }`。
  3. 前端以該 ticket 建立 WebSocket 連線；後端原子性消費並驗證對應的 `user_id` 與 `role`，若無效/過期/重放則直接回 `HTTP 401`。
  4. 連線建立後，自動訂閱個人頻道 `user:{user_id}`。

---

## 2. 連線生命週期：心跳、重連與補同步

| 機制 | 規格 |
| --- | --- |
| **Heartbeat Ping/Pong** | Server 每 `25s` 發送 WebSocket `Ping` frame；Client 應於 `10s` 內回覆 `Pong`。連續 2 次逾時由 Server 主動關閉連線並廣播 `presence.update (offline)`。 |
| **重連退避策略** | Client 採指數退避：`1s → 2s → 4s → 8s → 16s → max 30s`，並加上 `±20%` jitter。重連前需重新呼叫 `POST /api/v1/auth/ws-ticket`（若 Access JWT 已過期則先走 `/auth/refresh`）。 |
| **Gap 補同步** | 重連成功並重新送出 `thread.subscribe` 時附帶 `since_seq_id`（Client 已收到之最大 `seq_id`）。若與 DB 當前 `last_seq_id` 存在落差，Client 應呼叫 `GET /api/v1/contact-book/threads/{student_id}/messages?since_seq_id={last}` 補齊漏訊並依 `message_id` 去重合併。 |
| **冪等性保證** | 每則 `message.send` 必帶前端產生的 `client_msg_id`（UUID/ULID）。後端以 `UNIQUE (thread_id, sender_id, client_msg_id)` 保證重傳不重複落地，重複時回傳既有的 `message.ack`。 |
| **REST 備援** | 若 WS 暫時被防火牆阻擋，Client 可 fallback 呼叫 `POST /api/v1/contact-book/threads/{student_id}/messages`，與 WS 共用同一套 Service 與冪等鍵。 |

---

## 3. Room / 頻道授權矩陣

| 頻道名稱 | `parent` | `teacher` | `admin` | `guest` |
| --- | --- | --- | --- | --- |
| `user:{user_id}` | 僅限本人 | 僅限本人 | 僅限本人 | 禁止 |
| `thread:{student_id}` | 僅限 `student_guardians` 綁定幼生（讀/寫/已讀） | 僅限 `classroom_teachers` 所屬班級幼生（讀/寫/已讀） | **唯讀監控**（自動寫 `audit_logs`，禁代發訊息） | 禁止 |

> **安全注意**：當家長被後台解除監護關係或老師調離班級時，伺服器應立即撤銷該連線於對應 `thread:{student_id}` 的訂閱權限。

---

## 4. 統一事件 Envelope

所有 WebSocket 文字 Frame 皆為 UTF-8 JSON：

```json
{
  "type": "message.send",
  "event_id": "evt_019412cd-8820-7001-a12b-34567890abcd",
  "ts": "2026-12-25T16:15:02+08:00",
  "data": {}
}
```

- `type`：事件名稱（見下方總表）。
- `event_id`：該事件唯一識別碼，用於追蹤與錯誤關聯（`ref_event_id`）。
- `ts`：RFC 3339 時間戳（伺服器回傳統一含時區）。
- `data`：事件負載物件。

---

## 5. Client → Server 事件定義

### 5.1 `thread.subscribe` / `thread.unsubscribe`
```json
{
  "type": "thread.subscribe",
  "event_id": "evt_c_01",
  "ts": "2026-12-25T16:00:00+08:00",
  "data": {
    "student_id": "01941200-0000-7000-8000-000000000101",
    "since_seq_id": 145
  }
}
```

### 5.2 `message.send`
```json
{
  "type": "message.send",
  "event_id": "evt_c_02",
  "ts": "2026-12-25T16:15:02+08:00",
  "data": {
    "student_id": "01941200-0000-7000-8000-000000000101",
    "client_msg_id": "tmp_9f81a2c3-4411-4abc",
    "body": "只需帶小水壺與替換衣物即可，圍裙園方會提供！",
    "attachment_asset_id": "01941299-1111-7000-8000-000000000999"
  }
}
```
驗證規則：`body`（trim 後）與 `attachment_asset_id` 至少須有一項；`body` 長度上限 `2000` 字元；`attachment_asset_id` 必為 `visibility='private'` 且由發送者本人上傳。

### 5.3 `typing.update`
```json
{
  "type": "typing.update",
  "event_id": "evt_c_03",
  "ts": "2026-12-25T16:15:05+08:00",
  "data": {
    "student_id": "01941200-0000-7000-8000-000000000101",
    "is_typing": true
  }
}
```
節流建議：Client 每 `2s` 最多發送一次；Server 不落地 DB，僅轉發同 room 其他成員；停止輸入 `4s` 後 Client 自動送 `is_typing: false`。

### 5.4 `read.mark`
```json
{
  "type": "read.mark",
  "event_id": "evt_c_04",
  "ts": "2026-12-25T16:16:10+08:00",
  "data": {
    "student_id": "01941200-0000-7000-8000-000000000101",
    "up_to_seq_id": 148
  }
}
```

---

## 6. Server → Client 事件定義

### 6.1 `message.ack`（僅回發送者）
```json
{
  "type": "message.ack",
  "event_id": "evt_s_01",
  "ts": "2026-12-25T16:15:02.120+08:00",
  "data": {
    "client_msg_id": "tmp_9f81a2c3-4411-4abc",
    "message_id": "019412cd-7721-7000-8000-000000007721",
    "thread_id": "01941200-0000-7000-8000-000000000201",
    "seq_id": 148,
    "created_at": "2026-12-25T16:15:02.118+08:00"
  }
}
```

### 6.2 `message.new`（廣播 `thread:{student_id}` 其他成員）
```json
{
  "type": "message.new",
  "event_id": "evt_s_02",
  "ts": "2026-12-25T16:15:02.125+08:00",
  "data": {
    "message_id": "019412cd-7721-7000-8000-000000007721",
    "thread_id": "01941200-0000-7000-8000-000000000201",
    "student_id": "01941200-0000-7000-8000-000000000101",
    "seq_id": 148,
    "sender_id": "01941200-0000-7000-8000-000000000010",
    "sender_name": "林語晴",
    "sender_role": "teacher",
    "body": "只需帶小水壺與替換衣物即可，圍裙園方會提供！",
    "attachment": {
      "asset_id": "01941299-1111-7000-8000-000000000999",
      "original_name": "1226冬至親子日流程.pdf",
      "mime_type": "application/pdf"
    },
    "created_at": "2026-12-25T16:15:02.118+08:00"
  }
}
```

### 6.3 `typing.update`（轉發）
```json
{
  "type": "typing.update",
  "event_id": "evt_s_03",
  "ts": "2026-12-25T16:15:05.012+08:00",
  "data": {
    "student_id": "01941200-0000-7000-8000-000000000101",
    "user_id": "01941200-0000-7000-8000-000000000010",
    "user_name": "林語晴",
    "is_typing": true
  }
}
```

### 6.4 `read.updated`（廣播 `thread:{student_id}`）
```json
{
  "type": "read.updated",
  "event_id": "evt_s_04",
  "ts": "2026-12-25T16:16:10.045+08:00",
  "data": {
    "student_id": "01941200-0000-7000-8000-000000000101",
    "thread_id": "01941200-0000-7000-8000-000000000201",
    "user_id": "01941200-0000-7000-8000-000000000031",
    "user_name": "陳安琪",
    "up_to_seq_id": 148,
    "read_at": "2026-12-25T16:16:10.040+08:00"
  }
}
```

### 6.5 `entry.published`（推播 `user:{guardian_id}` 及 `thread:{student_id}`）
```json
{
  "type": "entry.published",
  "event_id": "evt_s_05",
  "ts": "2026-12-25T16:02:45.300+08:00",
  "data": {
    "entry_id": "019412cc-0000-7000-8000-000000000301",
    "student_id": "01941200-0000-7000-8000-000000000101",
    "entry_date": "2026-12-25",
    "teacher_name": "林語晴",
    "summary": "林小禾今日聯絡簿已發布"
  }
}
```

### 6.6 `notification.new`（推播 `user:{user_id}`）
```json
{
  "type": "notification.new",
  "event_id": "evt_s_06",
  "ts": "2026-12-25T16:02:45.305+08:00",
  "data": {
    "notification_id": "019412cc-9999-7000-8000-000000000801",
    "kind": "contact_entry_published",
    "title": "今日聯絡簿已發布",
    "body": "林小禾 · 2026-12-25 作息與老師叮嚀已更新",
    "unread_count": 2,
    "payload": {
      "student_id": "01941200-0000-7000-8000-000000000101",
      "entry_date": "2026-12-25"
    }
  }
}
```

### 6.7 `presence.update`
```json
{
  "type": "presence.update",
  "event_id": "evt_s_07",
  "ts": "2026-12-25T16:00:12+08:00",
  "data": {
    "student_id": "01941200-0000-7000-8000-000000000101",
    "user_id": "01941200-0000-7000-8000-000000000010",
    "online": true,
    "last_seen_at": "2026-12-25T16:00:12+08:00"
  }
}
```

### 6.8 `error`
```json
{
  "type": "error",
  "event_id": "evt_s_err",
  "ts": "2026-12-25T16:15:10+08:00",
  "data": {
    "code": "FORBIDDEN_THREAD",
    "message": "您沒有存取此幼生聯絡簿對話的權限",
    "ref_event_id": "evt_c_02"
  }
}
```

---

## 7. WebSocket 錯誤碼與限流建議

| 錯誤碼 | 說明 |
| --- | --- |
| `INVALID_PAYLOAD` | JSON 格式不符或缺少必填欄位 |
| `UNKNOWN_EVENT_TYPE` | 未定義之 `type` |
| `FORBIDDEN_THREAD` | 無權限訂閱或存取該幼生對話室 |
| `READ_ONLY_ROLE` | 管理員唯讀監控不可發送對話訊息 |
| `INVALID_ATTACHMENT` | 附件不存在、非私密類型或無使用權 |
| `RATE_LIMITED` | 超過單連線限流（建議：`message.send` 10 則/10s、`typing.update` 1 次/2s） |
| `INTERNAL_ERROR` | 伺服器暫時性錯誤，Client 可攜原 `client_msg_id` 重試 |
