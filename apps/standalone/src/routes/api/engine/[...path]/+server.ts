import { json } from '@sveltejs/kit';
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

export const POST: RequestHandler = async ({ params, request }) => {
	if (!ALLOWED_PATHS.has(params.path)) {
		return json({ error: `Disallowed engine path: ${params.path}` }, { status: 404 });
	}
	try {
		const body = await request.json();
		const res = await engineProxy(params.path, body);
		const text = await res.text();
		return new Response(text, {
			status: res.status,
			headers: { 'content-type': res.headers.get('content-type') ?? 'application/json' }
		});
	} catch (err) {
		return json(
			{ error: err instanceof Error ? err.message : 'Engine unreachable' },
			{ status: 502 }
		);
	}
};
