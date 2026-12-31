/**
 * Modular YSWS Configuration System
 *
 * Defines a typed, extensible configuration layer that lets any YSWS customize:
 *  - Review page main/bottom evidence tabs (add, hide, reorder, relabel)
 *  - Review page right-drawer sidebar tabs (add, hide, reorder, relabel)
 *  - Overview page KPI cards, main section cards, and bottom cards
 *  - Queue page KPI strip, Express Queue, filter tabs, date-group cards, and custom slots
 *
 * Example override:
 * ```ts
 * import { resolveYswsConfig } from '$lib/ysws-config';
 *
 * export const myYswsConfig = resolveYswsConfig({
 *   name: 'My Hardware YSWS',
 *   review: {
 *     sidebarTabs: {
 *       hide: ['reviews'],
 *       labels: { checklist: 'QA Rubric' },
 *       order: ['decision', 'checks', 'pinboard', 'checklist', 'schematic-notes'],
 *       add: [
 *         { id: 'schematic-notes', label: 'Schematic', icon: 'file-text', shortcut: 's', isCustom: true }
 *       ]
 *     },
 *     bottomTabs: {
 *       hide: ['history'],
 *       add: [
 *         { id: 'benchmarks', label: 'Benchmarks', icon: 'gauge', isCustom: true }
 *       ]
 *     }
 *   },
 *   overview: {
 *     cards: {
 *       hide: ['shortcuts'],
 *       add: [
 *         { id: 'sla-callout', title: 'SLA Status', zone: 'bottom', order: 10, isCustom: true }
 *       ]
 *     }
 *   }
 * });
 * ```
 */

import type { Component } from 'svelte';
import type { TimeTrackerCapability } from '@urtk/types';

export type YswsTabIcon =
	| 'overview'
	| 'hardware'
	| 'bom'
	| 'diff'
	| 'code'
	| 'history'
	| 'decision'
	| 'pinboard'
	| 'checks'
	| 'checklist'
	| 'reviews'
	| 'file-text'
	| 'gauge'
	| 'sparkles'
	| 'wrench'
	| 'shield'
	| 'chart'
	| (string & {});

export type YswsReviewBottomTabId =
	| 'overview'
	| 'hardware'
	| 'bom'
	| 'diff'
	| 'code'
	| 'history'
	| (string & {});

export type YswsReviewSidebarTabId =
	| 'decision'
	| 'pinboard'
	| 'checks'
	| 'checklist'
	| 'reviews'
	| (string & {});

export type YswsOverviewKpiId =
	| 'waiting'
	| 'role_primary'
	| 'median_wait'
	| 'role_secondary'
	| (string & {});

export type YswsOverviewCardId =
	| 'activity'
	| 'tier_breakdown'
	| 'hardware_software'
	| 'wait_age'
	| 'up_next'
	| 'shortcuts'
	| (string & {});

export type YswsOverviewZone = 'main_left' | 'main_right' | 'bottom';

export type YswsQueueKpiId =
	| 'waiting'
	| 'express'
	| 'resubmissions'
	| 'median_wait'
	| 'high_flags'
	| (string & {});

export type YswsQueueFilterTabId =
	| 'all'
	| 'resubmissions'
	| 'no_resubs'
	| 'flagged'
	| 'hardware'
	| 'software'
	| (string & {});

export type YswsQueueSectionId = 'express' | 'date_groups' | (string & {});

export interface YswsReviewBottomTabConfig {
	id: YswsReviewBottomTabId;
	label: string;
	icon?: YswsTabIcon;
	/** Hide this tab without removing it from the config. */
	visible?: boolean;
	/** Sort weight (lower renders earlier). */
	order?: number;
	/** Restrict tab to hardware submissions only. */
	hardwareOnly?: boolean;
	/** Restrict tab to software submissions only. */
	softwareOnly?: boolean;
	/** Mark as a YSWS-provided custom tab. */
	isCustom?: boolean;
	/** Optional Svelte component to render when active. */
	component?: Component<Record<string, unknown>>;
}

export interface YswsReviewSidebarTabConfig {
	id: YswsReviewSidebarTabId;
	label: string;
	/** Drawer header title (defaults to `label`). */
	headerTitle?: string;
	icon?: YswsTabIcon;
	/** Single-character keyboard shortcut (lowercase). */
	shortcut?: string;
	/** Tooltip shown on the rail tab. */
	title?: string;
	/** Group inside the vertical rail (`top` or `bottom` separated by spacer). */
	group?: 'top' | 'bottom';
	visible?: boolean;
	order?: number;
	isCustom?: boolean;
	/** Optional Svelte component to render inside the drawer. */
	component?: Component<Record<string, unknown>>;
}

