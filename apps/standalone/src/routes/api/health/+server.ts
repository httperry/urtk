import { json } from '@sveltejs/kit';
import { engineHealth } from '$lib/server/engine';
import { checkHostHealth } from '$lib/server/connector';
import type { RequestHandler } from './$types';

export const GET: RequestHandler = async () => {
	const [engine, database] = await Promise.all([engineHealth(), checkHostHealth()]);
	return json(
		{
			ok: true,
			app: 'urtk-standalone',
			engine: { ok: engine.ok },
			database: {
				configured: database.configured,
				connected: database.connected
			}
		},
		{ headers: { 'Cache-Control': 'public, max-age=10' } }
	);
};
