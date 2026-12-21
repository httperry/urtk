import { json } from '@sveltejs/kit';
import { store } from '$lib/server/store';
import type { RequestHandler } from './$types';

export const GET: RequestHandler = async ({ url }) => {
	const stage = url.searchParams.get('stage') ?? undefined;
	const items = await store.listQueue(stage);
	return json({ items });
};

export const POST: RequestHandler = async ({ request }) => {
	const body = await request.json();
	if (!body?.projectName || !body?.makerName || !body?.repoUrl || !body?.kind) {
		return json(
			{ error: 'projectName, makerName, kind, and repoUrl are required' },
			{ status: 400 }
		);
	}
	const ship = await store.ingestShip(body);
	return json({ ship }, { status: 201 });
};