export interface YswsOverviewKpiConfig {
	id: YswsOverviewKpiId;
	label?: string;
	tone?: 'indigo' | 'ok' | 'slate' | 'rose';
	visible?: boolean;
	order?: number;
	isCustom?: boolean;
	component?: Component<Record<string, unknown>>;
}

export interface YswsOverviewCardConfig {
	id: YswsOverviewCardId;
	title: string;
	zone: YswsOverviewZone;
	visible?: boolean;
	order?: number;
	isCustom?: boolean;
	component?: Component<Record<string, unknown>>;
}

export interface YswsQueueKpiConfig {
	id: YswsQueueKpiId;
	label: string;
	tone?: 'waiting' | 'express' | 'resub' | 'wait' | 'alert';
	visible?: boolean;
	order?: number;
	isCustom?: boolean;
}

export interface YswsQueueFilterTabConfig {
	id: YswsQueueFilterTabId;
	label: string;
	visible?: boolean;
	order?: number;
	isCustom?: boolean;
}

export interface YswsQueueSectionConfig {
	id: YswsQueueSectionId;
	title?: string;
	visible?: boolean;
	order?: number;
	isCustom?: boolean;
	component?: Component<Record<string, unknown>>;
}

export type YswsSearchGroupId = 'makers' | 'ships' | 'pages' | (string & {});

export interface YswsSearchGroupConfig {
	id: YswsSearchGroupId;
	label: string;
	visible?: boolean;
	order?: number;
	isCustom?: boolean;
}

export interface YswsSearchPageConfig {
	id: string;
	label: string;
	description: string;
	href: string;
	keywords?: string[];
	visible?: boolean;
	order?: number;
	isCustom?: boolean;
}

export interface YswsSearchConfig {
	/** Toggle global topbar search across all pages. */
	enabled: boolean;
	/** Placeholder text shown inside the search input. */
	placeholder: string;
	/** Enable Cmd/Ctrl+K global shortcut. */
	shortcutEnabled: boolean;
	/** Search API endpoint URL. Override to plug in a custom YSWS backend. */
	endpoint: string;
	/** Ordered, toggleable, relabelable result groups. */
	groups: YswsSearchGroupConfig[];
	/** Searchable page shortcuts shown under the Pages group. */
	pages: YswsSearchPageConfig[];
}

export type YswsTimeTrackerId =
	| 'journal'
	| 'lapses'
	| 'other'
	| (string & {});

export interface YswsTimeTrackerConfig {
	id: YswsTimeTrackerId;
	label: string;
	/** Accent color used in TimeBreakdownBar and upcoming tracker tabs. */
	color: string;
	/** Capabilities exposed by this tracker so shared reviewer UIs adapt cleanly. */
	capabilities?: TimeTrackerCapability[];
	/** Optional deep link template or base URL for inspecting raw sessions. */
	baseUrl?: string;
	visible?: boolean;
	order?: number;
	isCustom?: boolean;
}

export type YswsBrandingMode = 'icon_text' | 'wordmark';

export interface YswsBrandingConfig {
	/** Topbar display mode: 1:1 icon + YSWS name, or a single wide wordmark image. */
	mode: YswsBrandingMode;
	/** Short YSWS name rendered beside the icon (also used for alt text). */
	name: string;
	/** Optional 1:1 PNG/JPEG/WEBP data URL for the square brand icon. */
	iconDataUrl?: string;
	/** Optional wide horizontal PNG/JPEG/WEBP data URL for wordmark mode. */
	wordmarkDataUrl?: string;
	/** Optional display name of an uploaded custom font for the YSWS text. */
	fontFamily?: string;
	/** Optional WOFF2/WOFF/TTF/OTF data URL for the topbar YSWS text font. */
	fontDataUrl?: string;
}

export interface YswsCustomModule {
	id: string;
	name: string;
	type: 'iframe' | 'link';
	/** Safe URL (`https://`, `http://`, or relative `/path`). */
	url: string;
	description?: string;
	/** Label shown on the review bottom tab for `iframe` modules. */
	tabLabel?: string;
}

export type YswsTourPageId = 'overview' | 'queue' | 'review' | 'completed' | 'completed_review';
export type YswsTourAudience = 'all' | 'first_pass' | 'elevated';

