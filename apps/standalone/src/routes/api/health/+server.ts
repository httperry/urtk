import { json } from '@sveltejs/kit';
import { engineHealth } from '$lib/server/engine';
import { checkhostHealth } from '$lib/server/host';
import type { RequestHandler } from './$types';

export const GET: RequestHandler = async () => {
	const [engine, database] = await Promise.all([engineHealth(), checkhostHealth()]);
	return json({
		ok: true,
		app: 'urtk-standalone',
		engine: { ok: engine.ok },
		database: {
			configured: database.configured,
			connected: database.connected
		}
	});
};
