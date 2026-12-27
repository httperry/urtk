<script lang="ts">
	import { onMount, untrack } from 'svelte';
	import { browser } from '$app/environment';
	import PillSwitcher from '@urtk/workspace/PillSwitcher';
	import RollNumber from '@urtk/workspace/RollNumber';
	import ReactMount from '$lib/components/ReactMount.svelte';
	import BrandMark from '$lib/components/BrandMark.svelte';
	import GlobalSearch from '$lib/components/GlobalSearch.svelte';
	import { readClientCache, writeClientCache } from '$lib/client-cache';
	import { BudgetDonut } from '$lib/bencho/budget-donut/BudgetDonut';
	import { ContextMeter } from '$lib/bencho/context-meter/ContextMeter';
	import { loadPreferences } from '$lib/preferences';
	import {
		getOrderedOverviewCards,
		getOrderedOverviewKpis,
		resolveYswsConfig,
		type YswsConfigOverride
	} from '$lib/ysws-config';
	import type { DashboardRoleView } from './+page.server';

	let { data } = $props();

	type OverviewStreamPayload = Awaited<typeof data.streamedOverview>;
	const OVERVIEW_CACHE_KEY = 'overview';
	const cachedOverview = browser ? readClientCache<OverviewStreamPayload>(OVERVIEW_CACHE_KEY) : null;

	const EMPTY_STATS: OverviewStreamPayload['stats'] = {
		total: 0,
		expressShown: 0,
		expressOverflow: 0,
		expressTotal: 0,
		expressDisplayLimit: 5,
		resubCount: 0,
		resubLow: 0,
		resubMed: 0,
		resubHigh: 0,
		freshCount: 0,
		hardwareCount: 0,
		softwareCount: 0,
		flaggedCount: 0,
		highFlagCount: 0,
		claimedCount: 0,
		secondPassReady: 0,
		medianWaitDays: 0,
		oldestWaitDays: 0,
		reviewed30d: null
	};

	let overviewPayload = $state<OverviewStreamPayload | null>(cachedOverview?.data ?? null);
	let overviewLoading = $state(!cachedOverview);
	let overviewSyncing = $state(true);

	$effect(() => {
		const promise = data.streamedOverview;
		let alive = true;
		overviewSyncing = true;
		promise
			.then((payload) => {
				if (!alive) return;
				overviewPayload = payload;
				overviewLoading = false;
				overviewSyncing = false;
				writeClientCache(OVERVIEW_CACHE_KEY, payload);
			})
			.catch((err) => {
				if (!alive) return;
				if (!overviewPayload) {
					overviewPayload = {
						upNext: [],
						ageBuckets: [],
						tierBuckets: [],
						activitySeries: [],
						activityIsDemo: false,
						stats: EMPTY_STATS,
						database: {
							configured: Boolean(data.databaseConfigured),
							connected: false,
							error: err instanceof Error ? err.message : 'Failed to load overview'
						}
					};
				}
				overviewLoading = false;
				overviewSyncing = false;
			});
		return () => {
			alive = false;
		};
	});

	let ovStats = $derived(overviewPayload?.stats ?? EMPTY_STATS);
	let ovUpNext = $derived(overviewPayload?.upNext ?? []);
	let ovAgeBuckets = $derived(overviewPayload?.ageBuckets ?? []);
	let ovTierBuckets = $derived(overviewPayload?.tierBuckets ?? []);
	let ovActivitySeries = $derived(overviewPayload?.activitySeries ?? []);
	let ovActivityIsDemo = $derived(overviewPayload?.activityIsDemo ?? false);
	let ovDatabase = $derived(
		overviewPayload?.database ?? {
			configured: Boolean(data.databaseConfigured),
			connected: Boolean(data.databaseConfigured)
		}
	);
	let customViewData = $derived({
		...data,
		stats: ovStats,
		upNext: ovUpNext,
		ageBuckets: ovAgeBuckets,
		tierBuckets: ovTierBuckets,
		activitySeries: ovActivitySeries,
		activityIsDemo: ovActivityIsDemo,
		database: ovDatabase
	});

	let yswsConfig = $derived(
		resolveYswsConfig((data as { yswsConfig?: YswsConfigOverride }).yswsConfig)
	);
	let visibleKpis = $derived(getOrderedOverviewKpis(yswsConfig));
	let mainLeftCards = $derived(getOrderedOverviewCards(yswsConfig, 'main_left'));
	let mainRightCards = $derived(getOrderedOverviewCards(yswsConfig, 'main_right'));
	let bottomCards = $derived(getOrderedOverviewCards(yswsConfig, 'bottom'));
	let bottomGridCols = $derived.by(() => {
		if (bottomCards.length === 0) return '1fr';
		const isDefaultOrder =
			bottomCards.length === 3 &&
			bottomCards[0].id === 'wait_age' &&
			bottomCards[1].id === 'up_next' &&
			bottomCards[2].id === 'shortcuts';
		if (isDefaultOrder) return 'minmax(0, 1fr) minmax(0, 1.25fr) minmax(0, 0.85fr)';
		return bottomCards
			.map((card) =>
				card.id === 'up_next'
					? 'minmax(0, 1.25fr)'
					: card.id === 'shortcuts'
						? 'minmax(0, 0.85fr)'
						: 'minmax(0, 1fr)'
			)
			.join(' ');
	});
	let theme = $state<'light' | 'dark'>('light');
	let failedCovers = $state<Record<string, boolean>>({});
	let previewRole = $state<string>('reviewer');
	let rangeKey = $state<string>('30');
	let donutStyle = $state<'Flat' | '3D'>('Flat');
	let rangeDays = $derived<7 | 14 | 30>(Number(rangeKey) as 7 | 14 | 30);
	let hoverIdx = $state<number | null>(null);
	let lastHoverIdx = $state<number>(0);
	let cursorFrac = $state<number>(0);
	let chartWrapEl = $state<HTMLDivElement | null>(null);
	let chartWrapW = $state(600);
	let chartWrapH = $state(290);
	let ttCardEl = $state<HTMLDivElement | null>(null);
	let ttW = $state(156);

	$effect(() => {
		void rangeKey;
		hoverIdx = null;
	});

	$effect(() => {
		if (!chartWrapEl) return;
		const ro = new ResizeObserver((entries) => {
			const rect = entries[0]?.contentRect;
			if (!rect) return;
			if (rect.width > 0) chartWrapW = rect.width;
			if (rect.height > 0) chartWrapH = rect.height;
		});
		ro.observe(chartWrapEl);
		return () => ro.disconnect();
	});

	$effect(() => {
		if (ttCardEl) ttW = ttCardEl.offsetWidth || 156;
	});

	$effect(() => {
		if (hoverIdx !== null) lastHoverIdx = hoverIdx;
	});

	let activeRole = $derived<DashboardRoleView>(
		(data.usingMock ? previewRole : data.roleView) as DashboardRoleView
	);

	const ROLE_TABS = [
		{ id: 'reviewer', label: 'Reviewer' },
		{ id: 'second_pass', label: 'Second pass' },
		{ id: 'lead', label: 'Lead' }
	];

	const RANGE_TABS = [
		{ id: '7', label: '7d' },
		{ id: '14', label: '14d' },
		{ id: '30', label: '30d' }
	];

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

	onMount(() => {
		const prefs = loadPreferences();
		rangeKey = prefs.overviewDefaultRange;
		donutStyle = prefs.defaultDonutStyle;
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
		const onPrefs = () => {
			const next = loadPreferences();
			theme = document.documentElement.getAttribute('data-theme') === 'dark' ? 'dark' : 'light';
			if (next.overviewDefaultRange !== rangeKey) rangeKey = next.overviewDefaultRange;
			if (next.defaultDonutStyle !== donutStyle) donutStyle = next.defaultDonutStyle;
		};
		window.addEventListener('urtk-preferences-changed', onPrefs);
		return () => window.removeEventListener('urtk-preferences-changed', onPrefs);
	});

	function formatWait(days: number | undefined): string {
		if (days === undefined || days < 1 / 24) return '<1h';
		if (days < 1) return `${Math.max(1, Math.floor(days * 24))}h`;
		return `${Math.floor(days)}d`;
	}

	function formatMedian(days: number): string {
		if (!Number.isFinite(days) || days <= 0) return '0h';
		if (days < 1) return `${Math.max(1, Math.round(days * 24))}h`;
		return `${days.toFixed(1)}d`;
	}

	function initials(name: string): string {
		const parts = name.trim().split(/\s+/).filter(Boolean);
		if (parts.length === 0) return '?';
		if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
		return `${parts[0][0]}${parts[parts.length - 1][0]}`.toUpperCase();
	}

	// Smooth Catmull-Rom -> cubic Bezier SVG path builder
	type Pt = { x: number; y: number };
	function smoothPath(pts: Pt[]): string {
		if (pts.length === 0) return '';
		if (pts.length === 1) return `M ${pts[0].x} ${pts[0].y}`;
		let d = `M ${pts[0].x.toFixed(2)} ${pts[0].y.toFixed(2)}`;
		for (let i = 0; i < pts.length - 1; i++) {
			const p0 = pts[Math.max(0, i - 1)];
			const p1 = pts[i];
			const p2 = pts[i + 1];
			const p3 = pts[Math.min(pts.length - 1, i + 2)];
			const cp1x = p1.x + (p2.x - p0.x) / 6;
			const cp1y = p1.y + (p2.y - p0.y) / 6;
			const cp2x = p2.x - (p3.x - p1.x) / 6;
			const cp2y = p2.y - (p3.y - p1.y) / 6;
			d += ` C ${cp1x.toFixed(2)} ${cp1y.toFixed(2)}, ${cp2x.toFixed(2)} ${cp2y.toFixed(2)}, ${p2.x.toFixed(2)} ${p2.y.toFixed(2)}`;
		}
		return d;
	}

	// Activity area chart geometry — fills the full card height cleanly with 1:1 SVG pixels
	const PAD_L = 30;
	const PAD_R = 12;
	const PAD_T = 10;
	const PAD_B = 22;
	let CH_W = $derived(Math.max(280, Math.round(chartWrapW)));
	let CH_H = $derived(Math.max(220, Math.round(chartWrapH)));
	let PLOT_W = $derived(Math.max(100, CH_W - PAD_L - PAD_R));
	let PLOT_H = $derived(Math.max(100, CH_H - PAD_T - PAD_B));

	const MORPH_N = 60;
	let dispSub = $state<number[]>([]);
	let dispApp = $state<number[]>([]);
	let dispRet = $state<number[]>([]);
	let dispYMax = $state<number>(25);
	let morphRaf = 0;
	let morphReady = false;

	function resampleValues(values: number[], n = MORPH_N): number[] {
		if (values.length === 0) return [];
		if (values.length === 1) return Array.from({ length: n }, () => values[0]);
		const pts: Pt[] = values.map((v, i) => ({ x: i / (values.length - 1), y: v }));
		const out: number[] = [];
		for (let k = 0; k < n; k++) {
			const x = k / (n - 1);
			out.push(Math.max(0, sampleSmoothY(pts, x)));
		}
		return out;
	}

	let series = $derived(ovActivitySeries.slice(-rangeDays));
	let totalSubs = $derived(series.reduce((s, p) => s + p.submissions, 0));
	let totalApprovals = $derived(series.reduce((s, p) => s + p.approvals, 0));
	let totalReturns = $derived(series.reduce((s, p) => s + p.returns, 0));
	let approvalRate = $derived(
		totalApprovals + totalReturns > 0
			? Math.round((totalApprovals / (totalApprovals + totalReturns)) * 100)
			: 0
	);
	let returnRate = $derived(
		totalApprovals + totalReturns > 0 ? 100 - approvalRate : 0
	);

	let yMax = $derived.by(() => {
		const peak = Math.max(
			4,
			...series.flatMap((p) => [p.submissions, p.approvals, p.returns])
		);
		const step = peak <= 10 ? 2 : peak <= 25 ? 5 : peak <= 60 ? 10 : 20;
		return Math.ceil(peak / step) * step;
	});
	let targetSubVals = $derived(resampleValues(series.map((p) => p.submissions)));
	let targetAppVals = $derived(resampleValues(series.map((p) => p.approvals)));
	let targetRetVals = $derived(resampleValues(series.map((p) => p.returns)));

	$effect(() => {
		const toSub = targetSubVals;
		const toApp = targetAppVals;
		const toRet = targetRetVals;
		const toMax = yMax;
		if (toSub.length === 0) {
			dispSub = [];
			dispApp = [];
			dispRet = [];
			dispYMax = toMax;
			return;
		}
		const { fromSub, fromApp, fromRet, fromMax, ready } = untrack(() => ({
			fromSub: dispSub.slice(),
			fromApp: dispApp.slice(),
			fromRet: dispRet.slice(),
			fromMax: dispYMax,
			ready: morphReady
		}));
		if (
			!ready ||
			!browser ||
			fromSub.length !== toSub.length ||
			window.matchMedia('(prefers-reduced-motion: reduce)').matches
		) {
			dispSub = toSub;
			dispApp = toApp;
			dispRet = toRet;
			dispYMax = toMax;
			morphReady = true;
			return;
		}
		cancelAnimationFrame(morphRaf);
		const start = performance.now();
		const dur = 420;
		const step = (now: number) => {
			const raw = Math.min(1, (now - start) / dur);
			// Smooth ease-out cubic
			const t = 1 - Math.pow(1 - raw, 3);
			dispSub = toSub.map((v, i) => fromSub[i] + (v - fromSub[i]) * t);
			dispApp = toApp.map((v, i) => fromApp[i] + (v - fromApp[i]) * t);
			dispRet = toRet.map((v, i) => fromRet[i] + (v - fromRet[i]) * t);
			dispYMax = fromMax + (toMax - fromMax) * t;
			if (raw < 1) {
				morphRaf = requestAnimationFrame(step);
			} else {
				morphRaf = 0;
			}
		};
		morphRaf = requestAnimationFrame(step);
		return () => cancelAnimationFrame(morphRaf);
	});

	let yTicks = $derived([0, 0.25, 0.5, 0.75, 1].map((f) => Math.round(dispYMax * f)));

	function xAt(i: number, len: number): number {
		if (len <= 1) return PAD_L + PLOT_W / 2;
		return PAD_L + (i / (len - 1)) * PLOT_W;
	}
	function yAt(val: number, maxVal = dispYMax): number {
		const denom = maxVal > 0 ? maxVal : 1;
		return PAD_T + PLOT_H - (Math.max(0, Math.min(denom, val)) / denom) * PLOT_H;
	}

	let subPts = $derived(dispSub.map((v, i) => ({ x: xAt(i, dispSub.length), y: yAt(v) })));
	let appPts = $derived(dispApp.map((v, i) => ({ x: xAt(i, dispApp.length), y: yAt(v) })));
	let retPts = $derived(dispRet.map((v, i) => ({ x: xAt(i, dispRet.length), y: yAt(v) })));

	let subLine = $derived(smoothPath(subPts));
	let appLine = $derived(smoothPath(appPts));
	let retLine = $derived(smoothPath(retPts));

	function areaFrom(line: string, pts: Pt[]): string {
		if (!line || pts.length === 0) return '';
		const base = PAD_T + PLOT_H;
		return `${line} L ${pts[pts.length - 1].x.toFixed(2)} ${base} L ${pts[0].x.toFixed(2)} ${base} Z`;
	}

	let subArea = $derived(areaFrom(subLine, subPts));
	let appArea = $derived(areaFrom(appLine, appPts));
	let retArea = $derived(areaFrom(retLine, retPts));

	let xTickIndices = $derived.by(() => {
		const n = series.length;
		if (n <= 7) return series.map((_, i) => i);
		const step = n <= 14 ? 2 : 5;
		const out: number[] = [];
		for (let i = 0; i < n; i += step) out.push(i);
		if (out[out.length - 1] !== n - 1) out.push(n - 1);
		return out;
	});

	function cubicAt(a: number, b: number, c: number, d: number, t: number): number {
		const mt = 1 - t;
		return mt * mt * mt * a + 3 * mt * mt * t * b + 3 * mt * t * t * c + t * t * t * d;
	}

	// Sample exact Y on the Catmull-Rom cubic Bezier stroke at any continuous X
	function sampleSmoothY(pts: Pt[], x: number): number {
		const n = pts.length;
		if (n === 0) return PAD_T + PLOT_H;
		if (n === 1 || x <= pts[0].x) return pts[0].y;
		if (x >= pts[n - 1].x) return pts[n - 1].y;
		let i = 0;
		while (i < n - 2 && pts[i + 1].x < x) i++;
		const p0 = pts[Math.max(0, i - 1)];
		const p1 = pts[i];
		const p2 = pts[i + 1];
		const p3 = pts[Math.min(n - 1, i + 2)];
		const cp1x = p1.x + (p2.x - p0.x) / 6;
		const cp1y = p1.y + (p2.y - p0.y) / 6;
		const cp2x = p2.x - (p3.x - p1.x) / 6;
		const cp2y = p2.y - (p3.y - p1.y) / 6;
		let lo = 0;
		let hi = 1;
		for (let k = 0; k < 8; k++) {
			const mid = (lo + hi) * 0.5;
			if (cubicAt(p1.x, cp1x, cp2x, p2.x, mid) < x) lo = mid;
			else hi = mid;
		}
		return cubicAt(p1.y, cp1y, cp2y, p2.y, (lo + hi) * 0.5);
	}

	function pickChartIndex(e: PointerEvent) {
		if (series.length === 0) return;
		const rect = (e.currentTarget as SVGSVGElement).getBoundingClientRect();
		const relX = ((e.clientX - rect.left) / rect.width) * CH_W;
		const clamped = Math.max(PAD_L, Math.min(PAD_L + PLOT_W, relX));
		const frac = (clamped - PAD_L) / PLOT_W;
		cursorFrac = frac;
		hoverIdx = Math.max(0, Math.min(series.length - 1, Math.round(frac * (series.length - 1))));
	}

	let safeHoverIdx = $derived(Math.min(lastHoverIdx, Math.max(0, series.length - 1)));
	let activePt = $derived(series[safeHoverIdx] ?? null);
	let cursorSvgX = $derived(PAD_L + cursorFrac * PLOT_W);
	let subDotY = $derived(sampleSmoothY(subPts, cursorSvgX));
	let appDotY = $derived(sampleSmoothY(appPts, cursorSvgX));
	let retDotY = $derived(sampleSmoothY(retPts, cursorSvgX));
	let cursorPxX = $derived((cursorSvgX / CH_W) * chartWrapW);
	let tooltipFlipLeft = $derived(cursorPxX + 12 + ttW > chartWrapW - 4 && cursorPxX - 12 - ttW >= 4);

	let tierItems = $derived(
		ovTierBuckets.map((b) => ({
			name: b.label.replace('Tier ', 'T'),
			amount: b.count,
			hue: b.color
		}))
	);
	let ageItems = $derived(
		ovAgeBuckets.map((b) => ({
			name: b.label,
			amount: b.count,
			hue: b.color
		}))
	);
	let kindItems = $derived([
		{ id: 'hardware', name: 'Hardware', k: ovStats.hardwareCount, color: '#f59e0b' },
		{ id: 'software', name: 'Software', k: ovStats.softwareCount, color: '#3b82f6' }
	]);

	let roleLabel = $derived(
		activeRole === 'lead' ? 'Lead' : activeRole === 'second_pass' ? 'Second pass' : 'Reviewer'
	);
	let roleSubtitle = $derived(
		activeRole === 'lead'
			? 'Submission throughput, approval trends, and SLA health across the team'
			: activeRole === 'second_pass'
				? 'Second-pass readiness, return rates, and aging submissions'
				: 'Your express returns, wait aging, and daily review flow'
	);
	let greeting = $derived(
		data.reviewerName && data.reviewerName !== 'You'
			? `Welcome back, ${data.reviewerName.split(' ')[0]}`
			: 'Review Overview'
	);