export interface YswsReviewerTourStep {
	id: string;
	page: YswsTourPageId;
	title: string;
	body: string;
	/** Optional safe https:// URL, relative /path, or uploaded PNG/JPEG/WEBP data URL. */
	imageUrl?: string;
	/** Optional alt text for the step image. */
	imageAlt?: string;
	/** Optional [data-tour="..."] selector; omit/empty for a centered card. */
	selector?: string;
	/** Optional keyboard shortcut badge (e.g. "Alt + 1..7"). */
	kbd?: string;
	/** Optional role filter so elevated/first-pass reviewers see relevant steps. */
	audience?: YswsTourAudience;
	placement?: 'top' | 'bottom' | 'left' | 'right';
	order: number;
}

export interface YswsOnboardingConfig {
	completed?: boolean;
	completedAt?: string;
	/** Program-wide toggle: auto-show interactive reviewer tours (defaults to true). */
	enabled?: boolean;
	/** Program-wide toggle: allow reviewers to skip or close the tour early (defaults to true). */
	allowSkip?: boolean;
	reviewerSteps?: YswsReviewerTourStep[];
}

export type BulletinIconId =
	| 'megaphone'
	| 'shield'
	| 'checklist'
	| 'bell'
	| 'tag'
	| 'cpu'
	| 'code'
	| 'wrench'
	| 'sparkles'
	| 'book'
	| 'alert'
	| 'flag';

export type BulletinToneId = 'slate' | 'blue' | 'green' | 'amber' | 'rose' | 'violet';

export interface YswsBulletinOptionConfig {
	id: string;
	label: string;
	color?: BulletinToneId;
	icon?: BulletinIconId;
	visible?: boolean;
}

export interface YswsBulletinConfig {
	/** Category ID pre-selected when opening the New Bulletin composer. */
	defaultCategoryId: string;
	/** Show optional secondary track/scope tags (e.g. Hardware / Software) on bulletins. */
	enableTracks: boolean;
	/** Configurable bulletin category tags (with color tone & icon). */
	categories: YswsBulletinOptionConfig[];
	/** Configurable track/scope tags (e.g. Hardware, Software, Firmware, etc.). */
	tracks: YswsBulletinOptionConfig[];
}

export interface YswsConfig {
	/** Optional YSWS display identifier. */
	id: string;
	name: string;
	branding: YswsBrandingConfig;
	review: {
		/** Main evidence tabs (rendered in the docked tab bar). */
		bottomTabs: YswsReviewBottomTabConfig[];
		/** Right-edge folder-rail sidebar tabs. */
		sidebarTabs: YswsReviewSidebarTabConfig[];
		/** Block reviewers from claiming, checking, flagging, deciding, or reopening their own projects. */
		preventSelfReview: boolean;
	};
	overview: {
		kpis: YswsOverviewKpiConfig[];
		cards: YswsOverviewCardConfig[];
	};
	queue: {
		kpis: YswsQueueKpiConfig[];
		filterTabs: YswsQueueFilterTabConfig[];
		sections: YswsQueueSectionConfig[];
		/** Convenience toggle for the pinned Express Queue card. */
		showExpressQueue: boolean;
		/** Convenience toggle for date-grouped queue cards. */
		showDateGroups: boolean;
	};
	search: YswsSearchConfig;
	/** Pluggable time trackers (built-in or startup-loaded via `URTK_MODULES`). */
	timeTrackers: YswsTimeTrackerConfig[];
	/** Modules explicitly disabled in /config. */
	disabledModules?: string[];
	/** Custom sandboxed iframe tab or external link modules registered by the YSWS. */
	customModules?: YswsCustomModule[];
	/** Organizer setup wizard state & custom reviewer walkthrough steps. */
	onboarding?: YswsOnboardingConfig;
	/** Configurable Bulletin categories, colors, icons, and optional track tags. */
	bulletin?: YswsBulletinConfig;
}

/** Collection-level patch helper supporting hide, reorder, relabel, and custom additions. */
export interface YswsCollectionOverride<T extends { id: string; visible?: boolean; order?: number; label?: string }> {
	/** Full replacement list. When provided, ignores hide/order/labels/add. */
	replace?: T[];
	/** Item IDs to hide. */
	hide?: string[];
	/** Explicit display order by ID. Unlisted items follow in their existing order. */
	order?: string[];
	/** Label overrides keyed by item ID. */
	labels?: Record<string, string>;
	/** Additional custom items (or replacements matching an existing ID). */
	add?: T[];
}

