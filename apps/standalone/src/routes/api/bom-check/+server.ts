import { lookup } from 'node:dns/promises';
import net from 'node:net';
import type { RequestHandler } from './$types';

const CACHE_TTL_MS = 15 * 60 * 1000;
const MAX_CACHE = 200;
const MAX_REDIRECT_HOPS = 4;
const cache = new Map<string, { reachable: boolean; status: number; expiresAt: number }>();

function pruneCache(now: number) {
	for (const [k, v] of cache) {
		if (v.expiresAt <= now) cache.delete(k);
	}
	while (cache.size >= MAX_CACHE) {
		const oldest = cache.keys().next().value;
		if (oldest === undefined) break;
		cache.delete(oldest);
	}
}

function isPrivateIp(addr: string): boolean {
	if (net.isIPv4(addr)) {
		const [a, b, c] = addr.split('.').map((n) => Number.parseInt(n, 10));
		if (a === 0 || a === 10 || a === 127) return true;
		if (a === 100 && b >= 64 && b <= 127) return true;
		if (a === 169 && b === 254) return true;
		if (a === 172 && b >= 16 && b <= 31) return true;
		if (a === 192 && b === 0 && (c === 0 || c === 2)) return true;
		if (a === 192 && b === 168) return true;
		if (a === 198 && (b === 18 || b === 19)) return true;
		if (a === 198 && b === 51 && c === 100) return true;
		if (a === 203 && b === 0 && c === 113) return true;
		if (a >= 224) return true;
		return false;
	}
	if (net.isIPv6(addr)) {
		const low = addr.toLowerCase();
		if (low === '::' || low === '::1') return true;
		if (low.startsWith('fc') || low.startsWith('fd') || low.startsWith('fe80:')) return true;
		if (low.startsWith('::ffff:')) return isPrivateIp(low.slice(7));
		return false;
	}
	return true;
}

async function validatePublicUrl(raw: string): Promise<URL | null> {
	let parsed: URL;
	try {
		parsed = new URL(raw);
	} catch {
		return null;
	}
	if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') return null;
	const host = parsed.hostname.toLowerCase().replace(/^\[|\]$/g, '');
	if (!host || host === 'localhost' || host === 'metadata.google.internal' || host === 'metadata') {
		return null;
	}
	if (net.isIP(host)) return isPrivateIp(host) ? null : parsed;
	try {
		const addrs = await lookup(host, { all: true });
		if (addrs.length === 0) return null;
		for (const entry of addrs) {
			if (isPrivateIp(entry.address)) return null;
		}
	} catch {
		return null;
	}
	return parsed;
}

async function fetchWithSafeRedirects(
	startUrl: string,
	method: 'HEAD' | 'GET',
	signal: AbortSignal,
	headers: Record<string, string>
): Promise<Response | null> {
	let currentUrl = startUrl;
	for (let hop = 0; hop <= MAX_REDIRECT_HOPS; hop++) {
		const valid = await validatePublicUrl(currentUrl);
		if (!valid) return null;
		const res = await fetch(valid.toString(), {
			method,
			redirect: 'manual',
			signal,
			headers
		});
		if (res.status >= 300 && res.status < 400) {
			const location = res.headers.get('location');
			void res.body?.cancel().catch(() => {});
			if (!location) return res;
			try {
				currentUrl = new URL(location, valid).toString();
			} catch {
				return null;
			}
			continue;
		}
		return res;
	}
	return null;
}

async function checkReachable(url: string): Promise<{ reachable: boolean; status: number }> {
	const ctrl = new AbortController();
	const timer = setTimeout(() => ctrl.abort(), 5000);
	const headers = {
		'User-Agent': 'Mozilla/5.0 (compatible; URTK-LinkCheck/1.0)'
	};
	try {
		let res = await fetchWithSafeRedirects(url, 'HEAD', ctrl.signal, headers);
		if (!res) return { reachable: false, status: 0 };
		if (res.status === 405 || res.status === 403) {
			void res.body?.cancel().catch(() => {});
			res = await fetchWithSafeRedirects(url, 'GET', ctrl.signal, headers);
			if (!res) return { reachable: false, status: 0 };
		}
		void res.body?.cancel().catch(() => {});
		// Treat 2xx-3xx (and bot-protected 403 on live storefronts like LCSC) cleanly
		return { reachable: (res.status >= 200 && res.status < 400) || res.status === 403, status: res.status };
	} catch {
		return { reachable: false, status: 0 };
	} finally {
		clearTimeout(timer);
	}
}

export const GET: RequestHandler = async ({ url }) => {
	const rawTarget = (url.searchParams.get('url') ?? '').trim();
	if (!rawTarget || rawTarget.length > 1024) {
		return new Response(JSON.stringify({ reachable: false, status: 0 }), {
			status: 400,
			headers: { 'Content-Type': 'application/json' }
		});
	}
	const valid = await validatePublicUrl(rawTarget);
	if (!valid) {
		return new Response(JSON.stringify({ reachable: false, status: 403 }), {
			status: 403,
			headers: { 'Content-Type': 'application/json' }
		});
	}
	const key = valid.toString();
	const now = Date.now();
	const hit = cache.get(key);
	if (hit && hit.expiresAt > now) {
		return new Response(JSON.stringify({ reachable: hit.reachable, status: hit.status }), {
			status: 200,
			headers: { 'Content-Type': 'application/json', 'Cache-Control': 'private, max-age=900' }
		});
	}
	const result = await checkReachable(key);
	pruneCache(now);
	cache.set(key, { ...result, expiresAt: now + CACHE_TTL_MS });
	return new Response(JSON.stringify(result), {
		status: 200,
		headers: { 'Content-Type': 'application/json', 'Cache-Control': 'private, max-age=900' }
	});
};
