import type { PageServerLoad } from './$types';
import { checkHostHealth, isHostConnectorConfigured } from '$lib/server/connector';
import { engineHealth } from '$lib/server/engine';
import { listEnvStatuses } from '$lib/server/env-config';
import { getHwViewerStatusSnapshot } from '$lib/server/hw-viewer-sidecar';
import {
	getExternalModuleMetadata,
	listModuleSummaries,
	loadExternalModules,
	type ExternalModuleSummary
} from '$lib/server/modules';
import {
	ensureSetupPasswordAnnounced,
	isSetupCompleted,
	isSetupUnlocked
} from '$lib/server/setup-password';
import { store } from '$lib/server/store';
import {
	canManageProgramConfig,
	getResolvedYswsConfig,
	getYswsConfigOverrideForSsr
} from '$lib/server/ysws-config-store';

export const load: PageServerLoad = async ({ locals, cookies }) => {
	const reviewer = locals.reviewer;
	const roles = reviewer?.roles ?? [];
	const dbConfigured = isHostConnectorConfigured();
	const usingMock = !dbConfigured && process.env.URTK_USE_MOCK === '1';
	const isElevated = locals.isMockDev || usingMock || canManageProgramConfig(roles);

	const resolved = getResolvedYswsConfig();
	const ssrOverride = getYswsConfigOverrideForSsr();
	const onboardingCompleted = isSetupCompleted();
	if (!onboardingCompleted) {
		ensureSetupPasswordAnnounced();
	}
	const setupUnlocked = onboardingCompleted || isSetupUnlocked(cookies);

	const branding = {
		...resolved.branding,
		...(ssrOverride?.branding ?? {})
	};

	if (!isElevated || !setupUnlocked) {
		return {
			isElevated,
			setupUnlocked,
			requiresSetupPassword: isElevated && !onboardingCompleted && !setupUnlocked,
			usingMock,
			reviewerName: reviewer?.name ?? 'Reviewer',
			reviewerAvatarUrl: reviewer?.avatarUrl ?? null,
			branding,
			onboardingCompleted,
			database: { configured: dbConfigured, connected: false, error: undefined },
			engine: { ok: false },
			hwViewer: { ok: false, mode: 'disabled' as const, reason: undefined },
			loadedModules: [] as Array<{ id: string; name: string; kind: string }>,
			configurableModules: [] as ExternalModuleSummary[],
			gitAuth: {
				mode: 'none' as 'app' | 'pat' | 'none',
				appClientId: '',
				appId: '',
				appInstallationId: '',
				hasAppPrivateKey: false,
				hasPat: false,
				hasGitlabToken: false,
				hasCodebergToken: false
			},
			rubricItems: [],
			initialConfig: null
		};
	}

	const envStatuses = listEnvStatuses();
	const envByKey = new Map(envStatuses.map((e) => [e.key, e]));
	const envLookup = new Map(
		envStatuses.map((e) => [
			e.key,
			{ isSet: e.isSet, value: e.value, masked: e.masked, source: e.source }
		])
	);
	const appClientId = envByKey.get('GITHUB_APP_CLIENT_ID')?.value ?? '';
	const appId = envByKey.get('GITHUB_APP_ID')?.value ?? '';
	const appInstallationId = envByKey.get('GITHUB_APP_INSTALLATION_ID')?.value ?? '';
	const appKeyPath = envByKey.get('GITHUB_APP_PRIVATE_KEY_PATH')?.value ?? '';
	const hasAppPrivateKey = Boolean(appKeyPath || envByKey.get('GITHUB_APP_PRIVATE_KEY')?.isSet);
	const hasPat = Boolean(envByKey.get('GITHUB_TOKEN')?.isSet);
	const hasGitlabToken = Boolean(envByKey.get('GITLAB_TOKEN')?.isSet);
	const hasCodebergToken = Boolean(envByKey.get('CODEBERG_TOKEN')?.isSet);
	const gitAuthMode: 'app' | 'pat' | 'none' =
		(appClientId || appId) && appInstallationId && (appKeyPath || hasAppPrivateKey)
			? 'app'
			: hasPat
				? 'pat'
				: 'none';

	const [, dbHealth, engine, hwViewer, loadedModules, allSummaries, rubricItems] = await Promise.all([
		loadExternalModules(),
		dbConfigured
			? checkHostHealth()
			: Promise.resolve({ configured: false, connected: false, error: undefined }),
		engineHealth(),
		getHwViewerStatusSnapshot(),
		getExternalModuleMetadata(),
		listModuleSummaries(envLookup),
		Promise.resolve(store.listRubric())
	]);
	const configurableModules = allSummaries.filter((m) => m.hasSetup && m.setup);

	return {
		isElevated: true,
		setupUnlocked: true,
		requiresSetupPassword: false,
		usingMock,
		reviewerName: reviewer?.name ?? 'You',
		reviewerAvatarUrl: reviewer?.avatarUrl ?? null,
		branding,
		onboardingCompleted,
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
		configurableModules,
		gitAuth: {
			mode: gitAuthMode,
			appClientId,
			appId,
			appInstallationId,
			hasAppPrivateKey,
			hasPat,
			hasGitlabToken,
			hasCodebergToken
		},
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
