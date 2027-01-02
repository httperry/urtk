<script lang="ts">
	import { onMount } from 'svelte';
	import { goto, invalidateAll, onNavigate } from '$app/navigation';
	import '@urtk/workspace/theme.css';
	import '@urtk/workspace/transitions.css';
	import BottomNavBar from '$lib/components/BottomNavBar.svelte';
	import OnboardingTour from '$lib/components/OnboardingTour.svelte';
	import {
		applyPreferencesToDocument,
		loadPreferences,
		normalizeKeyboardEvent,
		savePreferences,
		type ThemePreference,
		type UserPreferences
	} from '$lib/preferences';

	let { data, children } = $props();

	// Smooth native View Transitions between shared-sidebar docs/settings/config routes;
	// keep primary workspace tab switches (Home/Queue/Completed) instant without full-viewport snapshot lag.
	function isPrimaryWorkspaceRoute(path: string | undefined): boolean {
		if (!path) return false;
		return (
			path === '/' ||
			path === '/queue' ||
			path === '/queue/' ||
			path === '/completed' ||
			path === '/completed/' ||
			path === '/bulletin' ||
			path === '/bulletin/'
		);
	}

	onNavigate((navigation) => {
		if (typeof document === 'undefined') return;
		const doc = document as Document & {
			startViewTransition?: (cb: () => Promise<void> | void) => { finished: Promise<void> };
		};
		if (!doc.startViewTransition) return;
		if (document.documentElement.getAttribute('data-reduced-motion') === 'true') return;
		if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) return;

		const fromPath = navigation.from?.url.pathname;
		const toPath = navigation.to?.url.pathname;
		if (isPrimaryWorkspaceRoute(fromPath) && isPrimaryWorkspaceRoute(toPath)) {
			return;
		}

		return new Promise((resolve) => {
			doc.startViewTransition?.(async () => {
				resolve();
				await navigation.complete;
			});
		});
	});

	function isTypingTarget(el: EventTarget | null): boolean {
		if (!(el instanceof HTMLElement)) return false;
		const tag = el.tagName.toLowerCase();
		return tag === 'input' || tag === 'textarea' || tag === 'select' || el.isContentEditable;
	}

	onMount(() => {
		let currentPrefs: UserPreferences = loadPreferences();
		applyPreferencesToDocument(currentPrefs);

		const onPrefsChanged = (e: Event) => {
			const detail = (e as CustomEvent<UserPreferences>).detail;
			if (detail) {
				currentPrefs = detail;
				applyPreferencesToDocument(detail);
			} else {
				currentPrefs = loadPreferences();
				applyPreferencesToDocument(currentPrefs);
			}
		};

		const onStorage = (e: StorageEvent) => {
			if (e.key === 'urtk-preferences' || e.key === 'urtk-theme') {
				currentPrefs = loadPreferences();
				applyPreferencesToDocument(currentPrefs);
			}
		};

		const mq = window.matchMedia('(prefers-color-scheme: dark)');
		const onSystemChange = () => {
			if (currentPrefs.theme === 'auto') {
				applyPreferencesToDocument(currentPrefs);
			}
		};

		// Global shortcut dispatcher (supports single chords + 2-key sequences like "G Q")
		let chordPrefix: string | null = null;
		let chordTimer: ReturnType<typeof setTimeout> | null = null;

		const resetChord = () => {
			chordPrefix = null;
			if (chordTimer) {
				clearTimeout(chordTimer);
				chordTimer = null;
			}
		};

		const onKeydown = (e: KeyboardEvent) => {
			if (document.documentElement.getAttribute('data-modal-open') === 'true') return;
			const combo = normalizeKeyboardEvent(e);
			if (!combo) return;
			const upperCombo = combo.toUpperCase();

			// In-page search shortcut (Mod+Shift+K) works even from another input on the page
			const pageSearchKey = (currentPrefs.shortcuts.page_search || 'Mod+Shift+K').trim().toUpperCase();
			if (pageSearchKey && upperCombo === pageSearchKey) {
				const target = document.querySelector<HTMLInputElement>('[data-page-search]');
				if (target) {
					e.preventDefault();
					target.focus();
					target.select();
					return;
				}
			}

			if (isTypingTarget(e.target)) return;

			const themeKey = (currentPrefs.shortcuts.global_theme || '').trim().toUpperCase();
			if (themeKey && upperCombo === themeKey) {
				e.preventDefault();
				const order: ThemePreference[] = ['light', 'dark', 'auto'];
				const next = order[(order.indexOf(currentPrefs.theme) + 1) % order.length];
				savePreferences({ ...currentPrefs, theme: next });
				return;
			}

			// 2-key sequence navigation (e.g. G Q -> /queue, G C -> /completed)
			const queueSeq = (currentPrefs.shortcuts.nav_queue || '').trim().toUpperCase();
			const completedSeq = (currentPrefs.shortcuts.nav_completed || '').trim().toUpperCase();
			const fullKey = chordPrefix ? `${chordPrefix} ${upperCombo}` : upperCombo;

			if (queueSeq && fullKey === queueSeq) {
				e.preventDefault();
				resetChord();
				goto('/queue');
				return;
			}
			if (completedSeq && fullKey === completedSeq) {
				e.preventDefault();
				resetChord();
				goto('/completed');
				return;
			}

			if (
				!chordPrefix &&
				((queueSeq && queueSeq.startsWith(`${upperCombo} `)) ||
					(completedSeq && completedSeq.startsWith(`${upperCombo} `)))
			) {
				chordPrefix = upperCombo;
				if (chordTimer) clearTimeout(chordTimer);
				chordTimer = setTimeout(resetChord, 900);
			} else {
				resetChord();
			}
		};

		window.addEventListener('urtk-preferences-changed', onPrefsChanged);
		window.addEventListener('storage', onStorage);
		window.addEventListener('keydown', onKeydown);
		mq.addEventListener('change', onSystemChange);

		// Live cross-device sync via Server-Sent Events (pauses while tab is hidden, syncs on focus).
		let es: EventSource | null = null;
		let syncTimer: ReturnType<typeof setTimeout> | null = null;
		let dirtyWhileHidden = false;

		let lastSyncAt = Date.now();
		const triggerLiveSync = () => {
			if (document.visibilityState === 'hidden') {
				dirtyWhileHidden = true;
				return;
			}
			if (syncTimer) clearTimeout(syncTimer);
			syncTimer = setTimeout(() => {
				syncTimer = null;
				lastSyncAt = Date.now();
				void invalidateAll();
			}, 250);
		};

		const onVisibility = () => {
			if (document.visibilityState === 'visible') {
				if (dirtyWhileHidden || Date.now() - lastSyncAt >= 15_000) {
					dirtyWhileHidden = false;
					triggerLiveSync();
				}
			}
		};

		const onFocus = () => {
			if (Date.now() - lastSyncAt >= 15_000) {
				triggerLiveSync();
			}
		};

		if (typeof EventSource !== 'undefined') {
			es = new EventSource('/api/events');
			es.addEventListener('change', (ev) => {
				try {
					const payload = JSON.parse((ev as MessageEvent).data || '{}') as { topic?: string; shipId?: string };
					const p = window.location.pathname;
					if (
						payload.topic === 'config' ||
						payload.topic === 'priority' ||
						payload.topic === 'bulletin' ||
						payload.topic === 'checklist' ||
						((payload.topic === 'queue' || payload.topic === 'completed') &&
							(p === '/' || p.startsWith('/queue') || p.startsWith('/completed'))) ||
						(payload.topic === 'ship' && payload.shipId && p.includes(payload.shipId))
					) {
						triggerLiveSync();
					}
				} catch {
					// ignore malformed event payload
				}
			});
			document.addEventListener('visibilitychange', onVisibility);
			window.addEventListener('focus', onFocus);
		}

		return () => {
			resetChord();
			if (syncTimer) clearTimeout(syncTimer);
			es?.close();
			document.removeEventListener('visibilitychange', onVisibility);
			window.removeEventListener('focus', onFocus);
			window.removeEventListener('urtk-preferences-changed', onPrefsChanged);
			window.removeEventListener('storage', onStorage);
			window.removeEventListener('keydown', onKeydown);
			mq.removeEventListener('change', onSystemChange);
		};
	});
