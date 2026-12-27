import type { LayoutServerLoad } from './$types';
import {
	checkHostHealth,
	isHostConnectorConfigured
} from '$lib/server/connector';

export const load: LayoutServerLoad = async ({ locals }) => {
	const dbConfigured = isHostConnectorConfigured();
	const usingMock = !dbConfigured && process.env.URTK_USE_MOCK === '1';
	const reviewer = locals.reviewer;
	const health = dbConfigured ? await checkHostHealth() : { configured: false, connected: false };

	const name = reviewer?.name || 'You';
	const avatarUrl = reviewer?.avatarUrl ?? null;

	return {
		usingMock,
		database: {
			configured: health.configured,
			connected: health.connected
		},
		user: {
			name,
			avatarUrl
		}
	};
};
