<script lang="ts">
	import type { FileNode } from '@urtk/types';
	import Self from './FileTree.svelte';

	let {
		nodes,
		selectedPath = '',
		onSelect,
		depth = 0
	}: {
		nodes: FileNode[];
		selectedPath?: string;
		onSelect: (file: FileNode) => void;
		depth?: number;
	} = $props();

	let collapsed = $state<Record<string, boolean>>({});

	function toggle(path: string) {
		collapsed[path] = !collapsed[path];
	}
</script>

<ul class="urtk-tree" style="--depth: {depth}">
	{#each nodes as node (node.path)}
		<li>
			{#if node.kind === 'dir'}
				<button type="button" class="tree-row dir" onclick={() => toggle(node.path)}>
					<span class="glyph">{collapsed[node.path] ? '▸' : '▾'}</span>
					<span class="name">{node.name}/</span>
				</button>
				{#if node.children && !collapsed[node.path]}
					<Self nodes={node.children} {selectedPath} {onSelect} depth={depth + 1} />
				{/if}
			{:else}
				<button
					type="button"
					class="tree-row file"
					class:active={selectedPath === node.path}
					onclick={() => onSelect(node)}
				>
					<span class="glyph">·</span>
					<span class="name">{node.name}</span>
				</button>
			{/if}
		</li>
	{/each}
</ul>

<style>
	.urtk-tree {
		list-style: none;
		margin: 0;
		padding: 0;
		font-family: var(--font-mono, ui-monospace, SFMono-Regular, Menlo, monospace);
		font-size: 12px;
	}
	.tree-row {
		width: 100%;
		display: flex;
		align-items: center;
		gap: 6px;
		padding: 4px 8px 4px calc(8px + var(--depth, 0) * 14px);
		border: 0;
		background: transparent;
		color: var(--color-fg, #e6e8ec);
		text-align: left;
		cursor: pointer;
		border-radius: 4px;
	}
	.tree-row:hover {
		background: var(--color-surface-hover, rgba(255, 255, 255, 0.06));
	}
	.tree-row.active {
		background: var(--color-accent-soft, rgba(99, 102, 241, 0.22));
		color: var(--color-accent-fg, #c7d2fe);
	}
	.tree-row.dir .name {
		color: var(--color-fg-muted, #9aa4b2);
		font-weight: 600;
	}
	.glyph {
		width: 10px;
		opacity: 0.7;
	}
	.name {
		overflow: hidden;
		text-overflow: ellipsis;
		white-space: nowrap;
	}
</style>
