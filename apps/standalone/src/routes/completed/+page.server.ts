import { loadCompletedReviews } from '$lib/server/completed';
import { checkHostHealth, isHostConnectorConfigured } from '$lib/server/connector';
import { getYswsConfigOverrideForSsr } from '$lib/server/ysws-config-store';
import type { PageServerLoad } from './$types';

export const load: PageServerLoad = async ({ locals }) => {
	const reviewer = locals.reviewer;
	const dbConfigured = isHostConnectorConfigured();
	const usingMock = !dbConfigured && process.env.URTK_USE_MOCK === '1';

	// Stream completed reviews & health unawaited so shell + skeleton flush immediately (<10ms local TTFB).
	const streamedCompleted = Promise.all([loadCompletedReviews(), checkHostHealth()]).then(
		([result, dbHealth]) => ({
			items: result.items,
			completedError: result.error ?? null,
			source: result.source,
			database: dbHealth
		})
	);

	return {
		streamedCompleted,
		reviewerName: reviewer?.name,
		reviewerAvatarUrl: reviewer?.avatarUrl,
		yswsConfig: getYswsConfigOverrideForSsr(),
		databaseConfigured: dbConfigured,
		usingMock
	};
};
