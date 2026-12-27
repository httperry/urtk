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

export const load: LayoutServerLoad = async ({ locals }) => {
	const usingLiveDb = isHostConnectorConfigured();
	const usingMock = !usingLiveDb && process.env.URTK_USE_MOCK === '1';

	const database = usingLiveDb
		? await checkHostHealth()
		: { configured: false, connected: false, error: undefined };
	const reviewer = locals.reviewer;

	const roles = reviewer?.roles ?? [];
	const isElevated = roles.some((r) => ELEVATED_ROLES.has(r.toLowerCase()));

	const fullName = reviewer?.name ?? (usingMock ? 'You' : 'Reviewer');
	const rawUsername = reviewer?.username?.trim();
	const slackUsername = rawUsername
		? rawUsername.startsWith('@')
			? rawUsername
			: `@${rawUsername}`
		: reviewer?.name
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
