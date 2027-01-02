export interface CacaStatus {
	enabled: boolean;
	origin: string | null;
	reason?: string;
}

function normalizeCacaOrigin(raw: string): string | null {
	const trimmed = raw.trim().replace(/\/+$/, '');
	if (!trimmed) return null;
	try {
		const u = new URL(trimmed);
		if (u.protocol !== 'https:' && u.protocol !== 'http:') return null;
		// Allow plain HTTP only for loopback/local sidecar containers
		if (u.protocol === 'http:' && u.hostname !== 'localhost' && u.hostname !== '127.0.0.1') {
			return null;
		}
		return u.toString().replace(/\/+$/, '');
	} catch {
		return null;
	}
}

export function getCacaOrigin(): string | null {
	return normalizeCacaOrigin(process.env.CACA_URL || '');
}

export function isCacaConfigured(): boolean {
	return getCacaOrigin() !== null;
}

export function getCacaStatus(): CacaStatus {
	const origin = getCacaOrigin();
	if (!origin) {
		return {
			enabled: false,
			origin: null,
			reason: 'Set CACA_URL in .env to enable the CAD (caca) tab.'
		};
	}
	return { enabled: true, origin };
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
	'set-cookie',
	'x-frame-options',
	'content-security-policy'
]);

function escapeHtml(s: string): string {
	return s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
}

/**
 * Proxies /caca/* requests to the configured CACA_URL behind URTK authentication
 * so loopback deployments (e.g. http://127.0.0.1:8080) never need an exposed port.
 */
export async function proxyToCaca(
	request: Request,
	targetPath: string,
	search: string
): Promise<Response> {
	const status = getCacaStatus();
	if (!status.enabled || !status.origin) {
		const isHtml = (request.headers.get('accept') || '').includes('text/html');
		if (isHtml) {
			return new Response(
				`<!doctype html><html><head><meta charset="utf-8"><style>:root{color-scheme:light dark;background:#f6f6f7;color:#6c727f}@media(prefers-color-scheme:dark){:root{background:#050507;color:#8e8e96}}body{font-family:ui-rounded,'SF Pro Rounded',system-ui,sans-serif;padding:32px;margin:0}strong{color:#111214;font-size:14px}@media(prefers-color-scheme:dark){strong{color:#f5f5f7}}p{font-size:12.5px;line-height:1.5;margin:8px 0 0}</style></head><body><strong>CAD (caca) viewer unavailable</strong><p>${escapeHtml(status.reason || 'Not configured')}</p></body></html>`,
				{ status: 503, headers: { 'content-type': 'text/html; charset=utf-8' } }
			);
		}
		return new Response(JSON.stringify({ error: status.reason || 'caca viewer unavailable' }), {
			status: 503,
			headers: { 'content-type': 'application/json; charset=utf-8' }
		});
	}

	let baseOriginUrl: URL;
	let resolvedUrl: URL;
	try {
		baseOriginUrl = new URL(status.origin);
		if (!targetPath.startsWith('/') || targetPath.startsWith('//') || targetPath.startsWith('/\\')) {
			return new Response(JSON.stringify({ error: 'Invalid caca path' }), {
				status: 400,
				headers: { 'content-type': 'application/json; charset=utf-8' }
			});
		}
		resolvedUrl = new URL(`${targetPath}${search}`, baseOriginUrl);
	} catch {
		return new Response(JSON.stringify({ error: 'Invalid caca path' }), {
			status: 400,
			headers: { 'content-type': 'application/json; charset=utf-8' }
		});
	}
	if (resolvedUrl.origin !== baseOriginUrl.origin) {
		return new Response(JSON.stringify({ error: 'Cross-origin caca path rejected' }), {
			status: 400,
			headers: { 'content-type': 'application/json; charset=utf-8' }
		});
	}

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
		upstream = await fetch(resolvedUrl.toString(), {
			method: request.method,
			headers: fwdHeaders,
			body,
			redirect: 'manual',
			signal: AbortSignal.timeout(30_000)
		});
	} catch {
		return new Response(JSON.stringify({ error: 'caca viewer unreachable' }), {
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
	if (contentType.includes('text/html')) {
		resHeaders.set(
			'content-security-policy',
			"default-src 'self' 'unsafe-inline' 'unsafe-eval' blob: data: https:; frame-ancestors 'self'"
		);
	}

	return new Response(upstream.body, {
		status: upstream.status,
		headers: resHeaders
	});
}
