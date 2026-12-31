<script lang="ts">
	import { onMount, tick } from 'svelte';
	import type { SlackEmojiMap, SlackEmojiSearchItem } from '@urtk/types';
	import {
		loadRecentEmojis,
		rankEmojiMatches,
		recordRecentEmoji,
		type RecentEmojiEntry
	} from './emoji-ranking.js';

	let {
		id,
		value = $bindable(''),
		placeholder = '',
		disabled = false,
		className = '',
		emojis = {},
		resolveEmojis,
		searchEmojis,
		uploadImage
	}: {
		id?: string;
		value: string;
		placeholder?: string;
		disabled?: boolean;
		className?: string;
		emojis?: SlackEmojiMap;
		resolveEmojis?: (names: string[]) => Promise<SlackEmojiMap>;
		searchEmojis?: (query: string, limit?: number) => Promise<SlackEmojiSearchItem[]>;
		uploadImage?: (file: File) => Promise<string>;
	} = $props();

	let editorEl = $state<HTMLDivElement | null>(null);
	let listEl = $state<HTMLDivElement | null>(null);
	let fileInputEl = $state<HTMLInputElement | null>(null);
	let isEmpty = $state(true);
	let dragOver = $state(false);
	let uploading = $state(false);
	let uploadError = $state<string | null>(null);
	let lightboxSrc = $state<string | null>(null);
	let lightboxAlt = $state('');
	let internalSync = false;

	const emojisActive = $derived(Boolean(searchEmojis || resolveEmojis));
	const emojiCache = new Map<string, string>();
	const searchCache = new Map<string, SlackEmojiSearchItem[]>();

	$effect(() => {
		for (const [k, v] of Object.entries(emojis)) {
			if (k && v) emojiCache.set(k.toLowerCase(), v);
		}
	});

	let flyoutOpen = $state(false);
	let flyoutQuery = $state('');
	let flyoutItems = $state<SlackEmojiSearchItem[]>([]);
	let flyoutLoading = $state(false);
	let flyoutIndex = $state(0);
	let flyoutTop = $state(0);
	let flyoutLeft = $state(0);
	let dismissedKey = $state<string | null>(null);
	let recentEmojis = $state<RecentEmojiEntry[]>([]);
	let activeRange: { node: Text; start: number; end: number } | null = null;
	let debounceTimer: ReturnType<typeof setTimeout> | null = null;
	let searchSeq = 0;
	const MAX_RESULTS = 24;

	function portalToBody(node: HTMLElement) {
		document.body.appendChild(node);
		return {
			destroy() {
				node.remove();
			}
		};
	}

	function escapeAttr(raw: string): string {
		return raw
			.replace(/&/g, '&amp;')
			.replace(/"/g, '&quot;')
			.replace(/</g, '&lt;')
			.replace(/>/g, '&gt;');
	}

	function escapeHtml(raw: string): string {
		return raw.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
	}

	function isSafeUrl(raw: string): boolean {
		const trimmed = raw.trim();
		if (!trimmed) return false;
		if (trimmed.startsWith('/') && !trimmed.startsWith('//')) return true;
		try {
			const u = new URL(trimmed);
			return u.protocol === 'https:' || u.protocol === 'http:';
		} catch {
			return false;
		}
	}

	function textToEditorHtml(raw: string): string {
		if (!raw) return '';
		const lines = raw.replace(/\r\n/g, '\n').split('\n');
		return lines
			.map((line) => {
				// Protect Markdown images ![alt](url) before escaping text
				const imgs: string[] = [];
				let withPlaceholders = line.replace(
					/!\[([^\]]*)\]\(([^)\s]+)\)/g,
					(_m, alt: string, url: string) => {
						if (!isSafeUrl(url)) return alt;
						const idx = imgs.length;
						const safeAlt = escapeAttr(alt || 'image');
						const safeUrl = escapeAttr(url);
						imgs.push(
							`<img class="eti-img" data-md-img="1" src="${safeUrl}" alt="${safeAlt}" contenteditable="false" />`
						);
						return `\uE000I${idx}\uE001`;
					}
				);

				let escaped = escapeHtml(withPlaceholders);
				if (emojisActive && escaped.includes(':')) {
					escaped = escaped.replace(
						/(^|[\s([{"'>*\-_]):([a-zA-Z0-9_+-]{1,64}):(?=$|[\s.,!?;:)\]}"'<*_\-])/g,
						(whole, pre: string, rawName: string) => {
							const key = rawName.toLowerCase();
							const url = emojiCache.get(key);
							if (!url || !isSafeUrl(url)) return whole;
							return `${pre}<img class="eti-emoji" data-emoji="${escapeAttr(key)}" src="${escapeAttr(url)}" alt=":${escapeAttr(key)}:" title=":${escapeAttr(key)}:" contenteditable="false" />`;
						}
					);
				}

				return escaped.replace(/\uE000I(\d+)\uE001/g, (_m, i: string) => imgs[Number(i)] ?? '');
			})
			.join('<br>');
	}

	function serializeDomToText(root: HTMLElement): string {
		const read = (node: Node): string => {
			if (node.nodeType === Node.TEXT_NODE) return node.textContent ?? '';
			if (node.nodeType !== Node.ELEMENT_NODE) return '';
			const el = node as HTMLElement;
			const tag = el.tagName.toLowerCase();
			if (tag === 'br') return '\n';
			if (tag === 'img') {
				const emoji = el.getAttribute('data-emoji');
				if (emoji) return `:${emoji}:`;
				const src = el.getAttribute('src') ?? '';
				const alt = (el.getAttribute('alt') ?? 'image').replace(/[[\]()]/g, '').trim() || 'image';
				return src ? `![${alt}](${src})` : '';
			}
			const inner = Array.from(el.childNodes).map(read).join('');
			if (tag === 'div' || tag === 'p') return `\n${inner}`;
			return inner;
		};
		return Array.from(root.childNodes)
			.map(read)
			.join('')
			.replace(/^\n/, '')
			.replace(/\u200b/g, '')
			.replace(/\u00a0/g, ' ');
	}

	function syncValueFromDom() {
		if (!editorEl) return;
		const text = serializeDomToText(editorEl);
		internalSync = true;
		value = text;
		isEmpty = text.length === 0 && !editorEl.querySelector('img');
		queueMicrotask(() => {
			internalSync = false;
		});
	}

	function createEmojiImg(name: string, url: string): HTMLImageElement {
		const img = document.createElement('img');
		img.className = 'eti-emoji';
		img.setAttribute('data-emoji', name.toLowerCase());
		img.src = url;
		img.alt = `:${name}:`;
		img.title = `:${name}:`;
		img.contentEditable = 'false';
		return img;
	}

	function createInlineImage(url: string, alt: string): HTMLImageElement {
		const img = document.createElement('img');
		img.className = 'eti-img';
		img.setAttribute('data-md-img', '1');
		img.src = url;
		img.alt = alt || 'image';
		img.contentEditable = 'false';
		return img;
	}

	function insertImageAtCaret(url: string, alt: string) {
		if (!editorEl || !isSafeUrl(url)) return;
		editorEl.focus();
		const img = createInlineImage(url, alt);
		const brBefore = document.createElement('br');
		const brAfter = document.createElement('br');
		const sel = window.getSelection();

		if (sel && sel.rangeCount > 0 && editorEl.contains(sel.anchorNode)) {
			const r = sel.getRangeAt(0);
			r.deleteContents();
			const frag = document.createDocumentFragment();
			const hasPrevText = Boolean(editorEl.textContent?.trim() || editorEl.querySelector('img'));
			if (hasPrevText) frag.appendChild(brBefore);
			frag.appendChild(img);
			frag.appendChild(brAfter);
			r.insertNode(frag);

			const next = document.createRange();
			next.setStartAfter(brAfter);
			next.collapse(true);
			sel.removeAllRanges();
			sel.addRange(next);
		} else {
			if (editorEl.textContent?.trim() || editorEl.querySelector('img')) {
				editorEl.appendChild(brBefore);
			}
			editorEl.appendChild(img);
			editorEl.appendChild(brAfter);
		}
		syncValueFromDom();
	}

	async function handleImageFile(file: File) {
		if (!uploadImage || disabled) return;
		uploadError = null;
		if (!file.type.startsWith('image/')) {
			uploadError = 'Only PNG, JPEG, WebP, or GIF images are supported.';
			return;
		}
		if (file.size > 5 * 1024 * 1024) {
			uploadError = 'Image exceeds the 5 MB upload limit.';
			return;
		}
		uploading = true;
		try {
			const url = await uploadImage(file);
			const alt = file.name.replace(/\.[^.]+$/, '').replace(/[[\]()]/g, '').trim() || 'image';
			insertImageAtCaret(url, alt);
		} catch (err) {
			uploadError = err instanceof Error ? err.message : 'Image upload failed.';
		} finally {
			uploading = false;
			if (fileInputEl) fileInputEl.value = '';
		}
	}

	function replaceResolvedShortcodesAndImagesInDom() {
		if (!editorEl) return;
		const walker = document.createTreeWalker(editorEl, NodeFilter.SHOW_TEXT);
		const targets: Text[] = [];
		let node = walker.nextNode();
		while (node) {
			const txt = node as Text;
			if (
				(emojisActive && txt.data.includes(':')) ||
				(txt.data.includes('![') && txt.data.includes(']('))
			) {
				targets.push(txt);
			}
			node = walker.nextNode();
		}

		const sel = window.getSelection();
		let replaced = false;

		for (const txt of targets) {
			// Replace pasted/typed Markdown images ![alt](url) immediately with rendered <img>
			const imgRe = /!\[([^\]]*)\]\((https?:\/\/[^)\s]+|\/[^)\s]+)\)/g;
			if (imgRe.test(txt.data)) {
				imgRe.lastIndex = 0;
				const frag = document.createDocumentFragment();
				let lastIdx = 0;
				let m: RegExpExecArray | null;
				let changed = false;
				while ((m = imgRe.exec(txt.data)) !== null) {
					const alt = m[1] || 'image';
					const url = m[2];
					if (!isSafeUrl(url)) continue;
					if (m.index > lastIdx) {
						frag.appendChild(document.createTextNode(txt.data.slice(lastIdx, m.index)));
					}
					frag.appendChild(createInlineImage(url, alt));
					lastIdx = m.index + m[0].length;
					changed = true;
				}
				if (changed) {
					if (lastIdx < txt.data.length) {
						frag.appendChild(document.createTextNode(txt.data.slice(lastIdx)));
					}
					txt.parentNode?.replaceChild(frag, txt);
					replaced = true;
					continue;
				}
			}

			if (!emojisActive || !txt.data.includes(':')) continue;
			const re = /(^|[\s([{"'>*\-_]):([a-zA-Z0-9_+-]{1,64}):(?=$|[\s.,!?;:)\]}"'<*_\-])/g;
			if (!re.test(txt.data)) continue;
			re.lastIndex = 0;

			const keepCaret =
				!disabled && Boolean(sel && sel.rangeCount > 0 && sel.getRangeAt(0).startContainer === txt);
			const caretOffset = keepCaret && sel ? sel.getRangeAt(0).startOffset : -1;
			const frag = document.createDocumentFragment();
			let lastIdx = 0;
			let changed = false;
			let focusAfter: Text | null = null;
			let m: RegExpExecArray | null;

			while ((m = re.exec(txt.data)) !== null) {
				const pre = m[1];
				const key = m[2].toLowerCase();
				const url = emojiCache.get(key);
				if (!url || !isSafeUrl(url)) continue;

				const tokenStart = m.index + pre.length;
				const tokenEnd = m.index + m[0].length;
				if (tokenStart > lastIdx) {
					frag.appendChild(document.createTextNode(txt.data.slice(lastIdx, tokenStart)));
				}
				frag.appendChild(createEmojiImg(key, url));
				if (keepCaret && caretOffset >= tokenEnd) {
					focusAfter = document.createTextNode('');
					frag.appendChild(focusAfter);
				}
				lastIdx = tokenEnd;
				changed = true;
			}
			if (!changed) continue;
			const tail = txt.data.slice(lastIdx);
			const tailNode = tail ? document.createTextNode(tail) : null;
			if (tailNode) frag.appendChild(tailNode);
			txt.parentNode?.replaceChild(frag, txt);
			replaced = true;

			if (keepCaret && sel) {
				const targetNode = tailNode ?? focusAfter;
				if (targetNode) {
					const r = document.createRange();
					r.setStart(targetNode, 0);
					r.collapse(true);
					sel.removeAllRanges();
					sel.addRange(r);
				}
			}
		}

		if (replaced) syncValueFromDom();
	}

	async function hydrateMissingEmojis() {
		if (!resolveEmojis || !editorEl) return;
		const text = editorEl.textContent ?? '';
		if (!text.includes(':')) return;
		const missing = new Set<string>();
		for (const m of text.matchAll(/:([a-zA-Z0-9_+-]{1,64}):/g)) {
			const name = m[1].toLowerCase();
			if (!emojiCache.has(name)) missing.add(name);
		}
		if (missing.size === 0) {
			replaceResolvedShortcodesAndImagesInDom();
			return;
		}
		try {
			const resolved = await resolveEmojis([...missing].slice(0, 100));
			let added = false;
			for (const [k, v] of Object.entries(resolved ?? {})) {
				if (v && isSafeUrl(v)) {
					emojiCache.set(k.toLowerCase(), v);
					added = true;
				}
			}
			if (added) replaceResolvedShortcodesAndImagesInDom();
		} catch {
			// keep plain text
		}
	}

	function closeFlyout() {
		flyoutOpen = false;
		flyoutIndex = 0;
		flyoutLoading = false;
		activeRange = null;
		if (debounceTimer) {
			clearTimeout(debounceTimer);
			debounceTimer = null;
		}
	}

	function positionFlyout(range: Range) {
		const rect = range.getBoundingClientRect();
		const box = editorEl?.getBoundingClientRect();
		const topBase = rect.height > 0 ? rect.bottom : (box?.top ?? 120) + 24;
		const leftBase = rect.left || box?.left || 24;

		const flyoutW = 248;
		const estimatedH = 220;
		const left = Math.max(8, Math.min(window.innerWidth - flyoutW - 12, leftBase));
		const belowTop = topBase + 6;
		const aboveTop = (rect.height > 0 ? rect.top : topBase - 18) - estimatedH - 6;
		flyoutTop =
			belowTop + estimatedH > window.innerHeight - 12 && aboveTop > 12
				? aboveTop
				: Math.max(12, Math.min(window.innerHeight - estimatedH - 12, belowTop));
		flyoutLeft = left;
	}

	function runSearch(q: string) {
		if (!searchEmojis) return;
		if (debounceTimer) {
			clearTimeout(debounceTimer);
			debounceTimer = null;
		}
		const clean = q.trim().toLowerCase();
		const recents = recentEmojis.length > 0 ? recentEmojis : loadRecentEmojis();
		if (!clean) {
			flyoutLoading = false;
			if (recents.length > 0) {
				flyoutItems = recents.slice(0, MAX_RESULTS).map((r) => ({
					name: r.name,
					imageUrl: r.imageUrl,
					aliasOf: r.aliasOf ?? null
				}));
			} else {
				const local: SlackEmojiSearchItem[] = [];
				for (const [name, imageUrl] of emojiCache.entries()) {
					local.push({ name, imageUrl, aliasOf: null });
					if (local.length >= MAX_RESULTS) break;
				}
				flyoutItems = local;
			}
			flyoutIndex = 0;
			return;
		}

		// Show instant ranked matches from recents + cache while upstream responds
		const cached = searchCache.get(clean);
		if (cached) {
			flyoutItems = rankEmojiMatches(cached, clean, recents, MAX_RESULTS);
			flyoutLoading = false;
			flyoutIndex = 0;
			return;
		}
		const localSeed: SlackEmojiSearchItem[] = [];
		for (const [name, imageUrl] of emojiCache.entries()) {
			localSeed.push({ name, imageUrl, aliasOf: null });
		}
		const preview = rankEmojiMatches(localSeed, clean, recents, MAX_RESULTS);
		if (preview.length > 0) {
			flyoutItems = preview;
			flyoutIndex = 0;
		}

		flyoutLoading = true;
		const seq = ++searchSeq;
		debounceTimer = setTimeout(async () => {
			try {
				const items = await searchEmojis(clean, 50);
				if (seq !== searchSeq) return;
				for (const it of items) {
					if (it.imageUrl && isSafeUrl(it.imageUrl)) {
						emojiCache.set(it.name.toLowerCase(), it.imageUrl);
					}
				}
				searchCache.set(clean, items);
				flyoutItems = rankEmojiMatches(items, clean, recents, MAX_RESULTS);
				flyoutIndex = 0;
			} catch {
				// keep instant ranked local matches
			} finally {
				if (seq === searchSeq) flyoutLoading = false;
			}
		}, 110);
	}

	function evaluateTrigger() {
		if (disabled || !searchEmojis || !editorEl) {
			closeFlyout();
			return;
		}
		const sel = window.getSelection();
		if (!sel || sel.rangeCount === 0 || !sel.isCollapsed) {
			closeFlyout();
			return;
		}
		const range = sel.getRangeAt(0);
		if (range.startContainer.nodeType !== Node.TEXT_NODE) {
			closeFlyout();
			return;
		}
		const node = range.startContainer as Text;
		if (!editorEl.contains(node)) {
			closeFlyout();
			return;
		}
		const caret = range.startOffset;
		const limit = Math.max(0, caret - 66);
		let foundStart = -1;
		for (let i = caret - 1; i >= limit; i--) {
			const ch = node.data[i];
			if (ch === ':') {
				const prev = i > 0 ? node.data[i - 1] : undefined;
				if (prev === undefined || /[\s([{"'>*\-_\u200b]/.test(prev)) {
					const slice = node.data.slice(i + 1, caret);
					if (/^[a-zA-Z0-9_+-]*$/.test(slice)) {
						foundStart = i;
					}
				}
				break;
			}
			if (ch === ' ' || ch === '\n' || ch === '\t' || !/[a-zA-Z0-9_+-]/.test(ch)) {
				break;
			}
		}

		if (foundStart === -1) {
			dismissedKey = null;
			closeFlyout();
			return;
		}
		if (dismissedKey === String(foundStart)) {
			closeFlyout();
			return;
		}

		const q = node.data.slice(foundStart + 1, caret).toLowerCase();
		activeRange = { node, start: foundStart, end: caret };
		positionFlyout(range);
		if (!flyoutOpen || flyoutQuery !== q) {
			flyoutQuery = q;
			runSearch(q);
		}
		flyoutOpen = true;
	}

	function insertEmoji(item: SlackEmojiSearchItem) {
		if (!activeRange || !editorEl || disabled) return;
		const { node, start, end } = activeRange;
		emojiCache.set(item.name.toLowerCase(), item.imageUrl);
		recentEmojis = recordRecentEmoji(item);

		const r = document.createRange();
		r.setStart(node, start);
		r.setEnd(node, end);
		r.deleteContents();

		const img = createEmojiImg(item.name, item.imageUrl);
		const trailing = document.createTextNode('\u00a0');
		r.insertNode(trailing);
		r.insertNode(img);

		const next = document.createRange();
		next.setStart(trailing, 1);
		next.collapse(true);
		const sel = window.getSelection();
		sel?.removeAllRanges();
		sel?.addRange(next);

		dismissedKey = null;
		closeFlyout();
		editorEl.focus();
		syncValueFromDom();
	}

	function scrollActiveIntoView() {
		tick().then(() => {
			listEl?.querySelector<HTMLElement>('[data-active="true"]')?.scrollIntoView({ block: 'nearest' });
		});
	}

	function handleInput() {
		replaceResolvedShortcodesAndImagesInDom();
		void hydrateMissingEmojis();
		evaluateTrigger();
		syncValueFromDom();
	}

	function handleEditorClick(e: MouseEvent) {
		const target = e.target instanceof HTMLImageElement ? e.target : null;
		if (target && target.classList.contains('eti-img') && target.src) {
			e.preventDefault();
			e.stopPropagation();
			lightboxSrc = target.src;
			lightboxAlt = target.alt || 'image';
			return;
		}
		evaluateTrigger();
	}

	function handleKeydown(e: KeyboardEvent) {
		if (flyoutOpen) {
			if (e.key === 'Escape') {
				e.preventDefault();
				e.stopPropagation();
				dismissedKey = activeRange ? String(activeRange.start) : 'open';
				closeFlyout();
				return;
			}
			if (flyoutItems.length > 0) {
				if (e.key === 'ArrowDown') {
					e.preventDefault();
					e.stopPropagation();
					flyoutIndex = (flyoutIndex + 1) % flyoutItems.length;
					scrollActiveIntoView();
					return;
				}
				if (e.key === 'ArrowUp') {
					e.preventDefault();
					e.stopPropagation();
					flyoutIndex = (flyoutIndex - 1 + flyoutItems.length) % flyoutItems.length;
					scrollActiveIntoView();
					return;
				}
				if (e.key === 'Enter' || e.key === 'Tab') {
					e.preventDefault();
					e.stopPropagation();
					const picked = flyoutItems[flyoutIndex] ?? flyoutItems[0];
					if (picked) insertEmoji(picked);
					return;
				}
			}
		}

		if (e.key === 'Enter' && !e.metaKey && !e.ctrlKey && !e.altKey) {
			e.preventDefault();
			e.stopPropagation();
			document.execCommand('insertLineBreak');
			syncValueFromDom();
		}
	}

	function handlePaste(e: ClipboardEvent) {
		const items = e.clipboardData?.items;
		if (items && uploadImage && !disabled) {
			for (const item of items) {
				if (item.kind === 'file' && item.type.startsWith('image/')) {
					const file = item.getAsFile();
					if (file) {
						e.preventDefault();
						void handleImageFile(file);
						return;
					}
				}
			}
		}

		const text = e.clipboardData?.getData('text/plain');
		if (text !== undefined) {
			e.preventDefault();
			document.execCommand('insertText', false, text);
			replaceResolvedShortcodesAndImagesInDom();
			void hydrateMissingEmojis();
			syncValueFromDom();
		}
	}

	function handleDrop(e: DragEvent) {
		const file = e.dataTransfer?.files?.[0];
		if (file && file.type.startsWith('image/') && uploadImage && !disabled) {
			e.preventDefault();
			dragOver = false;
			void handleImageFile(file);
		}
	}

	$effect(() => {
		const nextVal = value;
		if (!editorEl || internalSync) return;
		const current = serializeDomToText(editorEl);
		if (nextVal !== current) {
			editorEl.innerHTML = textToEditorHtml(nextVal);
			isEmpty = nextVal.length === 0;
			void hydrateMissingEmojis();
		}
	});

	onMount(() => {
		recentEmojis = loadRecentEmojis();
		for (const r of recentEmojis) {
			if (isSafeUrl(r.imageUrl)) emojiCache.set(r.name.toLowerCase(), r.imageUrl);
		}
		const onRecents = (e: Event) => {
			const detail = (e as CustomEvent<RecentEmojiEntry[]>).detail;
			recentEmojis = Array.isArray(detail) ? detail : loadRecentEmojis();
		};
		const onStorage = (e: StorageEvent) => {
			if (e.key === 'urtk-recent-emojis') recentEmojis = loadRecentEmojis();
		};
		window.addEventListener('urtk-recent-emojis-changed', onRecents);
		window.addEventListener('storage', onStorage);

		if (editorEl) {
			editorEl.innerHTML = textToEditorHtml(value);
			isEmpty = value.length === 0;
			void hydrateMissingEmojis();
		}
		return () => {
			window.removeEventListener('urtk-recent-emojis-changed', onRecents);
			window.removeEventListener('storage', onStorage);
		};
	});
</script>

<div class="eti-outer {className}">
	<div
		class="eti-wrap"
		class:is-disabled={disabled}
		class:is-drag={dragOver}
		role="presentation"
		ondragover={(e) => {
			if (!disabled && uploadImage && e.dataTransfer?.types?.includes('Files')) {
				e.preventDefault();
				dragOver = true;
			}
		}}
		ondragleave={() => (dragOver = false)}
		ondrop={handleDrop}
	>
		{#if isEmpty && placeholder}
			<span class="eti-placeholder" aria-hidden="true">{placeholder}</span>
		{/if}
		<div
			bind:this={editorEl}
			{id}
			class="eti-input"
			contenteditable={disabled ? 'false' : 'true'}
			role="textbox"
			tabindex={disabled ? -1 : 0}
			aria-multiline="true"
			aria-disabled={disabled || undefined}
			oninput={handleInput}
			onkeydown={handleKeydown}
			onclick={handleEditorClick}
			onpaste={handlePaste}
			onblur={() => setTimeout(closeFlyout, 120)}
		></div>

		{#if !disabled && uploadImage}
			<button
				type="button"
				class="eti-img-btn"
				class:is-busy={uploading}
				title={uploading ? 'Uploading image…' : 'Attach image (or paste / drag-and-drop)'}
				aria-label="Attach image"
				disabled={uploading}
				onmousedown={(e) => e.preventDefault()}
				onclick={() => fileInputEl?.click()}
			>
				{#if uploading}
					<span class="eti-spinner" aria-hidden="true"></span>
				{:else}
					<svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect width="18" height="18" x="3" y="3" rx="2" ry="2"/><circle cx="9" cy="9" r="2"/><path d="m21 15-3.086-3.086a2 2 0 0 0-2.828 0L6 21"/></svg>
				{/if}
			</button>
			<input
				bind:this={fileInputEl}
				type="file"
				accept="image/png,image/jpeg,image/webp,image/gif"
				class="eti-sr-only"
				onchange={(e) => {
					const file = (e.currentTarget as HTMLInputElement).files?.[0];
					if (file) void handleImageFile(file);
				}}
			/>
		{/if}
	</div>

	{#if uploadError}
		<p class="eti-err" role="alert">{uploadError}</p>
	{/if}
</div>

{#if !disabled && searchEmojis && flyoutOpen}
	<div
		use:portalToBody
		class="eti-flyout"
		role="listbox"
		tabindex="-1"
		aria-label="Custom emoji suggestions"
		style="top: {flyoutTop}px; left: {flyoutLeft}px;"
	>
		<div class="eti-head">
			<span>{flyoutQuery ? `:${flyoutQuery}` : recentEmojis.length > 0 ? 'Recently used' : 'Custom emojis'}</span>
			<span class="eti-cnt">{flyoutLoading ? '…' : flyoutItems.length}</span>
		</div>
		{#if flyoutItems.length === 0}
			<div class="eti-empty">
				{flyoutLoading ? 'Searching…' : !flyoutQuery ? 'Type after : to search' : `No match for “${flyoutQuery}”`}
			</div>
		{:else}
			<div class="eti-list" bind:this={listEl}>
				{#each flyoutItems as item, i (item.name)}
					<button
						type="button"
						role="option"
						aria-selected={i === flyoutIndex}
						data-active={i === flyoutIndex ? 'true' : undefined}
						class="eti-item"
						class:is-active={i === flyoutIndex}
						onmouseenter={() => (flyoutIndex = i)}
						onmousedown={(e) => {
							e.preventDefault();
							insertEmoji(item);
						}}
					>
						<img src={item.imageUrl} alt=":{item.name}:" width="18" height="18" loading="eager" decoding="async" />
						<span class="eti-name">:{item.name}:</span>
					</button>
				{/each}
			</div>
		{/if}
	</div>
{/if}

{#if lightboxSrc}
	<div
		use:portalToBody
		class="eti-lightbox"
		role="dialog"
		aria-modal="true"
		aria-label="Image preview"
		tabindex="-1"
		onclick={() => (lightboxSrc = null)}
		onkeydown={(e) => e.key === 'Escape' && (lightboxSrc = null)}
	>
		<button type="button" class="eti-lb-close" onclick={() => (lightboxSrc = null)} aria-label="Close image preview">
			<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M18 6 6 18M6 6l12 12"/></svg>
		</button>
		<img src={lightboxSrc} alt={lightboxAlt} />
	</div>
{/if}

<style>
	.eti-outer {
		display: flex;
		flex-direction: column;
		gap: 4px;
		min-height: 74px;
	}
	.eti-wrap {
		position: relative;
		flex: 1;
		display: flex;
		flex-direction: column;
		min-height: 74px;
		border: 1px solid var(--color-border-strong);
		border-radius: var(--r-card, 10px);
		background: var(--color-surface);
		transition: border-color 140ms ease, box-shadow 140ms ease;
	}
	.eti-wrap:focus-within:not(.is-disabled) {
		border-color: var(--color-fg-muted);
	}
	.eti-wrap.is-drag {
		border-color: var(--color-fg);
		box-shadow: 0 0 0 2px color-mix(in srgb, var(--color-fg) 16%, transparent);
	}
	.eti-wrap.is-disabled {
		opacity: 0.82;
		background: var(--color-tray);
	}
	.eti-placeholder {
		position: absolute;
		top: 9px;
		left: 11px;
		right: 32px;
		font-family: var(--font-sans);
		font-size: 12.5px;
		line-height: 1.5;
		color: var(--color-fg-faint);
		pointer-events: none;
		user-select: none;
	}
	.eti-input {
		flex: 1;
		min-height: 72px;
		padding: 9px 30px 9px 11px;
		font-family: var(--font-sans);
		font-size: 12.5px;
		line-height: 1.55;
		color: var(--color-fg);
		outline: none;
		overflow-y: auto;
		word-break: break-word;
		white-space: pre-wrap;
	}
	.eti-input :global(img.eti-emoji) {
		display: inline-block;
		vertical-align: -0.22em;
		width: 1.25em;
		height: 1.25em;
		margin: 0 1px;
		user-select: all;
	}
	.eti-input :global(img.eti-img) {
		display: block;
		max-width: 100%;
		max-height: 180px;
		border-radius: 7px;
		border: 1px solid var(--color-border);
		margin: 5px 0;
		cursor: zoom-in;
	}
	.eti-img-btn {
		position: absolute;
		right: 6px;
		bottom: 6px;
		width: 24px;
		height: 24px;
		border-radius: 6px;
		border: 1px solid transparent;
		background: transparent;
		color: var(--color-fg-faint);
		display: grid;
		place-items: center;
		cursor: pointer;
		opacity: 0.7;
		transition: opacity 120ms ease, background 120ms ease, color 120ms ease;
	}
	.eti-wrap:hover .eti-img-btn,
	.eti-wrap:focus-within .eti-img-btn,
	.eti-img-btn.is-busy {
		opacity: 1;
	}
	.eti-img-btn:hover:not(:disabled) {
		background: var(--color-tray);
		border-color: var(--color-border);
		color: var(--color-fg);
	}
	.eti-spinner {
		width: 12px;
		height: 12px;
		border-radius: 50%;
		border: 1.8px solid var(--color-border-strong);
		border-top-color: var(--color-fg);
		animation: eti-spin 0.7s linear infinite;
	}
	@keyframes eti-spin {
		to {
			transform: rotate(360deg);
		}
	}
	.eti-err {
		margin: 0;
		font-size: 11px;
		color: var(--color-danger-text, #dc2626);
		padding: 0 2px;
	}
	.eti-sr-only {
		position: absolute;
		width: 1px;
		height: 1px;
		overflow: hidden;
		clip: rect(0, 0, 0, 0);
		white-space: nowrap;
	}

	.eti-flyout {
		position: fixed;
		z-index: 200;
		width: 248px;
		max-width: calc(100vw - 24px);
		background: var(--color-surface);
		border: 1px solid var(--color-border-strong);
		border-radius: 11px;
		box-shadow: 0 14px 36px rgba(0, 0, 0, 0.18);
		overflow: hidden;
	}
	:global([data-theme='dark']) .eti-flyout {
		box-shadow: 0 16px 40px rgba(0, 0, 0, 0.55);
	}
	.eti-head {
		display: flex;
		align-items: center;
		justify-content: space-between;
		padding: 6px 10px;
		font-size: 11px;
		font-weight: 600;
		color: var(--color-fg-muted);
		background: var(--color-tray);
		border-bottom: 1px solid var(--color-border);
	}
	.eti-cnt {
		font-family: var(--font-mono);
		font-size: 10px;
		color: var(--color-fg-faint);
	}
	.eti-empty {
		padding: 12px 10px;
		font-size: 11.5px;
		color: var(--color-fg-muted);
		text-align: center;
	}
	.eti-list {
		max-height: 184px;
		overflow-y: auto;
		padding: 4px;
		display: flex;
		flex-direction: column;
		gap: 1px;
	}
	.eti-item {
		display: flex;
		align-items: center;
		gap: 8px;
		width: 100%;
		padding: 5px 8px;
		border: none;
		border-radius: 7px;
		background: transparent;
		color: var(--color-fg);
		font-family: var(--font-mono);
		font-size: 11.5px;
		text-align: left;
		cursor: pointer;
	}
	.eti-item:hover,
	.eti-item.is-active {
		background: var(--color-surface-2);
	}
	.eti-item img {
		width: 18px;
		height: 18px;
		object-fit: contain;
		flex-shrink: 0;
	}
	.eti-name {
		overflow: hidden;
		text-overflow: ellipsis;
		white-space: nowrap;
	}

	.eti-lightbox {
		position: fixed;
		inset: 0;
		z-index: 260;
		background: rgba(0, 0, 0, 0.82);
		backdrop-filter: blur(6px);
		display: grid;
		place-items: center;
		padding: 28px;
		cursor: zoom-out;
	}
	.eti-lightbox img {
		max-width: min(92vw, 1200px);
		max-height: 88vh;
		border-radius: 10px;
	}
	.eti-lb-close {
		position: absolute;
		top: 16px;
		right: 16px;
		width: 34px;
		height: 34px;
		border-radius: 999px;
		border: 1px solid rgba(255, 255, 255, 0.25);
		background: rgba(0, 0, 0, 0.5);
		color: #fff;
		display: grid;
		place-items: center;
		cursor: pointer;
	}
</style>
