<script lang="ts">
	export interface SegmentOption {
		id: string;
		label: string;
	}

	let {
		options,
		value = $bindable(),
		ariaLabel = 'Choose option',
		onchange
	}: {
		options: SegmentOption[];
		value: string;
		ariaLabel?: string;
		onchange?: (next: string) => void;
	} = $props();

	let trackEl = $state<HTMLDivElement | null>(null);
	let dragging = $state(false);
	let thumbLeft = $state(0);
	let thumbWidth = $state(0);
	let ready = $state(false);
	let dragMoved = false;
	let startX = 0;
	let grabOffset = 0;

	function measureActive() {
		if (!trackEl) return;
		const idx = Math.max(0, options.findIndex((o) => o.id === value));
		const btn = trackEl.querySelectorAll<HTMLButtonElement>('.ds-opt')[idx];
		if (!btn) return;
		thumbLeft = btn.offsetLeft;
		thumbWidth = btn.offsetWidth;
		ready = true;
	}

	$effect(() => {
		void value;
		void options.length;
		if (!dragging) measureActive();
	});

	function selectId(id: string) {
		if (id === value) return;
		value = id;
		onchange?.(id);
	}

	function pickIndexAt(clientX: number): number {
		if (!trackEl) return 0;
		const rect = trackEl.getBoundingClientRect();
		const relX = clientX - rect.left;
		const btns = [...trackEl.querySelectorAll<HTMLButtonElement>('.ds-opt')];
		let best = 0;
		let bestDist = Infinity;
		btns.forEach((btn, i) => {
			const center = btn.offsetLeft + btn.offsetWidth / 2;
			const d = Math.abs(relX - center);
			if (d < bestDist) {
				bestDist = d;
				best = i;
			}
		});
		return best;
	}

	function onPointerDown(e: PointerEvent) {
		if (!trackEl || e.button !== 0) return;
		const rect = trackEl.getBoundingClientRect();
		const relX = e.clientX - rect.left;
		dragging = true;
		dragMoved = false;
		startX = e.clientX;
		const insideThumb = relX >= thumbLeft && relX <= thumbLeft + thumbWidth;
		grabOffset = insideThumb ? relX - thumbLeft : thumbWidth / 2;
		try {
			(e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
		} catch {
			// ignore synthetic pointer events
		}
	}

	function onPointerMove(e: PointerEvent) {
		if (!dragging || !trackEl) return;
		if (Math.abs(e.clientX - startX) > 4) dragMoved = true;
		const rect = trackEl.getBoundingClientRect();
		const relX = e.clientX - rect.left;
		const minL = 3;
		const maxL = Math.max(minL, trackEl.clientWidth - thumbWidth - 3);
		thumbLeft = Math.max(minL, Math.min(maxL, relX - grabOffset));

		const liveIdx = pickIndexAt(e.clientX);
		const liveOpt = options[liveIdx];
		if (liveOpt) {
			const btn = trackEl.querySelectorAll<HTMLButtonElement>('.ds-opt')[liveIdx];
			if (btn) thumbWidth = btn.offsetWidth;
		}
	}

	function onPointerUp(e: PointerEvent) {
		if (!dragging) return;
		dragging = false;
		try {
			(e.currentTarget as HTMLElement).releasePointerCapture(e.pointerId);
		} catch {
			// ignore
		}
		const idx = pickIndexAt(e.clientX);
		const chosen = options[idx];
		if (chosen) selectId(chosen.id);
		measureActive();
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
		measureActive();
	}
</script>

<div
	bind:this={trackEl}
	class="ds-track"
	class:is-dragging={dragging}
	role="radiogroup"
	aria-label={ariaLabel}
	tabindex="-1"
	onpointerdown={onPointerDown}
	onpointermove={onPointerMove}
	onpointerup={onPointerUp}
	onpointercancel={onPointerCancel}
>
	{#if ready}
		<span
			class="ds-thumb"
			aria-hidden="true"
			style="width: {thumbWidth}px; transform: translateX({thumbLeft}px)"
		></span>
	{/if}
	{#each options as opt (opt.id)}
		<button
			type="button"
			role="radio"
			aria-checked={value === opt.id}
			class="ds-opt"
			class:is-active={value === opt.id}
			onclick={(e) => {
				if (dragMoved) {
					e.preventDefault();
					return;
				}
				selectId(opt.id);
			}}
		>
			{opt.label}
		</button>
	{/each}
</div>

<style>
	.ds-track {
		position: relative;
		display: inline-flex;
		align-items: center;
		padding: 3px;
		border-radius: 999px;
		background: var(--color-surface-2);
		border: 1px solid var(--color-border-strong);
		user-select: none;
		-webkit-user-select: none;
		touch-action: none;
		cursor: grab;
		flex-shrink: 0;
	}
	.ds-track.is-dragging {
		cursor: grabbing;
	}
	.ds-thumb {
		position: absolute;
		top: 3px;
		bottom: 3px;
		left: 0;
		border-radius: 999px;
		background: var(--color-surface);
		border: 1px solid var(--color-border);
		box-shadow: 0 1px 2px rgba(0, 0, 0, 0.06);
		pointer-events: none;
		transition:
			transform 210ms cubic-bezier(0.22, 1, 0.36, 1),
			width 210ms cubic-bezier(0.22, 1, 0.36, 1);
	}
	.ds-track.is-dragging .ds-thumb {
		transition: none;
	}
	.ds-opt {
		position: relative;
		z-index: 1;
		border: 0;
		background: transparent;
		height: 26px;
		padding: 0 12px;
		border-radius: 999px;
		font-family: var(--font-sans);
		font-size: 11.5px;
		font-weight: 600;
		color: var(--color-fg-muted);
		cursor: inherit;
		white-space: nowrap;
		transition: color 140ms ease;
	}
	.ds-opt.is-active {
		color: var(--color-fg);
	}
	.ds-opt:focus-visible {
		outline: 2px solid var(--color-cta);
		outline-offset: 1px;
	}
</style>
