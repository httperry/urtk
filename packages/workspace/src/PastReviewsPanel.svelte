<script lang="ts">
	import type { PastReviewEntry } from '@urtk/types';
	import ArrowUUpLeft from 'phosphor-svelte/lib/ArrowUUpLeft';
	import CaretRight from 'phosphor-svelte/lib/CaretRight';
	import CheckCircle from 'phosphor-svelte/lib/CheckCircle';
	import ClockCounterClockwise from 'phosphor-svelte/lib/ClockCounterClockwise';
	import Warning from 'phosphor-svelte/lib/Warning';
	import { formatHours } from './format.js';

	let {
		reviews = [],
		onSelect
	}: {
		reviews?: PastReviewEntry[];
		onSelect?: (review: PastReviewEntry) => void;
	} = $props();

	function labelFor(r: PastReviewEntry): string {
		if (r.pass === 'sent_back') return 'To 1st pass';
		if (r.outcome === 'approved') return 'Approved';
		if (r.outcome === 'approved_with_hours_cut') return 'Hours cut';
		if (r.outcome === 'changes_requested') return 'Returned';
		return 'Rejected';
	}

	function passLabel(pass?: PastReviewEntry['pass']): string | null {
		if (pass === 'first_pass') return '1st pass';
		if (pass === 'second_pass') return '2nd pass';
		return null;
	}

	function toneFor(r: PastReviewEntry): 'ok' | 'warn' | 'fail' | 'info' {
		if (r.pass === 'sent_back') return 'info';
		if (r.outcome === 'approved') return 'ok';
		if (r.outcome === 'approved_with_hours_cut' || r.outcome === 'changes_requested') return 'warn';
		return 'fail';
	}

	function initialsFor(name: string): string {
		const parts = name.trim().split(/\s+/).filter(Boolean);
		if (parts.length === 0) return '?';
		if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
		return `${parts[0][0]}${parts[parts.length - 1][0]}`.toUpperCase();
	}

	function avatarHue(name: string): number {
		let h = 0;
		for (let i = 0; i < name.length; i++) h = (h * 31 + name.charCodeAt(i)) % 360;
		return h;
	}

	function formatShortDate(iso: string): string {
		const d = new Date(iso);
		if (Number.isNaN(d.getTime())) return iso.slice(0, 10);
		return d.toLocaleDateString('en-US', { month: 'short', day: 'numeric' });
	}
</script>

