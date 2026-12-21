<script lang="ts">
	import Cube from 'phosphor-svelte/lib/Cube';
	import Circuitry from 'phosphor-svelte/lib/Circuitry';

	let {
		cadFiles = [],
		pcbFiles = []
	}: {
		cadFiles?: string[];
		pcbFiles?: string[];
	} = $props();
</script>

<div class="hw-grid">
	<section class="tray">
		<header class="tray-head">
			<span class="mono-label">
				<Cube size={14} weight="duotone" />
				<span>3D CAD</span>
			</span>
			<span class="count num">{cadFiles.length} file{cadFiles.length === 1 ? '' : 's'}</span>
		</header>
		<div class="inner">
			{#if cadFiles.length === 0}
				<div class="empty">No CAD assets detected in repository.</div>
			{:else}
				<div class="stage">
					<svg class="wireframe" viewBox="0 0 120 72" fill="none" aria-hidden="true">
						<path d="M60 8L104 26V46L60 64L16 46V26L60 8Z" stroke="currentColor" stroke-width="1.25" />
						<path d="M16 26L60 44L104 26" stroke="currentColor" stroke-width="1.25" />
						<path d="M60 44V64" stroke="currentColor" stroke-width="1.25" />
						<path d="M60 8V28M16 46L60 28L104 46" stroke="currentColor" stroke-width="1" stroke-dasharray="3 3" opacity="0.5" />
					</svg>
					<span class="stage-cap">three.js + OpenCascade GLB preview slot</span>
				</div>
				<ul class="file-list">
					{#each cadFiles as f (f)}
						<li>
							<span class="ext">{f.split('.').pop()?.toUpperCase()}</span>
							<code>{f}</code>
						</li>
					{/each}
				</ul>
			{/if}
		</div>
	</section>

	<section class="tray">
		<header class="tray-head">
			<span class="mono-label">
				<Circuitry size={14} weight="duotone" />
				<span>PCB &amp; Schematic</span>
			</span>
			<span class="count num">{pcbFiles.length} file{pcbFiles.length === 1 ? '' : 's'}</span>
		</header>
		<div class="inner">
			{#if pcbFiles.length === 0}
				<div class="empty">No PCB or schematic files detected.</div>
			{:else}
				<div class="stage">
					<svg class="wireframe" viewBox="0 0 120 72" fill="none" aria-hidden="true">
						<rect x="20" y="14" width="80" height="44" rx="4" stroke="currentColor" stroke-width="1.25" />
						<circle cx="28" cy="22" r="2.5" stroke="currentColor" stroke-width="1.2" />
						<circle cx="92" cy="22" r="2.5" stroke="currentColor" stroke-width="1.2" />
						<circle cx="28" cy="50" r="2.5" stroke="currentColor" stroke-width="1.2" />
						<circle cx="92" cy="50" r="2.5" stroke="currentColor" stroke-width="1.2" />
						<rect x="44" y="25" width="32" height="22" rx="2" stroke="currentColor" stroke-width="1.2" />
						<path d="M28 36H44M76 36H92M60 14V25M60 47V58" stroke="currentColor" stroke-width="1.1" stroke-dasharray="2.5 2.5" opacity="0.55" />
					</svg>
					<span class="stage-cap">KiCanvas + @tracespace Gerber slot</span>
				</div>
				<ul class="file-list">
					{#each pcbFiles as f (f)}
						<li>
							<span class="ext">{f.split('.').pop()?.toUpperCase()}</span>
							<code>{f}</code>
						</li>
					{/each}
				</ul>
			{/if}
		</div>
	</section>
</div>

<style>
	.hw-grid {
		display: grid;
		grid-template-columns: repeat(auto-fit, minmax(280px, 1fr));
		gap: 12px;
	}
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
		padding: 6px 10px 8px;
	}
	.mono-label {
		display: inline-flex;
		align-items: center;
		gap: 6px;
		font-family: var(--font-mono);
		font-size: 11px;
		font-weight: 500;
		color: var(--color-fg-muted);
		letter-spacing: 0.01em;
	}
	.count {
		font-size: 11px;
		color: var(--color-fg-faint);
	}
	.inner {
		background: var(--color-surface);
		border: 1px solid var(--color-border);
		border-radius: var(--r-card);
		overflow: hidden;
		flex: 1;
	}
	.stage {
		height: 118px;
		display: flex;
		flex-direction: column;
		align-items: center;
		justify-content: center;
		gap: 8px;
		background:
			radial-gradient(var(--color-border-strong) 0.75px, transparent 0.75px) 0 0 / 14px 14px,
			var(--color-code-bg);
		border-bottom: 1px solid var(--color-border);
		color: var(--color-fg-muted);
	}
	.wireframe {
		width: 110px;
		height: 64px;
		opacity: 0.65;
	}
	.stage-cap {
		font-family: var(--font-mono);
		font-size: 10.5px;
		color: var(--color-fg-faint);
	}
	.file-list {
		list-style: none;
		margin: 0;
		padding: 6px;
		display: flex;
		flex-direction: column;
		gap: 2px;
	}
	.file-list li {
		display: flex;
		align-items: center;
		gap: 8px;
		padding: 6px 8px;
		border-radius: var(--r-control);
		font-size: 12px;
	}
	.file-list li:hover {
		background: var(--color-surface-2);
	}
	.ext {
		font-family: var(--font-mono);
		font-size: 9.5px;
		font-weight: 600;
		padding: 2px 6px;
		border-radius: 5px;
		background: var(--color-surface-2);
		color: var(--color-fg-muted);
		flex-shrink: 0;
	}
	code {
		font-family: var(--font-mono);
		font-size: 11.5px;
		color: var(--color-fg-2);
		overflow: hidden;
		text-overflow: ellipsis;
		white-space: nowrap;
	}
	.empty {
		padding: 24px 14px;
		font-size: 12.5px;
		color: var(--color-fg-muted);
	}
</style>
