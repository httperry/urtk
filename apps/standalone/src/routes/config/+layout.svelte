<script lang="ts">
	import { onDestroy, onMount, untrack } from 'svelte';
	import { browser } from '$app/environment';
	import { goto } from '$app/navigation';
	import { page } from '$app/state';
	import DragSegment from '$lib/components/DragSegment.svelte';
	import DragToggle from '$lib/components/DragToggle.svelte';
	import BrandMark from '$lib/components/BrandMark.svelte';
	import BulletinIcon from '$lib/components/BulletinIcon.svelte';
	import GlobalSearch from '$lib/components/GlobalSearch.svelte';
	import PageSearchKbd from '$lib/components/PageSearchKbd.svelte';
	import { highlightParts } from '$lib/highlight';
	import { isSafeFontDataUrl, safeHref } from '$lib/safe-url';
	import {
		applyThemePreference,
		loadPreferences,
		savePreferences,
		type ThemePreference
	} from '$lib/preferences';
	import {
		DEFAULT_YSWS_CONFIG,
		type BulletinIconId,
		type BulletinToneId,
		type YswsBrandingMode,
		type YswsBulletinConfig,
		type YswsConfig,
		type YswsConfigOverride,
		type YswsReviewBottomTabConfig,
		type YswsReviewSidebarTabConfig,
		type YswsSearchPageConfig
	} from '$lib/ysws-config';

	type ConfigSectionId =
		| 'general'
		| 'modules'
		| 'environment'
		| 'review-tabs'
		| 'overview-queue'
		| 'trackers'
		| 'bulletin'
		| 'search'
		| 'checklist'
		| 'json';

	interface EnvVarRow {
		key: string;
		group: string;
		label: string;
		description: string;
		placeholder: string;
		secret: boolean;
		defaultValue?: string;
		isSet: boolean;
		value: string;
		masked: string | null;
		source: 'env_file' | 'process' | 'unset';
	}

	interface ModuleDef {
		id: string;
		name: string;
		category: 'Time tracker' | 'Past projects' | 'Hardware / EDA' | 'Integration';
		description: string;
		adapterKind: 'builtin' | 'config' | 'external';
		requiredEnv: string[];
		trackerId?: string;
	}

	interface RubricRow {
		id: string;
		key: string;
		label: string;
		kind: 'both' | 'hardware' | 'software';
		required?: boolean;
		description?: string;
	}

	let { data, children } = $props();

	function cloneConfig<T>(val: T): T {
		return JSON.parse(JSON.stringify(val)) as T;
	}

	function toOverride(cfg: YswsConfig): YswsConfigOverride {
		return {
			id: cfg.id,
			name: cfg.name,
			branding: {
				mode: cfg.branding.mode,
				name: cfg.branding.name,
				...(cfg.branding.iconDataUrl ? { iconDataUrl: cfg.branding.iconDataUrl } : {}),
				...(cfg.branding.wordmarkDataUrl ? { wordmarkDataUrl: cfg.branding.wordmarkDataUrl } : {}),
				...(cfg.branding.fontFamily ? { fontFamily: cfg.branding.fontFamily } : {}),
				...(cfg.branding.fontDataUrl ? { fontDataUrl: cfg.branding.fontDataUrl } : {})
			},
			review: {
				bottomTabs: { replace: cfg.review.bottomTabs },
				sidebarTabs: { replace: cfg.review.sidebarTabs },
				preventSelfReview: cfg.review.preventSelfReview
			},
			overview: {
				kpis: { replace: cfg.overview.kpis },
				cards: { replace: cfg.overview.cards }
			},
			queue: {
				showExpressQueue: cfg.queue.showExpressQueue,
				showDateGroups: cfg.queue.showDateGroups,
				kpis: { replace: cfg.queue.kpis },
				filterTabs: { replace: cfg.queue.filterTabs },
				sections: { replace: cfg.queue.sections }
			},
			search: {
				enabled: cfg.search.enabled,
				placeholder: cfg.search.placeholder,
				shortcutEnabled: cfg.search.shortcutEnabled,
				endpoint: cfg.search.endpoint,
				groups: { replace: cfg.search.groups },
				pages: { replace: cfg.search.pages }
			},
			timeTrackers: { replace: cfg.timeTrackers },
			disabledModules: cfg.disabledModules ?? [],
			customModules: cfg.customModules ?? [],
			...(cfg.onboarding ? { onboarding: cfg.onboarding } : {}),
			...(cfg.bulletin ? { bulletin: cfg.bulletin } : {})
		};
	}

	const initialResolved = untrack(() =>
		cloneConfig((data.resolved as YswsConfig | undefined) ?? DEFAULT_YSWS_CONFIG)
	);
	const initialRubric = untrack(() => ((data.rubricItems ?? []) as RubricRow[]));
	const initialEnvRows = untrack(() => ((data.envVars ?? []) as EnvVarRow[]));
	let lastSyncedResolvedJson = JSON.stringify(initialResolved);
	let lastSyncedEnvJson = JSON.stringify(initialEnvRows);
	let draft = $state<YswsConfig>(initialResolved);
	let savedSnapshot = $state<string>(lastSyncedResolvedJson);
	let isModulesRoute = $derived(
		page.url.pathname === '/config/modules' || page.url.pathname === '/config/modules/'
	);
	let activeSection = $derived<ConfigSectionId>(
		isModulesRoute
			? 'modules'
			: ((page.params.section as ConfigSectionId | undefined) ?? 'general')
	);
	let filterQuery = $state('');
	let searchExpanded = $state(false);
	let effectiveTheme = $state<'light' | 'dark'>('light');
	let previewRoleKey = $state('elevated');
	let saving = $state(false);
	let toast = $state<string | null>(null);
	let toastTone = $state<'ok' | 'err'>('ok');
	let toastTimer: ReturnType<typeof setTimeout> | null = null;
	let fileInputEl = $state<HTMLInputElement | null>(null);
	let iconFileInputEl = $state<HTMLInputElement | null>(null);
	let wordmarkFileInputEl = $state<HTMLInputElement | null>(null);
	let fontFileInputEl = $state<HTMLInputElement | null>(null);
	let iconRatioWarning = $state<string | null>(null);

	const BRANDING_MODE_OPTIONS = [
		{ id: 'icon_text', label: 'Icon + Name' },
		{ id: 'wordmark', label: 'Long image' }
	];

	function readValidatedImage(
		file: File,
		target: 'icon' | 'wordmark'
	) {
		if (!['image/png', 'image/jpeg', 'image/webp'].includes(file.type)) {
			showToast('Use PNG, JPEG, or WEBP image format', 'err');
			return;
		}
		if (file.size > 380_000) {
			showToast('Image must be under 380 KB', 'err');
			return;
		}
		const reader = new FileReader();
		reader.onload = () => {
			const dataUrl = typeof reader.result === 'string' ? reader.result : '';
			if (!dataUrl) return;
			const probe = new Image();
			probe.onload = () => {
				if (target === 'icon') {
					const ratio = probe.width / Math.max(1, probe.height);
					iconRatioWarning =
						ratio < 0.85 || ratio > 1.15
							? `Uploaded image is ${probe.width}×${probe.height} (cropped to 1:1 square)`
							: null;
					draft.branding = { ...draft.branding, iconDataUrl: dataUrl };
					showToast('1:1 icon staged — save to apply');
				} else {
					draft.branding = { ...draft.branding, wordmarkDataUrl: dataUrl };
					showToast('Long logo staged — save to apply');
				}
			};
			probe.onerror = () => showToast('Could not read image dimensions', 'err');
			probe.src = dataUrl;
		};
		reader.readAsDataURL(file);
	}

	function handleIconUpload(e: Event) {
		const input = e.currentTarget as HTMLInputElement;
		const file = input.files?.[0];
		if (file) readValidatedImage(file, 'icon');
		input.value = '';
	}

	function handleWordmarkUpload(e: Event) {
		const input = e.currentTarget as HTMLInputElement;
		const file = input.files?.[0];
		if (file) readValidatedImage(file, 'wordmark');
		input.value = '';
	}

	function handleFontUpload(e: Event) {
		const input = e.currentTarget as HTMLInputElement;
		const file = input.files?.[0];
		input.value = '';
		if (!file) return;
		const ext = file.name.split('.').pop()?.toLowerCase() ?? '';
		if (!['woff2', 'woff', 'ttf', 'otf'].includes(ext)) {
			showToast('Use WOFF2, WOFF, TTF, or OTF font file', 'err');
			return;
		}
		if (file.size > 700_000) {
			showToast('Font file must be under 700 KB', 'err');
			return;
		}
		const FONT_MIME: Record<string, string> = {
			woff2: 'font/woff2',
			woff: 'font/woff',
			ttf: 'font/ttf',
			otf: 'font/otf'
		};
		const reader = new FileReader();
		reader.onload = () => {
			let dataUrl = typeof reader.result === 'string' ? reader.result : '';
			if (!dataUrl) return;
			const commaIdx = dataUrl.indexOf(',');
			if (commaIdx !== -1 && !isSafeFontDataUrl(dataUrl)) {
				const expectedMime = FONT_MIME[ext];
				if (expectedMime) {
					const header = dataUrl.slice(0, commaIdx);
					if (/^data:(application\/x-font-woff2?|font\/sfnt|application\/font-sfnt|application\/octet-stream|)?;base64$/i.test(header)) {
						dataUrl = `data:${expectedMime};base64${dataUrl.slice(commaIdx)}`;
					}
				}
			}
			if (!isSafeFontDataUrl(dataUrl)) {
				showToast('Unsupported or invalid font file format', 'err');
				return;
			}
			const cleanName = file.name.replace(/\.[^.]+$/, '').trim() || 'Custom font';
			draft.branding = {
				...draft.branding,
				fontFamily: cleanName,
				fontDataUrl: dataUrl
			};
			showToast(`Font "${cleanName}" staged — save to apply`);
		};
		reader.readAsDataURL(file);
	}

	// New custom item forms
	let newBottomId = $state('');
	let newBottomLabel = $state('');
	let newBottomHwOnly = $state(false);
	let newSideId = $state('');
	let newSideLabel = $state('');
	let newSideGroup = $state<'top' | 'bottom'>('bottom');
	let newPageLabel = $state('');
	let newPageHref = $state('');
	let newPageDesc = $state('');

	// Rubric state
	let rubricList = $state<RubricRow[]>(initialRubric);
	let rubricFilter = $state('all');
	let newRubricKey = $state('');
	let newRubricLabel = $state('');
	let newRubricKind = $state<'both' | 'hardware' | 'software'>('both');
	let rubricBusy = $state(false);

	// Environment state
	let envRows = $state<EnvVarRow[]>(initialEnvRows);
	let envDrafts = $state<Record<string, string>>(
		Object.fromEntries(initialEnvRows.map((row) => [row.key, row.secret ? '' : row.value]))
	);
	let envClears = $state<Record<string, boolean>>({});
	let envSaving = $state(false);
	let envGroupFilter = $state('All');

	const ENV_GROUP_OPTIONS = [
		{ id: 'All', label: 'All' },
		{ id: 'Database', label: 'Database' },
		{ id: 'Time trackers', label: 'Trackers' },
		{ id: 'Services & engine', label: 'Services' },
		{ id: 'Security & audit', label: 'Security' }
	];

	const BUILTIN_MODULE_CATALOG: ModuleDef[] = [
		{
			id: 'journal',
			name: 'Journal',
			category: 'Time tracker',
			description: 'Live devlog entries loaded from the configured host connector with 252-day heatmap',
			adapterKind: 'builtin',
			requiredEnv: ['URTK_CONNECTOR'],
			trackerId: 'journal'
		},
		{
			id: 'lapses',
			name: 'Lapse',
			category: 'Time tracker',
			description: 'Timelapse video clips linked in journal_entries.lapse_url with session stats and heatmap',
			adapterKind: 'builtin',
			requiredEnv: ['URTK_CONNECTOR'],
			trackerId: 'lapses'
		},
		{
			id: 'hw-viewer',
			name: 'Hardware Viewer (FART)',
			category: 'Hardware / EDA',
			description: 'Managed single-port CAD, PCB, schematic, and Gerber viewer proxied at /hw-viewer (auto-starts with URTK)',
			adapterKind: 'builtin',
			requiredEnv: ['FART_DIR']
		},
		{
			id: 'eda-drc',
			name: 'KiCad / EasyEDA DRC Worker',
			category: 'Hardware / EDA',
			description: 'Stateless HTTP DRC/ERC engine proxy via /api/engine/[...path]',
			adapterKind: 'external',
			requiredEnv: ['URTK_ENGINE_URL', 'WORKER_TOKEN']
		},
		{
			id: 'audit-api',
			name: 'External Audit Endpoint',
			category: 'Integration',
			description: 'Bearer-gated read-only route (HTTP 503 until key is configured) for external audit tools',
			adapterKind: 'builtin',
			requiredEnv: ['URTK_AUDIT_API_KEY']
		}
	];

	let MODULE_CATALOG = $derived<ModuleDef[]>(
		isModulesRoute
			? BUILTIN_MODULE_CATALOG
			: [
					...BUILTIN_MODULE_CATALOG,
					...(data.loadedModules ?? []).map((m) => ({
						id: m.id,
						name: m.name,
						category: (
							m.category === 'Time tracker' ||
							m.category === 'Past projects' ||
							m.category === 'Hardware / EDA' ||
							m.category === 'Integration'
								? m.category
								: m.kind === 'past_projects'
									? 'Past projects'
									: m.kind === 'tracker'
										? 'Time tracker'
										: 'Integration'
						) as ModuleDef['category'],
						description: m.description,
						adapterKind: 'external' as const,
						requiredEnv: m.requiredEnv,
						trackerId: m.trackerId
					}))
				]
	);

	// Custom sandboxed module installer
	let customModName = $state('');
	let customModType = $state<'iframe' | 'link'>('iframe');
	let customModHref = $state('');
	let customModDesc = $state('');
	const CUSTOM_MOD_TYPE_OPTIONS = [
		{ id: 'iframe', label: 'Sandboxed tab' },
		{ id: 'link', label: 'External link' }
	];

	const PREVIEW_ROLE_OPTIONS = [
		{ id: 'first', label: '1st pass' },
		{ id: 'elevated', label: '2nd pass / POC' }
	];
	const SIDE_GROUP_OPTIONS = [
		{ id: 'top', label: 'Top' },
		{ id: 'bottom', label: 'Bottom' }
	];
	const RUBRIC_FILTER_OPTIONS = [
		{ id: 'all', label: 'All' },
		{ id: 'both', label: 'Both' },
		{ id: 'hardware', label: 'Hardware' },
		{ id: 'software', label: 'Software' }
	];
	const BUILTIN_TRACKERS = new Set(['journal', 'lapses']);

	const NAV_SECTIONS: Array<{
		id: ConfigSectionId;
		label: string;
		keywords: string[];
	}> = [
		{ id: 'general', label: 'General', keywords: ['program', 'name', 'id', 'express', 'date', 'queue', 'self-review', 'prevent', 'policy'] },
		{ id: 'modules', label: 'Modules', keywords: ['install', 'plugin', 'adapter', 'tracker', 'external', 'eda', 'audit'] },
		{ id: 'environment', label: 'Environment', keywords: ['env', 'secret', 'api key', 'database', 'url', 'token', 'dotenv'] },
		{ id: 'review-tabs', label: 'Review tabs', keywords: ['bottom', 'sidebar', 'tab', 'custom', 'hide', 'order'] },
		{ id: 'overview-queue', label: 'Overview & queue', keywords: ['kpi', 'card', 'filter', 'section', 'priority'] },
		{ id: 'trackers', label: 'Time trackers', keywords: ['journal', 'lapses', 'external', 'color'] },
		{ id: 'bulletin', label: 'Bulletin', keywords: ['announcements', 'tags', 'categories', 'tracks', 'hardware', 'software', 'icons', 'colors'] },
		{ id: 'search', label: 'Search & pages', keywords: ['global', 'placeholder', 'endpoint', 'group', 'page', 'link'] },
		{ id: 'checklist', label: "Reviewer's checklist", keywords: ['checklist', 'rubric', 'criterion', 'hardware', 'software', 'required'] },
		{ id: 'json', label: 'JSON & reset', keywords: ['export', 'import', 'download', 'reset', 'override'] }
	];

	const BULLETIN_ICON_OPTIONS: Array<{ id: BulletinIconId; label: string }> = [
		{ id: 'megaphone', label: 'Megaphone' },
		{ id: 'shield', label: 'Shield' },
		{ id: 'checklist', label: 'Checklist' },
		{ id: 'bell', label: 'Bell' },
		{ id: 'cpu', label: 'Hardware chip' },
		{ id: 'code', label: 'Code' },
		{ id: 'wrench', label: 'Wrench' },
		{ id: 'sparkles', label: 'Sparkles' },
		{ id: 'book', label: 'Book' },
		{ id: 'alert', label: 'Alert' },
		{ id: 'flag', label: 'Flag' },
		{ id: 'tag', label: 'Tag' }
	];
	const BULLETIN_TONE_OPTIONS: Array<{ id: BulletinToneId; label: string }> = [
		{ id: 'slate', label: 'Slate' },
		{ id: 'blue', label: 'Blue' },
		{ id: 'green', label: 'Green' },
		{ id: 'amber', label: 'Amber' },
		{ id: 'rose', label: 'Rose' },
		{ id: 'violet', label: 'Violet' }
	];

	function ensureDraftBulletin(): YswsBulletinConfig {
		if (!draft.bulletin) {
			draft.bulletin = cloneConfig(DEFAULT_YSWS_CONFIG.bulletin!);
		}
		return draft.bulletin;
	}

	function slugifyOptionId(raw: string, fallback: string): string {
		const slug = raw
			.toLowerCase()
			.replace(/[^a-z0-9]+/g, '_')
			.replace(/^_+|_+$/g, '')
			.slice(0, 32);
		return slug || fallback;
	}

	function addBulletinCategory() {
		const b = ensureDraftBulletin();
		const n = b.categories.length + 1;
		const id = slugifyOptionId(`category_${n}_${Date.now().toString(36).slice(-3)}`, `cat_${n}`);
		b.categories = [
			...b.categories,
			{ id, label: `Category ${n}`, color: 'slate', icon: 'tag', visible: true }
		];
	}

	function removeBulletinCategory(id: string) {
		const b = ensureDraftBulletin();
		if (b.categories.length <= 1) return;
		b.categories = b.categories.filter((c) => c.id !== id);
		if (b.defaultCategoryId === id) {
			b.defaultCategoryId = b.categories[0].id;
		}
	}

	function addBulletinTrack() {
		const b = ensureDraftBulletin();
		const n = b.tracks.length + 1;
		const id = slugifyOptionId(`track_${n}_${Date.now().toString(36).slice(-3)}`, `track_${n}`);
		b.tracks = [...b.tracks, { id, label: `Track ${n}`, icon: 'tag', visible: true }];
	}

	function removeBulletinTrack(id: string) {
		const b = ensureDraftBulletin();
		b.tracks = b.tracks.filter((t) => t.id !== id);
	}

	let isElevated = $derived(
		data.usingMock ? previewRoleKey === 'elevated' : data.user.isElevated
	);
	let isDirty = $derived(JSON.stringify(draft) !== savedSnapshot);
	let trimmedQuery = $derived(filterQuery.trim().toLowerCase());
	let filteredNavSections = $derived(
		trimmedQuery
			? NAV_SECTIONS.filter(
					(s) =>
						s.label.toLowerCase().includes(trimmedQuery) ||
						s.keywords.some((k) => k.includes(trimmedQuery))
				)
			: NAV_SECTIONS
	);
	let currentSectionMeta = $derived(
		NAV_SECTIONS.find((s) => s.id === activeSection) ?? NAV_SECTIONS[0]
	);
	let filteredRubric = $derived(
		rubricFilter === 'all'
			? rubricList
			: rubricList.filter((r) => r.kind === rubricFilter)
	);
	let overrideJson = $derived(JSON.stringify(toOverride(draft), null, 2));
	let envStatusMap = $derived(
		Object.fromEntries(envRows.map((r) => [r.key, r])) as Record<string, EnvVarRow>
	);
	let visibleEnvRows = $derived(
		envGroupFilter === 'All'
			? envRows
			: envRows.filter((r) => r.group === envGroupFilter)
	);
	let envPendingCount = $derived(
		envRows.filter((r) => {
			if (envClears[r.key]) return true;
			const val = envDrafts[r.key] ?? '';
			if (r.secret) return val.trim().length > 0;
			return val !== r.value;
		}).length
	);

	interface ConfigSearchItem {
		id: string;
		section: ConfigSectionId;
		sectionLabel: string;
		label: string;
		description: string;
		keywords: string[];
	}

	let allSearchableConfigs = $derived<ConfigSearchItem[]>([
		{ id: 'cfg-branding', section: 'general', sectionLabel: 'General', label: 'YSWS branding', description: 'Upload 1:1 icon, set YSWS name, or upload a long wordmark logo', keywords: ['brand', 'branding', 'logo', 'icon', 'wordmark', 'name', 'upload', '1:1'] },
		{ id: 'cfg-id', section: 'general', sectionLabel: 'General', label: 'Program ID & name', description: 'Short slug and display name for this YSWS configuration', keywords: ['program', 'id', 'name', 'slug', 'ysws'] },
		{ id: 'cfg-express', section: 'general', sectionLabel: 'General', label: 'Show Express Queue', description: 'Pin up to 10 same-reviewer 7-day resubmissions above date cards', keywords: ['express', 'queue', 'resubmission', '10'] },
		{ id: 'cfg-dategroups', section: 'general', sectionLabel: 'General', label: 'Show date-grouped cards', description: 'Group queued submissions by reviewer local submission day', keywords: ['date', 'group', 'queue', 'day', 'flat'] },
		{ id: 'cfg-priority', section: 'general', sectionLabel: 'General', label: 'Active queue priority rule', description: 'Jump to Queue priority rule settings', keywords: ['priority', 'rule', 'pin', 'boost'] },
		...MODULE_CATALOG.map((m) => ({
			id: `mod-${m.id}`,
			section: 'modules' as ConfigSectionId,
			sectionLabel: 'Modules',
			label: m.name,
			description: `${m.category} · ${m.description}`,
			keywords: ['module', 'install', m.id, m.category.toLowerCase(), ...m.requiredEnv.map((k) => k.toLowerCase())]
		})),
		{ id: 'mod-custom', section: 'modules', sectionLabel: 'Modules', label: 'Register custom declarative module', description: 'Attach a custom tab or external page link without executing code', keywords: ['custom', 'module', 'install', 'plugin'] },
		...envRows.map((r) => ({
			id: `env-${r.key}`,
			section: 'environment' as ConfigSectionId,
			sectionLabel: 'Environment',
			label: r.label,
			description: `${r.key} · ${r.description}`,
			keywords: ['env', 'dotenv', 'secret', r.key.toLowerCase(), r.group.toLowerCase()]
		})),
		{ id: 'tabs-bottom', section: 'review-tabs', sectionLabel: 'Review tabs', label: 'Bottom evidence tabs', description: 'Toggle, rename, reorder, or add review bottom tabs', keywords: ['bottom', 'tab', 'overview', 'hardware', 'bom', 'diff', 'code', 'history'] },
		{ id: 'tabs-sidebar', section: 'review-tabs', sectionLabel: 'Review tabs', label: 'Right-edge sidebar tabs', description: 'Toggle, rename, reorder, or add sidebar panels', keywords: ['sidebar', 'tab', 'decision', 'pinboard', 'checks', 'checklist', 'reviews'] },
		{ id: 'ov-cards', section: 'overview-queue', sectionLabel: 'Overview & queue', label: 'Overview cards', description: 'Customize visible Overview dashboard cards and order', keywords: ['overview', 'card', 'activity', 'tier', 'wait'] },
		{ id: 'q-tabs', section: 'overview-queue', sectionLabel: 'Overview & queue', label: 'Queue filter tabs', description: 'Customize visible Queue filter tabs and labels', keywords: ['queue', 'filter', 'tab', 'resubmissions', 'flagged'] },
		...draft.timeTrackers.map((t) => ({
			id: `tr-${t.id}`,
			section: 'trackers' as ConfigSectionId,
			sectionLabel: 'Time trackers',
			label: t.label,
			description: `${t.id} · ${t.color} · ${(t.capabilities ?? []).join(', ') || 'Custom tracker'}`,
			keywords: ['tracker', 'color', 'url', t.id]
		})),
		{ id: 'search-global', section: 'search', sectionLabel: 'Search & pages', label: 'Global search behavior', description: 'Toggle search, Mod+K shortcut, placeholder, and API endpoint', keywords: ['search', 'placeholder', 'endpoint', 'shortcut'] },
		{ id: 'search-pages', section: 'search', sectionLabel: 'Search & pages', label: 'Searchable pages & quick actions', description: 'Show, hide, rename, or add custom pages in GlobalSearch', keywords: ['page', 'search', 'link', 'quick action'] },
		{ id: 'rubric-crud', section: 'checklist', sectionLabel: "Reviewer's checklist", label: "Reviewer's checklist items", description: 'Add, filter, and remove hardware/software checklist items', keywords: ['checklist', 'rubric', 'criteria', 'hardware', 'software'] },
		{ id: 'json-override', section: 'json', sectionLabel: 'JSON & reset', label: 'YswsConfigOverride JSON', description: 'Copy, export, or import program config JSON override', keywords: ['json', 'export', 'import', 'download', 'copy', 'override'] },
		{ id: 'json-reset', section: 'json', sectionLabel: 'JSON & reset', label: 'Reset program configuration', description: 'Restore DEFAULT_YSWS_CONFIG defaults', keywords: ['reset', 'default', 'clear'] }
	]);

	let matchingConfigs = $derived.by(() => {
		if (!trimmedQuery) return [];
		return allSearchableConfigs.filter(
			(item) =>
				item.label.toLowerCase().includes(trimmedQuery) ||
				item.description.toLowerCase().includes(trimmedQuery) ||
				item.sectionLabel.toLowerCase().includes(trimmedQuery) ||
				item.keywords.some((k) => k.includes(trimmedQuery))
		);
	});

	let groupedMatchingConfigs = $derived.by(() => {
		const order = new Map<ConfigSectionId, number>(NAV_SECTIONS.map((s, i) => [s.id, i]));
		const groups = new Map<ConfigSectionId, { section: ConfigSectionId; sectionLabel: string; items: ConfigSearchItem[] }>();
		for (const item of matchingConfigs) {
			const existing = groups.get(item.section);
			if (existing) existing.items.push(item);
			else groups.set(item.section, { section: item.section, sectionLabel: item.sectionLabel, items: [item] });
		}
		return [...groups.values()].sort((a, b) => (order.get(a.section) ?? 99) - (order.get(b.section) ?? 99));
	});

	function jumpToConfig(section: ConfigSectionId) {
		filterQuery = '';
		void goto(`/config/${section}`);
	}

	function showToast(msg: string, tone: 'ok' | 'err' = 'ok') {
		toast = msg;
		toastTone = tone;
		if (toastTimer) clearTimeout(toastTimer);
		toastTimer = setTimeout(() => {
			if (toast === msg) toast = null;
		}, 2100);
	}

	function initials(name: string): string {
		const parts = name.trim().split(/\s+/).filter(Boolean);
		if (parts.length === 0) return '?';
		if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
		return `${parts[0][0]}${parts[parts.length - 1][0]}`.toUpperCase();
	}

	function toggleQuickTheme() {
		const prefs = loadPreferences();
		const next: ThemePreference = effectiveTheme === 'light' ? 'dark' : 'light';
		savePreferences({ ...prefs, theme: next });
		effectiveTheme = applyThemePreference(next);
	}

	function slugId(input: string): string {
		return input
			.trim()
			.toLowerCase()
			.replace(/[^a-z0-9]+/g, '-')
			.replace(/^-+|-+$/g, '');
	}

	function moveItem<T extends { order?: number }>(list: T[], idx: number, dir: -1 | 1): T[] {
		const target = idx + dir;
		if (target < 0 || target >= list.length) return list;
		const copy = [...list];
		const tmp = copy[idx];
		copy[idx] = copy[target];
		copy[target] = tmp;
		return copy.map((item, i) => ({ ...item, order: (i + 1) * 10 }));
	}

	function addBottomTab() {
		const label = newBottomLabel.trim();
		const id = slugId(newBottomId || label);
		if (!id || !label) return showToast('Enter a tab label', 'err');
		if (draft.review.bottomTabs.some((t) => t.id === id)) {
			return showToast(`Tab "${id}" already exists`, 'err');
		}
		const item: YswsReviewBottomTabConfig = {
			id,
			label,
			icon: 'file-text',
			visible: true,
			order: (draft.review.bottomTabs.length + 1) * 10,
			hardwareOnly: newBottomHwOnly || undefined,
			isCustom: true
		};
		draft.review.bottomTabs = [...draft.review.bottomTabs, item];
		newBottomId = '';
		newBottomLabel = '';
		newBottomHwOnly = false;
	}

	function addSidebarTab() {
		const label = newSideLabel.trim();
		const id = slugId(newSideId || label);
		if (!id || !label) return showToast('Enter a tab label', 'err');
		if (draft.review.sidebarTabs.some((t) => t.id === id)) {
			return showToast(`Sidebar tab "${id}" already exists`, 'err');
		}
		const item: YswsReviewSidebarTabConfig = {
			id,
			label,
			headerTitle: label,
			icon: 'file-text',
			group: newSideGroup,
			visible: true,
			order: (draft.review.sidebarTabs.length + 1) * 10,
			isCustom: true
		};
		draft.review.sidebarTabs = [...draft.review.sidebarTabs, item];
		newSideId = '';
		newSideLabel = '';
	}

	function addSearchPage() {
		const label = newPageLabel.trim();
		const rawHref = newPageHref.trim();
		if (!label || !rawHref) return showToast('Enter label and path', 'err');
		const id = `page-${slugId(label)}`;
		if (draft.search.pages.some((p) => p.id === id)) {
			return showToast(`Page "${label}" already exists`, 'err');
		}
		const candidate =
			rawHref.startsWith('/') || rawHref.includes(':') ? rawHref : `/${rawHref}`;
		const validated = safeHref(candidate);
		if (!validated) {
			return showToast('Enter a safe relative /path or http(s):// URL', 'err');
		}
		const page: YswsSearchPageConfig = {
			id,
			label,
			href: validated,
			description: newPageDesc.trim() || `Open ${label}`,
			keywords: [slugId(label)],
			visible: true,
			order: (draft.search.pages.length + 1) * 10,
			isCustom: true
		};
		draft.search.pages = [...draft.search.pages, page];
		newPageLabel = '';
		newPageHref = '';
		newPageDesc = '';
	}

	async function saveConfig() {
		saving = true;
		try {
			const res = await fetch('/api/config', {
				method: 'POST',
				headers: { 'content-type': 'application/json' },
				body: JSON.stringify(toOverride(draft))
			});
			const payload = (await res.json().catch(() => ({}))) as {
				resolved?: YswsConfig;
				error?: string;
			};
			if (!res.ok || !payload.resolved) {
				showToast(payload?.error || 'Failed to save config', 'err');
				return;
			}
			draft = cloneConfig(payload.resolved);
			savedSnapshot = JSON.stringify(draft);
			lastSyncedResolvedJson = savedSnapshot;
			if (browser) {
				window.dispatchEvent(
					new CustomEvent('urtk-branding-changed', { detail: draft.branding })
				);
			}
			showToast('Program config saved');
		} catch {
			showToast('Network error saving config', 'err');
		} finally {
			saving = false;
		}
	}

	function discardChanges() {
		draft = JSON.parse(savedSnapshot) as YswsConfig;
		showToast('Changes discarded');
	}

	async function resetToDefaults() {
		saving = true;
		try {
			const res = await fetch('/api/config', { method: 'DELETE' });
			const payload = (await res.json().catch(() => ({}))) as {
				resolved?: YswsConfig;
				error?: string;
			};
			if (!res.ok || !payload.resolved) {
				showToast(payload?.error || 'Failed to reset config', 'err');
				return;
			}
			draft = cloneConfig(payload.resolved);
			savedSnapshot = JSON.stringify(draft);
			lastSyncedResolvedJson = savedSnapshot;
			iconRatioWarning = null;
			if (browser) {
				window.dispatchEvent(
					new CustomEvent('urtk-branding-changed', { detail: draft.branding })
				);
			}
			showToast('Reset to defaults');
		} catch {
			showToast('Network error resetting config', 'err');
		} finally {
			saving = false;
		}
	}

	function copyJson() {
		if (!browser) return;
		navigator.clipboard?.writeText(overrideJson).catch(() => {
			// ignore
		});
		showToast('Copied config JSON');
	}

	function exportJson() {
		if (!browser) return;
		const blob = new Blob([overrideJson], { type: 'application/json' });
		const url = URL.createObjectURL(blob);
		const a = document.createElement('a');
		a.href = url;
		a.download = 'urtk-ysws-config.json';
		a.click();
		setTimeout(() => URL.revokeObjectURL(url), 1000);
		showToast('Exported urtk-ysws-config.json');
	}

	async function handleImport(e: Event) {
		const input = e.currentTarget as HTMLInputElement;
		const file = input.files?.[0];
		if (!file) return;
		try {
			const text = await file.text();
			const parsed = JSON.parse(text) as YswsConfigOverride;
			const res = await fetch('/api/config', {
				method: 'POST',
				headers: { 'content-type': 'application/json' },
				body: JSON.stringify(parsed)
			});
			const payload = (await res.json().catch(() => ({}))) as {
				resolved?: YswsConfig;
				error?: string;
			};
			if (!res.ok || !payload.resolved) {
				showToast(payload?.error || 'Invalid config override', 'err');
				return;
			}
			draft = cloneConfig(payload.resolved);
			savedSnapshot = JSON.stringify(draft);
			lastSyncedResolvedJson = savedSnapshot;
			if (browser) {
				window.dispatchEvent(
					new CustomEvent('urtk-branding-changed', { detail: draft.branding })
				);
			}
			showToast('Imported config JSON');
		} catch {
			showToast('Invalid JSON file', 'err');
		} finally {
			input.value = '';
		}
	}

	async function addRubricCriterion() {
		const key = newRubricKey.trim();
		const label = newRubricLabel.trim();
		if (!key || !label) return showToast('Enter key and label', 'err');
		rubricBusy = true;
		try {
			const res = await fetch('/api/checklist', {
				method: 'POST',
				headers: { 'content-type': 'application/json' },
				body: JSON.stringify({ key, label, kind: newRubricKind, required: true })
			});
			const payload = (await res.json().catch(() => ({}))) as {
				item?: RubricRow;
				error?: string;
			};
			if (!res.ok || !payload.item) {
				showToast(payload?.error || 'Failed to add criterion', 'err');
				return;
			}
			rubricList = [...rubricList, payload.item];
			newRubricKey = '';
			newRubricLabel = '';
			showToast('Criterion added');
		} catch {
			showToast('Network error adding criterion', 'err');
		} finally {
			rubricBusy = false;
		}
	}

	async function removeRubricCriterion(id: string) {
		rubricBusy = true;
		try {
			const res = await fetch(`/api/checklist?id=${encodeURIComponent(id)}`, { method: 'DELETE' });
			if (!res.ok) {
				const payload = (await res.json().catch(() => ({}))) as { error?: string };
				showToast(payload?.error || 'Failed to remove criterion', 'err');
				return;
			}
			rubricList = rubricList.filter((r) => r.id !== id);
			showToast('Criterion removed');
		} catch {
			showToast('Network error removing criterion', 'err');
		} finally {
			rubricBusy = false;
		}
	}

	function isModuleInstalled(mod: ModuleDef): boolean {
		if (mod.trackerId) {
			const explicit = draft.timeTrackers.find((t) => t.id === mod.trackerId);
			return explicit ? explicit.visible !== false : !(draft.disabledModules ?? []).includes(mod.id);
		}
		if (mod.category === 'Past projects' || mod.id === 'hw-viewer') {
			return !(draft.disabledModules ?? []).includes(mod.id);
		}
		if (mod.id === 'audit-api') return Boolean(data.auditEnabled || envStatusMap['URTK_AUDIT_API_KEY']?.isSet);
		if (mod.id === 'eda-drc') return Boolean(data.engine?.ok);
		return false;
	}

	function moduleStatusMeta(mod: ModuleDef): { label: string; tone: 'ok' | 'warn' | 'idle' } {
		if (mod.id === 'hw-viewer') {
			if ((draft.disabledModules ?? []).includes('hw-viewer')) {
				return { label: 'Uninstalled', tone: 'idle' };
			}
			if (data.hwViewer?.mode === 'external') {
				return data.hwViewer.ok
					? { label: 'External', tone: 'ok' }
					: { label: 'Unreachable', tone: 'warn' };
			}
			return data.hwViewer?.ok
				? { label: 'Auto-managed', tone: 'ok' }
				: { label: 'Needs build', tone: 'warn' };
		}
		if (mod.id === 'eda-drc') {
			return data.engine?.ok
				? { label: 'Online', tone: 'ok' }
				: { label: 'Unreachable', tone: 'warn' };
		}
		if (mod.id === 'audit-api') {
			const enabled = Boolean(data.auditEnabled || envStatusMap['URTK_AUDIT_API_KEY']?.isSet);
			return enabled
				? { label: 'Enabled', tone: 'ok' }
				: { label: '503 Disabled', tone: 'idle' };
		}
		const installed = isModuleInstalled(mod);
		if (!installed) return { label: 'Uninstalled', tone: 'idle' };
		const missing = missingEnvForModule(mod);
		if (missing.length > 0) {
			if (data.usingMock && mod.trackerId) {
				return { label: 'Demo mode', tone: 'ok' };
			}
			return { label: 'Needs env', tone: 'warn' };
		}
		return { label: 'Live', tone: 'ok' };
	}

	function missingEnvForModule(mod: ModuleDef): string[] {
		return mod.requiredEnv.filter((k) => !envStatusMap[k]?.isSet);
	}

	async function toggleModuleInstall(mod: ModuleDef) {
		if (mod.category === 'Past projects' || mod.id === 'hw-viewer') {
			const cur = new Set(draft.disabledModules ?? []);
			if (cur.has(mod.id)) cur.delete(mod.id);
			else cur.add(mod.id);
			draft.disabledModules = [...cur];
			await saveConfig();
			return;
		}
		if (!mod.trackerId) {
			envGroupFilter =
				mod.id === 'audit-api'
					? 'Security & audit'
					: 'Services & engine';
			void goto('/config/environment');
			showToast(`Configure ${mod.requiredEnv.join(', ')} to enable ${mod.name}`);
			return;
		}
		const idx = draft.timeTrackers.findIndex((t) => t.id === mod.trackerId);
		if (idx >= 0) {
			const nextVal = draft.timeTrackers[idx].visible === false;
			draft.timeTrackers[idx] = { ...draft.timeTrackers[idx], visible: nextVal };
			await saveConfig();
		}
	}

	async function installCustomModule() {
		const name = customModName.trim();
		const id = slugId(name);
		const url = customModHref.trim();
		if (!id || !name) return showToast('Enter a module name', 'err');
		if (!url) return showToast('Enter a module URL or route path', 'err');
		const safeUrl = safeHref(url);
		if (!safeUrl || safeUrl.startsWith('mailto:')) {
			return showToast('URL must start with https://, http://, or a relative /path', 'err');
		}
		const existing = draft.customModules ?? [];
		if (existing.some((m) => m.id === id)) {
			return showToast(`Module "${name}" is already installed`, 'err');
		}
		draft.customModules = [
			...existing,
			{
				id,
				name,
				type: customModType,
				url: safeUrl,
				description: customModDesc.trim() || undefined,
				tabLabel: customModType === 'iframe' ? name : undefined
			}
		];
		if (customModType === 'link') {
			const pageId = `page-mod-${id}`;
			if (!draft.search.pages.some((p) => p.id === pageId)) {
				draft.search.pages = [
					...draft.search.pages,
					{
						id: pageId,
						label: name,
						href: safeUrl,
						description: customModDesc.trim() || `Custom module: ${name}`,
						keywords: [id, 'module'],
						visible: true,
						order: (draft.search.pages.length + 1) * 10,
						isCustom: true
					}
				];
			}
		}
		customModName = '';
		customModHref = '';
		customModDesc = '';
		await saveConfig();
	}

	async function removeCustomModule(id: string) {
		draft.customModules = (draft.customModules ?? []).filter((m) => m.id !== id);
		draft.search.pages = draft.search.pages.filter((p) => p.id !== `page-mod-${id}`);
		await saveConfig();
	}

	function syncEnvDrafts(rows: EnvVarRow[]) {
		const nextDrafts: Record<string, string> = {};
		for (const row of rows) {
			nextDrafts[row.key] = row.secret ? '' : row.value;
		}
		envDrafts = nextDrafts;
		envClears = {};
	}

	async function saveEnvVars() {
		const updates: Record<string, string | null> = {};
		for (const row of envRows) {
			if (envClears[row.key]) {
				updates[row.key] = null;
				continue;
			}
			const nextVal = (envDrafts[row.key] ?? '').trim();
			if (row.secret) {
				if (nextVal.length > 0) updates[row.key] = nextVal;
			} else if (nextVal !== row.value) {
				updates[row.key] = nextVal === '' ? null : nextVal;
			}
		}
		if (Object.keys(updates).length === 0) {
			return showToast('No environment changes to save');
		}
		envSaving = true;
		try {
			const res = await fetch('/api/config/env', {
				method: 'POST',
				headers: { 'content-type': 'application/json' },
				body: JSON.stringify({ updates })
			});
			const payload = (await res.json().catch(() => ({}))) as {
				vars?: EnvVarRow[];
				updatedKeys?: string[];
				clearedKeys?: string[];
				error?: string;
			};
			if (!res.ok || !Array.isArray(payload.vars)) {
				showToast(payload?.error || 'Failed to save .env', 'err');
				return;
			}
			envRows = payload.vars;
			lastSyncedEnvJson = JSON.stringify(envRows);
			syncEnvDrafts(envRows);
			const totalChanged = (payload.updatedKeys?.length ?? 0) + (payload.clearedKeys?.length ?? 0);
			showToast(`Saved ${totalChanged} key(s) to .env`);
		} catch {
			showToast('Network error saving .env', 'err');
		} finally {
			envSaving = false;
		}
	}

	$effect(() => {
		const nextResolved = data.resolved as YswsConfig | undefined;
		if (!nextResolved) return;
		const nextJson = JSON.stringify(nextResolved);
		if (nextJson !== lastSyncedResolvedJson && !untrack(() => isDirty)) {
			lastSyncedResolvedJson = nextJson;
			draft = cloneConfig(nextResolved);
			savedSnapshot = nextJson;
		}
	});

	$effect(() => {
		const nextRubric = data.rubricItems as RubricRow[] | undefined;
		if (nextRubric) rubricList = nextRubric;
	});

	$effect(() => {
		const nextEnv = data.envVars as EnvVarRow[] | undefined;
		if (!nextEnv) return;
		const nextJson = JSON.stringify(nextEnv);
		if (nextJson !== lastSyncedEnvJson && untrack(() => envPendingCount) === 0) {
			lastSyncedEnvJson = nextJson;
			envRows = nextEnv;
			syncEnvDrafts(nextEnv);
		}
	});

	onMount(() => {
		const prefs = loadPreferences();
		effectiveTheme = applyThemePreference(prefs.theme);

		const mq = window.matchMedia('(prefers-color-scheme: dark)');
		const onSystemChange = () => {
			if (loadPreferences().theme === 'auto') {
				effectiveTheme = applyThemePreference('auto');
			}
		};
		mq.addEventListener('change', onSystemChange);
		return () => mq.removeEventListener('change', onSystemChange);
	});

	onDestroy(() => {
		if (toastTimer) clearTimeout(toastTimer);
	});
