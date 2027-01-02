<script lang="ts">
	import { onMount, tick } from 'svelte';
	import {
		loadRecentEmojis,
		rankEmojiMatches,
		recordRecentEmoji,
		type RecentEmojiEntry
	} from '@urtk/workspace';

	interface EmojiItem {
		name: string;
		imageUrl: string;
		aliasOf?: string | null;
	}

	let {
		value = $bindable(''),
		emojis = {},
		emojisEnabled = false,
		placeholder = 'Write your bulletin…',
		uploadingImage = false,
		uploadsConfigured = false,
		onRequestImagePick,
		onDropImage,
		onPasteImage,
		onEmojiFlyoutChange
	}: {
		value: string;
		emojis: Record<string, string>;
		emojisEnabled: boolean;
		placeholder?: string;
		uploadingImage?: boolean;
		uploadsConfigured?: boolean;
		onRequestImagePick?: () => void;
		onDropImage?: (file: File) => void;
		onPasteImage?: (file: File) => void;
		onEmojiFlyoutChange?: (open: boolean) => void;
	} = $props();

	let editorEl = $state<HTMLDivElement | null>(null);
	let listEl = $state<HTMLDivElement | null>(null);
	let isEmpty = $state(true);
	let dragOver = $state(false);
	let internalSync = false;

	// Known emoji URL cache (seeded from SSR `emojis`, extended by live searches/lookups)
	const emojiCache = new Map<string, string>();
	$effect(() => {
		for (const [name, url] of Object.entries(emojis)) {
			if (name && url) emojiCache.set(name.toLowerCase(), url);
		}
	});

	// Slack-style `:` autocomplete flyout state
	let flyoutOpen = $state(false);
	let flyoutQuery = $state('');
	let flyoutItems = $state<EmojiItem[]>([]);
	let flyoutLoading = $state(false);
	let flyoutIndex = $state(0);
	let flyoutTop = $state(0);
	let flyoutLeft = $state(0);
	let dismissedKey = $state<string | null>(null);
	let recentEmojis = $state<RecentEmojiEntry[]>([]);
	let activeRange: { node: Text; start: number; end: number } | null = null;
	let searchSeq = 0;
	let debounceTimer: ReturnType<typeof setTimeout> | null = null;
	const searchCache = new Map<string, EmojiItem[]>();
	const MAX_RESULTS = 24;

	$effect(() => {
		onEmojiFlyoutChange?.(emojisEnabled && flyoutOpen);
	});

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
			return u.protocol === 'https:' || u.protocol === 'http:' || u.protocol === 'mailto:';
		} catch {
			return false;
		}
	}

	function replaceShortcodesInText(escaped: string): string {
		if (!emojisEnabled || !escaped.includes(':')) return escaped;
		return escaped.replace(/(^|[\s([{"'>*\-_]):([a-zA-Z0-9_+-]{1,64}):(?=$|[\s.,!?;:)\]}"'<*_\-])/g, (whole, pre: string, rawName: string) => {
			const key = rawName.toLowerCase();
			const url = emojiCache.get(key);
			if (!url || !isSafeUrl(url)) return whole;
			return `${pre}<img class="md-emoji" data-emoji="${escapeAttr(key)}" src="${escapeAttr(url)}" alt=":${escapeAttr(key)}:" title=":${escapeAttr(key)}:" contenteditable="false" />`;
		});
	}

	function renderInlineMarkdown(raw: string): string {
		// Protect inline code spans first so formatting inside backticks stays literal
		const codes: string[] = [];
		let s = raw.replace(/`([^`\n]+)`/g, (_m, code: string) => {
			const idx = codes.length;
			codes.push(`<code>${escapeHtml(code)}</code>`);
			return `\uE000C${idx}\uE001`;
		});

		// Protect images & links before escaping
		const atoms: string[] = [];
		s = s.replace(/!\[([^\]]*)\]\(([^)\s]+)\)/g, (_m, alt: string, href: string) => {
			if (!isSafeUrl(href)) return escapeHtml(alt);
			const idx = atoms.length;
			atoms.push(
				`<img class="rbe-img" src="${escapeAttr(href)}" alt="${escapeAttr(alt || 'image')}" contenteditable="false" />`
			);
			return `\uE000A${idx}\uE001`;
		});
		s = s.replace(/\[([^\]]+)\]\(([^)\s]+)\)/g, (_m, label: string, href: string) => {
			if (!isSafeUrl(href)) return escapeHtml(label);
			const idx = atoms.length;
			atoms.push(
				`<a href="${escapeAttr(href)}" rel="noopener noreferrer">${escapeHtml(label)}</a>`
			);
			return `\uE000A${idx}\uE001`;
		});

		s = escapeHtml(s);
		s = s.replace(/&lt;(\/?u)&gt;/gi, '<$1>');
		s = s.replace(/\*\*([^*\n]+)\*\*/g, '<strong>$1</strong>');
		s = s.replace(/~~([^~\n]+)~~/g, '<del>$1</del>');
		s = s.replace(/(^|[^*])\*([^*\n]+)\*(?!\*)/g, '$1<em>$2</em>');
		s = replaceShortcodesInText(s);

		s = s.replace(/\uE000A(\d+)\uE001/g, (_m, i: string) => atoms[Number(i)] ?? '');
		s = s.replace(/\uE000C(\d+)\uE001/g, (_m, i: string) => codes[Number(i)] ?? '');
		return s;
	}

	function markdownToEditorHtml(md: string): string {
		if (!md.trim()) return '';
		const lines = md.replace(/\r\n/g, '\n').split('\n');
		const out: string[] = [];
		let i = 0;

		while (i < lines.length) {
			const line = lines[i];
			if (!line.trim()) {
				i++;
				continue;
			}
			// Fenced code block
			if (/^```/.test(line.trim())) {
				const lang = line.trim().slice(3).trim().split(/\s+/)[0].replace(/[^a-z0-9_+-]/gi, '');
				const codeLines: string[] = [];
				i++;
				while (i < lines.length && !/^```/.test(lines[i].trim())) {
					codeLines.push(lines[i]);
					i++;
				}
				if (i < lines.length) i++;
				const langAttr = lang ? ` data-lang="${escapeAttr(lang)}"` : '';
				out.push(`<pre${langAttr}><code>${escapeHtml(codeLines.join('\n'))}</code></pre>`);
				continue;
			}
			// Horizontal rule
			if (/^(-{3,}|\*{3,}|_{3,})$/.test(line.trim())) {
				out.push('<hr>');
				i++;
				continue;
			}
			// Heading
			const hMatch = /^(#{1,3})\s+(.*)$/.exec(line);
			if (hMatch) {
				const lvl = hMatch[1].length;
				out.push(`<h${lvl}>${renderInlineMarkdown(hMatch[2])}</h${lvl}>`);
				i++;
				continue;
			}
			// Blockquote
			if (/^>\s?/.test(line)) {
				const quoteLines: string[] = [];
				while (i < lines.length && /^>\s?/.test(lines[i])) {
					quoteLines.push(lines[i].replace(/^>\s?/, ''));
					i++;
				}
				out.push(`<blockquote><p>${quoteLines.map(renderInlineMarkdown).join('<br>')}</p></blockquote>`);
				continue;
			}
			// Unordered list
			if (/^[-*]\s+/.test(line)) {
				const items: string[] = [];
				while (i < lines.length && /^[-*]\s+/.test(lines[i])) {
					items.push(`<li>${renderInlineMarkdown(lines[i].replace(/^[-*]\s+/, ''))}</li>`);
					i++;
				}
				out.push(`<ul>${items.join('')}</ul>`);
				continue;
			}
			// Ordered list
			if (/^\d+\.\s+/.test(line)) {
				const items: string[] = [];
				while (i < lines.length && /^\d+\.\s+/.test(lines[i])) {
					items.push(`<li>${renderInlineMarkdown(lines[i].replace(/^\d+\.\s+/, ''))}</li>`);
					i++;
				}
				out.push(`<ol>${items.join('')}</ol>`);
				continue;
			}
			// Paragraph (collapse consecutive plain lines)
			const paraLines: string[] = [];
			while (
				i < lines.length &&
				lines[i].trim() &&
				!/^(```|#{1,3}\s|>\s?|[-*]\s+|\d+\.\s+|-{3,}$|\*{3,}$)/.test(lines[i])
			) {
				paraLines.push(lines[i]);
				i++;
			}
			out.push(`<p>${paraLines.map(renderInlineMarkdown).join('<br>')}</p>`);
		}

		return out.join('');
	}

	function serializeInline(node: Node): string {
		if (node.nodeType === Node.TEXT_NODE) {
			return node.textContent ?? '';
		}
		if (node.nodeType !== Node.ELEMENT_NODE) return '';
		const el = node as HTMLElement;
		const tag = el.tagName.toLowerCase();

		if (tag === 'br') return '\n';
		if (tag === 'img') {
			const emojiName = el.getAttribute('data-emoji');
			if (emojiName) return `:${emojiName}:`;
			const src = el.getAttribute('src') ?? '';
			const alt = (el.getAttribute('alt') ?? 'image').replace(/[[\]()]/g, '');
			return src ? `![${alt}](${src})` : '';
		}

		const inner = Array.from(el.childNodes).map(serializeInline).join('');
		if (!inner) return '';
		if (tag === 'strong' || tag === 'b') return `**${inner}**`;
		if (tag === 'em' || tag === 'i') return `*${inner}*`;
		if (tag === 'u') return `<u>${inner}</u>`;
		if (tag === 'del' || tag === 's' || tag === 'strike') return `~~${inner}~~`;
		if (tag === 'code') return `\`${inner.replace(/`/g, '')}\``;
		if (tag === 'a') {
			const href = el.getAttribute('href') ?? '';
			return isSafeUrl(href) ? `[${inner}](${href})` : inner;
		}
		return inner;
	}

	function serializeBlocks(root: HTMLElement): string {
		const blocks: string[] = [];
		let inlineBuf = '';

		const flushInline = () => {
			const trimmed = inlineBuf.replace(/\n+$/g, '');
			if (trimmed.trim()) blocks.push(trimmed);
			inlineBuf = '';
		};

		for (const child of Array.from(root.childNodes)) {
			if (child.nodeType === Node.TEXT_NODE) {
				inlineBuf += child.textContent ?? '';
				continue;
			}
			if (child.nodeType !== Node.ELEMENT_NODE) continue;
			const el = child as HTMLElement;
			const tag = el.tagName.toLowerCase();

			if (tag === 'h1' || tag === 'h2' || tag === 'h3' || tag === 'h4' || tag === 'h5' || tag === 'h6') {
				flushInline();
				const depth = Number(tag[1]);
				const text = Array.from(el.childNodes).map(serializeInline).join('').trim();
				if (text) blocks.push(`${'#'.repeat(depth)} ${text}`);
			} else if (tag === 'p' || tag === 'div') {
				flushInline();
				const text = Array.from(el.childNodes).map(serializeInline).join('').trim();
				if (text) blocks.push(text);
			} else if (tag === 'blockquote') {
				flushInline();
				const inner = serializeBlocks(el);
				if (inner) {
					blocks.push(
						inner
							.split('\n')
							.map((line) => (line ? `> ${line}` : '>'))
							.join('\n')
					);
				}
			} else if (tag === 'ul') {
				flushInline();
				const lines = Array.from(el.children)
					.filter((c) => c.tagName.toLowerCase() === 'li')
					.map((li) => `- ${Array.from(li.childNodes).map(serializeInline).join('').trim()}`)
					.filter((line) => line.length > 2);
				if (lines.length) blocks.push(lines.join('\n'));
			} else if (tag === 'ol') {
				flushInline();
				const lines = Array.from(el.children)
					.filter((c) => c.tagName.toLowerCase() === 'li')
					.map((li, idx) => `${idx + 1}. ${Array.from(li.childNodes).map(serializeInline).join('').trim()}`)
					.filter((line) => line.replace(/^\d+\.\s*/, '').length > 0);
				if (lines.length) blocks.push(lines.join('\n'));
			} else if (tag === 'pre') {
				flushInline();
				const lang = (el.getAttribute('data-lang') ?? '').replace(/[^a-z0-9_+-]/gi, '');
				const readPre = (n: Node): string => {
					if (n.nodeType === Node.TEXT_NODE) return n.textContent ?? '';
					if (n.nodeType !== Node.ELEMENT_NODE) return '';
					if ((n as HTMLElement).tagName.toLowerCase() === 'br') return '\n';
					return Array.from(n.childNodes).map(readPre).join('');
				};
				const code = readPre(el).replace(/\n$/, '');
				blocks.push(`\`\`\`${lang}\n${code}\n\`\`\``);
			} else if (tag === 'hr') {
				flushInline();
				blocks.push('---');
			} else if (tag === 'img' && !el.getAttribute('data-emoji')) {
				flushInline();
				const md = serializeInline(el);
				if (md) blocks.push(md);
			} else {
				inlineBuf += serializeInline(el);
			}
		}
		flushInline();

		return blocks.join('\n\n').replace(/\u00a0/g, ' ').trim();
	}

	function syncMarkdownFromDom() {
		if (!editorEl) return;
		const md = serializeBlocks(editorEl);
		internalSync = true;
		value = md;
		isEmpty = md.length === 0 && !editorEl.querySelector('img');
		queueMicrotask(() => {
			internalSync = false;
		});
	}

	function createEmojiImg(name: string, url: string): HTMLImageElement {
		const img = document.createElement('img');
		img.className = 'md-emoji';
		img.setAttribute('data-emoji', name.toLowerCase());
		img.src = url;
		img.alt = `:${name}:`;
		img.title = `:${name}:`;
		img.contentEditable = 'false';
		return img;
	}

	async function hydrateMissingEmojisInDom() {
		if (!emojisEnabled || !editorEl) return;
		const rawText = editorEl.textContent ?? '';
		if (!rawText.includes(':')) return;
		const matches = rawText.matchAll(/:([a-zA-Z0-9_+-]{1,64}):/g);
		const missing = new Set<string>();
		for (const m of matches) {
			const name = m[1].toLowerCase();
			if (!emojiCache.has(name)) missing.add(name);
		}
		if (missing.size === 0) {
			replaceAllResolvedShortcodesInDom();
			return;
		}
		try {
			const res = await fetch(
				`/api/emojis?names=${encodeURIComponent([...missing].slice(0, 100).join(','))}`
			);
			if (!res.ok) return;
			const payload = (await res.json()) as { emojis?: Record<string, string> };
			let added = false;
			for (const [k, v] of Object.entries(payload.emojis ?? {})) {
				if (v && isSafeUrl(v)) {
					emojiCache.set(k.toLowerCase(), v);
					added = true;
				}
			}
			if (added) replaceAllResolvedShortcodesInDom();
		} catch {
			// keep raw text quietly
		}
	}

	function replaceAllResolvedShortcodesInDom() {
		if (!editorEl || !emojisEnabled) return;
		const walker = document.createTreeWalker(editorEl, NodeFilter.SHOW_TEXT);
		const targets: Text[] = [];
		let node = walker.nextNode();
		while (node) {
			const txt = node as Text;
			const parentTag = txt.parentElement?.tagName.toLowerCase();
			if (parentTag !== 'code' && parentTag !== 'pre' && txt.data.includes(':')) {
				targets.push(txt);
			}
			node = walker.nextNode();
		}

		let replacedAny = false;
		const sel = window.getSelection();
		const caretInTarget = (txt: Text) =>
			sel && sel.rangeCount > 0 && sel.getRangeAt(0).startContainer === txt;

		for (const txt of targets) {
			const re = /(^|[\s([{"'>*\-_]):([a-zA-Z0-9_+-]{1,64}):(?=$|[\s.,!?;:)\]}"'<*_\-])/g;
			if (!re.test(txt.data)) continue;
			re.lastIndex = 0;

			const keepCaret = Boolean(caretInTarget(txt));
			const caretOffset = keepCaret && sel ? sel.getRangeAt(0).startOffset : -1;
			const frag = document.createDocumentFragment();
			let lastIdx = 0;
			let changed = false;
			let afterLastImg: Node | null = null;
			let m: RegExpExecArray | null;

			while ((m = re.exec(txt.data)) !== null) {
				const pre = m[1];
				const name = m[2].toLowerCase();
				const url = emojiCache.get(name);
				if (!url || !isSafeUrl(url)) continue;

				const tokenStart = m.index + pre.length;
				const tokenEnd = m.index + m[0].length;
				if (tokenStart > lastIdx) {
					frag.appendChild(document.createTextNode(txt.data.slice(lastIdx, tokenStart)));
				}
				frag.appendChild(createEmojiImg(name, url));
				if (keepCaret && caretOffset >= tokenEnd) {
					const afterNode = document.createTextNode('');
					frag.appendChild(afterNode);
					afterLastImg = afterNode;
				}
				lastIdx = tokenEnd;
				changed = true;
			}

			if (!changed) continue;
			const tail = txt.data.slice(lastIdx);
			const tailNode = tail ? document.createTextNode(tail) : null;
			if (tailNode) frag.appendChild(tailNode);
			txt.parentNode?.replaceChild(frag, txt);
			replacedAny = true;

			if (keepCaret && sel) {
				const focusNode = tailNode ?? afterLastImg;
				if (focusNode) {
					const r = document.createRange();
					r.setStart(focusNode, tailNode ? 0 : 0);
					r.collapse(true);
					sel.removeAllRanges();
					sel.addRange(r);
				}
			}
		}

		if (replacedAny) {
			syncMarkdownFromDom();
		}
	}

	/** Apply Slack-like live Markdown shortcuts as you type! */
	function tryLiveMarkdownShortcuts(): boolean {
		const sel = window.getSelection();
		if (!sel || sel.rangeCount === 0 || !sel.isCollapsed || !editorEl) return false;
		const range = sel.getRangeAt(0);
		if (range.startContainer.nodeType !== Node.TEXT_NODE) return false;
		const textNode = range.startContainer as Text;
		if (!editorEl.contains(textNode)) return false;
		const parentEl = textNode.parentElement;
		if (!parentEl || parentEl.tagName.toLowerCase() === 'code' || parentEl.closest('pre')) {
			return false;
		}

		const offset = range.startOffset;
		const before = textNode.data.slice(0, offset);

		// Block-level line-start triggers: "# ", "## ", "### ", "- ", "* ", "1. ", "> "
		const rawBlockParent = parentEl.closest('p, div, h1, h2, h3, blockquote, li');
		const blockParent = rawBlockParent === editorEl ? null : rawBlockParent;
		const hasVisibleBefore = (() => {
			if (!blockParent) return false;
			let cur: Node | null = textNode.previousSibling;
			while (cur) {
				if (cur.textContent?.replace(/[\u200b\u00a0]/g, '').length) return true;
				if (cur.nodeName === 'IMG') return true;
				cur = cur.previousSibling;
			}
			return false;
		})();
		const cleanBefore = before.replace(/^\u200b+/, '');

		if (!hasVisibleBefore) {
			const replaceBlockTag = (newTag: string) => {
				const rest = textNode.data.slice(offset);
				const nextBlock = document.createElement(newTag);
				if (rest) {
					nextBlock.appendChild(document.createTextNode(rest));
				} else {
					nextBlock.appendChild(document.createElement('br'));
				}
				if (blockParent && blockParent.parentElement === editorEl) {
					blockParent.replaceWith(nextBlock);
				} else if (textNode.parentElement === editorEl) {
					textNode.replaceWith(nextBlock);
				} else {
					textNode.data = rest;
					document.execCommand('formatBlock', false, newTag);
					return;
				}
				const caret = document.createRange();
				caret.setStart(nextBlock.firstChild!, 0);
				caret.collapse(true);
				sel.removeAllRanges();
				sel.addRange(caret);
			};

			const headingMatch = /^(#{1,3})[\s\u00a0]$/.exec(cleanBefore);
			if (headingMatch) {
				replaceBlockTag(`h${headingMatch[1].length}`);
				return true;
			}
			if (/^[-*][\s\u00a0]$/.test(cleanBefore)) {
				textNode.data = textNode.data.slice(offset) || '\u200b';
				const nextRange = document.createRange();
				nextRange.setStart(textNode, 0);
				nextRange.collapse(true);
				sel.removeAllRanges();
				sel.addRange(nextRange);
				document.execCommand('insertUnorderedList');
				return true;
			}
			if (/^1\.[\s\u00a0]$/.test(cleanBefore)) {
				textNode.data = textNode.data.slice(offset) || '\u200b';
				const nextRange = document.createRange();
				nextRange.setStart(textNode, 0);
				nextRange.collapse(true);
				sel.removeAllRanges();
				sel.addRange(nextRange);
				document.execCommand('insertOrderedList');
				return true;
			}
			if (/^>[\s\u00a0]$/.test(cleanBefore)) {
				replaceBlockTag('blockquote');
				return true;
			}
			const fenceMatch = /^```([a-z0-9_+-]*)[\s\u00a0]$/i.exec(cleanBefore);
			if (fenceMatch) {
				insertCodeBlock(fenceMatch[1] || '', blockParent, textNode, offset, sel);
				return true;
			}
		}

		// Inline Markdown triggers: **bold**, *italic*, ~~strike~~, `code`
		const rules: Array<{ re: RegExp; tag: 'strong' | 'em' | 'del' | 'code' }> = [
			{ re: /\*\*([^*\n]+)\*\*$/, tag: 'strong' },
			{ re: /~~([^~\n]+)~~$/, tag: 'del' },
			{ re: /`([^`\n]+)`$/, tag: 'code' },
			{ re: /(?:^|[^*])\*([^*\n]+)\*$/, tag: 'em' }
		];

		for (const rule of rules) {
			const m = rule.re.exec(before);
			if (!m) continue;
			const content = m[1];
			if (!content) continue;
			const tokenLen = rule.tag === 'em' ? content.length + 2 : m[0].length;
			const startIdx = offset - tokenLen;
			const replaceRange = document.createRange();
			replaceRange.setStart(textNode, startIdx);
			replaceRange.setEnd(textNode, offset);
			replaceRange.deleteContents();

			const formatted = document.createElement(rule.tag);
			formatted.textContent = content;
			const afterSpace = document.createTextNode('\u200b');
			replaceRange.insertNode(afterSpace);
			replaceRange.insertNode(formatted);

			const caret = document.createRange();
			caret.setStart(afterSpace, 1);
			caret.collapse(true);
			sel.removeAllRanges();
			sel.addRange(caret);
			return true;
		}

		return false;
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

	function positionFlyoutAtRange(range: Range) {
		const rect = range.getBoundingClientRect();
		const fallbackRect = editorEl?.getBoundingClientRect();
		const topBase = rect.height > 0 ? rect.bottom : (fallbackRect?.top ?? 80) + 32;
		const leftBase = rect.left || fallbackRect?.left || 24;

		const flyoutW = 272;
		const estimatedH = 248;
		const clampedLeft = Math.max(8, Math.min(window.innerWidth - flyoutW - 12, leftBase));
		const belowTop = topBase + 6;
		const aboveTop = (rect.height > 0 ? rect.top : topBase - 20) - estimatedH - 6;
		flyoutTop =
			belowTop + estimatedH > window.innerHeight - 12 && aboveTop > 12
				? aboveTop
				: Math.max(12, Math.min(window.innerHeight - estimatedH - 12, belowTop));
		flyoutLeft = clampedLeft;
	}

	function runEmojiSearch(q: string) {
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
				const local: EmojiItem[] = [];
				for (const [name, imageUrl] of emojiCache.entries()) {
					local.push({ name, imageUrl, aliasOf: null });
					if (local.length >= MAX_RESULTS) break;
				}
				flyoutItems = local;
			}
			flyoutIndex = 0;
			return;
		}

		const cached = searchCache.get(clean);
		if (cached) {
			flyoutItems = rankEmojiMatches(cached, clean, recents, MAX_RESULTS);
			flyoutLoading = false;
			flyoutIndex = 0;
			return;
		}

		const localSeed: EmojiItem[] = [];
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
				const res = await fetch(`/api/emojis?q=${encodeURIComponent(clean)}&limit=50`);
				if (!res.ok) {
					if (seq === searchSeq) flyoutLoading = false;
					return;
				}
				const payload = (await res.json()) as {
					items?: EmojiItem[];
					emojis?: Record<string, string>;
				};
				if (seq !== searchSeq) return;
				const items: EmojiItem[] = Array.isArray(payload.items)
					? payload.items
					: Object.entries(payload.emojis ?? {}).map(([name, imageUrl]) => ({
							name,
							imageUrl,
							aliasOf: null
						}));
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

	function evaluateEmojiTrigger() {
		if (!emojisEnabled || !editorEl) {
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
		if (!editorEl.contains(node) || node.parentElement?.closest('code, pre')) {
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

		const key = `${foundStart}`;
		if (dismissedKey === key) {
			closeFlyout();
			return;
		}

		const q = node.data.slice(foundStart + 1, caret).toLowerCase();
		activeRange = { node, start: foundStart, end: caret };
		positionFlyoutAtRange(range);
		if (!flyoutOpen || flyoutQuery !== q) {
			flyoutQuery = q;
			runEmojiSearch(q);
		}
		flyoutOpen = true;
	}

	function scrollActiveIntoView() {
		tick().then(() => {
			const el = listEl?.querySelector<HTMLElement>('[data-active="true"]');
			el?.scrollIntoView({ block: 'nearest' });
		});
	}

	function insertEmojiItem(item: EmojiItem) {
		if (!activeRange || !editorEl) return;
		const { node, start, end } = activeRange;
		emojiCache.set(item.name.toLowerCase(), item.imageUrl);
		recentEmojis = recordRecentEmoji(item);

		const range = document.createRange();
		range.setStart(node, start);
		range.setEnd(node, end);
		range.deleteContents();

		const img = createEmojiImg(item.name, item.imageUrl);
		const trailing = document.createTextNode('\u00a0');
		range.insertNode(trailing);
		range.insertNode(img);

		const nextCaret = document.createRange();
		nextCaret.setStart(trailing, 1);
		nextCaret.collapse(true);
		const sel = window.getSelection();
		sel?.removeAllRanges();
		sel?.addRange(nextCaret);

		dismissedKey = null;
		closeFlyout();
		editorEl.focus();
		syncMarkdownFromDom();
	}

	function handleInput() {
		tryLiveMarkdownShortcuts();
		replaceAllResolvedShortcodesInDom();
		void hydrateMissingEmojisInDom();
		evaluateEmojiTrigger();
		syncMarkdownFromDom();
	}

	function isCaretAtStartOf(container: HTMLElement, range: Range): boolean {
		if (!range.collapsed) return false;
		const preRange = document.createRange();
		preRange.setStart(container, 0);
		preRange.setEnd(range.startContainer, range.startOffset);
		const textBefore = preRange.toString().replace(/[\u200b]/g, '');
		if (textBefore.length > 0) return false;
		const frag = preRange.cloneContents();
		return !frag.querySelector('img');
	}

	function handleListBackspace(e: KeyboardEvent): boolean {
		const sel = window.getSelection();
		if (!sel || sel.rangeCount === 0 || !sel.isCollapsed || !editorEl) return false;
		const range = sel.getRangeAt(0);
		const anchorEl =
			range.startContainer.nodeType === Node.ELEMENT_NODE
				? (range.startContainer as HTMLElement)
				: range.startContainer.parentElement;
		const li = anchorEl?.closest('li');
		if (!li || !editorEl.contains(li)) return false;
		const list = li.parentElement;
		if (!list || (list.tagName.toLowerCase() !== 'ol' && list.tagName.toLowerCase() !== 'ul')) {
			return false;
		}
		if (!isCaretAtStartOf(li, range)) return false;

		e.preventDefault();
		e.stopPropagation();

		const items = Array.from(list.children).filter((c) => c.tagName.toLowerCase() === 'li');
		const idx = items.indexOf(li);
		const isOrdered = list.tagName.toLowerCase() === 'ol';
		const prefixStr = isOrdered ? `${idx + 1}. ` : '- ';

		const plainBlock = document.createElement('p');
		const prefixNode = document.createTextNode(prefixStr);
		plainBlock.appendChild(prefixNode);
		// Preserve inline formatting, custom emojis, and text inside the list item (strip stray ZWSP)
		while (li.firstChild) {
			const child = li.firstChild;
			if (child.nodeType === Node.ELEMENT_NODE && (child as HTMLElement).tagName.toLowerCase() === 'br') {
				child.remove();
				continue;
			}
			if (child.nodeType === Node.TEXT_NODE) {
				child.textContent = (child.textContent ?? '').replace(/\u200b/g, '');
				if (!child.textContent) {
					child.remove();
					continue;
				}
			}
			plainBlock.appendChild(child);
		}

		// Avoid nesting <p> inside a stray <p> wrapper created by execCommand
		let replaceTarget: Node = list;
		let parent = list.parentNode;
		if (
			parent &&
			parent !== editorEl &&
			parent.nodeType === Node.ELEMENT_NODE &&
			(parent as HTMLElement).tagName.toLowerCase() === 'p' &&
			parent.childNodes.length === 1 &&
			parent.parentNode
		) {
			replaceTarget = parent;
			parent = parent.parentNode;
		}
		if (!parent) return false;

		const beforeItems = items.slice(0, idx);
		const afterItems = items.slice(idx + 1);

		const frag = document.createDocumentFragment();
		if (beforeItems.length > 0) {
			const beforeList = document.createElement(list.tagName.toLowerCase());
			for (const b of beforeItems) beforeList.appendChild(b);
			frag.appendChild(beforeList);
		}
		frag.appendChild(plainBlock);
		if (afterItems.length > 0) {
			const afterList = document.createElement(list.tagName.toLowerCase());
			for (const a of afterItems) afterList.appendChild(a);
			frag.appendChild(afterList);
		}

		parent.replaceChild(frag, replaceTarget);

		const caret = document.createRange();
		caret.setStart(prefixNode, prefixNode.data.length);
		caret.collapse(true);
		sel.removeAllRanges();
		sel.addRange(caret);

		syncMarkdownFromDom();
		return true;
	}

	function insertCodeBlock(
		lang: string,
		blockParent: Element | null,
		textNode: Text,
		offset: number,
		sel: Selection
	) {
		if (!editorEl) return;
		const rest = textNode.data.slice(offset);
		const pre = document.createElement('pre');
		if (lang) pre.setAttribute('data-lang', lang);
		const code = document.createElement('code');
		code.textContent = rest || '';
		if (!rest) code.appendChild(document.createElement('br'));
		pre.appendChild(code);

		if (blockParent && blockParent.parentElement === editorEl) {
			blockParent.replaceWith(pre);
		} else if (textNode.parentElement === editorEl) {
			textNode.replaceWith(pre);
		} else {
			editorEl.appendChild(pre);
		}

		const caret = document.createRange();
		caret.setStart(code.firstChild ?? code, 0);
		caret.collapse(true);
		sel.removeAllRanges();
		sel.addRange(caret);
	}

	function handleCodeBlockKeydown(e: KeyboardEvent): boolean {
		const sel = window.getSelection();
		if (!sel || sel.rangeCount === 0 || !editorEl) return false;
		const range = sel.getRangeAt(0);
		const anchorEl =
			range.startContainer.nodeType === Node.ELEMENT_NODE
				? (range.startContainer as HTMLElement)
				: range.startContainer.parentElement;
		const pre = anchorEl?.closest('pre');
		if (!pre || !editorEl.contains(pre)) return false;

		// Exit code block cleanly with Cmd/Ctrl+Enter or Shift+Enter
		if (e.key === 'Enter' && (e.metaKey || e.ctrlKey || e.shiftKey)) {
			e.preventDefault();
			e.stopPropagation();
			const nextP = document.createElement('p');
			nextP.appendChild(document.createElement('br'));
			pre.after(nextP);
			const caret = document.createRange();
			caret.setStart(nextP, 0);
			caret.collapse(true);
			sel.removeAllRanges();
			sel.addRange(caret);
			syncMarkdownFromDom();
			return true;
		}

		// Plain Enter inside <pre>: insert a literal newline strictly at caret (no new <div>/<pre>)
		if (e.key === 'Enter') {
			e.preventDefault();
			e.stopPropagation();
			const ok = document.execCommand('insertText', false, '\n');
			if (!ok) {
				range.deleteContents();
				const nl = document.createTextNode('\n');
				range.insertNode(nl);
				range.setStartAfter(nl);
				range.collapse(true);
				sel.removeAllRanges();
				sel.addRange(range);
			}
			syncMarkdownFromDom();
			return true;
		}

		// Backspace at start of empty code block reverts it back to ``` plain text
		if (e.key === 'Backspace' && sel.isCollapsed && isCaretAtStartOf(pre, range)) {
			const raw = (pre.textContent ?? '').replace(/\u200b/g, '');
			if (raw.length === 0) {
				e.preventDefault();
				e.stopPropagation();
				const lang = pre.getAttribute('data-lang') ?? '';
				const p = document.createElement('p');
				const txt = document.createTextNode(`\`\`\`${lang}`);
				p.appendChild(txt);
				pre.replaceWith(p);
				const caret = document.createRange();
				caret.setStart(txt, txt.data.length);
				caret.collapse(true);
				sel.removeAllRanges();
				sel.addRange(caret);
				syncMarkdownFromDom();
				return true;
			}
		}

		return false;
	}

	function handleKeydown(e: KeyboardEvent) {
		if (flyoutOpen) {
			if (e.key === 'Escape') {
				e.preventDefault();
				e.stopPropagation();
				dismissedKey = activeRange ? `${activeRange.start}` : 'open';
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
					if (picked) insertEmojiItem(picked);
					return;
				}
			}
		}

		if (handleCodeBlockKeydown(e)) {
			return;
		}

		if (e.key === 'Backspace' && handleListBackspace(e)) {
			return;
		}

		// Enter right after ``` or ```lang creates a fenced code block
		if (e.key === 'Enter' && !e.shiftKey && !e.metaKey && !e.ctrlKey) {
			const sel = window.getSelection();
			if (sel && sel.rangeCount > 0 && sel.isCollapsed && editorEl) {
				const range = sel.getRangeAt(0);
				if (range.startContainer.nodeType === Node.TEXT_NODE) {
					const textNode = range.startContainer as Text;
					const before = textNode.data.slice(0, range.startOffset).replace(/^\u200b+/, '');
					const fenceMatch = /^```([a-z0-9_+-]*)$/i.exec(before);
					if (fenceMatch && !textNode.parentElement?.closest('pre, code')) {
						const blockParent = textNode.parentElement?.closest('p, div, h1, h2, h3, blockquote, li');
						e.preventDefault();
						e.stopPropagation();
						insertCodeBlock(
							fenceMatch[1] || '',
							blockParent === editorEl ? null : (blockParent ?? null),
							textNode,
							range.startOffset,
							sel
						);
						syncMarkdownFromDom();
						return;
					}
				}
			}
		}

		// Clean inline formatting hotkeys inside the editor
		if (e.metaKey || e.ctrlKey) {
			const k = e.key.toLowerCase();
			if (!e.shiftKey && !e.altKey) {
				if (k === 'b') {
					e.preventDefault();
					e.stopPropagation();
					execFormat('bold');
					return;
				}
				if (k === 'i') {
					e.preventDefault();
					e.stopPropagation();
					execFormat('italic');
					return;
				}
				if (k === 'u') {
					e.preventDefault();
					e.stopPropagation();
					execFormat('underline');
					return;
				}
				if (k === 'e') {
					e.preventDefault();
					e.stopPropagation();
					toggleInlineCode();
					return;
				}
			} else if (e.shiftKey && !e.altKey) {
				if (k === 'x' || k === 's') {
					e.preventDefault();
					e.stopPropagation();
					execFormat('strikeThrough');
					return;
				}
				if (k === '8') {
					e.preventDefault();
					e.stopPropagation();
					execFormat('insertUnorderedList');
					return;
				}
				if (k === '9') {
					e.preventDefault();
					e.stopPropagation();
					execFormat('blockquote');
					return;
				}
				if (k === 'c') {
					e.preventDefault();
					e.stopPropagation();
					toggleCodeBlock();
					return;
				}
			}
		}
	}

	function handlePaste(e: ClipboardEvent) {
		const items = e.clipboardData?.items;
		if (items) {
			for (const item of items) {
				if (item.kind === 'file' && item.type.startsWith('image/')) {
					const file = item.getAsFile();
					if (file && onPasteImage) {
						e.preventDefault();
						onPasteImage(file);
						return;
					}
				}
			}
		}

		// Paste plain text safely (auto-hydrating any :custom-emoji: shortcodes)
		const text = e.clipboardData?.getData('text/plain');
		if (text !== undefined) {
			e.preventDefault();
			document.execCommand('insertText', false, text);
			replaceAllResolvedShortcodesInDom();
			void hydrateMissingEmojisInDom();
			syncMarkdownFromDom();
		}
	}

	function handleDrop(e: DragEvent) {
		const file = e.dataTransfer?.files?.[0];
		if (file && file.type.startsWith('image/') && onDropImage) {
			e.preventDefault();
			dragOver = false;
			onDropImage(file);
		}
	}

	export function execFormat(
		cmd: 'bold' | 'italic' | 'underline' | 'strikeThrough' | 'insertUnorderedList' | 'blockquote'
	) {
		editorEl?.focus();
		if (cmd === 'blockquote') {
			document.execCommand('formatBlock', false, 'blockquote');
		} else {
			document.execCommand(cmd, false);
		}
		syncMarkdownFromDom();
	}

	function findEnclosingInlineCode(node: Node | null): HTMLElement | null {
		let cur: Node | null = node;
		while (cur && cur !== editorEl) {
			if (cur.nodeType === Node.ELEMENT_NODE) {
				const el = cur as HTMLElement;
				if (el.tagName.toLowerCase() === 'code' && el.parentElement?.tagName.toLowerCase() !== 'pre') {
					return el;
				}
			}
			cur = cur.parentNode;
		}
		return null;
	}

	function unwrapCodeElement(codeEl: HTMLElement, sel: Selection) {
		const textNode = document.createTextNode(codeEl.textContent ?? '');
		codeEl.replaceWith(textNode);
		const r = document.createRange();
		if (textNode.data.length > 0) {
			r.setStart(textNode, 0);
			r.setEnd(textNode, textNode.data.length);
		} else {
			r.setStart(textNode, 0);
			r.collapse(true);
		}
		sel.removeAllRanges();
		sel.addRange(r);
	}

	export function toggleInlineCode() {
		editorEl?.focus();
		const sel = window.getSelection();
		if (!sel || sel.rangeCount === 0 || !editorEl) return;
		const range = sel.getRangeAt(0);

		// 1) Caret or selection is inside an existing <code> element → unwrap instead of nesting!
		const enclosingStart = findEnclosingInlineCode(range.startContainer);
		const enclosingEnd = findEnclosingInlineCode(range.endContainer);
		if (enclosingStart && (!enclosingEnd || enclosingStart === enclosingEnd)) {
			unwrapCodeElement(enclosingStart, sel);
			syncMarkdownFromDom();
			return;
		}

		// 2) Selection wraps a single inline <code> element (e.g. from previous click) → unwrap it!
		if (!range.collapsed) {
			const frag = range.cloneContents();
			const childNodes = Array.from(frag.childNodes).filter(
				(n) => !(n.nodeType === Node.TEXT_NODE && (n.textContent ?? '').replace(/\u200b/g, '') === '')
			);
			if (
				childNodes.length === 1 &&
				childNodes[0].nodeType === Node.ELEMENT_NODE &&
				(childNodes[0] as HTMLElement).tagName.toLowerCase() === 'code'
			) {
				const plain = document.createTextNode(childNodes[0].textContent ?? '');
				range.deleteContents();
				range.insertNode(plain);
				const next = document.createRange();
				next.selectNodeContents(plain);
				sel.removeAllRanges();
				sel.addRange(next);
				syncMarkdownFromDom();
				return;
			}
		}

		// 3) Otherwise wrap selection (or insert selected placeholder) without nested <code> tags
		const rawText = range.collapsed ? 'code' : range.toString();
		const code = document.createElement('code');
		code.textContent = rawText;
		if (!range.collapsed) {
			range.deleteContents();
		}
		range.insertNode(code);
		const inner = document.createRange();
		inner.selectNodeContents(code);
		sel.removeAllRanges();
		sel.addRange(inner);
		syncMarkdownFromDom();
	}

	export function toggleCodeBlock() {
		editorEl?.focus();
		const sel = window.getSelection();
		if (!sel || sel.rangeCount === 0 || !editorEl) return;
		const range = sel.getRangeAt(0);
		const anchorEl =
			range.startContainer.nodeType === Node.ELEMENT_NODE
				? (range.startContainer as HTMLElement)
				: range.startContainer.parentElement;
		const existingPre = anchorEl?.closest('pre');
		if (existingPre && editorEl.contains(existingPre)) {
			// Unwrap code block back into a plain paragraph
			const p = document.createElement('p');
			const txt = document.createTextNode(existingPre.textContent ?? '');
			p.appendChild(txt);
			existingPre.replaceWith(p);
			const caret = document.createRange();
			caret.selectNodeContents(txt);
			caret.collapse(false);
			sel.removeAllRanges();
			sel.addRange(caret);
			syncMarkdownFromDom();
			return;
		}

		const pre = document.createElement('pre');
		const code = document.createElement('code');
		const selectedText = range.toString();
		code.textContent = selectedText;
		if (!selectedText) code.appendChild(document.createElement('br'));
		pre.appendChild(code);

		const blockParent = anchorEl?.closest('p, div, h1, h2, h3, blockquote, li');
		if (blockParent && blockParent !== editorEl && blockParent.parentElement === editorEl && !selectedText) {
			blockParent.replaceWith(pre);
		} else if (!range.collapsed) {
			range.deleteContents();
			range.insertNode(pre);
		} else {
			editorEl.appendChild(pre);
		}

		const afterP = document.createElement('p');
		afterP.appendChild(document.createElement('br'));
		pre.after(afterP);

		const caret = document.createRange();
		caret.setStart(code.firstChild ?? code, 0);
		caret.collapse(false);
		sel.removeAllRanges();
		sel.addRange(caret);
		syncMarkdownFromDom();
	}

	export function triggerEmoji() {
		if (!emojisEnabled || !editorEl) return;
		editorEl.focus();
		document.execCommand('insertText', false, ':');
		tick().then(() => evaluateEmojiTrigger());
	}

	export function insertImage(url: string, alt = 'image') {
		if (!editorEl || !isSafeUrl(url)) return;
		editorEl.focus();
		const p = document.createElement('p');
		const img = document.createElement('img');
		img.className = 'rbe-img';
		img.src = url;
		img.alt = alt;
		img.contentEditable = 'false';
		p.appendChild(img);

		const nextP = document.createElement('p');
		nextP.innerHTML = '<br>';

		const sel = window.getSelection();
		if (sel && sel.rangeCount > 0 && editorEl.contains(sel.anchorNode)) {
			const node = sel.anchorNode!;
			const topBlock =
				node.nodeType === Node.ELEMENT_NODE
					? (node as HTMLElement).closest('p, div, h1, h2, h3, blockquote, ul, ol')
					: node.parentElement?.closest('p, div, h1, h2, h3, blockquote, ul, ol');
			if (topBlock && topBlock.parentElement === editorEl) {
				topBlock.after(p, nextP);
			} else {
				editorEl.append(p, nextP);
			}
		} else {
			editorEl.append(p, nextP);
		}

		const caret = document.createRange();
		caret.setStart(nextP, 0);
		caret.collapse(true);
		sel?.removeAllRanges();
		sel?.addRange(caret);
		syncMarkdownFromDom();
	}

	export function focus() {
		editorEl?.focus();
	}

	// Sync external value changes (e.g. opening an existing post to edit)
	$effect(() => {
		const nextVal = value;
		if (!editorEl || internalSync) return;
		const currentMd = serializeBlocks(editorEl);
		if (nextVal !== currentMd) {
			editorEl.innerHTML = markdownToEditorHtml(nextVal);
			isEmpty = nextVal.trim().length === 0;
			void hydrateMissingEmojisInDom();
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
			editorEl.innerHTML = markdownToEditorHtml(value);
			isEmpty = value.trim().length === 0;
			void hydrateMissingEmojisInDom();
		}
		return () => {
			window.removeEventListener('urtk-recent-emojis-changed', onRecents);
			window.removeEventListener('storage', onStorage);
		};
	});
</script>

<div class="rbe-shell" class:is-drag={dragOver}>
	<div class="rbe-bar">
		<div class="rbe-tools">
			<button type="button" class="rbe-btn" onmousedown={(e) => e.preventDefault()} onclick={() => execFormat('bold')} title="Bold (⌘B)" aria-label="Bold">
				<strong>B</strong>
			</button>
			<button type="button" class="rbe-btn" onmousedown={(e) => e.preventDefault()} onclick={() => execFormat('italic')} title="Italic (⌘I)" aria-label="Italic">
				<em>I</em>
			</button>
			<button type="button" class="rbe-btn" onmousedown={(e) => e.preventDefault()} onclick={() => execFormat('underline')} title="Underline (⌘U)" aria-label="Underline">
				<u>U</u>
			</button>
			<button type="button" class="rbe-btn" onmousedown={(e) => e.preventDefault()} onclick={() => execFormat('strikeThrough')} title="Strikethrough (⌘⇧X)" aria-label="Strikethrough">
				<s>S</s>
			</button>
			<button type="button" class="rbe-btn" onmousedown={(e) => e.preventDefault()} onclick={toggleInlineCode} title="Toggle inline code (⌘E)" aria-label="Inline code">
				<span class="mono">{'<>'}</span>
			</button>
			<button type="button" class="rbe-btn" onmousedown={(e) => e.preventDefault()} onclick={toggleCodeBlock} title="Code block (``` or ⌘⇧C)" aria-label="Code block">
				<svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="3" y="4" width="18" height="16" rx="2"/><path d="m10 9-3 3 3 3"/><path d="m14 9 3 3-3 3"/></svg>
			</button>
			<span class="rbe-div" aria-hidden="true"></span>
			<button type="button" class="rbe-btn" onmousedown={(e) => e.preventDefault()} onclick={() => execFormat('insertUnorderedList')} title="Bullet list (⌘⇧8)" aria-label="Bullet list">
				<svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><line x1="8" y1="6" x2="21" y2="6"/><line x1="8" y1="12" x2="21" y2="12"/><line x1="8" y1="18" x2="21" y2="18"/><line x1="3" y1="6" x2="3.01" y2="6"/><line x1="3" y1="12" x2="3.01" y2="12"/><line x1="3" y1="18" x2="3.01" y2="18"/></svg>
			</button>
			<button type="button" class="rbe-btn" onmousedown={(e) => e.preventDefault()} onclick={() => execFormat('blockquote')} title="Quote (⌘⇧9)" aria-label="Quote">
				<svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M3 21c3 0 7-1 7-8V5c0-1.25-.756-2.017-2-2H4c-1.25 0-2 .75-2 1.972V11c0 1.25.75 2 2 2 1 0 1 0 1 1v1c0 1-1 2-2 2s-1 .008-1 1.031V20c0 1 0 1 1 1z"/><path d="M15 21c3 0 7-1 7-8V5c0-1.25-.757-2.017-2-2h-4c-1.25 0-2 .75-2 1.972V11c0 1.25.75 2 2 2h.75c0 2.25.25 4-2.75 4v3c0 1 0 1 1 1z"/></svg>
			</button>
			{#if emojisEnabled}
				<button type="button" class="rbe-btn" onmousedown={(e) => e.preventDefault()} onclick={triggerEmoji} title="Insert custom emoji (:)" aria-label="Insert custom emoji">
					:
				</button>
			{/if}
		</div>

		{#if onRequestImagePick}
			<button
				type="button"
				class="rbe-upload"
				onclick={onRequestImagePick}
				disabled={uploadingImage}
				title={uploadsConfigured ? 'Upload image (or paste / drop)' : 'Host image uploads not configured'}
			>
				<svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect width="18" height="18" x="3" y="3" rx="2" ry="2"/><circle cx="9" cy="9" r="2"/><path d="m21 15-3.086-3.086a2 2 0 0 0-2.828 0L6 21"/></svg>
				{uploadingImage ? 'Uploading…' : 'Image'}
			</button>
		{/if}
	</div>

	<div class="rbe-surface-wrap">
		{#if isEmpty}
			<span class="rbe-placeholder" aria-hidden="true">{placeholder}</span>
		{/if}
		<div
			bind:this={editorEl}
			class="rbe-editor md-prose"
			contenteditable="true"
			role="textbox"
			tabindex="0"
			aria-multiline="true"
			aria-label="Bulletin message"
			oninput={handleInput}
			onkeydown={handleKeydown}
			onclick={() => evaluateEmojiTrigger()}
			onpaste={handlePaste}
			onblur={() => setTimeout(closeFlyout, 120)}
			ondragover={(e) => {
				if (e.dataTransfer?.types?.includes('Files')) {
					e.preventDefault();
					dragOver = true;
				}
			}}
			ondragleave={() => (dragOver = false)}
			ondrop={handleDrop}
		></div>
	</div>
</div>

{#if emojisEnabled && flyoutOpen}
	<div
		use:portalToBody
		class="ea-flyout"
		role="listbox"
		tabindex="-1"
		aria-label="Custom emoji suggestions"
		style="top: {flyoutTop}px; left: {flyoutLeft}px;"
	>
		<div class="ea-head">
			<span>
				{#if flyoutQuery}
					Emoji matching <strong>:{flyoutQuery}</strong>
				{:else if recentEmojis.length > 0}
					Recently used
				{:else}
					Custom emojis
				{/if}
			</span>
			<span class="ea-count">{flyoutLoading ? '…' : flyoutItems.length}</span>
		</div>
		{#if flyoutItems.length === 0}
			<div class="ea-empty">
				{#if flyoutLoading}
					Searching…
				{:else if !flyoutQuery}
					Type a name after <code>:</code> to search
				{:else}
					No emojis match “{flyoutQuery}”
				{/if}
			</div>
		{:else}
			<div class="ea-list" bind:this={listEl}>
				{#each flyoutItems as item, i (item.name)}
					<button
						type="button"
						role="option"
						aria-selected={i === flyoutIndex}
						data-active={i === flyoutIndex ? 'true' : undefined}
						class="ea-item"
						class:is-active={i === flyoutIndex}
						onmouseenter={() => (flyoutIndex = i)}
						onmousedown={(e) => {
							e.preventDefault();
							insertEmojiItem(item);
						}}
					>
						<img class="ea-img" src={item.imageUrl} alt=":{item.name}:" width="20" height="20" loading="eager" decoding="async" />
						<span class="ea-name">:{item.name}:</span>
						{#if item.aliasOf}
							<span class="ea-alias">→ {item.aliasOf}</span>
						{/if}
					</button>
				{/each}
			</div>
		{/if}
		<div class="ea-foot">
			<span><kbd>↑↓</kbd> navigate</span>
			<span><kbd>↵</kbd> insert</span>
			<span><kbd>esc</kbd> dismiss</span>
		</div>
	</div>
{/if}

<style>
	.rbe-shell {
		border: 1px solid var(--color-border-strong);
		border-radius: 11px;
		background: var(--color-surface);
		overflow: hidden;
	}
	.rbe-shell:focus-within {
		border-color: var(--color-fg-muted);
	}
	.rbe-shell.is-drag {
		border-color: var(--color-fg);
		box-shadow: 0 0 0 2px color-mix(in srgb, var(--color-fg) 18%, transparent);
	}
	.rbe-bar {
		display: flex;
		align-items: center;
		justify-content: space-between;
		gap: 8px;
		padding: 6px 8px;
		background: var(--color-tray);
		border-bottom: 1px solid var(--color-border);
	}
	.rbe-tools {
		display: inline-flex;
		align-items: center;
		gap: 2px;
	}
	.rbe-div {
		width: 1px;
		height: 14px;
		background: var(--color-border-strong);
		margin: 0 4px;
	}
	.rbe-btn {
		min-width: 26px;
		height: 26px;
		padding: 0 6px;
		border-radius: 6px;
		border: 1px solid transparent;
		background: transparent;
		color: var(--color-fg-muted);
		font-family: var(--font-sans);
		font-size: 12px;
		display: inline-grid;
		place-items: center;
		cursor: pointer;
	}
	.rbe-btn:hover {
		background: var(--color-surface);
		border-color: var(--color-border);
		color: var(--color-fg);
	}
	.rbe-btn .mono {
		font-family: var(--font-mono);
		font-size: 11px;
	}
	.rbe-upload {
		display: inline-flex;
		align-items: center;
		gap: 5px;
		height: 26px;
		padding: 0 9px;
		border-radius: 7px;
		border: 1px solid var(--color-border-strong);
		background: var(--color-surface);
		color: var(--color-fg);
		font-family: var(--font-sans);
		font-size: 11.5px;
		font-weight: 500;
		cursor: pointer;
	}
	.rbe-upload:hover:not(:disabled) {
		background: var(--color-surface-2);
	}
	.rbe-upload:disabled {
		opacity: 0.6;
		cursor: not-allowed;
	}

	.rbe-surface-wrap {
		position: relative;
		background: var(--color-surface);
	}
	.rbe-placeholder {
		position: absolute;
		top: 13px;
		left: 14px;
		right: 14px;
		font-size: 13.5px;
		color: var(--color-fg-faint);
		pointer-events: none;
		user-select: none;
	}
	.rbe-editor {
		min-height: 210px;
		max-height: 440px;
		overflow-y: auto;
		padding: 13px 14px;
		outline: none;
		font-size: 13.5px;
		line-height: 1.6;
		color: var(--color-fg);
	}
	.rbe-editor :global(p) {
		margin: 0 0 0.55em;
	}
	.rbe-editor :global(p:last-child) {
		margin-bottom: 0;
	}
	.rbe-editor :global(h1),
	.rbe-editor :global(h2),
	.rbe-editor :global(h3) {
		margin: 0.6em 0 0.3em;
		padding: 0;
		border: none;
		font-family: var(--font-display);
		color: var(--color-fg);
	}
	.rbe-editor :global(h1) { font-size: 1.35em; }
	.rbe-editor :global(h2) { font-size: 1.18em; }
	.rbe-editor :global(h3) { font-size: 1.05em; }
	.rbe-editor :global(pre) {
		position: relative;
		margin: 0.55em 0;
		padding: 11px 13px;
		border-radius: 9px;
		background: var(--color-code-bg, var(--color-tray));
		border: 1px solid var(--color-border-strong);
		font-family: var(--font-mono);
		font-size: 12.5px;
		line-height: 1.55;
		white-space: pre-wrap;
		overflow-x: auto;
	}
	.rbe-editor :global(pre[data-lang]::before) {
		content: attr(data-lang);
		position: absolute;
		top: 6px;
		right: 9px;
		font-family: var(--font-mono);
		font-size: 10px;
		color: var(--color-fg-faint);
		pointer-events: none;
		user-select: none;
	}
	.rbe-editor :global(pre code) {
		background: transparent;
		border: none;
		padding: 0;
		font-family: inherit;
		font-size: inherit;
		color: var(--color-fg);
	}
	.rbe-editor :global(img.md-emoji) {
		display: inline-block;
		vertical-align: -0.22em;
		width: 1.2em;
		height: 1.2em;
		margin: 0 1px;
		user-select: all;
	}
	.rbe-editor :global(img.rbe-img) {
		display: block;
		max-width: 100%;
		max-height: 280px;
		border-radius: 9px;
		border: 1px solid var(--color-border);
		margin: 6px 0;
	}

	.ea-flyout {
		position: fixed;
		z-index: 160;
		width: 272px;
		max-width: calc(100vw - 24px);
		background: var(--color-surface);
		border: 1px solid var(--color-border-strong);
		border-radius: 12px;
		box-shadow: 0 16px 40px rgba(0, 0, 0, 0.16), 0 2px 6px rgba(0, 0, 0, 0.06);
		overflow: hidden;
		display: flex;
		flex-direction: column;
	}
	:global([data-theme='dark']) .ea-flyout {
		box-shadow: 0 18px 46px rgba(0, 0, 0, 0.55), 0 2px 8px rgba(0, 0, 0, 0.35);
	}
	.ea-head {
		display: flex;
		align-items: center;
		justify-content: space-between;
		gap: 8px;
		padding: 7px 11px;
		font-size: 11px;
		font-weight: 500;
		color: var(--color-fg-muted);
		background: var(--color-tray);
		border-bottom: 1px solid var(--color-border);
	}
	.ea-head strong {
		color: var(--color-fg);
		font-weight: 600;
	}
	.ea-count {
		font-family: var(--font-mono);
		font-size: 10.5px;
		color: var(--color-fg-faint);
	}
	.ea-empty {
		padding: 14px 12px;
		font-size: 12px;
		color: var(--color-fg-muted);
		text-align: center;
	}
	.ea-empty code {
		font-family: var(--font-mono);
		font-size: 11px;
		padding: 1px 4px;
		border-radius: 4px;
		background: var(--color-tray);
		border: 1px solid var(--color-border);
	}
	.ea-list {
		max-height: 192px;
		overflow-y: auto;
		padding: 4px;
		display: flex;
		flex-direction: column;
		gap: 1px;
	}
	.ea-item {
		display: flex;
		align-items: center;
		gap: 9px;
		width: 100%;
		padding: 6px 8px;
		border: none;
		border-radius: 8px;
		background: transparent;
		color: var(--color-fg);
		font-family: var(--font-mono);
		font-size: 12px;
		text-align: left;
		cursor: pointer;
	}
	.ea-item:hover,
	.ea-item.is-active {
		background: var(--color-surface-2);
	}
	.ea-img {
		width: 20px;
		height: 20px;
		object-fit: contain;
		flex-shrink: 0;
		border-radius: 4px;
	}
	.ea-name {
		overflow: hidden;
		text-overflow: ellipsis;
		white-space: nowrap;
	}
	.ea-alias {
		margin-left: auto;
		font-size: 10px;
		color: var(--color-fg-faint);
		flex-shrink: 0;
	}
	.ea-foot {
		display: flex;
		align-items: center;
		gap: 10px;
		padding: 5px 10px;
		font-size: 10.5px;
		color: var(--color-fg-faint);
		background: var(--color-tray);
		border-top: 1px solid var(--color-border);
	}
	.ea-foot kbd {
		font-family: var(--font-mono);
		font-size: 10px;
		padding: 1px 4px;
		border-radius: 4px;
		background: var(--color-surface);
		border: 1px solid var(--color-border-strong);
		color: var(--color-fg-muted);
	}
</style>
