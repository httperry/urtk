# URTK Extension Examples

These zero-dependency templates show how to build external connectors and startup-loaded modules without modifying URTK core.

All examples use plain ESM (`.mjs`) so they run on any Node LTS version without a build step. You can also write them in TypeScript if you compile them to `.js`/`.mjs` (or run Node with native type-stripping enabled).

## Templates

- [`connector.example.mjs`](./connector.example.mjs) — Implements the `HostConnector` contract for `URTK_CONNECTOR` (auth sessions, reviewer roles, queue, claims, flags, decisions, reopen, completed reviews, and activity stats).
- [`tracker-module.example.mjs`](./tracker-module.example.mjs) — Implements a `kind: 'tracker'` module for `URTK_MODULES` (stats, activity heatmap days, languages, projects, and optional 2nd-pass-only trust / inspect fields that URTK automatically redacts for 1st-pass reviewers).
- [`past-projects-module.example.mjs`](./past-projects-module.example.mjs) — Implements a `kind: 'past_projects'` module for `URTK_MODULES` (looks up a maker's prior ships inside the Past Projects tab).

## Running with your own connector & modules

1. Copy the template(s) you need into a private repository or folder outside URTK.
2. Fill in the database queries or API calls.
3. Pass their paths (or installed package names) when starting the URTK server:

```sh
export URTK_CONNECTOR="/path/to/my-connector/index.mjs"
export URTK_MODULES="/path/to/my-tracker/index.mjs,/path/to/my-past-projects/index.mjs"
```

Verify connectivity at `GET /api/health` and inspect loaded modules at `/config/modules`.

## Environment variables declared by modules

Modules loaded via `URTK_MODULES` can export an optional `envVars` array. URTK surfaces those fields automatically in `/config/environment` only when that module is loaded at startup. Keys must match `/^[A-Z][A-Z0-9_]{2,63}$/` and cannot override protected runtime keys (`PATH`, `NODE_OPTIONS`, `DATABASE_URL`, `URTK_CONNECTOR`, `URTK_MODULES`, `SESSION_SECRET`, etc.).
