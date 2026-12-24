import { json } from '@sveltejs/kit';
import { scoreQueueItem, sortQueueItems, type QueueSortMode } from '$lib/queue-scoring';
import { resolveReviewer } from '$lib/server/auth';
import { getPriorityRule } from '$lib/server/queue-priority';
import { store } from '$lib/server/store';
import type { RequestHandler } from './$types';

export const GET: RequestHandler = async ({ url, cookies }) => {
	const stage = url.searchParams.get('stage') ?? undefined;
	const sort = (url.searchParams.get('sort') ?? 'smart') as QueueSortMode;
	const tzParam = url.searchParams.get('tz');
	const tzOffset = tzParam !== null && Number.isFinite(Number(tzParam)) ? Number(tzParam) : undefined;
	const rule = getPriorityRule();
	const [rawItems, reviewer] = await Promise.all([
		store.listQueue(stage),
		resolveReviewer(cookies)
	]);
	const viewer = reviewer
		? { slackId: reviewer.slackId, userId: reviewer.userId, name: reviewer.name }
		: undefined;
	const prepared = rawItems.map((item) => scoreQueueItem(item, rule, Date.now(), viewer, tzOffset));
	const items = sortQueueItems(prepared, sort, rule);
	return json({ items, total: items.length, priorityRule: rule });
};

export const POST: RequestHandler = async ({ request }) => {
	const body = await request.json();
	if (!body?.projectName || !body?.makerName || !body?.repoUrl || !body?.kind) {
		return json(
			{ error: 'projectName, makerName, kind, and repoUrl are required' },
			{ status: 400 }
		);
	}
	const ship = await store.ingestShip(body);
	return json({ ship }, { status: 201 });
};
