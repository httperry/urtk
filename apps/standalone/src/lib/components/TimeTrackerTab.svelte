<script lang="ts">
	import { onDestroy } from 'svelte';
	import PillSwitcher from '@urtk/workspace/PillSwitcher';
	import RollNumber from '@urtk/workspace/RollNumber';
	import { safeHref } from '$lib/safe-url';
	import type { TrackerEvidenceReport, ReviewPassLevel } from '$lib/trackers/types';

	let {
		activeId
	}: {
		ship?: unknown;
		activeId?: string;
		pastProjects?: unknown;
		rubric?: unknown;
		preChecks?: unknown;
		flags?: unknown;
	} = $props();

	let loading = $state(false);
	let errorMsg = $state<string | null>(null);
	let trackers = $state<TrackerEvidenceReport[]>([]);
	let selectedTrackerId = $state<string>('');
	let pass = $state<ReviewPassLevel>('first_pass');
	let hoverDay = $state<{
		date: string;
		seconds: number;
		commits: number;
		sourceKind: 'none' | 'tracker' | 'commit' | 'both';
		x: number;
		y: number;
		below?: boolean;
	} | null>(null);
	let heatWrapEl = $state<HTMLDivElement | null>(null);

	let activeReport = $derived(
		trackers.find((t) => t.trackerId === selectedTrackerId) ?? trackers[0] ?? null
	);
	let safeFramesUrl = $derived(safeHref(activeReport?.framesUrl));
	let safeInspectUrl = $derived(safeHref(activeReport?.externalInspectUrl));
	let trackerTabs = $derived(trackers.map((t) => ({ id: t.trackerId, label: t.label })));

	function formatDuration(sec: number | undefined): string {
		if (!sec || !Number.isFinite(sec) || sec <= 0) return '0m';
		const h = Math.floor(sec / 3600);
		const m = Math.round((sec % 3600) / 60);
		if (h === 0) return `${m}m`;
		if (m === 0) return `${h}h`;
		return `${h}h ${m}m`;
	}

	function formatShortDate(iso: string): string {
		const d = new Date(`${iso}T00:00:00Z`);
		if (!Number.isFinite(d.getTime())) return iso;
		return d.toLocaleDateString('en-US', { month: 'short', day: 'numeric', timeZone: 'UTC' });
	}

	function scoreTone(score: number): 'ok' | 'warn' | 'danger' {
		if (score >= 8) return 'ok';
		if (score >= 5) return 'warn';
		return 'danger';
	}

	function scoreLabel(score: number): string {
		if (score >= 8) return 'Clean';
		if (score >= 5) return 'Check note';
		return 'Flagged';
	}

	function trustLevelMeta(level: string): {
		label: string;
		hint: string;
		tone: 'ok' | 'warn' | 'danger' | 'neutral';
		dot: string;
	} {
		switch (level.toLowerCase()) {
			case 'green':
				return { label: 'Trusted', hint: 'Good standing', tone: 'ok', dot: '#22c55e' };
			case 'yellow':
				return {
					label: 'Needs closer look',
					hint: 'Minor anomalies — check activity',
					tone: 'warn',
					dot: '#f59e0b'
				};
			case 'red':
				return { label: 'Flagged', hint: 'Marked by trust system', tone: 'danger', dot: '#f43f5e' };
			case 'blue':
			default:
				return {
					label: 'Unrated',
					hint: 'Default — not verified or flagged',
					tone: 'neutral',
					dot: '#3b82f6'
				};
		}
	}

	let abortCtrl: AbortController | null = null;
	async function loadTrackers(id: string) {
		abortCtrl?.abort();
		const ctrl = new AbortController();
		abortCtrl = ctrl;
		loading = true;
		errorMsg = null;

		try {
			const res = await fetch(`/api/trackers/${encodeURIComponent(id)}`, {
				signal: ctrl.signal
			});
			if (!res.ok) throw new Error(`HTTP ${res.status}`);
			const payload = (await res.json()) as {
				pass: ReviewPassLevel;
				trackers: TrackerEvidenceReport[];
			};
			if (ctrl.signal.aborted) return;
			pass = payload.pass;
			trackers = payload.trackers;
			if (!payload.trackers.some((t) => t.trackerId === selectedTrackerId)) {
				selectedTrackerId = payload.trackers[0]?.trackerId ?? '';
			}
		} catch (err) {
			if ((err as { name?: string })?.name === 'AbortError') return;
			errorMsg = 'Could not load time-tracker telemetry for this ship.';
		} finally {
			if (abortCtrl === ctrl) loading = false;
		}
	}

	let prevActiveId: string | undefined = undefined;
	$effect(() => {
		const id = activeId;
		if (!id || id === prevActiveId) return;
		prevActiveId = id;
		void loadTrackers(id);
	});

	function handleTrackerKey(e: KeyboardEvent) {
		if (!e.altKey || e.ctrlKey || e.metaKey || e.shiftKey) return;
		const target = e.target as HTMLElement | null;
		if (
			target &&
			(['INPUT', 'TEXTAREA', 'SELECT'].includes(target.tagName) || target.isContentEditable)
		) {
			return;
		}
		const match = /^Digit([1-9])$/.exec(e.code);
		if (!match) return;
		const idx = Number(match[1]) - 1;
		const next = trackerTabs[idx];
		if (next) {
			e.preventDefault();
			selectedTrackerId = next.id;
		}
	}

	onDestroy(() => {
		abortCtrl?.abort();
	});

	// Organize 84 activity days into 12 vertical week columns (Sun-Sat)
	let weekColumns = $derived.by(() => {
		const days = activeReport?.activityDays ?? [];
		const cols: (typeof days)[] = [];
		for (let i = 0; i < days.length; i += 7) {
			cols.push(days.slice(i, i + 7));
		}
		return cols;
	});

	function portalToBody(node: HTMLElement) {
		document.body.appendChild(node);
		return {
			destroy() {
				node.remove();
			}
		};
	}

	function onCellEnter(
		e: PointerEvent,
		date: string,
		seconds: number,
		commits: number,
		sourceKind: 'none' | 'tracker' | 'commit' | 'both'
	) {
		const cell = (e.currentTarget as HTMLElement).getBoundingClientRect();
		const placeBelow = cell.top < 64;
		const clampedX = Math.max(96, Math.min(window.innerWidth - 96, cell.left + cell.width / 2));
		hoverDay = {
			date,
			seconds,
			commits,
			sourceKind,
			x: clampedX,
			y: placeBelow ? cell.bottom + 8 : cell.top - 8,
			below: placeBelow
		};
	}

	let focusTotal = $derived.by(() => {
		const f = activeReport?.focusBreakdown;
		if (!f) return 0;
		return f.editing + f.typing + f.reading + f.terminal;
	});
	let catTotal = $derived.by(() => {
		const c = activeReport?.categories;
		if (!c) return 0;
		return c.coding + c.aiCoding + c.runningTests + c.researching;
	});
	let focusPlusAgent = $derived(
		(activeReport?.totalSeconds ?? 0) + (activeReport?.agentSeconds ?? 0)
	);
