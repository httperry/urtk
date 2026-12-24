# URTK EDA Check Worker Spec (`kicad-cli` + `easyeda-pro`)

Unified, stateless HTTP worker architecture for running **real DRC and ERC** on submitted hardware projects without forcing reviewers to install desktop EDA tools.

---

## 1. Routing Pipeline

```text
                        ┌─ KiCad (.kicad_pcb / .kicad_sch)
                        │    ├─ header version < 20241201  ──► kicad-8 worker (kicad-cli 8.x)
                        │    └─ header version >= 20241201 ──► kicad-9 worker (kicad-cli 9.x)
                        │
URTK / FART API ────────┼─ EasyEDA Pro (.epro / .eprj3)    ──► easyeda-pro worker (CLI v4.1.70+)
  POST /check           │
                        ├─ EasyEDA Std (.json)             ──► std → .epro converter ──► easyeda-pro worker
                        │
                        └─ Altium / Eagle / Gerber-only    ──► JS Gerber + repo scan fallback
```

### KiCad Version Detection
Read the first line of `.kicad_pcb` or `.kicad_sch` (no full parse needed):
```text
(kicad_pcb (version 20221018) ...)  → KiCad 7  → route to kicad-8
(kicad_pcb (version 20240108) ...)  → KiCad 8  → route to kicad-8
(kicad_pcb (version 20241229) ...)  → KiCad 9+ → route to kicad-9
```
If a file has a version newer than the highest available worker, return `status: "unsupported_version"` with the exact detected version instead of empty/fake results.

---

## 2. HTTP Worker Contract

Every worker (KiCad 8, KiCad 9, EasyEDA Pro) implements the **exact same two endpoints**:

### `GET /health`
```json
{
  "ok": true,
  "engine": "kicad-cli",
  "version": "8.0.8",
  "formats": ["kicad_pcb", "kicad_sch", "kicad_pro"],
  "maxUploadMb": 64
}
```

### `POST /check`
- **Auth**: `Authorization: Bearer <WORKER_TOKEN>`
- **Content-Type**: `multipart/form-data`
  - `meta`: JSON string:
    ```json
    {
      "repo": "httperry/muAtlas",
      "sha": "4b83859276bb2c08c39254dbabe26020041641a7",
      "target": "PCB/ProPrj_μAtlas-Pro_2026-10-24.epro",
      "kind": "easyeda_pro",
      "run": ["drc", "erc"],
      "strict": false
    }
    ```
  - `bundle`: `.tar.gz` or `.zip` containing the project files (stripped of `.git/`, renders, videos, and large unrelated assets).

- **Response (`200 OK`)**:
  ```json
  {
    "ok": true,
    "durationMs": 4280,
    "drc": {
      "tool": "easyeda-pro 4.1.72",
      "converted": false,
      "passed": false,
      "errors": 0,
      "warnings": 2,
      "violations": [
        {
          "severity": "warning",
          "code": "silk_over_copper",
          "message": "Silkscreen clipped over solder mask aperture on SW4",
          "location": "F.Silkscreen @ (42.1mm, 18.4mm)"
        }
      ]
    },
    "erc": {
      "tool": "easyeda-pro 4.1.72",
      "converted": false,
      "passed": true,
      "errors": 0,
      "warnings": 0,
      "violations": []
    }
  }
  ```

- **Caching key**: `sha256(engine_version + ":" + repo + ":" + sha + ":" + target)`
  - Done reports cached for **7 days** (immutable commit SHAs).
  - Failed reports cached for **10 minutes** (so transient timeouts can retry).

- **Honest `tool` / `converted` labeling**:
  | Source | `tool` value | `converted` |
  |---|---|---|
  | KiCad native | `kicad-cli 8.0.8` / `kicad-cli 9.0.1` | `false` |
  | EasyEDA Pro native | `easyeda-pro 4.1.72` | `false` |
  | EasyEDA Std imported to Pro | `easyeda-std → pro 4.1.72` | `true` |
  | Live file-tree fallback | `EasyEDA Pro · live scan` | `false` |

- **Coordinate normalization**:
  Always normalize `location` to `<Layer> @ (<X>mm, <Y>mm)` (2 decimal places max) so URTK's **DRC & ERC → `Locate →`** button jumps directly to the matching point in the viewer.

---

## 3. Dockerfiles

### `Dockerfile.kicad` (build for both `8.0` and `9.0`)
```dockerfile
ARG KICAD_TAG=8.0
FROM kicad/kicad:${KICAD_TAG}

USER root
RUN apt-get update && apt-get install -y --no-install-recommends \
      nodejs \
      ca-certificates \
    && rm -rf /var/lib/apt/lists/*

WORKDIR /app
COPY worker/kicad-server.mjs /app/server.mjs

# Run unprivileged with no persistent state
RUN useradd --create-home --shell /bin/false worker && chown -R worker:worker /app
USER worker

ENV PORT=8080 \
    JOB_TIMEOUT_MS=90000 \
    TMPDIR=/tmp

EXPOSE 8080
CMD ["node", "/app/server.mjs"]
```

