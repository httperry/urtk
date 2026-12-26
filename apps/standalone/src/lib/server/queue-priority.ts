import { randomUUID } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, renameSync, unlinkSync, writeFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { getActivePriorityRule, type PriorityFilterRule } from '../queue-scoring';

const PRIVILEGED_ROLES = new Set([
	'admin',
	'team',
	'fraud',
	'lead',
	'organiser',
	'organizer',
	'poc',
	'second_pass'
]);

let loaded = false;
let loadedPath: string | null = null;
let activePriorityRule: PriorityFilterRule | null = null;

function getStatePath(): string {
	return resolve(process.env.URTK_PRIORITY_STATE_PATH || '.urtk-queue-priority.json');
}

function ensureLoaded() {
	const statePath = getStatePath();
	if (loaded && loadedPath === statePath) return;
	if (!existsSync(statePath)) {
		activePriorityRule = null;
		loaded = true;
		loadedPath = statePath;
		return;
	}
	try {
		const parsed = JSON.parse(readFileSync(statePath, 'utf8')) as PriorityFilterRule | null;
		activePriorityRule = getActivePriorityRule(parsed);
		loaded = true;
		loadedPath = statePath;
	} catch (err) {
		console.error('[queue-priority] failed to load priority state', err);
		activePriorityRule = null;
	}
}

function persist() {
	const statePath = getStatePath();
	const tmpPath = `${statePath}.tmp-${process.pid}-${randomUUID()}`;
	try {
		mkdirSync(dirname(statePath), { recursive: true });
		writeFileSync(tmpPath, JSON.stringify(activePriorityRule, null, 2), 'utf8');
		renameSync(tmpPath, statePath);
	} catch (err) {
		console.error('[queue-priority] failed to persist priority state', err);
		try {
			if (existsSync(tmpPath)) unlinkSync(tmpPath);
		} catch {
			// ignore cleanup error
		}
	}
}

export function getPriorityRule(): PriorityFilterRule | null {
	ensureLoaded();
	const active = getActivePriorityRule(activePriorityRule);
	if (activePriorityRule && !active) {
		activePriorityRule = null;
		persist();
	}
	return active;
}

export function setPriorityRule(rule: PriorityFilterRule | null): PriorityFilterRule | null {
	ensureLoaded();
	activePriorityRule = getActivePriorityRule(rule);
	persist();
	return activePriorityRule;
}

export function canManageQueuePriority(roles: string[]): boolean {
	if (process.env.NODE_ENV !== 'production' && process.env.URTK_PRIORITY_ROLE_OVERRIDE === '1') {
		return true;
	}
	return roles.some((r) => PRIVILEGED_ROLES.has(r.trim().toLowerCase()));
}
