# How the Review Queue Works

A plain-English guide to how projects are ordered, prioritized, and locked in **URTK**.

---

## The Big Idea

The queue is built around **one simple promise**: **nobody gets left behind.**

There are no confusing point scores. Instead, projects are grouped by the **day they were submitted (in your local timezone)**, and **older days always come first**.

If John submitted a project **40 days ago** and someone else submitted a project **10 days ago**, John's project stays ahead of it — even if the newer project has been sent back before.

---

## 1. Your Personal Express Queue (Top of Your Page)

If **you** sent a project back for changes and the maker fixes it and resubmits **within 7 days**, it jumps to a small **Express Queue** at the very top of *your* screen.

- **Why:** You already know the project, so checking the fix takes a fraction of the time.
- **Only for you:** Other reviewers still see that project in its normal day position.
- **Capped at 10:** Only the first **10** express projects show at the top so your queue stays clean.
  - Any extras (11th, 12th, …) wait in the normal date-sorted queue below.
  - As soon as you finish one (dropping from 10 to 9), the next one automatically moves up to fill the slot.
- **Order inside Express:** **Smallest fixes first** (`Low` → `Medium` → `High`), then **oldest first**.
- **After 7 days:** If a maker takes longer than a week to resubmit, the project drops back into the normal day-by-day queue even for you.

---

## 2. Change Sizes (When Returning a Project)

When a reviewer clicks **Return** to ask for changes, they pick how big the fix is:

| Level | Meaning | Examples |
| --- | --- | --- |
| **Low** | Quick fix | Missing image, broken link, typo |
| **Medium** | Normal fix *(default)* | Small BOM, README, or detail fixes |
| **High** | Major rework | Incomplete build or big missing work |

- Returns made outside URTK (without a picked level) default to **Medium**.
- This level decides the order **inside** your Express Queue and **inside** each day's resubmissions.

---

## 3. Normal Queue Order (Day by Day)

Below your Express Queue, every project sits inside the **calendar day it was submitted** (using your own local clock, like `Today`, `Yesterday`, `Mon, Nov 14`).

Oldest days always come first. **Inside the same day**, projects appear in this order:

1. **Priority rule** *(only if a lead turned on a same-day priority filter)*
2. **Resubmissions** *(projects whose previous ship was sent back — ordered `Low` → `Medium` → `High`, then oldest first)*
3. **Normal ships** *(brand-new submissions and new `v2+` updates after a previous approval — oldest first)*

> **Note:** An already-approved project submitting a new `v2` update is treated as a **normal ship**, not a resubmission.

---

## 4. Lead Priority Rules

Leads (**2nd pass reviewers, POCs, or organisers**) can set a temporary priority rule to highlight a group of projects (for example: Hardware, Tier 3+, Resubmissions, High flags, or a keyword).

They can choose between two modes:
- **Same day *(default)*:** Matching projects move ahead of resubmissions *inside their own day*, without jumping ahead of older days.
- **Pin to top:** Matching projects temporarily move to the very top above normal days (below your personal Express Queue).

Rules can have an **auto-expire** timer (`24 hours`, `3 days`, `7 days`, or `No expiry`) so forgotten rules don't stall the queue. Regular reviewers can see when a rule is active, but cannot edit it.

---

## 5. Filters You Can Use Anytime

- **All** — shows everything in the queue.
- **Resubs** — shows *only* resubmissions so you can knock them out in one batch.
- **Hide resubs** — hides resubmissions if you want to focus on fresh submissions.
- **Flagged** — shows projects with review flags.
- **Unclaimed** — hides projects another reviewer currently has open.
- You can also filter by **Hardware / Software**, **search** by project/maker/ID, or switch sort mode (`By day`, `Strict oldest`, `Resubs (low → high)`, `Newest first`).

---

## 6. Review Locks (Preventing Duplicate Work)

When you open a project to review it, URTK **locks it for you** so two reviewers don't accidentally review the same project at the same time.

- While you're actively working (moving the mouse, typing, scrolling), the app quietly sends a **heartbeat every minute** to keep your lock alive.
- If you're inactive for **30 minutes** (or close the tab), the lock is **automatically released** so others can pick it up.
- If your lock is removed (or someone else grabs it), a pop-up tells you what happened and gives you two choices:
  - **Try to reclaim** — takes the lock back if it's still free.
  - **Back to queue** — returns you to the queue cleanly.

---

## Quick Example

Suppose today is **Dec 24**:
- **Maya** submitted a project 2 days ago after **you** returned it with **Low** changes → sits at the top in **Your Express Queue**.
- **John** submitted a brand-new project **40 days ago** → sits at **#1** in the normal queue (oldest day).
- **Alex** and **Sam** both submitted on **Dec 14**:
  - Alex's project is a **Low** resubmission → comes **before** Sam's brand-new project on Dec 14.
  - Neither jumps ahead of John's 40-day-old project.
- **Priya** submitted a `v2` update of a project that was already approved earlier → treated as a **normal ship** on the day she submitted it.
