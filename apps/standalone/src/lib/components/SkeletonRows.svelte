<script lang="ts">
	let {
		groups = 2,
		rowsPerGroup = 4,
		showOrderIndex = false
	}: {
		groups?: number;
		rowsPerGroup?: number;
		showOrderIndex?: boolean;
	} = $props();
</script>

<div class="sk-cards" aria-busy="true" aria-label="Loading submissions">
	{#each Array(groups) as _, gi (gi)}
		<section class="sk-tray">
			<div class="sk-tray-head">
				<span class="sk-bar sk-head-title"></span>
				<span class="sk-bar sk-head-ring"></span>
			</div>
			<div class="sk-tray-body">
				{#each Array(rowsPerGroup) as __, ri (ri)}
					<div class="sk-row">
						<div class="sk-left">
							{#if showOrderIndex}
								<span class="sk-bar sk-idx"></span>
							{/if}
							<span class="sk-thumb"></span>
							<div class="sk-lines">
								<span class="sk-bar sk-title" style="width: {52 + ((gi * 17 + ri * 23) % 36)}%"></span>
								<span class="sk-bar sk-sub" style="width: {34 + ((gi * 13 + ri * 19) % 28)}%"></span>
							</div>
						</div>
						<div class="sk-right">
							<span class="sk-bar sk-pill"></span>
							<span class="sk-bar sk-meta"></span>
						</div>
					</div>
				{/each}
			</div>
		</section>
	{/each}
</div>

<style>
	.sk-cards {
		display: flex;
		flex-direction: column;
		gap: 14px;
	}
	.sk-tray {
		background: var(--color-surface-2);
		border: 1px solid var(--color-border-strong);
		border-radius: 14px;
		padding: 4px;
	}
	.sk-tray-head {
		display: flex;
		align-items: center;
		justify-content: space-between;
		padding: 9px 12px;
	}
	.sk-tray-body {
		background: var(--color-surface);
		border: 1px solid var(--color-border);
		border-radius: 10px;
		overflow: hidden;
	}
	.sk-row {
		display: flex;
		align-items: center;
		justify-content: space-between;
		gap: 20px;
		padding: 10px 14px;
		border-bottom: 1px solid var(--color-border);
	}
	.sk-row:last-child {
		border-bottom: 0;
	}
	.sk-left {
		display: flex;
		align-items: center;
		gap: 12px;
		flex: 1;
		min-width: 0;
	}
	.sk-idx {
		width: 14px;
		height: 12px;
		flex-shrink: 0;
	}
	.sk-thumb {
		width: 80px;
		height: 45px;
		border-radius: 8px;
		flex-shrink: 0;
		background: var(--color-surface-2);
		position: relative;
		overflow: hidden;
	}
	.sk-lines {
		display: flex;
		flex-direction: column;
		gap: 7px;
		flex: 1;
		max-width: 340px;
	}
	.sk-right {
		display: flex;
		align-items: center;
		gap: 10px;
		flex-shrink: 0;
	}
	.sk-bar {
		display: block;
		border-radius: 6px;
		background: var(--color-surface-2);
		position: relative;
		overflow: hidden;
	}
	.sk-head-title {
		width: 112px;
		height: 14px;
	}
	.sk-head-ring {
		width: 44px;
		height: 20px;
		border-radius: 999px;
	}
	.sk-title {
		height: 13px;
	}
	.sk-sub {
		height: 10px;
		opacity: 0.8;
	}
	.sk-pill {
		width: 68px;
		height: 22px;
		border-radius: 999px;
	}
	.sk-meta {
		width: 44px;
		height: 22px;
		border-radius: 999px;
	}
	.sk-bar::after,
	.sk-thumb::after {
		content: '';
		position: absolute;
		inset: 0;
		transform: translateX(-100%);
		background: linear-gradient(
			90deg,
			transparent 0%,
			color-mix(in srgb, var(--color-fg) 6%, transparent) 50%,
			transparent 100%
		);
		animation: sk-shimmer 1.35s ease-in-out infinite;
	}
	@keyframes sk-shimmer {
		100% {
			transform: translateX(100%);
		}
	}
	@media (prefers-reduced-motion: reduce) {
		.sk-bar::after,
		.sk-thumb::after {
			animation: none;
		}
	}
</style>
