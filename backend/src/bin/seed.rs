use chrono::{DateTime, NaiveDate, NaiveTime, TimeZone, Utc};
use kindergarten_backend::db::{create_pool, redact_db_error};
use kindergarten_backend::security::password::hash_password;
use serde_json::json;
use std::env;
use uuid::Uuid;

fn u(s: &str) -> Uuid {
    Uuid::parse_str(s).expect("valid fixed seed uuid")
}

#[tokio::main]
async fn main() {
    let _ = dotenvy::dotenv();

    let database_url = match env::var("DATABASE_URL") {
        Ok(v) if !v.trim().is_empty() => v,
        _ => {
            eprintln!("error: DATABASE_URL is not set");
            std::process::exit(1);
        }
    };

    let seed_password = match env::var("SEED_DEFAULT_PASSWORD") {
        Ok(v) if v.trim().len() >= 8 => v,
        _ => {
            eprintln!(
                "error: SEED_DEFAULT_PASSWORD must be set (minimum 8 characters) in your local .env or shell before seeding"
            );
            std::process::exit(1);
        }
    };

    let stmt_cache: usize = env::var("DB_STATEMENT_CACHE_CAPACITY")
        .ok()
        .and_then(|v| v.parse().ok())
        .unwrap_or(0);

    let pool = match create_pool(&database_url, 3, stmt_cache).await {
        Ok(p) => p,
        Err(e) => {
            eprintln!("connect_error: {e}");
            std::process::exit(2);
        }
    };

    let pw_hash = hash_password(&seed_password).expect("argon2id hash");

    // Fixed synthetic IDs for strict idempotency (zero real PII)
    let admin_id = u("01941200-0000-7000-8000-000000000001");
    let teacher1_user_id = u("01941200-0000-7000-8000-000000000010");
    let teacher2_user_id = u("01941200-0000-7000-8000-000000000011");
    let parent1_user_id = u("01941200-0000-7000-8000-000000000031");
    let parent2_user_id = u("01941200-0000-7000-8000-000000000032");

    let cls_sunflower = u("01941200-0000-7000-8000-000000000051");
    let cls_acorn = u("01941200-0000-7000-8000-000000000052");
    let cls_cloud = u("01941200-0000-7000-8000-000000000053");

    let teacher1_profile = u("01941200-0000-7000-8000-000000000061");
    let teacher2_profile = u("01941200-0000-7000-8000-000000000062");

    let student1_id = u("01941200-0000-7000-8000-000000000101");
    let student2_id = u("01941200-0000-7000-8000-000000000102");
    let student3_id = u("01941200-0000-7000-8000-000000000103");

    let thread1_id = u("01941200-0000-7000-8000-000000000201");
    let thread2_id = u("01941200-0000-7000-8000-000000000202");
    let thread3_id = u("01941200-0000-7000-8000-000000000203");

    let entry1_id = u("01941200-0000-7000-8000-000000000301");
    let msg1_id = u("01941200-0000-7000-8000-000000000401");
    let msg2_id = u("01941200-0000-7000-8000-000000000402");

    let ann1_id = u("01941200-0000-7000-8000-000000000501");
    let ann2_id = u("01941200-0000-7000-8000-000000000502");
    let ann3_id = u("01941200-0000-7000-8000-000000000503");

    let slot1_id = u("01941200-0000-7000-8000-000000000601");
    let slot2_id = u("01941200-0000-7000-8000-000000000602");
    let slot3_id = u("01941200-0000-7000-8000-000000000603");

    let booking1_id = u("01941200-0000-7000-8000-000000000651");

    let evt1_id = u("01941200-0000-7000-8000-000000000701");
    let evt2_id = u("01941200-0000-7000-8000-000000000702");
    let evt3_id = u("01941200-0000-7000-8000-000000000703");

    let notif1_id = u("01941200-0000-7000-8000-000000000801");

    let mut tx = pool.begin().await.expect("begin tx");

    // 1. Demo users (synthetic .local addresses, Argon2id hashed SEED_DEFAULT_PASSWORD)
    let users = [
        (admin_id, "admin@sunlitforest.local", "admin", "王雅婷（園長）", "02-0000-1001"),
        (teacher1_user_id, "teacher@sunlitforest.local", "teacher", "林語晴", "02-0000-1010"),
        (teacher2_user_id, "teacher2@sunlitforest.local", "teacher", "周思妤", "02-0000-1011"),
        (parent1_user_id, "parent@sunlitforest.local", "parent", "陳安琪", "0900-000-101"),
        (parent2_user_id, "parent2@sunlitforest.local", "parent", "張哲維", "0900-000-102"),
    ];
    for (id, email, role, full_name, phone) in users {
        sqlx::query(
            "INSERT INTO users (id, email, password_hash, role, full_name, phone, is_active) \
             VALUES ($1, $2, $3, $4::user_role, $5, $6, TRUE) \
             ON CONFLICT (id) DO NOTHING",
        )
        .bind(id)
        .bind(email)
        .bind(&pw_hash)
        .bind(role)
        .bind(full_name)
        .bind(phone)
        .execute(&mut *tx)
        .await
        .map_err(|e| redact_db_error(&e.to_string()))
        .expect("insert user");
    }

    // 2. Classrooms
    let classrooms = [
        (cls_sunflower, "sunflower", "向日葵班", "大班 5–6 歲", 16_i16, "115", 1_i32),
        (cls_acorn, "acorn", "橡果班", "中班 4–5 歲", 14_i16, "115", 2_i32),
        (cls_cloud, "cloud", "雲朵班", "小班 3–4 歲", 12_i16, "115", 3_i32),
    ];
    for (id, code, name, age_group, capacity, school_year, sort_order) in classrooms {
        sqlx::query(
            "INSERT INTO classrooms (id, code, name, age_group, capacity, school_year, sort_order, is_active) \
             VALUES ($1, $2, $3, $4, $5, $6, $7, TRUE) \
             ON CONFLICT (id) DO NOTHING",
        )
        .bind(id)
        .bind(code)
        .bind(name)
        .bind(age_group)
        .bind(capacity)
        .bind(school_year)
        .bind(sort_order)
        .execute(&mut *tx)
        .await
        .expect("insert classroom");
    }

    // 3. Teachers & classroom assignments
    sqlx::query(
        "INSERT INTO teachers \
         (id, user_id, display_name, title, credentials, bio, specialties, years_experience, status, sort_order) \
         VALUES ($1, $2, '林語晴', '向日葵班主導師', '國立幼教系碩士 · AMI 蒙特梭利 3–6 歲認證', \
                 '相信每個孩子都像森林裡的種子，在溫暖、被傾聽的節奏中自然發芽。', \
                 ARRAY['蒙特梭利引導', '自然探索', '繪本共讀'], 8, 'published', 1) \
         ON CONFLICT (id) DO NOTHING",
    )
    .bind(teacher1_profile)
    .bind(teacher1_user_id)
    .execute(&mut *tx)
    .await
    .expect("insert teacher 1");

    sqlx::query(
        "INSERT INTO teachers \
         (id, user_id, display_name, title, credentials, bio, specialties, years_experience, status, sort_order) \
         VALUES ($1, $2, '周思妤', '橡果班導師', '幼兒保育學系 · 兒童感統指導證書', \
                 '擅長以音樂律動與美感手作，陪伴孩子探索感官與情緒表達。', \
                 ARRAY['感官律動', '藝術創作', '食農教育'], 6, 'published', 2) \
         ON CONFLICT (id) DO NOTHING",
    )
    .bind(teacher2_profile)
    .bind(teacher2_user_id)
    .execute(&mut *tx)
    .await
    .expect("insert teacher 2");

    for (cid, tid, is_lead) in [
        (cls_sunflower, teacher1_profile, true),
        (cls_acorn, teacher2_profile, true),
    ] {
        sqlx::query(
            "INSERT INTO classroom_teachers (classroom_id, teacher_id, is_lead) \
             VALUES ($1, $2, $3) ON CONFLICT (classroom_id, teacher_id) DO NOTHING",
        )
        .bind(cid)
        .bind(tid)
        .bind(is_lead)
        .execute(&mut *tx)
        .await
        .expect("insert classroom_teachers");
    }

    // 4. Students & guardian links
    let students = [
        (
            student1_id,
            cls_sunflower,
            "林小禾",
            Some("小禾"),
            NaiveDate::from_ymd_opt(2021, 3, 18).unwrap(),
            Some("花生過敏（輕微）"),
            Some("午睡喜歡帶著小方巾"),
        ),
        (
            student2_id,
            cls_sunflower,
            "林小麥",
            Some("小麥"),
            NaiveDate::from_ymd_opt(2021, 10, 5).unwrap(),
            None,
            Some("喜愛戶外攀爬活動"),
        ),
        (
            student3_id,
            cls_acorn,
            "張樂樂",
            Some("樂樂"),
            NaiveDate::from_ymd_opt(2022, 6, 12).unwrap(),
            Some("乳製品減量"),
            Some("入園時喜歡先到繪本角"),
        ),
    ];
    for (id, cid, full_name, nickname, birth_date, allergies, health_note) in students {
        sqlx::query(
            "INSERT INTO students \
             (id, classroom_id, full_name, nickname, birth_date, allergies, health_note, is_active) \
             VALUES ($1, $2, $3, $4, $5, $6, $7, TRUE) \
             ON CONFLICT (id) DO NOTHING",
        )
        .bind(id)
        .bind(cid)
        .bind(full_name)
        .bind(nickname)
        .bind(birth_date)
        .bind(allergies)
        .bind(health_note)
        .execute(&mut *tx)
        .await
        .expect("insert student");
    }

    for (sid, uid, rel, primary_pickup) in [
        (student1_id, parent1_user_id, "mother", true),
        (student2_id, parent1_user_id, "mother", true),
        (student3_id, parent2_user_id, "father", true),
    ] {
        sqlx::query(
            "INSERT INTO student_guardians \
             (student_id, guardian_user_id, relationship, is_primary_pickup, can_sign_contact_book) \
             VALUES ($1, $2, $3, $4, TRUE) \
             ON CONFLICT (student_id, guardian_user_id) DO NOTHING",
        )
        .bind(sid)
        .bind(uid)
        .bind(rel)
        .bind(primary_pickup)
        .execute(&mut *tx)
        .await
        .expect("insert student_guardian");
    }

    // 5. Teaching philosophy sections
    let sections = [
        (
            u("01941200-0000-7000-8000-000000000901"),
            "vision",
            "vision",
            "讓童年長出自己的光",
            Some("溫暖自然 · 蒙特梭利生活教育"),
            "向日葵森林幼兒園以尊重兒童步調為核心，結合自然探索、感官教具與生活自理，陪伴 3–6 歲孩子安心成長。",
            json!({ "pillar": "core" }),
            1,
        ),
        (
            u("01941200-0000-7000-8000-000000000902"),
            "montessori-daily",
            "theme",
            "蒙特梭利混齡工作時間",
            Some("專注力與秩序感培養"),
            "每日上午保留 90 分鐘完整工作週期，孩子能自由選擇日常生活、感官、語言與數學教具，並練習收拾歸位。",
            json!({ "duration_min": 90 }),
            2,
        ),
        (
            u("01941200-0000-7000-8000-000000000903"),
            "schedule-morning",
            "schedule_item",
            "晨間入園與戶外自由探索",
            Some("08:00 – 09:30"),
            "體溫量測、問候老師，在庭院澆花觀察植物或於體能草皮區暖身。",
            json!({ "time": "08:00", "icon": "sun" }),
            3,
        ),
        (
            u("01941200-0000-7000-8000-000000000904"),
            "schedule-afternoon",
            "schedule_item",
            "午休、點心與主題分享",
            Some("13:00 – 16:00"),
            "安穩午睡後享用現煮午點，透過繪本與戲劇分享當日發現。",
            json!({ "time": "13:00", "icon": "book" }),
            4,
        ),
    ];
    for (id, slug, section_type, title, subtitle, body_md, meta_json, sort_order) in sections {
        sqlx::query(
            "INSERT INTO philosophy_sections \
             (id, slug, section_type, title, subtitle, body_md, meta_json, status, sort_order, updated_by) \
             VALUES ($1, $2, $3, $4, $5, $6, $7, 'published', $8, $9) \
             ON CONFLICT (id) DO NOTHING",
        )
        .bind(id)
        .bind(slug)
        .bind(section_type)
        .bind(title)
        .bind(subtitle)
        .bind(body_md)
        .bind(meta_json)
        .bind(sort_order)
        .bind(admin_id)
        .execute(&mut *tx)
        .await
        .expect("insert philosophy");
    }

    // 6. Facilities
    let facilities = [
        (
            u("01941200-0000-7000-8000-000000000921"),
            "outdoor",
            "森林草皮探索廣場",
            Some("戶外 120 坪"),
            "天然草皮、沙坑與原木平衡木設施，讓孩子在四季陽光下發展大肌肉協調與合作遊戲。",
            json!(["防撞軟墊檢驗", "每日紫外線消毒", "天然無毒草皮"]),
            1,
        ),
        (
            u("01941200-0000-7000-8000-000000000922"),
            "montessori",
            "木質蒙特梭利教具室",
            Some("室內 38 坪"),
            "全室採低矮開放式樺木層架，依生活、感官、語文與數學分區陳列，培養自主選擇與秩序感。",
            json!(["低甲醛原木認證", "圓角防夾設計"]),
            2,
        ),
        (
            u("01941200-0000-7000-8000-000000000923"),
            "library",
            "樹洞繪本閱讀角",
            Some("室內 18 坪"),
            "精選超過 1,500 冊中英自然與情緒繪本，搭配柔和採光與棉麻抱枕，打造安靜共讀角落。",
            json!(["護眼柔和照明", "定期臭氧書櫃清潔"]),
            3,
        ),
    ];
    for (id, zone, name, area_label, description, safety_badges, sort_order) in facilities {
        sqlx::query(
            "INSERT INTO facilities \
             (id, zone, name, area_label, description, safety_badges, status, sort_order, updated_by) \
             VALUES ($1, $2::facility_zone, $3, $4, $5, $6, 'published', $7, $8) \
             ON CONFLICT (id) DO NOTHING",
        )
        .bind(id)
        .bind(zone)
        .bind(name)
        .bind(area_label)
        .bind(description)
        .bind(safety_badges)
        .bind(sort_order)
        .bind(admin_id)
        .execute(&mut *tx)
        .await
        .expect("insert facility");
    }

    // 7. Announcements
    let pub_ts1: DateTime<Utc> = Utc.with_ymd_and_hms(2026, 12, 20, 1, 0, 0).unwrap();
    let pub_ts2: DateTime<Utc> = Utc.with_ymd_and_hms(2026, 12, 18, 2, 0, 0).unwrap();
    let pub_ts3: DateTime<Utc> = Utc.with_ymd_and_hms(2026, 12, 15, 3, 0, 0).unwrap();

    for (id, cat, title, summary, body_md, is_pinned, pub_at) in [
        (
            ann1_id,
            "admission",
            "115 學年度新生參觀預約開放報名",
            "開放週三、週五與週六上午場次，每場限量 8 組家庭。",
            "歡迎準新生家長預約實地參訪！活動包含教學理念導覽、教室觀摩與園長 Q&A，請透過「預約參觀」頁面線上登記。",
            true,
            pub_ts1,
        ),
        (
            ann2_id,
            "event",
            "冬至親子湯圓手作日活動通知",
            "12 月 26 日（週六）上午舉辦親子搓湯圓與冬季繪本劇場。",
            "請參加家庭攜帶小水壺與替換衣物即可，園方將準備圍裙與天然食材（紫薯、抹茶與糯米）。",
            false,
            pub_ts2,
        ),
        (
            ann3_id,
            "health",
            "冬季呼吸道保健與晨間體溫量測提醒",
            "入園前請在家先量測體溫，若有發燒或明顯不適請安心在家休息。",
            "為守護全園孩子的健康，本園每日進行教室通風、教具擦拭與空氣清淨機運作，感謝家長一同配合。",
            false,
            pub_ts3,
        ),
    ] {
        sqlx::query(
            "INSERT INTO announcements \
             (id, category, title, summary, body_md, is_pinned, status, publish_at, author_id) \
             VALUES ($1, $2::ann_category, $3, $4, $5, $6, 'published', $7, $8) \
             ON CONFLICT (id) DO NOTHING",
        )
        .bind(id)
        .bind(cat)
        .bind(title)
        .bind(summary)
        .bind(body_md)
        .bind(is_pinned)
        .bind(pub_at)
        .bind(admin_id)
        .execute(&mut *tx)
        .await
        .expect("insert announcement");
    }

    // 8. Tour slots (capacity 8 each; slot1 has 1 seeded demo booking)
    let slots = [
        (
            slot1_id,
            NaiveDate::from_ymd_opt(2027, 1, 6).unwrap(),
            NaiveTime::from_hms_opt(10, 0, 0).unwrap(),
            NaiveTime::from_hms_opt(11, 0, 0).unwrap(),
            8_i16,
            1_i16,
            "教學大樓 1F 接待廳",
        ),
        (
            slot2_id,
            NaiveDate::from_ymd_opt(2027, 1, 8).unwrap(),
            NaiveTime::from_hms_opt(10, 0, 0).unwrap(),
            NaiveTime::from_hms_opt(11, 0, 0).unwrap(),
            8_i16,
            0_i16,
            "教學大樓 1F 接待廳",
        ),
        (
            slot3_id,
            NaiveDate::from_ymd_opt(2027, 1, 9).unwrap(),
            NaiveTime::from_hms_opt(9, 30, 0).unwrap(),
            NaiveTime::from_hms_opt(10, 30, 0).unwrap(),
            8_i16,
            0_i16,
            "森林草皮廣場集合",
        ),
    ];
    for (id, date, start_t, end_t, cap, booked, loc) in slots {
        sqlx::query(
            "INSERT INTO tour_slots \
             (id, slot_date, start_time, end_time, capacity, booked_count, is_open, location, notes, created_by) \
             VALUES ($1, $2, $3, $4, $5, $6, TRUE, $7, '每場上限 8 組家庭，約 60 分鐘。', $8) \
             ON CONFLICT (id) DO NOTHING",
        )
        .bind(id)
        .bind(date)
        .bind(start_t)
        .bind(end_t)
        .bind(cap)
        .bind(booked)
        .bind(loc)
        .bind(admin_id)
        .execute(&mut *tx)
        .await
        .expect("insert tour slot");
    }

    // Seed one confirmed demo tour booking (matches slot1 booked_count = 1)
    sqlx::query(
        "INSERT INTO tour_bookings \
         (id, booking_code, slot_id, parent_name, phone, email, child_name, child_birth_date, \
          attendee_adults, attendee_kids, expected_enrollment, note, status, admin_note, reviewed_by, reviewed_at) \
         VALUES ($1, 'SF-2027-DEMO', $2, '李晴嵐', '0900-123-456', 'demo-guest@sunlitforest.local', \
                 '李小樹', $3, 2, 1, '115 學年度下學期', '想了解混齡作息與餐點安排', \
                 'confirmed', '已電話確認出席', $4, NOW()) \
         ON CONFLICT (id) DO NOTHING",
    )
    .bind(booking1_id)
    .bind(slot1_id)
    .bind(NaiveDate::from_ymd_opt(2023, 2, 14).unwrap())
    .bind(admin_id)
    .execute(&mut *tx)
    .await
    .expect("insert demo tour booking");

    // 9. Calendar events with bidirectional links to announcements and tour slots
    let events = [
        (
            evt1_id,
            "festival",
            "冬至親子湯圓手作日",
            Some("森林草皮廣場 / 多功能廳"),
            Utc.with_ymd_and_hms(2026, 12, 26, 1, 30, 0).unwrap(),
            Utc.with_ymd_and_hms(2026, 12, 26, 4, 0, 0).unwrap(),
            Some(ann2_id),
            None,
        ),
        (
            evt2_id,
            "tour",
            "115 學年度新生環境參觀日（週三場）",
            Some("教學大樓 1F 接待廳"),
            Utc.with_ymd_and_hms(2027, 1, 6, 2, 0, 0).unwrap(),
            Utc.with_ymd_and_hms(2027, 1, 6, 3, 0, 0).unwrap(),
            Some(ann1_id),
            Some(slot1_id),
        ),
        (
            evt3_id,
            "workshop",
            "親子共讀與情緒引導講座",
            Some("樹洞繪本閱讀角"),
            Utc.with_ymd_and_hms(2027, 1, 16, 2, 0, 0).unwrap(),
            Utc.with_ymd_and_hms(2027, 1, 16, 4, 0, 0).unwrap(),
            None,
            None,
        ),
    ];
    for (id, cat, title, loc, starts_at, ends_at, linked_ann, linked_slot) in events {
        sqlx::query(
            "INSERT INTO calendar_events \
             (id, category, title, location, starts_at, ends_at, is_all_day, description, \
              linked_announcement_id, linked_tour_slot_id, status, created_by) \
             VALUES ($1, $2::event_category, $3, $4, $5, $6, FALSE, '歡迎家長踴躍參與。', $7, $8, 'published', $9) \
             ON CONFLICT (id) DO NOTHING",
        )
        .bind(id)
        .bind(cat)
        .bind(title)
        .bind(loc)
        .bind(starts_at)
        .bind(ends_at)
        .bind(linked_ann)
        .bind(linked_slot)
        .bind(admin_id)
        .execute(&mut *tx)
        .await
        .expect("insert calendar event");
    }

    // 10. Contact book entry, threads, messages & notification
    let entry_date = NaiveDate::from_ymd_opt(2026, 12, 25).unwrap();
    sqlx::query(
        "INSERT INTO contact_book_entries \
         (id, student_id, classroom_id, entry_date, status, meals_json, water_ml, nap_start, nap_end, \
          nap_quality, temperatures_json, bowel_note, mood_tags, health_note, pickup_info, \
          teacher_note, author_teacher_id, published_at) \
         VALUES ($1, $2, $3, $4, 'published', $5, 680, '12:55', '14:25', '安穩熟睡', $6, \
                 '正常 1 次', ARRAY['開心', '專注'], '精神活力良好', '17:10 媽媽接送', \
                 '今天小禾在感官區完成了色板配對，還主動幫助弟弟收拾積木喔！', $7, NOW()) \
         ON CONFLICT (id) DO NOTHING",
    )
    .bind(entry1_id)
    .bind(student1_id)
    .bind(cls_sunflower)
    .bind(entry_date)
    .bind(json!({
        "breakfast": "全盤吃完",
        "lunch": "主動再添半碗",
        "snack": "紫米桂圓粥完食",
        "note": "對蔬菜接受度提升"
    }))
    .bind(json!([
        { "at": "08:15", "c": 36.5 },
        { "at": "14:30", "c": 36.4 }
    ]))
    .bind(teacher1_user_id)
    .execute(&mut *tx)
    .await
    .expect("insert contact book entry");

    for (tid, sid, last_seq) in [
        (thread1_id, student1_id, 2_i64),
        (thread2_id, student2_id, 0_i64),
        (thread3_id, student3_id, 0_i64),
    ] {
        sqlx::query(
            "INSERT INTO contact_threads (id, student_id, last_seq_id, last_message_at) \
             VALUES ($1, $2, $3, CASE WHEN $3 > 0 THEN NOW() ELSE NULL END) \
             ON CONFLICT (id) DO NOTHING",
        )
        .bind(tid)
        .bind(sid)
        .bind(last_seq)
        .execute(&mut *tx)
        .await
        .expect("insert contact thread");
    }

    sqlx::query(
        "INSERT INTO contact_messages \
         (id, thread_id, seq_id, client_msg_id, sender_id, sender_role, body) \
         VALUES ($1, $2, 1, 'seed_msg_001', $3, 'parent', \
                 '老師早安！想請問明天冬至親子日需要幫小禾準備圍裙嗎？') \
         ON CONFLICT (id) DO NOTHING",
    )
    .bind(msg1_id)
    .bind(thread1_id)
    .bind(parent1_user_id)
    .execute(&mut *tx)
    .await
    .expect("insert msg 1");

    sqlx::query(
        "INSERT INTO contact_messages \
         (id, thread_id, seq_id, client_msg_id, sender_id, sender_role, body) \
         VALUES ($1, $2, 2, 'seed_msg_002', $3, 'teacher', \
                 '媽媽早安！只需帶小水壺與替換衣物即可，圍裙園方會準備喔！') \
         ON CONFLICT (id) DO NOTHING",
    )
    .bind(msg2_id)
    .bind(thread1_id)
    .bind(teacher1_user_id)
    .execute(&mut *tx)
    .await
    .expect("insert msg 2");

    sqlx::query(
        "INSERT INTO notifications (id, user_id, kind, title, body, payload_json, is_read) \
         VALUES ($1, $2, 'contact_entry_published', '今日聯絡簿已發布', \
                 '林小禾 · 2026-12-25 作息與老師叮嚀已更新', $3, FALSE) \
         ON CONFLICT (id) DO NOTHING",
    )
    .bind(notif1_id)
    .bind(parent1_user_id)
    .bind(json!({
        "student_id": student1_id,
        "entry_id": entry1_id,
        "entry_date": entry_date,
    }))
    .execute(&mut *tx)
    .await
    .expect("insert notification");

    tx.commit().await.expect("commit seed tx");
    println!("seed_ok: idempotent demo dataset ensured");
}
