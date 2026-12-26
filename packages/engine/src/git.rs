use std::collections::BTreeMap;
use std::path::{Path, PathBuf};
use std::process::Stdio;
use std::time::Duration;

use sha2::{Digest, Sha256};
use tokio::io::AsyncReadExt;
use tokio::process::Command;

use crate::models::{CommitSummary, DiffFile, DiffLine, FileNode, RepoInspectResponse};

const MAX_BLOB_BYTES: usize = 512 * 1024;
const GIT_TIMEOUT_SECS: u64 = 45;

pub fn validate_repo_url(url: &str) -> Result<(), String> {
    let trimmed = url.trim();
    let allowed = trimmed.starts_with("https://github.com/")
        || trimmed.starts_with("https://gitlab.com/")
        || trimmed.starts_with("https://codeberg.org/")
        || trimmed.starts_with("https://git.hackclub.com/");
    if !allowed {
        return Err("Only public HTTPS git URLs on github.com, gitlab.com, codeberg.org, or git.hackclub.com are allowed".into());
    }
    if trimmed.contains("..") || trimmed.chars().any(|c| c.is_whitespace()) {
        return Err("Invalid repository URL".into());
    }
    Ok(())
}

pub fn validate_ref(r: &str) -> Result<(), String> {
    if r.is_empty()
        || r.starts_with('-')
        || r.len() > 128
        || !r
            .chars()
            .all(|c| c.is_ascii_alphanumeric() || matches!(c, '.' | '_' | '-' | '/'))
    {
        return Err("Invalid git ref or commit SHA".into());
    }
    Ok(())
}

pub fn validate_rel_path(p: &str) -> Result<(), String> {
    if p.is_empty() || p.starts_with('/') || p.contains('\0') {
        return Err("Invalid file path".into());
    }
    for seg in p.split('/') {
        if seg == ".." || seg == "." || seg.is_empty() {
            return Err("Path traversal is not allowed".into());
        }
    }
    Ok(())
}

pub fn repo_cache_dir(base: &Path, repo_url: &str) -> PathBuf {
    let mut hasher = Sha256::new();
    hasher.update(repo_url.trim().as_bytes());
    let key = hex::encode(hasher.finalize());
    base.join("repos").join(&key[..24])
}

fn build_git_cmd(cwd: Option<&Path>, args: &[&str]) -> Command {
    let mut cmd = Command::new("git");
    cmd.env("GIT_TERMINAL_PROMPT", "0")
        .env("GIT_CONFIG_NOSYSTEM", "1")
        .env("GIT_CONFIG_GLOBAL", "/dev/null")
        .args(["-c", "core.hooksPath=/dev/null", "-c", "protocol.ext.allow=never"])
        .args(args)
        .stdout(Stdio::piped())
        .stderr(Stdio::piped());
    if let Some(dir) = cwd {
        cmd.current_dir(dir);
    }
    cmd
}

async fn run_git(cwd: Option<&Path>, args: &[&str]) -> Result<Vec<u8>, String> {
    let mut cmd = build_git_cmd(cwd, args);

    let output = tokio::time::timeout(Duration::from_secs(GIT_TIMEOUT_SECS), cmd.output())
        .await
        .map_err(|_| "git command timed out".to_string())?
        .map_err(|e| format!("failed to spawn git: {e}"))?;

    if !output.status.success() {
        let stderr = String::from_utf8_lossy(&output.stderr);
        return Err(format!("git {:?} failed: {}", args.first().unwrap_or(&""), stderr.trim()));
    }
    Ok(output.stdout)
}

async fn run_git_capped(cwd: Option<&Path>, args: &[&str], max_bytes: usize) -> Result<Vec<u8>, String> {
    let mut cmd = build_git_cmd(cwd, args);
    cmd.kill_on_drop(true);

    let mut child = cmd
        .spawn()
        .map_err(|e| format!("failed to spawn git: {e}"))?;

    let stdout = child.stdout.take().ok_or("failed to capture git stdout")?;
    let stderr = child.stderr.take();

    let res = tokio::time::timeout(Duration::from_secs(GIT_TIMEOUT_SECS), async {
        let mut buf = Vec::with_capacity(max_bytes.min(64 * 1024));
        let mut limited = stdout.take((max_bytes + 1) as u64);
        let read_res = limited.read_to_end(&mut buf).await;

        let mut err_buf = Vec::new();
        if let Some(err_pipe) = stderr {
            let mut limited_err = err_pipe.take(8192);
            let _ = limited_err.read_to_end(&mut err_buf).await;
        }

        // If stdout exceeded the cap, stop reading and terminate git instead of buffering unboundedly.
        let truncated = buf.len() > max_bytes;
        if truncated {
            buf.truncate(max_bytes);
            let _ = child.kill().await;
            let _ = child.wait().await;
            return Ok(buf);
        }

        let status = child
            .wait()
            .await
            .map_err(|e| format!("failed waiting for git: {e}"))?;
        read_res.map_err(|e| format!("failed reading git stdout: {e}"))?;

        if !status.success() {
            let stderr_text = String::from_utf8_lossy(&err_buf);
            return Err(format!(
                "git {:?} failed: {}",
                args.first().unwrap_or(&""),
                stderr_text.trim()
            ));
        }
        Ok(buf)
    })
    .await
    .map_err(|_| "git command timed out".to_string())??;

    Ok(res)
}

