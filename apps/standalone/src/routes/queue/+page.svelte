<script lang="ts">
	import { onMount } from 'svelte';
	import { browser } from '$app/environment';
	import { goto } from '$app/navigation';
	import { page } from '$app/state';
	import type { ProjectKind, QueueItem } from '@urtk/types';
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

	let theme = $state<'light' | 'dark'>('light');
	let searchQuery = $state('');
	let kindFilter = $state<'all' | ProjectKind>('all');
	let bucketFilter = $state<'all' | 'resubmissions' | 'no_resubs' | 'flagged' | 'unclaimed'>('all');
	let sortMode = $state<QueueSortMode>('smart');
	let currentPage = $state(1);
	let pageSize = $state(15);
	// Reviewer's local timezone offset in minutes (computed on client after hydration)
	let tzOffset = $state<number | undefined>(undefined);

	// Global lead-only priority rule state
	let localPriorityRule = $state<PriorityFilterRule | null | undefined>(undefined);
	let priorityRule = $derived<PriorityFilterRule | null>(
		localPriorityRule !== undefined ? localPriorityRule : (data.priorityRule ?? null)
	);
	let priorityOpen = $state(false);
	let savingPriority = $state(false);
	let priorityError = $state<string | null>(null);
	let toast = $state<string | null>(null);

	// Draft fields inside the priority rule popover
	let draftKind = $state<'all' | ProjectKind>('all');
	let draftMinTier = $state<number>(0);
	let draftResubOnly = $state(false);
	let draftHighFlagsOnly = $state(false);
	let draftQuery = $state('');
	let draftBoostMode = $state<PriorityBoostMode>('day');
	let draftExpiryHours = $state<number>(72);

	function notify(msg: string) {
		toast = msg;
		setTimeout(() => {
			if (toast === msg) toast = null;
		}, 2400);
	}

	function applyTheme(next: 'light' | 'dark') {
		theme = next;
		if (browser) {
			document.documentElement.setAttribute('data-theme', next);
			try {
				localStorage.setItem('urtk-theme', next);
			} catch {
				// ignore storage errors
			}
		}
	}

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
			applyTheme(saved);
		} else if (window.matchMedia('(prefers-color-scheme: dark)').matches) {
			applyTheme('dark');
		}

		// Hydrate filters & pagination from URL query params
		const sp = page.url.searchParams;
		const k = sp.get('kind');
		if (k === 'hardware' || k === 'software') kindFilter = k;
		const b = sp.get('bucket');
		if (b === 'resubmissions' || b === 'no_resubs' || b === 'flagged' || b === 'unclaimed') {
			bucketFilter = b;
		}
		const s = sp.get('sort');
		if (s === 'smart' || s === 'oldest' || s === 'returns' || s === 'newest') {
			sortMode = s;
		}
		const q = sp.get('q');
		if (q) searchQuery = q;
		const lim = Number(sp.get('limit'));
		if (lim === 15 || lim === 25 || lim === 50) pageSize = lim;
		const pg = Number(sp.get('page'));
		if (Number.isInteger(pg) && pg > 0) currentPage = pg;
	});

	function syncUrl() {
		if (!browser) return;
		const sp = new URLSearchParams();
		if (kindFilter !== 'all') sp.set('kind', kindFilter);
		if (bucketFilter !== 'all') sp.set('bucket', bucketFilter);
		if (sortMode !== 'smart') sp.set('sort', sortMode);
		if (searchQuery.trim()) sp.set('q', searchQuery.trim());
		if (pageSize !== 15) sp.set('limit', String(pageSize));
		if (currentPage > 1) sp.set('page', String(currentPage));
		const qs = sp.toString();
		goto(qs ? `/queue?${qs}` : '/queue', { replaceState: true, keepFocus: true, noScroll: true });
	}

	function openPriorityPopover() {
		priorityError = null;
		draftKind = priorityRule?.kind ?? 'all';
		draftMinTier = priorityRule?.minTier ?? 0;
		draftResubOnly = Boolean(priorityRule?.resubmissionsOnly);
		draftHighFlagsOnly = Boolean(priorityRule?.highFlagsOnly);
		draftQuery = priorityRule?.query ?? '';
		draftBoostMode = priorityRule?.boostMode === 'pin' ? 'pin' : 'day';
		draftExpiryHours = priorityRule?.expiresAt
			? Math.max(24, Math.round((Date.parse(priorityRule.expiresAt) - Date.now()) / 3_600_000))
			: 72;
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
			const payload = await res.json();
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
				const payload = await res.json().catch(() => ({}));
				priorityError = payload.error || 'Could not clear priority rule.';
				return;
			}
			localPriorityRule = null;
			priorityOpen = false;
			currentPage = 1;
			syncUrl();
			notify('Priority rule cleared');
		} finally {
			savingPriority = false;
		}
	}

	// Re-bucket dynamically using reviewer's local timezone & active priority rule
	let preparedItems = $derived<QueueItem[]>(
		data.items.map((item: QueueItem) =>
			scoreQueueItem(item, priorityRule, Date.now(), data.viewer, tzOffset)
		)
	);

	let filteredItems = $derived.by(() => {
		const q = searchQuery.trim().toLowerCase();
		const list = preparedItems.filter((item) => {
			if (kindFilter !== 'all' && item.kind !== kindFilter) return false;
			if (bucketFilter === 'resubmissions' && item.shipType !== 'resubmission') return false;
			if (bucketFilter === 'no_resubs' && item.shipType === 'resubmission') return false;
			if (bucketFilter === 'flagged' && item.flagCount <= 0) return false;
			if (bucketFilter === 'unclaimed' && item.claimedBy) return false;
			if (q) {
				const hay = `${item.projectName} ${item.makerName} ${item.id} ${item.kind}`.toLowerCase();
				if (!hay.includes(q)) return false;
			}
			return true;
		});
		return sortQueueItems(list, sortMode, priorityRule);
	});

	let totalPages = $derived(Math.max(1, Math.ceil(filteredItems.length / pageSize)));
	let safePage = $derived(Math.min(currentPage, totalPages));
	let pageStart = $derived((safePage - 1) * pageSize);
	let pagedItems = $derived(filteredItems.slice(pageStart, pageStart + pageSize));

	// Compute today / yesterday in reviewer's local timezone for crisp section headings
	let todayBucket = $derived(toLocalDayBucket(new Date().toISOString(), tzOffset));
	let yesterdayBucket = $derived(
		toLocalDayBucket(new Date(Date.now() - 86_400_000).toISOString(), tzOffset)
	);

	// Group current page rows cleanly into Express Queue, Pinned, or Local Day sections
	type QueueSection = { key: string; label: string; kind: 'express' | 'pinned' | 'day'; items: { item: QueueItem; rank: number }[] };
	let sections = $derived.by((): QueueSection[] => {
		if (sortMode !== 'smart') {
			return [
				{
					key: 'flat',
					label: '',
					kind: 'day',
					items: pagedItems.map((item, idx) => ({ item, rank: pageStart + idx + 1 }))
				}
			];
		}
		const out: QueueSection[] = [];
		for (let i = 0; i < pagedItems.length; i++) {
			const item = pagedItems[i];
			const rank = pageStart + i + 1;
			let key: string;
			let label: string;
			let kind: QueueSection['kind'];
			if (item.isExpressResub) {
				key = 'express';
				label = `Your express queue · ≤ 7d (cap ${EXPRESS_QUEUE_CAP})`;
				kind = 'express';
			} else if (priorityRule?.boostMode === 'pin' && item.priorityMatched) {
				key = 'pinned';
				label = `Pinned priority · ${describePriorityRule(priorityRule)}`;
				kind = 'pinned';
			} else {
				const b = item.dayBucket ?? toLocalDayBucket(item.createdAt, tzOffset);
				key = `day-${b}`;
				label = formatDayHeading(b, todayBucket, yesterdayBucket);
				kind = 'day';
			}
			const prev = out[out.length - 1];
			if (prev && prev.key === key) {
				prev.items.push({ item, rank });
			} else {
				out.push({ key, label, kind, items: [{ item, rank }] });
			}
		}
		return out;
	});

	let stats = $derived.by(() => {
		const total = preparedItems.length;
		const resubmissions = preparedItems.filter((i) => i.shipType === 'resubmission').length;
		const expressTotal = sortQueueItems(preparedItems, 'smart', priorityRule).filter(
			(i) => i.isExpressResub
		).length;
		const expressFiltered = filteredItems.filter((i) => i.isExpressResub).length;
		const highFlags = preparedItems.filter((i) => i.highFlagCount > 0).length;
		const avgWait =
			total > 0
				? (preparedItems.reduce((sum, i) => sum + (i.daysQueued ?? 0), 0) / total).toFixed(1)
				: '0.0';
		const boosted = preparedItems.filter((i) => i.priorityMatched).length;
		return { total, resubmissions, expressTotal, expressFiltered, highFlags, avgWait, boosted };
	});

	let priorityRuleLabel = $derived(describePriorityRule(priorityRule));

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
		if (days === undefined || days < 1 / 24) return 'Just now';
		if (days < 1) return `${Math.max(1, Math.floor(days * 24))}h`;
		return `${Math.floor(days)}d`;
	}

	function formatSubmittedTime(iso: string): string {
		const d = new Date(iso);
		if (!Number.isFinite(d.getTime())) return '';
		return d.toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' });
	}

	function initials(name: string): string {
		const parts = name.trim().split(/\s+/).filter(Boolean);
		if (parts.length === 0) return '?';
		if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
		return `${parts[0][0]}${parts[parts.length - 1][0]}`.toUpperCase();
	}
