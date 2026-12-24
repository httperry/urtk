<script lang="ts">
	import type { DrcViolation } from '@urtk/types';
	import CheckCircle from 'phosphor-svelte/lib/CheckCircle';
	import Copy from 'phosphor-svelte/lib/Copy';
	import Check from 'phosphor-svelte/lib/Check';
	import Info from 'phosphor-svelte/lib/Info';
	import MapPin from 'phosphor-svelte/lib/MapPin';
	import Warning from 'phosphor-svelte/lib/Warning';
	import XCircle from 'phosphor-svelte/lib/XCircle';

	type SevFilter = 'all' | 'error' | 'warning' | 'info';

	let {
		title,
		report,
		onSelectViolation
	}: {
		title: string;
		report?: {
			tool: string;
			passed: boolean;
			errors: number;
			warnings: number;
			violations: DrcViolation[];
		};
		onSelectViolation?: (violation: DrcViolation) => void;
	} = $props();

	let filter = $state<SevFilter>('all');
	let copiedIdx = $state<number | null>(null);
	let copiedCodeIdx = $state<number | null>(null);

	async function copyCode(code: string, idx: number) {
		try {
			await navigator.clipboard.writeText(code);
		} catch {}
		copiedCodeIdx = idx;
		setTimeout(() => {
			if (copiedCodeIdx === idx) copiedCodeIdx = null;
		}, 1200);
	}

	const infoCount = $derived(
		report ? report.violations.filter((v) => v.severity === 'info').length : 0
	);

	const status = $derived.by(() => {
		if (!report) return 'none' as const;
		if (report.errors > 0) return 'fail' as const;
		if (report.warnings > 0 || !report.passed) return 'warn' as const;
		return 'ok' as const;
	});

	const filtered = $derived.by(() => {
		if (!report) return [] as DrcViolation[];
		if (filter === 'all') return report.violations;
		return report.violations.filter((v) => v.severity === filter);
	});

	async function copyLocation(loc: string, idx: number) {
		try {
			await navigator.clipboard.writeText(loc);
		} catch {}
		copiedIdx = idx;
		setTimeout(() => {
			if (copiedIdx === idx) copiedIdx = null;
		}, 1200);
	}
</script>

