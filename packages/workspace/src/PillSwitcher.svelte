<script lang="ts">
	import { onDestroy } from 'svelte';

	export interface PillOption {
		id: string;
		label: string;
	}

	let {
		options,
		value = $bindable(),
		ariaLabel = 'Toggle option'
	}: {
		options: PillOption[];
		value: string;
		ariaLabel?: string;
	} = $props();

	let trackEl = $state<HTMLElement | null>(null);
	let ready = $state(false);
	let dragging = $state(false);
	let hoverId = $state<string | null>(null);
	let posLeft = $state(0);
	let posWidth = $state(0);
	let stretchX = $state(1);
	let stretchY = $state(1);

	let dragMoved = false;
	let lastClientX = 0;
	let lastTime = 0;
	let smoothVx = 0;
	let pressStartX = 0;
	let grabOffset = 0;
	let targetLeft = 0;
	let targetWidth = 0;
	let velLeft = 0;
	let velWidth = 0;
	let rafId: number | null = null;
	let measureRafId: number | null = null;
	let dragResetTimer: ReturnType<typeof setTimeout> | null = null;
	let activeDragCleanup: (() => void) | null = null;

	function startSpring() {
		if (rafId !== null) return;
		let prev = performance.now();
		const step = (now: number) => {
			const dt = Math.min(0.032, Math.max(0.004, (now - prev) / 1000));
			prev = now;

			if (dragging) {
				const k = 1 - Math.exp(-22 * dt);
				const prevLeft = posLeft;
				posLeft += (targetLeft - posLeft) * k;
				posWidth += (targetWidth - posWidth) * (1 - Math.exp(-16 * dt));
				const instVx = (posLeft - prevLeft) / dt;
				smoothVx = smoothVx * 0.65 + (instVx / 1000) * 0.35;
				const speed = Math.min(1, Math.abs(instVx) / 560);
				const tx = 1 + speed * 0.14;
				const ty = 1 - speed * 0.1;
				const sk = 1 - Math.exp(-18 * dt);
				stretchX += (tx - stretchX) * sk;
				stretchY += (ty - stretchY) * sk;
				if (trackEl) {
					const inset = 3;
					const extra = Math.max(0, ((stretchX - 1) * posWidth) / 2);
					const minPos = inset + extra;
					const maxPos = Math.max(minPos, trackEl.clientWidth - inset - posWidth - extra);
					posLeft = Math.max(minPos, Math.min(maxPos, posLeft));
				}
				rafId = requestAnimationFrame(step);
				return;
			}

			const stiffness = 300;
			const damping = 22;
			const ax = (targetLeft - posLeft) * stiffness - velLeft * damping;
			velLeft += ax * dt;
			posLeft += velLeft * dt;

			const aw = (targetWidth - posWidth) * stiffness - velWidth * damping;
			velWidth += aw * dt;
			posWidth += velWidth * dt;

			const normSpeed = Math.min(1, Math.abs(velLeft) / 480);
			const tx = 1 + normSpeed * 0.14;
			const ty = 1 - normSpeed * 0.1;
			const sk = 1 - Math.exp(-20 * dt);
			stretchX += (tx - stretchX) * sk;
			stretchY += (ty - stretchY) * sk;

			// Clamp pill (including horizontal scale) strictly inside the track padding
			if (trackEl) {
				const inset = 3;
				const trackW = trackEl.clientWidth;
				const extra = Math.max(0, ((stretchX - 1) * posWidth) / 2);
				const minPos = inset + extra;
				const maxPos = Math.max(minPos, trackW - inset - posWidth - extra);
				if (posLeft < minPos) {
					posLeft = minPos;
					if (velLeft < 0) velLeft = 0;
				} else if (posLeft > maxPos) {
					posLeft = maxPos;
					if (velLeft > 0) velLeft = 0;
				}
			}

			const settled =
				Math.abs(targetLeft - posLeft) < 0.25 &&
				Math.abs(targetWidth - posWidth) < 0.25 &&
				Math.abs(velLeft) < 3 &&
				Math.abs(stretchX - 1) < 0.002;

			if (settled) {
				posLeft = targetLeft;
				posWidth = targetWidth;
				velLeft = 0;
				velWidth = 0;
				stretchX = 1;
				stretchY = 1;
				rafId = null;
				return;
			}
			rafId = requestAnimationFrame(step);
		};
		rafId = requestAnimationFrame(step);
	}

	function measure(animate = false) {
		if (!trackEl) return;
		const active = trackEl.querySelector<HTMLButtonElement>(`button[data-opt-id="${value}"]`);
		if (!active) return;
		const nextLeft = active.offsetLeft;
		const nextWidth = active.offsetWidth;
		ready = true;
		if (!animate) {
			posLeft = nextLeft;
			posWidth = nextWidth;
			targetLeft = nextLeft;
			targetWidth = nextWidth;
		} else {
			targetLeft = nextLeft;
			targetWidth = nextWidth;
			startSpring();
		}
	}

	$effect(() => {
		void value;
		void options;
		if (!dragging) {
			if (measureRafId !== null) cancelAnimationFrame(measureRafId);
			measureRafId = requestAnimationFrame(() => {
				measureRafId = null;
				measure(ready);
			});
		}
	});

	$effect(() => {
		const el = trackEl;
		if (!el || typeof ResizeObserver === 'undefined') return;
		const ro = new ResizeObserver(() => {
			if (!dragging) measure(false);
		});
		ro.observe(el);
		return () => ro.disconnect();
	});

	onDestroy(() => {
		if (rafId !== null) {
			cancelAnimationFrame(rafId);
			rafId = null;
		}
		if (measureRafId !== null) {
			cancelAnimationFrame(measureRafId);
			measureRafId = null;
		}
		if (dragResetTimer !== null) {
			clearTimeout(dragResetTimer);
			dragResetTimer = null;
		}
		activeDragCleanup?.();
		activeDragCleanup = null;
	});

	function select(id: string) {
		if (dragMoved || id === value) return;
		value = id;
		if (trackEl) {
			const btn = trackEl.querySelector<HTMLButtonElement>(`button[data-opt-id="${id}"]`);
			if (btn) {
				targetLeft = btn.offsetLeft;
				targetWidth = btn.offsetWidth;
				ready = true;
				startSpring();
			}
		}
	}

	function onPointerDown(e: PointerEvent) {
		if (e.button !== 0 && e.pointerType === 'mouse') return;
		if (!trackEl) return;
		const buttons = Array.from(trackEl.querySelectorAll<HTMLButtonElement>('button[data-opt-id]'));
		if (buttons.length === 0) return;

		const rect = trackEl.getBoundingClientRect();
		const activeBtn = buttons.find((b) => b.dataset.optId === value) ?? buttons[0];
		const startLeft = ready ? posLeft : activeBtn.offsetLeft;
		const startWidth = ready ? posWidth : activeBtn.offsetWidth;
		const pointerX = e.clientX - rect.left;
		const onPill = pointerX >= startLeft && pointerX <= startLeft + startWidth;

		pressStartX = e.clientX;
		lastClientX = e.clientX;
		lastTime = performance.now();
		smoothVx = 0;
		dragMoved = false;
		dragging = false;
		hoverId = value;
		grabOffset = onPill ? pointerX - startLeft : startWidth / 2;

		const minLeft = 3;
		const maxRight = trackEl.clientWidth - 3;

		const onMove = (ev: PointerEvent) => {
			if (!dragging && Math.abs(ev.clientX - pressStartX) < 4) return;
			if (!dragging) {
				dragging = true;
				dragMoved = true;
				targetLeft = posLeft;
				targetWidth = posWidth;
				startSpring();
			}
			const now = performance.now();
			const dt = Math.max(8, now - lastTime);
			const vx = (ev.clientX - lastClientX) / dt;
			smoothVx = smoothVx * 0.45 + vx * 0.55;
			lastClientX = ev.clientX;
			lastTime = now;

			const relX = ev.clientX - rect.left;
			let hovered = buttons[0];
			let best = Infinity;
			for (const b of buttons) {
				const d = Math.abs(b.offsetLeft + b.offsetWidth / 2 - relX);
				if (d < best) {
					best = d;
					hovered = b;
				}
			}
			hoverId = hovered.dataset.optId ?? null;
			const dw = hovered.offsetWidth;
			targetWidth = dw;
			const rawLeft = relX - grabOffset * (dw / (startWidth || 1));
			targetLeft = Math.max(minLeft, Math.min(maxRight - dw, rawLeft));
		};

		const cleanupListeners = () => {
			window.removeEventListener('pointermove', onMove);
			window.removeEventListener('pointerup', onUp);
			window.removeEventListener('pointercancel', onUp);
			if (activeDragCleanup === cleanupListeners) activeDragCleanup = null;
		};

		const onUp = () => {
			cleanupListeners();
			if (!dragging) {
				hoverId = null;
				return;
			}
			const releaseVx =
				performance.now() - lastTime > 90
					? 0
					: Math.max(-1400, Math.min(1400, smoothVx * 1000));
			const center = targetLeft + targetWidth / 2;
			let target = buttons[0];
			let best = Infinity;
			for (const b of buttons) {
				const d = Math.abs(b.offsetLeft + b.offsetWidth / 2 - center);
				if (d < best) {
					best = d;
					target = b;
				}
			}
			const nextId = target.dataset.optId;
			dragging = false;
			hoverId = null;
			velLeft = releaseVx;
			if (nextId) {
				value = nextId;
				targetLeft = target.offsetLeft;
				targetWidth = target.offsetWidth;
			}
			startSpring();
			if (dragResetTimer !== null) clearTimeout(dragResetTimer);
			dragResetTimer = setTimeout(() => {
				dragResetTimer = null;
				dragMoved = false;
			}, 40);
		};

		activeDragCleanup?.();
		activeDragCleanup = cleanupListeners;
		window.addEventListener('pointermove', onMove);
		window.addEventListener('pointerup', onUp);
		window.addEventListener('pointercancel', onUp);
	}
