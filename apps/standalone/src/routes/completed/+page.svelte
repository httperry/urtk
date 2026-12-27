<script lang="ts">
	import { onMount } from 'svelte';
	import { browser } from '$app/environment';
	import { goto } from '$app/navigation';
	import { page } from '$app/state';
	import type { ProjectKind } from '@urtk/types';
	import PillSwitcher from '@urtk/workspace/PillSwitcher';
	import RollNumber from '@urtk/workspace/RollNumber';
	import BrandMark from '$lib/components/BrandMark.svelte';
	import GlobalSearch from '$lib/components/GlobalSearch.svelte';
	import PageSearchKbd from '$lib/components/PageSearchKbd.svelte';
	import SkeletonRows from '$lib/components/SkeletonRows.svelte';
	import { readClientCache, writeClientCache } from '$lib/client-cache';
	import { loadPreferences } from '$lib/preferences';
	import { toLocalDayBucket } from '$lib/queue-scoring';
	import { resolveYswsConfig, type YswsConfigOverride } from '$lib/ysws-config';
	import type { CompletedReviewItem, CompletedReviewStatus } from '$lib/server/completed';

	let { data } = $props();
	let yswsConfig = $derived(
		resolveYswsConfig((data as { yswsConfig?: YswsConfigOverride }).yswsConfig)
	);

	let theme = $state<'light' | 'dark'>('light');
	let searchExpanded = $state(false);
	let searchQuery = $state('');
	let kindFilter = $state<'all' | ProjectKind>('all');
	let statusFilter = $state<'all' | CompletedReviewStatus>('all');
	let dayOrder = $state<'newest' | 'oldest'>('newest');
	let currentPage = $state(1);
	let pageSize = $state(25);
	let failedCovers = $state<Record<string, boolean>>({});
	let tzOffset = $state<number | undefined>(undefined);

	const STATUS_TABS = [
		{ id: 'all', label: 'All' },
		{ id: 'returned', label: 'Returned' },
		{ id: 'approved', label: 'Approved' },
		{ id: 'rejected', label: 'Rejected' },
		{ id: 'pending_second_pass', label: 'Pending 2nd pass' }
	];

	const STATUS_META: Record<
		CompletedReviewStatus,
		{ label: string; short: string; tone: 'warn' | 'ok' | 'danger' | 'info' }
	> = {
		returned: { label: 'Returned for changes', short: 'Returned', tone: 'warn' },
		approved: { label: 'Approved', short: 'Approved', tone: 'ok' },
		rejected: { label: 'Rejected', short: 'Rejected', tone: 'danger' },
		pending_second_pass: { label: 'Pending 2nd pass', short: 'Pending 2nd', tone: 'info' }
	};

	const SEVERITY_LABEL = {
		low: 'Low',
		medium: 'Medium',
		high: 'High'
	} as const;

	function applyTheme(next: 'light' | 'dark', persist = true) {
		theme = next;
		if (browser) {
			document.documentElement.setAttribute('data-theme', next);
			if (persist) {
				try {
					localStorage.setItem('urtk-theme', next);
				} catch {
					// ignore storage errors
				}
			}
		}
	}

	let hydrated = false;
	let prevStatusFilter: typeof statusFilter | null = null;
	onMount(() => {
		tzOffset = new Date().getTimezoneOffset();

		const saved = (() => {
			try {
				return localStorage.getItem('urtk-theme');
			} catch {
				return null;
			}
		})();
		if (saved === 'dark' || saved === 'light') {
			applyTheme(saved, false);
		} else if (window.matchMedia('(prefers-color-scheme: dark)').matches) {
			applyTheme('dark', false);
		} else {
			applyTheme('light', false);
		}

		const sp = page.url.searchParams;
		const k = sp.get('kind');
		if (k === 'hardware' || k === 'software') kindFilter = k;
		const st = sp.get('status');
		if (
			st === 'returned' ||
			st === 'approved' ||
			st === 'rejected' ||
			st === 'pending_second_pass'
		) {
			statusFilter = st;
		}
		const prefs = loadPreferences();
		const ord = sp.get('order');
		if (ord === 'oldest' || ord === 'newest') dayOrder = ord;
		else dayOrder = prefs.completedDayOrder;
		const q = sp.get('q');
		if (q) searchQuery = q;
		const lim = Number(sp.get('limit'));
		if (lim === 15 || lim === 25 || lim === 50) pageSize = lim;
		else pageSize = prefs.queuePageSize;
		const pg = Number(sp.get('page'));
		if (Number.isInteger(pg) && pg > 0) currentPage = pg;
		prevStatusFilter = statusFilter;
		hydrated = true;
	});

	$effect(() => {
		const cur = statusFilter;
		if (!hydrated || cur === prevStatusFilter) return;
		prevStatusFilter = cur;
		currentPage = 1;
		syncUrl();
	});

	function syncUrl() {
		if (!browser) return;
		const sp = new URLSearchParams();
		if (kindFilter !== 'all') sp.set('kind', kindFilter);
		if (statusFilter !== 'all') sp.set('status', statusFilter);
		if (dayOrder !== 'newest') sp.set('order', dayOrder);
		if (searchQuery.trim()) sp.set('q', searchQuery.trim());
		if (pageSize !== 25) sp.set('limit', String(pageSize));
		if (currentPage > 1) sp.set('page', String(currentPage));
		const qs = sp.toString();
		goto(qs ? `/completed?${qs}` : '/completed', {
			replaceState: true,
			keepFocus: true,
			noScroll: true
		});
	}

	function setKind(next: 'all' | ProjectKind) {
		kindFilter = next;
		currentPage = 1;
		syncUrl();
	}

	function toggleStatusKpi(target: CompletedReviewStatus) {
		statusFilter = statusFilter === target ? 'all' : target;
		currentPage = 1;
		syncUrl();
	}

	function toggleDayOrder() {
		dayOrder = dayOrder === 'newest' ? 'oldest' : 'newest';
		currentPage = 1;
		syncUrl();
	}

	function resetFilters() {
		searchQuery = '';
		kindFilter = 'all';
		statusFilter = 'all';
		currentPage = 1;
		syncUrl();
	}

	// SWR cache: paint cached rows instantly on frame 0 while live completed reviews stream in.
	interface CompletedStreamPayload {
		items: CompletedReviewItem[];
		completedError: string | null;
		source: string;
		database: { configured: boolean; connected: boolean; error?: string };
	}
	const COMPLETED_CACHE_KEY = 'completed';
	const cachedCompleted = browser ? readClientCache<CompletedStreamPayload>(COMPLETED_CACHE_KEY) : null;

	let allItems = $state<CompletedReviewItem[]>(cachedCompleted?.data.items ?? []);
	let completedError = $state<string | null>(cachedCompleted?.data.completedError ?? null);
	let completedDatabaseOverride = $state<{ configured: boolean; connected: boolean; error?: string } | null>(
		cachedCompleted?.data.database ?? null
	);
	let completedDatabase = $derived(
		completedDatabaseOverride ?? {
			configured: Boolean(data.databaseConfigured),
			connected: Boolean(data.databaseConfigured)
		}
	);
	let completedLoading = $state(!cachedCompleted);
	let completedSyncing = $state(true);

	$effect(() => {
		const promise = data.streamedCompleted;
		let alive = true;
		completedSyncing = true;
		promise
			.then((payload) => {
				if (!alive) return;
				allItems = payload.items ?? [];
				completedError = payload.completedError ?? null;
				completedDatabaseOverride = payload.database;
				completedLoading = false;
				completedSyncing = false;
				writeClientCache(COMPLETED_CACHE_KEY, payload);
			})
			.catch((err) => {
				if (!alive) return;
				if (!allItems.length) {
					completedError = err instanceof Error ? err.message : 'Failed to load completed reviews';
				}
				completedLoading = false;
				completedSyncing = false;
			});
		return () => {
			alive = false;
		};
	});

	let stats = $derived.by(() => {
		let returned = 0;
		let approved = 0;
		let rejected = 0;
		let pendingSecond = 0;
		for (const item of allItems) {
			if (item.status === 'returned') returned++;
			else if (item.status === 'approved') approved++;
			else if (item.status === 'rejected') rejected++;
			else if (item.status === 'pending_second_pass') pendingSecond++;
		}
		return { total: allItems.length, returned, approved, rejected, pendingSecond };
	});

	let filteredItems = $derived.by(() => {
		const q = searchQuery.trim().toLowerCase();
		const list = allItems.filter((item) => {
			if (kindFilter !== 'all' && item.kind !== kindFilter) return false;
			if (statusFilter !== 'all' && item.status !== statusFilter) return false;
			if (q) {
				const hay = `${item.projectName} ${item.makerName} ${item.reviewerName} ${item.secondPassReviewerName ?? ''} ${item.note ?? ''} ${item.id} ${item.shipId ?? ''} ${item.kind}`.toLowerCase();
				if (!hay.includes(q)) return false;
			}
			return true;
		});

		// Schwartzian transform: compute day bucket + timestamp once per item instead of O(N log N).
		return list
			.map((item) => ({
				item,
				bucket: toLocalDayBucket(item.completedAt, tzOffset),
				ts: Date.parse(item.completedAt) || 0
			}))
			.sort((a, b) => {
				if (a.bucket !== b.bucket) return b.bucket.localeCompare(a.bucket);
				return dayOrder === 'newest' ? b.ts - a.ts : a.ts - b.ts;
			})
			.map((x) => x.item);
	});

	let totalPages = $derived(Math.max(1, Math.ceil(filteredItems.length / pageSize)));
	let safePage = $derived(Math.min(currentPage, totalPages));
	let pageStart = $derived((safePage - 1) * pageSize);
	let pagedItems = $derived(filteredItems.slice(pageStart, pageStart + pageSize));

	let todayBucket = $derived(toLocalDayBucket(new Date().toISOString(), tzOffset));
	let yesterdayBucket = $derived(
		toLocalDayBucket(new Date(Date.now() - 86_400_000).toISOString(), tzOffset)
	);

	function formatFriendlyDateHeading(dayBucket: string): string {
		const [y, m, d] = dayBucket.split('-').map(Number);
		if (!y || !m || !d) return dayBucket;
		const dt = new Date(Date.UTC(y, m - 1, d));
		const shortDate = dt.toLocaleDateString('en-US', {
			timeZone: 'UTC',
			month: 'short',
			day: 'numeric'
		});
		if (dayBucket === todayBucket) return `Today · ${shortDate}`;
		if (dayBucket === yesterdayBucket) return `Yesterday · ${shortDate}`;
		return dt.toLocaleDateString('en-US', {
			timeZone: 'UTC',
			weekday: 'short',
			month: 'short',
			day: 'numeric',
			year: y !== Number(todayBucket.slice(0, 4)) ? 'numeric' : undefined
		});
	}

	type DayGroup = {
		key: string;
		bucket: string;
		label: string;
		items: CompletedReviewItem[];
		counts: Record<CompletedReviewStatus, number>;
	};

	let dayGroups = $derived.by((): DayGroup[] => {
		const groups: DayGroup[] = [];
		for (const item of pagedItems) {
			const bucket = toLocalDayBucket(item.completedAt, tzOffset);
			let grp = groups[groups.length - 1];
			if (!grp || grp.bucket !== bucket) {
				grp = {
					key: `day-${bucket}`,
					bucket,
					label: formatFriendlyDateHeading(bucket),
					items: [],
					counts: {
						returned: 0,
						approved: 0,
						rejected: 0,
						pending_second_pass: 0
					}
				};
				groups.push(grp);
			}
			grp.items.push(item);
			grp.counts[item.status]++;
		}
		return groups;
	});

	let hasActiveFilters = $derived(
		Boolean(searchQuery.trim()) || kindFilter !== 'all' || statusFilter !== 'all'
	);

	function goToPage(p: number) {
		const clamped = Math.max(1, Math.min(totalPages, p));
		if (clamped === currentPage) return;
		currentPage = clamped;
		syncUrl();
		if (browser) {
			document.querySelector('.c-scroll')?.scrollTo({ top: 0, behavior: 'smooth' });
		}
	}

	function visiblePages(current: number, total: number): Array<number | 'ellipsis'> {
		if (total <= 7) return Array.from({ length: total }, (_, i) => i + 1);
		const out: Array<number | 'ellipsis'> = [1];
		const start = Math.max(2, current - 1);
		const end = Math.min(total - 1, current + 1);
		if (start > 2) out.push('ellipsis');
		for (let i = start; i <= end; i++) out.push(i);
		if (end < total - 1) out.push('ellipsis');
		out.push(total);
		return out;
	}

	function formatShortTime(iso: string): string {
		const d = new Date(iso);
		if (!Number.isFinite(d.getTime())) return '';
		return d.toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit' });
	}

	function formatFullDateTime(iso: string): string {
		const d = new Date(iso);
		if (!Number.isFinite(d.getTime())) return '';
		return d.toLocaleString('en-US', {
			month: 'short',
			day: 'numeric',
			year: 'numeric',
			hour: 'numeric',
			minute: '2-digit'
		});
	}

	function formatHoursShort(hours: number | undefined): string {
		if (!hours || !Number.isFinite(hours) || hours <= 0) return '';
		const totalMins = Math.round(hours * 60);
		const h = Math.floor(totalMins / 60);
		const m = totalMins % 60;
		if (m === 0) return `${h}h`;
		if (h === 0) return `${m}m`;
		return `${h}h ${m}m`;
	}

	function initials(name: string): string {
		const parts = name.trim().split(/\s+/).filter(Boolean);
		if (parts.length === 0) return '?';
		if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
		return `${parts[0][0]}${parts[parts.length - 1][0]}`.toUpperCase();
	}

	function reviewHref(item: CompletedReviewItem): string {
		return `/completed/${encodeURIComponent(item.shipId ?? item.id)}`;
	}
