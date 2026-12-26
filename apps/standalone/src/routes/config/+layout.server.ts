import type { LayoutServerLoad } from './$types';
import { resolveReviewer } from '$lib/server/auth';
import { engineHealth } from '$lib/server/engine';
import { getEnvFilePath, listEnvStatuses } from '$lib/server/env-config';
import { getHwViewerStatusSnapshot } from '$lib/server/hw-viewer-sidecar';
import { getPriorityRule } from '$lib/server/queue-priority';
import { store } from '$lib/server/store';
import {
	checkhostHealth,
	ishostConfigured
} from '$lib/server/host';
import {
	canManageProgramConfig,
	getResolvedYswsConfig,
	getYswsConfigOverride
} from '$lib/server/ysws-config-store';

export const load: LayoutServerLoad = async ({ cookies }) => {
	const dbConfigured = ishostConfigured();
	const usingMock = !dbConfigured && process.env.URTK_USE_MOCK === '1';
	const [reviewer, health, rubricItems, engine, hwViewer] = await Promise.all([
		resolveReviewer(cookies),
		dbConfigured
			? checkhostHealth()
			: Promise.resolve({ configured: false, connected: false }),
		store.listRubric(),
		engineHealth(),
		getHwViewerStatusSnapshot()
	]);

	const roles = reviewer?.roles ?? [];
	const isElevated = usingMock ? true : canManageProgramConfig(roles);

	return {
		usingMock,
		database: {
			configured: health.configured,
			connected: health.connected
		},
		engine: {
			ok: engine.ok,
			service: engine.service ?? null,
			version: engine.version ?? null
		},
		hwViewer,
		auditEnabled: Boolean((process.env.URTK_AUDIT_API_KEY || '').trim()),
		user: {
			name: reviewer?.name || 'You',
			avatarUrl: reviewer?.avatarUrl ?? null,
			roles,
			isElevated
		},
		override: getYswsConfigOverride(),
		resolved: getResolvedYswsConfig(),
		priorityRule: getPriorityRule(),
		rubricItems,
		envVars: isElevated ? listEnvStatuses() : [],
		envFile: getEnvFilePath()
	};
};
