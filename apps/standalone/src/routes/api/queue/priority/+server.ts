import { json } from '@sveltejs/kit';
import {
	describePriorityRule,
	type PriorityBoostMode,
	type PriorityFilterRule
} from '$lib/queue-scoring';
import { resolveReviewer } from '$lib/server/auth';
import { jsonWithEtag } from '$lib/server/http-cache';
import { emitLiveEvent } from '$lib/server/live-events';
import { canManageQueuePriority, getPriorityRule, setPriorityRule } from '$lib/server/queue-priority';
import type { RequestHandler } from './$types';

export const GET: RequestHandler = async ({ request, locals }) => {
	const roles = locals.reviewer?.roles ?? [];
	return jsonWithEtag(request, {
		rule: getPriorityRule(),
		roles,
		canManagePriority: canManageQueuePriority(roles)
	});
};

export const POST: RequestHandler = async ({ request, cookies }) => {
	const reviewer = await resolveReviewer(cookies);
	const roles = reviewer?.roles ?? [];
	if (!canManageQueuePriority(roles)) {
		return json(
			{ error: 'Only 2nd pass reviewers, POCs, or organisers can update queue priority rules.' },
			{ status: 403 }
		);
	}
	const body = (await request.json().catch(() => null)) as PriorityFilterRule | null;
	if (!body) {
		return json({ error: 'Invalid priority rule payload.' }, { status: 400 });
	}
	const boostMode: PriorityBoostMode = body.boostMode === 'pin' ? 'pin' : 'day';
	const expiresAt =
		typeof body.expiresAt === 'string' && Number.isFinite(Date.parse(body.expiresAt))
			? new Date(body.expiresAt).toISOString()
			: null;

	const cleaned: PriorityFilterRule = {
		kind: body.kind === 'hardware' || body.kind === 'software' ? body.kind : 'all',
		minTier:
			typeof body.minTier === 'number' && body.minTier >= 1 && body.minTier <= 4
				? body.minTier
				: null,
		resubmissionsOnly: Boolean(body.resubmissionsOnly),
		highFlagsOnly: Boolean(body.highFlagsOnly),
		query: typeof body.query === 'string' ? body.query.trim().slice(0, 80) : '',
		boostMode,
		expiresAt,
		setBy: reviewer?.name || reviewer?.slackId || 'Lead reviewer',
		setAt: new Date().toISOString()
	};
	const label = describePriorityRule(cleaned);
	const saved = label ? setPriorityRule({ ...cleaned, label }) : setPriorityRule(null);
	emitLiveEvent('priority');
	return json({ rule: saved });
};

export const DELETE: RequestHandler = async ({ cookies }) => {
	const reviewer = await resolveReviewer(cookies);
	const roles = reviewer?.roles ?? [];
	if (!canManageQueuePriority(roles)) {
		return json(
			{ error: 'Only 2nd pass reviewers, POCs, or organisers can clear queue priority rules.' },
			{ status: 403 }
		);
	}
	setPriorityRule(null);
	emitLiveEvent('priority');
	return json({ rule: null });
};