</script>

<svelte:head>
	<title>Completed Reviews — URTK</title>
</svelte:head>

<div class="c-shell">
	<header class="c-topbar" data-search-expanded={searchExpanded || undefined}>
		<div class="c-top-left">
			<BrandMark />
			<span class="c-crumb-sep" aria-hidden="true">/</span>
			<span class="c-crumb">Completed</span>
			{#if data.usingMock}
				<span class="c-conn is-mock" title="Using offline mock completed reviews (URTK_USE_MOCK=1)">Demo</span>
			{:else if !completedDatabase.configured}
				<span class="c-conn is-off" title="Set URTK_CONNECTOR in apps/standalone/.env">No DB</span>
			{:else if !completedDatabase.connected || completedError}
				<span class="c-conn is-err" title={completedError || completedDatabase.error || 'Database unreachable'}>Offline</span>
			{:else if completedSyncing && !completedLoading}
				<span class="c-conn is-live" title="Refreshing live completed reviews">Syncing…</span>
			{:else}
				<span class="c-conn is-live" title="Connected to host database (read-only)">Live</span>
			{/if}
		</div>

		<nav class="c-top-nav" aria-label="Workspace navigation">
			<GlobalSearch mode="compact" config={yswsConfig.search} onexpandchange={(expanded) => (searchExpanded = expanded)} />
			<button
				type="button"
				class="c-icon-btn t-press"
				onclick={() => applyTheme(theme === 'light' ? 'dark' : 'light')}
				title={theme === 'light' ? 'Switch to dark mode' : 'Switch to light mode'}
				aria-label="Toggle color theme"
			>
				{#if theme === 'light'}
					<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 3a6 6 0 0 0 9 9 9 9 0 1 1-9-9Z"/></svg>
				{:else}
					<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="12" cy="12" r="4"/><path d="M12 2v2M12 20v2M4.93 4.93l1.41 1.41M17.66 17.66l1.41 1.41M2 12h2M20 12h2M6.34 17.66l-1.41 1.41M19.07 4.93l-1.41 1.41"/></svg>
				{/if}
			</button>
			{#if data.reviewerName}
				<a class="c-me" href="/settings" title="{data.reviewerName} — Settings" aria-label="Open settings">
					{#if data.reviewerAvatarUrl}
						<img src={data.reviewerAvatarUrl} alt={data.reviewerName} width="28" height="28" decoding="async" />
					{:else}
						{initials(data.reviewerName)}
					{/if}
				</a>
			{/if}
		</nav>
	</header>

	<div class="c-frame">
		<div class="c-scroll">
			<div class="c-inner">
				<!-- Title row + corner-watermark KPI strip for all 4 outcomes -->
				<div class="c-page-head">
					<div class="c-head-left">
						<h1>Completed Reviews</h1>
						<p class="c-head-sub">Grouped by date · ordered by finish time · approved requires 2nd pass</p>
					</div>

					<div class="c-kpi-strip" data-tour="c-kpis" aria-label="Completed review totals">
						<button
							type="button"
							class="c-kpi-cell tone-returned t-press"
							class:is-selected={statusFilter === 'returned'}
							onclick={() => toggleStatusKpi('returned')}
							title="Filter returned for changes"
						>
							<span class="c-kpi-lbl">Returned</span>
							<strong class="c-kpi-val num"><RollNumber value={stats.returned} /></strong>
							<svg class="c-kpi-wm" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><polyline points="9 14 4 9 9 4"/><path d="M20 20v-7a4 4 0 0 0-4-4H4"/></svg>
						</button>

						<button
							type="button"
							class="c-kpi-cell tone-approved t-press"
							class:is-selected={statusFilter === 'approved'}
							onclick={() => toggleStatusKpi('approved')}
							title="Filter approved (2nd pass complete only)"
						>
							<span class="c-kpi-lbl">Approved</span>
							<strong class="c-kpi-val num"><RollNumber value={stats.approved} /></strong>
							<svg class="c-kpi-wm" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M22 11.08V12a10 10 0 1 1-5.93-9.14"/><polyline points="22 4 12 14.01 9 11.01"/></svg>
						</button>

						<button
							type="button"
							class="c-kpi-cell tone-rejected t-press"
							class:is-selected={statusFilter === 'rejected'}
							onclick={() => toggleStatusKpi('rejected')}
							title="Filter rejected"
						>
							<span class="c-kpi-lbl">Rejected</span>
							<strong class="c-kpi-val num"><RollNumber value={stats.rejected} /></strong>
							<svg class="c-kpi-wm" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="12" cy="12" r="10"/><path d="m15 9-6 6M9 9l6 6"/></svg>
						</button>

						<button
							type="button"
							class="c-kpi-cell tone-pending t-press"
							class:is-selected={statusFilter === 'pending_second_pass'}
							onclick={() => toggleStatusKpi('pending_second_pass')}
							title="Filter cleared 1st pass, pending 2nd pass"
						>
							<span class="c-kpi-lbl">Pending 2nd</span>
							<strong class="c-kpi-val num"><RollNumber value={stats.pendingSecond} /></strong>
							<svg class="c-kpi-wm" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><polygon points="12 2 2 7 12 12 22 7 12 2"/><polyline points="2 17 12 22 22 17"/><polyline points="2 12 12 17 22 12"/></svg>
						</button>
					</div>
				</div>

				<!-- Click-and-drag PillSwitcher tabs + compact filter controls -->
				<div class="c-toolbar" data-tour="c-toolbar">
					<PillSwitcher options={STATUS_TABS} bind:value={statusFilter} ariaLabel="Filter by review status" />

					<div class="c-toolbar-right">
						<div class="c-search">
							<svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="11" cy="11" r="8"/><path d="m21 21-4.3-4.3"/></svg>
							<input
								type="search"
								data-page-search
								bind:value={searchQuery}
								oninput={() => {
									currentPage = 1;
									syncUrl();
								}}
								placeholder="Search…"
								aria-label="Search completed reviews"
							/>
							{#if !searchQuery}
								<span class="c-search-kbd"><PageSearchKbd /></span>
							{/if}
						</div>

						<div class="c-select-wrap">
							<select
								value={kindFilter}
								onchange={(e) => setKind((e.currentTarget as HTMLSelectElement).value as 'all' | ProjectKind)}
								aria-label="Filter by project type"
							>
								<option value="all">All types</option>
								<option value="hardware">Hardware</option>
								<option value="software">Software</option>
							</select>
							<svg class="c-caret" width="11" height="11" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="m6 9 6 6 6-6"/></svg>
						</div>

						<button
							type="button"
							class="c-order-btn t-press"
							onclick={toggleDayOrder}
							title="Toggle completion time order within each date"
							aria-label="Toggle order within each date"
						>
							<svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
								{#if dayOrder === 'newest'}
									<path d="m3 8 4-4 4 4"/><path d="M7 4v16"/><path d="m21 16-4 4-4-4"/><path d="M17 20V4"/>
								{:else}
									<path d="m3 16 4 4 4-4"/><path d="M7 20V4"/><path d="m21 8-4-4-4 4"/><path d="M17 4v16"/>
								{/if}
							</svg>
							<span>{dayOrder === 'newest' ? 'Latest finished' : 'Earliest finished'}</span>
						</button>
					</div>
				</div>

				<!-- Reusable status badge snippet with icon -->
				{#snippet statusBadge(item: CompletedReviewItem)}
					{@const meta = STATUS_META[item.status]}
					<div class="c-badge-stack">
						<div class="c-badge-line">
							<span
								class="c-status-badge"
								class:is-warn={meta.tone === 'warn'}
								class:is-ok={meta.tone === 'ok'}
								class:is-danger={meta.tone === 'danger'}
								class:is-info={meta.tone === 'info'}
							>
								{#if item.status === 'returned'}
									<svg width="11" height="11" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.3" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><polyline points="9 14 4 9 9 4"/><path d="M20 20v-7a4 4 0 0 0-4-4H4"/></svg>
								{:else if item.status === 'approved'}
									<svg width="11" height="11" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><polyline points="20 6 9 17 4 12"/></svg>
								{:else if item.status === 'rejected'}
									<svg width="11" height="11" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.3" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="12" cy="12" r="9"/><path d="m15 9-6 6M9 9l6 6"/></svg>
								{:else}
									<svg width="11" height="11" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><polygon points="12 2 2 7 12 12 22 7 12 2"/><polyline points="2 17 12 22 22 17"/><polyline points="2 12 12 17 22 12"/></svg>
								{/if}
								<span>{meta.label}</span>
							</span>

							{#if item.status === 'returned' && item.returnSeverity}
								<span
									class="c-sev-pill"
									class:is-low={item.returnSeverity === 'low'}
									class:is-med={item.returnSeverity === 'medium'}
									class:is-high={item.returnSeverity === 'high'}
								>
									{SEVERITY_LABEL[item.returnSeverity]}
								</span>
							{/if}

							{#if item.status === 'approved'}
								<span class="c-pass-pill" title="Approved after completing 2nd pass review">
									2nd pass complete
								</span>
							{/if}
						</div>
					</div>
				{/snippet}

				<!-- Reusable completed review row -->
				{#snippet renderRow(item: CompletedReviewItem, indexInDay: number)}
					{@const showCover = Boolean(item.coverImageUrl && !failedCovers[item.id])}
					{@const hoursLabel =
						item.status === 'approved' && item.approvedHours
							? `${formatHoursShort(item.approvedHours)} approved`
							: item.hoursLogged
								? `${formatHoursShort(item.hoursLogged)} logged`
								: ''}
					<a class="c-item" href={reviewHref(item)}>
						<div class="c-row-left">
							<span class="c-order-idx num" title="Review #{indexInDay + 1} on this day ({dayOrder === 'newest' ? 'latest first' : 'earliest first'})">
								{indexInDay + 1}
							</span>

							<div class="c-thumb" class:is-hw={item.kind === 'hardware'} class:is-sw={item.kind === 'software'}>
								{#if showCover}
									<img
										src={item.coverImageUrl}
										alt=""
										width="80"
										height="45"
										loading="lazy"
										decoding="async"
										onerror={() => {
											failedCovers = { ...failedCovers, [item.id]: true };
										}}
									/>
								{:else if item.kind === 'hardware'}
									<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="6" y="6" width="12" height="12" rx="2"/><rect x="9" y="9" width="6" height="6" rx="1"/><path d="M9 1v3M15 1v3M9 20v3M15 20v3M20 9h3M20 14h3M1 9h3M1 14h3"/></svg>
								{:else}
									<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><polyline points="4 17 10 11 4 5"/><line x1="12" x2="20" y1="19" y2="19"/></svg>
								{/if}
							</div>

							<div class="c-proj-info">
								<div class="c-proj-top">
									<span class="c-proj-name">{item.projectName}</span>
									<span class="c-meta-pill">{item.kind === 'hardware' ? 'HW' : 'SW'}</span>
									{#if item.tier}
										<span class="c-meta-pill num">T{item.tier}</span>
									{/if}
								</div>

								<div class="c-proj-sub">
									<span class="c-person-inline">
										{#if item.makerAvatarUrl}
											<img class="c-avatar" src={item.makerAvatarUrl} alt="" width="16" height="16" loading="lazy" decoding="async" />
										{:else}
											<span class="c-avatar c-avatar-init" aria-hidden="true">{initials(item.makerName)}</span>
										{/if}
										<span class="c-maker-name">{item.makerName}</span>
									</span>

									<span class="c-sub-dot" aria-hidden="true">·</span>

									<span class="c-person-inline" title="Main (1st pass) reviewer: {item.reviewerName}">
										{#if item.reviewerAvatarUrl}
											<img class="c-avatar is-rev" src={item.reviewerAvatarUrl} alt="" width="16" height="16" loading="lazy" decoding="async" />
										{:else}
											<span class="c-avatar c-avatar-rev" aria-hidden="true">{initials(item.reviewerName)}</span>
										{/if}
										<span class="c-rev-name">{item.reviewerName}</span>
									</span>

									{#if item.secondPassReviewerName && item.secondPassReviewerName !== item.reviewerName}
										<span class="c-sub-dot" aria-hidden="true">·</span>
										<span class="c-sp-inline" title="2nd-pass QA reviewer: {item.secondPassReviewerName}">
											2nd: {item.secondPassReviewerName}
										</span>
									{/if}

									{#if hoursLabel}
										<span class="c-sub-dot" aria-hidden="true">·</span>
										<span class="c-hours-inline num">{hoursLabel}</span>
									{/if}
								</div>

								{#if item.note}
									<p class="c-note" title={item.note}>{item.note}</p>
								{/if}
							</div>
						</div>

						<div class="c-row-right">
							{@render statusBadge(item)}

							<div class="c-time-col num" title="Finished {formatFullDateTime(item.completedAt)}">
								<span class="c-time-val">{formatShortTime(item.completedAt)}</span>
								<span class="c-time-sub">
									{item.status === 'pending_second_pass' ? '1st pass' : 'Finished'}
								</span>
							</div>

							<svg class="c-chev" width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="m9 18 6-6-6-6"/></svg>
						</div>
					</a>
				{/snippet}

				<!-- Date-grouped nested tray cards (renders skeleton instantly while streaming) -->
				{#if completedLoading}
					<SkeletonRows groups={2} rowsPerGroup={5} showOrderIndex={true} />
				{:else if dayGroups.length === 0}
					<section class="c-tray">
						<div class="c-empty">
							{#if !completedDatabase.configured && !data.usingMock}
								<h2>No database connected</h2>
								<p>
									Set <code>URTK_CONNECTOR</code> in <code>apps/standalone/.env</code> to load live completed reviews from your host connector, or run with <code>URTK_USE_MOCK=1</code> for sample data
								</p>
							{:else if completedError}
								<h2>Can't reach PostgreSQL</h2>
								<p>{completedError}</p>
							{:else if allItems.length === 0}
								<h2>No completed reviews yet</h2>
								<p>Finished reviews (returned, 2nd-pass approved, rejected, or awaiting 2nd pass) will appear here grouped by date</p>
							{:else}
								<h2>No results</h2>
								<p>No completed reviews match the current search or filters</p>
								{#if hasActiveFilters}
									<button type="button" class="c-btn-ghost t-press" onclick={resetFilters}>Clear filters</button>
								{/if}
							{/if}
						</div>
					</section>
				{:else}
					<div class="c-cards">
						{#each dayGroups as group (group.key)}
							<section class="c-tray" aria-label={group.label}>
								<div class="c-tray-head">
									<div class="c-tray-title">
										<h2>{group.label}</h2>
										<span class="c-tray-count num">
											{group.items.length} {group.items.length === 1 ? 'review' : 'reviews'}
										</span>
									</div>

									<div class="c-day-summary" aria-label="Status breakdown for {group.label}">
										{#if group.counts.approved > 0}
											<span class="c-dot-chip is-ok num">
												<span class="c-mini-dot"></span>{group.counts.approved} approved
											</span>
										{/if}
										{#if group.counts.returned > 0}
											<span class="c-dot-chip is-warn num">
												<span class="c-mini-dot"></span>{group.counts.returned} returned
											</span>
										{/if}
										{#if group.counts.pending_second_pass > 0}
											<span class="c-dot-chip is-info num">
												<span class="c-mini-dot"></span>{group.counts.pending_second_pass} pending 2nd
											</span>
										{/if}
										{#if group.counts.rejected > 0}
											<span class="c-dot-chip is-danger num">
												<span class="c-mini-dot"></span>{group.counts.rejected} rejected
											</span>
										{/if}
									</div>
								</div>

								<div class="c-tray-body">
									{#each group.items as item, idx (item.id)}
										{@render renderRow(item, idx)}
									{/each}
								</div>
							</section>
						{/each}
					</div>

					<!-- Nested pagination footer -->
					<div class="c-footer-tray">
						<footer class="c-footer">
							<span class="c-foot-text num">
								Showing <strong>{pageStart + 1}–{Math.min(pageStart + pageSize, filteredItems.length)}</strong> of <strong>{filteredItems.length}</strong>
							</span>

							<div class="c-pager" role="navigation" aria-label="Pagination">
								<button
									type="button"
									class="c-pg-btn t-press"
									disabled={safePage <= 1}
									onclick={() => goToPage(safePage - 1)}
								>
									Previous
								</button>
								{#each visiblePages(safePage, totalPages) as p, i (i)}
									{#if p === 'ellipsis'}
										<span class="c-pg-dots">…</span>
									{:else}
										<button
											type="button"
											class="c-pg-btn num t-press"
											class:active={p === safePage}
											onclick={() => goToPage(p)}
										>
											{p}
										</button>
									{/if}
								{/each}
								<button
									type="button"
									class="c-pg-btn t-press"
									disabled={safePage >= totalPages}
									onclick={() => goToPage(safePage + 1)}
								>
									Next
								</button>
							</div>

							<label class="c-limit">
								<span>Per page</span>
								<div class="c-select-wrap is-compact">
									<select
										bind:value={pageSize}
										onchange={() => {
											currentPage = 1;
											syncUrl();
										}}
									>
										<option value={15}>15</option>
										<option value={25}>25</option>
										<option value={50}>50</option>
									</select>
									<svg class="c-caret" width="10" height="10" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="m6 9 6 6 6-6"/></svg>
								</div>
							</label>
						</footer>
					</div>
				{/if}
			</div>
		</div>
	</div>
</div>

<style>
	.c-shell {
		height: 100vh;
		display: flex;
		flex-direction: column;
		background: var(--color-tray);
		color: var(--color-fg);
		overflow: hidden;
		font-family: var(--font-sans);
	}
	.c-topbar {
		height: 48px;
		padding: 0 16px;
		display: flex;
		align-items: center;
		justify-content: space-between;
		gap: 12px;
		flex-shrink: 0;
	}
	.c-top-left {
		display: flex;
		align-items: center;
		gap: 8px;
	}
	.c-crumb-sep {
		color: var(--color-fg-faint);
		font-size: 13px;
	}
	.c-crumb {
		font-size: 13px;
		font-weight: 500;
		color: var(--color-fg-muted);
	}
	.c-conn {
		margin-left: 4px;
		font-size: 10.5px;
		font-weight: 600;
		padding: 2px 7px;
		border-radius: var(--r-pill);
		background: var(--color-surface);
		border: 1px solid var(--color-border);
		color: var(--color-fg-muted);
	}
	.c-conn.is-live {
		color: var(--color-ok-text);
		background: var(--color-ok-soft);
		border-color: transparent;
	}
	:global([data-theme='dark']) .c-conn.is-live {
		color: #86efac;
		background: color-mix(in srgb, #22c55e 16%, transparent);
	}
	.c-conn.is-mock {
		color: var(--color-info-text);
		background: var(--color-info-soft);
		border-color: transparent;
	}
	:global([data-theme='dark']) .c-conn.is-mock {
		color: #a5b4fc;
		background: color-mix(in srgb, #6366f1 18%, transparent);
	}
	.c-conn.is-err {
		color: var(--color-danger-text);
		background: var(--color-danger-soft);
		border-color: transparent;
	}
	.c-top-nav {
		display: flex;
		align-items: center;
		gap: 4px;
	}
	.c-icon-btn {
		margin-left: 4px;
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
	.c-icon-btn:hover {
		color: var(--color-fg);
	}
	.c-me {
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
	.c-me:hover {
		border-color: var(--color-border-strong);
		color: var(--color-fg);
	}
	.c-me img {
		width: 100%;
		height: 100%;
		object-fit: cover;
	}

	.c-frame {
		flex: 1;
		min-height: 0;
		padding: 0 8px 8px;
		display: flex;
	}
	.c-scroll {
		flex: 1;
		min-height: 0;
		overflow-y: auto;
		background: var(--color-bg);
		border: 1px solid var(--color-frame-border);
		border-radius: 14px;
	}
	.c-inner {
		max-width: 960px;
		margin: 0 auto;
		padding: 26px 24px 96px;
		display: flex;
		flex-direction: column;
		gap: 16px;
	}

	/* Title row + nested KPI strip with corner watermarks */
	.c-page-head {
		display: flex;
		align-items: center;
		justify-content: space-between;
		flex-wrap: wrap;
		gap: 14px;
	}
	.c-head-left {
		display: flex;
		flex-direction: column;
		gap: 2px;
	}
	.c-page-head h1 {
		margin: 0;
		font-family: var(--font-display);
		font-size: 22px;
		font-weight: 700;
		letter-spacing: -0.025em;
		line-height: 1.2;
		color: var(--color-fg);
	}
	.c-head-sub {
		margin: 0;
		font-size: 12.5px;
		color: var(--color-fg-muted);
	}
	.c-kpi-strip {
		display: inline-flex;
		align-items: stretch;
		background: var(--color-surface-2);
		border: 1px solid var(--color-border-strong);
		border-radius: 13px;
		padding: 4px;
		gap: 4px;
		flex-wrap: wrap;
	}
	.c-kpi-cell {
		position: relative;
		overflow: hidden;
		background: var(--color-surface);
		border: 1px solid var(--color-border);
		border-radius: 10px;
		padding: 9px 14px 10px;
		min-width: 112px;
		display: flex;
		flex-direction: column;
		align-items: flex-start;
		justify-content: space-between;
		gap: 4px;
		text-align: left;
		cursor: pointer;
		transition: border-color 140ms ease, box-shadow 140ms ease;
	}
	.c-kpi-cell:hover {
		border-color: var(--color-border-strong);
	}
	.c-kpi-cell.is-selected {
		border-color: var(--color-fg);
		box-shadow: 0 0 0 1px var(--color-fg);
	}
	.c-kpi-cell.tone-returned {
		background: radial-gradient(circle at 95% 100%, color-mix(in srgb, #f59e0b 12%, transparent) 0%, var(--color-surface) 72%);
	}
	.c-kpi-cell.tone-approved {
		background: radial-gradient(circle at 95% 100%, color-mix(in srgb, #22c55e 12%, transparent) 0%, var(--color-surface) 72%);
	}
	.c-kpi-cell.tone-rejected {
		background: radial-gradient(circle at 95% 100%, color-mix(in srgb, #f43f5e 13%, transparent) 0%, var(--color-surface) 72%);
	}
	.c-kpi-cell.tone-pending {
		background: radial-gradient(circle at 95% 100%, color-mix(in srgb, #6366f1 12%, transparent) 0%, var(--color-surface) 72%);
	}
	:global([data-theme='dark']) .c-kpi-cell.tone-returned {
		background: radial-gradient(circle at 95% 100%, color-mix(in srgb, #f59e0b 18%, transparent) 0%, var(--color-surface) 75%);
	}
	:global([data-theme='dark']) .c-kpi-cell.tone-approved {
		background: radial-gradient(circle at 95% 100%, color-mix(in srgb, #22c55e 17%, transparent) 0%, var(--color-surface) 75%);
	}
	:global([data-theme='dark']) .c-kpi-cell.tone-rejected {
		background: radial-gradient(circle at 95% 100%, color-mix(in srgb, #f43f5e 20%, transparent) 0%, var(--color-surface) 75%);
	}
	:global([data-theme='dark']) .c-kpi-cell.tone-pending {
		background: radial-gradient(circle at 95% 100%, color-mix(in srgb, #6366f1 20%, transparent) 0%, var(--color-surface) 75%);
	}
	.c-kpi-wm {
		position: absolute;
		right: -5px;
		bottom: -7px;
		width: 40px;
		height: 40px;
		transform: rotate(-10deg);
		opacity: 0.14;
		pointer-events: none;
		z-index: 0;
	}
	.c-kpi-cell.tone-returned .c-kpi-wm {
		color: #d97706;
	}
	.c-kpi-cell.tone-approved .c-kpi-wm {
		color: #16a34a;
	}
	.c-kpi-cell.tone-rejected .c-kpi-wm {
		color: #e11d48;
	}
	.c-kpi-cell.tone-pending .c-kpi-wm {
		color: #6366f1;
	}
	:global([data-theme='dark']) .c-kpi-wm {
		opacity: 0.22;
	}
	.c-kpi-lbl {
		position: relative;
		z-index: 1;
		font-size: 9.5px;
		font-weight: 600;
		text-transform: uppercase;
		letter-spacing: 0.045em;
		line-height: 1.2;
		color: var(--color-fg-muted);
		white-space: nowrap;
	}
	.c-kpi-val {
		position: relative;
		z-index: 1;
		font-family: var(--font-display);
		font-size: 22px;
		font-weight: 700;
		letter-spacing: -0.025em;
		line-height: 1.08;
		color: var(--color-fg);
		white-space: nowrap;
		margin-top: auto;
	}

	/* Toolbar */
	.c-toolbar {
		display: flex;
		align-items: center;
		justify-content: space-between;
		flex-wrap: wrap;
		gap: 10px;
	}
	.c-toolbar-right {
		display: flex;
		align-items: center;
		gap: 8px;
		margin-left: auto;
		flex-wrap: wrap;
	}
	.c-search {
		width: 210px;
		height: 34px;
		padding: 0 11px;
		border-radius: var(--r-pill);
		background: var(--color-surface);
		border: 1px solid var(--color-frame-border);
		box-shadow: var(--shadow-xs);
		display: flex;
		align-items: center;
		gap: 7px;
		color: var(--color-fg-faint);
	}
	.c-search:focus-within {
		border-color: var(--color-border-strong);
		color: var(--color-fg-muted);
	}
	.c-search input {
		flex: 1;
		min-width: 0;
		border: 0;
		outline: 0;
		background: transparent;
		color: var(--color-fg);
		font-size: 12.5px;
		font-family: var(--font-sans);
	}
	.c-search input::placeholder {
		color: var(--color-fg-faint);
	}
	.c-search-kbd {
		display: inline-flex;
		flex-shrink: 0;
		pointer-events: none;
	}
	.c-search:focus-within .c-search-kbd {
		display: none;
	}
	.c-select-wrap {
		position: relative;
		display: inline-flex;
		align-items: center;
	}
	.c-select-wrap select {
		-webkit-appearance: none;
		-moz-appearance: none;
		appearance: none;
		background-image: none;
		line-height: 1;
		height: 34px;
		padding: 0 26px 0 11px;
		border-radius: var(--r-pill);
		border: 1px solid var(--color-frame-border);
		background-color: var(--color-surface);
		color: var(--color-fg);
		font-family: var(--font-sans);
		font-size: 12px;
		font-weight: 500;
		box-shadow: var(--shadow-xs);
		cursor: pointer;
	}
	.c-select-wrap select::-ms-expand {
		display: none;
	}
	.c-select-wrap.is-compact select {
		height: 28px;
		padding: 0 22px 0 9px;
	}
	.c-caret {
		position: absolute;
		right: 9px;
		top: 50%;
		transform: translateY(-50%);
		color: var(--color-fg-faint);
		pointer-events: none;
	}
	.c-order-btn {
		height: 34px;
		padding: 0 11px;
		border-radius: var(--r-pill);
		border: 1px solid var(--color-frame-border);
		background: var(--color-surface);
		color: var(--color-fg-2);
		font-size: 12px;
		font-weight: 500;
		box-shadow: var(--shadow-xs);
		display: inline-flex;
		align-items: center;
		gap: 6px;
		cursor: pointer;
		white-space: nowrap;
	}
	.c-order-btn:hover {
		color: var(--color-fg);
		border-color: var(--color-border-strong);
	}

	/* Nested tray cards */
	.c-cards {
		display: flex;
		flex-direction: column;
		gap: 14px;
	}
	.c-tray {
		background: var(--color-surface-2);
		border: 1px solid var(--color-border-strong);
		border-radius: 16px;
		padding: 6px;
	}
	.c-tray-head {
		display: flex;
		align-items: center;
		justify-content: space-between;
		flex-wrap: wrap;
		gap: 8px 12px;
		padding: 7px 12px 9px;
	}
	.c-tray-title {
		display: flex;
		align-items: baseline;
		gap: 8px;
	}
	.c-tray-head h2 {
		margin: 0;
		font-family: var(--font-display);
		font-size: 13.5px;
		font-weight: 700;
		letter-spacing: -0.01em;
		color: var(--color-fg);
	}
	.c-tray-count {
		font-size: 11.5px;
		font-weight: 500;
		color: var(--color-fg-faint);
	}
	.c-day-summary {
		display: flex;
		align-items: center;
		flex-wrap: wrap;
		gap: 6px;
	}
	.c-dot-chip {
		display: inline-flex;
		align-items: center;
		gap: 5px;
		padding: 2px 8px;
		border-radius: var(--r-pill);
		background: var(--color-surface);
		border: 1px solid var(--color-border);
		font-size: 11px;
		font-weight: 600;
		color: var(--color-fg-muted);
		line-height: 1.3;
	}
	.c-mini-dot {
		width: 6px;
		height: 6px;
		border-radius: 50%;
		flex-shrink: 0;
	}
	.c-dot-chip.is-ok .c-mini-dot {
		background: var(--color-ok-dot);
	}
	.c-dot-chip.is-warn .c-mini-dot {
		background: var(--color-warn-dot);
	}
	.c-dot-chip.is-danger .c-mini-dot {
		background: var(--color-danger-dot);
	}
	.c-dot-chip.is-info .c-mini-dot {
		background: var(--color-info-dot);
	}
	.c-tray-body {
		background: var(--color-surface);
		border: 1px solid var(--color-border);
		border-radius: 11px;
		overflow: hidden;
	}

	/* Completed review rows */
	.c-item {
		display: flex;
		align-items: center;
		justify-content: space-between;
		gap: 20px;
		padding: 11px 14px;
		text-decoration: none;
		color: inherit;
		border-bottom: 1px solid var(--color-border);
		transition: background-color 110ms ease;
		content-visibility: auto;
		contain-intrinsic-size: auto 66px;
	}
	.c-item:last-child {
		border-bottom: 0;
	}
	.c-item:hover {
		background: var(--color-surface-2);
	}
	.c-row-left {
		flex: 1;
		min-width: 0;
		display: flex;
		align-items: center;
		gap: 11px;
	}
	.c-order-idx {
		width: 18px;
		font-size: 11px;
		font-weight: 600;
		color: var(--color-fg-faint);
		text-align: center;
		flex-shrink: 0;
	}
	.c-thumb {
		width: 80px;
		aspect-ratio: 16 / 9;
		border-radius: 6px;
		overflow: hidden;
		border: 1px solid var(--color-border-strong);
		background: var(--color-surface-2);
		flex-shrink: 0;
		display: grid;
		place-items: center;
		color: var(--color-fg-faint);
	}
	.c-thumb.is-hw {
		background: color-mix(in srgb, #f59e0b 9%, var(--color-surface-2));
	}
	.c-thumb.is-sw {
		background: color-mix(in srgb, #6366f1 10%, var(--color-surface-2));
	}
	.c-thumb img {
		width: 100%;
		height: 100%;
		object-fit: cover;
		display: block;
	}
	.c-proj-info {
		flex: 1;
		min-width: 0;
		display: flex;
		flex-direction: column;
		gap: 3px;
	}
	.c-proj-top {
		display: flex;
		align-items: center;
		gap: 5px;
		min-width: 0;
	}
	.c-proj-name {
		font-family: var(--font-display);
		font-size: 13.5px;
		font-weight: 600;
		color: var(--color-fg);
		white-space: nowrap;
		overflow: hidden;
		text-overflow: ellipsis;
	}
	.c-meta-pill {
		font-size: 9.5px;
		font-weight: 600;
		padding: 1px 5px;
		border-radius: 4px;
		background: var(--color-surface-2);
		color: var(--color-fg-muted);
		border: 1px solid var(--color-border);
		flex-shrink: 0;
	}
	.c-proj-sub {
		display: flex;
		align-items: center;
		flex-wrap: wrap;
		gap: 5px;
		min-width: 0;
		font-size: 11.5px;
		color: var(--color-fg-muted);
	}
	.c-person-inline {
		display: inline-flex;
		align-items: center;
		gap: 5px;
		flex-shrink: 0;
	}
	.c-avatar {
		width: 16px;
		height: 16px;
		border-radius: 50%;
		object-fit: cover;
		flex-shrink: 0;
	}
	.c-avatar-init {
		display: grid;
		place-items: center;
		background: var(--color-surface-2);
		border: 1px solid var(--color-border-strong);
		font-size: 7.5px;
		font-weight: 700;
		color: var(--color-fg-muted);
	}
	.c-avatar-rev {
		display: grid;
		place-items: center;
		background: var(--color-cta);
		color: var(--color-on-cta);
		font-size: 7.5px;
		font-weight: 700;
	}
	.c-maker-name {
		color: var(--color-fg-2);
		font-weight: 500;
		white-space: nowrap;
	}
	.c-rev-name {
		color: var(--color-fg-muted);
		white-space: nowrap;
	}
	.c-sp-inline {
		color: var(--color-fg-faint);
		font-size: 11.5px;
		white-space: nowrap;
	}
	.c-sub-dot {
		color: var(--color-fg-faint);
		flex-shrink: 0;
	}
	.c-hours-inline {
		color: var(--color-fg-muted);
		white-space: nowrap;
	}
	.c-note {
		margin: 1px 0 0;
		font-size: 11.5px;
		color: var(--color-fg-faint);
		white-space: nowrap;
		overflow: hidden;
		text-overflow: ellipsis;
	}

	/* Right side badges + exact finish time */
	.c-row-right {
		flex-shrink: 0;
		display: flex;
		align-items: center;
		gap: 12px;
	}
	.c-badge-stack {
		display: flex;
		flex-direction: column;
		align-items: flex-end;
		gap: 3px;
	}
	.c-badge-line {
		display: flex;
		align-items: center;
		justify-content: flex-end;
		flex-wrap: wrap;
		gap: 5px;
	}
	.c-status-badge {
		display: inline-flex;
		align-items: center;
		gap: 4px;
		font-size: 10.5px;
		font-weight: 600;
		padding: 2.5px 8px;
		border-radius: 6px;
		white-space: nowrap;
		line-height: 1.25;
	}
	.c-status-badge.is-ok {
		background: var(--color-ok-soft);
		color: var(--color-ok-text);
	}
	.c-status-badge.is-warn {
		background: var(--color-warn-soft);
		color: var(--color-warn-text);
	}
	.c-status-badge.is-danger {
		background: var(--color-danger-soft);
		color: var(--color-danger-text);
	}
	.c-status-badge.is-info {
		background: var(--color-info-soft);
		color: var(--color-info-text);
	}
	:global([data-theme='dark']) .c-status-badge.is-ok {
		background: color-mix(in srgb, #22c55e 16%, transparent);
		color: #86efac;
	}
	:global([data-theme='dark']) .c-status-badge.is-warn {
		background: color-mix(in srgb, #f59e0b 16%, transparent);
		color: #fcd34d;
	}
	:global([data-theme='dark']) .c-status-badge.is-danger {
		background: color-mix(in srgb, #f43f5e 18%, transparent);
		color: #fda4af;
	}
	:global([data-theme='dark']) .c-status-badge.is-info {
		background: color-mix(in srgb, #6366f1 18%, transparent);
		color: #a5b4fc;
	}
	.c-sev-pill {
		font-size: 10px;
		font-weight: 700;
		padding: 2px 6px;
		border-radius: var(--r-pill);
		white-space: nowrap;
		line-height: 1.25;
	}
	.c-sev-pill.is-low {
		background: var(--color-ok-soft);
		color: var(--color-ok-text);
	}
	.c-sev-pill.is-med {
		background: var(--color-warn-soft);
		color: var(--color-warn-text);
	}
	.c-sev-pill.is-high {
		background: var(--color-danger-soft);
		color: var(--color-danger-text);
	}
	:global([data-theme='dark']) .c-sev-pill.is-low {
		background: color-mix(in srgb, #22c55e 18%, transparent);
		color: #86efac;
	}
	:global([data-theme='dark']) .c-sev-pill.is-med {
		background: color-mix(in srgb, #f59e0b 18%, transparent);
		color: #fcd34d;
	}
	:global([data-theme='dark']) .c-sev-pill.is-high {
		background: color-mix(in srgb, #f43f5e 20%, transparent);
		color: #fda4af;
	}
	.c-pass-pill {
		font-size: 10px;
		font-weight: 600;
		padding: 2px 6px;
		border-radius: var(--r-pill);
		background: var(--color-surface-2);
		border: 1px solid var(--color-border-strong);
		color: var(--color-fg-2);
		white-space: nowrap;
		line-height: 1.25;
	}
	.c-time-col {
		display: flex;
		flex-direction: column;
		align-items: flex-end;
		min-width: 60px;
		line-height: 1.25;
	}
	.c-time-val {
		font-size: 12px;
		font-weight: 600;
		color: var(--color-fg);
		white-space: nowrap;
	}
	.c-time-sub {
		font-size: 10px;
		color: var(--color-fg-faint);
		white-space: nowrap;
	}
	.c-chev {
		color: var(--color-fg-faint);
		flex-shrink: 0;
		transition: transform 130ms ease, color 130ms ease;
	}
	.c-item:hover .c-chev {
		color: var(--color-fg);
		transform: translateX(2px);
	}

	/* Empty state */
	.c-empty {
		background: var(--color-surface);
		border-radius: 11px;
		border: 1px solid var(--color-border);
		padding: 56px 24px;
		text-align: center;
		display: flex;
		flex-direction: column;
		align-items: center;
		gap: 8px;
	}
	.c-empty h2 {
		margin: 0;
		font-family: var(--font-display);
		font-size: 15px;
		font-weight: 700;
	}
	.c-empty p {
		margin: 0;
		max-width: 440px;
		font-size: 12.5px;
		color: var(--color-fg-muted);
		line-height: 1.5;
	}
	.c-empty code {
		font-family: var(--font-mono);
		font-size: 11.5px;
		padding: 1px 5px;
		border-radius: 4px;
		background: var(--color-surface-2);
		border: 1px solid var(--color-border);
	}
	.c-btn-ghost {
		height: 29px;
		padding: 0 11px;
		border-radius: 7px;
		border: 1px solid var(--color-frame-border);
		background: var(--color-surface);
		color: var(--color-fg-muted);
		font-size: 12px;
		font-weight: 600;
		cursor: pointer;
	}

	/* Nested pagination footer */
	.c-footer-tray {
		background: var(--color-surface-2);
		border: 1px solid var(--color-border-strong);
		border-radius: 14px;
		padding: 4px;
	}
	.c-footer {
		display: flex;
		align-items: center;
		justify-content: space-between;
		flex-wrap: wrap;
		gap: 10px;
		padding: 8px 12px;
		border-radius: 10px;
		background: var(--color-surface);
		border: 1px solid var(--color-border);
		font-size: 12px;
		color: var(--color-fg-muted);
	}
	.c-foot-text strong {
		color: var(--color-fg-2);
		font-weight: 600;
	}
	.c-pager {
		display: inline-flex;
		align-items: center;
		gap: 4px;
	}
	.c-pg-btn {
		min-width: 28px;
		height: 28px;
		padding: 0 9px;
		border-radius: 7px;
		border: 1px solid var(--color-border);
		background: var(--color-surface-2);
		color: var(--color-fg);
		font-size: 12px;
		font-weight: 500;
		cursor: pointer;
	}
	.c-pg-btn:disabled {
		opacity: 0.38;
		cursor: not-allowed;
	}
	.c-pg-btn.active {
		background: var(--color-cta);
		border-color: var(--color-cta);
		color: var(--color-on-cta);
		font-weight: 600;
	}
	.c-pg-dots {
		padding: 0 4px;
		color: var(--color-fg-faint);
	}
	.c-limit {
		display: inline-flex;
		align-items: center;
		gap: 7px;
	}

	@media (max-width: 820px) {
		.c-item {
			flex-direction: column;
			align-items: stretch;
			gap: 10px;
		}
		.c-row-right {
			justify-content: space-between;
			padding-left: 29px;
		}
		.c-badge-line {
			justify-content: flex-start;
		}
		.c-search {
			width: 150px;
		}
		.c-kpi-cell {
			min-width: 96px;
		}
	}
</style>
