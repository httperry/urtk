mod git;
mod hardware;
mod mcp;
mod models;
mod prechecks;

use std::net::SocketAddr;
use std::path::PathBuf;
use std::sync::Arc;

use axum::extract::{DefaultBodyLimit, State};
use axum::http::StatusCode;
use axum::response::IntoResponse;
use axum::routing::{get, post};
use axum::{Json, Router};
use serde_json::{json, Value};
use tokio::sync::Semaphore;

use crate::git::{detect_language, diff_commits, ensure_cached_repo, inspect_repo, read_blob, resolve_sha};
use crate::hardware::{parse_bom_csv, run_kicad_check};
use crate::mcp::handle_mcp;
use crate::models::{
    BomParseRequest, KicadCheckRequest, PreCheckRequest, RepoBlobRequest, RepoBlobResponse,
    RepoDiffRequest, RepoInspectRequest,
};
use crate::prechecks::run_prechecks;

#[derive(Clone)]
struct AppState {
    cache_root: PathBuf,
    // Keep heavy EDA/CAD subprocesses strictly bounded on a single Orchard host
    heavy_semaphore: Arc<Semaphore>,
}

async fn health() -> impl IntoResponse {
    Json(json!({
        "ok": true,
        "service": "urtk-engine",
        "version": env!("CARGO_PKG_VERSION")
    }))
}

async fn repos_inspect(
    State(state): State<AppState>,
    Json(req): Json<RepoInspectRequest>,
) -> impl IntoResponse {
    match inspect_repo(
        &state.cache_root,
        &req.repo_url,
        req.commit_sha.as_deref(),
        req.max_commits.unwrap_or(25),
    )
    .await
    {
        Ok(res) => (StatusCode::OK, Json(json!(res))),
        Err(err) => (StatusCode::BAD_REQUEST, Json(json!({ "error": err }))),
    }
}

async fn repos_blob(
    State(state): State<AppState>,
    Json(req): Json<RepoBlobRequest>,
) -> impl IntoResponse {
    let dir = match ensure_cached_repo(&state.cache_root, &req.repo_url).await {
        Ok(d) => d,
        Err(err) => return (StatusCode::BAD_REQUEST, Json(json!({ "error": err }))),
    };
    let sha = match resolve_sha(&dir, req.commit_sha.as_deref()).await {
        Ok(s) => s,
        Err(err) => return (StatusCode::BAD_REQUEST, Json(json!({ "error": err }))),
    };
    match read_blob(&dir, &sha, &req.path).await {
        Ok(content) => {
            let size = content.len();
            let res = RepoBlobResponse {
                language: detect_language(&req.path),
                path: req.path,
                commit_sha: sha,
                size,
                content,
            };
            (StatusCode::OK, Json(json!(res)))
        }
        Err(err) => (StatusCode::NOT_FOUND, Json(json!({ "error": err }))),
    }
}

async fn repos_diff(
    State(state): State<AppState>,
    Json(req): Json<RepoDiffRequest>,
) -> impl IntoResponse {
    let dir = match ensure_cached_repo(&state.cache_root, &req.repo_url).await {
        Ok(d) => d,
        Err(err) => return (StatusCode::BAD_REQUEST, Json(json!({ "error": err }))),
    };
    match diff_commits(&dir, &req.from_sha, &req.to_sha).await {
        Ok(files) => (StatusCode::OK, Json(json!({ "files": files }))),
        Err(err) => (StatusCode::BAD_REQUEST, Json(json!({ "error": err }))),
    }
}

async fn repos_prechecks(
    State(state): State<AppState>,
    Json(req): Json<PreCheckRequest>,
) -> impl IntoResponse {
    match run_prechecks(&state.cache_root, &req).await {
        Ok(res) => (StatusCode::OK, Json(json!(res))),
        Err(err) => (StatusCode::BAD_REQUEST, Json(json!({ "error": err }))),
    }
}

async fn hardware_bom(Json(req): Json<BomParseRequest>) -> impl IntoResponse {
    (StatusCode::OK, Json(parse_bom_csv(&req.csv, req.declared_total)))
}

async fn hardware_drc(
    State(state): State<AppState>,
    Json(req): Json<KicadCheckRequest>,
) -> impl IntoResponse {
    let _permit = state.heavy_semaphore.acquire().await;
    let dir = match ensure_cached_repo(&state.cache_root, &req.repo_url).await {
        Ok(d) => d,
        Err(err) => return (StatusCode::BAD_REQUEST, Json(json!({ "error": err }))),
    };
    let sha = match resolve_sha(&dir, req.commit_sha.as_deref()).await {
        Ok(s) => s,
        Err(err) => return (StatusCode::BAD_REQUEST, Json(json!({ "error": err }))),
    };
    let report = run_kicad_check(&dir, &sha, &req.file_path, &req.check).await;
    (StatusCode::OK, Json(json!(report)))
}

async fn mcp_endpoint(State(state): State<AppState>, Json(body): Json<Value>) -> impl IntoResponse {
    (StatusCode::OK, Json(handle_mcp(&state.cache_root, body).await))
}

#[tokio::main]
async fn main() {
    tracing_subscriber::fmt()
        .with_env_filter(
            tracing_subscriber::EnvFilter::try_from_default_env()
                .unwrap_or_else(|_| "urtk_engine=info".into()),
        )
        .init();

    let port: u16 = std::env::var("URTK_ENGINE_PORT")
        .ok()
        .and_then(|s| s.parse().ok())
        .unwrap_or(8787);
    let cache_root = std::env::var("URTK_CACHE_DIR")
        .map(PathBuf::from)
        .unwrap_or_else(|_| PathBuf::from(".urtk-cache"));
    let max_heavy: usize = std::env::var("URTK_MAX_HEAVY_JOBS")
        .ok()
        .and_then(|s| s.parse().ok())
        .unwrap_or(2);

    let state = AppState {
        cache_root,
        heavy_semaphore: Arc::new(Semaphore::new(max_heavy.max(1))),
    };

    let app = Router::new()
        .route("/health", get(health))
        .route("/repos/inspect", post(repos_inspect))
        .route("/repos/blob", post(repos_blob))
        .route("/repos/diff", post(repos_diff))
        .route("/repos/prechecks", post(repos_prechecks))
        .route("/hardware/bom", post(hardware_bom))
        .route("/hardware/drc", post(hardware_drc))
        .route("/mcp", post(mcp_endpoint))
        .layer(DefaultBodyLimit::max(2 * 1024 * 1024))
        .with_state(state);

    let addr = SocketAddr::from(([127, 0, 0, 1], port));
    tracing::info!("urtk-engine listening on http://{addr}");
    let listener = tokio::net::TcpListener::bind(addr).await.expect("bind failed");
    axum::serve(listener, app).await.expect("serve failed");
}
