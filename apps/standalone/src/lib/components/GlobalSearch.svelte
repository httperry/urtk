<script lang="ts">
	import { onDestroy, tick } from 'svelte';
	import { browser } from '$app/environment';
	import { goto } from '$app/navigation';
	import type { ProjectKind } from '@urtk/types';
	import { loadPreferences, normalizeKeyboardEvent } from '$lib/preferences';
	import { safeHref } from '$lib/safe-url';
	import {
		DEFAULT_YSWS_CONFIG,
		getOrderedSearchGroups,
		type YswsSearchConfig
	} from '$lib/ysws-config';

	interface SearchCustomItem {
		id: string;
		label: string;
		description?: string;
		badge?: string;
		href: string;
	}

	interface SearchCustomGroup {
		id: string;
		label?: string;
		items: SearchCustomItem[];
	}

	interface SearchProjectResult {
		id: string;
		projectName: string;
		kind: ProjectKind;
		tier?: number;
		status: string;
		waitDays?: number;
		href: string;
	}

	interface SearchMakerGroup {
		makerName: string;
		makerAvatarUrl?: string;
		projects: SearchProjectResult[];
	}

	interface SearchShipResult {
		id: string;
		projectName: string;
		makerName: string;
		makerAvatarUrl?: string;
		kind: ProjectKind;
		tier?: number;
		status: string;
		stage: string;
		shipType: string;
		waitDays?: number;
		flagCount: number;
		highFlagCount: number;
		href: string;
	}

	interface SearchPageResult {
		id: string;
		label: string;
		description: string;
		href: string;
	}

	interface SearchResponse {
		query: string;
		makers: SearchMakerGroup[];
		ships: SearchShipResult[];
		pages: SearchPageResult[];
		customGroups?: SearchCustomGroup[];
	}

	interface FlatItem {
		key: string;
		href: string;
		label: string;
	}

	let {
		mode = 'compact',
		placeholder,
		config,
		customGroups = [],
		onexpandchange,
		class: className = ''
	}: {
		mode?: 'centered' | 'compact';
		placeholder?: string;
		config?: YswsSearchConfig;
		customGroups?: SearchCustomGroup[];
		onexpandchange?: (expanded: boolean) => void;
		class?: string;
	} = $props();

	let activeConfig = $derived<YswsSearchConfig>(config ?? DEFAULT_YSWS_CONFIG.search);
	let effectivePlaceholder = $derived(placeholder ?? activeConfig.placeholder);
	let orderedGroups = $derived(
		getOrderedSearchGroups({ ...DEFAULT_YSWS_CONFIG, search: activeConfig })
	);
	let allCustomGroupsMap = $derived.by(() => {
		const map = new Map<string, SearchCustomGroup>();
		for (const g of results.customGroups ?? []) map.set(g.id, g);
		for (const g of customGroups) map.set(g.id, g);
		return map;
	});

	let rootEl = $state<HTMLDivElement | null>(null);
	let triggerEl = $state<HTMLButtonElement | null>(null);
	let slotEl = $state<HTMLDivElement | null>(null);
	let shellEl = $state<HTMLDivElement | null>(null);
	let inputEl = $state<HTMLInputElement | null>(null);
	let listEl = $state<HTMLDivElement | null>(null);

	let expanded = $state(false);
	let focused = $state(false);
	let query = $state('');
	let loading = $state(false);
	let errorMsg = $state<string | null>(null);
	let activeIndex = $state(-1);

	type MorphPhase = 'idle' | 'from' | 'opening' | 'open' | 'closing';
	type MorphRect = { cx: number; top: number; width: number; height: number; radius: number };
	let morphPhase = $state<MorphPhase>('idle');
	let originRect = $state<MorphRect | null>(null);
	let targetHeight = $state<number>(0);
	let morphTimer: ReturnType<typeof setTimeout> | null = null;
	let morphRaf = 0;
	let morphSeq = 0;

	let results = $state<SearchResponse>({
		query: '',
		makers: [],
		ships: [],
		pages: []
	});

	let debounceTimer: ReturnType<typeof setTimeout> | null = null;
	let abortCtrl: AbortController | null = null;
	let hasFetchedInitial = $state(false);

	let isOpen = $derived(mode === 'centered' ? focused : expanded && focused);
	let showShellContents = $derived(isOpen || morphPhase === 'closing');
	let showOverlay = $derived(mode === 'compact' ? expanded || morphPhase === 'closing' : focused || morphPhase === 'closing');

	let morphStyle = $derived.by(() => {
		if (!originRect) return '';
		if (morphPhase === 'from' || morphPhase === 'closing') {
			return `left:${originRect.cx}px;top:${originRect.top}px;width:${originRect.width}px;height:${originRect.height}px;border-radius:${originRect.radius}px;padding:0px;gap:0px;overflow:hidden;transition:${morphPhase === 'closing' ? 'left 220ms cubic-bezier(0.4, 0, 0.2, 1), top 220ms cubic-bezier(0.4, 0, 0.2, 1), width 220ms cubic-bezier(0.4, 0, 0.2, 1), height 220ms cubic-bezier(0.4, 0, 0.2, 1), border-radius 220ms cubic-bezier(0.4, 0, 0.2, 1), padding 220ms cubic-bezier(0.4, 0, 0.2, 1), gap 220ms cubic-bezier(0.4, 0, 0.2, 1), background-color 200ms ease, box-shadow 200ms ease' : 'none'};`;
		}
		if (morphPhase === 'opening') {
			const w = browser ? Math.min(560, window.innerWidth - 24) : 560;
			const h = targetHeight > 0 ? `${targetHeight}px` : 'auto';
			return `left:50%;top:8px;width:${w}px;height:${h};border-radius:16px;padding:6px;gap:6px;overflow:hidden;transition:left 280ms cubic-bezier(0.22, 1, 0.36, 1), top 280ms cubic-bezier(0.22, 1, 0.36, 1), width 280ms cubic-bezier(0.22, 1, 0.36, 1), height 280ms cubic-bezier(0.22, 1, 0.36, 1), border-radius 280ms cubic-bezier(0.22, 1, 0.36, 1), padding 280ms cubic-bezier(0.22, 1, 0.36, 1), gap 280ms cubic-bezier(0.22, 1, 0.36, 1), background-color 200ms ease, box-shadow 220ms ease;`;
		}
		return '';
	});

	let flatItems = $derived.by<FlatItem[]>(() => {
		const out: FlatItem[] = [];
		for (const group of orderedGroups) {
			if (group.id === 'makers') {
				for (const maker of results.makers) {
					for (const proj of maker.projects) {
						out.push({
							key: `maker:${maker.makerName}:${proj.id}`,
							href: proj.href,
							label: proj.projectName
						});
					}
				}
			} else if (group.id === 'ships') {
				for (const ship of results.ships) {
					out.push({
						key: `ship:${ship.id}`,
						href: ship.href,
						label: ship.projectName
					});
				}
			} else if (group.id === 'pages') {
				for (const page of results.pages) {
					out.push({
						key: `page:${page.id}`,
						href: page.href,
						label: page.label
					});
				}
			} else {
				const cg = allCustomGroupsMap.get(group.id);
				if (cg) {
					for (const item of cg.items) {
						out.push({
							key: `custom:${group.id}:${item.id}`,
							href: item.href,
							label: item.label
						});
					}
				}
			}
		}
		return out;
	});

	let totalResults = $derived(flatItems.length);
	let itemKeyToIndex = $derived.by<Map<string, number>>(() => {
		const m = new Map<string, number>();
		flatItems.forEach((item, i) => m.set(item.key, i));
		return m;
	});

	let isMac = $derived(
		browser ? /mac|iphone|ipad/i.test(navigator.platform || navigator.userAgent) : false
	);

	function highlightParts(text: string, rawQuery: string): Array<{ text: string; hit: boolean }> {
		const q = rawQuery.trim();
		if (!q || !text) return [{ text, hit: false }];
		const escaped = q.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
		const re = new RegExp(`(${escaped})`, 'gi');
		const parts = text.split(re);
		const qLower = q.toLowerCase();
		return parts
			.filter((p) => p.length > 0)
			.map((part) => ({ text: part, hit: part.toLowerCase() === qLower }));
	}

	function initials(name: string): string {
		const parts = name.trim().split(/\s+/).filter(Boolean);
		if (parts.length === 0) return '?';
		if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
		return `${parts[0][0]}${parts[parts.length - 1][0]}`.toUpperCase();
	}

	function formatWait(days: number | undefined): string {
		if (days === undefined || !Number.isFinite(days)) return '';
		if (days < 1 / 24) return '<1h';
		if (days < 1) return `${Math.max(1, Math.floor(days * 24))}h`;
		return `${Math.floor(days)}d`;
	}

	function statusTone(status: string): 'ok' | 'warn' | 'danger' | 'info' | 'neutral' {
		const s = status.toLowerCase();
		if (s.includes('second') || s.includes('flag')) return 'danger';
		if (s.includes('resub') || s.includes('pending')) return 'warn';
		if (s.includes('approved') || s.includes('decided')) return 'ok';
		if (s.includes('review') || s.includes('update')) return 'info';
		return 'neutral';
	}

	async function runSearch(q: string) {
		if (!browser) return;
		const endpoint = (activeConfig.endpoint ?? '').trim();
		if (!endpoint.startsWith('/api/') || endpoint.startsWith('//') || endpoint.startsWith('/\\')) {
			errorMsg = 'Invalid search endpoint configuration';
			return;
		}
		abortCtrl?.abort();
		const ctrl = new AbortController();
		abortCtrl = ctrl;
		loading = true;
		errorMsg = null;

		try {
			const sep = endpoint.includes('?') ? '&' : '?';
			const res = await fetch(`${endpoint}${sep}q=${encodeURIComponent(q)}`, {
				signal: ctrl.signal,
				headers: { accept: 'application/json' }
			});
			if (!res.ok) throw new Error(`Search failed (${res.status})`);
			const raw = (await res.json()) as Partial<SearchResponse>;
			if (ctrl.signal.aborted) return;
			const data: SearchResponse = {
				query: raw?.query ?? q,
				makers: Array.isArray(raw?.makers) ? raw.makers : [],
				ships: Array.isArray(raw?.ships) ? raw.ships : [],
				pages: Array.isArray(raw?.pages) ? raw.pages : [],
				customGroups: Array.isArray(raw?.customGroups) ? raw.customGroups : undefined
			};
			results = data;
			hasFetchedInitial = true;
			const hasAny =
				data.makers.length ||
				data.ships.length ||
				data.pages.length ||
				(data.customGroups?.some((g) => g.items.length > 0) ?? false) ||
				customGroups.some((g) => g.items.length > 0);
			activeIndex = hasAny ? 0 : -1;
		} catch (err) {
			if ((err as { name?: string })?.name === 'AbortError') return;
			errorMsg = 'Could not load search results';
		} finally {
			if (abortCtrl === ctrl) {
				loading = false;
			}
		}
	}

	function scheduleSearch(q: string, immediate = false) {
		if (debounceTimer) {
			clearTimeout(debounceTimer);
			debounceTimer = null;
		}
		if (immediate) {
			void runSearch(q);
			return;
		}
		debounceTimer = setTimeout(() => {
			debounceTimer = null;
			void runSearch(q);
		}, 160);
	}

	function handleInput(e: Event) {
		query = (e.currentTarget as HTMLInputElement).value;
		scheduleSearch(query);
	}

	function setExpanded(next: boolean) {
		if (expanded === next) return;
		expanded = next;
		onexpandchange?.(next);
	}

	function measureOrigin(): MorphRect | null {
		if (!browser) return null;
		const el = mode === 'compact' ? triggerEl : slotEl;
		if (!el) return null;
		const r = el.getBoundingClientRect();
		if (r.width === 0 || r.height === 0) return null;
		return {
			cx: Math.round(r.left + r.width / 2),
			top: Math.round(r.top),
			width: Math.round(r.width),
			height: Math.round(r.height),
			radius: Math.round(r.height / 2)
		};
	}

	function clearMorphTimers() {
		morphSeq++;
		if (morphTimer) {
			clearTimeout(morphTimer);
			morphTimer = null;
		}
		if (morphRaf) {
			cancelAnimationFrame(morphRaf);
			morphRaf = 0;
		}
	}

	function measureNaturalHeight(): number {
		if (!browser || !shellEl) return 140;
		const prev = {
			height: shellEl.style.height,
			width: shellEl.style.width,
			padding: shellEl.style.padding,
			gap: shellEl.style.gap,
			transition: shellEl.style.transition
		};
		const w = Math.min(560, window.innerWidth - 24);
		shellEl.style.transition = 'none';
		shellEl.style.width = `${w}px`;
		shellEl.style.height = 'auto';
		shellEl.style.padding = '6px';
		shellEl.style.gap = '6px';
		const h = Math.round(shellEl.getBoundingClientRect().height);
		shellEl.style.width = prev.width;
		shellEl.style.height = prev.height;
		shellEl.style.padding = prev.padding;
		shellEl.style.gap = prev.gap;
		shellEl.style.transition = prev.transition;
		return Math.max(96, h);
	}

	async function startOpenMorph() {
		if (!browser) {
			morphPhase = 'open';
			return;
		}
		const reduced = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
		const rect = measureOrigin();
		originRect = rect;
		clearMorphTimers();
		const seq = morphSeq;
		if (reduced || !rect) {
			morphPhase = 'open';
			await tick();
			if (seq !== morphSeq) return;
			inputEl?.focus();
			return;
		}
		morphPhase = 'from';
		await tick();
		if (seq !== morphSeq) return;
		inputEl?.focus();
		// Force style commit at exact resting origin geometry, then transform into tray
		targetHeight = measureNaturalHeight();
		void shellEl?.offsetWidth;
		morphRaf = requestAnimationFrame(() => {
			if (seq !== morphSeq) return;
			morphRaf = 0;
			morphPhase = 'opening';
			morphTimer = setTimeout(() => {
				if (seq !== morphSeq) return;
				morphTimer = null;
				if (isOpen) morphPhase = 'open';
			}, 290);
		});
	}

	async function openSearch() {
		if (isOpen) {
			await tick();
			inputEl?.focus();
			return;
		}
		originRect = measureOrigin();
		if (mode === 'compact' && !expanded) {
			setExpanded(true);
		}
		focused = true;
		if (!hasFetchedInitial) {
			scheduleSearch(query, true);
		}
		await startOpenMorph();
	}

	function closeSearch() {
		if (debounceTimer) {
			clearTimeout(debounceTimer);
			debounceTimer = null;
		}
		abortCtrl?.abort();
		activeIndex = -1;
		inputEl?.blur();

		const reduced = browser && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
		const rect = measureOrigin() ?? originRect;
		if (!browser || reduced || !rect || !isOpen) {
			clearMorphTimers();
			focused = false;
			morphPhase = 'idle';
			if (mode === 'compact') setExpanded(false);
			return;
		}

		// Snapshot current tray height before transforming straight back into the resting pill/button
		originRect = rect;
		if (shellEl) {
			targetHeight = Math.round(shellEl.getBoundingClientRect().height);
		}
		clearMorphTimers();
		const seq = morphSeq;
		morphPhase = 'opening';
		void shellEl?.offsetWidth;
		morphRaf = requestAnimationFrame(() => {
			if (seq !== morphSeq) return;
			morphRaf = 0;
			morphPhase = 'closing';
			morphTimer = setTimeout(() => {
				if (seq !== morphSeq) return;
				morphTimer = null;
				focused = false;
				morphPhase = 'idle';
				if (mode === 'compact') setExpanded(false);
			}, 225);
		});
	}

	function handleFocus() {
		if (!focused) {
			originRect = measureOrigin();
			focused = true;
			if (!hasFetchedInitial) {
				scheduleSearch(query, true);
			}
			void startOpenMorph();
		} else if (!hasFetchedInitial) {
			scheduleSearch(query, true);
		}
	}

	function clearQuery() {
		abortCtrl?.abort();
		if (debounceTimer) {
			clearTimeout(debounceTimer);
			debounceTimer = null;
		}
		query = '';
		errorMsg = null;
		activeIndex = -1;
		scheduleSearch('', true);
		inputEl?.focus();
	}

	function navigateTo(href: string) {
		const safe = safeHref(href);
		closeSearch();
		query = '';
		hasFetchedInitial = false;
		if (!safe) return;
		if (safe.startsWith('http://') || safe.startsWith('https://')) {
			window.open(safe, '_blank', 'noopener,noreferrer');
			return;
		}
		if (safe.startsWith('mailto:')) {
			window.location.assign(safe);
			return;
		}
		void goto(safe);
	}

	function scrollActiveIntoView() {
		if (!listEl || activeIndex < 0) return;
		const el = listEl.querySelector(`[data-gs-idx="${activeIndex}"]`);
		if (el instanceof HTMLElement) {
			el.scrollIntoView({ block: 'nearest' });
		}
	}

	function handleKeydown(e: KeyboardEvent) {
		if (e.key === 'Escape') {
			e.preventDefault();
			e.stopPropagation();
			closeSearch();
			return;
		}
		if (!isOpen) return;
		if (e.key === 'ArrowDown') {
			e.preventDefault();
			if (totalResults === 0) return;
			activeIndex = activeIndex < totalResults - 1 ? activeIndex + 1 : 0;
			scrollActiveIntoView();
		} else if (e.key === 'ArrowUp') {
			e.preventDefault();
			if (totalResults === 0) return;
			activeIndex = activeIndex > 0 ? activeIndex - 1 : totalResults - 1;
			scrollActiveIntoView();
		} else if (e.key === 'Enter') {
			e.preventDefault();
			const active = activeIndex >= 0 ? flatItems[activeIndex] : undefined;
			if (active) {
				navigateTo(active.href);
			} else if (query.trim()) {
				navigateTo(`/queue?q=${encodeURIComponent(query.trim())}`);
			}
		}
	}

	function handleWindowKeydown(e: KeyboardEvent) {
		if (!activeConfig.enabled) return;
		const prefs = loadPreferences();
		const targetShortcut = (prefs.shortcuts.global_search || 'Mod+K').trim().toUpperCase();
		const pressed = normalizeKeyboardEvent(e)?.toUpperCase();
		if (activeConfig.shortcutEnabled && pressed && pressed === targetShortcut) {
			e.preventDefault();
			void openSearch();
		} else if (e.key === 'Escape' && (focused || expanded)) {
			e.preventDefault();
			closeSearch();
		}
	}

	function handleBackdropClick() {
		closeSearch();
	}

	onDestroy(() => {
		clearMorphTimers();
		if (debounceTimer) clearTimeout(debounceTimer);
		abortCtrl?.abort();
	});
