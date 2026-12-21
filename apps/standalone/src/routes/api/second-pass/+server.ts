import { json } from '@sveltejs/kit';
import { store } from '$lib/server/store';
import type { RequestHandler } from './$types';

export const GET: RequestHandler = async () => {
	const items = await store.listQueue('second_pass');
	return json({ items });
};
