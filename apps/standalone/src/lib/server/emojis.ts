import { isMockDevMode } from './auth';

export interface EmojiSearchItem {
	name: string;
	imageUrl: string;
	aliasOf?: string | null;
}

export interface EmojiCatalogResponse {
	enabled: boolean;
	emojis: Record<string, string>;
	items?: EmojiSearchItem[];
	ready?: boolean;
	source: 'remote' | 'mock' | 'disabled';
}

const CACHE_TTL_MS = 5 * 60_000;
const SEARCH_CACHE_TTL_MS = 2 * 60_000;
const MAX_EMOJIS = 5_000;
const FETCH_TIMEOUT_MS = 4_500;
const VALID_NAME_RE = /^[a-z0-9_+-]{1,64}$/;

let cachedUrl: string | null = null;
let cachedAt = 0;
let cachedMap: Record<string, string> = {};
const nameCache = new Map<string, { url: string | null; at: number }>();
const searchCache = new Map<string, { items: EmojiSearchItem[]; at: number }>();

function buildMockGlyphSvg(name: string): string | null {
	const glyphs: Record<string, string> = {
		shipit: '🚀',
		rocket: '🚀',
		sparkles: '✨',
		yay: '🎉',
		tada: '🎉',
		eyes: '👀',
		check: '✅',
		warning: '⚠️',
		wrench: '🔧',
		cpu: '🧠',
		pcb: '🟩',
		fire: '🔥',
		heart: '❤️',
		pin: '📌',
		memo: '📝',
		thumbsup: '👍',
		wave: '👋',
		bulb: '💡'
	};
	const glyph = glyphs[name];
	if (!glyph) return null;
	return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24"><text x="12" y="18.5" text-anchor="middle" font-size="18">${glyph}</text></svg>`;
}

export function getMockEmojiGlyphSvg(name: string): string | null {
	if (!isMockDevMode()) return null;
	return buildMockGlyphSvg(name.trim().toLowerCase());
}

function buildMockEmojiCatalog(): Record<string, string> {
	const names = [
		'shipit',
		'rocket',
		'sparkles',
		'yay',
		'tada',
		'eyes',
		'check',
		'warning',
		'wrench',
		'cpu',
		'pcb',
		'fire',
		'heart',
		'pin',
		'memo',
		'thumbsup',
		'wave',
		'bulb'
	];
	const out: Record<string, string> = {};
	for (const name of names) {
		out[name] = `/api/emojis?glyph=${encodeURIComponent(name)}`;
	}
	return out;
}

function getConfiguredEmojiApiUrl(): string | null {
	const raw = (process.env.URTK_EMOJIS_API_URL || '').trim();
	if (!raw) return null;
	try {
		const u = new URL(raw);
		if (u.protocol === 'https:') return u.toString();
		// Allow plain HTTP only for local/LAN/loopback development
		if (u.protocol === 'http:') {
			const h = u.hostname;
			const isPrivate =
				h === 'localhost' ||
				h === '127.0.0.1' ||
				h.startsWith('10.') ||
				h.startsWith('192.168.') ||
				/^172\.(1[6-9]|2\d|3[0-1])\./.test(h);
			if (isPrivate) return u.toString();
		}
		return null;
	} catch {
		return null;
	}
}

