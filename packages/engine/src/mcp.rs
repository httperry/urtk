use std::path::Path;

use serde_json::{json, Value};

use crate::git::{diff_commits, ensure_cached_repo, inspect_repo};
use crate::models::PreCheckRequest;
use crate::prechecks::run_prechecks;

/// Minimal JSON-RPC 2.0 MCP endpoint for lead / second-pass reviewers
/// to inspect repositories, diff commits, and check tree hashes for double-dipping.
pub async fn handle_mcp(cache_root: &Path, body: Value) -> Value {
    let id = body.get("id").cloned().unwrap_or(Value::Null);
    let method = body.get("method").and_then(|m| m.as_str()).unwrap_or("");
    let params = body.get("params").cloned().unwrap_or_else(|| json!({}));

    let result = match method {
        "initialize" => Ok(json!({
            "protocolVersion": "2024-11-05",
            "serverInfo": { "name": "urtk-engine", "version": "0.1.0" },
            "capabilities": { "tools": {} }
        })),
        "tools/list" => Ok(json!({
            "tools": [
                {
                    "name": "inspect_ship_repo",
                    "description": "Inspect a ship repository at a pinned commit SHA (tree, commits, hardware files, README, content tree hash).",
                    "inputSchema": {
                        "type": "object",
                        "required": ["repoUrl"],
                        "properties": {
                            "repoUrl": { "type": "string" },
                            "commitSha": { "type": "string" }
                        }
                    }
                },
                {
                    "name": "diff_commits",
                    "description": "Return unified diff between two commits (e.g. previous ship SHA vs current ship SHA).",
                    "inputSchema": {
                        "type": "object",
                        "required": ["repoUrl", "fromSha", "toSha"],
                        "properties": {
                            "repoUrl": { "type": "string" },
                            "fromSha": { "type": "string" },
                            "toSha": { "type": "string" }
                        }
                    }
                },
                {
                    "name": "run_prechecks",
                    "description": "Run automated landing pre-checks and return structured findings + tree hash for double-dip comparison.",
                    "inputSchema": {
                        "type": "object",
                        "required": ["repoUrl"],
                        "properties": {
                            "repoUrl": { "type": "string" },
                            "commitSha": { "type": "string" },
                            "previousSha": { "type": "string" },
                            "kind": { "type": "string" }
                        }
                    }
                }
            ]
        })),
        "tools/call" => call_tool(cache_root, &params).await,
        _ => Err(format!("Unknown MCP method: {method}")),
    };

    match result {
        Ok(res) => json!({ "jsonrpc": "2.0", "id": id, "result": res }),
        Err(msg) => json!({
            "jsonrpc": "2.0",
            "id": id,
            "error": { "code": -32000, "message": msg }
        }),
    }
}

async fn call_tool(cache_root: &Path, params: &Value) -> Result<Value, String> {
    let name = params.get("name").and_then(|n| n.as_str()).unwrap_or("");
    let args = params.get("arguments").cloned().unwrap_or_else(|| json!({}));

    let payload = match name {
        "inspect_ship_repo" => {
            let repo_url = args.get("repoUrl").and_then(|v| v.as_str()).ok_or("missing repoUrl")?;
            let commit_sha = args.get("commitSha").and_then(|v| v.as_str());
            serde_json::to_value(inspect_repo(cache_root, repo_url, commit_sha, 25).await?)
                .map_err(|e| e.to_string())?
        }
        "diff_commits" => {
            let repo_url = args.get("repoUrl").and_then(|v| v.as_str()).ok_or("missing repoUrl")?;
            let from_sha = args.get("fromSha").and_then(|v| v.as_str()).ok_or("missing fromSha")?;
            let to_sha = args.get("toSha").and_then(|v| v.as_str()).ok_or("missing toSha")?;
            let dir = ensure_cached_repo(cache_root, repo_url).await?;
            serde_json::to_value(diff_commits(&dir, from_sha, to_sha).await?)
                .map_err(|e| e.to_string())?
        }
        "run_prechecks" => {
            let req: PreCheckRequest = serde_json::from_value(args).map_err(|e| e.to_string())?;
            serde_json::to_value(run_prechecks(cache_root, &req).await?)
                .map_err(|e| e.to_string())?
        }
        _ => return Err(format!("Unknown tool: {name}")),
    };

    Ok(json!({
        "content": [{ "type": "text", "text": serde_json::to_string_pretty(&payload).unwrap_or_default() }]
    }))
}
