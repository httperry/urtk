export type DocSectionId =
	| 'introduction'
	| 'getting-started'
	| 'review-workflow'
	| 'queue-and-locks'
	| 'modularity'
	| 'time-trackers'
	| 'apis-and-security';

export type DocCalloutTone = 'info' | 'warn' | 'ok' | 'danger';

export type DocBlock =
	| { type: 'p'; text: string }
	| { type: 'h3'; text: string }
	| { type: 'list'; items: Array<{ label?: string; text: string }> }
	| { type: 'callout'; tone: DocCalloutTone; title: string; text: string }
	| { type: 'code'; lang?: string; filename?: string; code: string }
	| { type: 'table'; columns: string[]; rows: string[][] }
	| { type: 'cards'; items: Array<{ title: string; desc: string; meta?: string; href?: string; section?: DocSectionId; sub?: string }> }
	| { type: 'flow'; steps: Array<{ step: string; title: string; desc: string }> };

export interface DocSubsection {
	id: string;
	title: string;
	eyebrow?: string;
	summary: string;
	sourcePath?: string;
	badges?: string[];
	blocks: DocBlock[];
}

export interface DocSection {
	id: DocSectionId;
	label: string;
	icon:
		| 'book'
		| 'rocket'
		| 'layers'
		| 'list'
		| 'sliders'
		| 'clock'
		| 'shield';
	keywords: string[];
	subsections: DocSubsection[];
}

