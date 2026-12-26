import { existsSync, readdirSync } from 'node:fs';
import { lookup } from 'node:dns/promises';
import net from 'node:net';
import { homedir } from 'node:os';
import path from 'node:path';
import { chromium, type Browser, type BrowserContext, type Page } from 'playwright-core';
import type { RequestHandler } from './$types';

const CACHE_TTL_MS = 60 * 60 * 1000;
const DNS_CACHE_TTL_MS = 5 * 60 * 1000;
const LIVE_SESSION_TTL_MS = 12 * 1000;
const MAX_CACHE = 80;
const MAX_DNS_CACHE = 500;
const MAX_CONCURRENT = 3;
const MAX_LIVE_SESSIONS = 4;

const BLOCKED_HOSTS = new Set(['localhost', 'metadata.google.internal', 'metadata']);
const BLOCKED_SUBSTRINGS = [
	'googletagmanager.com',
	'google-analytics.com',
	'doubleclick.net',
	'hotjar.com',
	'clarity.ms',
	'facebook.net',
	'connect.facebook.net'
];

// Primary cache: always shown first whenever the preview modal opens for a URL
const primaryCache = new Map<string, { data: Uint8Array; expiresAt: number }>();
// Short-lived incognito sessions so `?refresh=1` grabs an updated snapshot without overwriting primaryCache
const liveSessions = new Map<
	string,
	{
		context: BrowserContext;
		page: Page;
		timer: ReturnType<typeof setTimeout>;
		inUse: number;
		pendingClose: boolean;
	}
>();
const dnsCache = new Map<string, { safe: boolean; expiresAt: number }>();
let inFlight = 0;
let browserPromise: Promise<Browser> | null = null;
let shutdownHookRegistered = false;

function registerBrowserShutdown() {
	if (shutdownHookRegistered) return;
	shutdownHookRegistered = true;
	const closeBrowser = () => {
		for (const key of [...liveSessions.keys()]) {
			const s = liveSessions.get(key);
			if (s) {
				clearTimeout(s.timer);
				s.context.close().catch(() => {});
			}
		}
		liveSessions.clear();
		const bp = browserPromise;
		browserPromise = null;
		if (bp) {
			void bp.then((b) => b.close().catch(() => {})).catch(() => {});
		}
	};
	process.once('exit', closeBrowser);
	const onSignal = (sig: NodeJS.Signals) => {
		closeBrowser();
		process.kill(process.pid, sig);
	};
	process.once('SIGINT', () => onSignal('SIGINT'));
	process.once('SIGTERM', () => onSignal('SIGTERM'));
}

function findChromiumBinary(): string | null {
	const envPath = (globalThis as { process?: { env?: Record<string, string | undefined> } }).process?.env
		?.CHROME_PATH;
	if (envPath && existsSync(envPath)) return envPath;

	const candidates = [
		'/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
		'/Applications/Chromium.app/Contents/MacOS/Chromium',
		'/usr/bin/google-chrome',
		'/usr/bin/chromium',
		'/usr/bin/chromium-browser'
	];
	for (const c of candidates) {
		if (existsSync(c)) return c;
	}

	const cacheRoots = [
		path.join(homedir(), 'Library/Caches/ms-playwright'),
		path.join(homedir(), '.cache/ms-playwright')
	];
	for (const root of cacheRoots) {
		if (!existsSync(root)) continue;
		try {
			const dirs = readdirSync(root).sort().reverse();
			for (const d of dirs) {
				if (!d.startsWith('chromium')) continue;
				const subCandidates = [
					path.join(root, d, 'chrome-headless-shell-mac-arm64', 'chrome-headless-shell'),
					path.join(root, d, 'chrome-headless-shell-mac-x64', 'chrome-headless-shell'),
					path.join(root, d, 'chrome-linux', 'headless_shell'),
					path.join(root, d, 'chrome-mac-arm64', 'Google Chrome for Testing.app/Contents/MacOS/Google Chrome for Testing'),
					path.join(root, d, 'chrome-linux', 'chrome')
				];
				for (const sc of subCandidates) {
					if (existsSync(sc)) return sc;
				}
			}
		} catch {}
	}
	return null;
}