pub async fn ensure_cached_repo(cache_root: &Path, repo_url: &str) -> Result<PathBuf, String> {
    validate_repo_url(repo_url)?;
    let dir = repo_cache_dir(cache_root, repo_url);
    if dir.join("HEAD").exists() {
        // Best-effort refresh; keep existing cache if remote is temporarily slow
        let _ = run_git(Some(&dir), &["fetch", "--depth=50", "origin"]).await;
        return Ok(dir);
    }
    if let Some(parent) = dir.parent() {
        tokio::fs::create_dir_all(parent)
            .await
            .map_err(|e| format!("failed to create cache dir: {e}"))?;
    }
    let dir_str = dir.to_str().ok_or("non-utf8 cache path")?;
    run_git(None, &["clone", "--bare", "--depth=50", "--", repo_url, dir_str]).await?;
    Ok(dir)
}

pub async fn resolve_sha(repo_dir: &Path, requested: Option<&str>) -> Result<String, String> {
    let target = requested.unwrap_or("HEAD");
    validate_ref(target)?;
    let out = run_git(Some(repo_dir), &["rev-parse", "--verify", "--end-of-options", target]).await?;
    Ok(String::from_utf8_lossy(&out).trim().to_string())
}

pub fn detect_language(path: &str) -> Option<String> {
    let ext = path.rsplit('.').next()?.to_ascii_lowercase();
    let lang = match ext.as_str() {
        "rs" => "rust",
        "ts" | "mts" | "cts" => "typescript",
        "tsx" => "tsx",
        "js" | "mjs" | "cjs" => "javascript",
        "jsx" => "jsx",
        "svelte" => "svelte",
        "py" => "python",
        "go" => "go",
        "c" | "h" => "c",
        "cpp" | "cc" | "hpp" => "cpp",
        "md" => "markdown",
        "json" => "json",
        "toml" => "toml",
        "yaml" | "yml" => "yaml",
        "csv" => "csv",
        "html" => "html",
        "css" => "css",
        "sql" => "sql",
        "sh" => "bash",
        _ => return None,
    };
    Some(lang.to_string())
}

pub fn is_cad_file(path: &str) -> bool {
    let lower = path.to_ascii_lowercase();
    [".step", ".stp", ".iges", ".igs", ".brep", ".stl", ".obj", ".3mf", ".f3d", ".f3z", ".glb", ".dxf", ".dwg"]
        .iter()
        .any(|ext| lower.ends_with(ext))
}

pub fn is_pcb_file(path: &str) -> bool {
    let lower = path.to_ascii_lowercase();
    [".kicad_pcb", ".kicad_sch", ".kicad_pro", ".sch", ".brd", ".pcbdoc", ".schdoc", ".gbr", ".drl", ".zip"]
        .iter()
        .any(|ext| lower.ends_with(ext) && (ext != &".zip" || lower.contains("gerber")))
}

pub fn is_bom_file(path: &str) -> bool {
    let lower = path.to_ascii_lowercase();
    lower.ends_with(".csv") && lower.contains("bom")
}

#[derive(Default)]
struct TreeBuilder {
    dirs: BTreeMap<String, TreeBuilder>,
    files: Vec<(String, String, u64)>,
}

impl TreeBuilder {
    fn insert(&mut self, full_path: &str, size: u64) {
        let parts: Vec<&str> = full_path.split('/').collect();
        if parts.is_empty() {
            return;
        }
        let mut cursor = self;
        for dir in &parts[..parts.len() - 1] {
            cursor = cursor.dirs.entry((*dir).to_string()).or_default();
        }
        let name = parts[parts.len() - 1].to_string();
        cursor.files.push((full_path.to_string(), name, size));
    }

