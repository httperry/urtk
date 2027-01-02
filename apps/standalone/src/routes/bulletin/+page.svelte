<script lang="ts">
	import { onMount, tick } from 'svelte';
	import { browser } from '$app/environment';
	import { invalidateAll } from '$app/navigation';
	import { MarkdownViewer } from '@urtk/viewers';
	import PillSwitcher from '@urtk/workspace/PillSwitcher';
	import BrandMark from '$lib/components/BrandMark.svelte';
	import BulletinIcon from '$lib/components/BulletinIcon.svelte';
	import GlobalSearch from '$lib/components/GlobalSearch.svelte';
	import PageSearchKbd from '$lib/components/PageSearchKbd.svelte';
	import RichBulletinEditor from '$lib/components/RichBulletinEditor.svelte';
	import type {
		BulletinAudience,
		BulletinPostView,
		BulletinScope,
		BulletinTag
	} from '$lib/server/bulletin-store';
	import {
		DEFAULT_YSWS_CONFIG,
		resolveYswsConfig,
		type YswsBulletinConfig,
		type YswsBulletinOptionConfig,
		type YswsConfigOverride
	} from '$lib/ysws-config';

	let { data } = $props();

	let yswsConfig = $derived(
		resolveYswsConfig((data as { yswsConfig?: YswsConfigOverride }).yswsConfig)
	);
	let bulletinCfg = $derived<YswsBulletinConfig>(
		(data as { bulletinConfig?: YswsBulletinConfig }).bulletinConfig ??
			yswsConfig.bulletin ??
			DEFAULT_YSWS_CONFIG.bulletin!
	);
	let visibleCategories = $derived(bulletinCfg.categories.filter((c) => c.visible !== false));
	let visibleTracks = $derived(bulletinCfg.tracks.filter((t) => t.visible !== false));
	let enableTracks = $derived(bulletinCfg.enableTracks && visibleTracks.length > 0);
	let defaultCategoryId = $derived(
		visibleCategories.find((c) => c.id === bulletinCfg.defaultCategoryId)?.id ??
			visibleCategories[0]?.id ??
			'general'
	);
	let isElevated = $derived(Boolean(data.isElevated));
	let uploadsConfigured = $derived(Boolean(data.uploadsConfigured));
	let emojisEnabled = $derived(Boolean(data.emojisEnabled));
	let customEmojis = $derived<Record<string, string>>(data.customEmojis ?? {});

	let localPosts = $state<BulletinPostView[] | null>(null);
	let posts = $derived<BulletinPostView[]>(localPosts ?? data.posts ?? []);

	$effect(() => {
		void data.posts;
		localPosts = null;
	});

	let theme = $state<'light' | 'dark'>('light');
	let isClientMounted = $state(false);
	let searchExpanded = $state(false);
	let searchQuery = $state('');
	let filterTab = $state<'all' | 'unread' | BulletinTag>('all');
	let scopeFilter = $state<'all' | BulletinScope>('all');
	let scopeMenuOpen = $state(false);
	let expandedReaders = $state<Record<string, boolean>>({});
	let toast = $state<string | null>(null);
	let busyIds = $state<Record<string, boolean>>({});

	let lightboxSrc = $state<string | null>(null);
	let lightboxAlt = $state('');

	// Composer / editor modal state
	let composerOpen = $state(false);
	let editingId = $state<string | null>(null);
	let draftTitle = $state('');
	let draftBody = $state('');
	let draftTag = $state<BulletinTag>('general');
	let draftScope = $state<BulletinScope>('all');
	let draftAudience = $state<BulletinAudience>('all');
	let draftPinned = $state(false);
	let draftResetReceipts = $state(false);
	let saving = $state(false);
	let uploadingImage = $state(false);
	let uploadError = $state<string | null>(null);
	let composerError = $state<string | null>(null);
	let emojiFlyoutOpen = $state(false);
	let richEditor = $state<RichBulletinEditor | null>(null);
	let fileInput = $state<HTMLInputElement | null>(null);

	let deleteTarget = $state<BulletinPostView | null>(null);
	let deleting = $state(false);

	$effect(() => {
		if (!browser) return;
		if (composerOpen || Boolean(deleteTarget) || Boolean(lightboxSrc)) {
			document.documentElement.setAttribute('data-modal-open', 'true');
		} else {
			document.documentElement.removeAttribute('data-modal-open');
		}
		return () => {
			document.documentElement.removeAttribute('data-modal-open');
		};
	});

	function getCategoryMeta(id: string): YswsBulletinOptionConfig {
		return (
			bulletinCfg.categories.find((c) => c.id === id) ?? {
				id,
				label: id.replace(/_/g, ' ').replace(/\b\w/g, (ch) => ch.toUpperCase()),
				color: 'slate',
				icon: 'megaphone'
			}
		);
	}

	function getTrackMeta(id: string): YswsBulletinOptionConfig {
		return (
			bulletinCfg.tracks.find((t) => t.id === id) ?? {
				id,
				label: id === 'all' ? 'All tracks' : id.replace(/_/g, ' ').replace(/\b\w/g, (ch) => ch.toUpperCase()),
				icon: 'tag'
			}
		);
	}

	const AUDIENCE_LABEL: Record<BulletinAudience, string> = {
		all: 'Everyone',
		first_pass: '1st pass',
		elevated: '2nd pass+'
	};

	let unreadCount = $derived(posts.reduce((acc, p) => acc + (!p.expired && !p.isRead ? 1 : 0), 0));

	let filterTabs = $derived([
		{ id: 'all', label: 'All' },
		{ id: 'unread', label: unreadCount > 0 ? `Unread (${unreadCount})` : 'Unread' },
		...visibleCategories.map((c) => ({ id: c.id, label: c.label }))
	]);

	let scopeOptions = $derived([
		{ value: 'all', label: 'All tracks' },
		...visibleTracks.map((t) => ({ value: t.id, label: t.label }))
	]);

	let filteredPosts = $derived.by(() => {
		const q = searchQuery.trim().toLowerCase();
		return posts.filter((p) => {
			if (filterTab === 'unread' && (p.isRead || p.expired)) return false;
			if (filterTab !== 'all' && filterTab !== 'unread' && p.tag !== filterTab) return false;
			if (enableTracks && scopeFilter !== 'all' && p.scope !== 'all' && p.scope !== scopeFilter) return false;
			if (q) {
				const hay = `${p.title} ${p.body} ${p.author.name} ${getCategoryMeta(p.tag).label}`.toLowerCase();
				if (!hay.includes(q)) return false;
			}
			return true;
		});
	});

	let hasActiveFilters = $derived(
		filterTab !== 'all' || scopeFilter !== 'all' || Boolean(searchQuery.trim())
	);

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
					// ignore
				}
			}
		}
	}

	function initials(name: string): string {
		const parts = name.trim().split(/\s+/).filter(Boolean);
		if (parts.length === 0) return '?';
		if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
		return `${parts[0][0]}${parts[parts.length - 1][0]}`.toUpperCase();
	}

	function formatLocalDateTime(iso: string): string {
		const d = new Date(iso);
		if (!Number.isFinite(d.getTime())) return '';
		if (!isClientMounted) return formatUtcDateTime(iso);
		return d.toLocaleString(undefined, {
			month: 'short',
			day: 'numeric',
			year: 'numeric',
			hour: 'numeric',
			minute: '2-digit'
		});
	}

	function formatUtcDateTime(iso: string): string {
		const d = new Date(iso);
		if (!Number.isFinite(d.getTime())) return '';
		const formatted = d.toLocaleString('en-US', {
			timeZone: 'UTC',
			month: 'short',
			day: 'numeric',
			year: 'numeric',
			hour: '2-digit',
			minute: '2-digit',
			hour12: false
		});
		return `${formatted} UTC`;
	}

	async function resolveCustomEmojis(names: string[]): Promise<Record<string, string>> {
		if (!emojisEnabled || names.length === 0) return {};
		try {
			const res = await fetch(
				`/api/emojis?names=${encodeURIComponent(names.slice(0, 100).join(','))}`
			);
			if (!res.ok) return {};
			const payload = (await res.json()) as { emojis?: Record<string, string> };
			return payload.emojis ?? {};
		} catch {
			return {};
		}
	}

	async function markPostRead(postId: string) {
		const target = posts.find((p) => p.id === postId);
		if (!target || target.isRead || target.expired || busyIds[postId]) return;
		busyIds = { ...busyIds, [postId]: true };
		try {
			const res = await fetch(`/api/bulletin/${encodeURIComponent(postId)}`, {
				method: 'POST',
				headers: { 'Content-Type': 'application/json' },
				body: JSON.stringify({ action: 'read' })
			});
			const payload = await res.json().catch(() => ({}));
			if (res.ok && payload.post) {
				localPosts = posts.map((p) => (p.id === postId ? payload.post : p));
				void invalidateAll();
			}
		} catch {
			// retry next time it enters viewport
		} finally {
			const next = { ...busyIds };
			delete next[postId];
			busyIds = next;
		}
	}

	// Auto-mark unread posts as read once ≥50% visible in the viewport for 5 consecutive seconds.
	let listEl = $state<HTMLDivElement | null>(null);
	$effect(() => {
		if (!browser || !listEl) return;
		const unreadIds = new Set(posts.filter((p) => !p.isRead && !p.expired).map((p) => p.id));
		if (unreadIds.size === 0) return;

		const timers = new Map<string, ReturnType<typeof setTimeout>>();
		const visibleSet = new Set<string>();

		const clearTimer = (id: string) => {
			const t = timers.get(id);
			if (t) {
				clearTimeout(t);
				timers.delete(id);
			}
		};

		const scheduleTimer = (id: string) => {
			if (!unreadIds.has(id) || timers.has(id)) return;
			if (document.visibilityState !== 'visible') return;
			timers.set(
				id,
				setTimeout(() => {
					timers.delete(id);
					if (visibleSet.has(id) && document.visibilityState === 'visible') {
						void markPostRead(id);
					}
				}, 5_000)
			);
		};

		const observer = new IntersectionObserver(
			(entries) => {
				for (const entry of entries) {
					const id = (entry.target as HTMLElement).dataset.postId;
					if (!id || !unreadIds.has(id)) continue;
					if (entry.isIntersecting && entry.intersectionRatio >= 0.5) {
						visibleSet.add(id);
						scheduleTimer(id);
					} else {
						visibleSet.delete(id);
						clearTimer(id);
					}
				}
			},
			{ threshold: [0, 0.5, 1] }
		);

		const cards = listEl.querySelectorAll<HTMLElement>('[data-post-id]');
		for (const card of cards) {
			const id = card.dataset.postId;
			if (id && unreadIds.has(id)) observer.observe(card);
		}

		const onVisibility = () => {
			if (document.visibilityState === 'hidden') {
				for (const id of [...timers.keys()]) clearTimer(id);
			} else {
				for (const id of visibleSet) scheduleTimer(id);
			}
		};
		document.addEventListener('visibilitychange', onVisibility);

		return () => {
			observer.disconnect();
			document.removeEventListener('visibilitychange', onVisibility);
			for (const id of [...timers.keys()]) clearTimer(id);
		};
	});

	async function togglePin(post: BulletinPostView) {
		if (!isElevated || busyIds[post.id]) return;
		busyIds = { ...busyIds, [post.id]: true };
		try {
			const res = await fetch(`/api/bulletin/${encodeURIComponent(post.id)}`, {
				method: 'PATCH',
				headers: { 'Content-Type': 'application/json' },
				body: JSON.stringify({ pinned: !post.pinned })
			});
			const payload = await res.json().catch(() => ({}));
			if (!res.ok) {
				notify(payload.error || 'Could not update pin state.');
				return;
			}
			notify(post.pinned ? 'Unpinned.' : 'Pinned to top.');
			void invalidateAll();
		} catch {
			notify('Network error updating pin state.');
		} finally {
			const next = { ...busyIds };
			delete next[post.id];
			busyIds = next;
		}
	}

	function toggleReaders(postId: string) {
		expandedReaders = { ...expandedReaders, [postId]: !expandedReaders[postId] };
	}

	function openNewComposer() {
		editingId = null;
		draftTitle = '';
		draftBody = '';
		draftTag = defaultCategoryId;
		draftScope = 'all';
		draftAudience = 'all';
		draftPinned = false;
		draftResetReceipts = false;
		composerError = null;
		uploadError = null;
		composerOpen = true;
		tick().then(() => {
			document.querySelector<HTMLInputElement>('#bul-title-input')?.focus();
		});
	}

	function openEditComposer(post: BulletinPostView) {
		editingId = post.id;
		draftTitle = post.title;
		draftBody = post.body;
		draftTag = post.tag;
		draftScope = post.scope;
		draftAudience = post.audience;
		draftPinned = post.pinned;
		draftResetReceipts = false;
		composerError = null;
		uploadError = null;
		composerOpen = true;
	}

	function closeComposer() {
		if (saving || uploadingImage) return;
		composerOpen = false;
		emojiFlyoutOpen = false;
	}

	async function uploadImageFile(file: File) {
		uploadError = null;
		if (!file.type.startsWith('image/')) {
			uploadError = 'Only PNG, JPEG, WebP, or GIF images are supported.';
			return;
		}
		if (file.size > 5 * 1024 * 1024) {
			uploadError = 'Image exceeds the 5 MB upload limit.';
			return;
		}

		uploadingImage = true;
		try {
			const form = new FormData();
			form.append('file', file);
			form.append('prefix', 'bulletin');
			const res = await fetch('/api/uploads/image', {
				method: 'POST',
				body: form
			});
			const payload = await res.json().catch(() => ({}));
			if (!res.ok) {
				uploadError =
					payload.error ||
					(res.status === 503
						? 'Image uploads are not configured. Set URTK_UPLOAD_API_URL in Environment keys (or implement connector.uploadImage).'
						: 'Image upload failed.');
				return;
			}
			const url = typeof payload.url === 'string' ? payload.url : '';
			if (!url) {
				uploadError = 'Server did not return an image URL.';
				return;
			}
			const alt = file.name.replace(/\.[^.]+$/, '').replace(/[[\]()]/g, '').trim() || 'image';
			richEditor?.insertImage(url, alt);
			notify('Image uploaded.');
		} catch {
			uploadError = 'Network error uploading image.';
		} finally {
			uploadingImage = false;
			if (fileInput) fileInput.value = '';
		}
	}

	function onFilePicked(e: Event) {
		const input = e.currentTarget as HTMLInputElement;
		const file = input.files?.[0];
		if (file) void uploadImageFile(file);
	}

	async function savePost(e: SubmitEvent) {
		e.preventDefault();
		composerError = null;
		const title = draftTitle.trim();
		const body = draftBody.trim();
		if (!title || !body) {
			composerError = 'Please enter both a title and message body.';
			return;
		}
		saving = true;
		try {
			const payloadBody: Record<string, unknown> = {
				title,
				body,
				tag: draftTag,
				scope: draftScope,
				audience: draftAudience,
				pinned: draftPinned
			};
			if (editingId && draftResetReceipts) {
				payloadBody.resetReceipts = true;
			}
			const url = editingId ? `/api/bulletin/${encodeURIComponent(editingId)}` : '/api/bulletin';
			const method = editingId ? 'PATCH' : 'POST';
			const res = await fetch(url, {
				method,
				headers: { 'Content-Type': 'application/json' },
				body: JSON.stringify(payloadBody)
			});
			const payload = await res.json().catch(() => ({}));
			if (!res.ok) {
				composerError = payload.error || 'Could not save bulletin.';
				return;
			}
			composerOpen = false;
			notify(editingId ? 'Bulletin updated.' : 'Bulletin published.');
			await invalidateAll();
		} catch {
			composerError = 'Network error saving bulletin.';
		} finally {
			saving = false;
		}
	}

	async function confirmDelete() {
		if (!deleteTarget || deleting) return;
		deleting = true;
		try {
			const res = await fetch(`/api/bulletin/${encodeURIComponent(deleteTarget.id)}`, {
				method: 'DELETE'
			});
			if (!res.ok) {
				const payload = await res.json().catch(() => ({}));
				notify(payload.error || 'Could not delete bulletin.');
				return;
			}
			deleteTarget = null;
			notify('Bulletin deleted.');
			await invalidateAll();
		} catch {
			notify('Network error deleting bulletin.');
		} finally {
			deleting = false;
		}
	}

	function onWindowKeydown(e: KeyboardEvent) {
		if (e.key === 'Escape') {
			if (scopeMenuOpen) {
				scopeMenuOpen = false;
				return;
			}
			if (lightboxSrc) {
				e.preventDefault();
				lightboxSrc = null;
				return;
			}
			if (deleteTarget && !deleting) {
				e.preventDefault();
				deleteTarget = null;
				return;
			}
			if (composerOpen && !emojiFlyoutOpen) {
				e.preventDefault();
				closeComposer();
			}
		}
	}

	function onWindowClick(e: MouseEvent) {
		if (!scopeMenuOpen) return;
		const target = e.target instanceof Element ? e.target : null;
		if (!target?.closest('.b-dd')) {
			scopeMenuOpen = false;
		}
	}

	onMount(() => {
		isClientMounted = true;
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
		}
	});
