# Kindergarten Backend (`kingdergarten_orca`)

Rust + Axum + PostgreSQL (`sqlx`) + WebSocket backend implementing the Phase 1 SA/SD specifications (`ui-design/specs/`) for **向日葵森林幼兒園** (provisional brand).

## Requirements

- Rust toolchain: `rustc 1.101.0` / `cargo 1.101.0`
- PostgreSQL database reachable via `DATABASE_URL` (tested against Neon PostgreSQL 18.7 with `-pooler` + `sslmode=require&channel_binding=require` and `DB_STATEMENT_CACHE_CAPACITY=0`)
- No Docker required; runs directly on your machine.

## Environment Variables

Copy `.env.example` to `.env` (never commit `.env`):

| Variable | Description | Default |
| --- | --- | --- |
| `HOST` | Bind host | `127.0.0.1` |
| `PORT` | Bind port | `8080` |
| `CORS_ORIGIN` | Allowed origins (comma-separated) | `http://localhost:5173` |
| `FRONTEND_BASE_URL` | Base URL for parent invitation links | `http://localhost:5173` |
| `DATABASE_URL` | PostgreSQL connection URL | *(required)* |
| `DB_MAX_CONNECTIONS` | Max pool connections | `10` |
| `DB_STATEMENT_CACHE_CAPACITY` | Prepared statement cache (`0` recommended for PgBouncer / `-pooler`) | `0` |
| `RUN_MIGRATIONS_ON_START` | Auto-run `sqlx::migrate!()` on HTTP server startup | `false` |
| `JWT_SECRET` | HS256 signing key for 15-minute access JWTs | *(required, >= 16 chars; 32+ recommended)* |
| `MEDIA_SIGNING_SECRET` | HMAC-SHA256 signing key for private media URLs | *(required, >= 16 chars; 32+ recommended)* |
| `COOKIE_SECURE` | Set `Secure` attribute on `sf_refresh_token` cookie (`true` for HTTPS) | `false` |
| `ACCESS_TOKEN_TTL_SEC` | Access JWT lifetime (seconds) | `900` |
| `REFRESH_TOKEN_TTL_DAYS` | Refresh token lifetime (days) | `14` |
| `WS_TICKET_TTL_SEC` | Single-use WS handshake ticket TTL (seconds) | `30` |
| `MEDIA_SIGNED_URL_TTL_SEC` | Private media signed URL TTL (seconds) | `300` |
| `INVITE_DEFAULT_HOURS` | Default parent invitation expiry (hours) | `72` |
| `STORAGE_DIR` | Local root for `public/` and `private/` media uploads | `./data/uploads` |
| `MAX_UPLOAD_BYTES` | Maximum upload size in bytes | `10485760` (10 MiB) |
| `SEED_DEFAULT_PASSWORD` | Local dev password used by `cargo run --bin seed` | *(required only for seed)* |
| `RUST_LOG` | Tracing log level filter | `kindergarten_backend=info,tower_http=info` |

## Migrations (`sqlx`)

All 8 reversible migration pairs (`000001`–`000008`, 23 domain tables + `_sqlx_migrations`) live in `./migrations/`.

Built-in migration CLI:

```powershell
# Verify connectivity & TLS
cargo run --bin migrate -- probe

# Apply pending migrations
cargo run --bin migrate -- run

# Show applied migration versions
cargo run --bin migrate -- info

# Revert down to target version (0 reverts all)
cargo run --bin migrate -- revert 0
```

Alternatively, pass `--migrate` to the server binary (`cargo run -- --migrate`), or use `sqlx-cli` (`sqlx migrate run` / `sqlx migrate revert` / `sqlx migrate info`).

## Seed (Idempotent Local Dev Data)

Set `SEED_DEFAULT_PASSWORD` in your local `.env` (or shell), then run:

```powershell
cargo run --bin seed
```

Demo synthetic accounts created (`.local` domain, no real PII):
- Admin: `admin@sunlitforest.local`
- Teachers: `teacher@sunlitforest.local`, `teacher2@sunlitforest.local`
- Parents: `parent@sunlitforest.local`, `parent2@sunlitforest.local`
- Demo tour booking lookup: code `SF-2027-DEMO`, phone last 4 digits `3456`

Running `cargo run --bin seed` repeatedly is safe and preserves row counts.

## Run Server

```powershell
cargo run
```

Default URL: `http://127.0.0.1:8080`
- Health check: `GET /health` and `GET /api/v1/health`
- REST base path: `/api/v1` (all 48 paths from `ui-design/specs/openapi.yaml` v1.1)
- WebSocket endpoint: `ws://127.0.0.1:8080/api/v1/ws?ticket=<opaque_ticket>`

## Tests

Unit tests do not require a live database:

```powershell
cargo check
cargo test
```
