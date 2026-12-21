<script lang="ts">
	import type { DiffFile } from '@urtk/types';

	let {
		files,
		fromSha,
		toSha
	}: {
		files: DiffFile[];
		fromSha?: string;
		toSha?: string;
	} = $props();
</script>

<div class="diff-wrap">
	{#if fromSha || toSha}
		<div class="range-bar">
			<span class="mono-label">Compare</span>
			<code>{fromSha?.slice(0, 7) ?? 'initial'}</code>
			<span class="arrow">→</span>
			<code>{toSha?.slice(0, 7) ?? 'HEAD'}</code>
			<span class="count num">{files.length} file{files.length === 1 ? '' : 's'} changed</span>
		</div>
	{/if}

	{#if files.length === 0}
		<div class="empty">No diff available for this ship.</div>
	{:else}
		{#each files as file (file.path)}
			<section class="tray">
				<header class="tray-head">
					<span class="badge {file.status}">{file.status}</span>
					<code class="path">{file.path}</code>
					<span class="stats num">
						<span class="ins">+{file.insertions}</span>
						<span class="del">-{file.deletions}</span>
					</span>
				</header>
				<div class="inner">
					<div class="hunks">
						{#each file.hunks as line, idx (idx)}
							<div class="line {line.kind}">
								<span class="gutter num">{line.oldLine ?? ''}</span>
								<span class="gutter num">{line.newLine ?? ''}</span>
								<span class="sig">{line.kind === 'add' ? '+' : line.kind === 'del' ? '-' : ' '}</span>
								<span class="text">{line.content}</span>
							</div>
						{/each}
					</div>
				</div>
			</section>
		{/each}
	{/if}
</div>

<style>
	.diff-wrap {
		display: flex;
		flex-direction: column;
		gap: 12px;
	}
	.range-bar {
		display: flex;
		align-items: center;
		gap: 8px;
		padding: 8px 12px;
		border-radius: var(--r-card);
		background: var(--color-tray);
		border: 1px solid var(--color-border);
		font-size: 12px;
		color: var(--color-fg-muted);
	}
	.mono-label {
		font-family: var(--font-mono);
		font-size: 11px;
	}
	.range-bar code {
		padding: 2px 6px;
		border-radius: 5px;
		background: var(--color-surface);
		border: 1px solid var(--color-border);
		color: var(--color-fg);
		font-family: var(--font-mono);
		font-size: 11px;
	}
	.count {
		margin-left: auto;
		font-size: 11.5px;
	}
	.tray {
		background: var(--color-tray);
		border: 1px solid var(--color-border);
		border-radius: var(--r-tray);
		padding: 6px;
	}
	.tray-head {
		display: flex;
		align-items: center;
		gap: 8px;
		padding: 5px 10px 7px;
	}
	.path {
		font-family: var(--font-mono);
		font-size: 11.5px;
		font-weight: 500;
		color: var(--color-fg);
	}
	.stats {
		margin-left: auto;
		display: flex;
		gap: 8px;
		font-family: var(--font-mono);
		font-size: 11px;
	}
	.ins {
		color: var(--color-ok);
	}
	.del {
		color: var(--color-danger);
	}
	.badge {
		padding: 2px 7px;
		border-radius: var(--r-badge);
		font-size: 10.5px;
		font-weight: 500;
		text-transform: capitalize;
		background: var(--color-surface);
		color: var(--color-fg-muted);
	}
	.badge.added {
		background: var(--color-ok-soft);
		color: var(--color-ok-text);
	}
	.badge.deleted {
		background: var(--color-danger-soft);
		color: var(--color-danger-text);
	}
	.badge.modified {
		background: var(--color-warn-soft);
		color: var(--color-warn-text);
	}
	.inner {
		background: var(--color-code-bg);
		border: 1px solid var(--color-border);
		border-radius: var(--r-card);
		overflow: hidden;
	}
	.hunks {
		overflow-x: auto;
		font-family: var(--font-mono);
		font-size: 12px;
		line-height: 1.6;
	}
	.line {
		display: grid;
		grid-template-columns: 38px 38px 18px 1fr;
		white-space: pre;
		padding-right: 14px;
	}
	.line.add {
		background: var(--color-ok-soft);
	}
	.line.del {
		background: var(--color-danger-soft);
	}
	.line.hunk {
		background: var(--color-surface-2);
		color: var(--color-fg-faint);
		font-size: 11px;
	}
	.gutter {
		padding: 0 6px;
		text-align: right;
		color: var(--color-fg-faint);
		user-select: none;
	}
	.sig {
		text-align: center;
		color: var(--color-fg-muted);
	}
	.text {
		color: var(--color-fg);
	}
	.empty {
		padding: 20px;
		color: var(--color-fg-muted);
		font-size: 13px;
		border: 1px dashed var(--color-border-strong);
		border-radius: var(--r-card);
		text-align: center;
	}
</style>
