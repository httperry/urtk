# Fraud Tooling Integration Plan

URTK intentionally keeps fraud-review tools, detection thresholds, and anti-cheat heuristics outside the public repository. Each YSWS connects its own private tooling manually using a scoped, read-only API endpoint rather than loading third-party runtime modules inside URTK

## Why URTK Uses an Endpoint Instead of Embedded Modules

- Public anti-cheat rules are trivial to game — keeping detection logic outside URTK protects every participating YSWS
- Fraud review requires tighter RBAC, separate retention policies, and per-view audit logging that belong in the external tool
- A bearer-authenticated JSON endpoint keeps URTK sandboxed with zero third-party executable code running inside the review app
- Each YSWS chooses its own setup (external-tracker Inspect, code-tracker screening, Fraud Squad internal tools, or none at all)

## Built-In Audit Endpoint (Disabled by Default)

URTK ships with a ready-to-enable, read-only endpoint:

```
GET /api/audit/projects/:shipId
Authorization: Bearer <URTK_AUDIT_API_KEY>
```

Implementation: `apps/standalone/src/routes/api/audit/projects/[ship]/+server.ts`

- Returns `503 Service Unavailable` while `URTK_AUDIT_API_KEY` is unset
- Returns `401 Unauthorized` when the bearer token is missing or invalid
- Verifies tokens using constant-time comparison (`crypto.timingSafeEqual`)
- Returns `404 Not Found` if `:shipId` does not exist

### Response Shape

```json
{
  "shipId": "ship-sw-2",
  "projectName": "FocusTimer CLI",
  "kind": "software",
  "tier": 1,
  "repoUrl": "https://github.com/example/focustimer-cli",
  "demoUrl": "https://example.com/demo",
  "submittedAt": "2026-12-20T13:42:00Z",
  "maker": {
    "id": "maker-arjun",
    "name": "Arjun Patel",
    "slackId": "U01AB2CD3EF",
    "trackerUserId": "trk_arjun_4421"
  },
  "hours": {
    "rawHours": 8,
    "aiPercent": 18,
    "source": "external-tracker + code-tracker + journal + lapses",
    "breakdown": []
  },
  "commitsCount": 14,
  "trackers": [
    {
      "trackerId": "external-tracker",
      "label": "external-tracker",
      "totalSeconds": 12600,
      "agentSeconds": 3960,
      "focusBreakdown": { "editing": 5544, "typing": 2772, "reading": 2394, "terminal": 1890 },
      "categories": { "coding": 6300, "aiCoding": 4536, "runningTests": 1764, "researching": 0 },
      "code-trackerCrossCheck": { "seconds": 5922, "status": "ok" },
      "trust": { "trustLevel": "green", "inspectScore": 8, "reviewNote": "..." },
      "externalInspectUrl": "https://external-tracker.hackclub.com/inspect/projects/..."
    }
  ]
}
```

## Manual Setup Guide (Per YSWS)

1. Generate a high-entropy secret per YSWS instance:

   ```sh
   openssl rand -hex 32
   ```

2. Add it to `apps/standalone/.env` (never commit `.env`):

   ```env
   URTK_AUDIT_API_KEY=<your-generated-key>
   ```

3. Restart the URTK server and verify access:

   ```sh
   curl -H "Authorization: Bearer $URTK_AUDIT_API_KEY" \
     "https://your-urtk-host/api/audit/projects/<shipId>"
   ```

4. Share the key only with the authorized Fraud Squad / external audit service over a secure channel, and configure their service to call the endpoint server-side

5. Rotate or revoke access anytime by replacing or clearing `URTK_AUDIT_API_KEY` and restarting the server

## Planned Future Extension Points

Each YSWS can adopt these manually if and when they coordinate with Fraud Squad:

- **Deep-link out (`externalInspectUrl`):** Already rendered on the 2nd-pass `Time` tab (for example, *Open in external-tracker Inspect*). External tools own full timelines, raw anomaly flags, and view logs
- **Optional inbound status/hold webhook:** If agreed on later, accept only a minimal signed summary (`{ shipId, state: "clear" | "hold" | "flagged", trustScore?, note? }`) stored separately from first-pass review UI so URTK still holds no fraud heuristics
- **Per-key scoping and request logging:** When moving beyond a single shared YSWS key, issue one hashed key per consumer with scopes (for example `audit:read`) and log every fetch with timestamp, consumer ID, and `shipId`
- **Role gating:** Keep `trust`, `agentSeconds`, `focusBreakdown`, `reviewNote`, and external inspect links strictly behind second-pass or higher roles (`redactReportForPass()` already strips them server-side for first-pass reviewers)

## Security Checklist

- Keep `URTK_AUDIT_API_KEY`, `TRACKER_API_KEY`, and `CODETRACKER_API_KEY` strictly server-side
- Restrict `/api/audit/*` at the reverse proxy or firewall level when possible (VPN, IP allowlist, or mTLS)
- Never return raw fraud heuristics, internal detection thresholds, or reviewer-only notes to first-pass endpoints
- Never embed external third-party fraud UI bundles directly into URTK core
