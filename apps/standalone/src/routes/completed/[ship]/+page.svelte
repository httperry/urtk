<script lang="ts">
	import { goto, invalidateAll } from '$app/navigation';
	import { onMount, untrack } from 'svelte';
	import type { ShipSnapshot } from '@urtk/types';
	import { clearReviewDraft, ReviewWorkspace } from '@urtk/workspace';
	import TimeTrackerTab from '$lib/components/TimeTrackerTab.svelte';
	import { createHttpAdapter } from '$lib/http-adapter';
	import { safeHref } from '$lib/safe-url';
	import {
		DEFAULT_PREFERENCES,
		loadPreferences,
		type UserPreferences
	} from '$lib/preferences';
	import {
		getEnabledTimeTrackers,
		getTimeTrackerColorMap,
		getVisibleBottomTabs,
		getVisibleSidebarTabs,
		resolveYswsConfig,
		type YswsConfigOverride,
		type YswsCustomModule
	} from '$lib/ysws-config';

	let { data } = $props();
	const adapter = createHttpAdapter({
		initialShipPayload: untrack(() => data.initialShipPayload),
		emojisEndpoint: untrack(() => (data.emojisEnabled ? '/api/emojis' : undefined))
	});
	$effect(() => {
		if (data.initialShipPayload) {
			adapter.seedShip(data.initialShipPayload);
		}
	});
	let prefs = $state<UserPreferences>({
		...DEFAULT_PREFERENCES,
		shortcuts: { ...DEFAULT_PREFERENCES.shortcuts }
	});
	let reopenOpen = $state(false);
	let reopening = $state(false);
	let reopenError = $state<string | null>(null);
	let editing = $state(false);
	let savedStatusOverride = $state<string | null>(null);

	function outcomeToStatusLabel(outcome: string): string {
		if (outcome === 'approved') return 'Approved';
		if (outcome === 'approved_with_hours_cut') return 'Hours cut';
		if (outcome === 'changes_requested') return 'Returned';
		if (outcome === 'rejected') return 'Rejected';
		return outcome;
	}

	onMount(() => {
		prefs = loadPreferences();
		const onPrefs = () => {
			prefs = loadPreferences();
		};
		const onClickOutside = () => {
			reopenOpen = false;
		};
		window.addEventListener('urtk-preferences-changed', onPrefs);
		window.addEventListener('click', onClickOutside);
		return () => {
			window.removeEventListener('urtk-preferences-changed', onPrefs);
			window.removeEventListener('click', onClickOutside);
		};
	});

	let rawOverride = $derived((data as { yswsConfig?: YswsConfigOverride }).yswsConfig);
	let baseResolved = $derived(resolveYswsConfig(rawOverride));
	let iframeModules = $derived(
		(baseResolved.customModules ?? []).filter((m) => m.type === 'iframe')
	);
	let iframeModuleMap = $derived(
		Object.fromEntries(iframeModules.map((m) => [m.id, m])) as Record<string, YswsCustomModule>
	);

	let yswsConfig = $derived.by(() => {
		const baseAdd = [
			{
				id: 'time',
				label: 'Time',
				icon: 'history' as const,
				visible: true,
				order: 55,
				component: TimeTrackerTab
			},
			...iframeModules.map((mod, idx) => ({
				id: mod.id,
				label: mod.tabLabel?.trim() || mod.name,
				icon: 'sparkles' as const,
				visible: true,
				order: 70 + idx * 5,
				isCustom: true
			}))
		];
		const resolved = resolveYswsConfig({
			...rawOverride,
			review: {
				...rawOverride?.review,
				bottomTabs: {
					...rawOverride?.review?.bottomTabs,
					add: [...baseAdd, ...(rawOverride?.review?.bottomTabs?.add ?? [])]
				}
			}
		});
		const replaceIds = new Set(rawOverride?.review?.bottomTabs?.replace?.map((t) => t.id) ?? []);
		const hideIds = new Set(rawOverride?.review?.bottomTabs?.hide ?? []);
		const presentIds = new Set(resolved.review.bottomTabs.map((t) => t.id));
		const missingBaseAdd = baseAdd.filter(
			(tab) => !presentIds.has(tab.id) && !replaceIds.has(tab.id) && !hideIds.has(tab.id)
		);
		const normalizedTabs = resolved.review.bottomTabs.map((tab) =>
			tab.id === 'time' && !tab.component ? { ...tab, component: TimeTrackerTab } : tab
		);
		return {
			...resolved,
			review: {
				...resolved.review,
				bottomTabs:
					missingBaseAdd.length > 0 ? [...normalizedTabs, ...missingBaseAdd] : normalizedTabs
			}
		};
	});
	let sidebarTabs = $derived(
		getVisibleSidebarTabs(yswsConfig).filter((t) => t.id !== 'pinboard')
	);
	let bottomTabs = $derived(getVisibleBottomTabs(yswsConfig));
	let enabledTrackers = $derived(getEnabledTimeTrackers(yswsConfig).map((t) => t.id));
	let trackerColors = $derived(getTimeTrackerColorMap(yswsConfig));

	function buildSafeIframeSrc(baseUrl: string, ship: ShipSnapshot): string | undefined {
		const safeBase = safeHref(baseUrl);
		if (!safeBase) return undefined;
		try {
			const origin = typeof window !== 'undefined' ? window.location.origin : 'https://localhost';
			const isRelative = safeBase.startsWith('/');
			const parsed = new URL(safeBase, origin);
			if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') return undefined;
			parsed.searchParams.set('shipId', ship.id);
			parsed.searchParams.set('kind', ship.kind);
			return isRelative
				? `${parsed.pathname}${parsed.search}${parsed.hash}`
				: parsed.toString();
		} catch {
			return undefined;
		}
	}

	async function reopenShip(shipId: string, target: 'first_pass' | 'second_pass') {
		if (reopening) return;
		reopening = true;
		reopenError = null;
		try {
			const res = await fetch(`/api/ships/${encodeURIComponent(shipId)}/reopen`, {
				method: 'POST',
				headers: { 'content-type': 'application/json' },
				body: JSON.stringify({ target })
			});
			const payload = (await res.json().catch(() => ({}))) as { error?: string };
			if (!res.ok) {
				reopenError = payload.error ?? 'Could not reopen this review';
				return;
			}
			clearReviewDraft(data.draftScopeKey, shipId);
			reopenOpen = false;
			await goto(target === 'second_pass' ? '/queue?bucket=second_pass' : '/queue');
		} catch {
			reopenError = 'Network error while reopening review';
		} finally {
			reopening = false;
		}
	}