function getBrowser(): Promise<Browser> {
	if (browserPromise) return browserPromise;
	const executablePath = findChromiumBinary();
	if (!executablePath) {
		return Promise.reject(new Error('No system Chromium binary found (set CHROME_PATH)'));
	}
	registerBrowserShutdown();
	const p = chromium.launch({
		executablePath,
		headless: true,
		args: [
			'--disable-dev-shm-usage',
			'--disable-gpu',
			'--disable-extensions',
			'--disable-background-networking',
			'--disable-default-apps',
			'--disable-sync',
			'--mute-audio',
			'--no-first-run'
		]
	});
	p.then((b) => {
		b.on('disconnected', () => {
			if (browserPromise === p) browserPromise = null;
			for (const key of [...liveSessions.keys()]) closeLiveSession(key);
		});
	}).catch(() => {
		if (browserPromise === p) browserPromise = null;
	});
	browserPromise = p;
	return p;
}

function closeLiveSession(key: string, force = false) {
	const existing = liveSessions.get(key);
	if (!existing) return;
	if (existing.inUse > 0 && !force) {
		existing.pendingClose = true;
		return;
	}
	liveSessions.delete(key);
	clearTimeout(existing.timer);
	existing.context.close().catch(() => {});
}

function touchLiveSession(key: string, context: BrowserContext, page: Page) {
	const existing = liveSessions.get(key);
	if (existing) {
		clearTimeout(existing.timer);
		existing.pendingClose = false;
		existing.timer = setTimeout(() => closeLiveSession(key), LIVE_SESSION_TTL_MS);
		return;
	}
	if (liveSessions.size >= MAX_LIVE_SESSIONS) {
		for (const [k, s] of liveSessions) {
			if (s.inUse === 0) {
				closeLiveSession(k);
				break;
			}
		}
		if (liveSessions.size >= MAX_LIVE_SESSIONS) {
			const oldest = liveSessions.keys().next().value;
			if (oldest) closeLiveSession(oldest, true);
		}
	}
	const timer = setTimeout(() => closeLiveSession(key), LIVE_SESSION_TTL_MS);
	liveSessions.set(key, { context, page, timer, inUse: 0, pendingClose: false });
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

function pruneDnsCache(now: number) {
	for (const [k, v] of dnsCache) {
		if (v.expiresAt <= now) dnsCache.delete(k);
	}
	while (dnsCache.size >= MAX_DNS_CACHE) {
		const oldest = dnsCache.keys().next().value;
		if (oldest === undefined) break;
		dnsCache.delete(oldest);
	}
}

async function isSafeUrl(raw: string): Promise<URL | null> {
	let parsed: URL;
	try {
		parsed = new URL(raw);
	} catch {
		return null;
	}
	if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') return null;
	const host = parsed.hostname.toLowerCase().replace(/^\[|\]$/g, '');
	if (!host || BLOCKED_HOSTS.has(host)) return null;
	if (net.isIP(host)) return isPrivateIp(host) ? null : parsed;

	const now = Date.now();
	const cached = dnsCache.get(host);
	if (cached && cached.expiresAt > now) {
		return cached.safe ? parsed : null;
	}
	try {
		const addrs = await lookup(host, { all: true });
		const safe = addrs.length > 0 && addrs.every((a) => !isPrivateIp(a.address));
		pruneDnsCache(now);
		dnsCache.set(host, { safe, expiresAt: now + DNS_CACHE_TTL_MS });
		return safe ? parsed : null;
	} catch {
		pruneDnsCache(now);
		dnsCache.set(host, { safe: false, expiresAt: now + 30_000 });
		return null;
	}
}

async function openAndCapture(targetUrl: string): Promise<Uint8Array> {
	closeLiveSession(targetUrl);
	const browser = await getBrowser();
	const context = await browser.newContext({
		viewport: { width: 1280, height: 720 },
		acceptDownloads: false,
		bypassCSP: false,
		javaScriptEnabled: true,
		permissions: [],
		userAgent:
			'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36'
	});
	try {
		const page = await context.newPage();
		page.setDefaultTimeout(9_000);
		await page.route('**/*', async (route) => {
			const req = route.request();
			const type = req.resourceType();
			if (type === 'media' || type === 'websocket' || type === 'eventsource' || type === 'manifest') {
				return route.abort();
			}
			const reqUrl = req.url();
			if (BLOCKED_SUBSTRINGS.some((s) => reqUrl.includes(s))) {
				return route.abort();
			}
			if (!(await isSafeUrl(reqUrl))) {
				return route.abort();
			}
			return route.continue();
		});
		await page.goto(targetUrl, { waitUntil: 'domcontentloaded', timeout: 10_000 });
		await page.waitForTimeout(350);
		const buf = await page.screenshot({ type: 'jpeg', quality: 76, fullPage: false });
		// Keep this page alive for a few seconds so `?refresh=1` grabs hydrated content without re-navigating
		touchLiveSession(targetUrl, context, page);
		return new Uint8Array(buf);
	} catch (err) {
		context.close().catch(() => {});
		throw err;
	}
}

export const GET: RequestHandler = async ({ url }) => {
	const rawTarget = (url.searchParams.get('url') ?? '').trim();
	const isRefresh = url.searchParams.get('refresh') === '1';
	if (!rawTarget || rawTarget.length > 1024) {
		return new Response('Invalid URL', { status: 400 });
	}
	const valid = await isSafeUrl(rawTarget);
	if (!valid) {
		return new Response('Blocked or invalid URL', { status: 403 });
	}
	const key = valid.toString();

	// Live refresh path: re-snapshot existing live page, or spin up a fresh hydrated page if expired.
	// NEVER overwrites primaryCache.
	if (isRefresh) {
		const session = liveSessions.get(key);
		if (session) {
			session.inUse++;
			try {
				const buf = await session.page.screenshot({ type: 'jpeg', quality: 76, fullPage: false });
				touchLiveSession(key, session.context, session.page);
				return new Response(new Uint8Array(buf), {
					status: 200,
					headers: {
						'Content-Type': 'image/jpeg',
						'Cache-Control': 'no-store',
						'X-Content-Type-Options': 'nosniff'
					}
				});
			} catch {
				closeLiveSession(key, true);
			} finally {
				session.inUse = Math.max(0, session.inUse - 1);
				if (session.pendingClose && session.inUse === 0) {
					closeLiveSession(key);
				}
			}
		}
		if (inFlight >= MAX_CONCURRENT) {
			return new Response(null, { status: 204 });
		}
		inFlight++;
		try {
			await openAndCapture(key);
			const fresh = liveSessions.get(key);
			if (!fresh) return new Response(null, { status: 204 });
			fresh.inUse++;
			try {
				await fresh.page.waitForTimeout(1400);
				const buf = await fresh.page.screenshot({ type: 'jpeg', quality: 76, fullPage: false });
				touchLiveSession(key, fresh.context, fresh.page);
				return new Response(new Uint8Array(buf), {
					status: 200,
					headers: {
						'Content-Type': 'image/jpeg',
						'Cache-Control': 'no-store',
						'X-Content-Type-Options': 'nosniff'
					}
				});
			} finally {
				fresh.inUse = Math.max(0, fresh.inUse - 1);
				if (fresh.pendingClose && fresh.inUse === 0) {
					closeLiveSession(key);
				}
			}
		} catch {
			closeLiveSession(key, true);
			return new Response(null, { status: 204 });
		} finally {
			inFlight--;
		}
	}

	const hit = primaryCache.get(key);
	if (hit && hit.expiresAt > Date.now()) {
		return new Response(new Uint8Array(hit.data), {
			status: 200,
			headers: {
				'Content-Type': 'image/jpeg',
				'Cache-Control': 'private, max-age=3600',
				'X-Content-Type-Options': 'nosniff'
			}
		});
	}

	if (inFlight >= MAX_CONCURRENT) {
		return new Response('Preview worker busy, retry shortly', { status: 429 });
	}

	inFlight++;
	try {
		const data = await openAndCapture(key);
		if (primaryCache.size >= MAX_CACHE) {
			const oldest = primaryCache.keys().next().value;
			if (oldest) primaryCache.delete(oldest);
		}
		primaryCache.set(key, { data, expiresAt: Date.now() + CACHE_TTL_MS });
		return new Response(new Uint8Array(data), {
			status: 200,
			headers: {
				'Content-Type': 'image/jpeg',
				'Cache-Control': 'private, max-age=3600',
				'X-Content-Type-Options': 'nosniff'
			}
		});
	} catch {
		return new Response('Failed to capture preview', { status: 502 });
	} finally {
		inFlight--;
	}
};
