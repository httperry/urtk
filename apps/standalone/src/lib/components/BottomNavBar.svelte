<script lang="ts">
	import { onDestroy, onMount, tick } from 'svelte';
	import { goto, preloadData } from '$app/navigation';
	import { page } from '$app/state';

	let { bulletinUnread = 0 }: { bulletinUnread?: number } = $props();

	const ITEMS = [
		{ id: 'home', label: 'Home', href: '/' },
		{ id: 'queue', label: 'Queue', href: '/queue' },
		{ id: 'completed', label: 'Completed', href: '/completed' },
		{ id: 'bulletin', label: 'Bulletin', href: '/bulletin' }
	] as const;

	type NavHref = (typeof ITEMS)[number]['href'];

	let pathname = $derived(page.url.pathname);
	let activeHref = $derived<NavHref | null>(
		pathname === '/'
			? '/'
			: pathname.startsWith('/queue')
				? '/queue'
				: pathname === '/completed' || pathname === '/completed/'
					? '/completed'
					: pathname.startsWith('/bulletin')
						? '/bulletin'
						: null
	);

	let navEl = $state<HTMLElement | null>(null);
	let linkEls = $state<Record<string, HTMLAnchorElement | null>>({});
	let indLeft = $state(0);
	let indWidth = $state(0);
	let indReady = $state(false);
	let animateInd = $state(false);

	// Click-and-drag state
	let dragging = $state(false);
	let dragTargetHref = $state<NavHref | null>(null);
	let dragStartX = 0;
	let dragStartLeft = 0;
	let dragPillW = 0;
	let activePointerId: number | null = null;
	let suppressNextClick = false;
	let suppressTimer: ReturnType<typeof setTimeout> | null = null;
	const DRAG_DEADZONE = 5;

	let visualActiveHref = $derived<NavHref | null>(dragging && dragTargetHref ? dragTargetHref : activeHref);
	const preloadedAt = new Map<string, number>();
	function warmRoute(href: string) {
		if (href === activeHref) return;
		const last = preloadedAt.get(href) ?? 0;
		if (Date.now() - last < 5000) return;
		preloadedAt.set(href, Date.now());
		void preloadData(href).catch(() => preloadedAt.delete(href));
	}

	function getMetrics() {
		if (!navEl) return null;
		const navRect = navEl.getBoundingClientRect();
		const slots = ITEMS.map((item) => {
			const el = linkEls[item.href];
			if (!el) return null;
			const r = el.getBoundingClientRect();
			return {
				href: item.href,
				left: r.left - navRect.left,
				width: r.width,
				center: r.left - navRect.left + r.width / 2
			};
		}).filter((s): s is { href: NavHref; left: number; width: number; center: number } => s !== null);
		if (slots.length === 0) return null;
		return { slots };
	}

	function measure(instant = false) {
		if (!navEl || !activeHref || dragging) return;
		const el = linkEls[activeHref];
		if (!el) return;
		const navRect = navEl.getBoundingClientRect();
		const elRect = el.getBoundingClientRect();
		const nextLeft = elRect.left - navRect.left;
		const nextWidth = elRect.width;
		if (instant || !indReady) {
			animateInd = false;
			indLeft = nextLeft;
			indWidth = nextWidth;
			indReady = true;
			requestAnimationFrame(() => {
				animateInd = true;
			});
		} else {
			animateInd = true;
			indLeft = nextLeft;
			indWidth = nextWidth;
		}
	}

	function onPointerDown(e: PointerEvent) {
		if (e.button !== 0 || !navEl || !activeHref) return;
		const metrics = getMetrics();
		if (!metrics) return;
		const currentSlot = metrics.slots.find((s) => s.href === activeHref) ?? metrics.slots[0];
		activePointerId = e.pointerId;
		dragStartX = e.clientX;
		dragStartLeft = indReady ? indLeft : currentSlot.left;
		dragPillW = indReady ? indWidth : currentSlot.width;
		dragTargetHref = activeHref;
		suppressNextClick = false;
	}

	function onPointerMove(e: PointerEvent) {
		if (activePointerId !== e.pointerId || !navEl) return;
		const dx = e.clientX - dragStartX;
		if (!dragging) {
			if (Math.abs(dx) < DRAG_DEADZONE) return;
			dragging = true;
			suppressNextClick = true;
			try {
				navEl.setPointerCapture(e.pointerId);
			} catch {
				// ignore synthetic pointer events
			}
		}

		const metrics = getMetrics();
		if (!metrics) return;
		const first = metrics.slots[0];
		const last = metrics.slots[metrics.slots.length - 1];
		const minLeft = first.left;
		const maxRight = last.left + last.width;

		// Pick closest slot by pill center
		const tentativeCenter = dragStartLeft + dx + dragPillW / 2;
		let closest = first;
		let bestDist = Infinity;
		for (const slot of metrics.slots) {
			const dist = Math.abs(tentativeCenter - slot.center);
			if (dist < bestDist) {
				bestDist = dist;
				closest = slot;
			}
		}

		const clampedW = closest.width;
		const clampedLeft = Math.max(minLeft, Math.min(maxRight - clampedW, dragStartLeft + dx + (dragPillW - clampedW) / 2));
		animateInd = false;
		indLeft = clampedLeft;
		indWidth = clampedW;
		if (dragTargetHref !== closest.href) {
			dragTargetHref = closest.href;
			warmRoute(closest.href);
		}
	}

	function clearSuppressTimer() {
		if (suppressTimer) {
			clearTimeout(suppressTimer);
			suppressTimer = null;
		}
	}

	function releaseCapture(pointerId: number) {
		if (!navEl) return;
		try {
			navEl.releasePointerCapture(pointerId);
		} catch {
			// ignore
		}
	}

	function cancelDrag(e: PointerEvent) {
		if (activePointerId !== e.pointerId) return;
		const wasDragging = dragging;
		if (wasDragging) releaseCapture(e.pointerId);
		activePointerId = null;
		dragging = false;
		dragTargetHref = null;
		suppressNextClick = false;
		clearSuppressTimer();
		if (wasDragging) measure(false);
	}

	function finishDrag(e: PointerEvent) {
		if (activePointerId !== e.pointerId) return;
		const wasDragging = dragging;
		const target = dragTargetHref;
		if (wasDragging) releaseCapture(e.pointerId);
		activePointerId = null;
		dragging = false;
		dragTargetHref = null;

		if (wasDragging && target) {
			animateInd = true;
			if (target !== activeHref) {
				void goto(target);
			} else {
				measure(false);
			}
			// Clear click suppression right after the browser dispatches click
			clearSuppressTimer();
			suppressTimer = setTimeout(() => {
				suppressTimer = null;
				suppressNextClick = false;
			}, 40);
		}
	}

	function onLinkClick(e: MouseEvent) {
		if (suppressNextClick) {
			e.preventDefault();
			e.stopPropagation();
		}
	}

	$effect(() => {
		const target = activeHref;
		void bulletinUnread;
		if (!target) return;
		tick().then(() => measure(!indReady));
	});

	onMount(() => {
		measure(true);
		const onResize = () => measure(true);
		window.addEventListener('resize', onResize);
		// Warm sibling tab routes once idle so Queue <-> Completed <-> Home feel instant.
		const idleId =
			typeof requestIdleCallback === 'function'
				? requestIdleCallback(() => {
						for (const item of ITEMS) warmRoute(item.href);
					})
				: window.setTimeout(() => {
						for (const item of ITEMS) warmRoute(item.href);
					}, 300);
		return () => {
			window.removeEventListener('resize', onResize);
			if (typeof cancelIdleCallback === 'function') cancelIdleCallback(idleId);
			else window.clearTimeout(idleId);
		};
	});

	onDestroy(() => {
		clearSuppressTimer();
	});
