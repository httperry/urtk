import { json } from '@sveltejs/kit';
import type { DecisionOutcome, DeflationReasonTag } from '@urtk/types';
import { isMockDevMode, resolveReviewer } from '$lib/server/auth';
import {
	isSelfReviewBlockedForShip,
	SELF_REVIEW_BLOCKED_ERROR
} from '$lib/server/self-review';
import { emitLiveEvent } from '$lib/server/live-events';
import { store } from '$lib/server/store';
import { ShipAlreadyDecidedError } from '$lib/server/connector';
import { canManageProgramConfig } from '$lib/server/ysws-config-store';
import type { RequestHandler } from './$types';

const ALLOWED_OUTCOMES = new Set<DecisionOutcome>([
	'approved',
	'approved_with_hours_cut',
	'changes_requested',
	'rejected'
]);

const ALLOWED_DEFLATION_TAGS = new Set<DeflationReasonTag>([
	'ai_ratio',
	'boilerplate',
	'unverified_time',
	'duplicate_work',
	'scope_mismatch',
	'missing_evidence'
]);

function optString(value: unknown, maxLen: number): string | undefined {
	if (typeof value !== 'string') return undefined;
	return value.slice(0, maxLen);
}

export const POST: RequestHandler = async ({ params, request, cookies }) => {
	const mockDev = isMockDevMode();
	const reviewer = await resolveReviewer(cookies);
	if (!reviewer && !mockDev) {
		return json({ error: 'Authentication required' }, { status: 401 });
	}
	if (reviewer && (await isSelfReviewBlockedForShip(params.id, reviewer))) {
		return json({ error: SELF_REVIEW_BLOCKED_ERROR }, { status: 403 });
	}

	let rawBody: unknown;
	try {
		rawBody = await request.json();
	} catch {
		return json({ error: 'Invalid JSON body' }, { status: 400 });
	}
	if (!rawBody || typeof rawBody !== 'object' || Array.isArray(rawBody)) {
		return json({ error: 'Decision payload must be a JSON object' }, { status: 400 });
	}
	const body = rawBody as Record<string, unknown>;

	if (typeof body.outcome !== 'string' || !ALLOWED_OUTCOMES.has(body.outcome as DecisionOutcome)) {
		return json(
			{
				error:
					'outcome must be one of: approved, approved_with_hours_cut, changes_requested, rejected'
			},
			{ status: 400 }
		);
	}
	const outcome = body.outcome as DecisionOutcome;

	let approvedHours: number | undefined;
	if (body.approvedHours !== undefined && body.approvedHours !== null) {
		if (
			typeof body.approvedHours !== 'number' ||
			!Number.isFinite(body.approvedHours) ||
			body.approvedHours < 0 ||
			body.approvedHours > 10_000
		) {
			return json(
				{ error: 'approvedHours must be a finite number between 0 and 10000' },
				{ status: 400 }
			);
		}
		approvedHours = body.approvedHours;
	}

	const rawTags = Array.isArray(body.deflationReasonTags) ? body.deflationReasonTags : [];
	const deflationReasonTags = rawTags.filter(
		(t): t is DeflationReasonTag => typeof t === 'string' && ALLOWED_DEFLATION_TAGS.has(t as DeflationReasonTag)
	);

	const rawSev = body.returnSeverity;
	const returnSeverity =
		rawSev === 'low' || rawSev === 'medium' || rawSev === 'high' ? rawSev : undefined;

	const isElevated = mockDev || canManageProgramConfig(reviewer?.roles ?? []);
	// Only elevated roles may bypass second-pass hold on approval decisions
	const requestedHold = Boolean(body.holdForSecondPass);
	const holdForSecondPass =
		!isElevated && (outcome === 'approved' || outcome === 'approved_with_hours_cut')
			? true
			: requestedHold;

	try {
		const ok = await store.submitDecision(
			params.id,
			{
				outcome,
				returnSeverity,
				approvedHours,
				deflationReasonTags,
				deflationNote: optString(body.deflationNote, 4000),
				makerFeedback: optString(body.makerFeedback, 8000) ?? '',
				internalNote: optString(body.internalNote, 8000),
				technicalFeatures: optString(body.technicalFeatures, 4000),
				holdForSecondPass
			},
			reviewer
				? {
						userId: reviewer.numericUserId || undefined,
						slackId: reviewer.slackId
					}
				: undefined,
			{ allowOverride: isElevated }
		);
		if (!ok) return json({ error: 'Ship not found' }, { status: 404 });
		emitLiveEvent('queue', params.id);
		emitLiveEvent('completed', params.id);
		emitLiveEvent('ship', params.id);
		return json({ ok: true });
	} catch (err) {
		if (err instanceof ShipAlreadyDecidedError) {
			return json({ error: err.message }, { status: 409 });
		}
		console.error('[api/decision] failed to submit decision', err);
		return json({ error: 'Failed to submit decision' }, { status: 500 });
	}
};