export interface YswsConfigOverride {
	id?: string;
	name?: string;
	branding?: Partial<YswsBrandingConfig>;
	review?: {
		bottomTabs?: YswsCollectionOverride<YswsReviewBottomTabConfig>;
		sidebarTabs?: YswsCollectionOverride<YswsReviewSidebarTabConfig>;
		preventSelfReview?: boolean;
	};
	overview?: {
		kpis?: YswsCollectionOverride<YswsOverviewKpiConfig>;
		cards?: YswsCollectionOverride<YswsOverviewCardConfig>;
	};
	queue?: {
		kpis?: YswsCollectionOverride<YswsQueueKpiConfig>;
		filterTabs?: YswsCollectionOverride<YswsQueueFilterTabConfig>;
		sections?: YswsCollectionOverride<YswsQueueSectionConfig>;
		showExpressQueue?: boolean;
		showDateGroups?: boolean;
	};
	search?: {
		enabled?: boolean;
		placeholder?: string;
		shortcutEnabled?: boolean;
		endpoint?: string;
		groups?: YswsCollectionOverride<YswsSearchGroupConfig>;
		pages?: YswsCollectionOverride<YswsSearchPageConfig>;
	};
	timeTrackers?: YswsCollectionOverride<YswsTimeTrackerConfig>;
	disabledModules?: string[];
	customModules?: YswsCustomModule[];
	onboarding?: YswsOnboardingConfig;
	bulletin?: Partial<YswsBulletinConfig>;
}

