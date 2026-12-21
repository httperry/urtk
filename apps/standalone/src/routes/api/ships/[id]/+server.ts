import { json } from '@sveltejs/kit';
import { store } from '$lib/server/store';
import type { RequestHandler } from './$types';

export const GET: RequestHandler = async ({ params }) => {
	const data = await store.getShip(params.id);
	if (!data) return json({ error: 'Ship not found' }, { status: 404 });
	return json(data);
};
