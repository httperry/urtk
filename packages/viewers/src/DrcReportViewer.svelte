<script lang="ts">
	import type { DrcViolation } from '@urtk/types';

	let {
		title,
		report
	}: {
		title: string;
		report?: {
			tool: string;
			passed: boolean;
			errors: number;
			warnings: number;
			violations: DrcViolation[];
		};
	} = $props();
</script>

<section class="tray">
	<header class="tray-head">
		<span class="mono-label">{title}</span>
		{#if report}
			<div class="head-right">
				<span class="counts num">{report.errors} err · {report.warnings} warn</span>
				<span class="badge" class:ok={report.passed} class:warn={!report.passed && report.errors === 0} class:fail={report.errors > 0}>
					{report.passed ? 'Passed' : report.errors > 0 ? 'Failed' : 'Warnings'}
				</span>
			</div>
		{/if}
	</header>

	<div class="inner">
		{#if !report}
			<div class="empty">No {title} report yet.</div>
		{:else if report.violations.length === 0}
			<div class="empty ok">
				<span class="dot"></span>
				Zero violations reported · <span class="mono">{report.tool}</span>
			</div>
		{:else}
			<ul>
				{#each report.violations as v, idx (idx)}
					<li>
						<span class="sev-dot {v.severity}"></span>
						<div class="body">
							<div class="msg">
								<code class="code-tag">{v.code}</code>
								<span>{v.message}</span>
							</div>
							{#if v.location}<div class="loc">{v.location}</div>{/if}
						</div>
					</li>
				{/each}
			</ul>
		{/if}
	</div>
</section>

<style>
	.tray {
		background: var(--color-tray);
		border: 1px solid var(--color-border);
		border-radius: var(--r-tray);
		padding: 6px;
		display: flex;
		flex-direction: column;
	}
	.tray-head {
		display: flex;
		align-items: center;
		justify-content: space-between;
		gap: 8px;
		padding: 6px 10px 8px;
	}
	.mono-label {
		font-family: var(--font-mono);
		font-size: 11px;
		font-weight: 500;
		color: var(--color-fg-muted);
	}
	.head-right {
		display: flex;
		align-items: center;
		gap: 8px;
	}
	.counts {
		font-family: var(--font-mono);
		font-size: 10.5px;
		color: var(--color-fg-faint);
	}
	.badge {
		padding: 2px 7px;
		border-radius: var(--r-badge);
		font-size: 11px;
		font-weight: 500;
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
	.inner {
		background: var(--color-surface);
		border: 1px solid var(--color-border);
		border-radius: var(--r-card);
		overflow: hidden;
		flex: 1;
	}
	ul {
		list-style: none;
		margin: 0;
		padding: 0;
	}
	li {
		display: flex;
		align-items: flex-start;
		gap: 10px;
		padding: 10px 12px;
		border-bottom: 1px solid var(--color-border);
		font-size: 12.5px;
	}
	li:last-child {
		border-bottom: 0;
	}
	.sev-dot {
		width: 7px;
		height: 7px;
		border-radius: 50%;
		margin-top: 6px;
		flex-shrink: 0;
	}
	.sev-dot.error {
		background: var(--color-danger-dot);
		box-shadow: 0 0 0 3px var(--color-danger-halo);
	}
	.sev-dot.warning {
		background: var(--color-warn-dot);
		box-shadow: 0 0 0 3px var(--color-warn-halo);
	}
	.sev-dot.info {
		background: var(--color-info-dot);
		box-shadow: 0 0 0 3px var(--color-info-halo);
	}
	.msg {
		display: flex;
		flex-wrap: wrap;
		gap: 6px;
		align-items: baseline;
		color: var(--color-fg);
		line-height: 1.45;
	}
	.code-tag {
		font-family: var(--font-mono);
		font-size: 11px;
		padding: 1px 5px;
		border-radius: 4px;
		background: var(--color-surface-2);
		color: var(--color-fg-2);
	}
	.loc {
		font-family: var(--font-mono);
		font-size: 10.5px;
		color: var(--color-fg-faint);
		margin-top: 3px;
	}
	.empty {
		display: flex;
		align-items: center;
		gap: 8px;
		padding: 14px 12px;
		font-size: 12.5px;
		color: var(--color-fg-muted);
	}
	.empty.ok .dot {
		width: 7px;
		height: 7px;
		border-radius: 50%;
		background: var(--color-ok-dot);
		box-shadow: 0 0 0 3px var(--color-ok-halo);
	}
	.mono {
		font-family: var(--font-mono);
		font-size: 11px;
	}
</style>