</script>

<svelte:head>
	<title>Bulletin — URTK</title>
</svelte:head>

<svelte:window onkeydown={onWindowKeydown} onclick={onWindowClick} />

<div class="b-shell">
	<header class="b-topbar" data-search-expanded={searchExpanded || undefined}>
		<div class="b-top-left">
			<BrandMark />
			<span class="b-crumb-sep" aria-hidden="true">/</span>
			<span class="b-crumb">Bulletin</span>
			{#if data.usingMock}
				<span class="b-conn" title="Using offline mock bulletins (URTK_USE_MOCK=1)">Demo</span>
			{:else}
				<span class="b-conn is-live" title="Synced live with reviewers">Live</span>
			{/if}
		</div>

		<nav class="b-top-nav" aria-label="Workspace navigation">
			<GlobalSearch
				mode="compact"
				config={yswsConfig.search}
				onexpandchange={(expanded) => (searchExpanded = expanded)}
			/>
			<button
				type="button"
				class="b-icon-btn t-press"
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
				<a class="b-me" href="/settings" title="{data.reviewerName} — Settings" aria-label="Open settings">
					{#if data.reviewerAvatarUrl}
						<img src={data.reviewerAvatarUrl} alt={data.reviewerName} width="28" height="28" decoding="async" />
					{:else}
						{initials(data.reviewerName)}
					{/if}
				</a>
			{/if}
		</nav>
	</header>

	<div class="b-frame">
		<div class="b-scroll">
			<div class="b-inner">
				<div class="b-head">
					<div class="b-head-left">
						<h1>Bulletin</h1>
						<p class="b-head-sub">Instructions and updates for reviewers</p>
					</div>

					{#if isElevated}
						<button type="button" class="b-cta-btn t-press" onclick={openNewComposer}>
							<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 5v14M5 12h14"/></svg>
							New post
						</button>
					{/if}
				</div>

				<div class="b-toolbar">
					<PillSwitcher
						options={filterTabs}
						bind:value={filterTab}
						ariaLabel="Filter bulletins by category"
					/>

					<div class="b-tools-right">
						<div class="b-search">
							<svg class="b-search-ico" width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="11" cy="11" r="8"/><path d="m21 21-4.3-4.3"/></svg>
							<input
								type="search"
								class="b-search-input"
								data-page-search
								placeholder="Search…"
								bind:value={searchQuery}
								aria-label="Search bulletins"
							/>
							{#if !searchQuery}
								<span class="b-search-kbd"><PageSearchKbd /></span>
							{/if}
						</div>

						{#if enableTracks}
							<div class="b-dd">
								<button
									type="button"
									class="b-dd-btn"
									aria-haspopup="listbox"
									aria-expanded={scopeMenuOpen}
									onclick={() => (scopeMenuOpen = !scopeMenuOpen)}
								>
									<span>{scopeFilter === 'all' ? 'All tracks' : getTrackMeta(scopeFilter).label}</span>
									<svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="m6 9 6 6 6-6"/></svg>
								</button>
								{#if scopeMenuOpen}
									<div class="b-dd-menu" role="listbox" tabindex="-1" aria-label="Filter by track">
										{#each scopeOptions as opt (opt.value)}
											<button
												type="button"
												role="option"
												aria-selected={scopeFilter === opt.value}
												class="b-dd-opt"
												class:is-active={scopeFilter === opt.value}
												onclick={() => {
													scopeFilter = opt.value;
													scopeMenuOpen = false;
												}}
											>
												<span>{opt.label}</span>
												{#if scopeFilter === opt.value}
													<svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M20 6 9 17l-5-5"/></svg>
												{/if}
											</button>
										{/each}
									</div>
								{/if}
							</div>
						{/if}
					</div>
				</div>

				{#if filteredPosts.length === 0}
					<div class="b-empty">
						<span class="b-empty-ico" aria-hidden="true">
							<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="m3 11 18-5v12L3 14v-3z"/><path d="M11.6 16.8a3 3 0 1 1-5.8-1.6"/></svg>
						</span>
						<p class="b-empty-title">
							{hasActiveFilters ? 'No matching bulletins' : 'No bulletins yet'}
						</p>
						<p class="b-empty-sub">
							{#if hasActiveFilters}
								Try clearing your filters or search query.
							{:else if isElevated}
								Share rule updates or checklists here for reviewers.
							{:else}
								Updates from organizers will show up here.
							{/if}
						</p>
						{#if hasActiveFilters}
							<button
								type="button"
								class="b-ghost-btn"
								onclick={() => {
									filterTab = 'all';
									scopeFilter = 'all';
									searchQuery = '';
								}}
							>
								<svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M3 12a9 9 0 1 0 9-9 9.75 9.75 0 0 0-6.74 2.74L3 8"/><path d="M3 3v5h5"/></svg>
								Reset filters
							</button>
						{:else if isElevated}
							<button type="button" class="b-cta-btn t-press" onclick={openNewComposer}>
								<svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 5v14M5 12h14"/></svg>
								New post
							</button>
						{/if}
					</div>
				{:else}
					<div class="b-list" bind:this={listEl}>
						{#each filteredPosts as post (post.id)}
							{@const isUnread = !post.isRead && !post.expired}
							{@const readersOpen = Boolean(expandedReaders[post.id])}
							{@const catMeta = getCategoryMeta(post.tag)}
							<article class="b-card" class:is-expired={post.expired} data-post-id={post.id}>
								<div class="b-card-top">
									<div class="b-tags">
										{#if isUnread}
											<span class="b-dot" title="Unread" aria-label="Unread"></span>
										{/if}
										{#if post.pinned}
											<span class="b-tag is-pin">
												<svg width="10" height="10" viewBox="0 0 24 24" fill="currentColor" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 17v5"/><path d="M9 10.76a2 2 0 0 1-1.11 1.79l-1.78.9A2 2 0 0 0 5 15.24V16a1 1 0 0 0 1 1h12a1 1 0 0 0 1-1v-.76a2 2 0 0 0-1.11-1.79l-1.78-.9A2 2 0 0 1 15 10.76V7a1 1 0 0 1 1-1 2 2 0 0 0 0-4H8a2 2 0 0 0 0 4 1 1 0 0 1 1 1z"/></svg>
												Pinned
											</span>
										{/if}
										<span class="b-tag tone-{catMeta.color ?? 'slate'}">
											<BulletinIcon id={catMeta.icon ?? 'megaphone'} size={11} />
											{catMeta.label}
										</span>
										{#if enableTracks && post.scope !== 'all'}
											{@const trkMeta = getTrackMeta(post.scope)}
											<span class="b-tag">
												<BulletinIcon id={trkMeta.icon ?? 'tag'} size={11} />
												{trkMeta.label}
											</span>
										{/if}
										{#if isElevated && post.audience !== 'all'}
											<span class="b-tag">
												{#if post.audience === 'elevated'}
													<svg width="11" height="11" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><polygon points="12 2 2 7 12 12 22 7 12 2"/><polyline points="2 17 12 22 22 17"/><polyline points="2 12 12 17 22 12"/></svg>
												{:else}
													<svg width="11" height="11" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2"/><circle cx="9" cy="7" r="4"/><path d="M22 21v-2a4 4 0 0 0-3-3.87"/><path d="M16 3.13a4 4 0 0 1 0 7.75"/></svg>
												{/if}
												{AUDIENCE_LABEL[post.audience]}
											</span>
										{/if}
										{#if post.expired}
											<span class="b-tag is-expired">
												<svg width="10" height="10" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="12" cy="12" r="10"/><polyline points="12 6 12 12 16 14"/></svg>
												Expired
											</span>
										{/if}
									</div>

									{#if isElevated}
										<div class="b-card-admin">
											<button
												type="button"
												class="b-mini-btn"
												class:is-pinned={post.pinned}
												onclick={() => togglePin(post)}
												title={post.pinned ? 'Unpin' : 'Pin to top'}
												aria-label={post.pinned ? 'Unpin bulletin' : 'Pin bulletin'}
												disabled={Boolean(busyIds[post.id])}
											>
												<svg width="13" height="13" viewBox="0 0 24 24" fill={post.pinned ? 'currentColor' : 'none'} stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 17v5"/><path d="M9 10.76a2 2 0 0 1-1.11 1.79l-1.78.9A2 2 0 0 0 5 15.24V16a1 1 0 0 0 1 1h12a1 1 0 0 0 1-1v-.76a2 2 0 0 0-1.11-1.79l-1.78-.9A2 2 0 0 1 15 10.76V7a1 1 0 0 1 1-1 2 2 0 0 0 0-4H8a2 2 0 0 0 0 4 1 1 0 0 1 1 1z"/></svg>
											</button>
											<button
												type="button"
												class="b-mini-btn"
												onclick={() => openEditComposer(post)}
												title="Edit"
												aria-label="Edit bulletin"
											>
												<svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 20h9"/><path d="M16.5 3.5a2.12 2.12 0 0 1 3 3L7 19l-4 1 1-4Z"/></svg>
											</button>
											<button
												type="button"
												class="b-mini-btn"
												onclick={() => (deleteTarget = post)}
												title="Delete"
												aria-label="Delete bulletin"
											>
												<svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M3 6h18"/><path d="M19 6v14c0 1-1 2-2 2H7c-1 0-2-1-2-2V6"/><path d="M8 6V4c0-1 1-2 2-2h4c1 0 2 1 2 2v2"/></svg>
											</button>
										</div>
									{/if}
								</div>

								<h2 class="b-title">{post.title}</h2>

								<div class="b-meta">
									<span class="b-avatar">
										{#if post.author.avatarUrl}
											<img src={post.author.avatarUrl} alt={post.author.name} width="18" height="18" decoding="async" />
										{:else}
											{initials(post.author.name)}
										{/if}
									</span>
									<span class="b-author">{post.author.name}</span>
									<span class="b-sep">·</span>
									<span class="b-time-wrap">
										<svg width="11" height="11" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="12" cy="12" r="10"/><polyline points="12 6 12 12 16 14"/></svg>
										<time datetime={post.createdAt}>{formatLocalDateTime(post.createdAt)}</time>
										<span class="b-time-tip" role="tooltip">{formatUtcDateTime(post.createdAt)}</span>
									</span>
									{#if post.updatedAt}
										<span class="b-sep">·</span>
										<span class="b-time-wrap">
											<svg width="11" height="11" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 20h9"/><path d="M16.5 3.5a2.12 2.12 0 0 1 3 3L7 19l-4 1 1-4Z"/></svg>
											<span>Edited {formatLocalDateTime(post.updatedAt)}</span>
											<span class="b-time-tip" role="tooltip">{formatUtcDateTime(post.updatedAt)}</span>
										</span>
									{/if}
									{#if post.expiresAt && !post.expired}
										<span class="b-sep">·</span>
										<span class="b-time-wrap">
											<svg width="11" height="11" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M5 22h14M5 2h14M17 22v-4.172a2 2 0 0 0-.586-1.414L12 12l-4.414 4.414A2 2 0 0 0 7 17.828V22M7 2v4.172a2 2 0 0 0 .586 1.414L12 12l4.414-4.414A2 2 0 0 0 17 6.172V2"/></svg>
											<span>Until {formatLocalDateTime(post.expiresAt)}</span>
											<span class="b-time-tip" role="tooltip">Expires {formatUtcDateTime(post.expiresAt)}</span>
										</span>
									{/if}
								</div>

								<div class="b-body">
									<MarkdownViewer
										markdown={post.body}
										bare
										emojis={emojisEnabled ? customEmojis : {}}
										resolveEmojis={emojisEnabled ? resolveCustomEmojis : undefined}
										onImageClick={(src, alt) => {
											lightboxSrc = src;
											lightboxAlt = alt;
										}}
									/>
								</div>

								<div class="b-foot">
									<span class="b-read-status">
										{#if post.isRead}
											<svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.1" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M18 6 7 17l-5-5"/><path d="m22 10-7.5 7.5L13 16"/></svg>
											Read
										{:else if !post.expired}
											<svg width="11" height="11" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="12" cy="12" r="9"/></svg>
											Unread
										{/if}
									</span>

									{#if isElevated}
										<button
											type="button"
											class="b-readers-btn"
											class:is-open={readersOpen}
											onclick={() => toggleReaders(post.id)}
											aria-expanded={readersOpen}
										>
											<svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M2 12s3-7 10-7 10 7 10 7-3 7-10 7-10-7-10-7Z"/><circle cx="12" cy="12" r="3"/></svg>
											<span>{post.readCount} read</span>
											<svg class="b-chev" width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="m6 9 6 6 6-6"/></svg>
										</button>
									{:else}
										<span class="b-stat-muted">
											<svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M2 12s3-7 10-7 10 7 10 7-3 7-10 7-10-7-10-7Z"/><circle cx="12" cy="12" r="3"/></svg>
											{post.readCount} read
										</span>
									{/if}
								</div>

								{#if isElevated && readersOpen}
									<div class="b-readers-panel">
										{#if !post.readBy || post.readBy.length === 0}
											<p class="b-readers-empty">No one has read this yet.</p>
										{:else}
											{#each post.readBy as reader (reader.reviewerKey)}
												<div class="b-reader-row">
													<span class="b-avatar is-sm">
														{#if reader.avatarUrl}
															<img src={reader.avatarUrl} alt={reader.name} width="20" height="20" decoding="async" />
														{:else}
															{initials(reader.name)}
														{/if}
													</span>
													<span class="b-reader-name">{reader.name}</span>
													<span class="b-reader-time b-time-wrap">
														<time datetime={reader.readAt}>{formatLocalDateTime(reader.readAt)}</time>
														<span class="b-time-tip is-right" role="tooltip">{formatUtcDateTime(reader.readAt)}</span>
													</span>
												</div>
											{/each}
										{/if}
									</div>
								{/if}
							</article>
						{/each}
					</div>
				{/if}
			</div>
		</div>
	</div>
</div>

<!-- Composer / Editor Modal -->
{#if composerOpen}
	<div class="b-modal-backdrop" role="presentation" onmousedown={(e) => e.target === e.currentTarget && closeComposer()}>
		<div class="b-modal" role="dialog" aria-modal="true" aria-labelledby="bul-modal-title">
			<div class="b-modal-head">
				<h2 id="bul-modal-title">{editingId ? 'Edit bulletin' : 'New bulletin'}</h2>
				<button type="button" class="b-mini-btn" onclick={closeComposer} aria-label="Close composer">
					<svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M18 6 6 18M6 6l12 12"/></svg>
				</button>
			</div>

			<form class="b-modal-form" onsubmit={savePost}>
				<div class="b-field">
					<div class="b-label-row">
						<label for="bul-title-input">Title</label>
						<span class="b-char-count">{draftTitle.length}/140</span>
					</div>
					<input
						id="bul-title-input"
						type="text"
						maxlength="140"
						class="b-input"
						placeholder="Short headline for reviewers"
						bind:value={draftTitle}
						required
					/>
				</div>

				<div class="b-meta-fields" class:no-tracks={!enableTracks}>
					<div class="b-field">
						<label for="bul-tag-select">Category</label>
						<div class="b-select-wrap">
							<select id="bul-tag-select" class="b-select" bind:value={draftTag}>
								{#each bulletinCfg.categories as cat (cat.id)}
									<option value={cat.id}>{cat.label}</option>
								{/each}
							</select>
							<svg class="b-select-chev" width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="m6 9 6 6 6-6"/></svg>
						</div>
					</div>

					{#if enableTracks}
						<div class="b-field">
							<label for="bul-scope-select">Track</label>
							<div class="b-select-wrap">
								<select id="bul-scope-select" class="b-select" bind:value={draftScope}>
									{#each scopeOptions as opt (opt.value)}
										<option value={opt.value}>{opt.label}</option>
									{/each}
								</select>
								<svg class="b-select-chev" width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="m6 9 6 6 6-6"/></svg>
							</div>
						</div>
					{/if}

					<div class="b-field">
						<label for="bul-audience-select">Audience</label>
						<div class="b-select-wrap">
							<select id="bul-audience-select" class="b-select" bind:value={draftAudience}>
								<option value="all">Everyone</option>
								<option value="first_pass">1st pass only</option>
								<option value="elevated">2nd pass+ only</option>
							</select>
							<svg class="b-select-chev" width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="m6 9 6 6 6-6"/></svg>
						</div>
					</div>
				</div>

				<input
					bind:this={fileInput}
					type="file"
					accept="image/png,image/jpeg,image/webp,image/gif"
					class="sr-only"
					onchange={onFilePicked}
				/>
				<RichBulletinEditor
					bind:this={richEditor}
					bind:value={draftBody}
					emojis={customEmojis}
					{emojisEnabled}
					{uploadingImage}
					{uploadsConfigured}
					placeholder={emojisEnabled
						? 'Write directly — **bold**, *italic*, `code`, - list, > quote, and : for custom emojis'
						: 'Write directly — **bold**, *italic*, `code`, - list, > quote, or drop/paste an image'}
					onRequestImagePick={() => fileInput?.click()}
					onDropImage={(file) => void uploadImageFile(file)}
					onPasteImage={(file) => void uploadImageFile(file)}
					onEmojiFlyoutChange={(isOpen) => (emojiFlyoutOpen = isOpen)}
				/>

				{#if uploadError}
					<p class="b-inline-err">{uploadError}</p>
				{/if}
				{#if composerError}
					<p class="b-inline-err">{composerError}</p>
				{/if}

				<div class="b-modal-options">
					<label class="b-check">
						<input type="checkbox" bind:checked={draftPinned} />
						<span>Pin to top</span>
					</label>
					{#if editingId}
						<label class="b-check">
							<input type="checkbox" bind:checked={draftResetReceipts} />
							<span>Reset read receipts</span>
						</label>
					{/if}
				</div>

				<div class="b-modal-foot">
					<button type="button" class="b-ghost-btn" onclick={closeComposer} disabled={saving || uploadingImage}>
						Cancel
					</button>
					<button type="submit" class="b-cta-btn t-press" disabled={saving || uploadingImage}>
						{saving ? 'Saving…' : editingId ? 'Save changes' : 'Publish'}
					</button>
				</div>
			</form>
		</div>
	</div>
{/if}

<!-- Delete Confirmation Modal -->
{#if deleteTarget}
	<div class="b-modal-backdrop" role="presentation" onmousedown={(e) => e.target === e.currentTarget && !deleting && (deleteTarget = null)}>
		<div class="b-confirm-modal" role="alertdialog" aria-modal="true" aria-labelledby="bul-del-title">
			<h3 id="bul-del-title">Delete this bulletin?</h3>
			<p>
				“<strong>{deleteTarget.title}</strong>” will be permanently removed.
			</p>
			<div class="b-modal-foot">
				<button type="button" class="b-ghost-btn" onclick={() => (deleteTarget = null)} disabled={deleting}>
					Cancel
				</button>
				<button type="button" class="b-danger-btn t-press" onclick={confirmDelete} disabled={deleting}>
					{deleting ? 'Deleting…' : 'Delete'}
				</button>
			</div>
		</div>
	</div>
{/if}

<!-- Image Lightbox -->
{#if lightboxSrc}
	<div
		class="b-lightbox"
		role="dialog"
		aria-modal="true"
		aria-label="Image preview"
		tabindex="-1"
		onclick={() => (lightboxSrc = null)}
		onkeydown={(e) => e.key === 'Escape' && (lightboxSrc = null)}
	>
		<button type="button" class="b-lightbox-close" onclick={() => (lightboxSrc = null)} aria-label="Close image preview">
			<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M18 6 6 18M6 6l12 12"/></svg>
		</button>
		<img src={lightboxSrc} alt={lightboxAlt} />
	</div>
{/if}

{#if toast}
	<div class="b-toast" role="status" aria-live="polite">{toast}</div>
{/if}

<style>
	.b-shell {
		height: 100vh;
		display: flex;
		flex-direction: column;
		background: var(--color-surface);
		color: var(--color-fg);
		overflow: hidden;
	}
	.b-topbar {
		height: 50px;
		padding: 0 16px;
		display: flex;
		align-items: center;
		justify-content: space-between;
		gap: 12px;
		flex-shrink: 0;
		background: var(--color-surface);
	}
	.b-top-left {
		display: flex;
		align-items: center;
		gap: 8px;
		min-width: 0;
	}
	.b-crumb-sep {
		color: var(--color-fg-faint);
		font-size: 13px;
	}
	.b-crumb {
		font-size: 13px;
		font-weight: 500;
		color: var(--color-fg-muted);
		white-space: nowrap;
	}
	.b-conn {
		font-size: 10.5px;
		font-weight: 600;
		padding: 2px 7px;
		border-radius: 999px;
		line-height: 1.4;
		background: var(--color-tray);
		border: 1px solid var(--color-border);
		color: var(--color-fg-muted);
		white-space: nowrap;
	}
	.b-conn.is-live {
		background: var(--color-ok-soft);
		border-color: transparent;
		color: var(--color-ok-text);
	}
	.b-top-nav {
		display: flex;
		align-items: center;
		gap: 6px;
		flex-shrink: 0;
	}
	.b-icon-btn {
		width: 30px;
		height: 30px;
		border-radius: 8px;
		border: 1px solid var(--color-border);
		background: var(--color-tray);
		color: var(--color-fg-muted);
		display: grid;
		place-items: center;
		cursor: pointer;
	}
	.b-icon-btn:hover {
		color: var(--color-fg);
		border-color: var(--color-border-strong);
	}
	.b-me {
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
	}
	.b-me:hover {
		border-color: var(--color-border-strong);
		color: var(--color-fg);
	}
	.b-me img {
		width: 100%;
		height: 100%;
		object-fit: cover;
	}

	.b-frame {
		flex: 1;
		min-height: 0;
		padding: 0 8px 8px;
		display: flex;
	}
	.b-scroll {
		flex: 1;
		min-height: 0;
		overflow-y: auto;
		background: var(--color-bg);
		border: 1px solid var(--color-frame-border);
		border-radius: 14px;
	}
	.b-inner {
		max-width: 820px;
		margin: 0 auto;
		padding: 28px 24px 108px;
		display: flex;
		flex-direction: column;
		gap: 18px;
	}

	.b-head {
		display: flex;
		align-items: center;
		justify-content: space-between;
		gap: 14px;
	}
	.b-head-left {
		display: flex;
		flex-direction: column;
		gap: 2px;
	}
	.b-head h1 {
		margin: 0;
		font-family: var(--font-display);
		font-size: 22px;
		font-weight: 700;
		letter-spacing: -0.025em;
		line-height: 1.2;
		color: var(--color-fg);
	}
	.b-head-sub {
		margin: 0;
		font-size: 12.5px;
		color: var(--color-fg-muted);
	}

	.b-cta-btn {
		display: inline-flex;
		align-items: center;
		gap: 6px;
		height: 32px;
		padding: 0 13px;
		border: none;
		border-radius: 999px;
		background: var(--color-cta);
		color: var(--color-on-cta);
		font-family: var(--font-sans);
		font-size: 12.5px;
		font-weight: 600;
		cursor: pointer;
		white-space: nowrap;
	}
	.b-cta-btn:disabled {
		opacity: 0.6;
		cursor: not-allowed;
	}
	.b-ghost-btn {
		display: inline-flex;
		align-items: center;
		gap: 6px;
		height: 32px;
		padding: 0 13px;
		border: 1px solid var(--color-border-strong);
		border-radius: 999px;
		background: var(--color-surface);
		color: var(--color-fg);
		font-family: var(--font-sans);
		font-size: 12.5px;
		font-weight: 500;
		cursor: pointer;
	}
	.b-ghost-btn:hover:not(:disabled) {
		background: var(--color-tray);
	}
	.b-danger-btn {
		display: inline-flex;
		align-items: center;
		gap: 6px;
		height: 32px;
		padding: 0 13px;
		border: none;
		border-radius: 999px;
		background: var(--color-cta);
		color: var(--color-on-cta);
		font-family: var(--font-sans);
		font-size: 12.5px;
		font-weight: 600;
		cursor: pointer;
	}

	/* Single calm toolbar row */
	.b-toolbar {
		display: flex;
		align-items: center;
		justify-content: space-between;
		gap: 10px;
		flex-wrap: wrap;
	}
	.b-tools-right {
		display: flex;
		align-items: center;
		gap: 8px;
	}
	.b-search {
		position: relative;
		display: inline-flex;
		align-items: center;
		height: 32px;
		width: 190px;
		padding: 0 8px 0 10px;
		gap: 6px;
		border-radius: 999px;
		border: 1px solid var(--color-border-strong);
		background: var(--color-surface);
	}
	.b-search:focus-within {
		border-color: var(--color-fg-muted);
	}
	.b-search-ico {
		color: var(--color-fg-faint);
		flex-shrink: 0;
		pointer-events: none;
	}
	.b-search-input {
		flex: 1;
		min-width: 0;
		border: none;
		background: transparent;
		color: var(--color-fg);
		font-family: var(--font-sans);
		font-size: 12.5px;
		outline: none;
	}
	.b-search-kbd {
		display: inline-flex;
		flex-shrink: 0;
		pointer-events: none;
	}
	.b-search:focus-within .b-search-kbd {
		display: none;
	}

	/* Custom dropdown button (no native double arrow) */
	.b-dd {
		position: relative;
	}
	.b-dd-btn {
		display: inline-flex;
		align-items: center;
		gap: 6px;
		height: 32px;
		padding: 0 11px 0 12px;
		border-radius: 999px;
		border: 1px solid var(--color-border-strong);
		background: var(--color-surface);
		color: var(--color-fg);
		font-family: var(--font-sans);
		font-size: 12.5px;
		font-weight: 500;
		cursor: pointer;
		white-space: nowrap;
	}
	.b-dd-btn:hover {
		background: var(--color-tray);
	}
	.b-dd-menu {
		position: absolute;
		top: calc(100% + 6px);
		right: 0;
		min-width: 148px;
		padding: 4px;
		border-radius: 11px;
		background: var(--color-surface);
		border: 1px solid var(--color-border-strong);
		box-shadow: 0 14px 36px rgba(0, 0, 0, 0.14);
		z-index: 40;
		display: flex;
		flex-direction: column;
		gap: 1px;
	}
	:global([data-theme='dark']) .b-dd-menu {
		box-shadow: 0 16px 40px rgba(0, 0, 0, 0.5);
	}
	.b-dd-opt {
		display: flex;
		align-items: center;
		justify-content: space-between;
		gap: 8px;
		padding: 7px 9px;
		border: none;
		border-radius: 7px;
		background: transparent;
		color: var(--color-fg-muted);
		font-family: var(--font-sans);
		font-size: 12.5px;
		text-align: left;
		cursor: pointer;
	}
	.b-dd-opt:hover {
		background: var(--color-tray);
		color: var(--color-fg);
	}
	.b-dd-opt.is-active {
		color: var(--color-fg);
		font-weight: 600;
	}

	/* Clean monochrome post cards */
	.b-list {
		display: flex;
		flex-direction: column;
		gap: 12px;
	}
	.b-card {
		background: var(--color-surface);
		border: 1px solid var(--color-border);
		border-radius: 14px;
		padding: 18px 20px 14px;
		display: flex;
		flex-direction: column;
		gap: 10px;
	}
	.b-card.is-expired {
		opacity: 0.65;
	}
	.b-card-top {
		display: flex;
		align-items: center;
		justify-content: space-between;
		gap: 10px;
	}
	.b-tags {
		display: flex;
		align-items: center;
		flex-wrap: wrap;
		gap: 5px;
	}
	.b-dot {
		width: 6px;
		height: 6px;
		border-radius: 999px;
		background: var(--color-fg);
		margin-right: 2px;
		flex-shrink: 0;
	}
	.b-tag {
		display: inline-flex;
		align-items: center;
		gap: 4px;
		padding: 2.5px 8px;
		border-radius: 999px;
		font-size: 11px;
		font-weight: 500;
		line-height: 1.35;
		background: var(--color-tray);
		border: 1px solid var(--color-border);
		color: var(--color-fg-muted);
	}
	.b-tag.is-pin {
		color: var(--color-fg);
		border-color: var(--color-border-strong);
		font-weight: 600;
	}
	.b-tag.tone-slate {
		background: color-mix(in srgb, #64748b 10%, transparent);
		border-color: color-mix(in srgb, #64748b 24%, transparent);
		color: #475569;
		font-weight: 600;
	}
	.b-tag.tone-blue {
		background: color-mix(in srgb, #2563eb 10%, transparent);
		border-color: color-mix(in srgb, #2563eb 24%, transparent);
		color: #1d4ed8;
		font-weight: 600;
	}
	.b-tag.tone-green {
		background: color-mix(in srgb, #16a34a 11%, transparent);
		border-color: color-mix(in srgb, #16a34a 25%, transparent);
		color: #15803d;
		font-weight: 600;
	}
	.b-tag.tone-amber {
		background: color-mix(in srgb, #d97706 11%, transparent);
		border-color: color-mix(in srgb, #d97706 26%, transparent);
		color: #b45309;
		font-weight: 600;
	}
	.b-tag.tone-rose {
		background: color-mix(in srgb, #e11d48 11%, transparent);
		border-color: color-mix(in srgb, #e11d48 25%, transparent);
		color: #be123c;
		font-weight: 600;
	}
	.b-tag.tone-violet {
		background: color-mix(in srgb, #7c3aed 11%, transparent);
		border-color: color-mix(in srgb, #7c3aed 25%, transparent);
		color: #6d28d9;
		font-weight: 600;
	}
	:global([data-theme='dark']) .b-tag.tone-slate {
		background: color-mix(in srgb, #94a3b8 14%, transparent);
		border-color: color-mix(in srgb, #94a3b8 28%, transparent);
		color: #cbd5e1;
	}
	:global([data-theme='dark']) .b-tag.tone-blue {
		background: color-mix(in srgb, #60a5fa 14%, transparent);
		border-color: color-mix(in srgb, #60a5fa 30%, transparent);
		color: #93c5fd;
	}
	:global([data-theme='dark']) .b-tag.tone-green {
		background: color-mix(in srgb, #4ade80 14%, transparent);
		border-color: color-mix(in srgb, #4ade80 28%, transparent);
		color: #86efac;
	}
	:global([data-theme='dark']) .b-tag.tone-amber {
		background: color-mix(in srgb, #fbbf24 14%, transparent);
		border-color: color-mix(in srgb, #fbbf24 28%, transparent);
		color: #fcd34d;
	}
	:global([data-theme='dark']) .b-tag.tone-rose {
		background: color-mix(in srgb, #fb7185 14%, transparent);
		border-color: color-mix(in srgb, #fb7185 28%, transparent);
		color: #fda4af;
	}
	:global([data-theme='dark']) .b-tag.tone-violet {
		background: color-mix(in srgb, #a78bfa 14%, transparent);
		border-color: color-mix(in srgb, #a78bfa 28%, transparent);
		color: #c4b5fd;
	}
	.b-tag.is-expired {
		border-style: dashed;
		color: var(--color-fg-faint);
	}
	.b-sep {
		color: var(--color-fg-faint);
	}

	.b-card-admin {
		display: inline-flex;
		align-items: center;
		gap: 2px;
		flex-shrink: 0;
	}
	.b-mini-btn {
		width: 26px;
		height: 26px;
		border-radius: 7px;
		border: none;
		background: transparent;
		color: var(--color-fg-faint);
		display: grid;
		place-items: center;
		cursor: pointer;
	}
	.b-mini-btn:hover {
		background: var(--color-tray);
		color: var(--color-fg);
	}
	.b-mini-btn.is-pinned {
		color: var(--color-fg);
	}

	.b-title {
		margin: 0;
		font-family: var(--font-display);
		font-size: 17px;
		font-weight: 700;
		letter-spacing: -0.02em;
		line-height: 1.3;
		color: var(--color-fg);
	}
	.b-meta {
		display: flex;
		align-items: center;
		flex-wrap: wrap;
		gap: 6px;
		font-size: 12px;
		color: var(--color-fg-muted);
	}
	.b-avatar {
		width: 18px;
		height: 18px;
		border-radius: 999px;
		overflow: hidden;
		background: var(--color-surface-2);
		border: 1px solid var(--color-border);
		display: inline-grid;
		place-items: center;
		font-size: 8.5px;
		font-weight: 700;
		color: var(--color-fg-muted);
		flex-shrink: 0;
	}
	.b-avatar.is-sm {
		width: 20px;
		height: 20px;
	}
	.b-avatar img {
		width: 100%;
		height: 100%;
		object-fit: cover;
	}
	.b-author {
		font-weight: 500;
		color: var(--color-fg-2);
	}
	.b-time-wrap {
		position: relative;
		display: inline-flex;
		align-items: center;
		gap: 4px;
		cursor: default;
		outline: none;
		border-radius: 4px;
	}
	.b-time-wrap:hover,
	.b-time-wrap:focus-visible {
		color: var(--color-fg);
	}
	.b-time-tip {
		position: absolute;
		bottom: calc(100% + 6px);
		left: 50%;
		transform: translateX(-50%) translateY(2px);
		padding: 4px 8px;
		border-radius: 7px;
		background: var(--color-cta);
		color: var(--color-on-cta);
		font-family: var(--font-mono);
		font-size: 10.5px;
		font-weight: 500;
		line-height: 1.3;
		white-space: nowrap;
		box-shadow: 0 8px 20px rgba(0, 0, 0, 0.22);
		opacity: 0;
		pointer-events: none;
		z-index: 50;
		transition:
			opacity 120ms ease,
			transform 120ms ease;
	}
	.b-time-tip.is-right {
		left: auto;
		right: 0;
		transform: translateY(2px);
	}
	.b-time-wrap:hover .b-time-tip,
	.b-time-wrap:focus-visible .b-time-tip {
		opacity: 1;
		transform: translateX(-50%) translateY(0);
	}
	.b-time-wrap:hover .b-time-tip.is-right,
	.b-time-wrap:focus-visible .b-time-tip.is-right {
		transform: translateY(0);
	}

	.b-body {
		padding-top: 2px;
	}
	.b-body :global(.md-prose img:not(.md-emoji)) {
		max-height: 420px;
		border-radius: 10px;
		border: 1px solid var(--color-border);
		cursor: zoom-in;
	}
	.b-body :global(.md-prose img.md-emoji) {
		display: inline-block;
		vertical-align: -0.22em;
		width: 1.15em;
		height: 1.15em;
		margin: 0 1px;
	}

	.b-foot {
		display: flex;
		align-items: center;
		justify-content: space-between;
		gap: 10px;
		padding-top: 10px;
		margin-top: 2px;
		border-top: 1px solid var(--color-border);
	}
	.b-read-status {
		display: inline-flex;
		align-items: center;
		gap: 5px;
		font-size: 11.5px;
		font-weight: 500;
		color: var(--color-fg-faint);
	}
	.b-readers-btn {
		display: inline-flex;
		align-items: center;
		gap: 4px;
		height: 26px;
		padding: 0 8px;
		border-radius: 999px;
		border: none;
		background: transparent;
		color: var(--color-fg-muted);
		font-family: var(--font-sans);
		font-size: 12px;
		cursor: pointer;
	}
	.b-readers-btn:hover,
	.b-readers-btn.is-open {
		background: var(--color-tray);
		color: var(--color-fg);
	}
	.b-chev {
		transition: transform 150ms ease;
	}
	.b-readers-btn.is-open .b-chev {
		transform: rotate(180deg);
	}
	.b-stat-muted {
		display: inline-flex;
		align-items: center;
		gap: 4px;
		font-size: 12px;
		color: var(--color-fg-faint);
	}

	.b-readers-panel {
		display: flex;
		flex-direction: column;
		gap: 4px;
		padding: 10px 12px;
		border-radius: 10px;
		background: var(--color-tray);
		border: 1px solid var(--color-border);
	}
	.b-readers-empty {
		margin: 0;
		font-size: 12px;
		color: var(--color-fg-faint);
	}
	.b-reader-row {
		display: flex;
		align-items: center;
		gap: 8px;
		padding: 3px 0;
		font-size: 12px;
	}
	.b-reader-name {
		font-weight: 500;
		color: var(--color-fg);
		flex: 1;
		min-width: 0;
		overflow: hidden;
		text-overflow: ellipsis;
		white-space: nowrap;
	}
	.b-reader-time {
		color: var(--color-fg-faint);
		font-size: 11.5px;
		white-space: nowrap;
	}

	.b-empty {
		background: var(--color-surface);
		border: 1px dashed var(--color-border-strong);
		border-radius: 14px;
		padding: 40px 24px;
		display: flex;
		flex-direction: column;
		align-items: center;
		text-align: center;
		gap: 8px;
	}
	.b-empty-ico {
		width: 38px;
		height: 38px;
		border-radius: 11px;
		background: var(--color-tray);
		border: 1px solid var(--color-border);
		display: grid;
		place-items: center;
		color: var(--color-fg-muted);
		margin-bottom: 2px;
	}
	.b-empty-title {
		margin: 0;
		font-size: 14px;
		font-weight: 600;
		color: var(--color-fg);
	}
	.b-empty-sub {
		margin: 0 0 4px;
		font-size: 12.5px;
		color: var(--color-fg-muted);
	}

	/* Composer & Confirm Modals */
	.b-modal-backdrop {
		position: fixed;
		inset: 0;
		z-index: 100;
		background: rgba(0, 0, 0, 0.45);
		backdrop-filter: blur(4px);
		-webkit-backdrop-filter: blur(4px);
		display: flex;
		align-items: center;
		justify-content: center;
		padding: 20px;
	}
	.b-modal {
		width: 100%;
		max-width: 700px;
		max-height: calc(100vh - 40px);
		overflow-y: auto;
		background: var(--color-surface);
		border: 1px solid var(--color-border-strong);
		border-radius: 16px;
		box-shadow: 0 24px 60px rgba(0, 0, 0, 0.25);
		padding: 18px 20px 20px;
		display: flex;
		flex-direction: column;
		gap: 14px;
	}
	.b-confirm-modal {
		width: 100%;
		max-width: 390px;
		background: var(--color-surface);
		border: 1px solid var(--color-border-strong);
		border-radius: 16px;
		box-shadow: 0 24px 60px rgba(0, 0, 0, 0.25);
		padding: 20px;
		display: flex;
		flex-direction: column;
		gap: 12px;
	}
	.b-confirm-modal h3 {
		margin: 0;
		font-size: 15.5px;
		font-weight: 700;
	}
	.b-confirm-modal p {
		margin: 0;
		font-size: 13px;
		line-height: 1.5;
		color: var(--color-fg-muted);
	}
	.b-modal-head {
		display: flex;
		align-items: center;
		justify-content: space-between;
	}
	.b-modal-head h2 {
		margin: 0;
		font-family: var(--font-display);
		font-size: 17px;
		font-weight: 700;
		letter-spacing: -0.02em;
	}
	.b-modal-form {
		display: flex;
		flex-direction: column;
		gap: 12px;
	}
	.b-field {
		display: flex;
		flex-direction: column;
		gap: 5px;
		min-width: 0;
	}
	.b-label-row {
		display: flex;
		align-items: center;
		justify-content: space-between;
	}
	.b-field label {
		font-size: 11.5px;
		font-weight: 600;
		color: var(--color-fg-muted);
	}
	.b-char-count {
		font-family: var(--font-mono);
		font-size: 10.5px;
		color: var(--color-fg-faint);
	}
	.b-input {
		height: 36px;
		padding: 0 11px;
		border-radius: 9px;
		border: 1px solid var(--color-border-strong);
		background: var(--color-bg);
		color: var(--color-fg);
		font-family: var(--font-sans);
		font-size: 13px;
		outline: none;
	}
	.b-input.is-date {
		height: 34px;
		font-size: 12px;
	}
	.b-input:focus {
		border-color: var(--color-fg-muted);
	}
	.b-meta-fields {
		display: grid;
		grid-template-columns: repeat(3, minmax(0, 1fr));
		gap: 10px;
	}
	.b-meta-fields.no-tracks {
		grid-template-columns: repeat(2, minmax(0, 1fr));
	}
	.b-select-wrap {
		position: relative;
		display: flex;
		align-items: center;
		width: 100%;
	}
	.b-select {
		width: 100%;
		height: 34px;
		padding: 0 28px 0 10px;
		border-radius: 9px;
		border: 1px solid var(--color-border-strong);
		background: var(--color-bg);
		color: var(--color-fg);
		font-family: var(--font-sans);
		font-size: 12.5px;
		appearance: none;
		-webkit-appearance: none;
		-moz-appearance: none;
		cursor: pointer;
		outline: none;
	}
	.b-select-chev {
		position: absolute;
		right: 10px;
		color: var(--color-fg-muted);
		pointer-events: none;
	}
	.b-inline-err {
		margin: 0;
		font-size: 12px;
		color: var(--color-danger-text);
		background: var(--color-danger-soft);
		padding: 8px 11px;
		border-radius: 8px;
	}
	.b-modal-options {
		display: flex;
		align-items: center;
		flex-wrap: wrap;
		gap: 16px;
	}
	.b-check {
		display: inline-flex;
		align-items: center;
		gap: 7px;
		font-size: 12.5px;
		color: var(--color-fg-muted);
		cursor: pointer;
	}
	.b-modal-foot {
		display: flex;
		align-items: center;
		justify-content: flex-end;
		gap: 8px;
		padding-top: 4px;
	}

	.b-lightbox {
		position: fixed;
		inset: 0;
		z-index: 120;
		background: rgba(0, 0, 0, 0.82);
		backdrop-filter: blur(6px);
		display: grid;
		place-items: center;
		padding: 28px;
		cursor: zoom-out;
	}
	.b-lightbox img {
		max-width: min(92vw, 1200px);
		max-height: 88vh;
		border-radius: 10px;
	}
	.b-lightbox-close {
		position: absolute;
		top: 16px;
		right: 16px;
		width: 36px;
		height: 36px;
		border-radius: 999px;
		border: 1px solid rgba(255, 255, 255, 0.25);
		background: rgba(0, 0, 0, 0.5);
		color: #fff;
		display: grid;
		place-items: center;
		cursor: pointer;
	}

	.b-toast {
		position: fixed;
		left: 50%;
		bottom: 78px;
		transform: translateX(-50%);
		z-index: 130;
		padding: 7px 14px;
		border-radius: 999px;
		background: var(--color-cta);
		color: var(--color-on-cta);
		font-size: 12.5px;
		font-weight: 500;
		box-shadow: 0 8px 24px rgba(0, 0, 0, 0.2);
		pointer-events: none;
	}

	.sr-only {
		position: absolute;
		width: 1px;
		height: 1px;
		overflow: hidden;
		clip: rect(0, 0, 0, 0);
		white-space: nowrap;
	}

	@media (max-width: 760px) {
		.b-inner {
			padding: 18px 14px 104px;
		}
		.b-meta-fields {
			grid-template-columns: repeat(2, minmax(0, 1fr));
		}
		.b-search {
			width: 160px;
		}
	}
</style>
