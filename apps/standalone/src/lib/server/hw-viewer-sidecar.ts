import { spawn, type ChildProcess } from 'node:child_process';
import { existsSync } from 'node:fs';
import { resolve } from 'node:path';
import { getResolvedYswsConfig } from './ysws-config-store';

export interface HwViewerStatus {
	enabled: boolean;
	ok: boolean;
	mode: 'external' | 'managed' | 'disabled' | 'unavailable';
	origin: string | null;
	reason?: string;
}

const DEFAULT_PORT = 3176;

let child: ChildProcess | null = null;
let startPromise: Promise<HwViewerStatus> | null = null;
let exitHookRegistered = false;

function getExternalUrl(): string | null {
	const raw = (process.env.FART_URL || '').trim().replace(/\/+$/, '');
	return raw || null;
}

function getSidecarPort(): number {
	const parsed = Number(process.env.FART_SIDECAR_PORT ?? DEFAULT_PORT);
	return Number.isInteger(parsed) && parsed > 0 && parsed < 65536 ? parsed : DEFAULT_PORT;
}

function findFartDir(): string | null {
	const candidates = [
		process.env.FART_DIR?.trim(),
		resolve(process.cwd(), '..', '..', '..', 'FART'),
		resolve(process.cwd(), '..', '..', 'FART'),
		resolve(process.cwd(), '..', 'FART')
	].filter((c): c is string => Boolean(c));

	for (const dir of candidates) {
		if (existsSync(resolve(dir, 'server', 'index.ts'))) {
			return dir;
		}
	}
	return null;
}

export function isHwViewerEnabled(): boolean {
	const cfg = getResolvedYswsConfig();
	return !(cfg.disabledModules ?? []).includes('hw-viewer');
}

async function ping(origin: string, timeoutMs = 1200): Promise<boolean> {
	try {
		const res = await fetch(`${origin}/up`, { signal: AbortSignal.timeout(timeoutMs) });
		return res.ok;
	} catch {
		return false;
	}
}

function registerCleanup() {
	if (exitHookRegistered) return;
	exitHookRegistered = true;
	const killChild = () => {
		if (child && !child.killed) {
			try {
				child.kill('SIGTERM');
			} catch {
				// ignore
			}
		}
		child = null;
	};
	process.once('exit', killChild);
	const onSignal = (sig: NodeJS.Signals) => {
		killChild();
		process.kill(process.pid, sig);
	};
	process.once('SIGINT', () => onSignal('SIGINT'));
	process.once('SIGTERM', () => onSignal('SIGTERM'));
}

export async function getHwViewerStatusSnapshot(): Promise<HwViewerStatus> {
	if (!isHwViewerEnabled()) {
		return { enabled: false, ok: false, mode: 'disabled', origin: null };
	}
	const external = getExternalUrl();
	if (external) {
		const ok = await ping(external, 1500);
		return {
			enabled: true,
			ok,
			mode: 'external',
			origin: external,
			reason: ok ? undefined : 'External hardware viewer URL is unreachable'
		};
	}
	const port = getSidecarPort();
	const origin = `http://127.0.0.1:${port}`;
	if (await ping(origin, 800)) {
		return { enabled: true, ok: true, mode: 'managed', origin };
	}
	const fartDir = findFartDir();
	if (!fartDir) {
		return {
			enabled: true,
			ok: false,
			mode: 'unavailable',
			origin: null,
			reason: 'Set FART_DIR or FART_URL in .env to enable the hardware viewer'
		};
	}
	if (!existsSync(resolve(fartDir, 'dist', 'index.html'))) {
		return {
			enabled: true,
			ok: false,
			mode: 'unavailable',
			origin: null,
			reason: 'FART dist build is missing — run "npm run build" inside your FART directory once'
		};
	}
	return {
		enabled: true,
		ok: true,
		mode: 'managed',
		origin
	};
}

