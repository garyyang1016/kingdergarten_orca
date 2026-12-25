use sqlx::postgres::{PgConnectOptions, PgPoolOptions};
use sqlx::{PgPool, Row};
use std::str::FromStr;
use std::time::Duration;

/// Redacts any postgres connection string or credential-looking tokens from error text.
pub fn redact_db_error(raw: &str) -> String {
    let mut out = String::with_capacity(raw.len());
    let mut rest = raw;
    for scheme in ["postgres://", "postgresql://"] {
        while let Some(pos) = rest.find(scheme) {
            out.push_str(&rest[..pos]);
            out.push_str("[REDACTED_DB_URL]");
            let after = &rest[pos + scheme.len()..];
            let end = after
                .find(|c: char| c.is_whitespace() || c == '\'' || c == '"' || c == ')')
                .unwrap_or(after.len());
            rest = &after[end..];
        }
    }
    out.push_str(rest);
    out
}

/// Builds a PostgreSQL connection pool tuned for both direct PG and PgBouncer transaction pooling.
/// Keeps all TLS/URL security parameters intact from `database_url`.
pub async fn create_pool(
    database_url: &str,
    max_connections: u32,
    statement_cache_capacity: usize,
) -> Result<PgPool, String> {
    let opts = PgConnectOptions::from_str(database_url)
        .map_err(|e| format!("failed to parse DATABASE_URL: {}", redact_db_error(&e.to_string())))?
        .statement_cache_capacity(statement_cache_capacity);

    PgPoolOptions::new()
        .max_connections(max_connections)
        .acquire_timeout(Duration::from_secs(15))
        .idle_timeout(Duration::from_secs(300))
        .connect_with(opts)
        .await
        .map_err(|e| format!("failed to connect to PostgreSQL: {}", redact_db_error(&e.to_string())))
}

/// Embedded sqlx migrations compiled from `/backend/migrations/`.
pub static MIGRATOR: sqlx::migrate::Migrator = sqlx::migrate!("./migrations");

/// Applies all pending `.up.sql` migrations via sqlx.
pub async fn run_migrations(pool: &PgPool) -> Result<(), String> {
    MIGRATOR
        .run(pool)
        .await
        .map_err(|e| format!("sqlx migration failed: {}", redact_db_error(&e.to_string())))
}

/// Reverts migrations down to `target_version` (exclusive of target_version; e.g. 0 reverts all).
pub async fn revert_migrations(pool: &PgPool, target_version: i64) -> Result<(), String> {
    MIGRATOR
        .undo(pool, target_version)
        .await
        .map_err(|e| format!("sqlx migration revert failed: {}", redact_db_error(&e.to_string())))
}

/// Returns basic schema verification summary (public table count and applied migration count).
pub async fn schema_summary(pool: &PgPool) -> Result<(Vec<String>, i64), String> {
    let rows = sqlx::query(
        "SELECT table_name FROM information_schema.tables \
         WHERE table_schema = 'public' AND table_type = 'BASE TABLE' \
         ORDER BY table_name",
    )
    .fetch_all(pool)
    .await
    .map_err(|e| redact_db_error(&e.to_string()))?;

    let tables: Vec<String> = rows
        .into_iter()
        .map(|r| r.get::<String, _>("table_name"))
        .collect();

    let applied: i64 = sqlx::query_scalar("SELECT COUNT(*) FROM _sqlx_migrations WHERE success = true")
        .fetch_one(pool)
        .await
        .map_err(|e| redact_db_error(&e.to_string()))?;

    Ok((tables, applied))
}
