# URTK — Universal Review Toolkit

A modular, MIT-licensed workspace for reviewing hardware and software submissions in one place, combining a dockable split-pane review UI with code, diff, BOM, CAD/PCB, and DRC/ERC inspection

## Highlights

- **Review Workspace** — Keyboard-first Svelte 5 interface with Overview, Hardware, BOM, Diff, Code, and Past Projects tabs alongside a right-hand folder-tab drawer for Decision, Pinboard, Checks, Checklist, and Past Reviews
- **Detachable Pinboard** — Drag the Pinboard tab out of the sidebar into the main area for wide-view reference while writing feedback, then magnetically drag it back into the rail slot
- **Hierarchical Queue (`/queue`)** — Oldest-day-first ordering in the reviewer's local timezone so no submission falls behind, with same-day grouping for priority rules, resubmissions (`Low` / `Medium` / `High`), and normal or approved `v2+` ships
- **Express Queue** — Personal top-of-queue lane (capped at 10, auto-refilling from overflow) for your own returned projects resubmitted within 7 days, ordered smallest fix first
- **Role-Gated Priority Rules** — Leads (2nd pass reviewers, POCs, organisers) can pin temporary `Same day` or `Pin to top` priority filters with optional auto-expiry
- **Review Locks & Heartbeats** — Automatic `review_claims` acquisition on open, 60-second active heartbeats, 30-minute idle release, and an in-page recovery modal to reclaim or return to the queue
- **Shared Session Auth** — Connects to any YSWS host database via an external `URTK_CONNECTOR` package and validates the existing `session` cookie when hosted on the same domain
- **BOM & Live Previews** — Smart CSV parsing with manual column mapping, SSRF-hardened link reachability checks, and on-demand `playwright-core` previews using system Chromium
- **Live GitHub Diff & Code** — Folder-tree diff viewer with Material file icons, date-grouped commit dropdowns, zero-login `github1s.com` code view, and a guided Hack Club Spaces setup modal
- **Modular External Modules** — Pluggable `URTK_MODULES` startup loader for external time-tracker adapters and past-projects providers, plus an uncommitted local adapter template (`ships.adapter.example.ts`)

## Packages

- `packages/types` — Zero-dependency TypeScript types and the `ReviewAdapter` contract
- `packages/sandbox` — Sandboxed local container helpers and Spaces launch utilities
- `packages/viewers` — Svelte 5 viewers (`FileTree`, `CodeViewer`, `DiffViewer`, `MarkdownViewer`, `BomTable`, `DrcReportViewer`, `HardwarePreviewSlot`)
- `packages/workspace` — Full-bleed review workspace UI (`ReviewWorkspace`, `PinBoard`, `PastReviewsPanel`, `TimeBreakdownBar`)
- `packages/engine` — Rust backend worker for repo inspection, diffs, and pre-checks
- `apps/standalone` — SvelteKit host app exposing `/queue`, `/review/[ship]`, `/completed`, and `/api/*` backed by a pluggable `URTK_CONNECTOR` or opt-in mock data
- `workers/eda-drc` — Worker contract and Dockerfile draft for EasyEDA Pro and KiCad DRC/ERC

## Quick Start

Install dependencies and copy the environment template

```sh
pnpm install
cp apps/standalone/.env.example apps/standalone/.env
```

### Run with mock data (no database required)

```sh
URTK_USE_MOCK=1 pnpm dev
```

Open `http://localhost:5175/queue` for the queue or `http://localhost:5175/` for the workspace

### Run with a live host connector

Set `URTK_CONNECTOR` (and `DATABASE_URL` if your connector uses PostgreSQL) in `apps/standalone/.env`, then start the server

```sh
pnpm dev
```

Check connectivity at `GET /api/health`

## Environment Variables

| Variable | Description |
| --- | --- |
| `URTK_CONNECTOR` | Path or package name of an external `HostConnector` module |
| `URTK_MODULES` | Comma-separated paths or package names of external tracker / past-projects modules loaded at startup |
| `DATABASE_URL` | Database connection string consumed by your host connector |
| `URTK_REVIEWER_USER_ID` | Optional fallback user ID for local development |
| `URTK_REVIEWER_SLACK_ID` | Optional fallback Slack ID for local development |
| `URTK_PRIORITY_ROLE_OVERRIDE` | Set to `1` to allow editing priority rules without checking `team_members` roles |
| `URTK_USE_MOCK` | Set to `1` to enable offline sample ships when no database is configured |
| `PAST_PROJECTS_PROVIDER` | Optional comma-separated filter of loaded past-projects module IDs |

## Integration Pattern

Host platforms implement `ReviewAdapter` from `@urtk/types` and mount `<ReviewWorkspace>` from `@urtk/workspace` directly inside their route without an iframe

## Documentation

- [Queue Guide](docs/queue-guide.md) — Plain-language breakdown of day-by-day ordering, Express Queue, change sizes, priority rules, and review locks
- [Extension Examples](examples/README.md) — Starter `.mjs` templates for building external `URTK_CONNECTOR` and `URTK_MODULES` packages
- [EDA DRC Worker](docs/eda-drc-worker.md) — Architecture and contract for headless EasyEDA and KiCad DRC/ERC checks
