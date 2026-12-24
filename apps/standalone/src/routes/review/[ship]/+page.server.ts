import { error } from '@sveltejs/kit';
import { resolveReviewer } from '$lib/server/auth';
import { store } from '$lib/server/store';
import type { PageServerLoad } from './$types';

export const load: PageServerLoad = async ({ params, cookies }) => {
	const [found, reviewer] = await Promise.all([store.getShip(params.ship), resolveReviewer(cookies)]);
	if (!found) error(404, 'Ship not found');
	return {
		shipId: params.ship,
		reviewerName: reviewer?.name ?? 'You',
		reviewerAvatarUrl: reviewer?.avatarUrl
	};
};