</script>

<svelte:head>
	<title>Overview — URTK</title>
</svelte:head>

<div class="ov-shell">
	<header class="ov-topbar">
		<div class="ov-top-left">
			<BrandMark />
			{#if data.usingMock}
				<span class="ov-conn is-mock" title="Using offline mock ships (URTK_USE_MOCK=1)">Demo</span>
			{:else if !ovDatabase.configured}
				<span class="ov-conn is-off" title="Set URTK_CONNECTOR in apps/standalone/.env">No DB</span>
			{:else if !ovDatabase.connected}
				<span class="ov-conn is-err" title={ovDatabase.error || 'Database unreachable'}>Offline</span>
			{:else if overviewSyncing && !overviewLoading}
				<span class="ov-conn is-live" title="Refreshing live overview">Syncing…</span>
			{:else}
				<span class="ov-conn is-live" title="Connected to host database">Live</span>
			{/if}
		</div>

		<div class="ov-top-center">
			<GlobalSearch mode="centered" config={yswsConfig.search} />
		</div>

		<nav class="ov-top-nav" aria-label="Workspace navigation">
			<button
				type="button"
				class="ov-icon-btn t-press"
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
				<a class="ov-me" href="/settings" title="{data.reviewerName} — Settings" aria-label="Open settings">
					{#if data.reviewerAvatarUrl}
						<img src={data.reviewerAvatarUrl} alt={data.reviewerName} />
					{:else}
						{initials(data.reviewerName)}
					{/if}
				</a>
			{/if}
		</nav>
	</header>

	<div class="ov-frame">
		<div class="ov-scroll">
			<div class="ov-inner">
				<!-- Hero -->
				<section class="ov-hero">
					<div class="ov-hero-copy">
						<div class="ov-title-line">
							<h1>{greeting}</h1>
							<span class="ov-role-badge">{roleLabel}</span>
						</div>
						<p>{roleSubtitle}</p>
					</div>

					<div class="ov-hero-actions">
						{#if data.usingMock}
							<PillSwitcher
								options={ROLE_TABS}
								bind:value={previewRole}
								ariaLabel="Preview dashboard role"
							/>
						{/if}
						<a class="ov-btn-primary t-press" data-tour="ov-open-queue" href="/queue">
							<span>Open Queue</span>
							<svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M5 12h14"/><path d="m12 5 7 7-7 7"/></svg>
						</a>
					</div>
				</section>

				<!-- KPI Cards (Sentence case + subtle corner watermark icons, driven by YSWS config) -->
				{#if visibleKpis.length > 0}
					<section
						class="ov-kpi-grid"
						data-tour="ov-kpis"
						aria-label="Key metrics"
						style:grid-template-columns={visibleKpis.length === 4 ? undefined : `repeat(${Math.min(visibleKpis.length, 4)}, minmax(0, 1fr))`}
					>
						{#each visibleKpis as kpi (kpi.id)}
							{#if overviewLoading && (kpi.id === 'waiting' || kpi.id === 'role_primary' || kpi.id === 'median_wait' || kpi.id === 'role_secondary')}
								<div class="ov-stat-card ov-sk-card" aria-busy="true" aria-label="Loading metric">
									<span class="ov-sk-bar ov-sk-kpi-lbl"></span>
									<span class="ov-sk-bar ov-sk-kpi-val"></span>
									<span class="ov-sk-bar ov-sk-kpi-sub"></span>
								</div>
							{:else if kpi.id === 'waiting'}
								<div class="ov-stat-card tone-{kpi.tone ?? 'indigo'}">
									<span class="ov-stat-lbl">
										<svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="3" y="4" width="18" height="16" rx="3"/><path d="M3 13h5l2 3h4l2-3h5"/></svg>
										{kpi.label ?? 'Waiting in queue'}
									</span>
									<strong class="ov-stat-val num"><RollNumber value={ovStats.total} /></strong>
									<span class="ov-stat-sub">{ovStats.resubCount} resubmission{ovStats.resubCount === 1 ? '' : 's'} · {ovStats.freshCount} new</span>
									<svg class="ov-stat-wm" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="3" y="4" width="18" height="16" rx="3"/><path d="M3 13h5l2 3h4l2-3h5"/></svg>
								</div>
							{:else if kpi.id === 'role_primary'}
								<div class="ov-stat-card tone-{kpi.tone ?? 'ok'}">
									<span class="ov-stat-lbl">
										<svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><polygon points="13 2 3 14 12 14 11 22 21 10 12 10 13 2"/></svg>
										{kpi.label ?? (activeRole === 'lead' ? 'Active locks' : activeRole === 'second_pass' ? 'Second-pass ready' : 'Express returns')}
									</span>
									<strong class="ov-stat-val num">
										{#if activeRole === 'lead'}
											<RollNumber value={ovStats.claimedCount} />
										{:else if activeRole === 'second_pass'}
											<RollNumber value={ovStats.secondPassReady} />
										{:else}
											<RollNumber value={ovStats.expressTotal} />
										{/if}
									</strong>
									<span class="ov-stat-sub">
										{#if activeRole === 'lead'}
											{Math.max(0, ovStats.total - ovStats.claimedCount)} waiting unclaimed
										{:else if activeRole === 'second_pass'}
											Cleared first-pass check
										{:else if ovStats.expressOverflow > 0}
											Top {ovStats.expressDisplayLimit} shown · {ovStats.expressOverflow} more waiting
										{:else}
											Top {ovStats.expressDisplayLimit} pinned in queue
										{/if}
									</span>
									<svg class="ov-stat-wm" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><polygon points="13 2 3 14 12 14 11 22 21 10 12 10 13 2"/></svg>
								</div>
							{:else if kpi.id === 'median_wait'}
								<div class="ov-stat-card tone-{kpi.tone ?? 'slate'}">
									<span class="ov-stat-lbl">
										<svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/></svg>
										{kpi.label ?? 'Median wait'}
									</span>
									<strong class="ov-stat-val num"><RollNumber value={formatMedian(ovStats.medianWaitDays)} /></strong>
									<span class="ov-stat-sub">Oldest ship waiting {formatWait(ovStats.oldestWaitDays)}</span>
									<svg class="ov-stat-wm" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/></svg>
								</div>
							{:else if kpi.id === 'role_secondary'}
								<div class="ov-stat-card tone-{kpi.tone ?? 'rose'}">
									<span class="ov-stat-lbl">
										{#if activeRole === 'lead' && ovStats.reviewed30d !== null}
											<svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M22 11.08V12a10 10 0 1 1-5.93-9.14"/><polyline points="22 4 12 14.01 9 11.01"/></svg>
											{kpi.label ?? 'Reviewed (30d)'}
										{:else}
											<svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M4 15s1-1 4-1 5 2 8 2 4-1 4-1V3s-1 1-4 1-5-2-8-2-4 1-4 1z"/><line x1="4" x2="4" y1="22" y2="15"/></svg>
											{kpi.label ?? 'Flagged ships'}
										{/if}
									</span>
									<strong class="ov-stat-val num">
										<RollNumber value={activeRole === 'lead' && ovStats.reviewed30d !== null ? ovStats.reviewed30d : ovStats.flaggedCount} />
									</strong>
									<span class="ov-stat-sub">
										{ovStats.highFlagCount} high severity
									</span>
									{#if activeRole === 'lead' && ovStats.reviewed30d !== null}
										<svg class="ov-stat-wm" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M22 11.08V12a10 10 0 1 1-5.93-9.14"/><polyline points="22 4 12 14.01 9 11.01"/></svg>
									{:else}
										<svg class="ov-stat-wm" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M4 15s1-1 4-1 5 2 8 2 4-1 4-1V3s-1 1-4 1-5-2-8-2-4 1-4 1z"/><line x1="4" x2="4" y1="22" y2="15"/></svg>
									{/if}
								</div>
							{:else if kpi.component}
								{@const CustomKpi = kpi.component}
								<CustomKpi data={customViewData} role={activeRole} {theme} />
							{/if}
						{/each}
					</section>
				{/if}

				<!-- Main 2/3 Area Chart + 1/3 Split Rings (driven by YSWS config) -->
				{#if mainLeftCards.length > 0 || mainRightCards.length > 0}
					<section
						class="ov-main-split"
						style:grid-template-columns={mainLeftCards.length > 0 && mainRightCards.length > 0 ? undefined : '1fr'}
					>
						{#each mainLeftCards as card (card.id)}
							{#if card.id === 'activity'}
								<div class="ov-tray ov-area-tray">
									<div class="ov-tray-head">
										<div class="ov-head-title">
											<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><polyline points="22 12 18 12 15 21 9 3 6 12 2 12"/></svg>
											<h2>{card.title}</h2>
											{#if ovActivityIsDemo}
												<span class="ov-demo-tag">Sample trend</span>
											{/if}
										</div>

										<div class="ov-range-wrap">
											<PillSwitcher
												options={RANGE_TABS}
												bind:value={rangeKey}
												ariaLabel="Time range"
											/>
										</div>
									</div>

									<div class="ov-tray-body ov-area-body">
										<div class="ov-area-kpis num">
											{#if overviewLoading}
												{#each [0, 1, 2] as si (si)}
													<div class="ov-area-kpi">
														<span class="ov-sk-bar ov-sk-mini-lbl"></span>
														<span class="ov-sk-bar ov-sk-mini-val"></span>
													</div>
												{/each}
											{:else}
												<div class="ov-area-kpi">
													<span class="ov-kpi-key"><i class="ov-sq is-sub"></i>Submissions</span>
													<strong><RollNumber value={totalSubs} /></strong>
												</div>
												<div class="ov-area-kpi">
													<span class="ov-kpi-key"><i class="ov-sq is-app"></i>Approvals</span>
													<strong><RollNumber value={totalApprovals} /><small>{approvalRate}%</small></strong>
												</div>
												<div class="ov-area-kpi">
													<span class="ov-kpi-key"><i class="ov-sq is-ret"></i>Returns</span>
													<strong><RollNumber value={totalReturns} /><small>{returnRate}%</small></strong>
												</div>
											{/if}
										</div>

										{#if overviewLoading}
											<div class="ov-sk-chart" aria-busy="true" aria-label="Loading activity chart">
												<span class="ov-sk-bar ov-sk-chart-line"></span>
												<span class="ov-sk-bar ov-sk-chart-line is-mid"></span>
												<span class="ov-sk-bar ov-sk-chart-line is-low"></span>
											</div>
										{:else if series.length === 0}
											<div class="ov-empty">Connect PostgreSQL to view live daily submissions, approvals, and returns.</div>
										{:else}
											<div class="ov-chart-wrap" bind:this={chartWrapEl}>
												<svg
													viewBox="0 0 {CH_W} {CH_H}"
													class="ov-area-svg"
													onpointerenter={pickChartIndex}
													onpointermove={pickChartIndex}
													onpointerleave={() => (hoverIdx = null)}
													role="img"
													aria-label="Submissions, approvals, and returns area line chart"
												>
													<defs>
														<linearGradient id="gradSub" x1="0" y1="0" x2="0" y2="1">
															<stop offset="0%" stop-color="#6366f1" stop-opacity="0.22" />
															<stop offset="100%" stop-color="#6366f1" stop-opacity="0.01" />
														</linearGradient>
														<linearGradient id="gradApp" x1="0" y1="0" x2="0" y2="1">
															<stop offset="0%" stop-color="#22c55e" stop-opacity="0.20" />
															<stop offset="100%" stop-color="#22c55e" stop-opacity="0.01" />
														</linearGradient>
														<linearGradient id="gradRet" x1="0" y1="0" x2="0" y2="1">
															<stop offset="0%" stop-color="#f59e0b" stop-opacity="0.20" />
															<stop offset="100%" stop-color="#f59e0b" stop-opacity="0.01" />
														</linearGradient>
													</defs>

													{#each yTicks as tick, i (i)}
														{@const y = yAt(tick)}
														<line x1={PAD_L} y1={y} x2={CH_W - PAD_R} y2={y} class="ov-grid-line" />
														<text x={PAD_L - 8} y={y + 3.5} text-anchor="end" class="ov-axis-lbl">{tick}</text>
													{/each}

													{#each xTickIndices as idx (idx)}
														<text x={xAt(idx, series.length)} y={CH_H - 7} text-anchor="middle" class="ov-axis-lbl">
															{series[idx].label}
														</text>
													{/each}

													<path d={subArea} fill="url(#gradSub)" />
													<path d={appArea} fill="url(#gradApp)" />
													<path d={retArea} fill="url(#gradRet)" />

													<path d={subLine} fill="none" stroke="#6366f1" stroke-width="1.9" stroke-linecap="round" />
													<path d={appLine} fill="none" stroke="#22c55e" stroke-width="1.9" stroke-linecap="round" />
													<path d={retLine} fill="none" stroke="#f59e0b" stroke-width="1.9" stroke-linecap="round" />

													{#if series.length > 0 && activePt}
														<g class="ov-hover-group" class:is-visible={hoverIdx !== null}>
															<line
																x1={cursorSvgX}
																y1={PAD_T}
																x2={cursorSvgX}
																y2={PAD_T + PLOT_H}
																class="ov-crosshair"
															/>
															<circle
																cx={cursorSvgX}
																cy={subDotY}
																r="4"
																fill="#6366f1"
																stroke="var(--color-surface)"
																stroke-width="2"
															/>
															<circle
																cx={cursorSvgX}
																cy={appDotY}
																r="4"
																fill="#22c55e"
																stroke="var(--color-surface)"
																stroke-width="2"
															/>
															<circle
																cx={cursorSvgX}
																cy={retDotY}
																r="4"
																fill="#f59e0b"
																stroke="var(--color-surface)"
																stroke-width="2"
															/>
														</g>
													{/if}
												</svg>

												{#if activePt}
													<div
														class="ov-tooltip-track"
														style="transform: translate3d({cursorPxX}px, 0, 0)"
													>
														<div
															bind:this={ttCardEl}
															class="ov-tooltip num"
															class:is-visible={hoverIdx !== null}
															class:flip-left={tooltipFlipLeft}
														>
															<div class="ov-tt-date">{activePt.label}</div>
															<div class="ov-tt-row"><span><i class="ov-sq is-sub"></i>Submissions</span><strong>{activePt.submissions}</strong></div>
															<div class="ov-tt-row"><span><i class="ov-sq is-app"></i>Approvals</span><strong>{activePt.approvals}</strong></div>
															<div class="ov-tt-row"><span><i class="ov-sq is-ret"></i>Returns</span><strong>{activePt.returns}</strong></div>
														</div>
													</div>
												{/if}
											</div>
										{/if}
									</div>
								</div>
							{:else if card.component}
								{@const CustomCard = card.component}
								<div class="ov-tray">
									<div class="ov-tray-head">
										<div class="ov-head-title"><h2>{card.title}</h2></div>
									</div>
									<div class="ov-tray-body">
										<CustomCard data={customViewData} role={activeRole} {theme} />
									</div>
								</div>
							{/if}
						{/each}

						{#if mainRightCards.length > 0}
							<!-- Right 1/3 stack: Real Bencho BudgetDonut (Tier breakdown) + Bencho Context Bar (HW / SW) -->
							<div class="ov-right-rings">
								{#each mainRightCards as card (card.id)}
									{#if card.id === 'tier_breakdown'}
										{#if overviewLoading}
											<div class="ov-sk-donut" aria-busy="true" aria-label="Loading tier breakdown">
												<div class="ov-sk-donut-head">
													<span class="ov-sk-bar ov-sk-card-title"></span>
													<span class="ov-sk-bar ov-sk-pill-sm"></span>
												</div>
												<div class="ov-sk-donut-body">
													<span class="ov-sk-ring"></span>
													<div class="ov-sk-legend">
														<span class="ov-sk-bar"></span>
														<span class="ov-sk-bar"></span>
														<span class="ov-sk-bar"></span>
														<span class="ov-sk-bar"></span>
													</div>
												</div>
											</div>
										{:else}
											<div class="ov-bencho-shell">
												<ReactMount
													component={BudgetDonut}
													props={{
														title: card.title,
														items: tierItems,
														formatValue: (n: number) => `${n}`,
														fill: theme,
														defaultView: donutStyle,
														width: '100%',
														stroke: true,
														compact: true
													}}
												/>
											</div>
										{/if}
									{:else if card.id === 'hardware_software'}
										{#if overviewLoading}
											<div class="ov-sk-meter" aria-busy="true" aria-label="Loading hardware and software mix">
												<div class="ov-sk-donut-head">
													<span class="ov-sk-bar ov-sk-card-title"></span>
													<span class="ov-sk-bar ov-sk-pill-sm"></span>
												</div>
												<span class="ov-sk-bar ov-sk-meter-track"></span>
												<div class="ov-sk-meter-foot">
													<span class="ov-sk-bar ov-sk-mini-lbl"></span>
													<span class="ov-sk-bar ov-sk-mini-lbl"></span>
												</div>
											</div>
										{:else}
											<!-- Real Bencho ContextMeter for Hardware & Software -->
											<div class="ov-bencho-shell">
												<ReactMount
													component={ContextMeter}
													props={{
														style: 'Bar',
														title: card.title,
														items: kindItems,
														capacity: Math.max(ovStats.total, 1),
														unitLabel: 'queued projects',
														formatValue: (v: number) => String(Math.round(v)),
														fill: theme,
														width: '100%',
														stroke: true,
														showCompact: false
													}}
												/>
											</div>
										{/if}
									{:else if card.component}
										{@const CustomCard = card.component}
										<div class="ov-tray">
											<div class="ov-tray-head">
												<div class="ov-head-title"><h2>{card.title}</h2></div>
											</div>
											<div class="ov-tray-body">
												<CustomCard data={customViewData} role={activeRole} {theme} />
											</div>
										</div>
									{/if}
								{/each}
							</div>
						{/if}
					</section>
				{/if}

				<!-- Bottom Row: driven by YSWS config -->
				{#if bottomCards.length > 0}
					<section class="ov-bottom-grid" style:grid-template-columns={bottomGridCols}>
						{#each bottomCards as card (card.id)}
							{#if card.id === 'wait_age'}
								{#if overviewLoading}
									<div class="ov-sk-donut" aria-busy="true" aria-label="Loading wait aging">
										<div class="ov-sk-donut-head">
											<span class="ov-sk-bar ov-sk-card-title"></span>
											<span class="ov-sk-bar ov-sk-pill-sm"></span>
										</div>
										<div class="ov-sk-donut-body">
											<span class="ov-sk-ring"></span>
											<div class="ov-sk-legend">
												<span class="ov-sk-bar"></span>
												<span class="ov-sk-bar"></span>
												<span class="ov-sk-bar"></span>
											</div>
										</div>
									</div>
								{:else}
									<div class="ov-bencho-shell">
										<ReactMount
											component={BudgetDonut}
											props={{
												title: card.title,
												items: ageItems,
												totalLabel: formatMedian(ovStats.medianWaitDays),
												formatValue: (n: number) => `${n}`,
												fill: theme,
												defaultView: donutStyle,
												width: '100%',
												stroke: true,
												compact: true
											}}
										/>
									</div>
								{/if}
							{:else if card.id === 'up_next'}
								<div class="ov-tray">
									<div class="ov-tray-head">
										<div class="ov-head-title">
											<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><line x1="8" x2="21" y1="6" y2="6"/><line x1="8" x2="21" y1="12" y2="12"/><line x1="8" x2="21" y1="18" y2="18"/><line x1="3" x2="3.01" y1="6" y2="6"/><line x1="3" x2="3.01" y1="12" y2="12"/><line x1="3" x2="3.01" y1="18" y2="18"/></svg>
											<h2>{card.title}</h2>
										</div>
										<a class="ov-head-link" href="/queue">View full queue →</a>
									</div>
									<div class="ov-tray-body">
										{#if overviewLoading}
											{#each [0, 1, 2, 3, 4] as ri (ri)}
												<div class="ov-row ov-sk-row" aria-busy="true">
													<span class="ov-sk-bar ov-sk-thumb"></span>
													<div class="ov-row-info">
														<span class="ov-sk-bar ov-sk-row-title" style="width: {52 + ((ri * 19) % 34)}%"></span>
														<span class="ov-sk-bar ov-sk-row-sub" style="width: {36 + ((ri * 13) % 24)}%"></span>
													</div>
													<span class="ov-sk-bar ov-sk-wait"></span>
												</div>
											{/each}
										{:else if ovUpNext.length === 0}
											<div class="ov-empty">No pending submissions waiting for review.</div>
										{:else}
											{#each ovUpNext as item (item.id)}
												{@const showCover = Boolean(item.coverImageUrl && !failedCovers[item.id])}
												<a class="ov-row" href="/review/{encodeURIComponent(item.id)}">
													<div class="ov-thumb" class:is-hw={item.kind === 'hardware'} class:is-sw={item.kind === 'software'}>
														{#if showCover}
															<img
																src={item.coverImageUrl}
																alt=""
																width="60"
																height="34"
																loading="lazy"
																decoding="async"
																onerror={() => {
																	failedCovers = { ...failedCovers, [item.id]: true };
																}}
															/>
														{:else if item.kind === 'hardware'}
															<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="6" y="6" width="12" height="12" rx="2"/><rect x="9" y="9" width="6" height="6" rx="1"/><path d="M9 1v3M15 1v3M9 20v3M15 20v3M20 9h3M20 14h3M1 9h3M1 14h3"/></svg>
														{:else}
															<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><polyline points="4 17 10 11 4 5"/><line x1="12" x2="20" y1="19" y2="19"/></svg>
														{/if}
													</div>
													<div class="ov-row-info">
														<div class="ov-row-top">
															<span class="ov-row-name">{item.projectName}</span>
															<span class="ov-mpill">{item.kind === 'hardware' ? 'HW' : 'SW'}</span>
															{#if item.tier}
																<span class="ov-mpill num">T{item.tier}</span>
															{/if}
														</div>
														<span class="ov-row-sub">
															{item.makerName}{item.isExpressResub ? ' · Express' : ''}
														</span>
													</div>
													<span class="ov-wait-pill num">
														<svg width="10" height="10" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/></svg>
														{formatWait(item.daysQueued)}
													</span>
													<svg class="ov-chev" width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="m9 18 6-6-6-6"/></svg>
												</a>
											{/each}
										{/if}
									</div>
								</div>
							{:else if card.id === 'shortcuts'}
								<div class="ov-tray">
									<div class="ov-tray-head">
										<div class="ov-head-title">
											<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="12" cy="12" r="10"/><polygon points="16.24 7.76 14.12 14.12 7.76 16.24 9.88 9.88 16.24 7.76"/></svg>
											<h2>{card.title}</h2>
										</div>
									</div>
									<div class="ov-tray-body">
										<a class="ov-link-row" href="/queue">
											<span class="ov-link-left">
												<svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="3" y="4" width="18" height="16" rx="3"/><path d="M3 13h5l2 3h4l2-3h5"/></svg>
												{activeRole === 'lead' ? 'Queue & Priority Rules' : 'Review Queue'}
											</span>
											<svg class="ov-chev" width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="m9 18 6-6-6-6"/></svg>
										</a>
										<a class="ov-link-row" href="/completed">
											<span class="ov-link-left">
												<svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M22 11.08V12a10 10 0 1 1-5.93-9.14"/><polyline points="22 4 12 14.01 9 11.01"/></svg>
												Completed Reviews
											</span>
											<svg class="ov-chev" width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="m9 18 6-6-6-6"/></svg>
										</a>
										<a class="ov-link-row" href="/docs">
											<span class="ov-link-left">
												<svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M2 3h6a4 4 0 0 1 4 4v14a3 3 0 0 0-3-3H2z"/><path d="M22 3h-6a4 4 0 0 0-4 4v14a3 3 0 0 1 3-3h7z"/></svg>
												Documentation
											</span>
											<svg class="ov-chev" width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="m9 18 6-6-6-6"/></svg>
										</a>
										<a class="ov-link-row" href="/settings">
											<span class="ov-link-left">
												<svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="12" cy="12" r="3"/><path d="M19.4 15a1.65 1.65 0 0 0 .33 1.82l.06.06a2 2 0 0 1 0 2.83 2 2 0 0 1-2.83 0l-.06-.06a1.65 1.65 0 0 0-1.82-.33 1.65 1.65 0 0 0-1 1.51V21a2 2 0 0 1-4 0v-.09A1.65 1.65 0 0 0 9 19.4a1.65 1.65 0 0 0-1.82.33l-.06.06a2 2 0 0 1-2.83 0 2 2 0 0 1 0-2.83l.06-.06a1.65 1.65 0 0 0 .33-1.82 1.65 1.65 0 0 0-1.51-1H3a2 2 0 0 1 0-4h.09A1.65 1.65 0 0 0 4.6 9a1.65 1.65 0 0 0-.33-1.82l-.06-.06a2 2 0 0 1 0-2.83 2 2 0 0 1 2.83 0l.06.06a1.65 1.65 0 0 0 1.82.33H9a1.65 1.65 0 0 0 1-1.51V3a2 2 0 0 1 4 0v.09a1.65 1.65 0 0 0 1 1.51 1.65 1.65 0 0 0 1.82-.33l.06-.06a2 2 0 0 1 2.83 0 2 2 0 0 1 0 2.83l-.06.06a1.65 1.65 0 0 0-.33 1.82V9a1.65 1.65 0 0 0 1.51 1H21a2 2 0 0 1 0 4h-.09a1.65 1.65 0 0 0-1.51 1z"/></svg>
												Settings
											</span>
											<svg class="ov-chev" width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="m9 18 6-6-6-6"/></svg>
										</a>
									</div>
								</div>
							{:else if card.component}
								{@const CustomCard = card.component}
								<div class="ov-tray">
									<div class="ov-tray-head">
										<div class="ov-head-title"><h2>{card.title}</h2></div>
									</div>
									<div class="ov-tray-body">
										<CustomCard data={customViewData} role={activeRole} {theme} />
									</div>
								</div>
							{/if}
						{/each}
					</section>
				{/if}

				<footer class="ov-credit">
					UI inspired by
					<a href="https://bencho.dev" target="_blank" rel="noreferrer">Bencho</a> (MIT),
					<a href="https://boardui.com" target="_blank" rel="noreferrer">BoardUI</a>,
					<a href="https://evilcharts.com" target="_blank" rel="noreferrer">EvilCharts</a>,
					<a href="https://uiarc.dev" target="_blank" rel="noreferrer">Arc UI</a> &
					<a href="https://kobra.systems" target="_blank" rel="noreferrer">Kobra</a>
				</footer>
			</div>
		</div>
	</div>
</div>

<style>
	.ov-shell {
		height: 100vh;
		display: flex;
		flex-direction: column;
		background: var(--color-tray);
		color: var(--color-fg);
		overflow: hidden;
		font-family: var(--font-sans);
	}
	.ov-topbar {
		height: 48px;
		padding: 0 16px;
		display: grid;
		grid-template-columns: 1fr minmax(200px, 440px) 1fr;
		align-items: center;
		gap: 12px;
		flex-shrink: 0;
	}
	.ov-top-center {
		display: flex;
		align-items: center;
		justify-content: center;
		min-width: 0;
	}
	.ov-top-left {
		display: flex;
		align-items: center;
		gap: 8px;
	}
	.ov-brand {
		display: inline-flex;
		align-items: center;
		gap: 7px;
		text-decoration: none;
		color: var(--color-fg);
	}
	.ov-brand-mark {
		width: 22px;
		height: 22px;
		border-radius: 6px;
		background: var(--color-cta);
		color: var(--color-on-cta);
		display: grid;
		place-items: center;
	}
	.ov-brand-text {
		font-family: var(--font-display);
		font-size: 13.5px;
		font-weight: 700;
		letter-spacing: -0.015em;
	}
	.ov-conn {
		margin-left: 2px;
		font-size: 10.5px;
		font-weight: 600;
		padding: 2px 7px;
		border-radius: var(--r-pill);
		background: var(--color-surface);
		border: 1px solid var(--color-border);
		color: var(--color-fg-muted);
	}
	.ov-conn.is-live {
		color: var(--color-ok-text);
		background: var(--color-ok-soft);
		border-color: transparent;
	}
	:global([data-theme='dark']) .ov-conn.is-live {
		color: #86efac;
		background: color-mix(in srgb, #22c55e 16%, transparent);
	}
	.ov-conn.is-mock {
		color: var(--color-info-text);
		background: var(--color-info-soft);
		border-color: transparent;
	}
	:global([data-theme='dark']) .ov-conn.is-mock {
		color: #a5b4fc;
		background: color-mix(in srgb, #6366f1 18%, transparent);
	}
	.ov-conn.is-err {
		color: var(--color-danger-text);
		background: var(--color-danger-soft);
		border-color: transparent;
	}
	.ov-top-nav {
		display: flex;
		align-items: center;
		justify-content: flex-end;
		gap: 4px;
	}
	.ov-icon-btn {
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
	.ov-me {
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
	.ov-me:hover {
		border-color: var(--color-border-strong);
		color: var(--color-fg);
	}
	.ov-me img {
		width: 100%;
		height: 100%;
		object-fit: cover;
	}
	.ov-frame {
		flex: 1;
		min-height: 0;
		padding: 0 8px 8px;
		display: flex;
	}
	.ov-scroll {
		flex: 1;
		min-height: 0;
		overflow-y: auto;
		background: var(--color-bg);
		border: 1px solid var(--color-frame-border);
		border-radius: 14px;
	}
	.ov-inner {
		max-width: 1020px;
		margin: 0 auto;
		padding: 26px 24px 92px;
		display: flex;
		flex-direction: column;
		gap: 14px;
	}

	/* Hero */
	.ov-hero {
		display: flex;
		align-items: flex-end;
		justify-content: space-between;
		flex-wrap: wrap;
		gap: 14px;
		margin-bottom: 2px;
	}
	.ov-title-line {
		display: flex;
		align-items: center;
		gap: 9px;
	}
	.ov-hero-copy h1 {
		margin: 0;
		font-family: var(--font-display);
		font-size: 24px;
		font-weight: 700;
		letter-spacing: -0.025em;
		line-height: 1.2;
	}
	.ov-role-badge {
		font-size: 11px;
		font-weight: 600;
		padding: 2px 9px;
		border-radius: var(--r-pill);
		background: var(--color-surface);
		border: 1px solid var(--color-border-strong);
		color: var(--color-fg-muted);
	}
	.ov-hero-copy p {
		margin: 4px 0 0;
		font-size: 12.5px;
		color: var(--color-fg-muted);
	}
	.ov-hero-actions {
		display: flex;
		align-items: center;
		flex-wrap: wrap;
		gap: 10px;
	}
	.ov-btn-primary {
		height: 36px;
		padding: 0 15px;
		border-radius: var(--r-pill);
		font-size: 12.5px;
		font-weight: 600;
		text-decoration: none;
		display: inline-flex;
		align-items: center;
		gap: 6px;
		background: var(--color-cta);
		color: var(--color-on-cta);
		border: 1px solid transparent;
		box-shadow: 0 1px 2px rgba(0, 0, 0, 0.14);
		transition:
			background-color 140ms ease,
			transform 140ms cubic-bezier(0.22, 1, 0.36, 1),
			box-shadow 140ms ease;
	}
	.ov-btn-primary svg {
		color: currentColor;
		transition: transform 160ms cubic-bezier(0.22, 1, 0.36, 1);
	}
	.ov-btn-primary:hover {
		background: var(--color-cta-hover);
		transform: translateY(-1px);
		box-shadow: 0 4px 12px rgba(0, 0, 0, 0.18);
	}
	.ov-btn-primary:hover svg {
		transform: translateX(2px);
	}
	:global([data-theme='dark']) .ov-btn-primary {
		box-shadow: 0 1px 2px rgba(0, 0, 0, 0.32);
	}
	:global([data-theme='dark']) .ov-btn-primary:hover {
		box-shadow: 0 4px 14px rgba(0, 0, 0, 0.42);
	}

	/* Nested Tray */
	.ov-tray {
		background: var(--color-surface-2);
		border: 1px solid var(--color-border-strong);
		border-radius: 16px;
		padding: 6px;
		display: flex;
		flex-direction: column;
	}
	.ov-tray-head {
		display: flex;
		align-items: center;
		justify-content: space-between;
		padding: 5px 11px 8px;
		gap: 10px;
	}
	.ov-head-title {
		display: inline-flex;
		align-items: center;
		gap: 7px;
		color: var(--color-fg-muted);
	}
	.ov-head-title h2 {
		margin: 0;
		font-family: var(--font-display);
		font-size: 13px;
		font-weight: 700;
		letter-spacing: -0.01em;
		color: var(--color-fg);
	}
	.ov-demo-tag {
		font-size: 10px;
		font-weight: 600;
		padding: 1.5px 6px;
		border-radius: var(--r-pill);
		background: var(--color-info-soft);
		color: var(--color-info-text);
	}
	:global([data-theme='dark']) .ov-demo-tag {
		background: color-mix(in srgb, #6366f1 18%, transparent);
		color: #a5b4fc;
	}
	.ov-head-link {
		font-size: 12px;
		font-weight: 500;
		color: var(--color-fg-muted);
		text-decoration: none;
	}
	.ov-head-link:hover {
		color: var(--color-fg);
	}
	.ov-tray-body {
		flex: 1;
		background: var(--color-surface);
		border: 1px solid var(--color-border);
		border-radius: 11px;
		overflow: hidden;
	}

	/* KPI Row */
	.ov-kpi-grid {
		display: grid;
		grid-template-columns: repeat(4, minmax(0, 1fr));
		gap: 12px;
	}
	.ov-stat-card {
		position: relative;
		overflow: hidden;
		background: var(--color-surface);
		border: 1px solid var(--color-border-strong);
		border-radius: 14px;
		padding: 13px 15px;
		display: flex;
		flex-direction: column;
		gap: 6px;
	}
	.ov-stat-wm {
		position: absolute;
		right: -10px;
		bottom: -12px;
		width: 64px;
		height: 64px;
		transform: rotate(-10deg);
		opacity: 0.11;
		pointer-events: none;
		z-index: 0;
	}
	.ov-stat-card.tone-indigo .ov-stat-wm {
		color: #6366f1;
	}
	.ov-stat-card.tone-ok .ov-stat-wm {
		color: #16a34a;
	}
	.ov-stat-card.tone-slate .ov-stat-wm {
		color: #64748b;
	}
	.ov-stat-card.tone-rose .ov-stat-wm {
		color: #e11d48;
	}
	:global([data-theme='dark']) .ov-stat-wm {
		opacity: 0.17;
	}
	.ov-stat-card.tone-indigo {
		background: radial-gradient(circle at 95% 100%, color-mix(in srgb, #6366f1 9%, transparent) 0%, var(--color-surface) 72%);
	}
	.ov-stat-card.tone-ok {
		background: radial-gradient(circle at 95% 100%, color-mix(in srgb, #22c55e 10%, transparent) 0%, var(--color-surface) 72%);
	}
	.ov-stat-card.tone-slate {
		background: radial-gradient(circle at 95% 100%, color-mix(in srgb, #64748b 9%, transparent) 0%, var(--color-surface) 72%);
	}
	.ov-stat-card.tone-rose {
		background: radial-gradient(circle at 95% 100%, color-mix(in srgb, #f43f5e 10%, transparent) 0%, var(--color-surface) 72%);
	}
	:global([data-theme='dark']) .ov-stat-card.tone-indigo {
		background: radial-gradient(circle at 95% 100%, color-mix(in srgb, #6366f1 15%, transparent) 0%, var(--color-surface) 76%);
	}
	:global([data-theme='dark']) .ov-stat-card.tone-ok {
		background: radial-gradient(circle at 95% 100%, color-mix(in srgb, #22c55e 14%, transparent) 0%, var(--color-surface) 76%);
	}
	:global([data-theme='dark']) .ov-stat-card.tone-slate {
		background: radial-gradient(circle at 95% 100%, color-mix(in srgb, #94a3b8 13%, transparent) 0%, var(--color-surface) 76%);
	}
	:global([data-theme='dark']) .ov-stat-card.tone-rose {
		background: radial-gradient(circle at 95% 100%, color-mix(in srgb, #f43f5e 15%, transparent) 0%, var(--color-surface) 76%);
	}
	.ov-stat-lbl {
		position: relative;
		z-index: 1;
		display: inline-flex;
		align-items: center;
		gap: 6px;
		font-size: 12px;
		font-weight: 500;
		color: var(--color-fg-muted);
	}
	.ov-stat-val {
		position: relative;
		z-index: 1;
		font-family: var(--font-display);
		font-size: 26px;
		font-weight: 700;
		letter-spacing: -0.025em;
		line-height: 1.05;
		color: var(--color-fg);
	}
	.ov-stat-sub {
		position: relative;
		z-index: 1;
		font-size: 11.5px;
		color: var(--color-fg-faint);
	}

	/* EvilCharts Area Chart Card */
	.ov-range-wrap :global(.pill-track) {
		height: 28px;
		padding: 2px;
	}
	.ov-range-wrap :global(.pill-opt) {
		font-size: 11px;
		padding: 0 10px;
		min-width: 36px;
	}
	.ov-area-body {
		flex: 1;
		min-height: 0;
		padding: 16px 18px 14px;
		display: flex;
		flex-direction: column;
		gap: 14px;
	}
	.ov-area-kpis {
		display: flex;
		align-items: center;
		flex-wrap: wrap;
		gap: 28px;
	}
	.ov-area-kpi {
		display: flex;
		flex-direction: column;
		gap: 3px;
	}
	.ov-kpi-key {
		display: inline-flex;
		align-items: center;
		gap: 6px;
		font-size: 12px;
		font-weight: 500;
		color: var(--color-fg-muted);
	}
	.ov-sq {
		width: 8px;
		height: 8px;
		border-radius: 2.5px;
		display: inline-block;
	}
	.ov-sq.is-sub {
		background: #6366f1;
	}
	.ov-sq.is-app {
		background: #22c55e;
	}
	.ov-sq.is-ret {
		background: #f59e0b;
	}
	.ov-area-kpi strong {
		font-family: var(--font-display);
		font-size: 20px;
		font-weight: 700;
		letter-spacing: -0.02em;
		line-height: 1.1;
		color: var(--color-fg);
	}
	.ov-area-kpi strong small {
		font-size: 12px;
		font-weight: 500;
		color: var(--color-fg-faint);
		margin-left: 5px;
	}
	.ov-chart-wrap {
		position: relative;
		flex: 1;
		width: 100%;
		min-height: 240px;
	}
	.ov-area-svg {
		position: absolute;
		inset: 0;
		width: 100%;
		height: 100%;
		display: block;
		overflow: visible;
		cursor: crosshair;
	}
	.ov-grid-line {
		stroke: var(--color-border-strong);
		stroke-width: 1;
		stroke-dasharray: 3 3;
	}
	.ov-axis-lbl {
		fill: var(--color-fg-faint);
		font-size: 10px;
		font-family: var(--font-sans);
	}
	.ov-hover-group {
		opacity: 0;
		transition: opacity 90ms ease-out;
		pointer-events: none;
	}
	.ov-hover-group.is-visible {
		opacity: 1;
	}
	.ov-crosshair {
		stroke: var(--color-fg-faint);
		stroke-width: 1;
		stroke-dasharray: 3 3;
	}
	.ov-tooltip-track {
		position: absolute;
		top: 10px;
		left: 0;
		pointer-events: none;
		z-index: 10;
		will-change: transform;
	}
	.ov-tooltip {
		opacity: 0;
		min-width: 152px;
		padding: 9px 11px;
		border-radius: 10px;
		background: var(--color-surface);
		border: 1px solid var(--color-border-strong);
		box-shadow: var(--shadow-pop);
		display: flex;
		flex-direction: column;
		gap: 5px;
		transform: translateX(12px) scale(0.96);
		transition:
			transform 150ms cubic-bezier(0.22, 1, 0.36, 1),
			opacity 100ms ease-out;
		will-change: transform, opacity;
	}
	.ov-tooltip.is-visible {
		opacity: 1;
		transform: translateX(12px) scale(1);
	}
	.ov-tooltip.flip-left {
		transform: translateX(calc(-100% - 12px)) scale(0.96);
	}
	.ov-tooltip.flip-left.is-visible {
		transform: translateX(calc(-100% - 12px)) scale(1);
	}
	.ov-tt-date {
		font-size: 11px;
		font-weight: 700;
		color: var(--color-fg);
		margin-bottom: 1px;
	}
	.ov-tt-row {
		display: flex;
		align-items: center;
		justify-content: space-between;
		gap: 12px;
		font-size: 11.5px;
		color: var(--color-fg-muted);
	}
	.ov-tt-row span {
		display: inline-flex;
		align-items: center;
		gap: 6px;
	}
	.ov-tt-row strong {
		color: var(--color-fg);
		font-weight: 600;
	}

	/* 2/3 Area Chart + 1/3 Stacked Rings */
	.ov-main-split {
		display: grid;
		grid-template-columns: minmax(0, 2fr) minmax(290px, 1fr);
		gap: 12px;
		align-items: stretch;
	}
	.ov-area-tray {
		min-width: 0;
	}
	.ov-right-rings {
		display: flex;
		flex-direction: column;
		gap: 12px;
		min-width: 0;
	}
	/* Theme-sync wrapper for real Bencho React components */
	.ov-bencho-shell {
		--bencho-fill-slab: var(--color-surface);
		--bencho-fill-on: var(--color-fg);
		--bencho-font-ui: var(--font-sans);
		width: 100%;
		display: flex;
	}
	.ov-bencho-shell :global(.bdg) {
		width: 100% !important;
		border-radius: 16px;
		padding: 15px 16px;
	}
	.ov-bencho-shell :global(.bdg-title) {
		font-family: var(--font-display);
		font-size: 13.5px;
		font-weight: 700;
	}
	.ov-bencho-shell :global(.bdg-fig) {
		font-family: var(--font-display);
		font-weight: 700;
		font-size: 22px;
	}
	.ov-bencho-shell :global(.ctx) {
		width: 100% !important;
		border-radius: 16px;
		padding: 14px 16px;
	}
	.ov-bencho-shell :global(.ctx-title) {
		font-family: var(--font-display);
		font-size: 13.5px;
		font-weight: 700;
	}
	.ov-bencho-shell :global(.ctx-num) {
		font-family: var(--font-display);
		font-weight: 700;
	}

	/* Bottom 3-column row */
	.ov-bottom-grid {
		display: grid;
		grid-template-columns: minmax(0, 1fr) minmax(0, 1.25fr) minmax(0, 0.85fr);
		gap: 12px;
		align-items: stretch;
	}
	.ov-empty {
		padding: 28px 16px;
		text-align: center;
		font-size: 12.5px;
		color: var(--color-fg-muted);
	}
	.ov-row {
		display: flex;
		align-items: center;
		gap: 11px;
		padding: 9px 12px;
		text-decoration: none;
		color: inherit;
		border-bottom: 1px solid var(--color-border);
		transition: background-color 110ms ease;
	}
	.ov-row:last-child {
		border-bottom: 0;
	}
	.ov-row:hover {
		background: var(--color-surface-2);
	}
	.ov-thumb {
		width: 60px;
		aspect-ratio: 16 / 9;
		border-radius: 5px;
		border: 1px solid var(--color-border-strong);
		overflow: hidden;
		display: grid;
		place-items: center;
		flex-shrink: 0;
		color: var(--color-fg-faint);
		background: var(--color-surface-2);
	}
	.ov-thumb.is-hw {
		background: color-mix(in srgb, #f59e0b 9%, var(--color-surface-2));
	}
	.ov-thumb.is-sw {
		background: color-mix(in srgb, #6366f1 10%, var(--color-surface-2));
	}
	.ov-thumb img {
		width: 100%;
		height: 100%;
		object-fit: cover;
		display: block;
	}
	.ov-row-info {
		flex: 1;
		min-width: 0;
		display: flex;
		flex-direction: column;
		gap: 2px;
	}
	.ov-row-top {
		display: flex;
		align-items: center;
		gap: 5px;
	}
	.ov-row-name {
		font-size: 13px;
		font-weight: 600;
		white-space: nowrap;
		overflow: hidden;
		text-overflow: ellipsis;
	}
	.ov-mpill {
		font-size: 9px;
		font-weight: 600;
		padding: 1px 4px;
		border-radius: 4px;
		background: var(--color-surface-2);
		border: 1px solid var(--color-border);
		color: var(--color-fg-muted);
	}
	.ov-row-sub {
		font-size: 11.5px;
		color: var(--color-fg-muted);
		white-space: nowrap;
		overflow: hidden;
		text-overflow: ellipsis;
	}
	.ov-wait-pill {
		display: inline-flex;
		align-items: center;
		justify-content: center;
		gap: 3px;
		height: 20px;
		padding: 0 7px;
		border-radius: var(--r-pill);
		background: var(--color-cta);
		color: var(--color-on-cta);
		font-size: 11px;
		font-weight: 700;
		line-height: 1;
		flex-shrink: 0;
	}
	.ov-wait-pill svg {
		display: block;
		flex-shrink: 0;
	}
	.ov-chev {
		color: var(--color-fg-faint);
		flex-shrink: 0;
	}

	.ov-link-row {
		display: flex;
		align-items: center;
		justify-content: space-between;
		padding: 10px 13px;
		font-size: 12.5px;
		font-weight: 500;
		color: var(--color-fg);
		text-decoration: none;
		border-bottom: 1px solid var(--color-border);
		transition: background-color 110ms ease;
	}
	.ov-link-row:last-child {
		border-bottom: 0;
	}
	.ov-link-row:hover {
		background: var(--color-surface-2);
	}
	.ov-link-left {
		display: inline-flex;
		align-items: center;
		gap: 8px;
		color: var(--color-fg-2);
	}
	.ov-link-left svg {
		color: var(--color-fg-muted);
	}

	.ov-credit {
		text-align: center;
		font-size: 11px;
		color: var(--color-fg-faint);
		padding-top: 4px;
	}
	.ov-credit a {
		color: var(--color-fg-muted);
		text-decoration: none;
	}
	.ov-credit a:hover {
		color: var(--color-fg);
		text-decoration: underline;
	}

	/* Overview shimmer skeletons */
	.ov-sk-bar,
	.ov-sk-ring {
		display: block;
		position: relative;
		overflow: hidden;
		background: var(--color-surface-2);
		border-radius: 6px;
	}
	.ov-sk-bar::after,
	.ov-sk-ring::after {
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
		animation: ov-shimmer 1.35s ease-in-out infinite;
	}
	@keyframes ov-shimmer {
		100% {
			transform: translateX(100%);
		}
	}
	.ov-sk-card {
		min-height: 92px;
		justify-content: space-between;
	}
	.ov-sk-kpi-lbl {
		width: 58%;
		height: 12px;
	}
	.ov-sk-kpi-val {
		width: 42%;
		height: 28px;
		border-radius: 8px;
	}
	.ov-sk-kpi-sub {
		width: 72%;
		height: 10px;
	}
	.ov-sk-mini-lbl {
		width: 66px;
		height: 10px;
	}
	.ov-sk-mini-val {
		width: 54px;
		height: 20px;
		margin-top: 4px;
	}
	.ov-sk-chart {
		min-height: 230px;
		display: flex;
		flex-direction: column;
		justify-content: flex-end;
		gap: 18px;
		padding: 18px 8px 8px;
	}
	.ov-sk-chart-line {
		width: 100%;
		height: 54px;
		border-radius: 10px;
		opacity: 0.72;
	}
	.ov-sk-chart-line.is-mid {
		height: 36px;
		opacity: 0.56;
	}
	.ov-sk-chart-line.is-low {
		height: 22px;
		opacity: 0.42;
	}
	.ov-sk-donut,
	.ov-sk-meter {
		width: 100%;
		background: var(--color-surface);
		border: 1px solid var(--color-border-strong);
		border-radius: 16px;
		padding: 15px 16px;
		display: flex;
		flex-direction: column;
		gap: 14px;
	}
	.ov-sk-donut-head {
		display: flex;
		align-items: center;
		justify-content: space-between;
		gap: 10px;
	}
	.ov-sk-card-title {
		width: 46%;
		height: 14px;
	}
	.ov-sk-pill-sm {
		width: 54px;
		height: 22px;
		border-radius: 999px;
	}
	.ov-sk-donut-body {
		display: flex;
		align-items: center;
		gap: 18px;
		padding: 6px 0;
	}
	.ov-sk-ring {
		width: 104px;
		height: 104px;
		border-radius: 50%;
		flex-shrink: 0;
		background: transparent;
		border: 16px solid var(--color-surface-2);
	}
	.ov-sk-legend {
		flex: 1;
		display: flex;
		flex-direction: column;
		gap: 10px;
	}
	.ov-sk-legend .ov-sk-bar {
		height: 11px;
		width: 82%;
	}
	.ov-sk-meter-track {
		width: 100%;
		height: 18px;
		border-radius: 999px;
	}
	.ov-sk-meter-foot {
		display: flex;
		justify-content: space-between;
	}
	.ov-sk-row {
		pointer-events: none;
	}
	.ov-sk-thumb {
		width: 60px;
		height: 34px;
		border-radius: 5px;
		flex-shrink: 0;
	}
	.ov-sk-row-title {
		height: 12px;
	}
	.ov-sk-row-sub {
		height: 9px;
		margin-top: 5px;
		opacity: 0.78;
	}
	.ov-sk-wait {
		width: 36px;
		height: 20px;
		border-radius: 999px;
		flex-shrink: 0;
	}
	@media (prefers-reduced-motion: reduce) {
		.ov-sk-bar::after,
		.ov-sk-ring::after {
			animation: none;
		}
	}

	@media (max-width: 960px) {
		.ov-kpi-grid {
			grid-template-columns: repeat(2, minmax(0, 1fr));
		}
		.ov-main-split,
		.ov-bottom-grid {
			grid-template-columns: 1fr;
		}
	}
</style>
