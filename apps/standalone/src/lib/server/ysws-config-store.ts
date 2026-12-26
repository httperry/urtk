import { randomUUID } from 'node:crypto';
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

export function setYswsConfigOverride(
	override: YswsConfigOverride | null
): YswsConfig {
	ensureLoaded();
	savedOverride = override && Object.keys(override).length > 0 ? override : null;
	persist();
	return resolveYswsConfig(savedOverride ?? undefined);
}
