import { randomUUID } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, renameSync, unlinkSync, writeFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import type { HostSessionUser } from './connector';

export const VALID_TOUR_IDS = new Set([
	'overview',
	'queue',
	'review',
	'completed',
	'completed_review',
	'settings'
]);

const MAX_REVIEWER_RECORDS = 5_000;

interface ReviewerOnboardingRecord {
	completedTours: string[];
	updatedAt: string;
}

type OnboardingStateFile = Record<string, ReviewerOnboardingRecord>;

let loaded = false;
let loadedPath: string | null = null;
let records: OnboardingStateFile = {};

function getStatePath(): string {
	return resolve(process.env.URTK_ONBOARDING_STATE_PATH || '.urtk-onboarding-state.json');
}

function ensureLoaded() {
	const statePath = getStatePath();
	if (loaded && loadedPath === statePath) return;
	if (!existsSync(statePath)) {
		records = {};
		loaded = true;
		loadedPath = statePath;
		return;
	}
	try {
		const raw = JSON.parse(readFileSync(statePath, 'utf8'));
		if (raw && typeof raw === 'object' && !Array.isArray(raw)) {
			const clean: OnboardingStateFile = {};
			for (const [key, val] of Object.entries(raw)) {
				if (!val || typeof val !== 'object' || Array.isArray(val)) continue;
				const rec = val as Partial<ReviewerOnboardingRecord>;
				if (!Array.isArray(rec.completedTours)) continue;
				clean[key] = {
					completedTours: sanitizeTourIds(rec.completedTours),
					updatedAt: typeof rec.updatedAt === 'string' ? rec.updatedAt : new Date().toISOString()
				};
			}
			records = clean;
		} else {
			records = {};
		}
	} catch (err) {
		console.error('[onboarding-state-store] failed to load state', err);
		records = {};
	}
	loaded = true;
	loadedPath = statePath;
}

function persist() {
	const statePath = getStatePath();
	const tmpPath = `${statePath}.tmp-${process.pid}-${randomUUID()}`;
	try {
		mkdirSync(dirname(statePath), { recursive: true });
		writeFileSync(tmpPath, JSON.stringify(records, null, 2), 'utf8');
		renameSync(tmpPath, statePath);
	} catch (err) {
		console.error('[onboarding-state-store] failed to persist state', err);
		try {
			if (existsSync(tmpPath)) unlinkSync(tmpPath);
		} catch {
			// ignore cleanup error
		}
	}
}

function sanitizeTourIds(ids: unknown[]): string[] {
	const out = new Set<string>();
	for (const id of ids) {
		if (typeof id === 'string' && VALID_TOUR_IDS.has(id)) out.add(id);
	}
	return [...out];
}

export function getReviewerOnboardingKey(reviewer: HostSessionUser | null | undefined, mockDev = false): string | null {
	if (reviewer) {
		const raw = (reviewer.userId || reviewer.slackId || reviewer.email || '').trim().toLowerCase();
		if (raw) return raw.slice(0, 160);
	}
	if (mockDev) return '__mock_dev__';
	return null;
}

export function getReviewerCompletedTours(reviewerKey: string | null): string[] {
	if (!reviewerKey) return [];
	ensureLoaded();
	return [...(records[reviewerKey]?.completedTours ?? [])];
}

export function markReviewerTourCompleted(reviewerKey: string, tourId: string): string[] {
	ensureLoaded();
	if (!VALID_TOUR_IDS.has(tourId)) {
		return getReviewerCompletedTours(reviewerKey);
	}
	const prev = records[reviewerKey]?.completedTours ?? [];
	const merged = sanitizeTourIds([...prev, tourId]);
	if (merged.length === prev.length && prev.includes(tourId)) {
		return merged;
	}
	// Trim oldest entries if somehow exceeding the cap.
	if (!records[reviewerKey] && Object.keys(records).length >= MAX_REVIEWER_RECORDS) {
		const oldest = Object.entries(records).sort((a, b) => a[1].updatedAt.localeCompare(b[1].updatedAt))[0];
		if (oldest) delete records[oldest[0]];
	}
	records[reviewerKey] = {
		completedTours: merged,
		updatedAt: new Date().toISOString()
	};
	persist();
	return merged;
}

export function mergeReviewerCompletedTours(reviewerKey: string, tourIds: string[]): string[] {
	ensureLoaded();
	const prev = records[reviewerKey]?.completedTours ?? [];
	const merged = sanitizeTourIds([...prev, ...tourIds]);
	if (merged.length === prev.length && merged.every((id) => prev.includes(id))) {
		return merged;
	}
	if (!records[reviewerKey] && Object.keys(records).length >= MAX_REVIEWER_RECORDS) {
		const oldest = Object.entries(records).sort((a, b) => a[1].updatedAt.localeCompare(b[1].updatedAt))[0];
		if (oldest) delete records[oldest[0]];
	}
	records[reviewerKey] = {
		completedTours: merged,
		updatedAt: new Date().toISOString()
	};
	persist();
	return merged;
}

export function resetReviewerCompletedTours(reviewerKey: string): string[] {
	ensureLoaded();
	if (records[reviewerKey]) {
		delete records[reviewerKey];
		persist();
	}
	return [];
}