    fn into_nodes(self, prefix: &str) -> Vec<FileNode> {
        let mut out = Vec::new();
        for (dir_name, child) in self.dirs {
            let path = if prefix.is_empty() {
                dir_name.clone()
            } else {
                format!("{prefix}/{dir_name}")
            };
            out.push(FileNode {
                path: path.clone(),
                name: dir_name,
                kind: "dir".into(),
                size: None,
                language: None,
                children: Some(child.into_nodes(&path)),
            });
        }
        for (full_path, name, size) in self.files {
            out.push(FileNode {
                language: detect_language(&full_path),
                path: full_path,
                name,
                kind: "file".into(),
                size: Some(size),
                children: None,
            });
        }
        out
    }
}

pub async fn list_tree_and_hash(
    repo_dir: &Path,
    sha: &str,
) -> Result<(Vec<FileNode>, String, Vec<String>, Vec<String>, Vec<String>), String> {
    let raw = run_git(Some(repo_dir), &["ls-tree", "-r", "-l", "--end-of-options", sha]).await?;
    let text = String::from_utf8_lossy(&raw);
    let mut builder = TreeBuilder::default();
    let mut hasher = Sha256::new();
    let mut cad_files = Vec::new();
    let mut pcb_files = Vec::new();
    let mut bom_files = Vec::new();

    for line in text.lines() {
        let Some((meta, path)) = line.split_once('\t') else {
            continue;
        };
        let parts: Vec<&str> = meta.split_whitespace().collect();
        if parts.len() < 4 || parts[1] != "blob" {
            continue;
        }
        let oid = parts[2];
        let size = parts[3].parse::<u64>().unwrap_or(0);
        hasher.update(path.as_bytes());
        hasher.update(b":");
        hasher.update(oid.as_bytes());
        hasher.update(b"\n");

        if is_cad_file(path) {
            cad_files.push(path.to_string());
        }
        if is_pcb_file(path) {
            pcb_files.push(path.to_string());
        }
        if is_bom_file(path) {
            bom_files.push(path.to_string());
        }
        builder.insert(path, size);
    }

    let tree_hash = hex::encode(hasher.finalize());
    Ok((builder.into_nodes(""), tree_hash, cad_files, pcb_files, bom_files))
}

pub async fn read_blob(repo_dir: &Path, sha: &str, path: &str) -> Result<String, String> {
    validate_ref(sha)?;
    validate_rel_path(path)?;
    let spec = format!("{sha}:{path}");
    let bytes = run_git_capped(
        Some(repo_dir),
        &["show", "--end-of-options", &spec],
        MAX_BLOB_BYTES,
    )
    .await?;
    Ok(String::from_utf8_lossy(&bytes).to_string())
}

pub async fn list_commits(
    repo_dir: &Path,
    sha: &str,
    max_commits: usize,
) -> Result<Vec<CommitSummary>, String> {
    let n = max_commits.clamp(1, 50).to_string();
    let raw = run_git(
        Some(repo_dir),
        &[
            "log",
            "-n",
            &n,
            "--format=%H%x1f%h%x1f%s%x1f%an%x1f%aI",
            sha,
            "--",
        ],
    )
    .await?;
    let text = String::from_utf8_lossy(&raw);
    let mut commits = Vec::new();
    for line in text.lines() {
        let cols: Vec<&str> = line.split('\x1f').collect();
        if cols.len() < 5 {
            continue;
        }
        commits.push(CommitSummary {
            sha: cols[0].to_string(),
            short_sha: cols[1].to_string(),
            message: cols[2].to_string(),
            author: cols[3].to_string(),
            timestamp: cols[4].to_string(),
            files_changed: 0,
            insertions: 0,
            deletions: 0,
        });
    }
    Ok(commits)
}

