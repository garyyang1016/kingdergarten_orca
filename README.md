# kingdergarten_orca — 幼兒園網站與聯絡簿系統

純 Web 響應式幼兒園網站與親師聯絡簿平台（暫定品牌：**向日葵森林幼兒園 / Sunlit Forest Kindergarten**），採用 Rust 輕量後端、PostgreSQL（`sqlx`）與 React + Vite 前端，無需原生行動端 App 或 Docker 即可於本機啟動。

## 功能模組（8 大核心）

1. **教學方針**：教育理念、課程架構與作息特色展示
2. **師資介紹**：師資名單、負責班級、經歷與專長介紹
3. **環境及資源介紹**：教室、戶外空間與教具資源圖文展示
4. **預約參觀**：固定場次與名額控管（`FOR UPDATE` 行鎖防超額）、查詢碼＋手機末 4 碼查詢／取消
5. **聯絡簿功能**：老師與家長雙向溝通、每日紀錄發布／簽收、即時訊息（WebSocket）、輸入狀態、已讀狀態、私密圖片短效簽名 URL
6. **後台管理系統**：儀表板 KPI、內容管理（教學方針／師資／環境資源）、公告與行事曆管理（含雙向關聯 Drawer）、預約審核與時段、帳號／班級／幼生／監護人綁定、園長唯讀稽核與 `audit_logs`
7. **公告系統**：分類、置頂、草稿／發布／封存狀態管理與行事曆連動
8. **行事曆**：月／週／清單檢視，支援關聯公告與參觀場次 CTA

## 技術棧與規範

| 層級 | 技術選型 | 備註 |
| :--- | :--- | :--- |
| **前端** (`/frontend/`) | React `19.3.1` + Vite `8.4.4` + TypeScript `5.9.3` | 純 Web RWD（`1440 / 1024 / 768 / 390px`，行動端觸控目標 ≥ 44px） |
| **後端** (`/backend/`) | Rust `1.101.0`（`axum` + `tokio` + `sqlx 0.8.6`） | 輕量架構、RESTful `/api/v1`（48 paths）、WebSocket 即時通訊 |
| **資料庫** | PostgreSQL（已實測 Neon PostgreSQL 18.7） | 統一使用 **`sqlx`** 進行連線與 Migration 管理（8 組可逆 `.up.sql` / `.down.sql`，23 張業務表） |
| **設計文件** (`/ui-design/`) | SVG（23 張）+ 離線總覽頁 `index.html` | 含 UI/UX 設計稿、SA/SD 架構圖、ER 圖與 `specs/` 規格附件 |

## 目錄結構

```text
/
├── README.md          # 專案總覽、本機啟動、架構說明與進度追蹤（Orca-PM 維護）
├── ui-design/         # 23 張 SVG 設計稿／SA-SD 圖、index.html 總覽頁與 specs/ 規格
│   ├── index.html     # 離線可開啟之設計總覽入口
│   ├── 01-design-system/
│   ├── 02-public-web/
│   ├── 03-contact-book/
│   ├── 04-admin/
│   ├── 05-sasd/
│   └── specs/         # db-schema.md、openapi.yaml、ws-events.md、assumptions.md
├── backend/           # Rust 後端原始碼與 PostgreSQL sqlx migrations
│   ├── migrations/    # 000001..000008 (.up.sql / .down.sql)
│   ├── src/
│   ├── tests/
│   ├── .env.example   # 環境變數範本（僅佔位值）
│   └── README.md      # 後端詳細參數說明
└── frontend/          # React + Vite 前端原始碼
    ├── src/
    ├── .env.example   # Vite proxy 設定範本
    └── package.json
```

## 本機快速啟動（無需 Docker）

### 事前準備
- Rust 工具鏈：`rustc 1.101.0`、`cargo 1.101.0`
- Node.js / npm（實測 `node v24.21.0`、`npm 11.19.0`）
- 可連線的 PostgreSQL 資料庫（支援 SSL / Neon `-pooler`）

> **機密安全提醒**：切勿將真實資料庫連線字串、`JWT_SECRET`、`MEDIA_SIGNING_SECRET`、`SEED_DEFAULT_PASSWORD` 或 `.env` 檔案提交至 Git。本專案 GitHub 為公開儲存庫。

### 1. 啟動後端（預設 `http://127.0.0.1:8080`）

```powershell
cd backend
Copy-Item .env.example .env
# 編輯 backend/.env，填入 DATABASE_URL、JWT_SECRET、MEDIA_SIGNING_SECRET、SEED_DEFAULT_PASSWORD
# 若連線至 PgBouncer / Neon `-pooler`，請保持 DB_STATEMENT_CACHE_CAPACITY=0
# 本機 HTTP 開發請保持 COOKIE_SECURE=false

# 驗證 DB 連線與套用 sqlx migrations（首次或版本更新時）
cargo run --bin migrate -- probe
cargo run --bin migrate -- run
cargo run --bin migrate -- info

# （可選）寫入可重複執行的本機開發範例資料
cargo run --bin seed

# 啟動 HTTP + WebSocket 服務
cargo run
```

