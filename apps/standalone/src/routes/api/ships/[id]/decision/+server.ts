import { json } from '@sveltejs/kit';
import { resolveReviewer } from '$lib/server/auth';
import { store } from '$lib/server/store';
import type { RequestHandler } from './$types';

export const POST: RequestHandler = async ({ params, request, cookies }) => {
	const body = await request.json();
	if (!body?.outcome) return json({ error: 'outcome is required' }, { status: 400 });
	const reviewer = await resolveReviewer(cookies);
	const rawSev = body.returnSeverity;
	const returnSeverity =
		rawSev === 'low' || rawSev === 'medium' || rawSev === 'high' ? rawSev : undefined;
	const ok = await store.submitDecision(
		params.id,
		{
			outcome: body.outcome,
			returnSeverity,
			approvedHours: body.approvedHours,
			deflationReasonTags: body.deflationReasonTags ?? [],
			deflationNote: body.deflationNote,
			makerFeedback: body.makerFeedback ?? '',
			internalNote: body.internalNote,
			technicalFeatures: body.technicalFeatures,
			holdForSecondPass: Boolean(body.holdForSecondPass)
		},
		reviewer
			? {
					userId: reviewer.numericUserId || undefined,
					slackId: reviewer.slackId
				}
			: undefined
	);
	if (!ok) return json({ error: 'Ship not found' }, { status: 404 });
	return json({ ok: true });
};
