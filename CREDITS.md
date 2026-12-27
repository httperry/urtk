# Credits, Attributions & License Notices

URTK (Universal Review Toolkit) is licensed under the **MIT License** — see [LICENSE](./LICENSE).

This document records every third-party library, UI block, font, icon set, motion primitive, design reference, and architectural inspiration used or consulted in URTK, along with their sources and SPDX licenses.

---

## 1. Directly Included Code, Assets & UI Primitives

### Bencho UI Blocks (`BudgetDonut` & `ContextMeter`)
- **Source:** [https://bencho.dev](https://bencho.dev)
- **License:** MIT License
- **Location:** `apps/standalone/src/lib/bencho/`
- **How used:** React 19 `BudgetDonut` and `ContextMeter` components mounted on the Overview dashboard (`/`) via `ReactMount.svelte` to visualize tier breakdown, wait aging, and hardware/software distribution.

### Motion Primitives — `transitions.dev`
- **Source:** [https://transitions.dev](https://transitions.dev) · [https://github.com/jakubantalik/transitions-dev](https://github.com/jakubantalik/transitions-dev)
- **Author:** Jakub Antalík
- **License:** MIT License (`Copyright (c) 2026 Jakub Antalík`)
- **How used:** Easing curves, duration tokens, asymmetric open/close timings, modal/popover scale curves, button press physics, SVG checkmark stroke-draw transition, 2-stage error shake, and `prefers-reduced-motion` accessibility guards adapted into `packages/workspace/src/transitions.css`.

### Icons — Phosphor Icons (`phosphor-svelte`)
- **Source:** [https://phosphoricons.com](https://phosphoricons.com) · [https://github.com/phosphor-icons/core](https://github.com/phosphor-icons/core) · [https://github.com/haruaki07/phosphor-svelte](https://github.com/haruaki07/phosphor-svelte)
- **License:** MIT License
- **Why chosen:** Same icon family used by Cloudflare's open-source **Kumo** design system (`@cloudflare/kumo`, [https://github.com/cloudflare/kumo](https://github.com/cloudflare/kumo)).
- **How used:** Installed as `phosphor-svelte` in `@urtk/workspace` and `@urtk/viewers` for navigation, headers, modals, severity icons (`CheckCircle`, `MinusCircle`, `Warning`), theme toggles, Pinboard controls, and hardware panel chrome.

### Icons — Hack Club Icons
- **Source:** [https://icons.hackclub.com](https://icons.hackclub.com) · [https://github.com/hackclub/icons](https://github.com/hackclub/icons)
- **Copyright:** Copyright 2024 The Hack Foundation
- **License:** BSD 3-Clause "New" or "Revised" License (see full notice below)
- **How used:** Selected SVG glyphs (`github`, `external`, `flag`, `code`, `pin`, `view-back`, `view-forward`) bundled in `packages/workspace/src/HackClubIcon.svelte`.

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
- **Source:** Google Fonts / Vernon Adams & contributors (`nunito-latin-var.woff2`)
- **License:** SIL Open Font License 1.1 (see `apps/standalone/static/fonts/Nunito-OFL.txt`)
- **How used:** Self-hosted variable font stack (`ui-rounded, "SF Pro Rounded", "Nunito", system-ui, sans-serif`) for display headings and body text with zero external font CDN requests.

---

## 2. Installed Runtime & Build Dependencies

### Web & Workspace Packages (`npm` / `pnpm`)
| Package | Project / Source | License | Where Used |
| --- | --- | --- | --- |
| `svelte` & `@sveltejs/kit` | [https://svelte.dev](https://svelte.dev) | MIT | Core UI framework and routing (`apps/standalone`, `@urtk/*`) |
| `@sveltejs/adapter-auto` / `@sveltejs/adapter-node` | [https://svelte.dev](https://svelte.dev) | MIT | SvelteKit deployment adapters (`apps/standalone`) |
| `@sveltejs/vite-plugin-svelte` | [https://github.com/sveltejs/vite-plugin-svelte](https://github.com/sveltejs/vite-plugin-svelte) | MIT | Vite integration for Svelte 5 |
| `vite` | [https://vite.dev](https://vite.dev) | MIT | Dev server and production bundler |
| `typescript` | [https://www.typescriptlang.org](https://www.typescriptlang.org) | Apache-2.0 | Type checking across monorepo |
| `svelte-check` | [https://github.com/sveltejs/language-tools](https://github.com/sveltejs/language-tools) | MIT | Svelte & TypeScript diagnostics |
| `react` & `react-dom` | [https://react.dev](https://react.dev) | MIT | Hosts Bencho `BudgetDonut` & `ContextMeter` on `/` |
| `framer-motion` | [https://www.framer.com/motion/](https://www.framer.com/motion/) | MIT | Animation support for Bencho React blocks |
| `pg` | [https://node-postgres.com](https://node-postgres.com) | MIT | PostgreSQL client (`@urtk/standalone`) |
| `playwright-core` | [https://playwright.dev](https://playwright.dev) | Apache-2.0 | On-demand preview screenshot checks (`@urtk/standalone`) |
| `phosphor-svelte` | [https://github.com/haruaki07/phosphor-svelte](https://github.com/haruaki07/phosphor-svelte) | MIT | UI icons (`@urtk/workspace`, `@urtk/viewers`) |
| `shiki` & `@shikijs/langs-precompiled` | [https://shiki.style](https://shiki.style) | MIT | Syntax highlighting in code and diff viewers (`@urtk/viewers`) |
| `marked` | [https://marked.js.org](https://marked.js.org) | MIT | Markdown parsing (`@urtk/viewers`) |
| `dompurify` | [https://github.com/cure53/DOMPurify](https://github.com/cure53/DOMPurify) | Apache-2.0 OR MPL-2.0 | HTML sanitization for rendered Markdown (`@urtk/viewers`) |
| `katex` | [https://katex.org](https://katex.org) | MIT | LaTeX math rendering in Markdown (`@urtk/viewers`) |

### Rust Backend Engine (`packages/engine`, Cargo)
| Crate | Source | License |
| --- | --- | --- |
| `axum` | [https://github.com/tokio-rs/axum](https://github.com/tokio-rs/axum) | MIT |
| `chrono` | [https://github.com/chronotope/chrono](https://github.com/chronotope/chrono) | MIT OR Apache-2.0 |
| `hex` | [https://github.com/KokaKiwi/rust-hex](https://github.com/KokaKiwi/rust-hex) | MIT OR Apache-2.0 |
| `serde` / `serde_json` | [https://serde.rs](https://serde.rs) | MIT OR Apache-2.0 |
| `sha2` | [https://github.com/RustCrypto/hashes](https://github.com/RustCrypto/hashes) | MIT OR Apache-2.0 |
| `tokio` | [https://tokio.rs](https://tokio.rs) | MIT |
| `tower-http` | [https://github.com/tower-rs/tower-http](https://github.com/tower-rs/tower-http) | MIT |
| `tracing` / `tracing-subscriber` | [https://github.com/tokio-rs/tracing](https://github.com/tokio-rs/tracing) | MIT |

---

## 3. Design & Visual Craft References (Inspiration Only — No Source Code Copied)

These design systems and galleries were studied visually to shape URTK's original Svelte 5 implementation:

| Resource | URL | License / Status | What Inspired URTK |
| --- | --- | --- | --- |
| **BoardUI** | [https://www.boardui.com](https://www.boardui.com) | Commercial / Proprietary | Two-layer nested tonal trays, `1px` hairline borders, `font-weight: 500` restraint, strict `tabular-nums`, halo micro-dot status controls, pastel borderless badges, and concentric Checklist progress ring. |
| **Cloudflare Kumo** | [https://github.com/cloudflare/kumo](https://github.com/cloudflare/kumo) | MIT | Iconography choice (Phosphor Icons) and crisp technical utility styling. |
| **Arc UI** | [https://uiarc.dev](https://uiarc.dev) | Free core / Pro | Deep neutral dark surface hierarchy, monochrome high-contrast primary pill CTAs, directional sliding tab physics, and hairline focus states. |
| **Kobra** | [https://kobra.systems](https://kobra.systems) | Commercial / System | Workbench pane rhythm, tactile button elevation, restrained monospace metadata accents. |
| **Evil Charts** | [https://evilcharts.com](https://evilcharts.com) | Open Source | Nested 2-layer chart/panel frame headers with monospace labels, faint gridlines, and compact high-contrast tooltips. |
| **beUI** | [https://beui.dev](https://beui.dev) | Open Source | Motion-first component patterns and subtle UI feedback. |
| **Libraries.dev** | [https://github.com/Jakubantalik/Libraries.dev](https://github.com/Jakubantalik/Libraries.dev) | Reference | Exploration of modern interactive UI effects. |
| **MotionSites** | [https://motionsites.ai](https://motionsites.ai) | Reference | Editorial spacing and visual polish references. |

---

## 4. Hack Club Ecosystem References

### Repositories With Permissive Licenses (Patterns & Ecosystem Integration)
- **`hackclub/fart`** — [https://github.com/hackclub/fart](https://github.com/hackclub/fart) — **MIT License**
  - Hardware CAD/PCB/schematic inspection sidecar integration (`FART_DIR` / `FART_URL`) and commit-pinned review workflow inspiration.
- **`hackclub/spaces`** — [https://github.com/hackclub/spaces](https://github.com/hackclub/spaces) — **MIT License**
  - Referenced public `docs/architecture.md` and `docs/api/openapi.yaml` for URTK's **"Open in Spaces"** helper commands.
- **`hackclub/icons`** — [https://github.com/hackclub/icons](https://github.com/hackclub/icons) — **BSD 3-Clause License**
  - Directly credited and bundled subset in `HackClubIcon.svelte` (see Section 1).
- **`hackclub/ari.js`** — [https://github.com/hackclub/ari.js](https://github.com/hackclub/ari.js) — **MIT License**
  - Ecosystem reference for Hack Club review integrations.

### Repositories Studied Conceptually Only (**NO Code Copied**)
The following repositories do **not** declare an open-source license on GitHub (defaulting to all rights reserved), so **zero source code, CSS, or assets were copied** from them. They were reviewed strictly to understand YSWS reviewer workflows:
- **`hackclub/ari`** — [https://github.com/hackclub/ari](https://github.com/hackclub/ari) — No license specified.
- **`hackclub/ari-webhooks`** — [https://github.com/hackclub/ari-webhooks](https://github.com/hackclub/ari-webhooks) — No license specified.
- **`hackclub/airlock`** — [https://github.com/hackclub/airlock](https://github.com/hackclub/airlock) — No license specified.

---

## 5. Planned External Hardware / Worker Tools (Optional / Not Yet Installed)
- **KiCad (`kicad-cli`)** — GPL-3.0 (external subprocess inside worker container)
- **OpenCascade Technology** — LGPL-2.1 (external conversion tool inside worker container)

---

## 6. License Compatibility Summary

All directly bundled dependencies and assets (**MIT**, **BSD 3-Clause**, **Apache-2.0**, **MPL-2.0**, and **SIL OFL-1.1**) are compatible with URTK's **MIT License**.

Whenever adding a new package, font, icon, snippet, or external tool to URTK:
1. Add its exact name, URL, author/organization, and SPDX license here.
2. Confirm compatibility with the **MIT License** (for external GPL/LGPL tools, invoke them strictly as separate subprocesses/services rather than linking directly).
3. Preserve upstream copyright and license notices (MIT, BSD 3-Clause, Apache-2.0, SIL OFL-1.1).
