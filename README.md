# URTK — Universal Review Toolkit

Modular, MIT-licensed toolkit for reviewing **both hardware and software** projects — combining a dense, dockable split-pane review workspace (inspired by `hackclub/ari`) with CAD, PCB, code, diff, BOM, and DRC/ERC inspection (inspired by `hackclub/fart`).

## Packages

- `packages/types` (`@urtk/types`) — Shared TypeScript types and the `ReviewAdapter` contract (zero dependencies).
- `packages/sandbox` (`@urtk/sandbox`) — Sandboxed local Docker/Podman script generator, no-Docker passive hardware download fallback, and "Open in Spaces" launcher helpers.
- `packages/viewers` (`@urtk/viewers`) — Svelte 5 viewer components (`FileTree`, `CodeViewer`, `DiffViewer`, `MarkdownViewer`, `BomTable`, `DrcReportViewer`, plus CAD/PCB/Gerber/DXF/PDF slots for Phase 3).
- `packages/workspace` (`@urtk/workspace`) — Full-bleed, keyboard-first Svelte 5 review workspace UI with CSS `--color-*` theme tokens.
- `packages/engine` — Rust backend worker (Phase 2: `gix`/`git2` repo inspection, diffs, pre-checks, caching, `kicad-cli`, OpenCascade, and MCP).
- `apps/standalone` (`@urtk/standalone`) — Zero-DB SvelteKit app wrapping `@urtk/workspace` with a mock adapter (software + hardware sample ships).

## Quick Start

```sh
pnpm install
pnpm dev
```

## Integration Pattern

Host apps (such as a YSWS platform) implement `ReviewAdapter` from `@urtk/types` and mount `<ReviewWorkspace>` from `@urtk/workspace` inside their own route — **no iframe** required.
