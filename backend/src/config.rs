use std::env;
use std::path::PathBuf;

#[derive(Clone, Debug)]
pub struct AppConfig {
    pub host: String,
    pub port: u16,
    pub database_url: String,
    pub db_max_connections: u32,
    pub db_statement_cache_capacity: usize,
    pub run_migrations_on_start: bool,
    pub cors_origins: Vec<String>,
    pub jwt_secret: String,
    pub media_signing_secret: String,
    pub cookie_secure: bool,
    pub storage_dir: PathBuf,
    pub max_upload_bytes: usize,
    pub access_token_ttl_sec: u64,
    pub refresh_token_ttl_days: i64,
    pub ws_ticket_ttl_sec: u64,
    pub media_signed_url_ttl_sec: u64,
    pub frontend_base_url: String,
    pub invite_default_hours: i64,
}

impl AppConfig {
    pub fn from_env() -> Result<Self, String> {
        let host = env::var("HOST").unwrap_or_else(|_| "127.0.0.1".to_string());
        let port = env::var("PORT")
            .ok()
            .and_then(|v| v.parse::<u16>().ok())
            .unwrap_or(8080);

        let database_url = env::var("DATABASE_URL")
            .map_err(|_| "DATABASE_URL must be set".to_string())?;
        if database_url.trim().is_empty() {
            return Err("DATABASE_URL must not be empty".to_string());
        }

        let db_max_connections = env::var("DB_MAX_CONNECTIONS")
            .ok()
            .and_then(|v| v.parse::<u32>().ok())
            .filter(|&n| n > 0)
            .unwrap_or(10);

        let db_statement_cache_capacity = env::var("DB_STATEMENT_CACHE_CAPACITY")
            .ok()
            .and_then(|v| v.parse::<usize>().ok())
            .unwrap_or(0);

        let run_migrations_on_start = parse_bool_env("RUN_MIGRATIONS_ON_START", false);

        let cors_raw = env::var("CORS_ORIGIN")
            .unwrap_or_else(|_| "http://localhost:5173".to_string());
        let cors_origins: Vec<String> = cors_raw
            .split(',')
            .map(|s| s.trim().to_string())
            .filter(|s| !s.is_empty())
            .collect();

        let jwt_secret = env::var("JWT_SECRET")
            .map_err(|_| "JWT_SECRET must be set (min 32 chars recommended)".to_string())?;
        if jwt_secret.trim().len() < 16 {
            return Err("JWT_SECRET must be at least 16 characters".to_string());
        }

        let media_signing_secret = env::var("MEDIA_SIGNING_SECRET")
            .map_err(|_| "MEDIA_SIGNING_SECRET must be set (min 32 chars recommended)".to_string())?;
        if media_signing_secret.trim().len() < 16 {
            return Err("MEDIA_SIGNING_SECRET must be at least 16 characters".to_string());
        }

        let cookie_secure = parse_bool_env("COOKIE_SECURE", false);

        let storage_dir = PathBuf::from(
            env::var("STORAGE_DIR").unwrap_or_else(|_| "./data/uploads".to_string()),
        );

        let max_upload_bytes = env::var("MAX_UPLOAD_BYTES")
            .ok()
            .and_then(|v| v.parse::<usize>().ok())
            .filter(|&n| n > 0)
            .unwrap_or(10 * 1024 * 1024);

        let access_token_ttl_sec = env::var("ACCESS_TOKEN_TTL_SEC")
            .ok()
            .and_then(|v| v.parse::<u64>().ok())
            .filter(|&n| n >= 60)
            .unwrap_or(900);

        let refresh_token_ttl_days = env::var("REFRESH_TOKEN_TTL_DAYS")
            .ok()
            .and_then(|v| v.parse::<i64>().ok())
            .filter(|&n| n >= 1)
            .unwrap_or(14);

        let ws_ticket_ttl_sec = env::var("WS_TICKET_TTL_SEC")
            .ok()
            .and_then(|v| v.parse::<u64>().ok())
            .filter(|&n| n >= 5)
            .unwrap_or(30);

        let media_signed_url_ttl_sec = env::var("MEDIA_SIGNED_URL_TTL_SEC")
            .ok()
            .and_then(|v| v.parse::<u64>().ok())
            .filter(|&n| n >= 30)
            .unwrap_or(300);

        let frontend_base_url = env::var("FRONTEND_BASE_URL")
            .unwrap_or_else(|_| "http://localhost:5173".to_string());

        let invite_default_hours = env::var("INVITE_DEFAULT_HOURS")
            .ok()
            .and_then(|v| v.parse::<i64>().ok())
            .filter(|&n| n >= 1)
            .unwrap_or(72);

        Ok(Self {
            host,
            port,
            database_url,
            db_max_connections,
            db_statement_cache_capacity,
            run_migrations_on_start,
            cors_origins,
            jwt_secret,
            media_signing_secret,
            cookie_secure,
            storage_dir,
            max_upload_bytes,
            access_token_ttl_sec,
            refresh_token_ttl_days,
            ws_ticket_ttl_sec,
            media_signed_url_ttl_sec,
            frontend_base_url,
            invite_default_hours,
        })
    }
}

fn parse_bool_env(name: &str, default: bool) -> bool {
    match env::var(name) {
        Ok(v) => matches!(
            v.trim().to_ascii_lowercase().as_str(),
            "1" | "true" | "yes" | "on"
        ),
        Err(_) => default,
    }
}
