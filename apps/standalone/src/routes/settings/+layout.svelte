<script lang="ts">
	import { onDestroy, onMount, tick } from 'svelte';
	import { browser } from '$app/environment';
	import { goto } from '$app/navigation';
	import { page } from '$app/state';
	import DragSegment from '$lib/components/DragSegment.svelte';
	import DragToggle from '$lib/components/DragToggle.svelte';
	import BrandMark from '$lib/components/BrandMark.svelte';
	import GlobalSearch from '$lib/components/GlobalSearch.svelte';
	import PageSearchKbd from '$lib/components/PageSearchKbd.svelte';
	import { highlightParts } from '$lib/highlight';
	import {
		applyThemePreference,
		DEFAULT_PREFERENCES,
		DEFAULT_SHORTCUT_MAP,
		DEFAULT_SHORTCUTS,
		findShortcutConflicts,
		formatShortcutDisplay,
		loadPreferences,
		normalizeKeyboardEvent,
		resetAllTours,
		resetPreferences,
		savePreferences,
		type CompletedDayOrder,
		type DonutStylePref,
		type OverviewRangePref,
		type PinEnterBehavior,
		type QueueDefaultSort,
		type RowDensity,
		type ThemePreference,
		type UserPreferences
	} from '$lib/preferences';

	type SectionId =
		| 'account'
		| 'appearance'
		| 'workspace'
		| 'queue'
		| 'shortcuts'
		| 'data';

	let { data, children } = $props();

	let prefs = $state<UserPreferences>({
		...DEFAULT_PREFERENCES,
		shortcuts: { ...DEFAULT_SHORTCUT_MAP }
	});
	let activeSection = $derived<SectionId>((page.params.section as SectionId | undefined) ?? 'appearance');
	let filterQuery = $state('');
	let searchExpanded = $state(false);
	let recordingShortcutId = $state<string | null>(null);
	let toast = $state<string | null>(null);
	let toastTimer: ReturnType<typeof setTimeout> | null = null;
	let previewElevated = $state(true);
	let fileInputEl = $state<HTMLInputElement | null>(null);

	let isElevated = $derived(data.usingMock ? previewElevated : data.user.isElevated);
	let effectiveTheme = $state<'light' | 'dark'>('light');
	let shortcutConflicts = $derived(findShortcutConflicts(prefs.shortcuts));
	let conflictCount = $derived(Object.keys(shortcutConflicts).length);

	const NAV_SECTIONS: Array<{
		id: SectionId;
		label: string;
		keywords: string[];
	}> = [
		{ id: 'account', label: 'Account', keywords: ['profile', 'slack', 'role', 'session', 'id', 'sign out'] },
		{ id: 'appearance', label: 'Appearance', keywords: ['theme', 'dark', 'light', 'auto', 'system', 'motion', 'density', 'donut', 'ring', '3d', 'flat'] },
		{ id: 'workspace', label: 'Review workspace', keywords: ['tab', 'sidebar', 'pinboard', 'enter', 'time', 'lock', 'second pass', 'skip queue', 'poc', 'organizer', 'elevated'] },
		{ id: 'queue', label: 'Queue & overview', keywords: ['page size', 'sort', 'completed', 'range', 'chart', '7d', '14d', '30d'] },
		{ id: 'shortcuts', label: 'Keyboard shortcuts', keywords: ['keys', 'keybind', 'hotkey', 'rebind', 'reset', 'cmd', 'ctrl'] },
		{ id: 'data', label: 'Data & help', keywords: ['export', 'import', 'json', 'reset', 'onboarding', 'docs', 'privacy'] }
	];

	const THEME_OPTIONS = [
		{ id: 'light', label: 'Light' },
		{ id: 'dark', label: 'Dark' },
		{ id: 'auto', label: 'Auto' }
	];

	const DENSITY_OPTIONS = [
		{ id: 'comfortable', label: 'Comfortable' },
		{ id: 'compact', label: 'Compact' }
	];

	const DONUT_OPTIONS = [
		{ id: 'Flat', label: 'Flat' },
		{ id: '3D', label: '3D' }
	];

	const PIN_ENTER_OPTIONS = [
		{ id: 'save', label: 'Enter saves' },
		{ id: 'newline', label: 'Enter newline' }
	];

	const RANGE_OPTIONS = [
		{ id: '7', label: '7d' },
		{ id: '14', label: '14d' },
		{ id: '30', label: '30d' }
	];

	const PREVIEW_ROLE_OPTIONS = [
		{ id: 'first', label: '1st pass' },
		{ id: 'elevated', label: '2nd pass / POC' }
	];
	let previewRoleKey = $state('elevated');
	$effect(() => {
		previewElevated = previewRoleKey === 'elevated';
	});

	function showToast(msg: string) {
		toast = msg;
		if (toastTimer) clearTimeout(toastTimer);
		toastTimer = setTimeout(() => {
			if (toast === msg) toast = null;
		}, 1900);
	}

	function updatePrefs(patch: Partial<UserPreferences>, message = 'Saved') {
		prefs = { ...prefs, ...patch };
		savePreferences(prefs);
		if (patch.theme !== undefined) {
			effectiveTheme = applyThemePreference(patch.theme);
		}
		showToast(message);
	}

	function toggleQuickTheme() {
		const next: ThemePreference = effectiveTheme === 'light' ? 'dark' : 'light';
		updatePrefs({ theme: next }, next === 'dark' ? 'Dark mode enabled' : 'Light mode enabled');
	}

	function initials(name: string): string {
		const parts = name.trim().split(/\s+/).filter(Boolean);
		if (parts.length === 0) return '?';
		if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
		return `${parts[0][0]}${parts[parts.length - 1][0]}`.toUpperCase();
	}

	function startRecording(id: string) {
		recordingShortcutId = recordingShortcutId === id ? null : id;
	}

	function resetSingleShortcut(id: string) {
		const next = { ...prefs.shortcuts, [id]: DEFAULT_SHORTCUT_MAP[id] };
		updatePrefs({ shortcuts: next }, 'Shortcut reset');
	}

	function resetAllShortcuts() {
		recordingShortcutId = null;
		updatePrefs({ shortcuts: { ...DEFAULT_SHORTCUT_MAP } }, 'All shortcuts reset to defaults');
	}

	function handleRecordKeydown(e: KeyboardEvent) {
		if (!recordingShortcutId) return;
		e.preventDefault();
		e.stopPropagation();
		if (e.key === 'Escape') {
			recordingShortcutId = null;
			return;
		}
		const combo = normalizeKeyboardEvent(e);
		if (!combo) return;
		const id = recordingShortcutId;
		recordingShortcutId = null;
		updatePrefs(
			{ shortcuts: { ...prefs.shortcuts, [id]: combo } },
			`Bound to ${formatShortcutDisplay(combo)}`
		);
	}

	function exportSettings() {
		if (!browser) return;
		const blob = new Blob([JSON.stringify(prefs, null, 2)], { type: 'application/json' });
		const url = URL.createObjectURL(blob);
		const a = document.createElement('a');
		a.href = url;
		a.download = 'urtk-settings.json';
		a.click();
		setTimeout(() => URL.revokeObjectURL(url), 1000);
		showToast('Exported urtk-settings.json');
	}

	function triggerImport() {
		fileInputEl?.click();
	}

	async function handleImportFile(e: Event) {
		const input = e.currentTarget as HTMLInputElement;
		const file = input.files?.[0];
		if (!file) return;
		try {
			const text = await file.text();
			const parsed = JSON.parse(text) as Partial<UserPreferences>;
			const next: UserPreferences = {
				...DEFAULT_PREFERENCES,
				...parsed,
				shortcuts: { ...DEFAULT_SHORTCUT_MAP, ...(parsed.shortcuts ?? {}) }
			};
			prefs = next;
			savePreferences(next);
			effectiveTheme = applyThemePreference(next.theme);
			showToast('Imported settings');
		} catch {
			showToast('Invalid JSON file');
		} finally {
			input.value = '';
		}
	}

	function handleResetAll() {
		prefs = resetPreferences();
		effectiveTheme = applyThemePreference(prefs.theme);
		showToast('All personal settings reset');
	}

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

	// Highlight row across route navigation from search
	let highlightedRowId = $state<string | null>(null);
	let hlTimer: ReturnType<typeof setTimeout> | null = null;

	interface SettingSearchItem {
		id: string;
		section: SectionId;
		sectionLabel: string;
		label: string;
		description: string;
		keywords: string[];
		elevatedOnly?: boolean;
	}

	const STATIC_SETTINGS_INDEX: SettingSearchItem[] = [
		{ id: 'account-profile', section: 'account', sectionLabel: 'Account', label: 'Profile & Slack username', description: 'Your name, avatar, Slack handle, and session source', keywords: ['profile', 'pfp', 'avatar', 'slack', 'name', 'username', 'hca'] },
		{ id: 'account-id', section: 'account', sectionLabel: 'Account', label: 'Reviewer ID', description: 'Read-only identity synced from your login session', keywords: ['id', 'user', 'session'] },
		{ id: 'account-access', section: 'account', sectionLabel: 'Account', label: 'Access level', description: 'Standard first-pass or elevated second-pass/POC permissions', keywords: ['role', 'access', 'elevated', 'poc', 'organizer', 'second pass'] },
		{ id: 'theme-mode', section: 'appearance', sectionLabel: 'Appearance', label: 'Theme mode', description: 'Choose Light, Dark, or Auto (follows system)', keywords: ['theme', 'dark', 'light', 'auto', 'system', 'color'] },
		{ id: 'reduce-motion', section: 'appearance', sectionLabel: 'Appearance', label: 'Reduce motion', description: 'Disable odometer number rolls and spring morphs', keywords: ['motion', 'animation', 'reduce', 'accessibility', 'spring'] },
		{ id: 'row-density', section: 'appearance', sectionLabel: 'Appearance', label: 'Row density', description: 'Adjust row height on Queue and Completed Reviews', keywords: ['density', 'compact', 'comfortable', 'spacing', 'height'] },
		{ id: 'donut-style', section: 'appearance', sectionLabel: 'Appearance', label: 'Default overview chart style', description: 'Initial Flat or 3D view for Bencho donuts on Overview', keywords: ['chart', 'donut', 'ring', '3d', 'flat', 'bencho', 'overview'] },
		{ id: 'default-review-tab', section: 'workspace', sectionLabel: 'Review workspace', label: 'Default review tab', description: 'Main tab opened first when entering a ship review', keywords: ['tab', 'overview', 'diff', 'code', 'time', 'history'] },
		{ id: 'default-sidebar-tab', section: 'workspace', sectionLabel: 'Review workspace', label: 'Default sidebar tab', description: 'Right-edge panel opened automatically on load', keywords: ['sidebar', 'decision', 'pinboard', 'checks', 'checklist', 'reviews'] },
		{ id: 'pinboard-enter', section: 'workspace', sectionLabel: 'Review workspace', label: 'Pinboard Enter key', description: 'Choose whether Enter saves a pin or inserts a new line', keywords: ['pinboard', 'enter', 'newline', 'save', 'note'] },
		{ id: 'compact-time-bar', section: 'workspace', sectionLabel: 'Review workspace', label: 'Compact Time Allocation bar', description: 'Expand source breakdown on hover inside Decision sidebar', keywords: ['time', 'allocation', 'bar', 'compact', 'tracker', 'hours'] },
		{ id: 'lock-timeout', section: 'workspace', sectionLabel: 'Review workspace', label: 'Idle lock timeout', description: 'Server releases inactive review locks after 30 minutes', keywords: ['lock', 'heartbeat', 'timeout', '30', 'idle', 'claim'] },
		{ id: 'skip-second-pass', section: 'workspace', sectionLabel: 'Review workspace', label: 'Skip second-pass queue', description: 'Finalize first-pass reviews directly without queueing for second pass', keywords: ['skip', 'second pass', 'queue', 'poc', 'elevated', 'finalize'], elevatedOnly: true },
		{ id: 'elevated-badges', section: 'workspace', sectionLabel: 'Review workspace', label: 'Show elevated queue badges', description: 'Display lock owner, override, and priority indicators on queue cards', keywords: ['badge', 'lock', 'override', 'priority', 'queue', 'elevated'], elevatedOnly: true },
		{ id: 'queue-page-size', section: 'queue', sectionLabel: 'Queue & overview', label: 'Queue page size', description: 'Number of submissions shown per page (15, 25, or 50)', keywords: ['page', 'size', 'limit', 'pagination', '15', '25', '50'] },
		{ id: 'queue-default-sort', section: 'queue', sectionLabel: 'Queue & overview', label: 'Default queue sort', description: 'Smart priority order, oldest first, resubmissions, or newest', keywords: ['sort', 'queue', 'smart', 'oldest', 'newest', 'returns'] },
		{ id: 'completed-day-order', section: 'queue', sectionLabel: 'Queue & overview', label: 'Completed reviews day order', description: 'Latest finished or earliest finished inside each date card', keywords: ['completed', 'order', 'day', 'date', 'finished'] },
		{ id: 'overview-range', section: 'queue', sectionLabel: 'Queue & overview', label: 'Overview activity default range', description: 'Default 7d, 14d, or 30d span on the Review activity chart', keywords: ['overview', 'range', 'activity', 'chart', '7d', '14d', '30d'] },
		{ id: 'data-export', section: 'data', sectionLabel: 'Data & help', label: 'Export personal settings', description: 'Download your personal preferences and keybinds as JSON', keywords: ['export', 'download', 'json', 'backup'] },
		{ id: 'data-import', section: 'data', sectionLabel: 'Data & help', label: 'Import personal settings', description: 'Restore preferences from a previously exported JSON file', keywords: ['import', 'upload', 'json', 'restore'] },
		{ id: 'data-reset', section: 'data', sectionLabel: 'Data & help', label: 'Reset all personal settings', description: 'Restore theme, layout defaults, and keyboard shortcuts', keywords: ['reset', 'default', 'clear'] },
		{ id: 'help-docs', section: 'data', sectionLabel: 'Data & help', label: 'Documentation', description: 'Architecture, queue rules, modularity, APIs, and time tracker guides', keywords: ['docs', 'documentation', 'guide', 'help', 'onboarding'] },
		{ id: 'help-rubric', section: 'data', sectionLabel: 'Data & help', label: "Reviewer's checklist", description: 'Open hardware & software checklist items', keywords: ['checklist', 'rubric', 'criteria', 'help'] }
	];

	let allSearchableSettings = $derived<SettingSearchItem[]>([
		...STATIC_SETTINGS_INDEX.filter((s) => !s.elevatedOnly || isElevated),
		...DEFAULT_SHORTCUTS.filter((sc) => !sc.elevatedOnly || isElevated).map((sc) => ({
			id: `shortcut-${sc.id}`,
			section: 'shortcuts' as SectionId,
			sectionLabel: 'Keyboard shortcuts',
			label: sc.label,
			description: `${sc.group} · ${formatShortcutDisplay(prefs.shortcuts[sc.id] ?? sc.keys)}`,
			keywords: ['shortcut', 'key', 'hotkey', sc.group.toLowerCase(), sc.keys.toLowerCase(), (prefs.shortcuts[sc.id] ?? '').toLowerCase()]
		}))
	]);

	let matchingSettings = $derived.by(() => {
		if (!trimmedQuery) return [];
		return allSearchableSettings.filter(
			(item) =>
				item.label.toLowerCase().includes(trimmedQuery) ||
				item.description.toLowerCase().includes(trimmedQuery) ||
				item.sectionLabel.toLowerCase().includes(trimmedQuery) ||
				item.keywords.some((k) => k.includes(trimmedQuery))
		);
	});

	let groupedMatchingSettings = $derived.by(() => {
		const order = new Map<SectionId, number>(NAV_SECTIONS.map((s, i) => [s.id, i]));
		const groups = new Map<SectionId, { section: SectionId; sectionLabel: string; items: SettingSearchItem[] }>();
		for (const item of matchingSettings) {
			const existing = groups.get(item.section);
			if (existing) existing.items.push(item);
			else groups.set(item.section, { section: item.section, sectionLabel: item.sectionLabel, items: [item] });
		}
		return [...groups.values()].sort((a, b) => (order.get(a.section) ?? 99) - (order.get(b.section) ?? 99));
	});

	async function jumpToSetting(section: SectionId, settingId: string) {
		filterQuery = '';
		highlightedRowId = settingId;
		if (hlTimer) clearTimeout(hlTimer);
		await goto(`/settings/${section}`);
		await tick();
		const target = document.querySelector<HTMLElement>(`[data-setting-id="${settingId}"]`);
		target?.scrollIntoView({ behavior: 'smooth', block: 'center' });
		hlTimer = setTimeout(() => {
			if (highlightedRowId === settingId) highlightedRowId = null;
		}, 1900);
	}

	let shortcutGroups = $derived.by(() => {
		const order: Array<'Global' | 'Navigation' | 'Review Tabs' | 'Sidebar Tabs' | 'Decisions'> = [
			'Global',
			'Navigation',
			'Review Tabs',
			'Sidebar Tabs',
			'Decisions'
		];
		return order
			.map((group) => ({
				group,
				items: DEFAULT_SHORTCUTS.filter((s) => {
					if (s.elevatedOnly && !isElevated) return false;
					if (s.group !== group) return false;
					if (!trimmedQuery || activeSection !== 'shortcuts') return true;
					return (
						s.label.toLowerCase().includes(trimmedQuery) ||
						s.group.toLowerCase().includes(trimmedQuery) ||
						(s.description ?? '').toLowerCase().includes(trimmedQuery) ||
						(prefs.shortcuts[s.id] ?? s.keys).toLowerCase().includes(trimmedQuery)
					);
				})
			}))
			.filter((g) => g.items.length > 0);
	});

	let currentSectionMeta = $derived(
		NAV_SECTIONS.find((s) => s.id === activeSection) ?? NAV_SECTIONS[0]
	);

	let roleDisplay = $derived.by(() => {
		if (data.usingMock) return isElevated ? 'Second pass / POC' : 'First-pass reviewer';
		if (data.user.roles.length === 0) return 'First-pass reviewer';
		return data.user.roles.map((r) => r.replace(/_/g, ' ')).join(', ');
	});

	onMount(() => {
		prefs = loadPreferences();
		effectiveTheme = applyThemePreference(prefs.theme);

		const mq = window.matchMedia('(prefers-color-scheme: dark)');
		const onSystemChange = () => {
			if (prefs.theme === 'auto') {
				effectiveTheme = applyThemePreference('auto');
			}
		};
		mq.addEventListener('change', onSystemChange);
		return () => mq.removeEventListener('change', onSystemChange);
	});

	onDestroy(() => {
		if (toastTimer) clearTimeout(toastTimer);
		if (hlTimer) clearTimeout(hlTimer);
	});