</script>

{@render children()}
{#if data.onboardingCompleted !== false}
	<BottomNavBar bulletinUnread={data.bulletinUnreadCount ?? 0} />
	<OnboardingTour
		customSteps={data.yswsOnboarding?.reviewerSteps ?? []}
		isElevated={Boolean(data.isElevatedReviewer)}
		enabled={data.yswsOnboarding?.enabled ?? true}
		allowSkip={data.yswsOnboarding?.allowSkip ?? true}
		serverCompletedTours={data.serverCompletedTours ?? []}
	/>
{/if}

<style>
	:global(html[data-reduced-motion='true'] *),
	:global(html[data-reduced-motion='true'] *::before),
	:global(html[data-reduced-motion='true'] *::after) {
		animation-duration: 0.01ms !important;
		animation-iteration-count: 1 !important;
		transition-duration: 0.01ms !important;
		scroll-behavior: auto !important;
	}
	:global(html[data-density='compact'] .q-item),
	:global(html[data-density='compact'] .c-item) {
		padding-top: 6px !important;
		padding-bottom: 6px !important;
		min-height: 44px !important;
	}
	:global(html[data-density='compact'] .ov-link-row) {
		padding-top: 6px !important;
		padding-bottom: 6px !important;
	}
	:global(html[data-density='compact'] .q-thumb),
	:global(html[data-density='compact'] .c-thumb) {
		width: 52px !important;
		height: 32px !important;
	}

	/* Shared route View Transitions: keep topbar anchored, gently glide content pane */
	:global(.ov-topbar),
	:global(.q-topbar),
	:global(.c-topbar),
	:global(.b-topbar),
	:global(.st-topbar),
	:global(.cf-topbar),
	:global(.dc-topbar) {
		position: relative;
		z-index: 60;
		view-transition-name: urtk-topbar;
	}
	:global(.st-main),
	:global(.cf-main),
	:global(.dc-main) {
		view-transition-name: urtk-pane;
	}
	:global(::view-transition-group(urtk-topbar)) {
		animation: none;
		z-index: 20;
	}
	:global(::view-transition-old(urtk-topbar)) {
		display: none;
	}
	:global(::view-transition-new(urtk-topbar)) {
		animation: none;
		opacity: 1;
	}
	:global(::view-transition-group(urtk-bottom-nav)) {
		animation: none;
		z-index: 25;
	}
	:global(::view-transition-old(urtk-bottom-nav)) {
		display: none;
	}
	:global(::view-transition-new(urtk-bottom-nav)) {
		animation: none;
		opacity: 1;
	}
	:global(::view-transition-old(root)),
	:global(::view-transition-new(root)) {
		animation-duration: 180ms;
		animation-timing-function: cubic-bezier(0.22, 1, 0.36, 1);
	}
	:global(::view-transition-old(urtk-pane)) {
		animation: urtk-pane-out 130ms cubic-bezier(0.4, 0, 1, 1) both;
	}
	:global(::view-transition-new(urtk-pane)) {
		animation: urtk-pane-in 210ms cubic-bezier(0.22, 1, 0.36, 1) both;
	}
	@keyframes urtk-pane-out {
		from {
			opacity: 1;
			transform: translateY(0);
		}
		to {
			opacity: 0;
			transform: translateY(-4px);
		}
	}
	@keyframes urtk-pane-in {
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
		:global(::view-transition-old(root)),
		:global(::view-transition-new(root)),
		:global(::view-transition-old(urtk-pane)),
		:global(::view-transition-new(urtk-pane)) {
			animation: none !important;
		}
	}
</style>
