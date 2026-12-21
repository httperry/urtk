import { json } from '@sveltejs/kit';
import { engineHealth } from '$lib/server/engine';
import type { RequestHandler } from './$types';

export const GET: RequestHandler = async () => {
	const engine = await engineHealth();
	return json({ ok: true, app: 'urtk-standalone', engine });
};
