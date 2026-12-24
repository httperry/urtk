import { scoreQueueItem, sortQueueItems } from '$lib/queue-scoring';
import { resolveReviewer } from '$lib/server/auth';
import { canManageQueuePriority, getPriorityRule } from '$lib/server/queue-priority';
import { store } from '$lib/server/store';
import { checkhostHealth } from '$lib/server/host';
import type { PageServerLoad } from './$types';

export const load: PageServerLoad = async ({ cookies }) => {
	const [rawItems, dbHealth, reviewer] = await Promise.all([
		store.listQueue(),
		checkhostHealth(),
		resolveReviewer(cookies)
	]);
	const priorityRule = getPriorityRule();
	const roles = reviewer?.roles ?? [];
	const viewer = reviewer
		? { slackId: reviewer.slackId, userId: reviewer.userId, name: reviewer.name }
		: undefined;
	const prepared = sortQueueItems(
		rawItems.map((item) => scoreQueueItem(item, priorityRule, Date.now(), viewer)),
		'smart',
		priorityRule
	);
	return {
		items: prepared,
		priorityRule,
		roles,
		viewer,
		reviewerName: reviewer?.name,
		reviewerAvatarUrl: reviewer?.avatarUrl,
		authSource: reviewer?.source ?? null,
		canManagePriority: canManageQueuePriority(roles),
		database: dbHealth,
		usingMock: !dbHealth.configured && process.env.URTK_USE_MOCK === '1'
	};
};
