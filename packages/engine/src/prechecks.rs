use std::path::Path;

use chrono::Utc;
use serde_json::json;

use crate::git::{diff_commits, ensure_cached_repo, inspect_repo, read_blob};
use crate::hardware::parse_bom_csv;
use crate::models::{PreCheckRequest, PreCheckResponse, PreCheckResult};

fn mk(key: &str, status: &str, summary: impl Into<String>, sha: &str, details: Option<serde_json::Value>) -> PreCheckResult {
    PreCheckResult {
        id: format!("pc-{}-{}", key, &sha[..sha.len().min(7)]),
        check_key: key.to_string(),
        status: status.to_string(),
        summary: summary.into(),
        details,
        commit_sha: Some(sha.to_string()),
        created_at: Utc::now().to_rfc3339(),
    }
}

pub async fn run_prechecks(cache_root: &Path, req: &PreCheckRequest) -> Result<PreCheckResponse, String> {
    let inspected = inspect_repo(cache_root, &req.repo_url, req.commit_sha.as_deref(), 30).await?;
    let sha = inspected.commit_sha.clone();
    let mut checks = Vec::new();

    checks.push(mk(
        "repo_reachable",
        "pass",
        format!("Cloned at {} ({} recent commits)", &sha[..sha.len().min(7)], inspected.commits.len()),
        &sha,
        Some(json!({ "treeHash": inspected.tree_hash })),
    ));

    if let Some(readme) = &inspected.readme_markdown {
        let words = readme.split_whitespace().count();
        let status = if words >= 25 { "pass" } else { "warn" };
        checks.push(mk(
            "readme_present",
            status,
            format!("README found ({words} words)"),
            &sha,
            None,
        ));
    } else {
        checks.push(mk("readme_present", "warn", "No README.md found at repo root", &sha, None));
    }

    if let Some(prev) = req.previous_sha.as_deref() {
        let dir = ensure_cached_repo(cache_root, &req.repo_url).await?;
        match diff_commits(&dir, prev, &sha).await {
            Ok(diff) => {
                let ins: usize = diff.iter().map(|d| d.insertions).sum();
                let del: usize = diff.iter().map(|d| d.deletions).sum();
                checks.push(mk(
                    "diff_since_last_ship",
                    if diff.is_empty() { "warn" } else { "pass" },
                    format!("{} files changed (+{ins} / -{del}) since {}", diff.len(), &prev[..prev.len().min(7)]),
                    &sha,
                    None,
                ));
            }
            Err(e) => {
                checks.push(mk("diff_since_last_ship", "warn", format!("Could not diff previous commit: {e}"), &sha, None));
            }
        }
    }

    if req.kind.as_deref() == Some("hardware") || !inspected.cad_files.is_empty() || !inspected.pcb_files.is_empty() {
        checks.push(mk(
            "hardware_files",
            if !inspected.cad_files.is_empty() || !inspected.pcb_files.is_empty() { "pass" } else { "warn" },
            format!(
                "{} CAD file(s), {} PCB/schematic file(s), {} BOM CSV(s)",
                inspected.cad_files.len(),
                inspected.pcb_files.len(),
                inspected.bom_files.len()
            ),
            &sha,
            Some(json!({
                "cadFiles": inspected.cad_files,
                "pcbFiles": inspected.pcb_files,
                "bomFiles": inspected.bom_files
            })),
        ));

        if let Some(bom_path) = inspected.bom_files.first() {
            let dir = ensure_cached_repo(cache_root, &req.repo_url).await?;
            if let Ok(csv) = read_blob(&dir, &sha, bom_path).await {
                let parsed = parse_bom_csv(&csv, req.bom_total_declared);
                let status = match parsed.delta {
                    Some(d) if d.abs() > 2.0 => "warn",
                    _ => "pass",
                };
                checks.push(mk(
                    "bom_sanity",
                    status,
                    format!(
                        "{} line items, computed ${:.2}{}",
                        parsed.items.len(),
                        parsed.computed_total,
                        req.bom_total_declared
                            .map(|d| format!(" vs declared ${d:.2}"))
                            .unwrap_or_default()
                    ),
                    &sha,
                    None,
                ));
            }
        }
    }

    Ok(PreCheckResponse {
        commit_sha: sha,
        tree_hash: inspected.tree_hash,
        checks,
    })
}
