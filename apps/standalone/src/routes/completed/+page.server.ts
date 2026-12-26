import { resolveReviewer } from '$lib/server/auth';
import { loadCompletedReviews } from '$lib/server/completed';
import { checkhostHealth } from '$lib/server/host';
import { getYswsConfigOverride } from '$lib/server/ysws-config-store';
import type { PageServerLoad } from './$types';

export const load: PageServerLoad = async ({ cookies }) => {
	const [result, dbHealth, reviewer] = await Promise.all([
		loadCompletedReviews(),
		checkhostHealth(),
		resolveReviewer(cookies)
	]);

	return {
		items: result.items,
		completedError: result.error ?? null,
		source: result.source,
		reviewerName: reviewer?.name,
		reviewerAvatarUrl: reviewer?.avatarUrl,
		yswsConfig: getYswsConfigOverride() ?? undefined,
		database: dbHealth,
		usingMock: result.source === 'mock'
	};
};
