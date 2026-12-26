import { scoreQueueItem, sortQueueItems } from '$lib/queue-scoring';
import { resolveReviewer } from '$lib/server/auth';
import { canManageQueuePriority, getPriorityRule } from '$lib/server/queue-priority';
import { getYswsConfigOverride } from '$lib/server/ysws-config-store';
import { store } from '$lib/server/store';
import { checkHostHealth } from '$lib/server/connector';
import type { PageServerLoad } from './$types';

const ELEVATED_ROLES = new Set([
	'second_pass',
	'2nd_pass',
	'poc',
	'organizer',
	'organiser',
	'lead',
	'admin'
]);

export const load: PageServerLoad = async ({ cookies }) => {
	const [rawItems, dbHealth, reviewer] = await Promise.all([
		store.listQueue(),
		checkHostHealth(),
		resolveReviewer(cookies)
	]);
	const usingMock = !dbHealth.configured && process.env.URTK_USE_MOCK === '1';
	const priorityRule = getPriorityRule();
	const roles = reviewer?.roles ?? [];
	const isElevated = usingMock || roles.some((r) => ELEVATED_ROLES.has(r.toLowerCase()));
	const viewer = reviewer
		? { slackId: reviewer.slackId, userId: reviewer.userId, name: reviewer.name }
		: undefined;
	const rawSecondPass = isElevated ? await store.listQueue('second_pass') : [];
	const firstPassRaw = rawItems.filter(
		(item) => item.stage !== 'second_pass' && item.stage !== 'decided'
	);
	const prepared = sortQueueItems(
		firstPassRaw.map((item) => scoreQueueItem(item, priorityRule, Date.now(), viewer)),
		'smart',
		priorityRule
	);
	const secondPassItems = sortQueueItems(
		rawSecondPass.map((item) => scoreQueueItem(item, priorityRule, Date.now(), viewer)),
		'smart',
		priorityRule
	);
	return {
		items: prepared,
		secondPassItems,
		isElevated,
		priorityRule,
		roles,
		viewer,
		reviewerName: reviewer?.name,
		reviewerAvatarUrl: reviewer?.avatarUrl,
		authSource: reviewer?.source ?? null,
		canManagePriority: canManageQueuePriority(roles),
		yswsConfig: getYswsConfigOverride() ?? undefined,
		database: dbHealth,
		usingMock
	};
};
