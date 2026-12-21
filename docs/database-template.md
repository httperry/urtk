# URTK Database Template (for Host YSWS Platforms)

URTK is database-agnostic — `@urtk/workspace` connects to your backend through the [`ReviewAdapter`](../packages/types/src/index.ts) interface.

Keep **`ships` as 1 row per maker submission** (current state), and put **multi-pass history** in one append-only table (`ship_review_events`). No duplicate copies of `projects` or `ships`, and only **1 enum** (`ShipReviewStage`).

---

## Core Model

| Table | Role |
| --- | --- |
| `users` | Maker profile (reviewer-safe subset — **exclude** `email`, `birthday`, and address fields for reviewers) |
| `projects` | Owns the live `version` counter (starts at `1`) |
| `ships` | **1 row per maker submission.** Adds `project_version` snapshot + nullable `review_stage` (`NULL` → `first_pass` → `second_pass`) |
| `ship_review_events` | **1 row per review action** (append-only, 14 columns). Preserves history across 1st pass, 2nd pass, and bounce-backs to 1st pass |
| `review_claims` | Active claim lock so two reviewers cannot submit on the same ship simultaneously |

> **Flags rule:** Keep `flags` strictly for issues with the project (`fraud`, `duplicate_repo`, `drc_fail`, etc.). Do **not** store review stage (`second_look` / `second_pass`) in `flags`.

---

## `ships.review_stage` Lifecycle

| `ships.review_stage` | Meaning | Queue |
| --- | --- | --- |
| `NULL` | Not reviewed yet | 1st-pass queue |
| `'first_pass'` | Finished 1st pass | 2nd-pass queue |
| `'second_pass'` | Finished 2nd pass | **Completely done** |

| Event | `projects.version` | `ships.project_version` | `ships.review_stage` | `ship_review_events` row |
| --- | --- | --- | --- | --- |
| Maker submits first ship | `1` | `1` | `NULL` | *(none yet)* |
| 1st-pass approves / cuts hours | stays `1` | stays `1` | `'first_pass'` | `stage = 'first_pass'` |
| 2nd-pass shifts back to 1st pass | stays `1` | stays `1` | reset to `NULL` | `stage = 'second_pass', outcome = 'sent_back'` *(same `ship_id`)* |
| 2nd-pass finishes approval | stays `1` | stays `1` | `'second_pass'` | `stage = 'second_pass'` |
| Reviewer returns ship to maker | **increment (`1 → 2`)** | stays `1` on old ship | old ship `status = 'sent_back'` | `outcome = 'sent_back'` |
| Maker resubmits after return | `2` | `2` on **new** ship | `NULL` on **new** ship | *(none yet)* |

> **Detecting a bounce-back without an extra column:** if a `second_pass` row is followed by another `first_pass` row on the **same `ship_id`**, it was shifted back to 1st pass. If the maker fixed changes, there is a **new `ship_id`** with `project_version + 1`.

---

## PostgreSQL Template

```sql
CREATE TYPE ship_review_stage AS ENUM ('first_pass', 'second_pass');

-- 1. Live version counter on projects
ALTER TABLE projects
  ADD COLUMN IF NOT EXISTS version integer NOT NULL DEFAULT 1;

-- 2. Snapshot + current stage on ships (2 new columns)
ALTER TABLE ships
  ADD COLUMN IF NOT EXISTS project_version integer NOT NULL DEFAULT 1,
  ADD COLUMN IF NOT EXISTS review_stage ship_review_stage; -- NULL = not reviewed yet

-- 3. Append-only review history (1 new table, 14 columns)
CREATE TABLE IF NOT EXISTS ship_review_events (
  id                      bigserial PRIMARY KEY,
  ship_id                 bigint NOT NULL REFERENCES ships(id) ON DELETE CASCADE,
  project_id              bigint NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
  project_version         integer NOT NULL,
  stage                   ship_review_stage NOT NULL,
  outcome                 ship_status NOT NULL,
  reviewer_id             bigint NOT NULL REFERENCES users(id),
  logged_hours            numeric(8, 2),
  approved_hours          numeric(8, 2),
  note_to_maker           text NOT NULL DEFAULT '',
  justification           text,
  deflation_justification text,
  technical_features      text,
  created_at              timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS ship_review_events_project_idx
  ON ship_review_events (project_id, created_at DESC, id DESC);
CREATE INDEX IF NOT EXISTS ship_review_events_ship_idx
  ON ship_review_events (ship_id, created_at DESC, id DESC);
```