<section class="report-shell" class:ok={status === 'ok'} class:warn={status === 'warn'} class:fail={status === 'fail'}>
	<header class="report-head">
		<div class="head-left">
			<span class="head-icon">
				{#if status === 'ok'}
					<CheckCircle size={16} weight="fill" />
				{:else if status === 'fail'}
					<XCircle size={16} weight="fill" />
				{:else if status === 'warn'}
					<Warning size={16} weight="fill" />
				{:else}
					<Info size={16} weight="regular" />
				{/if}
			</span>
			<span class="head-title">{title}</span>
			{#if report}
				<span class="tool-chip">{report.tool}</span>
			{/if}
		</div>

		{#if report}
			<span class="status-badge {status}">
				{status === 'ok' ? 'Passed' : status === 'fail' ? 'Failed' : 'Warnings'}
			</span>
		{/if}
	</header>

	<div class="inner">
		{#if !report}
			<div class="empty-box">
				<Info size={20} weight="duotone" />
				<div class="empty-title">No report uploaded</div>
				<div class="empty-sub">Run DRC/ERC with KiCad CLI to attach a {title} report.</div>
			</div>
		{:else}
			<div class="stat-strip">
				<div class="stat" class:hot-err={report.errors > 0}>
					<span class="stat-val num">{report.errors}</span>
					<span class="stat-lbl">Errors</span>
				</div>
				<div class="stat" class:hot-warn={report.warnings > 0}>
					<span class="stat-val num">{report.warnings}</span>
					<span class="stat-lbl">Warnings</span>
				</div>
				<div class="stat" class:hot-info={infoCount > 0}>
					<span class="stat-val num">{infoCount}</span>
					<span class="stat-lbl">Info</span>
				</div>
			</div>

			{#if report.violations.length === 0}
				<div class="passed-state">
					<span class="passed-ring">
						<CheckCircle size={24} weight="fill" />
					</span>
					<div class="passed-title">All checks passed</div>
					<div class="passed-sub">Zero violations reported by <span class="mono">{report.tool}</span>.</div>
				</div>
			{:else}
				<div class="filter-row" role="tablist" aria-label="Filter violations by severity">
					<button
						type="button"
						class="fpill"
						class:active={filter === 'all'}
						onclick={() => (filter = 'all')}
					>
						All <span class="fcnt num">{report.violations.length}</span>
					</button>
					{#if report.errors > 0}
						<button
							type="button"
							class="fpill err"
							class:active={filter === 'error'}
							onclick={() => (filter = 'error')}
						>
							Errors <span class="fcnt num">{report.errors}</span>
						</button>
					{/if}
					{#if report.warnings > 0}
						<button
							type="button"
							class="fpill warn"
							class:active={filter === 'warning'}
							onclick={() => (filter = 'warning')}
						>
							Warnings <span class="fcnt num">{report.warnings}</span>
						</button>
					{/if}
					{#if infoCount > 0}
						<button
							type="button"
							class="fpill info"
							class:active={filter === 'info'}
							onclick={() => (filter = 'info')}
						>
							Info <span class="fcnt num">{infoCount}</span>
						</button>
					{/if}
				</div>

				<ul class="vlist">
					{#each filtered as v, idx (`${v.code}:${v.location ?? ''}:${idx}`)}
						{@const canLocate = Boolean(onSelectViolation && v.location)}
						<li class="vrow {v.severity}" class:clickable={canLocate}>
							{#if canLocate}
								<button
									type="button"
									class="vrow-hit"
									onclick={() => onSelectViolation?.(v)}
									title="Locate in PCB viewer"
								>
									<span class="v-ic" aria-label={v.severity}>
										{#if v.severity === 'error'}
											<XCircle size={15} weight="fill" />
										{:else if v.severity === 'warning'}
											<Warning size={15} weight="fill" />
										{:else}
											<Info size={15} weight="fill" />
										{/if}
									</span>
									<div class="v-body">
										<div class="v-msg">{v.message}</div>
										<div class="v-meta">
											<span
												class="code-tag"
												role="button"
												tabindex="0"
												onclick={(e) => {
													e.stopPropagation();
													copyCode(v.code, idx);
												}}
												onkeydown={(e) => {
													if (e.key === 'Enter' || e.key === ' ') {
														e.stopPropagation();
														e.preventDefault();
														copyCode(v.code, idx);
													}
												}}
												title="Copy rule code"
											>
												{copiedCodeIdx === idx ? 'Copied' : v.code}
											</span>
											{#if v.location}
												<span class="meta-sep" aria-hidden="true">·</span>
												<span
													class="loc-btn"
													role="button"
													tabindex="0"
													onclick={(e) => {
														e.stopPropagation();
														copyLocation(v.location!, idx);
													}}
													onkeydown={(e) => {
														if (e.key === 'Enter' || e.key === ' ') {
															e.stopPropagation();
															e.preventDefault();
															copyLocation(v.location!, idx);
														}
													}}
													title="Copy coordinates"
												>
													<MapPin size={11} weight="regular" />
													<span class="mono">{v.location}</span>
													{#if copiedIdx === idx}
														<Check size={11} weight="bold" />
													{:else}
														<Copy size={11} weight="regular" />
													{/if}
												</span>
											{/if}
										</div>
									</div>
									<span class="jump-hint">Locate →</span>
								</button>
							{:else}
								<span class="v-ic" aria-label={v.severity}>
									{#if v.severity === 'error'}
										<XCircle size={15} weight="fill" />
									{:else if v.severity === 'warning'}
										<Warning size={15} weight="fill" />
									{:else}
										<Info size={15} weight="fill" />
									{/if}
								</span>
								<div class="v-body">
									<div class="v-msg">{v.message}</div>
									<div class="v-meta">
										<button
											type="button"
											class="code-tag"
											onclick={() => copyCode(v.code, idx)}
											title="Copy rule code"
										>
											{copiedCodeIdx === idx ? 'Copied' : v.code}
										</button>
										{#if v.location}
											<span class="meta-sep" aria-hidden="true">·</span>
											<button
												type="button"
												class="loc-btn"
												onclick={() => copyLocation(v.location!, idx)}
												title="Copy coordinates"
											>
												<MapPin size={11} weight="regular" />
												<span class="mono">{v.location}</span>
												{#if copiedIdx === idx}
													<Check size={11} weight="bold" />
												{:else}
													<Copy size={11} weight="regular" />
												{/if}
											</button>
										{/if}
									</div>
								</div>
							{/if}
						</li>
					{/each}
				</ul>
			{/if}
		{/if}
	</div>
</section>

<style>
	.report-shell {
		background: var(--color-tray);
		border: 1px solid var(--color-frame-border);
		border-radius: var(--r-tray);
		padding: 6px;
		display: flex;
		flex-direction: column;
		height: 100%;
		min-width: 0;
	}
	.report-head {
		display: flex;
		align-items: center;
		justify-content: space-between;
		gap: 10px;
		padding: 6px 10px 8px;
	}
	.head-left {
		display: flex;
		align-items: center;
		gap: 7px;
		min-width: 0;
	}
	.head-icon {
		display: inline-grid;
		place-items: center;
		color: var(--color-fg-muted);
		flex-shrink: 0;
	}
	.report-shell.ok .head-icon {
		color: var(--color-ok-dot);
	}
	.report-shell.warn .head-icon {
		color: var(--color-warn-dot);
	}
	.report-shell.fail .head-icon {
		color: var(--color-danger-dot);
	}
	.head-title {
		font-family: var(--font-display);
		font-size: 13px;
		font-weight: 800;
		color: var(--color-fg);
		letter-spacing: -0.01em;
	}
	.tool-chip {
		font-family: var(--font-mono);
		font-size: 10px;
		padding: 2px 6px;
		border-radius: 6px;
		background: var(--color-surface);
		border: 1px solid var(--color-border);
		color: var(--color-fg-faint);
		white-space: nowrap;
	}
	.status-badge {
		padding: 2px 8px;
		border-radius: 999px;
		font-family: var(--font-display);
		font-size: 11px;
		font-weight: 700;
		flex-shrink: 0;
	}
	.status-badge.ok {
		background: var(--color-ok-soft);
		color: var(--color-ok-text);
	}
	.status-badge.warn {
		background: var(--color-warn-soft);
		color: var(--color-warn-text);
	}
	.status-badge.fail {
		background: var(--color-danger-soft);
		color: var(--color-danger-text);
	}

	.inner {
		background: var(--color-surface);
		border: 1px solid var(--color-border);
		border-radius: var(--r-card);
		overflow: hidden;
		display: flex;
		flex-direction: column;
		flex: 1;
		min-height: 0;
	}

	.stat-strip {
		display: grid;
		grid-template-columns: repeat(3, minmax(0, 1fr));
		border-bottom: 1px solid var(--color-border);
		background: var(--color-tray);
	}
	.stat {
		display: flex;
		flex-direction: column;
		gap: 1px;
		padding: 10px 12px;
		border-right: 1px solid var(--color-border);
	}
	.stat:last-child {
		border-right: 0;
	}
	.stat-val {
		font-family: var(--font-display);
		font-size: 19px;
		font-weight: 800;
		line-height: 1.1;
		color: var(--color-fg-faint);
	}
	.stat-lbl {
		font-family: var(--font-mono);
		font-size: 10px;
		text-transform: uppercase;
		letter-spacing: 0.04em;
		color: var(--color-fg-faint);
	}
	.stat.hot-err .stat-val {
		color: var(--color-danger-text);
	}
	.stat.hot-warn .stat-val {
		color: var(--color-warn-text);
	}
	.stat.hot-info .stat-val {
		color: var(--color-info-text);
	}

	.filter-row {
		display: flex;
		flex-wrap: wrap;
		gap: 5px;
		padding: 9px 12px;
		border-bottom: 1px solid var(--color-border);
	}
	.fpill {
		display: inline-flex;
		align-items: center;
		gap: 5px;
		padding: 3px 9px;
		border-radius: 999px;
		border: 1px solid var(--color-border);
		background: transparent;
		color: var(--color-fg-muted);
		font-family: var(--font-display);
		font-size: 11px;
		font-weight: 700;
		cursor: pointer;
		transition:
			background-color 120ms var(--ease-out),
			border-color 120ms var(--ease-out),
			color 120ms var(--ease-out);
	}
	.fpill:hover {
		color: var(--color-fg);
		background: var(--color-tray);
	}
	.fpill.active {
		background: var(--color-surface-2);
		border-color: var(--color-border-strong);
		color: var(--color-fg);
	}
	.fcnt {
		font-family: var(--font-mono);
		font-size: 10px;
		opacity: 0.72;
	}

	.vlist {
		list-style: none;
		margin: 0;
		padding: 0;
		display: flex;
		flex-direction: column;
		flex: 1;
	}
	.vrow {
		display: flex;
		align-items: flex-start;
		gap: 10px;
		padding: 12px 14px;
		border-bottom: 1px solid var(--color-border);
		transition: background-color 120ms var(--ease-out);
	}
	.vrow.clickable {
		padding: 0;
	}
	.vrow-hit {
		appearance: none;
		border: 0;
		background: transparent;
		width: 100%;
		padding: 12px 14px;
		display: flex;
		align-items: flex-start;
		gap: 10px;
		text-align: left;
		cursor: pointer;
		font: inherit;
	}
	.jump-hint {
		flex-shrink: 0;
		align-self: center;
		font-family: var(--font-display);
		font-size: 11px;
		font-weight: 700;
		color: var(--color-fg-faint);
		opacity: 0;
		transform: translateX(-3px);
		transition:
			opacity 130ms var(--ease-out),
			transform 130ms var(--ease-out),
			color 130ms var(--ease-out);
	}
	.vrow:hover .jump-hint {
		opacity: 1;
		transform: translateX(0);
		color: var(--color-fg);
	}
	.vrow:last-child {
		border-bottom: 0;
	}
	.vrow:hover {
		background: var(--color-tray);
	}
	.v-ic {
		display: inline-grid;
		place-items: center;
		margin-top: 2px;
		flex-shrink: 0;
		color: var(--color-fg-muted);
	}
	.vrow.error .v-ic {
		color: var(--color-danger-dot);
	}
	.vrow.warning .v-ic {
		color: var(--color-warn-dot);
	}
	.vrow.info .v-ic {
		color: var(--color-info-dot);
	}
	.v-body {
		min-width: 0;
		flex: 1;
		display: flex;
		flex-direction: column;
		gap: 4px;
	}
	.v-msg {
		font-size: 13px;
		font-weight: 500;
		line-height: 1.42;
		color: var(--color-fg);
		overflow-wrap: anywhere;
	}
	.v-meta {
		display: flex;
		align-items: center;
		flex-wrap: wrap;
		gap: 6px;
	}
	.code-tag {
		font-family: var(--font-mono);
		font-size: 11px;
		color: var(--color-fg-muted);
		padding: 1px 4px;
		margin-left: -4px;
		border-radius: 5px;
		background: transparent;
		border: 0;
		cursor: pointer;
		transition:
			background-color 120ms var(--ease-out),
			color 120ms var(--ease-out);
	}
	.code-tag:hover {
		background: var(--color-surface-2);
		color: var(--color-fg);
	}
	.meta-sep {
		color: var(--color-fg-faint);
		font-size: 11px;
		user-select: none;
	}
	.loc-btn {
		display: inline-flex;
		align-items: center;
		gap: 4px;
		padding: 1px 4px;
		margin-left: -4px;
		border-radius: 5px;
		border: 0;
		background: transparent;
		color: var(--color-fg-faint);
		font-size: 11px;
		cursor: pointer;
		transition:
			background-color 120ms var(--ease-out),
			color 120ms var(--ease-out);
	}
	.loc-btn:hover {
		background: var(--color-surface-2);
		color: var(--color-fg);
	}

	.passed-state,
	.empty-box {
		flex: 1;
		display: flex;
		flex-direction: column;
		align-items: center;
		justify-content: center;
		text-align: center;
		gap: 6px;
		padding: 28px 18px;
		color: var(--color-fg-muted);
	}
	.passed-ring {
		width: 44px;
		height: 44px;
		border-radius: 999px;
		display: grid;
		place-items: center;
		background: var(--color-ok-soft);
		color: var(--color-ok-dot);
		margin-bottom: 2px;
	}
	.passed-title,
	.empty-title {
		font-family: var(--font-display);
		font-size: 14px;
		font-weight: 800;
		color: var(--color-fg);
	}
	.passed-sub,
	.empty-sub {
		font-size: 12px;
		color: var(--color-fg-muted);
	}
	.mono {
		font-family: var(--font-mono);
		font-size: 10.5px;
	}
</style>
