<script lang="ts">
	/**
	 * Odometer-style rolling number animation inspired by Bencho (MIT).
	 * Plays a crisp staggered blur-pop rise on first mount and whenever `value` changes.
	 */
	let {
		value,
		staggerMs = 45
	}: {
		value: string | number;
		staggerMs?: number;
	} = $props();

	let text = $derived(String(value));
	let chars = $derived(text.split(''));
	let prevNumeric = $state<number | null>(null);
	let direction = $state<'up' | 'down'>('up');

	$effect(() => {
		const raw = String(value);
		const match = raw.match(/-?\d+(?:\.\d+)?/);
		const n = match ? Number(match[0]) : NaN;
		if (Number.isFinite(n)) {
			if (prevNumeric !== null && n !== prevNumeric) {
				direction = n > prevNumeric ? 'up' : 'down';
			}
			prevNumeric = n;
		}
	});
</script>

<span class="rn-wrap" aria-label={text}>
	{#each chars as ch, i (`${chars.length - i}-${ch}`)}
		{#if /[0-9]/.test(ch)}
			<span class="rn-wheel" aria-hidden="true">
				<span
					class="rn-digit"
					class:is-down={direction === 'down'}
					style="animation-delay: {i * staggerMs}ms"
				>
					{ch}
				</span>
			</span>
		{:else if ch === ' '}
			<span class="rn-sym rn-space" aria-hidden="true">&nbsp;</span>
		{:else}
			<span class="rn-sym" aria-hidden="true">{ch}</span>
		{/if}
	{/each}
</span>

<style>
	.rn-wrap {
		display: inline-flex;
		align-items: baseline;
		font-variant-numeric: tabular-nums;
	}
	.rn-wheel {
		position: relative;
		display: inline-block;
		height: 1.15em;
		line-height: 1.15em;
		overflow: hidden;
		vertical-align: bottom;
	}
	.rn-digit {
		display: block;
		line-height: 1.15em;
		animation: rn-pop-up 480ms cubic-bezier(0.34, 1.45, 0.64, 1) both;
	}
	.rn-digit.is-down {
		animation-name: rn-pop-down;
	}
	.rn-sym {
		display: inline-block;
		line-height: 1.15em;
	}
	@keyframes rn-pop-up {
		from {
			transform: translateY(0.28em);
			opacity: 0;
			filter: blur(2.5px);
		}
		to {
			transform: translateY(0);
			opacity: 1;
			filter: blur(0);
		}
	}
	@keyframes rn-pop-down {
		from {
			transform: translateY(-0.28em);
			opacity: 0;
			filter: blur(2.5px);
		}
		to {
			transform: translateY(0);
			opacity: 1;
			filter: blur(0);
		}
	}
	@media (prefers-reduced-motion: reduce) {
		.rn-digit {
			animation: none;
		}
	}
</style>
