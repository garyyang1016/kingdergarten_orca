# 資料庫 Schema 規格（PostgreSQL 16 + sqlx Migration）

> **對齊圖稿**：`05-sasd/db-er-diagram.svg` · `05-sasd/system-architecture-rbac.svg`  
> **版本**：Phase 1 · v1.1（2026-12-25，對齊正式技術規格）  
> **技術基準**：PostgreSQL 16（Docker Compose 啟動，Phase 2 建立）、Rust（`rustc 1.101.0` / `cargo 1.101.0`）+ **[`sqlx`](https://github.com/transact-rs/sqlx)**（統一資料庫客戶端與 Schema Migration 工具，已依正式規格定案）。

## 1. 全域命名與慣例

- 所有資料表、欄位、索引、ENUM 名稱統一使用 `snake_case`。
- 主鍵（PK）預設採 `UUID`（建議應用層產生 **UUIDv7** 以利 B-Tree 局部性，或 DB 端 `gen_random_uuid()` 作為 fallback）。
- 所有時間欄位統一採 `TIMESTAMPTZ`（儲存 UTC，前端依 `Asia/Taipei` 顯示）。
- `updated_at` 欄位透過共用觸發器函式 `set_updated_at()` 自動維護。
- 幼生（`students`）、使用者（`users`）採軟停用 `is_active = false`，不開放實體刪除；`audit_logs` 為 append-only。
- 預留多語系擴充彈性：對外文字欄位未來可搭配 `*_i18n JSONB` 擴充而不破壞現有欄位。

---

## 2. `sqlx` Migration 版本計畫（`/backend/migrations/`，`000001`–`000008`）

本專案統一採用 **[`sqlx`](https://github.com/transact-rs/sqlx)** 作為 PostgreSQL 客戶端與 Schema Migration 工具，腳本存放於 **`/backend/migrations/`**，並由 PostgreSQL 內建的 **`_sqlx_migrations`** 資料表追蹤已套用版本與 **SHA-384 checksum**。

### 執行方式
- **應用程式啟動內嵌執行（推薦）**：
  ```rust
  sqlx::migrate!("./migrations").run(&pool).await?;
  ```
- **`sqlx-cli` 手動管理指令**：
  ```sh
  sqlx migrate run      # 套用尚未執行的 migration
  sqlx migrate revert   # 回滾最近一筆可逆 migration（.down.sql）
  sqlx migrate info     # 檢視各版本狀態與 checksum
  ```
- **命名與可逆規則**：以下保留 `000001_<name>.up.sql` / `000001_<name>.down.sql` 循序可逆命名（`sqlx::migrate!()` 原生支援）；若未來偏好以時間戳管理，亦可使用 `sqlx migrate add -r <name>` 產生預設時間戳前綴的可逆 `.up.sql` / `.down.sql` 配對檔。

| 版本 | 檔案名稱（`.up.sql` / `.down.sql`） | 涵蓋物件 |
| --- | --- | --- |
| `000001` | `000001_init_extensions_and_enums` | `pgcrypto` 擴充、7 個 ENUM 型別、`set_updated_at()` trigger 函式 |
| `000002` | `000002_identity_and_rbac` | `users`, `refresh_tokens`, `parent_invitations` |
| `000003` | `000003_school_structure` | `classrooms`, `teachers`, `classroom_teachers`, `students`, `student_guardians` |
| `000004` | `000004_media_and_public_content` | `media_assets`, `philosophy_sections`, `facilities` |
| `000005` | `000005_announcements_and_calendar` | `announcements`, `announcement_attachments`, `calendar_events` |
| `000006` | `000006_tour_bookings` | `tour_slots`, `tour_bookings`（含部分索引防超賣檢核） |
| `000007` | `000007_contact_book_and_realtime` | `contact_book_entries`, `contact_book_attachments`, `contact_threads`, `contact_messages`, `message_read_receipts` |
| `000008` | `000008_notifications_and_audit` | `notifications`, `audit_logs` |

---

## 3. ENUM 型別定義（`000001`）

```sql
CREATE EXTENSION IF NOT EXISTS pgcrypto;

CREATE TYPE user_role AS ENUM ('admin', 'teacher', 'parent');
CREATE TYPE invite_status AS ENUM ('pending', 'accepted', 'expired', 'revoked');
CREATE TYPE content_status AS ENUM ('draft', 'published', 'archived');
CREATE TYPE media_visibility AS ENUM ('public', 'private');
CREATE TYPE facility_zone AS ENUM ('classroom', 'outdoor', 'library', 'montessori', 'garden', 'safety');
CREATE TYPE ann_category AS ENUM ('general', 'event', 'curriculum', 'health', 'admission');
CREATE TYPE event_category AS ENUM ('school_event', 'festival', 'holiday', 'workshop', 'tour');
CREATE TYPE tour_status AS ENUM ('pending', 'confirmed', 'cancelled', 'completed', 'no_show');
CREATE TYPE entry_status AS ENUM ('draft', 'published');
CREATE TYPE notif_kind AS ENUM (
  'contact_entry_published',
  'contact_entry_ack',
  'contact_message_new',
  'tour_booking_created',
  'tour_booking_updated',
  'announcement_published',
  'system'
);

CREATE OR REPLACE FUNCTION set_updated_at()
RETURNS TRIGGER AS $$
BEGIN
  NEW.updated_at = NOW();
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;
```

---

## 4. 資料表完整定義（共 23 張）

### Domain 1：Identity & RBAC（`000002`）

#### 4.1 `users`
| 欄位 | 型別 | NULL | 預設值 | 說明 / 約束 |
| --- | --- | --- | --- | --- |
| `id` | `UUID` | NO | `gen_random_uuid()` | PK |
| `email` | `VARCHAR(255)` | NO | — | UNIQUE INDEX ON `lower(email)` |
| `password_hash` | `TEXT` | NO | — | 建議 Argon2id 雜湊 |
| `role` | `user_role` | NO | — | `admin` / `teacher` / `parent` |
| `full_name` | `VARCHAR(80)` | NO | — | 顯示姓名 |
| `phone` | `VARCHAR(30)` | YES | `NULL` | 聯絡電話 |
| `is_active` | `BOOLEAN` | NO | `TRUE` | 停用不可登入 |
| `failed_login_count` | `SMALLINT` | NO | `0` | 連續失敗計數（≥5 暫時鎖定） |
| `locked_until` | `TIMESTAMPTZ` | YES | `NULL` | 鎖定截止時間 |
| `last_login_at` | `TIMESTAMPTZ` | YES | `NULL` | 最後成功登入時間 |
| `created_at` | `TIMESTAMPTZ` | NO | `NOW()` | — |
| `updated_at` | `TIMESTAMPTZ` | NO | `NOW()` | trigger `set_updated_at` |

#### 4.2 `refresh_tokens`
| 欄位 | 型別 | NULL | 預設值 | 說明 / 約束 |
| --- | --- | --- | --- | --- |
| `id` | `UUID` | NO | `gen_random_uuid()` | PK |
| `user_id` | `UUID` | NO | — | FK → `users(id)` `ON DELETE CASCADE` |
| `token_hash` | `CHAR(64)` | NO | — | UNIQUE，SHA-256 hex（不存明文） |
| `device_info` | `VARCHAR(160)` | YES | `NULL` | 裝置/UA 摘要 |
| `expires_at` | `TIMESTAMPTZ` | NO | — | 預設 14 天 |
| `revoked_at` | `TIMESTAMPTZ` | YES | `NULL` | 輪替或登出時間 |
| `created_at` | `TIMESTAMPTZ` | NO | `NOW()` | — |

索引：`idx_refresh_tokens_user_active (user_id) WHERE revoked_at IS NULL`。

#### 4.3 `parent_invitations`
| 欄位 | 型別 | NULL | 預設值 | 說明 / 約束 |
| --- | --- | --- | --- | --- |
| `id` | `UUID` | NO | `gen_random_uuid()` | PK |
| `email` | `VARCHAR(255)` | NO | — | 受邀家長 Email |
| `full_name` | `VARCHAR(80)` | NO | — | 受邀家長姓名 |
| `relationship` | `VARCHAR(32)` | NO | — | `father` / `mother` / `grandfather` / `grandmother` / `guardian` |
| `token_hash` | `CHAR(64)` | NO | — | UNIQUE，SHA-256 hex |
| `student_ids` | `JSONB` | NO | `'[]'` | 預綁定幼生 UUID 陣列（啟用時寫入 `student_guardians`） |
| `status` | `invite_status` | NO | `'pending'` | 狀態 |
| `invited_by` | `UUID` | NO | — | FK → `users(id)` `ON DELETE RESTRICT` |
| `accepted_user_id` | `UUID` | YES | `NULL` | FK → `users(id)` `ON DELETE SET NULL` |
| `expires_at` | `TIMESTAMPTZ` | NO | — | 預設 72 小時 |
| `accepted_at` | `TIMESTAMPTZ` | YES | `NULL` | — |
| `created_at` | `TIMESTAMPTZ` | NO | `NOW()` | — |

索引：`idx_parent_invitations_email_status (lower(email), status)`。

---

### Domain 2：School Structure（`000003`）

#### 4.4 `classrooms`
| 欄位 | 型別 | NULL | 預設值 | 說明 / 約束 |
| --- | --- | --- | --- | --- |
| `id` | `UUID` | NO | `gen_random_uuid()` | PK |
| `code` | `VARCHAR(32)` | NO | — | UNIQUE（例：`sunflower`, `acorn`, `cloud`, `sprout`） |
| `name` | `VARCHAR(60)` | NO | — | 例：向日葵班 |
| `age_group` | `VARCHAR(32)` | NO | — | 例：大班 5–6 歲 |
| `capacity` | `SMALLINT` | NO | `16` | `CHECK (capacity > 0)` |
| `school_year` | `VARCHAR(16)` | NO | `'115'` | 學年度 |
| `sort_order` | `INT` | NO | `0` | 前台排序 |
| `is_active` | `BOOLEAN` | NO | `TRUE` | — |
| `created_at` | `TIMESTAMPTZ` | NO | `NOW()` | — |
| `updated_at` | `TIMESTAMPTZ` | NO | `NOW()` | trigger |

#### 4.5 `teachers`
> 注：`photo_asset_id` 外鍵於 `000004` 建立 `media_assets` 後以 `ALTER TABLE` 補加，避免 migration 循環依賴。

| 欄位 | 型別 | NULL | 預設值 | 說明 / 約束 |
| --- | --- | --- | --- | --- |
| `id` | `UUID` | NO | `gen_random_uuid()` | PK |
| `user_id` | `UUID` | YES | `NULL` | UNIQUE FK → `users(id)` `ON DELETE SET NULL`（純展示行政亦可選填） |
| `display_name` | `VARCHAR(80)` | NO | — | 前台顯示姓名 |
| `title` | `VARCHAR(60)` | NO | — | 園長／導師／教保員 |
| `credentials` | `TEXT` | YES | `NULL` | 學歷與證照摘要 |
| `bio` | `TEXT` | YES | `NULL` | 教學理念與自介 |
| `specialties` | `TEXT[]` | NO | `'{}'` | 專長標籤陣列 |
| `years_experience` | `SMALLINT` | NO | `0` | `CHECK (years_experience >= 0)` |
| `photo_asset_id` | `UUID` | YES | `NULL` | FK → `media_assets(id)` `ON DELETE SET NULL`（於 `000004` 補加） |
| `status` | `content_status` | NO | `'draft'` | 前台顯示狀態 |
| `sort_order` | `INT` | NO | `0` | — |
| `created_at` | `TIMESTAMPTZ` | NO | `NOW()` | — |
| `updated_at` | `TIMESTAMPTZ` | NO | `NOW()` | trigger |

#### 4.6 `classroom_teachers`（N:M）
| 欄位 | 型別 | NULL | 預設值 | 說明 / 約束 |
| --- | --- | --- | --- | --- |
| `classroom_id` | `UUID` | NO | — | PK, FK → `classrooms(id)` `ON DELETE CASCADE` |
| `teacher_id` | `UUID` | NO | — | PK, FK → `teachers(id)` `ON DELETE CASCADE` |
| `is_lead` | `BOOLEAN` | NO | `FALSE` | 是否為主導師 |
| `assigned_at` | `TIMESTAMPTZ` | NO | `NOW()` | — |

#### 4.7 `students`
| 欄位 | 型別 | NULL | 預設值 | 說明 / 約束 |
| --- | --- | --- | --- | --- |
| `id` | `UUID` | NO | `gen_random_uuid()` | PK |
| `classroom_id` | `UUID` | NO | — | FK → `classrooms(id)` `ON DELETE RESTRICT` |
| `full_name` | `VARCHAR(80)` | NO | — | 幼生姓名 |
| `nickname` | `VARCHAR(40)` | YES | `NULL` | 小名 |
| `birth_date` | `DATE` | NO | — | 出生日期 |
| `allergies` | `TEXT` | YES | `NULL` | 過敏原提醒 |
| `health_note` | `TEXT` | YES | `NULL` | 健康照護備註 |
| `avatar_asset_id` | `UUID` | YES | `NULL` | FK → `media_assets(id)` `ON DELETE SET NULL`（於 `000004` 補加） |
| `is_active` | `BOOLEAN` | NO | `TRUE` | 畢業/離園改 `false` |
| `created_at` | `TIMESTAMPTZ` | NO | `NOW()` | — |
| `updated_at` | `TIMESTAMPTZ` | NO | `NOW()` | trigger |

索引：`idx_students_classroom_active (classroom_id, is_active)`。

#### 4.8 `student_guardians`（N:M）
| 欄位 | 型別 | NULL | 預設值 | 說明 / 約束 |
| --- | --- | --- | --- | --- |
| `student_id` | `UUID` | NO | — | PK, FK → `students(id)` `ON DELETE CASCADE` |
| `guardian_user_id` | `UUID` | NO | — | PK, FK → `users(id)` `ON DELETE CASCADE` |
| `relationship` | `VARCHAR(32)` | NO | — | 爸爸／媽媽／阿公／監護人 |
| `is_primary_pickup` | `BOOLEAN` | NO | `FALSE` | 主要接送人 |
| `can_sign_contact_book` | `BOOLEAN` | NO | `TRUE` | 是否可簽名確認聯絡簿 |
| `created_at` | `TIMESTAMPTZ` | NO | `NOW()` | — |

索引：`idx_student_guardians_user (guardian_user_id)`。

---

### Domain 3：Media & Public Content（`000004`）

#### 4.9 `media_assets`
| 欄位 | 型別 | NULL | 預設值 | 說明 / 約束 |
| --- | --- | --- | --- | --- |
| `id` | `UUID` | NO | `gen_random_uuid()` | PK |
| `visibility` | `media_visibility` | NO | `'private'` | `public` vs `private`（分流隔離） |
| `storage_driver` | `VARCHAR(16)` | NO | `'local'` | `local` / `s3` / `r2` |
| `storage_key` | `TEXT` | NO | — | UNIQUE（隨機 UUID 檔名，防路徑穿越） |
| `original_name` | `VARCHAR(255)` | NO | — | 原始檔名（下載標頭顯示） |
| `mime_type` | `VARCHAR(100)` | NO | — | 以 magic bytes 實測為準 |
| `size_bytes` | `BIGINT` | NO | — | `CHECK (size_bytes > 0)` |
| `sha256` | `CHAR(64)` | NO | — | 內容雜湊 |
| `uploaded_by` | `UUID` | NO | — | FK → `users(id)` `ON DELETE RESTRICT` |
| `created_at` | `TIMESTAMPTZ` | NO | `NOW()` | — |

#### 4.10 `philosophy_sections`
| 欄位 | 型別 | NULL | 預設值 | 說明 / 約束 |
| --- | --- | --- | --- | --- |
| `id` | `UUID` | NO | `gen_random_uuid()` | PK |
| `slug` | `VARCHAR(64)` | NO | — | UNIQUE（如 `vision`, `domains`, `schedule`, `montessori`） |
| `section_type` | `VARCHAR(32)` | NO | — | `vision` / `domain` / `theme` / `schedule_item` |
| `title` | `VARCHAR(160)` | NO | — | 標題 |
| `subtitle` | `VARCHAR(200)` | YES | `NULL` | 副標題 |
| `body_md` | `TEXT` | YES | `NULL` | Markdown 內文 |
| `meta_json` | `JSONB` | NO | `'{}'` | 如作息時間 `{ "time": "08:00", "icon": "sun" }` |
| `cover_asset_id` | `UUID` | YES | `NULL` | FK → `media_assets(id)` `ON DELETE SET NULL` |
| `status` | `content_status` | NO | `'draft'` | — |
| `sort_order` | `INT` | NO | `0` | — |
| `updated_by` | `UUID` | NO | — | FK → `users(id)` `ON DELETE RESTRICT` |
| `created_at` | `TIMESTAMPTZ` | NO | `NOW()` | — |
| `updated_at` | `TIMESTAMPTZ` | NO | `NOW()` | trigger |

#### 4.11 `facilities`
| 欄位 | 型別 | NULL | 預設值 | 說明 / 約束 |
| --- | --- | --- | --- | --- |
| `id` | `UUID` | NO | `gen_random_uuid()` | PK |
| `zone` | `facility_zone` | NO | — | 分區 ENUM |
| `name` | `VARCHAR(100)` | NO | — | 空間/資源名稱 |
| `area_label` | `VARCHAR(40)` | YES | `NULL` | 例：`戶外 120 坪` |
| `description` | `TEXT` | NO | — | 圖文介紹 |
| `safety_badges` | `JSONB` | NO | `'[]'` | 安全檢驗徽章陣列 |
| `cover_asset_id` | `UUID` | YES | `NULL` | FK → `media_assets(id)` `ON DELETE SET NULL` |
| `status` | `content_status` | NO | `'draft'` | — |
| `sort_order` | `INT` | NO | `0` | — |
| `updated_by` | `UUID` | NO | — | FK → `users(id)` `ON DELETE RESTRICT` |
| `created_at` | `TIMESTAMPTZ` | NO | `NOW()` | — |
| `updated_at` | `TIMESTAMPTZ` | NO | `NOW()` | trigger |

---

### Domain 4：Announcements, Calendar & Tour Bookings（`000005`–`000006`）

#### 4.12 `announcements`
| 欄位 | 型別 | NULL | 預設值 | 說明 / 約束 |
| --- | --- | --- | --- | --- |
| `id` | `UUID` | NO | `gen_random_uuid()` | PK |
| `category` | `ann_category` | NO | `'general'` | 園務/活動/課程/防疫/招生 |
| `title` | `VARCHAR(180)` | NO | — | 公告標題 |
| `summary` | `VARCHAR(300)` | NO | `''` | 列表摘要 |
| `body_md` | `TEXT` | NO | — | Markdown 內文 |
| `is_pinned` | `BOOLEAN` | NO | `FALSE` | 置頂 |
| `status` | `content_status` | NO | `'draft'` | `draft` / `published` / `archived` |
| `publish_at` | `TIMESTAMPTZ` | YES | `NULL` | 排程/正式發布時間 |
| `unpublish_at` | `TIMESTAMPTZ` | YES | `NULL` | 自動下架時間 |
| `view_count` | `INT` | NO | `0` | 瀏覽數 |
| `cover_asset_id` | `UUID` | YES | `NULL` | FK → `media_assets(id)` `ON DELETE SET NULL` |
| `author_id` | `UUID` | NO | — | FK → `users(id)` `ON DELETE RESTRICT` |
| `created_at` | `TIMESTAMPTZ` | NO | `NOW()` | — |
| `updated_at` | `TIMESTAMPTZ` | NO | `NOW()` | trigger |

索引：`idx_announcements_public (status, is_pinned DESC, publish_at DESC)`。

#### 4.13 `announcement_attachments`（N:M）
| 欄位 | 型別 | NULL | 預設值 | 說明 / 約束 |
| --- | --- | --- | --- | --- |
| `announcement_id` | `UUID` | NO | — | PK, FK → `announcements(id)` `ON DELETE CASCADE` |
| `media_asset_id` | `UUID` | NO | — | PK, FK → `media_assets(id)` `ON DELETE RESTRICT` |
| `display_name` | `VARCHAR(160)` | NO | — | 前台顯示檔名 |
| `sort_order` | `INT` | NO | `0` | — |

#### 4.14 `tour_slots`（`000006`）
> 注：`calendar_events.linked_tour_slot_id` FK 於 `000006` 補加。

| 欄位 | 型別 | NULL | 預設值 | 說明 / 約束 |
| --- | --- | --- | --- | --- |
| `id` | `UUID` | NO | `gen_random_uuid()` | PK |
| `slot_date` | `DATE` | NO | — | 參觀日期 |
| `start_time` | `TIME` | NO | — | 開始時間 |
| `end_time` | `TIME` | NO | — | 結束時間（`CHECK (end_time > start_time)`） |
| `capacity` | `SMALLINT` | NO | `8` | `CHECK (capacity > 0)` |
| `booked_count` | `SMALLINT` | NO | `0` | `CHECK (booked_count >= 0 AND booked_count <= capacity)`（事務維護） |
| `is_open` | `BOOLEAN` | NO | `TRUE` | 是否開放預約 |
| `location` | `VARCHAR(120)` | NO | `'教學大樓 1F 接待廳'` | 集合地點 |
| `notes` | `TEXT` | YES | `NULL` | 場次說明 |
| `created_by` | `UUID` | NO | — | FK → `users(id)` `ON DELETE RESTRICT` |
| `created_at` | `TIMESTAMPTZ` | NO | `NOW()` | — |
| `updated_at` | `TIMESTAMPTZ` | NO | `NOW()` | trigger |

唯一約束：`UNIQUE (slot_date, start_time)`。

#### 4.15 `calendar_events`（`000005` 建立，`000006` 補加 `linked_tour_slot_id` FK）
| 欄位 | 型別 | NULL | 預設值 | 說明 / 約束 |
| --- | --- | --- | --- | --- |
| `id` | `UUID` | NO | `gen_random_uuid()` | PK |
| `category` | `event_category` | NO | — | 全園/節慶/停課/講座/參觀 |
| `title` | `VARCHAR(160)` | NO | — | 活動標題 |
| `location` | `VARCHAR(120)` | YES | `NULL` | 地點 |
| `starts_at` | `TIMESTAMPTZ` | NO | — | 開始時間 |
| `ends_at` | `TIMESTAMPTZ` | NO | — | 結束時間（`CHECK (ends_at >= starts_at)`） |
| `is_all_day` | `BOOLEAN` | NO | `FALSE` | 全日活動 |
| `description` | `TEXT` | YES | `NULL` | 細節說明 |
| `linked_announcement_id` | `UUID` | YES | `NULL` | FK → `announcements(id)` `ON DELETE SET NULL` |
| `linked_tour_slot_id` | `UUID` | YES | `NULL` | FK → `tour_slots(id)` `ON DELETE SET NULL` |
| `status` | `content_status` | NO | `'published'` | — |
| `created_by` | `UUID` | NO | — | FK → `users(id)` `ON DELETE RESTRICT` |
| `created_at` | `TIMESTAMPTZ` | NO | `NOW()` | — |
| `updated_at` | `TIMESTAMPTZ` | NO | `NOW()` | trigger |

索引：`idx_calendar_events_range (starts_at, ends_at, category)`。

#### 4.16 `tour_bookings`（`000006`）
| 欄位 | 型別 | NULL | 預設值 | 說明 / 約束 |
| --- | --- | --- | --- | --- |
| `id` | `UUID` | NO | `gen_random_uuid()` | PK |
| `booking_code` | `VARCHAR(16)` | NO | — | UNIQUE（例：`SF-2026-84K2`） |
| `slot_id` | `UUID` | NO | — | FK → `tour_slots(id)` `ON DELETE RESTRICT` |
| `parent_name` | `VARCHAR(80)` | NO | — | 家長姓名 |
| `phone` | `VARCHAR(30)` | NO | — | 聯絡手機 |
| `email` | `VARCHAR(255)` | NO | — | 確認信 Email |
| `child_name` | `VARCHAR(80)` | NO | — | 幼兒姓名/小名 |
| `child_birth_date` | `DATE` | NO | — | 出生日期 |
| `attendee_adults` | `SMALLINT` | NO | `1` | `CHECK (attendee_adults BETWEEN 1 AND 4)` |
| `attendee_kids` | `SMALLINT` | NO | `1` | `CHECK (attendee_kids BETWEEN 1 AND 4)` |
| `expected_enrollment` | `VARCHAR(40)` | YES | `NULL` | 預計入園期別 |
| `note` | `TEXT` | YES | `NULL` | 家長備註 |
| `status` | `tour_status` | NO | `'pending'` | 狀態機 |
| `admin_note` | `TEXT` | YES | `NULL` | 園方審核備註 |
| `reviewed_by` | `UUID` | YES | `NULL` | FK → `users(id)` `ON DELETE SET NULL` |
| `reviewed_at` | `TIMESTAMPTZ` | YES | `NULL` | — |
| `created_at` | `TIMESTAMPTZ` | NO | `NOW()` | — |
| `updated_at` | `TIMESTAMPTZ` | NO | `NOW()` | trigger |

索引：`idx_tour_bookings_slot_active (slot_id, status) WHERE status IN ('pending', 'confirmed')`。

---

### Domain 5：Contact Book & Realtime（`000007`）

#### 4.17 `contact_book_entries`
| 欄位 | 型別 | NULL | 預設值 | 說明 / 約束 |
| --- | --- | --- | --- | --- |
| `id` | `UUID` | NO | `gen_random_uuid()` | PK |
| `student_id` | `UUID` | NO | — | FK → `students(id)` `ON DELETE RESTRICT` |
| `classroom_id` | `UUID` | NO | — | FK → `classrooms(id)` `ON DELETE RESTRICT`（冗餘快照便於班級稽核） |
| `entry_date` | `DATE` | NO | — | `UNIQUE (student_id, entry_date)` |
| `status` | `entry_status` | NO | `'draft'` | `draft` / `published` |
| `meals_json` | `JSONB` | NO | `'{}'` | `{ breakfast, lunch, snack, note }` |
| `water_ml` | `INT` | YES | `NULL` | 飲水量 ml |
| `nap_start` | `TIME` | YES | `NULL` | 入睡時間 |
| `nap_end` | `TIME` | YES | `NULL` | 起床時間 |
| `nap_quality` | `VARCHAR(40)` | YES | `NULL` | 安穩熟睡／淺眠／未午睡 |
| `temperatures_json` | `JSONB` | NO | `'[]'` | `[{ "at": "08:15", "c": 36.5 }]` |
| `bowel_note` | `VARCHAR(60)` | YES | `NULL` | 排便紀錄 |
| `mood_tags` | `TEXT[]` | NO | `'{}'` | 情緒標籤陣列 |
| `health_note` | `TEXT` | YES | `NULL` | 健康狀況 |
| `pickup_info` | `TEXT` | YES | `NULL` | 接送人與時間 |
| `teacher_note` | `TEXT` | YES | `NULL` | 老師叮嚀 |
| `author_teacher_id` | `UUID` | NO | — | FK → `users(id)` `ON DELETE RESTRICT` |
| `published_at` | `TIMESTAMPTZ` | YES | `NULL` | — |
| `ack_by_user_id` | `UUID` | YES | `NULL` | FK → `users(id)` `ON DELETE SET NULL` |
| `ack_note` | `TEXT` | YES | `NULL` | 家長回饋 |
| `ack_at` | `TIMESTAMPTZ` | YES | `NULL` | 確認簽名時間 |
| `created_at` | `TIMESTAMPTZ` | NO | `NOW()` | — |
| `updated_at` | `TIMESTAMPTZ` | NO | `NOW()` | trigger |

#### 4.18 `contact_book_attachments`
| 欄位 | 型別 | NULL | 預設值 | 說明 / 約束 |
| --- | --- | --- | --- | --- |
| `id` | `UUID` | NO | `gen_random_uuid()` | PK |
| `entry_id` | `UUID` | NO | — | FK → `contact_book_entries(id)` `ON DELETE CASCADE` |
| `media_asset_id` | `UUID` | NO | — | FK → `media_assets(id)` `ON DELETE RESTRICT`（必須為 `private`） |
| `caption` | `VARCHAR(120)` | YES | `NULL` | 圖片說明 |
| `sort_order` | `INT` | NO | `0` | — |

#### 4.19 `contact_threads`（1:1 對應幼生）
| 欄位 | 型別 | NULL | 預設值 | 說明 / 約束 |
| --- | --- | --- | --- | --- |
| `id` | `UUID` | NO | `gen_random_uuid()` | PK |
| `student_id` | `UUID` | NO | — | UNIQUE FK → `students(id)` `ON DELETE RESTRICT` |
| `last_seq_id` | `BIGINT` | NO | `0` | thread 內單調遞增序號 |
| `last_message_at` | `TIMESTAMPTZ` | YES | `NULL` | — |
| `created_at` | `TIMESTAMPTZ` | NO | `NOW()` | — |

#### 4.20 `contact_messages`
| 欄位 | 型別 | NULL | 預設值 | 說明 / 約束 |
| --- | --- | --- | --- | --- |
| `id` | `UUID` | NO | `gen_random_uuid()` | PK |
| `thread_id` | `UUID` | NO | — | FK → `contact_threads(id)` `ON DELETE CASCADE` |
| `seq_id` | `BIGINT` | NO | — | `UNIQUE (thread_id, seq_id)` |
| `client_msg_id` | `VARCHAR(64)` | NO | — | `UNIQUE (thread_id, sender_id, client_msg_id)`（冪等） |
| `sender_id` | `UUID` | NO | — | FK → `users(id)` `ON DELETE RESTRICT` |
| `sender_role` | `user_role` | NO | — | 快照發送角色（禁 `admin` 代發） |
| `body` | `TEXT` | NO | `''` | 文字訊息 |
| `attachment_asset_id` | `UUID` | YES | `NULL` | FK → `media_assets(id)` `ON DELETE SET NULL` |
| `created_at` | `TIMESTAMPTZ` | NO | `NOW()` | — |

索引：`idx_contact_messages_thread_seq (thread_id, seq_id DESC)`。

#### 4.21 `message_read_receipts`（N:M）
| 欄位 | 型別 | NULL | 預設值 | 說明 / 約束 |
| --- | --- | --- | --- | --- |
| `message_id` | `UUID` | NO | — | PK, FK → `contact_messages(id)` `ON DELETE CASCADE` |
| `user_id` | `UUID` | NO | — | PK, FK → `users(id)` `ON DELETE CASCADE` |
| `read_at` | `TIMESTAMPTZ` | NO | `NOW()` | — |

---

### Domain 6：Notifications & Audit（`000008`）

#### 4.22 `notifications`
| 欄位 | 型別 | NULL | 預設值 | 說明 / 約束 |
| --- | --- | --- | --- | --- |
| `id` | `UUID` | NO | `gen_random_uuid()` | PK |
| `user_id` | `UUID` | NO | — | FK → `users(id)` `ON DELETE CASCADE` |
| `kind` | `notif_kind` | NO | — | 通知類別 |
| `title` | `VARCHAR(160)` | NO | — | 通知標題 |
| `body` | `TEXT` | NO | — | 內容摘要 |
| `payload_json` | `JSONB` | NO | `'{}'` | 跳轉目標 `{ student_id, entry_date, ... }` |
| `is_read` | `BOOLEAN` | NO | `FALSE` | — |
| `read_at` | `TIMESTAMPTZ` | YES | `NULL` | — |
| `created_at` | `TIMESTAMPTZ` | NO | `NOW()` | — |

索引：`idx_notifications_user_unread (user_id, created_at DESC) WHERE is_read = FALSE`。

#### 4.23 `audit_logs`（Append-Only）
| 欄位 | 型別 | NULL | 預設值 | 說明 / 約束 |
| --- | --- | --- | --- | --- |
| `id` | `UUID` | NO | `gen_random_uuid()` | PK |
| `actor_id` | `UUID` | YES | `NULL` | FK → `users(id)` `ON DELETE SET NULL` |
| `actor_role` | `VARCHAR(24)` | NO | — | `admin`/`teacher`/`parent`/`guest`/`system` |
| `action` | `VARCHAR(64)` | NO | — | 例：`TOUR_CONFIRMED`、`CONTACT_AUDIT_VIEW` |
| `entity_type` | `VARCHAR(48)` | NO | — | 資料表或領域名稱 |
| `entity_id` | `UUID` | YES | `NULL` | 目標主鍵 |
| `diff_json` | `JSONB` | YES | `NULL` | 變更前後摘要（脫敏，禁寫密碼/Token） |
| `ip_addr` | `INET` | YES | `NULL` | 來源 IP |
| `user_agent` | `TEXT` | YES | `NULL` | 瀏覽器 UA |
| `created_at` | `TIMESTAMPTZ` | NO | `NOW()` | — |

索引：`idx_audit_logs_created (created_at DESC)`, `idx_audit_logs_actor (actor_id, created_at DESC)`。

---

## 5. 關鍵交易邏輯參考

### 預約參觀建立（防超賣）
```sql
BEGIN;
SELECT id, capacity, booked_count, is_open
FROM tour_slots
WHERE id = $1
FOR UPDATE;
-- 應用層檢查 is_open = true 且 booked_count < capacity，否則 ROLLBACK 回 409 SLOT_FULL
INSERT INTO tour_bookings (...) VALUES (...);
UPDATE tour_slots SET booked_count = booked_count + 1 WHERE id = $1;
COMMIT;
```

### 聯絡簿訊息寫入（單調序號＋冪等）
```sql
BEGIN;
SELECT id, last_seq_id FROM contact_threads WHERE student_id = $1 FOR UPDATE;
-- 若已存在 (thread_id, sender_id, client_msg_id) 直接回傳既有訊息（冪等）
UPDATE contact_threads
SET last_seq_id = last_seq_id + 1, last_message_at = NOW()
WHERE id = $thread_id
RETURNING last_seq_id;
INSERT INTO contact_messages (...) VALUES (..., $new_seq_id, ...);
COMMIT;
```