---

## Prisma Template

```prisma
enum ShipReviewStage {
  first_pass
  second_pass
}

model Ship {
  // ...existing fields
  projectVersion Int               @default(1) @map("project_version")
  reviewStage    ShipReviewStage?  @map("review_stage") // null = not reviewed yet
  reviewEvents   ShipReviewEvent[]
}

model ShipReviewEvent {
  id                     Int             @id @default(autoincrement())
  shipId                 Int             @map("ship_id")
  projectId              Int             @map("project_id")
  projectVersion         Int             @map("project_version")
  stage                  ShipReviewStage
  outcome                ShipStatus
  reviewerId             Int             @map("reviewer_id")
  loggedHours            Decimal?        @map("logged_hours") @db.Decimal(8, 2)
  approvedHours          Decimal?        @map("approved_hours") @db.Decimal(8, 2)
  noteToMaker            String          @default("") @map("note_to_maker")
  justification          String?
  deflationJustification String?         @map("deflation_justification")
  technicalFeatures      String?         @map("technical_features")
  createdAt              DateTime        @default(now()) @map("created_at")

  ship     Ship    @relation(fields: [shipId], references: [id], onDelete: Cascade)
  project  Project @relation(fields: [projectId], references: [id], onDelete: Cascade)
  reviewer User    @relation(fields: [reviewerId], references: [id])

  @@index([projectId, createdAt(sort: Desc), id(sort: Desc)])
  @@index([shipId, createdAt(sort: Desc), id(sort: Desc)])
  @@map("ship_review_events")
}
```

---

## `ReviewAdapter` Field Mapping

### Maker Profile (`MakerProfile`)
| Column (`users`) | URTK field |
| --- | --- |
| `id` | `MakerProfile.id` |
| `first_name` + `last_name` | `MakerProfile.fullName` (`firstName`, `lastName` optional) |
| `avatar_url` / `slack_avatar_url` | `MakerProfile.avatarUrl` |
| `slack_id` | `MakerProfile.slackId` |
| `slack_username` | `MakerProfile.slackUsername` |
| `github_username` | `MakerProfile.githubUsername` |
| `tracker_user_id` | `MakerProfile.trackerUserId` |
| `ysws_eligible` | `MakerProfile.yswsEligible` |
| `verification_status` | `MakerProfile.verificationStatus` |

*Do **not** send `email`, `birthday`, or shipping address fields to reviewers.*

### Ship & Review History
| Column | URTK field |
| --- | --- |
| `ships.project_version` | `ShipSnapshot.projectVersion` |
| `ships.review_stage` | `ShipSnapshot.reviewStage` (`null \| 'first_pass' \| 'second_pass'`) |
| `ship_review_events.project_version` | `PastReviewEntry.projectVersion` |
| `ship_review_events.stage` | `PastReviewEntry.pass` (`'first_pass' \| 'second_pass'`) |
| `ship_review_events.outcome` | `PastReviewEntry.outcome` (`sent_back` → `'changes_requested'`) |
| `ship_review_events.logged_hours` | `PastReviewEntry.loggedHours` |
| `ship_review_events.approved_hours` | `PastReviewEntry.approvedHours` |
| `ship_review_events.note_to_maker` | `PastReviewEntry.noteToMaker` |
| `ship_review_events.justification` | `PastReviewEntry.justification` / `ReviewDecision.justification` |
| `ship_review_events.deflation_justification` | `PastReviewEntry.deflationJustification` / `ReviewDecision.deflationNote` |
| `ship_review_events.technical_features` | `ReviewDecision.technicalFeatures` |
| `ship_review_events.created_at` | `PastReviewEntry.reviewedAt` (ISO-8601) |
| `users` display name | `PastReviewEntry.reviewerName` |
