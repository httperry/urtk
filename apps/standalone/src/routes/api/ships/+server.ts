import { json } from '@sveltejs/kit';
import type { ProjectKind } from '@urtk/types';
import { scoreQueueItem, sortQueueItems, type QueueSortMode } from '$lib/queue-scoring';
import { isMockDevMode, resolveReviewer } from '$lib/server/auth';
import { jsonWithEtag } from '$lib/server/http-cache';
import { emitLiveEvent } from '$lib/server/live-events';
import { getPriorityRule } from '$lib/server/queue-priority';
import { store } from '$lib/server/store';
import { canManageProgramConfig } from '$lib/server/ysws-config-store';
import type { RequestHandler } from './$types';

export const GET: RequestHandler = async ({ request, url, locals }) => {
	const stage = url.searchParams.get('stage') ?? undefined;
	const sort = (url.searchParams.get('sort') ?? 'smart') as QueueSortMode;
	const tzParam = url.searchParams.get('tz');
	const tzOffset = tzParam !== null && Number.isFinite(Number(tzParam)) ? Number(tzParam) : undefined;
	const limitParam = url.searchParams.get('limit');
	const offsetParam = url.searchParams.get('offset');
	const rule = getPriorityRule();
	const rawItems = await store.listQueue(stage);
	const reviewer = locals.reviewer;
	const viewer = reviewer
		? { slackId: reviewer.slackId, userId: reviewer.userId, name: reviewer.name }
		: undefined;
	const prepared = rawItems.map((item) => scoreQueueItem(item, rule, Date.now(), viewer, tzOffset));
	const allItems = sortQueueItems(prepared, sort, rule);
	const offset = offsetParam && /^\d+$/.test(offsetParam) ? Number(offsetParam) : 0;
	const limit = limitParam && /^\d+$/.test(limitParam) ? Math.min(200, Math.max(1, Number(limitParam))) : allItems.length;
	const items = allItems.slice(offset, offset + limit);
	return jsonWithEtag(request, { items, total: allItems.length, offset, limit, priorityRule: rule });
};

export const POST: RequestHandler = async ({ request, cookies }) => {
	if (!isMockDevMode()) {
		const reviewer = await resolveReviewer(cookies);
		if (!reviewer) {
			return json({ error: 'Authentication required' }, { status: 401 });
		}
		if (!canManageProgramConfig(reviewer.roles)) {
			return json({ error: 'Elevated role required to ingest ships' }, { status: 403 });
		}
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
	const projectName = typeof body.projectName === 'string' ? body.projectName.trim() : '';
	const makerName = typeof body.makerName === 'string' ? body.makerName.trim() : '';
	const repoUrl = typeof body.repoUrl === 'string' ? body.repoUrl.trim() : '';
	const kind = body.kind;
	if (!projectName || !makerName || !repoUrl || (kind !== 'hardware' && kind !== 'software')) {
		return json(
			{ error: 'projectName, makerName, kind (hardware|software), and repoUrl are required' },
			{ status: 400 }
		);
	}
	if (projectName.length > 200 || makerName.length > 200 || repoUrl.length > 1024) {
		return json({ error: 'Input field exceeds maximum length' }, { status: 400 });
	}
	try {
		const parsedRepo = new URL(repoUrl);
		if (parsedRepo.protocol !== 'https:' && parsedRepo.protocol !== 'http:') {
			return json({ error: 'repoUrl must use https:// or http://' }, { status: 400 });
		}
	} catch {
		return json({ error: 'repoUrl must be a valid URL' }, { status: 400 });
	}

	const ship = await store.ingestShip({
		projectName,
		makerName,
		makerId: typeof body.makerId === 'string' ? body.makerId.slice(0, 120) : undefined,
		kind: kind as ProjectKind,
		tier: typeof body.tier === 'number' && Number.isInteger(body.tier) ? body.tier : undefined,
		shipType:
			body.shipType === 'new' || body.shipType === 'update' || body.shipType === 'resubmission'
				? body.shipType
				: undefined,
		repoUrl,
		commitSha: typeof body.commitSha === 'string' ? body.commitSha.slice(0, 64) : undefined,
		previousShipCommitSha:
			typeof body.previousShipCommitSha === 'string'
				? body.previousShipCommitSha.slice(0, 64)
				: undefined,
		previousFeedback:
			typeof body.previousFeedback === 'string' ? body.previousFeedback.slice(0, 4000) : undefined,
		demoUrl: typeof body.demoUrl === 'string' ? body.demoUrl.slice(0, 1024) : undefined,
		journalUrl: typeof body.journalUrl === 'string' ? body.journalUrl.slice(0, 1024) : undefined,
		makerNotes: typeof body.makerNotes === 'string' ? body.makerNotes.slice(0, 4000) : undefined,
		bomTotalDeclared:
			typeof body.bomTotalDeclared === 'number' && Number.isFinite(body.bomTotalDeclared)
				? body.bomTotalDeclared
				: undefined
	});
	emitLiveEvent('queue', ship.id);
	return json({ ship }, { status: 201 });
};
