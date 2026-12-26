import { store } from './store';
import { getResolvedYswsConfig } from './ysws-config-store';
import type { YswsConfig } from '$lib/ysws-config';

export interface SelfReviewIdentity {
	userId?: string | null;
	numericUserId?: number | null;
	hcaUserId?: string | null;
	email?: string | null;
	slackId?: string | null;
}

export const SELF_REVIEW_BLOCKED_ERROR = 'You cannot review your own project';

const MOCK_SENTINEL_ID = 'mock-you';

function normalizeUniqueId(raw: string | null | undefined): string | null {
	if (typeof raw !== 'string') return null;
	const trimmed = raw.trim();
	if (!trimmed || trimmed === MOCK_SENTINEL_ID) return null;
	return trimmed;
}

function normalizeEmail(raw: string | null | undefined): string | null {
	if (typeof raw !== 'string') return null;
	const trimmed = raw.trim().toLowerCase();
	if (!trimmed || !trimmed.includes('@')) return null;
	return trimmed;
}

function extractNumericUserId(identity: SelfReviewIdentity): number | null {
	if (
		typeof identity.numericUserId === 'number' &&
		Number.isSafeInteger(identity.numericUserId) &&
		identity.numericUserId > 0
	) {
		return identity.numericUserId;
	}
	const rawId = normalizeUniqueId(identity.userId);
	if (!rawId) return null;
	const prefixed = /^ue-user-(\d+)$/.exec(rawId);
	const digits = prefixed ? prefixed[1] : /^\d+$/.test(rawId) ? rawId : null;
	if (!digits) return null;
	const parsed = Number(digits);
	return Number.isSafeInteger(parsed) && parsed > 0 ? parsed : null;
}

/**
 * Compare two identities strictly using unique identifiers (never display names).
 */
export function isSamePerson(
	reviewer: SelfReviewIdentity | null | undefined,
	maker: SelfReviewIdentity | null | undefined
): boolean {
	if (!reviewer || !maker) return false;

	const rHca = normalizeUniqueId(reviewer.hcaUserId);
	const mHca = normalizeUniqueId(maker.hcaUserId);
	if (rHca && mHca && rHca === mHca) return true;

	const rNum = extractNumericUserId(reviewer);
	const mNum = extractNumericUserId(maker);
	if (rNum !== null && mNum !== null && rNum === mNum) return true;

	const rUserId = normalizeUniqueId(reviewer.userId);
	const mUserId = normalizeUniqueId(maker.userId);
	if (rUserId && mUserId && rUserId === mUserId) return true;

	const rEmail = normalizeEmail(reviewer.email);
	const mEmail = normalizeEmail(maker.email);
	if (rEmail && mEmail && rEmail === mEmail) return true;

	const rSlack = normalizeUniqueId(reviewer.slackId);
	const mSlack = normalizeUniqueId(maker.slackId);
	if (rSlack && mSlack && rSlack === mSlack) return true;

	return false;
}

export function isPreventSelfReviewEnabled(config?: Pick<YswsConfig, 'review'>): boolean {
	const resolved = config ?? getResolvedYswsConfig();
	return resolved.review.preventSelfReview !== false;
}

export function isSelfReviewBlocked(
	reviewer: SelfReviewIdentity | null | undefined,
	maker: SelfReviewIdentity | null | undefined,
	config?: Pick<YswsConfig, 'review'>
): boolean {
	return isPreventSelfReviewEnabled(config) && isSamePerson(reviewer, maker);
}

/**
 * Check whether the reviewer is blocked from acting on the given ship due to self-review rules.
 */
export async function isSelfReviewBlockedForShip(
	shipId: string,
	reviewer: SelfReviewIdentity | null | undefined
): Promise<boolean> {
	if (!reviewer || !isPreventSelfReviewEnabled()) return false;
	const owner = await store.getShipOwnerIdentity(shipId);
	return isSamePerson(reviewer, owner);
}
