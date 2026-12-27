import { json } from '@sveltejs/kit';
import type { FlagSeverity, FlagSource } from '@urtk/types';
import { isMockDevMode, resolveReviewer } from '$lib/server/auth';
import {
	isSelfReviewBlockedForShip,
	SELF_REVIEW_BLOCKED_ERROR
} from '$lib/server/self-review';
import { emitLiveEvent } from '$lib/server/live-events';
import { store } from '$lib/server/store';
import type { RequestHandler } from './$types';

const ALLOWED_SOURCES = new Set<FlagSource>(['precheck', 'mcp', 'reviewer']);
const ALLOWED_SEVERITIES = new Set<FlagSeverity>(['info', 'warn', 'high']);

export const GET: RequestHandler = async ({ params }) => {
	const data = await store.getShip(params.id);
	if (!data) return json({ error: 'Ship not found' }, { status: 404 });
	return json({ flags: data.flags });
};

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
		return json({ error: 'Flag payload must be a JSON object' }, { status: 400 });
	}
	const body = rawBody as Record<string, unknown>;
	const kind = typeof body.kind === 'string' ? body.kind.trim() : '';
	const summary = typeof body.summary === 'string' ? body.summary.trim() : '';
	if (!kind || !summary) {
		return json({ error: 'kind and summary are required' }, { status: 400 });
	}
	if (kind.length > 100 || summary.length > 500) {
		return json({ error: 'kind (max 100) or summary (max 500) exceeds length limit' }, { status: 400 });
	}
	const source: FlagSource =
		body.source === undefined
			? 'reviewer'
			: typeof body.source === 'string' && ALLOWED_SOURCES.has(body.source as FlagSource)
				? (body.source as FlagSource)
				: (null as never);
	if (!source) {
		return json({ error: 'Invalid flag source' }, { status: 400 });
	}
	const severity: FlagSeverity =
		body.severity === undefined
			? 'warn'
			: typeof body.severity === 'string' && ALLOWED_SEVERITIES.has(body.severity as FlagSeverity)
				? (body.severity as FlagSeverity)
				: (null as never);
	if (!severity) {
		return json({ error: 'Invalid flag severity' }, { status: 400 });
	}
	const details =
		body.details && typeof body.details === 'object' && !Array.isArray(body.details)
			? (body.details as Record<string, unknown>)
			: undefined;

	const flag = await store.addFlag(params.id, {
		source,
		kind,
		severity,
		summary,
		details
	});
	if (!flag) return json({ error: 'Ship not found' }, { status: 404 });
	emitLiveEvent('queue', params.id);
	emitLiveEvent('ship', params.id);
	return json({ flag }, { status: 201 });
};

export const PATCH: RequestHandler = async ({ params, request, cookies }) => {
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
	const flagId = (rawBody as Record<string, unknown>).flagId;
	if (typeof flagId !== 'string' || !flagId.trim() || flagId.length > 200) {
		return json({ error: 'flagId is required' }, { status: 400 });
	}
	const ok = await store.resolveFlag(params.id, flagId.trim());
	if (!ok) return json({ error: 'Flag not found' }, { status: 404 });
	emitLiveEvent('queue', params.id);
	emitLiveEvent('ship', params.id);
	return json({ ok: true });
};
