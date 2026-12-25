# 產品預設假設與待確認事項（Assumptions & Open Decisions）

> **文件狀態**：Phase 1 · v1.1（2026-12-25，對齊正式技術規格）  
> **目的**：明確標註本設計與 SA/SD 中採用的暫定假設、正式已定案之技術規範、輕量建議預設值，以及 Phase 2 開工前需請業主確認的決策項目。

---

## 1. 產品與視覺預設假設（已套用於全部 SVG 與 `index.html`）

| 項目 | 暫定假設值 | 備註 |
| --- | --- | --- |
| **品牌名稱** | 向日葵森林幼兒園（Sunlit Forest Kindergarten） | 含地址、電話、Email、班級與師生人名皆為示意資料 |
| **主要語系** | 繁體中文（`zh-TW`） | 前端與 DB 欄位設計預留未來 i18n 多語系擴充彈性 |
| **視覺風格** | 溫暖北歐自然風（Warm Nordic / Storybook Softness） | 背景 `#FBF8F3`、主色 `#4F7A65`、暖杏 `#E69A50`、蜂蜜黃 `#F2C96B`、深岩文字 `#2F3530` |
| **字體堆疊** | `'Noto Sans TC', 'Microsoft JhengHei', 'PingFang TC', sans-serif` | SVG 採系統/本機字體堆疊，不依賴外部 CDN 字體 |
| **帳號與角色** | `admin`（園長）、`teacher`（老師）、`parent`（家長）＋未登入 `guest` | 家長不開放匿名自助註冊，由後台建立並發邀請連結（72h）啟用 |
| **家庭與師生結構** | 幼生 ↔ 監護人 `N:M`；班級 ↔ 老師 `N:M` | 支援雙寶家庭、爸爸/媽媽/阿公多監護人與雙導師制 |
| **聯絡簿內容** | 飲食/飲水、午睡、體溫、情緒健康、排便、接送、叮嚀、簽名回饋 | 另含私密照片/附件上傳、WS 雙向即時對話與已讀回條 |
| **預約參觀規則** | 固定場次（週三/五/六指定時段），每場上限 **8 組家庭** | 免登入可選時段預約，憑「查詢碼＋手機後 4 碼」查進度；狀態：`pending / confirmed / cancelled / completed / no_show` |
| **公告與行事曆連動** | `calendar_events` 可選填關聯公告與參觀場次 | 前台詳情 Drawer 支援雙向跳轉與直連預約 |
| **通知機制** | `NotificationAdapter` 抽象（站內通知 ＋ Email） | 開發期 Email 接 Mock/Log Sink，正式環境再接 SMTP/Resend/SES |
| **圖片與附件儲存** | `StorageBackend` 抽象（公開素材／私密附件分流） | 開發期本機 `/data/uploads`，未來可切換 S3/R2；私密附件走簽名 URL（TTL 300s） |

---

## 2. 正式技術規格與輕量建議預設（對齊正式目錄結構）

| 層級 | 正式鎖定 / 目標版本 | 說明與輕量建議預設（非強制套件已標註） |
| --- | --- | --- |
| Backend Runtime | **Rust（`rustc 1.101.0`、`cargo 1.101.0`）** | 採輕量架構原則（目錄 `/backend/`，避免過重框架）；建議輕量選項 `axum` + `tokio` + `serde` + `tracing` |
| Database & Migrations | **PostgreSQL + [`sqlx`](https://github.com/transact-rs/sqlx)** | 已依正式規格定案統一使用 `sqlx` 作為 PG 客戶端與 Schema Migration 工具；建議 PostgreSQL 16（Docker Compose，Phase 2 建立）；腳本置於 `/backend/migrations/`（`000001..000008_*.up.sql` / `.down.sql`，由 `_sqlx_migrations` 與 SHA-384 checksum 追蹤；啟動執行 `sqlx::migrate!("./migrations").run(&pool).await?` 或使用 `sqlx-cli`: `sqlx migrate run` / `revert` / `info`；若使用 `sqlx migrate add -r <name>` 則預設採時間戳前綴） |
| Password Hash | — | 建議 `argon2`（Argon2id） |
| Frontend（純 Web） | **React.js `v19.3` + Vite `v8.4.4`** | 目錄 `/frontend/`；**僅限純 Web 瀏覽器響應式 RWD（無原生行動端 App）**；建議 TypeScript + CSS Custom Properties 對應 Design Tokens（不強制 Tailwind） |
| Reverse Proxy | — | 建議 Nginx 或 Caddy 負責 TLS 終止與 `/api/v1/ws` Upgrade |
| Realtime | **WebSocket** | 統一即時通訊協定；短效單次 `ws-ticket` 握手、25s Ping/Pong、單調 `seq_id` 斷線補同步 |
| Design Deliverables | **SVG + 離線 HTML 索引** | 所有 UI/UX 線框稿、視覺稿與 SA/SD 圖表皆採 SVG 格式置於 `/ui-design/`，由 `/ui-design/index.html` 離線預覽；`specs/` 為 100% 同步之文字參考規格 |

> **註**：本階段（Phase 1）僅產出 `/ui-design/` 內之 SVG 設計稿、預覽入口與規格文件，不建立 `/backend/`、`/frontend/` 或 `docker-compose.yml`。

---

## 3. Phase 2 啟動前待業主確認事項（Open Decisions）

1. **正式品牌識別**：最終園所名稱、Logo、地址、聯絡電話、官方網域、聯絡信箱與班級編制數量。
2. **預約參觀政策**：是否需要開放候補名單（waitlist）？取消截止時間是否定為參觀前 24 小時？同一組手機/Email 是否限制同時持有未完成預約筆數？
3. **Email / 簡訊通知供應商**：正式上線欲採用 SMTP、Resend、AWS SES 或第三方簡訊（如 Twilio / 三竹）？是否需整合 LINE Official Account 通知推播？
4. **多媒體儲存與保存期限**：聯絡簿私密照片是否需長期保存（如畢業後自動封存或刪除政策）？單檔與單日上傳數量上限（預設建議 10MB/檔、單日聯絡簿 ≤ 9 張）。
5. **園長稽核聯絡簿權限**：目前設計為「唯讀稽核且自動寫入 `audit_logs`」，請確認是否需要允許園長在老師請假時「代理發布」聯絡簿或回覆家長訊息？
6. **接送授權與托藥單**：是否需要將「臨時委託接送人」或「數位托藥單」納入 Phase 2 或後續 Phase 3 擴充範圍？
7. **多語系時程**：是否於 Phase 2 即啟用英/雙語切換，或維持 `zh-TW` 單語優先、保留 i18n 結構即可？
8. **Rust 輕量框架與部署環境**：`sqlx`（PostgreSQL 客戶端與 Migration）已依正式規格定案；待確認後端輕量 Web 框架選項（如建議的 `axum + tokio` 或更輕量方案）與目標部署平台（VPS Docker Compose / Cloud Run / Kubernetes）。