</script>

<svelte:window onkeydown={handleTrackerKey} />

<div class="tt-root" style="--tt-accent: {activeReport?.color ?? '#3b82f6'}">
	<!-- Controls row -->
	<div class="tt-toolbar">
		<div class="tt-toolbar-left">
			{#if trackerTabs.length > 1}
				<PillSwitcher
					options={trackerTabs}
					bind:value={selectedTrackerId}
					ariaLabel="Time tracker source"
				/>
			{:else if activeReport}
				<span class="tt-source-pill">
					<span class="tt-dot"></span>
					{activeReport.label}
				</span>
			{/if}
			{#if activeReport?.source === 'mock'}
				<span class="tt-mode-badge">Demo data</span>
			{/if}
		</div>
	</div>

	{#if loading && !activeReport}
		<div class="tt-tray">
			<div class="tt-empty">Loading time-tracker telemetry…</div>
		</div>
	{:else if errorMsg}
		<div class="tt-tray">
			<div class="tt-empty is-err">{errorMsg}</div>
		</div>
	{:else if !activeReport}
		<div class="tt-tray">
			<div class="tt-empty">No time tracker configured for this YSWS or ship.</div>
		</div>
	{:else}
		<!-- Summary KPI Strip -->
		<div class="tt-kpis">
			<div class="tt-kpi">
				<span class="tt-kpi-lbl">Tracked focus</span>
				<strong class="tt-kpi-val num"><RollNumber value={formatDuration(activeReport.totalSeconds)} /></strong>
				<span class="tt-kpi-sub">{activeReport.label} · {activeReport.projectName}</span>
			</div>
			<div class="tt-kpi">
				<span class="tt-kpi-lbl">Daily average</span>
				<strong class="tt-kpi-val num"><RollNumber value={formatDuration(activeReport.dailyAverageSeconds)} /></strong>
				<span class="tt-kpi-sub">Across active days</span>
			</div>
			<div class="tt-kpi">
				<span class="tt-kpi-lbl">Streak</span>
				<strong class="tt-kpi-val num"><RollNumber value={`${activeReport.streakDays ?? 0}d`} /></strong>
				<span class="tt-kpi-sub">Consecutive active days</span>
			</div>
			{#if pass === 'second_pass' && activeReport.trust?.inspectScore !== undefined}
				{@const sc = activeReport.trust.inspectScore}
				<div class="tt-kpi tone-{scoreTone(sc)}">
					<span class="tt-kpi-lbl">Inspect score</span>
					<strong class="tt-kpi-val num"><RollNumber value={`${sc}/10`} /></strong>
					<span class="tt-kpi-sub">{scoreLabel(sc)}{activeReport.trust.reviewerName ? ` · by ${activeReport.trust.reviewerName}` : ''}</span>
				</div>
			{:else if pass === 'second_pass' && activeReport.trust?.trustLevel}
				{@const meta = trustLevelMeta(activeReport.trust.trustLevel)}
				<div class="tt-kpi tone-{meta.tone}">
					<span class="tt-kpi-lbl">Trust level</span>
					<strong class="tt-kpi-val tt-trust-val">
						<i class="tt-trust-dot" style="background: {meta.dot}"></i>
						{meta.label}
					</strong>
					<span class="tt-kpi-sub">{meta.hint}</span>
				</div>
			{/if}
		</div>

		<!-- GitHub-style Activity Heatmap with repo commit overlay (NO auto-flagging) -->
		<div class="tt-tray">
			<div class="tt-tray-head">
				<div class="tt-head-title">
					<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="3" y="4" width="18" height="18" rx="2"/><line x1="16" y1="2" x2="16" y2="6"/><line x1="8" y1="2" x2="8" y2="6"/><line x1="3" y1="10" x2="21" y2="10"/></svg>
					<h3>Activity (last 9 months)</h3>
					{#if activeReport.totalCommits !== undefined && activeReport.totalCommits > 0}
						<span class="tt-commit-pill num">{activeReport.totalCommits} commits</span>
					{/if}
				</div>
				<div class="tt-heat-legend">
					<span class="tt-leg-item"><i class="src-tracker lvl-3"></i>{activeReport.label}</span>
					<span class="tt-leg-item"><i class="src-commit lvl-3"></i>GitHub commit</span>
					<span class="tt-leg-item"><i class="src-both lvl-3"></i>Both</span>
				</div>
			</div>
			<div class="tt-tray-body tt-heat-body">
				<div
					class="tt-heat-wrap"
					role="application"
					aria-label="9-month activity and commit heatmap"
					bind:this={heatWrapEl}
					onpointerleave={() => (hoverDay = null)}
				>
					<div class="tt-heat-grid" role="presentation" style="--weeks: {Math.max(1, weekColumns.length)}">
						{#each weekColumns as week, wi (wi)}
							<div class="tt-heat-col" role="presentation">
								{#each week as day (day.date)}
									{@const commits = day.commits ?? 0}
									{@const kind = day.sourceKind ?? (day.seconds > 0 && commits > 0 ? 'both' : day.seconds > 0 ? 'tracker' : commits > 0 ? 'commit' : 'none')}
									<div
										class="tt-heat-cell src-{kind} lvl-{day.level}"
										role="img"
										aria-label="{formatShortDate(day.date)}: {day.seconds > 0 ? formatDuration(day.seconds) : 'No tracker activity'}{commits > 0 ? `, ${commits} ${commits === 1 ? 'commit' : 'commits'}` : ''}"
										onpointerenter={(e) => onCellEnter(e, day.date, day.seconds, commits, kind)}
									></div>
								{/each}
							</div>
						{/each}
					</div>
					{#if hoverDay}
						<div
							use:portalToBody
							class="tt-heat-tip num"
							class:is-below={hoverDay.below}
							style="left: {hoverDay.x}px; top: {hoverDay.y}px;"
						>
							<strong>{formatShortDate(hoverDay.date)}</strong>
							{#if hoverDay.seconds === 0 && hoverDay.commits === 0}
								<span>No activity</span>
							{:else}
								{#if hoverDay.seconds > 0}
									<span class="tt-tip-chip"><i class="src-tracker lvl-4"></i>{formatDuration(hoverDay.seconds)}</span>
								{/if}
								{#if hoverDay.commits > 0}
									<span class="tt-tip-chip"><i class="src-commit lvl-4"></i>{hoverDay.commits} {hoverDay.commits === 1 ? 'commit' : 'commits'}</span>
								{/if}
							{/if}
						</div>
					{/if}
				</div>
			</div>
		</div>

		<!-- Languages + Projects (both passes) -->
		<div class="tt-grid-2" class:is-single={activeReport.languages.length === 0}>
			{#if activeReport.languages.length > 0}
				<div class="tt-tray">
					<div class="tt-tray-head">
						<div class="tt-head-title">
							<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><polyline points="16 18 22 12 16 6"/><polyline points="8 6 2 12 8 18"/></svg>
							<h3>Languages</h3>
						</div>
					</div>
					<div class="tt-tray-body tt-list-body">
						{#each activeReport.languages as lang (lang.name)}
							<div class="tt-bar-row">
								<div class="tt-bar-top">
									<span class="tt-bar-name">{lang.name}</span>
									<span class="tt-bar-val num">{formatDuration(lang.seconds)} · {lang.percent}%</span>
								</div>
								<div class="tt-track">
									<div class="tt-fill" style="width: {Math.max(2, lang.percent)}%"></div>
								</div>
							</div>
						{/each}
					</div>
				</div>
			{/if}

			<div class="tt-tray">
				<div class="tt-tray-head">
					<div class="tt-head-title">
						<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M22 19a2 2 0 0 1-2 2H4a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h5l2 3h9a2 2 0 0 1 2 2z"/></svg>
						<h3>{activeReport.trackerId === 'journal' ? 'Top journal entries' : activeReport.trackerId === 'lapses' ? 'Timelapse sessions' : 'Tracked projects'}</h3>
					</div>
					{#if safeFramesUrl}
						<a class="tt-inspect-btn" href={safeFramesUrl} target="_blank" rel="noreferrer noopener">
							<span>Open timelapse{activeReport.framesCount && activeReport.framesCount > 1 ? ` (${activeReport.framesCount})` : ''}</span>
							<svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M7 17 17 7"/><path d="M7 7h10v10"/></svg>
						</a>
					{/if}
				</div>
				<div class="tt-tray-body tt-list-body">
					{#if activeReport.projects.length === 0}
						<div class="tt-empty-inline">No entries recorded for this ship yet</div>
					{:else}
						{#each activeReport.projects as proj (proj.name)}
							<div class="tt-bar-row">
								<div class="tt-bar-top">
									<span class="tt-bar-name">{proj.name}</span>
									<span class="tt-bar-val num">{formatDuration(proj.seconds)} · {proj.percent}%</span>
								</div>
								<div class="tt-track">
									<div class="tt-fill" style="width: {Math.max(2, proj.percent)}%"></div>
								</div>
							</div>
						{/each}
					{/if}
				</div>
			</div>
		</div>

		<!-- Role-gated 2nd-pass breakdown -->
		{#if pass === 'second_pass'}
			{#if activeReport.capabilities.includes('ai_time') && (activeReport.focusBreakdown || activeReport.categories)}
				<div class="tt-tray">
					<div class="tt-tray-head">
						<div class="tt-head-title">
							<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/></svg>
							<h3>Focus vs. agent breakdown</h3>
						</div>
						{#if activeReport.crossCheck}
							<span class="tt-check-pill num">
								{activeReport.crossCheck.label || 'Cross-check'}: {formatDuration(activeReport.crossCheck.seconds)} · {activeReport.crossCheck.status}
							</span>
						{/if}
					</div>
					<div class="tt-tray-body tt-split-body">
						{#if focusPlusAgent > 0 && activeReport.agentSeconds !== undefined}
							{@const focusPct = Math.round((activeReport.totalSeconds / focusPlusAgent) * 100)}
							{@const agentPct = 100 - focusPct}
							<div class="tt-fa-wrap">
								<div class="tt-fa-labels num">
									<span><i class="tt-sq is-focus"></i>Focus <strong>{formatDuration(activeReport.totalSeconds)}</strong> ({focusPct}%)</span>
									<span><i class="tt-sq is-agent"></i>Agent runtime <strong>{formatDuration(activeReport.agentSeconds)}</strong> ({agentPct}%)</span>
								</div>
								<div class="tt-fa-bar">
									<div class="is-focus" style="width: {focusPct}%"></div>
									<div class="is-agent" style="width: {agentPct}%"></div>
								</div>
							</div>
						{/if}

						<div class="tt-sub-cols">
							{#if activeReport.focusBreakdown && focusTotal > 0}
								<div class="tt-sub-col">
									<h4>Focus sources</h4>
									{#each [
										{ label: 'Editing', val: activeReport.focusBreakdown.editing },
										{ label: 'Typing', val: activeReport.focusBreakdown.typing },
										{ label: 'Reading', val: activeReport.focusBreakdown.reading },
										{ label: 'Terminal', val: activeReport.focusBreakdown.terminal }
									] as row (row.label)}
										<div class="tt-kv num">
											<span>{row.label}</span>
											<strong>{formatDuration(row.val)}</strong>
										</div>
									{/each}
								</div>
							{/if}

							{#if activeReport.categories && catTotal > 0}
								<div class="tt-sub-col">
									<h4>Categories</h4>
									{#each [
										{ label: 'Coding', val: activeReport.categories.coding },
										{ label: 'AI coding', val: activeReport.categories.aiCoding },
										{ label: 'Running tests', val: activeReport.categories.runningTests },
										{ label: 'Researching', val: activeReport.categories.researching }
									].filter((row) => row.val > 0 || row.label !== 'Researching') as row (row.label)}
										<div class="tt-kv num">
											<span>{row.label}</span>
											<strong>{formatDuration(row.val)}</strong>
										</div>
									{/each}
								</div>
							{/if}
						</div>
					</div>
				</div>
			{/if}

			{#if activeReport.trust?.reviewNote || safeInspectUrl}
				<div class="tt-tray">
					<div class="tt-tray-head">
						<div class="tt-head-title">
							<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z"/><polyline points="14 2 14 8 20 8"/></svg>
							<h3>{activeReport.label} Inspect summary</h3>
						</div>
						{#if safeInspectUrl}
							<a class="tt-inspect-btn" href={safeInspectUrl} target="_blank" rel="noreferrer noopener">
								<span>Open in {activeReport.label} Inspect</span>
								<svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M7 17 17 7"/><path d="M7 7h10v10"/></svg>
							</a>
						{/if}
					</div>
					{#if activeReport.trust?.reviewNote}
						<div class="tt-tray-body tt-note-body">
							<p>{activeReport.trust.reviewNote}</p>
							{#if activeReport.trust.reviewerName}
								<span class="tt-note-meta">Reviewed by {activeReport.trust.reviewerName}</span>
							{/if}
						</div>
					{/if}
				</div>
			{/if}
		{/if}

		{#if activeReport.note}
			<p class="tt-footnote">{activeReport.note}</p>
		{/if}
	{/if}
</div>

<style>
	.tt-root {
		display: flex;
		flex-direction: column;
		gap: 12px;
		padding: 4px 0 88px;
		font-family: var(--font-sans);
	}
	.tt-toolbar {
		display: flex;
		align-items: center;
		justify-content: space-between;
		flex-wrap: wrap;
		gap: 10px;
	}
	.tt-toolbar-left {
		display: flex;
		align-items: center;
		gap: 8px;
	}
	.tt-source-pill {
		display: inline-flex;
		align-items: center;
		gap: 6px;
		font-size: 12.5px;
		font-weight: 600;
		padding: 5px 11px;
		border-radius: var(--r-pill);
		background: var(--color-surface);
		border: 1px solid var(--color-border-strong);
	}
	.tt-dot {
		width: 8px;
		height: 8px;
		border-radius: 999px;
		background: var(--tt-accent);
	}
	.tt-mode-badge {
		font-size: 10.5px;
		font-weight: 600;
		padding: 2px 8px;
		border-radius: var(--r-pill);
		background: var(--color-info-soft);
		color: var(--color-info-text);
	}
	.tt-kpis {
		display: grid;
		grid-template-columns: repeat(auto-fit, minmax(150px, 1fr));
		gap: 10px;
	}
	.tt-kpi {
		background: var(--color-surface);
		border: 1px solid var(--color-border-strong);
		border-radius: 14px;
		padding: 12px 14px;
		display: flex;
		flex-direction: column;
		gap: 4px;
	}
	.tt-kpi.tone-ok {
		background: radial-gradient(circle at 95% 100%, color-mix(in srgb, #22c55e 12%, transparent) 0%, var(--color-surface) 75%);
	}
	.tt-kpi.tone-warn {
		background: radial-gradient(circle at 95% 100%, color-mix(in srgb, #f59e0b 14%, transparent) 0%, var(--color-surface) 75%);
	}
	.tt-kpi.tone-danger {
		background: radial-gradient(circle at 95% 100%, color-mix(in srgb, #f43f5e 14%, transparent) 0%, var(--color-surface) 75%);
	}
	.tt-kpi-lbl {
		font-size: 11.5px;
		font-weight: 500;
		color: var(--color-fg-muted);
	}
	.tt-kpi-val {
		font-family: var(--font-display);
		font-size: 22px;
		font-weight: 700;
		letter-spacing: -0.02em;
		line-height: 1.1;
		color: var(--color-fg);
	}
	.tt-trust-val {
		display: inline-flex;
		align-items: center;
		gap: 7px;
	}
	.tt-trust-dot {
		width: 9px;
		height: 9px;
		border-radius: 999px;
		display: inline-block;
		flex-shrink: 0;
	}
	.tt-kpi-sub {
		font-size: 11px;
		color: var(--color-fg-faint);
		white-space: nowrap;
		overflow: hidden;
		text-overflow: ellipsis;
	}

	.tt-tray {
		background: var(--color-surface-2);
		border: 1px solid var(--color-border-strong);
		border-radius: 16px;
		padding: 6px;
		display: flex;
		flex-direction: column;
	}
	.tt-tray-head {
		display: flex;
		align-items: center;
		justify-content: space-between;
		gap: 10px;
		padding: 5px 10px 8px;
	}
	.tt-head-title {
		display: inline-flex;
		align-items: center;
		gap: 6px;
		color: var(--color-fg-muted);
	}
	.tt-head-title h3 {
		margin: 0;
		font-family: var(--font-display);
		font-size: 13px;
		font-weight: 700;
		letter-spacing: -0.01em;
		color: var(--color-fg);
	}
	.tt-tray-body {
		background: var(--color-surface);
		border: 1px solid var(--color-border);
		border-radius: 11px;
	}
	.tt-empty {
		padding: 28px 16px;
		text-align: center;
		font-size: 12.5px;
		color: var(--color-fg-muted);
		background: var(--color-surface);
		border: 1px solid var(--color-border);
		border-radius: 11px;
	}
	.tt-empty.is-err {
		color: var(--color-danger-text);
	}

	/* GitHub-style heatmap + commit overlay */
	.tt-commit-pill {
		font-size: 10.5px;
		font-weight: 600;
		padding: 1.5px 7px;
		border-radius: var(--r-pill);
		background: color-mix(in srgb, #22c55e 14%, var(--color-surface));
		color: #15803d;
	}
	:global([data-theme='dark']) .tt-commit-pill {
		background: color-mix(in srgb, #22c55e 22%, var(--color-surface));
		color: #86efac;
	}
	.tt-heat-legend {
		display: inline-flex;
		align-items: center;
		gap: 10px;
		font-size: 11px;
		color: var(--color-fg-muted);
	}
	.tt-leg-item {
		display: inline-flex;
		align-items: center;
		gap: 4px;
	}
	.tt-heat-legend i,
	.tt-tip-chip i {
		width: 10px;
		height: 10px;
		border-radius: 3px;
		display: inline-block;
		flex-shrink: 0;
	}
	.tt-heat-body {
		padding: 14px;
		overflow-x: auto;
	}
	.tt-heat-wrap {
		position: relative;
		width: 100%;
		min-width: 520px;
	}
	.tt-heat-grid {
		display: grid;
		grid-template-columns: repeat(var(--weeks, 36), minmax(0, 1fr));
		gap: 4px;
		width: 100%;
	}
	.tt-heat-col {
		position: relative;
		z-index: 0;
		display: flex;
		flex-direction: column;
		gap: 4px;
	}
	.tt-heat-col:hover {
		z-index: 4;
	}
	.tt-heat-cell {
		position: relative;
		z-index: 0;
		width: 100%;
		aspect-ratio: 1;
		border-radius: 3.5px;
		transition: transform 90ms ease;
	}
	.tt-heat-cell:hover {
		z-index: 6;
		transform: scale(1.14);
		outline: 1.5px solid var(--color-fg-muted);
		outline-offset: 1px;
	}
	.lvl-0,
	.src-none {
		background: var(--color-surface-2);
		border: 1px solid var(--color-border);
	}
	/* Tracker-only (uses --tt-accent from tracker config) */
	.src-tracker.lvl-1 { background: color-mix(in srgb, var(--tt-accent) 30%, var(--color-surface)); }
	.src-tracker.lvl-2 { background: color-mix(in srgb, var(--tt-accent) 52%, var(--color-surface)); }
	.src-tracker.lvl-3 { background: color-mix(in srgb, var(--tt-accent) 78%, var(--color-surface)); }
	.src-tracker.lvl-4 { background: var(--tt-accent); }
	/* GitHub commit-only (green) */
	.src-commit.lvl-1 { background: color-mix(in srgb, #22c55e 30%, var(--color-surface)); }
	.src-commit.lvl-2 { background: color-mix(in srgb, #22c55e 52%, var(--color-surface)); }
	.src-commit.lvl-3 { background: color-mix(in srgb, #22c55e 78%, var(--color-surface)); }
	.src-commit.lvl-4 { background: #22c55e; }
	/* Both tracker + GitHub commit (purple) */
	.src-both.lvl-1 { background: color-mix(in srgb, #8b5cf6 34%, var(--color-surface)); }
	.src-both.lvl-2 { background: color-mix(in srgb, #8b5cf6 56%, var(--color-surface)); }
	.src-both.lvl-3 { background: color-mix(in srgb, #8b5cf6 80%, var(--color-surface)); }
	.src-both.lvl-4 { background: #8b5cf6; }
	.tt-heat-tip {
		position: fixed;
		transform: translate(-50%, -100%);
		padding: 6px 9px;
		border-radius: 8px;
		background: var(--color-cta);
		color: var(--color-on-cta);
		font-size: 11px;
		display: flex;
		align-items: center;
		gap: 8px;
		white-space: nowrap;
		pointer-events: none;
		z-index: 220;
		box-shadow: var(--shadow-pop);
	}
	.tt-heat-tip.is-below {
		transform: translate(-50%, 0);
	}
	.tt-tip-chip {
		display: inline-flex;
		align-items: center;
		gap: 4px;
	}

	.tt-grid-2 {
		display: grid;
		grid-template-columns: repeat(2, minmax(0, 1fr));
		gap: 10px;
		align-items: start;
	}
	.tt-grid-2.is-single {
		grid-template-columns: minmax(0, 1fr);
	}
	.tt-empty-inline {
		font-size: 12px;
		color: var(--color-fg-muted);
		padding: 6px 0;
	}
	.tt-list-body {
		padding: 12px 14px;
		display: flex;
		flex-direction: column;
		gap: 10px;
	}
	.tt-bar-row {
		display: flex;
		flex-direction: column;
		gap: 5px;
	}
	.tt-bar-top {
		display: flex;
		align-items: center;
		justify-content: space-between;
		font-size: 12px;
	}
	.tt-bar-name {
		font-weight: 600;
		color: var(--color-fg);
	}
	.tt-bar-val {
		color: var(--color-fg-muted);
		font-size: 11.5px;
	}
	.tt-track {
		height: 7px;
		border-radius: 999px;
		background: var(--color-surface-2);
		overflow: hidden;
	}
	.tt-fill {
		height: 100%;
		border-radius: 999px;
		background: var(--tt-accent);
		transition: width 320ms cubic-bezier(0.22, 1, 0.36, 1);
	}

	.tt-check-pill {
		font-size: 11px;
		font-weight: 600;
		padding: 2px 8px;
		border-radius: var(--r-pill);
		background: var(--color-surface);
		border: 1px solid var(--color-border);
		color: var(--color-fg-muted);
	}
	.tt-split-body {
		padding: 14px;
		display: flex;
		flex-direction: column;
		gap: 14px;
	}
	.tt-fa-wrap {
		display: flex;
		flex-direction: column;
		gap: 7px;
	}
	.tt-fa-labels {
		display: flex;
		align-items: center;
		justify-content: space-between;
		flex-wrap: wrap;
		gap: 8px;
		font-size: 12px;
		color: var(--color-fg-muted);
	}
	.tt-fa-labels span {
		display: inline-flex;
		align-items: center;
		gap: 6px;
	}
	.tt-fa-labels strong {
		color: var(--color-fg);
	}
	.tt-sq {
		width: 8px;
		height: 8px;
		border-radius: 2.5px;
		display: inline-block;
	}
	.tt-sq.is-focus,
	.tt-fa-bar .is-focus {
		background: var(--tt-accent);
	}
	.tt-sq.is-agent,
	.tt-fa-bar .is-agent {
		background: color-mix(in srgb, var(--color-fg-muted) 42%, var(--color-surface-2));
	}
	.tt-fa-bar {
		height: 11px;
		border-radius: 999px;
		overflow: hidden;
		display: flex;
		gap: 2px;
		background: var(--color-surface-2);
	}
	.tt-sub-cols {
		display: grid;
		grid-template-columns: repeat(2, minmax(0, 1fr));
		gap: 16px;
	}
	.tt-sub-col {
		display: flex;
		flex-direction: column;
		gap: 6px;
	}
	.tt-sub-col h4 {
		margin: 0 0 2px;
		font-size: 11.5px;
		font-weight: 700;
		color: var(--color-fg-muted);
	}
	.tt-kv {
		display: flex;
		align-items: center;
		justify-content: space-between;
		font-size: 12px;
		color: var(--color-fg-muted);
		padding: 3px 0;
		border-bottom: 1px dashed var(--color-border);
	}
	.tt-kv:last-child {
		border-bottom: 0;
	}
	.tt-kv strong {
		color: var(--color-fg);
		font-weight: 600;
	}

	.tt-inspect-btn {
		display: inline-flex;
		align-items: center;
		gap: 5px;
		height: 26px;
		padding: 0 10px;
		border-radius: var(--r-pill);
		background: var(--color-cta);
		color: var(--color-on-cta);
		font-size: 11.5px;
		font-weight: 600;
		text-decoration: none;
	}
	.tt-note-body {
		padding: 12px 14px;
		display: flex;
		flex-direction: column;
		gap: 6px;
	}
	.tt-note-body p {
		margin: 0;
		font-size: 12.5px;
		line-height: 1.45;
		color: var(--color-fg);
	}
	.tt-note-meta {
		font-size: 11px;
		color: var(--color-fg-faint);
	}
	.tt-footnote {
		margin: 0;
		font-size: 11px;
		color: var(--color-fg-faint);
		text-align: center;
	}

	@media (max-width: 720px) {
		.tt-grid-2,
		.tt-sub-cols {
			grid-template-columns: 1fr;
		}
	}
</style>
