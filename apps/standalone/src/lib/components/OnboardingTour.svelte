<script lang="ts">
	import { onMount } from 'svelte';
	import { page } from '$app/state';
	import {
		loadPreferences,
		markTourCompleted,
		syncCompletedToursFromServer
	} from '$lib/preferences';
	import { safeHref } from '$lib/safe-url';
	import type { YswsReviewerTourStep } from '$lib/ysws-config';

	type TourId = 'overview' | 'queue' | 'review' | 'completed' | 'completed_review' | 'settings';

	interface TourStep {
		selector?: string;
		title: string;
		body: string;
		imageUrl?: string;
		imageAlt?: string;
		kbd?: string;
		pad?: number;
		placement?: 'top' | 'bottom' | 'left' | 'right';
		isCustom?: boolean;
	}

	let {
		customSteps = [],
		isElevated = false,
		enabled = true,
		allowSkip = true,
		serverCompletedTours = []
	}: {
		customSteps?: YswsReviewerTourStep[];
		isElevated?: boolean;
		enabled?: boolean;
		allowSkip?: boolean;
		serverCompletedTours?: string[];
	} = $props();

	const BUILTIN_TOURS: Record<TourId, { label: string; steps: TourStep[] }> = {
		overview: {
			label: 'Overview tour',
			steps: [
				{
					selector: '[data-tour="ov-kpis"]',
					title: 'Backlog at a glance',
					body: 'Track waiting ships, Express returns, median wait time, and flagged submissions live.',
					pad: 8,
					placement: 'bottom'
				},
				{
					selector: '[data-tour="ov-open-queue"]',
					title: 'Jump into the queue',
					body: 'Start reviewing right away — submissions are ordered oldest day first with Express returns on top.',
					pad: 3,
					placement: 'bottom'
				},
				{
					selector: '[data-tour="bn-bar"]',
					title: 'Quick workspace switcher',
					body: 'Click or drag the pill to move instantaneously between Home, Queue, and Completed.',
					kbd: 'G Q · G C',
					pad: 6,
					placement: 'top'
				}
			]
		},
		queue: {
			label: 'Queue tour',
			steps: [
				{
					selector: '[data-tour="q-pass-switcher"]',
					title: '1st & 2nd pass queues',
					body: 'Switch between the main review queue and the second-pass QA queue in one tap or keypress.',
					kbd: '1 · 2',
					pad: 3,
					placement: 'bottom'
				},
				{
					selector: '[data-tour="q-kpis"]',
					title: 'Queue health counters',
					body: 'Monitor waiting count, Express returns, resubmissions, median wait, and high-severity flags.',
					pad: 6,
					placement: 'bottom'
				},
				{
					selector: '[data-tour="q-prio-btn"]',
					title: 'Priority rules',
					body: 'Temporarily pin or boost matching submissions to the top of the queue for the whole team.',
					pad: 3,
					placement: 'bottom'
				},
				{
					selector: '[data-tour="q-toolbar"]',
					title: 'Filter, search & sort',
					body: 'Slice by resubmission status, project type, or search query, then click any ship to open it.',
					kbd: '⌘ ⇧ K',
					pad: 6,
					placement: 'bottom'
				}
			]
		},
		review: {
			label: 'Review tour',
			steps: [
				{
					selector: '[data-tour="rw-tabs"]',
					title: 'Evidence tabs',
					body: 'Flip through Overview, Hardware/CAD, BOM, Diff, Code, Time, and Past Projects without leaving the ship.',
					kbd: 'Alt + 1..7',
					pad: 4,
					placement: 'top'
				},
				{
					selector: '[data-tour="rw-drawer"]',
					title: 'Review rail & Pinboard',
					body: 'Use Decision, Pinboard (highlight text to pin evidence), Checks, Checklist, and Past Reviews side by side.',
					kbd: 'D · P · F · C · H',
					pad: 4,
					placement: 'left'
				},
				{
					selector: '[data-tour="rw-actions"]',
					title: 'Make your call',
					body: 'Approve, Return for changes, Reject via slider, or Return to 1st pass (2nd-pass reviewers).',
					kbd: 'Ctrl + Esc to queue',
					pad: 4,
					placement: 'left'
				}
			]
		},
		completed: {
			label: 'Completed tour',
			steps: [
				{
					selector: '[data-tour="c-kpis"]',
					title: 'Filter by outcome',
					body: 'Click Returned, Approved, Rejected, or Pending 2nd pass to inspect past decisions instantly.',
					pad: 6,
					placement: 'bottom'
				},
				{
					selector: '[data-tour="c-toolbar"]',
					title: 'Search completed reviews',
					body: 'Look up any past ship by maker, project title, or type — click a row to open its read-only record.',
					kbd: '⌘ ⇧ K',
					pad: 6,
					placement: 'bottom'
				}
			]
		},
		completed_review: {
			label: 'Completed review tour',
			steps: [
				{
					selector: '[data-tour="rw-tabs"]',
					title: 'Read-only evidence archive',
					body: 'Finalized reviews preserve every tab, journal entry, and artifact without accidental edits or pinning.',
					kbd: 'Alt + 1..7',
					pad: 4,
					placement: 'top'
				},
				{
					selector: '[data-tour="ro-reopen"]',
					title: 'Edit or reopen latest ship',
					body: '2nd-pass reviewers, POCs, and Organizers can adjust the final decision or send the latest ship back to 1st or 2nd pass.',
					pad: 3,
					placement: 'bottom'
				},
				{
					selector: '[data-tour="rw-drawer"]',
					title: 'Recorded decision & history',
					body: 'Review the saved maker note, justification, time deflation, checks, checklist, and prior ship reviews.',
					pad: 4,
					placement: 'left'
				}
			]
		},
		settings: {
			label: 'Settings tour',
			steps: [
				{
					selector: '[data-tour="st-nav"]',
					title: 'Personalize your workspace',
					body: 'Tune theme, motion, density, default tabs, and shortcuts — and replay this tour anytime under Data & help.',
					pad: 6,
					placement: 'right'
				}
			]
		}
	};

	const DEFAULT_PAD = 6;
	const CARD_W = 320;
	const CARD_W_WITH_IMG = 380;
	const CARD_MARGIN = 16;

	let activeTourId = $state<TourId | null>(null);
	let visibleSteps = $state<TourStep[]>([]);
	let stepIdx = $state(0);
	let targetRect = $state<{ top: number; left: number; width: number; height: number } | null>(null);
	let cardHeight = $state(190);
	let vpW = $state(1280);
	let vpH = $state(720);
	let startTimer: ReturnType<typeof setTimeout> | null = null;
	let retryCount = 0;
	let rafId = 0;

	let currentStep = $derived(visibleSteps[stepIdx] ?? null);
	let safeStepImage = $derived(
		currentStep?.imageUrl ? safeHref(currentStep.imageUrl) : undefined
	);

	function resolveTourForPath(pathname: string): TourId | null {
		if (pathname === '/') return 'overview';
		if (pathname === '/queue' || pathname === '/queue/') return 'queue';
		if (pathname.startsWith('/review/')) return 'review';
		if (pathname === '/completed' || pathname === '/completed/') return 'completed';
		if (pathname.startsWith('/completed/')) return 'completed_review';
		if (pathname.startsWith('/settings')) return 'settings';
		return null;
	}

	function getMergedSteps(tourId: TourId): TourStep[] {
		const builtins = BUILTIN_TOURS[tourId].steps;
		const extras: TourStep[] = customSteps
			.filter((s) => {
				if (s.page !== tourId) return false;
				if (s.audience === 'elevated' && !isElevated) return false;
				if (s.audience === 'first_pass' && isElevated) return false;
				return true;
			})
			.sort((a, b) => (a.order ?? 0) - (b.order ?? 0))
			.map((s) => ({
				selector: s.selector?.trim() || undefined,
				title: s.title,
				body: s.body,
				imageUrl: s.imageUrl,
				imageAlt: s.imageAlt,
				kbd: s.kbd,
				pad: 4,
				placement: s.placement,
				isCustom: true
			}));
		return [...extras, ...builtins];
	}

	function findVisibleElement(selector: string | undefined): HTMLElement | null {
		if (!selector) return null;
		try {
			const el = document.querySelector<HTMLElement>(selector);
			if (!el) return null;
			const r = el.getBoundingClientRect();
			if (r.width < 4 || r.height < 4) return null;
			return el;
		} catch {
			return null;
		}
	}

	function isBlockedByModal(): boolean {
		return Boolean(document.querySelector('.confirm-backdrop, [role="alertdialog"]'));
	}

	function updateRect() {
		if (typeof window === 'undefined' || !currentStep) {
			targetRect = null;
			return;
		}
		vpW = window.innerWidth;
		vpH = window.innerHeight;
		if (!currentStep.selector) {
			targetRect = null;
			return;
		}
		const el = findVisibleElement(currentStep.selector);
		if (!el) {
			targetRect = null;
			return;
		}
		const pad = currentStep.pad ?? DEFAULT_PAD;
		const r = el.getBoundingClientRect();
		targetRect = {
			top: Math.max(0, r.top - pad),
			left: Math.max(0, r.left - pad),
			width: Math.min(vpW, r.width + pad * 2),
			height: Math.min(vpH, r.height + pad * 2)
		};
	}

	function scheduleRectUpdate() {
		if (rafId) cancelAnimationFrame(rafId);
		rafId = requestAnimationFrame(() => {
			rafId = 0;
			updateRect();
		});
	}

	let lastSyncedServerKey = '';
	let userResetAt = 0;

	$effect(() => {
		const ids = serverCompletedTours;
		const key = [...ids].sort().join(',');
		if (key === lastSyncedServerKey) return;
		lastSyncedServerKey = key;
		// Skip immediately re-hydrating stale SSR IDs right after the user clicks "Replay tour".
		if (Date.now() - userResetAt < 4_000) return;
		syncCompletedToursFromServer(ids);
	});

	function isTourCompleted(tourId: TourId): boolean {
		if (loadPreferences().completedTours.includes(tourId)) return true;
		if (Date.now() - userResetAt >= 4_000 && serverCompletedTours.includes(tourId)) return true;
		return false;
	}

	function tryLaunchTour(tourId: TourId, force = false) {
		if (typeof window === 'undefined') return;
		if (!force && (!enabled || isTourCompleted(tourId))) return;
		if (isBlockedByModal()) return;
		const available = getMergedSteps(tourId).filter(
			(s) => !s.selector || findVisibleElement(s.selector) !== null
		);
		if (available.length === 0) {
			// Async routes (e.g. /review/[ship], /completed/[ship]) may still be rendering their skeleton.
			if (retryCount < 20) {
				retryCount++;
				startTimer = setTimeout(() => {
					startTimer = null;
					if (resolveTourForPath(page.url.pathname) === tourId) {
						tryLaunchTour(tourId, force);
					}
				}, 250);
			}
			return;
		}
		retryCount = 0;
		activeTourId = tourId;
		visibleSteps = available;
		stepIdx = 0;
		const firstEl = findVisibleElement(available[0].selector);
		firstEl?.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
		updateRect();
		setTimeout(updateRect, 220);
	}

	function dismiss(markDone = true) {
		if (activeTourId && markDone) {
			markTourCompleted(activeTourId);
		}
		activeTourId = null;
		visibleSteps = [];
		stepIdx = 0;
		targetRect = null;
		retryCount = 0;
	}

	function nextStep() {
		if (stepIdx < visibleSteps.length - 1) {
			stepIdx++;
			const el = findVisibleElement(visibleSteps[stepIdx].selector);
			el?.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
			updateRect();
			setTimeout(updateRect, 220);
		} else {
			dismiss(true);
		}
	}

	function prevStep() {
		if (stepIdx > 0) {
			stepIdx--;
			const el = findVisibleElement(visibleSteps[stepIdx].selector);
			el?.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
			updateRect();
			setTimeout(updateRect, 220);
		}
	}

	let cardStyle = $derived.by(() => {
		const targetW = safeStepImage ? CARD_W_WITH_IMG : CARD_W;
		const w = Math.min(targetW, vpW - CARD_MARGIN * 2);
		const estH = Math.max(160, cardHeight || (safeStepImage ? 340 : 186));
		if (!targetRect || !currentStep) {
			return `width:${w}px;left:${Math.round((vpW - w) / 2)}px;top:${Math.round(Math.max(CARD_MARGIN, (vpH - estH) / 2))}px;`;
		}
		const pref = currentStep.placement ?? 'bottom';
		let top = targetRect.top + targetRect.height + 12;
		let left = targetRect.left + targetRect.width / 2 - w / 2;

		if (pref === 'top') {
			top = targetRect.top - estH - 12;
			if (top < CARD_MARGIN) top = targetRect.top + targetRect.height + 12;
		} else if (pref === 'left') {
			left = targetRect.left - w - 14;
			top = targetRect.top + targetRect.height / 2 - estH / 2;
			if (left < CARD_MARGIN) {
				left = targetRect.left + targetRect.width / 2 - w / 2;
				top = targetRect.top + targetRect.height + 12;
			}
		} else if (pref === 'right') {
			left = targetRect.left + targetRect.width + 14;
			top = targetRect.top + targetRect.height / 2 - estH / 2;
			if (left + w > vpW - CARD_MARGIN) {
				left = targetRect.left + targetRect.width / 2 - w / 2;
				top = targetRect.top + targetRect.height + 12;
			}
		} else if (top + estH > vpH - CARD_MARGIN) {
			top = targetRect.top - estH - 12;
		}

		left = Math.max(CARD_MARGIN, Math.min(vpW - w - CARD_MARGIN, left));
		top = Math.max(CARD_MARGIN, Math.min(vpH - estH - CARD_MARGIN, top));
		return `width:${w}px;left:${Math.round(left)}px;top:${Math.round(top)}px;`;
	});

	$effect(() => {
		if (typeof document === 'undefined') return;
		if (activeTourId) {
			document.documentElement.dataset.tourActive = 'true';
		} else {
			delete document.documentElement.dataset.tourActive;
		}
	});

	$effect(() => {
		const tourId = resolveTourForPath(page.url.pathname);
		if (startTimer) {
			clearTimeout(startTimer);
			startTimer = null;
		}
		retryCount = 0;
		if (!tourId) {
			if (activeTourId) dismiss(false);
			return;
		}
		if (!enabled && activeTourId) {
			dismiss(false);
			return;
		}
		if (activeTourId && activeTourId !== tourId) {
			dismiss(false);
		}
		if (!enabled) return;
		startTimer = setTimeout(() => {
			startTimer = null;
			tryLaunchTour(tourId, false);
		}, 600);
	});

	onMount(() => {
		const onKey = (e: KeyboardEvent) => {
			if (!activeTourId) return;
			// Block ALL app-level keyboard shortcuts (G Q, 1/2, Alt+1..7, Cmd+K, D/P/F/C/H, decision hotkeys, etc.)
			// while a reviewer onboarding tour is active.
			e.stopPropagation();
			e.stopImmediatePropagation();

			if (e.key === 'Escape') {
				e.preventDefault();
				if (allowSkip) dismiss(true);
				return;
			}
			if (e.key === 'ArrowRight') {
				e.preventDefault();
				nextStep();
				return;
			}
			if (e.key === 'ArrowLeft') {
				e.preventDefault();
				prevStep();
				return;
			}
			if (e.key === 'Enter') {
				const tag = (e.target as HTMLElement | null)?.tagName;
				if (tag === 'BUTTON') return;
				e.preventDefault();
				nextStep();
				return;
			}
			// Prevent background scrolling keys while keeping Tab and browser chrome combos untouched.
			if (e.key === ' ' || e.key === 'ArrowUp' || e.key === 'ArrowDown' || e.key === 'PageUp' || e.key === 'PageDown') {
				e.preventDefault();
			}
		};
		const onStartEvent = () => {
			userResetAt = Date.now();
			const tourId = resolveTourForPath(page.url.pathname);
			if (tourId) {
				retryCount = 0;
				setTimeout(() => tryLaunchTour(tourId, true), 180);
			}
		};
		window.addEventListener('keydown', onKey, true);
		window.addEventListener('resize', scheduleRectUpdate);
		window.addEventListener('scroll', scheduleRectUpdate, true);
		window.addEventListener('urtk-start-tour', onStartEvent);
		return () => {
			if (startTimer) clearTimeout(startTimer);
			if (rafId) cancelAnimationFrame(rafId);
			delete document.documentElement.dataset.tourActive;
			window.removeEventListener('keydown', onKey, true);
			window.removeEventListener('resize', scheduleRectUpdate);
			window.removeEventListener('scroll', scheduleRectUpdate, true);
			window.removeEventListener('urtk-start-tour', onStartEvent);
		};
	});