</script>

<svelte:window onkeydown={handleWindowKeydown} />

{#snippet hwSwBadge(kind: ProjectKind)}
	<span class="gs-kind-pill" class:is-hw={kind === 'hardware'}>
		{#if kind === 'hardware'}
			<svg width="10.5" height="10.5" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.1" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="6" y="6" width="12" height="12" rx="2"/><rect x="9" y="9" width="6" height="6" rx="1"/><path d="M9 1v3M15 1v3M9 20v3M15 20v3M20 9h3M20 14h3M1 9h3M1 14h3"/></svg>
			<span>HW</span>
		{:else}
			<svg width="10.5" height="10.5" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.1" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><polyline points="4 17 10 11 4 5"/><line x1="12" x2="20" y1="19" y2="19"/></svg>
			<span>SW</span>
		{/if}
	</span>
{/snippet}

{#snippet searchPill(showClose: boolean)}
	<div class="gs-pill" class:is-focused={focused} class:in-tray={isOpen}>
		<svg
			class="gs-pill-icon"
			width="14"
			height="14"
			viewBox="0 0 24 24"
			fill="none"
			stroke="currentColor"
			stroke-width="2.1"
			stroke-linecap="round"
			stroke-linejoin="round"
			aria-hidden="true"
		>
			<circle cx="11" cy="11" r="8" />
			<path d="m21 21-4.3-4.3" />
		</svg>
		<input
			bind:this={inputEl}
			type="text"
			role="combobox"
			aria-expanded={isOpen}
			aria-controls="global-search-results"
			aria-autocomplete="list"
			autocomplete="off"
			spellcheck="false"
			placeholder={effectivePlaceholder}
			value={query}
			oninput={handleInput}
			onfocus={handleFocus}
			onkeydown={handleKeydown}
			class="gs-input"
		/>
		{#if loading && isOpen}
			<span class="gs-dot-pulse" aria-label="Searching"></span>
		{/if}
		{#if query}
			<button
				type="button"
				class="gs-clear-pill"
				onclick={clearQuery}
				aria-label="Clear search"
				title="Clear"
			>
				Clear
			</button>
		{:else if !focused}
			<span class="gs-kbd" aria-hidden="true">{isMac ? '⌘K' : 'Ctrl K'}</span>
		{/if}
		{#if showClose}
			<button
				type="button"
				class="gs-close-btn"
				onclick={closeSearch}
				aria-label="Close search"
				title="Close (Esc)"
			>
				<svg width="12.5" height="12.5" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><path d="M18 6 6 18"/><path d="m6 6 12 12"/></svg>
			</button>
		{/if}
	</div>
{/snippet}

{#snippet hlText(text: string)}
	{#each highlightParts(text, query) as part, pi (`${pi}-${part.hit}`)}
		{#if part.hit}<mark class="gs-hl">{part.text}</mark>{:else}{part.text}{/if}
	{/each}
{/snippet}

{#snippet searchResults()}
	<div
		class="gs-results-panel"
		role="listbox"
		aria-label="Search results"
		id="global-search-results"
		bind:this={listEl}
	>
		{#if loading && !hasFetchedInitial}
			<div class="gs-state">
				<span class="gs-state-left">
					<span class="gs-dot-pulse" aria-hidden="true"></span>
					<span>Searching projects, reviews, and pages…</span>
				</span>
			</div>
		{:else if errorMsg}
			<div class="gs-state is-err">{errorMsg}</div>
		{:else if totalResults === 0}
			<div class="gs-state">
				<span>No matches for <strong>“{query.trim()}”</strong></span>
				{#if query.trim()}
					<a
						class="gs-state-link"
						href={`/queue?q=${encodeURIComponent(query.trim())}`}
						onclick={(e) => {
							e.preventDefault();
							navigateTo(`/queue?q=${encodeURIComponent(query.trim())}`);
						}}
					>
						Search in queue →
					</a>
				{/if}
			</div>
		{:else}
			{#each orderedGroups as group (group.id)}
				{#if group.id === 'makers' && results.makers.length > 0}
					<div class="gs-group">
						<div class="gs-group-head">
							<span class="gs-group-title">
								<svg width="12.5" height="12.5" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2"/><circle cx="9" cy="7" r="4"/><path d="M22 21v-2a4 4 0 0 0-3-3.87"/><path d="M16 3.13a4 4 0 0 1 0 7.75"/></svg>
								<span>{group.label}</span>
							</span>
							<span class="gs-group-count num">{results.makers.length}</span>
						</div>
						<div class="gs-makers">
							{#each results.makers as maker (maker.makerName)}
								<div class="gs-maker-card">
									<div class="gs-maker-head">
										<span class="gs-avatar" aria-hidden="true">
											{#if maker.makerAvatarUrl}
												<img src={maker.makerAvatarUrl} alt="" />
											{:else}
												{initials(maker.makerName)}
											{/if}
										</span>
										<span class="gs-maker-name">{@render hlText(maker.makerName)}</span>
										<span class="gs-maker-count num">{maker.projects.length} {maker.projects.length === 1 ? 'project' : 'projects'}</span>
									</div>
									<div class="gs-maker-projects">
										{#each maker.projects as proj (proj.id)}
											{@const key = `maker:${maker.makerName}:${proj.id}`}
											{@const idx = itemKeyToIndex.get(key) ?? -1}
											<a
												href={proj.href}
												role="option"
												aria-selected={activeIndex === idx}
												data-gs-idx={idx}
												class="gs-item gs-project-item"
												class:is-active={activeIndex === idx}
												onmouseenter={() => (activeIndex = idx)}
												onclick={(e) => {
													e.preventDefault();
													navigateTo(proj.href);
												}}
											>
												<span class="gs-item-main">
													{@render hwSwBadge(proj.kind)}
													<span class="gs-item-title">{@render hlText(proj.projectName)}</span>
													{#if proj.tier}
														<span class="gs-tier num">T{proj.tier}</span>
													{/if}
												</span>
												<span class="gs-item-meta">
													<span class={`gs-status is-${statusTone(proj.status)}`}>{proj.status}</span>
													{#if proj.waitDays !== undefined}
														<span class="gs-wait num">
															<svg width="10" height="10" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/></svg>
															{formatWait(proj.waitDays)}
														</span>
													{/if}
													<svg class="gs-chev" width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="m9 18 6-6-6-6"/></svg>
												</span>
											</a>
										{/each}
									</div>
								</div>
							{/each}
						</div>
					</div>
				{:else if group.id === 'ships' && results.ships.length > 0}
					<div class="gs-group">
						<div class="gs-group-head">
							<span class="gs-group-title">
								<svg width="12.5" height="12.5" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="3" y="4" width="18" height="16" rx="3"/><path d="M3 13h5l2 3h4l2-3h5"/></svg>
								<span>{group.label}</span>
							</span>
							<span class="gs-group-count num">{results.ships.length}</span>
						</div>
						<div class="gs-list">
							{#each results.ships as ship (ship.id)}
								{@const key = `ship:${ship.id}`}
								{@const idx = itemKeyToIndex.get(key) ?? -1}
								<a
									href={ship.href}
									role="option"
									aria-selected={activeIndex === idx}
									data-gs-idx={idx}
									class="gs-item"
									class:is-active={activeIndex === idx}
									onmouseenter={() => (activeIndex = idx)}
									onclick={(e) => {
										e.preventDefault();
										navigateTo(ship.href);
									}}
								>
									<span class="gs-item-main">
										{@render hwSwBadge(ship.kind)}
										<span class="gs-item-title">{@render hlText(ship.projectName)}</span>
										<span class="gs-item-sub">by {@render hlText(ship.makerName)}</span>
									</span>
									<span class="gs-item-meta">
										{#if ship.highFlagCount > 0}
											<span class="gs-flag-dot" title="High-severity flag"></span>
										{/if}
										{#if ship.tier}
											<span class="gs-tier num">T{ship.tier}</span>
										{/if}
										{#if ship.waitDays !== undefined}
											<span class="gs-wait num">
												<svg width="10" height="10" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/></svg>
												{formatWait(ship.waitDays)}
											</span>
										{/if}
										<svg class="gs-chev" width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="m9 18 6-6-6-6"/></svg>
									</span>
								</a>
							{/each}
						</div>
					</div>
				{:else if group.id === 'pages' && results.pages.length > 0}
					<div class="gs-group">
						<div class="gs-group-head">
							<span class="gs-group-title">
								<svg width="12.5" height="12.5" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="12" cy="12" r="10"/><polygon points="16.24 7.76 14.12 14.12 7.76 16.24 9.88 9.88 16.24 7.76"/></svg>
								<span>{group.label}</span>
							</span>
							<span class="gs-group-count num">{results.pages.length}</span>
						</div>
						<div class="gs-list">
							{#each results.pages as pageItem (pageItem.id)}
								{@const key = `page:${pageItem.id}`}
								{@const idx = itemKeyToIndex.get(key) ?? -1}
								{@const pageHref = safeHref(pageItem.href)}
								<a
									href={pageHref}
									role="option"
									aria-selected={activeIndex === idx}
									data-gs-idx={idx}
									class="gs-item gs-page-item"
									class:is-active={activeIndex === idx}
									onmouseenter={() => (activeIndex = idx)}
									onclick={(e) => {
										e.preventDefault();
										if (pageHref) navigateTo(pageHref);
									}}
								>
									<span class="gs-item-main">
										<span class="gs-page-icon" aria-hidden="true">
											{#if pageItem.id === 'page-overview'}
												<svg width="12.5" height="12.5" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><rect x="3" y="3" width="7" height="9" rx="1.5"/><rect x="14" y="3" width="7" height="5" rx="1.5"/><rect x="14" y="12" width="7" height="9" rx="1.5"/><rect x="3" y="16" width="7" height="5" rx="1.5"/></svg>
											{:else if pageItem.id === 'page-queue'}
												<svg width="12.5" height="12.5" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><rect x="3" y="4" width="18" height="16" rx="3"/><path d="M3 13h5l2 3h4l2-3h5"/></svg>
											{:else if pageItem.id === 'page-completed'}
												<svg width="12.5" height="12.5" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M9 11l3 3L22 4"/><path d="M21 12v7a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h11"/></svg>
											{:else if pageItem.id === 'page-second-pass'}
												<svg width="12.5" height="12.5" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M4 15s1-1 4-1 5 2 8 2 4-1 4-1V3s-1 1-4 1-5-2-8-2-4 1-4 1z"/><line x1="4" x2="4" y1="22" y2="15"/></svg>
											{:else if pageItem.id === 'page-rubric'}
												<svg width="12.5" height="12.5" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><line x1="8" y1="6" x2="21" y2="6"/><line x1="8" y1="12" x2="21" y2="12"/><line x1="8" y1="18" x2="21" y2="18"/><line x1="3" y1="6" x2="3.01" y2="6"/><line x1="3" y1="12" x2="3.01" y2="12"/><line x1="3" y1="18" x2="3.01" y2="18"/></svg>
											{:else if pageItem.id === 'page-settings'}
												<svg width="12.5" height="12.5" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="3"/><path d="M19.4 15a1.65 1.65 0 0 0 .33 1.82l.06.06a2 2 0 1 1-2.83 2.83l-.06-.06a1.65 1.65 0 0 0-1.82-.33 1.65 1.65 0 0 0-1 1.51V21a2 2 0 1 1-4 0v-.09A1.65 1.65 0 0 0 9 19.4a1.65 1.65 0 0 0-1.82.33l-.06.06a2 2 0 1 1-2.83-2.83l.06-.06a1.65 1.65 0 0 0 .33-1.82 1.65 1.65 0 0 0-1.51-1H3a2 2 0 1 1 0-4h.09A1.65 1.65 0 0 0 4.6 9a1.65 1.65 0 0 0-.33-1.82l-.06-.06a2 2 0 1 1 2.83-2.83l.06.06a1.65 1.65 0 0 0 1.82.33H9a1.65 1.65 0 0 0 1-1.51V3a2 2 0 1 1 4 0v.09a1.65 1.65 0 0 0 1 1.51 1.65 1.65 0 0 0 1.82-.33l.06-.06a2 2 0 1 1 2.83 2.83l-.06.06a1.65 1.65 0 0 0-.33 1.82V9a1.65 1.65 0 0 0 1.51 1H21a2 2 0 1 1 0 4h-.09a1.65 1.65 0 0 0-1.51 1z"/></svg>
											{:else if pageItem.id === 'page-docs'}
												<svg width="12.5" height="12.5" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M2 3h6a4 4 0 0 1 4 4v14a3 3 0 0 0-3-3H2z"/><path d="M22 3h-6a4 4 0 0 0-4 4v14a3 3 0 0 1 3-3h7z"/></svg>
											{:else if pageItem.id === 'page-config'}
												<svg width="12.5" height="12.5" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M21 16V8a2 2 0 0 0-1-1.73l-7-4a2 2 0 0 0-2 0l-7 4A2 2 0 0 0 3 8v8a2 2 0 0 0 1 1.73l7 4a2 2 0 0 0 2 0l7-4A2 2 0 0 0 21 16z"/></svg>
											{:else}
												<svg width="12.5" height="12.5" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M12 5v14"/><path d="M5 12h14"/></svg>
											{/if}
										</span>
										<span class="gs-page-copy">
											<span class="gs-item-title">{@render hlText(pageItem.label)}</span>
											<span class="gs-item-sub">{@render hlText(pageItem.description)}</span>
										</span>
									</span>
									<span class="gs-enter-hint" aria-hidden="true">↵</span>
								</a>
							{/each}
						</div>
					</div>
				{:else}
					{@const cg = allCustomGroupsMap.get(group.id)}
					{#if cg && cg.items.length > 0}
						<div class="gs-group">
							<div class="gs-group-head">
								<span class="gs-group-title">
									<svg width="12.5" height="12.5" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><polygon points="12 2 15.09 8.26 22 9.27 17 14.14 18.18 21.02 12 17.77 5.82 21.02 7 14.14 2 9.27 8.91 8.26 12 2"/></svg>
									<span>{cg.label ?? group.label}</span>
								</span>
								<span class="gs-group-count num">{cg.items.length}</span>
							</div>
							<div class="gs-list">
								{#each cg.items as item (item.id)}
									{@const key = `custom:${group.id}:${item.id}`}
									{@const idx = itemKeyToIndex.get(key) ?? -1}
									{@const itemHref = safeHref(item.href)}
									<a
										href={itemHref}
										role="option"
										aria-selected={activeIndex === idx}
										data-gs-idx={idx}
										class="gs-item"
										class:is-active={activeIndex === idx}
										onmouseenter={() => (activeIndex = idx)}
										onclick={(e) => {
											e.preventDefault();
											if (itemHref) navigateTo(itemHref);
										}}
									>
										<span class="gs-item-main">
											<span class="gs-item-title">{item.label}</span>
											{#if item.description}
												<span class="gs-item-sub">{item.description}</span>
											{/if}
										</span>
										<span class="gs-item-meta">
											{#if item.badge}
												<span class="gs-tier">{item.badge}</span>
											{/if}
											<svg class="gs-chev" width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="m9 18 6-6-6-6"/></svg>
										</span>
									</a>
								{/each}
							</div>
						</div>
					{/if}
				{/if}
			{/each}
		{/if}
	</div>

	<div class="gs-footer">
		<div class="gs-foot-hints">
			<span class="gs-foot-hint"><kbd>↑</kbd><kbd>↓</kbd> navigate</span>
			<span class="gs-foot-hint"><kbd>↵</kbd> open</span>
			<span class="gs-foot-hint"><kbd>esc</kbd> close</span>
		</div>
		{#if hasFetchedInitial && !errorMsg}
			<span class="gs-foot-right">
				{#if query.trim() && results.ships.length > 0}
					<a
						class="gs-foot-all"
						href={`/queue?q=${encodeURIComponent(query.trim())}`}
						onclick={(e) => {
							e.preventDefault();
							navigateTo(`/queue?q=${encodeURIComponent(query.trim())}`);
						}}
					>
						View all in Queue →
					</a>
				{/if}
				<span class="gs-foot-total num">{totalResults} {totalResults === 1 ? 'result' : 'results'}</span>
			</span>
		{/if}
	</div>
{/snippet}

{#if activeConfig.enabled}
{#if showOverlay}
	<div class="gs-backdrop" aria-hidden="true" onclick={handleBackdropClick}></div>
{/if}

<div class={`gs-root is-${mode} ${className}`} bind:this={rootEl}>
	{#if mode === 'centered'}
		<div class="gs-slot" bind:this={slotEl}>
			<div
				bind:this={shellEl}
				class="gs-shell"
				class:is-open={showShellContents}
				class:is-morphing={morphPhase === 'from' || morphPhase === 'opening' || morphPhase === 'closing'}
				style={morphStyle}
			>
				{@render searchPill(showShellContents)}
				{#if showShellContents}
					{@render searchResults()}
				{/if}
			</div>
		</div>
	{:else}
		<button
			bind:this={triggerEl}
			type="button"
			class="gs-trigger t-press"
			class:is-hidden={expanded || morphPhase === 'closing'}
			onclick={() => void openSearch()}
			title={`Search (${isMac ? '⌘K' : 'Ctrl+K'})`}
			aria-label="Open global search"
			aria-expanded={expanded}
		>
			<svg
				width="13.5"
				height="13.5"
				viewBox="0 0 24 24"
				fill="none"
				stroke="currentColor"
				stroke-width="2.1"
				stroke-linecap="round"
				stroke-linejoin="round"
				aria-hidden="true"
			>
				<circle cx="11" cy="11" r="8" />
				<path d="m21 21-4.3-4.3" />
			</svg>
		</button>

		{#if expanded || morphPhase === 'closing'}
			<div
				bind:this={shellEl}
				class="gs-shell is-floating"
				class:is-open={showShellContents}
				class:is-morphing={morphPhase === 'from' || morphPhase === 'opening' || morphPhase === 'closing'}
				style={morphStyle}
			>
				{@render searchPill(true)}
				{#if showShellContents}
					{@render searchResults()}
				{/if}
			</div>
		{/if}
	{/if}
</div>
{/if}

<style>
	.gs-backdrop {
		position: fixed;
		inset: 0;
		z-index: 88;
		background: rgba(15, 17, 21, 0.16);
		backdrop-filter: blur(2px);
		-webkit-backdrop-filter: blur(2px);
		animation: gs-fade-in 150ms cubic-bezier(0.22, 1, 0.36, 1) both;
	}
	:global([data-theme='dark']) .gs-backdrop {
		background: rgba(0, 0, 0, 0.48);
	}

	.gs-root {
		position: relative;
		display: inline-flex;
		align-items: center;
	}
	.gs-root.is-centered {
		width: min(440px, 100%);
		justify-content: center;
	}

	/* Preserves topbar slot height when centered search pops into the floating tray */
	.gs-slot {
		position: relative;
		width: 100%;
		height: 30px;
	}

	/* Compact round trigger matching topbar icon buttons (28x28) */
	.gs-trigger {
		width: 28px;
		height: 28px;
		border-radius: 999px;
		border: 1px solid var(--color-frame-border);
		background: var(--color-surface);
		color: var(--color-fg-muted);
		display: grid;
		place-items: center;
		cursor: pointer;
		padding: 0;
		transition:
			opacity 160ms cubic-bezier(0.22, 1, 0.36, 1),
			transform 160ms cubic-bezier(0.22, 1, 0.36, 1),
			color 120ms ease,
			border-color 120ms ease,
			background-color 120ms ease;
	}
	.gs-trigger:hover {
		color: var(--color-fg);
		border-color: var(--color-border-strong);
	}
	.gs-trigger.is-hidden {
		opacity: 0;
		transform: scale(0.85);
		pointer-events: none;
	}

	/* Unified outer shell: physically transforms between resting pill/button and tray card (no opacity fade!) */
	.gs-shell {
		width: 100%;
		display: flex;
		flex-direction: column;
	}
	.gs-shell.is-open,
	.gs-shell.is-floating {
		position: fixed;
		top: 8px;
		left: 50%;
		transform: translateX(-50%);
		width: min(560px, calc(100vw - 24px));
		background: var(--color-surface-2);
		border: 1px solid var(--color-border-strong);
		border-radius: 16px;
		padding: 6px;
		gap: 6px;
		box-shadow: var(--shadow-pop);
		z-index: 95;
		opacity: 1;
	}
	.gs-shell.is-morphing {
		will-change: left, top, width, height, border-radius, padding;
	}
	@keyframes gs-fade-in {
		from {
			opacity: 0;
		}
		to {
			opacity: 1;
		}
	}

	/* Search input pill (compact resting pill in topbar, crisp inner top pill inside the gray tray) */
	.gs-pill {
		height: 30px;
		width: 100%;
		border-radius: 999px;
		border: 1px solid var(--color-frame-border);
		background: var(--color-surface);
		display: flex;
		align-items: center;
		gap: 8px;
		padding: 0 8px 0 11px;
		box-shadow: var(--shadow-xs);
		flex-shrink: 0;
		transition:
			border-color 140ms ease,
			box-shadow 140ms ease,
			background-color 140ms ease;
	}
	.gs-pill:hover {
		border-color: var(--color-border-strong);
	}
	.gs-pill.in-tray {
		height: 38px;
		border-radius: 11px;
		border-color: var(--color-border);
		background: var(--color-surface);
		padding: 0 8px 0 12px;
		box-shadow: 0 1px 2px rgba(0, 0, 0, 0.03);
	}
	.gs-pill.in-tray.is-focused {
		border-color: var(--color-border-strong);
		box-shadow: 0 0 0 2px color-mix(in srgb, var(--color-fg) 6%, transparent);
	}

	.gs-pill-icon {
		color: var(--color-fg-faint);
		flex-shrink: 0;
		transition: color 140ms ease;
	}
	.gs-pill.is-focused .gs-pill-icon {
		color: var(--color-fg);
	}

	.gs-input {
		flex: 1;
		min-width: 0;
		border: 0;
		background: transparent;
		color: var(--color-fg);
		font-family: var(--font-sans);
		font-size: 13px;
		font-weight: 500;
		outline: none;
		padding: 0;
	}
	.gs-pill:not(.in-tray) .gs-input {
		font-size: 12.5px;
	}
	.gs-input::placeholder {
		color: var(--color-fg-faint);
		font-weight: 400;
	}
	.gs-input::-webkit-search-cancel-button {
		display: none;
	}

	.gs-kbd {
		font-family: var(--font-sans);
		font-size: 10px;
		font-weight: 600;
		color: var(--color-fg-faint);
		background: var(--color-surface-2);
		border: 1px solid var(--color-border);
		border-radius: 5px;
		padding: 1.5px 5.5px;
		line-height: 1.3;
		flex-shrink: 0;
	}

	.gs-clear-pill {
		height: 22px;
		padding: 0 7px;
		border-radius: 6px;
		border: 1px solid var(--color-border);
		background: var(--color-surface-2);
		color: var(--color-fg-muted);
		font-family: var(--font-sans);
		font-size: 10.5px;
		font-weight: 600;
		cursor: pointer;
		flex-shrink: 0;
		transition: background-color 120ms ease, color 120ms ease, border-color 120ms ease;
	}
	.gs-clear-pill:hover {
		background: var(--color-surface);
		border-color: var(--color-border-strong);
		color: var(--color-fg);
	}
	.gs-close-btn {
		width: 24px;
		height: 24px;
		border-radius: 7px;
		border: 0;
		background: transparent;
		color: var(--color-fg-muted);
		display: grid;
		place-items: center;
		cursor: pointer;
		padding: 0;
		flex-shrink: 0;
		transition: background-color 120ms ease, color 120ms ease;
	}
	.gs-close-btn:hover {
		background: var(--color-surface-2);
		color: var(--color-fg);
	}

	/* White rounded inner results card sitting cleanly inside the gray tray */
	.gs-results-panel {
		background: var(--color-surface);
		border: 1px solid var(--color-border);
		border-radius: 11px;
		max-height: min(62vh, 430px);
		overflow-y: auto;
		display: flex;
		flex-direction: column;
	}

	.gs-state {
		padding: 22px 16px;
		font-family: var(--font-sans);
		font-size: 12.5px;
		color: var(--color-fg-muted);
		display: flex;
		align-items: center;
		justify-content: space-between;
		gap: 10px;
	}
	.gs-state-left {
		display: inline-flex;
		align-items: center;
		gap: 8px;
	}
	.gs-state.is-err {
		color: var(--color-danger-text);
	}
	.gs-state strong {
		color: var(--color-fg);
		font-weight: 600;
	}
	.gs-state-link {
		font-size: 12px;
		font-weight: 600;
		color: var(--color-fg);
		text-decoration: none;
		white-space: nowrap;
	}
	.gs-state-link:hover {
		text-decoration: underline;
	}

	.gs-group {
		padding: 10px 8px 8px;
	}
	.gs-group + .gs-group {
		border-top: 1px solid var(--color-border);
	}

	.gs-group-head {
		display: flex;
		align-items: center;
		justify-content: space-between;
		padding: 0 6px 7px;
	}
	.gs-group-title {
		display: inline-flex;
		align-items: center;
		gap: 6px;
		font-family: var(--font-display);
		font-size: 12px;
		font-weight: 700;
		letter-spacing: -0.01em;
		color: var(--color-fg-2);
	}
	.gs-group-title svg {
		color: var(--color-fg-muted);
		flex-shrink: 0;
	}
	.gs-group-count {
		font-family: var(--font-sans);
		font-size: 10.5px;
		font-weight: 600;
		color: var(--color-fg-faint);
		background: var(--color-surface-2);
		border: 1px solid var(--color-border);
		border-radius: 999px;
		padding: 0.5px 6.5px;
		line-height: 1.4;
	}

	.gs-dot-pulse {
		width: 6px;
		height: 6px;
		border-radius: 999px;
		background: var(--color-fg-faint);
		animation: gs-pulse 900ms ease-in-out infinite;
		flex-shrink: 0;
	}
	@keyframes gs-pulse {
		0%,
		100% {
			opacity: 0.25;
		}
		50% {
			opacity: 0.9;
		}
	}

	/* Per-maker groupings */
	.gs-makers {
		display: flex;
		flex-direction: column;
		gap: 6px;
	}
	.gs-maker-card {
		border-radius: 9px;
		background: color-mix(in srgb, var(--color-surface-2) 55%, transparent);
		border: 1px solid var(--color-border);
		padding: 4px;
	}
	.gs-maker-head {
		display: flex;
		align-items: center;
		gap: 7px;
		padding: 3px 6px 5px;
	}
	.gs-avatar {
		width: 20px;
		height: 20px;
		border-radius: 999px;
		overflow: hidden;
		background: var(--color-surface);
		border: 1px solid var(--color-border-strong);
		display: grid;
		place-items: center;
		font-family: var(--font-sans);
		font-size: 8.5px;
		font-weight: 700;
		color: var(--color-fg-muted);
		flex-shrink: 0;
	}
	.gs-avatar img {
		width: 100%;
		height: 100%;
		object-fit: cover;
	}
	.gs-maker-name {
		font-family: var(--font-display);
		font-size: 12.5px;
		font-weight: 600;
		color: var(--color-fg);
		letter-spacing: -0.01em;
	}
	.gs-maker-count {
		margin-left: auto;
		font-family: var(--font-sans);
		font-size: 10.5px;
		font-weight: 500;
		color: var(--color-fg-faint);
	}
	.gs-maker-projects {
		display: flex;
		flex-direction: column;
		gap: 1px;
	}

	.gs-list {
		display: flex;
		flex-direction: column;
		gap: 1px;
	}

	.gs-item {
		display: flex;
		align-items: center;
		justify-content: space-between;
		gap: 10px;
		padding: 7px 8px;
		border-radius: 8px;
		text-decoration: none;
		color: var(--color-fg);
		font-family: var(--font-sans);
		transition: background-color 110ms ease, color 110ms ease;
	}
	.gs-project-item {
		padding: 6px 7px;
	}
	.gs-item.is-active,
	.gs-item:hover {
		background: var(--color-surface);
		box-shadow: 0 0 0 1px var(--color-border);
	}
	.gs-list .gs-item.is-active,
	.gs-list .gs-item:hover {
		background: var(--color-surface-2);
		box-shadow: none;
	}

	.gs-item-main {
		display: flex;
		align-items: center;
		gap: 8px;
		min-width: 0;
		flex: 1;
	}
	.gs-page-copy {
		display: flex;
		align-items: baseline;
		gap: 7px;
		min-width: 0;
		flex: 1;
	}
	.gs-item-title {
		font-size: 12.5px;
		font-weight: 600;
		letter-spacing: -0.005em;
		color: var(--color-fg);
		white-space: nowrap;
		overflow: hidden;
		text-overflow: ellipsis;
	}
	.gs-item-sub {
		font-size: 11.5px;
		color: var(--color-fg-muted);
		white-space: nowrap;
		overflow: hidden;
		text-overflow: ellipsis;
	}
	.gs-item-meta {
		display: flex;
		align-items: center;
		gap: 6px;
		flex-shrink: 0;
	}

	.gs-kind-pill {
		display: inline-flex;
		align-items: center;
		gap: 3px;
		font-family: var(--font-sans);
		font-size: 9.5px;
		font-weight: 700;
		letter-spacing: 0.01em;
		padding: 2px 5.5px;
		border-radius: 5px;
		background: color-mix(in srgb, #6366f1 12%, transparent);
		color: #4f46e5;
		flex-shrink: 0;
		line-height: 1;
	}
	:global([data-theme='dark']) .gs-kind-pill {
		background: color-mix(in srgb, #6366f1 20%, transparent);
		color: #a5b4fc;
	}
	.gs-kind-pill.is-hw {
		background: color-mix(in srgb, #f59e0b 14%, transparent);
		color: #b45309;
	}
	:global([data-theme='dark']) .gs-kind-pill.is-hw {
		background: color-mix(in srgb, #f59e0b 20%, transparent);
		color: #fcd34d;
	}
	.gs-kind-pill svg {
		display: block;
		flex-shrink: 0;
	}

	.gs-tier {
		font-family: var(--font-sans);
		font-size: 10px;
		font-weight: 600;
		color: var(--color-fg-muted);
		padding: 1.5px 5px;
		border-radius: 5px;
		background: var(--color-surface);
		border: 1px solid var(--color-border);
	}
	.gs-list .gs-tier {
		background: var(--color-surface-2);
	}

	.gs-status {
		font-size: 10.5px;
		font-weight: 600;
		padding: 2px 7px;
		border-radius: 999px;
		text-transform: capitalize;
		background: var(--color-surface-2);
		color: var(--color-fg-muted);
		line-height: 1.25;
	}
	.gs-status.is-ok {
		background: var(--color-ok-soft);
		color: var(--color-ok-text);
	}
	.gs-status.is-warn {
		background: var(--color-warn-soft);
		color: var(--color-warn-text);
	}
	.gs-status.is-danger {
		background: var(--color-danger-soft);
		color: var(--color-danger-text);
	}
	.gs-status.is-info {
		background: var(--color-info-soft);
		color: var(--color-info-text);
	}

	.gs-flag-dot {
		width: 6px;
		height: 6px;
		border-radius: 999px;
		background: var(--color-danger-dot);
		box-shadow: 0 0 0 3px var(--color-danger-halo);
		flex-shrink: 0;
	}

	.gs-wait {
		display: inline-flex;
		align-items: center;
		gap: 3px;
		font-family: var(--font-sans);
		font-size: 10.5px;
		font-weight: 500;
		color: var(--color-fg-faint);
		min-width: 34px;
		justify-content: flex-end;
	}
	.gs-wait svg {
		opacity: 0.75;
		flex-shrink: 0;
	}

	.gs-chev {
		color: var(--color-fg-faint);
		opacity: 0.4;
		transition: opacity 120ms ease, transform 120ms ease;
	}
	.gs-item.is-active .gs-chev,
	.gs-item:hover .gs-chev {
		opacity: 1;
		transform: translateX(1.5px);
	}

	.gs-page-icon {
		width: 24px;
		height: 24px;
		border-radius: 7px;
		background: var(--color-surface-2);
		border: 1px solid var(--color-border);
		color: var(--color-fg-muted);
		display: grid;
		place-items: center;
		flex-shrink: 0;
	}
	.gs-item.is-active .gs-page-icon,
	.gs-item:hover .gs-page-icon {
		background: var(--color-surface);
		color: var(--color-fg);
	}

	.gs-enter-hint {
		font-family: var(--font-sans);
		font-size: 11px;
		color: var(--color-fg-faint);
		opacity: 0;
		transition: opacity 120ms ease;
	}
	.gs-item.is-active .gs-enter-hint,
	.gs-item:hover .gs-enter-hint {
		opacity: 1;
	}

	/* Clean footer sitting OUTSIDE the scroll container inside the gray tray */
	.gs-footer {
		display: flex;
		align-items: center;
		justify-content: space-between;
		gap: 12px;
		padding: 2px 8px 3px;
		font-family: var(--font-sans);
		font-size: 11px;
		color: var(--color-fg-faint);
		flex-shrink: 0;
	}
	.gs-foot-hints {
		display: flex;
		align-items: center;
		gap: 12px;
	}
	.gs-foot-hint {
		display: inline-flex;
		align-items: center;
		gap: 4px;
	}
	.gs-footer kbd {
		font-family: var(--font-sans);
		font-size: 9.5px;
		font-weight: 600;
		padding: 1px 4.5px;
		border-radius: 4px;
		background: var(--color-surface);
		border: 1px solid var(--color-border);
		color: var(--color-fg-muted);
		line-height: 1.3;
	}
	.gs-foot-right {
		display: inline-flex;
		align-items: center;
		gap: 10px;
	}
	.gs-foot-all {
		font-size: 11px;
		font-weight: 700;
		color: var(--color-fg-2);
		text-decoration: none;
		white-space: nowrap;
	}
	.gs-foot-all:hover {
		color: var(--color-fg);
		text-decoration: underline;
	}
	.gs-foot-total {
		font-size: 10.5px;
		font-weight: 500;
		color: var(--color-fg-faint);
	}
	.gs-hl {
		background: rgba(99, 102, 241, 0.18);
		color: #312e81;
		border-radius: 3px;
		padding: 0 2px;
		font-weight: 700;
	}
	:global([data-theme='dark']) .gs-hl {
		background: rgba(129, 140, 248, 0.28);
		color: #e0e7ff;
	}

	@media (max-width: 720px) {
		.gs-shell.is-open,
		.gs-shell.is-floating {
			width: calc(100vw - 24px);
		}
		.gs-item-sub {
			display: none;
		}
	}
</style>