</script>

<svelte:window onresize={() => { if (!dragging) measure(false); }} />

<!-- svelte-ignore a11y_no_noninteractive_element_interactions -->
<div
	class="ps"
	class:is-dragging={dragging}
	role="tablist"
	tabindex="-1"
	aria-label={ariaLabel}
	bind:this={trackEl}
	onpointerdown={onPointerDown}
>
	{#if ready}
		<span
			class="ps-ind"
			class:dragging
			style="transform: translate3d({posLeft}px, 0, 0) scaleX({stretchX}) scaleY({stretchY}); width: {posWidth}px;"
			aria-hidden="true"
		></span>
	{/if}
	{#each options as opt (opt.id)}
		<button
			type="button"
			role="tab"
			data-opt-id={opt.id}
			aria-selected={value === opt.id}
			class:active={dragging ? hoverId === opt.id : value === opt.id}
			onclick={() => select(opt.id)}
		>
			{opt.label}
		</button>
	{/each}
</div>

<style>
	.ps {
		position: relative;
		display: inline-flex;
		align-items: center;
		align-self: flex-start;
		gap: 2px;
		padding: 3px;
		border-radius: 999px;
		background: var(--color-tray);
		border: 1px solid var(--color-frame-border);
		user-select: none;
		touch-action: none;
		overflow: hidden;
	}
	.ps.is-dragging {
		cursor: grabbing;
	}
	.ps-ind {
		position: absolute;
		top: 3px;
		bottom: 3px;
		left: 0;
		border-radius: 999px;
		background: var(--color-surface);
		box-shadow:
			0 2px 6px rgba(15, 17, 21, 0.08),
			0 0 0 1px rgba(15, 17, 21, 0.05);
		transform-origin: center center;
		pointer-events: none;
		z-index: 0;
		will-change: transform, width;
	}
	:global([data-theme='dark']) .ps-ind {
		background: rgba(255, 255, 255, 0.12);
		box-shadow:
			0 2px 8px rgba(0, 0, 0, 0.52),
			inset 0 1px 0 rgba(255, 255, 255, 0.15);
	}
	.ps-ind.dragging {
		box-shadow:
			0 4px 12px rgba(15, 17, 21, 0.12),
			0 0 0 1px rgba(15, 17, 21, 0.08);
	}
	:global([data-theme='dark']) .ps-ind.dragging {
		background: rgba(255, 255, 255, 0.16);
	}
	.ps button {
		position: relative;
		z-index: 1;
		appearance: none;
		border: 0;
		background: transparent;
		padding: 5px 14px;
		border-radius: 999px;
		font-family: var(--font-display);
		font-size: 12.5px;
		font-weight: 700;
		color: var(--color-fg-muted);
		cursor: pointer;
		white-space: nowrap;
		transition: color 150ms var(--ease-out);
	}
	.ps.is-dragging button {
		cursor: grabbing;
	}
	.ps button:hover,
	.ps button.active {
		color: var(--color-fg);
	}
</style>