</script>

<div class="cf-shell">
	<header class="cf-topbar" data-search-expanded={searchExpanded || undefined}>
		<div class="cf-top-left">
			<BrandMark branding={draft.branding} />
			<span class="cf-crumb-sep" aria-hidden="true">/</span>
			<span class="cf-crumb">Config</span>
			{#if data.usingMock}
				<span class="cf-conn is-mock">Demo</span>
			{:else if !data.database.configured}
				<span class="cf-conn is-off">No DB</span>
			{:else if !data.database.connected}
				<span class="cf-conn is-err">Offline</span>
			{:else}
				<span class="cf-conn is-live">Live</span>
			{/if}
		</div>

		<nav class="cf-top-nav" aria-label="Workspace navigation">
			<a class="cf-nav-link t-press" href="/">Overview</a>
			<a class="cf-nav-link t-press" href="/queue">Queue</a>
			<a class="cf-nav-link t-press" href="/completed">Completed</a>
			<a class="cf-nav-link t-press" href="/docs">Docs</a>
			<GlobalSearch mode="compact" config={draft.search} onexpandchange={(e) => (searchExpanded = e)} />
			<button
				type="button"
				class="cf-icon-btn t-press"
				onclick={toggleQuickTheme}
				title={effectiveTheme === 'light' ? 'Switch to dark mode' : 'Switch to light mode'}
				aria-label="Toggle color theme"
			>
				{#if effectiveTheme === 'light'}
					<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 3a6 6 0 0 0 9 9 9 9 0 1 1-9-9Z"/></svg>
				{:else}
					<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="12" cy="12" r="4"/><path d="M12 2v2M12 20v2M4.93 4.93l1.41 1.41M17.66 17.66l1.41 1.41M2 12h2M20 12h2M6.34 17.66l-1.41 1.41M19.07 4.93l-1.41 1.41"/></svg>
				{/if}
			</button>
			<a class="cf-me" href="/settings" title="{data.user.name} — Settings">
				{#if data.user.avatarUrl}
					<img src={data.user.avatarUrl} alt={data.user.name} />
				{:else}
					{initials(data.user.name)}
				{/if}
			</a>
		</nav>
	</header>

	<div class="cf-frame">
		<!-- Flush, borderless, non-collapsible left sidebar — no top card -->
		<aside class="cf-sidebar" aria-label="Config sections">
			<div class="cf-search-wrap">
				<svg class="cf-search-ico" width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.1" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="11" cy="11" r="8"/><path d="m21 21-4.3-4.3"/></svg>
				<input
					type="text"
					class="cf-search-input"
					data-page-search
					placeholder="Find a config"
					bind:value={filterQuery}
					aria-label="Filter configuration sections"
				/>
				{#if filterQuery}
					<button
						type="button"
						class="cf-search-clear"
						onclick={() => (filterQuery = '')}
						aria-label="Clear search"
					>×</button>
				{:else}
					<span class="cf-search-kbd"><PageSearchKbd /></span>
				{/if}
			</div>

			<nav class="cf-nav" aria-label="Program configuration">
				{#if trimmedQuery}
					<div class="cf-search-meta">
						{matchingConfigs.length} {matchingConfigs.length === 1 ? 'item' : 'items'} found
					</div>
				{/if}
				{#each NAV_SECTIONS as sec (sec.id)}
					{@const secCount = trimmedQuery ? matchingConfigs.filter((m) => m.section === sec.id).length : 0}
					{@const active = !trimmedQuery && activeSection === sec.id}
					<a
						href="/config/{sec.id}"
						class="cf-nav-item"
						class:is-active={active}
						class:is-dim={Boolean(trimmedQuery) && secCount === 0}
						aria-current={active ? 'page' : undefined}
						onclick={() => {
							filterQuery = '';
						}}
					>
							<span class="cf-nav-ico" aria-hidden="true">
								{#if sec.id === 'general'}
									<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="3"/><path d="M19.4 15a1.65 1.65 0 0 0 .33 1.82l.06.06a2 2 0 0 1 0 2.83 2 2 0 0 1-2.83 0l-.06-.06a1.65 1.65 0 0 0-1.82-.33 1.65 1.65 0 0 0-1 1.51V21a2 2 0 0 1-4 0v-.09A1.65 1.65 0 0 0 9 19.4a1.65 1.65 0 0 0-1.82.33l-.06.06a2 2 0 0 1-2.83 0 2 2 0 0 1 0-2.83l.06-.06a1.65 1.65 0 0 0 .33-1.82 1.65 1.65 0 0 0-1.51-1H3a2 2 0 0 1 0-4h.09A1.65 1.65 0 0 0 4.6 9a1.65 1.65 0 0 0-.33-1.82l-.06-.06a2 2 0 0 1 0-2.83 2 2 0 0 1 2.83 0l.06.06a1.65 1.65 0 0 0 1.82.33H9a1.65 1.65 0 0 0 1-1.51V3a2 2 0 0 1 4 0v.09a1.65 1.65 0 0 0 1 1.51 1.65 1.65 0 0 0 1.82-.33l.06-.06a2 2 0 0 1 2.83 0 2 2 0 0 1 0 2.83l-.06.06a1.65 1.65 0 0 0-.33 1.82V9a1.65 1.65 0 0 0 1.51 1H21a2 2 0 0 1 0 4h-.09a1.65 1.65 0 0 0-1.51 1z"/></svg>
								{:else if sec.id === 'modules'}
									<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"><path d="M21 16V8a2 2 0 0 0-1-1.73l-7-4a2 2 0 0 0-2 0l-7 4A2 2 0 0 0 3 8v8a2 2 0 0 0 1 1.73l7 4a2 2 0 0 0 2 0l7-4A2 2 0 0 0 21 16z"/><polyline points="3.27 6.96 12 12.01 20.73 6.96"/><line x1="12" y1="22.08" x2="12" y2="12"/></svg>
								{:else if sec.id === 'environment'}
									<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"><rect x="3" y="11" width="18" height="11" rx="2"/><path d="M7 11V7a5 5 0 0 1 10 0v4"/></svg>
								{:else if sec.id === 'review-tabs'}
									<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"><rect x="3" y="3" width="18" height="18" rx="2"/><path d="M9 3v18"/></svg>
								{:else if sec.id === 'overview-queue'}
									<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"><rect x="3" y="3" width="7" height="7" rx="1"/><rect x="14" y="3" width="7" height="7" rx="1"/><rect x="3" y="14" width="7" height="7" rx="1"/><rect x="14" y="14" width="7" height="7" rx="1"/></svg>
								{:else if sec.id === 'trackers'}
									<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="10"/><polyline points="12 6 12 12 16 14"/></svg>
								{:else if sec.id === 'bulletin'}
									<BulletinIcon id="megaphone" size={14} />
								{:else if sec.id === 'search'}
									<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"><circle cx="11" cy="11" r="8"/><path d="m21 21-4.3-4.3"/></svg>
								{:else if sec.id === 'checklist'}
									<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"><path d="M9 11l3 3L22 4"/><path d="M21 12v7a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h11"/></svg>
								{:else}
									<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"><polyline points="16 18 22 12 16 6"/><polyline points="8 6 2 12 8 18"/></svg>
								{/if}
							</span>
							<span>{sec.label}</span>
							{#if trimmedQuery && secCount > 0}
								<span class="cf-nav-count num">{secCount}</span>
							{/if}
						</a>
					{/each}
			</nav>

			<div class="cf-sidebar-foot">
				<a class="cf-foot-link" href="/onboarding">
					<svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="12" cy="12" r="10"/><polygon points="16.24 7.76 14.12 14.12 7.76 16.24 9.88 9.88 16.24 7.76"/></svg>
					<span>Setup wizard</span>
					<svg class="cf-foot-chev" width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="m9 18 6-6-6-6"/></svg>
				</a>
				<a class="cf-foot-link" href="/settings">
					<svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="12" cy="8" r="4"/><path d="M4 20c0-4 3.6-7 8-7s8 3 8 7"/></svg>
					<span>Personal Settings</span>
					<svg class="cf-foot-chev" width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="m9 18 6-6-6-6"/></svg>
				</a>
			</div>
		</aside>

		<main class="cf-main">
			<div class="cf-content">
				<div class="cf-head">
					<div>
						{#if trimmedQuery}
							<span class="cf-eyebrow">Program Config · Search</span>
							<h1>Search results</h1>
							<p class="cf-head-sub">
								{matchingConfigs.length} {matchingConfigs.length === 1 ? 'item' : 'items'} for "{filterQuery.trim()}" {#if groupedMatchingConfigs.length > 0}across {groupedMatchingConfigs.length} {groupedMatchingConfigs.length === 1 ? 'section' : 'sections'}{/if}
							</p>
						{:else}
							<span class="cf-eyebrow">Program Config</span>
							<h1>{currentSectionMeta.label}</h1>
						{/if}
					</div>
					<div class="cf-head-right">
						{#if trimmedQuery}
							<button type="button" class="cf-btn" onclick={() => (filterQuery = '')}>
								Clear search
							</button>
						{:else if data.usingMock}
							<div title="Demo mode: preview role-gated access">
								<DragSegment
									options={PREVIEW_ROLE_OPTIONS}
									bind:value={previewRoleKey}
									ariaLabel="Preview reviewer role"
								/>
							</div>
						{/if}
						{#if toast}
							<span class="cf-toast" class:is-err={toastTone === 'err'} role="status">{toast}</span>
						{/if}
					</div>
				</div>

				{#if !isElevated}
					<section class="cf-tray">
						<div class="cf-tray-head">
							<span class="cf-head-ico">
								<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="3" y="11" width="18" height="11" rx="2"/><path d="M7 11V7a5 5 0 0 1 10 0v4"/></svg>
								<h2>Elevated role required</h2>
							</span>
							<span class="cf-pill">Restricted</span>
						</div>
						<div class="cf-locked-body">
							<p>Program configuration is limited to Second-pass reviewers, POCs, and Organizers</p>
							<p class="cf-muted">First-pass reviewers can customize personal theme, workspace defaults, and shortcuts inside Settings</p>
							<div class="cf-locked-actions">
								<a class="cf-btn-primary" href="/settings">Open Settings</a>
								<a class="cf-btn" href="/queue">Back to Queue</a>
							</div>
						</div>
					</section>
				{:else if trimmedQuery}
					{#if groupedMatchingConfigs.length === 0}
						<section class="cf-tray">
							<div class="cf-empty-search">
								<strong>No config items match "{filterQuery.trim()}"</strong>
								<span>Try searching for tracker, env, tab, checklist, or express</span>
								<button type="button" class="cf-btn" onclick={() => (filterQuery = '')}>Clear search</button>
							</div>
						</section>
					{:else}
						{#each groupedMatchingConfigs as grp (grp.section)}
							<section class="cf-tray">
								<div class="cf-tray-head">
									<span class="cf-head-ico">
										<h2>{grp.sectionLabel}</h2>
									</span>
									<span class="cf-pill num">{grp.items.length}</span>
								</div>
								<div class="cf-tray-body">
									{#each grp.items as item (item.id)}
										<button
											type="button"
											class="cf-search-res-row"
											onclick={() => jumpToConfig(item.section)}
										>
											<div class="cf-row-copy">
												<strong>
													{#each highlightParts(item.label, filterQuery) as part, pi (`${pi}-${part.hit}`)}
														{#if part.hit}<mark class="cf-hl">{part.text}</mark>{:else}{part.text}{/if}
													{/each}
												</strong>
												<span>
													{#each highlightParts(item.description, filterQuery) as part, pi (`${pi}-${part.hit}`)}
														{#if part.hit}<mark class="cf-hl">{part.text}</mark>{:else}{part.text}{/if}
													{/each}
												</span>
											</div>
											<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="m9 18 6-6-6-6"/></svg>
										</button>
									{/each}
								</div>
							</section>
						{/each}
					{/if}
				{:else if activeSection === 'general'}
					<section class="cf-tray">
						<div class="cf-tray-head">
							<span class="cf-head-ico">
								<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="3" y="3" width="18" height="18" rx="3"/><circle cx="8.5" cy="8.5" r="1.5"/><path d="m21 15-5-5L5 21"/></svg>
								<h2>YSWS branding</h2>
							</span>
							<DragSegment
								options={BRANDING_MODE_OPTIONS}
								value={draft.branding.mode}
								ariaLabel="Branding mode"
								onchange={(next) => {
									draft.branding = { ...draft.branding, mode: next as YswsBrandingMode };
								}}
							/>
						</div>
						<div class="cf-tray-body">
							<div class="cf-row">
								<div class="cf-row-copy">
									<strong>YSWS name</strong>
									<span>
										{draft.branding.mode === 'wordmark'
											? 'Used as accessible alt text for your wordmark logo'
											: 'Shown beside the 1:1 icon in the topbar'}
									</span>
								</div>
								<input
									class="cf-input is-wide"
									type="text"
									bind:value={draft.branding.name}
									placeholder="URTK"
									aria-label="YSWS name"
								/>
							</div>

							{#if draft.branding.mode === 'icon_text'}
								<div class="cf-row">
									<div class="cf-row-copy">
										<strong>Square icon (1:1)</strong>
										<span>
											{iconRatioWarning
												? iconRatioWarning
												: 'Recommended 128×128 px or 256×256 px · PNG, JPEG, or WEBP under 380 KB'}
										</span>
									</div>
									<div class="cf-brand-upload">
										<span class="cf-icon-prev" class:has-img={Boolean(draft.branding.iconDataUrl)}>
											{#if draft.branding.iconDataUrl}
												<img src={draft.branding.iconDataUrl} alt="Brand icon preview" />
											{:else}
												<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><path d="M9 11l3 3L22 4"/><path d="M21 12v7a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h11"/></svg>
											{/if}
										</span>
										<input
											bind:this={iconFileInputEl}
											type="file"
											accept="image/png,image/jpeg,image/webp"
											class="cf-hidden-file"
											onchange={handleIconUpload}
										/>
										<button type="button" class="cf-btn" onclick={() => iconFileInputEl?.click()}>
											Upload 1:1 icon
										</button>
										{#if draft.branding.iconDataUrl}
											<button
												type="button"
												class="cf-del-btn"
												onclick={() => {
													draft.branding = { ...draft.branding, iconDataUrl: undefined };
													iconRatioWarning = null;
												}}
											>
												Remove
											</button>
										{/if}
									</div>
								</div>

								<div class="cf-row">
									<div class="cf-row-copy">
										<strong>YSWS text font</strong>
										<span>
											{draft.branding.fontFamily
												? `Active: ${draft.branding.fontFamily}`
												: 'Optional · WOFF2 (recommended), WOFF, TTF, or OTF under 700 KB'}
										</span>
									</div>
									<div class="cf-brand-upload">
										{#if draft.branding.fontFamily}
											<span class="cf-id-tag">{draft.branding.fontFamily}</span>
										{/if}
										<input
											bind:this={fontFileInputEl}
											type="file"
											accept=".woff2,.woff,.ttf,.otf,font/woff2,font/woff,font/ttf,font/otf"
											class="cf-hidden-file"
											onchange={handleFontUpload}
										/>
										<button type="button" class="cf-btn" onclick={() => fontFileInputEl?.click()}>
											Upload font
										</button>
										{#if draft.branding.fontDataUrl}
											<button
												type="button"
												class="cf-del-btn"
												onclick={() => {
													draft.branding = {
														...draft.branding,
														fontFamily: undefined,
														fontDataUrl: undefined
													};
												}}
											>
												Remove
											</button>
										{/if}
									</div>
								</div>
							{:else}
								<div class="cf-row">
									<div class="cf-row-copy">
										<strong>Long wordmark image</strong>
										<span>Recommended 304×44 to 608×88 px (4:1–7:1 ratio, renders at 22px tall) · transparent PNG or WEBP under 380 KB</span>
									</div>
									<div class="cf-brand-upload">
										{#if draft.branding.wordmarkDataUrl}
											<span class="cf-wordmark-prev">
												<img src={draft.branding.wordmarkDataUrl} alt="Wordmark preview" />
											</span>
										{/if}
										<input
											bind:this={wordmarkFileInputEl}
											type="file"
											accept="image/png,image/jpeg,image/webp"
											class="cf-hidden-file"
											onchange={handleWordmarkUpload}
										/>
										<button type="button" class="cf-btn" onclick={() => wordmarkFileInputEl?.click()}>
											Upload long logo
										</button>
										{#if draft.branding.wordmarkDataUrl}
											<button
												type="button"
												class="cf-del-btn"
												onclick={() => {
													draft.branding = { ...draft.branding, wordmarkDataUrl: undefined };
												}}
											>
												Remove
											</button>
										{/if}
									</div>
								</div>
							{/if}

							<div class="cf-row cf-brand-preview-row">
								<div class="cf-row-copy">
									<strong>Live topbar preview</strong>
									<span>
										{draft.branding.mode === 'wordmark' && !draft.branding.wordmarkDataUrl
											? 'Upload a long logo above (falling back to Icon + Name until uploaded)'
											: 'Preview updates immediately across all routes once saved'}
									</span>
								</div>
								<div class="cf-brand-prev-box">
									<BrandMark branding={draft.branding} />
								</div>
							</div>
						</div>
					</section>

					<section class="cf-tray">
						<div class="cf-tray-head">
							<span class="cf-head-ico">
								<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 2 2 7l10 5 10-5-10-5Z"/><path d="m2 17 10 5 10-5"/><path d="m2 12 10 5 10-5"/></svg>
								<h2>Program identity</h2>
							</span>
							<span class="cf-pill">{isDirty ? 'Unsaved draft' : 'Synced'}</span>
						</div>
						<div class="cf-tray-body">
							<div class="cf-row">
								<div class="cf-row-copy">
									<strong>Program ID</strong>
									<span>Short slug identifying this YSWS configuration</span>
								</div>
								<input class="cf-input" type="text" bind:value={draft.id} placeholder="default" />
							</div>
							<div class="cf-row">
								<div class="cf-row-copy">
									<strong>Program name</strong>
									<span>Display name stored with exported overrides</span>
								</div>
								<input class="cf-input" type="text" bind:value={draft.name} placeholder="URTK Default" />
							</div>
						</div>
					</section>

					<section class="cf-tray">
						<div class="cf-tray-head">
							<span class="cf-head-ico">
								<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><line x1="8" y1="6" x2="21" y2="6"/><line x1="8" y1="12" x2="21" y2="12"/><line x1="8" y1="18" x2="21" y2="18"/><line x1="3" y1="6" x2="3.01" y2="6"/><line x1="3" y1="12" x2="3.01" y2="12"/><line x1="3" y1="18" x2="3.01" y2="18"/></svg>
								<h2>Queue behavior</h2>
							</span>
						</div>
						<div class="cf-tray-body">
							<div class="cf-row">
								<div class="cf-row-copy">
									<strong>Show Express Queue</strong>
									<span>Pin up to 10 same-reviewer 7-day resubmissions above date cards</span>
								</div>
								<DragToggle
									checked={draft.queue.showExpressQueue}
									ariaLabel="Show Express Queue"
									onchange={(next) => (draft.queue.showExpressQueue = next)}
								/>
							</div>
							<div class="cf-row">
								<div class="cf-row-copy">
									<strong>Show date-grouped cards</strong>
									<span>Group queued submissions by reviewer local submission day</span>
								</div>
								<DragToggle
									checked={draft.queue.showDateGroups}
									ariaLabel="Show date-grouped cards"
									onchange={(next) => (draft.queue.showDateGroups = next)}
								/>
							</div>
							<div class="cf-row">
								<div class="cf-row-copy">
									<strong>Active queue priority rule</strong>
									<span>
										{data.priorityRule
											? `Active rule (${data.priorityRule.boostMode === 'pin' ? 'Pinned to top' : 'Same-day boost'})`
											: 'No active priority rule set'}
									</span>
								</div>
								<a class="cf-btn" href="/queue">Manage on Queue</a>
							</div>
						</div>
					</section>

					<section class="cf-tray">
						<div class="cf-tray-head">
							<span class="cf-head-ico">
								<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10z"/></svg>
								<h2>Review policy</h2>
							</span>
						</div>
						<div class="cf-tray-body">
							<div class="cf-row">
								<div class="cf-row-copy">
									<strong>Prevent self-review</strong>
									<span>Block reviewers from claiming, checking, flagging, deciding, or reopening their own projects</span>
								</div>
								<DragToggle
									checked={draft.review.preventSelfReview}
									ariaLabel="Prevent self-review"
									onchange={(next) => (draft.review.preventSelfReview = next)}
								/>
							</div>
							<div class="cf-row">
								<div class="cf-row-copy">
									<strong>Enable reviewer onboarding tour</strong>
									<span>Auto-show walkthrough tips once per page for reviewers across this program</span>
								</div>
								<DragToggle
									checked={draft.onboarding?.enabled ?? true}
									ariaLabel="Enable reviewer onboarding tour"
									onchange={(next) => {
										draft.onboarding = { ...(draft.onboarding ?? {}), enabled: next };
									}}
								/>
							</div>
							<div class="cf-row">
								<div class="cf-row-copy">
									<strong>Allow reviewers to skip onboarding</strong>
									<span>When disabled, reviewers must step through the tour before using shortcuts or closing it</span>
								</div>
								<DragToggle
									checked={draft.onboarding?.allowSkip ?? true}
									ariaLabel="Allow reviewers to skip onboarding"
									onchange={(next) => {
										draft.onboarding = { ...(draft.onboarding ?? {}), allowSkip: next };
									}}
								/>
							</div>
						</div>
					</section>

				{:else if activeSection === 'modules'}
					{#if isModulesRoute}
						{@render children()}
					{/if}
					<section class="cf-tray">
						<div class="cf-tray-head">
							<span class="cf-head-ico">
								<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M21 16V8a2 2 0 0 0-1-1.73l-7-4a2 2 0 0 0-2 0l-7 4A2 2 0 0 0 3 8v8a2 2 0 0 0 1 1.73l7 4a2 2 0 0 0 2 0l7-4A2 2 0 0 0 21 16z"/><polyline points="3.27 6.96 12 12.01 20.73 6.96"/><line x1="12" y1="22.08" x2="12" y2="12"/></svg>
								<h2>{isModulesRoute ? 'Built-in modules' : 'Installed modules'}</h2>
							</span>
							<span class="cf-pill">{MODULE_CATALOG.filter((m) => isModuleInstalled(m)).length} / {MODULE_CATALOG.length} active</span>
						</div>
						<div class="cf-mod-grid">
							{#each MODULE_CATALOG as mod (mod.id)}
								{@const installed = isModuleInstalled(mod)}
								{@const missing = missingEnvForModule(mod)}
								{@const status = moduleStatusMeta(mod)}
								<div class="cf-mod-card">
									<div class="cf-mod-top">
										<span class="cf-mini-pill">{mod.category}</span>
										<span
											class="cf-mini-pill"
											class:is-ok={status.tone === 'ok'}
											class:is-warn={status.tone === 'warn'}
										>
											{status.label}
										</span>
									</div>
									<strong>{mod.name}</strong>
									<p>{mod.description}</p>
									{#if mod.requiredEnv.length > 0}
										<div class="cf-mod-env">
											{#each mod.requiredEnv as ek (ek)}
												<span class="cf-id-tag" class:is-missing={!envStatusMap[ek]?.isSet}>{ek}</span>
											{/each}
										</div>
									{/if}
									<div class="cf-mod-actions">
										{#if mod.trackerId || mod.category === 'Past projects' || mod.id === 'hw-viewer'}
											<button
												type="button"
												class={installed ? 'cf-btn' : 'cf-btn-primary'}
												disabled={saving}
												onclick={() => toggleModuleInstall(mod)}
											>
												{installed ? 'Uninstall' : 'Install module'}
											</button>
										{:else}
											<button
												type="button"
												class="cf-btn"
												onclick={() => toggleModuleInstall(mod)}
											>
												Configure env
											</button>
										{/if}
										{#if missing.length > 0 && (mod.trackerId || mod.category === 'Past projects' || mod.id === 'hw-viewer')}
											<button
												type="button"
												class="cf-link-btn"
												onclick={() => {
													envGroupFilter =
														mod.id === 'journal' || mod.id === 'lapses'
															? 'Database'
															: mod.category === 'Past projects' || mod.id === 'hw-viewer'
																? 'Services & engine'
																: 'Time trackers';
													void goto('/config/environment');
												}}
											>
												Set keys →
											</button>
										{/if}
									</div>
								</div>
							{/each}
						</div>
					</section>

					<section class="cf-tray">
						<div class="cf-tray-head">
							<span class="cf-head-ico">
								<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><line x1="12" y1="5" x2="12" y2="19"/><line x1="5" y1="12" x2="19" y2="12"/></svg>
								<h2>Custom modules</h2>
							</span>
							<DragSegment
								options={CUSTOM_MOD_TYPE_OPTIONS}
								value={customModType}
								ariaLabel="Custom module type"
								onchange={(next) => (customModType = next as 'iframe' | 'link')}
							/>
						</div>
						<div class="cf-tray-body">
							<div class="cf-row">
								<div class="cf-row-copy">
									<strong>
										{customModType === 'iframe'
											? 'Register a sandboxed review tab'
											: 'Register an external link module'}
									</strong>
									<span>
										{customModType === 'iframe'
											? 'Renders inside an opaque sandboxed origin iframe tab on every ship with ?shipId and ?kind query params — no cookies, localStorage, or parent DOM access'
											: 'Adds a searchable quick link in GlobalSearch across the workspace'}
									</span>
								</div>
							</div>
							<div class="cf-add-row is-wrap">
								<input class="cf-input" type="text" placeholder="Module name" bind:value={customModName} />
								<input
									class="cf-input is-wide"
									type="text"
									placeholder={customModType === 'iframe' ? 'https://example.org/review-widget' : 'https://example.org or /route'}
									bind:value={customModHref}
								/>
								<input class="cf-input is-grow" type="text" placeholder="Short description (optional)" bind:value={customModDesc} />
								<button type="button" class="cf-btn-primary" disabled={saving} onclick={installCustomModule}>Install</button>
							</div>
							{#if (draft.customModules ?? []).length > 0}
								{#each draft.customModules ?? [] as cm (cm.id)}
									<div class="cf-list-row">
										<span class="cf-mini-pill is-accent">{cm.type === 'iframe' ? 'Tab iframe' : 'Link'}</span>
										<strong>{cm.name}</strong>
										<span class="cf-id-tag">{cm.url}</span>
										<div class="cf-row-controls">
											{#if cm.type === 'link'}
												{@const safeCmUrl = safeHref(cm.url)}
												{#if safeCmUrl}
													<a class="cf-btn" href={safeCmUrl} target="_blank" rel="noreferrer noopener">Open</a>
												{/if}
											{/if}
											<button
												type="button"
												class="cf-del-btn"
												disabled={saving}
												onclick={() => removeCustomModule(cm.id)}
											>
												Remove
											</button>
										</div>
									</div>
								{/each}
							{/if}
						</div>
					</section>

				{:else if activeSection === 'environment'}
					<section class="cf-tray">
						<div class="cf-tray-head">
							<span class="cf-head-ico">
								<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="3" y="11" width="18" height="11" rx="2"/><path d="M7 11V7a5 5 0 0 1 10 0v4"/></svg>
								<h2>Environment variables (.env)</h2>
							</span>
							<DragSegment
								options={ENV_GROUP_OPTIONS}
								bind:value={envGroupFilter}
								ariaLabel="Filter environment group"
							/>
						</div>
						<div class="cf-tray-body">
							<div class="cf-row cf-env-banner">
								<div class="cf-row-copy">
									<strong>Target file: <span class="cf-mono-inline">{data.envFile}</span></strong>
									<span>Allowlisted URTK keys only. Secret values are never sent back in plaintext — leave blank to keep current value</span>
								</div>
								<button
									type="button"
									class="cf-btn-primary"
									disabled={envSaving || envPendingCount === 0}
									onclick={saveEnvVars}
								>
									{envSaving ? 'Saving…' : envPendingCount > 0 ? `Save ${envPendingCount} change(s)` : 'Saved'}
								</button>
							</div>
							{#each visibleEnvRows as row (row.key)}
								<div class="cf-env-row">
									<div class="cf-row-copy">
										<div class="cf-inline-meta">
											<strong>{row.label}</strong>
											<span class="cf-id-tag">{row.key}</span>
											{#if row.isSet}
												<span class="cf-mini-pill is-ok">{row.source === 'env_file' ? 'In .env' : 'From process'}</span>
											{:else}
												<span class="cf-mini-pill">Unset</span>
											{/if}
											{#if row.secret}
												<span class="cf-mini-pill is-accent">Secret</span>
											{/if}
										</div>
										<span>{row.description}</span>
									</div>
									<div class="cf-env-controls">
										{#if row.secret}
											<input
												class="cf-input is-wide cf-mono-input"
												type="password"
												autocomplete="new-password"
												disabled={!!envClears[row.key]}
												placeholder={row.isSet ? `Set (${row.masked}) — paste to replace` : row.placeholder}
												bind:value={envDrafts[row.key]}
												aria-label={row.key}
											/>
										{:else}
											<input
												class="cf-input is-wide cf-mono-input"
												type="text"
												disabled={!!envClears[row.key]}
												placeholder={row.placeholder}
												bind:value={envDrafts[row.key]}
												aria-label={row.key}
											/>
										{/if}
										{#if row.isSet}
											<button
												type="button"
												class="cf-env-clear-btn"
												class:is-active={!!envClears[row.key]}
												onclick={() => (envClears[row.key] = !envClears[row.key])}
											>
												{envClears[row.key] ? 'Undo' : 'Clear'}
											</button>
										{/if}
									</div>
								</div>
							{/each}
						</div>
					</section>

				{:else if activeSection === 'review-tabs'}
					<section class="cf-tray">
						<div class="cf-tray-head">
							<span class="cf-head-ico">
								<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="3" y="3" width="18" height="18" rx="2"/><path d="M3 15h18"/></svg>
								<h2>Bottom evidence tabs</h2>
							</span>
							<span class="cf-pill">{draft.review.bottomTabs.filter((t) => t.visible !== false).length} visible</span>
						</div>
						<div class="cf-tray-body">
							{#each draft.review.bottomTabs as tab, idx (tab.id)}
								<div class="cf-list-row">
									<span class="cf-id-tag">{tab.id}</span>
									<input
										class="cf-input is-inline"
										type="text"
										bind:value={tab.label}
										aria-label="Label for {tab.id}"
									/>
									{#if tab.hardwareOnly}
										<span class="cf-mini-pill">HW only</span>
									{/if}
									{#if tab.isCustom}
										<span class="cf-mini-pill is-accent">Custom</span>
									{/if}
									<div class="cf-row-controls">
										<button
											type="button"
											class="cf-step-btn"
											disabled={idx === 0}
											aria-label="Move {tab.label} up"
											onclick={() => (draft.review.bottomTabs = moveItem(draft.review.bottomTabs, idx, -1))}
										>↑</button>
										<button
											type="button"
											class="cf-step-btn"
											disabled={idx === draft.review.bottomTabs.length - 1}
											aria-label="Move {tab.label} down"
											onclick={() => (draft.review.bottomTabs = moveItem(draft.review.bottomTabs, idx, 1))}
										>↓</button>
										{#if tab.isCustom}
											<button
												type="button"
												class="cf-del-btn"
												onclick={() =>
													(draft.review.bottomTabs = draft.review.bottomTabs.filter((t) => t.id !== tab.id))}
											>Remove</button>
										{/if}
										<DragToggle
											checked={tab.visible !== false}
											ariaLabel="Toggle {tab.label}"
											onchange={(next) => (tab.visible = next)}
										/>
									</div>
								</div>
							{/each}
							<div class="cf-add-row">
								<input class="cf-input" type="text" placeholder="Tab ID (optional)" bind:value={newBottomId} />
								<input class="cf-input" type="text" placeholder="Tab label" bind:value={newBottomLabel} />
								<label class="cf-check">
									<input type="checkbox" bind:checked={newBottomHwOnly} />
									<span>HW only</span>
								</label>
								<button type="button" class="cf-btn-primary" onclick={addBottomTab}>Add tab</button>
							</div>
						</div>
					</section>

					<section class="cf-tray">
						<div class="cf-tray-head">
							<span class="cf-head-ico">
								<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="3" y="3" width="18" height="18" rx="2"/><path d="M15 3v18"/></svg>
								<h2>Right-edge sidebar tabs</h2>
							</span>
							<span class="cf-pill">{draft.review.sidebarTabs.filter((t) => t.visible !== false).length} visible</span>
						</div>
						<div class="cf-tray-body">
							{#each draft.review.sidebarTabs as tab, idx (tab.id)}
								<div class="cf-list-row">
									<span class="cf-id-tag">{tab.id}</span>
									<input
										class="cf-input is-inline"
										type="text"
										bind:value={tab.label}
										aria-label="Label for {tab.id}"
									/>
									<span class="cf-mini-pill">{tab.group ?? 'top'}</span>
									{#if tab.isCustom}
										<span class="cf-mini-pill is-accent">Custom</span>
									{/if}
									<div class="cf-row-controls">
										<button
											type="button"
											class="cf-step-btn"
											disabled={idx === 0}
											aria-label="Move {tab.label} up"
											onclick={() => (draft.review.sidebarTabs = moveItem(draft.review.sidebarTabs, idx, -1))}
										>↑</button>
										<button
											type="button"
											class="cf-step-btn"
											disabled={idx === draft.review.sidebarTabs.length - 1}
											aria-label="Move {tab.label} down"
											onclick={() => (draft.review.sidebarTabs = moveItem(draft.review.sidebarTabs, idx, 1))}
										>↓</button>
										{#if tab.isCustom}
											<button
												type="button"
												class="cf-del-btn"
												onclick={() =>
													(draft.review.sidebarTabs = draft.review.sidebarTabs.filter((t) => t.id !== tab.id))}
											>Remove</button>
										{/if}
										<DragToggle
											checked={tab.visible !== false}
											ariaLabel="Toggle {tab.label}"
											onchange={(next) => (tab.visible = next)}
										/>
									</div>
								</div>
							{/each}
							<div class="cf-add-row">
								<input class="cf-input" type="text" placeholder="Tab ID (optional)" bind:value={newSideId} />
								<input class="cf-input" type="text" placeholder="Tab label" bind:value={newSideLabel} />
								<DragSegment
									options={SIDE_GROUP_OPTIONS}
									bind:value={newSideGroup}
									ariaLabel="Sidebar tab group"
								/>
								<button type="button" class="cf-btn-primary" onclick={addSidebarTab}>Add tab</button>
							</div>
						</div>
					</section>

				{:else if activeSection === 'overview-queue'}
					<section class="cf-tray">
						<div class="cf-tray-head">
							<span class="cf-head-ico">
								<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="3" y="4" width="18" height="16" rx="3"/><path d="M3 13h5l2 3h4l2-3h5"/></svg>
								<h2>Overview KPIs</h2>
							</span>
						</div>
						<div class="cf-tray-body">
							{#each draft.overview.kpis as kpi, idx (kpi.id)}
								<div class="cf-list-row">
									<span class="cf-id-tag">{kpi.id}</span>
									<input
										class="cf-input is-inline"
										type="text"
										bind:value={kpi.label}
										placeholder="Default label"
										aria-label="Label for overview KPI {kpi.id}"
									/>
									<div class="cf-row-controls">
										<button type="button" class="cf-step-btn" disabled={idx === 0} onclick={() => (draft.overview.kpis = moveItem(draft.overview.kpis, idx, -1))}>↑</button>
										<button type="button" class="cf-step-btn" disabled={idx === draft.overview.kpis.length - 1} onclick={() => (draft.overview.kpis = moveItem(draft.overview.kpis, idx, 1))}>↓</button>
										<DragToggle checked={kpi.visible !== false} ariaLabel="Toggle overview KPI {kpi.id}" onchange={(next) => (kpi.visible = next)} />
									</div>
								</div>
							{/each}
						</div>
					</section>

					<section class="cf-tray">
						<div class="cf-tray-head">
							<span class="cf-head-ico">
								<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="3" y="3" width="7" height="7" rx="1"/><rect x="14" y="3" width="7" height="7" rx="1"/><rect x="3" y="14" width="7" height="7" rx="1"/><rect x="14" y="14" width="7" height="7" rx="1"/></svg>
								<h2>Overview cards</h2>
							</span>
						</div>
						<div class="cf-tray-body">
							{#each draft.overview.cards as card, idx (card.id)}
								<div class="cf-list-row">
									<span class="cf-id-tag">{card.id}</span>
									<input
										class="cf-input is-inline"
										type="text"
										bind:value={card.title}
										aria-label="Title for {card.id}"
									/>
									<span class="cf-mini-pill">{card.zone}</span>
									<div class="cf-row-controls">
										<button
											type="button"
											class="cf-step-btn"
											disabled={idx === 0}
											onclick={() => (draft.overview.cards = moveItem(draft.overview.cards, idx, -1))}
										>↑</button>
										<button
											type="button"
											class="cf-step-btn"
											disabled={idx === draft.overview.cards.length - 1}
											onclick={() => (draft.overview.cards = moveItem(draft.overview.cards, idx, 1))}
										>↓</button>
										<DragToggle
											checked={card.visible !== false}
											ariaLabel="Toggle {card.title}"
											onchange={(next) => (card.visible = next)}
										/>
									</div>
								</div>
							{/each}
						</div>
					</section>

					<section class="cf-tray">
						<div class="cf-tray-head">
							<span class="cf-head-ico">
								<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M3 3v18h18"/><path d="m19 9-5 5-4-4-3 3"/></svg>
								<h2>Queue KPI strip</h2>
							</span>
						</div>
						<div class="cf-tray-body">
							{#each draft.queue.kpis as kpi, idx (kpi.id)}
								<div class="cf-list-row">
									<span class="cf-id-tag">{kpi.id}</span>
									<input
										class="cf-input is-inline"
										type="text"
										bind:value={kpi.label}
										aria-label="Label for queue KPI {kpi.id}"
									/>
									<div class="cf-row-controls">
										<button type="button" class="cf-step-btn" disabled={idx === 0} onclick={() => (draft.queue.kpis = moveItem(draft.queue.kpis, idx, -1))}>↑</button>
										<button type="button" class="cf-step-btn" disabled={idx === draft.queue.kpis.length - 1} onclick={() => (draft.queue.kpis = moveItem(draft.queue.kpis, idx, 1))}>↓</button>
										<DragToggle checked={kpi.visible !== false} ariaLabel="Toggle queue KPI {kpi.id}" onchange={(next) => (kpi.visible = next)} />
									</div>
								</div>
							{/each}
						</div>
					</section>

					<section class="cf-tray">
						<div class="cf-tray-head">
							<span class="cf-head-ico">
								<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><line x1="8" y1="6" x2="21" y2="6"/><line x1="8" y1="12" x2="21" y2="12"/><line x1="8" y1="18" x2="21" y2="18"/><line x1="3" y1="6" x2="3.01" y2="6"/><line x1="3" y1="12" x2="3.01" y2="12"/><line x1="3" y1="18" x2="3.01" y2="18"/></svg>
								<h2>Queue sections</h2>
							</span>
						</div>
						<div class="cf-tray-body">
							{#each draft.queue.sections as sec, idx (sec.id)}
								<div class="cf-list-row">
									<span class="cf-id-tag">{sec.id}</span>
									<input
										class="cf-input is-inline"
										type="text"
										bind:value={sec.title}
										placeholder="Section title"
										aria-label="Title for queue section {sec.id}"
									/>
									<div class="cf-row-controls">
										<button type="button" class="cf-step-btn" disabled={idx === 0} onclick={() => (draft.queue.sections = moveItem(draft.queue.sections, idx, -1))}>↑</button>
										<button type="button" class="cf-step-btn" disabled={idx === draft.queue.sections.length - 1} onclick={() => (draft.queue.sections = moveItem(draft.queue.sections, idx, 1))}>↓</button>
										<DragToggle checked={sec.visible !== false} ariaLabel="Toggle queue section {sec.id}" onchange={(next) => (sec.visible = next)} />
									</div>
								</div>
							{/each}
						</div>
					</section>

					<section class="cf-tray">
						<div class="cf-tray-head">
							<span class="cf-head-ico">
								<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M3 3v18h18"/><path d="m19 9-5 5-4-4-3 3"/></svg>
								<h2>Queue filter tabs</h2>
							</span>
							<span class="cf-pill">Live</span>
						</div>
						<div class="cf-tray-body">
							{#each draft.queue.filterTabs as ft, idx (ft.id)}
								<div class="cf-list-row">
									<span class="cf-id-tag">{ft.id}</span>
									<input
										class="cf-input is-inline"
										type="text"
										bind:value={ft.label}
										aria-label="Label for {ft.id}"
									/>
									<div class="cf-row-controls">
										<button
											type="button"
											class="cf-step-btn"
											disabled={idx === 0}
											onclick={() => (draft.queue.filterTabs = moveItem(draft.queue.filterTabs, idx, -1))}
										>↑</button>
										<button
											type="button"
											class="cf-step-btn"
											disabled={idx === draft.queue.filterTabs.length - 1}
											onclick={() => (draft.queue.filterTabs = moveItem(draft.queue.filterTabs, idx, 1))}
										>↓</button>
										<DragToggle
											checked={ft.visible !== false}
											ariaLabel="Toggle {ft.label}"
											onchange={(next) => (ft.visible = next)}
										/>
									</div>
								</div>
							{/each}
						</div>
					</section>

				{:else if activeSection === 'trackers'}
					<section class="cf-tray">
						<div class="cf-tray-head">
							<span class="cf-head-ico">
								<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="12" cy="12" r="10"/><polyline points="12 6 12 12 16 14"/></svg>
								<h2>Time tracker modules</h2>
							</span>
							<span class="cf-pill">{draft.timeTrackers.filter((t) => t.visible !== false).length} enabled</span>
						</div>
						<div class="cf-tray-body">
							{#each draft.timeTrackers as tr (tr.id)}
								<div class="cf-tracker-row">
									<div class="cf-tracker-top">
										<span class="cf-swatch" style="background: {tr.color}" aria-hidden="true"></span>
										<div class="cf-row-copy">
											<div class="cf-inline-meta">
												<strong>{tr.label}</strong>
												<span class="cf-id-tag">{tr.id}</span>
												{#if BUILTIN_TRACKERS.has(tr.id)}
													<span class="cf-mini-pill is-ok">Adapter ready</span>
												{:else}
													<span class="cf-mini-pill">Config only</span>
												{/if}
											</div>
											<span>{(tr.capabilities ?? []).join(' · ') || 'Custom tracker'}</span>
										</div>
										<DragToggle
											checked={tr.visible !== false}
											ariaLabel="Enable {tr.label}"
											onchange={(next) => (tr.visible = next)}
										/>
									</div>
									<div class="cf-tracker-fields">
										<label class="cf-field">
											<span>Label</span>
											<input class="cf-input" type="text" bind:value={tr.label} />
										</label>
										<label class="cf-field">
											<span>Accent color</span>
											<div class="cf-color-wrap">
												<input class="cf-color-pick" type="color" bind:value={tr.color} aria-label="Color for {tr.label}" />
												<input class="cf-input" type="text" bind:value={tr.color} />
											</div>
										</label>
										<label class="cf-field is-wide">
											<span>Base URL (optional)</span>
											<input class="cf-input" type="text" bind:value={tr.baseUrl} placeholder="https://..." />
										</label>
									</div>
								</div>
							{/each}
						</div>
					</section>

				{:else if activeSection === 'bulletin'}
					{@const bul = draft.bulletin ?? DEFAULT_YSWS_CONFIG.bulletin!}
					<section class="cf-tray">
						<div class="cf-tray-head">
							<span class="cf-head-ico">
								<BulletinIcon id="megaphone" size={14} />
								<h2>Bulletin defaults</h2>
							</span>
						</div>
						<div class="cf-tray-body">
							<div class="cf-row">
								<div class="cf-row-copy">
									<strong>Default category</strong>
									<span>Category pre-selected when opening the New bulletin composer</span>
								</div>
								<select
									class="cf-input cf-bul-select"
									value={bul.defaultCategoryId}
									aria-label="Default bulletin category"
									onchange={(e) => {
										const b = ensureDraftBulletin();
										b.defaultCategoryId = (e.currentTarget as HTMLSelectElement).value;
									}}
								>
									{#each bul.categories as cat (cat.id)}
										<option value={cat.id}>{cat.label}</option>
									{/each}
								</select>
							</div>
							<div class="cf-row">
								<div class="cf-row-copy">
									<strong>Enable track tags</strong>
									<span>Optional secondary tags (like Hardware / Software) to scope a bulletin to specific project tracks</span>
								</div>
								<DragToggle
									checked={bul.enableTracks}
									ariaLabel="Enable bulletin track tags"
									onchange={(next) => {
										const b = ensureDraftBulletin();
										b.enableTracks = next;
									}}
								/>
							</div>
						</div>
					</section>

					<section class="cf-tray">
						<div class="cf-tray-head">
							<span class="cf-head-ico">
								<BulletinIcon id="tag" size={14} />
								<h2>Categories</h2>
							</span>
							<button type="button" class="cf-btn" onclick={addBulletinCategory}>+ Add category</button>
						</div>
						<div class="cf-tray-body">
							{#each bul.categories as cat (cat.id)}
								<div class="cf-bul-row">
									<span class="cf-bul-preview tone-{cat.color ?? 'slate'}">
										<BulletinIcon id={cat.icon ?? 'megaphone'} size={11} />
										{cat.label || 'Untitled'}
									</span>
									<input
										class="cf-input cf-bul-name"
										type="text"
										value={cat.label}
										placeholder="Label"
										aria-label="Category label"
										oninput={(e) => {
											cat.label = (e.currentTarget as HTMLInputElement).value;
											ensureDraftBulletin();
										}}
									/>
									<select
										class="cf-input cf-bul-mini"
										value={cat.color ?? 'slate'}
										aria-label="Category color"
										onchange={(e) => {
											cat.color = (e.currentTarget as HTMLSelectElement).value as BulletinToneId;
											ensureDraftBulletin();
										}}
									>
										{#each BULLETIN_TONE_OPTIONS as tone (tone.id)}
											<option value={tone.id}>{tone.label}</option>
										{/each}
									</select>
									<select
										class="cf-input cf-bul-mini"
										value={cat.icon ?? 'megaphone'}
										aria-label="Category icon"
										onchange={(e) => {
											cat.icon = (e.currentTarget as HTMLSelectElement).value as BulletinIconId;
											ensureDraftBulletin();
										}}
									>
										{#each BULLETIN_ICON_OPTIONS as ico (ico.id)}
											<option value={ico.id}>{ico.label}</option>
										{/each}
									</select>
									<DragToggle
										checked={cat.visible !== false}
										ariaLabel="Show {cat.label} category"
										onchange={(next) => {
											cat.visible = next;
											ensureDraftBulletin();
										}}
									/>
									<button
										type="button"
										class="cf-btn cf-bul-del"
										disabled={bul.categories.length <= 1}
										title={bul.categories.length <= 1 ? 'Keep at least one category' : 'Remove category'}
										onclick={() => removeBulletinCategory(cat.id)}
									>
										Remove
									</button>
								</div>
							{/each}
						</div>
					</section>

					<section class="cf-tray">
						<div class="cf-tray-head">
							<span class="cf-head-ico">
								<BulletinIcon id="cpu" size={14} />
								<h2>Track tags</h2>
							</span>
							<button type="button" class="cf-btn" onclick={addBulletinTrack}>+ Add track</button>
						</div>
						<div class="cf-tray-body">
							{#if bul.tracks.length === 0}
								<div class="cf-row">
									<div class="cf-row-copy">
										<span class="cf-muted">No track tags configured. Add one above (e.g. Hardware, Software, Firmware).</span>
									</div>
								</div>
							{:else}
								{#each bul.tracks as trk (trk.id)}
									<div class="cf-bul-row">
										<span class="cf-bul-preview">
											<BulletinIcon id={trk.icon ?? 'tag'} size={11} />
											{trk.label || 'Untitled'}
										</span>
										<input
											class="cf-input cf-bul-name"
											type="text"
											value={trk.label}
											placeholder="Label"
											aria-label="Track label"
											oninput={(e) => {
												trk.label = (e.currentTarget as HTMLInputElement).value;
												ensureDraftBulletin();
											}}
										/>
										<select
											class="cf-input cf-bul-mini"
											value={trk.icon ?? 'tag'}
											aria-label="Track icon"
											onchange={(e) => {
												trk.icon = (e.currentTarget as HTMLSelectElement).value as BulletinIconId;
												ensureDraftBulletin();
											}}
										>
											{#each BULLETIN_ICON_OPTIONS as ico (ico.id)}
												<option value={ico.id}>{ico.label}</option>
											{/each}
										</select>
										<DragToggle
											checked={trk.visible !== false}
											ariaLabel="Show {trk.label} track"
											onchange={(next) => {
												trk.visible = next;
												ensureDraftBulletin();
											}}
										/>
										<button
											type="button"
											class="cf-btn cf-bul-del"
											onclick={() => removeBulletinTrack(trk.id)}
										>
											Remove
										</button>
									</div>
								{/each}
							{/if}
						</div>
					</section>

				{:else if activeSection === 'search'}
					<section class="cf-tray">
						<div class="cf-tray-head">
							<span class="cf-head-ico">
								<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="11" cy="11" r="8"/><path d="m21 21-4.3-4.3"/></svg>
								<h2>Global search behavior</h2>
							</span>
						</div>
						<div class="cf-tray-body">
							<div class="cf-row">
								<div class="cf-row-copy">
									<strong>Enable global search</strong>
									<span>Show topbar search pill and serve results from /api/search</span>
								</div>
								<DragToggle
									checked={draft.search.enabled}
									ariaLabel="Enable global search"
									onchange={(next) => (draft.search.enabled = next)}
								/>
							</div>
							<div class="cf-row">
								<div class="cf-row-copy">
									<strong>Enable shortcut trigger</strong>
									<span>Allow opening search with Mod+K across workspace pages</span>
								</div>
								<DragToggle
									checked={draft.search.shortcutEnabled}
									ariaLabel="Enable search shortcut"
									onchange={(next) => (draft.search.shortcutEnabled = next)}
								/>
							</div>
							<div class="cf-row">
								<div class="cf-row-copy">
									<strong>Placeholder text</strong>
									<span>Shown inside the resting topbar search input</span>
								</div>
								<input class="cf-input is-wide" type="text" bind:value={draft.search.placeholder} />
							</div>
							<div class="cf-row">
								<div class="cf-row-copy">
									<strong>Search endpoint</strong>
									<span>API route queried when typing in GlobalSearch</span>
								</div>
								<input class="cf-input is-wide" type="text" bind:value={draft.search.endpoint} />
							</div>
						</div>
					</section>

					<section class="cf-tray">
						<div class="cf-tray-head">
							<span class="cf-head-ico">
								<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="3" y="4" width="18" height="16" rx="2"/><line x1="3" y1="10" x2="21" y2="10"/></svg>
								<h2>Search result groups</h2>
							</span>
						</div>
						<div class="cf-tray-body">
							{#each draft.search.groups as grp, idx (grp.id)}
								<div class="cf-list-row">
									<span class="cf-id-tag">{grp.id}</span>
									<input
										class="cf-input is-inline"
										type="text"
										bind:value={grp.label}
										aria-label="Label for search group {grp.id}"
									/>
									<div class="cf-row-controls">
										<button type="button" class="cf-step-btn" disabled={idx === 0} onclick={() => (draft.search.groups = moveItem(draft.search.groups, idx, -1))}>↑</button>
										<button type="button" class="cf-step-btn" disabled={idx === draft.search.groups.length - 1} onclick={() => (draft.search.groups = moveItem(draft.search.groups, idx, 1))}>↓</button>
										<DragToggle checked={grp.visible !== false} ariaLabel="Toggle search group {grp.id}" onchange={(next) => (grp.visible = next)} />
									</div>
								</div>
							{/each}
						</div>
					</section>

					<section class="cf-tray">
						<div class="cf-tray-head">
							<span class="cf-head-ico">
								<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M14.5 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V7.5L14.5 2z"/><polyline points="14 2 14 8 20 8"/></svg>
								<h2>Searchable pages &amp; quick actions</h2>
							</span>
						</div>
						<div class="cf-tray-body">
							{#each draft.search.pages as pg (pg.id)}
								<div class="cf-list-row">
									<span class="cf-id-tag">{pg.href}</span>
									<input
										class="cf-input is-inline"
										type="text"
										bind:value={pg.label}
										aria-label="Label for {pg.id}"
									/>
									{#if pg.isCustom}
										<button
											type="button"
											class="cf-del-btn"
											onclick={() => (draft.search.pages = draft.search.pages.filter((p) => p.id !== pg.id))}
										>Remove</button>
									{/if}
									<DragToggle
										checked={pg.visible !== false}
										ariaLabel="Show {pg.label} in search"
										onchange={(next) => (pg.visible = next)}
									/>
								</div>
							{/each}
							<div class="cf-add-row is-wrap">
								<input class="cf-input" type="text" placeholder="Label" bind:value={newPageLabel} />
								<input class="cf-input" type="text" placeholder="/custom-path" bind:value={newPageHref} />
								<input class="cf-input is-grow" type="text" placeholder="Short description" bind:value={newPageDesc} />
								<button type="button" class="cf-btn-primary" onclick={addSearchPage}>Add page</button>
							</div>
						</div>
					</section>

				{:else if activeSection === 'checklist'}
					<section class="cf-tray">
						<div class="cf-tray-head">
							<span class="cf-head-ico">
								<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M9 11l3 3L22 4"/><path d="M21 12v7a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h11"/></svg>
								<h2>Reviewer's checklist</h2>
							</span>
							<DragSegment
								options={RUBRIC_FILTER_OPTIONS}
								bind:value={rubricFilter}
								ariaLabel="Filter checklist kind"
							/>
						</div>
						<div class="cf-tray-body">
							{#if filteredRubric.length === 0}
								<div class="cf-empty-row">No criteria for this filter</div>
							{:else}
								{#each filteredRubric as item (item.id)}
									<div class="cf-list-row">
										<span class="cf-id-tag">{item.key}</span>
										<div class="cf-row-copy is-grow">
											<strong>{item.label}</strong>
										</div>
										<span class="cf-mini-pill">{item.kind}</span>
										<button
											type="button"
											class="cf-del-btn"
											disabled={rubricBusy}
											onclick={() => removeRubricCriterion(item.id)}
										>Remove</button>
									</div>
								{/each}
							{/if}
							<div class="cf-add-row is-wrap">
								<input class="cf-input" type="text" placeholder="key (e.g. bom_links)" bind:value={newRubricKey} />
								<input class="cf-input is-grow" type="text" placeholder="Criterion label" bind:value={newRubricLabel} />
								<select class="cf-select" bind:value={newRubricKind} aria-label="Criterion kind">
									<option value="both">Both</option>
									<option value="hardware">Hardware</option>
									<option value="software">Software</option>
								</select>
								<button
									type="button"
									class="cf-btn-primary"
									disabled={rubricBusy}
									onclick={addRubricCriterion}
								>Add criterion</button>
							</div>
						</div>
					</section>

				{:else if activeSection === 'json'}
					<section class="cf-tray">
						<div class="cf-tray-head">
							<span class="cf-head-ico">
								<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><polyline points="16 18 22 12 16 6"/><polyline points="8 6 2 12 8 18"/></svg>
								<h2>YswsConfigOverride JSON</h2>
							</span>
							<div class="cf-row-controls">
								<button type="button" class="cf-btn" onclick={copyJson}>Copy</button>
								<button type="button" class="cf-btn" onclick={exportJson}>Export</button>
								<button type="button" class="cf-btn" onclick={() => fileInputEl?.click()}>Import</button>
								<input
									bind:this={fileInputEl}
									type="file"
									accept="application/json"
									class="cf-hidden-file"
									onchange={handleImport}
								/>
							</div>
						</div>
						<div class="cf-tray-body">
							<pre class="cf-json-pre"><code>{overrideJson}</code></pre>
						</div>
					</section>

					<section class="cf-tray">
						<div class="cf-tray-head">
							<span class="cf-head-ico">
								<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M3 6h18"/><path d="M19 6v14a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V6"/><path d="M8 6V4a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2"/></svg>
								<h2>Reset program configuration</h2>
							</span>
						</div>
						<div class="cf-tray-body">
							<div class="cf-row">
								<div class="cf-row-copy">
									<strong>Restore DEFAULT_YSWS_CONFIG</strong>
									<span>Clears saved overrides from .urtk-ysws-config.json (does not delete checklist items)</span>
								</div>
								<button
									type="button"
									class="cf-btn-danger"
									disabled={saving}
									onclick={resetToDefaults}
								>Reset defaults</button>
							</div>
						</div>
					</section>
				{/if}

				{#if isElevated && isDirty}
					<div class="cf-savebar" role="status">
						<span>You have unsaved program config changes</span>
						<div class="cf-save-actions">
							<button type="button" class="cf-btn" disabled={saving} onclick={discardChanges}>Discard</button>
							<button type="button" class="cf-btn-primary" disabled={saving} onclick={saveConfig}>
								{saving ? 'Saving…' : 'Save changes'}
							</button>
						</div>
					</div>
				{/if}
			</div>
		</main>
	</div>
</div>
{#if !isModulesRoute}
	{@render children()}
{/if}

<style>
	.cf-shell {
		height: 100vh;
		display: flex;
		flex-direction: column;
		background: var(--color-tray);
		color: var(--color-fg);
		overflow: hidden;
		font-family: var(--font-sans);
	}
	.cf-topbar {
		height: 48px;
		padding: 0 16px;
		display: flex;
		align-items: center;
		justify-content: space-between;
		gap: 12px;
		flex-shrink: 0;
	}
	.cf-top-left,
	.cf-top-nav {
		display: flex;
		align-items: center;
		gap: 6px;
	}
	.cf-crumb-sep {
		color: var(--color-fg-faint);
		font-size: 13px;
		margin: 0 1px;
	}
	.cf-crumb {
		font-size: 13px;
		font-weight: 600;
		color: var(--color-fg-muted);
	}
	.cf-conn {
		font-size: 10.5px;
		font-weight: 700;
		padding: 2px 7px;
		border-radius: 999px;
		margin-left: 4px;
	}
	.cf-conn.is-mock {
		background: rgba(99, 102, 241, 0.14);
		color: #4f46e5;
	}
	:global([data-theme='dark']) .cf-conn.is-mock {
		color: #a5b4fc;
	}
	.cf-conn.is-live {
		background: var(--color-ok-soft);
		color: var(--color-ok-text);
	}
	.cf-conn.is-off {
		background: var(--color-surface-2);
		color: var(--color-fg-muted);
	}
	.cf-conn.is-err {
		background: var(--color-danger-soft);
		color: var(--color-danger-text);
	}
	.cf-nav-link {
		font-size: 12.5px;
		font-weight: 600;
		color: var(--color-fg-muted);
		text-decoration: none;
		padding: 5px 9px;
		border-radius: 8px;
		transition: color 140ms ease, background-color 140ms ease;
	}
	.cf-nav-link:hover {
		color: var(--color-fg);
		background: var(--color-surface-hover);
	}
	.cf-icon-btn {
		width: 28px;
		height: 28px;
		border-radius: 999px;
		border: 1px solid var(--color-frame-border);
		background: var(--color-surface);
		color: var(--color-fg-muted);
		display: grid;
		place-items: center;
		cursor: pointer;
	}
	.cf-me {
		margin-left: 2px;
		width: 28px;
		height: 28px;
		border-radius: 999px;
		overflow: hidden;
		background: var(--color-surface-2);
		border: 1px solid var(--color-frame-border);
		display: grid;
		place-items: center;
		font-size: 10px;
		font-weight: 700;
		color: var(--color-fg-muted);
		text-decoration: none;
		flex-shrink: 0;
	}
	.cf-me img {
		width: 100%;
		height: 100%;
		object-fit: cover;
	}

	.cf-frame {
		flex: 1;
		min-height: 0;
		display: grid;
		grid-template-columns: 268px minmax(0, 1fr);
		gap: 10px;
		padding: 0 12px 12px 12px;
	}

	/* Flush borderless non-collapsible sidebar — NO top card */
	.cf-sidebar {
		min-height: 0;
		display: flex;
		flex-direction: column;
		gap: 10px;
		padding: 4px 4px 2px 2px;
		overflow-y: auto;
	}
	.cf-search-wrap {
		position: relative;
		display: flex;
		align-items: center;
	}
	.cf-search-ico {
		position: absolute;
		left: 11px;
		color: var(--color-fg-faint);
		pointer-events: none;
	}
	.cf-search-kbd {
		position: absolute;
		right: 7px;
		display: inline-flex;
		pointer-events: none;
	}
	.cf-search-wrap:focus-within .cf-search-kbd {
		display: none;
	}
	.cf-search-input {
		width: 100%;
		height: 34px;
		padding: 0 28px 0 32px;
		border-radius: 10px;
		border: 1px solid var(--color-border);
		background: var(--color-surface);
		color: var(--color-fg);
		font-family: var(--font-sans);
		font-size: 12.5px;
		outline: none;
	}
	.cf-search-clear {
		position: absolute;
		right: 6px;
		width: 20px;
		height: 20px;
		border: 0;
		border-radius: 999px;
		background: var(--color-surface-2);
		color: var(--color-fg-muted);
		font-size: 13px;
		line-height: 1;
		cursor: pointer;
		display: inline-flex;
		align-items: center;
		justify-content: center;
	}
	.cf-search-clear:hover {
		color: var(--color-fg);
	}
	.cf-search-meta {
		font-size: 11px;
		font-weight: 600;
		color: var(--color-fg-faint);
		padding: 0 10px 4px;
	}
	.cf-hl {
		background: rgba(99, 102, 241, 0.2);
		color: #312e81;
		border-radius: 3px;
		padding: 0 2px;
	}
	:global([data-theme='dark']) .cf-hl {
		background: rgba(129, 140, 248, 0.32);
		color: #e0e7ff;
	}
	.cf-search-input:focus {
		border-color: var(--color-border-strong);
	}
	.cf-nav {
		flex: 1;
		min-height: 0;
		display: flex;
		flex-direction: column;
		gap: 2px;
	}
	.cf-nav-item {
		text-decoration: none;
		box-sizing: border-box;
		position: relative;
		width: 100%;
		display: flex;
		align-items: center;
		gap: 9px;
		padding: 8px 11px;
		border-radius: 9px;
		border: 1px solid transparent;
		background: transparent;
		color: var(--color-fg-2);
		font-family: var(--font-sans);
		font-size: 12.5px;
		font-weight: 600;
		cursor: pointer;
		text-align: left;
		transition: background-color 130ms ease, color 130ms ease;
	}
	.cf-nav-item:hover {
		background: var(--color-surface-hover);
		color: var(--color-fg);
	}
	.cf-nav-item.is-active {
		background: var(--color-surface);
		border-color: var(--color-border);
		color: var(--color-fg);
	}
	.cf-nav-item.is-active::before {
		content: '';
		position: absolute;
		left: 0;
		top: 7px;
		bottom: 7px;
		width: 3px;
		border-radius: 999px;
		background: var(--color-cta);
	}
	.cf-nav-ico {
		display: inline-flex;
		align-items: center;
		justify-content: center;
		width: 18px;
		color: var(--color-fg-muted);
		flex-shrink: 0;
	}
	.cf-nav-item.is-active .cf-nav-ico {
		color: var(--color-fg);
	}
	.cf-sidebar-foot {
		padding-top: 8px;
		border-top: 1px solid var(--color-border);
		flex-shrink: 0;
	}
	.cf-foot-link {
		display: flex;
		align-items: center;
		gap: 8px;
		padding: 9px 11px;
		border-radius: 10px;
		border: 1px solid var(--color-border);
		background: var(--color-surface);
		color: var(--color-fg);
		text-decoration: none;
		font-size: 12.5px;
		font-weight: 600;
	}
	.cf-foot-link:hover {
		border-color: var(--color-border-strong);
	}
	.cf-foot-chev {
		margin-left: auto;
		color: var(--color-fg-faint);
	}

	/* Main content pane */
	.cf-main {
		min-height: 0;
		overflow-y: auto;
		border-radius: var(--r-tray);
		border: 1px solid var(--color-frame-border);
		background: var(--color-bg);
		padding: 28px 34px 48px;
	}
	.cf-content {
		max-width: 820px;
		margin: 0 auto;
		display: flex;
		flex-direction: column;
		gap: 16px;
	}
	.cf-head {
		display: flex;
		align-items: flex-end;
		justify-content: space-between;
		gap: 12px;
		margin-bottom: 2px;
	}
	.cf-eyebrow {
		display: block;
		font-size: 11.5px;
		font-weight: 600;
		color: var(--color-fg-muted);
		margin-bottom: 2px;
	}
	.cf-head h1 {
		margin: 0;
		font-family: var(--font-display);
		font-size: 26px;
		font-weight: 800;
		letter-spacing: -0.025em;
	}
	.cf-head-right {
		display: flex;
		align-items: center;
		gap: 8px;
	}
	.cf-toast {
		font-size: 11.5px;
		font-weight: 700;
		padding: 4px 10px;
		border-radius: 999px;
		background: var(--color-ok-soft);
		color: var(--color-ok-text);
	}
	.cf-toast.is-err {
		background: var(--color-danger-soft);
		color: var(--color-danger-text);
	}

	/* Trays */
	.cf-tray {
		border-radius: 16px;
		border: 1px solid var(--color-border-strong);
		background: var(--color-surface-2);
		padding: 6px;
	}
	.cf-tray-head {
		display: flex;
		align-items: center;
		justify-content: space-between;
		gap: 10px;
		padding: 5px 11px 8px;
	}
	.cf-head-ico {
		display: inline-flex;
		align-items: center;
		gap: 7px;
		color: var(--color-fg-muted);
	}
	.cf-head-ico h2 {
		margin: 0;
		font-family: var(--font-display);
		font-size: 13px;
		font-weight: 700;
		color: var(--color-fg);
	}
	.cf-tray-body {
		border-radius: 12px;
		border: 1px solid var(--color-border);
		background: var(--color-surface);
		overflow: hidden;
	}
	.cf-head-sub {
		margin: 4px 0 0;
		font-size: 12.5px;
		color: var(--color-fg-muted);
	}
	.cf-nav-item.is-dim {
		opacity: 0.46;
	}
	.cf-nav-item.is-dim:hover {
		opacity: 0.85;
	}
	.cf-nav-count {
		margin-left: auto;
		min-width: 18px;
		height: 18px;
		padding: 0 5px;
		border-radius: 999px;
		background: var(--color-surface);
		border: 1px solid var(--color-border);
		color: var(--color-fg-muted);
		font-size: 10.5px;
		font-weight: 700;
		display: inline-flex;
		align-items: center;
		justify-content: center;
	}
	.cf-search-res-row {
		width: 100%;
		display: flex;
		align-items: center;
		justify-content: space-between;
		gap: 14px;
		padding: 12px 14px;
		border: 0;
		border-bottom: 1px solid var(--color-border);
		background: transparent;
		text-align: left;
		cursor: pointer;
		color: var(--color-fg);
		font-family: var(--font-sans);
	}
	.cf-search-res-row:last-child {
		border-bottom: 0;
	}
	.cf-search-res-row:hover {
		background: var(--color-surface-2);
	}
	.cf-empty-search {
		padding: 28px 18px;
		display: flex;
		flex-direction: column;
		align-items: center;
		gap: 6px;
		text-align: center;
		font-size: 12.5px;
		color: var(--color-fg-muted);
	}
	.cf-empty-search strong {
		color: var(--color-fg);
		font-size: 13.5px;
	}
	.cf-pill {
		font-size: 11px;
		font-weight: 700;
		padding: 3px 9px;
		border-radius: 999px;
		background: var(--color-surface);
		border: 1px solid var(--color-border);
		color: var(--color-fg-muted);
	}
	.cf-mini-pill {
		font-size: 10.5px;
		font-weight: 700;
		padding: 2px 7px;
		border-radius: 999px;
		background: var(--color-surface-2);
		border: 1px solid var(--color-border);
		color: var(--color-fg-muted);
		white-space: nowrap;
	}
	.cf-mini-pill.is-ok {
		background: var(--color-ok-soft);
		border-color: transparent;
		color: var(--color-ok-text);
	}
	.cf-mini-pill.is-accent {
		background: var(--color-info-soft);
		border-color: transparent;
		color: var(--color-info-text);
	}
	.cf-mini-pill.is-warn {
		background: var(--color-warn-soft);
		border-color: transparent;
		color: var(--color-warn-text);
	}
	.cf-id-tag.is-missing {
		background: var(--color-warn-soft);
		border-color: transparent;
		color: var(--color-warn-text);
	}

	.cf-mod-grid {
		display: grid;
		grid-template-columns: repeat(2, minmax(0, 1fr));
		gap: 8px;
		padding: 2px;
	}
	.cf-mod-card {
		display: flex;
		flex-direction: column;
		gap: 7px;
		padding: 13px 14px;
		border-radius: 11px;
		border: 1px solid var(--color-border);
		background: var(--color-surface);
	}
	.cf-mod-top {
		display: flex;
		align-items: center;
		justify-content: space-between;
		gap: 6px;
	}
	.cf-mod-card strong {
		font-family: var(--font-display);
		font-size: 14px;
		font-weight: 800;
		color: var(--color-fg);
	}
	.cf-mod-card p {
		margin: 0;
		font-size: 12px;
		line-height: 1.45;
		color: var(--color-fg-muted);
		flex: 1;
	}
	.cf-mod-env {
		display: flex;
		flex-wrap: wrap;
		gap: 5px;
	}
	.cf-mod-actions {
		display: flex;
		align-items: center;
		justify-content: space-between;
		gap: 8px;
		margin-top: 3px;
	}
	.cf-link-btn {
		border: 0;
		background: transparent;
		padding: 0;
		font-family: var(--font-sans);
		font-size: 12px;
		font-weight: 700;
		color: var(--color-fg-2);
		cursor: pointer;
	}
	.cf-link-btn:hover {
		color: var(--color-fg);
	}

	.cf-env-banner {
		background: var(--color-surface-2);
	}
	.cf-mono-inline {
		font-family: var(--font-mono);
		font-size: 11.5px;
		font-weight: 600;
	}
	.cf-mono-input {
		font-family: var(--font-mono);
		font-size: 12px;
	}
	.cf-env-row {
		display: flex;
		align-items: center;
		justify-content: space-between;
		gap: 16px;
		padding: 12px 15px;
		border-bottom: 1px solid var(--color-border);
	}
	.cf-env-row:last-child {
		border-bottom: 0;
	}
	.cf-env-controls {
		display: flex;
		align-items: center;
		gap: 8px;
		flex-shrink: 0;
	}

	.cf-row {
		display: flex;
		align-items: center;
		justify-content: space-between;
		gap: 16px;
		padding: 13px 15px;
		border-bottom: 1px solid var(--color-border);
	}
	.cf-row:last-child {
		border-bottom: 0;
	}
	.cf-row-copy {
		display: flex;
		flex-direction: column;
		gap: 2px;
		min-width: 0;
	}
	.cf-row-copy.is-grow {
		flex: 1;
	}
	.cf-row-copy strong {
		font-size: 13px;
		font-weight: 700;
		color: var(--color-fg);
	}
	.cf-row-copy span {
		font-size: 12px;
		color: var(--color-fg-muted);
	}
	.cf-inline-meta {
		display: flex;
		align-items: center;
		gap: 7px;
		flex-wrap: wrap;
	}

	.cf-list-row {
		display: flex;
		align-items: center;
		gap: 9px;
		padding: 10px 14px;
		border-bottom: 1px solid var(--color-border);
	}
	.cf-list-row:last-child {
		border-bottom: 0;
	}
	.cf-id-tag {
		font-family: var(--font-mono);
		font-size: 11px;
		font-weight: 600;
		color: var(--color-fg-muted);
		background: var(--color-surface-2);
		border: 1px solid var(--color-border);
		padding: 2px 7px;
		border-radius: 6px;
		white-space: nowrap;
	}
	.cf-row-controls {
		display: flex;
		align-items: center;
		gap: 6px;
		margin-left: auto;
	}
	.cf-empty-row {
		padding: 18px 14px;
		font-size: 12.5px;
		color: var(--color-fg-muted);
		text-align: center;
		border-bottom: 1px solid var(--color-border);
	}

	.cf-input,
	.cf-select {
		height: 32px;
		padding: 0 10px;
		border-radius: 8px;
		border: 1px solid var(--color-border-strong);
		background: var(--color-surface);
		color: var(--color-fg);
		font-family: var(--font-sans);
		font-size: 12.5px;
		outline: none;
	}
	.cf-input:focus,
	.cf-select:focus {
		border-color: var(--color-cta);
	}
	.cf-input.is-inline {
		flex: 1;
		min-width: 110px;
	}
	.cf-input.is-wide {
		width: 260px;
		max-width: 100%;
	}
	.cf-input.is-grow {
		flex: 1;
		min-width: 140px;
	}

	.cf-add-row {
		display: flex;
		align-items: center;
		gap: 8px;
		padding: 11px 14px;
		background: var(--color-surface-2);
		border-top: 1px solid var(--color-border);
	}
	.cf-add-row.is-wrap {
		flex-wrap: wrap;
	}
	.cf-check {
		display: inline-flex;
		align-items: center;
		gap: 5px;
		font-size: 12px;
		color: var(--color-fg-muted);
		white-space: nowrap;
	}
	.cf-env-clear-btn {
		height: 32px;
		padding: 0 11px;
		border-radius: 8px;
		border: 1px solid var(--color-border);
		background: var(--color-surface);
		color: var(--color-fg-muted);
		font-size: 12px;
		font-weight: 500;
		cursor: pointer;
		white-space: nowrap;
		flex-shrink: 0;
		transition: background 120ms ease, color 120ms ease, border-color 120ms ease;
	}
	.cf-env-clear-btn:hover {
		color: var(--color-fg);
		border-color: var(--color-border-strong, var(--color-fg-muted));
	}
	.cf-env-clear-btn.is-active {
		border-color: var(--color-danger-text, #dc2626);
		background: var(--color-danger-soft);
		color: var(--color-danger-text, #dc2626);
	}

	.cf-tracker-row {
		padding: 13px 15px;
		border-bottom: 1px solid var(--color-border);
		display: flex;
		flex-direction: column;
		gap: 10px;
	}
	.cf-tracker-row:last-child {
		border-bottom: 0;
	}
	.cf-tracker-top {
		display: flex;
		align-items: center;
		gap: 11px;
	}
	.cf-swatch {
		width: 14px;
		height: 14px;
		border-radius: 50%;
		flex-shrink: 0;
		box-shadow: inset 0 0 0 1px rgba(0, 0, 0, 0.14);
	}
	.cf-tracker-top .cf-row-copy {
		flex: 1;
	}
	.cf-tracker-fields {
		display: grid;
		grid-template-columns: 1fr 1fr 1.4fr;
		gap: 8px;
		padding-left: 25px;
	}
	.cf-field {
		display: flex;
		flex-direction: column;
		gap: 3px;
	}
	.cf-field span {
		font-size: 11px;
		font-weight: 600;
		color: var(--color-fg-muted);
	}
	.cf-color-wrap {
		display: flex;
		align-items: center;
		gap: 6px;
	}
	.cf-color-pick {
		width: 32px;
		height: 32px;
		padding: 2px;
		border-radius: 8px;
		border: 1px solid var(--color-border-strong);
		background: var(--color-surface);
		cursor: pointer;
		flex-shrink: 0;
	}
	.cf-color-wrap .cf-input {
		flex: 1;
		min-width: 0;
		font-family: var(--font-mono);
	}

	.cf-btn,
	.cf-btn-primary,
	.cf-btn-danger,
	.cf-step-btn,
	.cf-del-btn {
		height: 30px;
		padding: 0 12px;
		border-radius: 999px;
		font-family: var(--font-sans);
		font-size: 12px;
		font-weight: 600;
		cursor: pointer;
		white-space: nowrap;
		text-decoration: none;
		display: inline-flex;
		align-items: center;
		justify-content: center;
	}
	.cf-btn {
		border: 1px solid var(--color-border-strong);
		background: var(--color-surface);
		color: var(--color-fg);
	}
	.cf-btn:hover {
		background: var(--color-surface-hover);
	}
	.cf-btn-primary {
		border: 1px solid var(--color-cta);
		background: var(--color-cta);
		color: var(--color-on-cta);
	}
	.cf-btn-danger {
		border: 1px solid transparent;
		background: var(--color-danger-soft);
		color: var(--color-danger-text);
	}
	.cf-step-btn {
		width: 26px;
		height: 26px;
		padding: 0;
		border: 1px solid var(--color-border);
		background: var(--color-surface-2);
		color: var(--color-fg-2);
	}
	.cf-step-btn:disabled {
		opacity: 0.35;
		cursor: not-allowed;
	}
	.cf-del-btn {
		height: 26px;
		padding: 0 9px;
		border: 1px solid transparent;
		background: var(--color-danger-soft);
		color: var(--color-danger-text);
		font-size: 11px;
	}
	.cf-brand-upload {
		display: flex;
		align-items: center;
		gap: 8px;
		flex-shrink: 0;
	}
	.cf-icon-prev {
		width: 32px;
		height: 32px;
		border-radius: 8px;
		background: var(--color-cta);
		color: var(--color-on-cta);
		display: grid;
		place-items: center;
		overflow: hidden;
		flex-shrink: 0;
	}
	.cf-icon-prev.has-img {
		background: var(--color-surface-2);
		border: 1px solid var(--color-border-strong);
	}
	.cf-icon-prev img {
		width: 100%;
		height: 100%;
		object-fit: cover;
		display: block;
	}
	.cf-wordmark-prev {
		height: 32px;
		padding: 4px 8px;
		border-radius: 8px;
		border: 1px solid var(--color-border-strong);
		background: var(--color-surface-2);
		display: inline-flex;
		align-items: center;
	}
	.cf-wordmark-prev img {
		height: 20px;
		width: auto;
		max-width: 120px;
		object-fit: contain;
	}
	.cf-brand-preview-row {
		background: var(--color-surface-2);
	}
	.cf-brand-prev-box {
		padding: 6px 12px;
		border-radius: 10px;
		border: 1px solid var(--color-border-strong);
		background: var(--color-tray);
		display: inline-flex;
		align-items: center;
		pointer-events: none;
	}
	.cf-hidden-file {
		display: none;
	}

	.cf-json-pre {
		margin: 0;
		padding: 14px;
		max-height: 380px;
		overflow: auto;
		background: var(--color-code-bg);
		font-family: var(--font-mono);
		font-size: 11.5px;
		line-height: 1.55;
		color: var(--color-fg);
	}

	.cf-locked-body {
		padding: 20px 16px;
		display: flex;
		flex-direction: column;
		gap: 8px;
	}
	.cf-locked-body p {
		margin: 0;
		font-size: 13.5px;
		color: var(--color-fg);
	}
	.cf-locked-body p.cf-muted {
		font-size: 12.5px;
		color: var(--color-fg-muted);
	}
	.cf-locked-actions {
		display: flex;
		gap: 8px;
		margin-top: 6px;
	}

	.cf-savebar {
		position: sticky;
		bottom: 0;
		display: flex;
		align-items: center;
		justify-content: space-between;
		gap: 12px;
		padding: 11px 15px;
		border-radius: 13px;
		border: 1px solid var(--color-border-strong);
		background: var(--color-surface);
		box-shadow: var(--shadow-pop);
		font-size: 12.5px;
		font-weight: 600;
	}
	.cf-save-actions {
		display: flex;
		align-items: center;
		gap: 8px;
	}
	.cf-bul-select {
		min-width: 170px;
	}
	.cf-bul-row {
		display: flex;
		align-items: center;
		flex-wrap: wrap;
		gap: 8px;
		padding: 10px 14px;
		border-bottom: 1px solid var(--color-border);
	}
	.cf-bul-row:last-child {
		border-bottom: none;
	}
	.cf-bul-preview {
		display: inline-flex;
		align-items: center;
		gap: 5px;
		min-width: 106px;
		padding: 3px 9px;
		border-radius: 999px;
		font-size: 11px;
		font-weight: 600;
		background: var(--color-tray);
		border: 1px solid var(--color-border);
		color: var(--color-fg-muted);
		justify-content: center;
	}
	.cf-bul-preview.tone-slate {
		background: color-mix(in srgb, #64748b 11%, transparent);
		border-color: color-mix(in srgb, #64748b 25%, transparent);
		color: #475569;
	}
	.cf-bul-preview.tone-blue {
		background: color-mix(in srgb, #2563eb 11%, transparent);
		border-color: color-mix(in srgb, #2563eb 25%, transparent);
		color: #1d4ed8;
	}
	.cf-bul-preview.tone-green {
		background: color-mix(in srgb, #16a34a 11%, transparent);
		border-color: color-mix(in srgb, #16a34a 25%, transparent);
		color: #15803d;
	}
	.cf-bul-preview.tone-amber {
		background: color-mix(in srgb, #d97706 11%, transparent);
		border-color: color-mix(in srgb, #d97706 25%, transparent);
		color: #b45309;
	}
	.cf-bul-preview.tone-rose {
		background: color-mix(in srgb, #e11d48 11%, transparent);
		border-color: color-mix(in srgb, #e11d48 25%, transparent);
		color: #be123c;
	}
	.cf-bul-preview.tone-violet {
		background: color-mix(in srgb, #7c3aed 11%, transparent);
		border-color: color-mix(in srgb, #7c3aed 25%, transparent);
		color: #6d28d9;
	}
	:global([data-theme='dark']) .cf-bul-preview.tone-slate { color: #cbd5e1; }
	:global([data-theme='dark']) .cf-bul-preview.tone-blue { color: #93c5fd; }
	:global([data-theme='dark']) .cf-bul-preview.tone-green { color: #86efac; }
	:global([data-theme='dark']) .cf-bul-preview.tone-amber { color: #fcd34d; }
	:global([data-theme='dark']) .cf-bul-preview.tone-rose { color: #fda4af; }
	:global([data-theme='dark']) .cf-bul-preview.tone-violet { color: #c4b5fd; }
	.cf-bul-name {
		flex: 1;
		min-width: 120px;
	}
	.cf-bul-mini {
		width: 122px;
	}
	.cf-bul-del:disabled {
		opacity: 0.45;
		cursor: not-allowed;
	}

	@media (max-width: 900px) {
		.cf-frame {
			grid-template-columns: 1fr;
			overflow-y: auto;
		}
		.cf-mod-grid {
			grid-template-columns: 1fr;
		}
		.cf-env-row {
			flex-direction: column;
			align-items: stretch;
		}
		.cf-tracker-fields {
			grid-template-columns: 1fr;
			padding-left: 0;
		}
		.cf-main {
			padding: 20px;
		}
	}
</style>
