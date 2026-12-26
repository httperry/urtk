import { json } from '@sveltejs/kit';
import { isMockDevMode, resolveReviewer } from '$lib/server/auth';
import {
	isSelfReviewBlockedForShip,
	SELF_REVIEW_BLOCKED_ERROR
} from '$lib/server/self-review';
import { store } from '$lib/server/store';
import type { RequestHandler } from './$types';

export const POST: RequestHandler = async ({ params, request, cookies }) => {
	const reviewer = await resolveReviewer(cookies);
	if (!isMockDevMode() && !reviewer) {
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
		return json({ error: 'Request body must be a JSON object' }, { status: 400 });
	}
	const body = rawBody as Record<string, unknown>;
	const rubricId = typeof body.rubricId === 'string' ? body.rubricId.trim() : '';
	if (!rubricId || rubricId.length > 100 || typeof body.passed !== 'boolean') {
		return json({ error: 'rubricId (string, max 100) and passed (boolean) are required' }, { status: 400 });
	}
	const note =
		body.note === undefined
			? undefined
			: typeof body.note === 'string'
				? body.note.slice(0, 1000)
				: (null as never);
	if (note === null) {
		return json({ error: 'note must be a string' }, { status: 400 });
	}
	const ok = await store.saveCheck(params.id, rubricId, body.passed, note);
	if (!ok) return json({ error: 'Ship not found' }, { status: 404 });
	return json({ ok: true });
};
