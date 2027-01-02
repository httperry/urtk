import type { PageServerLoad } from './$types';
import { isHostConnectorConfigured } from '$lib/server/connector';
import { listEnvStatuses } from '$lib/server/env-config';
import { listModuleSummaries, loadExternalModules } from '$lib/server/modules';
import { canManageProgramConfig } from '$lib/server/ysws-config-store';

export const load: PageServerLoad = async ({ locals }) => {
	const dbConfigured = isHostConnectorConfigured();
	const usingMock = !dbConfigured && process.env.URTK_USE_MOCK === '1';
	const roles = locals.reviewer?.roles ?? [];
	const isElevated = usingMock ? true : canManageProgramConfig(roles);

	if (!isElevated) {
		return {
			section: 'modules' as const,
			sectionLabel: 'Modules',
			moduleSummaries: []
		};
	}

	await loadExternalModules();
	const envLookup = new Map(
		listEnvStatuses().map((row) => [
			row.key,
			{
				isSet: row.isSet,
				value: row.value,
				masked: row.masked,
				source: row.source
			}
		])
	);
	const moduleSummaries = await listModuleSummaries(envLookup);

	return {
		section: 'modules' as const,
		sectionLabel: 'Modules',
		moduleSummaries
	};
};
