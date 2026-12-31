<script lang="ts">
	import { onDestroy, type Component, type Snippet } from 'svelte';
	import { buildSpacesCommand } from '@urtk/sandbox';
	import type {
		DeflationReasonTag,
		DecisionOutcome,
		FileNode,
		JournalEntryItem,
		PastProject,
		PastReviewEntry,
		PreCheckResult,
		QueueItem,
		ReturnSeverity,
		ReviewAdapter,
		ReviewFlag,
		RubricItem,
		ShipSnapshot,
		SlackEmojiMap
	} from '@urtk/types';
	import {
		BomTable,
		CodeViewer,
		DiffViewer,
		DrcReportViewer,
		FileTree,
		HardwarePreviewSlot,
		MarkdownViewer,
		parseBomCsv
	} from '@urtk/viewers';
	import ArrowLeft from 'phosphor-svelte/lib/ArrowLeft';
	import ArrowSquareOut from 'phosphor-svelte/lib/ArrowSquareOut';
	import ArrowUUpLeft from 'phosphor-svelte/lib/ArrowUUpLeft';
	import CaretLeft from 'phosphor-svelte/lib/CaretLeft';
	import CaretRight from 'phosphor-svelte/lib/CaretRight';
	import ChatText from 'phosphor-svelte/lib/ChatText';
	import Check from 'phosphor-svelte/lib/Check';
	import CheckCircle from 'phosphor-svelte/lib/CheckCircle';
	import CheckSquare from 'phosphor-svelte/lib/CheckSquare';
	import Clock from 'phosphor-svelte/lib/Clock';
	import ClockCounterClockwise from 'phosphor-svelte/lib/ClockCounterClockwise';
	import Code from 'phosphor-svelte/lib/Code';
	import Cpu from 'phosphor-svelte/lib/Cpu';
	import FileText from 'phosphor-svelte/lib/FileText';
	import GitCommit from 'phosphor-svelte/lib/GitCommit';
	import ListChecks from 'phosphor-svelte/lib/ListChecks';
	import LockSimple from 'phosphor-svelte/lib/LockSimple';
	import MinusCircle from 'phosphor-svelte/lib/MinusCircle';
	import Moon from 'phosphor-svelte/lib/Moon';
	import PlayCircle from 'phosphor-svelte/lib/PlayCircle';
	import Plus from 'phosphor-svelte/lib/Plus';
	import Sun from 'phosphor-svelte/lib/Sun';
	import Table from 'phosphor-svelte/lib/Table';
	import TerminalWindow from 'phosphor-svelte/lib/TerminalWindow';
	import Warning from 'phosphor-svelte/lib/Warning';
	import X from 'phosphor-svelte/lib/X';
	import { formatHours } from './format.js';
	import HackClubIcon from './HackClubIcon.svelte';
	import HandsOnModal from './HandsOnModal.svelte';
	import PastReviewsPanel from './PastReviewsPanel.svelte';
	import EmojiTextInput from './EmojiTextInput.svelte';
	import PillSwitcher from './PillSwitcher.svelte';
	import PinBoard, { type PinTag, type ReviewPin } from './PinBoard.svelte';
	import {
		clearReviewDraft,
		computeShipDraftFingerprint,
		readReviewDraft,
		writeReviewDraft
	} from './review-draft-cache.js';
	import TimeBreakdownBar from './TimeBreakdownBar.svelte';

	interface ReviewBottomTabConfig {
		id: string;
		label: string;
		visible?: boolean;
		order?: number;
		hardwareOnly?: boolean;
		softwareOnly?: boolean;
		isCustom?: boolean;
		component?: Component<Record<string, unknown>>;
	}

	interface ReviewSidebarTabConfig {
		id: string;
		label: string;
		headerTitle?: string;
		shortcut?: string;
		title?: string;
		group?: 'top' | 'bottom';
		visible?: boolean;
		order?: number;
		isCustom?: boolean;
		component?: Component<Record<string, unknown>>;
	}

	let {
		adapter,
		initialShipId,
		pinboardTextureUrl = '/textures/corkboard.svg',
		reviewerRole = 'first_pass',
		reviewerName = 'You',
		reviewerAvatarUrl,
		draftScopeKey,
		settingsHref = '/settings',
		goal = null,
		slackEmojis = {},
		sidebarTabs,
		bottomTabs,
		customTabContent,
		customSideContent,
		trackerColors,
		enabledTrackers,
		shortcuts,
		defaultReviewTab,
		defaultSidebarTab,
		pinboardEnter = 'save',
		compactTimeBar = true,
		skipSecondPassQueue = false,
		readonly = false,
		completedMode = false,
		secondPassMode = false,
		selfReviewBlocked = false,
		selfReviewMessage = 'You cannot review your own project',
		readonlyStatus = null,
		backHref = '/queue',
		backLabel = 'Queue',
		readonlyHeaderAction,
		onDecisionSaved,
		onSkipShip,
		onReturnToFirstPass
	}: {
		adapter: ReviewAdapter;
		initialShipId?: string;
		pinboardTextureUrl?: string;
		reviewerRole?: 'first_pass' | 'second_pass' | 'lead';
		reviewerName?: string;
		reviewerAvatarUrl?: string;
		/** Stable reviewer identity used to scope locally cached decision & pinboard drafts. */
		draftScopeKey?: string;
		settingsHref?: string;
		goal?: { label: string; current: number; target: number; unit?: string } | null;
		slackEmojis?: SlackEmojiMap;
		/** Optional modular configuration for right-edge sidebar tabs (defaults to standard 5 tabs). */
		sidebarTabs?: ReviewSidebarTabConfig[];
		/** Optional modular configuration for main/bottom evidence tabs (defaults to standard tabs). */
		bottomTabs?: ReviewBottomTabConfig[];
		/** Optional snippet to render custom main/bottom tab bodies when `component` is not set. */
		customTabContent?: Snippet<[string, ShipSnapshot]>;
		/** Optional snippet to render custom sidebar tab bodies when `component` is not set. */
		customSideContent?: Snippet<[string, ShipSnapshot]>;
		/** Optional modular color overrides per time-tracker ID (e.g. `{ journal: '#f59e0b' }`). */
		trackerColors?: Record<string, string>;
		/** Optional list of enabled time-tracker IDs to show in Time Allocation. */
		enabledTrackers?: string[];
		/** Optional customizable keyboard shortcuts map (from user preferences). */
		shortcuts?: Record<string, string>;
		/** Initial main/bottom evidence tab ID when opening a ship. */
		defaultReviewTab?: string;
		/** Initial right-edge sidebar tab ID when opening the workspace. */
		defaultSidebarTab?: string;
		/** Whether Enter saves a pin note or inserts a newline. */
		pinboardEnter?: 'save' | 'newline';
		/** Whether Time Allocation auto-compacts while editing the decision panel. */
		compactTimeBar?: boolean;
		/** Elevated reviewer preference: skip queueing for second pass when completing first-pass review. */
		skipSecondPassQueue?: boolean;
		/** Render the workspace in strict read-only mode (no decisions, edits, pinboard, or locks). */
		readonly?: boolean;
		/** Keep completed-review chrome (status badge, header action, no pager/pinboard) even when editing. */
		completedMode?: boolean;
		/** Render in 2nd-pass QA review mode: full workspace + pinboard, 1st-pass prefilled, Return to 1st pass action. */
		secondPassMode?: boolean;
		/** Block self-review actions (shows blocking skip modal on review page and disables controls). */
		selfReviewBlocked?: boolean;
		/** Optional message displayed when self-review is blocked. */
		selfReviewMessage?: string;
		/** Optional status badge label displayed in read-only / completed mode (e.g. Approved, Returned, Rejected). */
		readonlyStatus?: string | null;
		/** Topbar back link destination (defaults to '/queue'). */
		backHref?: string;
		/** Topbar back link label (defaults to 'Queue'). */
		backLabel?: string;
		/** Optional extra action snippet rendered in the topbar right controls (e.g. Reopen / Edit / Cancel). */
		readonlyHeaderAction?: Snippet<[ShipSnapshot]>;
		/** Optional callback fired after a decision is saved successfully. */
		onDecisionSaved?: (decision: { outcome: DecisionOutcome; makerFeedback: string; approvedHours?: number }) => void;
		/** Optional callback invoked when the reviewer skips a self-review-blocked ship. */
		onSkipShip?: (nextShipId: string | null) => void;
		/** Optional callback invoked when a 2nd-pass reviewer returns a ship to the 1st-pass queue. */
		onReturnToFirstPass?: (shipId: string) => Promise<void> | void;
	} = $props();

	let isLockedView = $derived(readonly || selfReviewBlocked);

	let resolveSlackEmojis = $derived(
		adapter.loadSlackEmojis ? (names: string[]) => adapter.loadSlackEmojis!(names) : undefined
	);
	let searchSlackEmojis = $derived(
		adapter.searchSlackEmojis
			? (query: string, limit?: number) => adapter.searchSlackEmojis!(query, limit)
			: undefined
	);
	let uploadReviewImage = $derived(
		adapter.uploadImage ? (file: File) => adapter.uploadImage!(file, 'reviews') : undefined
	);

	function safeHref(raw: string | null | undefined): string | null {
		if (!raw || typeof raw !== 'string') return null;
		const trimmed = raw.trim();
		if (!trimmed) return null;
		if (trimmed.startsWith('/') && !trimmed.startsWith('//') && !trimmed.startsWith('/\\')) {
			return trimmed;
		}
		try {
			const u = new URL(trimmed);
			if (u.protocol === 'http:' || u.protocol === 'https:' || u.protocol === 'mailto:') {
				return u.href;
			}
		} catch {}
		return null;
	}

	const SAFE_GH_SLUG_RE = /^[A-Za-z0-9._-]+\/[A-Za-z0-9._-]+$/;
	const SAFE_GH_USER_RE = /^[a-zA-Z0-9-]+$/;
	const SAFE_SHA_RE = /^[a-fA-F0-9]{7,40}$/;

	function safeGithubRepoSlug(repoUrl?: string | null): string | null {
		if (!repoUrl) return null;
		const m = repoUrl.match(/github\.com\/([^/]+)\/([^/#?]+?)(?:\.git)?(?:[/?#]|$)/i);
		if (!m) return null;
		const owner = m[1];
		const repo = m[2];
		if (
			!owner ||
			!repo ||
			owner === '.' ||
			owner === '..' ||
			repo === '.' ||
			repo === '..'
		) {
			return null;
		}
		const slug = `${owner}/${repo}`;
		return SAFE_GH_SLUG_RE.test(slug) ? slug : null;
	}

	function safeGithubUsername(raw?: string | null): string | null {
		if (!raw) return null;
		const trimmed = raw.trim();
		return SAFE_GH_USER_RE.test(trimmed) ? trimmed : null;
	}

	function safeGitSha(raw?: string | null): string | null {
		if (!raw) return null;
		const trimmed = raw.trim();
		return SAFE_SHA_RE.test(trimmed) ? trimmed : null;
	}

	function pastProjectStatusTone(status?: string): 'ok' | 'warn' | 'danger' | 'info' {
		const s = (status ?? '').toLowerCase();
		if (/approve|accept|pass|complete|shipped/.test(s)) return 'ok';
		if (/reject|deny|denied|fraud|ban|fail/.test(s)) return 'danger';
		if (/return|change|revise|cut|warn|hold|flag/.test(s)) return 'warn';
		return 'info';
	}

	let goalPct = $derived(
		goal && goal.target > 0 ? Math.max(0, Math.min(100, (goal.current / goal.target) * 100)) : 0
	);

	type MainTabId = string;
	type SideTabId = string;

	const DEFAULT_SIDEBAR_TABS: ReviewSidebarTabConfig[] = [
		{ id: 'decision', label: 'Decision', headerTitle: 'Decision', shortcut: 'd', title: 'Decision (D) — drag to open/close', group: 'top', order: 10 },
		{ id: 'pinboard', label: 'Pinboard', headerTitle: 'Pinboard', shortcut: 'p', title: 'Pinboard (P) — drag left past sidebar limit to detach', group: 'top', order: 20 },
		{ id: 'checks', label: 'Checks', headerTitle: 'Checks & Flags', shortcut: 'f', title: 'Checks & Flags (F) — drag to open/close', group: 'top', order: 30 },
		{ id: 'checklist', label: 'Checklist', headerTitle: 'Checklist', shortcut: 'c', title: 'Checklist (C) — drag to open/close', group: 'bottom', order: 40 },
		{ id: 'reviews', label: 'Reviews', headerTitle: 'Past Reviews', shortcut: 'h', title: 'Past Reviews (H) — drag to open/close', group: 'bottom', order: 50 }
	];

	let visibleSidebarTabs = $derived.by(() => {
		const src = sidebarTabs !== undefined ? sidebarTabs : DEFAULT_SIDEBAR_TABS;
		return src
			.filter((t) => t.visible !== false && !((isLockedView || completedMode) && t.id === 'pinboard'))
			.map((t, idx) => ({ t, idx }))
			.sort((a, b) => (a.t.order ?? 1000 + a.idx) - (b.t.order ?? 1000 + b.idx))
			.map(({ t }) => t);
	});
	let topSidebarTabs = $derived(visibleSidebarTabs.filter((t) => (t.group ?? 'top') === 'top'));
	let bottomSidebarTabs = $derived(visibleSidebarTabs.filter((t) => t.group === 'bottom'));
	let SIDE_ORDER = $derived<SideTabId[]>(visibleSidebarTabs.map((t) => t.id));
	let activeSideTabMeta = $derived(
		visibleSidebarTabs.find((t) => t.id === (sideTab ?? lastSideTab)) ?? null
	);

	let theme = $state<'light' | 'dark'>('light');
	let sideTab = $state<SideTabId | null>('decision');
	let lastSideTab = $state<SideTabId>('decision');
	let sideDir = $state<'up' | 'down'>('down');

	// Snappy drag-to-open / drag-to-close state (fixed width — rests at an 8px Antigravity-style frame rail when closed!)
	const DRAWER_W = 372;
	const CLOSED_RAIL_W = 8;
	const PEEL_DEADZONE = 6;
	const DETACH_THRESHOLD = 42;
	let dragOffsetX = $state<number | null>(null);
	let dragging = $state(false);
	let pinboardDetached = $state(false);
	let floatingTab = $state<'detach' | 'redock' | null>(null);
	let floatingSnapped = $state(false);
	let floatingX = $state(0);
	let floatingY = $state(0);
	let floatingMag = $state(0);
	let detachPeelX = $state(0);
	let pbSlotH = $state(93.34);
	let railSlotEl = $state<HTMLElement | null>(null);
	let pinTabEl = $state<HTMLElement | null>(null);
	let floatingRaf = 0;
	let dragStartX = 0;
	let dragStartW = 0;
	let dragStartTime = 0;
	let dragMoved = false;
	let dragTargetTab = $state<SideTabId | null>(null);

	let effectiveDrawerW = $derived(
		dragOffsetX !== null ? dragOffsetX : sideTab !== null ? DRAWER_W : CLOSED_RAIL_W
	);

	let queue = $state<QueueItem[]>([]);
	let activeId = $state<string>('');
	let ship = $state<ShipSnapshot | null>(null);
	let pastProjects = $state<PastProject[]>([]);
	let rubric = $state<RubricItem[]>([]);
	let preChecks = $state<PreCheckResult[]>([]);
	let flags = $state<ReviewFlag[]>([]);
	let checks = $state<Record<string, boolean>>({});
	let pinsByShip = $state<Record<string, ReviewPin[]>>({});

	let loading = $state(true);
	let showHandsOn = $state(false);
	let activeTab = $state<MainTabId>('overview');
	let tabDir = $state<'left' | 'right'>('right');
	let selectedFile = $state<FileNode | null>(null);
	let toast = $state<string | null>(null);
	let shakeDecision = $state(false);

	// Sliding main tab underline ref
	let tabEl = $state<HTMLElement | null>(null);
	let tabInd = $state({ left: 0, width: 0, ready: false });

	// Text selection -> pin popover
	let selText = $state('');
	let selX = $state(0);
	let selY = $state(0);
	let selSourceTab = $state<MainTabId>('overview');
	let editingPinId = $state<string | null>(null);

	// Decision state
	let outcome = $state<DecisionOutcome>('approved');
	let deflateHours = $state<string>('');
	let deflationTags = $state<DeflationReasonTag[]>([]);
	let deflationNote = $state('');
	let makerFeedback = $state('');
	let internalJustification = $state('');
	let technicalFeatures = $state('');
	let holdForSecondPass = $state(false);
	let draftScope = $derived(draftScopeKey?.trim() || reviewerName || 'anon');
	let draftHydratedForId = $state<string | null>(null);
	let shipBaselineFingerprint = $state('');
	let baselineDraftJson = $state('');
	let draftSaveTimer: ReturnType<typeof setTimeout> | null = null;
	let draftPendingSave = false;

	function snapshotDraftValues() {
		return {
			makerFeedback,
			internalJustification,
			technicalFeatures,
			deflateHours,
			deflationNote,
			deflationTags: [...deflationTags],
			holdForSecondPass,
			returnSeverity,
			outcome,
			journalDeflates: { ...journalDeflates }
		};
	}

	function restoreDraftForShip(targetShip: ShipSnapshot) {
		if (readonly || selfReviewBlocked) return;
		const fp = computeShipDraftFingerprint(targetShip);
		shipBaselineFingerprint = fp;
		const baseSnapshot = snapshotDraftValues();
		baselineDraftJson = JSON.stringify(baseSnapshot);

		const saved = readReviewDraft(draftScope, targetShip.id);
		if (saved) {
			if (saved.fingerprint !== fp) {
				clearReviewDraft(draftScope, targetShip.id);
				notify('Previous draft cleared — ship status changed');
			} else {
				const restoredChanged =
					saved.makerFeedback !== baseSnapshot.makerFeedback ||
					saved.internalJustification !== baseSnapshot.internalJustification ||
					saved.technicalFeatures !== baseSnapshot.technicalFeatures ||
					saved.deflateHours !== baseSnapshot.deflateHours ||
					saved.deflationNote !== baseSnapshot.deflationNote ||
					JSON.stringify(saved.deflationTags) !== JSON.stringify(baseSnapshot.deflationTags) ||
					saved.holdForSecondPass !== baseSnapshot.holdForSecondPass ||
					saved.returnSeverity !== baseSnapshot.returnSeverity ||
					saved.outcome !== baseSnapshot.outcome ||
					JSON.stringify(saved.journalDeflates) !== JSON.stringify(baseSnapshot.journalDeflates) ||
					saved.pins.length > 0;
				makerFeedback = saved.makerFeedback;
				internalJustification = saved.internalJustification;
				technicalFeatures = saved.technicalFeatures;
				deflateHours = saved.deflateHours;
				deflationNote = saved.deflationNote;
				deflationTags = saved.deflationTags;
				holdForSecondPass = saved.holdForSecondPass;
				returnSeverity = saved.returnSeverity;
				outcome = saved.outcome;
				journalDeflates = saved.journalDeflates;
				if (saved.pins.length > 0) {
					pinsByShip = { ...pinsByShip, [targetShip.id]: saved.pins };
				}
				if (restoredChanged) notify('Draft restored');
			}
		}
		draftHydratedForId = targetShip.id;
	}
	let submitting = $state(false);
	let pendingOutcome = $state<DecisionOutcome | null>(null);
	let returnSeverity = $state<ReturnSeverity>('medium');

	// Review lock / heartbeat state (30m idle timeout)
	const LOCK_IDLE_MS = 30 * 60_000;
	const LOCK_HEARTBEAT_MS = 60_000;
	let lockLost = $state(false);
	let lockReason = $state<'idle' | 'taken'>('idle');
	let lockHolder = $state<string | null>(null);
	let reclaimingLock = $state(false);
	let lastActivityAt = Date.now();
	let lastHeartbeatAt = 0;
	let decisionFocused = $state(false);
	let timeHovered = $state(false);
	let decisionFieldsEl = $state<HTMLElement | null>(null);
	let fieldsOverflowTop = $state(false);
	let fieldsOverflowBottom = $state(false);

	function manualResizeLock(node: HTMLTextAreaElement) {
		const mo = new MutationObserver(() => {
			if (node.style.height) {
				node.classList.add('is-manual');
				updateFieldsOverflow();
			}
		});
		mo.observe(node, { attributes: true, attributeFilter: ['style'] });
		return {
			destroy() {
				mo.disconnect();
			}
		};
	}

	function updateFieldsOverflow() {
		if (!decisionFieldsEl) {
			fieldsOverflowTop = false;
			fieldsOverflowBottom = false;
			return;
		}
		fieldsOverflowTop = decisionFieldsEl.scrollTop > 2;
		fieldsOverflowBottom =
			decisionFieldsEl.scrollHeight - decisionFieldsEl.scrollTop - decisionFieldsEl.clientHeight > 2;
	}

	$effect(() => {
		const el = decisionFieldsEl;
		void hoursDeflated;
		void sideTab;
		void activeId;
		if (!el) {
			fieldsOverflowTop = false;
			fieldsOverflowBottom = false;
			return;
		}
		updateFieldsOverflow();
		const ro = new ResizeObserver(updateFieldsOverflow);
		ro.observe(el);
		return () => ro.disconnect();
	});

	// Slide-to-reject drag state
	let rejectTrackEl = $state<HTMLElement | null>(null);
	let rejectProgress = $state(0);
	let rejectDragging = $state(false);
	let rejectTimer: ReturnType<typeof setTimeout> | null = null;
	let activeRejectCleanup: (() => void) | null = null;
	let activeTabDragCleanup: (() => void) | null = null;
	let activeDrawerDragCleanup: (() => void) | null = null;
	let activeRedockCleanup: (() => void) | null = null;
	let tabDragResetTimer: ReturnType<typeof setTimeout> | null = null;
	let drawerDragResetTimer: ReturnType<typeof setTimeout> | null = null;
	let shipLoadSeq = 0;
	let diffLoadSeq = 0;
	let diffAbort: AbortController | null = null;
	let bomAbort: AbortController | null = null;
	let pastProjectsAbort: AbortController | null = null;

	// Inline flag composer
	let flagOpen = $state(false);
	let flagKind = $state('possible_double_dip');
	let flagSummary = $state('');

	const REASON_TAGS: Array<{ key: DeflationReasonTag; label: string }> = [
		{ key: 'ai_ratio', label: 'AI ratio' },
		{ key: 'boilerplate', label: 'Boilerplate' },
		{ key: 'unverified_time', label: 'Unverified' },
		{ key: 'duplicate_work', label: 'Duplicate' },
		{ key: 'scope_mismatch', label: 'Scope' },
		{ key: 'missing_evidence', label: 'Evidence' }
	];

	let pins = $derived(activeId ? (pinsByShip[activeId] ?? []) : []);
	let pastReviews = $derived(ship?.pastReviews ?? []);

	type CheckGroupId = 'hardware' | 'bom' | 'repo' | 'other';
	function categorizeCheck(key: string): CheckGroupId {
		const k = key.toLowerCase();
		if (/kicad|erc|drc|gerber|pcb|cad|step|schematic/.test(k)) return 'hardware';
		if (/bom|cost|price|part/.test(k)) return 'bom';
		if (/repo|readme|git|commit|license|build|test|lint/.test(k)) return 'repo';
		return 'other';
	}
	function formatCheckTitle(key: string): string {
		const map: Record<string, string> = {
			kicad_erc: 'KiCad ERC',
			kicad_drc: 'KiCad DRC',
			bom_sanity: 'BOM Sanity',
			repo_reachable: 'Repo Reachable',
			readme_present: 'README Present'
		};
		return (
			map[key] ??
			key
				.replaceAll('_', ' ')
				.replace(/\b\w/g, (c) => c.toUpperCase())
		);
	}
	const CHECK_GROUP_META: Array<{ id: CheckGroupId; title: string }> = [
		{ id: 'hardware', title: 'Hardware' },
		{ id: 'bom', title: 'BOM & Costs' },
		{ id: 'repo', title: 'Repository' },
		{ id: 'other', title: 'Other Checks' }
	];
	let checkGroups = $derived(
		CHECK_GROUP_META.map((m) => {
			const items = preChecks.filter((pc) => categorizeCheck(pc.checkKey) === m.id);
			const warns = items.filter((i) => i.status === 'warn').length;
			const fails = items.filter((i) => i.status === 'fail').length;
			return { ...m, items, warns, fails };
		}).filter((g) => g.items.length > 0)
	);

	type RubricGroupId = 'docs' | 'hardware' | 'verify' | 'general';
	function categorizeRubric(item: RubricItem): RubricGroupId {
		const s = `${item.key} ${item.label}`.toLowerCase();
		if (/readme|doc|journal|original|double-dip|double_dip|ai/.test(s)) return 'docs';
		if (/drc|erc|pcb|gerber|cad|bom|cost|price|schematic/.test(s)) return 'hardware';
		if (/run|demo|test|build|verif|app|behavior/.test(s)) return 'verify';
		return 'general';
	}
	const RUBRIC_GROUP_META: Array<{ id: RubricGroupId; title: string }> = [
		{ id: 'docs', title: 'Documentation & Originality' },
		{ id: 'hardware', title: 'Hardware & BOM' },
		{ id: 'verify', title: 'Verification' },
		{ id: 'general', title: 'General' }
	];
	let rubricGroups = $derived(
		RUBRIC_GROUP_META.map((m) => {
			const items = rubric.filter((r) => categorizeRubric(r) === m.id);
			const done = items.filter((r) => Boolean(checks[r.id])).length;
			return { ...m, items, done };
		}).filter((g) => g.items.length > 0)
	);
	let currentIndex = $derived(queue.findIndex((q) => q.id === activeId));
	let hasPrev = $derived(currentIndex > 0);
	let hasNext = $derived(currentIndex >= 0 && currentIndex < queue.length - 1);
	let requiredDone = $derived(rubric.filter((r) => r.required).every((r) => Boolean(checks[r.id])));
	let checkedCount = $derived(rubric.filter((r) => Boolean(checks[r.id])).length);

	let rawTotal = $derived(
		ship?.hours?.breakdown?.length
			? ship.hours.breakdown.reduce((s, b) => s + b.hours, 0)
			: (ship?.hours?.rawHours ?? 0)
	);
	let hoursDeflated = $derived(
		Math.min(rawTotal, Math.max(0, deflateHours ? Number(deflateHours) || 0 : 0))
	);
	let approvedNum = $derived(Math.max(0, rawTotal - hoursDeflated));
	let timeCompact = $derived(
		compactTimeBar && (decisionFocused || hoursDeflated > 0) && !timeHovered
	);

	const RING_C = 2 * Math.PI * 11;
	let ringOffset = $derived(
		rubric.length > 0 ? RING_C * (1 - checkedCount / rubric.length) : RING_C
	);

	let liveDiffFiles = $state<import('@urtk/types').DiffFile[] | null>(null);

	const DEFAULT_BOTTOM_TABS: ReviewBottomTabConfig[] = [
		{ id: 'overview', label: 'Overview', order: 10 },
		{ id: 'hardware', label: 'Hardware', hardwareOnly: true, order: 20 },
		{ id: 'bom', label: 'BOM', hardwareOnly: true, order: 30 },
		{ id: 'diff', label: 'Diff', order: 40 },
		{ id: 'code', label: 'Code', order: 50 },
		{ id: 'history', label: 'Past Projects', order: 60 }
	];

	let availableTabs = $derived.by(() => {
		const isHardware = ship?.kind === 'hardware';
		const src = bottomTabs !== undefined ? bottomTabs : DEFAULT_BOTTOM_TABS;
		const ordered = src
			.filter((t) => {
				if (t.visible === false) return false;
				if (!isHardware && t.hardwareOnly) return false;
				if (isHardware && t.softwareOnly) return false;
				return true;
			})
			.map((t, idx) => ({ t, idx }))
			.sort((a, b) => (a.t.order ?? 1000 + a.idx) - (b.t.order ?? 1000 + b.idx))
			.map(({ t }) => t);

		return ordered.map((t) => {
			let count: number | undefined;
			if (t.id === 'bom' && isHardware && ship) count = ship.bom.length;
			else if (t.id === 'diff') count = liveDiffFiles?.length ?? ship?.diffSinceLastShip.length ?? 0;
			else if (t.id === 'history') count = pastProjects.length;
			return { ...t, count };
		});
	});

	let activeTabMeta = $derived(
		availableTabs.find((t) => t.id === activeTab) ?? null
	);

	$effect(() => {
		if (availableTabs.length > 0 && !availableTabs.some((t) => t.id === activeTab)) {
			activeTab = availableTabs[0].id;
		}
	});

	$effect(() => {
		if (sideTab !== null && visibleSidebarTabs.length > 0 && !visibleSidebarTabs.some((t) => t.id === sideTab)) {
			sideTab = visibleSidebarTabs[0].id;
			lastSideTab = sideTab;
		}
	});

	let tabDragging = $state(false);
	let tabPosLeft = $state(0);
	let tabPosWidth = $state(0);
	let tabStretchX = $state(1);
	let tabStretchY = $state(1);
	let tabHoverId = $state<MainTabId | null>(null);
	let tabDragMoved = false;
	let tabLastClientX = 0;
	let tabLastTime = 0;
	let tabSmoothVx = 0;
	let tabPressStartX = 0;
	let tabGrabOffset = 0;
	let tabTargetLeft = 0;
	let tabTargetWidth = 0;
	let tabVelLeft = 0;
	let tabVelWidth = 0;
	let tabRafId: number | null = null;

	function measureTabs(animate = false) {
		if (!tabEl) return;
		const active = tabEl.querySelector<HTMLButtonElement>('button.active');
		if (!active) return;
		const nextLeft = active.offsetLeft;
		const nextWidth = active.offsetWidth;
		tabInd = { left: nextLeft, width: nextWidth, ready: true };
		if (!animate || !tabRafId && tabPosWidth === 0) {
			tabPosLeft = nextLeft;
			tabPosWidth = nextWidth;
			tabTargetLeft = nextLeft;
			tabTargetWidth = nextWidth;
			tabStretchX = 1;
			tabStretchY = 1;
		} else {
			tabTargetLeft = nextLeft;
			tabTargetWidth = nextWidth;
			startTabSpring();
		}
	}

	$effect(() => {
		const el = tabEl;
		void activeTab;
		void activeId;
		void sideTab;
		void loading;
		void availableTabs.length;
		if (!el || tabDragging) return;
		const rafId = requestAnimationFrame(() => measureTabs(tabInd.ready));
		const ro = new ResizeObserver(() => {
			if (!tabDragging) measureTabs(false);
		});
		ro.observe(el);
		return () => {
			cancelAnimationFrame(rafId);
			ro.disconnect();
		};
	});

	function stopTabRaf() {
		if (tabRafId !== null) {
			cancelAnimationFrame(tabRafId);
			tabRafId = null;
		}
	}

	function clearRejectTimer() {
		if (rejectTimer !== null) {
			clearTimeout(rejectTimer);
			rejectTimer = null;
		}
	}

	onDestroy(() => {
		stopTabRaf();
		if (floatingRaf) {
			cancelAnimationFrame(floatingRaf);
			floatingRaf = 0;
		}
		clearRejectTimer();
		if (tabDragResetTimer !== null) {
			clearTimeout(tabDragResetTimer);
			tabDragResetTimer = null;
		}
		if (drawerDragResetTimer !== null) {
			clearTimeout(drawerDragResetTimer);
			drawerDragResetTimer = null;
		}
		activeTabDragCleanup?.();
		activeDrawerDragCleanup?.();
		activeRedockCleanup?.();
		activeRejectCleanup?.();
		diffAbort?.abort();
		bomAbort?.abort();
		pastProjectsAbort?.abort();
	});

	function startTabSpring() {
		if (tabRafId !== null) return;
		let prev = performance.now();
		const step = (now: number) => {
			const dt = Math.min(0.032, Math.max(0.004, (now - prev) / 1000));
			prev = now;

			if (tabDragging) {
				// Smoothly chase pointer while dragging with elastic feel
				const k = 1 - Math.exp(-22 * dt);
				const prevLeft = tabPosLeft;
				tabPosLeft += (tabTargetLeft - tabPosLeft) * k;
				tabPosWidth += (tabTargetWidth - tabPosWidth) * (1 - Math.exp(-16 * dt));
				const instVx = (tabPosLeft - prevLeft) / dt; // px/s
				tabSmoothVx = tabSmoothVx * 0.65 + (instVx / 1000) * 0.35;
				const speed = Math.min(1, Math.abs(instVx) / 600);
				const tx = 1 + speed * 0.16;
				const ty = 1 - speed * 0.11;
				const sk = 1 - Math.exp(-18 * dt);
				tabStretchX += (tx - tabStretchX) * sk;
				tabStretchY += (ty - tabStretchY) * sk;
				if (tabEl) {
					const inset = 4;
					const extra = Math.max(0, ((tabStretchX - 1) * tabPosWidth) / 2);
					const minPos = inset + extra;
					const maxPos = Math.max(minPos, tabEl.scrollWidth - inset - tabPosWidth - extra);
					tabPosLeft = Math.max(minPos, Math.min(maxPos, tabPosLeft));
				}
				tabRafId = requestAnimationFrame(step);
				return;
			}

			// Lively spring settle clamped inside the track (no edge overshoot)
			const stiffness = 280;
			const damping = 21;
			const ax = (tabTargetLeft - tabPosLeft) * stiffness - tabVelLeft * damping;
			tabVelLeft += ax * dt;
			tabPosLeft += tabVelLeft * dt;

			const aw = (tabTargetWidth - tabPosWidth) * stiffness - tabVelWidth * damping;
			tabVelWidth += aw * dt;
			tabPosWidth += tabVelWidth * dt;

			// Visible velocity-proportional squash/stretch from pill speed
			const normSpeed = Math.min(1, Math.abs(tabVelLeft) / 520);
			const tx = 1 + normSpeed * 0.15;
			const ty = 1 - normSpeed * 0.11;
			const sk = 1 - Math.exp(-20 * dt);
			tabStretchX += (tx - tabStretchX) * sk;
			tabStretchY += (ty - tabStretchY) * sk;

			if (tabEl) {
				const inset = 4;
				const extra = Math.max(0, ((tabStretchX - 1) * tabPosWidth) / 2);
				const minPos = inset + extra;
				const maxPos = Math.max(minPos, tabEl.scrollWidth - inset - tabPosWidth - extra);
				if (tabPosLeft < minPos) {
					tabPosLeft = minPos;
					if (tabVelLeft < 0) tabVelLeft = 0;
				} else if (tabPosLeft > maxPos) {
					tabPosLeft = maxPos;
					if (tabVelLeft > 0) tabVelLeft = 0;
				}
			}

			const settled =
				Math.abs(tabTargetLeft - tabPosLeft) < 0.25 &&
				Math.abs(tabTargetWidth - tabPosWidth) < 0.25 &&
				Math.abs(tabVelLeft) < 3 &&
				Math.abs(tabStretchX - 1) < 0.002;

			if (settled) {
				tabPosLeft = tabTargetLeft;
				tabPosWidth = tabTargetWidth;
				tabVelLeft = 0;
				tabVelWidth = 0;
				tabStretchX = 1;
				tabStretchY = 1;
				tabRafId = null;
				return;
			}
			tabRafId = requestAnimationFrame(step);
		};
		tabRafId = requestAnimationFrame(step);
	}

	function selectTab(next: MainTabId) {
		if (tabDragMoved) return;
		if (next === activeTab) return;
		const curIdx = availableTabs.findIndex((t) => t.id === activeTab);
		const nextIdx = availableTabs.findIndex((t) => t.id === next);
		tabDir = nextIdx >= curIdx ? 'right' : 'left';
		activeTab = next;

		if (tabEl) {
			const targetBtn = tabEl.querySelector<HTMLButtonElement>(`button[data-tab-id="${next}"]`);
			if (targetBtn) {
				tabTargetLeft = targetBtn.offsetLeft;
				tabTargetWidth = targetBtn.offsetWidth;
				tabInd = { left: tabTargetLeft, width: tabTargetWidth, ready: true };
				startTabSpring();
			}
		}
	}

	function handleTabPointerDown(e: PointerEvent) {
		if (e.button !== 0 && e.pointerType === 'mouse') return;
		if (!tabEl) return;
		const buttons = Array.from(tabEl.querySelectorAll<HTMLButtonElement>('button[data-tab-id]'));
		if (buttons.length === 0) return;

		const barRect = tabEl.getBoundingClientRect();
		const activeBtn = buttons.find((b) => b.dataset.tabId === activeTab) ?? buttons[0];
		const startLeft = tabInd.ready ? tabPosLeft : activeBtn.offsetLeft;
		const startWidth = tabInd.ready ? tabPosWidth : activeBtn.offsetWidth;
		const pointerInBar = e.clientX - barRect.left;
		const onActivePill = pointerInBar >= startLeft && pointerInBar <= startLeft + startWidth;

		tabPressStartX = e.clientX;
		tabLastClientX = e.clientX;
		tabLastTime = performance.now();
		tabSmoothVx = 0;
		tabDragMoved = false;
		tabDragging = false;
		tabHoverId = activeTab;
		tabGrabOffset = onActivePill ? pointerInBar - startLeft : startWidth / 2;

		const minLeft = 4;
		const maxRight = tabEl.clientWidth - 4;

		const onMove = (ev: PointerEvent) => {
			const dist = Math.abs(ev.clientX - tabPressStartX);
			if (!tabDragging && dist < 4) return;
			if (!tabDragging) {
				tabDragging = true;
				tabDragMoved = true;
				tabTargetLeft = tabPosLeft;
				tabTargetWidth = tabPosWidth;
				startTabSpring();
			}
			const now = performance.now();
			const dt = Math.max(8, now - tabLastTime);
			const vx = (ev.clientX - tabLastClientX) / dt;
			tabSmoothVx = tabSmoothVx * 0.45 + vx * 0.55;
			tabLastClientX = ev.clientX;
			tabLastTime = now;

			const relX = ev.clientX - barRect.left;
			let hovered = buttons[0];
			let best = Infinity;
			for (const b of buttons) {
				const c = b.offsetLeft + b.offsetWidth / 2;
				const d = Math.abs(c - relX);
				if (d < best) {
					best = d;
					hovered = b;
				}
			}

			tabHoverId = (hovered.dataset.tabId as MainTabId) ?? null;
			const desiredW = hovered.offsetWidth;
			tabTargetWidth = desiredW;
			const rawLeft = relX - tabGrabOffset * (desiredW / (startWidth || 1));
			tabTargetLeft = Math.max(minLeft, Math.min(maxRight - desiredW, rawLeft));
		};

		const cleanupTabDrag = () => {
			window.removeEventListener('pointermove', onMove);
			window.removeEventListener('pointerup', onUp);
			window.removeEventListener('pointercancel', onUp);
			if (activeTabDragCleanup === cleanupTabDrag) activeTabDragCleanup = null;
		};

		const onUp = () => {
			cleanupTabDrag();
			if (!tabDragging) {
				tabHoverId = null;
				return;
			}

			// Carry real cursor release velocity (px/s) into the spring
			const timeSinceMove = performance.now() - tabLastTime;
			const releaseVx =
				timeSinceMove > 90
					? 0
					: Math.max(-1400, Math.min(1400, tabSmoothVx * 1000));

			const center = tabTargetLeft + tabTargetWidth / 2;
			let target = buttons[0];
			let best = Infinity;
			for (const b of buttons) {
				const c = b.offsetLeft + b.offsetWidth / 2;
				const d = Math.abs(c - center);
				if (d < best) {
					best = d;
					target = b;
				}
			}
			const nextId = target.dataset.tabId as MainTabId | undefined;
			tabDragging = false;
			tabHoverId = null;
			tabVelLeft = releaseVx;
			if (nextId) {
				const curIdx = availableTabs.findIndex((t) => t.id === activeTab);
				const nextIdx = availableTabs.findIndex((t) => t.id === nextId);
				tabDir = nextIdx >= curIdx ? 'right' : 'left';
				activeTab = nextId;
				tabTargetLeft = target.offsetLeft;
				tabTargetWidth = target.offsetWidth;
				tabInd = { left: tabTargetLeft, width: tabTargetWidth, ready: true };
			}
			startTabSpring();
			if (tabDragResetTimer !== null) clearTimeout(tabDragResetTimer);
			tabDragResetTimer = setTimeout(() => {
				tabDragResetTimer = null;
				tabDragMoved = false;
			}, 40);
		};

		activeTabDragCleanup?.();
		activeTabDragCleanup = cleanupTabDrag;
		window.addEventListener('pointermove', onMove);
		window.addEventListener('pointerup', onUp);
		window.addEventListener('pointercancel', onUp);
	}

	function toggleSide(next: SideTabId) {
		if (dragMoved) return;
		if (next === 'pinboard' && pinboardDetached) {
			// Clicking the rail tab while detached re-docks or focuses it cleanly
			pinboardDetached = false;
			sideTab = 'pinboard';
			lastSideTab = 'pinboard';
			return;
		}
		if (sideTab === next) {
			sideTab = null;
		} else {
			const prevIdx = SIDE_ORDER.indexOf(sideTab ?? lastSideTab);
			const nextIdx = SIDE_ORDER.indexOf(next);
			sideDir = nextIdx >= prevIdx ? 'down' : 'up';
			sideTab = next;
			lastSideTab = next;
		}
	}

	function getPinboardSlotCenter() {
		const decBtn = railSlotEl?.querySelector('.folder-tab') as HTMLElement | null;
		const h = pbSlotH || 93.34;
		if (decBtn) {
			const r = decBtn.getBoundingClientRect();
			return {
				x: r.left + 19,
				y: r.bottom + 11 + h / 2
			};
		}
		return {
			x: window.innerWidth - effectiveDrawerW - 17,
			y: 234.5
		};
	}

	function createFloatingController(opts: {
		startX: number;
		startY: number;
		startSnapped: boolean;
		requireClearBeforeSnap?: boolean;
		getCursor: () => { x: number; y: number };
	}) {
		if (floatingRaf) cancelAnimationFrame(floatingRaf);
		let posX = opts.startX;
		let posY = opts.startY;
		let velX = 0;
		let velY = 0;
		let mag = opts.startSnapped ? 1 : 0;
		let velMag = 0;
		let snapped = opts.startSnapped;
		let settled = !snapped;
		let canSnap = !opts.requireClearBeforeSnap;
		let minCurX = opts.getCursor().x;
		let lastT = performance.now();

		floatingSnapped = snapped;
		floatingX = posX;
		floatingY = posY;
		floatingMag = mag;

		const tick = (now: number) => {
			// Real dt clamped so 60Hz, 120Hz ProMotion Safari, and 144Hz feel identical
			const dt = Math.min(0.032, Math.max(0.001, (now - lastT) / 1000));
			lastT = now;

			const cur = opts.getCursor();
			const slot = getPinboardSlotCenter();
			const dx = cur.x - slot.x;
			const dy = cur.y - slot.y;
			const dist = Math.hypot(dx, dy);
			const overDrawerDeep = window.innerWidth - cur.x < DRAWER_W - 28;

			if (cur.x < minCurX) minCurX = cur.x;
			if (!canSnap && (cur.x < slot.x - 62 || cur.x > minCurX + 14)) {
				canSnap = true;
			}

			const prevSnapped = snapped;
			if (snapped) {
				// Firm hysteresis so breaking free feels intentional and crisp
				const pulledLeft = cur.x < slot.x - 118 && dist > 140 && window.innerWidth - cur.x >= DRAWER_W;
				const pulledVert = Math.abs(dy) > 195 && dist > 145 && window.innerWidth - cur.x >= DRAWER_W;
				if (pulledLeft || pulledVert) snapped = false;
			} else if (canSnap) {
				// Welcoming magnetic catch when approaching the notch or drawer
				const nearNotch = dist < 96;
				const touchingRail = cur.x >= slot.x - 58 && Math.abs(dy) < 135;
				if (nearNotch || touchingRail || overDrawerDeep) snapped = true;
			}

			if (snapped !== prevSnapped) {
				settled = false;
				floatingSnapped = snapped;
			}

			let targetX = cur.x;
			let targetY = cur.y;
			let targetMag = 0;
			let kPos = 540;
			let cPos = 42;
			const kMag = snapped ? 360 : 480;
			const cMag = snapped ? 36 : 42;

			if (snapped) {
				// Exact flush docked position covering the drawer border by 2px (same as .folder-tab.active)
				targetX = slot.x;
				targetY = slot.y;
				targetMag = 1;
				kPos = 420;
				cPos = 38;
			} else if (canSnap && (dist < 195 || (cur.x > slot.x - 190 && Math.abs(dy) < 230))) {
				// Tactile straight magnetic tug as the pill approaches the notch
				const dScore = Math.max(0, Math.min(1, 1 - (dist - 96) / 100));
				const hScore =
					Math.max(0, Math.min(1, (cur.x - (slot.x - 190)) / 132)) *
					Math.max(0, Math.min(1, 1 - Math.abs(dy) / 230));
				const near = Math.max(dScore, hScore);
				const eased = near * near * (3 - 2 * near);
				targetX = cur.x + (slot.x - cur.x) * (eased * 0.42);
				targetY = cur.y + (slot.y - cur.y) * (eased * 0.42);
				targetMag = 0;
				kPos = 360;
				cPos = 34;
				settled = false;
			}

			if (!snapped && settled) {
				// Exact 1:1 mouse tracking — zero lag, zero tilt
				posX = cur.x;
				posY = cur.y;
				velX = 0;
				velY = 0;
				mag = 0;
				velMag = 0;
			} else {
				// Critically-damped harmonic spring integration
				const ax = kPos * (targetX - posX) - cPos * velX;
				const ay = kPos * (targetY - posY) - cPos * velY;
				velX += ax * dt;
				velY += ay * dt;
				posX += velX * dt;
				posY += velY * dt;

				const aMag = kMag * (targetMag - mag) - cMag * velMag;
				velMag += aMag * dt;
				mag += velMag * dt;
				if (mag < 0.001 && targetMag === 0 && Math.abs(velMag) < 0.02) {
					mag = 0;
					velMag = 0;
				}
				if (mag > 0.999 && targetMag === 1 && Math.abs(velMag) < 0.02) {
					mag = 1;
					velMag = 0;
				}
				mag = Math.max(0, Math.min(1, mag));

				if (
					!snapped &&
					targetX === cur.x &&
					targetY === cur.y &&
					mag === 0 &&
					Math.hypot(cur.x - posX, cur.y - posY) < 1.2 &&
					Math.hypot(velX, velY) < 15
				) {
					posX = cur.x;
					posY = cur.y;
					velX = 0;
					velY = 0;
					settled = true;
				}
			}

			floatingX = posX;
			floatingY = posY;
			floatingMag = mag;
			floatingRaf = requestAnimationFrame(tick);
		};
		floatingRaf = requestAnimationFrame(tick);

		return {
			isSnapped: () => snapped,
			stop: () => {
				if (floatingRaf) {
					cancelAnimationFrame(floatingRaf);
					floatingRaf = 0;
				}
				const wasSnapped = snapped;
				floatingTab = null;
				floatingSnapped = false;
				floatingMag = 0;
				return wasSnapped;
			}
		};
	}

	function startDrawerDrag(e: PointerEvent, tab?: SideTabId) {
		if (e.button !== 0) return;
		dragStartX = e.clientX;
		dragStartW = sideTab !== null ? DRAWER_W : CLOSED_RAIL_W;
		dragStartTime = performance.now();
		dragMoved = false;
		dragTargetTab = tab ?? lastSideTab;
		dragging = true;
		dragOffsetX = dragStartW;
		detachPeelX = 0;

		if (tab === 'pinboard' && pinTabEl) {
			const h = pinTabEl.getBoundingClientRect().height;
			if (h > 40) pbSlotH = h;
		}

		let curX = e.clientX;
		let curY = e.clientY;
		let controller: ReturnType<typeof createFloatingController> | null = null;

		const move = (ev: PointerEvent) => {
			curX = ev.clientX;
			curY = ev.clientY;
			const dx = dragStartX - curX; // positive = dragged left (open)
			if (Math.abs(dx) > 5) dragMoved = true;
			const raw = dragStartW + dx;
			const canDetach = dragTargetTab === 'pinboard' && !pinboardDetached;

			if (controller) {
				// Already peeled off: keep drawer calm at DRAWER_W; controller tracks mouse / re-snaps
				dragOffsetX = DRAWER_W;
				return;
			}

			if (canDetach && raw > DRAWER_W) {
				dragOffsetX = DRAWER_W;
				const over = raw - DRAWER_W;
				if (over > DETACH_THRESHOLD) {
					const r = pinTabEl?.getBoundingClientRect();
					const startX = r ? r.left + r.width / 2 : curX;
					const startY = r ? r.top + r.height / 2 : curY;
					detachPeelX = 0;
					floatingTab = 'detach';
					controller = createFloatingController({
						startX,
						startY,
						startSnapped: false,
						requireClearBeforeSnap: true,
						getCursor: () => ({ x: curX, y: curY })
					});
				} else if (over > PEEL_DEADZONE) {
					detachPeelX = -(over - PEEL_DEADZONE) * 0.65;
				} else {
					detachPeelX = 0;
				}
				return;
			}

			detachPeelX = 0;
			if (raw < CLOSED_RAIL_W) {
				dragOffsetX = CLOSED_RAIL_W + Math.max(-14, (raw - CLOSED_RAIL_W) * 0.12);
			} else if (raw > DRAWER_W) {
				dragOffsetX = DRAWER_W + Math.min(14, (raw - DRAWER_W) * 0.12);
			} else {
				dragOffsetX = raw;
			}
		};
		const cleanupDrawerDrag = () => {
			window.removeEventListener('pointermove', move);
			window.removeEventListener('pointerup', up);
			window.removeEventListener('pointercancel', up);
			if (activeDrawerDragCleanup === cleanupDrawerDrag) activeDrawerDragCleanup = null;
		};
		const up = (ev: PointerEvent) => {
			cleanupDrawerDrag();
			const dx = dragStartX - ev.clientX;
			const dt = Math.max(1, performance.now() - dragStartTime);
			const velocity = dx / dt; // px/ms (+ = flicked left to open, - = flicked right to close)
			const finalW = dragOffsetX ?? dragStartW;
			const moved = dragMoved;
			const shouldDetach = controller ? !controller.stop() : false;
			controller = null;
			dragging = false;
			dragOffsetX = null;
			detachPeelX = 0;
			if (shouldDetach) {
				pinboardDetached = true;
				sideTab = 'decision';
				lastSideTab = 'decision';
				notify('Pinboard detached — drag header back to sidebar to dock');
				if (drawerDragResetTimer !== null) clearTimeout(drawerDragResetTimer);
				drawerDragResetTimer = setTimeout(() => {
					drawerDragResetTimer = null;
					dragMoved = false;
				}, 0);
				return;
			}
			if (moved) {
				const shouldOpen =
					velocity > 0.35 ? true : velocity < -0.35 ? false : finalW >= DRAWER_W * 0.45;
				if (shouldOpen) {
					sideTab = dragTargetTab ?? lastSideTab;
					lastSideTab = sideTab;
				} else {
					sideTab = null;
				}
				if (drawerDragResetTimer !== null) clearTimeout(drawerDragResetTimer);
				drawerDragResetTimer = setTimeout(() => {
					drawerDragResetTimer = null;
					dragMoved = false;
				}, 0);
			}
		};
		activeDrawerDragCleanup?.();
		activeDrawerDragCleanup = cleanupDrawerDrag;
		window.addEventListener('pointermove', move);
		window.addEventListener('pointerup', up);
		window.addEventListener('pointercancel', up);
	}

	function startRedockDrag(e: PointerEvent) {
		if (e.button !== 0) return;
		const target = e.target as HTMLElement | null;
		if (target?.closest('button')) return;
		e.preventDefault();
		window.getSelection()?.removeAllRanges();

		let curX = e.clientX;
		let curY = e.clientY;
		floatingTab = 'redock';
		const controller = createFloatingController({
			startX: curX,
			startY: curY,
			startSnapped: false,
			getCursor: () => ({ x: curX, y: curY })
		});

		const move = (ev: PointerEvent) => {
			curX = ev.clientX;
			curY = ev.clientY;
		};
		const cleanupRedock = () => {
			window.removeEventListener('pointermove', move);
			window.removeEventListener('pointerup', up);
			window.removeEventListener('pointercancel', up);
			if (activeRedockCleanup === cleanupRedock) activeRedockCleanup = null;
		};
		const up = () => {
			cleanupRedock();
			const shouldDock = controller.stop();
			if (shouldDock) {
				pinboardDetached = false;
				sideTab = 'pinboard';
				lastSideTab = 'pinboard';
				notify('Pinboard docked to sidebar');
			}
		};
		activeRedockCleanup?.();
		activeRedockCleanup = cleanupRedock;
		window.addEventListener('pointermove', move);
		window.addEventListener('pointerup', up);
		window.addEventListener('pointercancel', up);
	}

	function notify(msg: string) {
		toast = msg;
		setTimeout(() => {
			if (toast === msg) toast = null;
		}, 2200);
	}

	function toggleTheme() {
		const next = theme === 'light' ? 'dark' : 'light';
		theme = next;
		try {
			localStorage.setItem('urtk-theme', next);
		} catch {}
	}

	function firstFile(nodes: FileNode[]): FileNode | null {
		for (const n of nodes) {
			if (n.kind === 'file') return n;
			if (n.children) {
				const found = firstFile(n.children);
				if (found) return found;
			}
		}
		return null;
	}

	function handleSelection() {
		if (isLockedView) {
			selText = '';
			return;
		}
		const sel = window.getSelection();
		const text = sel?.toString().trim() ?? '';
		if (text.length < 4 || !sel || sel.rangeCount === 0) {
			selText = '';
			return;
		}
		const rect = sel.getRangeAt(0).getBoundingClientRect();
		selText = text.slice(0, 400);
		selSourceTab = activeTab;
		selX = Math.max(16, Math.min(window.innerWidth - 260, rect.left + rect.width / 2 - 115));
		selY = Math.max(60, rect.top - 46);
	}

	function handleExternalSelection(
		text: string,
		rect: { left: number; top: number; width: number; height: number } | null
	) {
		if (isLockedView) {
			selText = '';
			return;
		}
		const trimmed = text.trim();
		if (trimmed.length < 4 || !rect) {
			selText = '';
			return;
		}
		selText = trimmed.slice(0, 400);
		selSourceTab = activeTab;
		selX = Math.max(16, Math.min(window.innerWidth - 260, rect.left + rect.width / 2 - 115));
		selY = Math.max(60, rect.top - 46);
	}

	function addPinFromSelection() {
		if (isLockedView || !activeId || !selText) return;
		const id = `pin-${Date.now()}`;
		const pin: ReviewPin = {
			id,
			sourceTab: selSourceTab,
			quote: selText,
			note: '',
			tag: 'question',
			createdAt: new Date().toISOString()
		};
		pinsByShip = { ...pinsByShip, [activeId]: [pin, ...(pinsByShip[activeId] ?? [])] };
		selText = '';
		window.getSelection()?.removeAllRanges();
		editingPinId = id;
		sideTab = 'pinboard';
	}

	function jumpToPin(sourceTab: string, quote: string) {
		selectTab(sourceTab as MainTabId);
		const needle = quote.trim().slice(0, 60).toLowerCase();
		if (!needle) return;
		setTimeout(() => {
			const root = document.querySelector('.pane-scroll');
			if (!root) return;
			const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
			let node: Text | null;
			while ((node = walker.nextNode() as Text | null)) {
				const text = node.textContent ?? '';
				const idx = text.toLowerCase().indexOf(needle);
				if (idx !== -1) {
					const range = document.createRange();
					range.setStart(node, idx);
					range.setEnd(node, Math.min(text.length, idx + Math.min(needle.length, text.length - idx)));
					const sel = window.getSelection();
					sel?.removeAllRanges();
					sel?.addRange(range);
					node.parentElement?.scrollIntoView({ behavior: 'smooth', block: 'center' });
					break;
				}
			}
		}, 120);
	}

	function removePin(id: string) {
		if (!activeId) return;
		pinsByShip = {
			...pinsByShip,
			[activeId]: (pinsByShip[activeId] ?? []).filter((p) => p.id !== id)
		};
	}

	function updatePinNote(id: string, note: string) {
		if (!activeId) return;
		pinsByShip = {
			...pinsByShip,
			[activeId]: (pinsByShip[activeId] ?? []).map((p) => (p.id === id ? { ...p, note } : p))
		};
	}

	async function openShip(id: string) {
		const seq = ++shipLoadSeq;
		diffAbort?.abort();
		bomAbort?.abort();
		pastProjectsAbort?.abort();
		clearRejectTimer();

		loading = true;
		draftHydratedForId = null;
		if (draftSaveTimer) {
			clearTimeout(draftSaveTimer);
			draftSaveTimer = null;
		}
		activeId = id;
		selText = '';
		pendingOutcome = null;
		pendingReturnFirstPass = false;
		coverModalOpen = false;
		selectedPastReview = null;
		spacesModalOpen = false;
		rejectProgress = 0;

		try {
			const loaded = await adapter.loadShip(id);
			if (seq !== shipLoadSeq) return;
			const [past, rub, pcs, fl] = await Promise.all([
				adapter.loadPastProjects(loaded.makerId),
				adapter.loadRubric({ kind: loaded.kind, tier: loaded.tier, shipType: loaded.shipType }),
				adapter.loadPreChecks(id),
				adapter.loadFlags(id)
			]);
			if (seq !== shipLoadSeq) return;
			ship = loaded;
			pastProjects = past;
			rubric = rub;
			preChecks = pcs;
			flags = fl;
			selectedFile = firstFile(loaded.files);

			// Enrich with modular server-side past projects provider loaded via URTK_MODULES
			const gh = loaded.maker?.githubUsername || loaded.repoUrl?.match(/github\.com\/([^/]+)/i)?.[1] || '';
			const qs = new URLSearchParams();
			if (gh) qs.set('github', gh);
			if (loaded.maker?.slackId) qs.set('slackId', loaded.maker.slackId);
			if (loaded.makerName) qs.set('name', loaded.makerName);
			if (loaded.repoUrl) qs.set('excludeRepo', loaded.repoUrl);
			if ([...qs.keys()].length > 0) {
				const ctrl = new AbortController();
				pastProjectsAbort = ctrl;
				fetch(`/api/past-projects?${qs.toString()}`, { signal: ctrl.signal })
					.then((r) => (r.ok ? r.json() : []))
					.then((remote: PastProject[]) => {
						if (seq !== shipLoadSeq || activeId !== id || !Array.isArray(remote) || remote.length === 0) return;
						const seen = new Set(remote.map((p) => (p.repoUrl ?? p.id).toLowerCase().replace(/\/+$/, '')));
						const kept = past.filter((p) => !seen.has((p.repoUrl ?? p.id).toLowerCase().replace(/\/+$/, '')));
						pastProjects = [...remote, ...kept];
					})
					.catch(() => {});
			}

			const map: Record<string, boolean> = {};
			for (const c of loaded.initialChecks ?? []) map[c.rubricId] = c.passed;
			checks = map;

			const preferredTab = defaultReviewTab?.trim();
			const validPreferred =
				preferredTab &&
				(bottomTabs ?? DEFAULT_BOTTOM_TABS).some(
					(t) =>
						t.id === preferredTab &&
						t.visible !== false &&
						!(loaded.kind !== 'hardware' && t.hardwareOnly) &&
						!(loaded.kind === 'hardware' && t.softwareOnly)
				);
			activeTab = validPreferred ? preferredTab! : 'overview';
			overviewSubTab = 'journal';
			hwSubTab = 'viewer';
			liveDrcReport = null;
			liveErcReport = null;
			hwMounted = false;
			liveBomCsv = undefined;
			liveBomUrl = undefined;
			liveBomShipId = '';
			liveDiffCommits = [];
			liveDiffFiles = null;
			liveDiffFrom = undefined;
			liveDiffTo = undefined;
			liveDiffError = null;
			liveDiffShipId = '';
			editingDeflatePill = false;
			journalDeflates = {};
			editingJournalId = null;
			lapseModalEntry = null;
			descExpanded = false;
			makerFlyoutOpen = false;

			const latestReview =
				readonly || completedMode || secondPassMode ? loaded.pastReviews?.[0] : undefined;
			outcome = latestReview?.outcome ?? 'approved';
			deflateHours =
				latestReview &&
				latestReview.loggedHours !== undefined &&
				latestReview.approvedHours !== undefined &&
				latestReview.loggedHours > latestReview.approvedHours
					? String(Math.round((latestReview.loggedHours - latestReview.approvedHours) * 100) / 100)
					: '';
			deflationTags = [];
			deflationNote = latestReview?.deflationJustification ?? '';
			makerFeedback = latestReview?.noteToMaker ?? '';
			internalJustification = latestReview?.justification ?? '';
			technicalFeatures = '';
			holdForSecondPass =
				!readonly &&
				reviewerRole !== 'first_pass' &&
				!skipSecondPassQueue &&
				fl.some((f) => f.severity === 'high' && !f.resolvedAt);
			returnSeverity = 'medium';
			shipBaselineFingerprint = computeShipDraftFingerprint(loaded);
			baselineDraftJson = JSON.stringify(snapshotDraftValues());
			if (!readonly && !selfReviewBlocked) {
				restoreDraftForShip(loaded);
			}
		} catch (err) {
			if (seq === shipLoadSeq) {
				notify(err instanceof Error ? `Failed to load ship: ${err.message}` : 'Failed to load ship');
			}
		} finally {
			if (seq === shipLoadSeq) loading = false;
		}
	}

	function flushDraftNow() {
		if (!draftPendingSave || !ship || readonly || selfReviewBlocked || draftHydratedForId !== ship.id) {
			return;
		}
		draftPendingSave = false;
		const snap = snapshotDraftValues();
		const shipPins = pinsByShip[ship.id] ?? [];
		if (shipPins.length === 0 && JSON.stringify(snap) === baselineDraftJson) {
			clearReviewDraft(draftScope, ship.id);
			return;
		}
		writeReviewDraft(draftScope, ship.id, {
			fingerprint: shipBaselineFingerprint || computeShipDraftFingerprint(ship),
			...snap,
			pins: shipPins
		});
	}

	// Restore any matching draft when entering edit mode on /completed/[ship] (readonly true -> false).
	$effect(() => {
		const isReadOnly = readonly;
		const blocked = selfReviewBlocked;
		const currentShip = ship;
		if (currentShip && !isReadOnly && !blocked && draftHydratedForId !== currentShip.id) {
			restoreDraftForShip(currentShip);
		}
	});

	// Debounced local persistence for decision tab inputs and pinboard notes.
	$effect(() => {
		const currentShip = ship;
		const id = activeId;
		const scope = draftScope;
		const isReadOnly = readonly;
		const blocked = selfReviewBlocked;
		const hydrated = draftHydratedForId;
		const snap = {
			makerFeedback,
			internalJustification,
			technicalFeatures,
			deflateHours,
			deflationNote,
			deflationTags: [...deflationTags],
			holdForSecondPass,
			returnSeverity,
			outcome,
			journalDeflates: { ...journalDeflates }
		};
		const shipPins = id ? (pinsByShip[id] ?? []) : [];
		const baseJson = baselineDraftJson;
		const fp = shipBaselineFingerprint;

		if (!currentShip || !id || id !== currentShip.id || isReadOnly || blocked || hydrated !== id) {
			return;
		}
		draftPendingSave = true;
		if (draftSaveTimer) clearTimeout(draftSaveTimer);
		draftSaveTimer = setTimeout(() => {
			draftSaveTimer = null;
			draftPendingSave = false;
			if (shipPins.length === 0 && JSON.stringify(snap) === baseJson) {
				clearReviewDraft(scope, id);
				return;
			}
			writeReviewDraft(scope, id, {
				fingerprint: fp || computeShipDraftFingerprint(currentShip),
				...snap,
				pins: shipPins
			});
		}, 250);
	});

	onDestroy(() => {
		if (draftSaveTimer) {
			clearTimeout(draftSaveTimer);
			draftSaveTimer = null;
		}
		flushDraftNow();
	});

	let initialized = false;
	async function init() {
		if (initialized) return;
		initialized = true;
		if (defaultSidebarTab && visibleSidebarTabs.some((t) => t.id === defaultSidebarTab)) {
			sideTab = defaultSidebarTab;
			lastSideTab = defaultSidebarTab;
		} else if (sideTab && !visibleSidebarTabs.some((t) => t.id === sideTab)) {
			const fallbackSide = visibleSidebarTabs[0]?.id ?? null;
			sideTab = fallbackSide;
			if (fallbackSide) lastSideTab = fallbackSide;
		}
		try {
			if (initialShipId) {
				// Start opening the requested ship immediately instead of blocking on the full queue list.
				const shipTask = openShip(initialShipId);
				const queueTask = adapter
					.listQueue()
					.then((q) => {
						queue = q;
					})
					.catch((err) => {
						notify(err instanceof Error ? `Failed to load queue: ${err.message}` : 'Failed to load queue');
					});
				await Promise.all([shipTask, queueTask]);
			} else {
				queue = await adapter.listQueue();
				const startId = queue[0]?.id;
				if (startId) await openShip(startId);
				else loading = false;
			}
		} catch (err) {
			loading = false;
			notify(err instanceof Error ? `Failed to load queue: ${err.message}` : 'Failed to load queue');
		}
	}

	$effect(() => {
		if (typeof window === 'undefined') return;
		let saved: string | null = null;
		try {
			saved = localStorage.getItem('urtk-theme');
		} catch {}
		const mq = window.matchMedia('(prefers-color-scheme: dark)');
		if (saved === 'dark' || saved === 'light') {
			theme = saved;
		} else {
			theme = mq.matches ? 'dark' : 'light';
		}
		const onChange = (e: MediaQueryListEvent) => {
			let current: string | null = null;
			try {
				current = localStorage.getItem('urtk-theme');
			} catch {}
			if (current !== 'dark' && current !== 'light') {
				theme = e.matches ? 'dark' : 'light';
			}
		};
		mq.addEventListener('change', onChange);
		return () => mq.removeEventListener('change', onChange);
	});

	async function tryReclaimLock() {
		if (!ship || !adapter.claimShip || reclaimingLock) return;
		reclaimingLock = true;
		try {
			const res = await adapter.claimShip(ship.id);
			if (res.mine) {
				lastActivityAt = Date.now();
				lastHeartbeatAt = Date.now();
				lockLost = false;
				lockHolder = null;
				notify('Review lock reclaimed');
			} else {
				lockReason = 'taken';
				lockHolder = res.holder;
			}
		} catch {
			notify('Could not reach server to reclaim lock');
		} finally {
			reclaimingLock = false;
		}
	}

	$effect(() => {
		const shipId = ship?.id;
		const claimFn = adapter.claimShip;
		const releaseFn = adapter.releaseClaim;
		if (isLockedView || !shipId || !claimFn || typeof window === 'undefined') return;

		let cancelled = false;
		let acquiring = false;
		lockLost = false;
		lockHolder = null;
		lockReason = 'idle';
		lastActivityAt = Date.now();
		lastHeartbeatAt = Date.now();

		const acquire = async () => {
			if (acquiring) return;
			acquiring = true;
			try {
				const res = await claimFn(shipId);
				if (cancelled) return;
				if (!res.mine) {
					lockReason = 'taken';
					lockHolder = res.holder;
					lockLost = true;
				} else {
					lastHeartbeatAt = Date.now();
				}
			} catch {
				// network blip — retry on next tick
			} finally {
				acquiring = false;
			}
		};
		void acquire();

		const onActivity = () => {
			if (!lockLost) lastActivityAt = Date.now();
		};
		const events = ['pointerdown', 'keydown', 'scroll', 'wheel', 'touchstart'] as const;
		for (const ev of events) {
			window.addEventListener(ev, onActivity, { passive: true });
		}

		const safeRelease = () => {
			if (!releaseFn) return;
			Promise.resolve(releaseFn(shipId)).catch(() => {});
		};

		const timer = window.setInterval(() => {
			if (cancelled || lockLost) return;
			const now = Date.now();
			if (now - lastActivityAt >= LOCK_IDLE_MS) {
				lockReason = 'idle';
				lockHolder = null;
				lockLost = true;
				safeRelease();
				return;
			}
			if (now - lastHeartbeatAt >= LOCK_HEARTBEAT_MS) {
				void acquire();
			}
		}, 30_000);

		const onUnload = () => {
			if (!(lockLost && lockReason === 'taken')) {
				safeRelease();
			}
		};
		window.addEventListener('beforeunload', onUnload);

		return () => {
			cancelled = true;
			window.clearInterval(timer);
			for (const ev of events) {
				window.removeEventListener(ev, onActivity);
			}
			window.removeEventListener('beforeunload', onUnload);
			if (!(lockLost && lockReason === 'taken')) {
				safeRelease();
			}
		};
	});

	$effect(() => {
		if (!completedMode || !readonly || !ship) return;
		const latestReview = ship.pastReviews?.[0];
		if (!latestReview) return;
		outcome = latestReview.outcome;
		deflateHours =
			latestReview.loggedHours !== undefined &&
			latestReview.approvedHours !== undefined &&
			latestReview.loggedHours > latestReview.approvedHours
				? String(Math.round((latestReview.loggedHours - latestReview.approvedHours) * 100) / 100)
				: '';
		deflationNote = latestReview.deflationJustification ?? '';
		makerFeedback = latestReview.noteToMaker ?? '';
		internalJustification = latestReview.justification ?? '';
	});

	$effect(() => {
		if (typeof document !== 'undefined') document.documentElement.dataset.theme = theme;
	});

	$effect(() => {
		void init();
	});

	async function toggleCheck(item: RubricItem) {
		if (isLockedView || !ship) return;
		const shipId = ship.id;
		const prev = Boolean(checks[item.id]);
		const next = !prev;
		checks = { ...checks, [item.id]: next };
		try {
			await adapter.saveCheck(shipId, item.id, next);
		} catch (err) {
			if (ship?.id === shipId) {
				checks = { ...checks, [item.id]: prev };
			}
			notify(err instanceof Error ? `Failed to save check: ${err.message}` : 'Failed to save check');
		}
	}

	function toggleReasonTag(tag: DeflationReasonTag) {
		deflationTags = deflationTags.includes(tag)
			? deflationTags.filter((t) => t !== tag)
			: [...deflationTags, tag];
	}

	async function submitFlag() {
		if (isLockedView || !ship || !flagSummary.trim()) return;
		const shipId = ship.id;
		try {
			const created = await adapter.addFlag(shipId, {
				source: 'reviewer',
				kind: flagKind,
				severity: 'warn',
				summary: flagSummary.trim()
			});
			if (ship?.id !== shipId) return;
			flags = [created, ...flags];
			flagSummary = '';
			flagOpen = false;
			holdForSecondPass = true;
			notify('Flagged for second pass');
		} catch (err) {
			notify(err instanceof Error ? `Failed to add flag: ${err.message}` : 'Failed to add flag');
		}
	}

	function requestDecision(chosenOutcome: DecisionOutcome) {
		if (isLockedView || !ship || submitting) return;
		const finalOutcome: DecisionOutcome =
			chosenOutcome === 'approved' && hoursDeflated > 0
				? 'approved_with_hours_cut'
				: chosenOutcome;
		if (finalOutcome === 'approved_with_hours_cut' && !deflationNote.trim()) {
			sideTab = 'decision';
			shakeDecision = false;
			requestAnimationFrame(() => (shakeDecision = true));
			notify('Add a justification for deflated hours');
			return;
		}
		pendingOutcome = finalOutcome;
	}

	let selectedPastReview = $state<PastReviewEntry | null>(null);
	let makerFlyoutOpen = $state(false);
	let descExpanded = $state(false);
	let overviewSubTab = $state<'journal' | 'readme'>('journal');
	let hwSubTab = $state<'viewer' | 'checks'>('viewer');
	let hwCollapseSignal = $state(0);
	let hwOpenSignal = $state(0);
	let hwFocusSeq = 0;
	type HwCheckReport = {
		tool: string;
		passed: boolean;
		errors: number;
		warnings: number;
		violations: { severity: 'error' | 'warning' | 'info'; code: string; message: string; location?: string }[];
	};
	let liveDrcReport = $state<HwCheckReport | null>(null);
	let liveErcReport = $state<HwCheckReport | null>(null);
	let hwFocusRequest = $state<{
		id: number;
		xMm: number;
		yMm: number;
		layer?: string;
		path?: string;
		label: string;
		severity: 'error' | 'warning' | 'info';
	} | null>(null);

	function locateHardwareViolation(v: {
		code: string;
		message: string;
		severity: 'error' | 'warning' | 'info';
		location?: string;
	}) {
		const loc = v.location ?? '';
		const coord = loc.match(/\(\s*(-?\d+(?:\.\d+)?)\s*(?:mm)?\s*,\s*(-?\d+(?:\.\d+)?)\s*(?:mm)?\s*\)/i);
		const isFilePath = !coord && /[/.]/.test(loc) && !loc.includes('@');
		const xMm = coord ? Number(coord[1]) : 0;
		const yMm = coord ? Number(coord[2]) : 0;
		const layer = coord ? loc.split('@')[0]?.trim() || undefined : undefined;
		hwSubTab = 'viewer';
		hwFocusSeq++;
		hwFocusRequest = {
			id: hwFocusSeq,
			xMm,
			yMm,
			layer,
			path: isFilePath ? loc.trim() : undefined,
			label: `${v.code}: ${v.message}`,
			severity: v.severity
		};
	}
	let hwLeftOpen = $state(false);
	let hwMounted = $state(false);
	let liveBomCsv = $state<string | undefined>(undefined);
	let liveBomUrl = $state<string | undefined>(undefined);
	let liveBomShipId = '';
	let liveDiffCommits = $state<Array<{ sha: string; message: string; date?: string }>>([]);
	let liveDiffFrom = $state<string | undefined>(undefined);
	let liveDiffTo = $state<string | undefined>(undefined);
	let liveDiffLoading = $state(false);
	type LiveCheckItem = {
		id: string;
		title: string;
		summary: string;
		status: 'pass' | 'warn' | 'fail';
		targetTab: MainTabId;
		targetHwSubTab?: 'viewer' | 'checks';
	};
	let liveCheckGroups = $derived.by(() => {
		const groups: Array<{
			id: CheckGroupId;
			title: string;
			items: LiveCheckItem[];
			warns: number;
			fails: number;
		}> = [];

		if (ship?.kind === 'hardware') {
			const hwItems: LiveCheckItem[] = [];
			const erc = liveErcReport ?? ship.ercReport;
			if (erc) {
				const err = erc.errors ?? 0;
				const warn = erc.warnings ?? 0;
				const info = (erc.violations ?? []).filter((v) => v.severity === 'info').length;
				hwItems.push({
					id: 'live-erc',
					title: `ERC · ${erc.tool}`,
					summary: `${err} error${err === 1 ? '' : 's'}, ${warn} warning${warn === 1 ? '' : 's'}${info > 0 ? `, ${info} info` : ''}`,
					status: err > 0 ? 'fail' : warn > 0 ? 'warn' : 'pass',
					targetTab: 'hardware',
					targetHwSubTab: 'checks'
				});
			}
			const drc = liveDrcReport ?? ship.drcReport;
			if (drc) {
				const err = drc.errors ?? 0;
				const warn = drc.warnings ?? 0;
				const info = (drc.violations ?? []).filter((v) => v.severity === 'info').length;
				hwItems.push({
					id: 'live-drc',
					title: `DRC · ${drc.tool}`,
					summary: `${err} error${err === 1 ? '' : 's'}, ${warn} warning${warn === 1 ? '' : 's'}${info > 0 ? `, ${info} info` : ''}`,
					status: err > 0 ? 'fail' : warn > 0 ? 'warn' : 'pass',
					targetTab: 'hardware',
					targetHwSubTab: 'checks'
				});
			}
			if (hwItems.length > 0) {
				groups.push({
					id: 'hardware',
					title: 'Hardware',
					items: hwItems,
					warns: hwItems.filter((i) => i.status === 'warn').length,
					fails: hwItems.filter((i) => i.status === 'fail').length
				});
			}

			const parsedBom = liveBomCsv !== undefined ? parseBomCsv(liveBomCsv) : null;
			const bomRows = parsedBom ? parsedBom.items : ship.bom;
			const computed = bomRows.reduce((s, r) => s + (r.unitPrice ?? 0) * r.quantity, 0);
			const declared = ship.bomTotalDeclared;
			let bomStatus: 'pass' | 'warn' | 'fail' = 'pass';
			let bomSummary = `${bomRows.length} part${bomRows.length === 1 ? '' : 's'} · Computed $${computed.toFixed(2)}`;
			if (parsedBom?.broken) {
				bomStatus = 'warn';
				bomSummary = 'BOM.csv looks malformed — open BOM tab to map columns';
			} else if (declared !== undefined) {
				const diff = computed - declared;
				const formattedDiff = `${diff >= 0 ? '+' : '-'}$${Math.abs(diff).toFixed(2)}`;
				bomSummary = `Computed $${computed.toFixed(2)} vs declared $${declared.toFixed(2)} (${formattedDiff})`;
				if (Math.abs(diff) > 5) bomStatus = 'warn';
			}
			groups.push({
				id: 'bom',
				title: 'BOM & Costs',
				items: [
					{
						id: 'live-bom',
						title: parsedBom ? 'BOM.csv (live)' : 'Cost Match',
						summary: bomSummary,
						status: bomStatus,
						targetTab: 'bom'
					}
				],
				warns: bomStatus === 'warn' ? 1 : 0,
				fails: 0
			});
		}

		const repoItems: LiveCheckItem[] = [];
		if (liveDiffCommits.length > 0 || liveDiffFiles !== null) {
			const changed = liveDiffFiles?.length ?? 0;
			repoItems.push({
				id: 'live-diff',
				title: 'Git Diff',
				summary: `${liveDiffCommits.length} commit${liveDiffCommits.length === 1 ? '' : 's'} loaded · ${changed} file${changed === 1 ? '' : 's'} changed`,
				status: 'pass',
				targetTab: 'diff'
			});
		}
		repoItems.push({
			id: 'live-past',
			title: 'Past Projects',
			summary:
				pastProjects.length === 0
					? 'No other ships found for this maker'
					: `${pastProjects.length} prior ship${pastProjects.length === 1 ? '' : 's'} found`,
			status: 'pass',
			targetTab: 'history'
		});
		groups.push({
			id: 'repo',
			title: 'Repository & History',
			items: repoItems,
			warns: 0,
			fails: 0
		});

		return groups;
	});
	let liveChecksCount = $derived(liveCheckGroups.reduce((s, g) => s + g.items.length, 0));

	let liveDiffError = $state<string | null>(null);
	let liveDiffShipId = '';
	let failedPastCovers = $state<Record<string, boolean>>({});
	let spacesModalOpen = $state(false);
	let spacesTab = $state<'quickstart' | 'instance' | 'tips'>('quickstart');
	let spacesCopied = $state(false);

	function portalBody(node: HTMLElement) {
		document.body.appendChild(node);
		return {
			destroy() {
				node.remove();
			}
		};
	}

	function copySpacesCmd(cmd: string) {
		navigator.clipboard?.writeText(cmd).then(() => {
			spacesCopied = true;
			notify('Copied command to clipboard');
			setTimeout(() => {
				spacesCopied = false;
			}, 1600);
		}).catch(() => {});
	}

	function parseGitHubPatch(patch?: string): import('@urtk/types').DiffFile['hunks'] {
		if (!patch) return [];
		const out: import('@urtk/types').DiffFile['hunks'] = [];
		let oldLine = 0;
		let newLine = 0;
		for (const line of patch.split('\n')) {
			const hm = line.match(/^@@ -(\d+)(?:,\d+)? \+(\d+)(?:,\d+)? @@/);
			if (hm) {
				oldLine = Number.parseInt(hm[1], 10);
				newLine = Number.parseInt(hm[2], 10);
				out.push({ kind: 'hunk', content: line });
			} else if (line.startsWith('+')) {
				out.push({ kind: 'add', newLine: newLine++, content: line.slice(1) });
			} else if (line.startsWith('-')) {
				out.push({ kind: 'del', oldLine: oldLine++, content: line.slice(1) });
			} else {
				out.push({ kind: 'context', oldLine: oldLine++, newLine: newLine++, content: line.startsWith(' ') ? line.slice(1) : line });
			}
		}
		return out;
	}

	async function loadGitHubCompare(repoSlug: string, baseSha: string, headSha: string, expectedShipId?: string) {
		if (!SAFE_GH_SLUG_RE.test(repoSlug)) return;
		const safeBase = safeGitSha(baseSha);
		const safeHead = safeGitSha(headSha);
		if (!safeBase || !safeHead) return;
		const sid = expectedShipId ?? ship?.id;
		const seq = ++diffLoadSeq;
		diffAbort?.abort();
		const ctrl = new AbortController();
		diffAbort = ctrl;

		liveDiffLoading = true;
		liveDiffError = null;
		liveDiffFrom = safeBase;
		liveDiffTo = safeHead;
		try {
			const res = await fetch(
				`https://api.github.com/repos/${repoSlug}/compare/${safeBase}...${safeHead}`,
				{ signal: ctrl.signal }
			);
			if (seq !== diffLoadSeq || (sid && ship?.id !== sid)) return;
			if (!res.ok) {
				liveDiffError = `GitHub compare returned HTTP ${res.status}.`;
				liveDiffFiles = [];
				return;
			}
			const data = (await res.json()) as {
				files?: Array<{
					filename: string;
					status: string;
					additions: number;
					deletions: number;
					patch?: string;
				}>;
			};
			if (seq !== diffLoadSeq || (sid && ship?.id !== sid)) return;
			liveDiffFiles = (data.files ?? []).map((f) => ({
				path: f.filename,
				status:
					f.status === 'added'
						? 'added'
						: f.status === 'removed'
							? 'deleted'
							: f.status === 'renamed'
								? 'renamed'
								: 'modified',
				insertions: f.additions ?? 0,
				deletions: f.deletions ?? 0,
				hunks: parseGitHubPatch(f.patch)
			}));
		} catch (err) {
			if (ctrl.signal.aborted || seq !== diffLoadSeq || (sid && ship?.id !== sid)) return;
			liveDiffError = 'Failed to load diff from GitHub.';
			liveDiffFiles = [];
			void err;
		} finally {
			if (seq === diffLoadSeq && (!sid || ship?.id === sid)) {
				liveDiffLoading = false;
			}
		}
	}
	let hwRestoreLeftOnClose = false;
	let hwRestoreRightTab: SideTabId | null = null;
	let prevSideTab: SideTabId | null = null;
	let editingDeflatePill = $state(false);
	let deflatePillInput = $state('');

	function formatHoursPadded(hours: number): string {
		const totalMin = Math.max(0, Math.round(hours * 60));
		const h = Math.floor(totalMin / 60);
		const m = totalMin % 60;
		return `${String(h).padStart(2, '0')}h ${String(m).padStart(2, '0')}m`;
	}

	function openDeflatePill() {
		deflatePillInput = hoursDeflated > 0 ? formatHoursPadded(hoursDeflated) : '';
		editingDeflatePill = true;
	}

	function applyDeflatePill() {
		const parsed = parseHoursInput(deflatePillInput);
		if (parsed === null || parsed <= 0) {
			deflateHours = '';
		} else {
			const clamped = rawTotal > 0 ? Math.min(rawTotal, parsed) : parsed;
			deflateHours = String(Math.round(clamped * 100) / 100);
		}
		editingDeflatePill = false;
	}

	$effect(() => {
		if (activeTab === 'hardware' && ship?.kind === 'hardware') {
			hwMounted = true;
		}
		if (ship?.repoUrl && liveDiffShipId !== ship.id) {
			const sid = ship.id;
			liveDiffShipId = sid;
			const repoSlug = safeGithubRepoSlug(ship.repoUrl);
			if (repoSlug) {
				const prevSha = ship.previousShipCommitSha;
				const seq = ++diffLoadSeq;
				diffAbort?.abort();
				const ctrl = new AbortController();
				diffAbort = ctrl;
				liveDiffLoading = true;
				liveDiffError = null;
				fetch(`https://api.github.com/repos/${repoSlug}/commits?per_page=15`, {
					signal: ctrl.signal
				})
					.then((r) => (r.ok ? r.json() : []))
					.then(async (list: Array<{ sha: string; commit: { message: string; author?: { date?: string } } }>) => {
						if (ctrl.signal.aborted || seq !== diffLoadSeq || ship?.id !== sid) return;
						if (!Array.isArray(list) || list.length === 0) {
							liveDiffLoading = false;
							return;
						}
						liveDiffCommits = list.map((c) => ({
							sha: c.sha,
							message: c.commit.message.split('\n')[0] ?? c.sha.slice(0, 7),
							date: c.commit.author?.date
						}));
						const headSha = list[0].sha;
						const baseSha = prevSha && prevSha !== headSha ? prevSha : (list[Math.min(5, list.length - 1)]?.sha ?? headSha);
						await loadGitHubCompare(repoSlug, baseSha, headSha, sid);
					})
					.catch(() => {
						if (ctrl.signal.aborted || seq !== diffLoadSeq || ship?.id !== sid) return;
						liveDiffError = 'Failed to fetch commit history from GitHub.';
						liveDiffLoading = false;
					});
			}
		}
		if (activeTab === 'bom' && ship?.kind === 'hardware' && ship.repoUrl && liveBomShipId !== ship.id) {
			const sid = ship.id;
			liveBomShipId = sid;
			const repoSlug = safeGithubRepoSlug(ship.repoUrl);
			if (repoSlug) {
				bomAbort?.abort();
				const ctrl = new AbortController();
				bomAbort = ctrl;
				const ref = safeGitSha(ship.repoCommitSha) ?? 'main';
				const candidates = ['BOM/BOM.csv', 'BOM/bom.csv', 'bom.csv', 'BOM.csv'];
				(async () => {
					for (const p of candidates) {
						if (ctrl.signal.aborted || ship?.id !== sid) return;
						try {
							const res = await fetch(`https://raw.githubusercontent.com/${repoSlug}/${ref}/${p}`, {
								signal: ctrl.signal
							});
							if (res.ok) {
								const txt = await res.text();
								if (!ctrl.signal.aborted && ship?.id === sid && txt.trim()) {
									liveBomCsv = txt;
									liveBomUrl = `https://github.com/${repoSlug}/blob/${ref}/${p}`;
									break;
								}
							}
						} catch {}
					}
				})();
			}
		}
	});

	$effect(() => {
		const cur = sideTab;
		if (prevSideTab === null && cur !== null && activeTab === 'hardware' && hwSubTab === 'viewer') {
			if (hwLeftOpen) {
				hwRestoreLeftOnClose = true;
				hwRestoreRightTab = null;
				hwCollapseSignal++;
			}
		} else if (prevSideTab !== null && cur === null && activeTab === 'hardware' && hwSubTab === 'viewer') {
			if (hwRestoreLeftOnClose) {
				hwRestoreLeftOnClose = false;
				hwOpenSignal++;
			}
		}
		prevSideTab = cur;
	});
	let journalDeflates = $state<Record<string, number>>({});
	let editingJournalId = $state<string | null>(null);
	let journalDeflateInput = $state('');
	let lapseModalEntry = $state<JournalEntryItem | null>(null);
	let coverModalOpen = $state(false);

	function parseHoursInput(raw: string): number | null {
		const s = raw.trim().toLowerCase();
		if (!s) return null;
		// "3h 30m", "3h", "45m"
		const hm = s.match(/^(?:(\d+(?:\.\d+)?)\s*h)?\s*(?:(\d+(?:\.\d+)?)\s*m)?$/);
		if (hm && (hm[1] !== undefined || hm[2] !== undefined)) {
			const h = hm[1] ? Number.parseFloat(hm[1]) : 0;
			const m = hm[2] ? Number.parseFloat(hm[2]) : 0;
			return Number.isFinite(h + m / 60) ? h + m / 60 : null;
		}
		// "3:30"
		const colon = s.match(/^(\d+):(\d{1,2})$/);
		if (colon) {
			return Number.parseInt(colon[1], 10) + Number.parseInt(colon[2], 10) / 60;
		}
		// Plain decimal hours e.g. "3.5"
		const n = Number.parseFloat(s);
		return Number.isFinite(n) ? n : null;
	}

	function focusAndSelect(node: HTMLInputElement) {
		node.focus();
		node.select();
	}

	function openJournalDeflate(entry: JournalEntryItem) {
		editingJournalId = entry.id;
		const existingCut = journalDeflates[entry.id] ?? 0;
		const kept = Math.max(0, entry.hours - existingCut);
		journalDeflateInput = formatHours(kept);
	}

	function applyJournalDeflate(entry: JournalEntryItem) {
		const parsed = parseHoursInput(journalDeflateInput);
		const kept = parsed === null ? entry.hours : Math.max(0, Math.min(entry.hours, parsed));
		const cut = Math.max(0, Math.round((entry.hours - kept) * 100) / 100);
		const next = { ...journalDeflates };
		if (cut > 0) next[entry.id] = cut;
		else delete next[entry.id];
		journalDeflates = next;
		const totalCut = Object.values(next).reduce((sum, v) => sum + v, 0);
		deflateHours = totalCut > 0 ? String(Math.round(totalCut * 100) / 100) : '';
		editingJournalId = null;
	}

	let sortedJournalEntries = $derived.by(() => {
		const list = ship?.journalEntries ?? [];
		return [...list].sort((a, b) => {
			const ta = a.loggedAt ? new Date(a.loggedAt).getTime() : 0;
			const tb = b.loggedAt ? new Date(b.loggedAt).getTime() : 0;
			return ta - tb;
		});
	});

	function formatJournalDate(iso?: string): string {
		if (!iso) return 'Undated';
		const d = new Date(iso);
		if (Number.isNaN(d.getTime())) return iso;
		return d.toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' });
	}

	let groupedJournalEntries = $derived.by(() => {
		const groups: Array<{ key: string; label: string; entries: JournalEntryItem[] }> = [];
		const byKey = new Map<string, { key: string; label: string; entries: JournalEntryItem[] }>();
		for (const entry of sortedJournalEntries) {
			const label = formatJournalDate(entry.loggedAt);
			const key = label;
			let group = byKey.get(key);
			if (!group) {
				group = { key, label, entries: [] };
				byKey.set(key, group);
				groups.push(group);
			}
			group.entries.push(entry);
		}
		return groups;
	});
	let coverModalUrl = $state<string | null>(null);
	let coverModalAlt = $state('');
	let coverZoom = $state(1);
	let coverPanX = $state(0);
	let coverPanY = $state(0);
	let coverPanning = $state(false);
	let coverInstant = $state(false);
	let coverPointers = new Map<number, { x: number; y: number }>();
	let pinchStartDist = 0;
	let pinchStartZoom = 1;
	let panStartX = 0;
	let panStartY = 0;
	let panOriginX = 0;
	let panOriginY = 0;

	const COVER_MIN_ZOOM = 1;
	const COVER_MAX_ZOOM = 5;

	function openCoverModal(url: string, alt = '') {
		coverModalUrl = url;
		coverModalAlt = alt;
		coverModalOpen = true;
		resetCoverZoom();
	}

	function closeCoverModal() {
		coverModalOpen = false;
		coverPointers.clear();
		coverPanning = false;
		resetCoverZoom();
	}

	function resetCoverZoom() {
		coverInstant = false;
		coverZoom = 1;
		coverPanX = 0;
		coverPanY = 0;
	}

	function setCoverZoom(next: number, instant = false) {
		const clamped = Math.max(COVER_MIN_ZOOM, Math.min(COVER_MAX_ZOOM, next));
		coverInstant = instant;
		coverZoom = clamped;
		if (clamped <= 1.001) {
			coverPanX = 0;
			coverPanY = 0;
		}
	}

	function coverWheel(node: HTMLElement) {
		const onWheel = (e: WheelEvent) => {
			e.preventDefault();
			const factor = e.ctrlKey ? 0.014 : 0.003;
			const delta = -e.deltaY * factor * Math.max(1, coverZoom * 0.7);
			setCoverZoom(coverZoom + delta, true);
		};
		node.addEventListener('wheel', onWheel, { passive: false });
		return {
			destroy() {
				node.removeEventListener('wheel', onWheel);
			}
		};
	}

	function handleCoverPointerDown(e: PointerEvent) {
		if (e.button !== 0 && e.pointerType === 'mouse') return;
		(e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
		coverPointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
		if (coverPointers.size === 2) {
			const [a, b] = Array.from(coverPointers.values());
			pinchStartDist = Math.hypot(b.x - a.x, b.y - a.y) || 1;
			pinchStartZoom = coverZoom;
			coverPanning = false;
			coverInstant = true;
		} else if (coverPointers.size === 1 && coverZoom > 1) {
			coverPanning = true;
			coverInstant = true;
			panStartX = e.clientX;
			panStartY = e.clientY;
			panOriginX = coverPanX;
			panOriginY = coverPanY;
		}
	}

	function handleCoverPointerMove(e: PointerEvent) {
		if (!coverPointers.has(e.pointerId)) return;
		coverPointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
		if (coverPointers.size === 2) {
			const [a, b] = Array.from(coverPointers.values());
			const dist = Math.hypot(b.x - a.x, b.y - a.y);
			setCoverZoom(pinchStartZoom * (dist / (pinchStartDist || 1)), true);
		} else if (coverPanning && coverZoom > 1) {
			coverInstant = true;
			coverPanX = panOriginX + (e.clientX - panStartX);
			coverPanY = panOriginY + (e.clientY - panStartY);
		}
	}

	function handleCoverPointerUp(e: PointerEvent) {
		coverPointers.delete(e.pointerId);
		if (coverPointers.size < 2) pinchStartDist = 0;
		if (coverPointers.size === 0) coverPanning = false;
	}

	function handleCoverDoubleClick() {
		if (coverZoom > 1.05) resetCoverZoom();
		else setCoverZoom(2.2);
	}

	function pastOutcomeLabel(r: PastReviewEntry): string {
		if (r.pass === 'sent_back') return 'To 1st pass';
		if (r.outcome === 'approved') return 'Approved';
		if (r.outcome === 'approved_with_hours_cut') return 'Hours cut';
		if (r.outcome === 'changes_requested') return 'Returned';
		return 'Rejected';
	}

	function pastPassLabel(pass?: PastReviewEntry['pass']): string | null {
		if (pass === 'first_pass') return '1st pass';
		if (pass === 'second_pass') return '2nd pass';
		if (pass === 'sent_back') return 'Sent to 1st pass';
		return null;
	}

	function pastOutcomeTone(r: PastReviewEntry): 'ok' | 'warn' | 'danger' | 'info' {
		if (r.pass === 'sent_back') return 'info';
		if (r.outcome === 'approved') return 'ok';
		if (r.outcome === 'approved_with_hours_cut' || r.outcome === 'changes_requested') return 'warn';
		return 'danger';
	}

	function pastInitials(name: string): string {
		const parts = name.trim().split(/\s+/).filter(Boolean);
		if (parts.length === 0) return '?';
		if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
		return `${parts[0][0]}${parts[parts.length - 1][0]}`.toUpperCase();
	}

	function pastAvatarHue(name: string): number {
		let h = 0;
		for (let i = 0; i < name.length; i++) h = (h * 31 + name.charCodeAt(i)) % 360;
		return h;
	}

	function formatReviewDateTime(iso: string): string {
		const d = new Date(iso);
		if (Number.isNaN(d.getTime())) return iso;
		const date = d.toLocaleDateString('en-US', {
			month: 'short',
			day: 'numeric',
			year: 'numeric'
		});
		const time = d.toLocaleTimeString('en-US', {
			hour: 'numeric',
			minute: '2-digit'
		});
		return `${date} · ${time}`;
	}

	function pastHoursCut(r: PastReviewEntry): number {
		if (r.outcome !== 'approved_with_hours_cut') return 0;
		if (r.loggedHours === undefined || r.approvedHours === undefined) return 0;
		return Math.max(0, r.loggedHours - r.approvedHours);
	}

	function cancelPendingDecision() {
		pendingOutcome = null;
		pendingReturnFirstPass = false;
	}

	async function confirmPendingDecision() {
		if (!pendingOutcome) return;
		const chosen = pendingOutcome;
		pendingOutcome = null;
		pendingReturnFirstPass = false;
		await submit(chosen);
	}

	async function submit(chosenOutcome?: DecisionOutcome) {
		if (isLockedView || !ship || submitting) return;
		const finalOutcome: DecisionOutcome =
			chosenOutcome === 'approved' && hoursDeflated > 0
				? 'approved_with_hours_cut'
				: (chosenOutcome ?? outcome);
		outcome = finalOutcome;
		if (finalOutcome === 'approved_with_hours_cut' && !deflationNote.trim()) {
			sideTab = 'decision';
			shakeDecision = false;
			requestAnimationFrame(() => (shakeDecision = true));
			notify('Add a justification for deflated hours');
			return;
		}
		submitting = true;
		try {
			await adapter.submitDecision(ship.id, {
				outcome: finalOutcome,
				returnSeverity: finalOutcome === 'changes_requested' ? returnSeverity : undefined,
				approvedHours:
					finalOutcome === 'approved' || finalOutcome === 'approved_with_hours_cut'
						? approvedNum
						: undefined,
				deflationReasonTags: finalOutcome === 'approved_with_hours_cut' ? deflationTags : [],
				deflationNote:
					finalOutcome === 'approved_with_hours_cut' ? deflationNote.trim() || undefined : undefined,
				makerFeedback: makerFeedback.trim(),
				internalNote: internalJustification.trim() || undefined,
				technicalFeatures: technicalFeatures.trim() || undefined,
				holdForSecondPass:
					!secondPassMode && reviewerRole !== 'first_pass' && !skipSecondPassQueue
						? holdForSecondPass
						: false
			});
			clearReviewDraft(draftScope, ship.id);
			if (draftSaveTimer) {
				clearTimeout(draftSaveTimer);
				draftSaveTimer = null;
			}
			baselineDraftJson = JSON.stringify(snapshotDraftValues());
			notify(`Saved: ${finalOutcome.replaceAll('_', ' ')}`);
			if (completedMode && ship) {
				const savedApproved =
					finalOutcome === 'approved' || finalOutcome === 'approved_with_hours_cut'
						? approvedNum
						: undefined;
				const existingReviews = ship.pastReviews ?? [];
				const prev = existingReviews[0];
				if (prev) {
					ship = {
						...ship,
						pastReviews: [
							{
								...prev,
								outcome: finalOutcome,
								approvedHours: savedApproved,
								noteToMaker: makerFeedback.trim(),
								justification: internalJustification.trim() || undefined,
								deflationJustification:
									finalOutcome === 'approved_with_hours_cut'
										? deflationNote.trim() || undefined
										: undefined,
								reviewedAt: new Date().toISOString()
							},
							...existingReviews.slice(1)
						]
					};
				}
				onDecisionSaved?.({
					outcome: finalOutcome,
					makerFeedback: makerFeedback.trim(),
					approvedHours: savedApproved
				});
			}
		} catch (err) {
			notify(err instanceof Error ? `Failed to save decision: ${err.message}` : 'Failed to save decision');
		} finally {
			submitting = false;
		}
	}

	let returningToFirstPass = $state(false);
	let pendingReturnFirstPass = $state(false);
	function requestReturnToFirstPass() {
		if (!ship || !onReturnToFirstPass || returningToFirstPass || submitting || isLockedView) return;
		pendingReturnFirstPass = true;
	}
	function cancelReturnToFirstPass() {
		pendingReturnFirstPass = false;
	}
	async function confirmReturnToFirstPass() {
		if (!ship || !onReturnToFirstPass || returningToFirstPass || submitting || isLockedView) return;
		pendingReturnFirstPass = false;
		returningToFirstPass = true;
		try {
			await onReturnToFirstPass(ship.id);
			clearReviewDraft(draftScope, ship.id);
			if (draftSaveTimer) {
				clearTimeout(draftSaveTimer);
				draftSaveTimer = null;
			}
		} catch (err) {
			notify(err instanceof Error ? err.message : 'Failed to return ship to 1st pass');
		} finally {
			returningToFirstPass = false;
		}
	}

	function startRejectDrag(e: PointerEvent) {
		if (e.button !== 0 || submitting || !rejectTrackEl) return;
		e.preventDefault();
		const rect = rejectTrackEl.getBoundingClientRect();
		const knobSize = 26;
		const maxX = Math.max(1, rect.width - knobSize - 8);
		const startClientX = e.clientX;
		const startOffset = rejectProgress * maxX;
		rejectDragging = true;

		const move = (ev: PointerEvent) => {
			const next = Math.max(0, Math.min(maxX, startOffset + (ev.clientX - startClientX)));
			rejectProgress = next / maxX;
		};
		const cleanupReject = () => {
			window.removeEventListener('pointermove', move);
			window.removeEventListener('pointerup', up);
			window.removeEventListener('pointercancel', cancel);
			if (activeRejectCleanup === cleanupReject) activeRejectCleanup = null;
		};
		const cancel = () => {
			cleanupReject();
			rejectDragging = false;
			rejectProgress = 0;
		};
		const up = () => {
			cleanupReject();
			rejectDragging = false;
			if (rejectProgress > 0.5) {
				rejectProgress = 1;
				clearRejectTimer();
				rejectTimer = setTimeout(() => {
					rejectTimer = null;
					requestDecision('rejected');
					rejectProgress = 0;
				}, 320);
			} else {
				rejectProgress = 0;
			}
		};
		activeRejectCleanup?.();
		activeRejectCleanup = cleanupReject;
		window.addEventListener('pointermove', move);
		window.addEventListener('pointerup', up);
		window.addEventListener('pointercancel', cancel);
	}

	function stepShip(delta: number) {
		const target = queue[currentIndex + delta];
		if (target) void openShip(target.id);
	}

	function findNextShipId(): string | null {
		const curId = ship?.id ?? initialShipId;
		if (queue.length === 0) return null;
		if (currentIndex >= 0) {
			for (let i = currentIndex + 1; i < queue.length; i++) {
				if (queue[i].id !== curId) return queue[i].id;
			}
			return null;
		}
		return queue.find((item) => item.id !== curId)?.id ?? null;
	}

	function skipSelfReviewShip() {
		const nextId = findNextShipId();
		if (onSkipShip) {
			onSkipShip(nextId);
			return;
		}
		if (nextId) {
			void openShip(nextId);
		} else if (typeof window !== 'undefined') {
			window.location.href = '/queue';
		}
	}

	function formatComboFromEvent(e: KeyboardEvent): string | null {
		if (['Shift', 'Control', 'Meta', 'Alt', 'CapsLock', 'Tab'].includes(e.key)) return null;
		const parts: string[] = [];
		if (e.metaKey || e.ctrlKey) parts.push('Mod');
		if (e.altKey) parts.push('Alt');
		if (e.shiftKey) parts.push('Shift');
		const key = e.key === ' ' ? 'Space' : e.key.length === 1 ? e.key.toUpperCase() : e.key;
		parts.push(key);
		return parts.join('+');
	}

	function bindingFor(id: string, fallback: string): string {
		return (shortcuts?.[id] ?? fallback).trim().toUpperCase();
	}

	let isMacPlatform = $derived(
		typeof navigator !== 'undefined' &&
			/mac|iphone|ipad|ipod/i.test(navigator.platform || navigator.userAgent)
	);
	function formatShortcutHint(combo: string): string {
		const parts = combo
			.split('+')
			.map((p) => p.trim())
			.filter(Boolean);
		if (isMacPlatform) {
			return parts
				.map((p) => {
					const u = p.toUpperCase();
					if (u === 'MOD' || u === 'CMD' || u === 'META') return '⌘';
					if (u === 'ALT' || u === 'OPTION') return '⌥';
					if (u === 'SHIFT') return '⇧';
					if (u === 'CTRL' || u === 'CONTROL') return '⌃';
					if (u === 'ENTER') return '↵';
					if (u === 'BACKSPACE') return '⌫';
					return u.length === 1 ? u : p;
				})
				.join('');
		}
		return parts
			.map((p) => {
				const u = p.toUpperCase();
				if (u === 'MOD') return 'Ctrl';
				return u.length === 1 ? u : p.charAt(0).toUpperCase() + p.slice(1).toLowerCase();
			})
			.join('+');
	}
	let approveHint = $derived(formatShortcutHint(shortcuts?.decision_approve ?? 'Mod+Alt+Enter'));
	let returnHint = $derived(formatShortcutHint(shortcuts?.decision_return ?? 'Mod+Alt+Backspace'));
	let rejectHint = $derived(formatShortcutHint(shortcuts?.decision_reject ?? 'Mod+Alt+R'));
	let sendBackHint = $derived(
		formatShortcutHint(shortcuts?.decision_return_first_pass ?? 'Mod+Alt+Shift+Backspace')
	);

	function handleKey(e: KeyboardEvent) {
		if (e.ctrlKey && e.key === 'Escape') {
			e.preventDefault();
			const backEl = document.querySelector<HTMLAnchorElement>('header.actionbar a.back');
			if (backEl) {
				backEl.click();
			} else if (typeof window !== 'undefined') {
				window.location.href = safeHref(backHref) ?? '/queue';
			}
			return;
		}
		if (selfReviewBlocked && !completedMode) return;
		if (spacesModalOpen) {
			if (e.key === 'Escape') {
				e.preventDefault();
				spacesModalOpen = false;
			}
			return;
		}
		if (coverModalOpen) {
			if (e.key === 'Escape') {
				e.preventDefault();
				closeCoverModal();
			} else if (e.key === '+' || e.key === '=') {
				e.preventDefault();
				setCoverZoom(coverZoom + 0.35);
			} else if (e.key === '-') {
				e.preventDefault();
				setCoverZoom(coverZoom - 0.35);
			} else if (e.key === '0') {
				e.preventDefault();
				resetCoverZoom();
			}
			return;
		}
		if (lapseModalEntry) {
			if (e.key === 'Escape') {
				e.preventDefault();
				lapseModalEntry = null;
			}
			return;
		}
		if (editingJournalId) {
			if (e.key === 'Escape') {
				e.preventDefault();
				editingJournalId = null;
			}
			return;
		}
		if (makerFlyoutOpen) {
			if (e.key === 'Escape') {
				e.preventDefault();
				makerFlyoutOpen = false;
			}
			return;
		}
		if (selectedPastReview) {
			if (e.key === 'Escape') {
				e.preventDefault();
				selectedPastReview = null;
			}
			return;
		}
		if (pendingReturnFirstPass) {
			if (e.key === 'Escape') {
				e.preventDefault();
				cancelReturnToFirstPass();
			} else if (e.key === 'Enter') {
				e.preventDefault();
				void confirmReturnToFirstPass();
			}
			return;
		}
		if (pendingOutcome) {
			if (e.key === 'Escape') {
				e.preventDefault();
				cancelPendingDecision();
			} else if (e.key === 'Enter') {
				e.preventDefault();
				void confirmPendingDecision();
			}
			return;
		}
		const target = e.target as HTMLElement | null;
		const typing = Boolean(target && (['INPUT', 'TEXTAREA', 'SELECT'].includes(target.tagName) || target.isContentEditable));
		const combo = formatComboFromEvent(e)?.toUpperCase() ?? null;
		if (!combo) return;

		// Decision chords work even when focused in decision notes (⌘⌥ on Mac, Ctrl+Alt on Win/Linux)
		if (!isLockedView) {
			if (combo === bindingFor('decision_approve', 'Mod+Alt+Enter')) {
				e.preventDefault();
				const approveBtn = document.querySelector<HTMLButtonElement>('.btn-approve');
				approveBtn?.focus();
				return;
			}
			if (combo === bindingFor('decision_return', 'Mod+Alt+Backspace')) {
				e.preventDefault();
				if (!submitting) requestDecision('changes_requested');
				return;
			}
			if (combo === bindingFor('decision_reject', 'Mod+Alt+R')) {
				e.preventDefault();
				if (!submitting) requestDecision('rejected');
				return;
			}
			if (
				secondPassMode &&
				onReturnToFirstPass &&
				combo === bindingFor('decision_return_first_pass', 'Mod+Alt+Shift+Backspace')
			) {
				e.preventDefault();
				if (!submitting && !returningToFirstPass) requestReturnToFirstPass();
				return;
			}
		}

		// Ship prev / next navigation (Alt+ArrowLeft / Alt+ArrowRight by default)
		if (!isLockedView && combo === bindingFor('nav_next_ship', 'Alt+ArrowRight')) {
			e.preventDefault();
			stepShip(1);
			return;
		}
		if (!isLockedView && combo === bindingFor('nav_prev_ship', 'Alt+ArrowLeft')) {
			e.preventDefault();
			stepShip(-1);
			return;
		}

		if (typing) return;

		// Sub-tab shortcuts (Alt+1, Alt+2, ... on tabs that have their own inner tab switcher)
		if (e.altKey && !e.ctrlKey && !e.metaKey && !e.shiftKey) {
			const digitMatch = /^Digit([1-9])$/.exec(e.code);
			if (digitMatch) {
				const slot = Number(digitMatch[1]);
				if (activeTab === 'overview') {
					if (slot === 1) {
						e.preventDefault();
						overviewSubTab = 'journal';
						return;
					}
					if (slot === 2) {
						e.preventDefault();
						overviewSubTab = 'readme';
						return;
					}
				} else if (activeTab === 'hardware') {
					if (slot === 1) {
						e.preventDefault();
						hwSubTab = 'viewer';
						return;
					}
					if (slot === 2) {
						e.preventDefault();
						hwSubTab = 'checks';
						return;
					}
				}
			}
		}

		// Positional bottom tab shortcuts (1-7 match visible tabs left-to-right, plus 8-9 for custom tabs)
		for (let slot = 1; slot <= 9; slot++) {
			const fallback = String(slot);
			const bound = bindingFor(`tab_slot_${slot}`, fallback);
			if (combo === bound) {
				const targetTab = availableTabs[slot - 1];
				if (targetTab) {
					e.preventDefault();
					activeTab = targetTab.id;
				}
				return;
			}
		}

		// Sidebar tab toggles (rebound keys replace default letter bindings)
		const sideBindings: Array<[string, string, string]> = [
			['side_decision', 'D', 'decision'],
			['side_pinboard', 'P', 'pinboard'],
			['side_checks', 'F', 'checks'],
			['side_checklist', 'C', 'checklist'],
			['side_reviews', 'H', 'reviews']
		];
		const overriddenSideIds = new Set(sideBindings.map(([, , sideId]) => sideId));
		for (const [id, def, sideId] of sideBindings) {
			if (combo === bindingFor(id, def)) {
				if (visibleSidebarTabs.some((t) => t.id === sideId)) {
					e.preventDefault();
					toggleSide(sideId);
				}
				return;
			}
		}

		const keyLower = e.key.toLowerCase();
		const matchedSide = visibleSidebarTabs.find(
			(t) => !overriddenSideIds.has(t.id) && t.shortcut?.toLowerCase() === keyLower
		);
		if (matchedSide) {
			toggleSide(matchedSide.id);
		} else if (
			(combo === bindingFor('global_escape', 'Escape') || e.key === 'Escape') &&
			sideTab
		) {
			sideTab = null;
		}
	}
</script>

<svelte:window
	onkeydown={handleKey}
	onresize={() => measureTabs(false)}
	onclick={() => {
		if (makerFlyoutOpen) makerFlyoutOpen = false;
		if (editingJournalId) editingJournalId = null;
	}}
/>

<div class="app">
	<!-- Minimal calm top action bar -->
	<header class="actionbar">
		<div class="ab-left">
			<a class="back t-press icon-inline" href={safeHref(backHref) ?? '/queue'}>
				<ArrowLeft size={14} weight="bold" />
				<span>{backLabel}</span>
			</a>
			<span class="divider"></span>
			{#if selfReviewBlocked && !completedMode}
				<span class="ro-pill">
					<LockSimple size={11} weight="bold" />
					<span>Self-review blocked</span>
				</span>
			{:else if secondPassMode}
				<span class="ro-pill is-sp">
					<span>2nd pass</span>
				</span>
			{:else if readonly || completedMode}
				<span class="ro-pill" class:is-editing={completedMode && !readonly}>
					<LockSimple size={11} weight="bold" />
					<span>{readonly ? 'Read-only' : 'Editing'}</span>
				</span>
				{#if readonlyStatus}
					<span
						class="ro-status"
						class:is-ok={/approve/i.test(readonlyStatus)}
						class:is-warn={/return|pending/i.test(readonlyStatus)}
						class:is-danger={/reject/i.test(readonlyStatus)}
					>
						{readonlyStatus}
					</span>
				{/if}
			{:else}
				<span class="pos num">
					<strong>{currentIndex >= 0 ? currentIndex + 1 : 0}</strong> / {queue.length}
				</span>
				<div class="pager">
					<button type="button" class="t-press-icon" disabled={!hasPrev} onclick={() => stepShip(-1)} title="Previous (K)" aria-label="Previous submission">
						<CaretLeft size={14} weight="bold" />
					</button>
					<button type="button" class="t-press-icon" disabled={!hasNext} onclick={() => stepShip(1)} title="Next (J)" aria-label="Next submission">
						<CaretRight size={14} weight="bold" />
					</button>
				</div>
			{/if}
			{#if activeTab !== 'overview' && ship}
				{@const abCover = safeHref(ship.coverImageUrl ?? ship.screenshots?.[0])}
				{@const abMaker = ship.maker?.fullName ?? ship.makerName}
				<span class="divider"></span>
				<button
					type="button"
					class="ab-project"
					onclick={() => selectTab('overview')}
					title="Back to Overview"
				>
					{#if abCover}
						<img class="ab-project-cover" src={abCover} alt="" />
					{/if}
					<span class="ab-project-text">
						<span class="ab-project-title">{ship.projectName}</span>
						<span class="ab-project-maker">{abMaker}</span>
					</span>
				</button>
			{/if}
		</div>

		<div class="ab-center">
			{#if goal}
				<div
					class="goal-bar"
					role="progressbar"
					aria-label={goal.label}
					aria-valuemin={0}
					aria-valuemax={goal.target}
					aria-valuenow={Math.min(goal.current, goal.target)}
					title="{goal.label}: {goal.current} of {goal.target}{goal.unit ? ` ${goal.unit}` : ''}"
				>
					<span class="goal-head">
						<span class="goal-lbl">{goal.label}</span>
						<span class="goal-num num"><strong>{goal.current}</strong> / {goal.target}</span>
					</span>
					<span class="goal-track" aria-hidden="true">
						<span class="goal-fill" class:done={goalPct >= 100} style="width: {goalPct}%"></span>
					</span>
				</div>
			{/if}
		</div>

		<div class="ab-right">
			{#if (readonly || completedMode) && readonlyHeaderAction && ship}
				{@render readonlyHeaderAction(ship)}
			{/if}
			<button
				type="button"
				class="icon-btn t-press-icon"
				onclick={toggleTheme}
				title="Toggle light/dark"
				aria-label="Toggle light/dark theme"
			>
				{#if theme === 'light'}
					<Moon size={15} weight="regular" />
				{:else}
					<Sun size={15} weight="regular" />
				{/if}
			</button>
			<a
				href={safeHref(settingsHref) ?? '/settings'}
				class="pfp-btn t-press-icon"
				aria-label="Settings"
				title="Settings"
			>
				{#if safeHref(reviewerAvatarUrl)}
					<img class="pfp-img" src={safeHref(reviewerAvatarUrl)} alt="" />
				{:else}
					<span class="pfp-fallback" style="--hue: {pastAvatarHue(reviewerName)}">
						{pastInitials(reviewerName)}
					</span>
				{/if}
			</a>
		</div>
	</header>

	<div
		class="workbench"
		class:drawer-open={sideTab !== null || dragOffsetX !== null}
		class:is-dragging={dragging}
		class:is-redocking={floatingTab !== null}
		style="--drawer-w: {Math.max(0, Math.min(DRAWER_W, effectiveDrawerW))}px; --drawer-tx: {DRAWER_W - effectiveDrawerW}px;"
	>
		<!-- Spacious main tabbed content (expands to ~100% when sidebar is collapsed) -->
		<main class="main-col" class:is-hidden-by-pb={pinboardDetached && Boolean(ship)}>
			{#if loading || !ship}
				<div class="rw-sk" aria-busy="true" aria-label="Loading submission">
					<div class="rw-sk-body">
						<div class="rw-sk-head">
							<span class="rw-sk-bar rw-sk-cover"></span>
							<div class="rw-sk-head-info">
								<div class="rw-sk-title-row">
									<span class="rw-sk-bar rw-sk-title"></span>
									<span class="rw-sk-bar rw-sk-chip"></span>
									<span class="rw-sk-bar rw-sk-chip is-sm"></span>
								</div>
								<span class="rw-sk-bar rw-sk-line"></span>
								<span class="rw-sk-bar rw-sk-line is-short"></span>
								<div class="rw-sk-meta-row">
									<span class="rw-sk-bar rw-sk-maker"></span>
									<span class="rw-sk-bar rw-sk-link"></span>
									<span class="rw-sk-bar rw-sk-link"></span>
								</div>
							</div>
						</div>
						<div class="rw-sk-subtabs">
							<span class="rw-sk-bar rw-sk-pill"></span>
							<span class="rw-sk-bar rw-sk-pill is-alt"></span>
						</div>
						{#each [0, 1] as ji (ji)}
							<div class="rw-sk-tray">
								<div class="rw-sk-tray-head">
									<span class="rw-sk-bar rw-sk-date"></span>
									<span class="rw-sk-bar rw-sk-hrs"></span>
								</div>
								<div class="rw-sk-tray-body">
									<span class="rw-sk-bar rw-sk-line"></span>
									<span class="rw-sk-bar rw-sk-line" style="width: {ji === 0 ? '86%' : '74%'}"></span>
									<span class="rw-sk-bar rw-sk-line is-short"></span>
								</div>
							</div>
						{/each}
					</div>
					<div class="rw-sk-dock">
						<span class="rw-sk-bar rw-sk-dock-pill"></span>
					</div>
				</div>
			{:else}
				<!-- svelte-ignore a11y_no_noninteractive_element_interactions -->
				<div class="tabs-dock" data-tour="rw-tabs">
					<nav
						class="tabs"
						class:is-dragging={tabDragging}
						bind:this={tabEl}
						onpointerdown={handleTabPointerDown}
					>
						{#if tabInd.ready}
							<span
								class="tab-ind"
								class:dragging={tabDragging}
								style="transform: translate3d({tabPosLeft}px, 0, 0) scaleX({tabStretchX}) scaleY({tabStretchY}); width: {tabPosWidth}px;"
								aria-hidden="true"
							></span>
						{/if}
						{#each availableTabs as t (t.id)}
							<button
								type="button"
								data-tab-id={t.id}
								class:active={tabDragging ? tabHoverId === t.id : activeTab === t.id}
								onclick={() => selectTab(t.id)}
							>
								<span>{t.label}</span>
								{#if t.count !== undefined}
									<span class="tab-num num">{t.count}</span>
								{/if}
							</button>
						{/each}
					</nav>
				</div>

				<!-- svelte-ignore a11y_no_noninteractive_element_interactions -->
			<div
				class="pane-scroll"
				class:hw-flush={activeTab === 'hardware' || activeTab === 'diff' || (activeTab === 'code' && Boolean(ship.repoUrl?.includes('github.com/')))}
				role="region"
				aria-label="Evidence viewer"
				onmouseup={handleSelection}
			>
				{#if hwMounted && ship.kind === 'hardware'}
					{@const activeDrc = liveDrcReport ?? ship.drcReport}
					{@const activeErc = liveErcReport ?? ship.ercReport}
					{@const drcCount = (activeDrc?.errors ?? 0) + (activeDrc?.warnings ?? 0)}
					{@const ercCount = (activeErc?.errors ?? 0) + (activeErc?.warnings ?? 0)}
					{@const hwIssues = drcCount + ercCount}
					<div class="hw-keepalive" hidden={activeTab !== 'hardware'}>
						<div class="hw-stack is-viewer">
							<HardwarePreviewSlot
								cadFiles={ship.cadFiles}
								pcbFiles={ship.pcbFiles}
								repoUrl={ship.repoUrl}
								repoCommitSha={ship.repoCommitSha}
								pane={hwSubTab}
								collapseSignal={hwCollapseSignal}
								openSignal={hwOpenSignal}
								focusRequest={hwFocusRequest}
								onTextSelect={handleExternalSelection}
								onLiveChecks={(drc, erc) => {
									liveDrcReport = drc;
									liveErcReport = erc;
								}}
								onSidebarChange={(open) => {
									hwLeftOpen = open;
									if (open && sideTab !== null) {
										hwRestoreRightTab = sideTab;
										hwRestoreLeftOnClose = false;
										sideTab = null;
									} else if (!open && hwRestoreRightTab !== null && sideTab === null) {
										const restore = hwRestoreRightTab;
										hwRestoreRightTab = null;
										sideTab = restore;
									}
								}}
							>
								{#snippet headerLeft()}
									<PillSwitcher
										ariaLabel="Hardware view"
										options={[
											{ id: 'viewer', label: 'Files & CAD' },
											{
												id: 'checks',
												label: hwIssues > 0 ? `DRC & ERC (${hwIssues})` : 'DRC & ERC'
											}
										]}
										bind:value={hwSubTab}
									/>
								{/snippet}
								{#snippet checks()}
									<div class="two-col">
										<DrcReportViewer
											title="DRC Report"
											report={activeDrc}
											onSelectViolation={locateHardwareViolation}
										/>
										<DrcReportViewer
											title="ERC Report"
											report={activeErc}
											onSelectViolation={locateHardwareViolation}
										/>
									</div>
								{/snippet}
							</HardwarePreviewSlot>
						</div>
					</div>
				{/if}

				{#if activeTab !== 'hardware'}
					{#key `${activeId}-${activeTab}`}
						<div class={tabDir === 'right' ? 't-dir-right' : 't-dir-left'}>
							{#if activeTab === 'overview'}
								{@const coverUrl = safeHref(ship.coverImageUrl ?? ship.screenshots?.[0])}
								{@const makerAvatar = safeHref(ship.maker?.avatarUrl)}
								{@const makerGhUser = safeGithubUsername(ship.maker?.githubUsername)}
								{@const safeRepoUrl = safeHref(ship.repoUrl)}
								{@const safeDemoUrl = safeHref(ship.demoUrl)}
								{@const safeJournalUrl = safeHref(ship.journalUrl)}
								{@const makerNameDisplay = ship.maker?.fullName ?? ship.makerName}
								{@const descText = ship.projectDescription ?? ship.makerNotes}
								<div class="proj-head" class:has-cover={Boolean(coverUrl)}>
									{#if coverUrl}
										<button
											type="button"
											class="proj-cover"
											onclick={() => openCoverModal(coverUrl)}
											aria-label="Expand {ship.projectName} cover image"
											title="Click to expand"
										>
											<img src={coverUrl} alt="{ship.projectName} cover" />
										</button>
									{/if}
									<div class="ph-info">
										<div class="ph-title">
											<h1>{ship.projectName}</h1>
											{#if ship.projectVersion !== undefined}<span class="chip num">v{ship.projectVersion}</span>{/if}
											<span class="chip">{ship.kind}</span>
											{#if ship.tier}<span class="chip num">T{ship.tier}</span>{/if}
											{#if ship.priorityForCurrentReviewer}<span class="badge warn">Resubmission</span>{/if}
										</div>
										{#if descText}
											<button
												type="button"
												class="ph-desc"
												class:expanded={descExpanded}
												onclick={() => (descExpanded = !descExpanded)}
												title={descExpanded ? 'Click to collapse' : 'Click to expand'}
											>
												{descText}
											</button>
										{/if}
										<div class="ph-meta">
											<!-- svelte-ignore a11y_click_events_have_key_events -->
											<!-- svelte-ignore a11y_no_static_element_interactions -->
											<div class="maker-anchor" onclick={(e) => e.stopPropagation()}>
												<button
													type="button"
													class="maker-pill"
													class:open={makerFlyoutOpen}
													aria-expanded={makerFlyoutOpen}
													onclick={() => (makerFlyoutOpen = !makerFlyoutOpen)}
												>
													{#if makerAvatar}
														<img class="maker-pill-av" src={makerAvatar} alt="" />
													{:else}
														<span
															class="maker-pill-av fallback"
															style="--hue: {pastAvatarHue(makerNameDisplay)}"
															aria-hidden="true"
														>
															{pastInitials(makerNameDisplay)}
														</span>
													{/if}
													<span>{makerNameDisplay}</span>
												</button>

												{#if makerFlyoutOpen}
													<div class="maker-flyout t-modal" role="dialog" aria-label="Maker details">
														<div class="mf-head">
															{#if makerAvatar}
																<img class="mf-av" src={makerAvatar} alt="" />
															{:else}
																<span
																	class="mf-av fallback"
																	style="--hue: {pastAvatarHue(makerNameDisplay)}"
																	aria-hidden="true"
																>
																	{pastInitials(makerNameDisplay)}
																</span>
															{/if}
															<div class="mf-title">
																<span class="mf-name">{makerNameDisplay}</span>
																{#if ship.maker?.slackUsername}
																	<span class="mf-handle">@{ship.maker.slackUsername}</span>
																{/if}
															</div>
															{#if ship.maker?.yswsEligible !== undefined}
																<span
																	class="badge {ship.maker.yswsEligible ? 'ok' : 'danger'}"
																>
																	{ship.maker.yswsEligible ? 'Eligible' : 'Ineligible'}
																</span>
															{/if}
														</div>

														<div class="mf-rows">
															{#if ship.maker?.slackId}
																<div class="mf-row">
																	<span class="mf-k">Slack ID</span>
																	<code class="mf-v">{ship.maker.slackId}</code>
																</div>
															{/if}
															{#if makerGhUser}
																<div class="mf-row">
																	<span class="mf-k">GitHub</span>
																	<a
																		class="mf-v link"
																		href="https://github.com/{makerGhUser}"
																		target="_blank"
																		rel="noreferrer"
																	>
																		@{makerGhUser}
																	</a>
																</div>
															{/if}
															{#if ship.maker?.trackerUserId}
																<div class="mf-row">
																	<span class="mf-k">Tracker ID</span>
																	<code class="mf-v">{ship.maker.trackerUserId}</code>
																</div>
															{/if}
															{#if ship.maker?.verificationStatus}
																<div class="mf-row">
																	<span class="mf-k">Verification</span>
																	<span class="mf-v cap">{ship.maker.verificationStatus}</span>
																</div>
															{/if}
														</div>
													</div>
												{/if}
											</div>
											<span class="sep">·</span>
											<span class="num">Ship #{ship.shipNumber}</span>
											{#if ship.repoCommitSha}
												<span class="sep">·</span>
												<code class="sha">{ship.repoCommitSha.slice(0, 7)}</code>
											{/if}
											{#if safeRepoUrl || safeDemoUrl || safeJournalUrl}
												<span class="meta-links">
													{#if safeRepoUrl}
														<a class="icon-inline" href={safeRepoUrl} target="_blank" rel="noreferrer">
															<HackClubIcon glyph="github" size={14} />
															<span>Repo</span>
														</a>
													{/if}
													{#if safeDemoUrl}
														<a class="icon-inline" href={safeDemoUrl} target="_blank" rel="noreferrer">
															<HackClubIcon glyph="external" size={14} />
															<span>Demo</span>
														</a>
													{/if}
													{#if safeJournalUrl}
														<a class="icon-inline" href={safeJournalUrl} target="_blank" rel="noreferrer">
															<HackClubIcon glyph="code" size={14} />
															<span>Journal</span>
														</a>
													{/if}
												</span>
											{/if}
										</div>
									</div>
								</div>

								{#if ship.previousFeedback}
									<div class="prev-note">
										<strong>Previous review:</strong> “{ship.previousFeedback}”
										<button type="button" class="inline-jump" onclick={() => (sideTab = 'reviews')}>
											View history →
										</button>
									</div>
								{/if}

								<div class="stack">
									<PillSwitcher
										ariaLabel="Overview document"
										options={[
											{ id: 'journal', label: 'Journal' },
											{ id: 'readme', label: 'README' }
										]}
										bind:value={overviewSubTab}
									/>

									{#key `${activeId}-${overviewSubTab}`}
										{#if overviewSubTab === 'journal'}
											{#if ship.journalEntries && ship.journalEntries.length > 0}
												<div class="je-timeline t-fade">
													{#each groupedJournalEntries as group, gi (group.key)}
														<div class="je-group-head">
															<div class="je-rail" aria-hidden="true">
																<span class="je-line top" class:is-hidden={gi === 0}></span>
																<span class="je-node">
																	<GitCommit size={13} weight="bold" />
																</span>
																<span class="je-line bottom"></span>
															</div>
															<h3 class="je-group-date">{group.label}</h3>
														</div>
														{#each group.entries as entry (entry.id)}
															{@const cut = journalDeflates[entry.id] ?? 0}
															{@const kept = Math.max(0, entry.hours - cut)}
															{@const lapses = entry.lapseLinks ?? []}
															<article class="je-item">
																<div class="je-rail" aria-hidden="true">
																	<span class="je-line fill"></span>
																</div>

																<div class="je-card">
																	<header class="je-head">
																		<div class="je-title-wrap">
																			<span class="je-title">{entry.title}</span>
																		</div>

																	<div class="je-actions">
																		{#if lapses.length === 1}
																			{@const firstLapseUrl = safeHref(lapses[0].url)}
																			{#if firstLapseUrl}
																				<a
																					class="je-lapse-btn"
																					href={firstLapseUrl}
																					target="_blank"
																					rel="noreferrer"
																					title={lapses[0].label ?? 'Open timelapse'}
																				>
																					<PlayCircle size={13} weight="regular" />
																					<span>Lapse</span>
																				</a>
																			{/if}
																		{:else if lapses.length > 1}
																			<button
																				type="button"
																				class="je-lapse-btn"
																				onclick={() => (lapseModalEntry = entry)}
																				title="Choose a timelapse"
																			>
																				<PlayCircle size={13} weight="regular" />
																				<span>Lapse</span>
																				<span class="je-lapse-cnt num">{lapses.length}</span>
																			</button>
																		{/if}

																		<!-- svelte-ignore a11y_click_events_have_key_events -->
																		<!-- svelte-ignore a11y_no_static_element_interactions -->
																		<div class="je-hours-anchor" onclick={(e) => e.stopPropagation()}>
																			{#if editingJournalId === entry.id}
																				<div class="je-hours-pill editing num" class:cut={cut > 0}>
																					<Clock size={12} weight="regular" />
																					<input
																						class="je-inline-input"
																						type="text"
																						inputmode="decimal"
																						aria-label="Edit hours for {entry.title}"
																						placeholder={formatHours(entry.hours)}
																						bind:value={journalDeflateInput}
																						use:focusAndSelect
																						onblur={() => applyJournalDeflate(entry)}
																						onkeydown={(e) => {
																							if (e.key === 'Enter') {
																								e.preventDefault();
																								applyJournalDeflate(entry);
																							} else if (e.key === 'Escape') {
																								e.preventDefault();
																								editingJournalId = null;
																							}
																						}}
																					/>
																				</div>
																			{:else}
																				<button
																					type="button"
																					class="je-hours-pill num"
																					class:cut={cut > 0}
																					onclick={() => openJournalDeflate(entry)}
																					title={cut > 0
																						? `Deflated from ${formatHours(entry.hours)} — click to edit`
																						: 'Click to edit hours'}
																				>
																					<Clock size={12} weight="regular" />
																					{#if cut > 0}
																						<span>{formatHours(kept)}</span>
																						<span class="je-orig">/ {formatHours(entry.hours)}</span>
																					{:else}
																						<span>{formatHours(entry.hours)}</span>
																					{/if}
																				</button>
																			{/if}
																		</div>
																	</div>
																</header>

																<div class="je-body">
																	<MarkdownViewer
																		markdown={entry.content}
																		emptyLabel="No content."
																		emojis={slackEmojis}
																		resolveEmojis={resolveSlackEmojis}
																		bare
																		onImageClick={openCoverModal}
																	/>
																</div>
															</div>
														</article>
														{/each}
													{/each}
												</div>
											{:else}
												<section class="tray t-fade">
													<header class="tray-head"><span class="mono-label">Journal</span></header>
													<MarkdownViewer
														markdown={ship.journalMarkdown ?? ''}
														emptyLabel="No journal notes."
														emojis={slackEmojis}
														resolveEmojis={resolveSlackEmojis}
														onImageClick={openCoverModal}
													/>
												</section>
											{/if}
										{:else}
											<section class="tray t-fade">
												<header class="tray-head"><span class="mono-label">README.md</span></header>
												<MarkdownViewer
													markdown={ship.readmeMarkdown ?? ''}
													emptyLabel="No README snapshot."
													emojis={slackEmojis}
													resolveEmojis={resolveSlackEmojis}
													allowHtml
													onImageClick={openCoverModal}
												/>
											</section>
										{/if}
									{/key}
									{#if ship.aiUsageDetails}
										<section class="tray">
											<header class="tray-head">
												<span class="mono-label">AI Disclosure</span>
												{#if ship.hours?.aiPercent !== undefined}
													<span class="badge info num">{ship.hours.aiPercent}% reported</span>
												{/if}
											</header>
											<div class="inner-pad">{ship.aiUsageDetails}</div>
										</section>
									{/if}
								</div>
							{:else if activeTab === 'diff'}
								{@const diffRepoSlug = safeGithubRepoSlug(ship.repoUrl)}
								<DiffViewer
									files={liveDiffFiles ?? ship.diffSinceLastShip}
									fromSha={liveDiffFrom ?? ship.previousShipCommitSha}
									toSha={liveDiffTo ?? ship.repoCommitSha}
									commits={liveDiffCommits}
									loading={liveDiffLoading}
									error={liveDiffError}
									repoUrl={ship.repoUrl}
									onCompareChange={diffRepoSlug
										? (baseSha, headSha) => void loadGitHubCompare(diffRepoSlug, baseSha, headSha, ship?.id)
										: undefined}
								/>
							{:else if activeTab === 'code'}
								{@const codeRepoSlug = safeGithubRepoSlug(ship.repoUrl)}
								{#if codeRepoSlug}
									{@const repoSlug = codeRepoSlug}
									{@const cloneUrl = `https://github.com/${repoSlug}.git`}
									<div class="code-ide-wrap">
										<iframe
											class="code-ide-frame"
											src="https://github1s.com/{repoSlug}"
											title="VS Code viewer for {repoSlug}"
											allow="clipboard-write"
											referrerpolicy="no-referrer"
											sandbox="allow-scripts allow-same-origin allow-forms"
										></iframe>
										<button
											type="button"
											class="code-spaces-fab"
											onclick={() => {
												spacesTab = 'quickstart';
												spacesModalOpen = true;
											}}
											title="How to open and run this repo in Hack Club Spaces"
										>
											<span>Open in Spaces</span>
											<ArrowSquareOut size={12} weight="regular" />
										</button>
									</div>
									{#if spacesModalOpen}
										{@const quickCmd = buildSpacesCommand(cloneUrl, ship.repoCommitSha)}
										<!-- svelte-ignore a11y_click_events_have_key_events -->
										<!-- svelte-ignore a11y_no_static_element_interactions -->
										<div
											class="spaces-backdrop"
											use:portalBody
											onclick={() => (spacesModalOpen = false)}
										>
											<div
												class="spaces-modal"
												onclick={(e) => e.stopPropagation()}
												role="dialog"
												aria-modal="true"
												aria-label="Hack Club Spaces setup guide"
												tabindex="-1"
											>
												<header class="spaces-head">
													<div class="spaces-head-text">
														<strong>Open in Hack Club Spaces</strong>
														<span class="spaces-sub"><code>{repoSlug}</code></span>
													</div>
													<button
														type="button"
														class="spaces-close"
														onclick={() => (spacesModalOpen = false)}
														aria-label="Close guide"
													>
														<X size={15} weight="bold" />
													</button>
												</header>

												<div class="spaces-tabs" role="tablist" aria-label="Spaces guide sections">
													<button
														type="button"
														role="tab"
														aria-selected={spacesTab === 'quickstart'}
														class="spaces-tab"
														class:active={spacesTab === 'quickstart'}
														onclick={() => (spacesTab = 'quickstart')}
													>
														Clone &amp; Run
													</button>
													<button
														type="button"
														role="tab"
														aria-selected={spacesTab === 'instance'}
														class="spaces-tab"
														class:active={spacesTab === 'instance'}
														onclick={() => (spacesTab = 'instance')}
													>
														Setup Instance
													</button>
													<button
														type="button"
														role="tab"
														aria-selected={spacesTab === 'tips'}
														class="spaces-tab"
														class:active={spacesTab === 'tips'}
														onclick={() => (spacesModalOpen = true, (spacesTab = 'tips'))}
													>
														Review Tips
													</button>
												</div>

												<div class="spaces-body">
													{#if spacesTab === 'quickstart'}
														<p class="spaces-lead">
															Once your Space terminal is ready, paste this single command to clone and open the repository:
														</p>
														<div class="spaces-cmd-box">
															<code class="spaces-cmd">{quickCmd}</code>
															<button
																type="button"
																class="spaces-copy-btn"
																onclick={() => copySpacesCmd(quickCmd)}
															>
																{#if spacesCopied}
																	<Check size={12} weight="bold" />
																	<span>Copied</span>
																{:else}
																	<span>Copy</span>
																{/if}
															</button>
														</div>
														<ol class="spaces-steps">
															<li>Click <strong>Launch Spaces</strong> below to open <code>spaces.hackclub.com</code>.</li>
															<li>Open or create a workspace and focus its integrated terminal.</li>
															<li>Paste the command above and press Enter.</li>
															<li>Run <code>code .</code> (or use the Explorer sidebar) to browse the cloned files.</li>
														</ol>
													{:else if spacesTab === 'instance'}
														<p class="spaces-lead">
															First time using Hack Club Spaces? Spin up a fresh container in under a minute:
														</p>
														<ol class="spaces-steps">
															<li>Open <code>spaces.hackclub.com</code> and sign in with your Hack Club / Slack account.</li>
															<li>Create a <strong>new Space</strong> and pick a base runtime (Node, Python, Rust, or blank Linux container).</li>
															<li>Wait for the browser IDE and terminal to finish initializing.</li>
															<li>Switch back to the <strong>Clone &amp; Run</strong> tab here and paste the clone command into the terminal.</li>
														</ol>
														<div class="spaces-note">
															Note: <code>spaces.hackclub.com</code> blocks iframe embedding (<code>frame-ancestors 'none'</code>), so it opens in its own browser tab alongside URTK.
														</div>
													{:else}
														<p class="spaces-lead">
															Quick checks to run inside your Space once the repo is cloned:
														</p>
														<ul class="spaces-steps">
															{#if ship.kind === 'hardware'}
																<li>Inspect <code>README.md</code>, <code>JOURNAL.md</code>, and BOM files directly in the editor.</li>
																<li>Check if fabrication files (Gerbers, STEP, PDF schematics) match the latest commit.</li>
																<li>If there's firmware, install dependencies and run a quick build check before approving.</li>
															{:else}
																<li>Check <code>README.md</code> for install/run instructions and verify they actually work.</li>
																<li>Run the project's test suite or build script to confirm no broken imports or missing files.</li>
																<li>Review git log briefly (<code>git log --oneline -n 15</code>) to cross-check devlog claims.</li>
															{/if}
														</ul>
														<div class="spaces-note">
															Remember: untrusted repos can run arbitrary scripts during install — inspect <code>package.json</code> / Makefiles before executing.
														</div>
													{/if}
												</div>

												<footer class="spaces-foot">
													<button type="button" class="code-btn" onclick={() => (spacesModalOpen = false)}>
														Close
													</button>
													<a
														class="code-btn primary"
														href="https://spaces.hackclub.com"
														target="_blank"
														rel="noreferrer noopener"
													>
														<span>Launch Spaces</span>
														<ArrowSquareOut size={12} weight="regular" />
													</a>
												</footer>
											</div>
										</div>
									{/if}
								{:else}
									<div class="code-split">
										<div class="tray tree-tray">
											<header class="tray-head"><span class="mono-label">Files</span></header>
											<div class="tree-inner">
												<FileTree
													nodes={ship.files}
													selectedPath={selectedFile?.path ?? ''}
													onSelect={(f) => (selectedFile = f)}
												/>
											</div>
										</div>
										<div class="editor-pane">
											<CodeViewer file={selectedFile} />
										</div>
									</div>
								{/if}
							{:else if activeTab === 'bom'}
								<BomTable
									items={ship.bom}
									declaredTotal={ship.bomTotalDeclared}
									rawCsv={liveBomCsv}
									sourceUrl={liveBomUrl}
								/>
							{:else if activeTab === 'history'}
								{@const totalPastHours = pastProjects.reduce((sum, p) => sum + (p.totalHoursApproved || 0), 0)}
								{@const uniquePrograms = [...new Set(pastProjects.map((p) => p.program).filter(Boolean))]}
								<section class="past-wrap">
									<header class="past-head">
										<div class="past-head-left">
											<span class="past-title">Past Projects</span>
											<span class="past-sub">{ship.makerName}</span>
										</div>
										<div class="past-stats num">
											<span class="past-stat"><strong>{pastProjects.length}</strong> project{pastProjects.length === 1 ? '' : 's'}</span>
											{#if totalPastHours > 0}
												<span class="past-dot">·</span>
												<span class="past-stat"><strong>{formatHours(totalPastHours)}</strong> approved</span>
											{/if}
											{#if uniquePrograms.length > 0}
												<span class="past-dot">·</span>
												<span class="past-stat"><strong>{uniquePrograms.length}</strong> program{uniquePrograms.length === 1 ? '' : 's'}</span>
											{/if}
										</div>
									</header>

									{#if pastProjects.length === 0}
										<div class="empty-pad past-empty">No other projects on record.</div>
									{:else}
										<div class="past-grid">
											{#each pastProjects as p (p.id)}
												{@const safeCover = safeHref(p.screenshotUrl)}
												{@const safePDemo = safeHref(p.demoUrl)}
												{@const safePRepo = safeHref(p.repoUrl)}
												{@const showCover = Boolean(safeCover && !failedPastCovers[p.id])}
												<article class="past-card">
													{#if showCover && safeCover}
														<button
															type="button"
															class="past-cover-btn"
															onclick={() => openCoverModal(safeCover, p.name)}
															title="Expand cover image"
														>
															<img
																src={safeCover}
																alt="{p.name} cover"
																loading="lazy"
																onerror={() => {
																	failedPastCovers = { ...failedPastCovers, [p.id]: true };
																}}
															/>
															{#if p.program}
																<span class="past-cover-chip">{p.program}</span>
															{/if}
														</button>
													{/if}
													<div class="past-card-body">
														<div class="past-card-top">
															<h3 class="past-card-name">{p.name}</h3>
															<span class="badge {pastProjectStatusTone(p.lastStatus)}">{p.lastStatus.replaceAll('_', ' ')}</span>
														</div>
														{#if !showCover && (p.program || p.kind)}
															<div class="past-chips">
																<span class="chip">{p.program ?? p.kind}</span>
															</div>
														{/if}
														{#if p.reviewerNote}
															<p class="past-card-desc">{p.reviewerNote}</p>
														{/if}
														<footer class="past-card-foot">
															<div class="past-meta num">
																<span class="past-hours">
																	<Clock size={12} weight="regular" />
																	<span>{formatHours(p.totalHoursApproved)}</span>
																</span>
																{#if p.lastReviewedAt}
																	<span class="past-date">{formatJournalDate(p.lastReviewedAt)}</span>
																{/if}
															</div>
															<div class="past-actions">
																{#if safePDemo && p.demoUrl !== p.repoUrl}
																	<a class="past-act" href={safePDemo} target="_blank" rel="noreferrer noopener">
																		<span>Demo</span>
																		<ArrowSquareOut size={11} weight="regular" />
																	</a>
																{/if}
																{#if safePRepo}
																	<a class="past-act" href={safePRepo} target="_blank" rel="noreferrer noopener">
																		<span>Repo</span>
																		<ArrowSquareOut size={11} weight="regular" />
																	</a>
																{/if}
															</div>
														</footer>
													</div>
												</article>
											{/each}
										</div>
									{/if}
								</section>
							{:else if activeTabMeta?.component}
								{@const CustomTab = activeTabMeta.component}
								<CustomTab {ship} {activeId} {pastProjects} {rubric} {preChecks} {flags} />
							{:else if customTabContent}
								{@render customTabContent(activeTab, ship)}
							{/if}
						</div>
					{/key}
				{/if}
				</div>
			{/if}
		</main>

		{#if ship && !isLockedView && !completedMode}
			<section
				class="detached-pinboard-full"
				class:is-open={pinboardDetached}
				aria-label="Pinboard"
				aria-hidden={!pinboardDetached}
			>
				<!-- svelte-ignore a11y_no_static_element_interactions -->
				<header
					class="detached-pb-head"
					onpointerdown={startRedockDrag}
					title="Drag toward right sidebar to dock back"
				>
					<div class="detached-pb-title">
						<HackClubIcon glyph="pin" size={13} />
						<span>Pinboard</span>
						{#if pins.length > 0}
							<span class="head-count num">{pins.length}</span>
						{/if}
					</div>
					<div class="detached-pb-actions">
						<span class="detached-pb-hint">Drag right to dock</span>
						<button
							type="button"
							class="detached-dock-btn"
							onclick={() => {
								pinboardDetached = false;
								sideTab = 'pinboard';
								lastSideTab = 'pinboard';
							}}
							title="Dock Pinboard back to right sidebar"
						>
							<span>Dock</span>
							<CaretRight size={12} weight="bold" />
						</button>
					</div>
				</header>
				<div class="detached-pb-body">
					<PinBoard
						{pins}
						textureUrl={pinboardTextureUrl}
						{editingPinId}
						wide
						enterBehavior={pinboardEnter}
						onRemove={removePin}
						onUpdateNote={updatePinNote}
						onEndEdit={() => (editingPinId = null)}
						onJump={(tab, quote) => {
							pinboardDetached = false;
							jumpToPin(tab, quote);
						}}
					/>
				</div>
			</section>
		{/if}

		{#if floatingTab === 'detach' && !floatingSnapped && floatingX < (railSlotEl?.getBoundingClientRect().left ?? window.innerWidth) - 8}
			<div class="dock-ghost" aria-hidden="true">
				<span>Release to open Pinboard in main area</span>
			</div>
		{/if}
		{#if floatingTab !== null}
			{@const m = floatingMag}
			{@const rRight = +(11 * (1 - m)).toFixed(2)}
			{@const rot = +(-90 * m).toFixed(2)}
			{@const earScale = Math.max(0, Math.min(1, (m - 0.78) / 0.22))}
			{@const sideBorderOp = Math.max(0, 1 - earScale)}
			{@const bottomBorderOp = Math.max(0, 1 - m * 1.4)}
			{@const iconT = Math.min(1, m * 1.25)}
			{@const iconEase = 1 - Math.pow(1 - iconT, 2)}
			{@const arcY = +(-Math.sin(iconT * Math.PI) * 13).toFixed(2)}
			{@const labelShift = +(-18 * iconEase).toFixed(2)}
			{@const iconShift = +(56 * iconEase).toFixed(2)}
			{@const iconRot = +(90 * iconEase).toFixed(2)}
			{@const pillH = +(36 + 2 * m).toFixed(2)}
			{@const sideBorder = sideBorderOp >= 0.99 ? 'var(--color-frame-border)' : sideBorderOp <= 0.01 ? 'transparent' : `color-mix(in srgb, var(--color-frame-border) ${Math.round(sideBorderOp * 100)}%, transparent)`}
			{@const bottomBorder = bottomBorderOp >= 0.99 ? 'var(--color-frame-border)' : bottomBorderOp <= 0.01 ? 'transparent' : `color-mix(in srgb, var(--color-frame-border) ${Math.round(bottomBorderOp * 100)}%, transparent)`}
			<div
				class="floating-tear-tab"
				style="
					left: {floatingX}px;
					top: {floatingY}px;
					width: {pbSlotH}px;
					height: {pillH}px;
					transform: translate(-50%, -50%) rotate({rot}deg);
					border-radius: 11px 11px {rRight}px {rRight}px;
					border-left-color: {sideBorder};
					border-right-color: {sideBorder};
					border-bottom-color: {bottomBorder};
					box-shadow: 0 {+(10 * (1 - m)).toFixed(1)}px {+(26 * (1 - m)).toFixed(1)}px rgba(0, 0, 0, {+(0.22 * (1 - m)).toFixed(3)});
				"
				aria-hidden="true"
			>
				{#if earScale > 0.01}
					<!-- Exact .ear geometry rotated into pill coords (viewBox 22x37):
					     x=0 is 11px inside tab, x=11 is tab edge, x=22 is 11px outside tab;
					     y=0.5 is outer visual-left border, y=35.5 is flush drawer wall -->
					<svg
						class="ft-ear ft-ear-top"
						viewBox="0 0 22 37"
						fill="none"
						style="transform: scaleX({earScale.toFixed(3)});"
						aria-hidden="true"
					>
						<path d="M 22 35.5 C 14.8 35.5, 11 31.7, 11 24.5 L 11 11.5 C 11 4.3, 7.2 0.5, 0 0.5 L 0 37 L 22 37 Z" fill="var(--color-surface)" />
						<path d="M 22 35.5 C 14.8 35.5, 11 31.7, 11 24.5 L 11 11.5 C 11 4.3, 7.2 0.5, 0 0.5" stroke="var(--color-frame-border)" stroke-width="1" />
					</svg>
					<svg
						class="ft-ear ft-ear-bottom"
						viewBox="0 0 22 37"
						fill="none"
						style="transform: scaleX({(-earScale).toFixed(3)});"
						aria-hidden="true"
					>
						<path d="M 22 35.5 C 14.8 35.5, 11 31.7, 11 24.5 L 11 11.5 C 11 4.3, 7.2 0.5, 0 0.5 L 0 37 L 22 37 Z" fill="var(--color-surface)" />
						<path d="M 22 35.5 C 14.8 35.5, 11 31.7, 11 24.5 L 11 11.5 C 11 4.3, 7.2 0.5, 0 0.5" stroke="var(--color-frame-border)" stroke-width="1" />
					</svg>
				{/if}
				<span
					class="ft-icon"
					style="transform: translate({iconShift}px, {arcY}px) rotate({iconRot}deg);"
				>
					<HackClubIcon glyph="pin" size={14} />
				</span>
				<span class="ft-label" style="transform: translateX({labelShift}px);">Pinboard</span>
			</div>
		{/if}

		<!-- Right-edge slide-out drawer seamlessly molded into the unified outer window shell -->
		<div class="drawer-dock" data-tour="rw-drawer" class:open={sideTab !== null || (dragOffsetX !== null && dragOffsetX > CLOSED_RAIL_W)} class:is-dragging={dragging}>
			<aside class="side-drawer">
				<!-- Invisible full-height edge drag handle (snappy open/close) -->
				<!-- svelte-ignore a11y_no_static_element_interactions -->
				<div
					class="drag-edge"
					title="Drag left or right to open/close"
					onpointerdown={(e) => startDrawerDrag(e)}
				></div>

				<!-- Physical folder tabs attached flush to the LEFT edge (modular via sidebarTabs prop) -->
				<nav
					class="folder-rail"
					aria-label="Sidebar sections"
					bind:this={railSlotEl}
				>
					{#each topSidebarTabs as st (st.id)}
						{#if st.id === 'decision'}
							<button
								type="button"
								class="folder-tab"
								class:active={(sideTab ?? lastSideTab) === 'decision' && !(floatingTab === 'redock' && floatingSnapped)}
								class:is-dormant={sideTab === null}
								onpointerdown={(e) => startDrawerDrag(e, 'decision')}
								onclick={() => toggleSide('decision')}
								title={st.title ?? `${st.label} — drag to open/close`}
							>
								{#if (sideTab ?? lastSideTab) === 'decision' && !(floatingTab === 'redock' && floatingSnapped)}
									<svg class="ear top" viewBox="0 0 37 22" fill="none" aria-hidden="true">
										<path d="M 35.5 0 C 35.5 7.2, 31.7 11, 24.5 11 L 11.5 11 C 4.3 11, 0.5 14.8, 0.5 22 L 37 22 L 37 0 Z" fill="var(--tab-bg)" />
										<path d="M 35.5 0 C 35.5 7.2, 31.7 11, 24.5 11 L 11.5 11 C 4.3 11, 0.5 14.8, 0.5 22" stroke="var(--tab-border)" stroke-width="1" />
									</svg>
									<svg class="ear bottom" viewBox="0 0 37 22" fill="none" aria-hidden="true">
										<path d="M 35.5 0 C 35.5 7.2, 31.7 11, 24.5 11 L 11.5 11 C 4.3 11, 0.5 14.8, 0.5 22 L 37 22 L 37 0 Z" fill="var(--tab-bg)" />
										<path d="M 35.5 0 C 35.5 7.2, 31.7 11, 24.5 11 L 11.5 11 C 4.3 11, 0.5 14.8, 0.5 22" stroke="var(--tab-border)" stroke-width="1" />
									</svg>
								{/if}
								<CheckSquare size={15} weight={sideTab === 'decision' ? 'fill' : 'regular'} />
								<span class="v-label">{st.label}</span>
							</button>
						{:else if st.id === 'pinboard'}
							<div
								class="pb-slot"
								class:is-collapsed={(pinboardDetached || floatingTab !== null) && !floatingSnapped}
								class:is-ghost={pinboardDetached || floatingTab !== null}
								style="--pb-h: {pbSlotH}px;"
							>
								<button
									type="button"
									class="folder-tab pin-tab"
									class:active={(sideTab ?? lastSideTab) === 'pinboard' || floatingTab === 'redock'}
									class:is-dormant={sideTab === null && !(floatingTab === 'redock' && floatingSnapped)}
									class:is-peeling={detachPeelX < 0}
									style={detachPeelX < 0 ? `--detach-x: ${detachPeelX}px;` : undefined}
									bind:this={pinTabEl}
									onpointerdown={(e) => startDrawerDrag(e, 'pinboard')}
									onclick={() => toggleSide('pinboard')}
									title={st.title ?? `${st.label} — drag left past sidebar limit to detach`}
								>
									{#if ((sideTab ?? lastSideTab) === 'pinboard' || (floatingTab === 'redock' && floatingSnapped)) && detachPeelX === 0}
										<svg class="ear top" viewBox="0 0 37 22" fill="none" aria-hidden="true">
											<path d="M 35.5 0 C 35.5 7.2, 31.7 11, 24.5 11 L 11.5 11 C 4.3 11, 0.5 14.8, 0.5 22 L 37 22 L 37 0 Z" fill="var(--tab-bg)" />
											<path d="M 35.5 0 C 35.5 7.2, 31.7 11, 24.5 11 L 11.5 11 C 4.3 11, 0.5 14.8, 0.5 22" stroke="var(--tab-border)" stroke-width="1" />
										</svg>
										<svg class="ear bottom" viewBox="0 0 37 22" fill="none" aria-hidden="true">
											<path d="M 35.5 0 C 35.5 7.2, 31.7 11, 24.5 11 L 11.5 11 C 4.3 11, 0.5 14.8, 0.5 22 L 37 22 L 37 0 Z" fill="var(--tab-bg)" />
											<path d="M 35.5 0 C 35.5 7.2, 31.7 11, 24.5 11 L 11.5 11 C 4.3 11, 0.5 14.8, 0.5 22" stroke="var(--tab-border)" stroke-width="1" />
										</svg>
									{/if}
									<HackClubIcon glyph="pin" size={14} />
									<span class="v-label">{st.label}</span>
									{#if pins.length > 0}
										{#key pins.length}
											<span class="v-badge num t-num-pop">{pins.length}</span>
										{/key}
									{/if}
								</button>
							</div>
						{:else if st.id === 'checks'}
							<button
								type="button"
								class="folder-tab checks-rail-tab"
								class:active={(sideTab ?? lastSideTab) === 'checks'}
								class:is-dormant={sideTab === null}
								onpointerdown={(e) => startDrawerDrag(e, 'checks')}
								onclick={() => toggleSide('checks')}
								title={st.title ?? `${st.label} — drag to open/close`}
							>
								{#if (sideTab ?? lastSideTab) === 'checks'}
									<svg class="ear top" viewBox="0 0 37 22" fill="none" aria-hidden="true">
										<path d="M 35.5 0 C 35.5 7.2, 31.7 11, 24.5 11 L 11.5 11 C 4.3 11, 0.5 14.8, 0.5 22 L 37 22 L 37 0 Z" fill="var(--tab-bg)" />
										<path d="M 35.5 0 C 35.5 7.2, 31.7 11, 24.5 11 L 11.5 11 C 4.3 11, 0.5 14.8, 0.5 22" stroke="var(--tab-border)" stroke-width="1" />
									</svg>
									<svg class="ear bottom" viewBox="0 0 37 22" fill="none" aria-hidden="true">
										<path d="M 35.5 0 C 35.5 7.2, 31.7 11, 24.5 11 L 11.5 11 C 4.3 11, 0.5 14.8, 0.5 22 L 37 22 L 37 0 Z" fill="var(--tab-bg)" />
										<path d="M 35.5 0 C 35.5 7.2, 31.7 11, 24.5 11 L 11.5 11 C 4.3 11, 0.5 14.8, 0.5 22" stroke="var(--tab-border)" stroke-width="1" />
									</svg>
								{/if}
								<HackClubIcon glyph="flag" size={14} />
								<span class="v-label">{st.label}</span>
							</button>
						{:else if st.id === 'checklist'}
							<button
								type="button"
								class="folder-tab"
								class:active={(sideTab ?? lastSideTab) === 'checklist'}
								class:is-dormant={sideTab === null}
								onpointerdown={(e) => startDrawerDrag(e, 'checklist')}
								onclick={() => toggleSide('checklist')}
								title={st.title ?? `${st.label} — drag to open/close`}
							>
								{#if (sideTab ?? lastSideTab) === 'checklist'}
									<svg class="ear top" viewBox="0 0 37 22" fill="none" aria-hidden="true">
										<path d="M 35.5 0 C 35.5 7.2, 31.7 11, 24.5 11 L 11.5 11 C 4.3 11, 0.5 14.8, 0.5 22 L 37 22 L 37 0 Z" fill="var(--tab-bg)" />
										<path d="M 35.5 0 C 35.5 7.2, 31.7 11, 24.5 11 L 11.5 11 C 4.3 11, 0.5 14.8, 0.5 22" stroke="var(--tab-border)" stroke-width="1" />
									</svg>
									<svg class="ear bottom" viewBox="0 0 37 22" fill="none" aria-hidden="true">
										<path d="M 35.5 0 C 35.5 7.2, 31.7 11, 24.5 11 L 11.5 11 C 4.3 11, 0.5 14.8, 0.5 22 L 37 22 L 37 0 Z" fill="var(--tab-bg)" />
										<path d="M 35.5 0 C 35.5 7.2, 31.7 11, 24.5 11 L 11.5 11 C 4.3 11, 0.5 14.8, 0.5 22" stroke="var(--tab-border)" stroke-width="1" />
									</svg>
								{/if}
								<ListChecks size={15} weight={sideTab === 'checklist' ? 'fill' : 'regular'} />
								<span class="v-label">{st.label}</span>
							</button>
						{:else if st.id === 'reviews'}
							<button
								type="button"
								class="folder-tab"
								class:active={(sideTab ?? lastSideTab) === 'reviews'}
								class:is-dormant={sideTab === null}
								onpointerdown={(e) => startDrawerDrag(e, 'reviews')}
								onclick={() => toggleSide('reviews')}
								title={st.title ?? `${st.label} — drag to open/close`}
							>
								{#if (sideTab ?? lastSideTab) === 'reviews'}
									<svg class="ear top" viewBox="0 0 37 22" fill="none" aria-hidden="true">
										<path d="M 35.5 0 C 35.5 7.2, 31.7 11, 24.5 11 L 11.5 11 C 4.3 11, 0.5 14.8, 0.5 22 L 37 22 L 37 0 Z" fill="var(--tab-bg)" />
										<path d="M 35.5 0 C 35.5 7.2, 31.7 11, 24.5 11 L 11.5 11 C 4.3 11, 0.5 14.8, 0.5 22" stroke="var(--tab-border)" stroke-width="1" />
									</svg>
									<svg class="ear bottom" viewBox="0 0 37 22" fill="none" aria-hidden="true">
										<path d="M 35.5 0 C 35.5 7.2, 31.7 11, 24.5 11 L 11.5 11 C 4.3 11, 0.5 14.8, 0.5 22 L 37 22 L 37 0 Z" fill="var(--tab-bg)" />
										<path d="M 35.5 0 C 35.5 7.2, 31.7 11, 24.5 11 L 11.5 11 C 4.3 11, 0.5 14.8, 0.5 22" stroke="var(--tab-border)" stroke-width="1" />
									</svg>
								{/if}
								<ClockCounterClockwise size={15} weight={sideTab === 'reviews' ? 'fill' : 'regular'} />
								<span class="v-label">{st.label}</span>
								{#if pastReviews.length > 0}
									<span class="v-badge num">{pastReviews.length}</span>
								{/if}
							</button>
						{:else}
							<button
								type="button"
								class="folder-tab"
								class:active={(sideTab ?? lastSideTab) === st.id}
								class:is-dormant={sideTab === null}
								onpointerdown={(e) => startDrawerDrag(e, st.id)}
								onclick={() => toggleSide(st.id)}
								title={st.title ?? `${st.label} — drag to open/close`}
							>
								{#if (sideTab ?? lastSideTab) === st.id}
									<svg class="ear top" viewBox="0 0 37 22" fill="none" aria-hidden="true">
										<path d="M 35.5 0 C 35.5 7.2, 31.7 11, 24.5 11 L 11.5 11 C 4.3 11, 0.5 14.8, 0.5 22 L 37 22 L 37 0 Z" fill="var(--tab-bg)" />
										<path d="M 35.5 0 C 35.5 7.2, 31.7 11, 24.5 11 L 11.5 11 C 4.3 11, 0.5 14.8, 0.5 22" stroke="var(--tab-border)" stroke-width="1" />
									</svg>
									<svg class="ear bottom" viewBox="0 0 37 22" fill="none" aria-hidden="true">
										<path d="M 35.5 0 C 35.5 7.2, 31.7 11, 24.5 11 L 11.5 11 C 4.3 11, 0.5 14.8, 0.5 22 L 37 22 L 37 0 Z" fill="var(--tab-bg)" />
										<path d="M 35.5 0 C 35.5 7.2, 31.7 11, 24.5 11 L 11.5 11 C 4.3 11, 0.5 14.8, 0.5 22" stroke="var(--tab-border)" stroke-width="1" />
									</svg>
								{/if}
								<FileText size={15} weight={sideTab === st.id ? 'fill' : 'regular'} />
								<span class="v-label">{st.label}</span>
							</button>
						{/if}
					{/each}

					{#if bottomSidebarTabs.length > 0}
						<div class="rail-spacer" aria-hidden="true"></div>
					{/if}

					{#each bottomSidebarTabs as st (st.id)}
						{#if st.id === 'checklist'}
							<button
								type="button"
								class="folder-tab"
								class:active={(sideTab ?? lastSideTab) === 'checklist'}
								class:is-dormant={sideTab === null}
								onpointerdown={(e) => startDrawerDrag(e, 'checklist')}
								onclick={() => toggleSide('checklist')}
								title={st.title ?? `${st.label} — drag to open/close`}
							>
								{#if (sideTab ?? lastSideTab) === 'checklist'}
									<svg class="ear top" viewBox="0 0 37 22" fill="none" aria-hidden="true">
										<path d="M 35.5 0 C 35.5 7.2, 31.7 11, 24.5 11 L 11.5 11 C 4.3 11, 0.5 14.8, 0.5 22 L 37 22 L 37 0 Z" fill="var(--tab-bg)" />
										<path d="M 35.5 0 C 35.5 7.2, 31.7 11, 24.5 11 L 11.5 11 C 4.3 11, 0.5 14.8, 0.5 22" stroke="var(--tab-border)" stroke-width="1" />
									</svg>
									<svg class="ear bottom" viewBox="0 0 37 22" fill="none" aria-hidden="true">
										<path d="M 35.5 0 C 35.5 7.2, 31.7 11, 24.5 11 L 11.5 11 C 4.3 11, 0.5 14.8, 0.5 22 L 37 22 L 37 0 Z" fill="var(--tab-bg)" />
										<path d="M 35.5 0 C 35.5 7.2, 31.7 11, 24.5 11 L 11.5 11 C 4.3 11, 0.5 14.8, 0.5 22" stroke="var(--tab-border)" stroke-width="1" />
									</svg>
								{/if}
								<ListChecks size={15} weight={sideTab === 'checklist' ? 'fill' : 'regular'} />
								<span class="v-label">{st.label}</span>
							</button>
						{:else if st.id === 'reviews'}
							<button
								type="button"
								class="folder-tab"
								class:active={(sideTab ?? lastSideTab) === 'reviews'}
								class:is-dormant={sideTab === null}
								onpointerdown={(e) => startDrawerDrag(e, 'reviews')}
								onclick={() => toggleSide('reviews')}
								title={st.title ?? `${st.label} — drag to open/close`}
							>
								{#if (sideTab ?? lastSideTab) === 'reviews'}
									<svg class="ear top" viewBox="0 0 37 22" fill="none" aria-hidden="true">
										<path d="M 35.5 0 C 35.5 7.2, 31.7 11, 24.5 11 L 11.5 11 C 4.3 11, 0.5 14.8, 0.5 22 L 37 22 L 37 0 Z" fill="var(--tab-bg)" />
										<path d="M 35.5 0 C 35.5 7.2, 31.7 11, 24.5 11 L 11.5 11 C 4.3 11, 0.5 14.8, 0.5 22" stroke="var(--tab-border)" stroke-width="1" />
									</svg>
									<svg class="ear bottom" viewBox="0 0 37 22" fill="none" aria-hidden="true">
										<path d="M 35.5 0 C 35.5 7.2, 31.7 11, 24.5 11 L 11.5 11 C 4.3 11, 0.5 14.8, 0.5 22 L 37 22 L 37 0 Z" fill="var(--tab-bg)" />
										<path d="M 35.5 0 C 35.5 7.2, 31.7 11, 24.5 11 L 11.5 11 C 4.3 11, 0.5 14.8, 0.5 22" stroke="var(--tab-border)" stroke-width="1" />
									</svg>
								{/if}
								<ClockCounterClockwise size={15} weight={sideTab === 'reviews' ? 'fill' : 'regular'} />
								<span class="v-label">{st.label}</span>
								{#if pastReviews.length > 0}
									<span class="v-badge num">{pastReviews.length}</span>
								{/if}
							</button>
						{:else}
							<button
								type="button"
								class="folder-tab"
								class:active={(sideTab ?? lastSideTab) === st.id}
								class:is-dormant={sideTab === null}
								onpointerdown={(e) => startDrawerDrag(e, st.id)}
								onclick={() => toggleSide(st.id)}
								title={st.title ?? `${st.label} — drag to open/close`}
							>
								{#if (sideTab ?? lastSideTab) === st.id}
									<svg class="ear top" viewBox="0 0 37 22" fill="none" aria-hidden="true">
										<path d="M 35.5 0 C 35.5 7.2, 31.7 11, 24.5 11 L 11.5 11 C 4.3 11, 0.5 14.8, 0.5 22 L 37 22 L 37 0 Z" fill="var(--tab-bg)" />
										<path d="M 35.5 0 C 35.5 7.2, 31.7 11, 24.5 11 L 11.5 11 C 4.3 11, 0.5 14.8, 0.5 22" stroke="var(--tab-border)" stroke-width="1" />
									</svg>
									<svg class="ear bottom" viewBox="0 0 37 22" fill="none" aria-hidden="true">
										<path d="M 35.5 0 C 35.5 7.2, 31.7 11, 24.5 11 L 11.5 11 C 4.3 11, 0.5 14.8, 0.5 22 L 37 22 L 37 0 Z" fill="var(--tab-bg)" />
										<path d="M 35.5 0 C 35.5 7.2, 31.7 11, 24.5 11 L 11.5 11 C 4.3 11, 0.5 14.8, 0.5 22" stroke="var(--tab-border)" stroke-width="1" />
									</svg>
								{/if}
								<FileText size={15} weight={sideTab === st.id ? 'fill' : 'regular'} />
								<span class="v-label">{st.label}</span>
							</button>
						{/if}
					{/each}
				</nav>

				{#if ship}
					<div class="drawer-content" class:is-closed={sideTab === null && !dragging} aria-hidden={sideTab === null}>
						<!-- svelte-ignore a11y_no_static_element_interactions -->
						<header
							class="drawer-head"
							class:is-detachable={(sideTab ?? lastSideTab) === 'pinboard'}
							onpointerdown={(e) => {
								if ((sideTab ?? lastSideTab) === 'pinboard' && !(e.target as HTMLElement | null)?.closest('button')) {
									startDrawerDrag(e, 'pinboard');
								}
							}}
							title={(sideTab ?? lastSideTab) === 'pinboard' ? 'Drag left past sidebar limit to detach into main view' : undefined}
						>
							{#key sideTab ?? lastSideTab}
								<div class="drawer-title side-swap {sideDir === 'down' ? 'from-below' : 'from-above'}">
									{#if sideTab === 'pinboard' && !isLockedView}
										<HackClubIcon glyph="pin" size={14} />
										<span>{activeSideTabMeta?.headerTitle ?? activeSideTabMeta?.label ?? 'Pinboard'}</span>
										<span class="head-count num">{pins.length}</span>
									{:else if sideTab === 'checklist'}
										<ListChecks size={15} weight="duotone" />
										<span>{activeSideTabMeta?.headerTitle ?? activeSideTabMeta?.label ?? 'Checklist'}</span>
										<span class="head-count num">{checkedCount}/{rubric.length}</span>
									{:else if sideTab === 'checks'}
										<HackClubIcon glyph="flag" size={14} />
										<span>{activeSideTabMeta?.headerTitle ?? activeSideTabMeta?.label ?? 'Checks & Flags'}</span>
										<span class="head-count num">{liveChecksCount + flags.length}</span>
									{:else if sideTab === 'reviews'}
										<ClockCounterClockwise size={15} weight="duotone" />
										<span>{activeSideTabMeta?.headerTitle ?? activeSideTabMeta?.label ?? 'Past Reviews'}</span>
										<span class="head-count num">{pastReviews.length}</span>
									{:else if sideTab === 'decision' || sideTab === null}
										<CheckSquare size={15} weight="duotone" />
										<span>{activeSideTabMeta?.headerTitle ?? activeSideTabMeta?.label ?? 'Decision'}</span>
									{:else}
										<FileText size={15} weight="duotone" />
										<span>{activeSideTabMeta?.headerTitle ?? activeSideTabMeta?.label ?? sideTab}</span>
									{/if}
								</div>
							{/key}
							<button type="button" class="collapse-btn t-press-icon" onclick={() => (sideTab = null)} aria-label="Collapse sidebar">
								<X size={14} weight="bold" />
							</button>
						</header>

						<div
							class="drawer-scroll"
							class:is-decision={(sideTab ?? lastSideTab) === 'decision'}
							class:is-pinboard={(sideTab ?? lastSideTab) === 'pinboard'}
						>
							{#key sideTab ?? lastSideTab}
								<div
									class="side-swap {sideDir === 'down' ? 'from-below' : 'from-above'}"
									class:decision-swap={(sideTab ?? lastSideTab) === 'decision'}
									class:pinboard-swap={(sideTab ?? lastSideTab) === 'pinboard'}
								>
									{#if sideTab === 'pinboard' && !isLockedView}
								<PinBoard
									{pins}
									textureUrl={pinboardTextureUrl}
									{editingPinId}
									enterBehavior={pinboardEnter}
									onRemove={removePin}
									onUpdateNote={updatePinNote}
									onEndEdit={() => (editingPinId = null)}
									onJump={jumpToPin}
								/>
							{:else if sideTab === 'checklist'}
								<div class="rail-inner">
									{#if rubric.length === 0}
										<section class="tray">
											<div class="inner">
												<div class="empty-pad">No checklist items for this submission.</div>
											</div>
										</section>
									{:else}
										<div class="overall-progress">
											<div class="ring-wrap">
												<svg viewBox="0 0 28 28" class="ring" aria-hidden="true">
													<circle cx="14" cy="14" r="11" class="ring-track" />
													<circle
														cx="14"
														cy="14"
														r="11"
														class="ring-fill t-ring-arc"
														class:done={requiredDone}
														stroke-dasharray={RING_C}
														stroke-dashoffset={ringOffset}
													/>
												</svg>
												<span class="overall-lbl">Overall progress</span>
											</div>
											{#key checkedCount}
												<span class="sec-meta num t-num-pop">{checkedCount}/{rubric.length} done</span>
											{/key}
										</div>

										{#each rubricGroups as group (group.id)}
											<section class="tray">
												<header class="tray-head">
													<span class="sec-title icon-inline">
														{#if group.id === 'docs'}
															<FileText size={14} weight="duotone" />
														{:else if group.id === 'hardware'}
															<Cpu size={14} weight="duotone" />
														{:else if group.id === 'verify'}
															<CheckCircle size={14} weight="duotone" />
														{:else}
															<ListChecks size={14} weight="duotone" />
														{/if}
														<span>{group.title}</span>
													</span>
													<span class="badge num" class:ok={group.done === group.items.length} class:neutral={group.done !== group.items.length}>
														{group.done}/{group.items.length}
													</span>
												</header>
												<div class="inner check-inner">
													{#each group.items as item (item.id)}
														<button
															type="button"
															class="chk t-press"
															class:checked={Boolean(checks[item.id])}
															disabled={isLockedView}
															onclick={() => toggleCheck(item)}
														>
															<span class="box">
																<svg viewBox="0 0 16 16" fill="none" aria-hidden="true">
																	<path
																		d="M3.5 8.5L6.5 11.5L12.5 4.5"
																		stroke="currentColor"
																		stroke-width="2"
																		stroke-linecap="round"
																		stroke-linejoin="round"
																		class="t-check-path"
																		class:is-checked={Boolean(checks[item.id])}
																	/>
																</svg>
															</span>
															<span>{item.label}</span>
														</button>
													{/each}
												</div>
											</section>
										{/each}
									{/if}
								</div>
							{:else if sideTab === 'checks'}
								<div class="rail-inner">
									{#each liveCheckGroups as group (group.id)}
										<section class="tray">
											<header class="tray-head">
												<span class="sec-title icon-inline">
													{#if group.id === 'hardware'}
														<Cpu size={14} weight="duotone" />
													{:else if group.id === 'bom'}
														<Table size={14} weight="duotone" />
													{:else if group.id === 'repo'}
														<Code size={14} weight="duotone" />
													{:else}
														<FileText size={14} weight="duotone" />
													{/if}
													<span>{group.title}</span>
												</span>
												{#if group.fails > 0}
													<span class="badge danger num">{group.fails} fail</span>
												{:else if group.warns > 0}
													<span class="badge warn num">{group.warns} warn</span>
												{:else}
													<span class="badge ok">Pass</span>
												{/if}
											</header>
											<div class="inner list-inner">
												{#each group.items as pc (pc.id)}
													<button
														type="button"
														class="pc-row pc-row-btn"
														onclick={() => {
															if (pc.targetHwSubTab) hwSubTab = pc.targetHwSubTab;
															selectTab(pc.targetTab);
														}}
														title="Open {pc.title}"
													>
														<span class="halo-dot {pc.status}"></span>
														<div class="pc-body">
															<span class="pc-key">{pc.title}</span>
															<span class="pc-sum">{pc.summary}</span>
														</div>
													</button>
												{/each}
											</div>
										</section>
									{/each}

									<section class="tray">
										<header class="tray-head">
											<span class="sec-title icon-inline">
												<HackClubIcon glyph="flag" size={12} />
												<span>Flags</span>
												{#if flags.length > 0}
													<span class="head-count num">{flags.length}</span>
												{/if}
											</span>
											{#if !isLockedView}
												<button type="button" class="text-btn t-press icon-inline" onclick={() => (flagOpen = !flagOpen)}>
													{#if flagOpen}Cancel{:else}<Plus size={11} weight="bold" /> Flag{/if}
												</button>
											{/if}
										</header>
										<div class="inner list-inner">
											{#if flags.length === 0 && (isLockedView || !flagOpen)}
												<div class="empty-pad tight">No flags raised.</div>
											{/if}
											{#if !isLockedView && flagOpen}
												<div class="flag-form t-pop">
													<select bind:value={flagKind}>
														<option value="possible_double_dip">Possible double-dip</option>
														<option value="fraud_signal">Fraud signal</option>
														<option value="hours_mismatch">Hours mismatch</option>
													</select>
													<input type="text" bind:value={flagSummary} placeholder="Short advisory note…" />
													<button type="button" class="btn-outline sm t-press" onclick={submitFlag}>Add flag</button>
												</div>
											{/if}
											{#each flags as f (f.id)}
												<div class="flag-row">
													<span class="badge warn">{f.kind.replaceAll('_', ' ')}</span>
													<p>{f.summary}</p>
												</div>
											{/each}
										</div>
									</section>
								</div>
							{:else if sideTab === 'reviews'}
								<PastReviewsPanel
									reviews={pastReviews}
									onSelect={(r) => (selectedPastReview = r)}
								/>
							{:else if sideTab !== null && sideTab !== 'decision' && activeSideTabMeta?.component}
								{@const CustomSide = activeSideTabMeta.component}
								<CustomSide {ship} {activeId} {pastReviews} {rubric} {preChecks} {flags} {pins} />
							{:else if sideTab !== null && sideTab !== 'decision' && customSideContent}
								{@render customSideContent(sideTab, ship)}
							{:else}
								<div
									class="rail-inner decision-rail"
									class:t-shake={shakeDecision}
									onfocusin={(e) => {
										const el = e.target as HTMLElement | null;
										if (el && ['TEXTAREA', 'INPUT'].includes(el.tagName)) decisionFocused = true;
									}}
									onfocusout={(e) => {
										const next = e.relatedTarget as HTMLElement | null;
										if (!next || !e.currentTarget.contains(next)) decisionFocused = false;
									}}
								>
									<!-- ARI-style Time Allocation progress bar -->
									<!-- svelte-ignore a11y_no_static_element_interactions -->
									<section
										class="tray time-tray"
										class:compact={timeCompact}
										onpointerenter={() => (timeHovered = true)}
										onpointerleave={() => (timeHovered = false)}
									>
										<header class="tray-head">
											<span class="sec-title icon-inline">
												<Clock size={14} weight="duotone" />
												<span>Time Allocation</span>
											</span>
											{#if hoursDeflated > 0}
												<span class="badge warn num">−{formatHours(hoursDeflated)}</span>
											{/if}
										</header>
										<div class="inner time-inner">
											<TimeBreakdownBar
												hours={ship.hours}
												approvedHours={approvedNum}
												compact={timeCompact}
												{trackerColors}
												{enabledTrackers}
											/>
										</div>
									</section>

									<!-- Decision form (single unified card with pinned footer) -->
									<section class="tray decision-tray">
										<header class="tray-head">
											<span class="sec-title icon-inline">
												<CheckCircle size={14} weight="duotone" />
												<span>{readonly ? 'Final Decision' : completedMode ? 'Edit Decision' : secondPassMode ? 'Final Sign-off' : 'Your Decision'}</span>
											</span>
											{#if (readonly || completedMode) && readonlyStatus}
												<span
													class="badge"
													class:ok={/approve/i.test(readonlyStatus)}
													class:warn={/return|pending/i.test(readonlyStatus)}
													class:danger={/reject/i.test(readonlyStatus)}
												>
													{readonlyStatus}
												</span>
											{/if}
										</header>
										<div class="inner decision-card" class:has-top-overflow={fieldsOverflowTop}>
											<div
												class="decision-inner decision-fields"
												bind:this={decisionFieldsEl}
												onscroll={updateFieldsOverflow}
											>
												{#if secondPassMode}
													<p class="sp-prefill-hint">Prefilled from 1st pass — editing is optional</p>
												{/if}
												<label class="field-lbl icon-inline" for="urtk-maker-note">
													<ChatText size={13} weight="regular" />
													<span>Note to maker</span>
												</label>
												<EmojiTextInput
													id="urtk-maker-note"
													className="ta-grow ta-primary"
													bind:value={makerFeedback}
													disabled={isLockedView}
													emojis={slackEmojis}
													resolveEmojis={resolveSlackEmojis}
													searchEmojis={searchSlackEmojis}
													uploadImage={uploadReviewImage}
													placeholder={isLockedView ? 'No note recorded.' : 'Friendly feedback sent to the maker…'}
												/>

												<label class="field-lbl icon-inline" for="urtk-justification">
													<FileText size={13} weight="regular" />
													<span>Justification</span>
												</label>
												<EmojiTextInput
													id="urtk-justification"
													className="ta-grow"
													bind:value={internalJustification}
													disabled={isLockedView}
													emojis={slackEmojis}
													resolveEmojis={resolveSlackEmojis}
													searchEmojis={searchSlackEmojis}
													uploadImage={uploadReviewImage}
													placeholder={isLockedView ? 'No justification recorded.' : 'Why are you approving, returning, or rejecting?'}
												/>

												<label class="field-lbl icon-inline" for="urtk-tech-features">
													<Cpu size={13} weight="regular" />
													<span>Technical features</span>
												</label>
												<EmojiTextInput
													id="urtk-tech-features"
													className="ta-grow"
													bind:value={technicalFeatures}
													disabled={isLockedView}
													emojis={slackEmojis}
													resolveEmojis={resolveSlackEmojis}
													searchEmojis={searchSlackEmojis}
													uploadImage={uploadReviewImage}
													placeholder={isLockedView ? 'None recorded.' : 'Key technical details or notable work…'}
												/>

												{#if hoursDeflated > 0}
													<div class="cut-box t-pop">
														<span class="sub-lbl icon-inline">
															<Warning size={13} weight="duotone" />
															<span>Deflation justification (−{formatHours(hoursDeflated)})</span>
														</span>
														<EmojiTextInput
															className="ta-grow cut-ta"
															bind:value={deflationNote}
															disabled={isLockedView}
															emojis={slackEmojis}
															resolveEmojis={resolveSlackEmojis}
															searchEmojis={searchSlackEmojis}
															uploadImage={uploadReviewImage}
															placeholder={isLockedView ? 'No deflation note recorded.' : 'Why are these hours deflated?'}
														/>
													</div>
												{/if}

												{#if !isLockedView && !secondPassMode && reviewerRole !== 'first_pass'}
													<label class="hold-row">
														<input type="checkbox" bind:checked={holdForSecondPass} />
														Hold for second pass
													</label>
												{/if}
											</div>

											{#if !isLockedView}
												<div class="decision-inner decision-footer" class:has-overflow={fieldsOverflowBottom}>
													<div class="hrs-row">
														<span class="icon-inline">
															<MinusCircle size={14} weight="regular" />
															<span>Deflate hours</span>
														</span>
														{#if editingDeflatePill}
															<div class="je-hours-pill editing num" class:cut={hoursDeflated > 0}>
																<Clock size={12} weight="regular" />
																<input
																	class="je-inline-input"
																	type="text"
																	inputmode="decimal"
																	aria-label="Deflate hours"
																	placeholder="00h 00m"
																	bind:value={deflatePillInput}
																	use:focusAndSelect
																	onblur={applyDeflatePill}
																	onkeydown={(e) => {
																		if (e.key === 'Enter') {
																			e.preventDefault();
																			applyDeflatePill();
																		} else if (e.key === 'Escape') {
																			e.preventDefault();
																			editingDeflatePill = false;
																		}
																	}}
																/>
															</div>
														{:else}
															<button
																type="button"
																class="je-hours-pill num"
																class:cut={hoursDeflated > 0}
																onclick={openDeflatePill}
																title="Click to deflate hours (e.g. 1h 30m or 1.5)"
															>
																<Clock size={12} weight="regular" />
																<span>{formatHoursPadded(hoursDeflated)}</span>
															</button>
														{/if}
													</div>
													<div class="action-stack" data-tour="rw-actions">
														<div class="action-row" class:is-three={secondPassMode && Boolean(onReturnToFirstPass)}>
															<button
																type="button"
																class="btn-approve t-press kbd-tip"
																data-kbd={approveHint}
																aria-keyshortcuts={shortcuts?.decision_approve ?? 'Mod+Alt+Enter'}
																disabled={submitting}
																onclick={() => requestDecision('approved')}
															>
																<Check size={14} weight="bold" />
																<span>{submitting ? 'Saving…' : 'Approve'}</span>
															</button>
															<button
																type="button"
																class="btn-return t-press kbd-tip"
																data-kbd={returnHint}
																aria-keyshortcuts={shortcuts?.decision_return ?? 'Mod+Alt+Backspace'}
																disabled={submitting}
																onclick={() => requestDecision('changes_requested')}
															>
																<ArrowUUpLeft size={14} weight="bold" />
																<span>Return</span>
															</button>
															{#if secondPassMode && onReturnToFirstPass}
																<button
																	type="button"
																	class="btn-send-back t-press kbd-tip kbd-tip-right"
																	data-kbd={sendBackHint}
																	aria-keyshortcuts={shortcuts?.decision_return_first_pass ?? 'Mod+Alt+Shift+Backspace'}
																	disabled={submitting || returningToFirstPass}
																	aria-label="Return to 1st pass queue"
																	onclick={requestReturnToFirstPass}
																>
																	<ArrowUUpLeft size={14} weight="bold" />
																	<span>{returningToFirstPass ? 'Sending…' : '1st pass'}</span>
																</button>
															{/if}
														</div>
														<div
															class="kbd-tip-wrap kbd-tip"
															data-kbd={rejectHint}
														>
															<div
																class="reject-slider"
																class:dragging={rejectDragging}
																class:armed={rejectProgress > 0.5}
																class:disabled={submitting}
																bind:this={rejectTrackEl}
																style="--rp: {rejectProgress};"
																role="group"
																aria-label="Slide to reject"
																aria-keyshortcuts={shortcuts?.decision_reject ?? 'Mod+Alt+R'}
															>
																<div class="reject-fill" aria-hidden="true"></div>
																<span class="reject-label slide-txt" aria-hidden="true">Slide to reject</span>
																<span class="reject-label release-txt" aria-hidden="true">Release to reject</span>
																<button
																	type="button"
																	class="reject-knob"
																	disabled={submitting}
																	aria-label="Drag right to reject"
																	onpointerdown={startRejectDrag}
																>
																	<CaretRight size={15} weight="bold" />
																</button>
															</div>
														</div>
													</div>
												</div>
											{/if}
										</div>
									</section>
								</div>
									{/if}
								</div>
							{/key}
						</div>
					</div>
				{/if}
			</aside>
		</div>
	</div>
</div>

{#if selText && !isLockedView && !completedMode}
	<div class="sel-popover t-pop" style="left: {selX}px; top: {selY}px;">
		<button type="button" class="t-press icon-inline" onclick={addPinFromSelection}>
			<HackClubIcon glyph="pin" size={13} />
			<span>Pin</span>
		</button>
	</div>
{/if}

{#if ship}
	<HandsOnModal {ship} open={showHandsOn} onClose={() => (showHandsOn = false)} />
{/if}

{#if pendingOutcome && ship}
	<!-- svelte-ignore a11y_no_static_element_interactions -->
	<!-- svelte-ignore a11y_click_events_have_key_events -->
	<div class="confirm-backdrop" onclick={cancelPendingDecision}>
		<div
			class="confirm-modal t-modal"
			role="dialog"
			tabindex="-1"
			aria-modal="true"
			aria-labelledby="urtk-confirm-title"
			onclick={(e) => e.stopPropagation()}
		>
			<div
				class="confirm-icon"
				class:ok={pendingOutcome === 'approved' || pendingOutcome === 'approved_with_hours_cut'}
				class:warn={pendingOutcome === 'changes_requested'}
				class:danger={pendingOutcome === 'rejected'}
			>
				{#if pendingOutcome === 'approved' || pendingOutcome === 'approved_with_hours_cut'}
					<CheckCircle size={20} weight="duotone" />
				{:else if pendingOutcome === 'changes_requested'}
					<ArrowUUpLeft size={20} weight="bold" />
				{:else}
					<Warning size={20} weight="duotone" />
				{/if}
			</div>

			<h2 id="urtk-confirm-title" class="confirm-title">
				{#if pendingOutcome === 'approved' || pendingOutcome === 'approved_with_hours_cut'}
					Approve {ship.projectName}?
				{:else if pendingOutcome === 'changes_requested'}
					Return {ship.projectName}?
				{:else}
					Reject {ship.projectName}?
				{/if}
			</h2>

			<p class="confirm-desc">
				{#if pendingOutcome === 'approved_with_hours_cut'}
					Approving with <strong>{formatHours(approvedNum)}</strong> ({formatHours(hoursDeflated)} deflated).
				{:else if pendingOutcome === 'approved'}
					Approving with <strong>{formatHours(approvedNum)}</strong> logged.
				{:else if pendingOutcome === 'changes_requested'}
					This sends the project back to <strong>{ship.makerName}</strong> for changes.
				{:else}
					This rejects the submission from <strong>{ship.makerName}</strong>.
				{/if}
			</p>

			{#if pendingOutcome === 'changes_requested'}
				<div class="return-sev-box" role="radiogroup" aria-label="Change size">
					<span class="return-sev-lbl">Change size</span>
					<div class="return-sev-pills">
						{#each [
							{ id: 'low', label: 'Low', hint: '1–3 minor issues: BOM tweaks, screenshots, links, or typos.' },
							{ id: 'medium', label: 'Medium', hint: '3–10 issues: missing docs/BOM details or moderate fixes.' },
							{ id: 'high', label: 'High', hint: '10+ issues: major rework, missing core files, or blocking failures.' }
						] as opt (opt.id)}
							<button
								type="button"
								class="return-sev-pill t-press"
								class:active={returnSeverity === opt.id}
								class:is-low={opt.id === 'low'}
								class:is-med={opt.id === 'medium'}
								class:is-high={opt.id === 'high'}
								role="radio"
								aria-checked={returnSeverity === opt.id}
								onclick={() => (returnSeverity = opt.id as ReturnSeverity)}
							>
								<span class="sev-head">
									{#if opt.id === 'low'}
										<CheckCircle size={14} weight="duotone" />
									{:else if opt.id === 'medium'}
										<MinusCircle size={14} weight="duotone" />
									{:else}
										<Warning size={14} weight="duotone" />
									{/if}
									<strong>{opt.label}</strong>
								</span>
								<span class="sev-hint">{opt.hint}</span>
							</button>
						{/each}
					</div>
				</div>
			{/if}

			<div class="confirm-summary">
				<div class="cs-col cs-left">
					<div class="cs-item cs-fill">
						<span class="cs-lbl">Note to maker</span>
						<p class="cs-val" class:empty={!makerFeedback.trim()}>
							{makerFeedback.trim() || 'No note added'}
						</p>
					</div>
				</div>
				<div class="cs-col cs-right">
					<div class="cs-item">
						<span class="cs-lbl">Justification</span>
						<p class="cs-val" class:empty={!internalJustification.trim()}>
							{internalJustification.trim() || 'No justification added'}
						</p>
					</div>
					{#if technicalFeatures.trim()}
						<div class="cs-item">
							<span class="cs-lbl">Technical features</span>
							<p class="cs-val">{technicalFeatures.trim()}</p>
						</div>
					{/if}
					{#if hoursDeflated > 0 && (pendingOutcome === 'approved_with_hours_cut' || deflationNote.trim())}
						<div class="cs-item warn">
							<span class="cs-lbl">Deflation justification (−{formatHours(hoursDeflated)})</span>
							<p class="cs-val" class:empty={!deflationNote.trim()}>
								{deflationNote.trim() || 'No deflation justification added'}
							</p>
						</div>
					{/if}
				</div>
			</div>

			<div class="confirm-actions">
				<button type="button" class="confirm-cancel t-press" onclick={cancelPendingDecision}>
					Cancel <kbd>Esc</kbd>
				</button>
				<button
					type="button"
					class="confirm-go t-press"
					class:ok={pendingOutcome === 'approved' || pendingOutcome === 'approved_with_hours_cut'}
					class:warn={pendingOutcome === 'changes_requested'}
					class:danger={pendingOutcome === 'rejected'}
					onclick={confirmPendingDecision}
				>
					Confirm <kbd>↵</kbd>
				</button>
			</div>
		</div>
	</div>
{/if}

{#if pendingReturnFirstPass && ship}
	<!-- svelte-ignore a11y_no_static_element_interactions -->
	<!-- svelte-ignore a11y_click_events_have_key_events -->
	<div class="confirm-backdrop" onclick={cancelReturnToFirstPass}>
		<div
			class="confirm-modal t-modal"
			role="dialog"
			tabindex="-1"
			aria-modal="true"
			aria-labelledby="urtk-return-sp-title"
			onclick={(e) => e.stopPropagation()}
		>
			<div class="confirm-icon info">
				<ArrowUUpLeft size={20} weight="bold" />
			</div>

			<h2 id="urtk-return-sp-title" class="confirm-title">
				Return {ship.projectName} to 1st pass?
			</h2>

			<p class="confirm-desc">
				This moves the submission by <strong>{ship.makerName}</strong> out of the 2nd-pass queue and back to the 1st-pass queue for re-review.
			</p>

			<div class="confirm-actions">
				<button type="button" class="confirm-cancel t-press" onclick={cancelReturnToFirstPass}>
					Cancel <kbd>Esc</kbd>
				</button>
				<button
					type="button"
					class="confirm-go info t-press"
					disabled={returningToFirstPass}
					onclick={confirmReturnToFirstPass}
				>
					{returningToFirstPass ? 'Sending…' : 'Confirm'} <kbd>↵</kbd>
				</button>
			</div>
		</div>
	</div>
{/if}

{#if selfReviewBlocked && !completedMode}
	<div class="confirm-backdrop" role="presentation">
		<div
			class="confirm-modal t-modal"
			role="alertdialog"
			aria-modal="true"
			aria-labelledby="urtk-self-review-title"
		>
			<div class="confirm-icon warn" aria-hidden="true">
				<LockSimple size={20} weight="duotone" />
			</div>

			<h2 id="urtk-self-review-title" class="confirm-title">
				{selfReviewMessage}
			</h2>

			<p class="confirm-desc">
				Prevent self-review is enabled in program config — please skip this submission and pick another project from the queue
			</p>

			<div class="confirm-actions">
				<a class="confirm-cancel t-press" href="/queue" style="text-decoration: none;">
					Back to Queue
				</a>
				<button
					type="button"
					class="confirm-go warn t-press"
					onclick={skipSelfReviewShip}
				>
					Skip to next ship
				</button>
			</div>
		</div>
	</div>
{/if}

{#if lockLost && ship && !selfReviewBlocked}
	<div class="confirm-backdrop" role="presentation">
		<div
			class="confirm-modal t-modal"
			role="alertdialog"
			aria-modal="true"
			aria-labelledby="urtk-lock-title"
		>
			<div class="confirm-icon warn" aria-hidden="true">
				<Warning size={20} weight="duotone" />
			</div>

			<h2 id="urtk-lock-title" class="confirm-title">
				{#if lockReason === 'taken'}
					Review lock taken
				{:else}
					Review lock removed
				{/if}
			</h2>

			<p class="confirm-desc">
				{#if lockReason === 'taken'}
					<strong>{lockHolder || 'Another reviewer'}</strong> is currently reviewing
					<strong>{ship.projectName}</strong>. You can try reclaiming the lock once it's released,
					or return to the queue. Any unsaved notes and pins stay safely cached on this device unless
					the ship's status changes.
				{:else}
					Your lock on <strong>{ship.projectName}</strong> was removed after 30 minutes of
					inactivity. You can try to get it back, though someone else may already be reviewing it.
					Your draft notes and pins are kept safely on this device.
				{/if}
			</p>

			<div class="confirm-actions">
				<a class="confirm-cancel t-press" href="/queue" style="text-decoration: none;">
					Back to queue
				</a>
				<button
					type="button"
					class="confirm-go warn t-press"
					disabled={reclaimingLock}
					onclick={tryReclaimLock}
				>
					{reclaimingLock ? 'Checking…' : 'Try to reclaim'}
				</button>
			</div>
		</div>
	</div>
{/if}

{#if selectedPastReview}
	{@const pr = selectedPastReview}
	{@const prTone = pastOutcomeTone(pr)}
	{@const prCut = pastHoursCut(pr)}
	<!-- svelte-ignore a11y_no_static_element_interactions -->
	<!-- svelte-ignore a11y_click_events_have_key_events -->
	<div class="confirm-backdrop" onclick={() => (selectedPastReview = null)}>
		<div
			class="confirm-modal t-modal"
			role="dialog"
			tabindex="-1"
			aria-modal="true"
			aria-labelledby="urtk-pr-title"
			onclick={(e) => e.stopPropagation()}
		>
			<div class="pr-head">
				<div class="pr-head-left">
					<span
						class="pr-avatar"
						style="--hue: {pastAvatarHue(pr.reviewerName)}"
						aria-hidden="true"
					>
						{pastInitials(pr.reviewerName)}
					</span>
					<div class="pr-title-wrap">
						<h2 id="urtk-pr-title" class="confirm-title pr-title">
							{pr.reviewerName}
						</h2>
						<span class="pr-date">{formatReviewDateTime(pr.reviewedAt)}</span>
					</div>
				</div>
				<div class="pr-head-right">
					<span class="pr-badge {prTone}">
						{#if prTone === 'ok'}
							<CheckCircle size={13} weight="fill" />
						{:else if prTone === 'info' || pr.outcome === 'changes_requested'}
							<ArrowUUpLeft size={12} weight="bold" />
						{:else}
							<Warning size={13} weight="fill" />
						{/if}
						<span>{pastOutcomeLabel(pr)}</span>
					</span>
					<button
						type="button"
						class="pr-close"
						aria-label="Close review details"
						onclick={() => (selectedPastReview = null)}
					>
						<X size={15} weight="bold" />
					</button>
				</div>
			</div>

			<div class="pr-meta">
				<div class="pr-stat">
					<span class="pr-stat-lbl">Version</span>
					<span class="pr-stat-val">
						{#if pr.projectVersion !== undefined}v{pr.projectVersion}{:else}Ship #{pr.shipNumber}{/if}
					</span>
				</div>
				{#if pastPassLabel(pr.pass)}
					<div class="pr-stat">
						<span class="pr-stat-lbl">Stage</span>
						<span class="pr-stat-val">{pastPassLabel(pr.pass)}</span>
					</div>
				{/if}
				{#if pr.loggedHours !== undefined || ((pr.outcome === 'approved' || pr.outcome === 'approved_with_hours_cut') && pr.approvedHours !== undefined)}
					<div class="pr-stat" class:warn={prCut > 0}>
						<span class="pr-stat-lbl">Hours</span>
						<span class="pr-stat-val pr-hours-inline">
							{#if prCut > 0 && pr.loggedHours !== undefined && pr.approvedHours !== undefined}
								<span class="pr-h-old">{formatHours(pr.loggedHours)}</span>
								<span class="pr-h-arrow">→</span>
								<span>{formatHours(pr.approvedHours)}</span>
								<span class="pr-h-cut">(−{formatHours(prCut)})</span>
							{:else if (pr.outcome === 'approved' || pr.outcome === 'approved_with_hours_cut') && pr.approvedHours !== undefined}
								{formatHours(pr.approvedHours)}
							{:else if pr.loggedHours !== undefined}
								{formatHours(pr.loggedHours)}
							{/if}
						</span>
					</div>
				{/if}
			</div>

			<div class="confirm-summary" class:single={pr.pass === 'sent_back'}>
				{#if pr.pass !== 'sent_back'}
					<div class="cs-col cs-left">
						<div class="cs-item cs-fill">
							<span class="pr-sec-lbl">
								<ChatText size={13} weight="regular" />
								<span>Note to maker</span>
							</span>
							<p class="cs-val" class:empty={!pr.noteToMaker.trim()}>
								{pr.noteToMaker.trim() || 'No note added.'}
							</p>
						</div>
					</div>
				{/if}
				<div class="cs-col cs-right">
					{#if pr.justification?.trim()}
						<div class="cs-item">
							<span class="pr-sec-lbl">
								<FileText size={13} weight="regular" />
								<span>Justification</span>
							</span>
							<p class="cs-val">{pr.justification.trim()}</p>
						</div>
					{/if}
					{#if pr.deflationJustification?.trim()}
						<div class="cs-item" class:warn={prCut > 0}>
							<span class="pr-sec-lbl">
								{#if prCut > 0}
									<Warning size={13} weight="regular" />
									<span>Deflation justification (−{formatHours(prCut)})</span>
								{:else}
									<FileText size={13} weight="regular" />
									<span>Justification</span>
								{/if}
							</span>
							<p class="cs-val">{pr.deflationJustification.trim()}</p>
						</div>
					{/if}
					{#if !pr.justification?.trim() && !pr.deflationJustification?.trim()}
						<div class="cs-item">
							<span class="pr-sec-lbl">
								<FileText size={13} weight="regular" />
								<span>Justification</span>
							</span>
							<p class="cs-val empty">No justification added.</p>
						</div>
					{/if}
				</div>
			</div>
		</div>
	</div>
{/if}

{#if lapseModalEntry}
	{@const lm = lapseModalEntry}
	<!-- svelte-ignore a11y_no_static_element_interactions -->
	<!-- svelte-ignore a11y_click_events_have_key_events -->
	<div class="confirm-backdrop" onclick={() => (lapseModalEntry = null)}>
		<div
			class="confirm-modal lapse-modal t-modal"
			role="dialog"
			tabindex="-1"
			aria-modal="true"
			aria-labelledby="urtk-lapse-title"
			onclick={(e) => e.stopPropagation()}
		>
			<div class="pr-head">
				<div class="pr-head-left">
					<span class="lapse-ico" aria-hidden="true">
						<PlayCircle size={20} weight="duotone" />
					</span>
					<div class="pr-title-wrap">
						<h2 id="urtk-lapse-title" class="confirm-title pr-title">Timelapse Links</h2>
						<span class="pr-date">{lm.title}</span>
					</div>
				</div>
				<button
					type="button"
					class="pr-close"
					aria-label="Close timelapse picker"
					onclick={() => (lapseModalEntry = null)}
				>
					<X size={15} weight="bold" />
				</button>
			</div>

			<div class="lapse-list">
				{#each lm.lapseLinks ?? [] as link, i (link.url)}
					{@const safeLinkUrl = safeHref(link.url)}
					{#if safeLinkUrl}
						<a
							class="lapse-item"
							href={safeLinkUrl}
							target="_blank"
							rel="noreferrer"
							onclick={() => (lapseModalEntry = null)}
						>
							<span class="lapse-item-ico" aria-hidden="true">
								<PlayCircle size={16} weight="regular" />
							</span>
							<span class="lapse-item-copy">
								<span class="lapse-item-lbl">{link.label || `Timelapse #${i + 1}`}</span>
								<span class="lapse-item-url">{link.url}</span>
							</span>
							<span class="lapse-item-ext" aria-hidden="true">
								<ArrowSquareOut size={14} weight="regular" />
							</span>
						</a>
					{/if}
				{/each}
			</div>
		</div>
	</div>
{/if}

{#if coverModalOpen && coverModalUrl && ship}
	{@const safeCoverModalUrl = safeHref(coverModalUrl)}
	{#if safeCoverModalUrl}
	<!-- svelte-ignore a11y_no_static_element_interactions -->
	<!-- svelte-ignore a11y_click_events_have_key_events -->
	<div class="lightbox-backdrop" onclick={closeCoverModal}>
		<button
			type="button"
			class="lightbox-close"
			aria-label="Close image preview"
			onclick={closeCoverModal}
		>
			<X size={18} weight="bold" />
		</button>

		<div
			class="lightbox-stage"
			class:zoomed={coverZoom > 1}
			class:panning={coverPanning}
			class:instant={coverInstant}
			role="dialog"
			tabindex="-1"
			aria-modal="true"
			aria-label={coverModalAlt || `${ship.projectName} image preview`}
			use:coverWheel
			onpointerdown={handleCoverPointerDown}
			onpointermove={handleCoverPointerMove}
			onpointerup={handleCoverPointerUp}
			onpointercancel={handleCoverPointerUp}
			ondblclick={handleCoverDoubleClick}
			onclick={(e) => e.stopPropagation()}
		>
			<img
				src={safeCoverModalUrl}
				alt={coverModalAlt || `${ship.projectName} preview`}
				draggable="false"
				style="transform: translate({coverPanX}px, {coverPanY}px) scale({coverZoom});"
			/>
		</div>

		<!-- svelte-ignore a11y_click_events_have_key_events -->
		<!-- svelte-ignore a11y_no_static_element_interactions -->
		<div class="lightbox-controls" onclick={(e) => e.stopPropagation()}>
			<button
				type="button"
				onclick={() => setCoverZoom(coverZoom - 0.35)}
				disabled={coverZoom <= COVER_MIN_ZOOM}
				aria-label="Zoom out"
			>
				−
			</button>
			<button type="button" class="lb-pct num" onclick={resetCoverZoom} title="Reset zoom (0)">
				{Math.round(coverZoom * 100)}%
			</button>
			<button
				type="button"
				onclick={() => setCoverZoom(coverZoom + 0.35)}
				disabled={coverZoom >= COVER_MAX_ZOOM}
				aria-label="Zoom in"
			>
				+
			</button>
		</div>
	</div>
	{/if}
{/if}

{#if toast}
	<div class="toast t-toast">{toast}</div>
{/if}

<style>
	.app {
		height: 100vh;
		display: grid;
		grid-template-rows: 48px minmax(0, 1fr);
		background: var(--color-surface);
		color: var(--color-fg);
		overflow: hidden;
	}

	/* Top action bar — completely seamless with outer frame (main card draws its own 4-sided rounded border!) */
	.actionbar {
		position: relative;
		display: grid;
		grid-template-columns: 1fr auto 1fr;
		align-items: center;
		padding: 0 14px;
		border-bottom: 0;
		background: var(--color-surface);
		gap: 12px;
		z-index: 80;
	}
	.ab-left,
	.ab-right {
		display: flex;
		align-items: center;
		gap: 10px;
	}
	.ab-left {
		justify-self: start;
		min-width: 0;
	}
	.ab-project {
		display: inline-flex;
		align-items: center;
		gap: 8px;
		min-width: 0;
		max-width: 260px;
		padding: 3px 8px 3px 3px;
		border: 1px solid transparent;
		border-radius: 8px;
		background: transparent;
		color: inherit;
		cursor: pointer;
		text-align: left;
		transition: background 140ms ease, border-color 140ms ease;
		animation: abProjIn 180ms cubic-bezier(0.22, 1, 0.36, 1);
	}
	.ab-project:hover {
		background: var(--bg-soft);
		border-color: var(--line);
	}
	.ab-project-cover {
		width: 44px;
		height: 28px;
		border-radius: 5px;
		object-fit: cover;
		flex: 0 0 auto;
		border: 1px solid var(--line);
		background: var(--bg-soft);
	}
	.ab-project-text {
		display: flex;
		flex-direction: column;
		min-width: 0;
		line-height: 1.15;
		gap: 1px;
	}
	.ab-project-title {
		font-size: 12.5px;
		font-weight: 600;
		color: var(--ink);
		white-space: nowrap;
		overflow: hidden;
		text-overflow: ellipsis;
	}
	.ab-project-maker {
		font-size: 11px;
		color: var(--ink-muted);
		white-space: nowrap;
		overflow: hidden;
		text-overflow: ellipsis;
	}
	@keyframes abProjIn {
		from {
			opacity: 0;
			transform: translateX(-6px);
		}
		to {
			opacity: 1;
			transform: translateX(0);
		}
	}
	.ab-center {
		justify-self: center;
		min-width: 0;
	}
	.ab-right {
		justify-self: end;
	}
	.goal-bar {
		display: flex;
		flex-direction: column;
		gap: 4px;
		width: 220px;
	}
	.goal-head {
		display: flex;
		align-items: baseline;
		justify-content: space-between;
		gap: 10px;
		line-height: 1;
	}
	.goal-lbl {
		font-family: var(--font-sans);
		font-size: 10.5px;
		font-weight: 600;
		color: var(--color-fg-muted);
		white-space: nowrap;
	}
	.goal-track {
		width: 100%;
		height: 5px;
		border-radius: var(--r-pill);
		background: var(--color-frame-border);
		overflow: hidden;
	}
	.goal-fill {
		display: block;
		height: 100%;
		border-radius: var(--r-pill);
		background: #3b82f6;
		transition: width 320ms var(--ease-out);
	}
	.goal-fill.done {
		background: #15803d;
	}
	:global([data-theme='dark']) .goal-fill {
		background: #60a5fa;
	}
	:global([data-theme='dark']) .goal-fill.done {
		background: #4ade80;
	}
	.goal-num {
		font-size: 10.5px;
		font-weight: 500;
		color: var(--color-fg-faint);
		white-space: nowrap;
	}
	.goal-num strong {
		color: var(--color-fg);
		font-weight: 700;
	}
	.pfp-btn {
		width: 32px;
		height: 32px;
		border-radius: 50%;
		border: 0;
		background: transparent;
		padding: 2px;
		display: grid;
		place-items: center;
		text-decoration: none;
		cursor: pointer;
		flex-shrink: 0;
		transition: background-color 140ms var(--ease-out);
	}
	.pfp-btn:hover {
		background: var(--color-surface-2);
	}
	.pfp-btn:focus-visible {
		outline: 2px solid var(--color-accent);
		outline-offset: 1px;
	}
	.pfp-img,
	.pfp-fallback {
		width: 26px;
		height: 26px;
		border-radius: 50%;
		object-fit: cover;
		display: grid;
		place-items: center;
	}
	.pfp-fallback {
		background: hsl(var(--hue, 210) 58% 88%);
		color: hsl(var(--hue, 210) 52% 28%);
		font-family: var(--font-display);
		font-size: 10.5px;
		font-weight: 800;
	}
	:global([data-theme='dark']) .pfp-fallback {
		background: hsl(var(--hue, 210) 40% 24%);
		color: hsl(var(--hue, 210) 70% 82%);
	}
	@media (max-width: 720px) {
		.goal-bar {
			display: none;
		}
	}
	.icon-inline {
		display: inline-flex;
		align-items: center;
		gap: 5px;
	}
	.back {
		color: var(--color-fg-muted);
		text-decoration: none;
		font-weight: 500;
		font-size: 13px;
		padding: 5px 8px;
		border-radius: var(--r-control);
	}
	.back:hover {
		background: var(--color-surface-2);
		color: var(--color-fg);
	}
	.divider {
		width: 1px;
		height: 16px;
		background: var(--color-border-strong);
	}
	.pos {
		font-size: 12.5px;
		color: var(--color-fg-muted);
	}
	.pos strong {
		color: var(--color-fg);
		font-weight: 600;
	}
	.pager {
		display: inline-flex;
		border: 1px solid var(--color-frame-border);
		border-radius: var(--r-control);
		box-shadow: var(--shadow-xs);
		overflow: hidden;
	}
	.pager button {
		border: 0;
		background: var(--color-surface);
		padding: 4px 8px;
		cursor: pointer;
		display: grid;
		place-items: center;
	}
	.pager button + button {
		border-left: 1px solid var(--color-border);
	}
	.pager button:hover:not(:disabled) {
		background: var(--color-surface-2);
	}
	.pager button:disabled {
		opacity: 0.3;
		cursor: default;
	}
	.btn-outline {
		border: 1px solid var(--color-frame-border);
		background: var(--color-surface);
		box-shadow: var(--shadow-xs);
		padding: 6px 12px;
		border-radius: var(--r-control);
		font-size: 12.5px;
		font-weight: 500;
		color: var(--color-fg);
		cursor: pointer;
	}
	.btn-outline:hover {
		background: var(--color-surface-2);
	}
	.btn-outline.sm {
		padding: 5px 10px;
		font-size: 12px;
	}
	.btn-cta {
		border: 0;
		background: var(--color-cta);
		color: var(--color-on-cta);
		padding: 10px 18px;
		border-radius: var(--r-pill);
		font-family: var(--font-display);
		font-size: 14px;
		font-weight: 600;
		letter-spacing: 0.01em;
		cursor: pointer;
	}
	.btn-cta:hover {
		background: var(--color-cta-hover);
	}
	.icon-btn {
		width: 32px;
		height: 32px;
		border: 1px solid var(--color-frame-border);
		background: var(--color-surface);
		color: var(--color-fg);
		border-radius: var(--r-control);
		cursor: pointer;
		display: grid;
		place-items: center;
	}
	.icon-btn:hover {
		background: var(--color-surface-2);
	}

	/* Antigravity-style 4-sided outer frame wrapping a crisp rounded recessed main canvas */
	.workbench {
		position: relative;
		display: grid;
		grid-template-columns: minmax(0, 1fr);
		grid-template-rows: minmax(0, 1fr);
		min-height: 0;
		padding: 0 0 8px 8px;
		overflow: hidden;
	}

	.main-col {
		position: relative;
		grid-column: 1;
		grid-row: 1;
		display: flex;
		flex-direction: column;
		min-height: 0;
		margin-right: 8px;
		padding: 0;
		background: var(--color-bg);
		border: 1px solid var(--color-frame-border);
		border-radius: 14px;
		overflow: hidden;
		opacity: 1;
		transform: translateX(0);
		visibility: visible;
		transition:
			margin-right 260ms cubic-bezier(0.22, 1, 0.36, 1),
			opacity 200ms cubic-bezier(0.22, 1, 0.36, 1),
			transform 220ms cubic-bezier(0.22, 1, 0.36, 1),
			visibility 220ms;
	}
	.main-col.is-hidden-by-pb {
		opacity: 0;
		transform: translateX(-10px);
		pointer-events: none;
		visibility: hidden;
	}
	.main-col::after {
		content: '';
		position: absolute;
		left: 0;
		right: 0;
		bottom: 0;
		height: 76px;
		pointer-events: none;
		z-index: 15;
		backdrop-filter: blur(7px);
		-webkit-backdrop-filter: blur(7px);
		background: linear-gradient(
			to top,
			color-mix(in srgb, var(--color-bg) 82%, transparent) 0%,
			color-mix(in srgb, var(--color-bg) 34%, transparent) 52%,
			transparent 100%
		);
		mask-image: linear-gradient(to top, #000 0%, #000 28%, transparent 100%);
		-webkit-mask-image: linear-gradient(to top, #000 0%, #000 28%, transparent 100%);
	}
	.workbench.drawer-open .main-col {
		margin-right: 372px;
	}
	.workbench.is-dragging .main-col {
		margin-right: var(--drawer-w, 8px);
		transition: none;
		user-select: none;
	}

	/* Right-edge drawer dock: fixed width, snappy open/close slide inside outer frame */
	.drawer-dock {
		position: absolute;
		top: 0;
		right: 0;
		bottom: 8px;
		width: 372px;
		transform: translateX(364px);
		transition: transform 260ms cubic-bezier(0.22, 1, 0.36, 1);
		z-index: 25;
		pointer-events: none;
	}
	.drawer-dock.open {
		transform: translateX(0px);
	}
	.drawer-dock.is-dragging {
		transform: translateX(var(--drawer-tx, 0px));
		transition: none;
		user-select: none;
	}

	.drag-edge {
		position: absolute;
		top: 0;
		bottom: 0;
		left: -4px;
		width: 8px;
		cursor: grab;
		z-index: 6;
		touch-action: none;
	}
	.drag-edge:active {
		cursor: grabbing;
	}

	.side-drawer {
		position: relative;
		width: 100%;
		height: 100%;
		background: var(--color-surface);
		pointer-events: auto;
	}
	.drawer-content {
		height: 100%;
		width: 100%;
		display: flex;
		flex-direction: column;
		min-height: 0;
		transition: opacity 240ms cubic-bezier(0.22, 1, 0.36, 1);
	}
	.drawer-content.is-closed {
		opacity: 0;
		pointer-events: none;
	}
	.drawer-head.is-detachable {
		cursor: grab;
	}
	.drawer-head.is-detachable:active {
		cursor: grabbing;
	}
	.detached-pinboard-full {
		position: relative;
		grid-column: 1;
		grid-row: 1;
		z-index: 2;
		min-width: 0;
		min-height: 0;
		margin-right: 8px;
		display: flex;
		flex-direction: column;
		background: var(--color-surface);
		overflow: hidden;
		border-radius: 14px;
		border: 1px solid var(--color-frame-border);
		opacity: 0;
		transform: translateX(14px);
		pointer-events: none;
		visibility: hidden;
		transition:
			margin-right 260ms cubic-bezier(0.22, 1, 0.36, 1),
			opacity 200ms cubic-bezier(0.22, 1, 0.36, 1),
			transform 220ms cubic-bezier(0.22, 1, 0.36, 1),
			visibility 220ms;
	}
	.detached-pinboard-full.is-open {
		opacity: 1;
		transform: translateX(0);
		pointer-events: auto;
		visibility: visible;
	}
	.workbench.drawer-open .detached-pinboard-full {
		margin-right: 372px;
	}
	.workbench.is-dragging .detached-pinboard-full {
		margin-right: var(--drawer-w, 8px);
		transition:
			opacity 200ms cubic-bezier(0.22, 1, 0.36, 1),
			transform 220ms cubic-bezier(0.22, 1, 0.36, 1),
			visibility 220ms;
		user-select: none;
	}
	.workbench.is-redocking,
	.workbench.is-redocking * {
		user-select: none !important;
		-webkit-user-select: none !important;
		cursor: grabbing !important;
	}
	.detached-pb-actions {
		display: inline-flex;
		align-items: center;
		gap: 8px;
	}
	.detached-pb-hint {
		font-size: 11px;
		color: var(--color-fg-faint);
	}
	.detached-pb-head {
		display: flex;
		align-items: center;
		justify-content: space-between;
		gap: 8px;
		padding: 10px 44px 10px 14px;
		border-bottom: 1px solid var(--color-border);
		background: var(--color-surface);
		cursor: grab;
		user-select: none;
		flex-shrink: 0;
	}
	.detached-pb-head:active {
		cursor: grabbing;
	}
	.detached-pb-title {
		display: inline-flex;
		align-items: center;
		gap: 7px;
		font-size: 12.5px;
		font-weight: 600;
		color: var(--color-fg);
	}
	.detached-dock-btn {
		display: inline-flex;
		align-items: center;
		gap: 3px;
		padding: 3px 8px;
		border-radius: var(--r-pill);
		border: 1px solid var(--color-border-strong);
		background: var(--color-surface);
		color: var(--color-fg-2);
		font-size: 11px;
		font-weight: 500;
		cursor: pointer;
	}
	.detached-dock-btn:hover {
		color: var(--color-fg);
	}
	.detached-pb-body {
		flex: 1;
		min-height: 0;
		overflow-y: auto;
		display: flex;
		flex-direction: column;
	}
	.detached-pb-body :global(.felt-board) {
		flex: 1;
		min-height: 100%;
	}
	.floating-tear-tab {
		position: fixed;
		z-index: 120;
		opacity: 1;
		display: inline-flex;
		align-items: center;
		justify-content: center;
		gap: 6px;
		box-sizing: border-box;
		border: 1px solid var(--color-frame-border);
		background: var(--color-surface);
		color: var(--color-fg);
		font-family: var(--font-display);
		font-size: 11px;
		font-weight: 600;
		letter-spacing: 0.02em;
		pointer-events: none;
		user-select: none;
		will-change: left, top, transform;
	}
	.ft-icon {
		display: inline-flex;
		align-items: center;
		justify-content: center;
		flex-shrink: 0;
		will-change: transform;
	}
	.ft-label {
		white-space: nowrap;
		will-change: transform;
	}
	/* Exact concave folder-tab ears in unrotated pill frame (viewBox 22x37)
	   (rotated -90deg -> left is bottom, right is top, bottom is drawer wall, top is outer edge) */
	.ft-ear {
		position: absolute;
		top: -1px;
		width: 22px;
		height: 37px;
		pointer-events: none;
		transform-origin: 11px center;
		shape-rendering: geometricPrecision;
	}
	.ft-ear-top {
		right: -12px;
	}
	.ft-ear-bottom {
		left: -12px;
	}
	@keyframes ghostFadeIn {
		from {
			opacity: 0;
		}
		to {
			opacity: 1;
		}
	}
	.dock-ghost {
		position: absolute;
		top: 0;
		bottom: 8px;
		left: 8px;
		right: 372px;
		z-index: 15;
		border-radius: 14px;
		border: 2px dashed var(--color-fg-muted);
		background: color-mix(in srgb, var(--color-tray) 72%, transparent);
		backdrop-filter: blur(6px);
		display: grid;
		place-items: center;
		font-size: 12.5px;
		font-weight: 600;
		color: var(--color-fg);
		pointer-events: none;
		animation: ghostFadeIn 160ms ease both;
	}
	.drawer-head {
		display: flex;
		align-items: center;
		justify-content: space-between;
		margin: 0 12px;
		padding: 12px 2px 10px;
		border-bottom: 1px solid var(--color-border);
		background: var(--color-surface);
		flex-shrink: 0;
	}

	/* Crisp directional vertical swap when switching sidebar folder tabs */
	@keyframes side-in-below {
		from {
			opacity: 0;
			transform: translateY(8px);
		}
		to {
			opacity: 1;
			transform: translateY(0);
		}
	}
	@keyframes side-in-above {
		from {
			opacity: 0;
			transform: translateY(-8px);
		}
		to {
			opacity: 1;
			transform: translateY(0);
		}
	}
	.side-swap.from-below {
		animation: side-in-below 200ms var(--ease-smooth) backwards;
	}
	.side-swap.from-above {
		animation: side-in-above 200ms var(--ease-smooth) backwards;
	}
	.drawer-title {
		display: inline-flex;
		align-items: center;
		gap: 7px;
		font-family: var(--font-display);
		font-size: 15.5px;
		font-weight: 700;
		letter-spacing: -0.02em;
		color: var(--color-fg);
	}
	.head-count {
		font-family: var(--font-mono);
		font-size: 10.5px;
		padding: 1px 6px;
		border-radius: var(--r-pill);
		background: var(--color-tray);
		color: var(--color-fg-muted);
	}
	.collapse-btn {
		width: 26px;
		height: 26px;
		border: 0;
		background: transparent;
		border-radius: 6px;
		color: var(--color-fg-muted);
		cursor: pointer;
		display: grid;
		place-items: center;
	}
	.collapse-btn:hover {
		background: var(--color-surface-2);
		color: var(--color-fg);
	}
	.drawer-scroll {
		flex: 1;
		overflow: auto;
		padding: 12px 12px 24px;
		background: var(--color-surface);
		display: flex;
		flex-direction: column;
	}
	.drawer-scroll.is-decision,
	.drawer-scroll.is-pinboard {
		padding-bottom: 0;
		overflow: hidden;
	}
	.decision-swap,
	.pinboard-swap {
		flex: 1;
		min-height: 0;
		display: flex;
		flex-direction: column;
	}
	.decision-rail {
		flex: 1;
		min-height: 0;
	}
	.decision-tray {
		flex: 1;
		min-height: 0;
		display: flex;
		flex-direction: column;
	}
	.decision-card {
		position: relative;
		flex: 1;
		min-height: 0;
		display: flex;
		flex-direction: column;
	}
	.decision-card::before {
		content: '';
		position: absolute;
		left: 0;
		right: 0;
		top: 0;
		height: 36px;
		pointer-events: none;
		z-index: 3;
		opacity: 0;
		background: linear-gradient(
			to top,
			color-mix(in srgb, var(--color-surface) 0%, transparent) 0%,
			color-mix(in srgb, var(--color-surface) 4%, transparent) 22%,
			color-mix(in srgb, var(--color-surface) 18%, transparent) 45%,
			color-mix(in srgb, var(--color-surface) 48%, transparent) 68%,
			color-mix(in srgb, var(--color-surface) 84%, transparent) 86%,
			var(--color-surface) 100%
		);
		transition: opacity 220ms var(--ease-smooth);
	}
	.decision-card::after {
		content: '';
		position: absolute;
		left: 0;
		right: 0;
		top: 0;
		height: 36px;
		pointer-events: none;
		z-index: 3;
		opacity: 0;
		background: url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' width='120' height='120'%3E%3Cfilter id='g'%3E%3CfeTurbulence type='fractalNoise' baseFrequency='1.1' numOctaves='3' stitchTiles='stitch'/%3E%3C/filter%3E%3Crect width='100%25' height='100%25' filter='url(%23g)' opacity='0.14'/%3E%3C/svg%3E");
		-webkit-mask-image: linear-gradient(
			to top,
			transparent 0%,
			rgba(0, 0, 0, 0.85) 55%,
			transparent 100%
		);
		mask-image: linear-gradient(
			to top,
			transparent 0%,
			rgba(0, 0, 0, 0.85) 55%,
			transparent 100%
		);
		transition: opacity 220ms var(--ease-smooth);
	}
	.decision-card.has-top-overflow::before {
		opacity: 1;
	}
	.decision-card.has-top-overflow::after {
		opacity: 0.9;
	}
	:global([data-theme='dark']) .decision-card.has-top-overflow::after {
		opacity: 0.55;
	}
	.decision-fields {
		flex: 1;
		min-height: 0;
		overflow: auto;
		padding: 10px 12px 18px;
		gap: 6px;
	}
	.decision-fields > * {
		flex-shrink: 0;
	}
	.decision-fields > :global(.ta-grow) {
		flex: 1 1 72px;
		min-height: 72px;
		overflow: hidden;
	}
	.decision-fields > :global(.ta-primary) {
		flex: 1 1 72px;
		min-height: 72px;
	}
	.decision-footer {
		position: relative;
		flex-shrink: 0;
		background: var(--color-surface);
		padding: 10px 12px 10px;
		gap: 7px;
		z-index: 2;
	}
	.decision-footer::before {
		content: '';
		position: absolute;
		left: 0;
		right: 0;
		bottom: calc(100% - 1px);
		height: 44px;
		pointer-events: none;
		opacity: 0;
		background: linear-gradient(
			to bottom,
			color-mix(in srgb, var(--color-surface) 0%, transparent) 0%,
			color-mix(in srgb, var(--color-surface) 4%, transparent) 22%,
			color-mix(in srgb, var(--color-surface) 18%, transparent) 45%,
			color-mix(in srgb, var(--color-surface) 48%, transparent) 68%,
			color-mix(in srgb, var(--color-surface) 84%, transparent) 86%,
			var(--color-surface) 100%
		);
		transition: opacity 220ms var(--ease-smooth);
	}
	.decision-footer::after {
		content: '';
		position: absolute;
		left: 0;
		right: 0;
		bottom: calc(100% - 1px);
		height: 44px;
		pointer-events: none;
		opacity: 0;
		background: url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' width='120' height='120'%3E%3Cfilter id='g'%3E%3CfeTurbulence type='fractalNoise' baseFrequency='1.1' numOctaves='3' stitchTiles='stitch'/%3E%3C/filter%3E%3Crect width='100%25' height='100%25' filter='url(%23g)' opacity='0.14'/%3E%3C/svg%3E");
		-webkit-mask-image: linear-gradient(
			to bottom,
			transparent 0%,
			rgba(0, 0, 0, 0.85) 55%,
			transparent 100%
		);
		mask-image: linear-gradient(
			to bottom,
			transparent 0%,
			rgba(0, 0, 0, 0.85) 55%,
			transparent 100%
		);
		transition: opacity 220ms var(--ease-smooth);
	}
	.decision-footer.has-overflow::before {
		opacity: 1;
	}
	.decision-footer.has-overflow::after {
		opacity: 0.9;
	}
	:global([data-theme='dark']) .decision-footer.has-overflow::after {
		opacity: 0.55;
	}

	/* Tight cohesive folder-tab stack with physical plane depth (inactive recessed under drawer, active on top) */
	.folder-rail {
		position: absolute;
		top: 38px;
		bottom: 24px;
		right: 100%;
		display: flex;
		flex-direction: column;
		gap: 11px;
		pointer-events: auto;
		z-index: 2;
		touch-action: none;
	}
	.folder-rail .pb-slot {
		height: var(--pb-h, 93px);
		margin-bottom: 0;
		transition:
			height 220ms cubic-bezier(0.22, 1, 0.36, 1),
			margin-bottom 220ms cubic-bezier(0.22, 1, 0.36, 1);
	}
	.folder-rail .pb-slot.is-collapsed {
		height: 0;
		margin-bottom: -11px;
		overflow: hidden;
		pointer-events: none;
	}
	.folder-rail .pb-slot .pin-tab {
		opacity: 1;
		transition:
			opacity 160ms ease-out,
			color 180ms cubic-bezier(0.22, 1, 0.36, 1),
			background-color 180ms cubic-bezier(0.22, 1, 0.36, 1),
			border-color 180ms cubic-bezier(0.22, 1, 0.36, 1),
			transform 200ms cubic-bezier(0.22, 1, 0.36, 1),
			border-radius 180ms cubic-bezier(0.22, 1, 0.36, 1),
			box-shadow 180ms cubic-bezier(0.22, 1, 0.36, 1);
	}
	.folder-rail .pb-slot.is-ghost .pin-tab {
		visibility: hidden;
		pointer-events: none;
	}
	.folder-tab.pin-tab.is-peeling,
	.folder-tab.pin-tab.is-peeling:active,
	.folder-tab.pin-tab.active.is-peeling,
	.folder-tab.pin-tab.active.is-peeling:active {
		transform: translateX(var(--detach-x, 0px));
		width: 36px;
		margin-right: 0;
		border: 1px solid var(--color-frame-border);
		border-radius: 11px 11px 11px 11px;
		background: var(--color-surface);
		color: var(--color-fg);
		box-shadow: 0 6px 18px rgba(0, 0, 0, 0.22);
		transition:
			border-radius 160ms cubic-bezier(0.22, 1, 0.36, 1),
			box-shadow 160ms cubic-bezier(0.22, 1, 0.36, 1);
	}
	.folder-tab.pin-tab.active.is-peeling::before {
		display: none;
	}
	.rail-spacer {
		flex: 1;
		min-height: 8px;
		pointer-events: none;
	}
	.folder-tab {
		--tab-bg: var(--color-surface-2);
		--tab-border: var(--color-frame-border);
		position: relative;
		width: 36px;
		margin-left: auto;
		margin-right: 0;
		border: 1px solid var(--tab-border);
		border-right: 0;
		background: var(--tab-bg);
		color: var(--color-fg-muted);
		border-radius: 11px 0 0 11px;
		padding: 13px 4px;
		display: flex;
		flex-direction: column;
		align-items: center;
		gap: 6px;
		cursor: grab;
		transform: none;
		touch-action: none;
		/* Subtle recessed tuck shadow where inactive tabs slip behind the card edge */
		box-shadow:
			inset -5px 0 7px -5px rgba(0, 0, 0, 0.2),
			-1px 1px 3px rgba(0, 0, 0, 0.04);
		transition:
			color 220ms cubic-bezier(0.22, 1, 0.36, 1),
			background-color 220ms cubic-bezier(0.22, 1, 0.36, 1),
			border-color 220ms cubic-bezier(0.22, 1, 0.36, 1),
			box-shadow 220ms cubic-bezier(0.22, 1, 0.36, 1),
			width 220ms cubic-bezier(0.22, 1, 0.36, 1),
			margin-right 220ms cubic-bezier(0.22, 1, 0.36, 1);
	}
	.folder-tab:hover:not(.active) {
		--tab-bg: var(--color-surface);
		color: var(--color-fg);
		transform: none;
		box-shadow:
			inset -3px 0 5px -4px rgba(0, 0, 0, 0.12),
			-2px 2px 5px rgba(0, 0, 0, 0.05);
	}
	.folder-tab:active {
		cursor: grabbing;
		transform: none;
	}
	.folder-tab.active,
	.folder-tab.active:hover,
	.folder-tab.active:active {
		--tab-bg: var(--color-surface);
		--tab-border: var(--color-frame-border);
		width: 38px;
		margin-right: -2px;
		border: 0;
		border-radius: 11px 0 0 11px;
		background: var(--tab-bg);
		color: var(--color-fg);
		padding: 13px 4px;
		z-index: 5;
		transform: none;
		box-shadow: none;
	}
	/* Exact straight 1px left line strictly between the top & bottom 11px SVG ears (zero double-curve!) */
	.folder-tab.active::before {
		content: '';
		position: absolute;
		left: 0;
		top: 10px;
		bottom: 10px;
		width: 1px;
		background: var(--tab-border);
		pointer-events: none;
	}
	.folder-tab.active.is-dormant,
	.folder-tab.active.is-dormant:hover {
		color: var(--color-fg-muted);
		box-shadow: none;
	}
	.folder-tab.pin-tab.active:not(.is-dormant),
	.folder-tab.pin-tab.active:not(.is-dormant):hover,
	.folder-tab.pin-tab.active:not(.is-dormant):active {
		color: var(--color-fg);
	}
	:global([data-theme='dark']) .folder-tab.pin-tab.active:not(.is-dormant),
	:global([data-theme='dark']) .folder-tab.pin-tab.active:not(.is-dormant):hover,
	:global([data-theme='dark']) .folder-tab.pin-tab.active:not(.is-dormant):active {
		color: var(--color-fg);
	}

	@keyframes ear-bloom-top {
		from {
			transform: scaleY(0.15);
		}
		to {
			transform: scaleY(1);
		}
	}
	@keyframes ear-bloom-bottom {
		from {
			transform: scaleY(-0.15);
		}
		to {
			transform: scaleY(-1);
		}
	}

	/* Ears overlap exactly 11px inside tab + 11px concave flare outside (flush with straight ::before line!) */
	.ear {
		position: absolute;
		left: 0;
		width: 37px;
		height: 22px;
		display: block;
		pointer-events: none;
		shape-rendering: geometricPrecision;
		transition: transform 200ms cubic-bezier(0.22, 1, 0.36, 1);
	}
	.ear.top {
		top: -11px;
		transform-origin: center 11px;
		animation: ear-bloom-top 180ms cubic-bezier(0.22, 1, 0.36, 1) both;
	}
	.ear.bottom {
		bottom: -11px;
		transform-origin: center 11px;
		transform: scaleY(-1);
		animation: ear-bloom-bottom 180ms cubic-bezier(0.22, 1, 0.36, 1) both;
	}
	.v-label {
		writing-mode: vertical-rl;
		text-orientation: mixed;
		transform: rotate(180deg);
		font-family: var(--font-display);
		font-size: 11px;
		font-weight: 600;
		letter-spacing: 0.02em;
	}
	.v-badge {
		font-family: var(--font-mono);
		font-size: 9.5px;
		font-weight: 700;
		min-width: 16px;
		height: 16px;
		padding: 0 4px;
		border-radius: var(--r-pill);
		background: var(--color-cta);
		color: var(--color-on-cta);
		display: grid;
		place-items: center;
	}
	.folder-tab.pin-tab.active .v-badge {
		background: var(--color-cta);
		color: var(--color-on-cta);
	}
	:global([data-theme='dark']) .folder-tab.pin-tab.active .v-badge {
		background: var(--color-cta);
		color: var(--color-on-cta);
	}

	/* Project header + sliding underline tabs */
	.proj-head {
		margin-bottom: 18px;
		display: flex;
		align-items: stretch;
		gap: 18px;
	}
	.proj-cover {
		position: relative;
		appearance: none;
		padding: 0;
		align-self: stretch;
		width: 184px;
		min-height: 104px;
		max-height: 180px;
		border-radius: 13px;
		overflow: hidden;
		border: 1px solid var(--color-frame-border);
		background: var(--color-surface);
		box-shadow: var(--shadow-xs);
		flex-shrink: 0;
		cursor: zoom-in;
		display: block;
		transition: border-color 140ms var(--ease-out);
	}
	.proj-cover:hover {
		border-color: var(--color-fg-faint);
	}
	.proj-cover:focus-visible {
		outline: 2px solid var(--color-accent);
		outline-offset: 2px;
	}
	.proj-cover img {
		position: absolute;
		inset: 0;
		width: 100%;
		height: 100%;
		object-fit: cover;
		display: block;
	}
	.ph-info {
		min-width: 0;
		flex: 1;
		display: flex;
		flex-direction: column;
		justify-content: center;
	}
	.ph-title {
		display: flex;
		align-items: center;
		gap: 8px;
		flex-wrap: wrap;
	}
	h1 {
		margin: 0;
		font-family: var(--font-display);
		font-size: 28px;
		font-weight: 800;
		letter-spacing: -0.03em;
		line-height: 1.08;
	}
	.ph-meta {
		margin-top: 10px;
		display: flex;
		align-items: center;
		flex-wrap: wrap;
		gap: 8px;
		font-size: 13px;
		color: var(--color-fg-muted);
	}
	.ph-desc {
		appearance: none;
		border: 0;
		background: transparent;
		padding: 0;
		text-align: left;
		font-family: inherit;
		margin: 5px 0 0;
		font-size: 13px;
		line-height: 1.44;
		color: var(--color-fg-muted);
		display: -webkit-box;
		-webkit-line-clamp: 2;
		line-clamp: 2;
		-webkit-box-orient: vertical;
		overflow: hidden;
		max-width: 720px;
		cursor: pointer;
		transition: color 140ms var(--ease-out);
	}
	.ph-desc:hover {
		color: var(--color-fg-2);
	}
	.ph-desc.expanded {
		display: block;
		-webkit-line-clamp: unset;
		line-clamp: unset;
		overflow: visible;
	}
	.maker-anchor {
		position: relative;
		display: inline-flex;
	}
	.maker-pill {
		appearance: none;
		display: inline-flex;
		align-items: center;
		gap: 6px;
		padding: 2px 9px 2px 3px;
		border-radius: var(--r-pill);
		border: 1px solid var(--color-frame-border);
		background: var(--color-tray);
		color: var(--color-fg);
		font-family: var(--font-display);
		font-size: 12.5px;
		font-weight: 700;
		cursor: pointer;
		transition:
			background-color 140ms var(--ease-out),
			border-color 140ms var(--ease-out);
	}
	.maker-pill:hover,
	.maker-pill.open {
		background: var(--color-surface-2);
		border-color: var(--color-fg-faint);
	}
	.maker-pill-av {
		width: 20px;
		height: 20px;
		border-radius: 50%;
		object-fit: cover;
		flex-shrink: 0;
	}
	.maker-pill-av.fallback,
	.mf-av.fallback {
		display: grid;
		place-items: center;
		background: hsl(var(--hue, 210) 58% 88%);
		color: hsl(var(--hue, 210) 52% 28%);
		font-family: var(--font-display);
		font-weight: 800;
	}
	.maker-pill-av.fallback {
		font-size: 8.5px;
	}
	:global([data-theme='dark']) .maker-pill-av.fallback,
	:global([data-theme='dark']) .mf-av.fallback {
		background: hsl(var(--hue, 210) 40% 24%);
		color: hsl(var(--hue, 210) 70% 82%);
	}
	.maker-flyout {
		position: absolute;
		top: calc(100% + 8px);
		left: 0;
		width: 276px;
		padding: 12px;
		border-radius: var(--r-card);
		background: var(--color-surface);
		border: 1px solid var(--color-frame-border);
		box-shadow: var(--shadow-pop);
		z-index: 60;
		display: flex;
		flex-direction: column;
		gap: 10px;
	}
	.mf-head {
		display: flex;
		align-items: center;
		gap: 10px;
	}
	.mf-av {
		width: 34px;
		height: 34px;
		border-radius: 50%;
		object-fit: cover;
		flex-shrink: 0;
	}
	.mf-av.fallback {
		font-size: 12px;
	}
	.mf-title {
		flex: 1;
		min-width: 0;
		display: flex;
		flex-direction: column;
	}
	.mf-name {
		font-family: var(--font-display);
		font-size: 13.5px;
		font-weight: 700;
		color: var(--color-fg);
		white-space: nowrap;
		overflow: hidden;
		text-overflow: ellipsis;
	}
	.mf-handle {
		font-size: 11.5px;
		color: var(--color-fg-muted);
	}
	.mf-rows {
		display: flex;
		flex-direction: column;
		gap: 6px;
		padding: 9px 10px;
		border-radius: var(--r-control);
		background: var(--color-tray);
		border: 1px solid var(--color-border);
	}
	.mf-row {
		display: flex;
		align-items: center;
		justify-content: space-between;
		gap: 10px;
		font-size: 12px;
	}
	.mf-k {
		color: var(--color-fg-muted);
		font-weight: 600;
	}
	.mf-v {
		color: var(--color-fg);
		font-weight: 600;
	}
	code.mf-v {
		font-family: var(--font-mono);
		font-size: 11px;
	}
	.mf-v.link {
		color: inherit;
		text-decoration: underline;
		text-underline-offset: 2px;
	}
	.mf-v.cap {
		text-transform: capitalize;
	}
	.sep {
		opacity: 0.4;
	}
	.sha {
		font-family: var(--font-mono);
		font-size: 11px;
		padding: 2px 6px;
		border-radius: 5px;
		background: var(--color-tray);
		border: 1px solid var(--color-border);
		color: var(--color-fg-2);
	}
	.meta-links {
		display: inline-flex;
		align-items: center;
		gap: 14px;
		margin-left: auto;
	}
	.meta-links a {
		color: var(--color-fg-2);
		font-weight: 500;
		text-decoration: underline;
		text-decoration-color: var(--color-border-strong);
		text-underline-offset: 3px;
		transition:
			color 140ms var(--ease-out),
			text-decoration-color 140ms var(--ease-out);
	}
	.meta-links a:hover {
		color: var(--color-fg);
		text-decoration-color: var(--color-fg);
	}
	.chip {
		padding: 2px 8px;
		border-radius: var(--r-badge);
		font-size: 11px;
		font-weight: 500;
		background: var(--color-tray);
		border: 1px solid var(--color-border);
		color: var(--color-fg-muted);
		text-transform: capitalize;
	}
	.badge {
		padding: 2px 7px;
		border-radius: var(--r-badge);
		font-size: 11px;
		font-weight: 500;
	}
	.badge.ok {
		background: var(--color-ok-soft);
		color: var(--color-ok-text);
	}
	.badge.warn {
		background: var(--color-warn-soft);
		color: var(--color-warn-text);
	}
	.badge.info {
		background: var(--color-info-soft);
		color: var(--color-info-text);
	}
	.badge.danger {
		background: var(--color-danger-soft);
		color: var(--color-danger-text);
	}
	.badge.neutral {
		background: var(--color-surface);
		color: var(--color-fg-muted);
		border: 1px solid var(--color-border);
	}
	.overall-progress {
		display: flex;
		align-items: center;
		justify-content: space-between;
		padding: 9px 12px;
		border-radius: var(--r-card);
		background: var(--color-tray);
		border: 1px solid var(--color-border);
	}
	.overall-lbl {
		font-family: var(--font-display);
		font-size: 12.5px;
		font-weight: 700;
		color: var(--color-fg);
	}
	.prev-note {
		margin-bottom: 12px;
		padding: 9px 13px;
		border-radius: var(--r-card);
		background: var(--color-warn-soft);
		color: var(--color-warn-text);
		font-size: 12.5px;
		display: flex;
		flex-wrap: wrap;
		align-items: center;
		gap: 8px;
	}
	.inline-jump {
		margin-left: auto;
		border: 0;
		background: transparent;
		color: inherit;
		font-weight: 600;
		font-size: 12px;
		text-decoration: underline;
		cursor: pointer;
	}

	/* Floating bottom-center liquid-glass pill tab switcher */
	.tabs-dock {
		position: absolute;
		bottom: 18px;
		left: 50%;
		transform: translateX(-50%);
		z-index: 20;
		max-width: calc(100% - 76px);
		pointer-events: none;
	}
	.tabs {
		position: relative;
		display: inline-flex;
		align-items: center;
		gap: 2px;
		padding: 4px;
		border-radius: 999px;
		background: color-mix(in srgb, var(--color-surface) 78%, transparent);
		backdrop-filter: blur(18px) saturate(160%);
		border: 1px solid var(--color-frame-border);
		box-shadow:
			0 12px 34px rgba(0, 0, 0, 0.22),
			0 2px 8px rgba(0, 0, 0, 0.12);
		margin-bottom: 0;
		flex-shrink: 0;
		user-select: none;
		touch-action: none;
		max-width: 100%;
		overflow-x: auto;
		overflow-y: hidden;
		scrollbar-width: none;
		pointer-events: auto;
	}
	:global([data-theme='dark']) .tabs {
		background: rgba(18, 18, 22, 0.72);
		border-color: rgba(255, 255, 255, 0.16);
		box-shadow:
			0 14px 38px rgba(0, 0, 0, 0.72),
			inset 0 1px 0 rgba(255, 255, 255, 0.12);
	}
	.tabs::-webkit-scrollbar {
		display: none;
	}
	.tabs.is-dragging {
		cursor: grabbing;
	}
	.tabs button {
		position: relative;
		z-index: 1;
		border: 0;
		background: transparent;
		padding: 6px 13px;
		border-radius: 999px;
		font-family: var(--font-display);
		font-size: 13px;
		font-weight: 700;
		color: var(--color-fg-muted);
		cursor: pointer;
		display: inline-flex;
		align-items: center;
		gap: 5px;
		white-space: nowrap;
		transition: color 160ms var(--ease-smooth);
	}
	.tabs.is-dragging button {
		cursor: grabbing;
	}
	.tabs button:hover,
	.tabs button.active {
		color: var(--color-fg);
	}
	.tab-ind {
		position: absolute;
		top: 4px;
		bottom: 4px;
		left: 0;
		border-radius: 999px;
		background: #ffffff;
		box-shadow:
			0 2px 8px rgba(15, 17, 21, 0.08),
			0 0 0 1px rgba(15, 17, 21, 0.05);
		transform-origin: center center;
		transition: box-shadow 180ms var(--ease-out);
		pointer-events: none;
		z-index: 0;
		will-change: transform, width;
	}
	:global([data-theme='dark']) .tab-ind {
		background: rgba(255, 255, 255, 0.12);
		box-shadow:
			0 2px 10px rgba(0, 0, 0, 0.55),
			inset 0 1px 0 rgba(255, 255, 255, 0.16);
	}
	.tab-ind.dragging {
		box-shadow:
			0 4px 14px rgba(15, 17, 21, 0.12),
			0 0 0 1px rgba(15, 17, 21, 0.08);
	}
	:global([data-theme='dark']) .tab-ind.dragging {
		background: rgba(255, 255, 255, 0.16);
		box-shadow:
			0 6px 18px rgba(0, 0, 0, 0.65),
			inset 0 1px 0 rgba(255, 255, 255, 0.24);
	}
	.tab-num {
		font-size: 11px;
		font-weight: 600;
		color: var(--color-fg-faint);
	}
	.pane-scroll {
		flex: 1;
		overflow: auto;
		padding: 20px 58px 84px 26px;
		scrollbar-width: none;
	}
	.pane-scroll::-webkit-scrollbar {
		display: none;
	}

	/* Nested trays */
	/* GitHub-commit-style Journal Entry timeline cards */
	.je-timeline {
		display: flex;
		flex-direction: column;
	}
	.je-group-head {
		display: grid;
		grid-template-columns: 26px minmax(0, 1fr);
		gap: 10px;
		align-items: center;
	}
	.je-group-head .je-rail {
		align-self: stretch;
	}
	.je-group-head:not(:first-child) .je-line.top {
		height: 24px;
	}
	.je-group-head:not(:first-child) .je-group-date {
		padding-top: 16px;
	}
	.je-group-date {
		margin: 0;
		font-size: 15.5px;
		font-weight: 700;
		letter-spacing: -0.015em;
		color: var(--color-fg);
		padding: 6px 0 8px;
	}
	.je-line {
		width: 1.5px;
		background: var(--color-frame-border);
	}
	.je-line.is-hidden {
		visibility: hidden;
	}
	.je-line.fill {
		flex: 1;
	}
	.je-item {
		display: grid;
		grid-template-columns: 26px minmax(0, 1fr);
		gap: 10px;
		align-items: stretch;
	}
	.je-rail {
		display: flex;
		flex-direction: column;
		align-items: center;
	}
	.je-line {
		width: 2px;
		background: var(--color-frame-border);
		flex-shrink: 0;
	}
	.je-line.top {
		height: 16px;
	}
	.je-line.bottom {
		flex: 1;
		min-height: 14px;
	}
	.je-node {
		width: 22px;
		height: 22px;
		border-radius: 50%;
		background: var(--color-tray);
		border: 1px solid var(--color-frame-border);
		color: var(--color-fg-muted);
		display: grid;
		place-items: center;
		flex-shrink: 0;
	}
	.je-card {
		background: var(--color-surface);
		border: 1px solid var(--color-frame-border);
		border-radius: var(--r-card);
		margin-bottom: 14px;
		overflow: visible;
	}
	.je-item:last-child .je-card {
		margin-bottom: 0;
	}
	.je-head {
		display: flex;
		align-items: center;
		justify-content: space-between;
		gap: 10px;
		padding: 9px 14px;
		background: var(--color-tray);
		border-bottom: 1px solid var(--color-border);
		border-radius: var(--r-card) var(--r-card) 0 0;
		flex-wrap: wrap;
	}
	.je-title-wrap {
		display: flex;
		align-items: baseline;
		gap: 8px;
		min-width: 0;
		flex: 1;
	}
	.je-title {
		font-family: var(--font-display);
		font-size: 13.5px;
		font-weight: 700;
		color: var(--color-fg);
		white-space: nowrap;
		overflow: hidden;
		text-overflow: ellipsis;
	}
	.je-date {
		font-size: 11.5px;
		color: var(--color-fg-faint);
		white-space: nowrap;
		flex-shrink: 0;
	}
	.je-actions {
		display: inline-flex;
		align-items: center;
		gap: 6px;
		flex-shrink: 0;
	}
	.je-lapse-btn {
		appearance: none;
		text-decoration: none;
		display: inline-flex;
		align-items: center;
		gap: 5px;
		height: 26px;
		padding: 0 9px;
		border-radius: var(--r-control);
		border: 1px solid var(--color-frame-border);
		background: var(--color-surface);
		color: var(--color-fg-2);
		font-family: var(--font-display);
		font-size: 11.5px;
		font-weight: 700;
		cursor: pointer;
		transition:
			background-color 140ms var(--ease-out),
			border-color 140ms var(--ease-out),
			color 140ms var(--ease-out);
	}
	.je-lapse-btn:hover {
		background: var(--color-surface-2);
		border-color: var(--color-border-strong);
		color: var(--color-fg);
	}
	.je-lapse-cnt {
		padding: 0 5px;
		border-radius: var(--r-pill);
		background: var(--color-surface-2);
		font-size: 10.5px;
		color: var(--color-fg-muted);
	}
	.je-hours-anchor {
		position: relative;
		display: inline-flex;
	}
	.je-hours-pill {
		appearance: none;
		display: inline-flex;
		align-items: center;
		gap: 5px;
		height: 26px;
		padding: 0 9px;
		border-radius: var(--r-control);
		border: 1px solid var(--color-frame-border);
		background: var(--color-surface);
		color: var(--color-fg);
		font-family: var(--font-display);
		font-size: 11.5px;
		font-weight: 700;
		cursor: pointer;
		transition:
			background-color 140ms var(--ease-out),
			border-color 140ms var(--ease-out);
	}
	.je-hours-pill:hover {
		background: var(--color-surface-2);
		border-color: var(--color-border-strong);
	}
	.je-hours-pill.cut {
		background: var(--color-warn-soft);
		border-color: rgba(217, 119, 6, 0.35);
		color: var(--color-warn-text);
	}
	:global([data-theme='dark']) .je-hours-pill.cut {
		background: rgba(245, 158, 11, 0.16);
		border-color: rgba(251, 191, 36, 0.35);
		color: #fcd34d;
	}
	.je-hours-pill.editing {
		padding: 0 7px 0 9px;
		border-color: var(--color-fg-muted);
		background: var(--color-surface-2);
		cursor: text;
	}
	.je-inline-input {
		width: 62px;
		border: 0;
		background: transparent;
		color: inherit;
		font-family: var(--font-display);
		font-size: 11.5px;
		font-weight: 700;
		outline: none;
		padding: 0;
	}
	.je-orig {
		opacity: 0.72;
		font-weight: 600;
	}
	.je-body {
		padding: 20px 22px;
	}

	.ro-pill {
		display: inline-flex;
		align-items: center;
		gap: 5px;
		height: 22px;
		padding: 0 9px;
		border-radius: 999px;
		background: var(--color-surface-2);
		border: 1px solid var(--color-frame-border);
		color: var(--color-fg-muted);
		font-size: 11px;
		font-weight: 600;
		letter-spacing: 0.01em;
	}
	.ro-pill.is-editing {
		background: var(--color-warn-soft, rgba(245, 158, 11, 0.12));
		border-color: rgba(245, 158, 11, 0.3);
		color: var(--color-warn-text, #b45309);
	}
	.ro-pill.is-sp {
		background: var(--color-info-soft, #eef2ff);
		border-color: rgba(99, 102, 241, 0.28);
		color: var(--color-info-text, #4338ca);
	}
	.sp-prefill-hint {
		margin: 0 0 2px;
		font-size: 11px;
		font-weight: 500;
		color: var(--color-fg-muted);
	}
	.btn-send-back {
		width: 100%;
		height: 34px;
		padding: 0 8px;
		border-radius: 999px;
		border: 1px solid #2563eb;
		background: #2563eb;
		color: #ffffff;
		font-family: var(--font-display);
		font-size: 12.5px;
		font-weight: 700;
		display: inline-flex;
		align-items: center;
		justify-content: center;
		gap: 5px;
		white-space: nowrap;
		cursor: pointer;
		transition: background-color 140ms ease, border-color 140ms ease, transform 120ms ease;
	}
	.btn-send-back:hover:not(:disabled) {
		background: #1d4ed8;
		border-color: #1d4ed8;
	}
	.btn-send-back:disabled {
		opacity: 0.55;
		cursor: default;
	}
	.ro-status {
		display: inline-flex;
		align-items: center;
		height: 22px;
		padding: 0 9px;
		border-radius: 999px;
		font-size: 11px;
		font-weight: 600;
		background: var(--color-surface-2);
		border: 1px solid var(--color-frame-border);
		color: var(--color-fg-muted);
	}
	.ro-status.is-ok {
		background: var(--color-ok-soft, rgba(16, 185, 129, 0.12));
		border-color: rgba(16, 185, 129, 0.28);
		color: var(--color-ok-text, #059669);
	}
	.ro-status.is-warn {
		background: var(--color-warn-soft, rgba(245, 158, 11, 0.12));
		border-color: rgba(245, 158, 11, 0.28);
		color: var(--color-warn-text, #b45309);
	}
	.ro-status.is-danger {
		background: var(--color-danger-soft, rgba(239, 68, 68, 0.12));
		border-color: rgba(239, 68, 68, 0.28);
		color: var(--color-danger-text, #dc2626);
	}
	.chk:disabled {
		cursor: default;
		opacity: 0.85;
	}

	/* Lapse picker modal */
	.lapse-modal {
		width: min(460px, 100%);
		gap: 12px;
	}
	.lapse-ico {
		width: 36px;
		height: 36px;
		border-radius: 11px;
		background: var(--color-tray);
		border: 1px solid var(--color-frame-border);
		display: grid;
		place-items: center;
		flex-shrink: 0;
	}
	.lapse-list {
		display: flex;
		flex-direction: column;
		gap: 6px;
	}
	.lapse-item {
		display: flex;
		align-items: center;
		gap: 10px;
		padding: 10px 12px;
		border-radius: var(--r-control);
		border: 1px solid var(--color-frame-border);
		background: var(--color-tray);
		text-decoration: none;
		color: inherit;
		transition:
			background-color 140ms var(--ease-out),
			border-color 140ms var(--ease-out);
	}
	.lapse-item:hover {
		background: var(--color-surface-2);
		border-color: var(--color-border-strong);
	}
	.lapse-item-ico {
		color: var(--color-fg-muted);
		display: grid;
		place-items: center;
		flex-shrink: 0;
	}
	.lapse-item-copy {
		flex: 1;
		min-width: 0;
		display: flex;
		flex-direction: column;
		gap: 1px;
	}
	.lapse-item-lbl {
		font-family: var(--font-display);
		font-size: 13px;
		font-weight: 700;
		color: var(--color-fg);
	}
	.lapse-item-url {
		font-family: var(--font-mono);
		font-size: 11px;
		color: var(--color-fg-muted);
		white-space: nowrap;
		overflow: hidden;
		text-overflow: ellipsis;
	}
	.lapse-item-ext {
		color: var(--color-fg-faint);
		display: grid;
		place-items: center;
		flex-shrink: 0;
	}

	.stack {
		display: flex;
		flex-direction: column;
		gap: 12px;
	}
	.two-col {
		display: grid;
		grid-template-columns: repeat(auto-fit, minmax(260px, 1fr));
		gap: 12px;
		align-items: start;
	}
	.tray {
		background: var(--color-tray);
		border: 1px solid var(--color-border);
		border-radius: var(--r-tray);
		padding: 6px;
	}
	.tray-head {
		display: flex;
		align-items: center;
		justify-content: space-between;
		gap: 8px;
		padding: 5px 10px 7px;
	}
	.mono-label {
		font-family: var(--font-mono);
		font-size: 11px;
		font-weight: 500;
		color: var(--color-fg-muted);
	}
	.sec-title {
		font-family: var(--font-display);
		font-size: 13px;
		font-weight: 700;
		letter-spacing: -0.015em;
		color: var(--color-fg);
	}
	.sec-meta {
		font-family: var(--font-sans);
		font-size: 11.5px;
		font-weight: 500;
		color: var(--color-fg-muted);
	}
	.mono-muted {
		font-family: var(--font-mono);
		font-size: 11px;
		color: var(--color-fg-faint);
	}
	.inner {
		background: var(--color-surface);
		border: 1px solid var(--color-border);
		border-radius: var(--r-card);
		overflow: hidden;
	}
	.inner-pad {
		background: var(--color-surface);
		border: 1px solid var(--color-border);
		border-radius: var(--r-card);
		padding: 12px 14px;
		font-size: 13px;
		line-height: 1.5;
		color: var(--color-fg-2);
	}
	.time-inner {
		padding: 11px 12px;
		transition: padding 220ms var(--ease-smooth);
	}
	.time-tray.compact:not(:hover) .time-inner {
		padding: 8px 10px;
	}
	.time-tray.compact:not(:hover) .tray-head {
		padding: 4px 10px 5px;
	}
	.time-tray .tray-head {
		transition: padding 220ms var(--ease-smooth);
	}
	.empty-pad {
		padding: 16px 14px;
		font-size: 12.5px;
		color: var(--color-fg-muted);
	}
	.lead-text {
		margin: 0;
		font-size: 14.5px;
		line-height: 1.55;
		color: var(--color-fg-2);
	}
	.code-ide-wrap {
		position: relative;
		flex: 1;
		min-height: 0;
		width: 100%;
		height: 100%;
		display: flex;
		background: #1e1e1e;
	}
	.code-ide-frame {
		flex: 1;
		width: 100%;
		height: 100%;
		border: none;
		display: block;
	}
	.code-spaces-fab {
		position: absolute;
		top: 6px;
		right: 14px;
		z-index: 10;
		display: inline-flex;
		align-items: center;
		gap: 5px;
		padding: 4px 10px;
		border-radius: var(--r-pill);
		border: 1px solid rgba(255, 255, 255, 0.16);
		background: rgba(18, 18, 22, 0.85);
		backdrop-filter: blur(8px);
		color: #f4f4f5;
		font-size: 11.5px;
		font-weight: 500;
		text-decoration: none;
		cursor: pointer;
		box-shadow: 0 4px 14px rgba(0, 0, 0, 0.3);
		transition: background 120ms ease, border-color 120ms ease;
	}
	.code-spaces-fab:hover {
		background: rgba(34, 34, 40, 0.95);
		border-color: rgba(255, 255, 255, 0.3);
	}
	.spaces-backdrop {
		position: fixed;
		inset: 0;
		z-index: 95;
		background: rgba(0, 0, 0, 0.68);
		backdrop-filter: blur(6px);
		display: grid;
		place-items: center;
		padding: 24px;
	}
	.spaces-modal {
		width: min(620px, calc(100vw - 48px));
		max-height: calc(100dvh - 48px);
		background: var(--color-surface);
		border: 1px solid var(--color-border-strong);
		border-radius: 14px;
		overflow: hidden;
		display: flex;
		flex-direction: column;
		box-shadow: 0 24px 64px rgba(0, 0, 0, 0.45);
	}
	.spaces-head {
		display: flex;
		align-items: center;
		justify-content: space-between;
		gap: 12px;
		padding: 14px 16px 10px;
	}
	.spaces-head-text {
		display: flex;
		flex-direction: column;
		gap: 2px;
	}
	.spaces-head-text strong {
		font-size: 14px;
		color: var(--color-fg);
	}
	.spaces-sub code {
		font-family: var(--font-mono);
		font-size: 11px;
		color: var(--color-fg-muted);
	}
	.spaces-close {
		width: 28px;
		height: 28px;
		border-radius: 8px;
		border: 1px solid var(--color-border);
		background: var(--color-tray);
		color: var(--color-fg-2);
		display: grid;
		place-items: center;
		cursor: pointer;
	}
	.spaces-close:hover {
		color: var(--color-fg);
	}
	.spaces-tabs {
		display: flex;
		gap: 4px;
		padding: 0 16px 10px;
		border-bottom: 1px solid var(--color-border);
	}
	.spaces-tab {
		padding: 5px 11px;
		border-radius: var(--r-pill);
		border: 1px solid transparent;
		background: transparent;
		color: var(--color-fg-muted);
		font-size: 12px;
		font-weight: 500;
		cursor: pointer;
	}
	.spaces-tab:hover {
		color: var(--color-fg);
		background: var(--color-tray);
	}
	.spaces-tab.active {
		background: var(--color-tray);
		border-color: var(--color-border-strong);
		color: var(--color-fg);
	}
	.spaces-body {
		padding: 16px;
		overflow-y: auto;
		display: flex;
		flex-direction: column;
		gap: 12px;
	}
	.spaces-lead {
		margin: 0;
		font-size: 12.5px;
		line-height: 1.5;
		color: var(--color-fg-muted);
	}
	.spaces-cmd-box {
		display: flex;
		align-items: center;
		gap: 8px;
		padding: 10px 12px;
		border-radius: 9px;
		border: 1px solid var(--color-border-strong);
		background: var(--color-tray);
	}
	.spaces-cmd {
		flex: 1;
		min-width: 0;
		font-family: var(--font-mono);
		font-size: 11.5px;
		color: var(--color-fg);
		overflow-x: auto;
		white-space: nowrap;
	}
	.spaces-copy-btn {
		display: inline-flex;
		align-items: center;
		gap: 4px;
		padding: 4px 10px;
		border-radius: 6px;
		border: 1px solid var(--color-border-strong);
		background: var(--color-surface);
		color: var(--color-fg);
		font-size: 11.5px;
		font-weight: 500;
		cursor: pointer;
		flex-shrink: 0;
	}
	.spaces-steps {
		margin: 0;
		padding-left: 18px;
		display: flex;
		flex-direction: column;
		gap: 7px;
		font-size: 12.5px;
		line-height: 1.5;
		color: var(--color-fg-2);
	}
	.spaces-steps code {
		font-family: var(--font-mono);
		font-size: 11.5px;
		padding: 1px 5px;
		border-radius: 4px;
		background: var(--color-tray);
		border: 1px solid var(--color-border);
	}
	.spaces-note {
		padding: 9px 12px;
		border-radius: 8px;
		border: 1px solid var(--color-border);
		background: var(--color-tray);
		font-size: 11.5px;
		line-height: 1.45;
		color: var(--color-fg-muted);
	}
	.spaces-note code {
		font-family: var(--font-mono);
		font-size: 11px;
	}
	.spaces-foot {
		display: flex;
		align-items: center;
		justify-content: flex-end;
		gap: 8px;
		padding: 12px 16px;
		border-top: 1px solid var(--color-border);
		background: var(--color-tray);
	}
	.code-btn {
		display: inline-flex;
		align-items: center;
		gap: 5px;
		padding: 6px 12px;
		border-radius: 7px;
		border: 1px solid var(--color-border-strong);
		background: var(--color-surface);
		color: var(--color-fg-2);
		font-size: 12px;
		font-weight: 500;
		text-decoration: none;
		cursor: pointer;
	}
	.code-btn.primary {
		background: var(--color-fg);
		color: var(--color-bg);
		border-color: var(--color-fg);
	}
	.code-split {
		display: grid;
		grid-template-columns: 224px minmax(0, 1fr);
		gap: 12px;
		min-height: 460px;
	}
	.tree-tray {
		display: flex;
		flex-direction: column;
	}
	.tree-inner {
		flex: 1;
		background: var(--color-surface);
		border: 1px solid var(--color-border);
		border-radius: var(--r-card);
		padding: 8px;
		overflow: auto;
	}
	.editor-pane {
		min-width: 0;
		overflow: hidden;
	}
	.past-wrap {
		display: flex;
		flex-direction: column;
		gap: 12px;
	}
	.past-head {
		display: flex;
		flex-wrap: wrap;
		align-items: baseline;
		justify-content: space-between;
		gap: 8px;
		padding: 0 2px;
	}
	.past-head-left {
		display: flex;
		align-items: baseline;
		gap: 8px;
	}
	.past-title {
		font-size: 15px;
		font-weight: 700;
		color: var(--color-fg);
		letter-spacing: -0.015em;
	}
	.past-sub {
		font-size: 12.5px;
		color: var(--color-fg-muted);
	}
	.past-stats {
		display: flex;
		align-items: center;
		gap: 6px;
		font-size: 12px;
		color: var(--color-fg-muted);
	}
	.past-stats strong {
		color: var(--color-fg);
		font-weight: 600;
	}
	.past-dot {
		opacity: 0.45;
	}
	.past-empty {
		border: 1px dashed var(--color-border-strong);
		border-radius: var(--r-card);
		text-align: center;
	}
	.past-grid {
		display: grid;
		grid-template-columns: repeat(auto-fill, minmax(320px, 1fr));
		gap: 12px;
	}
	.past-card {
		background: var(--color-surface);
		border: 1px solid var(--color-border);
		border-radius: var(--r-tray);
		overflow: hidden;
		display: flex;
		flex-direction: column;
		transition: border-color 140ms ease, transform 140ms ease;
	}
	.past-card:hover {
		border-color: var(--color-border-strong);
	}
	.past-cover-btn {
		position: relative;
		display: block;
		width: 100%;
		aspect-ratio: 16 / 9;
		padding: 0;
		border: none;
		border-bottom: 1px solid var(--color-border);
		background: var(--color-tray);
		overflow: hidden;
		cursor: zoom-in;
	}
	.past-cover-btn img {
		width: 100%;
		height: 100%;
		object-fit: cover;
		display: block;
		transition: transform 240ms cubic-bezier(0.22, 1, 0.36, 1);
	}
	.past-cover-btn:hover img {
		transform: scale(1.03);
	}
	.past-cover-chip {
		position: absolute;
		top: 10px;
		left: 10px;
		padding: 3px 9px;
		border-radius: var(--r-pill);
		font-size: 11px;
		font-weight: 600;
		background: rgba(12, 12, 14, 0.72);
		color: #f4f4f5;
		backdrop-filter: blur(8px);
		border: 1px solid rgba(255, 255, 255, 0.14);
	}
	.past-card-body {
		padding: 13px 14px 12px;
		display: flex;
		flex-direction: column;
		gap: 8px;
		flex: 1;
	}
	.past-card-top {
		display: flex;
		align-items: center;
		justify-content: space-between;
		gap: 8px;
	}
	.past-card-name {
		margin: 0;
		font-size: 15px;
		font-weight: 700;
		letter-spacing: -0.015em;
		color: var(--color-fg);
		overflow: hidden;
		text-overflow: ellipsis;
		white-space: nowrap;
	}
	.past-chips {
		display: flex;
		gap: 6px;
	}
	.past-card-desc {
		margin: 0;
		font-size: 12.5px;
		line-height: 1.5;
		color: var(--color-fg-muted);
		display: -webkit-box;
		-webkit-line-clamp: 3;
		line-clamp: 3;
		-webkit-box-orient: vertical;
		overflow: hidden;
	}
	.past-card-foot {
		margin-top: auto;
		padding-top: 8px;
		border-top: 1px solid var(--color-border);
		display: flex;
		align-items: center;
		justify-content: space-between;
		gap: 8px;
	}
	.past-meta {
		display: flex;
		align-items: center;
		gap: 8px;
	}
	.past-hours {
		display: inline-flex;
		align-items: center;
		gap: 4px;
		padding: 2px 8px;
		border-radius: var(--r-pill);
		background: var(--color-tray);
		border: 1px solid var(--color-border);
		font-size: 11.5px;
		font-weight: 600;
		color: var(--color-fg);
	}
	.past-date {
		font-size: 11.5px;
		color: var(--color-fg-faint);
	}
	.past-actions {
		display: flex;
		align-items: center;
		gap: 6px;
	}
	.past-act {
		display: inline-flex;
		align-items: center;
		gap: 4px;
		padding: 3px 8px;
		border-radius: 6px;
		border: 1px solid var(--color-border);
		background: var(--color-tray);
		color: var(--color-fg-2);
		font-size: 11.5px;
		font-weight: 500;
		text-decoration: none;
		transition: border-color 120ms ease, color 120ms ease;
	}
	.past-act:hover {
		color: var(--color-fg);
		border-color: var(--color-border-strong);
	}

	/* Decision rail internals */
	.rail-inner {
		display: flex;
		flex-direction: column;
		gap: 11px;
	}
	.ring-wrap {
		display: inline-flex;
		align-items: center;
		gap: 6px;
	}
	.ring {
		width: 18px;
		height: 18px;
		transform: rotate(-90deg);
	}
	.ring-track {
		fill: none;
		stroke: var(--color-border-strong);
		stroke-width: 2.5;
	}
	.ring-fill {
		fill: none;
		stroke: var(--color-fg);
		stroke-width: 2.5;
		stroke-linecap: round;
	}
	.ring-fill.done {
		stroke: var(--color-ok-dot);
	}
	.check-inner {
		padding: 4px;
		display: flex;
		flex-direction: column;
		gap: 2px;
	}
	.chk {
		display: flex;
		align-items: flex-start;
		gap: 9px;
		text-align: left;
		padding: 7px 9px;
		border-radius: var(--r-control);
		border: 0;
		background: transparent;
		font-size: 12.5px;
		line-height: 1.4;
		color: var(--color-fg-2);
		cursor: pointer;
	}
	.chk:hover {
		background: var(--color-surface-2);
	}
	.chk.checked {
		color: var(--color-fg);
	}
	.box {
		width: 16px;
		height: 16px;
		border-radius: 5px;
		border: 1.5px solid var(--color-border-strong);
		display: grid;
		place-items: center;
		flex-shrink: 0;
		margin-top: 1px;
		background: var(--color-surface);
		color: var(--color-on-cta);
		transition:
			background-color 180ms var(--ease-smooth),
			border-color 180ms var(--ease-smooth);
	}
	.box svg {
		width: 11px;
		height: 11px;
	}
	.chk.checked .box {
		background: var(--color-ok-dot);
		border-color: var(--color-ok-dot);
	}
	.list-inner {
		padding: 9px 11px;
		display: flex;
		flex-direction: column;
		gap: 8px;
	}
	.pc-row {
		display: flex;
		gap: 9px;
		align-items: flex-start;
	}
	.pc-row-btn {
		width: 100%;
		padding: 6px 8px;
		border: none;
		border-radius: 7px;
		background: transparent;
		text-align: left;
		cursor: pointer;
		transition: background 120ms ease;
	}
	.pc-row-btn:hover {
		background: var(--color-tray);
	}
	.halo-dot {
		width: 6px;
		height: 6px;
		border-radius: 50%;
		margin-top: 6px;
		flex-shrink: 0;
		background: var(--color-fg-faint);
	}
	.halo-dot.pass {
		background: var(--color-ok-dot);
		box-shadow: 0 0 0 3px var(--color-ok-halo);
	}
	.halo-dot.warn {
		background: var(--color-warn-dot);
		box-shadow: 0 0 0 3px var(--color-warn-halo);
	}
	.halo-dot.fail {
		background: var(--color-danger-dot);
		box-shadow: 0 0 0 3px var(--color-danger-halo);
	}
	.pc-body {
		display: flex;
		flex-direction: column;
		font-size: 12px;
		line-height: 1.4;
	}
	.pc-key {
		font-family: var(--font-sans);
		font-size: 12.5px;
		font-weight: 600;
		color: var(--color-fg);
	}
	.empty-pad.tight {
		padding: 6px 4px;
		font-size: 12px;
	}
	.pc-sum {
		font-size: 11.5px;
		color: var(--color-fg-muted);
	}
	.text-btn {
		border: 0;
		background: transparent;
		color: var(--color-fg-muted);
		font-size: 11.5px;
		font-weight: 500;
		cursor: pointer;
	}
	.text-btn:hover {
		color: var(--color-fg);
	}
	.flag-form {
		display: flex;
		flex-direction: column;
		gap: 6px;
		padding-top: 6px;
		border-top: 1px solid var(--color-border);
	}
	.flag-row {
		padding-top: 6px;
		border-top: 1px solid var(--color-border);
		font-size: 12px;
	}
	.flag-row p {
		margin: 4px 0 0;
		color: var(--color-fg-2);
	}
	.decision-inner {
		padding: 12px;
		display: flex;
		flex-direction: column;
		gap: 8px;
	}
	.field-lbl {
		display: inline-flex;
		align-items: center;
		gap: 5px;
		font-family: var(--font-sans);
		font-size: 11.5px;
		font-weight: 600;
		color: var(--color-fg-2);
		margin-top: 2px;
		margin-bottom: -2px;
	}
	.field-lbl :global(svg),
	.hrs-row > .icon-inline :global(svg) {
		color: var(--color-fg-muted);
		flex-shrink: 0;
	}
	.sec-title :global(svg) {
		color: var(--color-fg-muted);
		flex-shrink: 0;
	}
	.field-lbl:first-child {
		margin-top: 0;
	}
	.decision-inner input:not([type='checkbox']),
	.flag-form select,
	.flag-form input {
		width: 100%;
		padding: 8px 10px;
		border-radius: var(--r-control);
		border: 1px solid var(--color-frame-border);
		background: var(--color-bg);
		font-size: 12.5px;
		outline: none;
	}
	.decision-inner input:focus {
		border-color: var(--color-fg);
	}
	.hrs-row {
		display: flex;
		align-items: center;
		justify-content: space-between;
		gap: 12px;
		font-size: 12.5px;
		color: var(--color-fg-muted);
	}
	.hrs-row > .icon-inline {
		white-space: nowrap;
	}
	.decision-inner .hrs-row .je-inline-input {
		width: 60px;
		height: auto;
		padding: 0;
		margin: 0;
		border: none;
		border-radius: 0;
		background: transparent;
		box-shadow: none;
		outline: none;
		text-align: left;
		font-size: 12px;
		font-weight: 600;
		line-height: 1.2;
		color: inherit;
	}
	.decision-inner .hrs-row .je-inline-input:focus {
		border: none;
		box-shadow: none;
		outline: none;
	}
	.sub-lbl {
		font-family: var(--font-sans);
		font-size: 11.5px;
		font-weight: 600;
		color: var(--color-warn-text);
	}
	.cut-box {
		display: flex;
		flex-direction: column;
		flex: 1 1 112px;
		min-height: 112px;
		gap: 7px;
		padding: 9px;
		border-radius: var(--r-control);
		background: var(--color-warn-soft);
	}
	.cut-box > :global(.cut-ta) {
		flex: 1 1 68px;
		min-height: 68px;
		overflow: hidden;
	}
	.hold-row {
		display: flex;
		align-items: center;
		gap: 8px;
		font-size: 12px;
		color: var(--color-fg-muted);
		cursor: pointer;
	}
	.hold-row input[type='checkbox'] {
		width: 14px;
		height: 14px;
		margin: 0;
		flex-shrink: 0;
	}
	.action-stack {
		display: flex;
		flex-direction: column;
		gap: 6px;
	}
	.action-row {
		display: grid;
		grid-template-columns: 1fr 1fr;
		gap: 6px;
	}
	.action-row.is-three {
		grid-template-columns: repeat(3, minmax(0, 1fr));
	}
	.action-row.is-three .btn-approve,
	.action-row.is-three .btn-return,
	.action-row.is-three .btn-send-back {
		padding: 0 8px;
		font-size: 12.5px;
		white-space: nowrap;
	}
	.kbd-tip-wrap {
		position: relative;
		width: 100%;
	}
	.kbd-tip {
		position: relative;
	}
	.kbd-tip::after {
		content: attr(data-kbd);
		position: absolute;
		left: 50%;
		bottom: calc(100% + 6px);
		transform: translate(-50%, 3px);
		padding: 4px 8px;
		border-radius: 7px;
		background: #111318;
		color: #ffffff;
		border: 1px solid rgba(255, 255, 255, 0.16);
		font-family: var(--font-sans);
		font-size: 11px;
		font-weight: 600;
		letter-spacing: 0.08em;
		line-height: 1.2;
		white-space: nowrap;
		box-shadow: 0 8px 20px rgba(0, 0, 0, 0.24);
		opacity: 0;
		pointer-events: none;
		z-index: 50;
		transition: opacity 120ms ease, transform 120ms ease;
		transition-delay: 0s;
	}
	.kbd-tip.kbd-tip-right::after {
		left: auto;
		right: 0;
		transform: translate(0, 4px);
	}
	:global([data-theme='dark']) .kbd-tip::after {
		background: #f4f5f7;
		color: #0e1015;
		border-color: rgba(255, 255, 255, 0.24);
		box-shadow: 0 8px 20px rgba(0, 0, 0, 0.5);
	}
	.kbd-tip:hover::after,
	.kbd-tip:focus-visible::after {
		opacity: 1;
		transform: translate(-50%, 0);
		transition-delay: 2s;
	}
	.kbd-tip.kbd-tip-right:hover::after,
	.kbd-tip.kbd-tip-right:focus-visible::after {
		transform: translate(0, 0);
	}
	.btn-approve,
	.btn-return {
		width: 100%;
		height: 34px;
		padding: 0 12px;
		border-radius: var(--r-pill);
		font-family: var(--font-display);
		font-size: 12.5px;
		font-weight: 700;
		display: inline-flex;
		align-items: center;
		justify-content: center;
		gap: 6px;
		white-space: nowrap;
		cursor: pointer;
		transition:
			background-color 150ms var(--ease-smooth),
			border-color 150ms var(--ease-smooth);
	}
	.btn-approve {
		border: 1px solid rgba(20, 83, 45, 0.25);
		background: #15803d;
		color: #ffffff;
	}
	.btn-approve:hover:not(:disabled) {
		background: #166534;
	}
	:global([data-theme='dark']) .btn-approve {
		background: #15803d;
		border-color: rgba(74, 222, 128, 0.24);
		color: #ffffff;
	}
	:global([data-theme='dark']) .btn-approve:hover:not(:disabled) {
		background: #166534;
	}
	.btn-return {
		border: 1px solid rgba(146, 64, 14, 0.25);
		background: #d97706;
		color: #ffffff;
	}
	.btn-return:hover:not(:disabled) {
		background: #b45309;
	}
	:global([data-theme='dark']) .btn-return {
		background: #b45309;
		border-color: rgba(251, 191, 36, 0.24);
		color: #ffffff;
	}
	:global([data-theme='dark']) .btn-return:hover:not(:disabled) {
		background: #92400e;
	}
	.btn-approve:disabled,
	.btn-return:disabled {
		opacity: 0.55;
		cursor: not-allowed;
	}
	.reject-slider {
		position: relative;
		height: 34px;
		padding: 3px;
		border-radius: var(--r-pill);
		background: #fecdd3;
		border: 1px solid rgba(159, 18, 57, 0.24);
		display: flex;
		align-items: center;
		overflow: hidden;
		user-select: none;
		touch-action: none;
		container-type: inline-size;
	}
	:global([data-theme='dark']) .reject-slider {
		background: rgba(190, 18, 60, 0.24);
		border-color: rgba(251, 113, 133, 0.3);
	}
	.reject-slider.disabled {
		opacity: 0.55;
		pointer-events: none;
	}
	.reject-fill {
		position: absolute;
		top: 0;
		left: 0;
		bottom: 0;
		width: calc(32px + var(--rp, 0) * (100% - 32px));
		border-radius: var(--r-pill);
		background: rgba(190, 18, 60, 0.26);
		pointer-events: none;
		transition: width 240ms var(--ease-smooth);
	}
	:global([data-theme='dark']) .reject-fill {
		background: rgba(244, 63, 94, 0.32);
	}
	.reject-slider.dragging .reject-fill {
		transition: none;
	}
	.reject-label {
		--kx: calc(var(--rp, 0) * (100% - 32px) + 16px);
		position: absolute;
		inset: 0;
		display: grid;
		place-items: center;
		padding: 0;
		font-family: var(--font-display);
		font-size: 12px;
		font-weight: 700;
		color: #881337;
		letter-spacing: -0.01em;
		pointer-events: none;
		z-index: 1;
		will-change: opacity, filter, mask-image;
		transition:
			opacity 240ms var(--ease-smooth),
			filter 240ms var(--ease-smooth);
	}
	:global([data-theme='dark']) .reject-label {
		color: #fda4af;
	}
	.reject-slider.dragging .reject-label {
		transition: none;
	}
	.reject-label.slide-txt {
		opacity: clamp(0, 1 - var(--rp, 0) * 1.15, 1);
		filter: blur(calc(var(--rp, 0) * 2.5px));
		-webkit-mask-image: linear-gradient(
			to right,
			transparent calc(var(--kx) + 4px),
			#000 calc(var(--kx) + 30px)
		);
		mask-image: linear-gradient(
			to right,
			transparent calc(var(--kx) + 4px),
			#000 calc(var(--kx) + 30px)
		);
	}
	.reject-label.release-txt {
		opacity: clamp(0, var(--rp, 0) * 1.4 - 0.1, 1);
		filter: blur(calc((1 - var(--rp, 0)) * 2.5px));
		-webkit-mask-image: linear-gradient(
			to right,
			#000 calc(var(--kx) - 30px),
			transparent calc(var(--kx) - 4px)
		);
		mask-image: linear-gradient(
			to right,
			#000 calc(var(--kx) - 30px),
			transparent calc(var(--kx) - 4px)
		);
	}
	.reject-knob {
		position: relative;
		z-index: 2;
		width: 26px;
		height: 26px;
		border: 0;
		border-radius: 50%;
		background: #9f1239;
		color: #ffffff;
		display: grid;
		place-items: center;
		cursor: grab;
		box-shadow: 0 2px 6px rgba(136, 19, 55, 0.35);
		transform: translateX(calc(var(--rp, 0) * (100cqi - 26px))) scale(1);
		transition:
			transform 240ms var(--ease-smooth),
			background-color 200ms var(--ease-smooth),
			box-shadow 200ms var(--ease-smooth);
		touch-action: none;
	}
	.reject-knob:active {
		cursor: grabbing;
	}
	.reject-slider.dragging .reject-knob {
		transition:
			background-color 200ms var(--ease-smooth),
			box-shadow 200ms var(--ease-smooth);
	}
	.reject-slider.armed .reject-knob {
		background: #881337;
		box-shadow: 0 0 0 3px rgba(136, 19, 55, 0.22), 0 2px 8px rgba(136, 19, 55, 0.38);
	}

	/* Floating highlight -> pin popover */
	.sel-popover {
		position: fixed;
		z-index: 90;
		display: flex;
		align-items: center;
		padding: 0;
		border-radius: var(--r-pill);
		background: var(--color-surface);
		border: 1px solid var(--color-frame-border);
		box-shadow: var(--shadow-pop);
	}
	.sel-popover button {
		border: 0;
		background: transparent;
		color: var(--color-fg);
		font-family: var(--font-display);
		font-size: 12px;
		font-weight: 700;
		border-radius: var(--r-pill);
		padding: 6px 13px;
		cursor: pointer;
	}
	.sel-popover button:hover {
		background: var(--color-surface-2);
	}
	.rw-sk {
		position: relative;
		flex: 1;
		min-height: 0;
		overflow: hidden;
		display: flex;
		flex-direction: column;
	}
	.rw-sk-body {
		max-width: 920px;
		width: 100%;
		margin: 0 auto;
		padding: 20px 26px 88px;
		display: flex;
		flex-direction: column;
		gap: 18px;
	}
	.rw-sk-head {
		display: flex;
		gap: 18px;
		align-items: flex-start;
	}
	.rw-sk-cover {
		width: 168px;
		height: 98px;
		border-radius: 12px;
		flex-shrink: 0;
	}
	.rw-sk-head-info {
		flex: 1;
		min-width: 0;
		display: flex;
		flex-direction: column;
		gap: 10px;
		padding-top: 2px;
	}
	.rw-sk-title-row {
		display: flex;
		align-items: center;
		gap: 8px;
	}
	.rw-sk-title {
		width: 220px;
		height: 24px;
		border-radius: 8px;
	}
	.rw-sk-chip {
		width: 60px;
		height: 20px;
		border-radius: 999px;
	}
	.rw-sk-chip.is-sm {
		width: 36px;
	}
	.rw-sk-line {
		width: 92%;
		height: 12px;
	}
	.rw-sk-line.is-short {
		width: 58%;
	}
	.rw-sk-meta-row {
		display: flex;
		align-items: center;
		gap: 10px;
		margin-top: 2px;
	}
	.rw-sk-maker {
		width: 138px;
		height: 26px;
		border-radius: 999px;
	}
	.rw-sk-link {
		width: 68px;
		height: 22px;
		border-radius: 999px;
	}
	.rw-sk-subtabs {
		display: flex;
		gap: 8px;
	}
	.rw-sk-pill {
		width: 78px;
		height: 30px;
		border-radius: 999px;
	}
	.rw-sk-pill.is-alt {
		width: 72px;
		opacity: 0.72;
	}
	.rw-sk-tray {
		background: var(--color-surface-2);
		border: 1px solid var(--color-border-strong);
		border-radius: 14px;
		padding: 5px;
		display: flex;
		flex-direction: column;
		gap: 4px;
	}
	.rw-sk-tray-head {
		display: flex;
		align-items: center;
		justify-content: space-between;
		padding: 8px 12px;
	}
	.rw-sk-date {
		width: 146px;
		height: 14px;
	}
	.rw-sk-hrs {
		width: 62px;
		height: 20px;
		border-radius: 999px;
	}
	.rw-sk-tray-body {
		background: var(--color-surface);
		border: 1px solid var(--color-border);
		border-radius: 10px;
		padding: 18px 16px;
		display: flex;
		flex-direction: column;
		gap: 11px;
	}
	.rw-sk-dock {
		position: absolute;
		left: 50%;
		bottom: 18px;
		transform: translateX(-50%);
		pointer-events: none;
	}
	.rw-sk-dock-pill {
		width: 320px;
		height: 40px;
		border-radius: 999px;
		border: 1px solid var(--color-border-strong);
	}
	.rw-sk-bar {
		display: block;
		position: relative;
		overflow: hidden;
		background: var(--color-surface-2);
		border-radius: 6px;
	}
	.rw-sk-tray .rw-sk-bar {
		background: color-mix(in srgb, var(--color-fg) 6%, var(--color-surface));
	}
	.rw-sk-bar::after {
		content: '';
		position: absolute;
		inset: 0;
		transform: translateX(-100%);
		background: linear-gradient(
			90deg,
			transparent 0%,
			color-mix(in srgb, var(--color-fg) 6%, transparent) 50%,
			transparent 100%
		);
		animation: rw-shimmer 1.35s ease-in-out infinite;
	}
	@keyframes rw-shimmer {
		100% {
			transform: translateX(100%);
		}
	}
	@media (prefers-reduced-motion: reduce) {
		.rw-sk-bar::after {
			animation: none;
		}
	}
	.toast {
		position: fixed;
		bottom: 20px;
		left: 50%;
		padding: 9px 16px;
		border-radius: var(--r-pill);
		background: var(--color-cta);
		color: var(--color-on-cta);
		font-size: 12.5px;
		font-weight: 500;
		box-shadow: var(--shadow-pop);
		z-index: 80;
	}
	.confirm-backdrop {
		position: fixed;
		inset: 0;
		z-index: 100;
		background: rgba(9, 9, 11, 0.36);
		backdrop-filter: blur(4px);
		display: grid;
		place-items: center;
		padding: 20px;
	}
	.confirm-modal {
		width: min(720px, 100%);
		max-height: 85vh;
		overflow: auto;
		background: var(--color-surface);
		border: 1px solid var(--color-frame-border);
		border-radius: var(--r-tray);
		padding: 20px;
		box-shadow: var(--shadow-pop);
		display: flex;
		flex-direction: column;
		gap: 12px;
	}
	.confirm-summary {
		display: grid;
		grid-template-columns: 1fr 1fr;
		gap: 8px;
		padding: 10px;
		border-radius: var(--r-card);
		background: var(--color-tray);
		border: 1px solid var(--color-border);
		max-height: 320px;
		overflow: hidden;
		align-items: stretch;
	}
	.confirm-summary.single {
		grid-template-columns: 1fr;
	}
	.cs-col {
		display: flex;
		flex-direction: column;
		gap: 8px;
		min-width: 0;
		min-height: 0;
		max-height: 300px;
		overflow-y: auto;
	}
	.cs-item {
		display: flex;
		flex-direction: column;
		gap: 3px;
		padding: 9px 11px;
		border-radius: var(--r-control);
		background: var(--color-surface);
		border: 1px solid var(--color-border);
		min-width: 0;
		min-height: 0;
	}
	.cs-item.cs-fill {
		flex: 1;
		overflow-y: auto;
	}
	.cs-col .cs-item:last-child {
		flex: 1;
	}
	@media (max-width: 560px) {
		.confirm-summary {
			grid-template-columns: 1fr;
		}
	}
	.cs-item.warn {
		background: var(--color-warn-soft);
		border-color: rgba(180, 83, 9, 0.16);
	}
	.cs-lbl {
		font-family: var(--font-sans);
		font-size: 11px;
		font-weight: 700;
		color: var(--color-fg-muted);
	}
	.cs-item.warn .cs-lbl {
		color: var(--color-warn-text);
	}
	.cs-val {
		margin: 0;
		font-size: 12.5px;
		line-height: 1.45;
		color: var(--color-fg);
		white-space: pre-wrap;
		word-break: break-word;
	}
	.cs-val.empty {
		color: var(--color-fg-faint);
		font-style: italic;
	}
	.confirm-icon {
		width: 38px;
		height: 38px;
		border-radius: 12px;
		display: grid;
		place-items: center;
	}
	.confirm-icon.ok {
		background: var(--color-ok-soft);
		color: #15803d;
	}
	.confirm-icon.warn {
		background: var(--color-warn-soft);
		color: #b45309;
	}
	.confirm-icon.danger {
		background: var(--color-danger-soft);
		color: #be123c;
	}
	.confirm-icon.info {
		background: rgba(37, 99, 235, 0.12);
		color: #2563eb;
	}
	:global([data-theme='dark']) .confirm-icon.info {
		background: rgba(59, 130, 246, 0.2);
		color: #93c5fd;
	}
	.confirm-title {
		margin: 2px 0 0;
		font-family: var(--font-display);
		font-size: 17px;
		font-weight: 800;
		letter-spacing: -0.02em;
		color: var(--color-fg);
	}
	.confirm-desc {
		margin: 0;
		font-size: 13px;
		line-height: 1.45;
		color: var(--color-fg-muted);
	}
	.confirm-desc strong {
		color: var(--color-fg);
		font-weight: 600;
	}
	.return-sev-box {
		display: flex;
		flex-direction: column;
		gap: 7px;
	}
	.return-sev-lbl {
		font-size: 11px;
		font-weight: 600;
		text-transform: uppercase;
		letter-spacing: 0.04em;
		color: var(--color-fg-muted);
	}
	.return-sev-pills {
		display: grid;
		grid-template-columns: repeat(3, minmax(0, 1fr));
		gap: 8px;
	}
	.return-sev-pill {
		display: flex;
		flex-direction: column;
		align-items: flex-start;
		gap: 2px;
		padding: 9px 11px;
		border-radius: 10px;
		border: 1px solid var(--color-border);
		background: var(--color-surface-2);
		color: var(--color-fg-muted);
		text-align: left;
		cursor: pointer;
		transition:
			border-color 140ms var(--ease-smooth),
			background-color 140ms var(--ease-smooth),
			color 140ms var(--ease-smooth);
	}
	.sev-head {
		display: inline-flex;
		align-items: center;
		gap: 5px;
		color: var(--color-fg-muted);
	}
	.return-sev-pill.is-low.active .sev-head {
		color: #16a34a;
	}
	.return-sev-pill.is-med.active .sev-head {
		color: #d97706;
	}
	.return-sev-pill.is-high.active .sev-head {
		color: #dc2626;
	}
	:global([data-theme='dark']) .return-sev-pill.is-low.active .sev-head {
		color: #4ade80;
	}
	:global([data-theme='dark']) .return-sev-pill.is-med.active .sev-head {
		color: #fbbf24;
	}
	:global([data-theme='dark']) .return-sev-pill.is-high.active .sev-head {
		color: #f87171;
	}
	.return-sev-pill strong {
		font-size: 12.5px;
		font-weight: 700;
		color: var(--color-fg);
	}
	.return-sev-pill .sev-hint {
		font-size: 10.5px;
		line-height: 1.3;
		color: var(--color-fg-faint);
	}
	.return-sev-pill.active.is-low {
		border-color: color-mix(in srgb, #22c55e 55%, transparent);
		background: color-mix(in srgb, #22c55e 12%, var(--color-surface));
	}
	.return-sev-pill.active.is-med {
		border-color: color-mix(in srgb, #f59e0b 55%, transparent);
		background: color-mix(in srgb, #f59e0b 12%, var(--color-surface));
	}
	.return-sev-pill.active.is-high {
		border-color: color-mix(in srgb, #ef4444 55%, transparent);
		background: color-mix(in srgb, #ef4444 12%, var(--color-surface));
	}
	.confirm-actions {
		display: grid;
		grid-template-columns: 140px 160px;
		justify-content: end;
		gap: 8px;
		margin-top: 2px;
	}
	.confirm-cancel,
	.confirm-go {
		height: 38px;
		border-radius: var(--r-pill);
		font-family: var(--font-display);
		font-size: 13px;
		font-weight: 700;
		display: inline-flex;
		align-items: center;
		justify-content: center;
		gap: 6px;
		cursor: pointer;
		transition: background-color 150ms var(--ease-smooth);
	}
	.confirm-cancel {
		border: 1px solid var(--color-frame-border);
		background: var(--color-surface);
		color: var(--color-fg);
	}
	.confirm-cancel:hover {
		background: var(--color-surface-2);
	}
	.confirm-go {
		border: 0;
		color: #ffffff;
	}
	.confirm-go.ok {
		background: #15803d;
	}
	.confirm-go.ok:hover {
		background: #166534;
	}
	.confirm-go.warn {
		background: #d97706;
	}
	.confirm-go.warn:hover {
		background: #b45309;
	}
	.confirm-go.danger {
		background: #be123c;
	}
	.confirm-go.danger:hover {
		background: #9f1239;
	}
	.confirm-go.info {
		background: #2563eb;
	}
	.confirm-go.info:hover {
		background: #1d4ed8;
	}
	.confirm-actions kbd {
		font-family: var(--font-mono);
		font-size: 10px;
		font-weight: 600;
		padding: 1px 5px;
		border-radius: 5px;
		background: rgba(128, 128, 128, 0.16);
	}
	.confirm-go kbd {
		background: rgba(255, 255, 255, 0.22);
	}

	/* Past Review detail modal */
	.pr-head {
		display: flex;
		align-items: center;
		justify-content: space-between;
		gap: 12px;
	}
	.pr-head-left {
		display: flex;
		align-items: center;
		gap: 10px;
		min-width: 0;
	}
	.pr-avatar {
		width: 38px;
		height: 38px;
		border-radius: 50%;
		background: hsl(var(--hue, 210) 58% 88%);
		color: hsl(var(--hue, 210) 52% 28%);
		font-family: var(--font-display);
		font-size: 13px;
		font-weight: 800;
		display: grid;
		place-items: center;
		flex-shrink: 0;
		border: 1px solid rgba(15, 17, 21, 0.08);
	}
	:global([data-theme='dark']) .pr-avatar {
		background: hsl(var(--hue, 210) 40% 24%);
		color: hsl(var(--hue, 210) 70% 82%);
		border-color: rgba(255, 255, 255, 0.12);
	}
	.pr-title-wrap {
		display: flex;
		flex-direction: column;
		gap: 1px;
		min-width: 0;
	}
	.pr-title {
		white-space: nowrap;
		overflow: hidden;
		text-overflow: ellipsis;
	}
	.pr-date {
		font-size: 12px;
		color: var(--color-fg-muted);
	}
	.pr-head-right {
		display: flex;
		align-items: center;
		gap: 8px;
		flex-shrink: 0;
	}
	.pr-badge {
		display: inline-flex;
		align-items: center;
		gap: 5px;
		padding: 4px 10px;
		border-radius: var(--r-pill);
		font-family: var(--font-display);
		font-size: 11.5px;
		font-weight: 700;
		white-space: nowrap;
	}
	.pr-badge.ok {
		background: var(--color-ok-soft);
		color: var(--color-ok-text);
	}
	.pr-badge.warn {
		background: var(--color-warn-soft);
		color: var(--color-warn-text);
	}
	.pr-badge.danger {
		background: var(--color-danger-soft);
		color: var(--color-danger-text);
	}
	.pr-badge.info {
		background: rgba(59, 130, 246, 0.14);
		color: #1d4ed8;
	}
	:global([data-theme='dark']) .pr-badge.info {
		background: rgba(59, 130, 246, 0.22);
		color: #93c5fd;
	}
	.pr-close {
		width: 28px;
		height: 28px;
		border-radius: var(--r-control);
		border: 1px solid transparent;
		background: transparent;
		color: var(--color-fg-muted);
		display: grid;
		place-items: center;
		cursor: pointer;
	}
	.pr-close:hover {
		background: var(--color-surface-2);
		color: var(--color-fg);
	}
	.pr-meta {
		display: flex;
		flex-wrap: wrap;
		gap: 8px;
		padding: 10px;
		border-radius: var(--r-card);
		background: var(--color-tray);
		border: 1px solid var(--color-border);
	}
	.pr-stat {
		display: flex;
		flex-direction: column;
		gap: 2px;
		padding: 6px 10px;
		border-radius: var(--r-control);
		background: var(--color-surface);
		border: 1px solid var(--color-border);
		min-width: 92px;
	}
	.pr-stat.warn {
		background: var(--color-warn-soft);
		border-color: rgba(180, 83, 9, 0.18);
	}
	.pr-stat-lbl {
		font-size: 10.5px;
		font-weight: 700;
		color: var(--color-fg-muted);
	}
	.pr-stat.warn .pr-stat-lbl {
		color: var(--color-warn-text);
	}
	.pr-stat-val {
		font-family: var(--font-display);
		font-size: 12.5px;
		font-weight: 700;
		color: var(--color-fg);
	}
	.pr-hours-inline {
		display: inline-flex;
		align-items: center;
		gap: 5px;
		flex-wrap: wrap;
	}
	.pr-h-old {
		color: var(--color-fg-muted);
		text-decoration: line-through;
		font-weight: 500;
	}
	.pr-h-arrow {
		color: var(--color-fg-faint);
		font-weight: 400;
	}
	.pr-h-cut {
		font-size: 11px;
		font-weight: 600;
		opacity: 0.9;
	}
	.pr-stat.warn .pr-stat-val {
		color: var(--color-warn-text);
	}
	.pr-sec-lbl {
		display: inline-flex;
		align-items: center;
		gap: 5px;
		font-family: var(--font-sans);
		font-size: 11px;
		font-weight: 700;
		color: var(--color-fg-muted);
	}
	.cs-item.warn .pr-sec-lbl,
	.cs-item.warn .cs-val {
		color: var(--color-warn-text);
	}

	.pane-scroll.hw-flush {
		display: flex;
		flex-direction: column;
		padding: 0;
		overflow: hidden;
	}
	.pane-scroll.hw-flush > div {
		flex: 1;
		min-height: 0;
		display: flex;
		flex-direction: column;
	}
	.hw-keepalive {
		flex: 1;
		min-height: 0;
		display: flex;
		flex-direction: column;
	}
	.hw-keepalive[hidden] {
		display: none !important;
	}
	.hw-stack {
		display: flex;
		flex-direction: column;
		gap: 12px;
	}
	.hw-stack.is-viewer {
		flex: 1;
		min-height: 0;
		gap: 0;
	}
	.hw-checks-head {
		display: flex;
		align-items: center;
	}
	.hw-pane-keep {
		flex: 1;
		min-height: 0;
		display: flex;
		flex-direction: column;
	}
	.hw-pane-keep.is-hidden {
		display: none;
	}
	/* Cover image lightbox modal with scroll/pinch zoom + drag pan */
	.lightbox-backdrop {
		position: fixed;
		inset: 0;
		z-index: 120;
		background: rgba(0, 0, 0, 0.88);
		backdrop-filter: blur(10px);
		display: grid;
		place-items: center;
		padding: 0;
		overflow: hidden;
	}
	.lightbox-close {
		position: fixed;
		top: 18px;
		right: 18px;
		width: 36px;
		height: 36px;
		border-radius: 50%;
		border: 1px solid rgba(255, 255, 255, 0.28);
		background: rgba(10, 10, 12, 0.88);
		box-shadow:
			0 8px 28px rgba(0, 0, 0, 0.55),
			0 0 0 1px rgba(0, 0, 0, 0.45);
		backdrop-filter: blur(12px);
		color: #ffffff;
		display: grid;
		place-items: center;
		cursor: pointer;
		z-index: 122;
	}
	.lightbox-close:hover {
		background: rgba(28, 28, 34, 0.96);
		border-color: rgba(255, 255, 255, 0.42);
	}
	.lightbox-stage {
		position: relative;
		width: min(1080px, calc(100vw - 96px));
		height: calc(100vh - 156px);
		height: calc(100dvh - 156px);
		min-width: 0;
		min-height: 0;
		display: flex;
		align-items: center;
		justify-content: center;
		overflow: visible;
		touch-action: none;
		user-select: none;
		cursor: zoom-in;
	}
	.lightbox-stage.zoomed {
		cursor: grab;
	}
	.lightbox-stage.panning {
		cursor: grabbing;
	}
	.lightbox-stage img {
		max-width: min(1080px, calc(100vw - 96px));
		max-height: calc(100vh - 156px);
		max-height: calc(100dvh - 156px);
		width: auto;
		height: auto;
		object-fit: contain;
		border-radius: 14px;
		display: block;
		flex: 0 0 auto;
		transform-origin: center center;
		transition: transform 180ms var(--ease-out);
		will-change: transform;
	}
	.lightbox-stage.instant img,
	.lightbox-stage.panning img {
		transition: none;
	}
	.lightbox-controls {
		position: fixed;
		bottom: 22px;
		left: 50%;
		transform: translateX(-50%);
		display: inline-flex;
		align-items: center;
		gap: 2px;
		padding: 4px;
		border-radius: var(--r-pill);
		background: rgba(10, 10, 12, 0.88);
		border: 1px solid rgba(255, 255, 255, 0.28);
		box-shadow:
			0 8px 28px rgba(0, 0, 0, 0.55),
			0 0 0 1px rgba(0, 0, 0, 0.45);
		backdrop-filter: blur(12px);
		z-index: 122;
	}
	.lightbox-controls button {
		min-width: 30px;
		height: 28px;
		padding: 0 9px;
		border: 0;
		border-radius: var(--r-pill);
		background: transparent;
		color: #f4f4f5;
		font-family: var(--font-display);
		font-size: 14px;
		font-weight: 700;
		cursor: pointer;
	}
	.lightbox-controls button:hover:not(:disabled) {
		background: rgba(255, 255, 255, 0.12);
	}
	.lightbox-controls button:disabled {
		opacity: 0.35;
		cursor: default;
	}
	.lightbox-controls .lb-pct {
		font-size: 12px;
		font-weight: 600;
		min-width: 54px;
	}
</style>
