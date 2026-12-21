import { json } from '@sveltejs/kit';
import { store } from '$lib/server/store';
import type { RequestHandler } from './$types';

export const POST: RequestHandler = async ({ params, request }) => {
	const body = await request.json();
	if (!body?.outcome) return json({ error: 'outcome is required' }, { status: 400 });
	const ok = await store.submitDecision(params.id, {
		outcome: body.outcome,
		approvedHours: body.approvedHours,
		deflationReasonTags: body.deflationReasonTags ?? [],
		deflationNote: body.deflationNote,
		makerFeedback: body.makerFeedback ?? '',
		internalNote: body.internalNote,
		holdForSecondPass: Boolean(body.holdForSecondPass)
	});
	if (!ok) return json({ error: 'Ship not found' }, { status: 404 });
	return json({ ok: true });
};
