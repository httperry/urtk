/**
 * Lightweight stale-while-revalidate (SWR) client cache backed by an in-memory Map
 * plus sessionStorage so switching Home <-> Queue <-> Completed paints in ~0ms while
 * fresh live data streams in right behind it.
 */

const PREFIX = 'urtk-swr:v1:';
const memoryCache = new Map<string, { at: number; data: unknown }>();
const MAX_STORAGE_BYTES = 1_500_000;

export function readClientCache<T>(key: string, maxAgeMs = 10 * 60_000): { data: T; at: number } | null {
	const fullKey = `${PREFIX}${key}`;
	const mem = memoryCache.get(fullKey);
	if (mem && Date.now() - mem.at <= maxAgeMs) {
		return { data: mem.data as T, at: mem.at };
	}
	if (typeof sessionStorage === 'undefined') return null;
	try {
		const raw = sessionStorage.getItem(fullKey);
		if (!raw) return null;
		const parsed = JSON.parse(raw) as { at?: number; data?: T };
		if (!parsed || typeof parsed.at !== 'number' || Date.now() - parsed.at > maxAgeMs) {
			sessionStorage.removeItem(fullKey);
			return null;
		}
		memoryCache.set(fullKey, { at: parsed.at, data: parsed.data });
		return { data: parsed.data as T, at: parsed.at };
	} catch {
		return null;
	}
}

export function writeClientCache<T>(key: string, data: T): void {
	const fullKey = `${PREFIX}${key}`;
	const at = Date.now();
	memoryCache.set(fullKey, { at, data });
	if (typeof sessionStorage === 'undefined') return;
	try {
		const serialized = JSON.stringify({ at, data });
		if (serialized.length <= MAX_STORAGE_BYTES) {
			sessionStorage.setItem(fullKey, serialized);
		}
	} catch {
		// Ignore storage quota errors — memory cache still works for this tab.
	}
}

export function clearClientCache(keyPrefix?: string): void {
	if (!keyPrefix) {
		memoryCache.clear();
		if (typeof sessionStorage !== 'undefined') {
			for (let i = sessionStorage.length - 1; i >= 0; i--) {
				const k = sessionStorage.key(i);
				if (k?.startsWith(PREFIX)) sessionStorage.removeItem(k);
			}
		}
		return;
	}
	const fullPrefix = `${PREFIX}${keyPrefix}`;
	for (const k of memoryCache.keys()) {
		if (k.startsWith(fullPrefix)) memoryCache.delete(k);
	}
	if (typeof sessionStorage !== 'undefined') {
		for (let i = sessionStorage.length - 1; i >= 0; i--) {
			const k = sessionStorage.key(i);
			if (k?.startsWith(fullPrefix)) sessionStorage.removeItem(k);
		}
	}
}
