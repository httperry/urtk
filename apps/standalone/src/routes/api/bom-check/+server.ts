import { lookup } from 'node:dns/promises';
import net from 'node:net';
import type { RequestHandler } from './$types';

const CACHE_TTL_MS = 15 * 60 * 1000;
const cache = new Map<string, { reachable: boolean; status: number; expiresAt: number }>();

function isPrivateIp(addr: string): boolean {
	if (net.isIPv4(addr)) {
		const [a, b] = addr.split('.').map((n) => Number.parseInt(n, 10));
		if (a === 0 || a === 10 || a === 127) return true;
		if (a === 169 && b === 254) return true;
		if (a === 172 && b >= 16 && b <= 31) return true;
		if (a === 192 && b === 168) return true;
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
	const host = parsed.hostname.toLowerCase();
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

async function checkReachable(url: string): Promise<{ reachable: boolean; status: number }> {
	const ctrl = new AbortController();
	const timer = setTimeout(() => ctrl.abort(), 5000);
	const headers = {
		'User-Agent': 'Mozilla/5.0 (compatible; URTK-LinkCheck/1.0)'
	};
	try {
		let res = await fetch(url, { method: 'HEAD', redirect: 'follow', signal: ctrl.signal, headers });
		if (res.status === 405 || res.status === 403) {
			res = await fetch(url, { method: 'GET', redirect: 'follow', signal: ctrl.signal, headers });
		}
		// Treat 2xx-3xx (and bot-protected 403 on live storefronts like LCSC) cleanly
		return { reachable: res.status >= 200 && res.status < 404, status: res.status };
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
	const hit = cache.get(key);
	if (hit && hit.expiresAt > Date.now()) {
		return new Response(JSON.stringify({ reachable: hit.reachable, status: hit.status }), {
			status: 200,
			headers: { 'Content-Type': 'application/json', 'Cache-Control': 'private, max-age=900' }
		});
	}
	const result = await checkReachable(key);
	cache.set(key, { ...result, expiresAt: Date.now() + CACHE_TTL_MS });
	return new Response(JSON.stringify(result), {
		status: 200,
		headers: { 'Content-Type': 'application/json', 'Cache-Control': 'private, max-age=900' }
	});
};
