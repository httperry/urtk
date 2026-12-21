# Credits, Attributions & License Notices

URTK (Universal Review Toolkit) is licensed under the **MIT License** (see [LICENSE](./LICENSE)).

This document records every third-party library, font, icon set, motion primitive, design reference, and architectural inspiration used or consulted while building URTK, along with their exact sources and license terms.

---

## 1. Directly Included Code, Assets & Dependencies

### Motion Primitives — `transitions.dev`
- **Source:** [https://transitions.dev](https://transitions.dev) · [https://github.com/jakubantalik/transitions-dev](https://github.com/jakubantalik/transitions-dev)
- **Author:** Jakub Antalík
- **License:** MIT License (`Copyright (c) 2026 Jakub Antalík`)
- **How used:** Exact easing curves, duration tokens, asymmetric open/close timings, blur-assisted page/tab swaps, modal/popover scale curves, button press physics, SVG checkmark stroke-draw transition, 2-stage error shake, and `prefers-reduced-motion` accessibility guards adapted into `packages/workspace/src/transitions.css`.

### Icons — Phosphor Icons (`phosphor-svelte`)
- **Source:** [https://phosphoricons.com](https://phosphoricons.com) · [https://github.com/phosphor-icons/core](https://github.com/phosphor-icons/core) · [https://github.com/haruaki07/phosphor-svelte](https://github.com/haruaki07/phosphor-svelte)
- **Why chosen:** Same icon family used by Cloudflare's open-source **Kumo** design system (`@cloudflare/kumo`, [https://github.com/cloudflare/kumo](https://github.com/cloudflare/kumo)).
- **License:** MIT License
- **How used:** Installed as `phosphor-svelte` in `@urtk/workspace` and `@urtk/viewers` for UI navigation, hardware panel headers (`Cube`, `Circuitry`), theme toggles (`Moon`, `Sun`), action bar icons (`ArrowLeft`, `CaretLeft`, `CaretRight`, `TerminalWindow`, `Plus`), and Pin Board controls (`X`, `ArrowUpRight`).

### Icons — Hack Club Icons
- **Source:** [https://icons.hackclub.com](https://icons.hackclub.com) · [https://github.com/hackclub/icons](https://github.com/hackclub/icons)
- **Copyright:** Copyright 2024 The Hack Foundation
- **License:** BSD 3-Clause "New" or "Revised" License (see full notice below)
- **How used:** Selected SVG glyphs (`github`, `external`, `flag`, `code`, `pin`, `view-back`, `view-forward`) bundled as a lightweight Svelte 5 wrapper in `packages/workspace/src/HackClubIcon.svelte`.

> **BSD 3-Clause License Notice (`hackclub/icons`):**
>
> Copyright 2024 The Hack Foundation
>
> Redistribution and use in source and binary forms, with or without modification, are permitted provided that the following conditions are met:
> 1. Redistributions of source code must retain the above copyright notice, this list of conditions and the following disclaimer.
> 2. Redistributions in binary form must reproduce the above copyright notice, this list of conditions and the following disclaimer in the documentation and/or other materials provided with the distribution.
> 3. Neither the name of the copyright holder nor the names of its contributors may be used to endorse or promote products derived from this software without specific prior written permission.
>
> THIS SOFTWARE IS PROVIDED BY THE COPYRIGHT HOLDERS AND CONTRIBUTORS "AS IS" AND ANY EXPRESS OR IMPLIED WARRANTIES, INCLUDING, BUT NOT LIMITED TO, THE IMPLIED WARRANTIES OF MERCHANTABILITY AND FITNESS FOR A PARTICULAR PURPOSE ARE DISCLAIMED. IN NO EVENT SHALL THE COPYRIGHT HOLDER OR CONTRIBUTORS BE LIABLE FOR ANY DIRECT, INDIRECT, INCIDENTAL, SPECIAL, EXEMPLARY, OR CONSEQUENTIAL DAMAGES (INCLUDING, BUT NOT LIMITED TO, PROCUREMENT OF SUBSTITUTE GOODS OR SERVICES; LOSS OF USE, DATA, OR PROFITS; OR BUSINESS INTERRUPTION) HOWEVER CAUSED AND ON ANY THEORY OF LIABILITY, WHETHER IN CONTRACT, STRICT LIABILITY, OR TORT (INCLUDING NEGLIGENCE OR OTHERWISE) ARISING IN ANY WAY OUT OF THE USE OF THIS SOFTWARE, EVEN IF ADVISED OF THE POSSIBILITY OF SUCH DAMAGE.

### Typography — Nunito
- **Source:** Google Fonts / Vernon Adams & contributors (`nunito-latin-var.woff2`), reused from the project author's local **Glimpse** project (`web/static/fonts/`).
- **License:** SIL Open Font License 1.1 (see `apps/standalone/static/fonts/Nunito-OFL.txt`).
- **How used:** Exact Glimpse rounded stack (`ui-rounded, "SF Pro Rounded", "Nunito", system-ui, sans-serif`) for both display headings (`700–800`, tight `-0.02em` to `-0.03em` tracking) and body text — zero external font CDN calls.

### Core Web Stack (npm)
- **Svelte 5 & SvelteKit** — [https://svelte.dev](https://svelte.dev) — MIT License
- **Vite** — [https://vite.dev](https://vite.dev) — MIT License
- **TypeScript** — [https://www.typescriptlang.org](https://www.typescriptlang.org) — Apache-2.0 License
- **svelte-check** — [https://github.com/sveltejs/language-tools](https://github.com/sveltejs/language-tools) — MIT License

### Rust Backend Engine (`packages/engine`, Cargo)
- **Tokio** — [https://tokio.rs](https://tokio.rs) — MIT License
- **Axum** — [https://github.com/tokio-rs/axum](https://github.com/tokio-rs/axum) — MIT License
- **Serde / serde_json** — [https://serde.rs](https://serde.rs) — MIT / Apache-2.0 License
- **tower-http** — [https://github.com/tower-rs/tower-http](https://github.com/tower-rs/tower-http) — MIT License
- **sha2 / hex** — RustCrypto — MIT / Apache-2.0 License
- **chrono** — [https://github.com/chronotope/chrono](https://github.com/chronotope/chrono) — MIT / Apache-2.0 License
- **tracing / tracing-subscriber** — [https://github.com/tokio-rs/tracing](https://github.com/tokio-rs/tracing) — MIT License

---

## 2. Design & Visual Craft References (Inspiration Only — No Source Code Copied)

These design systems and galleries were studied visually to shape URTK's original Svelte 5 implementation:

| Resource | URL | License / Status | What Inspired URTK |
| --- | --- | --- | --- |
| **BoardUI** | [https://www.boardui.com](https://www.boardui.com) | Commercial / Proprietary | Two-layer nested tonal trays, `1px` hairline borders, `font-weight: 500` restraint, strict `tabular-nums`, halo micro-dot status controls, pastel borderless badges, and concentric Checklist progress ring. |
| **Cloudflare Kumo** | [https://github.com/cloudflare/kumo](https://github.com/cloudflare/kumo) | MIT License | Iconography choice (Phosphor Icons) and crisp technical utility styling. |
| **Arc UI** | [https://uiarc.dev](https://uiarc.dev) | Free core / Pro | Deep neutral dark surface hierarchy, monochrome high-contrast primary pill CTAs, directional sliding tab physics, and hairline focus states. |
| **Kobra** | [https://kobra.systems](https://kobra.systems) | Commercial / System | Workbench pane rhythm, tactile button elevation, restrained monospace metadata accents. |
| **Evil Charts** | [https://evilcharts.com](https://evilcharts.com) | Open Source | Nested 2-layer chart/panel frame headers with monospace labels, faint gridlines, and compact high-contrast tooltips. |
| **Bencho** | [https://bencho.dev](https://bencho.dev) | Reference | Micro-interaction pacing and interactive control responsiveness. |
| **beUI** | [https://beui.dev](https://beui.dev) | Open Source | Motion-first component patterns and subtle UI feedback. |
| **Libraries.dev** | [https://github.com/Jakubantalik/Libraries.dev](https://github.com/Jakubantalik/Libraries.dev) | Reference | Exploration of modern interactive UI effects. |
| **MotionSites** | [https://motionsites.ai](https://motionsites.ai) | Reference | Editorial spacing and visual polish references. |
| **Glimpse** | Local author project (`~/System/Projects/glimpse`) | Author's own project | Self-hosted `Nunito` / `SF Pro Rounded` typography stack and warm-minimal friendliness. |

---

## 3. Hack Club Ecosystem References

### Repositories With Permissive Licenses (Patterns & Ecosystem Integration)
- **`hackclub/fart`** — [https://github.com/hackclub/fart](https://github.com/hackclub/fart) — **MIT License**
  - Inspired URTK's unified Hardware Lab concept, commit-pinned inspection, DRC/ERC & BOM checks, MCP server endpoint, and choice of framework-agnostic viewer libraries (`three`, KiCanvas, `@tracespace/*`, `dxf-viewer`, `pdfjs-dist`, `highlight.js`, `marked`, `dompurify`, `papaparse`, `libarchive-wasm`, `fzstd`).
- **`hackclub/spaces`** — [https://github.com/hackclub/spaces](https://github.com/hackclub/spaces) — **MIT License**
  - Referenced its public `docs/architecture.md` and `docs/api/openapi.yaml` to ensure URTK's **"Open in Spaces"** launcher accurately documents repo auto-clone behavior (VS Code & Godot) and user-space (no `sudo`) setup commands.
- **`hackclub/icons`** — [https://github.com/hackclub/icons](https://github.com/hackclub/icons) — **BSD 3-Clause License**
  - Directly credited and bundled subset in `HackClubIcon.svelte` (see Section 1).
- **`hackclub/ari.js`** — [https://github.com/hackclub/ari.js](https://github.com/hackclub/ari.js) — **MIT License**
  - Ecosystem reference for Hack Club review integrations.

### Repositories Studied Conceptually Only (**NO Code Copied**)
The following repositories do **not** declare an open-source license on GitHub (defaulting to all rights reserved), so **zero source code, CSS, or assets were copied** from them. They were reviewed strictly to understand YSWS reviewer workflows:
- **`hackclub/ari`** — [https://github.com/hackclub/ari](https://github.com/hackclub/ari) — No license specified (inspired high-level workflow concepts: quiet top action bar without a permanent left queue sidebar, checklist/decision right rail, send-back loops, second-pass holds, and past-projects visibility).
- **`hackclub/ari-webhooks`** — [https://github.com/hackclub/ari-webhooks](https://github.com/hackclub/ari-webhooks) — No license specified (reviewed conceptual split between web UI and background ingestion worker).
- **`hackclub/airlock`** — [https://github.com/hackclub/airlock](https://github.com/hackclub/airlock) — No license specified (reviewed ephemeral sandbox concept; URTK instead uses Spaces + user-run Docker/Podman isolation scripts).

---

## 4. Planned Phase 3 Hardware / Viewer Dependencies (Not Yet Installed)

When real 3D CAD, PCB, Gerber, DXF, PDF, and syntax-highlighted viewers are wired into `@urtk/viewers` and `@urtk/engine`, the following open-source projects will be added and updated here with their pinned versions:
- **Three.js** (`three`) — MIT License
- **three-mesh-bvh** — MIT License
- **KiCanvas** — MIT License
- **`@tracespace/*`** — MIT License
- **`dxf-viewer`** — MIT License
- **`pdfjs-dist`** — Apache-2.0 License
- **`highlight.js`** — BSD 3-Clause License
- **`marked`** — MIT License
- **`dompurify`** — Apache-2.0 / MPL-2.0 License
- **`papaparse`** — MIT License
- **`libarchive-wasm` / `fzstd`** — MIT / BSD Licenses
- **KiCad (`kicad-cli`)** — GPL-3.0 (invoked strictly as an external subprocess inside the worker container)
- **OpenCascade Technology** — LGPL-2.1 (invoked strictly as an external conversion tool inside the worker container)

---

## 5. Updating This File

Whenever you add a new package, font, icon, snippet, or external tool to URTK:
1. Add its exact name, URL, author/organization, and SPDX license.
2. Confirm compatibility with URTK's **MIT License** (for external GPL/LGPL tools, invoke them strictly as separate subprocesses/services rather than linking directly).
3. Include full copyright/license notices wherever required (e.g. MIT, BSD 3-Clause, SIL OFL-1.1).