{#if reviews.length === 0}
	<div class="empty">
		<div class="empty-ico">
			<ClockCounterClockwise size={18} weight="duotone" />
		</div>
		<p class="empty-title">First review round</p>
		<p class="empty-sub">Earlier review decisions for this project will appear here.</p>
	</div>
{:else}
	<div class="timeline">
		{#each reviews as r (r.id)}
			{@const tone = toneFor(r)}
			<div class="tl-item">
				<div class="tl-rail" aria-hidden="true">
					<span class="tl-line top"></span>
					<span class="tl-node {tone}">
						{#if tone === 'ok'}
							<CheckCircle size={12} weight="fill" />
						{:else if tone === 'info' || r.outcome === 'changes_requested'}
							<ArrowUUpLeft size={11} weight="bold" />
						{:else}
							<Warning size={12} weight="fill" />
						{/if}
					</span>
					<span class="tl-line bottom"></span>
				</div>

				<button
					type="button"
					class="tl-card"
					onclick={() => onSelect?.(r)}
					aria-label="View review by {r.reviewerName}, {labelFor(r)}"
				>
					<span
						class="avatar"
						style="--hue: {avatarHue(r.reviewerName)}"
						aria-hidden="true"
					>
						{initialsFor(r.reviewerName)}
					</span>

					<span class="card-copy">
						<span class="row-top">
							<span class="reviewer">{r.reviewerName}</span>
							<span class="badge {tone}">{labelFor(r)}</span>
						</span>
						<span class="sub">
							{#if r.projectVersion !== undefined}v{r.projectVersion}{:else}Ship #{r.shipNumber}{/if}{#if passLabel(r.pass)} · {passLabel(r.pass)}{/if} · {formatShortDate(r.reviewedAt)}
							{#if r.outcome === 'approved_with_hours_cut' && r.loggedHours !== undefined && r.approvedHours !== undefined && r.loggedHours > r.approvedHours}
								· <span class="cut">−{formatHours(r.loggedHours - r.approvedHours)}</span>
							{/if}
						</span>
					</span>

					<span class="chev" aria-hidden="true">
						<CaretRight size={13} weight="bold" />
					</span>
				</button>
			</div>
		{/each}
	</div>
{/if}

<style>
	.empty {
		padding: 28px 16px;
		text-align: center;
		color: var(--color-fg-muted);
		display: flex;
		flex-direction: column;
		align-items: center;
		gap: 6px;
		background: var(--color-tray);
		border: 1px solid var(--color-border);
		border-radius: var(--r-tray);
	}
	.empty-ico {
		width: 34px;
		height: 34px;
		border-radius: 10px;
		background: var(--color-surface);
		border: 1px solid var(--color-border);
		display: grid;
		place-items: center;
		margin-bottom: 2px;
	}
	.empty-title {
		margin: 0;
		font-family: var(--font-display);
		font-size: 13.5px;
		font-weight: 700;
		color: var(--color-fg);
	}
	.empty-sub {
		margin: 0;
		font-size: 12px;
		line-height: 1.45;
	}

	/* GitHub-style vertical timeline */
	.timeline {
		display: flex;
		flex-direction: column;
		padding: 4px 2px 12px 2px;
	}
	.tl-item {
		display: grid;
		grid-template-columns: 28px minmax(0, 1fr);
		gap: 10px;
		align-items: stretch;
	}
	.tl-rail {
		display: flex;
		flex-direction: column;
		align-items: center;
	}
	.tl-line {
		width: 2px;
		background: var(--color-frame-border);
		flex-shrink: 0;
	}
	.tl-line.top {
		height: 16px;
	}
	.tl-item:first-child .tl-line.top {
		background: transparent;
	}
	.tl-line.bottom {
		flex: 1;
		min-height: 12px;
	}
	.tl-item:last-child .tl-line.bottom {
		background: transparent;
	}
	.tl-node {
		width: 24px;
		height: 24px;
		border-radius: 50%;
		display: grid;
		place-items: center;
		flex-shrink: 0;
		border: 2px solid var(--color-surface);
	}
	.tl-node.ok {
		background: var(--color-ok-soft);
		color: #15803d;
	}
	.tl-node.warn {
		background: var(--color-warn-soft);
		color: #b45309;
	}
	.tl-node.fail {
		background: var(--color-danger-soft);
		color: #be123c;
	}
	.tl-node.info {
		background: rgba(59, 130, 246, 0.14);
		color: #1d4ed8;
	}
	:global([data-theme='dark']) .tl-node.ok {
		color: #4ade80;
	}
	:global([data-theme='dark']) .tl-node.warn {
		color: #fbbf24;
	}
	:global([data-theme='dark']) .tl-node.fail {
		color: #fb7185;
	}
	:global([data-theme='dark']) .tl-node.info {
		background: rgba(59, 130, 246, 0.22);
		color: #93c5fd;
	}

	/* Compact clickable review card button */
	.tl-card {
		appearance: none;
		width: 100%;
		text-align: left;
		display: flex;
		align-items: center;
		gap: 10px;
		padding: 10px 11px;
		margin-bottom: 10px;
		background: var(--color-tray);
		border: 1px solid var(--color-frame-border);
		border-radius: var(--r-card);
		cursor: pointer;
		color: inherit;
		font-family: inherit;
		transition:
			background-color 140ms var(--ease-out),
			border-color 140ms var(--ease-out);
	}
	.tl-item:last-child .tl-card {
		margin-bottom: 0;
	}
	.tl-card:hover {
		background: var(--color-surface);
		border-color: var(--color-fg-faint);
	}
	.tl-card:active {
		background: var(--color-surface-2);
	}
	.tl-card:focus-visible {
		outline: 2px solid var(--color-accent);
		outline-offset: 2px;
	}

	.avatar {
		width: 30px;
		height: 30px;
		border-radius: 50%;
		background: hsl(var(--hue, 210) 58% 88%);
		color: hsl(var(--hue, 210) 52% 28%);
		font-family: var(--font-display);
		font-size: 11px;
		font-weight: 800;
		display: grid;
		place-items: center;
		flex-shrink: 0;
		border: 1px solid rgba(15, 17, 21, 0.08);
	}
	:global([data-theme='dark']) .avatar {
		background: hsl(var(--hue, 210) 40% 24%);
		color: hsl(var(--hue, 210) 70% 82%);
		border-color: rgba(255, 255, 255, 0.12);
	}
	.card-copy {
		flex: 1;
		min-width: 0;
		display: flex;
		flex-direction: column;
		gap: 3px;
	}
	.row-top {
		display: flex;
		align-items: center;
		justify-content: space-between;
		gap: 8px;
		min-width: 0;
	}
	.reviewer {
		font-family: var(--font-display);
		font-size: 13px;
		font-weight: 700;
		color: var(--color-fg);
		white-space: nowrap;
		overflow: hidden;
		text-overflow: ellipsis;
		min-width: 0;
	}
	.sub {
		font-size: 11.5px;
		color: var(--color-fg-muted);
		white-space: nowrap;
		overflow: hidden;
		text-overflow: ellipsis;
	}
	.cut {
		color: var(--color-warn-text);
		font-weight: 600;
	}
	.badge {
		padding: 2px 8px;
		border-radius: var(--r-pill);
		font-family: var(--font-display);
		font-size: 10.5px;
		font-weight: 700;
		white-space: nowrap;
		flex-shrink: 0;
	}
	.badge.ok {
		background: var(--color-ok-soft);
		color: var(--color-ok-text);
	}
	.badge.warn {
		background: var(--color-warn-soft);
		color: var(--color-warn-text);
	}
	.badge.fail {
		background: var(--color-danger-soft);
		color: var(--color-danger-text);
	}
	.badge.info {
		background: rgba(59, 130, 246, 0.14);
		color: #1d4ed8;
	}
	:global([data-theme='dark']) .badge.info {
		background: rgba(59, 130, 246, 0.22);
		color: #93c5fd;
	}
	.chev {
		color: var(--color-fg-faint);
		display: grid;
		place-items: center;
		flex-shrink: 0;
		transition: color 140ms var(--ease-out);
	}
	.tl-card:hover .chev {
		color: var(--color-fg-muted);
	}
</style>