export const DEFAULT_YSWS_CONFIG: YswsConfig = {
	id: 'default',
	name: 'URTK Default',
	branding: {
		mode: 'icon_text',
		name: 'URTK'
	},
	review: {
		bottomTabs: [
			{ id: 'overview', label: 'Overview', icon: 'overview', visible: true, order: 10 },
			{
				id: 'hardware',
				label: 'Hardware',
				icon: 'hardware',
				hardwareOnly: true,
				visible: true,
				order: 20
			},
			{ id: 'bom', label: 'BOM', icon: 'bom', hardwareOnly: true, visible: true, order: 30 },
			{ id: 'diff', label: 'Diff', icon: 'diff', visible: true, order: 40 },
			{ id: 'code', label: 'Code', icon: 'code', visible: true, order: 50 },
			{ id: 'history', label: 'Past Projects', icon: 'history', visible: true, order: 60 }
		],
		sidebarTabs: [
			{
				id: 'decision',
				label: 'Decision',
				headerTitle: 'Decision',
				icon: 'decision',
				shortcut: 'd',
				title: 'Decision (D) — drag to open/close',
				group: 'top',
				visible: true,
				order: 10
			},
			{
				id: 'pinboard',
				label: 'Pinboard',
				headerTitle: 'Pinboard',
				icon: 'pinboard',
				shortcut: 'p',
				title: 'Pinboard (P) — drag left past sidebar limit to detach',
				group: 'top',
				visible: true,
				order: 20
			},
			{
				id: 'checks',
				label: 'Checks',
				headerTitle: 'Checks & Flags',
				icon: 'checks',
				shortcut: 'f',
				title: 'Checks & Flags (F) — drag to open/close',
				group: 'top',
				visible: true,
				order: 30
			},
			{
				id: 'checklist',
				label: 'Checklist',
				headerTitle: 'Checklist',
				icon: 'checklist',
				shortcut: 'c',
				title: 'Checklist (C) — drag to open/close',
				group: 'bottom',
				visible: true,
				order: 40
			},
			{
				id: 'reviews',
				label: 'Reviews',
				headerTitle: 'Past Reviews',
				icon: 'reviews',
				shortcut: 'h',
				title: 'Past Reviews (H) — drag to open/close',
				group: 'bottom',
				visible: true,
				order: 50
			}
		],
		preventSelfReview: true
	},
	overview: {
		kpis: [
			{ id: 'waiting', label: 'Waiting in queue', tone: 'indigo', visible: true, order: 10 },
			{ id: 'role_primary', tone: 'ok', visible: true, order: 20 },
			{ id: 'median_wait', label: 'Median wait', tone: 'slate', visible: true, order: 30 },
			{ id: 'role_secondary', tone: 'rose', visible: true, order: 40 }
		],
		cards: [
			{
				id: 'activity',
				title: 'Review activity',
				zone: 'main_left',
				visible: true,
				order: 10
			},
			{
				id: 'tier_breakdown',
				title: 'Tier breakdown',
				zone: 'main_right',
				visible: true,
				order: 10
			},
			{
				id: 'hardware_software',
				title: 'Hardware & software',
				zone: 'main_right',
				visible: true,
				order: 20
			},
			{ id: 'wait_age', title: 'Wait age', zone: 'bottom', visible: true, order: 10 },
			{ id: 'up_next', title: 'Up next', zone: 'bottom', visible: true, order: 20 },
			{ id: 'shortcuts', title: 'Shortcuts', zone: 'bottom', visible: true, order: 30 }
		]
	},
	queue: {
		kpis: [
			{ id: 'waiting', label: 'Waiting', tone: 'waiting', visible: true, order: 10 },
			{ id: 'express', label: 'Express', tone: 'express', visible: true, order: 20 },
			{ id: 'resubmissions', label: 'Resubmissions', tone: 'resub', visible: true, order: 30 },
			{ id: 'median_wait', label: 'Median wait', tone: 'wait', visible: true, order: 40 },
			{ id: 'high_flags', label: 'High flags', tone: 'alert', visible: true, order: 50 }
		],
		filterTabs: [
			{ id: 'all', label: 'All', visible: true, order: 10 },
			{ id: 'resubmissions', label: 'Resubmissions', visible: true, order: 20 },
			{ id: 'no_resubs', label: 'Fresh', visible: true, order: 30 },
			{ id: 'flagged', label: 'Flagged', visible: true, order: 40 }
		],
		sections: [
			{ id: 'express', title: 'Express Queue', visible: true, order: 10 },
			{ id: 'date_groups', title: 'Queue by Date', visible: true, order: 20 }
		],
		showExpressQueue: true,
		showDateGroups: true
	},
	search: {
		enabled: true,
		placeholder: 'Search makers, projects, pages…',
		shortcutEnabled: true,
		endpoint: '/api/search',
		groups: [
			{ id: 'makers', label: 'Projects by maker', visible: true, order: 10 },
			{ id: 'ships', label: 'Queue & reviews', visible: true, order: 20 },
			{ id: 'pages', label: 'Pages & actions', visible: true, order: 30 }
		],
		pages: [
			{
				id: 'page-overview',
				label: 'Overview',
				description: 'Review metrics, daily throughput, and backlog health',
				href: '/',
				keywords: ['home', 'dashboard', 'stats', 'summary', 'charts', 'sla', 'overview'],
				visible: true,
				order: 10
			},
			{
				id: 'page-queue',
				label: 'Review Queue',
				description: 'Browse and claim pending submissions sorted by priority',
				href: '/queue',
				keywords: ['queue', 'pending', 'submissions', 'ships', 'triage', 'express', 'resubmissions'],
				visible: true,
				order: 20
			},
			{
				id: 'page-completed',
				label: 'Completed Reviews',
				description: 'History of approved, cut, returned, and rejected ships',
				href: '/completed',
				keywords: ['completed', 'done', 'decided', 'history', 'approved', 'rejected', 'archive', 'past'],
				visible: true,
				order: 30
			},
			{
				id: 'page-bulletin',
				label: 'Bulletin',
				description: 'Reviewer instructions, rule updates, and organizer announcements',
				href: '/bulletin',
				keywords: ['bulletin', 'news', 'announcements', 'updates', 'rules', 'notice', 'board', 'instructions'],
				visible: true,
				order: 40
			},
			{
				id: 'page-settings',
				label: 'Settings',
				description: 'Personal theme, workspace defaults, and keyboard shortcuts',
				href: '/settings',
				keywords: ['settings', 'preferences', 'theme', 'auto', 'dark', 'light', 'shortcuts', 'keys'],
				visible: true,
				order: 70
			},
			{
				id: 'page-docs',
				label: 'Documentation',
				description: 'Architecture, queue rules, modularity, APIs, and tracker guides',
				href: '/docs',
				keywords: ['docs', 'documentation', 'guide', 'api', 'reference', 'ysws', 'config', 'queue', 'modules'],
				visible: true,
				order: 80
			},
			{
				id: 'page-config',
				label: 'Program Config',
				description: 'Configure YSWS tabs, cards, trackers, search, and reviewer checklist items',
				href: '/config',
				keywords: ['config', 'program', 'ysws', 'tabs', 'trackers', 'checklist', 'rubric', 'admin', 'poc'],
				visible: true,
				order: 90
			},
			{
				id: 'page-onboarding',
				label: 'Setup Wizard',
				description: 'Guided organizer setup for branding, policy defaults, checklist, and health checks',
				href: '/onboarding',
				keywords: ['onboarding', 'setup', 'wizard', 'getting started', 'quickstart', 'tour'],
				visible: true,
				order: 95
			}
		]
	},
	timeTrackers: [
		{
			id: 'journal',
			label: 'Journal',
			color: '#f59e0b',
			capabilities: ['manual_journal'],
			visible: true,
			order: 10
		},
		{
			id: 'lapses',
			label: 'Lapse',
			color: '#10b981',
			capabilities: ['timelapse', 'sessions'],
			visible: true,
			order: 20
		}
	],
	disabledModules: [],
	customModules: [],
	bulletin: {
		defaultCategoryId: 'general',
		enableTracks: true,
		categories: [
			{ id: 'general', label: 'General', color: 'slate', icon: 'megaphone', visible: true },
			{ id: 'rule_update', label: 'Rule update', color: 'blue', icon: 'shield', visible: true },
			{ id: 'checklist', label: 'Checklist', color: 'green', icon: 'checklist', visible: true },
			{ id: 'heads_up', label: 'Heads up', color: 'amber', icon: 'bell', visible: true }
		],
		tracks: [
			{ id: 'hardware', label: 'Hardware', icon: 'cpu', visible: true },
			{ id: 'software', label: 'Software', icon: 'code', visible: true }
		]
	}
};

