import type { PageServerLoad } from './$types';
import { checkHostHealth, isHostConnectorConfigured } from '$lib/server/connector';
import { engineHealth } from '$lib/server/engine';
import { getHwViewerStatusSnapshot } from '$lib/server/hw-viewer-sidecar';
import { getExternalModuleMetadata, loadExternalModules } from '$lib/server/modules';
import { store } from '$lib/server/store';
import {
	canManageProgramConfig,
	getResolvedYswsConfig,
	getYswsConfigOverrideForSsr
} from '$lib/server/ysws-config-store';

export const load: PageServerLoad = async ({ locals }) => {
	const reviewer = locals.reviewer;
	const roles = reviewer?.roles ?? [];
	const dbConfigured = isHostConnectorConfigured();
	const usingMock = !dbConfigured && process.env.URTK_USE_MOCK === '1';
	const isElevated = locals.isMockDev || usingMock || canManageProgramConfig(roles);

	const resolved = getResolvedYswsConfig();
	const ssrOverride = getYswsConfigOverrideForSsr();

	const branding = {
		...resolved.branding,
		...(ssrOverride?.branding ?? {})
	};

	if (!isElevated) {
		return {
			isElevated: false,
			usingMock,
			reviewerName: reviewer?.name ?? 'Reviewer',
			reviewerAvatarUrl: reviewer?.avatarUrl ?? null,
			branding,
			onboardingCompleted: Boolean(resolved.onboarding?.completed),
			database: { configured: dbConfigured, connected: false, error: undefined },
			engine: { ok: false },
			hwViewer: { ok: false, mode: 'disabled' as const, reason: undefined },
			loadedModules: [] as Array<{ id: string; name: string; kind: string }>,
			rubricItems: [],
			initialConfig: null
		};
	}

	const [, dbHealth, engine, hwViewer, loadedModules, rubricItems] = await Promise.all([
		loadExternalModules(),
		dbConfigured
			? checkHostHealth()
			: Promise.resolve({ configured: false, connected: false, error: undefined }),
		engineHealth(),
		getHwViewerStatusSnapshot(),
		getExternalModuleMetadata(),
		Promise.resolve(store.listRubric())
	]);

	return {
		isElevated: true,
		usingMock,
		reviewerName: reviewer?.name ?? 'You',
		reviewerAvatarUrl: reviewer?.avatarUrl ?? null,
		branding,
		onboardingCompleted: Boolean(resolved.onboarding?.completed),
		database: {
			configured: dbHealth.configured,
			connected: dbHealth.connected,
			error: dbHealth.error
		},
		engine: {
			ok: engine.ok
		},
		hwViewer: {
			ok: hwViewer.ok,
			mode: hwViewer.mode,
			reason: hwViewer.reason
		},
		loadedModules: loadedModules.map((m) => ({
			id: m.id,
			name: m.name,
			kind: m.kind
		})),
		rubricItems,
		initialConfig: {
			id: resolved.id,
			name: resolved.name,
			brandingMode: resolved.branding.mode,
			brandingName: resolved.branding.name,
			iconUrl: ssrOverride?.branding?.iconDataUrl ?? resolved.branding.iconDataUrl ?? '',
			wordmarkUrl: ssrOverride?.branding?.wordmarkDataUrl ?? resolved.branding.wordmarkDataUrl ?? '',
			preventSelfReview: resolved.review.preventSelfReview,
			showExpressQueue: resolved.queue.showExpressQueue,
			showDateGroups: resolved.queue.showDateGroups,
			onboardingEnabled: resolved.onboarding?.enabled ?? true,
			onboardingAllowSkip: resolved.onboarding?.allowSkip ?? true,
			reviewerSteps: ssrOverride?.onboarding?.reviewerSteps ?? resolved.onboarding?.reviewerSteps ?? [],
			onboarding: ssrOverride?.onboarding ?? resolved.onboarding ?? null,
			override: ssrOverride ?? null
		}
	};
};
