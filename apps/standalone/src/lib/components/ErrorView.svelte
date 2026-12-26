<script lang="ts">
	import { onMount } from 'svelte';
	import { browser } from '$app/environment';
	import { page } from '$app/state';
	import {
		applyThemePreference,
		loadPreferences,
		savePreferences,
		type ThemePreference
	} from '$lib/preferences';
	import BrandMark from '$lib/components/BrandMark.svelte';

	let {
		status: statusProp,
		message: messageProp,
		embedded = false
	}: {
		status?: number;
		message?: string;
		embedded?: boolean;
	} = $props();

	let isReviewer = $derived(Boolean(page.data?.isReviewer));
	let rawStatus = $derived(statusProp ?? page.status ?? 500);
	// Hide internal auth/route existence from non-reviewers by always presenting a clean 404
	let status = $derived(isReviewer ? rawStatus : 404);
	let rawMessage = $derived(isReviewer ? (messageProp ?? page.error?.message ?? '') : '');
	let pathname = $derived(page.url.pathname);
	let effectiveTheme = $state<'light' | 'dark'>('light');

	type Tone = 'neutral' | 'warn' | 'danger' | 'info';

	let meta = $derived.by((): { title: string; subtitle: string; tone: Tone; label: string } => {
		switch (status) {
			case 401:
				return {
					title: 'Sign in required',
					subtitle: 'This workspace route requires an active reviewer session',
					tone: 'info',
					label: 'Unauthorized'
				};
			case 403:
				return {
					title: 'Access restricted',
					subtitle: 'Your current reviewer role does not have permission for this page',
					tone: 'warn',
					label: 'Forbidden'
				};
			case 404:
				return {
					title: 'Page not found',
					subtitle: 'The page you tried to open does not exist or was moved',
					tone: 'neutral',
					label: 'Not found'
				};
			case 409:
				return {
					title: 'Review conflict',
					subtitle: 'This submission was updated or finalized by another reviewer',
					tone: 'warn',
					label: 'Conflict'
				};
			case 503:
				return {
					title: 'Service unavailable',
					subtitle: 'A required database or background service could not be reached right now',
					tone: 'warn',
					label: 'Unavailable'
				};
			default:
				if (status >= 400 && status < 500) {
					return {
						title: 'Request could not be completed',
						subtitle: 'Double-check the URL or return to the queue',
						tone: 'warn',
						label: 'Client error'
					};
				}
				return {
					title: 'Something went wrong',
					subtitle: 'An unexpected error occurred while loading this view',
					tone: 'danger',
					label: 'Server error'
				};
		}
	});

	let showDetail = $derived(
		isReviewer &&
			Boolean(
				rawMessage &&
					rawMessage !== 'Not Found' &&
					rawMessage !== 'Internal Error' &&
					rawMessage.toLowerCase() !== meta.label.toLowerCase() &&
					rawMessage.toLowerCase() !== meta.title.toLowerCase()
			)
	);

	function toggleQuickTheme() {
		const prefs = loadPreferences();
		const next: ThemePreference = effectiveTheme === 'light' ? 'dark' : 'light';
		savePreferences({ ...prefs, theme: next });
		effectiveTheme = applyThemePreference(next);
	}

	function goBack() {
		if (!browser) return;
		if (window.history.length > 1) {
			window.history.back();
		} else {
			window.location.assign('/queue');
		}
	}

	onMount(() => {
		const prefs = loadPreferences();
		effectiveTheme = applyThemePreference(prefs.theme);

		const mq = window.matchMedia('(prefers-color-scheme: dark)');
		const onSystemChange = () => {
			if (loadPreferences().theme === 'auto') {
				effectiveTheme = applyThemePreference('auto');
			}
		};
		mq.addEventListener('change', onSystemChange);
		return () => mq.removeEventListener('change', onSystemChange);
	});
</script>

<svelte:head>
	<title>{status} — {meta.title}{isReviewer ? ' — URTK' : ''}</title>
