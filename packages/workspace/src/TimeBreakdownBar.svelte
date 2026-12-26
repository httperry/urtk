<script lang="ts">
	import type { HoursSummary } from '@urtk/types';
	import { formatHours } from './format.js';

	let {
		hours,
		approvedHours,
		compact = false,
		trackerColors,
		enabledTrackers
	}: {
		hours?: HoursSummary;
		approvedHours?: number;
		compact?: boolean;
		trackerColors?: Record<string, string>;
		enabledTrackers?: string[];
	} = $props();

	const DEFAULT_SEG_COLORS: Record<string, string> = {
		journal: '#f59e0b',
		code-tracker: '#ec4899',
		external-tracker: '#3b82f6',
		lapses: '#10b981',
		wakatime: '#8b5cf6',
		other: '#94a3b8'
	};

	let segColors = $derived({ ...DEFAULT_SEG_COLORS, ...(trackerColors ?? {}) });
	let segments = $derived.by(() => {
		const raw = hours?.breakdown ?? [];
		if (!enabledTrackers) return raw;
		const allowed = new Set(enabledTrackers);
		return raw.filter((s) => allowed.has(s.kind ?? 'other'));
	});
	let hasBreakdown = $derived((hours?.breakdown?.length ?? 0) > 0);
	let total = $derived(
		hasBreakdown
			? segments.reduce((s, x) => s + x.hours, 0)
			: (hours?.rawHours ?? 0)
	);
	let approvedPct = $derived(
		total > 0 && approvedHours !== undefined
			? Math.max(0, Math.min(100, (approvedHours / total) * 100))
			: 100
	);
</script>

<div class="time-wrap" class:compact>
	<div class="summary-line">
		<span class="total num"><strong>{formatHours(total)}</strong> logged</span>
		{#if approvedHours !== undefined && approvedHours < total}
			<span class="cut-badge num">−{formatHours(total - approvedHours)} cut</span>
		{/if}
	</div>

	<!-- ARI-style segmented time-source bar with subtle cut overlay -->
	<div class="bar-track" role="img" aria-label="Time breakdown across sources">
		{#if segments.length > 0}
			{#each segments as seg (seg.label)}
				{@const pct = total > 0 ? (seg.hours / total) * 100 : 0}
				<div
					class="bar-seg"
					style="width: {pct}%; background: {segColors[seg.kind ?? 'other'] ?? '#94a3b8'}"
					title="{seg.label}: {formatHours(seg.hours)} ({Math.round(pct)}%)"
				></div>
			{/each}
		{:else if total > 0}
			<div class="bar-seg" style="width: 100%; background: var(--color-fg-muted)"></div>
		{/if}

		{#if approvedHours !== undefined && approvedHours < total}
			<div class="cut-marker" style="left: {approvedPct}%" title="Approved cutoff: {formatHours(approvedHours)}"></div>
			<div class="cut-shade" style="width: {100 - approvedPct}%"></div>
		{/if}
	</div>

	{#if segments.length > 0}
		<div class="legend-collapse">
			<ul class="legend">
				{#each segments as seg (seg.label)}
					<li title={seg.note ?? undefined}>
						<span class="swatch" style="background: {segColors[seg.kind ?? 'other'] ?? '#94a3b8'}"></span>
						<span class="leg-name">{seg.label}</span>
						{#if seg.aiHours !== undefined && seg.aiHours > 0}
							<span class="leg-ai num">{formatHours(seg.aiHours)} AI</span>
						{/if}
						<span class="leg-val num">{formatHours(seg.hours)}</span>
					</li>
				{/each}
			</ul>
		</div>
	{/if}
</div>

<style>
	.time-wrap {
		display: flex;
		flex-direction: column;
		gap: 9px;
		transition: gap 220ms var(--ease-smooth);
	}
	.time-wrap.compact:not(:hover) {
		gap: 6px;
	}
	.summary-line {
		display: flex;
		align-items: center;
		justify-content: space-between;
		font-family: var(--font-sans);
		font-size: 12.5px;
		font-weight: 500;
		color: var(--color-fg-muted);
	}
	.total strong {
		font-family: var(--font-display);
		color: var(--color-fg);
		font-weight: 700;
		font-size: 14px;
		letter-spacing: -0.015em;
	}
	.cut-badge {
		padding: 2px 7px;
		border-radius: var(--r-badge);
		background: var(--color-danger-soft);
		color: var(--color-danger-text);
		font-size: 11px;
		font-weight: 600;
	}
	.bar-track {
		position: relative;
		height: 11px;
		border-radius: var(--r-pill);
		overflow: hidden;
		display: flex;
		gap: 2px;
		background: var(--color-surface-2);
		border: 1px solid var(--color-border);
	}
	.bar-seg {
		height: 100%;
		transition: width 320ms var(--ease-smooth);
	}
	.cut-shade {
		position: absolute;
		top: 0;
		right: 0;
		bottom: 0;
		background: repeating-linear-gradient(
			-45deg,
			rgba(15, 17, 21, 0.32),
			rgba(15, 17, 21, 0.32) 3px,
			rgba(255, 255, 255, 0.14) 3px,
			rgba(255, 255, 255, 0.14) 6px
		);
		pointer-events: none;
	}
	.cut-marker {
		position: absolute;
		top: 0;
		bottom: 0;
		width: 2px;
		background: var(--color-fg);
		transform: translateX(-1px);
		pointer-events: none;
		z-index: 2;
	}
	.legend-collapse {
		display: grid;
		grid-template-rows: 1fr;
		opacity: 1;
		transition:
			grid-template-rows 240ms var(--ease-smooth),
			opacity 180ms var(--ease-smooth);
	}
	.time-wrap.compact:not(:hover) .legend-collapse {
		grid-template-rows: 0fr;
		opacity: 0;
		pointer-events: none;
	}
	.legend {
		list-style: none;
		margin: 0;
		padding: 0;
		min-height: 0;
		overflow: hidden;
		display: flex;
		flex-direction: column;
		gap: 7px;
	}
	.legend li {
		display: flex;
		align-items: center;
		gap: 8px;
		font-family: var(--font-sans);
		font-size: 12.5px;
	}
	.swatch {
		width: 8px;
		height: 8px;
		border-radius: 3px;
		flex-shrink: 0;
	}
	.leg-name {
		flex: 1;
		min-width: 0;
		font-weight: 600;
		color: var(--color-fg);
	}
	.leg-val {
		font-size: 12px;
		font-weight: 600;
		color: var(--color-fg-2);
		white-space: nowrap;
	}
	.leg-ai {
		font-size: 10px;
		font-weight: 600;
		padding: 1px 5px;
		border-radius: var(--r-pill);
		background: color-mix(in srgb, #3b82f6 12%, var(--color-surface-2));
		color: #2563eb;
		white-space: nowrap;
	}
	:global([data-theme='dark']) .leg-ai {
		background: color-mix(in srgb, #3b82f6 20%, var(--color-surface-2));
		color: #93c5fd;
	}
</style>
