<main class="settings-shell">
	<a class="back" href="/">
		<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
			<path d="M19 12H5" />
			<path d="m12 19-7-7 7-7" />
		</svg>
		<span>Back to review</span>
	</a>

	<section class="card">
		<div class="head">
			<span class="ico" aria-hidden="true">
				<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round">
					<line x1="4" y1="7" x2="20" y2="7" />
					<line x1="4" y1="17" x2="20" y2="17" />
					<circle cx="9" cy="7" r="2.5" fill="var(--color-surface, #fff)" />
					<circle cx="15" cy="17" r="2.5" fill="var(--color-surface, #fff)" />
				</svg>
			</span>
			<div>
				<h1>Settings</h1>
				<p>Configure your review workspace preferences and top-bar goal here.</p>
			</div>
		</div>
		<p class="hint">
			Goal metric (weekly review target, leaderboard rank progress, etc.) will be configurable from this page.
		</p>
	</section>
</main>

<style>
	.settings-shell {
		max-width: 640px;
		margin: 0 auto;
		padding: 36px 20px;
		display: flex;
		flex-direction: column;
		gap: 18px;
	}
	.back {
		display: inline-flex;
		align-items: center;
		gap: 6px;
		align-self: flex-start;
		color: var(--color-fg-muted);
		text-decoration: none;
		font-size: 13px;
		font-weight: 500;
		padding: 6px 10px;
		border-radius: 9px;
	}
	.back:hover {
		background: rgba(15, 17, 21, 0.05);
		color: var(--color-fg);
	}
	.card {
		background: var(--color-surface);
		border: 1px solid var(--color-frame-border, rgba(15, 17, 21, 0.1));
		border-radius: 16px;
		padding: 20px;
		display: flex;
		flex-direction: column;
		gap: 14px;
	}
	.head {
		display: flex;
		align-items: center;
		gap: 12px;
	}
	.ico {
		width: 38px;
		height: 38px;
		border-radius: 12px;
		background: rgba(15, 17, 21, 0.05);
		display: grid;
		place-items: center;
		flex-shrink: 0;
	}
	h1 {
		margin: 0;
		font-family: var(--font-display);
		font-size: 18px;
		font-weight: 800;
	}
	p {
		margin: 2px 0 0;
		font-size: 13px;
		color: var(--color-fg-muted);
		line-height: 1.45;
	}
	.hint {
		margin: 0;
		padding: 12px 14px;
		border-radius: 11px;
		background: rgba(15, 17, 21, 0.04);
		font-size: 12.5px;
	}
</style>