- 健康檢查：`GET http://127.0.0.1:8080/health` 或 `GET http://127.0.0.1:8080/api/v1/health`
- WebSocket 端點：`ws://127.0.0.1:8080/api/v1/ws?ticket=<opaque_ticket>`（須先透過 `POST /api/v1/auth/ws-ticket` 換發單次 30 秒 ticket）
- Windows 舊 checkout 注意：若 `migrate -- run` 出現 CRLF checksum mismatch，可執行 `Remove-Item backend/migrations/*.sql; git checkout -- backend/migrations` 以 LF 重新檢出（`backend/.gitattributes` 已強制 `*.sql text eol=lf`）。

**Seed 範例帳號**（密碼為 `backend/.env` 中設定的 `SEED_DEFAULT_PASSWORD`，皆為合成 `.local` 帳號）：
- 管理員：`admin@sunlitforest.local`
- 老師：`teacher@sunlitforest.local`、`teacher2@sunlitforest.local`
- 家長：`parent@sunlitforest.local`、`parent2@sunlitforest.local`
- 範例參觀預約查詢：查詢碼 `SF-2027-DEMO`、手機末 4 碼 `3456`

### 2. 啟動前端（預設 `http://localhost:5173`）

另開一個終端機：

```powershell
cd frontend
Copy-Item .env.example .env.local   # 可選，預設 VITE_API_TARGET=http://127.0.0.1:8080
npm ci
npm run dev
```

Vite dev server 會自動將 `/api`（含 `ws: true`）proxy 至 `VITE_API_TARGET`，確保本機同源 `HttpOnly` Refresh Cookie 與 WebSocket 正常運作。

### 3. 預覽 UI/UX 與 SA/SD 設計總覽

直接以瀏覽器開啟 `ui-design/index.html`（完全離線、零外部 CDN 依賴），即可分類篩選與縮放檢視全部 23 張 SVG 設計稿及 4 份規格文件。

## 架構與安全重點

- **四層 RBAC**：
  - `guest`：瀏覽公開內容、預約參觀及「查詢碼＋手機末 4 碼」查詢／取消
  - `parent`：由後台邀請（72h 啟用，無自助註冊），僅可存取關聯幼生聯絡簿與對話
  - `teacher`：僅可維護與回覆所屬班級幼生聯絡簿與對話
  - `admin`：全站內容、公告／行事曆、參觀與帳號／班級管理；聯絡簿預設唯讀稽核並寫入 `audit_logs`
- **認證與即時通訊**：JWT Access（15 分鐘，僅存記憶體）＋ `HttpOnly SameSite=Lax` Refresh Cookie 輪替、Argon2id 密碼雜湊、單次 30 秒 WS ticket（無效於 upgrade 前回傳 HTTP `401`）、25 秒 ping/pong 心跳、`seq_id` + `client_msg_id` 冪等去重、`since_seq_id` 補同步。
- **時間格式**：WebSocket 與今日統計皆對齊台北時區（`+08:00`）。
- **通知與媒體儲存**：目前採本機檔案儲存（`/backend/data/uploads`，私密附件以短效簽名 URL 存取）與站內通知＋Mock/Log 通知轉接器。

## 驗證與建置指令

```powershell
# 後端編譯檢查與單元測試（單元測試不需連線 DB）
cd backend
cargo check --all-targets
cargo test

# 前端型別檢查與生產建置
cd frontend
npx tsc --noEmit
npm run build
```

## 進度追蹤

| 階段 | 負責角色 | 狀態 | 備註 |
| :--- | :--- | :--- | :--- |
| **Phase 1 設計與規範對齊** | Orca-Designer | ✅ 已完成 | 23 張 SVG、`ui-design/index.html`、`sqlx` 對齊（`abe0ff0`、`80b78e8`） |
| **Phase 2 後端開發** | Orca-Backend | ✅ 已完成 | `/backend/` Rust `1.101.0` + `sqlx` + WebSocket（`3a59924`、`3b360c1`） |
| **Phase 2 前端開發** | Orca-Frontend | ✅ 已完成 | `/frontend/` React `19.3.1` + Vite `8.4.4`（`06ff797`、`65299b9`） |
| **Phase 3 整合驗證與 PR** | Orca-QA | ✅ PASS | 19/19 問題修正驗證通過、17 路由 × 4 斷點 RWD 通過、機密掃描 0 真實外洩 |
| **Phase 4 合併與結案** | Orca-PM | ✅ 已合併結案 | PR #1 已合併至 `main`（`9b3a19f`），已補齊本 `/README.md` |

## 已知非阻斷備註與後續建議

- `ui-design/specs/db-schema.md` 摘要文字寫「7 個 ENUM」，實際第 3 節定義並實作為 **10 個 ENUM**（後端已完整建立）。
- 正式對外上線前，建議確認正式品牌識別、預約參觀政策（候補／上限）、正式 Email／SMS／LINE 通知供應商、部署環境（HTTPS + `COOKIE_SECURE=true`），並視需要輪替開發期間使用的資料庫密碼。
