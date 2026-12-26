<script lang="ts">
	import { onMount, untrack } from 'svelte';
	import { browser } from '$app/environment';
	import { goto } from '$app/navigation';
	import { page } from '$app/state';
	import BrandMark from '$lib/components/BrandMark.svelte';
	import GlobalSearch from '$lib/components/GlobalSearch.svelte';
	import PageSearchKbd from '$lib/components/PageSearchKbd.svelte';
	import { highlightParts } from '$lib/highlight';
	import {
		DOC_SECTIONS,
		FLAT_DOC_ENTRIES,
		findDocEntry,
		type DocSection,
		type DocSectionId
	} from '$lib/docs-content';
	import {
		applyThemePreference,
		loadPreferences,
		savePreferences,
		type ThemePreference
	} from '$lib/preferences';

	let { data, children } = $props();

	let activeSectionId = $derived<DocSectionId>(
		(page.params.section as DocSectionId | undefined) ?? DOC_SECTIONS[0].id
	);
	let activeSubId = $derived<string>(
		page.params.sub ?? findDocEntry(activeSectionId).subsection.id
	);
	let expandedSections = $state<Record<string, boolean>>({
		introduction: true,
		'getting-started': false,
		'review-workflow': false,
		'queue-and-locks': false,
		modularity: false,
		'time-trackers': false,
		'apis-and-security': false
	});
	let filterQuery = $state('');
	let searchExpanded = $state(false);
	let effectiveTheme = $state<'light' | 'dark'>('light');
	let copiedKey = $state<string | null>(null);
	let copyTimer: ReturnType<typeof setTimeout> | null = null;
	let mainEl = $state<HTMLElement | null>(null);

	function initials(name: string): string {
		const parts = name.trim().split(/\s+/).filter(Boolean);
		if (parts.length === 0) return '?';
		if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
		return `${parts[0][0]}${parts[parts.length - 1][0]}`.toUpperCase();
	}

	function openDoc(section: DocSectionId, sub?: string) {
		const target = findDocEntry(section, sub);
		expandedSections = { ...expandedSections, [target.section.id]: true };
		const href = sub ? `/docs/${target.section.id}/${target.subsection.id}` : `/docs/${target.section.id}`;
		void goto(href);
		mainEl?.scrollTo({ top: 0, behavior: 'auto' });
	}

	function toggleSection(sec: DocSection) {
		const isCurrent = activeSectionId === sec.id;
		if (isCurrent) {
			expandedSections = { ...expandedSections, [sec.id]: !expandedSections[sec.id] };
		} else {
			openDoc(sec.id);
		}
	}

	function copyCode(key: string, text: string) {
		if (!browser) return;
		navigator.clipboard?.writeText(text).catch(() => {
			// ignore clipboard errors
		});
		copiedKey = key;
		if (copyTimer) clearTimeout(copyTimer);
		copyTimer = setTimeout(() => {
			if (copiedKey === key) copiedKey = null;
		}, 1600);
	}

	function toggleQuickTheme() {
		const currentPrefs = loadPreferences();
		const next: ThemePreference = effectiveTheme === 'light' ? 'dark' : 'light';
		savePreferences({ ...currentPrefs, theme: next });
		effectiveTheme = applyThemePreference(next);
	}

	let currentEntry = $derived(findDocEntry(activeSectionId, activeSubId));
	let currentIndex = $derived(
		FLAT_DOC_ENTRIES.findIndex(
			(e) => e.section.id === currentEntry.section.id && e.subsection.id === currentEntry.subsection.id
		)
	);
	let prevEntry = $derived(currentIndex > 0 ? FLAT_DOC_ENTRIES[currentIndex - 1] : null);
	let nextEntry = $derived(
		currentIndex >= 0 && currentIndex < FLAT_DOC_ENTRIES.length - 1
			? FLAT_DOC_ENTRIES[currentIndex + 1]
			: null
	);

	let trimmedQuery = $derived(filterQuery.trim().toLowerCase());
	let filteredSections = $derived.by(() => {
		if (!trimmedQuery) return DOC_SECTIONS;
		return DOC_SECTIONS.map((sec) => {
			const secMatches =
				sec.label.toLowerCase().includes(trimmedQuery) ||
				sec.keywords.some((k) => k.toLowerCase().includes(trimmedQuery));
			const matchingSubs = sec.subsections.filter(
				(sub) =>
					sub.title.toLowerCase().includes(trimmedQuery) ||
					sub.summary.toLowerCase().includes(trimmedQuery) ||
					sub.blocks.some((b) => {
						if (b.type === 'p' || b.type === 'h3') return b.text.toLowerCase().includes(trimmedQuery);
						if (b.type === 'callout')
							return (
								b.title.toLowerCase().includes(trimmedQuery) ||
								b.text.toLowerCase().includes(trimmedQuery)
							);
						if (b.type === 'list')
							return b.items.some(
								(i) =>
									(i.label?.toLowerCase().includes(trimmedQuery) ?? false) ||
									i.text.toLowerCase().includes(trimmedQuery)
							);
						if (b.type === 'table')
							return b.rows.some((r) => r.some((c) => c.toLowerCase().includes(trimmedQuery)));
						return false;
					})
			);
			if (secMatches) return sec;
			if (matchingSubs.length > 0) return { ...sec, subsections: matchingSubs };
			return null;
		}).filter((s): s is DocSection => s !== null);
	});

	let totalTopics = $derived(FLAT_DOC_ENTRIES.length);
	let matchedSubCount = $derived(
		filteredSections.reduce((acc, s) => acc + s.subsections.length, 0)
	);

	// Save & restore section expansion when clearing docs search
	let wasDocsSearching = false;
	let expandedBeforeSearch: Record<string, boolean> | null = null;
	$effect(() => {
		if (trimmedQuery) {
			if (!wasDocsSearching) {
				expandedBeforeSearch = { ...expandedSections };
				wasDocsSearching = true;
			}
		} else if (wasDocsSearching) {
			wasDocsSearching = false;
			if (expandedBeforeSearch) {
				expandedSections = { ...expandedBeforeSearch, [activeSectionId]: true };
				expandedBeforeSearch = null;
			}
		}
	});

	let prevSectionId = $state<DocSectionId | null>(null);
	$effect(() => {
		const sid = activeSectionId;
		if (sid && sid !== prevSectionId) {
			prevSectionId = sid;
			const curExpanded = untrack(() => expandedSections);
			if (!curExpanded[sid]) {
				expandedSections = { ...curExpanded, [sid]: true };
			}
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
</script>

<div class="dc-shell">
	<header class="dc-topbar" data-search-expanded={searchExpanded || undefined}>
		<div class="dc-top-left">
			<BrandMark />
			<span class="dc-crumb-sep" aria-hidden="true">/</span>
			<span class="dc-crumb">Docs</span>
			{#if data.usingMock}
				<span class="dc-conn is-mock">Demo</span>
			{:else if !data.database.configured}
				<span class="dc-conn is-off">No DB</span>
			{:else if !data.database.connected}
				<span class="dc-conn is-err">Offline</span>
			{:else}
				<span class="dc-conn is-live">Live</span>
			{/if}
		</div>

		<nav class="dc-top-nav" aria-label="Workspace navigation">
			<a class="dc-nav-link t-press" href="/">Overview</a>
			<a class="dc-nav-link t-press" href="/queue">Queue</a>
			<a class="dc-nav-link t-press" href="/completed">Completed</a>
			<a class="dc-nav-link t-press is-current" href="/docs" aria-current="page">Docs</a>
			<GlobalSearch mode="compact" config={data.yswsSearch} onexpandchange={(e) => (searchExpanded = e)} />
			<button
				type="button"
				class="dc-icon-btn t-press"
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
			<a class="dc-me" href="/settings" title="{data.user.name} — Settings">
				{#if data.user.avatarUrl}
					<img src={data.user.avatarUrl} alt={data.user.name} />
				{:else}
					{initials(data.user.name)}
				{/if}
			</a>
		</nav>
	</header>

	<div class="dc-frame">
		<!-- Fixed, borderless, non-collapsible left sidebar (matches /settings) -->
		<aside class="dc-sidebar" aria-label="Documentation sections">
			<div class="dc-search-wrap">
				<svg class="dc-search-ico" width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.1" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="11" cy="11" r="8"/><path d="m21 21-4.3-4.3"/></svg>
				<input
					type="text"
					class="dc-search-input"
					data-page-search
					placeholder="Search docs"
					bind:value={filterQuery}
					aria-label="Search documentation"
				/>
				{#if filterQuery}
					<button
						type="button"
						class="dc-search-clear"
						onclick={() => (filterQuery = '')}
						aria-label="Clear search"
					>×</button>
				{:else}
					<span class="dc-search-kbd"><PageSearchKbd /></span>
				{/if}
			</div>

			<nav class="dc-nav" aria-label="Documentation topics">
				{#if trimmedQuery && filteredSections.length > 0}
					<div class="dc-search-meta">
						{matchedSubCount} {matchedSubCount === 1 ? 'guide' : 'guides'} found
					</div>
				{/if}
				{#if filteredSections.length === 0}
					<div class="dc-nav-empty">No matching topics</div>
				{:else}
					{#each DOC_SECTIONS as sec (sec.id)}
						{@const secMatch = filteredSections.find((s) => s.id === sec.id)}
						{@const secCount = trimmedQuery ? (secMatch?.subsections.length ?? 0) : 0}
						{@const isExpanded = trimmedQuery ? false : !!expandedSections[sec.id]}
						{@const isSecActive = !trimmedQuery && activeSectionId === sec.id}
						<div class="dc-sec-group">
							<button
								type="button"
								class="dc-sec-btn"
								class:is-active={isSecActive}
								class:is-dim={Boolean(trimmedQuery) && secCount === 0}
								aria-expanded={isExpanded}
								onclick={() => {
									if (trimmedQuery) {
										openDoc(sec.id, secMatch?.subsections[0]?.id ?? sec.subsections[0].id);
										filterQuery = '';
									} else {
										toggleSection(sec);
									}
								}}
							>
								<span class="dc-sec-ico" aria-hidden="true">
									{#if sec.icon === 'book'}
										<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"><path d="M2 3h6a4 4 0 0 1 4 4v14a3 3 0 0 0-3-3H2z"/><path d="M22 3h-6a4 4 0 0 0-4 4v14a3 3 0 0 1 3-3h7z"/></svg>
									{:else if sec.icon === 'rocket'}
										<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"><path d="m5 12 7-7 7 7"/><path d="M12 19V5"/></svg>
									{:else if sec.icon === 'layers'}
										<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"><polygon points="12 2 2 7 12 12 22 7 12 2"/><polyline points="2 17 12 22 22 17"/><polyline points="2 12 12 17 22 12"/></svg>
									{:else if sec.icon === 'list'}
										<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"><line x1="8" y1="6" x2="21" y2="6"/><line x1="8" y1="12" x2="21" y2="12"/><line x1="8" y1="18" x2="21" y2="18"/><line x1="3" y1="6" x2="3.01" y2="6"/><line x1="3" y1="12" x2="3.01" y2="12"/><line x1="3" y1="18" x2="3.01" y2="18"/></svg>
									{:else if sec.icon === 'sliders'}
										<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"><line x1="4" y1="21" x2="4" y2="14"/><line x1="4" y1="10" x2="4" y2="3"/><line x1="12" y1="21" x2="12" y2="12"/><line x1="12" y1="8" x2="12" y2="3"/><line x1="20" y1="21" x2="20" y2="16"/><line x1="20" y1="12" x2="20" y2="3"/><line x1="1" y1="14" x2="7" y2="14"/><line x1="9" y1="8" x2="15" y2="8"/><line x1="17" y1="16" x2="23" y2="16"/></svg>
									{:else if sec.icon === 'clock'}
										<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="10"/><polyline points="12 6 12 12 16 14"/></svg>
									{:else}
										<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"><path d="M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10z"/></svg>
									{/if}
								</span>
								<span class="dc-sec-lbl">{sec.label}</span>
								{#if trimmedQuery && secCount > 0}
									<span class="dc-nav-count num">{secCount}</span>
								{:else if !trimmedQuery}
									<svg
										class="dc-sec-chev"
										class:is-open={isExpanded}
										width="13"
										height="13"
										viewBox="0 0 24 24"
										fill="none"
										stroke="currentColor"
										stroke-width="2"
										stroke-linecap="round"
										stroke-linejoin="round"
										aria-hidden="true"
									>
										<path d="m9 18 6-6-6-6" />
									</svg>
								{/if}
							</button>

							{#if isExpanded}
								<div class="dc-sub-list">
									{#each sec.subsections as sub (sub.id)}
										{@const isSubActive = isSecActive && activeSubId === sub.id}
										<a
											href="/docs/{sec.id}/{sub.id}"
											class="dc-sub-btn"
											class:is-active={isSubActive}
											aria-current={isSubActive ? 'page' : undefined}
											onclick={() => mainEl?.scrollTo({ top: 0, behavior: 'auto' })}
										>
											{#each highlightParts(sub.title, filterQuery) as part, pi (`${pi}-${part.hit}`)}
												{#if part.hit}<mark class="dc-hl">{part.text}</mark>{:else}{part.text}{/if}
											{/each}
										</a>
									{/each}
								</div>
							{/if}
						</div>
					{/each}
				{/if}
			</nav>

			<div class="dc-sidebar-foot">
				<a class="dc-foot-link" href="/settings">
					<svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="12" cy="12" r="3"/><path d="M19.4 15a1.65 1.65 0 0 0 .33 1.82l.06.06a2 2 0 0 1 0 2.83 2 2 0 0 1-2.83 0l-.06-.06a1.65 1.65 0 0 0-1.82-.33 1.65 1.65 0 0 0-1 1.51V21a2 2 0 0 1-4 0v-.09A1.65 1.65 0 0 0 9 19.4a1.65 1.65 0 0 0-1.82.33l-.06.06a2 2 0 0 1-2.83 0 2 2 0 0 1 0-2.83l.06-.06a1.65 1.65 0 0 0 .33-1.82 1.65 1.65 0 0 0-1.51-1H3a2 2 0 0 1 0-4h.09A1.65 1.65 0 0 0 4.6 9a1.65 1.65 0 0 0-.33-1.82l-.06-.06a2 2 0 0 1 0-2.83 2 2 0 0 1 2.83 0l.06.06a1.65 1.65 0 0 0 1.82.33H9a1.65 1.65 0 0 0 1-1.51V3a2 2 0 0 1 4 0v.09a1.65 1.65 0 0 0 1 1.51 1.65 1.65 0 0 0 1.82-.33l.06-.06a2 2 0 0 1 2.83 0 2 2 0 0 1 0 2.83l-.06.06a1.65 1.65 0 0 0-.33 1.82V9a1.65 1.65 0 0 0 1.51 1H21a2 2 0 0 1 0 4h-.09a1.65 1.65 0 0 0-1.51 1z"/></svg>
					<span>Settings</span>
					<svg class="dc-foot-chev" width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="m9 18 6-6-6-6"/></svg>
				</a>
			</div>
		</aside>

		<!-- Main content pane (one subsection at a time, OR clean Search results view) -->
		<main class="dc-main" bind:this={mainEl}>
			{#if trimmedQuery}
				<div class="dc-article">
					<header class="dc-art-head dc-search-head">
						<div>
							<span class="dc-search-eyebrow">Docs · Search</span>
							<h1>Search results</h1>
							<p class="dc-art-summary">
								{matchedSubCount} {matchedSubCount === 1 ? 'guide' : 'guides'} for "{filterQuery.trim()}" {#if filteredSections.length > 0}across {filteredSections.length} {filteredSections.length === 1 ? 'section' : 'sections'}{/if}
							</p>
						</div>
						<button type="button" class="dc-clear-search-btn" onclick={() => (filterQuery = '')}>
							Clear search
						</button>
					</header>

					{#if filteredSections.length === 0}
						<section class="dc-search-tray">
							<div class="dc-empty-search">
								<strong>No guides match "{filterQuery.trim()}"</strong>
								<span>Try searching for queue, external-tracker, env, config, or shortcut</span>
								<button type="button" class="dc-clear-search-btn" onclick={() => (filterQuery = '')}>Clear search</button>
							</div>
						</section>
					{:else}
						{#each filteredSections as sec (sec.id)}
							<section class="dc-search-tray">
								<div class="dc-search-tray-head">
									<h2>{sec.label}</h2>
									<span class="dc-nav-count num">{sec.subsections.length}</span>
								</div>
								<div class="dc-search-tray-body">
									{#each sec.subsections as sub (sub.id)}
										<a
											href="/docs/{sec.id}/{sub.id}"
											class="dc-search-res-row"
											onclick={() => {
												filterQuery = '';
												mainEl?.scrollTo({ top: 0, behavior: 'auto' });
											}}
										>
											<div class="dc-search-res-copy">
												<strong>
													{#each highlightParts(sub.title, filterQuery) as part, pi (`${pi}-${part.hit}`)}
														{#if part.hit}<mark class="dc-hl">{part.text}</mark>{:else}{part.text}{/if}
													{/each}
												</strong>
												<span>
													{#each highlightParts(sub.summary, filterQuery) as part, pi (`${pi}-${part.hit}`)}
														{#if part.hit}<mark class="dc-hl">{part.text}</mark>{:else}{part.text}{/if}
													{/each}
												</span>
											</div>
											<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="m9 18 6-6-6-6"/></svg>
										</a>
									{/each}
								</div>
							</section>
						{/each}
					{/if}
				</div>
			{:else}
			{#key `${currentEntry.section.id}:${currentEntry.subsection.id}`}
				<article class="dc-article">
					<header class="dc-art-head">
						<div class="dc-art-crumbs">
							<span>{currentEntry.section.label}</span>
							<span class="dc-art-sep">/</span>
							<span class="dc-art-cur">{currentEntry.subsection.title}</span>
							<span class="dc-art-pos">{currentIndex + 1} / {totalTopics}</span>
						</div>

						<h1>{currentEntry.subsection.title}</h1>
						<p class="dc-art-summary">{currentEntry.subsection.summary}</p>

						{#if currentEntry.subsection.sourcePath || (currentEntry.subsection.badges && currentEntry.subsection.badges.length > 0)}
							<div class="dc-art-meta">
								{#if currentEntry.subsection.sourcePath}
									<span class="dc-source-chip">
										<svg width="11" height="11" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M14.5 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V7.5L14.5 2z"/><polyline points="14 2 14 8 20 8"/></svg>
										{currentEntry.subsection.sourcePath}
									</span>
								{/if}
								{#if currentEntry.subsection.badges}
									{#each currentEntry.subsection.badges as badge (badge)}
										<span class="dc-meta-pill">{badge}</span>
									{/each}
								{/if}
							</div>
						{/if}

						{#if currentEntry.section.subsections.length > 1}
							<div class="dc-sub-pills" role="tablist" aria-label="{currentEntry.section.label} subsections">
								{#each currentEntry.section.subsections as sib (sib.id)}
									{@const active = sib.id === currentEntry.subsection.id}
									<a
										href="/docs/{currentEntry.section.id}/{sib.id}"
										role="tab"
										aria-selected={active}
										class="dc-sub-pill"
										class:is-active={active}
										onclick={() => mainEl?.scrollTo({ top: 0, behavior: 'auto' })}
									>
										{sib.title}
									</a>
								{/each}
							</div>
						{/if}
					</header>

					<div class="dc-blocks">
						{#each currentEntry.subsection.blocks as block, bi (`${bi}-${block.type}`)}
							{#if block.type === 'p'}
								<p class="dc-p">{block.text}</p>
							{:else if block.type === 'h3'}
								<h2 class="dc-h3">{block.text}</h2>
							{:else if block.type === 'list'}
								<div class="dc-tray-card">
									<ul class="dc-list">
										{#each block.items as item (item.label ?? item.text)}
											<li>
												<span class="dc-list-dot" aria-hidden="true"></span>
												<div class="dc-list-body">
													{#if item.label}
														<strong>{item.label}</strong>
														<span class="dc-list-dash"> — </span>
													{/if}
													<span>{item.text}</span>
												</div>
											</li>
										{/each}
									</ul>
								</div>
							{:else if block.type === 'callout'}
								<div class="dc-callout is-{block.tone}">
									<span class="dc-callout-ico" aria-hidden="true">
										{#if block.tone === 'warn'}
											<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="m21.73 18-8-14a2 2 0 0 0-3.48 0l-8 14A2 2 0 0 0 4 21h16a2 2 0 0 0 1.73-3Z"/><line x1="12" y1="9" x2="12" y2="13"/><line x1="12" y1="17" x2="12.01" y2="17"/></svg>
										{:else if block.tone === 'ok'}
											<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.1" stroke-linecap="round" stroke-linejoin="round"><path d="M22 11.08V12a10 10 0 1 1-5.93-9.14"/><polyline points="22 4 12 14.01 9 11.01"/></svg>
										{:else}
											<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="10"/><line x1="12" y1="16" x2="12" y2="12"/><line x1="12" y1="8" x2="12.01" y2="8"/></svg>
										{/if}
									</span>
									<div class="dc-callout-body">
										<strong>{block.title}</strong>
										<p>{block.text}</p>
									</div>
								</div>
							{:else if block.type === 'code'}
								{@const cKey = `${currentEntry.subsection.id}-${bi}`}
								<div class="dc-code-card">
									<div class="dc-code-head">
										<span class="dc-code-label">
											{block.filename || block.lang || 'Snippet'}
										</span>
										<button
											type="button"
											class="dc-copy-btn"
											onclick={() => copyCode(cKey, block.code)}
										>
											{#if copiedKey === cKey}
												Copied
											{:else}
												Copy
											{/if}
										</button>
									</div>
									<pre class="dc-pre"><code>{block.code}</code></pre>
								</div>
							{:else if block.type === 'table'}
								<div class="dc-table-wrap">
									<table class="dc-table">
										<thead>
											<tr>
												{#each block.columns as col (col)}
													<th>{col}</th>
												{/each}
											</tr>
										</thead>
										<tbody>
											{#each block.rows as row, ri (ri)}
												<tr>
													{#each row as cell, ci (ci)}
														<td class:is-key={ci === 0}>{cell}</td>
													{/each}
												</tr>
											{/each}
										</tbody>
									</table>
								</div>
							{:else if block.type === 'cards'}
								<div class="dc-cards-grid">
									{#each block.items as card (card.title)}
										{#if card.section}
											<a
												class="dc-jump-card"
												href="/docs/{card.section}{card.sub ? `/${card.sub}` : ''}"
												onclick={() => mainEl?.scrollTo({ top: 0, behavior: 'auto' })}
											>
												{#if card.meta}
													<span class="dc-jump-meta">{card.meta}</span>
												{/if}
												<strong>{card.title}</strong>
												<p>{card.desc}</p>
												<span class="dc-jump-arrow">Open section →</span>
											</a>
										{:else if card.href}
											<a class="dc-jump-card" href={card.href}>
												{#if card.meta}
													<span class="dc-jump-meta">{card.meta}</span>
												{/if}
												<strong>{card.title}</strong>
												<p>{card.desc}</p>
												<span class="dc-jump-arrow">Open page →</span>
											</a>
										{/if}
									{/each}
								</div>
							{:else if block.type === 'flow'}
								<div class="dc-flow-grid">
									{#each block.steps as st (st.step)}
										<div class="dc-flow-step">
											<span class="dc-flow-num">{st.step}</span>
											<strong>{st.title}</strong>
											<p>{st.desc}</p>
										</div>
									{/each}
								</div>
							{/if}
						{/each}
					</div>

					<footer class="dc-pager">
						{#if prevEntry}
							<a
								href="/docs/{prevEntry.section.id}/{prevEntry.subsection.id}"
								class="dc-pager-btn is-prev"
								onclick={() => mainEl?.scrollTo({ top: 0, behavior: 'auto' })}
							>
								<span class="dc-pager-k">← Previous</span>
								<strong>{prevEntry.subsection.title}</strong>
								<span class="dc-pager-s">{prevEntry.section.label}</span>
							</a>
						{:else}
							<div></div>
						{/if}

						{#if nextEntry}
							<a
								href="/docs/{nextEntry.section.id}/{nextEntry.subsection.id}"
								class="dc-pager-btn is-next"
								onclick={() => mainEl?.scrollTo({ top: 0, behavior: 'auto' })}
							>
								<span class="dc-pager-k">Next →</span>
								<strong>{nextEntry.subsection.title}</strong>
								<span class="dc-pager-s">{nextEntry.section.label}</span>
							</a>
						{/if}
					</footer>
				</article>
			{/key}
			{/if}
		</main>
	</div>
</div>
{@render children()}

<style>
	.dc-shell {
		height: 100vh;
		display: flex;
		flex-direction: column;
		background: var(--color-tray);
		color: var(--color-fg);
		overflow: hidden;
		font-family: var(--font-sans);
	}
	.dc-topbar {
		height: 48px;
		padding: 0 16px;
		display: flex;
		align-items: center;
		justify-content: space-between;
		gap: 12px;
		flex-shrink: 0;
	}
	.dc-top-left,
	.dc-top-nav {
		display: flex;
		align-items: center;
		gap: 6px;
	}
	.dc-brand {
		display: inline-flex;
		align-items: center;
		gap: 7px;
		text-decoration: none;
		color: var(--color-fg);
	}
	.dc-brand-mark {
		width: 22px;
		height: 22px;
		border-radius: 6px;
		background: var(--color-cta);
		color: var(--color-on-cta);
		display: inline-flex;
		align-items: center;
		justify-content: center;
	}
	.dc-brand-text {
		font-family: var(--font-display);
		font-size: 13.5px;
		font-weight: 800;
		letter-spacing: -0.02em;
	}
	.dc-crumb-sep {
		color: var(--color-fg-faint);
		font-size: 13px;
		margin: 0 1px;
	}
	.dc-crumb {
		font-size: 13px;
		font-weight: 600;
		color: var(--color-fg-muted);
	}
	.dc-conn {
		font-size: 10.5px;
		font-weight: 700;
		padding: 2px 7px;
		border-radius: 999px;
		margin-left: 4px;
	}
	.dc-conn.is-mock {
		background: rgba(99, 102, 241, 0.14);
		color: #4f46e5;
	}
	:global([data-theme='dark']) .dc-conn.is-mock {
		color: #a5b4fc;
	}
	.dc-conn.is-live {
		background: var(--color-ok-soft);
		color: var(--color-ok-text);
	}
	.dc-conn.is-off {
		background: var(--color-surface-2);
		color: var(--color-fg-muted);
	}
	.dc-conn.is-err {
		background: var(--color-danger-soft);
		color: var(--color-danger-text);
	}
	.dc-nav-link {
		font-size: 12.5px;
		font-weight: 600;
		color: var(--color-fg-muted);
		text-decoration: none;
		padding: 5px 9px;
		border-radius: 8px;
		transition: color 140ms ease, background-color 140ms ease;
	}
	.dc-nav-link:hover,
	.dc-nav-link.is-current {
		color: var(--color-fg);
		background: var(--color-surface);
	}
	.dc-icon-btn {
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
	.dc-me {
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
	.dc-me img {
		width: 100%;
		height: 100%;
		object-fit: cover;
	}

	/* Frame layout matching /settings */
	.dc-frame {
		flex: 1;
		min-height: 0;
		display: grid;
		grid-template-columns: 268px minmax(0, 1fr);
		gap: 10px;
		padding: 0 12px 12px 12px;
	}

	/* Flush borderless non-collapsible left sidebar */
	.dc-sidebar {
		min-height: 0;
		display: flex;
		flex-direction: column;
		gap: 10px;
		padding: 4px 4px 2px 2px;
		overflow-y: auto;
	}
	.dc-search-wrap {
		position: relative;
		display: flex;
		align-items: center;
	}
	.dc-search-ico {
		position: absolute;
		left: 11px;
		color: var(--color-fg-faint);
		pointer-events: none;
	}
	.dc-search-kbd {
		position: absolute;
		right: 7px;
		display: inline-flex;
		pointer-events: none;
	}
	.dc-search-wrap:focus-within .dc-search-kbd {
		display: none;
	}
	.dc-search-input {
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
		transition: border-color 140ms ease;
	}
	.dc-search-clear {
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
	.dc-search-clear:hover {
		color: var(--color-fg);
	}
	.dc-search-meta {
		font-size: 11px;
		font-weight: 600;
		color: var(--color-fg-faint);
		padding: 0 10px 4px;
	}
	.dc-hl {
		background: rgba(99, 102, 241, 0.2);
		color: #312e81;
		border-radius: 3px;
		padding: 0 2px;
	}
	:global([data-theme='dark']) .dc-hl {
		background: rgba(129, 140, 248, 0.32);
		color: #e0e7ff;
	}
	.dc-search-input:focus {
		border-color: var(--color-border-strong);
	}

	.dc-nav {
		flex: 1;
		min-height: 0;
		display: flex;
		flex-direction: column;
		gap: 2px;
		overflow-y: auto;
		padding-right: 2px;
	}
	.dc-nav-empty {
		padding: 16px 10px;
		font-size: 12px;
		color: var(--color-fg-muted);
		text-align: center;
	}
	.dc-sec-group {
		display: flex;
		flex-direction: column;
	}
	.dc-sec-btn {
		position: relative;
		width: 100%;
		display: flex;
		align-items: center;
		gap: 9px;
		padding: 8px 10px;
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
	.dc-sec-btn:hover {
		background: var(--color-surface-hover);
		color: var(--color-fg);
	}
	.dc-sec-btn.is-active {
		background: var(--color-surface);
		border-color: var(--color-border);
		color: var(--color-fg);
	}
	.dc-sec-btn.is-active::before {
		content: '';
		position: absolute;
		left: 0;
		top: 7px;
		bottom: 7px;
		width: 3px;
		border-radius: 999px;
		background: var(--color-cta);
	}
	.dc-sec-ico {
		display: inline-flex;
		align-items: center;
		justify-content: center;
		width: 18px;
		color: var(--color-fg-muted);
		flex-shrink: 0;
	}
	.dc-sec-btn.is-active .dc-sec-ico {
		color: var(--color-fg);
	}
	.dc-sec-lbl {
		flex: 1;
		min-width: 0;
		white-space: nowrap;
		overflow: hidden;
		text-overflow: ellipsis;
	}
	.dc-sec-chev {
		color: var(--color-fg-faint);
		transition: transform 160ms ease;
		flex-shrink: 0;
	}
	.dc-sec-chev.is-open {
		transform: rotate(90deg);
	}

	.dc-sub-list {
		display: flex;
		flex-direction: column;
		gap: 1px;
		margin: 3px 0 6px 19px;
		padding-left: 11px;
		border-left: 1px solid var(--color-border-strong);
	}
	.dc-sub-btn {
		text-decoration: none;
		box-sizing: border-box;
		border: 0;
		background: transparent;
		padding: 6px 9px;
		border-radius: 7px;
		text-align: left;
		font-family: var(--font-sans);
		font-size: 12px;
		font-weight: 500;
		color: var(--color-fg-muted);
		cursor: pointer;
		transition: background-color 120ms ease, color 120ms ease;
	}
	.dc-sub-btn:hover {
		background: var(--color-surface-hover);
		color: var(--color-fg);
	}
	.dc-sub-btn.is-active {
		background: var(--color-surface);
		color: var(--color-fg);
		font-weight: 700;
		box-shadow: inset 0 0 0 1px var(--color-border);
	}

	.dc-sidebar-foot {
		padding-top: 8px;
		border-top: 1px solid var(--color-border);
		flex-shrink: 0;
	}
	.dc-foot-link {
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
	.dc-foot-link:hover {
		border-color: var(--color-border-strong);
	}
	.dc-foot-chev {
		margin-left: auto;
		color: var(--color-fg-faint);
	}

	/* Main rounded frame pane */
	.dc-main {
		min-height: 0;
		overflow-y: auto;
		border-radius: var(--r-tray);
		border: 1px solid var(--color-frame-border);
		background: var(--color-bg);
		padding: 28px 34px 48px;
	}
	.dc-article {
		max-width: 820px;
		margin: 0 auto;
		display: flex;
		flex-direction: column;
		gap: 20px;
		animation: dc-in 210ms cubic-bezier(0.22, 1, 0.36, 1);
	}
	@keyframes dc-in {
		from {
			opacity: 0;
			transform: translateY(6px);
		}
		to {
			opacity: 1;
			transform: translateY(0);
		}
	}
	@media (prefers-reduced-motion: reduce) {
		.dc-article {
			animation: none;
		}
	}

	.dc-art-head {
		display: flex;
		flex-direction: column;
		gap: 8px;
		padding-bottom: 18px;
		border-bottom: 1px solid var(--color-border);
	}
	.dc-art-crumbs {
		display: flex;
		align-items: center;
		gap: 6px;
		font-size: 12px;
		font-weight: 600;
		color: var(--color-fg-muted);
	}
	.dc-art-sep {
		color: var(--color-fg-faint);
	}
	.dc-art-cur {
		color: var(--color-fg-2);
	}
	.dc-art-pos {
		margin-left: auto;
		font-family: var(--font-mono);
		font-size: 11px;
		color: var(--color-fg-faint);
	}
	.dc-art-head h1 {
		margin: 0;
		font-family: var(--font-display);
		font-size: 26px;
		font-weight: 800;
		letter-spacing: -0.025em;
		line-height: 1.15;
		color: var(--color-fg);
	}
	.dc-search-head {
		flex-direction: row;
		align-items: flex-end;
		justify-content: space-between;
		gap: 12px;
		border-bottom: 0;
		padding-bottom: 4px;
	}
	.dc-search-eyebrow {
		display: block;
		font-size: 11.5px;
		font-weight: 600;
		color: var(--color-fg-faint);
		margin-bottom: 2px;
	}
	.dc-clear-search-btn {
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
	}
	.dc-clear-search-btn:hover {
		background: var(--color-surface-hover);
	}
	.dc-sec-btn.is-dim {
		opacity: 0.46;
	}
	.dc-sec-btn.is-dim:hover {
		opacity: 0.85;
	}
	.dc-nav-count {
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
	.dc-search-tray {
		background: var(--color-surface-2);
		border: 1px solid var(--color-border-strong);
		border-radius: 16px;
		padding: 6px;
	}
	.dc-search-tray-head {
		display: flex;
		align-items: center;
		justify-content: space-between;
		padding: 5px 11px 8px;
	}
	.dc-search-tray-head h2 {
		margin: 0;
		font-family: var(--font-display);
		font-size: 13px;
		font-weight: 700;
		color: var(--color-fg);
	}
	.dc-search-tray-body {
		background: var(--color-surface);
		border: 1px solid var(--color-border);
		border-radius: 12px;
		overflow: hidden;
	}
	.dc-search-res-row {
		text-decoration: none;
		box-sizing: border-box;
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
	.dc-search-res-row:last-child {
		border-bottom: 0;
	}
	.dc-search-res-row:hover {
		background: var(--color-surface-2);
	}
	.dc-search-res-copy {
		display: flex;
		flex-direction: column;
		gap: 2px;
		min-width: 0;
	}
	.dc-search-res-copy strong {
		font-size: 13px;
		font-weight: 700;
	}
	.dc-search-res-copy span {
		font-size: 12px;
		color: var(--color-fg-muted);
	}
	.dc-empty-search {
		padding: 28px 18px;
		display: flex;
		flex-direction: column;
		align-items: center;
		gap: 6px;
		text-align: center;
		font-size: 12.5px;
		color: var(--color-fg-muted);
	}
	.dc-empty-search strong {
		color: var(--color-fg);
		font-size: 13.5px;
	}
	.dc-art-summary {
		margin: 0;
		font-size: 14.5px;
		line-height: 1.5;
		color: var(--color-fg-muted);
	}
	.dc-art-meta {
		display: flex;
		flex-wrap: wrap;
		align-items: center;
		gap: 6px;
		margin-top: 2px;
	}
	.dc-source-chip {
		display: inline-flex;
		align-items: center;
		gap: 5px;
		padding: 3px 9px;
		border-radius: 999px;
		background: var(--color-surface);
		border: 1px solid var(--color-border);
		font-family: var(--font-mono);
		font-size: 11px;
		color: var(--color-fg-2);
	}
	.dc-meta-pill {
		padding: 3px 8px;
		border-radius: 999px;
		background: var(--color-surface-2);
		border: 1px solid var(--color-border);
		font-size: 11px;
		font-weight: 600;
		color: var(--color-fg-muted);
	}
	.dc-sub-pills {
		display: flex;
		flex-wrap: wrap;
		gap: 6px;
		margin-top: 6px;
	}
	.dc-sub-pill {
		text-decoration: none;
		box-sizing: border-box;
		border: 1px solid var(--color-border);
		background: var(--color-surface);
		color: var(--color-fg-muted);
		padding: 5px 12px;
		border-radius: 999px;
		font-family: var(--font-sans);
		font-size: 11.5px;
		font-weight: 600;
		cursor: pointer;
		transition: border-color 140ms ease, color 140ms ease, background-color 140ms ease;
	}
	.dc-sub-pill:hover {
		border-color: var(--color-border-strong);
		color: var(--color-fg);
	}
	.dc-sub-pill.is-active {
		background: var(--color-cta);
		border-color: var(--color-cta);
		color: var(--color-on-cta);
	}

	/* Content blocks */
	.dc-blocks {
		display: flex;
		flex-direction: column;
		gap: 16px;
	}
	.dc-p {
		margin: 0;
		font-size: 13.5px;
		line-height: 1.65;
		color: var(--color-fg-2);
	}
	.dc-h3 {
		margin: 6px 0 -4px;
		font-family: var(--font-display);
		font-size: 16px;
		font-weight: 800;
		letter-spacing: -0.015em;
		color: var(--color-fg);
	}
	.dc-tray-card {
		border-radius: 13px;
		border: 1px solid var(--color-border);
		background: var(--color-surface);
		padding: 6px 14px;
	}
	.dc-list {
		list-style: none;
		margin: 0;
		padding: 0;
		display: flex;
		flex-direction: column;
	}
	.dc-list li {
		display: flex;
		align-items: flex-start;
		gap: 10px;
		padding: 10px 0;
		font-size: 13px;
		line-height: 1.55;
		color: var(--color-fg-2);
		border-bottom: 1px solid var(--color-border);
	}
	.dc-list li:last-child {
		border-bottom: 0;
	}
	.dc-list-dot {
		width: 5px;
		height: 5px;
		border-radius: 50%;
		background: var(--color-fg-faint);
		margin-top: 8px;
		flex-shrink: 0;
	}
	.dc-list-body strong {
		color: var(--color-fg);
		font-weight: 700;
	}
	.dc-list-dash {
		color: var(--color-fg-faint);
	}

	.dc-callout {
		display: flex;
		align-items: flex-start;
		gap: 10px;
		padding: 12px 14px;
		border-radius: 12px;
		border: 1px solid var(--color-border);
		background: var(--color-surface);
	}
	.dc-callout.is-info {
		background: var(--color-info-soft);
		border-color: transparent;
		color: var(--color-info-text);
	}
	.dc-callout.is-warn {
		background: var(--color-warn-soft);
		border-color: transparent;
		color: var(--color-warn-text);
	}
	.dc-callout.is-ok {
		background: var(--color-ok-soft);
		border-color: transparent;
		color: var(--color-ok-text);
	}
	.dc-callout.is-danger {
		background: var(--color-danger-soft);
		border-color: transparent;
		color: var(--color-danger-text);
	}
	.dc-callout-ico {
		margin-top: 2px;
		flex-shrink: 0;
	}
	.dc-callout-body strong {
		display: block;
		font-size: 12.5px;
		font-weight: 700;
		margin-bottom: 2px;
	}
	.dc-callout-body p {
		margin: 0;
		font-size: 12.5px;
		line-height: 1.5;
		opacity: 0.92;
	}

	.dc-code-card {
		border-radius: 13px;
		border: 1px solid var(--color-border);
		background: var(--color-code-bg);
		overflow: hidden;
	}
	.dc-code-head {
		display: flex;
		align-items: center;
		justify-content: space-between;
		padding: 8px 12px;
		border-bottom: 1px solid var(--color-border);
		background: var(--color-surface-2);
	}
	.dc-code-label {
		font-family: var(--font-mono);
		font-size: 11px;
		font-weight: 600;
		color: var(--color-fg-muted);
	}
	.dc-copy-btn {
		border: 1px solid var(--color-border-strong);
		background: var(--color-surface);
		color: var(--color-fg-2);
		border-radius: 999px;
		padding: 3px 10px;
		font-family: var(--font-sans);
		font-size: 11px;
		font-weight: 600;
		cursor: pointer;
	}
	.dc-copy-btn:hover {
		color: var(--color-fg);
	}
	.dc-pre {
		margin: 0;
		padding: 14px;
		overflow-x: auto;
		font-family: var(--font-mono);
		font-size: 12px;
		line-height: 1.6;
		color: var(--color-fg);
	}

	.dc-table-wrap {
		border-radius: 13px;
		border: 1px solid var(--color-border);
		background: var(--color-surface);
		overflow-x: auto;
	}
	.dc-table {
		width: 100%;
		border-collapse: collapse;
		font-size: 12.5px;
		text-align: left;
	}
	.dc-table th {
		padding: 10px 13px;
		font-size: 11.5px;
		font-weight: 700;
		color: var(--color-fg-muted);
		background: var(--color-surface-2);
		border-bottom: 1px solid var(--color-border);
		white-space: nowrap;
	}
	.dc-table td {
		padding: 10px 13px;
		line-height: 1.48;
		color: var(--color-fg-2);
		border-bottom: 1px solid var(--color-border);
		vertical-align: top;
	}
	.dc-table tbody tr:last-child td {
		border-bottom: 0;
	}
	.dc-table td.is-key {
		font-family: var(--font-mono);
		font-size: 11.5px;
		font-weight: 600;
		color: var(--color-fg);
		white-space: nowrap;
	}

	.dc-cards-grid {
		display: grid;
		grid-template-columns: repeat(2, minmax(0, 1fr));
		gap: 10px;
	}
	.dc-jump-card {
		display: flex;
		flex-direction: column;
		gap: 5px;
		padding: 15px 16px;
		border-radius: 13px;
		border: 1px solid var(--color-border);
		background: var(--color-surface);
		color: var(--color-fg);
		text-align: left;
		text-decoration: none;
		cursor: pointer;
		transition: border-color 140ms ease, transform 140ms ease;
	}
	.dc-jump-card:hover {
		border-color: var(--color-border-strong);
		transform: translateY(-1px);
	}
	.dc-jump-meta {
		font-size: 11px;
		font-weight: 700;
		color: var(--color-fg-muted);
	}
	.dc-jump-card strong {
		font-family: var(--font-display);
		font-size: 14.5px;
		font-weight: 800;
	}
	.dc-jump-card p {
		margin: 0;
		font-size: 12.5px;
		line-height: 1.45;
		color: var(--color-fg-muted);
		flex: 1;
	}
	.dc-jump-arrow {
		font-size: 11.5px;
		font-weight: 700;
		color: var(--color-fg);
		margin-top: 4px;
	}

	.dc-flow-grid {
		display: grid;
		grid-template-columns: repeat(2, minmax(0, 1fr));
		gap: 10px;
	}
	.dc-flow-step {
		padding: 13px 15px;
		border-radius: 13px;
		border: 1px solid var(--color-border);
		background: var(--color-surface);
		display: flex;
		flex-direction: column;
		gap: 4px;
	}
	.dc-flow-num {
		font-family: var(--font-mono);
		font-size: 11px;
		font-weight: 700;
		color: var(--color-fg-faint);
	}
	.dc-flow-step strong {
		font-size: 13px;
		font-weight: 700;
		color: var(--color-fg);
	}
	.dc-flow-step p {
		margin: 0;
		font-size: 12px;
		line-height: 1.48;
		color: var(--color-fg-muted);
	}

	/* Section-by-section footer pagination */
	.dc-pager {
		display: grid;
		grid-template-columns: repeat(2, minmax(0, 1fr));
		gap: 12px;
		margin-top: 10px;
		padding-top: 18px;
		border-top: 1px solid var(--color-border);
	}
	.dc-pager-btn {
		text-decoration: none;
		box-sizing: border-box;
		display: flex;
		flex-direction: column;
		gap: 2px;
		padding: 13px 16px;
		border-radius: 13px;
		border: 1px solid var(--color-border);
		background: var(--color-surface);
		color: var(--color-fg);
		cursor: pointer;
		transition: border-color 140ms ease;
	}
	.dc-pager-btn:hover {
		border-color: var(--color-border-strong);
	}
	.dc-pager-btn.is-prev {
		text-align: left;
		align-items: flex-start;
	}
	.dc-pager-btn.is-next {
		text-align: right;
		align-items: flex-end;
	}
	.dc-pager-k {
		font-size: 11px;
		font-weight: 700;
		color: var(--color-fg-muted);
	}
	.dc-pager-btn strong {
		font-size: 13.5px;
		font-weight: 700;
	}
	.dc-pager-s {
		font-size: 11px;
		color: var(--color-fg-faint);
	}

	@media (max-width: 900px) {
		.dc-frame {
			grid-template-columns: 1fr;
			overflow-y: auto;
		}
		.dc-sidebar {
			overflow: visible;
		}
		.dc-main {
			overflow: visible;
			padding: 20px;
		}
		.dc-cards-grid,
		.dc-flow-grid,
		.dc-pager {
			grid-template-columns: 1fr;
		}
	}
</style>