pub fn parse_unified_diff(raw: &str) -> Vec<DiffFile> {
    let mut files: Vec<DiffFile> = Vec::new();
    let mut current: Option<DiffFile> = None;
    let mut old_line: usize = 0;
    let mut new_line: usize = 0;

    for line in raw.lines() {
        if let Some(rest) = line.strip_prefix("diff --git ") {
            if let Some(f) = current.take() {
                files.push(f);
            }
            let path = rest
                .split(" b/")
                .nth(1)
                .unwrap_or(rest)
                .to_string();
            current = Some(DiffFile {
                path,
                status: "modified".into(),
                insertions: 0,
                deletions: 0,
                hunks: Vec::new(),
            });
            continue;
        }

        let Some(f) = current.as_mut() else {
            continue;
        };

        if line.starts_with("new file mode") {
            f.status = "added".into();
        } else if line.starts_with("deleted file mode") {
            f.status = "deleted".into();
        } else if line.starts_with("rename from ") {
            f.status = "renamed".into();
        } else if line.starts_with("index ") || line.starts_with("--- ") || line.starts_with("+++ ") {
            continue;
        } else if line.starts_with("@@ ") {
            if let Some((o, n)) = parse_hunk_header(line) {
                old_line = o;
                new_line = n;
            }
            f.hunks.push(DiffLine {
                kind: "hunk".into(),
                content: line.to_string(),
                old_line: None,
                new_line: None,
            });
        } else if let Some(content) = line.strip_prefix('+') {
            f.insertions += 1;
            f.hunks.push(DiffLine {
                kind: "add".into(),
                content: content.to_string(),
                old_line: None,
                new_line: Some(new_line),
            });
            new_line += 1;
        } else if let Some(content) = line.strip_prefix('-') {
            f.deletions += 1;
            f.hunks.push(DiffLine {
                kind: "del".into(),
                content: content.to_string(),
                old_line: Some(old_line),
                new_line: None,
            });
            old_line += 1;
        } else if let Some(content) = line.strip_prefix(' ') {
            f.hunks.push(DiffLine {
                kind: "context".into(),
                content: content.to_string(),
                old_line: Some(old_line),
                new_line: Some(new_line),
            });
            old_line += 1;
            new_line += 1;
        }
    }

    if let Some(f) = current {
        files.push(f);
    }
    files
}

fn parse_hunk_header(line: &str) -> Option<(usize, usize)> {
    let mut parts = line.split_whitespace();
    let _at = parts.next()?;
    let old = parts.next()?.strip_prefix('-')?;
    let new = parts.next()?.strip_prefix('+')?;
    let old_start = old.split(',').next()?.parse().ok()?;
    let new_start = new.split(',').next()?.parse().ok()?;
    Some((old_start, new_start))
}

pub async fn diff_commits(repo_dir: &Path, from_sha: &str, to_sha: &str) -> Result<Vec<DiffFile>, String> {
    validate_ref(from_sha)?;
    validate_ref(to_sha)?;
    let raw = run_git(Some(repo_dir), &["diff", "--no-color", "-U3", from_sha, to_sha, "--"]).await?;
    Ok(parse_unified_diff(&String::from_utf8_lossy(&raw)))
}

pub async fn inspect_repo(
    cache_root: &Path,
    repo_url: &str,
    requested_sha: Option<&str>,
    max_commits: usize,
) -> Result<RepoInspectResponse, String> {
    let dir = ensure_cached_repo(cache_root, repo_url).await?;
    let commit_sha = resolve_sha(&dir, requested_sha).await?;
    let (files, tree_hash, cad_files, pcb_files, bom_files) = list_tree_and_hash(&dir, &commit_sha).await?;
    let commits = list_commits(&dir, &commit_sha, max_commits).await?;

    let mut readme_markdown = None;
    for candidate in ["README.md", "readme.md", "README.MD", "Readme.md"] {
        if let Ok(text) = read_blob(&dir, &commit_sha, candidate).await {
            readme_markdown = Some(text);
            break;
        }
    }

    Ok(RepoInspectResponse {
        repo_url: repo_url.to_string(),
        commit_sha,
        tree_hash,
        files,
        commits,
        readme_markdown,
        cad_files,
        pcb_files,
        bom_files,
    })
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn validates_paths_and_refs() {
        assert!(validate_rel_path("src/main.rs").is_ok());
        assert!(validate_rel_path("../etc/passwd").is_err());
        assert!(validate_rel_path("/abs/path").is_err());
        assert!(validate_ref("a94c2f1").is_ok());
        assert!(validate_ref("--exec=bad").is_err());
    }

    #[test]
    fn parses_unified_diff() {
        let sample = "\
diff --git a/README.md b/README.md
index 1111111..2222222 100644
--- a/README.md
+++ b/README.md
@@ -1,2 +1,2 @@
 # Title
-old
+new
";
        let files = parse_unified_diff(sample);
        assert_eq!(files.len(), 1);
        assert_eq!(files[0].path, "README.md");
        assert_eq!(files[0].insertions, 1);
        assert_eq!(files[0].deletions, 1);
    }
}
