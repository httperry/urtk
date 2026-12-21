import { error } from '@sveltejs/kit';
import { store } from '$lib/server/store';
import type { PageServerLoad } from './$types';

export const load: PageServerLoad = async ({ params }) => {
	const found = await store.getShip(params.ship);
	if (!found) error(404, 'Ship not found');
	return { shipId: params.ship };
};