function mergeCollection<T extends { id: string; visible?: boolean; order?: number; label?: string }>(
	base: T[],
	override?: YswsCollectionOverride<T>
): T[] {
	if (!override) return base.map((item) => ({ ...item }));
	if (override.replace) return override.replace.map((item) => ({ ...item }));

	const hideSet = new Set(override.hide ?? []);
	const byId = new Map<string, T>();
	for (const item of base) {
		byId.set(item.id, { ...item });
	}
	for (const addition of override.add ?? []) {
		const existing = byId.get(addition.id);
		byId.set(addition.id, existing ? { ...existing, ...addition } : { ...addition });
	}

	const merged = Array.from(byId.values()).map((item) => {
		const next: T = { ...item };
		if (hideSet.has(next.id)) next.visible = false;
		if (override.labels && Object.prototype.hasOwnProperty.call(override.labels, next.id)) {
			next.label = override.labels[next.id];
		}
		return next;
	});

	if (override.order && override.order.length > 0) {
		const rank = new Map(override.order.map((id, i) => [id, i]));
		const fallbackStart = override.order.length;
		merged.forEach((item, idx) => {
			item.order = rank.has(item.id) ? rank.get(item.id)! * 10 : (fallbackStart + idx) * 10;
		});
	}

	return merged;
}

function sortByOrder<T extends { order?: number }>(items: T[]): T[] {
	return items
		.map((item, idx) => ({ item, idx }))
		.sort((a, b) => (a.item.order ?? 1000 + a.idx) - (b.item.order ?? 1000 + b.idx))
		.map(({ item }) => item);
}