export async function ensureHwViewerReady(): Promise<HwViewerStatus> {
	if (!isHwViewerEnabled()) {
		return { enabled: false, ok: false, mode: 'disabled', origin: null, reason: 'Hardware viewer module is disabled' };
	}

	const external = getExternalUrl();
	if (external) {
		const ok = await ping(external, 2000);
		return {
			enabled: true,
			ok,
			mode: 'external',
			origin: external,
			reason: ok ? undefined : 'External hardware viewer URL is unreachable'
		};
	}

	const port = getSidecarPort();
	const origin = `http://127.0.0.1:${port}`;
	if (await ping(origin, 800)) {
		return { enabled: true, ok: true, mode: 'managed', origin };
	}

	if (startPromise) return startPromise;

	startPromise = (async (): Promise<HwViewerStatus> => {
		let spawnedProc: ChildProcess | null = null;
		let exited = false;
		let spawnError: Error | null = null;
		try {
			const fartDir = findFartDir();
			if (!fartDir) {
				return {
					enabled: true,
					ok: false,
					mode: 'unavailable',
					origin: null,
					reason: 'FART directory not found. Set FART_DIR or FART_URL in .env'
				};
			}
			if (!existsSync(resolve(fartDir, 'dist', 'index.html'))) {
				return {
					enabled: true,
					ok: false,
					mode: 'unavailable',
					origin: null,
					reason: 'FART dist build is missing. Run "npm run build" inside your FART directory once'
				};
			}

			if (!child || child.exitCode !== null || child.killed) {
				registerCleanup();
				const childEnv: NodeJS.ProcessEnv = {
					PORT: String(port),
					AGENT_PORT: String(port + 1)
				};
				for (const key of [
					'PATH',
					'HOME',
					'TMPDIR',
					'TEMP',
					'TMP',
					'NODE_ENV',
					'LANG',
					'LC_ALL',
					'USER',
					'LOGNAME',
					'GITHUB_TOKEN',
					'GITHUB_APP_CLIENT_ID',
					'GITHUB_APP_ID',
					'GITHUB_APP_INSTALLATION_ID',
					'GITHUB_APP_PRIVATE_KEY_PATH',
					'GITHUB_APP_PRIVATE_KEY',
					'GITLAB_TOKEN',
					'CODEBERG_TOKEN'
				]) {
					if (process.env[key] !== undefined) {
						childEnv[key] = process.env[key];
					}
				}
				const proc = spawn(process.execPath, ['server/index.ts'], {
					cwd: fartDir,
					env: childEnv,
					stdio: 'ignore'
				});
				spawnedProc = proc;
				child = proc;
				proc.once('error', (err) => {
					spawnError = err;
					exited = true;
					console.error('[hw-viewer] failed to spawn sidecar', err.message);
					if (child === proc) child = null;
				});
				proc.once('exit', () => {
					exited = true;
					if (child === proc) child = null;
				});
			}

			for (let i = 0; i < 30; i++) {
				if (exited || spawnError) {
					return {
						enabled: true,
						ok: false,
						mode: 'unavailable',
						origin: null,
						reason: 'Managed hardware viewer sidecar exited before becoming ready'
					};
				}
				if (await ping(origin, 500)) {
					return { enabled: true, ok: true, mode: 'managed', origin };
				}
				await new Promise((r) => setTimeout(r, 200));
			}

			if (spawnedProc && spawnedProc.exitCode === null && !spawnedProc.killed) {
				try {
					spawnedProc.kill('SIGTERM');
				} catch {
					// ignore
				}
				if (child === spawnedProc) child = null;
			}

			return {
				enabled: true,
				ok: false,
				mode: 'unavailable',
				origin: null,
				reason: 'Managed hardware viewer sidecar did not respond on /up in time'
			};
		} finally {
			startPromise = null;
		}
	})();

	return startPromise;
}

const SKIP_REQ_HEADERS = new Set([
	'host',
	'connection',
	'keep-alive',
	'transfer-encoding',
	'content-length',
	'cookie',
	'authorization',
	'proxy-authorization'
]);
const SKIP_RES_HEADERS = new Set([
	'connection',
	'keep-alive',
	'transfer-encoding',
	'content-encoding',
	'content-length',
	'set-cookie'
]);

