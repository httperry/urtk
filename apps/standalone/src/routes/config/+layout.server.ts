import type { LayoutServerLoad } from './$types';
import { resolveReviewer } from '$lib/server/auth';
import { engineHealth } from '$lib/server/engine';
import { getEnvFilePath, listEnvStatuses } from '$lib/server/env-config';
import { getHwViewerStatusSnapshot } from '$lib/server/hw-viewer-sidecar';
import { getExternalModuleMetadata, loadExternalModules } from '$lib/server/modules';
import { getPriorityRule } from '$lib/server/queue-priority';
import { store } from '$lib/server/store';
import {
	checkHostHealth,
	isHostConnectorConfigured
} from '$lib/server/connector';
import {
	canManageProgramConfig,
	getResolvedYswsConfig,
	getYswsConfigOverride
} from '$lib/server/ysws-config-store';

export const load: LayoutServerLoad = async ({ cookies }) => {
	const dbConfigured = isHostConnectorConfigured();
	const usingMock = !dbConfigured && process.env.URTK_USE_MOCK === '1';
	await loadExternalModules();
	const [reviewer, health, rubricItems, engine, hwViewer, loadedModules] = await Promise.all([
		resolveReviewer(cookies),
		dbConfigured
			? checkHostHealth()
			: Promise.resolve({ configured: false, connected: false }),
		store.listRubric(),
		engineHealth(),
		getHwViewerStatusSnapshot(),
		getExternalModuleMetadata()
	]);

	const roles = reviewer?.roles ?? [];
	const isElevated = usingMock ? true : canManageProgramConfig(roles);

	const baseResolved = getResolvedYswsConfig();
	const resolvedTrackers = [...baseResolved.timeTrackers];
	const existingTrackerIds = new Set(resolvedTrackers.map((t) => t.id));
	let nextOrder = Math.max(0, ...resolvedTrackers.map((t) => t.order ?? 0)) + 10;
	for (const mod of loadedModules) {
		if (mod.kind === 'tracker' && mod.trackerId && !existingTrackerIds.has(mod.trackerId)) {
			existingTrackerIds.add(mod.trackerId);
			resolvedTrackers.push({
				id: mod.trackerId,
				label: mod.name,
				color: mod.color || '#3b82f6',
				capabilities: (mod.capabilities ?? []) as typeof baseResolved.timeTrackers[number]['capabilities'],
				visible: true,
				order: nextOrder,
				isCustom: true
			});
			nextOrder += 10;
		}
	}
	const resolved = { ...baseResolved, timeTrackers: resolvedTrackers };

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
		resolved,
		loadedModules,
		priorityRule: getPriorityRule(),
		rubricItems,
		envVars: isElevated ? listEnvStatuses() : [],
		envFile: getEnvFilePath()
	};
};