/** Merge a partial YSWS override onto `DEFAULT_YSWS_CONFIG`. */
export function resolveYswsConfig(override?: YswsConfigOverride): YswsConfig {
	if (!override) {
		return {
			id: DEFAULT_YSWS_CONFIG.id,
			name: DEFAULT_YSWS_CONFIG.name,
			branding: { ...DEFAULT_YSWS_CONFIG.branding },
			review: {
				bottomTabs: DEFAULT_YSWS_CONFIG.review.bottomTabs.map((t) => ({ ...t })),
				sidebarTabs: DEFAULT_YSWS_CONFIG.review.sidebarTabs.map((t) => ({ ...t })),
				preventSelfReview: DEFAULT_YSWS_CONFIG.review.preventSelfReview
			},
			overview: {
				kpis: DEFAULT_YSWS_CONFIG.overview.kpis.map((k) => ({ ...k })),
				cards: DEFAULT_YSWS_CONFIG.overview.cards.map((c) => ({ ...c }))
			},
			queue: {
				kpis: DEFAULT_YSWS_CONFIG.queue.kpis.map((k) => ({ ...k })),
				filterTabs: DEFAULT_YSWS_CONFIG.queue.filterTabs.map((t) => ({ ...t })),
				sections: DEFAULT_YSWS_CONFIG.queue.sections.map((s) => ({ ...s })),
				showExpressQueue: DEFAULT_YSWS_CONFIG.queue.showExpressQueue,
				showDateGroups: DEFAULT_YSWS_CONFIG.queue.showDateGroups
			},
			search: {
				...DEFAULT_YSWS_CONFIG.search,
				groups: DEFAULT_YSWS_CONFIG.search.groups.map((g) => ({ ...g })),
				pages: DEFAULT_YSWS_CONFIG.search.pages.map((p) => ({ ...p }))
			},
			timeTrackers: DEFAULT_YSWS_CONFIG.timeTrackers.map((t) => ({ ...t })),
			disabledModules: [],
			customModules: []
		};
	}

	const showExpressQueue = override.queue?.showExpressQueue ?? DEFAULT_YSWS_CONFIG.queue.showExpressQueue;
	const showDateGroups = override.queue?.showDateGroups ?? DEFAULT_YSWS_CONFIG.queue.showDateGroups;

	const queueSections = mergeCollection(DEFAULT_YSWS_CONFIG.queue.sections, override.queue?.sections).map(
		(section) => {
			if (section.id === 'express' && override.queue?.showExpressQueue !== undefined) {
				return { ...section, visible: override.queue.showExpressQueue };
			}
			if (section.id === 'date_groups' && override.queue?.showDateGroups !== undefined) {
				return { ...section, visible: override.queue.showDateGroups };
			}
			return section;
		}
	);

	return {
		id: override.id ?? DEFAULT_YSWS_CONFIG.id,
		name: override.name ?? DEFAULT_YSWS_CONFIG.name,
		branding: {
			mode: override.branding?.mode === 'wordmark' ? 'wordmark' : 'icon_text',
			name: override.branding?.name?.trim() || DEFAULT_YSWS_CONFIG.branding.name,
			iconDataUrl: override.branding?.iconDataUrl || undefined,
			wordmarkDataUrl: override.branding?.wordmarkDataUrl || undefined,
			fontFamily: override.branding?.fontFamily?.trim() || undefined,
			fontDataUrl: override.branding?.fontDataUrl || undefined
		},
		review: {
			bottomTabs: mergeCollection(DEFAULT_YSWS_CONFIG.review.bottomTabs, override.review?.bottomTabs),
			sidebarTabs: mergeCollection(DEFAULT_YSWS_CONFIG.review.sidebarTabs, override.review?.sidebarTabs),
			preventSelfReview:
				override.review?.preventSelfReview ?? DEFAULT_YSWS_CONFIG.review.preventSelfReview
		},
		overview: {
			kpis: mergeCollection(DEFAULT_YSWS_CONFIG.overview.kpis, override.overview?.kpis),
			cards: mergeCollection(DEFAULT_YSWS_CONFIG.overview.cards, override.overview?.cards)
		},
		queue: {
			kpis: mergeCollection(DEFAULT_YSWS_CONFIG.queue.kpis, override.queue?.kpis),
			filterTabs: mergeCollection(DEFAULT_YSWS_CONFIG.queue.filterTabs, override.queue?.filterTabs),
			sections: queueSections,
			showExpressQueue,
			showDateGroups
		},
		search: {
			enabled: override.search?.enabled ?? DEFAULT_YSWS_CONFIG.search.enabled,
			placeholder: override.search?.placeholder ?? DEFAULT_YSWS_CONFIG.search.placeholder,
			shortcutEnabled: override.search?.shortcutEnabled ?? DEFAULT_YSWS_CONFIG.search.shortcutEnabled,
			endpoint: override.search?.endpoint ?? DEFAULT_YSWS_CONFIG.search.endpoint,
			groups: mergeCollection(DEFAULT_YSWS_CONFIG.search.groups, override.search?.groups),
			pages: mergeCollection(DEFAULT_YSWS_CONFIG.search.pages, override.search?.pages)
		},
		timeTrackers: mergeCollection(DEFAULT_YSWS_CONFIG.timeTrackers, override.timeTrackers),
		disabledModules: Array.isArray(override.disabledModules)
			? override.disabledModules.filter((id): id is string => typeof id === 'string')
			: [],
		customModules: Array.isArray(override.customModules)
			? override.customModules.map((m) => ({ ...m }))
			: [],
		...(override.onboarding
			? {
					onboarding: {
						...(override.onboarding.completed !== undefined
							? { completed: override.onboarding.completed }
							: {}),
						...(override.onboarding.completedAt
							? { completedAt: override.onboarding.completedAt }
							: {}),
						enabled: override.onboarding.enabled ?? true,
						allowSkip: override.onboarding.allowSkip ?? true,
						...(Array.isArray(override.onboarding.reviewerSteps)
							? {
									reviewerSteps: override.onboarding.reviewerSteps.map((s) => ({ ...s }))
								}
							: {})
					}
				}
			: {}),
		bulletin: {
			defaultCategoryId:
				override.bulletin?.defaultCategoryId?.trim() ||
				DEFAULT_YSWS_CONFIG.bulletin!.defaultCategoryId,
			enableTracks:
				override.bulletin?.enableTracks ?? DEFAULT_YSWS_CONFIG.bulletin!.enableTracks,
			categories:
				Array.isArray(override.bulletin?.categories) && override.bulletin!.categories.length > 0
					? override.bulletin!.categories.map((c) => ({ ...c }))
					: DEFAULT_YSWS_CONFIG.bulletin!.categories.map((c) => ({ ...c })),
			tracks: Array.isArray(override.bulletin?.tracks)
				? override.bulletin!.tracks.map((t) => ({ ...t }))
				: DEFAULT_YSWS_CONFIG.bulletin!.tracks.map((t) => ({ ...t }))
		}
	};
}