</script>

<svelte:head>
	<title>Review Queue — URTK</title>
</svelte:head>

<div class="q-shell">
	<header class="q-topbar">
		<div class="q-top-left">
			<div class="q-brand">
				<span class="q-brand-dot" aria-hidden="true"></span>
				<h1>Review Queue</h1>
			</div>
			{#if data.usingMock}
				<span class="q-conn is-mock" title="Using offline mock ships (URTK_USE_MOCK=1)">Demo data</span>
			{:else if !data.database.configured}
				<span class="q-conn is-off" title="Set HOST_DATABASE_URL in apps/standalone/.env">DB not configured</span>
			{:else if !data.database.connected}
				<span class="q-conn is-err" title={data.database.error || 'Database unreachable'}>DB offline</span>
			{:else}
				<span class="q-conn is-live" title="Connected to host PostgreSQL">Live</span>
			{/if}
		</div>

		<nav class="q-top-nav" aria-label="Workspace navigation">
			<a class="q-nav-link t-press" href="/second-pass">Second pass</a>
			<a class="q-nav-link t-press" href="/rubric">Rubric</a>
			<a class="q-nav-link t-press" href="/ingest">+ Ingest</a>
			<button
				type="button"
				class="q-icon-btn t-press"
				onclick={() => applyTheme(theme === 'light' ? 'dark' : 'light')}
				title={theme === 'light' ? 'Switch to dark mode' : 'Switch to light mode'}
				aria-label="Toggle color theme"
			>
				{#if theme === 'light'}
					<svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 3a6 6 0 0 0 9 9 9 9 0 1 1-9-9Z"/></svg>
				{:else}
					<svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="12" cy="12" r="4"/><path d="M12 2v2M12 20v2M4.93 4.93l1.41 1.41M17.66 17.66l1.41 1.41M2 12h2M20 12h2M6.34 17.66l-1.41 1.41M19.07 4.93l-1.41 1.41"/></svg>
				{/if}
			</button>
		</nav>
	</header>

	<div class="q-frame">
		<div class="queue-scroll">
			<div class="q-inner">
				<!-- Compact summary strip -->
				<section class="q-stats" aria-label="Queue summary">
					<div class="q-stat">
						<span class="q-stat-val num">{stats.total}</span>
						<span class="q-stat-lbl">Waiting</span>
					</div>
					<div class="q-stat-sep" aria-hidden="true"></div>
					<div class="q-stat">
						<span class="q-stat-val num">{stats.expressFiltered}/{EXPRESS_QUEUE_CAP}</span>
						<span class="q-stat-lbl">
							Express{#if stats.expressFiltered !== stats.expressTotal} ({stats.expressTotal} total){/if}
						</span>
					</div>
					<div class="q-stat-sep" aria-hidden="true"></div>
					<div class="q-stat">
						<span class="q-stat-val num">{stats.resubmissions}</span>
						<span class="q-stat-lbl">Resubs</span>
					</div>
					<div class="q-stat-sep" aria-hidden="true"></div>
					<div class="q-stat">
						<span class="q-stat-val num">{stats.avgWait}d</span>
						<span class="q-stat-lbl">Avg wait</span>
					</div>
					<div class="q-stat-sep" aria-hidden="true"></div>
					<div class="q-stat">
						<span class="q-stat-val num" class:is-alert={stats.highFlags > 0}>{stats.highFlags}</span>
						<span class="q-stat-lbl">High flags</span>
					</div>
					{#if priorityRuleLabel}
						<div class="q-stat-spacer" aria-hidden="true"></div>
						<div class="q-pinned-banner">
							<svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><polygon points="12 2 15.09 8.26 22 9.27 17 14.14 18.18 21.02 12 17.77 5.82 21.02 7 14.14 2 9.27 8.91 8.26 12 2"/></svg>
							<span>{priorityRule?.boostMode === 'pin' ? 'Pinned:' : 'Same-day priority:'} <strong>{priorityRuleLabel}</strong></span>
							<span class="q-boost-count num">{stats.boosted}</span>
							{#if data.canManagePriority}
								<button type="button" class="q-banner-clear" onclick={clearPriorityRule} aria-label="Clear priority rule">×</button>
							{/if}
						</div>
					{/if}
				</section>

				<!-- Filter & controls bar -->
				<section class="q-controls" aria-label="Queue filters">
					<div class="q-search">
						<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="11" cy="11" r="8"/><path d="m21 21-4.3-4.3"/></svg>
						<input
							type="search"
							bind:value={searchQuery}
							oninput={() => {
								currentPage = 1;
								syncUrl();
							}}
							placeholder="Search project, maker, or ID…"
							aria-label="Search queue"
						/>
					</div>

					<div class="q-pills" role="group" aria-label="Project kind">
						{#each [['all', 'All'], ['hardware', 'Hardware'], ['software', 'Software']] as [val, label] (val)}
							<button
								type="button"
								class="q-pill t-press"
								class:active={kindFilter === val}
								onclick={() => {
									kindFilter = val as 'all' | ProjectKind;
									currentPage = 1;
									syncUrl();
								}}
							>
								{label}
							</button>
						{/each}
					</div>

					<div class="q-pills" role="group" aria-label="Queue filter">
						{#each [['all', 'All'], ['resubmissions', 'Resubs'], ['no_resubs', 'Hide resubs'], ['flagged', 'Flagged'], ['unclaimed', 'Unclaimed']] as [val, label] (val)}
							<button
								type="button"
								class="q-pill t-press"
								class:active={bucketFilter === val}
								onclick={() => {
									bucketFilter = val as 'all' | 'resubmissions' | 'no_resubs' | 'flagged' | 'unclaimed';
									currentPage = 1;
									syncUrl();
								}}
							>
								{label}
							</button>
						{/each}
					</div>

					<div class="q-controls-right">
						<label class="q-sort">
							<span class="sr-only">Sort queue</span>
							<select
								bind:value={sortMode}
								onchange={() => {
									currentPage = 1;
									syncUrl();
								}}
							>
								<option value="smart">By day (hierarchy)</option>
								<option value="oldest">Strict oldest</option>
								<option value="returns">Resubs (low → high)</option>
								<option value="newest">Newest first</option>
							</select>
						</label>

						<div class="q-prio-wrap">
							{#if data.canManagePriority}
								<button
									type="button"
									class="q-prio-btn t-press"
									class:has-rule={Boolean(priorityRuleLabel)}
									onclick={openPriorityPopover}
									aria-expanded={priorityOpen}
								>
									<svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><polygon points="22 3 2 3 10 12.46 10 19 14 21 14 12.46 22 3"/></svg>
									<span>{priorityRuleLabel ? 'Edit priority' : 'Priority rule'}</span>
								</button>

								{#if priorityOpen}
									<div class="q-prio-pop" role="dialog" aria-label="Configure queue priority rule">
										<div class="q-prio-head">
											<strong>Priority rule</strong>
											<span class="q-role-tag">Lead access</span>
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
											<span>Keyword match</span>
											<input type="text" bind:value={draftQuery} placeholder="e.g. keyboard, PCB…" />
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
												{savingPriority ? 'Saving…' : 'Save rule'}
											</button>
										</div>
									</div>
								{/if}
							{:else}
								<span
									class="q-prio-locked"
									title="Only 2nd pass reviewers, POCs, or organisers can set global queue priority rules"
								>
									<svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect width="18" height="11" x="3" y="11" rx="2" ry="2"/><path d="M7 11V7a5 5 0 0 1 10 0v4"/></svg>
									<span>Priority rule</span>
								</span>
							{/if}
						</div>
					</div>
				</section>

				<!-- Clean paginated grouped list -->
				<section class="q-list-card" aria-label="Queued ships">
					{#if pagedItems.length === 0}
						<div class="q-empty">
							{#if !data.database.configured && !data.usingMock}
								<h2>No database connected</h2>
								<p>
									Set <code>HOST_DATABASE_URL</code> in <code>apps/standalone/.env</code> to load live ships from PostgreSQL, or set <code>URTK_USE_MOCK=1</code> for offline demo data.
								</p>
							{:else if data.database.configured && !data.database.connected}
								<h2>Can't reach PostgreSQL</h2>
								<p>{data.database.error || 'Verify that the host PostgreSQL server is running.'}</p>
							{:else if preparedItems.length === 0}
								<h2>Queue is clear</h2>
								<p>No pending ships are waiting for review right now.</p>
							{:else}
								<h2>No matching ships</h2>
								<p>Try clearing your search or switching filters.</p>
								<button
									type="button"
									class="q-btn-ghost t-press"
									onclick={() => {
										searchQuery = '';
										kindFilter = 'all';
										bucketFilter = 'all';
										currentPage = 1;
										syncUrl();
									}}
								>
									Reset filters
								</button>
							{/if}
						</div>
					{:else}
						<div class="q-rows">
							{#each sections as section (section.key)}
								{#if section.label}
									<div
										class="q-group-head"
										class:is-express={section.kind === 'express'}
										class:is-pinned={section.kind === 'pinned'}
									>
										<span class="q-group-lbl">{section.label}</span>
										<span class="q-group-cnt num">{section.items.length}</span>
									</div>
								{/if}

								{#each section.items as { item, rank }, idx (item.id)}
									<a
										class="q-row"
										class:is-boosted={item.priorityMatched}
										class:is-claimed={Boolean(item.claimedBy)}
										href="/review/{encodeURIComponent(item.id)}"
										style="animation-delay: {Math.min(idx * 16, 160)}ms;"
									>
										<span class="col-rank num">{rank}</span>

										<div class="col-proj">
											{#if item.coverImageUrl}
												<img class="q-thumb" src={item.coverImageUrl} alt="" loading="lazy" />
											{:else}
												<span class="q-thumb q-thumb-fallback" aria-hidden="true">
													{item.kind === 'hardware' ? 'HW' : 'SW'}
												</span>
											{/if}
											<div class="q-proj-meta">
												<div class="q-proj-title-row">
													<span class="q-proj-title">{item.projectName}</span>
													{#if item.tier}
														<span class="q-chip num">T{item.tier}</span>
													{/if}
													<span class="q-chip">{item.kind === 'hardware' ? 'HW' : 'SW'}</span>
													{#if item.shipType === 'update'}
														<span class="q-chip">v2+</span>
													{/if}
												</div>
												<div class="q-proj-sub">
													{#if item.makerAvatarUrl}
														<img class="q-avatar" src={item.makerAvatarUrl} alt="" loading="lazy" />
													{:else}
														<span class="q-avatar q-avatar-init" aria-hidden="true">{initials(item.makerName)}</span>
													{/if}
													<span>{item.makerName}</span>
													{#if item.claimedBy}
														<span class="q-dot">·</span>
														<span class="q-claimed">Claimed by {item.claimedBy}</span>
													{/if}
												</div>
											</div>
										</div>

										<div class="col-signals">
											{#if item.isExpressResub}
												<span class="q-reason is-express">Express</span>
											{:else if item.isExpressOverflow}
												<span class="q-reason" title="Waiting to refill your top 10 express queue">Express overflow</span>
											{/if}
											{#if item.priorityReasons && item.priorityReasons.length > 0}
												{#each item.priorityReasons as reason (reason)}
													<span
														class="q-reason"
														class:is-lead={reason === 'Priority' || reason === 'Pinned'}
														class:is-sev-low={reason === 'Low'}
														class:is-sev-med={reason === 'Medium'}
														class:is-sev-high={reason === 'High'}
														class:is-flag={reason.includes('flag')}
													>
														{reason}
													</span>
												{/each}
											{:else}
												<span class="q-reason-muted">{item.shipType === 'update' ? 'Approved update' : 'First review'}</span>
											{/if}
										</div>

										<div class="col-wait num" title={new Date(item.createdAt).toLocaleString()}>
											<span class="q-wait-main">{formatWait(item.daysQueued)}</span>
											<span class="q-wait-sub">{formatSubmittedTime(item.createdAt)}</span>
										</div>

										<div class="col-act">
											<span class="q-open-btn">
												<span>Review</span>
												<svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="m9 18 6-6-6-6"/></svg>
											</span>
										</div>
									</a>
								{/each}
							{/each}
						</div>

						<!-- Pagination footer -->
						<footer class="q-footer">
							<div class="q-foot-info num">
								Showing <strong>{pageStart + 1}–{Math.min(pageStart + pageSize, filteredItems.length)}</strong> of <strong>{filteredItems.length}</strong>
							</div>

							<div class="q-pager" role="navigation" aria-label="Pagination">
								<button
									type="button"
									class="q-pg-btn t-press"
									disabled={safePage <= 1}
									onclick={() => goToPage(safePage - 1)}
								>
									Prev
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
							</label>
						</footer>
					{/if}
				</section>
			</div>
		</div>
	</div>

	{#if toast}
		<div class="q-toast" role="status">{toast}</div>
	{/if}
</div>

<style>
	.sr-only {
		position: absolute;
		width: 1px;
		height: 1px;
		overflow: hidden;
		clip: rect(0, 0, 0, 0);
		white-space: nowrap;
	}
	.q-shell {
		height: 100vh;
		display: flex;
		flex-direction: column;
		background: var(--color-tray);
		color: var(--color-fg);
		overflow: hidden;
	}
	.q-topbar {
		height: 52px;
		padding: 0 14px;
		display: flex;
		align-items: center;
		justify-content: space-between;
		gap: 12px;
		flex-shrink: 0;
	}
	.q-top-left {
		display: flex;
		align-items: center;
		gap: 10px;
	}
	.q-brand {
		display: flex;
		align-items: center;
		gap: 8px;
	}
	.q-brand-dot {
		width: 9px;
		height: 9px;
		border-radius: 50%;
		background: var(--color-cta);
	}
	.q-brand h1 {
		margin: 0;
		font-family: var(--font-display);
		font-size: 15px;
		font-weight: 700;
		letter-spacing: -0.015em;
	}
	.q-conn {
		font-size: 11px;
		font-weight: 600;
		padding: 2px 8px;
		border-radius: var(--r-pill);
		border: 1px solid var(--color-border);
		background: var(--color-surface);
		color: var(--color-fg-muted);
	}
	.q-conn.is-live {
		color: #166534;
		border-color: color-mix(in srgb, #22c55e 35%, transparent);
		background: color-mix(in srgb, #22c55e 12%, var(--color-surface));
	}
	:global([data-theme='dark']) .q-conn.is-live {
		color: #86efac;
	}
	.q-conn.is-err {
		color: #b91c1c;
		border-color: color-mix(in srgb, #ef4444 35%, transparent);
		background: color-mix(in srgb, #ef4444 10%, var(--color-surface));
	}
	:global([data-theme='dark']) .q-conn.is-err {
		color: #fca5a5;
	}
	.q-top-nav {
		display: flex;
		align-items: center;
		gap: 6px;
	}
	.q-nav-link {
		font-size: 12.5px;
		font-weight: 500;
		color: var(--color-fg-muted);
		text-decoration: none;
		padding: 5px 10px;
		border-radius: 8px;
		transition: background-color 140ms var(--ease-smooth), color 140ms var(--ease-smooth);
	}
	.q-nav-link:hover {
		background: var(--color-surface);
		color: var(--color-fg);
	}
	.q-icon-btn {
		width: 30px;
		height: 30px;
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
		max-width: 1120px;
		margin: 0 auto;
		padding: 20px 22px 32px;
		display: flex;
		flex-direction: column;
		gap: 14px;
	}
	.q-stats {
		display: flex;
		align-items: center;
		flex-wrap: wrap;
		gap: 16px;
		padding: 12px 16px;
		background: var(--color-surface);
		border: 1px solid var(--color-border);
		border-radius: 12px;
	}
	.q-stat {
		display: flex;
		align-items: baseline;
		gap: 7px;
	}
	.q-stat-val {
		font-family: var(--font-display);
		font-size: 16px;
		font-weight: 700;
		color: var(--color-fg);
	}
	.q-stat-val.is-alert {
		color: #dc2626;
	}
	:global([data-theme='dark']) .q-stat-val.is-alert {
		color: #f87171;
	}
	.q-stat-lbl {
		font-size: 12px;
		color: var(--color-fg-muted);
	}
	.q-stat-sep {
		width: 1px;
		height: 18px;
		background: var(--color-border);
	}
	.q-stat-spacer {
		flex: 1;
	}
	.q-pinned-banner {
		display: inline-flex;
		align-items: center;
		gap: 6px;
		padding: 4px 10px;
		border-radius: var(--r-pill);
		background: color-mix(in srgb, var(--color-cta) 12%, var(--color-surface));
		border: 1px solid color-mix(in srgb, var(--color-cta) 30%, transparent);
		font-size: 12px;
		color: var(--color-fg);
	}
	.q-boost-count {
		padding: 0 6px;
		border-radius: var(--r-pill);
		background: var(--color-cta);
		color: var(--color-on-cta);
		font-size: 11px;
		font-weight: 600;
	}
	.q-banner-clear {
		border: 0;
		background: transparent;
		color: var(--color-fg-muted);
		font-size: 15px;
		line-height: 1;
		cursor: pointer;
		padding: 0 2px;
	}
	.q-banner-clear:hover {
		color: var(--color-fg);
	}
	.q-controls {
		display: flex;
		align-items: center;
		flex-wrap: wrap;
		gap: 8px;
	}
	.q-search {
		flex: 1 1 200px;
		min-width: 170px;
		display: flex;
		align-items: center;
		gap: 8px;
		height: 34px;
		padding: 0 11px;
		border-radius: 10px;
		background: var(--color-surface);
		border: 1px solid var(--color-border);
		color: var(--color-fg-muted);
	}
	.q-search:focus-within {
		border-color: var(--color-border-strong);
	}
	.q-search input {
		flex: 1;
		min-width: 0;
		border: 0;
		outline: 0;
		background: transparent;
		color: var(--color-fg);
		font-size: 13px;
	}
	.q-pills {
		display: inline-flex;
		padding: 3px;
		gap: 2px;
		border-radius: 10px;
		background: var(--color-surface-2);
		border: 1px solid var(--color-border);
	}
	.q-pill {
		border: 0;
		background: transparent;
		color: var(--color-fg-muted);
		font-size: 12px;
		font-weight: 500;
		padding: 4px 10px;
		border-radius: 7px;
		cursor: pointer;
		white-space: nowrap;
		transition: background-color 150ms var(--ease-smooth), color 150ms var(--ease-smooth);
	}
	.q-pill:hover {
		color: var(--color-fg);
	}
	.q-pill.active {
		background: var(--color-surface);
		color: var(--color-fg);
		box-shadow: 0 1px 2px rgba(0, 0, 0, 0.08);
	}
	.q-controls-right {
		display: flex;
		align-items: center;
		gap: 8px;
		margin-left: auto;
	}
	.q-sort select,
	.q-limit select {
		height: 34px;
		padding: 0 10px;
		border-radius: 10px;
		border: 1px solid var(--color-border);
		background: var(--color-surface);
		color: var(--color-fg);
		font-size: 12.5px;
		font-weight: 500;
		cursor: pointer;
	}
	.q-prio-wrap {
		position: relative;
	}
	.q-prio-btn {
		height: 34px;
		padding: 0 11px;
		border-radius: 10px;
		border: 1px solid var(--color-border);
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
		border-color: color-mix(in srgb, var(--color-cta) 45%, transparent);
		background: color-mix(in srgb, var(--color-cta) 10%, var(--color-surface));
	}
	.q-prio-locked {
		height: 34px;
		padding: 0 10px;
		border-radius: 10px;
		border: 1px dashed var(--color-border);
		color: var(--color-fg-faint);
		font-size: 12px;
		display: inline-flex;
		align-items: center;
		gap: 5px;
		cursor: help;
	}
	.q-prio-pop {
		position: absolute;
		top: calc(100% + 6px);
		right: 0;
		width: 288px;
		padding: 14px;
		border-radius: 12px;
		border: 1px solid var(--color-border-strong);
		background: var(--color-surface);
		box-shadow: 0 16px 40px rgba(0, 0, 0, 0.22);
		z-index: 40;
		display: flex;
		flex-direction: column;
		gap: 10px;
		animation: popIn 150ms cubic-bezier(0.22, 1, 0.36, 1) both;
	}
	@keyframes popIn {
		from {
			opacity: 0;
			transform: translateY(-4px) scale(0.98);
		}
		to {
			opacity: 1;
			transform: translateY(0) scale(1);
		}
	}
	.q-prio-head {
		display: flex;
		align-items: center;
		justify-content: space-between;
		font-size: 13px;
	}
	.q-role-tag {
		font-size: 10.5px;
		font-weight: 600;
		padding: 2px 7px;
		border-radius: var(--r-pill);
		background: var(--color-surface-2);
		color: var(--color-fg-muted);
	}
	.q-prio-desc {
		margin: 0;
		font-size: 12px;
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
		gap: 4px;
		font-size: 11.5px;
		font-weight: 500;
		color: var(--color-fg-muted);
	}
	.q-field select,
	.q-field input {
		height: 32px;
		padding: 0 9px;
		border-radius: 8px;
		border: 1px solid var(--color-border);
		background: var(--color-bg);
		color: var(--color-fg);
		font-size: 12.5px;
	}
	.q-check {
		display: flex;
		align-items: center;
		gap: 8px;
		font-size: 12.5px;
		color: var(--color-fg);
		cursor: pointer;
	}
	.q-prio-err {
		margin: 0;
		font-size: 11.5px;
		color: #dc2626;
	}
	.q-prio-actions {
		display: flex;
		justify-content: flex-end;
		gap: 6px;
		margin-top: 2px;
	}
	.q-btn-ghost,
	.q-btn-primary {
		height: 30px;
		padding: 0 11px;
		border-radius: 8px;
		font-size: 12px;
		font-weight: 600;
		cursor: pointer;
	}
	.q-btn-ghost {
		border: 1px solid var(--color-border);
		background: transparent;
		color: var(--color-fg-muted);
	}
	.q-btn-ghost:hover {
		color: var(--color-fg);
		background: var(--color-surface-2);
	}
	.q-btn-primary {
		border: 0;
		background: var(--color-cta);
		color: var(--color-on-cta);
	}
	.q-list-card {
		background: var(--color-surface);
		border: 1px solid var(--color-border);
		border-radius: 13px;
		overflow: hidden;
	}
	.q-group-head {
		display: flex;
		align-items: center;
		justify-content: space-between;
		padding: 7px 16px;
		font-size: 11.5px;
		font-weight: 600;
		color: var(--color-fg-muted);
		background: var(--color-surface-2);
		border-bottom: 1px solid var(--color-border);
	}
	.q-group-head.is-express {
		color: var(--color-fg);
		background: color-mix(in srgb, var(--color-cta) 10%, var(--color-surface-2));
	}
	.q-group-head.is-pinned {
		color: var(--color-fg);
		background: color-mix(in srgb, #f59e0b 10%, var(--color-surface-2));
	}
	.q-group-cnt {
		font-size: 11px;
		color: var(--color-fg-faint);
	}
	.q-row {
		display: grid;
		grid-template-columns: 42px minmax(240px, 1.5fr) minmax(170px, 1fr) 76px 86px;
		align-items: center;
		gap: 12px;
		min-height: 62px;
		padding: 9px 16px;
		text-decoration: none;
		color: inherit;
		border-bottom: 1px solid var(--color-border);
		transition: background-color 140ms var(--ease-smooth);
		animation: rowIn 220ms cubic-bezier(0.22, 1, 0.36, 1) both;
	}
	.q-row:last-child {
		border-bottom: 0;
	}
	.q-row:hover {
		background: var(--color-surface-2);
	}
	.q-row.is-claimed {
		opacity: 0.7;
	}
	.q-row.is-claimed:hover {
		opacity: 1;
	}
	.q-row.is-boosted {
		background: color-mix(in srgb, var(--color-cta) 4%, transparent);
	}
	.q-row.is-boosted:hover {
		background: color-mix(in srgb, var(--color-cta) 9%, var(--color-surface-2));
	}
	@keyframes rowIn {
		from {
			opacity: 0;
			transform: translateY(5px);
		}
		to {
			opacity: 1;
			transform: translateY(0);
		}
	}
	.col-rank {
		font-size: 12px;
		font-weight: 600;
		color: var(--color-fg-faint);
		text-align: center;
	}
	.col-proj {
		display: flex;
		align-items: center;
		gap: 11px;
		min-width: 0;
	}
	.q-thumb {
		width: 40px;
		height: 40px;
		border-radius: 8px;
		object-fit: cover;
		border: 1px solid var(--color-border);
		flex-shrink: 0;
		background: var(--color-surface-2);
	}
	.q-thumb-fallback {
		display: grid;
		place-items: center;
		font-family: var(--font-mono);
		font-size: 10.5px;
		font-weight: 700;
		color: var(--color-fg-muted);
	}
	.q-proj-meta {
		min-width: 0;
		display: flex;
		flex-direction: column;
		gap: 3px;
	}
	.q-proj-title-row {
		display: flex;
		align-items: center;
		gap: 6px;
		min-width: 0;
	}
	.q-proj-title {
		font-family: var(--font-display);
		font-size: 14px;
		font-weight: 600;
		color: var(--color-fg);
		white-space: nowrap;
		overflow: hidden;
		text-overflow: ellipsis;
	}
	.q-chip {
		font-size: 10px;
		font-weight: 600;
		padding: 1px 6px;
		border-radius: var(--r-pill);
		background: var(--color-surface-2);
		border: 1px solid var(--color-border);
		color: var(--color-fg-muted);
		flex-shrink: 0;
	}
	.q-proj-sub {
		display: flex;
		align-items: center;
		gap: 6px;
		font-size: 12px;
		color: var(--color-fg-muted);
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
		border: 1px solid var(--color-border);
		font-size: 8px;
		font-weight: 700;
		color: var(--color-fg-muted);
	}
	.q-dot,
	.q-claimed {
		color: var(--color-fg-faint);
	}
	.col-signals {
		display: flex;
		align-items: center;
		flex-wrap: wrap;
		gap: 5px;
	}
	.q-reason {
		font-size: 11px;
		font-weight: 500;
		padding: 2px 7px;
		border-radius: var(--r-pill);
		background: var(--color-surface-2);
		color: var(--color-fg-muted);
		border: 1px solid var(--color-border);
	}
	.q-reason.is-express {
		background: color-mix(in srgb, var(--color-cta) 14%, var(--color-surface));
		border-color: color-mix(in srgb, var(--color-cta) 34%, transparent);
		color: var(--color-fg);
		font-weight: 600;
	}
	.q-reason.is-sev-low {
		background: color-mix(in srgb, #22c55e 12%, var(--color-surface));
		border-color: color-mix(in srgb, #22c55e 30%, transparent);
		color: #166534;
	}
	:global([data-theme='dark']) .q-reason.is-sev-low {
		color: #86efac;
	}
	.q-reason.is-sev-med {
		background: color-mix(in srgb, #f59e0b 12%, var(--color-surface));
		border-color: color-mix(in srgb, #f59e0b 30%, transparent);
		color: #b45309;
	}
	:global([data-theme='dark']) .q-reason.is-sev-med {
		color: #fcd34d;
	}
	.q-reason.is-sev-high,
	.q-reason.is-flag {
		background: color-mix(in srgb, #ef4444 12%, var(--color-surface));
		border-color: color-mix(in srgb, #ef4444 28%, transparent);
		color: #b91c1c;
	}
	:global([data-theme='dark']) .q-reason.is-sev-high,
	:global([data-theme='dark']) .q-reason.is-flag {
		color: #fca5a5;
	}
	.q-reason.is-lead {
		background: color-mix(in srgb, #3b82f6 12%, var(--color-surface));
		border-color: color-mix(in srgb, #3b82f6 32%, transparent);
		color: #1d4ed8;
		font-weight: 600;
	}
	:global([data-theme='dark']) .q-reason.is-lead {
		color: #93c5fd;
	}
	.q-reason-muted {
		font-size: 11.5px;
		color: var(--color-fg-faint);
	}
	.col-wait {
		display: flex;
		flex-direction: column;
		align-items: flex-end;
		gap: 1px;
	}
	.q-wait-main {
		font-size: 13px;
		font-weight: 600;
		color: var(--color-fg);
	}
	.q-wait-sub {
		font-size: 10.5px;
		color: var(--color-fg-faint);
	}
	.col-act {
		display: flex;
		justify-content: flex-end;
	}
	.q-open-btn {
		display: inline-flex;
		align-items: center;
		gap: 3px;
		padding: 5px 10px;
		border-radius: 8px;
		border: 1px solid var(--color-border);
		background: var(--color-surface);
		font-size: 12px;
		font-weight: 600;
		color: var(--color-fg-muted);
		transition: color 140ms var(--ease-smooth), border-color 140ms var(--ease-smooth);
	}
	.q-row:hover .q-open-btn {
		color: var(--color-fg);
		border-color: var(--color-border-strong);
	}
	.q-empty {
		padding: 52px 24px;
		text-align: center;
		display: flex;
		flex-direction: column;
		align-items: center;
		gap: 10px;
	}
	.q-empty h2 {
		margin: 0;
		font-family: var(--font-display);
		font-size: 16px;
		font-weight: 700;
	}
	.q-empty p {
		margin: 0;
		max-width: 440px;
		font-size: 13px;
		line-height: 1.5;
		color: var(--color-fg-muted);
	}
	.q-empty code {
		font-family: var(--font-mono);
		font-size: 12px;
		padding: 1px 5px;
		border-radius: 5px;
		background: var(--color-surface-2);
		border: 1px solid var(--color-border);
	}
	.q-footer {
		padding: 12px 16px;
		border-top: 1px solid var(--color-border);
		background: var(--color-surface-2);
		display: flex;
		align-items: center;
		justify-content: space-between;
		flex-wrap: wrap;
		gap: 10px;
		font-size: 12px;
		color: var(--color-fg-muted);
	}
	.q-pager {
		display: inline-flex;
		align-items: center;
		gap: 4px;
	}
	.q-pg-btn {
		min-width: 30px;
		height: 30px;
		padding: 0 9px;
		border-radius: 8px;
		border: 1px solid var(--color-border);
		background: var(--color-surface);
		color: var(--color-fg);
		font-size: 12px;
		font-weight: 500;
		cursor: pointer;
	}
	.q-pg-btn:disabled {
		opacity: 0.4;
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
		box-shadow: 0 10px 26px rgba(0, 0, 0, 0.25);
		z-index: 60;
	}
	@media (max-width: 820px) {
		.q-row {
			grid-template-columns: 1fr auto;
			gap: 8px;
		}
		.col-rank,
		.col-signals,
		.col-act {
			display: none;
		}
	}
</style>
