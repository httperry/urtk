import type {
	DecisionOutcome,
	DeflationReasonTag,
	ReturnSeverity,
	ShipSnapshot
} from '@urtk/types';
import type { ReviewPin } from './PinBoard.svelte';

const PREFIX = 'urtk-review-draft:v1:';
const MAX_AGE_MS = 7 * 24 * 60 * 60_000; // 7 days
const MAX_ENTRIES = 40;
const MAX_BYTES = 250_000;

export interface ReviewDraftPayload {
	fingerprint: string;
	savedAt: number;
	makerFeedback: string;
	internalJustification: string;
	technicalFeatures: string;
	deflateHours: string;
	deflationNote: string;
	deflationTags: DeflationReasonTag[];
	holdForSecondPass: boolean;
	returnSeverity: ReturnSeverity;
	outcome: DecisionOutcome;
	pins: ReviewPin[];
	journalDeflates: Record<string, number>;
}

function makeKey(scope: string, shipId: string): string {
	const safeScope = (scope || 'anon').trim().toLowerCase().slice(0, 80);
	return `${PREFIX}${safeScope}:${shipId}`;
}

/**
 * Computes a lightweight fingerprint of the ship's status and latest review.
 * Whenever stage, ship number, or the latest review changes, cached drafts invalidate.
 */
export function computeShipDraftFingerprint(ship: ShipSnapshot): string {
	const latest = ship.pastReviews?.[0];
	return JSON.stringify([
		ship.stage ?? '',
		ship.shipNumber ?? 0,
		latest?.shipNumber ?? 0,
		latest?.outcome ?? '',
		latest?.reviewedAt ?? ''
	]);
}

export function readReviewDraft(scope: string, shipId: string): ReviewDraftPayload | null {
	if (typeof localStorage === 'undefined' || !shipId) return null;
	const key = makeKey(scope, shipId);
	try {
		const raw = localStorage.getItem(key);
		if (!raw) return null;
		const parsed = JSON.parse(raw) as Partial<ReviewDraftPayload>;
		if (!parsed || typeof parsed.savedAt !== 'number' || typeof parsed.fingerprint !== 'string') {
			localStorage.removeItem(key);
			return null;
		}
		if (Date.now() - parsed.savedAt > MAX_AGE_MS) {
			localStorage.removeItem(key);
			return null;
		}
		return {
			fingerprint: parsed.fingerprint,
			savedAt: parsed.savedAt,
			makerFeedback: typeof parsed.makerFeedback === 'string' ? parsed.makerFeedback : '',
			internalJustification:
				typeof parsed.internalJustification === 'string' ? parsed.internalJustification : '',
			technicalFeatures:
				typeof parsed.technicalFeatures === 'string' ? parsed.technicalFeatures : '',
			deflateHours: typeof parsed.deflateHours === 'string' ? parsed.deflateHours : '',
			deflationNote: typeof parsed.deflationNote === 'string' ? parsed.deflationNote : '',
			deflationTags: Array.isArray(parsed.deflationTags) ? parsed.deflationTags : [],
			holdForSecondPass: Boolean(parsed.holdForSecondPass),
			returnSeverity:
				parsed.returnSeverity === 'low' || parsed.returnSeverity === 'high'
					? parsed.returnSeverity
					: 'medium',
			outcome: parsed.outcome ?? 'approved',
			pins: Array.isArray(parsed.pins) ? parsed.pins : [],
			journalDeflates:
				parsed.journalDeflates && typeof parsed.journalDeflates === 'object'
					? parsed.journalDeflates
					: {}
		};
	} catch {
		return null;
	}
}

function pruneOldDrafts(): void {
	if (typeof localStorage === 'undefined') return;
	const entries: Array<{ key: string; savedAt: number }> = [];
	const now = Date.now();
	for (let i = localStorage.length - 1; i >= 0; i--) {
		const k = localStorage.key(i);
		if (!k?.startsWith(PREFIX)) continue;
		try {
			const parsed = JSON.parse(localStorage.getItem(k) || '{}') as { savedAt?: number };
			if (typeof parsed.savedAt !== 'number' || now - parsed.savedAt > MAX_AGE_MS) {
				localStorage.removeItem(k);
			} else {
				entries.push({ key: k, savedAt: parsed.savedAt });
			}
		} catch {
			localStorage.removeItem(k);
		}
	}
	if (entries.length > MAX_ENTRIES) {
		entries.sort((a, b) => a.savedAt - b.savedAt);
		for (let i = 0; i < entries.length - MAX_ENTRIES; i++) {
			localStorage.removeItem(entries[i].key);
		}
	}
}

export function writeReviewDraft(
	scope: string,
	shipId: string,
	payload: Omit<ReviewDraftPayload, 'savedAt'>
): void {
	if (typeof localStorage === 'undefined' || !shipId) return;
	const key = makeKey(scope, shipId);
	try {
		const serialized = JSON.stringify({ ...payload, savedAt: Date.now() });
		if (serialized.length > MAX_BYTES) return;
		pruneOldDrafts();
		localStorage.setItem(key, serialized);
	} catch {
		// Ignore quota errors gracefully
	}
}

export function clearReviewDraft(scope: string, shipId: string): void {
	if (typeof localStorage === 'undefined' || !shipId) return;
	try {
		localStorage.removeItem(makeKey(scope, shipId));
	} catch {
		// ignore
	}
}
