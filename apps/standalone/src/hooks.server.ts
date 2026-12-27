import type { Handle } from '@sveltejs/kit';
import { isMockDevMode, resolveReviewer } from '$lib/server/auth';
import { getHostConnector, isHostConnectorConfigured } from '$lib/server/connector';
import { proxyToHwViewer } from '$lib/server/hw-viewer-sidecar';
import { loadExternalModules } from '$lib/server/modules';

// Preload startup-configured external tracker / past-projects modules once on server boot.
void loadExternalModules();

const STATE_CHANGING_METHODS = new Set(['POST', 'PUT', 'PATCH', 'DELETE']);

function applySecurityHeaders(response: Response, isHwViewer: boolean): Response {
	try {
		response.headers.set('X-Content-Type-Options', 'nosniff');
		response.headers.set('Referrer-Policy', 'strict-origin-when-cross-origin');
		response.headers.set('Permissions-Policy', 'camera=(), microphone=(), geolocation=()');
		if (!isHwViewer) {
			response.headers.set('X-Frame-Options', 'DENY');
		}
		return response;
	} catch {
		const headers = new Headers(response.headers);
		headers.set('X-Content-Type-Options', 'nosniff');
		headers.set('Referrer-Policy', 'strict-origin-when-cross-origin');
		headers.set('Permissions-Policy', 'camera=(), microphone=(), geolocation=()');
		if (!isHwViewer) {
			headers.set('X-Frame-Options', 'DENY');
		}
		return new Response(response.body, {
			status: response.status,
			statusText: response.statusText,
			headers
		});
	}
}

function isCrossSiteRequest(request: Request, expectedOrigin: string): boolean {
	const secFetchSite = request.headers.get('sec-fetch-site')?.toLowerCase();
	if (secFetchSite === 'cross-site') {
		return true;
	}
	const origin = request.headers.get('origin');
	if (origin) {
		try {
			return new URL(origin).origin !== expectedOrigin;
		} catch {
			return true;
		}
	}
	return false;
}

/**
 * Centralized security headers, CSRF checks, auth enforcement, and single-port
 * transparent proxy for the optional FART hardware-viewer sidecar.
 */
export const handle: Handle = async ({ event, resolve }) => {
	const { pathname, search } = event.url;
	const method = event.request.method.toUpperCase();

	const isHwViewerRoute = pathname === '/hw-viewer' || pathname.startsWith('/hw-viewer/');
	const isHwProxyRoute =
		isHwViewerRoute ||
		pathname.startsWith('/api/repos/') ||
		pathname === '/api/easyeda-3d' ||
		pathname.startsWith('/assets/');
	const isApiRoute = pathname.startsWith('/api/');
	const isHealthRoute = pathname === '/api/health';
	const isAuditRoute = pathname.startsWith('/api/audit/');
	const isAuditProjectRoute = pathname.startsWith('/api/audit/projects/');

	// CSRF origin verification for state-changing /api/* (and /hw-viewer/api/*) requests
	if (
		STATE_CHANGING_METHODS.has(method) &&
		((isApiRoute && !isAuditRoute) || pathname.startsWith('/hw-viewer/api/'))
	) {
		if (isCrossSiteRequest(event.request, event.url.origin)) {
			return applySecurityHeaders(
				new Response(JSON.stringify({ error: 'Cross-site request rejected' }), {
					status: 403,
					headers: { 'content-type': 'application/json; charset=utf-8' }
				}),
				isHwViewerRoute
			);
		}
	}

	// Let an external connector handle optional auth/session routes (e.g. OAuth callback).
	const connector = isHostConnectorConfigured() ? await getHostConnector() : null;
	if (connector?.handleRequest) {
		const handled = await connector.handleRequest(event.request, event.url);
		if (handled) {
			return applySecurityHeaders(handled, false);
		}
	}

	// Resolve reviewer ONCE per request and share via event.locals (eliminates 2x-3x duplicate auth lookups).
	const mockDev = isMockDevMode();
	event.locals.isMockDev = mockDev;
	const requiresAuth =
		!mockDev &&
		((isApiRoute && !isHealthRoute && !isAuditProjectRoute) || isHwProxyRoute);

	const shouldResolveReviewer = !isHealthRoute && !isAuditProjectRoute;
	const reviewer = shouldResolveReviewer ? await resolveReviewer(event.cookies) : null;
	event.locals.reviewer = reviewer;
	const resolvedUserId = reviewer?.userId ?? null;

	if (requiresAuth && !reviewer) {
		const isJson = isApiRoute || (event.request.headers.get('accept') || '').includes('application/json');
		return applySecurityHeaders(
			new Response(
				isJson ? JSON.stringify({ error: 'Authentication required' }) : 'Authentication required',
				{
					status: 401,
					headers: {
						'content-type': isJson ? 'application/json; charset=utf-8' : 'text/plain; charset=utf-8'
					}
				}
			),
			isHwViewerRoute
		);
	}

	const runResolved = () =>
		connector?.runWithRequestContext && resolvedUserId
			? connector.runWithRequestContext(resolvedUserId, async () => await resolve(event))
			: resolve(event);

	if (isHwViewerRoute) {
		const subPath = pathname === '/hw-viewer' ? '/' : pathname.slice('/hw-viewer'.length);
		const res = await proxyToHwViewer(event.request, subPath, search, {
			rewriteHtmlBase: !subPath.startsWith('/api/') && !subPath.startsWith('/assets/')
		});
		return applySecurityHeaders(res, true);
	}

	if (isHwProxyRoute) {
		const res = await proxyToHwViewer(event.request, pathname, search);
		return applySecurityHeaders(res, false);
	}

	const response = await runResolved();
	return applySecurityHeaders(response, false);
};