Under the hood `kicad-server.mjs` executes inside a fresh temp directory:
```bash
# DRC (always on a copied working dir so originals are never mutated)
kicad-cli pcb drc --format json --output drc.json --severity-all board.kicad_pcb

# ERC
kicad-cli sch erc --format json --output erc.json --severity-all root.kicad_sch
```

### `Dockerfile.easyeda-pro`
```dockerfile
FROM debian:bookworm-slim

ENV DEBIAN_FRONTEND=noninteractive
RUN apt-get update && apt-get install -y --no-install-recommends \
      ca-certificates \
      curl \
      libasound2 \
      libatk-bridge2.0-0 \
      libatk1.0-0 \
      libcups2 \
      libdrm2 \
      libgbm1 \
      libgtk-3-0 \
      libnspr4 \
      libnss3 \
      libxcomposite1 \
      libxdamage1 \
      libxfixes3 \
      libxkbcommon0 \
      libxrandr2 \
      nodejs \
      unzip \
      xvfb \
    && rm -rf /var/lib/apt/lists/*

# Install EasyEDA Pro desktop CLI (v4.1.70+ Linux build)
# Place the official installer archive in ./vendor/ or fetch in CI with your build arg.
ARG EASYEDA_PRO_DEB=""
COPY vendor/ /tmp/vendor/
RUN if [ -n "$EASYEDA_PRO_DEB" ] && [ -f "/tmp/vendor/$EASYEDA_PRO_DEB" ]; then \
      apt-get update && apt-get install -y "/tmp/vendor/$EASYEDA_PRO_DEB" \
      && rm -rf /var/lib/apt/lists/*; \
    fi && rm -rf /tmp/vendor

WORKDIR /app
COPY worker/easyeda-server.mjs /app/server.mjs

RUN useradd --create-home --shell /bin/false worker && chown -R worker:worker /app
USER worker

ENV PORT=8080 \
    JOB_TIMEOUT_MS=120000 \
    TMPDIR=/tmp \
    DISPLAY=:99

EXPOSE 8080
CMD ["xvfb-run", "--auto-servernum", "--server-args=-screen 0 1280x720x24", "node", "/app/server.mjs"]
```

> **Note on EasyEDA Pro CLI**: Uses the official `easyeda-pro` v4.1.70+ headless interface and `SCH_Drc.check(strict, false, true)` for ERC (plus native PCB DRC), returning JSON violation arrays that `easyeda-server.mjs` maps straight into URTK's `DrcViolation[]` schema.

> **EasyEDA Standard (`.json`) handling**: When `kind === "easyeda_std"`, run the Std → Pro importer first (converting tilde-delimited JSON records into `.epro`), tag `converted: true`, and pass the resulting `.epro` through the same `easyeda-pro` check step.

---

## 4. `docker-compose.yml` Sketch

```yaml
services:
  kicad-8:
    build:
      context: .
      dockerfile: Dockerfile.kicad
      args:
        KICAD_TAG: "8.0"
    environment:
      WORKER_TOKEN: ${WORKER_TOKEN}
    network_mode: none # zero outbound internet during untrusted PCB runs (use internal bridge for API)
    read_only: true
    tmpfs:
      - /tmp:size=1g,mode=1777
    mem_limit: 2g
    cpus: 2.0
    restart: unless-stopped

  kicad-9:
    build:
      context: .
      dockerfile: Dockerfile.kicad
      args:
        KICAD_TAG: "9.0"
    environment:
      WORKER_TOKEN: ${WORKER_TOKEN}
    read_only: true
    tmpfs:
      - /tmp:size=1g,mode=1777
    mem_limit: 2g
    cpus: 2.0
    restart: unless-stopped

  easyeda-pro:
    build:
      context: .
      dockerfile: Dockerfile.easyeda-pro
    environment:
      WORKER_TOKEN: ${WORKER_TOKEN}
    read_only: true
    tmpfs:
      - /tmp:size=2g,mode=1777
    mem_limit: 3g
    cpus: 2.0
    restart: unless-stopped
```

## 5. Security & Resource Guardrails

- **No untrusted execution**: Disable arbitrary Python plugins/macros inside KiCad & EasyEDA Pro runs.
- **Hard limits**: Max `64 MB` bundle per job, `90–120s` wall-clock timeout, one temp dir per job deleted in `finally`.
- **Network isolation**: Attach workers to an internal-only Docker network (reachable only by the URTK/FART API server, no outbound internet).
- **Graceful fallback**: If a worker is unreachable or times out, URTK falls back transparently to the live file-tree check (`<EDA> · live scan`) rather than failing the review page.
