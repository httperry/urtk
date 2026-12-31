<script lang="ts">
	import { goto } from '$app/navigation';
	import { onMount, untrack } from 'svelte';
	import type { ShipSnapshot } from '@urtk/types';
	import { ReviewWorkspace } from '@urtk/workspace';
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

	onMount(() => {
		prefs = loadPreferences();
		const onPrefs = () => {
			prefs = loadPreferences();
		};
		window.addEventListener('urtk-preferences-changed', onPrefs);
		return () => window.removeEventListener('urtk-preferences-changed', onPrefs);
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
	let sidebarTabs = $derived(getVisibleSidebarTabs(yswsConfig));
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
	async function handleReturnToFirstPass(shipId: string) {
		const res = await fetch(`/api/ships/${encodeURIComponent(shipId)}/reopen`, {
			method: 'POST',
			headers: { 'content-type': 'application/json' },
			body: JSON.stringify({ target: 'first_pass' })
		});
		if (!res.ok) {
			const payload = (await res.json().catch(() => ({}))) as { error?: string };
			throw new Error(payload.error ?? 'Could not return ship to 1st pass');
		}
		await goto('/queue?bucket=second_pass');
	}
</script>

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

<ReviewWorkspace
	{adapter}
	initialShipId={data.shipId}
	reviewerRole={data.isElevated ? 'second_pass' : 'first_pass'}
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
	defaultSidebarTab={prefs.defaultSidebarTab}
	pinboardEnter={prefs.pinboardEnter}
	compactTimeBar={prefs.compactTimeBar}
	skipSecondPassQueue={prefs.skipSecondPassQueue}
	secondPassMode={data.secondPassMode}
	backHref={data.secondPassMode ? '/queue?bucket=second_pass' : '/queue'}
	backLabel={data.secondPassMode ? '2nd pass' : 'Queue'}
	onReturnToFirstPass={data.secondPassMode ? handleReturnToFirstPass : undefined}
	selfReviewBlocked={data.isOwnProject && data.preventSelfReview}
	onSkipShip={(nextShipId) => {
		void goto(nextShipId ? `/review/${encodeURIComponent(nextShipId)}` : '/queue');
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
</style>
