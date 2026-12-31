import DOMPurify from 'dompurify';
import katex from 'katex';
import { Marked, Renderer, type RendererObject, type Tokens } from 'marked';
import {
	ensureHighlightLang,
	getCodeLangLogoSvg,
	highlightCodeVsCode,
	isHighlightLangLoaded
} from './codeHighlight.js';
import {
	escapeHtml,
	injectSlackEmojis,
	isBoundaryWordOrSlash,
	isEmojiNameChar,
	isSafeUrl,
	renderInlineEmojis
} from './emojiRender.js';

export { renderInlineEmojis };

export interface RenderMarkdownOptions {
	emojis?: Readonly<Record<string, string>>;
	allowHtml?: boolean;
	breaks?: boolean;
}

interface MathSegment {
	tex: string;
	displayMode: boolean;
}

interface ScanResult {
	protectedSource: string;
	math: MathSegment[];
	emojiNames: string[];
	codeLangs: string[];
}

interface RenderContext {
	emojis: Readonly<Record<string, string>>;
	allowHtml: boolean;
	codeBlocks: string[];
}

const MAX_RENDER_CACHE = 160;
const MAX_MATH_CACHE = 256;
const MAX_SCAN_CACHE = 64;
const KATEX_MAX_SIZE_EM = 10;
const KATEX_MAX_EXPAND = 1000;

const renderCache = new Map<string, string>();
const mathCache = new Map<string, string>();
const scanCache = new Map<string, ScanResult>();

const SENTINEL_START = '\uE000M';
const CODE_SENTINEL_START = '\uE000C';
const SENTINEL_END = '\uE001';

let activeCtx: RenderContext = { emojis: {}, allowHtml: false, codeBlocks: [] };

function setBoundedCache<V>(cache: Map<string, V>, key: string, value: V, max: number) {
	if (cache.has(key)) cache.delete(key);
	cache.set(key, value);
	if (cache.size > max) {
		const oldest = cache.keys().next().value;
		if (oldest !== undefined) cache.delete(oldest);
	}
}

function canSanitizeHtml(): boolean {
	return typeof window !== 'undefined' && DOMPurify.isSupported;
}

function sanitizeMarkdownHtml(html: string): string {
	if (canSanitizeHtml()) {
		return DOMPurify.sanitize(html, {
			USE_PROFILES: { html: true },
			SANITIZE_NAMED_PROPS: true,
			FORBID_TAGS: [
				'style',
				'iframe',
				'object',
				'embed',
				'script',
				'form',
				'button',
				'base',
				'meta',
				'link',
				'svg',
				'animate',
				'math',
				'template'
			]
		});
	}
	return html;
}

function clampEmValue(_whole: string, prefix: string, numStr: string): string {
	const n = Number.parseFloat(numStr);
	if (!Number.isFinite(n)) return `${prefix}0em`;
	if (n > KATEX_MAX_SIZE_EM) return `${prefix}${KATEX_MAX_SIZE_EM}em`;
	if (n < -KATEX_MAX_SIZE_EM) return `${prefix}-${KATEX_MAX_SIZE_EM}em`;
	return `${prefix}${numStr}em`;
}