export async function proxyToHwViewer(
	request: Request,
	targetPath: string,
	search: string,
	options: { rewriteHtmlBase?: boolean } = {}
): Promise<Response> {
	const status = await ensureHwViewerReady();
	if (!status.ok || !status.origin) {
		const isHtml = (request.headers.get('accept') || '').includes('text/html');
		if (isHtml) {
			return new Response(
				`<!doctype html><html><head><meta charset="utf-8"><style>:root{color-scheme:light dark;background:#f8f8fa;color:#52525b}@media(prefers-color-scheme:dark){:root{background:#0c0c0e;color:#a1a1aa}}body{font-family:system-ui,-apple-system,sans-serif;padding:32px;margin:0}strong{color:#18181b;font-size:15px}@media(prefers-color-scheme:dark){strong{color:#f4f4f5}}p{font-size:13px;line-height:1.5;margin:8px 0 0}</style></head><body><strong>Hardware viewer unavailable</strong><p>${escapeHtml(status.reason || 'Not configured')}</p></body></html>`,
				{ status: 503, headers: { 'content-type': 'text/html; charset=utf-8' } }
			);
		}
		return new Response(JSON.stringify({ error: status.reason || 'Hardware viewer unavailable' }), {
			status: 503,
			headers: { 'content-type': 'application/json; charset=utf-8' }
		});
	}

	let baseOriginUrl: URL;
	let resolvedUrl: URL;
	try {
		baseOriginUrl = new URL(status.origin);
		if (!targetPath.startsWith('/') || targetPath.startsWith('//') || targetPath.startsWith('/\\')) {
			return new Response(JSON.stringify({ error: 'Invalid hardware viewer path' }), {
				status: 400,
				headers: { 'content-type': 'application/json; charset=utf-8' }
			});
		}
		resolvedUrl = new URL(`${targetPath}${search}`, baseOriginUrl);
	} catch {
		return new Response(JSON.stringify({ error: 'Invalid hardware viewer path' }), {
			status: 400,
			headers: { 'content-type': 'application/json; charset=utf-8' }
		});
	}
	if (resolvedUrl.origin !== baseOriginUrl.origin) {
		return new Response(JSON.stringify({ error: 'Cross-origin hardware viewer path rejected' }), {
			status: 400,
			headers: { 'content-type': 'application/json; charset=utf-8' }
		});
	}

	const upstreamUrl = resolvedUrl.toString();
	const fwdHeaders = new Headers();
	request.headers.forEach((value, key) => {
		if (!SKIP_REQ_HEADERS.has(key.toLowerCase())) {
			fwdHeaders.set(key, value);
		}
	});

	const hasBody = request.method !== 'GET' && request.method !== 'HEAD';
	const body = hasBody ? await request.arrayBuffer() : undefined;

	let upstream: Response;
	try {
		upstream = await fetch(upstreamUrl, {
			method: request.method,
			headers: fwdHeaders,
			body,
			redirect: 'manual',
			signal: AbortSignal.timeout(30_000)
		});
	} catch {
		return new Response(JSON.stringify({ error: 'Hardware viewer sidecar unreachable' }), {
			status: 502,
			headers: { 'content-type': 'application/json; charset=utf-8' }
		});
	}

	const resHeaders = new Headers();
	upstream.headers.forEach((value, key) => {
		if (!SKIP_RES_HEADERS.has(key.toLowerCase())) {
			resHeaders.set(key, value);
		}
	});
	resHeaders.set('x-content-type-options', 'nosniff');

	const contentType = upstream.headers.get('content-type') || '';
	if (options.rewriteHtmlBase && contentType.includes('text/html')) {
		let html = await upstream.text();
		// Rewrite FART SPA pathname from /hw-viewer/<slug> -> /<slug> before React mounts
		// so FART stays completely unmodified and the browser stays on URTK's single port.
		const shim = `<script>try{if(location.pathname.startsWith('/hw-viewer/')){history.replaceState(null,'',location.pathname.slice(10)+location.search)}else if(location.pathname==='/hw-viewer'){history.replaceState(null,'','/'+location.search)}}catch(e){}</script>`;
		html = html.replace(/<head\b[^>]*>/i, (m) => m + shim);
		resHeaders.set(
			'content-security-policy',
			"default-src 'self' 'unsafe-inline' 'unsafe-eval' blob: data: https:; frame-ancestors 'self'"
		);
		return new Response(html, { status: upstream.status, headers: resHeaders });
	}

	return new Response(upstream.body, {
		status: upstream.status,
		headers: resHeaders
	});
}

function escapeHtml(s: string): string {
	return s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
}
