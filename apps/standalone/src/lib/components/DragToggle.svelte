<script lang="ts">
	let {
		checked = $bindable(false),
		ariaLabel = 'Toggle setting',
		onchange
	}: {
		checked: boolean;
		ariaLabel?: string;
		onchange?: (next: boolean) => void;
	} = $props();

	let trackEl = $state<HTMLButtonElement | null>(null);
	let dragging = $state(false);
	let dragMoved = false;
	let startX = 0;
	let dragOffset = $state<number | null>(null);

	const MAX_TRAVEL = 18;

	function setChecked(next: boolean) {
		if (next === checked) return;
		checked = next;
		onchange?.(next);
	}

	function onPointerDown(e: PointerEvent) {
		if (e.button !== 0) return;
		dragging = true;
		dragMoved = false;
		startX = e.clientX;
		dragOffset = checked ? MAX_TRAVEL : 0;
		try {
			(e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
		} catch {
			// ignore synthetic pointer events
		}
	}

	function onPointerMove(e: PointerEvent) {
		if (!dragging) return;
		const dx = e.clientX - startX;
		if (Math.abs(dx) > 3) dragMoved = true;
		const base = checked ? MAX_TRAVEL : 0;
		dragOffset = Math.max(0, Math.min(MAX_TRAVEL, base + dx));
	}

	function onPointerUp(e: PointerEvent) {
		if (!dragging) return;
		dragging = false;
		try {
			(e.currentTarget as HTMLElement).releasePointerCapture(e.pointerId);
		} catch {
			// ignore
		}
		if (dragMoved && dragOffset !== null) {
			setChecked(dragOffset >= MAX_TRAVEL / 2);
		} else {
			setChecked(!checked);
		}
		dragOffset = null;
	}

	function onPointerCancel(e: PointerEvent) {
		if (!dragging) return;
		dragging = false;
		dragMoved = false;
		try {
			(e.currentTarget as HTMLElement).releasePointerCapture(e.pointerId);
		} catch {
			// ignore
		}
		dragOffset = null;
	}

	let knobX = $derived(dragOffset !== null ? dragOffset : checked ? MAX_TRAVEL : 0);
	let visualOn = $derived(knobX >= MAX_TRAVEL / 2);
</script>

<button
	bind:this={trackEl}
	type="button"
	role="switch"
	aria-checked={checked}
	aria-label={ariaLabel}
	class="dt-track"
	class:is-on={visualOn}
	class:is-dragging={dragging}
	onpointerdown={onPointerDown}
	onpointermove={onPointerMove}
	onpointerup={onPointerUp}
	onpointercancel={onPointerCancel}
	onclick={(e) => {
		// Keyboard activation (Enter/Space) triggers click with detail === 0
		if (e.detail === 0) setChecked(!checked);
	}}
>
	<span class="dt-knob" style="transform: translateX({knobX}px)"></span>
</button>

<style>
	.dt-track {
		position: relative;
		width: 42px;
		height: 24px;
		border-radius: 999px;
		border: 1px solid var(--color-border-strong);
		background: var(--color-surface-2);
		padding: 0;
		cursor: grab;
		flex-shrink: 0;
		touch-action: none;
		user-select: none;
		transition: background-color 160ms ease, border-color 160ms ease;
	}
	.dt-track.is-dragging {
		cursor: grabbing;
	}
	.dt-track.is-on {
		background: var(--color-cta);
		border-color: var(--color-cta);
	}
	.dt-knob {
		position: absolute;
		top: 2px;
		left: 2px;
		width: 18px;
		height: 18px;
		border-radius: 50%;
		background: var(--color-surface);
		box-shadow: 0 1px 2px rgba(0, 0, 0, 0.16);
		pointer-events: none;
		transition: transform 180ms cubic-bezier(0.22, 1, 0.36, 1), background-color 160ms ease;
	}
	.dt-track.is-dragging .dt-knob {
		transition: background-color 160ms ease;
	}
	.dt-track.is-on .dt-knob {
		background: var(--color-on-cta);
	}
	.dt-track:focus-visible {
		outline: 2px solid var(--color-cta);
		outline-offset: 2px;
	}
</style>
