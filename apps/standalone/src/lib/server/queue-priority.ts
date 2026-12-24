import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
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

const STATE_PATH = resolve(
	process.env.URTK_PRIORITY_STATE_PATH || '.urtk-queue-priority.json'
);

let loaded = false;
let activePriorityRule: PriorityFilterRule | null = null;

function ensureLoaded() {
	if (loaded) return;
	loaded = true;
	try {
		if (existsSync(STATE_PATH)) {
			const parsed = JSON.parse(readFileSync(STATE_PATH, 'utf8')) as PriorityFilterRule | null;
			activePriorityRule = getActivePriorityRule(parsed);
		}
	} catch {
		activePriorityRule = null;
	}
}

function persist() {
	try {
		mkdirSync(dirname(STATE_PATH), { recursive: true });
		writeFileSync(STATE_PATH, JSON.stringify(activePriorityRule, null, 2), 'utf8');
	} catch {
		// non-fatal on read-only filesystems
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
	if (process.env.URTK_PRIORITY_ROLE_OVERRIDE === '1') return true;
	return roles.some((r) => PRIVILEGED_ROLES.has(r.trim().toLowerCase()));
}
