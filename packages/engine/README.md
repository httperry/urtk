# @urtk/engine (Phase 2)

Planned Rust (Axum + Tokio) worker service running on the internal Docker network alongside the host app:

- Shallow git clones, pinned-SHA file trees, commit history, diff-since-last-ship (`gix`/`git2`)
- Landing pre-checks (README presence, repo health, BOM sanity, content hashing for double-dip detection)
- Content-addressed disk cache keyed by `(repoUrl, commitSha, toolVersion)`
- Concurrency-limited subprocess runners: `kicad-cli` (DRC/ERC) and OpenCascade (`step2glb`)
- MCP server for lead/second-pass inspection & advisory flags
