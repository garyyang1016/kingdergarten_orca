use kindergarten_backend::config::AppConfig;
use kindergarten_backend::db::{create_pool, run_migrations};
use kindergarten_backend::notifications::MockLogNotificationAdapter;
use kindergarten_backend::security::rate_limit::RateLimiter;
use kindergarten_backend::storage::LocalStorageBackend;
use kindergarten_backend::ws::hub::WsHub;
use kindergarten_backend::ws::tickets::WsTicketStore;
use kindergarten_backend::{build_router, AppState};
use std::env;
use std::net::SocketAddr;
use std::sync::Arc;
use tokio::net::TcpListener;
use tracing_subscriber::EnvFilter;

#[tokio::main]
async fn main() {
    let _ = dotenvy::dotenv();

    let filter = EnvFilter::try_from_default_env()
        .unwrap_or_else(|_| EnvFilter::new("kindergarten_backend=info,tower_http=info"));
    tracing_subscriber::fmt().with_env_filter(filter).init();

    let config = match AppConfig::from_env() {
        Ok(c) => c,
        Err(e) => {
            tracing::error!(error = %e, "configuration error");
            std::process::exit(1);
        }
    };

    let pool = match create_pool(
        &config.database_url,
        config.db_max_connections,
        config.db_statement_cache_capacity,
    )
    .await
    {
        Ok(p) => p,
        Err(e) => {
            tracing::error!(error = %e, "database connection error");
            std::process::exit(2);
        }
    };

    let cli_migrate = env::args().any(|a| a == "--migrate");
    if cli_migrate || config.run_migrations_on_start {
        if let Err(e) = run_migrations(&pool).await {
            tracing::error!(error = %e, "failed to apply sqlx migrations");
            std::process::exit(3);
        }
        tracing::info!("sqlx migrations applied cleanly");
        if cli_migrate && !env::args().any(|a| a == "--serve") {
            return;
        }
    }

    if let Err(e) = tokio::fs::create_dir_all(config.storage_dir.join("public")).await {
        tracing::warn!(error = %e, "failed to create public upload directory");
    }
    if let Err(e) = tokio::fs::create_dir_all(config.storage_dir.join("private")).await {
        tracing::warn!(error = %e, "failed to create private upload directory");
    }

    let addr: SocketAddr = match format!("{}:{}", config.host, config.port).parse() {
        Ok(a) => a,
        Err(e) => {
            tracing::error!(error = %e, "invalid HOST/PORT bind address");
            std::process::exit(4);
        }
    };

    let state = Arc::new(AppState {
        storage: Arc::new(LocalStorageBackend::new(config.storage_dir.clone())),
        notifier: Arc::new(MockLogNotificationAdapter),
        ws_hub: WsHub::new(),
        ws_tickets: WsTicketStore::new(),
        rate_limiter: RateLimiter::new(),
        config,
        pool,
    });

    let app = build_router(state);
    let listener = match TcpListener::bind(addr).await {
        Ok(l) => l,
        Err(e) => {
            tracing::error!(%addr, error = %e, "failed to bind HTTP server");
            std::process::exit(5);
        }
    };

    tracing::info!(%addr, "kindergarten backend listening");

    axum::serve(listener, app)
        .with_graceful_shutdown(shutdown_signal())
        .await
        .expect("http server failed");
}

async fn shutdown_signal() {
    let _ = tokio::signal::ctrl_c().await;
    tracing::info!("shutdown signal received");
}
