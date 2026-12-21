import { json } from '@sveltejs/kit';
import { store } from '$lib/server/store';
import type { RequestHandler } from './$types';

export const POST: RequestHandler = async ({ params, request }) => {
	const body = await request.json();
	if (!body?.rubricId || typeof body?.passed !== 'boolean') {
		return json({ error: 'rubricId and passed (boolean) are required' }, { status: 400 });
	}
	const ok = await store.saveCheck(params.id, body.rubricId, body.passed, body.note);
	if (!ok) return json({ error: 'Ship not found' }, { status: 404 });
	return json({ ok: true });
};