</script>

{#if activeHref}
	<div class="bn-fade" aria-hidden="true"></div>
	<div class="bn-dock">
		<!-- svelte-ignore a11y_no_noninteractive_element_interactions -->
		<nav
			class="bn-bar"
			data-tour="bn-bar"
			class:is-dragging={dragging}
			bind:this={navEl}
			aria-label="Primary workspace pages"
			onpointerdown={onPointerDown}
			onpointermove={onPointerMove}
			onpointerup={finishDrag}
			onpointercancel={cancelDrag}
		>
			{#if indReady}
				<span
					class="bn-pill"
					class:is-anim={animateInd && !dragging}
					class:is-dragging={dragging}
					style="transform: translate3d({indLeft}px, 0, 0); width: {indWidth}px;"
					aria-hidden="true"
				></span>
			{/if}

			{#each ITEMS as item (item.id)}
				{@const active = visualActiveHref === item.href}
				<a
					bind:this={linkEls[item.href]}
					href={item.href}
					data-sveltekit-preload-data="hover"
					draggable="false"
					class="bn-item"
					class:is-active={active}
					aria-current={activeHref === item.href ? 'page' : undefined}
					onpointerenter={() => warmRoute(item.href)}
					onpointerdown={() => warmRoute(item.href)}
					onclick={onLinkClick}
				>
					<span class="bn-ico" aria-hidden="true">
						{#if item.id === 'home'}
							<svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width={active ? '2.2' : '1.9'} stroke-linecap="round" stroke-linejoin="round"><path d="M3 10.5 12 3l9 7.5"/><path d="M5 9.5V20a1 1 0 0 0 1 1h4.5v-6h3v6H18a1 1 0 0 0 1-1V9.5"/></svg>
						{:else if item.id === 'queue'}
							<svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width={active ? '2.2' : '1.9'} stroke-linecap="round" stroke-linejoin="round"><rect x="3" y="4" width="18" height="16" rx="3"/><path d="M3 13h5l2 3h4l2-3h5"/></svg>
						{:else if item.id === 'completed'}
							<svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width={active ? '2.2' : '1.9'} stroke-linecap="round" stroke-linejoin="round"><path d="M22 11.08V12a10 10 0 1 1-5.93-9.14"/><polyline points="22 4 12 14.01 9 11.01"/></svg>
						{:else}
							<svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width={active ? '2.2' : '1.9'} stroke-linecap="round" stroke-linejoin="round"><path d="m3 11 18-5v12L3 14v-3z"/><path d="M11.6 16.8a3 3 0 1 1-5.8-1.6"/></svg>
						{/if}
					</span>
					<span class="bn-lbl">{item.label}</span>
					{#if item.id === 'bulletin' && bulletinUnread > 0}
						<span class="bn-badge" class:is-on-active={active} aria-label="{bulletinUnread} unread">
							{bulletinUnread > 9 ? '9+' : bulletinUnread}
						</span>
					{/if}
				</a>
			{/each}
		</nav>
	</div>
{/if}

<style>
	.bn-fade {
		position: fixed;
		left: 0;
		right: 0;
		bottom: 0;
		height: 78px;
		z-index: 50;
		pointer-events: none;
		background: linear-gradient(
			to top,
			color-mix(in srgb, var(--color-bg, #f7f8fa) 94%, transparent) 0%,
			color-mix(in srgb, var(--color-bg, #f7f8fa) 62%, transparent) 45%,
			transparent 100%
		);
	}
	.bn-dock {
		position: fixed;
		left: 50%;
		bottom: 18px;
		transform: translateX(-50%);
		z-index: 55;
		pointer-events: none;
		view-transition-name: urtk-bottom-nav;
	}
	.bn-bar {
		position: relative;
		display: inline-flex;
		align-items: center;
		gap: 2px;
		padding: 4px;
		border-radius: 999px;
		background: color-mix(in srgb, var(--color-surface, #ffffff) 88%, transparent);
		backdrop-filter: blur(14px) saturate(1.4);
		-webkit-backdrop-filter: blur(14px) saturate(1.4);
		border: 1px solid var(--color-border-strong, #dfdfdf);
		box-shadow: 0 8px 28px rgba(0, 0, 0, 0.1), 0 1px 3px rgba(0, 0, 0, 0.06);
		pointer-events: auto;
		user-select: none;
		-webkit-user-select: none;
		touch-action: pan-y;
		cursor: grab;
	}
	.bn-bar.is-dragging {
		cursor: grabbing;
	}
	:global([data-theme='dark']) .bn-bar {
		background: color-mix(in srgb, var(--color-surface, #161618) 84%, transparent);
		box-shadow: 0 10px 30px rgba(0, 0, 0, 0.45), 0 1px 3px rgba(0, 0, 0, 0.3);
	}
	.bn-pill {
		position: absolute;
		top: 4px;
		bottom: 4px;
		left: 0;
		border-radius: 999px;
		background: var(--color-cta, #111113);
		box-shadow: 0 2px 8px rgba(0, 0, 0, 0.16);
		pointer-events: none;
		z-index: 0;
		will-change: transform;
	}
	.bn-pill.is-anim {
		transition:
			transform 320ms cubic-bezier(0.22, 1, 0.36, 1),
			width 320ms cubic-bezier(0.22, 1, 0.36, 1);
	}
	.bn-pill.is-dragging {
		transition: width 160ms cubic-bezier(0.22, 1, 0.36, 1);
		box-shadow: 0 4px 14px rgba(0, 0, 0, 0.24);
	}
	.bn-item {
		position: relative;
		z-index: 1;
		display: inline-flex;
		align-items: center;
		gap: 7px;
		height: 36px;
		padding: 0 15px;
		border-radius: 999px;
		font-family: var(--font-sans);
		font-size: 13px;
		font-weight: 500;
		color: var(--color-fg-muted, #6b7280);
		text-decoration: none;
		white-space: nowrap;
		cursor: inherit;
		-webkit-user-drag: none;
		transition:
			color 180ms cubic-bezier(0.22, 1, 0.36, 1),
			transform 120ms ease;
	}
	.bn-item:hover:not(.is-active) {
		color: var(--color-fg, #111827);
	}
	.bn-bar:not(.is-dragging) .bn-item:active {
		transform: scale(0.96);
	}
	.bn-item.is-active {
		color: var(--color-on-cta, #ffffff);
		font-weight: 600;
	}
	.bn-ico {
		display: inline-flex;
		align-items: center;
		justify-content: center;
		transition: transform 240ms cubic-bezier(0.22, 1, 0.36, 1);
	}
	.bn-item.is-active .bn-ico {
		transform: scale(1.06);
	}
	.bn-badge {
		display: inline-flex;
		align-items: center;
		justify-content: center;
		min-width: 17px;
		height: 17px;
		padding: 0 5px;
		margin-left: -2px;
		border-radius: 999px;
		background: var(--color-fg, #111113);
		color: var(--color-bg, #ffffff);
		font-size: 10px;
		font-weight: 700;
		line-height: 1;
	}
	.bn-badge.is-on-active {
		background: var(--color-on-cta, #ffffff);
		color: var(--color-cta, #111113);
	}
	@media (max-width: 520px) {
		.bn-dock {
			bottom: 12px;
		}
		.bn-item {
			padding: 0 12px;
			height: 34px;
			font-size: 12.5px;
		}
	}
</style>