</script>

{#if activeTourId && currentStep}
	<div class="ot-layer" role="dialog" aria-modal="true" aria-label={BUILTIN_TOURS[activeTourId].label}>
		{#if allowSkip}
			<button type="button" class="ot-backdrop-btn" aria-label="Skip tour" onclick={() => dismiss(true)}></button>
		{:else}
			<div class="ot-backdrop-btn is-locked" aria-hidden="true"></div>
		{/if}
		<svg class="ot-mask-svg" width={vpW} height={vpH} aria-hidden="true">
			<defs>
				<mask id="urtk-tour-cutout">
					<rect x="0" y="0" width={vpW} height={vpH} fill="#fff" />
					{#if targetRect}
						<rect
							x={targetRect.left}
							y={targetRect.top}
							width={targetRect.width}
							height={targetRect.height}
							rx="10"
							fill="#000"
						/>
					{/if}
				</mask>
			</defs>
			<rect x="0" y="0" width={vpW} height={vpH} fill="rgba(9, 9, 11, 0.52)" mask="url(#urtk-tour-cutout)" />
		</svg>

		{#if targetRect}
			<div
				class="ot-ring"
				style="top:{targetRect.top}px;left:{targetRect.left}px;width:{targetRect.width}px;height:{targetRect.height}px;"
				aria-hidden="true"
			></div>
		{/if}

		<div class="ot-card" style={cardStyle} bind:offsetHeight={cardHeight}>
			<div class="ot-head">
				<div class="ot-head-left">
					<span class="ot-step-pill num">{stepIdx + 1} / {visibleSteps.length}</span>
					{#if currentStep.isCustom}
						<span class="ot-team-pill">Program guide</span>
					{/if}
				</div>
				{#if allowSkip}
					<button type="button" class="ot-skip" onclick={() => dismiss(true)}>Skip tour</button>
				{/if}
			</div>

			{#if safeStepImage}
				<div class="ot-img-wrap">
					<img
						class="ot-img"
						src={safeStepImage}
						alt={currentStep.imageAlt || currentStep.title}
						onload={scheduleRectUpdate}
					/>
				</div>
			{/if}

			<h3>{currentStep.title}</h3>
			<p>{currentStep.body}</p>

			{#if currentStep.kbd}
				<div class="ot-kbd-row">
					<span class="ot-kbd">{currentStep.kbd}</span>
				</div>
			{/if}

			<div class="ot-foot">
				<div class="ot-dots" aria-hidden="true">
					{#each visibleSteps as _, i (i)}
						<span class="ot-dot" class:is-active={i === stepIdx}></span>
					{/each}
				</div>
				<div class="ot-btns">
					{#if stepIdx > 0}
						<button type="button" class="ot-btn" onclick={prevStep}>Back</button>
					{/if}
					<button type="button" class="ot-btn-primary" onclick={nextStep}>
						{stepIdx === visibleSteps.length - 1 ? 'Got it' : 'Next'}
					</button>
				</div>
			</div>
		</div>
	</div>
{/if}

<style>
	.ot-layer {
		position: fixed;
		inset: 0;
		z-index: 200;
		pointer-events: auto;
	}
	.ot-backdrop-btn {
		position: fixed;
		inset: 0;
		border: 0;
		background: transparent;
		padding: 0;
		margin: 0;
		cursor: pointer;
	}
	.ot-backdrop-btn.is-locked {
		cursor: default;
	}
	.ot-mask-svg {
		position: fixed;
		inset: 0;
		width: 100vw;
		height: 100vh;
		display: block;
		pointer-events: none;
	}
	.ot-ring {
		position: fixed;
		border-radius: 10px;
		border: 2px solid color-mix(in srgb, var(--color-cta, #111113) 85%, #ffffff);
		box-shadow: 0 0 0 3px rgba(255, 255, 255, 0.14);
		pointer-events: none;
		transition:
			top 220ms cubic-bezier(0.22, 1, 0.36, 1),
			left 220ms cubic-bezier(0.22, 1, 0.36, 1),
			width 220ms cubic-bezier(0.22, 1, 0.36, 1),
			height 220ms cubic-bezier(0.22, 1, 0.36, 1);
	}
	.ot-card {
		position: fixed;
		background: var(--color-surface, #ffffff);
		color: var(--color-fg, #111827);
		border: 1px solid var(--color-border-strong, #d4d4d8);
		border-radius: 14px;
		padding: 14px 15px;
		box-shadow: 0 18px 44px rgba(0, 0, 0, 0.28);
		display: flex;
		flex-direction: column;
		gap: 8px;
		z-index: 201;
		font-family: var(--font-sans);
		transition:
			top 220ms cubic-bezier(0.22, 1, 0.36, 1),
			left 220ms cubic-bezier(0.22, 1, 0.36, 1);
	}
	.ot-head {
		display: flex;
		align-items: center;
		justify-content: space-between;
		gap: 8px;
	}
	.ot-head-left {
		display: flex;
		align-items: center;
		gap: 6px;
	}
	.ot-step-pill,
	.ot-team-pill {
		font-size: 10.5px;
		font-weight: 700;
		padding: 2px 7px;
		border-radius: 999px;
		background: var(--color-surface-2, #f4f4f5);
		color: var(--color-fg-muted, #71717a);
	}
	.ot-team-pill {
		background: var(--color-info-soft, #eef2ff);
		color: var(--color-info-text, #4338ca);
	}
	.ot-img-wrap {
		border-radius: 10px;
		overflow: hidden;
		border: 1px solid var(--color-border, #e4e4e7);
		background: var(--color-surface-2, #f4f4f5);
		max-height: 200px;
		display: grid;
		place-items: center;
	}
	.ot-img {
		width: 100%;
		max-height: 200px;
		object-fit: cover;
		display: block;
	}
	.ot-skip {
		border: 0;
		background: transparent;
		font-size: 11.5px;
		font-weight: 500;
		color: var(--color-fg-muted, #71717a);
		cursor: pointer;
		padding: 2px 4px;
		border-radius: 6px;
	}
	.ot-skip:hover {
		color: var(--color-fg, #111827);
	}
	.ot-card h3 {
		margin: 0;
		font-family: var(--font-display);
		font-size: 14.5px;
		font-weight: 700;
		letter-spacing: -0.015em;
	}
	.ot-card p {
		margin: 0;
		font-size: 12.5px;
		line-height: 1.48;
		color: var(--color-fg-muted, #52525b);
		white-space: pre-line;
	}
	.ot-kbd-row {
		display: flex;
	}
	.ot-kbd {
		font-family: var(--font-mono);
		font-size: 10.5px;
		font-weight: 600;
		padding: 2px 7px;
		border-radius: 6px;
		background: var(--color-surface-2, #f4f4f5);
		border: 1px solid var(--color-border-strong, #e4e4e7);
		color: var(--color-fg-muted, #52525b);
	}
	.ot-foot {
		margin-top: 4px;
		display: flex;
		align-items: center;
		justify-content: space-between;
		gap: 10px;
	}
	.ot-dots {
		display: flex;
		gap: 5px;
	}
	.ot-dot {
		width: 6px;
		height: 6px;
		border-radius: 999px;
		background: var(--color-border-strong, #d4d4d8);
	}
	.ot-dot.is-active {
		width: 16px;
		background: var(--color-cta, #111113);
	}
	.ot-btns {
		display: flex;
		gap: 6px;
	}
	.ot-btn,
	.ot-btn-primary {
		height: 28px;
		padding: 0 12px;
		border-radius: 999px;
		font-size: 12px;
		font-weight: 600;
		cursor: pointer;
		border: 1px solid transparent;
	}
	.ot-btn {
		background: var(--color-surface-2, #f4f4f5);
		border-color: var(--color-border, #e4e4e7);
		color: var(--color-fg, #111827);
	}
	.ot-btn-primary {
		background: var(--color-cta, #111113);
		color: var(--color-on-cta, #ffffff);
	}
	@media (prefers-reduced-motion: reduce) {
		.ot-ring,
		.ot-card {
			transition: none;
		}
	}
</style>
