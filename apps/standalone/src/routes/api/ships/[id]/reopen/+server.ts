import { json } from '@sveltejs/kit';
import { isMockDevMode, resolveReviewer } from '$lib/server/auth';
import {
	isSelfReviewBlockedForShip,
	SELF_REVIEW_BLOCKED_ERROR
} from '$lib/server/self-review';
import { emitLiveEvent } from '$lib/server/live-events';
import { store } from '$lib/server/store';
import { canManageProgramConfig } from '$lib/server/ysws-config-store';
import type { RequestHandler } from './$types';

export const POST: RequestHandler = async ({ params, request, cookies }) => {
	const mockDev = isMockDevMode();
	const reviewer = await resolveReviewer(cookies);
	if (!reviewer && !mockDev) {
		return json({ error: 'Authentication required' }, { status: 401 });
	}
	const isElevated = mockDev || canManageProgramConfig(reviewer?.roles ?? []);
	if (!isElevated) {
		return json({ error: 'Second-pass or organizer role required to reopen a ship' }, { status: 403 });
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
	const target =
		rawBody && typeof rawBody === 'object' && !Array.isArray(rawBody)
			? (rawBody as Record<string, unknown>).target
			: undefined;
	if (target !== 'first_pass' && target !== 'second_pass') {
		return json({ error: 'target must be "first_pass" or "second_pass"' }, { status: 400 });
	}

	const result = await store.reopenShip(
		params.id,
		target,
		reviewer
			? {
					userId: reviewer.numericUserId || undefined,
					slackId: reviewer.slackId
				}
			: undefined
	);
	if (result === 'not_found') {
		return json({ error: 'Ship not found' }, { status: 404 });
	}
	if (result === 'unsupported') {
		return json(
			{ error: 'Reopening live database ships is not yet enabled; confirm status column mapping first' },
			{ status: 501 }
		);
	}
	emitLiveEvent('queue', params.id);
	emitLiveEvent('completed', params.id);
	emitLiveEvent('ship', params.id);
	return json({ ok: true, target });
};
