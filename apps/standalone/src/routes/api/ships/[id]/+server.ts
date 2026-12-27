import { json } from '@sveltejs/kit';
import { jsonWithEtag } from '$lib/server/http-cache';
import { store } from '$lib/server/store';
import type { RequestHandler } from './$types';

export const GET: RequestHandler = async ({ params, request }) => {
	const data = await store.getShip(params.id);
	if (!data) return json({ error: 'Ship not found' }, { status: 404 });
	return jsonWithEtag(request, data);
};