export const DOC_SECTIONS: DocSection[] = [
	{
		id: 'introduction',
		label: 'Introduction',
		icon: 'book',
		keywords: ['overview', 'architecture', 'monorepo', 'packages', 'routes', 'urtk', 'principles'],
		subsections: [
			{
				id: 'overview',
				title: 'What URTK is',
				eyebrow: 'Introduction',
				summary: 'A modular, standalone review toolkit for hardware and software YSWS programs',
				sourcePath: 'README.md',
				badges: ['v0.1.0', 'MIT', 'SvelteKit 2 + Svelte 5'],
				blocks: [
					{
						type: 'p',
						text: 'URTK (Universal Review Toolkit) gives YSWS reviewers one workspace to triage submissions, inspect repositories and hardware artifacts, compare time-tracking activity, and record structured decisions without coupling core UI to any single program database'
					},
					{
						type: 'cards',
						items: [
							{
								title: 'Quickstart',
								desc: 'Run offline with mock data in under a minute or connect live PostgreSQL',
								meta: 'Getting started',
								section: 'getting-started',
								sub: 'quickstart'
							},
							{
								title: 'Queue & Locks',
								desc: 'Day-by-day hierarchy, Express Queue top-10 cap, and 30-minute idle locks',
								meta: 'Triage rules',
								section: 'queue-and-locks',
								sub: 'queue-rules'
							},
							{
								title: 'YSWS Config',
								desc: 'Add, hide, relabel, and reorder tabs, cards, search groups, and trackers',
								meta: 'Modularity',
								section: 'modularity',
								sub: 'ysws-config'
							},
							{
								title: 'APIs & Audit',
								desc: 'Complete map of all 18 HTTP endpoints plus the gated fraud audit route',
								meta: 'Integrations',
								section: 'apis-and-security',
								sub: 'api-reference'
							}
						]
					},
					{
						type: 'h3',
						text: 'Core design principles'
					},
					{
						type: 'list',
						items: [
							{ label: 'Adapter boundary', text: 'UI packages speak only to the zero-dependency ReviewAdapter contract so host programs keep their own schemas and auth' },
							{ label: 'Zero Python & zero bundled Chromium', text: 'No Python runtime is required and playwright-core reuses a system Chrome/Chromium binary only when /api/bom-preview is invoked' },
							{ label: 'Modular surfaces', text: 'Review bottom tabs, sidebar tabs, overview KPIs/cards, search groups, and time trackers are configured declaratively via ysws-config.ts' },
							{ label: 'Fraud heuristics stay external', text: 'No anti-cheat rules or third-party fraud UI bundles live inside core; external audit tools connect through an opt-in bearer-gated endpoint' },
							{ label: 'Keyboard-first & reduced motion', text: 'Global search, configurable shortcuts, and CSS transitions collapse cleanly under prefers-reduced-motion' }
						]
					}
				]
			},
			{
				id: 'architecture',
				title: 'Monorepo & packages',
				eyebrow: 'Introduction',
				summary: 'Workspace layout across packages, host app, and stateless workers',
				sourcePath: 'pnpm-workspace.yaml',
				badges: ['pnpm 11.5.0', 'TypeScript'],
				blocks: [
					{
						type: 'p',
						text: 'URTK is organized as a pnpm workspace with two glob roots: packages/* for reusable libraries and engines, and apps/* for the SvelteKit host application'
					},
					{
						type: 'table',
						columns: ['Path', 'Package / role', 'Key contents'],
						rows: [
							['packages/types', '@urtk/types', 'Zero-dependency TypeScript domain types and the ReviewAdapter interface'],
							['packages/sandbox', '@urtk/sandbox', 'Docker/Podman sandbox scripts, passive download commands, and Spaces launch helpers'],
							['packages/viewers', '@urtk/viewers', 'Svelte 5 viewers: BomTable, CodeViewer, DiffViewer, DrcReportViewer, FileTree, HardwarePreviewSlot, MarkdownViewer'],
							['packages/workspace', '@urtk/workspace', 'Full-bleed ReviewWorkspace, PinBoard, PastReviewsPanel, HandsOnModal, PillSwitcher, RollNumber, TimeBreakdownBar, theme.css, transitions.css'],
							['packages/engine', 'Rust worker (planned Phase 2)', 'Axum + Tokio service for shallow git clones, diffs, pre-checks, kicad-cli, step2glb, and MCP handler'],
							['apps/standalone', '@urtk/standalone', 'SvelteKit 2 host app serving all pages, 18 API routes, auth, tracker adapters, and settings'],
							['workers/eda-drc', 'EDA DRC/ERC workers', 'Stateless HTTP worker drafts for KiCad 8/9 and EasyEDA Pro with Docker Compose hardening']
						]
					},
					{
						type: 'h3',
						text: 'Existing repository markdown docs'
					},
					{
						type: 'list',
						items: [
							{ label: 'docs/queue-guide.md', text: 'Plain-language guide to day-by-day ordering, Express Queue, change sizes, lead priority rules, and locks' },
							{ label: 'docs/database-template.md', text: 'Host YSWS PostgreSQL + Prisma template with ShipReviewStage enum and 14-column ship_review_events log' },
							{ label: 'docs/host-db-changes.md', text: 'Schema checklist for connecting an host PostgreSQL database' },
							{ label: 'docs/fraud-tooling-integration.md', text: 'Manual per-YSWS setup guide for the opt-in audit endpoint and security checklist' },
							{ label: 'docs/eda-drc-worker.md', text: 'Version-routed KiCad/EasyEDA worker contract, caching key, and container isolation' }
						]
					}
				]
			},
			{
				id: 'routes',
				title: 'Route map',
				eyebrow: 'Introduction',
				summary: 'Every page route in apps/standalone/src/routes',
				sourcePath: 'apps/standalone/src/routes/',
				blocks: [
					{
						type: 'table',
						columns: ['Route', 'Purpose', 'Notes'],
						rows: [
							['/', 'Overview dashboard', 'Role-adaptive KPIs, 7d/14d/30d activity chart, Bencho donuts, HW/SW bar, Up next'],
							['/queue', 'Review queue', 'Express Queue (top 10) + paginated day-grouped cards, filters, sort modes, priority rules'],
							['/review', 'Redirect helper', 'Immediately sends HTTP 307 redirect to /queue when no ship ID is provided'],
							['/review/[ship]', 'Review workspace', 'Full-bleed workspace with sidebar tabs, evidence tabs, Time tab, decisions, and lock heartbeat'],
							['/completed', 'Completed reviews', 'Date-grouped history across Returned, Approved (2nd pass done), Rejected, and Pending 2nd pass'],
							['/queue?bucket=second_pass', 'Second-pass queue', 'Role-gated tab inside Queue for ships held for second-pass review (/second-pass redirects here)'],
							['/config/checklist', "Reviewer's checklist", 'Role-gated checklist editor inside Program Config (/config/rubric redirects here)'],
							['/settings/[section]', 'User settings', 'Microsoft Settings-style two-pane layout with theme, defaults, shortcuts, and JSON export/import'],
							['/config/[section]', 'Program config', 'Role-gated YSWS configuration, modules, environment variables, tabs, and checklist'],
							['/docs/[section]/[sub]', 'Documentation', 'Section-by-section reference built directly from the codebase']
						]
					}
				]
			}
		]
	},
	{
		id: 'getting-started',
		label: 'Getting started',
		icon: 'rocket',
		keywords: ['install', 'quickstart', 'pnpm', 'mock', 'postgres', 'env', 'database', 'adapter', 'connector'],
		subsections: [
			{
				id: 'quickstart',
				title: 'Local quickstart',
				eyebrow: 'Getting started',
				summary: 'Install dependencies and launch in mock mode or against PostgreSQL',
				sourcePath: 'package.json',
				badges: ['Port 5175'],
				blocks: [
					{
						type: 'flow',
						steps: [
							{ step: '01', title: 'Install packages', desc: 'Use pnpm 11.5.0 at the repo root to install all workspace dependencies' },
							{ step: '02', title: 'Copy env template', desc: 'Create apps/standalone/.env from .env.example' },
							{ step: '03', title: 'Start dev server', desc: 'Run with URTK_USE_MOCK=1 offline or point HOST_DATABASE_URL at Postgres' },
							{ step: '04', title: 'Verify health', desc: 'Open http://localhost:5175 or query GET /api/health' }
						]
					},
					{
						type: 'code',
						lang: 'sh',
						filename: 'Terminal',
						code: `pnpm install
cp apps/standalone/.env.example apps/standalone/.env

# Offline mock mode (no database required)
URTK_USE_MOCK=1 pnpm dev

# Typecheck and build
pnpm check
pnpm build`
					},
					{
						type: 'callout',
						tone: 'info',
						title: 'When mock mode activates',
						text: 'URTK enters mock mode only when HOST_DATABASE_URL is unset and URTK_USE_MOCK=1; completed.ts additionally falls back to mock items if URTK_USE_MOCK=1 and the live query errors'
					},
					{
						type: 'p',
						text: 'The Vite dev server runs on http://localhost:5175 and preview serves on port 4175. To verify live connectivity, inspect GET /api/health which probes both the Rust engine (if running) and PostgreSQL'
					}
				]
			},
			{
				id: 'environment',
				title: 'Environment variables',
				eyebrow: 'Getting started',
				summary: 'All environment variables read by the host app, trackers, and workers',
				sourcePath: 'apps/standalone/.env.example',
				blocks: [
					{
						type: 'h3',
						text: 'Declared in apps/standalone/.env.example'
					},
					{
						type: 'table',
						columns: ['Variable', 'Default / example', 'Purpose'],
						rows: [
							['HOST_DATABASE_URL', 'postgresql://localhost:5432/host', 'Primary PostgreSQL URL (code also falls back to DATABASE_URL)'],
							['HOST_REVIEWER_USER_ID', 'empty', 'Optional local dev fallback numeric reviewer ID'],
							['HOST_REVIEWER_SLACK_ID', 'empty', 'Optional local dev fallback Slack ID (loads team_members roles)'],
							['URTK_PRIORITY_ROLE_OVERRIDE', '0', 'Set to 1 to bypass team_members role checks for queue priority rules'],
							['URTK_USE_MOCK', '0', 'Set to 1 for offline sample ships when no DB is configured'],
							['PAST_PROJECTS_API_URL', 'empty', 'Documented in .env.example and README (see discrepancy note below)']
						]
					},
					{
						type: 'h3',
						text: 'Additional variables read directly in code'
					},
					{
						type: 'table',
						columns: ['Variable', 'Default', 'Where used'],
						rows: [
							['URTK_AUDIT_API_KEY', 'unset (disabled)', 'api/audit/projects/[ship]/+server.ts — enables the 503-gated audit route'],
							['URTK_ENGINE_URL', 'http://127.0.0.1:8787', 'lib/server/engine.ts — target for /api/engine/[...path]'],
							['URTK_PRIORITY_STATE_PATH', '.urtk-queue-priority.json', 'lib/server/queue-priority.ts — local JSON persistence for active rule'],
							['PAST_PROJECTS_PROVIDER', 'past-projects', 'lib/server/past-projects/index.ts — comma-separated provider IDs'],
							['PAST_PROJECTS_BASE_URL', 'hardcoded in past-projects.ts', 'lib/server/past-projects/index.ts — runtime var for past-projects base URL'],
							['CODETRACKER_URL', 'https://code-tracker.hackclub.com', 'lib/trackers/code-tracker.ts'],
							['CODETRACKER_API_KEY', 'unset', 'lib/trackers/code-tracker.ts — optional bearer token'],
							['TRACKER_API_KEY', 'unset', 'lib/trackers/external-tracker.ts — required for live external-tracker Read + Inspect calls'],
							['CHROME_PATH', 'auto-detect OS path', 'api/bom-preview/+server.ts — system Chrome/Chromium binary'],
							['PORT / WORKER_TOKEN / JOB_TIMEOUT_MS', '8080 / unset / 90000', 'workers/eda-drc/worker-base.mjs']
						]
					},
					{
						type: 'callout',
						tone: 'warn',
						title: 'PAST_PROJECTS_API_URL vs PAST_PROJECTS_BASE_URL',
						text: '.env.example and README list PAST_PROJECTS_API_URL, while apps/standalone/src/lib/server/past-projects/index.ts currently reads PAST_PROJECTS_BASE_URL'
					}
				]
			},
			{
				id: 'database',
				title: 'Database & connector architecture',
				eyebrow: 'Getting started',
				summary: 'How ReviewAdapter, PostgreSQL pools, and local providers fit together',
				sourcePath: 'apps/standalone/src/lib/server/store.ts',
				blocks: [
					{
						type: 'p',
						text: 'All workspace UI talks to ReviewAdapter (packages/types/src/index.ts). On the client, createHttpAdapter() hits /api/*. On the server, ReviewStore routes calls to host.ts when Postgres is configured, or to an in-memory seed from createMockAdapter() when URTK_USE_MOCK=1'
					},
					{
						type: 'code',
						lang: 'ts',
						filename: 'packages/types/src/index.ts (contract summary)',
						code: `interface ReviewAdapter {
  listQueue(): Promise<QueueItem[]>;
  loadShip(shipId: string): Promise<ShipSnapshot>;
  loadPastProjects(makerId: string): Promise<PastProject[]>;
  loadRubric(ctx): Promise<RubricItem[]>;
  loadPreChecks(shipId: string): Promise<PreCheckResult[]>;
  loadFlags(shipId: string): Promise<Flag[]>;
  saveCheck(shipId, rubricId, passed, note?): Promise<void>;
  addFlag(shipId, flag): Promise<Flag>;
  submitDecision(shipId, decision): Promise<void>;
  claimShip?(shipId): Promise<ClaimResult>;
  releaseClaim?(shipId): Promise<void>;
  loadSlackEmojis?(names: string[]): Promise<Record<string, string>>;
}`
					},
					{
						type: 'h3',
						text: 'Read/write pool separation'
					},
					{
						type: 'list',
						items: [
							{ label: 'host.ts (max 10 connections)', text: 'Handles queue reads, ship loads, atomic review_claims upserts, flag updates, and transactional decisions (BEGIN -> UPDATE ships -> DELETE review_claims -> INSERT audit_events -> COMMIT). External ship IDs are prefixed ue-<id>' },
							{ label: 'completed.ts (max 5 connections)', text: 'Dedicated strictly read-only pool serving /completed' },
							{ label: 'ReviewStore checks map', text: 'saveCheck() currently stores rubric ticks in an in-memory Map even when PostgreSQL is connected' },
							{ label: 'queue-priority.ts', text: 'Persists global priority rules to .urtk-queue-priority.json (gitignored) and ignores write failures on read-only filesystems' }
						]
					},
					{
						type: 'h3',
						text: 'Host schema template & local past-projects adapter'
					},
					{
						type: 'p',
						text: 'docs/database-template.md keeps ships at one row per submission with project_version and nullable review_stage (first_pass | second_pass), adds projects.version, and logs append-only history in a 14-column ship_review_events table. Keep flags strictly for project issues, never review stage'
					},
					{
						type: 'p',
						text: 'For custom past-project sources, copy ships.adapter.example.ts to ships.local.ts (gitignored via *.local.ts) and register it inside past-projects/index.ts getProviders(), which currently instantiates only past-projects'
					}
				]
			}
		]
	},
	{
		id: 'review-workflow',
		label: 'Review workflow',
		icon: 'layers',
		keywords: ['overview', 'dashboard', 'workspace', 'review', 'completed', 'search', 'settings', 'bencho'],
		subsections: [
			{
				id: 'overview-dashboard',
				title: 'Overview dashboard (/)',
				eyebrow: 'Review workflow',
				summary: 'Role-adaptive KPIs, activity curves, Bencho donuts, and Up next list',
				sourcePath: 'apps/standalone/src/routes/+page.svelte',
				blocks: [
					{
						type: 'p',
						text: 'The root route renders a role-aware operations dashboard. Connection state appears in the topbar as Demo, No DB, Offline, or Live, paired with centered GlobalSearch and a theme toggle'
					},
					{
						type: 'table',
						columns: ['Role view', 'Inference rule', 'Role-primary KPI', 'Role-secondary KPI'],
						rows: [
							['lead', 'canManageQueuePriority(roles) is true', 'Active locks (claimed vs waiting)', 'Reviewed (30d) when DB count available, else Flagged ships'],
							['second_pass', 'Any role contains second or 2nd', 'Second-pass ready (reviewStage === first_pass)', 'Flagged ships + high severity count'],
							['reviewer', 'Default fallback', 'Express returns (top 10 shown + overflow)', 'Flagged ships + high severity count']
						]
					},
					{
						type: 'list',
						items: [
							{ label: 'Review activity (7d / 14d / 30d)', text: 'Smooth Catmull-Rom cubic Bezier SVG area chart for Submissions (#6366f1), Approvals (#22c55e), and Returns (#f59e0b). Morphs smoothly across range switches (420ms ease-out cubic) with continuous pointer-tracking crosshair' },
							{ label: 'Tier breakdown', text: 'Bencho BudgetDonut (compact flat/3D toggle) displaying T1 (#22c55e), T2 (#6366f1), T3 (#f59e0b), and T4 (#f43f5e)' },
							{ label: 'Hardware & software', text: 'Bencho ContextMeter bar comparing Hardware (#f59e0b) vs Software (#3b82f6) share of the active queue' },
							{ label: 'Wait age', text: 'Bencho BudgetDonut with median wait in the center across Under 7d, 7–30d, and Over 30d' },
							{ label: 'Up next & Shortcuts', text: 'Top 5 items from the smart-sorted queue linking directly to /review/[id], plus quick navigation links' }
						]
					},
					{
						type: 'callout',
						tone: 'info',
						title: 'Role preview in demo mode',
						text: 'When URTK_USE_MOCK=1, a PillSwitcher in the hero lets you preview Reviewer, Second pass, and Lead layouts without switching accounts'
					}
				]
			},
			{
				id: 'review-workspace',
				title: 'Review workspace (/review/[ship])',
				eyebrow: 'Review workflow',
				summary: 'Docked evidence tabs, collapsible folder-rail sidebar, and decision controls',
				sourcePath: 'packages/workspace/src/ReviewWorkspace.svelte',
				blocks: [
					{
						type: 'p',
						text: 'Visiting /review without a ship ID returns an immediate HTTP 307 redirect to /queue. Loading /review/[ship] mounts the full-bleed ReviewWorkspace from @urtk/workspace with the standalone Time tab injected at order 55'
					},
					{
						type: 'h3',
						text: 'Right-edge sidebar tabs (372px wide, collapses to 8px rail)'
					},
					{
						type: 'table',
						columns: ['Tab', 'Shortcut', 'Group', 'Purpose'],
						rows: [
							['Decision', 'D', 'top', 'Time Allocation bar, maker/justification/tech notes, deflation, Approve/Return/Reject'],
							['Pinboard', 'P', 'top', 'Scratchpad notes — drag left past sidebar edge to detach as a floating window'],
							['Checks & Flags', 'F', 'top', 'Automated pre-checks and project issue flags'],
							['Checklist', 'C', 'bottom', "Interactive reviewer's checklist items"],
							['Past Reviews', 'H', 'bottom', 'Prior review history for the current ship/project']
						]
					},
					{
						type: 'h3',
						text: 'Bottom evidence tabs'
					},
					{
						type: 'list',
						items: [
							{ label: 'Overview (10)', text: 'Project summary, journal entries, README, and media' },
							{ label: 'Hardware (20, hardwareOnly)', text: 'Schematic/PCB preview slot and hardware checks' },
							{ label: 'BOM (30, hardwareOnly)', text: 'Parsed bill of materials with count badge, link reachability check, and live storefront preview' },
							{ label: 'Diff (40)', text: 'Code/file diff since previous ship with file count badge' },
							{ label: 'Code (50)', text: 'Repository tree and Shiki-highlighted code viewer' },
							{ label: 'Time (55, standalone)', text: 'Pluggable TimeTrackerTab rendering external-tracker and/or code-tracker data with pass-based redaction' },
							{ label: 'Past Projects (60)', text: 'Maker prior ships from configured past-project providers' }
						]
					},
					{
						type: 'h3',
						text: 'Decision actions'
					},
					{
						type: 'list',
						items: [
							{ label: 'Approve', text: 'Opens confirmation modal; automatically becomes approved_with_hours_cut when hoursDeflated > 0' },
							{ label: 'Return', text: 'Opens confirmation modal with Change size selector: Low, Medium (default), or High' },
							{ label: 'Slide to reject', text: 'Drag-right track (arms past 50%, label becomes Release to reject) opening the final confirmation modal' },
							{ label: 'Deflate hours', text: 'Inline input accepts formats like 1h 30m or 1.5 and unlocks the required deflation justification box' }
						]
					}
				]
			},
			{
				id: 'completed-reviews',
				title: 'Completed reviews (/completed)',
				eyebrow: 'Review workflow',
				summary: 'Read-only date-grouped history covering all four terminal and handoff states',
				sourcePath: 'apps/standalone/src/lib/server/completed.ts',
				blocks: [
					{
						type: 'p',
						text: 'Completed Reviews pulls from a dedicated read-only PostgreSQL pool (LIMIT 500) and always orders date groups newest first, with an intra-day toggle between Latest finished and Earliest finished'
					},
					{
						type: 'table',
						columns: ['Status key', 'Badge label', 'Live SQL classification'],
						rows: [
							['returned', 'Returned for changes', "s.status = 'sent_back' (reads latest returnSeverity from audit_events)"],
							['approved', 'Approved · 2nd pass complete', "s.status IN ('approved', 'approved_with_hours_cut') AND s.second_pass_reviewed_at IS NOT NULL"],
							['rejected', 'Rejected', "s.status = 'rejected'"],
							['pending_second_pass', 'Pending 2nd pass', "s.status = 'pending' AND s.reviewed_at IS NOT NULL AND s.second_pass_reviewed_at IS NULL"]
						]
					},
					{
						type: 'p',
						text: 'Each KPI chip (Returned, Approved, Rejected, Pending 2nd) doubles as a status filter toggle. Rows show intra-day index, thumbnail, HW/SW and tier pills, maker and reviewer avatars, logged or approved hours, note preview, status pill, and finish timestamp. Supports pagination at 15, 25 (default), or 50 per page'
					}
				]
			},
			{
				id: 'search-and-settings',
				title: 'Global search & settings',
				eyebrow: 'Review workflow',
				summary: 'Morphing topbar search tray (⌘K) and two-pane personal settings (/settings)',
				sourcePath: 'apps/standalone/src/lib/components/GlobalSearch.svelte',
				blocks: [
					{
						type: 'h3',
						text: 'GlobalSearch modes & behavior'
					},
					{
						type: 'list',
						items: [
							{ label: 'Centered mode (/)', text: 'Rests as a full search pill in the topbar center slot and physically morphs into a 560px tray on focus' },
							{ label: 'Compact mode (subpages)', text: 'Rests as a circular icon beside the theme toggle on /queue, /completed, /settings, and /docs, morphing out to the same 560px tray' },
							{ label: 'Grouped results', text: 'Projects by maker (up to 6 makers, 5 projects each), Queue & reviews (up to 8), and Pages & actions' },
							{ label: 'Debounced requests', text: '160ms input debounce with AbortController canceling stale fetches' }
						]
					},
					{
						type: 'h3',
						text: 'Settings (/settings)'
					},
					{
						type: 'p',
						text: 'A non-collapsible two-pane layout with a flush left sidebar containing the Account button, live setting filter, 6 sections (Account, Appearance, Review workspace, Queue & overview, Keyboard shortcuts, Data & help), and an elevated-only Program Config link'
					},
					{
						type: 'list',
						items: [
							{ label: 'Elevated role gating', text: 'POC / Second-pass options (skipSecondPassQueue, showElevatedQueueBadges) appear only for second_pass, 2nd_pass, poc, organizer, organiser, lead, and admin roles' },
							{ label: 'Theme mode with Auto', text: 'Supports Light, Dark, and Auto (tracks prefers-color-scheme), synced to data-theme, data-theme-pref, and localStorage' },
							{ label: 'Interactive shortcuts', text: 'Click to rebind any of the 19 shortcuts with live conflict detection and single/all reset' },
							{ label: 'Export & import', text: 'Downloads/restores plain UserPreferences JSON as urtk-settings.json' }
						]
					}
				]
			}
		]
	},
	{
		id: 'queue-and-locks',
		label: 'Queue & locks',
		icon: 'list',
		keywords: ['queue', 'express', 'severity', 'locality', 'priority', 'lock', 'heartbeat', 'timeout', 'resubmission'],
		subsections: [
			{
				id: 'queue-rules',
				title: 'Queue hierarchy & sorting',
				eyebrow: 'Queue & locks',
				summary: 'Day-by-day oldest-first fairness with predictable inside-day tiers',
				sourcePath: 'apps/standalone/src/lib/queue-scoring.ts',
				blocks: [
					{
						type: 'p',
						text: 'Rather than using opaque point scores where a fresh resubmission can permanently starve an older submission, /queue groups ships by the reviewer local submission day (YYYY-MM-DD) and sorts oldest day first'
					},
					{
						type: 'flow',
						steps: [
							{ step: '01', title: 'Express Queue (smart mode)', desc: 'Up to 10 personal same-reviewer resubmissions from the last 7 days sit pinned above day cards' },
							{ step: '02', title: 'Global Pin (optional)', desc: 'Active lead priority rules with boostMode = pin float directly beneath Express Queue' },
							{ step: '03', title: 'Oldest local day first', desc: 'Date buckets sort ascending using the reviewer browser timezone offset' },
							{ step: '04', title: 'Inside the same day', desc: 'Tier 0: Same-day priority match · Tier 1: Resubmissions (low -> medium -> high) · Tier 2: Fresh / v2+ ships' }
						]
					},
					{
						type: 'h3',
						text: 'Sort modes (?sort=)'
					},
					{
						type: 'table',
						columns: ['Mode', 'Label', 'Behavior'],
						rows: [
							['smart', 'Priority order', 'Default — Express Queue top-10 + pin + day-by-day hierarchy'],
							['oldest', 'Oldest first', 'Pure chronological ascending order (disables Express split)'],
							['returns', 'Resubmissions (low -> high)', 'All resubmissions first, ordered by severity then oldest createdAt'],
							['newest', 'Newest first', 'Pure chronological descending order']
						]
					},
					{
						type: 'p',
						text: 'Pagination (?page=, ?limit= with 15, 25 default, or 50) applies only to the day-grouped cards so the Express Queue card stays visible above pagination. Day card headers render a claimed/total progress ring'
					}
				]
			},
			{
				id: 'express-queue',
				title: 'Express queue & change sizes',
				eyebrow: 'Queue & locks',
				summary: 'Reviewer locality, the 7-day window, top-10 cap, and return severities',
				sourcePath: 'apps/standalone/src/lib/queue-scoring.ts',
				badges: ['7d window', 'Cap 10'],
				blocks: [
					{
						type: 'p',
						text: 'A resubmission enters your personal Express Queue only when all three conditions hold at the same time'
					},
					{
						type: 'list',
						items: [
							{ label: 'Resubmission type', text: 'item.shipType === "resubmission" (approved v2+ updates stay in the normal queue)' },
							{ label: '7-day return window', text: 'EXPRESS_WINDOW_MS = 7 * 86_400_000 ms between returnedAt and resubmittedAt' },
							{ label: 'Same-reviewer locality', text: 'Matches viewer slackId or userId to previousReviewerId, or case-insensitive trimmed name to previousReviewerName' }
						]
					},
					{
						type: 'h3',
						text: 'Top-10 cap & auto-refill'
					},
					{
						type: 'p',
						text: 'Eligible Express items sort by change size (low -> medium -> high) then oldest createdAt. The first 10 (EXPRESS_QUEUE_CAP) appear in the Express Queue card. Overflow items are flagged isExpressOverflow = true and stay in normal date order until an active slot clears, automatically refilling the top 10'
					},
					{
						type: 'h3',
						text: 'Return change sizes (RETURN_SEVERITY_META)'
					},
					{
						type: 'table',
						columns: ['Value', 'Rank', 'Meaning', 'Badge tone'],
						rows: [
							['low', '0', 'Quick fix — missing image, link, or typo', 'ok (green)'],
							['medium', '1', 'Small BOM, README, or detail fixes (also default for unrated)', 'warn (amber)'],
							['high', '2', 'Major rework or missing core work', 'danger (red)']
						]
					}
				]
			},
			{
				id: 'priority-and-locks',
				title: 'Lead priority rules & review locks',
				eyebrow: 'Queue & locks',
				summary: 'Role-gated boost rules plus 60-second heartbeats and 30-minute idle expiry',
				sourcePath: 'apps/standalone/src/lib/server/host.ts',
				badges: ['30m lock TTL', '60s heartbeat'],
				blocks: [
					{
						type: 'h3',
						text: 'Global priority rules (/api/queue/priority)'
					},
					{
						type: 'p',
						text: 'Creating or deleting a priority rule requires one of PRIVILEGED_ROLES: admin, team, fraud, lead, organiser, organizer, poc, or second_pass (or local override URTK_PRIORITY_ROLE_OVERRIDE=1)'
					},
					{
						type: 'list',
						items: [
							{ label: 'Match filters', text: 'kind (all/hardware/software), minTier (1..4), resubmissionsOnly, highFlagsOnly, and query (max 80 chars)' },
							{ label: 'Boost modes', text: 'day (Same day — boosts to Tier 0 inside its date card) or pin (Pin to top — floats above all date cards)' },
							{ label: 'Auto-expiry', text: 'Optional expiresAt (24h, 3d, 7d, or none); expired rules clear automatically on read' }
						]
					},
					{
						type: 'h3',
						text: 'Review lock lifecycle'
					},
					{
						type: 'flow',
						steps: [
							{ step: '01', title: 'Atomic claim', desc: 'POST /api/ships/[id]/claim upserts review_claims if unclaimed or stale (> 30m); returns 409 if active elsewhere' },
							{ step: '02', title: 'Activity tracking', desc: 'Workspace listens passively to pointerdown, keydown, scroll, wheel, and touchstart' },
							{ step: '03', title: '60s heartbeat', desc: 'Timer checks every 30s and refreshes last_seen_at every 60s while active' },
							{ step: '04', title: '30m idle release', desc: 'After LOCK_IDLE_MS (30 min) without activity or if taken, the lock releases and displays the recovery modal' }
						]
					},
					{
						type: 'callout',
						tone: 'ok',
						title: 'Visible claim ownership',
						text: 'Active locks remain visible in /queue as a reviewer pill with avatar and name (never hidden), and expire cleanly after 30 minutes of inactivity or tab unload'
					}
				]
			}
		]
	},
	{
		id: 'modularity',
		label: 'Modularity & config',
		icon: 'sliders',
		keywords: ['ysws', 'config', 'tabs', 'cards', 'preferences', 'shortcuts', 'theme', 'tokens', 'primitives'],
		subsections: [
			{
				id: 'ysws-config',
				title: 'YSWS config schema',
				eyebrow: 'Modularity & config',
				summary: 'Add, hide, relabel, reorder, or replace tabs, cards, search groups, and trackers',
				sourcePath: 'apps/standalone/src/lib/ysws-config.ts',
				blocks: [
					{
						type: 'p',
						text: 'Every configurable collection in YswsConfigOverride uses the same YswsCollectionOverride<T> shape supporting replace, hide, order, labels, and add'
					},
					{
						type: 'code',
						lang: 'ts',
						filename: 'Minimal YswsConfigOverride example',
						code: `import { resolveYswsConfig, type YswsConfigOverride } from '$lib/ysws-config';

export const myYswsConfig = resolveYswsConfig({
  id: 'my-ysws',
  name: 'My Hardware YSWS',
  review: {
    bottomTabs: {
      hide: ['history'],
      labels: { bom: 'Parts List' },
      order: ['overview', 'hardware', 'bom', 'diff', 'code', 'time', 'benchmarks'],
      add: [{ id: 'benchmarks', label: 'Benchmarks', icon: 'gauge', isCustom: true }]
    },
    sidebarTabs: {
      hide: ['reviews'],
      labels: { checklist: 'QA Rubric' }
    }
  },
  overview: {
    cards: { hide: ['shortcuts'] }
  },
  search: {
    placeholder: 'Search hardware ships…',
    pages: { hide: ['page-ingest'] }
  },
  timeTrackers: {
    hide: ['wakatime'],
    add: [{ id: 'external-tracker', label: 'external-tracker', color: '#2563eb', visible: true }]
  }
} satisfies YswsConfigOverride);`
					},
					{
						type: 'h3',
						text: 'Wired vs exported-ready status'
					},
					{
						type: 'table',
						columns: ['Surface', 'Status', 'Notes'],
						rows: [
							['Overview KPIs & cards', 'Wired', 'Consumed by routes/+page.svelte via getOrderedOverviewKpis & getOrderedOverviewCards'],
							['Review bottom & sidebar tabs', 'Wired', 'Consumed by routes/review/[ship]/+page.svelte (injects TimeTrackerTab at order 55)'],
							['Global search', 'Wired (UI + default API)', 'GlobalSearch reads config prop; /api/search calls resolveYswsConfig() with defaults'],
							['Time trackers registry', 'Wired', 'registry.ts loads enabled adapters (code-tracker & external-tracker currently implemented)'],
							['Queue KPIs, tabs & sections', 'Exported-ready', 'Helpers exported from ysws-config.ts; /queue/+page.svelte not yet wired to consume them']
						]
					},
					{
						type: 'callout',
						tone: 'info',
						title: 'Collection merge order',
						text: 'replace overrides the whole list; otherwise hide flips visible = false, labels renames by ID, add appends or shallow-merges matching IDs, and order assigns multiples of 10 with unlisted items placed after'
					}
				]
			},
			{
				id: 'preferences',
				title: 'Preferences & keyboard shortcuts',
				eyebrow: 'Modularity & config',
				summary: 'UserPreferences schema, localStorage keys, and all 19 default keybindings',
				sourcePath: 'apps/standalone/src/lib/preferences.ts',
				blocks: [
					{
						type: 'p',
						text: 'Personal settings persist client-side under PREFS_STORAGE_KEY (urtk-preferences) and THEME_STORAGE_KEY (urtk-theme). applyThemePreference() writes both data-theme (resolved light|dark) and data-theme-pref (light|dark|auto) onto document.documentElement'
					},
					{
						type: 'h3',
						text: 'UserPreferences defaults'
					},
					{
						type: 'table',
						columns: ['Field', 'Type', 'Default'],
						rows: [
							['theme', "'light' | 'dark' | 'auto'", "'auto'"],
							['reducedMotion', 'boolean', 'false'],
							['density', "'comfortable' | 'compact'", "'comfortable'"],
							['defaultDonutStyle', "'Flat' | '3D'", "'Flat'"],
							['defaultReviewTab', 'string', "'overview'"],
							['defaultSidebarTab', 'string', "'decision'"],
							['pinboardEnter', "'save' | 'newline'", "'save'"],
							['compactTimeBar', 'boolean', 'true'],
							['skipSecondPassQueue', 'boolean (elevated)', 'false'],
							['showElevatedQueueBadges', 'boolean (elevated)', 'true'],
							['queuePageSize', '15 | 25 | 50', '25'],
							['queueDefaultSort', "'smart' | 'oldest' | 'returns' | 'newest'", "'smart'"],
							['completedDayOrder', "'newest' | 'oldest'", "'newest'"],
							['overviewDefaultRange', "'7' | '14' | '30'", "'30'"]
						]
					},
					{
						type: 'h3',
						text: 'DEFAULT_SHORTCUTS (19 bindings)'
					},
					{
						type: 'table',
						columns: ['ID', 'Group', 'Action', 'Default'],
						rows: [
							['global_search', 'Global', 'Open global search', 'Mod+K'],
							['global_escape', 'Global', 'Close modal / search / drawer', 'Escape'],
							['global_theme', 'Global', 'Cycle theme mode', 'Mod+Shift+L'],
							['nav_next_ship', 'Navigation', 'Next ship in queue', 'J'],
							['nav_prev_ship', 'Navigation', 'Previous ship in queue', 'K'],
							['nav_queue', 'Navigation', 'Go to Review Queue', 'G Q'],
							['nav_completed', 'Navigation', 'Go to Completed Reviews', 'G C'],
							['tab_overview', 'Review Tabs', 'Overview tab', '1'],
							['tab_diff', 'Review Tabs', 'Diff tab', '2'],
							['tab_code', 'Review Tabs', 'Code tab', '3'],
							['tab_time', 'Review Tabs', 'Time Tracker tab', '4'],
							['tab_history', 'Review Tabs', 'Past Projects tab', '5'],
							['side_decision', 'Sidebar Tabs', 'Toggle Decision panel', 'D'],
							['side_pinboard', 'Sidebar Tabs', 'Toggle Pinboard panel', 'P'],
							['side_checks', 'Sidebar Tabs', 'Toggle Checks & Flags panel', 'F'],
							['side_checklist', 'Sidebar Tabs', 'Toggle Checklist panel', 'C'],
							['side_reviews', 'Sidebar Tabs', 'Toggle Past Reviews panel', 'H'],
							['decision_approve', 'Decisions', 'Focus Approve action', 'Mod+Alt+Enter'],
							['decision_return', 'Decisions', 'Open Return modal', 'Mod+Alt+Backspace'],
							['decision_reject', 'Decisions', 'Open Reject modal', 'Mod+Alt+R'],
							['decision_return_first_pass', 'Decisions', 'Return 2nd-pass ship to 1st pass', 'Mod+Alt+Shift+Backspace']
						]
					},
					{
						type: 'p',
						text: 'Note: /settings records and checks conflicts across all 19 bindings via findShortcutConflicts(); global keyboard dispatchers will be wired across all routes in a dedicated follow-up pass'
					}
				]
			},
			{
				id: 'ui-primitives',
				title: 'UI primitives & design tokens',
				eyebrow: 'Modularity & config',
				summary: 'Reusable draggable controls, motion helpers, and light/dark CSS tokens',
				sourcePath: 'packages/workspace/src/theme.css',
				blocks: [
					{
						type: 'h3',
						text: 'Reusable interactive components'
					},
					{
						type: 'list',
						items: [
							{ label: 'DragSegment.svelte', text: 'Full-pill (999px) click-and-drag radiogroup switcher using pointer capture and CSS-eased thumb glide' },
							{ label: 'DragToggle.svelte', text: 'Full-pill (999px) draggable toggle switch with circular knob (50%), 3px drag threshold, and Enter/Space keyboard support' },
							{ label: 'PillSwitcher.svelte', text: 'Spring-physics tablist slider (stiffness 300, damping 22) with velocity-coupled squash & stretch' },
							{ label: 'RollNumber.svelte', text: 'Odometer-style staggered tabular digit transition honoring prefers-reduced-motion' }
						]
					},
					{
						type: 'h3',
						text: 'Theme tokens (packages/workspace/src/theme.css)'
					},
					{
						type: 'table',
						columns: ['Token', 'Light', 'Dark', 'Role'],
						rows: [
							['--color-bg', '#f6f6f7', '#000000', 'Outer page ground'],
							['--color-tray', '#f1f2f4', '#121216', 'Topbar, frame gutter, and recessed tray surface'],
							['--color-surface', '#ffffff', '#0b0b0e', 'Primary cards and elevated panels'],
							['--color-surface-2', '#f4f5f6', '#19191f', 'Muted wells, inputs, and inactive pills'],
							['--color-frame-border', '#dfdfdf', 'rgba(255,255,255,0.13)', 'Rounded workspace frame hairline'],
							['--r-tray / --r-card / --r-pill', '18px / 13px / 999px', 'same', 'Core rounding scale']
						]
					},
					{
						type: 'p',
						text: 'Motion primitives live in packages/workspace/src/transitions.css (.t-press, .t-panel, .t-modal, .t-pop, .t-check-path, .t-shake, .t-toast, .t-ring-arc). Under @media (prefers-reduced-motion: reduce), animation and transition durations collapse to 0.01ms'
					}
				]
			}
		]
	},
	{
		id: 'time-trackers',
		label: 'Time trackers',
		icon: 'clock',
		keywords: ['external-tracker', 'code-tracker', 'redaction', 'trust', 'heatmap', 'commits', 'colors', 'ai'],
		subsections: [
			{
				id: 'external-tracker-code-tracker',
				title: 'external-tracker & code-tracker adapters',
				eyebrow: 'Time trackers',
				summary: 'Pluggable server-side adapters, endpoints, and capability flags',
				sourcePath: 'apps/standalone/src/lib/trackers/',
				blocks: [
					{
						type: 'p',
						text: 'BUILTIN_ADAPTERS in lib/trackers/registry.ts currently implements external-tracker and code-tracker. journal, lapses, and wakatime are declared in DEFAULT_YSWS_CONFIG.timeTrackers as color/capability definitions awaiting adapters'
					},
					{
						type: 'table',
						columns: ['Adapter', 'Env vars', 'API endpoints queried', 'Default visibility'],
						rows: [
							[
								'external-tracker',
								'TRACKER_API_KEY (required for live)',
								'Read API /api/v1/users/:id/stats, /heartbeats/spans + Inspect API /inspect/api/v1/projects/:projectId',
								'visible: false (enabled in mock preview)'
							],
							[
								'code-tracker',
								'CODETRACKER_URL, CODETRACKER_API_KEY (optional)',
								'/api/v1/users/:id/stats + /heartbeats/spans',
								'visible: true'
							]
						]
					},
					{
						type: 'p',
						text: 'Both adapters query stats and heartbeat spans in parallel using Promise.allSettled and fall back to deterministic seeded mock data when in mock mode. external-tracker Inspect links point to https://external-tracker.hackclub.com/inspect/projects/:id (or /inspect/queue)'
					}
				]
			},
			{
				id: 'pass-redaction',
				title: 'Pass redaction & trust labels',
				eyebrow: 'Time trackers',
				summary: 'Server-side bias protection separating first-pass and second-pass telemetry',
				sourcePath: 'apps/standalone/src/lib/trackers/types.ts',
				blocks: [
					{
						type: 'p',
						text: 'Every tracker response passes through redactReportForPass(report, pass) on the server before leaving /api/trackers/[ship]. First-pass reviewers never receive trust scores, AI/agent splits, focus breakdowns, or Inspect review notes'
					},
					{
						type: 'table',
						columns: ['Field group', 'first_pass', 'second_pass'],
						rows: [
							['totalSeconds, streakDays, dailyAverageSeconds, totalCommits', 'Exposed', 'Exposed'],
							['activityDays, languages, projects, framesUrl, framesCount', 'Exposed', 'Exposed'],
							['agentSeconds', 'Omitted', 'Exposed'],
							['focusBreakdown (editing, typing, reading, terminal)', 'Omitted', 'Exposed'],
							['categories (coding, aiCoding, runningTests, researching)', 'Omitted', 'Exposed'],
							['code-trackerCrossCheck ({ seconds, status })', 'Omitted', 'Exposed'],
							['trust (trustLevel, trustValue, inspectScore, reviewNote, reviewerName)', 'Omitted', 'Exposed'],
							['externalInspectUrl & note', 'Omitted', 'Exposed']
						]
					},
					{
						type: 'h3',
						text: 'Plain-English trust level mapping'
					},
					{
						type: 'table',
						columns: ['Raw trust_level', 'Displayed label', 'Hint', 'Color'],
						rows: [
							['green', 'Trusted', 'Good standing', '#22c55e'],
							['yellow', 'Needs closer look', 'Minor anomalies — check activity', '#f59e0b'],
							['red', 'Flagged', 'Marked by trust system', '#f43f5e'],
							['blue (default)', 'Unrated', 'Default — not verified or flagged', '#3b82f6']
						]
					},
					{
						type: 'p',
						text: 'When inspectScore (1–10) is present on second_pass, >= 8 renders Clean, >= 5 renders Check note, and < 5 renders Flagged. ?previewPass= is restricted to mock mode only'
					}
				]
			},
			{
				id: 'activity-heatmap',
				title: '252-day heatmap & sidebar colors',
				eyebrow: 'Time trackers',
				summary: '9-month activity grid with GitHub commit overlays and known color notes',
				sourcePath: 'apps/standalone/src/lib/components/TimeTrackerTab.svelte',
				blocks: [
					{
						type: 'p',
						text: 'Both adapters call buildActivityDaysFromSpans(..., 252) to build a 36-week (9-month) activity matrix, then overlay repository commits via mergeCommitsIntoActivityDays() without auto-flagging timing gaps'
					},
					{
						type: 'table',
						columns: ['Cell state', 'Meaning', 'Color'],
						rows: [
							['src-tracker', 'Tracker activity only', 'var(--tt-accent) (#3b82f6 blue)'],
							['src-commit', 'GitHub commit only', '#22c55e (green)'],
							['src-both', 'Both tracker and GitHub commit on same day', '#8b5cf6 (purple)'],
							['src-none / lvl-0', 'No activity recorded', 'var(--color-surface-2)']
						]
					},
					{
						type: 'h3',
						text: 'Sidebar Time Allocation bar colors (TimeBreakdownBar.svelte)'
					},
					{
						type: 'list',
						items: [
							{ label: 'Journal', text: '#f59e0b (amber)' },
							{ label: 'code-tracker', text: '#ec4899 (pink — stands out next to external-tracker in the sidebar)' },
							{ label: 'external-tracker', text: '#3b82f6 (blue)' },
							{ label: 'Lapses', text: '#10b981 (emerald)' },
							{ label: 'WakaTime', text: '#8b5cf6 (violet)' },
							{ label: 'Other', text: '#94a3b8 (slate)' }
						]
					},
					{
						type: 'callout',
						tone: 'warn',
						title: 'Code-verified caveats',
						text: 'Some comments still say 84-day / 12-week while the live code renders 252 days / 36 weeks. The categories.researching field is returned in API payloads but not yet rendered in TimeTrackerTab.svelte'
					}
				]
			}
		]
	},
	{
		id: 'apis-and-security',
		label: 'APIs & security',
		icon: 'shield',
		keywords: ['api', 'endpoints', 'audit', 'fraud', 'security', 'ssrf', 'auth', 'cookies', 'chromium', 'eda'],
		subsections: [
			{
				id: 'api-reference',
				title: 'HTTP API reference',
				eyebrow: 'APIs & security',
				summary: 'All 18 +server.ts endpoints under apps/standalone/src/routes/api/',
				sourcePath: 'apps/standalone/src/routes/api/',
				badges: ['18 routes'],
				blocks: [
					{
						type: 'table',
						columns: ['Route', 'Methods', 'Auth / gate', 'Purpose'],
						rows: [
							['/api/health', 'GET', 'Public', 'Probes Rust engine and PostgreSQL connectivity'],
							['/api/ships', 'GET, POST', 'Viewer cookie on GET', 'List queue (stage, sort, tz) or ingest ship'],
							['/api/ships/[id]', 'GET', 'None', 'Full ship snapshot payload'],
							['/api/ships/[id]/claim', 'POST, DELETE', 'Session required (live DB)', 'Atomic 30m claim upsert (409 if taken) or release'],
							['/api/ships/[id]/checks', 'POST', 'None', 'Save rubric check pass/fail and note'],
							['/api/ships/[id]/decision', 'POST', 'Optional reviewer actor', 'Submit approve, cut, return (+severity), or reject'],
							['/api/ships/[id]/flags', 'GET, POST, PATCH', 'None', 'Read, create, or resolve project issue flags'],
							['/api/ships/[id]/sandbox', 'GET', 'None', 'Build Docker/Podman sandbox scripts and Spaces info'],
							['/api/second-pass', 'GET', 'None', 'List ships held for second-pass review'],
							['/api/queue/priority', 'GET, POST, DELETE', 'Privileged roles on write', 'Read, set, or clear global queue priority rule'],
							['/api/checklist', 'GET, POST, DELETE', 'None', "Manage hardware/software reviewer's checklist items (/api/rubric alias supported)"],
							['/api/search', 'GET', 'None', 'Grouped search across makers, ships, and pages'],
							['/api/past-projects', 'GET', 'None', 'Search maker prior ships (5m private cache)'],
							['/api/trackers/[ship]', 'GET', 'resolveReviewer(cookies)', 'Pass-redacted external-tracker/code-tracker reports + commit merge'],
							['/api/audit/projects/[ship]', 'GET', 'URTK_AUDIT_API_KEY (503 off)', 'Full second-pass audit bundle for external tooling'],
							['/api/engine/[...path]', 'POST', 'Path allowlist', 'Proxy to Rust engine (repos/*, hardware/*, mcp)'],
							['/api/bom-check', 'GET', 'SSRF-guarded', 'HEAD/GET link reachability check (15m cache)'],
							['/api/bom-preview', 'GET', 'SSRF-guarded, max 3', 'Headless system Chrome JPEG screenshot (60m cache)']
						]
					}
				]
			},
			{
				id: 'fraud-tooling',
				title: 'External audit & fraud tooling',
				eyebrow: 'APIs & security',
				summary: 'Opt-in read-only endpoint keeping fraud heuristics completely outside core',
				sourcePath: 'docs/fraud-tooling-integration.md',
				badges: ['HTTP 503 by default'],
				blocks: [
					{
						type: 'p',
						text: 'URTK does not include fraud detection rules, scoring thresholds, or third-party anti-cheat UI modules. Programs that run separate fraud-squad tooling connect manually using a revocable bearer token'
					},
					{
						type: 'code',
						lang: 'sh',
						filename: 'Enable and query the audit endpoint',
						code: `# apps/standalone/.env
URTK_AUDIT_API_KEY=your-long-random-secret

# Example request
curl -H "Authorization: Bearer $URTK_AUDIT_API_KEY" \\
  https://your-urtk-host/api/audit/projects/ue-123`
					},
					{
						type: 'list',
						items: [
							{ label: 'Disabled by default (503)', text: 'Returns HTTP 503 Service Unavailable whenever URTK_AUDIT_API_KEY is unset' },
							{ label: 'Constant-time check (401)', text: 'Verifies Bearer tokens with crypto.timingSafeEqual after length check' },
							{ label: 'Full second-pass payload', text: 'Returns ship metadata, maker IDs (id, name, slackId, trackerUserId), hours, commitsCount, and second_pass tracker reports' },
							{ label: 'Network isolation', text: 'Place /api/audit/* behind VPN, IP allowlist, or mTLS at your reverse proxy' }
						]
					}
				]
			},
			{
				id: 'security-boundaries',
				title: 'Auth & security boundaries',
				eyebrow: 'APIs & security',
				summary: 'Shared HCA session cookies, role checks, SSRF guards, and worker isolation',
				sourcePath: 'apps/standalone/src/lib/server/auth.ts',
				blocks: [
					{
						type: 'h3',
						text: 'Shared HCA session auth'
					},
					{
						type: 'p',
						text: 'resolveReviewer(cookies) reads the session cookie, enforces a 43-char base64url token shape, hashes it with SHA-256, and looks up unexpired non-banned users joined with team_members roles in PostgreSQL. Local dev falls back to HOST_REVIEWER_SLACK_ID / USER_ID env vars'
					},
					{
						type: 'callout',
						tone: 'warn',
						title: 'Role spelling note',
						text: 'queue-priority.ts accepts both organiser and organizer, while api/trackers/[ship]/+server.ts currently checks organizer only — normalize roles consistently when configuring team_members'
					},
					{
						type: 'h3',
						text: 'Runtime & data boundaries'
					},
					{
						type: 'list',
						items: [
							{ label: 'PII exclusions', text: 'MakerProfile excludes email, birthday, and shipping address fields so reviewers never receive them' },
							{ label: 'Server-only secrets', text: 'Database URL, URTK_AUDIT_API_KEY, TRACKER_API_KEY, CODETRACKER_API_KEY, and WORKER_TOKEN never ship to the browser' },
							{ label: 'SSRF guards', text: '/api/bom-check and /api/bom-preview reject non-HTTP(S) schemes, localhost, metadata.google.internal, private/link-local IPs, and DNS-cache checks for 5 minutes' },
							{ label: 'EDA worker hardening', text: 'KiCad and EasyEDA workers run read_only: true with tmpfs /tmp, no outbound network, 64 MB bundle cap, 90–120s timeout, and disabled arbitrary Python plugins' }
						]
					}
				]
			}
		]
	}
];

export interface FlatDocEntry {
	section: DocSection;
	subsection: DocSubsection;
}

export const FLAT_DOC_ENTRIES: FlatDocEntry[] = DOC_SECTIONS.flatMap((section) =>
	section.subsections.map((subsection) => ({ section, subsection }))
);

export function findDocEntry(
	sectionId?: string | null,
	subId?: string | null
): FlatDocEntry {
	if (sectionId) {
		const sec = DOC_SECTIONS.find((s) => s.id === sectionId);
		if (sec) {
			const sub = (subId && sec.subsections.find((x) => x.id === subId)) || sec.subsections[0];
			return { section: sec, subsection: sub };
		}
	}
	if (subId) {
		const match = FLAT_DOC_ENTRIES.find((e) => e.subsection.id === subId);
		if (match) return match;
	}
	return FLAT_DOC_ENTRIES[0];
}
