use kindergarten_backend::db;
use sqlx::Row;
use std::env;

#[tokio::main]
async fn main() {
    let _ = dotenvy::dotenv();
    let args: Vec<String> = env::args().skip(1).collect();
    let cmd = args.first().map(|s| s.as_str()).unwrap_or("run");

    let database_url = match env::var("DATABASE_URL") {
        Ok(v) if !v.trim().is_empty() => v,
        _ => {
            eprintln!("error: DATABASE_URL is not set");
            std::process::exit(1);
        }
    };

    // Report only non-secret connection characteristics (never host/user/password).
    let has_pooler = database_url.contains("-pooler");
    let has_sslmode_require = database_url.contains("sslmode=require");
    let has_channel_binding = database_url.contains("channel_binding=require");
    println!(
        "db_flags: pooler={has_pooler} sslmode_require={has_sslmode_require} channel_binding_require={has_channel_binding}"
    );

    let stmt_cache: usize = env::var("DB_STATEMENT_CACHE_CAPACITY")
        .ok()
        .and_then(|v| v.parse().ok())
        .unwrap_or(0);

    let pool = match db::create_pool(&database_url, 3, stmt_cache).await {
        Ok(p) => p,
        Err(e) => {
            eprintln!("connect_error: {e}");
            std::process::exit(2);
        }
    };

    match cmd {
        "probe" => {
            match sqlx::query("SELECT current_setting('server_version') AS ver, current_database() AS db")
                .fetch_one(&pool)
                .await
            {
                Ok(row) => {
                    let ver: String = row.get("ver");
                    println!("probe_ok: server_version={ver} stmt_cache={stmt_cache}");
                }
                Err(e) => {
                    eprintln!("probe_error: {}", db::redact_db_error(&e.to_string()));
                    std::process::exit(3);
                }
            }
        }
        "run" => {
            if let Err(e) = db::run_migrations(&pool).await {
                eprintln!("migrate_error: {e}");
                std::process::exit(4);
            }
            match db::schema_summary(&pool).await {
                Ok((tables, applied)) => {
                    let domain_tables: Vec<&String> =
                        tables.iter().filter(|t| t.as_str() != "_sqlx_migrations").collect();
                    println!(
                        "migrate_ok: applied_migrations={applied} total_public_tables={} domain_tables={}",
                        tables.len(),
                        domain_tables.len()
                    );
                    println!("tables: {}", tables.join(", "));
                }
                Err(e) => {
                    eprintln!("summary_error: {e}");
                    std::process::exit(5);
                }
            }
        }
        "info" => {
            match sqlx::query(
                "SELECT version, description, success FROM _sqlx_migrations ORDER BY version",
            )
            .fetch_all(&pool)
            .await
            {
                Ok(rows) => {
                    for row in rows {
                        let v: i64 = row.get("version");
                        let desc: String = row.get("description");
                        let ok: bool = row.get("success");
                        println!("{v:06} {desc} success={ok}");
                    }
                }
                Err(e) => {
                    eprintln!("info_error: {}", db::redact_db_error(&e.to_string()));
                    std::process::exit(6);
                }
            }
        }
        "revert" => {
            let target: i64 = args
                .get(1)
                .and_then(|s| s.parse().ok())
                .unwrap_or(0);
            if let Err(e) = db::revert_migrations(&pool, target).await {
                eprintln!("revert_error: {e}");
                std::process::exit(7);
            }
            println!("revert_ok: target_version={target}");
        }
        other => {
            eprintln!("unknown subcommand: {other} (expected: probe | run | info | revert [version])");
            std::process::exit(1);
        }
    }
}
