import type { LayoutServerLoad } from './$types';
import { resolveReviewer } from '$lib/server/auth';
import {
	checkHostHealth,
	isHostConnectorConfigured
} from '$lib/server/connector';

export const load: LayoutServerLoad = async ({ cookies }) => {
	const dbConfigured = isHostConnectorConfigured();
	const usingMock = !dbConfigured && process.env.URTK_USE_MOCK === '1';
	const [reviewer, health] = await Promise.all([
		resolveReviewer(cookies),
		dbConfigured ? checkHostHealth() : Promise.resolve({ configured: false, connected: false })
	]);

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
