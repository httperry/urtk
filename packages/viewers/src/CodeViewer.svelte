<script lang="ts">
	import type { FileNode } from '@urtk/types';

	let { file }: { file: FileNode | null } = $props();
	let lines = $derived((file?.content ?? '').split('\n'));
</script>

<div class="tray">
	<header class="tray-head">
		<span class="path">{file ? file.path : 'No file selected'}</span>
		{#if file}
			<span class="meta num">{file.language ? `${file.language} · ` : ''}{lines.length} ln</span>
		{/if}
	</header>
	<div class="inner">
		{#if !file}
			<div class="empty">Select a file from the tree to inspect it.</div>
		{:else}
			<div class="code-scroll">
				<table>
					<tbody>
						{#each lines as line, idx (idx)}
							<tr>
								<td class="ln num">{idx + 1}</td>
								<td class="src">{line || ' '}</td>
							</tr>
						{/each}
					</tbody>
				</table>
			</div>
		{/if}
	</div>
</div>

<style>
	.tray {
		display: flex;
		flex-direction: column;
		height: 100%;
		background: var(--color-tray);
		border: 1px solid var(--color-border);
		border-radius: var(--r-tray);
		padding: 6px;
	}
	.tray-head {
		display: flex;
		justify-content: space-between;
		align-items: center;
		padding: 5px 10px 7px;
		font-family: var(--font-mono);
		font-size: 11px;
	}
	.path {
		color: var(--color-fg);
		font-weight: 500;
	}
	.meta {
		color: var(--color-fg-faint);
	}
	.inner {
		flex: 1;
		background: var(--color-code-bg);
		border: 1px solid var(--color-border);
		border-radius: var(--r-card);
		overflow: hidden;
		display: flex;
		flex-direction: column;
	}
	.code-scroll {
		overflow: auto;
		flex: 1;
		padding: 6px 0;
	}
	table {
		width: 100%;
		border-collapse: collapse;
		font-family: var(--font-mono);
		font-size: 12px;
		line-height: 1.6;
	}
	.ln {
		width: 44px;
		padding: 0 10px 0 8px;
		text-align: right;
		color: var(--color-fg-faint);
		user-select: none;
		vertical-align: top;
	}
	.src {
		padding: 0 14px 0 6px;
		white-space: pre;
		color: var(--color-fg);
	}
	.empty {
		padding: 24px;
		color: var(--color-fg-muted);
		font-size: 13px;
	}
</style>
