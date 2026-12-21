import { json } from '@sveltejs/kit';
import { store } from '$lib/server/store';
import type { RequestHandler } from './$types';

export const GET: RequestHandler = async ({ params }) => {
	const data = await store.getShip(params.id);
	if (!data) return json({ error: 'Ship not found' }, { status: 404 });
	return json({ flags: data.flags });
};

export const POST: RequestHandler = async ({ params, request }) => {
	const body = await request.json();
	if (!body?.kind || !body?.summary) {
		return json({ error: 'kind and summary are required' }, { status: 400 });
	}
	const flag = await store.addFlag(params.id, {
		source: body.source ?? 'reviewer',
		kind: body.kind,
		severity: body.severity ?? 'warn',
		summary: body.summary,
		details: body.details
	});
	if (!flag) return json({ error: 'Ship not found' }, { status: 404 });
	return json({ flag }, { status: 201 });
};

export const PATCH: RequestHandler = async ({ params, request }) => {
	const body = await request.json();
	if (!body?.flagId) return json({ error: 'flagId is required' }, { status: 400 });
	const ok = await store.resolveFlag(params.id, body.flagId);
	if (!ok) return json({ error: 'Flag not found' }, { status: 404 });
	return json({ ok: true });
};
