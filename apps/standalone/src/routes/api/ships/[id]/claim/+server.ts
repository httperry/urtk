import { json } from '@sveltejs/kit';
import { isMockDevMode, resolveReviewer } from '$lib/server/auth';
import {
	isSelfReviewBlockedForShip,
	SELF_REVIEW_BLOCKED_ERROR
} from '$lib/server/self-review';
import { emitLiveEvent } from '$lib/server/live-events';
import {
	getHostConnector,
	isHostConnectorConfigured,
	REVIEW_LOCK_MINUTES
} from '$lib/server/connector';
import type { RequestHandler } from './$types';

export const POST: RequestHandler = async ({ params, cookies }) => {
	if (!isHostConnectorConfigured()) {
		if (isMockDevMode()) {
			return json({
				mine: true,
				expiresAt: new Date(Date.now() + REVIEW_LOCK_MINUTES * 60_000).toISOString(),
				local: true
			});
		}
		return json({ error: 'Database is not configured for review claims.' }, { status: 503 });
	}
	const reviewer = await resolveReviewer(cookies);
	if (!reviewer || !reviewer.numericUserId) {
		return json({ error: 'Sign in with your HCA session to claim this review.' }, { status: 401 });
	}
	if (await isSelfReviewBlockedForShip(params.id, reviewer)) {
		return json({ error: SELF_REVIEW_BLOCKED_ERROR }, { status: 403 });
	}
	const connector = await getHostConnector();
	const result = await connector.claimShip(params.id, reviewer.numericUserId);
	if (!result.mine) {
		return json(result, { status: 409 });
	}
	emitLiveEvent('queue', params.id);
	emitLiveEvent('ship', params.id);
	return json(result);
};

export const DELETE: RequestHandler = async ({ params, cookies }) => {
	if (!isHostConnectorConfigured()) {
		if (isMockDevMode()) {
			return json({ ok: true });
		}
		return json({ error: 'Database is not configured for review claims.' }, { status: 503 });
	}
	const reviewer = await resolveReviewer(cookies);
	if (!reviewer || !reviewer.numericUserId) {
		return json({ error: 'Sign in with your HCA session to release this claim.' }, { status: 401 });
	}
	const connector = await getHostConnector();
	await connector.releaseClaim(params.id, reviewer.numericUserId);
	emitLiveEvent('queue', params.id);
	emitLiveEvent('ship', params.id);
	return json({ ok: true });
};