function isSafeEmojiImageUrl(raw: string): boolean {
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

function normalizeEmojiMapPayload(payload: unknown): {
	emojis: Record<string, string>;
	ready: boolean;
} {
	if (!payload || typeof payload !== 'object' || Array.isArray(payload)) {
		return { emojis: {}, ready: true };
	}
	const obj = payload as Record<string, unknown>;
	const ready = typeof obj.ready === 'boolean' ? obj.ready : true;

	const rawMap =
		obj.emojis && typeof obj.emojis === 'object' && !Array.isArray(obj.emojis)
			? (obj.emojis as Record<string, unknown>)
			: obj.emoji && typeof obj.emoji === 'object' && !Array.isArray(obj.emoji)
				? (obj.emoji as Record<string, unknown>)
				: obj;

	const resolved: Record<string, string> = {};
	const aliases: Array<[string, string]> = [];

	for (const [k, v] of Object.entries(rawMap)) {
		if (typeof v !== 'string') continue;
		const name = k.trim().toLowerCase().replace(/^:+|:+$/g, '');
		if (!VALID_NAME_RE.test(name)) continue;
		const val = v.trim();
		if (val.startsWith('alias:')) {
			aliases.push([name, val.slice(6).trim().toLowerCase()]);
			continue;
		}
		if (isSafeEmojiImageUrl(val)) {
			resolved[name] = val;
			if (Object.keys(resolved).length >= MAX_EMOJIS) break;
		}
	}

	for (const [aliasName, targetName] of aliases) {
		if (Object.keys(resolved).length >= MAX_EMOJIS) break;
		if (!resolved[aliasName] && resolved[targetName]) {
			resolved[aliasName] = resolved[targetName];
		}
	}

	return { emojis: resolved, ready };
}

function normalizeSearchItems(payload: unknown, limit: number): EmojiSearchItem[] {
	if (!payload || typeof payload !== 'object' || Array.isArray(payload)) return [];
	const obj = payload as Record<string, unknown>;

	if (Array.isArray(obj.items)) {
		const out: EmojiSearchItem[] = [];
		for (const raw of obj.items) {
			if (!raw || typeof raw !== 'object' || Array.isArray(raw)) continue;
			const item = raw as Record<string, unknown>;
			const name = typeof item.name === 'string' ? item.name.trim().toLowerCase() : '';
			const imageUrl = typeof item.imageUrl === 'string' ? item.imageUrl.trim() : '';
			if (!VALID_NAME_RE.test(name) || !isSafeEmojiImageUrl(imageUrl)) continue;
			const aliasOf =
				typeof item.aliasOf === 'string' && item.aliasOf.trim()
					? item.aliasOf.trim().toLowerCase()
					: null;
			out.push({ name, imageUrl, aliasOf });
			if (out.length >= limit) break;
		}
		return out;
	}

	// Fallback if upstream returns a flat map instead of `{ items }`
	const { emojis } = normalizeEmojiMapPayload(payload);
	return Object.entries(emojis)
		.slice(0, limit)
		.map(([name, imageUrl]) => ({ name, imageUrl, aliasOf: null }));
}

function appendQuery(baseUrl: string, params: Record<string, string>): string {
	const u = new URL(baseUrl);
	for (const [k, v] of Object.entries(params)) {
		u.searchParams.set(k, v);
	}
	return u.toString();
}

async function fetchJsonWithTimeout(url: string): Promise<unknown> {
	const controller = new AbortController();
	const timeout = setTimeout(() => controller.abort(), FETCH_TIMEOUT_MS);
	try {
		const res = await fetch(url, {
			signal: controller.signal,
			headers: { Accept: 'application/json' }
		});
		if (!res.ok) {
			console.warn(`[emojis] upstream returned HTTP ${res.status}`);
			return null;
		}
		return (await res.json()) as unknown;
	} catch (err) {
		console.warn('[emojis] upstream fetch failed:', err instanceof Error ? err.message : err);
		return null;
	} finally {
		clearTimeout(timeout);
	}
}

async function fetchRemoteByNames(
	baseUrl: string,
	names: string[]
): Promise<{ emojis: Record<string, string>; ready: boolean }> {
	if (cachedUrl !== baseUrl) {
		cachedUrl = baseUrl;
		cachedAt = 0;
		cachedMap = {};
		nameCache.clear();
		searchCache.clear();
	}

	const now = Date.now();
	const cleanNames = Array.from(
		new Set(names.map((n) => n.trim().toLowerCase()).filter((n) => VALID_NAME_RE.test(n)))
	);
	const out: Record<string, string> = {};
	const missing: string[] = [];

	for (const name of cleanNames) {
		const hit = nameCache.get(name);
		if (hit && now - hit.at < CACHE_TTL_MS) {
			if (hit.url) out[name] = hit.url;
		} else {
			missing.push(name);
		}
	}

	if (missing.length === 0) {
		return { emojis: out, ready: true };
	}

	let allReady = true;
	// Batch in chunks of 100 to match the upstream API limit
	for (let i = 0; i < missing.length; i += 100) {
		const chunk = missing.slice(i, i + 100);
		const url = appendQuery(baseUrl, { names: chunk.join(',') });
		const payload = await fetchJsonWithTimeout(url);
		if (!payload) {
			allReady = false;
			continue;
		}
		const { emojis, ready } = normalizeEmojiMapPayload(payload);
		if (!ready) allReady = false;
		const ts = Date.now();
		for (const name of chunk) {
			const resolvedUrl = Object.hasOwn(emojis, name) ? emojis[name] : null;
			if (resolvedUrl) out[name] = resolvedUrl;
			// Only cache misses when upstream reports ready=true
			if (ready || resolvedUrl) {
				nameCache.set(name, { url: resolvedUrl, at: ts });
				if (resolvedUrl) cachedMap[name] = resolvedUrl;
			}
		}
		if (nameCache.size > MAX_EMOJIS) {
			nameCache.clear();
		}
	}

	return { emojis: out, ready: allReady };
}

const MOSAIC_TILE_RE = /-\d+-\d+(?:-[a-z0-9]{4,})?$/i;

function scoreServerEmoji(name: string, query: string, aliasOf?: string | null): number {
	const segments = name.split(/[-_]+/);
	let score = 0;
	if (name === query) score = 1000;
	else if (segments[0] === query) score = 780;
	else if (segments.includes(query)) score = 720;
	else if (name.startsWith(query)) score = 620;
	else if (segments.some((s) => s.startsWith(query))) score = 540;
	else if (name.includes(query)) score = 380;
	else score = 150;
	if (aliasOf) score -= 10;
	if (MOSAIC_TILE_RE.test(name)) score -= 220;
	score -= Math.min(80, name.length * 1.5);
	return score;
}

function rankServerEmojiItems(items: EmojiSearchItem[], query: string, limit: number): EmojiSearchItem[] {
	const q = query.trim().toLowerCase();
	return [...items]
		.sort((a, b) => {
			const diff =
				scoreServerEmoji(b.name, q, b.aliasOf) - scoreServerEmoji(a.name, q, a.aliasOf);
			if (diff !== 0) return diff;
			if (a.name.length !== b.name.length) return a.name.length - b.name.length;
			return a.name.localeCompare(b.name);
		})
		.slice(0, limit);
}

async function fetchRemoteSearch(
	baseUrl: string,
	query: string,
	limit: number
): Promise<EmojiSearchItem[]> {
	if (cachedUrl !== baseUrl) {
		cachedUrl = baseUrl;
		cachedAt = 0;
		cachedMap = {};
		nameCache.clear();
		searchCache.clear();
	}

	const q = query.trim().toLowerCase();
	if (!q) return [];
	const clampedLimit = Math.max(1, Math.min(50, Math.floor(limit)));
	const cacheKey = `${clampedLimit}:${q}`;
	const now = Date.now();
	const hit = searchCache.get(cacheKey);
	if (hit && now - hit.at < SEARCH_CACHE_TTL_MS) {
		return hit.items;
	}

	// Pull up to 50 candidates from upstream so relevance ranking floats canonical emojis above mosaic tiles
	const url = appendQuery(baseUrl, { q, limit: '50' });
	const payload = await fetchJsonWithTimeout(url);
	if (!payload) return [];
	const rawItems = normalizeSearchItems(payload, 50);
	const items = rankServerEmojiItems(rawItems, q, clampedLimit);
	searchCache.set(cacheKey, { items, at: Date.now() });
	if (searchCache.size > 400) {
		const oldest = searchCache.keys().next().value;
		if (oldest !== undefined) searchCache.delete(oldest);
	}
	// Warm per-name cache with discovered URLs
	const ts = Date.now();
	for (const item of items) {
		nameCache.set(item.name, { url: item.imageUrl, at: ts });
		cachedMap[item.name] = item.imageUrl;
	}
	return items;
}

export function isCustomEmojisEnabled(): boolean {
	if (process.env.URTK_EMOJIS_DISABLED === '1') return false;
	if (getConfiguredEmojiApiUrl()) return true;
	return isMockDevMode() && process.env.URTK_MOCK_EMOJIS === '1';
}

export async function getEmojiCatalog(options?: {
	names?: string[];
	query?: string;
	limit?: number;
}): Promise<EmojiCatalogResponse> {
	if (process.env.URTK_EMOJIS_DISABLED === '1') {
		return { enabled: false, emojis: {}, items: [], ready: true, source: 'disabled' };
	}

	const remoteUrl = getConfiguredEmojiApiUrl();

	if (remoteUrl) {
		if (options?.query !== undefined) {
			const items = await fetchRemoteSearch(remoteUrl, options.query, options.limit ?? 24);
			const emojis: Record<string, string> = {};
			for (const item of items) emojis[item.name] = item.imageUrl;
			return { enabled: true, emojis, items, ready: true, source: 'remote' };
		}
		if (options?.names && options.names.length > 0) {
			const { emojis, ready } = await fetchRemoteByNames(remoteUrl, options.names);
			return { enabled: true, emojis, ready, source: 'remote' };
		}
		// Without names or query, return recently warmed map (remote API stays lightweight)
		const now = Date.now();
		if (cachedUrl !== remoteUrl || now - cachedAt >= CACHE_TTL_MS) {
			cachedUrl = remoteUrl;
			cachedAt = now;
		}
		return { enabled: true, emojis: { ...cachedMap }, ready: true, source: 'remote' };
	}

	if (isMockDevMode() && process.env.URTK_MOCK_EMOJIS === '1') {
		const all = buildMockEmojiCatalog();
		if (options?.names && options.names.length > 0) {
			const out: Record<string, string> = {};
			for (const rawName of options.names) {
				const key = rawName.trim().toLowerCase();
				if (key && Object.hasOwn(all, key)) out[key] = all[key];
			}
			return { enabled: true, emojis: out, ready: true, source: 'mock' };
		}
		if (options?.query !== undefined) {
			const q = options.query.trim().toLowerCase();
			const max = Math.max(1, Math.min(50, options.limit ?? 24));
			const entries = Object.entries(all).filter(([name]) => !q || name.includes(q));
			entries.sort((a, b) => {
				if (q) {
					const aPrefix = a[0].startsWith(q) ? 0 : 1;
					const bPrefix = b[0].startsWith(q) ? 0 : 1;
					if (aPrefix !== bPrefix) return aPrefix - bPrefix;
				}
				return a[0].localeCompare(b[0]);
			});
			const sliced = entries.slice(0, max);
			return {
				enabled: true,
				emojis: Object.fromEntries(sliced),
				items: sliced.map(([name, imageUrl]) => ({ name, imageUrl, aliasOf: null })),
				ready: true,
				source: 'mock'
			};
		}
		return {
			enabled: true,
			emojis: all,
			items: Object.entries(all).map(([name, imageUrl]) => ({ name, imageUrl, aliasOf: null })),
			ready: true,
			source: 'mock'
		};
	}

	return { enabled: false, emojis: {}, items: [], ready: true, source: 'disabled' };
}