</script>

<svelte:window onkeydown={handleRecordKeydown} />

<div class="st-shell">
	<header class="st-topbar" data-search-expanded={searchExpanded || undefined}>
		<div class="st-top-left">
			<BrandMark />
			<span class="st-crumb-sep" aria-hidden="true">/</span>
			<span class="st-crumb">Settings</span>
			{#if data.usingMock}
				<span class="st-conn is-mock">Demo</span>
			{:else if !data.database.configured}
				<span class="st-conn is-off">No DB</span>
			{:else if !data.database.connected}
				<span class="st-conn is-err">Offline</span>
			{:else}
				<span class="st-conn is-live">Live</span>
			{/if}
		</div>

		<nav class="st-top-nav" aria-label="Workspace navigation">
			<a class="st-nav-link t-press" href="/">Overview</a>
			<a class="st-nav-link t-press" href="/queue">Queue</a>
			<a class="st-nav-link t-press" href="/completed">Completed</a>
			<a class="st-nav-link t-press" href="/docs">Docs</a>
			<GlobalSearch mode="compact" config={data.yswsSearch} onexpandchange={(e) => (searchExpanded = e)} />
			<button
				type="button"
				class="st-icon-btn t-press"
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
			<a class="st-me" href="/settings/account" title="{data.user.name} — Account" aria-label="Open account settings" onclick={() => { filterQuery = ''; }}>
				{#if data.user.avatarUrl}
					<img src={data.user.avatarUrl} alt={data.user.name} />
				{:else}
					{initials(data.user.name)}
				{/if}
			</a>
		</nav>
	</header>

	<!-- Two-pane Microsoft Settings layout inside URTK's rounded frame -->
	<div class="st-frame">
		<!-- Fixed, NON-collapsible left sidebar -->
		<aside class="st-sidebar" aria-label="Settings navigation">
			<!-- Large horizontal Account button (PFP left, full name + Slack username right) -->
			<a
				href="/settings/account"
				class="st-account-btn"
				class:is-active={!trimmedQuery && activeSection === 'account'}
				aria-current={!trimmedQuery && activeSection === 'account' ? 'page' : undefined}
				onclick={() => {
					filterQuery = '';
				}}
			>
				<span class="st-account-pfp" aria-hidden="true">
					{#if data.user.avatarUrl}
						<img src={data.user.avatarUrl} alt={data.user.name} />
					{:else}
						{initials(data.user.name)}
					{/if}
				</span>
				<span class="st-account-copy">
					<strong class="st-account-name">{data.user.name}</strong>
					<span class="st-account-user">{data.user.username}</span>
				</span>
				<svg class="st-account-chev" width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="m9 18 6-6-6-6"/></svg>
			</a>

			<!-- Sidebar search -->
			<div class="st-search-box">
				<svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="11" cy="11" r="8"/><path d="m21 21-4.3-4.3"/></svg>
				<input
					type="search"
					placeholder="Find a setting"
					data-page-search
					bind:value={filterQuery}
					aria-label="Find a setting"
				/>
				{#if filterQuery}
					<button
						type="button"
						class="st-search-clear"
						onclick={() => (filterQuery = '')}
						aria-label="Clear filter"
					>
						×
					</button>
				{:else}
					<PageSearchKbd />
				{/if}
			</div>

			<!-- Subsections (Account is opened via the top ghost profile button) -->
			<nav class="st-nav-list" data-tour="st-nav" aria-label="Settings sections">
				{#if trimmedQuery}
					<div class="st-search-meta">
						{matchingSettings.length} {matchingSettings.length === 1 ? 'setting' : 'settings'} found
					</div>
				{/if}
				{#each NAV_SECTIONS.filter((s) => s.id !== 'account') as sec (sec.id)}
					{@const secCount = trimmedQuery ? matchingSettings.filter((m) => m.section === sec.id).length : 0}
					<a
						href="/settings/{sec.id}"
						class="st-nav-item"
						class:is-active={!trimmedQuery && activeSection === sec.id}
						class:is-dim={Boolean(trimmedQuery) && secCount === 0}
						onclick={() => {
							filterQuery = '';
						}}
						aria-current={!trimmedQuery && activeSection === sec.id ? 'page' : undefined}
					>
						<span class="st-nav-ico" aria-hidden="true">
							{#if sec.id === 'account'}
								<svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="8" r="4"/><path d="M4 20c0-4 3.6-7 8-7s8 3 8 7"/></svg>
							{:else if sec.id === 'appearance'}
								<svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"><circle cx="13.5" cy="6.5" r=".5" fill="currentColor"/><circle cx="17.5" cy="10.5" r=".5" fill="currentColor"/><circle cx="8.5" cy="7.5" r=".5" fill="currentColor"/><circle cx="6.5" cy="12.5" r=".5" fill="currentColor"/><path d="M12 2C6.5 2 2 6.5 2 12s4.5 10 10 10c.926 0 1.648-.746 1.648-1.688 0-.437-.18-.835-.437-1.125-.29-.289-.438-.652-.438-1.125a1.64 1.64 0 0 1 1.668-1.668h1.996c3.051 0 5.555-2.503 5.555-5.554C21.965 6.012 17.461 2 12 2z"/></svg>
							{:else if sec.id === 'workspace'}
								<svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"><rect x="3" y="3" width="18" height="18" rx="3"/><line x1="15" y1="3" x2="15" y2="21"/></svg>
							{:else if sec.id === 'queue'}
								<svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"><rect x="3" y="4" width="18" height="16" rx="3"/><path d="M3 13h5l2 3h4l2-3h5"/></svg>
							{:else if sec.id === 'shortcuts'}
								<svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"><rect x="2" y="5" width="20" height="14" rx="2.5"/><path d="M6 9h.01M10 9h.01M14 9h.01M18 9h.01M8 13h.01M12 13h.01M16 13h.01M7 16h10"/></svg>
							{:else}
								<svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"><path d="M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10z"/></svg>
							{/if}
						</span>
						<span class="st-nav-label">{sec.label}</span>
						{#if trimmedQuery && secCount > 0}
							<span class="st-nav-count num">{secCount}</span>
						{:else if sec.id === 'shortcuts' && conflictCount > 0}
							<span class="st-nav-warn num" title="Shortcut conflict">{conflictCount}</span>
						{/if}
					</a>
				{/each}
			</nav>

			{#if isElevated}
				<div class="st-sidebar-foot">
					<a class="st-config-link" href="/config">
						<span class="st-config-left">
							<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="12" cy="12" r="3"/><path d="M19.4 15a1.65 1.65 0 0 0 .33 1.82l.06.06a2 2 0 1 1-2.83 2.83l-.06-.06a1.65 1.65 0 0 0-1.82-.33 1.65 1.65 0 0 0-1 1.51V21a2 2 0 1 1-4 0v-.09A1.65 1.65 0 0 0 9 19.4a1.65 1.65 0 0 0-1.82.33l-.06.06a2 2 0 1 1-2.83-2.83l.06-.06a1.65 1.65 0 0 0 .33-1.82 1.65 1.65 0 0 0-1.51-1H3a2 2 0 1 1 0-4h.09A1.65 1.65 0 0 0 4.6 9a1.65 1.65 0 0 0-.33-1.82l-.06-.06a2 2 0 1 1 2.83-2.83l.06.06a1.65 1.65 0 0 0 1.82.33H9a1.65 1.65 0 0 0 1-1.51V3a2 2 0 1 1 4 0v.09a1.65 1.65 0 0 0 1 1.51 1.65 1.65 0 0 0 1.82-.33l.06-.06a2 2 0 1 1 2.83 2.83l-.06.06a1.65 1.65 0 0 0-.33 1.82V9a1.65 1.65 0 0 0 1.51 1H21a2 2 0 1 1 0 4h-.09a1.65 1.65 0 0 0-1.51 1z"/></svg>
							<span>Program Config</span>
						</span>
						<svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="m9 18 6-6-6-6"/></svg>
					</a>
				</div>
			{/if}
		</aside>

		<!-- Right main settings content pane -->
		<main class="st-main">
			<div class="st-main-inner">
				<div class="st-page-head">
					<div>
						{#if trimmedQuery}
							<span class="st-head-crumb">Settings · Search</span>
							<h1>Search results</h1>
							<p class="st-head-sub">
								{matchingSettings.length} {matchingSettings.length === 1 ? 'setting' : 'settings'} for "{filterQuery.trim()}" {#if groupedMatchingSettings.length > 0}across {groupedMatchingSettings.length} {groupedMatchingSettings.length === 1 ? 'section' : 'sections'}{/if}
							</p>
						{:else}
							<span class="st-head-crumb">Settings</span>
							<h1>{currentSectionMeta.label}</h1>
						{/if}
					</div>
					<div class="st-head-right">
						{#if trimmedQuery}
							<button type="button" class="st-btn" onclick={() => (filterQuery = '')}>
								Clear search
							</button>
						{:else if data.usingMock}
							<div title="Demo mode: preview role-gated settings">
								<DragSegment
									options={PREVIEW_ROLE_OPTIONS}
									bind:value={previewRoleKey}
									ariaLabel="Preview reviewer role"
								/>
							</div>
						{/if}
						{#if toast}
							<span class="st-toast" role="status">{toast}</span>
						{/if}
					</div>
				</div>

				{#if trimmedQuery}
					{#if groupedMatchingSettings.length === 0}
						<section class="st-tray">
							<div class="st-empty-search">
								<strong>No settings match "{filterQuery.trim()}"</strong>
								<span>Try searching for theme, shortcut, queue, lock, or export</span>
								<button type="button" class="st-btn" onclick={() => (filterQuery = '')}>Clear search</button>
							</div>
						</section>
					{:else}
						{#each groupedMatchingSettings as grp (grp.section)}
							<section class="st-tray">
								<div class="st-tray-head">
									<span class="st-head-ico">
										<h2>{grp.sectionLabel}</h2>
									</span>
									<span class="st-pill num">{grp.items.length}</span>
								</div>
								<div class="st-tray-body">
									{#each grp.items as item (item.id)}
										<button
											type="button"
											class="st-row st-row-link st-search-result-btn"
											onclick={() => jumpToSetting(item.section, item.id)}
										>
											<div class="st-row-copy">
												<strong>
													{#each highlightParts(item.label, filterQuery) as part, pi (`${pi}-${part.hit}`)}
														{#if part.hit}<mark class="st-hl">{part.text}</mark>{:else}{part.text}{/if}
													{/each}
												</strong>
												<span>
													{#each highlightParts(item.description, filterQuery) as part, pi (`${pi}-${part.hit}`)}
														{#if part.hit}<mark class="st-hl">{part.text}</mark>{:else}{part.text}{/if}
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
				{:else if activeSection === 'account'}
					<section class="st-tray">
						<div class="st-tray-head">
							<span class="st-head-ico">
								<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="12" cy="8" r="4"/><path d="M4 20c0-4 3.6-7 8-7s8 3 8 7"/></svg>
								<h2>Profile</h2>
							</span>
							<span class="st-pill" class:is-elevated={isElevated}>{roleDisplay}</span>
						</div>
						<div class="st-tray-body">
							<div class="st-profile-row">
								<span class="st-profile-pfp">
									{#if data.user.avatarUrl}
										<img src={data.user.avatarUrl} alt={data.user.name} />
									{:else}
										{initials(data.user.name)}
									{/if}
								</span>
								<div class="st-profile-info">
									<strong>{data.user.name}</strong>
									<span>{data.user.username}</span>
								</div>
								<span class="st-pill">{data.usingMock ? 'Demo session' : 'HCA session'}</span>
							</div>
							<div class="st-row">
								<div class="st-row-copy">
									<strong>Reviewer ID</strong>
									<span>Read-only identity synced from your login session</span>
								</div>
								<span class="st-code-val">{data.user.userId ?? 'mock-you'}</span>
							</div>
							<div class="st-row">
								<div class="st-row-copy">
									<strong>Access level</strong>
									<span>
										{isElevated
											? 'Elevated access enabled (2nd-pass / POC / Organizer settings visible)'
											: 'Standard first-pass reviewer view'}
									</span>
								</div>
								<span class="st-pill" class:is-elevated={isElevated}>
									{isElevated ? 'Elevated' : 'Standard'}
								</span>
							</div>
						</div>
					</section>

				{:else if activeSection === 'appearance'}
					<section class="st-tray">
						<div class="st-tray-head">
							<span class="st-head-ico">
								<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="13.5" cy="6.5" r=".5" fill="currentColor"/><circle cx="17.5" cy="10.5" r=".5" fill="currentColor"/><circle cx="8.5" cy="7.5" r=".5" fill="currentColor"/><circle cx="6.5" cy="12.5" r=".5" fill="currentColor"/><path d="M12 2C6.5 2 2 6.5 2 12s4.5 10 10 10c.926 0 1.648-.746 1.648-1.688 0-.437-.18-.835-.437-1.125-.29-.289-.438-.652-.438-1.125a1.64 1.64 0 0 1 1.668-1.668h1.996c3.051 0 5.555-2.503 5.555-5.554C21.965 6.012 17.461 2 12 2z"/></svg>
								<h2>Theme &amp; visuals</h2>
							</span>
						</div>
						<div class="st-tray-body">
							<div class="st-row" data-setting-id="theme-mode" class:is-highlighted={highlightedRowId === 'theme-mode'}>
								<div class="st-row-lead">
									<span class="st-row-ico" aria-hidden="true">
										<svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="4"/><path d="M12 2v2M12 20v2M4.93 4.93l1.41 1.41M17.66 17.66l1.41 1.41M2 12h2M20 12h2M6.34 17.66l-1.41 1.41M19.07 4.93l-1.41 1.41"/></svg>
									</span>
									<div class="st-row-copy">
										<strong>Theme mode</strong>
										<span>
											{prefs.theme === 'auto'
												? `Auto (following system — currently ${effectiveTheme})`
												: `Locked to ${prefs.theme} mode`}
										</span>
									</div>
								</div>
								<DragSegment
									options={THEME_OPTIONS}
									value={prefs.theme}
									ariaLabel="Theme mode"
									onchange={(next) => {
										const theme = next as ThemePreference;
										updatePrefs(
											{ theme },
											theme === 'auto'
												? 'Theme set to Auto'
												: `${theme === 'dark' ? 'Dark' : 'Light'} mode enabled`
										);
									}}
								/>
							</div>
							<!-- Direct click bindings for theme mode (reactive sync) -->
							<div class="st-theme-quick" role="radiogroup" aria-label="Choose theme mode">
								{#each THEME_OPTIONS as opt (opt.id)}
									<button
										type="button"
										role="radio"
										aria-checked={prefs.theme === opt.id}
										class="st-theme-card"
										class:is-active={prefs.theme === opt.id}
										onclick={() =>
											updatePrefs(
												{ theme: opt.id as ThemePreference },
												opt.id === 'auto' ? 'Theme set to Auto' : `${opt.label} mode enabled`
											)}
									>
										<span class="st-theme-preview is-{opt.id}" aria-hidden="true"></span>
										<span class="st-theme-lbl">{opt.label}</span>
									</button>
								{/each}
							</div>
							<div class="st-row" data-setting-id="reduce-motion" class:is-highlighted={highlightedRowId === 'reduce-motion'}>
								<div class="st-row-lead">
									<span class="st-row-ico" aria-hidden="true">
										<svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"><path d="M5 12h14"/><path d="M12 5v14" opacity="0.35"/><circle cx="12" cy="12" r="9"/></svg>
									</span>
									<div class="st-row-copy">
										<strong>Reduce motion</strong>
										<span>Disable odometer number rolls and spring morphs</span>
									</div>
								</div>
								<DragToggle
									checked={prefs.reducedMotion}
									ariaLabel="Reduce motion"
									onchange={(next) => updatePrefs({ reducedMotion: next })}
								/>
							</div>
							<div class="st-row">
								<div class="st-row-lead">
									<span class="st-row-ico" aria-hidden="true">
										<svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"><line x1="3" y1="6" x2="21" y2="6"/><line x1="3" y1="12" x2="21" y2="12"/><line x1="3" y1="18" x2="21" y2="18"/></svg>
									</span>
									<div class="st-row-copy">
										<strong>Row density</strong>
										<span>Adjust row height on Queue and Completed Reviews</span>
									</div>
								</div>
								<DragSegment
									options={DENSITY_OPTIONS}
									value={prefs.density}
									ariaLabel="Row density"
									onchange={(next) => updatePrefs({ density: next as RowDensity })}
								/>
							</div>
							<div class="st-row">
								<div class="st-row-lead">
									<span class="st-row-ico" aria-hidden="true">
										<svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="9"/><circle cx="12" cy="12" r="4"/></svg>
									</span>
									<div class="st-row-copy">
										<strong>Default overview chart style</strong>
										<span>Initial view for Bencho donuts on the Overview page</span>
									</div>
								</div>
								<DragSegment
									options={DONUT_OPTIONS}
									value={prefs.defaultDonutStyle}
									ariaLabel="Default overview chart style"
									onchange={(next) => updatePrefs({ defaultDonutStyle: next as DonutStylePref })}
								/>
							</div>
						</div>
					</section>

				{:else if activeSection === 'workspace'}
					<section class="st-tray">
						<div class="st-tray-head">
							<span class="st-head-ico">
								<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="3" y="3" width="18" height="18" rx="3"/><line x1="15" y1="3" x2="15" y2="21"/></svg>
								<h2>Defaults</h2>
							</span>
						</div>
						<div class="st-tray-body">
							<div class="st-row">
								<div class="st-row-copy">
									<strong>Default review tab</strong>
									<span>Main tab opened first when entering a ship review</span>
								</div>
								<select
									class="st-select"
									value={prefs.defaultReviewTab}
									onchange={(e) => updatePrefs({ defaultReviewTab: (e.currentTarget as HTMLSelectElement).value })}
								>
									<option value="overview">Overview</option>
									<option value="diff">Diff</option>
									<option value="code">Code</option>
									<option value="time">Time Tracker</option>
									<option value="history">Past Projects</option>
								</select>
							</div>
							<div class="st-row">
								<div class="st-row-copy">
									<strong>Default sidebar tab</strong>
									<span>Right-edge panel opened automatically on load</span>
								</div>
								<select
									class="st-select"
									value={prefs.defaultSidebarTab}
									onchange={(e) => updatePrefs({ defaultSidebarTab: (e.currentTarget as HTMLSelectElement).value })}
								>
									<option value="decision">Decision</option>
									<option value="pinboard">Pinboard</option>
									<option value="checks">Checks</option>
									<option value="checklist">Checklist</option>
									<option value="reviews">Past Reviews</option>
								</select>
							</div>
							<div class="st-row">
								<div class="st-row-copy">
									<strong>Pinboard Enter key</strong>
									<span>Choose whether Enter saves a pin or inserts a new line</span>
								</div>
								<DragSegment
									options={PIN_ENTER_OPTIONS}
									value={prefs.pinboardEnter}
									ariaLabel="Pinboard Enter key"
									onchange={(next) => updatePrefs({ pinboardEnter: next as PinEnterBehavior })}
								/>
							</div>
							<div class="st-row">
								<div class="st-row-copy">
									<strong>Compact Time Allocation bar</strong>
									<span>Expand source breakdown on hover inside the Decision sidebar</span>
								</div>
								<DragToggle
									checked={prefs.compactTimeBar}
									ariaLabel="Compact Time Allocation bar"
									onchange={(next) => updatePrefs({ compactTimeBar: next })}
								/>
							</div>
							<div class="st-row">
								<div class="st-row-copy">
									<strong>Idle lock timeout</strong>
									<span>Server releases inactive review locks automatically after 30 minutes</span>
								</div>
								<span class="st-pill num">30 min</span>
							</div>
						</div>
					</section>

					{#if isElevated}
						<section class="st-tray is-elevated">
							<div class="st-tray-head">
								<span class="st-head-ico">
									<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10z"/></svg>
									<h2>POC / Second-pass options</h2>
								</span>
								<span class="st-pill is-elevated">Role-gated</span>
							</div>
							<div class="st-tray-body">
								<div class="st-row">
									<div class="st-row-copy">
										<strong>Skip second-pass queue</strong>
										<span>When you complete a first-pass review, finalize it directly instead of queueing it for a second pass</span>
									</div>
									<DragToggle
										checked={prefs.skipSecondPassQueue}
										ariaLabel="Skip second-pass queue"
										onchange={(next) =>
											updatePrefs(
												{ skipSecondPassQueue: next },
												next ? 'Second-pass queue will be skipped' : 'Second-pass queue enabled'
											)}
									/>
								</div>
								<div class="st-row">
									<div class="st-row-copy">
										<strong>Show elevated queue badges</strong>
										<span>Display lock owner, override, and priority indicators directly on queue cards</span>
									</div>
									<DragToggle
										checked={prefs.showElevatedQueueBadges}
										ariaLabel="Show elevated queue badges"
										onchange={(next) => updatePrefs({ showElevatedQueueBadges: next })}
									/>
								</div>
							</div>
						</section>
					{/if}

				{:else if activeSection === 'queue'}
					<section class="st-tray">
						<div class="st-tray-head">
							<span class="st-head-ico">
								<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="3" y="4" width="18" height="16" rx="3"/><path d="M3 13h5l2 3h4l2-3h5"/></svg>
								<h2>Queue, Completed &amp; Overview</h2>
							</span>
						</div>
						<div class="st-tray-body">
							<div class="st-row">
								<div class="st-row-copy">
									<strong>Default queue page size</strong>
									<span>Number of ships displayed per page on /queue</span>
								</div>
								<select
									class="st-select"
									value={String(prefs.queuePageSize)}
									onchange={(e) =>
										updatePrefs({
											queuePageSize: Number((e.currentTarget as HTMLSelectElement).value) as 15 | 25 | 50
										})}
								>
									<option value="15">15 per page</option>
									<option value="25">25 per page</option>
									<option value="50">50 per page</option>
								</select>
							</div>
							<div class="st-row">
								<div class="st-row-copy">
									<strong>Default queue sort</strong>
									<span>Initial ordering applied when opening Review Queue</span>
								</div>
								<select
									class="st-select"
									value={prefs.queueDefaultSort}
									onchange={(e) =>
										updatePrefs({
											queueDefaultSort: (e.currentTarget as HTMLSelectElement).value as QueueDefaultSort
										})}
								>
									<option value="smart">Smart hierarchy (oldest day + express)</option>
									<option value="oldest">Oldest first</option>
									<option value="returns">Most returns</option>
									<option value="newest">Newest first</option>
								</select>
							</div>
							<div class="st-row">
								<div class="st-row-copy">
									<strong>Completed intra-day order</strong>
									<span>Order of finished reviews inside each date card on /completed</span>
								</div>
								<select
									class="st-select"
									value={prefs.completedDayOrder}
									onchange={(e) =>
										updatePrefs({
											completedDayOrder: (e.currentTarget as HTMLSelectElement).value as CompletedDayOrder
										})}
								>
									<option value="newest">Latest finished first</option>
									<option value="oldest">Earliest finished first</option>
								</select>
							</div>
							<div class="st-row">
								<div class="st-row-copy">
									<strong>Overview activity default range</strong>
									<span>Default time span selected on the Review activity chart</span>
								</div>
								<DragSegment
									options={RANGE_OPTIONS}
									value={prefs.overviewDefaultRange}
									ariaLabel="Overview activity default range"
									onchange={(next) => updatePrefs({ overviewDefaultRange: next as OverviewRangePref })}
								/>
							</div>
						</div>
					</section>

				{:else if activeSection === 'shortcuts'}
					<div class="st-shortcuts-bar">
						<p>Click any key pill to record a new shortcut, or press <kbd>Esc</kbd> to cancel</p>
						<button type="button" class="st-btn-ghost" onclick={resetAllShortcuts}>
							Reset all to defaults
						</button>
					</div>

					{#if recordingShortcutId}
						<div class="st-recording-banner" role="alert">
							Press the key combination you want to bind now… (<kbd>Esc</kbd> to cancel)
						</div>
					{/if}

					{#each shortcutGroups as grp (grp.group)}
						<section class="st-tray">
							<div class="st-tray-head">
								<h2>{grp.group}</h2>
							</div>
							<div class="st-tray-body">
								{#each grp.items as item (item.id)}
									{@const bound = prefs.shortcuts[item.id] ?? item.keys}
									{@const isDefault = bound === DEFAULT_SHORTCUT_MAP[item.id]}
									{@const isRec = recordingShortcutId === item.id}
									{@const hasConflict = Boolean(shortcutConflicts[item.id]?.length)}
									<div class="st-row" data-setting-id="shortcut-{item.id}" class:is-highlighted={highlightedRowId === `shortcut-${item.id}`} class:has-conflict={hasConflict}>
										<div class="st-row-copy">
											<strong>{item.label}</strong>
											{#if hasConflict}
												<span class="st-conflict-msg">
													Conflicts with another action using {formatShortcutDisplay(bound)}
												</span>
											{:else if item.description}
												<span>{item.description}</span>
											{/if}
										</div>
										<div class="st-key-actions">
											{#if !isDefault}
												<button
													type="button"
													class="st-reset-link"
													onclick={() => resetSingleShortcut(item.id)}
													title="Reset to default"
												>
													Reset
												</button>
											{/if}
											<button
												type="button"
												class="st-key-btn"
												class:is-recording={isRec}
												class:is-conflict={hasConflict}
												onclick={() => startRecording(item.id)}
											>
												{isRec ? 'Press keys…' : formatShortcutDisplay(bound)}
											</button>
										</div>
									</div>
								{/each}
							</div>
						</section>
					{/each}

				{:else if activeSection === 'data'}
					<section class="st-tray">
						<div class="st-tray-head">
							<span class="st-head-ico">
								<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4"/><polyline points="7 10 12 15 17 10"/><line x1="12" y1="15" x2="12" y2="3"/></svg>
								<h2>Preferences backup</h2>
							</span>
						</div>
						<div class="st-tray-body">
							<div class="st-row">
								<div class="st-row-copy">
									<strong>Export settings</strong>
									<span>Download your personal preferences and keybinds as JSON</span>
								</div>
								<button type="button" class="st-btn-ghost" onclick={exportSettings}>
									Export JSON
								</button>
							</div>
							<div class="st-row">
								<div class="st-row-copy">
									<strong>Import settings</strong>
									<span>Restore preferences from a previously exported JSON file</span>
								</div>
								<input
									bind:this={fileInputEl}
									type="file"
									accept="application/json"
									class="st-hidden-input"
									onchange={handleImportFile}
								/>
								<button type="button" class="st-btn-ghost" onclick={triggerImport}>
									Import JSON
								</button>
							</div>
							<div class="st-row" data-setting-id="data-reset" class:is-highlighted={highlightedRowId === 'data-reset'}>
								<div class="st-row-copy">
									<strong>Reset all personal settings</strong>
									<span>Restore theme, layout defaults, and keyboard shortcuts</span>
								</div>
								<button type="button" class="st-btn-danger" onclick={handleResetAll}>
									Reset all
								</button>
							</div>
						</div>
					</section>

					<section class="st-tray">
						<div class="st-tray-head">
							<span class="st-head-ico">
								<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="12" cy="12" r="10"/><path d="M9.09 9a3 3 0 0 1 5.83 1c0 2-3 3-3 3"/><line x1="12" y1="17" x2="12.01" y2="17"/></svg>
								<h2>Help &amp; onboarding</h2>
							</span>
						</div>
						<div class="st-tray-body">
							<div class="st-row">
								<div class="st-row-copy">
									<strong>Toolkit walkthrough</strong>
									<span>Interactive spotlight tour across Overview, Queue, and Review</span>
								</div>
								<button
									type="button"
									class="st-btn-ghost"
									onclick={() => {
										resetAllTours();
										void goto('/');
									}}
								>
									Replay tour
								</button>
							</div>
							{#if isElevated}
								<a class="st-row st-row-link" href="/onboarding">
									<div class="st-row-copy">
										<strong>Organizer setup wizard</strong>
										<span>Re-run connector health check, branding, policy defaults, and checklist starter</span>
									</div>
									<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="m9 18 6-6-6-6"/></svg>
								</a>
							{/if}
							<a class="st-row st-row-link" href="/docs">
								<div class="st-row-copy">
									<strong>Documentation</strong>
									<span>Architecture, queue rules, modularity, APIs, and time tracker guides</span>
								</div>
								<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="m9 18 6-6-6-6"/></svg>
							</a>
							{#if isElevated}
								<a class="st-row st-row-link" href="/config/checklist">
									<div class="st-row-copy">
										<strong>Reviewer's checklist</strong>
										<span>Configure hardware &amp; software checklist items in Program Config</span>
									</div>
									<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="m9 18 6-6-6-6"/></svg>
								</a>
							{/if}
						</div>
					</section>
				{/if}
			</div>
		</main>
	</div>
</div>
{@render children()}

<style>
	.st-shell {
		height: 100vh;
		display: flex;
		flex-direction: column;
		background: var(--color-tray);
		color: var(--color-fg);
		overflow: hidden;
		font-family: var(--font-sans);
	}
	.st-topbar {
		height: 48px;
		padding: 0 16px;
		display: flex;
		align-items: center;
		justify-content: space-between;
		gap: 12px;
		flex-shrink: 0;
	}
	.st-top-left,
	.st-top-nav {
		display: flex;
		align-items: center;
		gap: 6px;
	}
	.st-brand {
		display: inline-flex;
		align-items: center;
		gap: 7px;
		text-decoration: none;
		color: var(--color-fg);
	}
	.st-brand-mark {
		width: 22px;
		height: 22px;
		border-radius: 6px;
		background: var(--color-cta);
		color: var(--color-on-cta);
		display: grid;
		place-items: center;
	}
	.st-brand-text {
		font-family: var(--font-display);
		font-size: 13.5px;
		font-weight: 700;
		letter-spacing: -0.015em;
	}
	.st-crumb-sep {
		color: var(--color-fg-faint);
		font-size: 13px;
	}
	.st-crumb {
		font-size: 13px;
		font-weight: 600;
		color: var(--color-fg-muted);
	}
	.st-conn {
		margin-left: 2px;
		font-size: 10.5px;
		font-weight: 600;
		padding: 2px 7px;
		border-radius: var(--r-pill);
		background: var(--color-surface);
		border: 1px solid var(--color-border);
		color: var(--color-fg-muted);
	}
	.st-conn.is-mock {
		color: var(--color-info-text);
		background: var(--color-info-soft);
		border-color: transparent;
	}
	.st-conn.is-live {
		color: var(--color-ok-text);
		background: var(--color-ok-soft);
		border-color: transparent;
	}
	.st-conn.is-err {
		color: var(--color-danger-text);
		background: var(--color-danger-soft);
		border-color: transparent;
	}
	.st-nav-link {
		font-size: 12.5px;
		font-weight: 500;
		color: var(--color-fg-muted);
		text-decoration: none;
		padding: 5px 9px;
		border-radius: 8px;
		transition: background-color 120ms ease, color 120ms ease;
	}
	.st-nav-link:hover {
		background: var(--color-surface);
		color: var(--color-fg);
	}
	.st-icon-btn {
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
	.st-me {
		margin-left: 2px;
		width: 28px;
		height: 28px;
		flex-shrink: 0;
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
		cursor: pointer;
	}
	.st-me:hover {
		border-color: var(--color-border-strong);
		color: var(--color-fg);
	}
	.st-me img {
		width: 100%;
		height: 100%;
		object-fit: cover;
	}

	/* Two-pane rounded container */
	.st-frame {
		flex: 1;
		min-height: 0;
		padding: 0 12px 12px 12px;
		display: flex;
		gap: 10px;
	}

	/* Fixed, NON-collapsible left sidebar — sits flush on tray like other pages (no outer border!) */
	.st-sidebar {
		width: 268px;
		flex-shrink: 0;
		background: transparent;
		border: 0;
		padding: 4px 4px 2px 2px;
		display: flex;
		flex-direction: column;
		gap: 10px;
		overflow-y: auto;
	}

	/* Large horizontal ghost account button */
	.st-account-btn {
		text-decoration: none;
		box-sizing: border-box;
		width: 100%;
		display: flex;
		align-items: center;
		gap: 12px;
		padding: 10px;
		border-radius: 12px;
		border: 1px solid transparent;
		background: transparent;
		color: var(--color-fg);
		text-align: left;
		cursor: pointer;
		transition: background-color 140ms ease, border-color 140ms ease;
	}
	.st-account-btn:hover {
		background: var(--color-surface-hover);
	}
	.st-account-btn.is-active {
		background: var(--color-surface);
		border-color: var(--color-border-strong);
	}
	.st-account-pfp {
		width: 44px;
		height: 44px;
		border-radius: 999px;
		overflow: hidden;
		background: var(--color-surface-2);
		border: 1px solid var(--color-border-strong);
		display: grid;
		place-items: center;
		font-family: var(--font-display);
		font-size: 14px;
		font-weight: 700;
		color: var(--color-fg-muted);
		flex-shrink: 0;
	}
	.st-account-pfp img {
		width: 100%;
		height: 100%;
		object-fit: cover;
	}
	.st-account-copy {
		flex: 1;
		min-width: 0;
		display: flex;
		flex-direction: column;
		gap: 1px;
	}
	.st-account-name {
		font-family: var(--font-display);
		font-size: 14px;
		font-weight: 700;
		letter-spacing: -0.01em;
		white-space: nowrap;
		overflow: hidden;
		text-overflow: ellipsis;
	}
	.st-account-user {
		font-size: 12px;
		color: var(--color-fg-muted);
		white-space: nowrap;
		overflow: hidden;
		text-overflow: ellipsis;
	}
	.st-account-chev {
		color: var(--color-fg-faint);
		flex-shrink: 0;
	}

	.st-search-box {
		display: flex;
		align-items: center;
		gap: 8px;
		height: 34px;
		padding: 0 10px;
		border-radius: 10px;
		background: var(--color-surface);
		border: 1px solid var(--color-border-strong);
		color: var(--color-fg-faint);
	}
	.st-search-box:focus-within :global(.psk-pill) {
		display: none;
	}
	.st-search-box:focus-within {
		border-color: var(--color-fg-faint);
		color: var(--color-fg);
	}
	.st-search-box input {
		flex: 1;
		min-width: 0;
		border: 0;
		background: transparent;
		color: var(--color-fg);
		font-family: var(--font-sans);
		font-size: 12.5px;
		outline: none;
	}
	.st-search-box input::placeholder {
		color: var(--color-fg-faint);
	}
	.st-search-box input::-webkit-search-cancel-button {
		display: none;
	}
	.st-search-clear {
		border: 0;
		background: transparent;
		color: var(--color-fg-muted);
		font-size: 16px;
		line-height: 1;
		cursor: pointer;
		padding: 0 2px;
	}

	.st-nav-list {
		display: flex;
		flex-direction: column;
		gap: 2px;
		flex: 1;
	}
	.st-search-meta {
		font-size: 11px;
		font-weight: 600;
		color: var(--color-fg-faint);
		padding: 0 10px 4px;
	}
	.st-btn {
		height: 30px;
		padding: 0 12px;
		border-radius: 999px;
		border: 1px solid var(--color-border-strong);
		background: var(--color-surface);
		color: var(--color-fg);
		font-family: var(--font-sans);
		font-size: 12px;
		font-weight: 600;
		cursor: pointer;
		white-space: nowrap;
		transition: background-color 140ms ease, border-color 140ms ease;
	}
	.st-btn:hover {
		background: var(--color-surface-hover);
	}
	.st-head-sub {
		margin: 4px 0 0;
		font-size: 12.5px;
		color: var(--color-fg-muted);
	}
	.st-nav-item.is-dim {
		opacity: 0.46;
	}
	.st-nav-item.is-dim:hover {
		opacity: 0.85;
	}
	.st-row.is-highlighted {
		background: rgba(99, 102, 241, 0.08);
		box-shadow: inset 0 0 0 1.5px rgba(99, 102, 241, 0.45);
		animation: st-row-pulse 1.8s ease;
	}
	:global([data-theme='dark']) .st-row.is-highlighted {
		background: rgba(129, 140, 248, 0.14);
		box-shadow: inset 0 0 0 1.5px rgba(129, 140, 248, 0.5);
	}
	@keyframes st-row-pulse {
		0% { background: rgba(99, 102, 241, 0.2); }
		100% { background: transparent; }
	}
	.st-nav-count {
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
	.st-search-result-btn {
		width: 100%;
		border: 0;
		background: transparent;
		text-align: left;
		cursor: pointer;
		font-family: var(--font-sans);
	}
	.st-search-result-btn:hover {
		background: var(--color-surface-2);
	}
	.st-empty-search {
		padding: 28px 18px;
		display: flex;
		flex-direction: column;
		align-items: center;
		gap: 6px;
		text-align: center;
		color: var(--color-fg-muted);
		font-size: 12.5px;
	}
	.st-empty-search strong {
		color: var(--color-fg);
		font-size: 13.5px;
	}
	.st-hl {
		background: rgba(99, 102, 241, 0.2);
		color: #312e81;
		border-radius: 3px;
		padding: 0 2px;
	}
	:global([data-theme='dark']) .st-hl {
		background: rgba(129, 140, 248, 0.32);
		color: #e0e7ff;
	}
	.st-nav-item {
		text-decoration: none;
		box-sizing: border-box;
		position: relative;
		width: 100%;
		display: flex;
		align-items: center;
		gap: 10px;
		height: 36px;
		padding: 0 10px;
		border-radius: 9px;
		border: 0;
		background: transparent;
		color: var(--color-fg-2);
		font-family: var(--font-sans);
		font-size: 13px;
		font-weight: 500;
		cursor: pointer;
		text-align: left;
		transition: background-color 120ms ease, color 120ms ease;
	}
	.st-nav-item:hover {
		background: var(--color-surface);
		color: var(--color-fg);
	}
	.st-nav-item.is-active {
		background: var(--color-surface);
		color: var(--color-fg);
		font-weight: 600;
		box-shadow: inset 0 0 0 1px var(--color-border-strong);
	}
	.st-nav-item.is-active::before {
		content: '';
		position: absolute;
		left: 3px;
		top: 9px;
		bottom: 9px;
		width: 3px;
		border-radius: 999px;
		background: var(--color-cta);
	}
	.st-nav-ico {
		display: grid;
		place-items: center;
		color: var(--color-fg-muted);
		flex-shrink: 0;
	}
	.st-nav-item.is-active .st-nav-ico {
		color: var(--color-fg);
	}
	.st-nav-label {
		flex: 1;
	}
	.st-nav-warn {
		font-size: 10px;
		font-weight: 700;
		padding: 1px 6px;
		border-radius: var(--r-pill);
		background: var(--color-danger-soft);
		color: var(--color-danger-text);
	}

	.st-sidebar-foot {
		padding-top: 10px;
		border-top: 1px solid var(--color-border);
	}
	.st-config-link {
		display: flex;
		align-items: center;
		justify-content: space-between;
		padding: 9px 11px;
		border-radius: 10px;
		text-decoration: none;
		font-size: 12.5px;
		font-weight: 600;
		color: var(--color-fg);
		background: var(--color-surface);
		border: 1px solid var(--color-border-strong);
		transition: background-color 120ms ease;
	}
	.st-config-link:hover {
		background: var(--color-surface-2);
	}
	.st-config-left {
		display: inline-flex;
		align-items: center;
		gap: 8px;
	}

	/* Right content pane */
	.st-main {
		flex: 1;
		min-width: 0;
		background: var(--color-bg);
		border: 1px solid var(--color-frame-border);
		border-radius: var(--r-tray);
		overflow-y: auto;
	}
	.st-main-inner {
		max-width: 820px;
		margin: 0 auto;
		padding: 28px 34px 48px;
		display: flex;
		flex-direction: column;
		gap: 14px;
	}
	.st-page-head {
		display: flex;
		align-items: flex-end;
		justify-content: space-between;
		flex-wrap: wrap;
		gap: 12px;
		margin-bottom: 4px;
	}
	.st-head-crumb {
		font-size: 11.5px;
		font-weight: 600;
		color: var(--color-fg-faint);
	}
	.st-page-head h1 {
		margin: 2px 0 0;
		font-family: var(--font-display);
		font-size: 26px;
		font-weight: 700;
		letter-spacing: -0.025em;
		line-height: 1.15;
	}
	.st-head-right {
		display: flex;
		align-items: center;
		gap: 10px;
	}
	.st-role-preview :global(.pill-track) {
		height: 30px;
		padding: 2px;
	}
	.st-role-preview :global(.pill-opt) {
		font-size: 11px;
		padding: 0 10px;
	}
	.st-toast {
		font-size: 11.5px;
		font-weight: 600;
		padding: 4px 10px;
		border-radius: var(--r-pill);
		background: var(--color-ok-soft);
		color: var(--color-ok-text);
	}

	/* Nested trays */
	.st-tray {
		background: var(--color-surface-2);
		border: 1px solid var(--color-border-strong);
		border-radius: 16px;
		padding: 6px;
		display: flex;
		flex-direction: column;
	}
	.st-tray-head {
		display: flex;
		align-items: center;
		justify-content: space-between;
		padding: 5px 11px 8px;
		gap: 8px;
	}
	.st-tray-head h2 {
		margin: 0;
		font-family: var(--font-display);
		font-size: 13px;
		font-weight: 700;
		letter-spacing: -0.01em;
	}
	.st-tray-body {
		background: var(--color-surface);
		border: 1px solid var(--color-border);
		border-radius: 11px;
		overflow: hidden;
	}

	.st-profile-row {
		display: flex;
		align-items: center;
		gap: 14px;
		padding: 16px;
		border-bottom: 1px solid var(--color-border);
	}
	.st-profile-pfp {
		width: 56px;
		height: 56px;
		border-radius: 999px;
		overflow: hidden;
		background: var(--color-surface-2);
		border: 1px solid var(--color-border-strong);
		display: grid;
		place-items: center;
		font-family: var(--font-display);
		font-size: 18px;
		font-weight: 700;
		color: var(--color-fg-muted);
	}
	.st-profile-pfp img {
		width: 100%;
		height: 100%;
		object-fit: cover;
	}
	.st-profile-info {
		flex: 1;
		display: flex;
		flex-direction: column;
		gap: 2px;
	}
	.st-profile-info strong {
		font-family: var(--font-display);
		font-size: 17px;
		font-weight: 700;
	}
	.st-profile-info span {
		font-size: 13px;
		color: var(--color-fg-muted);
	}

	.st-row {
		display: flex;
		align-items: center;
		justify-content: space-between;
		gap: 16px;
		padding: 13px 16px;
		border-bottom: 1px solid var(--color-border);
	}
	.st-row:last-child {
		border-bottom: 0;
	}
	.st-row-link {
		text-decoration: none;
		color: inherit;
		transition: background-color 110ms ease;
	}
	.st-row-link:hover {
		background: var(--color-surface-2);
	}
	.st-head-ico {
		display: inline-flex;
		align-items: center;
		gap: 7px;
		color: var(--color-fg-muted);
	}
	.st-head-ico h2 {
		color: var(--color-fg);
	}
	.st-row-lead {
		display: flex;
		align-items: center;
		gap: 12px;
		min-width: 0;
	}
	.st-row-ico {
		width: 30px;
		height: 30px;
		border-radius: 8px;
		background: var(--color-surface-2);
		border: 1px solid var(--color-border);
		color: var(--color-fg-muted);
		display: grid;
		place-items: center;
		flex-shrink: 0;
	}
	.st-row-copy {
		display: flex;
		flex-direction: column;
		gap: 2px;
		min-width: 0;
	}
	.st-row-copy strong {
		font-size: 13px;
		font-weight: 600;
		color: var(--color-fg);
	}
	.st-row-copy span {
		font-size: 12px;
		color: var(--color-fg-muted);
		line-height: 1.35;
	}
	.st-conflict-msg {
		color: var(--color-danger-text) !important;
		font-weight: 500;
	}
	.st-code-val {
		font-family: var(--font-mono);
		font-size: 12px;
		color: var(--color-fg-muted);
		background: var(--color-surface-2);
		border: 1px solid var(--color-border);
		padding: 3px 8px;
		border-radius: 6px;
	}
	.st-pill {
		font-size: 11px;
		font-weight: 600;
		padding: 3px 9px;
		border-radius: var(--r-pill);
		background: var(--color-surface-2);
		border: 1px solid var(--color-border);
		color: var(--color-fg-muted);
		white-space: nowrap;
	}
	.st-pill.is-elevated {
		background: var(--color-info-soft);
		color: var(--color-info-text);
		border-color: transparent;
	}

	/* Visual theme cards (Light / Dark / Auto) */
	.st-theme-quick {
		display: grid;
		grid-template-columns: repeat(3, 1fr);
		gap: 10px;
		padding: 0 16px 14px;
		border-bottom: 1px solid var(--color-border);
	}
	.st-theme-card {
		display: flex;
		flex-direction: column;
		align-items: center;
		gap: 7px;
		padding: 8px;
		border-radius: 10px;
		border: 1.5px solid var(--color-border);
		background: var(--color-surface-2);
		cursor: pointer;
		transition: border-color 140ms ease, background-color 140ms ease;
	}
	.st-theme-card:hover {
		border-color: var(--color-border-strong);
	}
	.st-theme-card.is-active {
		border-color: var(--color-cta);
		background: var(--color-surface);
	}
	.st-theme-preview {
		position: relative;
		width: 100%;
		height: 44px;
		border-radius: 7px;
		border: 0;
		overflow: hidden;
		background-clip: padding-box;
		isolation: isolate;
	}
	.st-theme-preview::after {
		content: '';
		position: absolute;
		inset: 0;
		border-radius: inherit;
		box-shadow: inset 0 0 0 1px var(--color-border);
		pointer-events: none;
	}
	.st-theme-preview.is-light {
		background: linear-gradient(135deg, #ffffff 0%, #f1f5f9 100%);
	}
	.st-theme-preview.is-dark {
		background: linear-gradient(135deg, #18181b 0%, #09090b 100%);
	}
	.st-theme-preview.is-auto {
		background: linear-gradient(135deg, #f8fafc 0%, #ffffff 49.6%, #18181b 50.4%, #09090b 100%);
	}
	.st-theme-preview.is-auto::after {
		box-shadow: inset 0 0 0 1px rgba(120, 120, 130, 0.22);
	}
	.st-theme-lbl {
		font-size: 12px;
		font-weight: 600;
		color: var(--color-fg);
	}

	.st-select {
		height: 32px;
		padding: 0 10px;
		border-radius: 8px;
		border: 1px solid var(--color-border-strong);
		background: var(--color-surface);
		color: var(--color-fg);
		font-family: var(--font-sans);
		font-size: 12.5px;
		font-weight: 500;
		cursor: pointer;
		flex-shrink: 0;
	}

	/* Shortcuts */
	.st-shortcuts-bar {
		display: flex;
		align-items: center;
		justify-content: space-between;
		flex-wrap: wrap;
		gap: 10px;
		font-size: 12.5px;
		color: var(--color-fg-muted);
	}
	.st-shortcuts-bar p {
		margin: 0;
	}
	.st-recording-banner {
		padding: 10px 14px;
		border-radius: 10px;
		background: var(--color-info-soft);
		color: var(--color-info-text);
		font-size: 12.5px;
		font-weight: 600;
	}
	.st-key-actions {
		display: flex;
		align-items: center;
		gap: 8px;
		flex-shrink: 0;
	}
	.st-reset-link {
		border: 0;
		background: transparent;
		color: var(--color-fg-muted);
		font-size: 11.5px;
		font-weight: 600;
		cursor: pointer;
		padding: 4px 6px;
	}
	.st-reset-link:hover {
		color: var(--color-fg);
		text-decoration: underline;
	}
	.st-key-btn {
		min-width: 78px;
		height: 30px;
		padding: 0 11px;
		border-radius: 8px;
		border: 1px solid var(--color-border-strong);
		background: var(--color-surface-2);
		color: var(--color-fg);
		font-family: var(--font-sans);
		font-size: 12px;
		font-weight: 600;
		cursor: pointer;
		transition: border-color 120ms ease, background-color 120ms ease;
	}
	.st-key-btn:hover {
		border-color: var(--color-fg-faint);
	}
	.st-key-btn.is-recording {
		border-color: #3b82f6;
		background: color-mix(in srgb, #3b82f6 14%, var(--color-surface));
		color: #2563eb;
	}
	.st-key-btn.is-conflict {
		border-color: var(--color-danger);
		background: var(--color-danger-soft);
		color: var(--color-danger-text);
	}

	.st-btn-ghost,
	.st-btn-danger {
		height: 32px;
		padding: 0 12px;
		border-radius: 8px;
		font-family: var(--font-sans);
		font-size: 12px;
		font-weight: 600;
		cursor: pointer;
		flex-shrink: 0;
	}
	.st-btn-ghost {
		border: 1px solid var(--color-border-strong);
		background: var(--color-surface);
		color: var(--color-fg);
	}
	.st-btn-ghost:hover {
		background: var(--color-surface-2);
	}
	.st-btn-danger {
		border: 1px solid transparent;
		background: var(--color-danger-soft);
		color: var(--color-danger-text);
	}
	.st-btn-danger:hover {
		filter: brightness(0.96);
	}
	.st-hidden-input {
		display: none;
	}

	@media (max-width: 820px) {
		.st-frame {
			flex-direction: column;
			overflow-y: auto;
		}
		.st-sidebar {
			width: 100%;
		}
	}
</style>
