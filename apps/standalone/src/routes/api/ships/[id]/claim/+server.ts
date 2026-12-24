import { json } from '@sveltejs/kit';
import { resolveReviewer } from '$lib/server/auth';
import {
	claimhostShip,
	ishostConfigured,
	releasehostClaim,
	REVIEW_LOCK_MINUTES
} from '$lib/server/host';
import type { RequestHandler } from './$types';

export const POST: RequestHandler = async ({ params, cookies }) => {
	if (!ishostConfigured()) {
		return json({
			mine: true,
			expiresAt: new Date(Date.now() + REVIEW_LOCK_MINUTES * 60_000).toISOString(),
			local: true
		});
	}
	const reviewer = await resolveReviewer(cookies);
	if (!reviewer || !reviewer.numericUserId) {
		return json({ error: 'Sign in with your HCA session to claim this review.' }, { status: 401 });
	}
	const result = await claimhostShip(params.id, reviewer.numericUserId);
	if (!result.mine) {
		return json(result, { status: 409 });
	}
	return json(result);
};

export const DELETE: RequestHandler = async ({ params, cookies }) => {
	if (!ishostConfigured()) {
		return json({ ok: true });
	}
	const reviewer = await resolveReviewer(cookies);
	if (reviewer?.numericUserId) {
		await releasehostClaim(params.id, reviewer.numericUserId);
	}
	return json({ ok: true });
};
