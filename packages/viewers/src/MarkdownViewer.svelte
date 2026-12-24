<script lang="ts" module>
	// Shared cache across all mounted MarkdownViewer instances so custom Slack
	// emoji resolution is deduplicated and renders instantaneously without flicker.
	const clientEmojiCache = new Map<string, string | null>();
	const pendingBatches = new Map<string, Promise<void>>();
</script>

<script lang="ts">
	import type { SlackEmojiMap } from '@urtk/types';
	import 'katex/dist/katex.min.css';
	import './markdown.css';
	import {
		ensureMarkdownCodeLangs,
		extractSlackEmojiNames,
		renderMarkdown
	} from './markdown.js';

	let {
		markdown = '',
		emptyLabel = 'No content provided.',
		emojis = {},
		resolveEmojis,
		bare = false,
		allowHtml = false,
		onImageClick
	}: {
		markdown?: string;
		emptyLabel?: string;
		emojis?: SlackEmojiMap;
		resolveEmojis?: (names: string[]) => Promise<SlackEmojiMap>;
		bare?: boolean;
		allowHtml?: boolean;
		onImageClick?: (src: string, alt: string) => void;
	} = $props();

	let proseEl = $state<HTMLDivElement | null>(null);
	let cacheRevision = $state(0);
	let langRevision = $state(0);

	const referencedEmojis = $derived.by(() => {
		if (!markdown || !markdown.includes(':')) return [] as string[];
		return extractSlackEmojiNames(markdown);
	});

	const mergedEmojis = $derived.by(() => {
		void cacheRevision;
		if (referencedEmojis.length === 0) return emojis;
		let merged: Record<string, string> | null = null;
		for (const name of referencedEmojis) {
			if (Object.hasOwn(emojis, name)) continue;
			const cached = clientEmojiCache.get(name);
			if (cached) {
				merged ??= { ...emojis };
				merged[name] = cached;
			}
		}
		return merged ?? emojis;
	});

	const html = $derived.by(() => {
		void langRevision;
		return markdown.trim()
			? renderMarkdown(markdown, {
					emojis: mergedEmojis,
					allowHtml,
					breaks: false
				})
			: '';
	});

	// Lazy-load precompiled VS Code TextMate grammars for any fenced code blocks
	$effect(() => {
		if (!markdown || (!markdown.includes('```') && !markdown.includes('~~~'))) return;
		let cancelled = false;
		void ensureMarkdownCodeLangs(markdown).then((loaded) => {
			if (!cancelled && loaded) langRevision++;
		});
		return () => {
			cancelled = true;
		};
	});

	// Optional, non-blocking, deduplicated Slack custom emoji lookup
	$effect(() => {
		if (!resolveEmojis || referencedEmojis.length === 0) return;

		const missing: string[] = [];
		for (const name of referencedEmojis) {
			if (Object.hasOwn(emojis, name)) continue;
			if (!clientEmojiCache.has(name)) missing.push(name);
		}
		if (missing.length === 0) return;

		const key = missing.slice().sort().join(',');
		let req = pendingBatches.get(key);
		if (!req) {
			req = (async () => {
				try {
					const resolved = await resolveEmojis(missing);
					for (const name of missing) {
						if (Object.hasOwn(resolved, name) && resolved[name]) {
							clientEmojiCache.set(name, resolved[name]);
						}
					}
				} catch {
					// Leave unresolved so transient network errors can retry later
				} finally {
					pendingBatches.delete(key);
				}
			})();
			pendingBatches.set(key, req);
		}

		let cancelled = false;
		void req.then(() => {
			if (!cancelled) cacheRevision++;
		});
		return () => {
			cancelled = true;
		};
	});

	// Delegate copy-code button and image clicks
	$effect(() => {
		const root = proseEl;
		if (!root) return;
		const onClick = async (e: MouseEvent) => {
			const target = e.target instanceof Element ? e.target : null;
			const btn = target?.closest<HTMLButtonElement>('.md-code-copy');
			if (btn && root.contains(btn)) {
				const raw = btn.closest('.md-code')?.querySelector('pre code')?.textContent ?? '';
				try {
					await navigator.clipboard.writeText(raw);
				} catch {}
				btn.dataset.copied = 'true';
				btn.title = 'Copied!';
				setTimeout(() => {
					delete btn.dataset.copied;
					btn.title = 'Copy code';
				}, 1400);
				return;
			}

			if (!onImageClick) return;
			const img = target?.closest<HTMLImageElement>('img');
			if (!img || !root.contains(img)) return;
			if (img.classList.contains('md-emoji')) return;
			const src = img.currentSrc || img.src;
			if (!src || src.includes('img.shields.io')) return;

			const link = img.closest<HTMLAnchorElement>('a');
			if (link && root.contains(link)) {
				const href = link.getAttribute('href') ?? '';
				const pointsToSameImage =
					href === src ||
					href === img.getAttribute('src') ||
					/\.(png|jpe?g|gif|webp|avif|svg)(\?.*)?$/i.test(href);
				if (!pointsToSameImage) return;
				e.preventDefault();
			}

			e.stopPropagation();
			onImageClick(src, img.alt || '');
		};
		root.addEventListener('click', onClick);
		return () => root.removeEventListener('click', onClick);
	});
</script>

{#if bare}
	{#if !markdown.trim()}
		<div class="empty-bare">{emptyLabel}</div>
	{:else}
		<div
			bind:this={proseEl}
			class="md-prose"
			data-clickable-images={onImageClick ? 'true' : undefined}
		>
			{@html html}
		</div>
	{/if}
{:else}
	<div class="inner">
		{#if !markdown.trim()}
			<div class="empty">{emptyLabel}</div>
		{:else}
			<div
				bind:this={proseEl}
				class="md-prose md-pad"
				data-clickable-images={onImageClick ? 'true' : undefined}
			>
				{@html html}
			</div>
		{/if}
	</div>
{/if}

<style>
	.inner {
		background: var(--color-surface);
		border: 1px solid var(--color-border);
		border-radius: var(--r-card);
		overflow: hidden;
	}
	.empty {
		padding: 18px 16px;
		color: var(--color-fg-muted);
		font-size: 12.5px;
	}
	.empty-bare {
		color: var(--color-fg-muted);
		font-size: 12.5px;
	}
	.md-pad {
		padding: 16px 18px;
	}
</style>
