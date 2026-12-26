import { resolveReviewer } from '$lib/server/auth';
import { checkHostHealth, isHostConnectorConfigured } from '$lib/server/connector';
import type { LayoutServerLoad } from './$types';

const ELEVATED_ROLES = new Set([
	'second_pass',
	'2nd_pass',
	'poc',
	'organizer',
	'organiser',
	'lead',
	'admin'
]);

export const load: LayoutServerLoad = async ({ cookies }) => {
	const usingLiveDb = isHostConnectorConfigured();
	const usingMock = !usingLiveDb && process.env.URTK_USE_MOCK === '1';

	const [database, reviewer] = await Promise.all([
		usingLiveDb
			? checkHostHealth()
			: Promise.resolve({ configured: false, connected: false, error: undefined }),
		resolveReviewer(cookies)
	]);

	const roles = reviewer?.roles ?? [];
	const isElevated = roles.some((r) => ELEVATED_ROLES.has(r.toLowerCase()));

	const fullName = reviewer?.name ?? (usingMock ? 'You' : 'Reviewer');
	const slackUsername = reviewer?.name
		? `@${reviewer.name.toLowerCase().replace(/[^a-z0-9]+/g, '.').replace(/^\.+|\.+$/g, '')}`
		: '@reviewer';

	return {
		usingMock,
		database,
		user: {
			name: fullName,
			username: slackUsername,
			avatarUrl: reviewer?.avatarUrl,
			userId: reviewer?.userId ?? null,
			roles,
			source: reviewer?.source ?? 'env',
			isElevated
		}
	};
};
