import { scoreQueueItem, sortQueueItems } from '$lib/queue-scoring';
import { canManageQueuePriority, getPriorityRule } from '$lib/server/queue-priority';
import { getYswsConfigOverrideForSsr } from '$lib/server/ysws-config-store';
import { store } from '$lib/server/store';
import { checkHostHealth, isHostConnectorConfigured } from '$lib/server/connector';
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

export const load: PageServerLoad = async ({ locals }) => {
	const reviewer = locals.reviewer;
	const dbConfigured = isHostConnectorConfigured();
	const usingMock = !dbConfigured && process.env.URTK_USE_MOCK === '1';
	const priorityRule = getPriorityRule();
	const roles = reviewer?.roles ?? [];
	const isElevated = usingMock || roles.some((r) => ELEVATED_ROLES.has(r.toLowerCase()));
	const viewer = reviewer
		? { slackId: reviewer.slackId, userId: reviewer.userId, name: reviewer.name }
		: undefined;

	// Stream queue items & health check unawaited so shell + skeleton flush immediately (<10ms local TTFB).
	const dbHealthPromise = checkHostHealth();
	const streamedQueue = Promise.all([store.listQueue(), dbHealthPromise]).then(
		([rawItems, dbHealth]) => {
			const now = Date.now();
			const firstPassRaw = rawItems.filter(
				(item) => item.stage !== 'second_pass' && item.stage !== 'decided'
			);
			const rawSecondPass = isElevated
				? rawItems.filter((item) => item.stage === 'second_pass')
				: [];
			return {
				items: sortQueueItems(
					firstPassRaw.map((item) => scoreQueueItem(item, priorityRule, now, viewer)),
					'smart',
					priorityRule
				),
				secondPassItems: sortQueueItems(
					rawSecondPass.map((item) => scoreQueueItem(item, priorityRule, now, viewer)),
					'smart',
					priorityRule
				),
				database: dbHealth
			};
		}
	);

	return {
		streamedQueue,
		isElevated,
		priorityRule,
		roles,
		viewer,
		reviewerName: reviewer?.name,
		reviewerAvatarUrl: reviewer?.avatarUrl,
		authSource: reviewer?.source ?? null,
		canManagePriority: canManageQueuePriority(roles),
		yswsConfig: getYswsConfigOverrideForSsr(),
		databaseConfigured: dbConfigured,
		usingMock
	};
};
