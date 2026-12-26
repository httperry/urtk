import { json } from '@sveltejs/kit';
import { isMockDevMode, resolveReviewer } from '$lib/server/auth';
import { engineProxy } from '$lib/server/engine';
import type { RequestHandler } from './$types';

const ALLOWED_PATHS = new Set([
	'repos/inspect',
	'repos/blob',
	'repos/diff',
	'repos/prechecks',
	'hardware/bom',
	'hardware/drc',
	'mcp'
]);

export const POST: RequestHandler = async ({ params, request, cookies }) => {
	if (!isMockDevMode()) {
		const reviewer = await resolveReviewer(cookies);
		if (!reviewer) return json({ error: 'Authentication required' }, { status: 401 });
	}
	if (!ALLOWED_PATHS.has(params.path)) {
		return json({ error: 'Disallowed engine path' }, { status: 404 });
	}
	let body: unknown;
	try {
		body = await request.json();
	} catch {
		return json({ error: 'Invalid JSON body' }, { status: 400 });
	}
	try {
		const res = await engineProxy(params.path, body);
		const text = await res.text();
		return new Response(text, {
			status: res.status,
			headers: { 'content-type': res.headers.get('content-type') ?? 'application/json' }
		});
	} catch (err) {
		console.error('[api/engine] proxy error', params.path, err);
		return json({ error: 'Engine unavailable' }, { status: 502 });
	}
};