/** Return visible, ordered sidebar tabs for the Review workspace. */
export function getVisibleSidebarTabs(config: YswsConfig = DEFAULT_YSWS_CONFIG): YswsReviewSidebarTabConfig[] {
	return sortByOrder(config.review.sidebarTabs.filter((t) => t.visible !== false));
}

/** Return visible, ordered main/bottom tabs for the Review workspace, optionally filtered by ship kind. */
export function getVisibleBottomTabs(
	config: YswsConfig = DEFAULT_YSWS_CONFIG,
	shipKind?: 'hardware' | 'software'
): YswsReviewBottomTabConfig[] {
	return sortByOrder(
		config.review.bottomTabs.filter((t) => {
			if (t.visible === false) return false;
			if (shipKind === 'software' && t.hardwareOnly) return false;
			if (shipKind === 'hardware' && t.softwareOnly) return false;
			return true;
		})
	);
}

/** Return visible, ordered KPI cards for the Overview page. */
export function getOrderedOverviewKpis(config: YswsConfig = DEFAULT_YSWS_CONFIG): YswsOverviewKpiConfig[] {
	return sortByOrder(config.overview.kpis.filter((k) => k.visible !== false));
}

/** Return visible, ordered cards for the Overview page, optionally scoped to a layout zone. */
export function getOrderedOverviewCards(
	config: YswsConfig = DEFAULT_YSWS_CONFIG,
	zone?: YswsOverviewZone
): YswsOverviewCardConfig[] {
	return sortByOrder(
		config.overview.cards.filter((c) => {
			if (c.visible === false) return false;
			if (zone && c.zone !== zone) return false;
			return true;
		})
	);
}

/** Return visible, ordered KPI strip items for the Queue page. */
export function getOrderedQueueKpis(config: YswsConfig = DEFAULT_YSWS_CONFIG): YswsQueueKpiConfig[] {
	return sortByOrder(config.queue.kpis.filter((k) => k.visible !== false));
}

/** Return visible, ordered filter tabs for the Queue page. */
export function getVisibleQueueFilterTabs(
	config: YswsConfig = DEFAULT_YSWS_CONFIG
): YswsQueueFilterTabConfig[] {
	return sortByOrder(config.queue.filterTabs.filter((t) => t.visible !== false));
}

/** Return visible, ordered section cards for the Queue page. */
export function getOrderedQueueSections(config: YswsConfig = DEFAULT_YSWS_CONFIG): YswsQueueSectionConfig[] {
	return sortByOrder(
		config.queue.sections.filter((s) => {
			if (s.visible === false) return false;
			if (s.id === 'express' && !config.queue.showExpressQueue) return false;
			if (s.id === 'date_groups' && !config.queue.showDateGroups) return false;
			return true;
		})
	);
}

/** Return visible, ordered search result groups. */
export function getOrderedSearchGroups(config: YswsConfig = DEFAULT_YSWS_CONFIG): YswsSearchGroupConfig[] {
	return sortByOrder(config.search.groups.filter((g) => g.visible !== false));
}

/** Return visible, ordered searchable page shortcuts. */
export function getVisibleSearchPages(config: YswsConfig = DEFAULT_YSWS_CONFIG): YswsSearchPageConfig[] {
	return sortByOrder(config.search.pages.filter((p) => p.visible !== false));
}

/** Return enabled, ordered time-tracker modules (built-in and startup-loaded). */
export function getEnabledTimeTrackers(config: YswsConfig = DEFAULT_YSWS_CONFIG): YswsTimeTrackerConfig[] {
	return sortByOrder(config.timeTrackers.filter((t) => t.visible !== false));
}

/** Build a `trackerId -> color` lookup map from the active YSWS config. */
export function getTimeTrackerColorMap(config: YswsConfig = DEFAULT_YSWS_CONFIG): Record<string, string> {
	const map: Record<string, string> = {};
	for (const tracker of config.timeTrackers) {
		map[tracker.id] = tracker.color;
	}
	return map;
}
