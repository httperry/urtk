import { createHash, randomUUID } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, renameSync, unlinkSync, writeFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import {
	resolveYswsConfig,
	type YswsConfig,
	type YswsConfigOverride
} from '$lib/ysws-config';

const ELEVATED_CONFIG_ROLES = new Set([
	'second_pass',
	'2nd_pass',
	'poc',
	'organizer',
	'organiser',
	'lead',
	'admin'
]);

let loaded = false;
let loadedPath: string | null = null;
let savedOverride: YswsConfigOverride | null = null;

function getConfigStatePath(): string {
	return resolve(process.env.URTK_CONFIG_STATE_PATH || '.urtk-ysws-config.json');
}

function ensureLoaded() {
	const statePath = getConfigStatePath();
	if (loaded && loadedPath === statePath) return;
	if (!existsSync(statePath)) {
		savedOverride = null;
		loaded = true;
		loadedPath = statePath;
		return;
	}
	try {
		const parsed = JSON.parse(readFileSync(statePath, 'utf8'));
		if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
			savedOverride = parsed as YswsConfigOverride;
		} else {
			savedOverride = null;
		}
		loaded = true;
		loadedPath = statePath;
	} catch (err) {
		console.error('[ysws-config-store] failed to load config state', err);
		savedOverride = null;
	}
}

function persist() {
	const statePath = getConfigStatePath();
	const tmpPath = `${statePath}.tmp-${process.pid}-${randomUUID()}`;
	try {
		mkdirSync(dirname(statePath), { recursive: true });
		writeFileSync(tmpPath, JSON.stringify(savedOverride ?? {}, null, 2), 'utf8');
		renameSync(tmpPath, statePath);
	} catch (err) {
		console.error('[ysws-config-store] failed to persist config state', err);
		try {
			if (existsSync(tmpPath)) unlinkSync(tmpPath);
		} catch {
			// ignore cleanup error
		}
	}
}

export function canManageProgramConfig(roles: string[]): boolean {
	if (process.env.NODE_ENV !== 'production' && process.env.URTK_PRIORITY_ROLE_OVERRIDE === '1') {
		return true;
	}
	return roles.some((r) => ELEVATED_CONFIG_ROLES.has(r.trim().toLowerCase()));
}

export function getYswsConfigOverride(): YswsConfigOverride | null {
	ensureLoaded();
	return savedOverride;
}

export function getResolvedYswsConfig(): YswsConfig {
	ensureLoaded();
	return resolveYswsConfig(savedOverride ?? undefined);
}

function assetUrlIfData(kind: string, raw?: string): string | undefined {
	if (!raw) return undefined;
	if (raw.startsWith('data:')) {
		const ver = createHash('sha256').update(raw).digest('base64url').slice(0, 10);
		return `/api/config/asset/${encodeURIComponent(kind)}?v=${ver}`;
	}
	return raw;
}

/**
 * Returns onboarding metadata with inline uploaded tour images replaced by
 * immutable cached `/api/config/asset/tour-<id>` URLs so SSR stays lightweight.
 */
export function getOnboardingForSsr(): YswsConfig['onboarding'] {
	const { onboarding } = getResolvedYswsConfig();
	if (!onboarding) return undefined;
	return {
		...(onboarding.completed !== undefined ? { completed: onboarding.completed } : {}),
		...(onboarding.completedAt ? { completedAt: onboarding.completedAt } : {}),
		enabled: onboarding.enabled ?? true,
		allowSkip: onboarding.allowSkip ?? true,
		...(Array.isArray(onboarding.reviewerSteps)
			? {
					reviewerSteps: onboarding.reviewerSteps.map((step) => ({
						...step,
						imageUrl: assetUrlIfData(`tour-${step.id}`, step.imageUrl)
					}))
				}
			: {})
	};
}

/**
 * Returns branding metadata stripped of multi-hundred-KB inline base64 payloads.
 * Uploaded icons, wordmarks, and fonts are served via immutable cached asset routes.
 */
export function getBrandingForSsr(): YswsConfig['branding'] {
	const { branding } = getResolvedYswsConfig();
	return {
		mode: branding.mode,
		name: branding.name,
		iconDataUrl: assetUrlIfData('icon', branding.iconDataUrl),
		wordmarkDataUrl: assetUrlIfData('wordmark', branding.wordmarkDataUrl),
		fontFamily: branding.fontFamily,
		fontDataUrl: assetUrlIfData('font', branding.fontDataUrl)
	};
}

export function getYswsConfigOverrideForSsr(): YswsConfigOverride | undefined {
	ensureLoaded();
	if (!savedOverride) return undefined;
	const onboarding = getOnboardingForSsr();
	return {
		...savedOverride,
		branding: getBrandingForSsr(),
		...(onboarding ? { onboarding } : {})
	};
}

export function setYswsConfigOverride(
	override: YswsConfigOverride | null
): YswsConfig {
	ensureLoaded();
	savedOverride = override && Object.keys(override).length > 0 ? override : null;
	persist();
	return resolveYswsConfig(savedOverride ?? undefined);
}