</script>

<svelte:head>
	<title>Completed Review — URTK</title>
</svelte:head>

{#snippet customTabContent(tabId: string, ship: ShipSnapshot)}
	{@const mod = iframeModuleMap[tabId]}
	{@const iframeSrc = mod ? buildSafeIframeSrc(mod.url, ship) : undefined}
	{#if mod && iframeSrc}
		<div class="cm-frame-wrap">
			<div class="cm-frame-head">
				<span class="cm-frame-name">{mod.name}</span>
				<span class="cm-frame-badge">Sandboxed module</span>
				<a class="cm-frame-open" href={iframeSrc} target="_blank" rel="noreferrer noopener">
					Open in tab ↗
				</a>
			</div>
			<iframe
				title={mod.name}
				src={iframeSrc}
				class="cm-iframe"
				sandbox="allow-scripts allow-forms"
				referrerpolicy="no-referrer"
			></iframe>
		</div>
	{/if}
{/snippet}

{#snippet readonlyHeaderAction(ship: ShipSnapshot)}
	{#if editing}
		<div class="ro-menu-wrap" data-tour="ro-reopen">
			{#if data.canReopen}
				<button
					type="button"
					class="ro-action-btn"
					onclick={(e) => {
						e.stopPropagation();
						reopenError = null;
						reopenOpen = !reopenOpen;
					}}
				>
					<svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.1" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
						<path d="M3 12a9 9 0 1 0 3-6.7L3 8" />
						<path d="M3 3v5h5" />
					</svg>
					<span>Return to queue</span>
				</button>
				{#if reopenOpen}
					<!-- svelte-ignore a11y_click_events_have_key_events -->
					<!-- svelte-ignore a11y_no_static_element_interactions -->
					<div class="ro-menu" onclick={(e) => e.stopPropagation()}>
						<button
							type="button"
							class="ro-menu-item"
							disabled={reopening}
							onclick={() => reopenShip(ship.id, 'first_pass')}
						>
							<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
								<line x1="8" y1="6" x2="21" y2="6" />
								<line x1="8" y1="12" x2="21" y2="12" />
								<line x1="8" y1="18" x2="21" y2="18" />
								<circle cx="4" cy="6" r="1" />
								<circle cx="4" cy="12" r="1" />
								<circle cx="4" cy="18" r="1" />
							</svg>
							<span>Send to 1st-pass queue</span>
						</button>
						<button
							type="button"
							class="ro-menu-item"
							disabled={reopening}
							onclick={() => reopenShip(ship.id, 'second_pass')}
						>
							<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
								<path d="M16 3h5v5" />
								<path d="M8 3H3v5" />
								<path d="M12 22v-8.3a4 4 0 0 0-1.172-2.872L3 3" />
								<path d="m15 9 6-6" />
							</svg>
							<span>Send to 2nd-pass queue</span>
						</button>
						{#if reopenError}
							<div class="ro-menu-err">{reopenError}</div>
						{/if}
					</div>
				{/if}
			{/if}
			<button
				type="button"
				class="ro-action-btn"
				onclick={() => {
					editing = false;
					reopenOpen = false;
				}}
			>
				<span>Cancel</span>
			</button>
		</div>
	{:else if data.canReopen || data.canEdit}
		<div class="ro-menu-wrap" data-tour="ro-reopen">
			<button
				type="button"
				class="ro-action-btn"
				onclick={(e) => {
					e.stopPropagation();
					reopenError = null;
					reopenOpen = !reopenOpen;
				}}
			>
				<svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.1" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
					<path d="M3 12a9 9 0 1 0 3-6.7L3 8" />
					<path d="M3 3v5h5" />
				</svg>
				<span>Reopen</span>
			</button>
			{#if reopenOpen}
				<!-- svelte-ignore a11y_click_events_have_key_events -->
				<!-- svelte-ignore a11y_no_static_element_interactions -->
				<div class="ro-menu" onclick={(e) => e.stopPropagation()}>
					{#if data.canEdit}
						<button
							type="button"
							class="ro-menu-item"
							onclick={() => {
								reopenOpen = false;
								editing = true;
							}}
						>
							<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
								<path d="M12 20h9" />
								<path d="M16.5 3.5a2.121 2.121 0 0 1 3 3L7 19l-4 1 1-4Z" />
							</svg>
							<span>Edit decision</span>
						</button>
					{/if}
					{#if data.canReopen}
						<button
							type="button"
							class="ro-menu-item"
							disabled={reopening}
							onclick={() => reopenShip(ship.id, 'first_pass')}
						>
							<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
								<line x1="8" y1="6" x2="21" y2="6" />
								<line x1="8" y1="12" x2="21" y2="12" />
								<line x1="8" y1="18" x2="21" y2="18" />
								<circle cx="4" cy="6" r="1" />
								<circle cx="4" cy="12" r="1" />
								<circle cx="4" cy="18" r="1" />
							</svg>
							<span>Send to 1st-pass queue</span>
						</button>
						<button
							type="button"
							class="ro-menu-item"
							disabled={reopening}
							onclick={() => reopenShip(ship.id, 'second_pass')}
						>
							<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
								<path d="M16 3h5v5" />
								<path d="M8 3H3v5" />
								<path d="M12 22v-8.3a4 4 0 0 0-1.172-2.872L3 3" />
								<path d="m15 9 6-6" />
							</svg>
							<span>Send to 2nd-pass queue</span>
						</button>
					{/if}
					{#if reopenError}
						<div class="ro-menu-err">{reopenError}</div>
					{/if}
				</div>
			{/if}
		</div>
	{/if}
{/snippet}

<ReviewWorkspace
	{adapter}
	initialShipId={data.shipId}
	reviewerName={data.reviewerName}
	reviewerAvatarUrl={data.reviewerAvatarUrl}
	draftScopeKey={data.draftScopeKey}
	{sidebarTabs}
	{bottomTabs}
	{customTabContent}
	{trackerColors}
	{enabledTrackers}
	shortcuts={prefs.shortcuts}
	defaultReviewTab={prefs.defaultReviewTab}
	defaultSidebarTab={prefs.defaultSidebarTab === 'pinboard' ? 'decision' : prefs.defaultSidebarTab}
	pinboardEnter={prefs.pinboardEnter}
	compactTimeBar={prefs.compactTimeBar}
	skipSecondPassQueue={prefs.skipSecondPassQueue}
	readonly={!editing}
	completedMode={true}
	selfReviewBlocked={data.isOwnProject && data.preventSelfReview}
	readonlyStatus={savedStatusOverride ?? data.statusLabel}
	backHref="/completed"
	backLabel="Completed"
	{readonlyHeaderAction}
	onDecisionSaved={(d) => {
		savedStatusOverride = outcomeToStatusLabel(d.outcome);
		editing = false;
		void invalidateAll();
	}}
/>

<style>
	.cm-frame-wrap {
		display: flex;
		flex-direction: column;
		gap: 8px;
		height: calc(100vh - 170px);
		min-height: 420px;
	}
	.cm-frame-head {
		display: flex;
		align-items: center;
		gap: 8px;
		padding: 6px 10px;
		border-radius: 10px;
		background: var(--color-surface-2, #f4f5f6);
		border: 1px solid var(--color-border, #e5e7eb);
		font-size: 12px;
	}
	.cm-frame-name {
		font-weight: 600;
		color: var(--color-fg, #111827);
	}
	.cm-frame-badge {
		font-size: 10.5px;
		font-weight: 600;
		padding: 2px 7px;
		border-radius: 999px;
		background: var(--color-info-soft, #eef2ff);
		color: var(--color-info-text, #4338ca);
	}
	.cm-frame-open {
		margin-left: auto;
		font-size: 11.5px;
		font-weight: 500;
		color: var(--color-fg-muted, #6b7280);
		text-decoration: none;
	}
	.cm-frame-open:hover {
		color: var(--color-fg, #111827);
	}
	.cm-iframe {
		width: 100%;
		flex: 1;
		border: 1px solid var(--color-border-strong, #dfdfdf);
		border-radius: 12px;
		background: var(--color-surface, #ffffff);
	}

	.ro-menu-wrap {
		position: relative;
		display: inline-flex;
		align-items: center;
		gap: 6px;
	}
	.ro-action-btn {
		display: inline-flex;
		align-items: center;
		gap: 5px;
		height: 28px;
		padding: 0 10px;
		border-radius: 999px;
		border: 1px solid var(--color-frame-border, #e5e7eb);
		background: var(--color-surface, #ffffff);
		color: var(--color-fg, #111827);
		font-size: 12px;
		font-weight: 600;
		cursor: pointer;
		transition: background-color 140ms ease, border-color 140ms ease;
	}
	.ro-action-btn:hover {
		background: var(--color-surface-2, #f4f5f6);
	}
	.ro-menu {
		position: absolute;
		top: calc(100% + 6px);
		right: 0;
		min-width: 210px;
		padding: 5px;
		border-radius: 12px;
		background: var(--color-surface, #ffffff);
		border: 1px solid var(--color-frame-border, #e5e7eb);
		box-shadow: 0 12px 32px rgba(0, 0, 0, 0.14);
		z-index: 60;
		display: flex;
		flex-direction: column;
		gap: 2px;
	}
	.ro-menu-item {
		display: flex;
		align-items: center;
		gap: 8px;
		width: 100%;
		padding: 7px 10px;
		border: 0;
		border-radius: 8px;
		background: transparent;
		color: var(--color-fg, #111827);
		font-size: 12.5px;
		font-weight: 500;
		text-align: left;
		text-decoration: none;
		cursor: pointer;
	}
	.ro-menu-item:hover:not(:disabled) {
		background: var(--color-surface-2, #f4f5f6);
	}
	.ro-menu-item:disabled {
		opacity: 0.55;
		cursor: default;
	}
	.ro-menu-err {
		padding: 6px 10px;
		font-size: 11.5px;
		color: var(--color-danger-text, #dc2626);
	}
</style>
