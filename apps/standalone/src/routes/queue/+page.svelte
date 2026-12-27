<script lang="ts">
	import { onMount } from 'svelte';
	import { browser } from '$app/environment';
	import { goto } from '$app/navigation';
	import { page } from '$app/state';
	import type { ProjectKind, QueueItem } from '@urtk/types';
	import PillSwitcher from '@urtk/workspace/PillSwitcher';
	import RollNumber from '@urtk/workspace/RollNumber';
	import BrandMark from '$lib/components/BrandMark.svelte';
	import GlobalSearch from '$lib/components/GlobalSearch.svelte';
	import PageSearchKbd from '$lib/components/PageSearchKbd.svelte';
	import SkeletonRows from '$lib/components/SkeletonRows.svelte';
	import { readClientCache, writeClientCache } from '$lib/client-cache';
	import { loadPreferences } from '$lib/preferences';
	import {
		getOrderedQueueKpis,
		getOrderedQueueSections,
		getVisibleQueueFilterTabs,
		resolveYswsConfig,
		type YswsConfigOverride
	} from '$lib/ysws-config';
	import {
		describePriorityRule,
		EXPRESS_QUEUE_CAP,
		formatDayHeading,
		scoreQueueItem,
		sortQueueItems,
		toLocalDayBucket,
		type PriorityBoostMode,
		type PriorityFilterRule,
		type QueueSortMode
	} from '$lib/queue-scoring';

	let { data } = $props();

	let yswsConfig = $derived(
		resolveYswsConfig((data as { yswsConfig?: YswsConfigOverride }).yswsConfig)
	);
	let queueFilterTabs = $derived(
		getVisibleQueueFilterTabs(yswsConfig).map((t) => ({
			id: t.id === 'fresh' ? 'no_resubs' : t.id,
			label: t.label
		}))
	);
	let queueKpis = $derived(getOrderedQueueKpis(yswsConfig));
	let queueSections = $derived(getOrderedQueueSections(yswsConfig));
	const ELEVATED_ROLES = new Set([
		'second_pass',
		'2nd_pass',
		'poc',
		'organizer',
		'organiser',
		'lead',
		'admin'
	]);
	let isElevatedViewer = $derived(
		Boolean(
			(data as { isElevated?: boolean }).isElevated ??
				(data.usingMock
					? true
					: (data.roles ?? []).some((r: string) => ELEVATED_ROLES.has(r.toLowerCase())))
		)
	);
	let showElevatedBadges = $state(true);
	let canShowElevatedBadges = $derived(isElevatedViewer && showElevatedBadges);

	let theme = $state<'light' | 'dark'>('light');
	let searchExpanded = $state(false);
	let searchQuery = $state('');
	let kindFilter = $state<'all' | ProjectKind>('all');
	let queuePass = $state<'first_pass' | 'second_pass'>('first_pass');
	let bucketFilter = $state<
		'all' | 'resubmissions' | 'no_resubs' | 'flagged' | 'hardware' | 'software'
	>('all');
	let sortMode = $state<QueueSortMode>('smart');
	let currentPage = $state(1);
	let pageSize = $state(25);
	let failedCovers = $state<Record<string, boolean>>({});
	let tzOffset = $state<number | undefined>(undefined);

	// Lead-only priority rule state
	let localPriorityRule = $state<PriorityFilterRule | null | undefined>(undefined);
	let priorityRule = $derived<PriorityFilterRule | null>(
		localPriorityRule !== undefined ? localPriorityRule : (data.priorityRule ?? null)
	);
	let priorityOpen = $state(false);
	let savingPriority = $state(false);
	let priorityError = $state<string | null>(null);
	let toast = $state<string | null>(null);

	let draftKind = $state<'all' | ProjectKind>('all');
	let draftMinTier = $state<number>(0);
	let draftResubOnly = $state(false);
	let draftHighFlagsOnly = $state(false);
	let draftQuery = $state('');
	let draftBoostMode = $state<PriorityBoostMode>('day');
	let draftExpiryHours = $state<number>(72);

	const PASS_TABS = [
		{ id: 'first_pass', label: '1st pass' },
		{ id: 'second_pass', label: '2nd pass' }
	];
	const VIEW_TABS = [
		{ id: 'all', label: 'All' },
		{ id: 'resubmissions', label: 'Resubmissions' },
		{ id: 'no_resubs', label: 'Fresh' },
		{ id: 'flagged', label: 'Flagged' }
	];
	let activeViewTabs = $derived(queueFilterTabs.length > 0 ? queueFilterTabs : VIEW_TABS);

	const RING_R = 11;
	const RING_C = 2 * Math.PI * RING_R;

	function ringOffset(done: number, total: number): number {
		if (total <= 0) return RING_C;
		const ratio = Math.max(0, Math.min(1, done / total));
		return RING_C * (1 - ratio);
	}

	function claimedCount(items: QueueItem[]): number {
		return items.reduce((acc, item) => acc + (item.claimedBy ? 1 : 0), 0);
	}

	function notify(msg: string) {
		toast = msg;
		setTimeout(() => {
			if (toast === msg) toast = null;
		}, 2400);
	}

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
	let prevBucketFilter: typeof bucketFilter | null = null;
	let prevQueuePass: typeof queuePass | null = null;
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

		const prefs = loadPreferences();
		showElevatedBadges = prefs.showElevatedQueueBadges;
		const onPrefs = () => {
			showElevatedBadges = loadPreferences().showElevatedQueueBadges;
		};
		window.addEventListener('urtk-preferences-changed', onPrefs);
		const sp = page.url.searchParams;
		const k = sp.get('kind');
		if (k === 'hardware' || k === 'software') kindFilter = k;
		const b = sp.get('bucket');
		if (b === 'second_pass' && isElevatedViewer) {
			queuePass = 'second_pass';
		} else if (
			b === 'resubmissions' ||
			b === 'no_resubs' ||
			b === 'flagged' ||
			b === 'hardware' ||
			b === 'software'
		) {
			bucketFilter = b;
		}
		const s = sp.get('sort');
		if (s === 'smart' || s === 'oldest' || s === 'returns' || s === 'newest') {
			sortMode = s;
		} else {
			sortMode = prefs.queueDefaultSort;
		}
		const q = sp.get('q');
		if (q) searchQuery = q;
		const lim = Number(sp.get('limit'));
		if (lim === 15 || lim === 25 || lim === 50) pageSize = lim;
		else pageSize = prefs.queuePageSize;
		const pg = Number(sp.get('page'));
		if (Number.isInteger(pg) && pg > 0) currentPage = pg;
		prevBucketFilter = bucketFilter;
		prevQueuePass = queuePass;
		hydrated = true;
		return () => window.removeEventListener('urtk-preferences-changed', onPrefs);
	});

	$effect(() => {
		const cur = bucketFilter;
		if (!hydrated || cur === prevBucketFilter) return;
		prevBucketFilter = cur;
		currentPage = 1;
		syncUrl();
	});

	$effect(() => {
		const cur = queuePass;
		if (!hydrated || cur === prevQueuePass) return;
		prevQueuePass = cur;
		currentPage = 1;
		syncUrl();
	});

	function syncUrl() {
		if (!browser) return;
		const sp = new URLSearchParams();
		if (kindFilter !== 'all') sp.set('kind', kindFilter);
		if (queuePass === 'second_pass') sp.set('bucket', 'second_pass');
		else if (bucketFilter !== 'all') sp.set('bucket', bucketFilter);
		if (sortMode !== 'smart') sp.set('sort', sortMode);
		if (searchQuery.trim()) sp.set('q', searchQuery.trim());
		if (pageSize !== 25) sp.set('limit', String(pageSize));
		if (currentPage > 1) sp.set('page', String(currentPage));
		const qs = sp.toString();
		goto(qs ? `/queue?${qs}` : '/queue', { replaceState: true, keepFocus: true, noScroll: true });
	}

	function setKind(next: 'all' | ProjectKind) {
		kindFilter = next;
		currentPage = 1;
		syncUrl();
	}

	function resetFilters() {
		searchQuery = '';
		kindFilter = 'all';
		bucketFilter = 'all';
		currentPage = 1;
		syncUrl();
	}

	function openPriorityPopover() {
		priorityError = null;
		draftKind = priorityRule?.kind ?? 'all';
		draftMinTier = priorityRule?.minTier ?? 0;
		draftResubOnly = Boolean(priorityRule?.resubmissionsOnly);
		draftHighFlagsOnly = Boolean(priorityRule?.highFlagsOnly);
		draftQuery = priorityRule?.query ?? '';
		draftBoostMode = priorityRule?.boostMode === 'pin' ? 'pin' : 'day';
		if (priorityRule?.expiresAt) {
			const remHours = Math.round((Date.parse(priorityRule.expiresAt) - Date.now()) / 3_600_000);
			draftExpiryHours = Number.isFinite(remHours) && remHours > 0 ? remHours : 0;
		} else {
			draftExpiryHours = 72;
		}
		priorityOpen = !priorityOpen;
	}

	async function savePriorityRule() {
		savingPriority = true;
		priorityError = null;
		try {
			const expiresAt =
				draftExpiryHours > 0 ? new Date(Date.now() + draftExpiryHours * 3_600_000).toISOString() : null;
			const res = await fetch('/api/queue/priority', {
				method: 'POST',
				headers: { 'content-type': 'application/json' },
				body: JSON.stringify({
					kind: draftKind,
					minTier: draftMinTier > 0 ? draftMinTier : null,
					resubmissionsOnly: draftResubOnly,
					highFlagsOnly: draftHighFlagsOnly,
					query: draftQuery.trim(),
					boostMode: draftBoostMode,
					expiresAt
				})
			});
			const payload = (await res.json().catch(() => ({}))) as {
				rule?: PriorityFilterRule | null;
				error?: string;
			};
			if (!res.ok) {
				priorityError = payload.error || 'Could not update priority rule.';
				return;
			}
			localPriorityRule = payload.rule ?? null;
			priorityOpen = false;
			currentPage = 1;
			syncUrl();
			notify(payload.rule ? 'Priority rule updated' : 'Priority rule cleared');
		} catch {
			priorityError = 'Network error while saving priority rule.';
		} finally {
			savingPriority = false;
		}
	}

	async function clearPriorityRule() {
		savingPriority = true;
		priorityError = null;
		try {
			const res = await fetch('/api/queue/priority', { method: 'DELETE' });
			if (!res.ok) {
				const payload = (await res.json().catch(() => ({}))) as { error?: string };
				priorityError = payload.error || 'Could not clear priority rule.';
				return;
			}
			localPriorityRule = null;
			priorityOpen = false;
			currentPage = 1;
			syncUrl();
			notify('Priority rule cleared');
		} catch {
			priorityError = 'Network error while clearing priority rule.';
		} finally {
			savingPriority = false;
		}
	}

	// SWR cache: paint cached rows instantly on frame 0 while live queue streams in behind it.
	interface QueueStreamPayload {
		items: QueueItem[];
		secondPassItems: QueueItem[];
		database: { configured: boolean; connected: boolean; error?: string };
	}
	const QUEUE_CACHE_KEY = 'queue';
	const cachedQueue = browser ? readClientCache<QueueStreamPayload>(QUEUE_CACHE_KEY) : null;

	let rawQueueItems = $state<QueueItem[]>(cachedQueue?.data.items ?? []);
	let rawSecondPassItems = $state<QueueItem[]>(cachedQueue?.data.secondPassItems ?? []);
	let queueDatabaseOverride = $state<{ configured: boolean; connected: boolean; error?: string } | null>(
		cachedQueue?.data.database ?? null
	);
	let queueDatabase = $derived(
		queueDatabaseOverride ?? {
			configured: Boolean(data.databaseConfigured),
			connected: Boolean(data.databaseConfigured)
		}
	);
	let queueLoading = $state(!cachedQueue);
	let queueSyncing = $state(true);

	$effect(() => {
		const promise = data.streamedQueue;
		let alive = true;
		queueSyncing = true;
		promise
			.then((payload) => {
				if (!alive) return;
				rawQueueItems = payload.items;
				rawSecondPassItems = payload.secondPassItems;
				queueDatabaseOverride = payload.database;
				queueLoading = false;
				queueSyncing = false;
				writeClientCache(QUEUE_CACHE_KEY, payload);
			})
			.catch((err) => {
				if (!alive) return;
				if (!rawQueueItems.length) {
					queueDatabaseOverride = {
						configured: Boolean(data.databaseConfigured),
						connected: false,
						error: err instanceof Error ? err.message : 'Failed to load queue'
					};
				}
				queueLoading = false;
				queueSyncing = false;
			});
		return () => {
			alive = false;
		};
	});

	// Score & sort strictly according to queue hierarchy
	let preparedItems = $derived<QueueItem[]>(
		rawQueueItems.map((item: QueueItem) =>
			scoreQueueItem(item, priorityRule, Date.now(), data.viewer, tzOffset)
		)
	);
	let preparedSecondPassItems = $derived<QueueItem[]>(
		rawSecondPassItems.map((item: QueueItem) =>
			scoreQueueItem(item, priorityRule, Date.now(), data.viewer, tzOffset)
		)
	);

	let filteredItems = $derived.by(() => {
		const q = searchQuery.trim().toLowerCase();
		const source = queuePass === 'second_pass' ? preparedSecondPassItems : preparedItems;
		const list = source.filter((item) => {
			if (kindFilter !== 'all' && item.kind !== kindFilter) return false;
			if (bucketFilter === 'resubmissions' && item.shipType !== 'resubmission') return false;
			if (bucketFilter === 'no_resubs' && item.shipType === 'resubmission') return false;
			if (bucketFilter === 'flagged' && item.flagCount <= 0) return false;
			if (bucketFilter === 'hardware' && item.kind !== 'hardware') return false;
			if (bucketFilter === 'software' && item.kind !== 'software') return false;
			if (q) {
				const hay = `${item.projectName} ${item.projectDescription ?? ''} ${item.makerName} ${item.id} ${item.kind}`.toLowerCase();
				if (!hay.includes(q)) return false;
			}
			return true;
		});
		return sortQueueItems(list, sortMode, priorityRule);
	});

	// Separate top Express card (always visible, unpaginated) from paginated date-wise cards
	let expressItems = $derived(
		sortMode === 'smart' && yswsConfig.queue.showExpressQueue
			? filteredItems.filter((i) => i.isExpressResub)
			: []
	);
	let mainItems = $derived(
		sortMode === 'smart' && yswsConfig.queue.showExpressQueue
			? filteredItems.filter((i) => !i.isExpressResub)
			: filteredItems
	);

	let totalPages = $derived(Math.max(1, Math.ceil(mainItems.length / pageSize)));
	let safePage = $derived(Math.min(currentPage, totalPages));
	let pageStart = $derived((safePage - 1) * pageSize);
	let pagedMainItems = $derived(mainItems.slice(pageStart, pageStart + pageSize));

	let todayBucket = $derived(toLocalDayBucket(new Date().toISOString(), tzOffset));
	let yesterdayBucket = $derived(
		toLocalDayBucket(new Date(Date.now() - 86_400_000).toISOString(), tzOffset)
	);

	type QueueCard = {
		key: string;
		label: string;
		kind: 'pinned' | 'day' | 'flat';
		items: QueueItem[];
	};

	let mainCards = $derived.by((): QueueCard[] => {
		if (sortMode !== 'smart' || !yswsConfig.queue.showDateGroups) {
			const labelMap: Record<QueueSortMode, string> = {
				smart: 'All submissions',
				oldest: 'Oldest first',
				returns: 'Resubmissions (low → high)',
				newest: 'Newest first'
			};
			return [{ key: 'flat', label: labelMap[sortMode], kind: 'flat', items: pagedMainItems }];
		}
		const out: QueueCard[] = [];
		for (const item of pagedMainItems) {
			let key: string;
			let label: string;
			let kind: QueueCard['kind'];
			if (priorityRule?.boostMode === 'pin' && item.priorityMatched) {
				key = 'pinned';
				label = `Pinned · ${describePriorityRule(priorityRule)}`;
				kind = 'pinned';
			} else {
				const b = item.dayBucket ?? toLocalDayBucket(item.createdAt, tzOffset);
				key = `day-${b}`;
				label = formatDayHeading(b, todayBucket, yesterdayBucket);
				kind = 'day';
			}
			const prev = out[out.length - 1];
			if (prev && prev.key === key) {
				prev.items.push(item);
			} else {
				out.push({ key, label, kind, items: [item] });
			}
		}
		return out;
	});

	function computeMedian(values: number[]): number {
		if (values.length === 0) return 0;
		const sorted = [...values].sort((a, b) => a - b);
		const mid = Math.floor(sorted.length / 2);
		return sorted.length % 2 === 0 ? (sorted[mid - 1] + sorted[mid]) / 2 : sorted[mid];
	}

	let stats = $derived.by(() => {
		const total = preparedItems.length;
		const resubmissions = preparedItems.filter((i) => i.shipType === 'resubmission').length;
		const expressShown = filteredItems.filter((i) => i.isExpressResub).length;
		const expressOverflow = filteredItems.filter((i) => i.isExpressOverflow).length;
		const expressTotal = expressShown + expressOverflow;
		const highFlags = preparedItems.filter((i) => i.highFlagCount > 0).length;
		const medianWaitDays = computeMedian(preparedItems.map((i) => i.daysQueued ?? 0));
		const boosted = preparedItems.filter((i) => i.priorityMatched).length;
		return {
			total,
			resubmissions,
			expressShown,
			expressOverflow,
			expressTotal,
			highFlags,
			medianWaitDays,
			boosted
		};
	});

	let priorityRuleLabel = $derived(describePriorityRule(priorityRule));
	let hasActiveFilters = $derived(
		Boolean(searchQuery.trim()) || kindFilter !== 'all' || bucketFilter !== 'all'
	);

	function goToPage(p: number) {
		const clamped = Math.max(1, Math.min(totalPages, p));
		if (clamped === currentPage) return;
		currentPage = clamped;
		syncUrl();
		if (browser) {
			document.querySelector('.queue-scroll')?.scrollTo({ top: 0, behavior: 'smooth' });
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

	function formatWait(days: number | undefined): string {
		if (days === undefined || days < 1 / 24) return '<1h';
		if (days < 1) return `${Math.max(1, Math.floor(days * 24))}h`;
		return `${Math.floor(days)}d`;
	}

	function formatMedianWait(days: number): string {
		if (!Number.isFinite(days) || days <= 0) return '0h';
		if (days < 1) return `${Math.max(1, Math.round(days * 24))}h`;
		return `${days >= 10 ? days.toFixed(1) : days.toFixed(1)}d`;
	}

	function formatShortDate(iso: string): string {
		const d = new Date(iso);
		if (!Number.isFinite(d.getTime())) return '';
		return d.toLocaleDateString('en-US', { month: 'short', day: 'numeric' });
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
		if (!hours || !Number.isFinite(hours) || hours <= 0) return '—';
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

	function handleQueueKeydown(e: KeyboardEvent) {
		if (!isElevatedViewer) return;
		if (e.metaKey || e.ctrlKey || e.altKey || e.shiftKey) return;
		const target = e.target as HTMLElement | null;
		if (
			target &&
			(['INPUT', 'TEXTAREA', 'SELECT'].includes(target.tagName) || target.isContentEditable)
		) {
			return;
		}
		if (e.key === '1') {
			e.preventDefault();
			queuePass = 'first_pass';
		} else if (e.key === '2') {
			e.preventDefault();
			queuePass = 'second_pass';
		}
	}
</script>

<svelte:window onkeydown={handleQueueKeydown} />

<svelte:head>
	<title>Review Queue — URTK</title>
</svelte:head>

<div class="q-shell">
	<header class="q-topbar" data-search-expanded={searchExpanded || undefined}>
		<div class="q-top-left">
			<BrandMark />
			<span class="q-crumb-sep" aria-hidden="true">/</span>
			<span class="q-crumb">Queue</span>
			{#if data.usingMock}
				<span class="q-conn is-mock" title="Using offline mock ships (URTK_USE_MOCK=1)">Demo</span>
			{:else if !queueDatabase.configured}
				<span class="q-conn is-off" title="Set URTK_CONNECTOR in apps/standalone/.env">No DB</span>
			{:else if !queueDatabase.connected}
				<span class="q-conn is-err" title={queueDatabase.error || 'Database unreachable'}>Offline</span>
			{:else if queueSyncing && !queueLoading}
				<span class="q-conn is-live" title="Refreshing live queue">Syncing…</span>
			{:else}
				<span class="q-conn is-live" title="Connected to host database">Live</span>
			{/if}
		</div>

		<nav class="q-top-nav" aria-label="Workspace navigation">
			<GlobalSearch mode="compact" config={yswsConfig.search} onexpandchange={(expanded) => (searchExpanded = expanded)} />
			<button
				type="button"
				class="q-icon-btn t-press"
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
				<a class="q-me" href="/settings" title="{data.reviewerName} — Settings" aria-label="Open settings">
					{#if data.reviewerAvatarUrl}
						<img src={data.reviewerAvatarUrl} alt={data.reviewerName} width="28" height="28" decoding="async" />
					{:else}
						{initials(data.reviewerName)}
					{/if}
				</a>
			{/if}
		</nav>
	</header>

	<div class="q-frame">
		<div class="queue-scroll">
			<div class="q-inner">
				<!-- Enhanced title row with compact stacked KPI cells -->
				<div class="q-page-head">
					<div class="q-head-left">
						<div class="q-title-row">
							<h1>Review Queue</h1>
							{#if isElevatedViewer}
								<div data-tour="q-pass-switcher">
									<PillSwitcher options={PASS_TABS} bind:value={queuePass} ariaLabel="Review pass queue" />
								</div>
							{/if}
						</div>
						<p class="q-head-sub">
							{queuePass === 'second_pass'
								? 'Pending 2nd-pass QA · 1st-pass decisions prefilled'
								: 'Oldest day first · express returns pinned on top'}
						</p>
					</div>

					<div class="q-head-right">
						<div class="q-kpi-strip" data-tour="q-kpis" aria-label="Queue stats">
							{#each queueKpis as kpi (kpi.id)}
								{#if kpi.id === 'waiting'}
									<div class="q-kpi-cell tone-{kpi.tone ?? 'waiting'}">
										<span class="q-kpi-lbl">{kpi.label}</span>
										<strong class="q-kpi-val num"><RollNumber value={stats.total} /></strong>
										<svg class="q-kpi-wm" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="3" y="4" width="18" height="16" rx="3"/><path d="M3 13h5l2 3h4l2-3h5"/></svg>
									</div>
								{:else if kpi.id === 'express'}
									<div class="q-kpi-cell tone-{kpi.tone ?? 'express'}" title="{stats.expressTotal} total express returns (top {EXPRESS_QUEUE_CAP} shown at top of queue)">
										<span class="q-kpi-lbl">{kpi.label}</span>
										<strong class="q-kpi-val num"><RollNumber value={stats.expressTotal} /></strong>
										<svg class="q-kpi-wm" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><polygon points="13 2 3 14 12 14 11 22 21 10 12 10 13 2"/></svg>
									</div>
								{:else if kpi.id === 'resubmissions'}
									<div class="q-kpi-cell tone-{kpi.tone ?? 'resub'}">
										<span class="q-kpi-lbl">{kpi.label}</span>
										<strong class="q-kpi-val num"><RollNumber value={stats.resubmissions} /></strong>
										<svg class="q-kpi-wm" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><polyline points="9 14 4 9 9 4"/><path d="M20 20v-7a4 4 0 0 0-4-4H4"/></svg>
									</div>
								{:else if kpi.id === 'median_wait'}
									<div class="q-kpi-cell tone-{kpi.tone ?? 'wait'}">
										<span class="q-kpi-lbl">{kpi.label}</span>
										<strong class="q-kpi-val num"><RollNumber value={formatMedianWait(stats.medianWaitDays)} /></strong>
										<svg class="q-kpi-wm" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/></svg>
									</div>
								{:else if kpi.id === 'high_flags' && stats.highFlags > 0}
									<div class="q-kpi-cell tone-{kpi.tone ?? 'alert'}">
										<span class="q-kpi-lbl">{kpi.label}</span>
										<strong class="q-kpi-val num"><RollNumber value={stats.highFlags} /></strong>
										<svg class="q-kpi-wm" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M4 15s1-1 4-1 5 2 8 2 4-1 4-1V3s-1 1-4 1-5-2-8-2-4 1-4 1z"/><line x1="4" x2="4" y1="22" y2="15"/></svg>
									</div>
								{/if}
							{/each}
						</div>

						<div class="q-prio-wrap">
							{#if data.canManagePriority}
								<button
									type="button"
									class="q-prio-btn t-press"
									data-tour="q-prio-btn"
									class:has-rule={Boolean(priorityRuleLabel)}
									onclick={openPriorityPopover}
									aria-expanded={priorityOpen}
								>
									<svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><polygon points="22 3 2 3 10 12.46 10 19 14 21 14 12.46 22 3"/></svg>
									<span>{priorityRuleLabel ? priorityRuleLabel : 'Priority rule'}</span>
								</button>

								{#if priorityOpen}
									<div class="q-prio-pop" role="dialog" aria-label="Configure queue priority rule">
										<div class="q-prio-head">
											<strong>Priority rule</strong>
											<span class="q-role-tag">Lead</span>
										</div>
										<p class="q-prio-desc">Same-day lifts matching ships above resubmissions within each day; pin lifts them globally.</p>

										<label class="q-field">
											<span>Project kind</span>
											<select bind:value={draftKind}>
												<option value="all">Any kind</option>
												<option value="hardware">Hardware</option>
												<option value="software">Software</option>
											</select>
										</label>

										<label class="q-field">
											<span>Minimum tier</span>
											<select bind:value={draftMinTier}>
												<option value={0}>Any tier</option>
												<option value={1}>Tier 1+</option>
												<option value={2}>Tier 2+</option>
												<option value={3}>Tier 3+</option>
												<option value={4}>Tier 4</option>
											</select>
										</label>

										<label class="q-field">
											<span>Keyword</span>
											<input type="text" bind:value={draftQuery} placeholder="e.g. keyboard, PCB" />
										</label>

										<div class="q-field-row">
											<label class="q-field">
												<span>Placement</span>
												<select bind:value={draftBoostMode}>
													<option value="day">Same day</option>
													<option value="pin">Pin to top</option>
												</select>
											</label>
											<label class="q-field">
												<span>Auto-expire</span>
												<select bind:value={draftExpiryHours}>
													{#if draftExpiryHours > 0 && draftExpiryHours !== 24 && draftExpiryHours !== 72 && draftExpiryHours !== 168}
														<option value={draftExpiryHours}>Keep current ({draftExpiryHours}h left)</option>
													{/if}
													<option value={24}>24 hours</option>
													<option value={72}>3 days</option>
													<option value={168}>7 days</option>
													<option value={0}>No expiry</option>
												</select>
											</label>
										</div>

										<label class="q-check">
											<input type="checkbox" bind:checked={draftResubOnly} />
											<span>Resubmissions only</span>
										</label>
										<label class="q-check">
											<input type="checkbox" bind:checked={draftHighFlagsOnly} />
											<span>High-severity flags only</span>
										</label>

										{#if priorityError}
											<p class="q-prio-err">{priorityError}</p>
										{/if}

										<div class="q-prio-actions">
											{#if priorityRule}
												<button type="button" class="q-btn-ghost t-press" onclick={clearPriorityRule} disabled={savingPriority}>Clear</button>
											{/if}
											<button type="button" class="q-btn-ghost t-press" onclick={() => (priorityOpen = false)}>Cancel</button>
											<button type="button" class="q-btn-primary t-press" onclick={savePriorityRule} disabled={savingPriority}>
												{savingPriority ? 'Saving…' : 'Save'}
											</button>
										</div>
									</div>
								{/if}
							{:else if priorityRuleLabel}
								<span class="q-rule-pill">Priority: <strong>{priorityRuleLabel}</strong></span>
							{/if}
						</div>
					</div>
				</div>

				<!-- Click-and-drag slider tabs + compact filters -->
				<div class="q-toolbar" data-tour="q-toolbar">
					<PillSwitcher options={activeViewTabs} bind:value={bucketFilter} ariaLabel="Queue views" />

					<div class="q-toolbar-right">
						<div class="q-search">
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
								aria-label="Search queue"
							/>
							{#if !searchQuery}
								<span class="q-search-kbd"><PageSearchKbd /></span>
							{/if}
						</div>

						<div class="q-select-wrap">
							<select
								value={kindFilter}
								onchange={(e) => setKind((e.currentTarget as HTMLSelectElement).value as 'all' | ProjectKind)}
								aria-label="Filter by kind"
							>
								<option value="all">All types</option>
								<option value="hardware">Hardware</option>
								<option value="software">Software</option>
							</select>
							<svg class="q-caret" width="11" height="11" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="m6 9 6 6 6-6"/></svg>
						</div>

						<div class="q-select-wrap">
							<select
								bind:value={sortMode}
								onchange={() => {
									currentPage = 1;
									syncUrl();
								}}
								aria-label="Sort order"
							>
								<option value="smart">Priority order</option>
								<option value="oldest">Oldest first</option>
								<option value="returns">Resubmissions (low → high)</option>
								<option value="newest">Newest first</option>
							</select>
							<svg class="q-caret" width="11" height="11" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="m6 9 6 6 6-6"/></svg>
						</div>
					</div>
				</div>

				<!-- Reusable row snippet inside checklist-style cards -->
				{#snippet renderRow(item: QueueItem)}
					{@const showCover = Boolean(item.coverImageUrl && !failedCovers[item.id])}
					{@const reasons = item.priorityReasons ?? []}
					{@const flagReasons = reasons.filter((r) => r.includes('flag'))}
					{@const tagReasons = reasons.filter((r) => {
						if (r.includes('flag')) return false;
						if (!canShowElevatedBadges && (r === 'Priority' || r === 'Pinned' || r === '2nd pass')) {
							return false;
						}
						return true;
					})}
					{@const showClaimed = Boolean(item.claimedBy) && canShowElevatedBadges}
					{@const hasTopRow = showClaimed || flagReasons.length > 0}
					{@const hasTagRow = tagReasons.length > 0}
					<a
						class="q-item"
						class:is-boosted={item.priorityMatched}
						href="/review/{encodeURIComponent(item.id)}"
					>
						<div class="q-row-left">
							<div class="q-thumb" class:is-hw={item.kind === 'hardware'} class:is-sw={item.kind === 'software'}>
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
							<div class="q-proj-info">
								<div class="q-proj-top">
									<span class="q-proj-name">{item.projectName}</span>
									<span class="q-meta-pill">{item.kind === 'hardware' ? 'HW' : 'SW'}</span>
									{#if item.tier}
										<span class="q-meta-pill num">T{item.tier}</span>
									{/if}
									{#if item.shipType === 'update'}
										<span class="q-meta-pill">v2+</span>
									{/if}
								</div>
								<div class="q-proj-sub">
									<span class="q-maker-inline">
										{#if item.makerAvatarUrl}
											<img class="q-avatar" src={item.makerAvatarUrl} alt="" width="16" height="16" loading="lazy" decoding="async" />
										{:else}
											<span class="q-avatar q-avatar-init" aria-hidden="true">{initials(item.makerName)}</span>
										{/if}
										<span class="q-maker-name">{item.makerName}</span>
									</span>
									{#if item.hoursLogged && item.hoursLogged > 0}
										<span class="q-sub-dot" aria-hidden="true">·</span>
										<span class="q-hours-inline num">{formatHoursShort(item.hoursLogged)} logged</span>
									{/if}
								</div>
							</div>
						</div>

						<div class="q-row-right">
							{#if hasTopRow || hasTagRow}
								<div class="q-row-badges">
									{#if hasTopRow}
										<div class="q-badge-line">
											{#each flagReasons as reason (reason)}
												<span class="q-badge is-danger">{reason}</span>
											{/each}
											{#if showClaimed && item.claimedBy}
												<span class="q-reviewer-pill" title="Currently being reviewed by {item.claimedBy}">
													{#if item.claimedByAvatarUrl}
														<img class="q-reviewer-pfp" src={item.claimedByAvatarUrl} alt="" width="16" height="16" loading="lazy" decoding="async" />
													{:else}
														<span class="q-reviewer-pfp q-reviewer-init" aria-hidden="true">{initials(item.claimedBy)}</span>
													{/if}
													<span>{item.claimedBy}</span>
												</span>
											{/if}
										</div>
									{/if}
									{#if hasTagRow}
										<div class="q-badge-line">
											{#each tagReasons as reason (reason)}
												<span
													class="q-badge"
													class:is-info={reason === 'Priority' || reason === 'Pinned' || reason === '2nd pass'}
													class:is-ok={reason === 'Resubmission · Low'}
													class:is-warn={reason === 'Resubmission' || reason === 'Resubmission · Medium'}
													class:is-danger={reason === 'Resubmission · High' || reason === 'Prev. rejected'}
												>
													{reason}
												</span>
											{/each}
										</div>
									{/if}
								</div>
							{/if}

							<div class="q-row-meta num">
								<span class="q-meta-dt" title="Submitted {formatFullDateTime(item.createdAt)}">
									<span class="q-meta-date">{formatShortDate(item.createdAt)}</span>
									<span class="q-meta-time">{formatShortTime(item.createdAt)}</span>
								</span>
								<span class="q-wait-pill" title="Submitted {formatWait(item.daysQueued)} ago · {formatFullDateTime(item.createdAt)}">
									<svg width="11" height="11" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/></svg>
									{formatWait(item.daysQueued)}
								</span>
							</div>

							<svg class="q-chev" width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="m9 18 6-6-6-6"/></svg>
						</div>
					</a>
				{/snippet}

				{#snippet progressRing(done: number, total: number, label: string, tone: 'default' | 'ok' = 'default')}
					<div class="q-ring-chip" title={label} aria-label={label}>
						<svg viewBox="0 0 28 28" class="q-ring" aria-hidden="true">
							<circle cx="14" cy="14" r={RING_R} class="q-ring-track" />
							<circle
								cx="14"
								cy="14"
								r={RING_R}
								class="q-ring-fill"
								class:is-done={tone === 'ok' || (total > 0 && done >= total)}
								stroke-dasharray={RING_C}
								stroke-dashoffset={ringOffset(done, total)}
							/>
						</svg>
						<span class="q-ring-count num">{done}/{total}</span>
					</div>
				{/snippet}

				<!-- Checklist-style cards stack (renders skeleton instantly while streaming) -->
				{#if queueLoading}
					<SkeletonRows groups={2} rowsPerGroup={5} />
				{:else if expressItems.length === 0 && pagedMainItems.length === 0}
					<section class="q-tray">
						<div class="q-empty">
							{#if !queueDatabase.configured && !data.usingMock}
								<h2>No database connected</h2>
								<p>
									Set <code>URTK_CONNECTOR</code> in <code>apps/standalone/.env</code> to load live ships from your host connector, or run with <code>URTK_USE_MOCK=1</code> for sample data
								</p>
							{:else if queueDatabase.configured && !queueDatabase.connected}
								<h2>Can't reach PostgreSQL</h2>
								<p>{queueDatabase.error || 'Verify that your host database connector is reachable'}</p>
							{:else if queuePass === 'second_pass' && preparedSecondPassItems.length === 0}
								<h2>No second-pass ships</h2>
								<p>No submissions are currently held for second-pass review</p>
							{:else if preparedItems.length === 0}
								<h2>All caught up</h2>
								<p>No pending submissions are waiting for review</p>
							{:else}
								<h2>No results</h2>
								<p>No submissions match the current search or filters</p>
								{#if hasActiveFilters}
									<button type="button" class="q-btn-ghost t-press" onclick={resetFilters}>Clear filters</button>
								{/if}
							{/if}
						</div>
					</section>
				{:else}
					<div class="q-cards">
						{#each queueSections as section (section.id)}
							{#if section.id === 'express'}
								{#if expressItems.length > 0}
									<section class="q-tray" aria-label={section.title || 'Express Queue'}>
										<div class="q-tray-head">
											<div class="q-tray-title">
												<h2>{section.title || 'Express Queue'}</h2>
												<span class="q-tray-sub">
													{#if stats.expressOverflow > 0}
														Showing top {expressItems.length} of {stats.expressTotal} · {stats.expressOverflow} more in date queue
													{:else}
														Your returns resubmitted within 7d
													{/if}
												</span>
											</div>
											{@render progressRing(
												expressItems.length,
												Math.max(stats.expressTotal, EXPRESS_QUEUE_CAP),
												`${expressItems.length} shown of ${stats.expressTotal} express returns (top ${EXPRESS_QUEUE_CAP} pinned)`
											)}
										</div>
										<div class="q-tray-body">
											{#each expressItems as item (item.id)}
												{@render renderRow(item)}
											{/each}
										</div>
									</section>
								{/if}
							{:else if section.id === 'date_groups'}
								{#each mainCards as card (card.key)}
									{@const claimed = claimedCount(card.items)}
									<section class="q-tray" class:is-pinned={card.kind === 'pinned'} aria-label={card.label}>
										<div class="q-tray-head">
											<div class="q-tray-title">
												{#if card.kind === 'pinned'}
													<span class="q-tray-dot is-warn" aria-hidden="true"></span>
												{/if}
												<h2>{card.label}</h2>
											</div>
											{@render progressRing(
												claimed,
												card.items.length,
												`${claimed} of ${card.items.length} claimed`
											)}
										</div>
										<div class="q-tray-body">
											{#each card.items as item (item.id)}
												{@render renderRow(item)}
											{/each}
										</div>
									</section>
								{/each}
							{:else if section.component}
								{@const CustomSection = section.component}
								<section class="q-tray" aria-label={section.title || section.id}>
									{#if section.title}
										<div class="q-tray-head">
											<div class="q-tray-title"><h2>{section.title}</h2></div>
										</div>
									{/if}
									<div class="q-tray-body">
										<CustomSection items={filteredItems} {stats} />
									</div>
								</section>
							{/if}
						{/each}
					</div>

					<!-- Pagination for date-wise cards -->
					{#if mainItems.length > 0}
						<footer class="q-footer">
							<span class="q-foot-text num">
								Showing <strong>{pageStart + 1}–{Math.min(pageStart + pageSize, mainItems.length)}</strong> of <strong>{mainItems.length}</strong>
							</span>

							<div class="q-pager" role="navigation" aria-label="Pagination">
								<button
									type="button"
									class="q-pg-btn t-press"
									disabled={safePage <= 1}
									onclick={() => goToPage(safePage - 1)}
								>
									Previous
								</button>
								{#each visiblePages(safePage, totalPages) as p, i (i)}
									{#if p === 'ellipsis'}
										<span class="q-pg-dots">…</span>
									{:else}
										<button
											type="button"
											class="q-pg-btn num t-press"
											class:active={p === safePage}
											onclick={() => goToPage(p)}
										>
											{p}
										</button>
									{/if}
								{/each}
								<button
									type="button"
									class="q-pg-btn t-press"
									disabled={safePage >= totalPages}
									onclick={() => goToPage(safePage + 1)}
								>
									Next
								</button>
							</div>

							<label class="q-limit">
								<span>Per page</span>
								<div class="q-select-wrap is-compact">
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
									<svg class="q-caret" width="10" height="10" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="m6 9 6 6 6-6"/></svg>
								</div>
							</label>
						</footer>
					{/if}
				{/if}
			</div>
		</div>
	</div>

	{#if toast}
		<div class="q-toast" role="status">{toast}</div>
	{/if}
</div>

<style>
	.q-shell {
		height: 100vh;
		display: flex;
		flex-direction: column;
		background: var(--color-tray);
		color: var(--color-fg);
		overflow: hidden;
		font-family: var(--font-sans);
	}
	.q-topbar {
		height: 48px;
		padding: 0 16px;
		display: flex;
		align-items: center;
		justify-content: space-between;
		gap: 12px;
		flex-shrink: 0;
	}
	.q-top-left {
		display: flex;
		align-items: center;
		gap: 8px;
	}
	.q-crumb-sep {
		color: var(--color-fg-faint);
		font-size: 13px;
	}
	.q-crumb {
		font-size: 13px;
		font-weight: 500;
		color: var(--color-fg-muted);
	}
	.q-conn {
		margin-left: 4px;
		font-size: 10.5px;
		font-weight: 600;
		padding: 2px 7px;
		border-radius: var(--r-pill);
		background: var(--color-surface);
		border: 1px solid var(--color-border);
		color: var(--color-fg-muted);
	}
	.q-conn.is-live {
		color: var(--color-ok-text);
		background: var(--color-ok-soft);
		border-color: transparent;
	}
	:global([data-theme='dark']) .q-conn.is-live {
		color: #86efac;
		background: color-mix(in srgb, #22c55e 16%, transparent);
	}
	.q-conn.is-mock {
		color: var(--color-info-text);
		background: var(--color-info-soft);
		border-color: transparent;
	}
	:global([data-theme='dark']) .q-conn.is-mock {
		color: #a5b4fc;
		background: color-mix(in srgb, #6366f1 18%, transparent);
	}
	.q-conn.is-err {
		color: var(--color-danger-text);
		background: var(--color-danger-soft);
		border-color: transparent;
	}
	.q-top-nav {
		display: flex;
		align-items: center;
		gap: 4px;
	}
	.q-icon-btn {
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
	.q-icon-btn:hover {
		color: var(--color-fg);
	}
	.q-me {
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
	.q-me:hover {
		border-color: var(--color-border-strong);
		color: var(--color-fg);
	}
	.q-me img {
		width: 100%;
		height: 100%;
		object-fit: cover;
	}

	.q-frame {
		flex: 1;
		min-height: 0;
		padding: 0 8px 8px;
		display: flex;
	}
	.queue-scroll {
		flex: 1;
		min-height: 0;
		overflow-y: auto;
		background: var(--color-bg);
		border: 1px solid var(--color-frame-border);
		border-radius: 14px;
	}
	.q-inner {
		max-width: 1180px;
		margin: 0 auto;
		padding: 26px 24px 96px;
		display: flex;
		flex-direction: column;
		gap: 16px;
	}

	/* Enhanced title row + nested stacked KPI strip */
	.q-page-head {
		display: flex;
		align-items: center;
		justify-content: space-between;
		flex-wrap: wrap;
		gap: 14px;
	}
	.q-head-left {
		display: flex;
		flex-direction: column;
		gap: 4px;
	}
	.q-title-row {
		display: flex;
		align-items: center;
		gap: 12px;
		flex-wrap: wrap;
	}
	.q-page-head h1 {
		margin: 0;
		font-family: var(--font-display);
		font-size: 22px;
		font-weight: 700;
		letter-spacing: -0.025em;
		line-height: 1.2;
		color: var(--color-fg);
	}
	.q-head-sub {
		margin: 0;
		font-size: 12.5px;
		color: var(--color-fg-muted);
	}
	.q-head-right {
		display: flex;
		align-items: center;
		flex-wrap: wrap;
		gap: 10px;
	}
	.q-kpi-strip {
		display: inline-flex;
		align-items: stretch;
		background: var(--color-surface-2);
		border: 1px solid var(--color-border-strong);
		border-radius: 13px;
		padding: 4px;
		gap: 4px;
	}
	.q-kpi-cell {
		position: relative;
		overflow: hidden;
		background: var(--color-surface);
		border: 1px solid var(--color-border);
		border-radius: 10px;
		padding: 8px 11px 9px;
		min-width: 90px;
		display: flex;
		flex-direction: column;
		justify-content: space-between;
		gap: 4px;
	}
	.q-kpi-cell.tone-waiting {
		background: radial-gradient(circle at 95% 100%, color-mix(in srgb, #6366f1 11%, transparent) 0%, var(--color-surface) 72%);
	}
	.q-kpi-cell.tone-express {
		background: radial-gradient(circle at 95% 100%, color-mix(in srgb, #22c55e 12%, transparent) 0%, var(--color-surface) 72%);
	}
	.q-kpi-cell.tone-resub {
		background: radial-gradient(circle at 95% 100%, color-mix(in srgb, #f59e0b 12%, transparent) 0%, var(--color-surface) 72%);
	}
	.q-kpi-cell.tone-wait {
		background: radial-gradient(circle at 95% 100%, color-mix(in srgb, #64748b 11%, transparent) 0%, var(--color-surface) 72%);
	}
	.q-kpi-cell.tone-alert {
		background: radial-gradient(circle at 95% 100%, color-mix(in srgb, #f43f5e 14%, transparent) 0%, var(--color-surface) 72%);
	}
	:global([data-theme='dark']) .q-kpi-cell.tone-waiting {
		background: radial-gradient(circle at 95% 100%, color-mix(in srgb, #6366f1 18%, transparent) 0%, var(--color-surface) 75%);
	}
	:global([data-theme='dark']) .q-kpi-cell.tone-express {
		background: radial-gradient(circle at 95% 100%, color-mix(in srgb, #22c55e 16%, transparent) 0%, var(--color-surface) 75%);
	}
	:global([data-theme='dark']) .q-kpi-cell.tone-resub {
		background: radial-gradient(circle at 95% 100%, color-mix(in srgb, #f59e0b 16%, transparent) 0%, var(--color-surface) 75%);
	}
	:global([data-theme='dark']) .q-kpi-cell.tone-wait {
		background: radial-gradient(circle at 95% 100%, color-mix(in srgb, #94a3b8 14%, transparent) 0%, var(--color-surface) 75%);
	}
	:global([data-theme='dark']) .q-kpi-cell.tone-alert {
		background: radial-gradient(circle at 95% 100%, color-mix(in srgb, #f43f5e 20%, transparent) 0%, var(--color-surface) 75%);
	}
	.q-kpi-wm {
		position: absolute;
		right: -5px;
		bottom: -7px;
		width: 40px;
		height: 40px;
		transform: rotate(-10deg);
		opacity: 0.13;
		pointer-events: none;
		z-index: 0;
	}
	.q-kpi-cell.tone-waiting .q-kpi-wm {
		color: #6366f1;
	}
	.q-kpi-cell.tone-express .q-kpi-wm {
		color: #16a34a;
	}
	.q-kpi-cell.tone-resub .q-kpi-wm {
		color: #d97706;
	}
	.q-kpi-cell.tone-wait .q-kpi-wm {
		color: #64748b;
	}
	.q-kpi-cell.tone-alert .q-kpi-wm {
		color: #e11d48;
	}
	:global([data-theme='dark']) .q-kpi-wm {
		opacity: 0.2;
	}
	.q-kpi-lbl {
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
	.q-kpi-val {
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
	.q-kpi-cell.tone-express .q-kpi-val {
		font-size: 22px;
		line-height: 1.08;
		margin-top: auto;
	}
	.q-kpi-cell.tone-alert .q-kpi-lbl,
	.q-kpi-cell.tone-alert .q-kpi-val {
		color: var(--color-danger);
	}
	.q-prio-wrap {
		position: relative;
	}
	.q-prio-btn {
		height: 34px;
		padding: 0 12px;
		border-radius: var(--r-pill);
		border: 1px solid var(--color-frame-border);
		background: var(--color-surface);
		color: var(--color-fg);
		font-size: 12.5px;
		font-weight: 500;
		display: inline-flex;
		align-items: center;
		gap: 6px;
		cursor: pointer;
	}
	.q-prio-btn.has-rule {
		border-color: color-mix(in srgb, var(--color-info-dot) 45%, transparent);
		background: var(--color-info-soft);
		color: var(--color-info-text);
	}
	.q-rule-pill {
		height: 34px;
		padding: 0 12px;
		border-radius: var(--r-pill);
		background: var(--color-info-soft);
		color: var(--color-info-text);
		font-size: 12px;
		display: inline-flex;
		align-items: center;
		gap: 4px;
	}
	.q-prio-pop {
		position: absolute;
		top: calc(100% + 6px);
		right: 0;
		width: 280px;
		padding: 14px;
		border-radius: 12px;
		border: 1px solid var(--color-border-strong);
		background: var(--color-surface);
		box-shadow: var(--shadow-pop);
		z-index: 40;
		display: flex;
		flex-direction: column;
		gap: 9px;
	}
	.q-prio-head {
		display: flex;
		align-items: center;
		justify-content: space-between;
		font-size: 13px;
	}
	.q-role-tag {
		font-size: 10px;
		font-weight: 600;
		padding: 2px 6px;
		border-radius: var(--r-pill);
		background: var(--color-surface-2);
		color: var(--color-fg-muted);
	}
	.q-prio-desc {
		margin: 0;
		font-size: 11.5px;
		color: var(--color-fg-muted);
		line-height: 1.4;
	}
	.q-field-row {
		display: grid;
		grid-template-columns: 1fr 1fr;
		gap: 8px;
	}
	.q-field {
		display: flex;
		flex-direction: column;
		gap: 3px;
		font-size: 11px;
		font-weight: 500;
		color: var(--color-fg-muted);
	}
	.q-field select,
	.q-field input {
		height: 30px;
		padding: 0 8px;
		border-radius: 7px;
		border: 1px solid var(--color-border-strong);
		background: var(--color-bg);
		color: var(--color-fg);
		font-size: 12px;
	}
	.q-check {
		display: flex;
		align-items: center;
		gap: 7px;
		font-size: 12px;
		cursor: pointer;
	}
	.q-prio-err {
		margin: 0;
		font-size: 11.5px;
		color: var(--color-danger);
	}
	.q-prio-actions {
		display: flex;
		justify-content: flex-end;
		gap: 6px;
	}
	.q-btn-ghost,
	.q-btn-primary {
		height: 29px;
		padding: 0 11px;
		border-radius: 7px;
		font-size: 12px;
		font-weight: 600;
		cursor: pointer;
	}
	.q-btn-ghost {
		border: 1px solid var(--color-frame-border);
		background: var(--color-surface);
		color: var(--color-fg-muted);
	}
	.q-btn-primary {
		border: 0;
		background: var(--color-cta);
		color: var(--color-on-cta);
	}

	/* Toolbar with click-and-drag PillSwitcher slider */
	.q-toolbar {
		display: flex;
		align-items: center;
		justify-content: space-between;
		flex-wrap: wrap;
		gap: 10px;
	}
	.q-toolbar-right {
		display: flex;
		align-items: center;
		gap: 8px;
		margin-left: auto;
	}
	.q-search {
		width: 196px;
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
	.q-search:focus-within {
		border-color: var(--color-border-strong);
		color: var(--color-fg-muted);
	}
	.q-search input {
		flex: 1;
		min-width: 0;
		border: 0;
		outline: 0;
		background: transparent;
		color: var(--color-fg);
		font-size: 12.5px;
		font-family: var(--font-sans);
	}
	.q-search input::placeholder {
		color: var(--color-fg-faint);
	}
	.q-search-kbd {
		display: inline-flex;
		flex-shrink: 0;
		pointer-events: none;
	}
	.q-search:focus-within .q-search-kbd {
		display: none;
	}
	.q-select-wrap {
		position: relative;
		display: inline-flex;
		align-items: center;
	}
	.q-select-wrap select {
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
	.q-select-wrap select::-ms-expand {
		display: none;
	}
	.q-select-wrap.is-compact select {
		height: 28px;
		padding: 0 22px 0 9px;
	}
	.q-caret {
		position: absolute;
		right: 9px;
		top: 50%;
		transform: translateY(-50%);
		color: var(--color-fg-faint);
		pointer-events: none;
	}

	/* Checklist-style nested tray cards (matches Checks & Flags drawer!) */
	.q-cards {
		display: flex;
		flex-direction: column;
		gap: 14px;
	}
	.q-tray {
		background: var(--color-surface-2);
		border: 1px solid var(--color-border-strong);
		border-radius: 16px;
		padding: 6px;
	}
	.q-tray.is-pinned {
		border-color: color-mix(in srgb, var(--color-warn-dot) 38%, var(--color-border-strong));
	}
	.q-tray-head {
		display: flex;
		align-items: center;
		justify-content: space-between;
		gap: 10px;
		padding: 7px 12px 9px;
	}
	.q-tray-title {
		display: flex;
		align-items: baseline;
		gap: 8px;
	}
	.q-tray-dot {
		align-self: center;
		width: 7px;
		height: 7px;
		border-radius: 50%;
	}
	.q-tray-dot.is-warn {
		background: var(--color-warn-dot);
		box-shadow: 0 0 0 3px var(--color-warn-halo);
	}
	.q-tray-head h2 {
		margin: 0;
		font-family: var(--font-display);
		font-size: 13.5px;
		font-weight: 700;
		letter-spacing: -0.01em;
		color: var(--color-fg);
	}
	.q-tray-sub {
		font-size: 12px;
		color: var(--color-fg-faint);
	}
	.q-ring-chip {
		display: inline-flex;
		align-items: center;
		gap: 6px;
		padding: 2px 8px 2px 3px;
		border-radius: var(--r-pill);
		background: var(--color-surface);
		border: 1px solid var(--color-border);
	}
	.q-ring {
		width: 18px;
		height: 18px;
		transform: rotate(-90deg);
		flex-shrink: 0;
	}
	.q-ring-track {
		fill: none;
		stroke: var(--color-border-strong);
		stroke-width: 2.5;
	}
	.q-ring-fill {
		fill: none;
		stroke: var(--color-fg);
		stroke-width: 2.5;
		stroke-linecap: round;
		transition: stroke-dashoffset 480ms var(--ease-smooth, cubic-bezier(0.22, 1, 0.36, 1));
	}
	.q-ring-fill.is-done {
		stroke: var(--color-ok-dot);
	}
	.q-ring-count {
		font-size: 11px;
		font-weight: 600;
		color: var(--color-fg-muted);
		line-height: 1;
	}
	.q-tray-body {
		background: var(--color-surface);
		border: 1px solid var(--color-border);
		border-radius: 11px;
		overflow: hidden;
	}

	/* Compact 2-cluster row entries inside each card */
	.q-item {
		display: flex;
		align-items: center;
		justify-content: space-between;
		gap: 28px;
		padding: 10px 14px;
		text-decoration: none;
		color: inherit;
		border-bottom: 1px solid var(--color-border);
		transition: background-color 110ms ease;
		content-visibility: auto;
		contain-intrinsic-size: auto 64px;
	}
	.q-item:last-child {
		border-bottom: 0;
	}
	.q-item:hover {
		background: var(--color-surface-2);
	}
	.q-item.is-boosted {
		background: color-mix(in srgb, var(--color-info-soft) 24%, transparent);
	}

	.q-row-left {
		flex: 1;
		min-width: 0;
		display: flex;
		align-items: center;
		gap: 12px;
	}
	.q-thumb {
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
	.q-thumb.is-hw {
		background: color-mix(in srgb, #f59e0b 9%, var(--color-surface-2));
	}
	.q-thumb.is-sw {
		background: color-mix(in srgb, #6366f1 10%, var(--color-surface-2));
	}
	.q-thumb img {
		width: 100%;
		height: 100%;
		object-fit: cover;
		display: block;
	}
	.q-proj-info {
		flex: 1;
		min-width: 0;
		display: flex;
		flex-direction: column;
		gap: 3px;
	}
	.q-proj-top {
		display: flex;
		align-items: center;
		gap: 5px;
		min-width: 0;
	}
	.q-proj-name {
		font-family: var(--font-display);
		font-size: 13.5px;
		font-weight: 600;
		color: var(--color-fg);
		white-space: nowrap;
		overflow: hidden;
		text-overflow: ellipsis;
	}
	.q-meta-pill {
		font-size: 9.5px;
		font-weight: 600;
		padding: 1px 5px;
		border-radius: 4px;
		background: var(--color-surface-2);
		color: var(--color-fg-muted);
		border: 1px solid var(--color-border);
		flex-shrink: 0;
	}
	.q-proj-sub {
		display: flex;
		align-items: center;
		gap: 6px;
		min-width: 0;
		font-size: 12px;
		color: var(--color-fg-muted);
	}
	.q-maker-inline {
		display: inline-flex;
		align-items: center;
		gap: 5px;
		flex-shrink: 0;
	}
	.q-avatar {
		width: 16px;
		height: 16px;
		border-radius: 50%;
		object-fit: cover;
		flex-shrink: 0;
	}
	.q-avatar-init {
		display: grid;
		place-items: center;
		background: var(--color-surface-2);
		border: 1px solid var(--color-border-strong);
		font-size: 8px;
		font-weight: 700;
		color: var(--color-fg-muted);
	}
	.q-maker-name {
		color: var(--color-fg-2);
		font-weight: 500;
		white-space: nowrap;
	}
	.q-sub-dot {
		color: var(--color-fg-faint);
		flex-shrink: 0;
	}
	.q-hours-inline {
		color: var(--color-fg-muted);
		white-space: nowrap;
	}

	.q-row-right {
		flex-shrink: 0;
		display: flex;
		align-items: center;
		gap: 12px;
	}
	.q-row-badges {
		display: flex;
		flex-direction: column;
		align-items: flex-end;
		gap: 3px;
	}
	.q-badge-line {
		display: flex;
		align-items: center;
		justify-content: flex-end;
		gap: 4px;
	}
	.q-reviewer-pill {
		display: inline-flex;
		align-items: center;
		gap: 5px;
		padding: 2px 8px 2px 3px;
		border-radius: var(--r-pill);
		background: var(--color-surface-2);
		border: 1px solid var(--color-border-strong);
		font-size: 10.5px;
		font-weight: 600;
		color: var(--color-fg-2);
		white-space: nowrap;
	}
	.q-reviewer-pfp {
		width: 15px;
		height: 15px;
		border-radius: 50%;
		object-fit: cover;
		flex-shrink: 0;
	}
	.q-reviewer-init {
		display: grid;
		place-items: center;
		background: var(--color-cta);
		color: var(--color-on-cta);
		font-size: 7.5px;
		font-weight: 700;
		line-height: 1;
	}
	.q-badge {
		font-size: 10.5px;
		font-weight: 600;
		padding: 2px 7px;
		border-radius: 5px;
		white-space: nowrap;
	}
	.q-badge.is-ok {
		background: var(--color-ok-soft);
		color: var(--color-ok-text);
	}
	.q-badge.is-warn {
		background: var(--color-warn-soft);
		color: var(--color-warn-text);
	}
	.q-badge.is-danger {
		background: var(--color-danger-soft);
		color: var(--color-danger-text);
	}
	.q-badge.is-info {
		background: var(--color-info-soft);
		color: var(--color-info-text);
	}
	:global([data-theme='dark']) .q-badge.is-ok {
		background: color-mix(in srgb, #22c55e 16%, transparent);
		color: #86efac;
	}
	:global([data-theme='dark']) .q-badge.is-warn {
		background: color-mix(in srgb, #f59e0b 16%, transparent);
		color: #fcd34d;
	}
	:global([data-theme='dark']) .q-badge.is-danger {
		background: color-mix(in srgb, #f43f5e 18%, transparent);
		color: #fda4af;
	}
	:global([data-theme='dark']) .q-badge.is-info {
		background: color-mix(in srgb, #6366f1 18%, transparent);
		color: #a5b4fc;
	}
	.q-row-meta {
		display: inline-flex;
		align-items: center;
		gap: 10px;
		font-size: 12px;
		white-space: nowrap;
	}
	.q-meta-dt {
		display: flex;
		flex-direction: column;
		align-items: flex-end;
		min-width: 56px;
		line-height: 1.25;
	}
	.q-meta-date {
		font-size: 11.5px;
		font-weight: 500;
		color: var(--color-fg-2);
	}
	.q-meta-time {
		font-size: 10.5px;
		color: var(--color-fg-faint);
	}
	.q-wait-pill {
		display: inline-flex;
		align-items: center;
		justify-content: center;
		gap: 4px;
		height: 22px;
		padding: 0 8px;
		border-radius: var(--r-pill);
		background: var(--color-cta);
		color: var(--color-on-cta);
		font-size: 11.5px;
		font-weight: 700;
		line-height: 1;
	}
	.q-wait-pill svg {
		display: block;
		flex-shrink: 0;
	}
	.q-chev {
		color: var(--color-fg-faint);
		flex-shrink: 0;
		transition: transform 130ms ease, color 130ms ease;
	}
	.q-item:hover .q-chev {
		color: var(--color-fg);
		transform: translateX(2px);
	}

	/* Empty state */
	.q-empty {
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
	.q-empty h2 {
		margin: 0;
		font-family: var(--font-display);
		font-size: 15px;
		font-weight: 700;
	}
	.q-empty p {
		margin: 0;
		max-width: 420px;
		font-size: 12.5px;
		color: var(--color-fg-muted);
		line-height: 1.5;
	}
	.q-empty code {
		font-family: var(--font-mono);
		font-size: 11.5px;
		padding: 1px 5px;
		border-radius: 4px;
		background: var(--color-surface-2);
		border: 1px solid var(--color-border);
	}

	/* Pagination footer */
	.q-footer {
		display: flex;
		align-items: center;
		justify-content: space-between;
		flex-wrap: wrap;
		gap: 10px;
		padding: 10px 14px;
		border-radius: 12px;
		background: var(--color-surface);
		border: 1px solid var(--color-border);
		box-shadow: var(--shadow-xs);
		font-size: 12px;
		color: var(--color-fg-muted);
	}
	.q-foot-text strong {
		color: var(--color-fg-2);
		font-weight: 600;
	}
	.q-pager {
		display: inline-flex;
		align-items: center;
		gap: 4px;
	}
	.q-pg-btn {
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
	.q-pg-btn:disabled {
		opacity: 0.38;
		cursor: not-allowed;
	}
	.q-pg-btn.active {
		background: var(--color-cta);
		border-color: var(--color-cta);
		color: var(--color-on-cta);
		font-weight: 600;
	}
	.q-pg-dots {
		padding: 0 4px;
		color: var(--color-fg-faint);
	}
	.q-limit {
		display: inline-flex;
		align-items: center;
		gap: 7px;
	}
	.q-toast {
		position: fixed;
		bottom: 18px;
		left: 50%;
		transform: translateX(-50%);
		padding: 8px 14px;
		border-radius: var(--r-pill);
		background: var(--color-fg);
		color: var(--color-bg);
		font-size: 12.5px;
		font-weight: 500;
		box-shadow: var(--shadow-pop);
		z-index: 60;
	}
	@media (max-width: 780px) {
		.q-item {
			gap: 10px;
		}
		.q-meta-dt {
			display: none;
		}
		.q-search {
			width: 150px;
		}
	}
</style>
