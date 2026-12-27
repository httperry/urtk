<script lang="ts">
	import { onMount } from 'svelte';
	import { page } from '$app/state';
	import { isSafeFontDataUrl, isSafeImageDataUrl } from '$lib/safe-url';
	import { DEFAULT_YSWS_CONFIG, type YswsBrandingConfig } from '$lib/ysws-config';

	let {
		href = '/',
		branding: brandingProp
	}: {
		href?: string;
		branding?: YswsBrandingConfig;
	} = $props();

	let liveOverride = $state<YswsBrandingConfig | null>(null);
	let loadedFontUrl = $state<string | null>(null);
	let customFontReady = $state(false);

	let active = $derived<YswsBrandingConfig>(
		brandingProp ??
			liveOverride ??
			(page.data?.yswsBranding as YswsBrandingConfig | undefined) ??
			DEFAULT_YSWS_CONFIG.branding
	);

	let safeWordmarkUrl = $derived(
		active.wordmarkDataUrl?.startsWith('/api/config/asset/') || isSafeImageDataUrl(active.wordmarkDataUrl)
			? active.wordmarkDataUrl
			: undefined
	);
	let safeIconUrl = $derived(
		active.iconDataUrl?.startsWith('/api/config/asset/') || isSafeImageDataUrl(active.iconDataUrl)
			? active.iconDataUrl
			: undefined
	);
	let safeFontUrl = $derived(
		active.fontDataUrl?.startsWith('/api/config/asset/') || isSafeFontDataUrl(active.fontDataUrl)
			? active.fontDataUrl
			: null
	);

	// Register custom font safely via CSS FontFace API (zero inline style injection)
	$effect(() => {
		const url = safeFontUrl;
		if (!url) {
			customFontReady = false;
			loadedFontUrl = null;
			return;
		}
		if (typeof document === 'undefined' || typeof FontFace === 'undefined') return;
		if (url === loadedFontUrl) return;
		let cancelled = false;
		const face = new FontFace('URTKBrandCustom', `url("${url}")`);
		face
			.load()
			.then((loaded) => {
				if (cancelled) return;
				document.fonts.add(loaded);
				loadedFontUrl = url;
				customFontReady = true;
			})
			.catch(() => {
				if (!cancelled) customFontReady = false;
			});
		return () => {
			cancelled = true;
		};
	});

	onMount(() => {
		const onUpdate = (e: Event) => {
			const detail = (e as CustomEvent<YswsBrandingConfig>).detail;
			if (detail) liveOverride = detail;
		};
		window.addEventListener('urtk-branding-changed', onUpdate);
		return () => window.removeEventListener('urtk-branding-changed', onUpdate);
	});
</script>

<a class="bm-link" {href} aria-label={active.name || 'Home'}>
	{#if active.mode === 'wordmark' && safeWordmarkUrl}
		<img class="bm-wordmark" src={safeWordmarkUrl} alt={active.name || 'YSWS'} />
	{:else}
		<span class="bm-mark" class:has-img={Boolean(safeIconUrl)} aria-hidden="true">
			{#if safeIconUrl}
				<img src={safeIconUrl} alt="" />
			{:else}
				<svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"><path d="M9 11l3 3L22 4"/><path d="M21 12v7a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h11"/></svg>
			{/if}
		</span>
		<span class="bm-text" class:has-custom-font={customFontReady && Boolean(safeFontUrl)}>
			{active.name || 'URTK'}
		</span>
	{/if}
</a>

<style>
	.bm-link {
		display: inline-flex;
		align-items: center;
		gap: 7px;
		text-decoration: none;
		color: var(--color-fg);
		flex-shrink: 0;
	}
	.bm-mark {
		width: 22px;
		height: 22px;
		border-radius: 6px;
		background: var(--color-cta);
		color: var(--color-on-cta);
		display: inline-flex;
		align-items: center;
		justify-content: center;
		overflow: hidden;
		flex-shrink: 0;
	}
	.bm-mark.has-img {
		background: transparent;
		border: 1px solid var(--color-border);
	}
	.bm-mark img {
		width: 100%;
		height: 100%;
		object-fit: cover;
		display: block;
	}
	.bm-text {
		font-family: var(--font-display);
		font-size: 13.5px;
		font-weight: 800;
		letter-spacing: -0.02em;
		white-space: nowrap;
	}
	.bm-text.has-custom-font {
		font-family: 'URTKBrandCustom', var(--font-display);
		font-weight: 400;
	}
	.bm-wordmark {
		height: 22px;
		width: auto;
		max-width: 152px;
		object-fit: contain;
		display: block;
	}
</style>