</svelte:head>

<div class="er-shell" class:is-embedded={embedded} class:no-topbar={!embedded && !isReviewer}>
	{#if !embedded && isReviewer}
		<header class="er-topbar">
			<div class="er-top-left">
				<BrandMark />
				<span class="er-crumb-sep" aria-hidden="true">/</span>
				<span class="er-crumb">Error {status}</span>
			</div>

			<div class="er-top-right">
				<button
					type="button"
					class="er-icon-btn t-press"
					onclick={toggleQuickTheme}
					title={effectiveTheme === 'light' ? 'Switch to dark mode' : 'Switch to light mode'}
					aria-label="Toggle color theme"
				>
					{#if effectiveTheme === 'light'}
						<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 3a6 6 0 0 0 9 9 9 9 0 1 1-9-9Z"/></svg>
					{:else}
						<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="12" cy="12" r="4"/><path d="M12 2v2M12 20v2M4.93 4.93l1.41 1.41M17.66 17.66l1.41 1.41M2 12h2M20 12h2M6.34 17.66l-1.41 1.41M19.07 4.93l-1.41 1.41"/></svg>
					{/if}
				</button>
			</div>
		</header>
	{/if}

	<main class="er-frame">
		<div class="er-stage">
			<section class="er-tray tone-{meta.tone}" aria-labelledby="er-title">
				<div class="er-tray-head">
					<span class="er-badge tone-{meta.tone} num">
						<span class="er-dot" aria-hidden="true"></span>
						HTTP {status} · {meta.label}
					</span>
					{#if isReviewer}
						<span class="er-path num" title={pathname}>{pathname}</span>
					{/if}
				</div>

				<div class="er-card">
					<svg class="er-wm" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
						{#if status === 404}
							<circle cx="11" cy="11" r="8"/><path d="m21 21-4.3-4.3"/><path d="M8 11h6"/>
						{:else if status === 403 || status === 401}
							<rect x="3" y="11" width="18" height="11" rx="2"/><path d="M7 11V7a5 5 0 0 1 10 0v4"/>
						{:else if status === 503 || status === 409}
							<circle cx="12" cy="12" r="10"/><line x1="12" y1="8" x2="12" y2="12"/><line x1="12" y1="16" x2="12.01" y2="16"/>
						{:else}
							<path d="m21.73 18-8-14a2 2 0 0 0-3.48 0l-8 14A2 2 0 0 0 4 21h16a2 2 0 0 0 1.73-3Z"/><line x1="12" y1="9" x2="12" y2="13"/><line x1="12" y1="17" x2="12.01" y2="17"/>
						{/if}
					</svg>

					<div class="er-code num" aria-hidden="true">{status}</div>
					<h1 id="er-title">{meta.title}</h1>
					<p class="er-sub">{meta.subtitle}</p>

					{#if showDetail}
						<div class="er-detail" role="note">
							<code>{rawMessage}</code>
						</div>
					{/if}

					{#if isReviewer}
						<div class="er-actions">
							<a class="er-btn-primary t-press" href="/queue">
								<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="3" y="4" width="18" height="16" rx="3"/><path d="M3 13h5l2 3h4l2-3h5"/></svg>
								<span>Back to Queue</span>
							</a>
							<button type="button" class="er-btn t-press" onclick={goBack}>
								<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="m12 19-7-7 7-7"/><path d="M19 12H5"/></svg>
								<span>Go back</span>
							</button>
						</div>
					{/if}
				</div>
			</section>
		</div>
	</main>
</div>

<style>
	.er-shell {
		min-height: 100vh;
		display: flex;
		flex-direction: column;
		background: var(--color-tray);
		color: var(--color-fg);
		font-family: var(--font-sans);
	}
	.er-shell.is-embedded {
		min-height: 100%;
		background: transparent;
	}
	.er-topbar {
		height: 48px;
		padding: 0 16px;
		display: flex;
		align-items: center;
		justify-content: space-between;
		gap: 12px;
		flex-shrink: 0;
	}
	.er-top-left {
		display: flex;
		align-items: center;
		gap: 8px;
		min-width: 0;
	}
	.er-crumb-sep {
		color: var(--color-fg-faint);
		font-size: 13px;
	}
	.er-crumb {
		font-size: 13px;
		font-weight: 600;
		color: var(--color-fg-muted);
		white-space: nowrap;
	}
	.er-top-right {
		display: flex;
		align-items: center;
		gap: 6px;
	}
	.er-icon-btn {
		width: 28px;
		height: 28px;
		border-radius: 999px;
		border: 1px solid var(--color-frame-border);
		background: var(--color-surface);
		color: var(--color-fg-muted);
		display: grid;
		place-items: center;
		cursor: pointer;
		transition: color 120ms ease, border-color 120ms ease, background-color 120ms ease;
	}
	.er-icon-btn:hover {
		color: var(--color-fg);
		border-color: var(--color-border-strong);
	}

	.er-frame {
		flex: 1;
		margin: 0 12px 12px;
		background: var(--color-bg);
		border: 1px solid var(--color-frame-border);
		border-radius: var(--r-tray);
		display: flex;
		align-items: center;
		justify-content: center;
		padding: 32px 20px;
	}
	.is-embedded .er-frame {
		margin: 0;
		border: 0;
		background: transparent;
		padding: 24px 16px;
	}
	.no-topbar .er-frame {
		margin: 12px;
	}
	.er-stage {
		width: 100%;
		max-width: 520px;
	}

	.er-tray {
		background: var(--color-surface-2);
		border: 1px solid var(--color-border-strong);
		border-radius: var(--r-tray);
		padding: 7px;
		display: flex;
		flex-direction: column;
		gap: 7px;
		box-shadow: var(--shadow-xs);
	}
	.er-tray-head {
		display: flex;
		align-items: center;
		justify-content: space-between;
		gap: 10px;
		padding: 4px 8px 1px;
		min-width: 0;
	}
	.er-badge {
		display: inline-flex;
		align-items: center;
		gap: 6px;
		padding: 3px 9px;
		border-radius: var(--r-pill);
		font-size: 11px;
		font-weight: 700;
		letter-spacing: 0.01em;
		white-space: nowrap;
		background: var(--color-surface);
		color: var(--color-fg-2);
		border: 1px solid var(--color-border);
	}
	.er-dot {
		width: 6px;
		height: 6px;
		border-radius: 999px;
		background: var(--color-fg-muted);
	}
	.er-badge.tone-info {
		background: var(--color-info-soft);
		color: var(--color-info-text);
		border-color: transparent;
	}
	.er-badge.tone-info .er-dot {
		background: var(--color-info-dot);
		box-shadow: 0 0 0 3px var(--color-info-halo);
	}
	.er-badge.tone-warn {
		background: var(--color-warn-soft);
		color: var(--color-warn-text);
		border-color: transparent;
	}
	.er-badge.tone-warn .er-dot {
		background: var(--color-warn-dot);
		box-shadow: 0 0 0 3px var(--color-warn-halo);
	}
	.er-badge.tone-danger {
		background: var(--color-danger-soft);
		color: var(--color-danger-text);
		border-color: transparent;
	}
	.er-badge.tone-danger .er-dot {
		background: var(--color-danger-dot);
		box-shadow: 0 0 0 3px var(--color-danger-halo);
	}
	.er-path {
		font-family: var(--font-mono);
		font-size: 11px;
		color: var(--color-fg-faint);
		overflow: hidden;
		text-overflow: ellipsis;
		white-space: nowrap;
		min-width: 0;
	}

	.er-card {
		position: relative;
		overflow: hidden;
		background: var(--color-surface);
		border: 1px solid var(--color-border);
		border-radius: var(--r-card);
		padding: 34px 28px 28px;
		display: flex;
		flex-direction: column;
		align-items: flex-start;
		gap: 10px;
	}
	.tone-info .er-card {
		background: radial-gradient(
			circle at 96% 10%,
			color-mix(in srgb, var(--color-info-dot) 11%, transparent) 0%,
			var(--color-surface) 62%
		);
	}
	.tone-warn .er-card {
		background: radial-gradient(
			circle at 96% 10%,
			color-mix(in srgb, var(--color-warn-dot) 12%, transparent) 0%,
			var(--color-surface) 62%
		);
	}
	.tone-danger .er-card {
		background: radial-gradient(
			circle at 96% 10%,
			color-mix(in srgb, var(--color-danger-dot) 12%, transparent) 0%,
			var(--color-surface) 62%
		);
	}
	.tone-neutral .er-card {
		background: radial-gradient(
			circle at 96% 10%,
			color-mix(in srgb, var(--color-fg) 6%, transparent) 0%,
			var(--color-surface) 62%
		);
	}
	.er-wm {
		position: absolute;
		right: -18px;
		bottom: -22px;
		width: 152px;
		height: 152px;
		color: var(--color-fg);
		opacity: 0.045;
		pointer-events: none;
	}
	.tone-info .er-wm {
		color: var(--color-info-dot);
		opacity: 0.1;
	}
	.tone-warn .er-wm {
		color: var(--color-warn-dot);
		opacity: 0.11;
	}
	.tone-danger .er-wm {
		color: var(--color-danger-dot);
		opacity: 0.11;
	}

	.er-code {
		position: relative;
		font-family: var(--font-display);
		font-size: 56px;
		font-weight: 800;
		line-height: 0.95;
		letter-spacing: -0.045em;
		color: var(--color-fg);
	}
	.er-card h1 {
		position: relative;
		margin: 4px 0 0;
		font-family: var(--font-display);
		font-size: 24px;
		font-weight: 800;
		letter-spacing: -0.025em;
		line-height: 1.15;
		color: var(--color-fg);
	}
	.er-sub {
		position: relative;
		margin: 0;
		font-size: 13.5px;
		line-height: 1.5;
		color: var(--color-fg-muted);
		max-width: 44ch;
	}
	.er-detail {
		position: relative;
		margin-top: 4px;
		padding: 8px 11px;
		border-radius: var(--r-control);
		background: var(--color-surface-2);
		border: 1px solid var(--color-border);
		max-width: 100%;
		overflow-x: auto;
	}
	.er-detail code {
		font-family: var(--font-mono);
		font-size: 11.5px;
		color: var(--color-fg-2);
		word-break: break-word;
	}

	.er-actions {
		position: relative;
		margin-top: 10px;
		display: flex;
		align-items: center;
		flex-wrap: wrap;
		gap: 8px;
	}
	.er-btn-primary,
	.er-btn {
		display: inline-flex;
		align-items: center;
		gap: 7px;
		height: 36px;
		padding: 0 15px;
		border-radius: var(--r-pill);
		font-size: 13px;
		font-weight: 600;
		text-decoration: none;
		cursor: pointer;
		transition: background-color 140ms ease, border-color 140ms ease, color 140ms ease,
			transform 110ms ease;
	}
	.er-btn-primary {
		background: var(--color-cta);
		color: var(--color-on-cta);
		border: 1px solid transparent;
	}
	.er-btn-primary:hover {
		background: var(--color-cta-hover);
	}
	.er-btn {
		background: var(--color-surface);
		color: var(--color-fg);
		border: 1px solid var(--color-border-strong);
		box-shadow: var(--shadow-xs);
	}
	.er-btn:hover {
		background: var(--color-surface-2);
	}

	@media (max-width: 520px) {
		.er-frame {
			margin: 0 8px 8px;
			padding: 18px 12px;
		}
		.er-card {
			padding: 24px 20px 22px;
		}
		.er-code {
			font-size: 44px;
		}
	}
</style>
