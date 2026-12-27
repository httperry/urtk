import { json } from '@sveltejs/kit';
import {
	getReviewerCompletedTours,
	getReviewerOnboardingKey,
	markReviewerTourCompleted,
	mergeReviewerCompletedTours,
	resetReviewerCompletedTours,
	VALID_TOUR_IDS
} from '$lib/server/onboarding-state-store';
import type { RequestHandler } from './$types';

export const GET: RequestHandler = async ({ locals }) => {
	const key = getReviewerOnboardingKey(locals.reviewer, locals.isMockDev);
	if (!key) {
		return json({ error: 'Authentication required' }, { status: 401 });
	}
	return json({ completedTours: getReviewerCompletedTours(key) });
};

export const POST: RequestHandler = async ({ request, locals }) => {
	const key = getReviewerOnboardingKey(locals.reviewer, locals.isMockDev);
	if (!key) {
		return json({ error: 'Authentication required' }, { status: 401 });
	}

	let rawBody: unknown;
	try {
		rawBody = await request.json();
	} catch {
		return json({ error: 'Invalid JSON body' }, { status: 400 });
	}
	if (!rawBody || typeof rawBody !== 'object' || Array.isArray(rawBody)) {
		return json({ error: 'Request body must be a JSON object' }, { status: 400 });
	}
	const body = rawBody as Record<string, unknown>;

	if (body.action === 'reset') {
		return json({ ok: true, completedTours: resetReviewerCompletedTours(key) });
	}

	if (typeof body.tourId === 'string') {
		const tourId = body.tourId.trim();
		if (!VALID_TOUR_IDS.has(tourId)) {
			return json({ error: 'Unknown tourId' }, { status: 400 });
		}
		return json({ ok: true, completedTours: markReviewerTourCompleted(key, tourId) });
	}

	if (Array.isArray(body.completedTours)) {
		const ids = body.completedTours.filter((x): x is string => typeof x === 'string');
		return json({ ok: true, completedTours: mergeReviewerCompletedTours(key, ids) });
	}

	return json({ error: 'Provide tourId, completedTours, or action: "reset"' }, { status: 400 });
};