function clampKatexSizes(katexHtml: string): string {
	const clampInFragment = (frag: string) =>
		frag.replace(/(["':\s(])(-?\d+(?:\.\d+)?)em\b/g, clampEmValue);
	const annStart = katexHtml.indexOf('<annotation');
	const annEnd = annStart === -1 ? -1 : katexHtml.indexOf('</annotation>', annStart);
	if (annStart === -1 || annEnd === -1) return clampInFragment(katexHtml);
	const splitEnd = annEnd + '</annotation>'.length;
	return (
		clampInFragment(katexHtml.slice(0, annStart)) +
		katexHtml.slice(annStart, splitEnd) +
		clampInFragment(katexHtml.slice(splitEnd))
	);
}

function renderKatexCached(tex: string, displayMode: boolean): string {
	const key = `${displayMode ? 'D' : 'I'}:${tex}`;
	const hit = mathCache.get(key);
	if (hit !== undefined) return hit;

	let rendered: string;
	try {
		const html = clampKatexSizes(
			katex.renderToString(tex, {
				displayMode,
				throwOnError: false,
				strict: 'ignore',
				output: 'htmlAndMathml',
				maxSize: KATEX_MAX_SIZE_EM,
				maxExpand: KATEX_MAX_EXPAND,
				trust: false
			})
		);
		rendered = displayMode
			? `<div class="md-math-display">${html}</div>`
			: `<span class="md-math-inline">${html}</span>`;
	} catch {
		rendered = escapeHtml(displayMode ? `$$${tex}$$` : `$${tex}$`);
	}

	setBoundedCache(mathCache, key, rendered, MAX_MATH_CACHE);
	return rendered;
}

const COPY_SVG =
	'<svg class="md-code-ico" width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="9" y="9" width="13" height="13" rx="2"/><path d="M5 15H4a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h9a2 2 0 0 1 2 2v1"/></svg>';

const rendererOverrides: RendererObject = {
	code({ text, lang }: Tokens.Code): string {
		const clean = text.replace(/\n$/, '');
		const displayLang = (lang || '').trim().split(/\s+/)[0] || 'text';
		const { html } = highlightCodeVsCode(clean, displayLang);
		const safeLang = escapeHtml(displayLang);
		const logoSvg = getCodeLangLogoSvg(displayLang);
		const card =
			`<div class="md-code" data-lang="${safeLang}">` +
			html +
			`<div class="md-code-foot">` +
			`<span class="md-code-lang">${logoSvg}<span>${safeLang}</span></span>` +
			`<button type="button" class="md-code-copy" title="Copy code" aria-label="Copy ${safeLang} code">` +
			COPY_SVG +
			`</button>` +
			`</div>` +
			`</div>\n`;
		const id = activeCtx.codeBlocks.length;
		activeCtx.codeBlocks.push(card);
		return `${CODE_SENTINEL_START}${id}${SENTINEL_END}\n`;
	},

	html({ text }: Tokens.HTML | Tokens.Tag): string {
		// Allow bare inline <u> / </u> tags (no attributes) so underlined text renders safely.
		const trimmed = text.trim();
		if (trimmed === '<u>' || trimmed === '</u>' || trimmed === '<U>' || trimmed === '</U>') {
			return trimmed.toLowerCase();
		}
		// On SSR (no DOMPurify), always escape raw HTML so server output never leaks
		// unsanitized markup or double-escapes markdown-generated tags.
		return activeCtx.allowHtml && canSanitizeHtml() ? text : escapeHtml(text);
	},

	link(token: Tokens.Link): string | false {
		if (!isSafeUrl(token.href)) {
			return this.parser.parseInline(token.tokens);
		}
		return false;
	},

	image(token: Tokens.Image): string | false {
		if (!isSafeUrl(token.href)) {
			return escapeHtml(token.text || '');
		}
		return false;
	},

	text(token: Tokens.Text | Tokens.Escape): string {
		if ('tokens' in token && token.tokens) {
			return this.parser.parseInline(token.tokens);
		}
		const base = Renderer.prototype.text.call(this, token);
		return injectSlackEmojis(base, activeCtx.emojis);
	}
};

const sharedMarked = new Marked({ gfm: true, breaks: false, renderer: rendererOverrides });
const sharedMarkedBreaks = new Marked({ gfm: true, breaks: true, renderer: rendererOverrides });

function countRun(str: string, idx: number, ch: string): number {
	let n = 0;
	while (idx + n < str.length && str[idx + n] === ch) n++;
	return n;
}

function scanEmojisFromPlainSlice(slice: string, target: Set<string>): void {
	let idx = slice.indexOf(':');
	const len = slice.length;
	while (idx !== -1 && idx < len - 2) {
		const prevCh = idx > 0 ? slice[idx - 1] : undefined;
		if (isBoundaryWordOrSlash(prevCh)) {
			idx = slice.indexOf(':', idx + 1);
			continue;
		}
		let end = idx + 1;
		while (end < len && end - idx - 1 <= 64 && isEmojiNameChar(slice.charCodeAt(end))) {
			end++;
		}
		if (
			end > idx + 1 &&
			end < len &&
			slice[end] === ':' &&
			!isBoundaryWordOrSlash(slice[end + 1])
		) {
			target.add(slice.slice(idx + 1, end).toLowerCase());
			idx = slice.indexOf(':', end + 1);
			continue;
		}
		idx = slice.indexOf(':', idx + 1);
	}
}

function scanAndProtectMath(
	source: string,
	extractEmojiInto?: Set<string>,
	extractLangsInto?: Set<string>
): { protectedSource: string; math: MathSegment[] } {
	const math: MathSegment[] = [];
	const parts: string[] = [];
	const len = source.length;
	let i = 0;
	let chunkStart = 0;

	const pushMath = (replaceFrom: number, replaceTo: number, tex: string, displayMode: boolean) => {
		if (replaceFrom > chunkStart) {
			const rawSlice = source.slice(chunkStart, replaceFrom);
			if (extractEmojiInto) scanEmojisFromPlainSlice(rawSlice, extractEmojiInto);
			parts.push(rawSlice);
		}
		const id = math.length;
		math.push({ tex: tex.trim(), displayMode });
		parts.push(`${SENTINEL_START}${id}${SENTINEL_END}`);
		chunkStart = replaceTo;
		i = replaceTo;
	};

	while (i < len) {
		const ch = source[i];
		const atLineStart = i === 0 || source[i - 1] === '\n';

		if (atLineStart) {
			let lead = i;
			while (lead < len && lead - i < 3 && source[lead] === ' ') lead++;
			const fenceChar = source[lead];
			if (fenceChar === '`' || fenceChar === '~') {
				const fenceLen = countRun(source, lead, fenceChar);
				if (fenceLen >= 3) {
					const infoEnd = source.indexOf('\n', lead + fenceLen);
					const info = (
						infoEnd === -1 ? source.slice(lead + fenceLen) : source.slice(lead + fenceLen, infoEnd)
					)
						.trim()
						.toLowerCase();

					let searchPos = infoEnd === -1 ? len : infoEnd + 1;
					let closeLineStart = -1;
					let closeEnd = len;

					while (searchPos < len) {
						let cl = searchPos;
						while (cl < len && cl - searchPos < 3 && source[cl] === ' ') cl++;
						if (countRun(source, cl, fenceChar) >= fenceLen) {
							let tail = cl + countRun(source, cl, fenceChar);
							while (tail < len && (source[tail] === ' ' || source[tail] === '\t')) tail++;
							if (tail === len || source[tail] === '\n' || source[tail] === '\r') {
								closeLineStart = searchPos;
								closeEnd =
									tail < len && source[tail] === '\r' && source[tail + 1] === '\n'
										? tail + 2
										: tail < len && source[tail] === '\n'
											? tail + 1
											: tail;
								break;
							}
						}
						const nextNl = source.indexOf('\n', searchPos);
						if (nextNl === -1) break;
						searchPos = nextNl + 1;
					}

					const isMathFence = info === 'math' || info === 'latex' || info === 'katex';
					if (isMathFence && infoEnd !== -1 && closeLineStart !== -1) {
						pushMath(i, closeEnd, source.slice(infoEnd + 1, closeLineStart), true);
						continue;
					}

					if (extractLangsInto && info) {
						const langToken = info.split(/\s+/)[0];
						if (langToken) extractLangsInto.add(langToken);
					}

					const targetEnd = closeLineStart === -1 ? len : closeEnd;
					if (extractEmojiInto && i > chunkStart) {
						scanEmojisFromPlainSlice(source.slice(chunkStart, i), extractEmojiInto);
					}
					parts.push(source.slice(chunkStart, targetEnd));
					chunkStart = targetEnd;
					i = targetEnd;
					continue;
				}
			}
		}

		if (ch === '`') {
			const ticks = countRun(source, i, '`');
			let j = i + ticks;
			let foundClose = -1;
			while (j < len) {
				if (source[j] === '`') {
					const run = countRun(source, j, '`');
					if (run === ticks) {
						foundClose = j + run;
						break;
					}
					j += run;
				} else {
					j++;
				}
			}
			if (foundClose !== -1) {
				if (extractEmojiInto && i > chunkStart) {
					scanEmojisFromPlainSlice(source.slice(chunkStart, i), extractEmojiInto);
				}
				parts.push(source.slice(chunkStart, foundClose));
				chunkStart = foundClose;
				i = foundClose;
				continue;
			}
			i += ticks;
			continue;
		}

		if (ch === '\\' && i + 1 < len) {
			const next = source[i + 1];
			if (next === '[' || next === '(') {
				const closeSeq = next === '[' ? '\\]' : '\\)';
				const closeIdx = source.indexOf(closeSeq, i + 2);
				if (closeIdx !== -1) {
					const body = source.slice(i + 2, closeIdx);
					if (next === '[' || !body.includes('\n')) {
						pushMath(i, closeIdx + 2, body, next === '[');
						continue;
					}
				}
			} else if (next === ':' && extractEmojiInto) {
				if (i > chunkStart) {
					scanEmojisFromPlainSlice(source.slice(chunkStart, i), extractEmojiInto);
				}
				parts.push(source.slice(chunkStart, i + 2));
				chunkStart = i + 2;
				i += 2;
				continue;
			}
			i += 2;
			continue;
		}

		if (ch === '$') {
			const dollars = countRun(source, i, '$');
			if (dollars === 2) {
				let j = i + 2;
				while (j < len) {
					if (source[j] === '\\') {
						j += 2;
						continue;
					}
					if (source[j] === '$' && source[j + 1] === '$') {
						const body = source.slice(i + 2, j);
						if (body.trim().length > 0) {
							pushMath(i, j + 2, body, true);
							break;
						}
					}
					j++;
				}
				if (chunkStart === i || i < chunkStart) continue;
				i += 2;
				continue;
			}

			if (dollars === 1) {
				const afterOpen = source[i + 1];
				if (afterOpen && afterOpen !== ' ' && afterOpen !== '\t' && afterOpen !== '\n') {
					let j = i + 1;
					let matchedClose = -1;
					while (j < len) {
						const c = source[j];
						if (c === '\n') break;
						if (c === '\\') {
							j += 2;
							continue;
						}
						if (c === '$') {
							const beforeClose = source[j - 1];
							const afterClose = source[j + 1];
							const validClose =
								beforeClose !== ' ' &&
								beforeClose !== '\t' &&
								(!afterClose || afterClose.charCodeAt(0) < 48 || afterClose.charCodeAt(0) > 57);
							if (validClose) matchedClose = j;
							break;
						}
						j++;
					}
					if (matchedClose !== -1) {
						pushMath(i, matchedClose + 1, source.slice(i + 1, matchedClose), false);
						continue;
					}
				}
			}
			i += dollars;
			continue;
		}

		i++;
	}

	if (chunkStart < len) {
		const tail = source.slice(chunkStart);
		if (extractEmojiInto) scanEmojisFromPlainSlice(tail, extractEmojiInto);
		parts.push(tail);
	}

	return {
		protectedSource: math.length === 0 ? source : parts.join(''),
		math
	};
}

function getScan(source: string): ScanResult {
	const cached = scanCache.get(source);
	if (cached) return cached;

	const emojiSet = source.includes(':') ? new Set<string>() : undefined;
	const langSet = source.includes('```') || source.includes('~~~') ? new Set<string>() : undefined;
	const { protectedSource, math } = scanAndProtectMath(source, emojiSet, langSet);

	const result: ScanResult = {
		protectedSource,
		math,
		emojiNames: emojiSet ? Array.from(emojiSet) : [],
		codeLangs: langSet ? Array.from(langSet) : []
	};
	setBoundedCache(scanCache, source, result, MAX_SCAN_CACHE);
	return result;
}

export async function ensureMarkdownCodeLangs(source: string): Promise<boolean> {
	if (!source || (!source.includes('```') && !source.includes('~~~'))) return false;
	const { codeLangs } = getScan(source);
	if (codeLangs.length === 0) return false;
	const unloaded = codeLangs.filter((lang) => !isHighlightLangLoaded(lang));
	if (unloaded.length === 0) return false;
	const results = await Promise.all(unloaded.map((lang) => ensureHighlightLang(lang)));
	if (results.some(Boolean)) {
		renderCache.clear();
		return true;
	}
	return false;
}

export function extractSlackEmojiNames(source: string): string[] {
	if (!source || !source.includes(':')) return [];
	return getScan(source).emojiNames;
}

export function renderMarkdown(source: string, opts: RenderMarkdownOptions = {}): string {
	if (!source) return '';
	// Strip literal sentinel codepoints before substitution to prevent expansion DoS.
	const cleanSource = source.replace(/[\uE000\uE001]/g, '');
	const emojis = opts.emojis ?? {};
	const allowHtml = Boolean(opts.allowHtml);
	const breaks = Boolean(opts.breaks);

	const scan = getScan(cleanSource);
	const usedNames = scan.emojiNames;
	const emojiSig =
		usedNames.length === 0
			? ''
			: usedNames.map((n) => `${n}=${Object.hasOwn(emojis, n) ? (emojis[n] ?? '') : ''}`).join('&');
	const cacheKey = `${allowHtml ? 1 : 0}:${breaks ? 1 : 0}:${emojiSig}\0${cleanSource}`;

	const cached = renderCache.get(cacheKey);
	if (cached !== undefined) return cached;

	const { protectedSource, math } = scan;
	const prevCtx = activeCtx;
	const codeBlocks: string[] = [];
	activeCtx = { emojis, allowHtml, codeBlocks };

	let html: string;
	try {
		const parser = breaks ? sharedMarkedBreaks : sharedMarked;
		html = parser.parse(protectedSource, { async: false });
	} finally {
		activeCtx = prevCtx;
	}

	html = sanitizeMarkdownHtml(html);

	if (codeBlocks.length > 0) {
		html = html.replace(/\uE000C(\d+)\uE001/g, (_whole, idxStr: string) => {
			return codeBlocks[Number(idxStr)] ?? '';
		});
	}

	if (math.length > 0) {
		html = html.replace(/<p>\s*\uE000M(\d+)\uE001\s*<\/p>/g, (whole, idxStr: string) => {
			const seg = math[Number(idxStr)];
			if (!seg) return whole;
			return seg.displayMode
				? renderKatexCached(seg.tex, true)
				: `<p>${renderKatexCached(seg.tex, false)}</p>`;
		});
		html = html.replace(/\uE000M(\d+)\uE001/g, (_whole, idxStr: string) => {
			const seg = math[Number(idxStr)];
			return seg ? renderKatexCached(seg.tex, seg.displayMode) : '';
		});
	}

	setBoundedCache(renderCache, cacheKey, html, MAX_RENDER_CACHE);
	return html;
}
