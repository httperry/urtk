import { json } from '@sveltejs/kit';
import {
	deleteBulletinPost,
	getBulletinPostView,
	getBulletinReviewerActor,
	setBulletinReceipt,
	updateBulletinPost,
	type BulletinAudience,
	type BulletinScope,
	type BulletinTag
} from '$lib/server/bulletin-store';
import { emitLiveEvent } from '$lib/server/live-events';
import { canManageProgramConfig } from '$lib/server/ysws-config-store';
import type { RequestHandler } from './$types';

export const GET: RequestHandler = async ({ params, locals }) => {
	const actor = getBulletinReviewerActor(locals.reviewer, locals.isMockDev);
	if (!actor) {
		return json({ error: 'Authentication required' }, { status: 401 });
	}
	const isElevated = locals.isMockDev || canManageProgramConfig(locals.reviewer?.roles ?? []);
	const post = getBulletinPostView(params.id, actor.key, isElevated);
	if (!post) {
		return json({ error: 'Bulletin post not found' }, { status: 404 });
	}
	return json({ post });
};

/** Reviewer read / acknowledge / unread toggle. */
export const POST: RequestHandler = async ({ params, request, locals }) => {
	const actor = getBulletinReviewerActor(locals.reviewer, locals.isMockDev);
	if (!actor) {
		return json({ error: 'Authentication required' }, { status: 401 });
	}
	const isElevated = locals.isMockDev || canManageProgramConfig(locals.reviewer?.roles ?? []);

	let rawBody: unknown;
	try {
		rawBody = await request.json();
	} catch {
		return json({ error: 'Invalid JSON body' }, { status: 400 });
	}
	if (!rawBody || typeof rawBody !== 'object' || Array.isArray(rawBody)) {
		return json({ error: 'Request body must be a JSON object' }, { status: 400 });
	}
	const action = (rawBody as Record<string, unknown>).action;
	if (action !== 'read' && action !== 'acknowledge' && action !== 'unread') {
		return json({ error: 'action must be "read", "acknowledge", or "unread".' }, { status: 400 });
	}

	const updated = setBulletinReceipt(params.id, actor, action, isElevated);
	if (!updated) {
		return json({ error: 'Bulletin post not found' }, { status: 404 });
	}
	emitLiveEvent('bulletin');
	return json({ post: updated });
};

/** Elevated edit / pin / unpin / reset receipts. */
export const PATCH: RequestHandler = async ({ params, request, locals }) => {
	const actor = getBulletinReviewerActor(locals.reviewer, locals.isMockDev);
	if (!actor) {
		return json({ error: 'Authentication required' }, { status: 401 });
	}
	const isElevated = locals.isMockDev || canManageProgramConfig(locals.reviewer?.roles ?? []);
	if (!isElevated) {
		return json(
			{ error: 'Only 2nd-pass reviewers, POCs, and organizers can edit bulletins.' },
			{ status: 403 }
		);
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

	try {
		const updated = updateBulletinPost(
			params.id,
			{
				...(typeof body.title === 'string' ? { title: body.title } : {}),
				...(typeof body.body === 'string' ? { body: body.body } : {}),
				...(typeof body.tag === 'string' ? { tag: body.tag as BulletinTag } : {}),
				...(typeof body.scope === 'string' ? { scope: body.scope as BulletinScope } : {}),
				...(typeof body.audience === 'string'
					? { audience: body.audience as BulletinAudience }
					: {}),
				...(typeof body.pinned === 'boolean' ? { pinned: body.pinned } : {}),
				...(body.expiresAt === null || typeof body.expiresAt === 'string'
					? { expiresAt: body.expiresAt as string | null }
					: {}),
				...(body.resetReceipts === true ? { resetReceipts: true } : {})
			},
			actor
		);
		if (!updated) {
			return json({ error: 'Bulletin post not found' }, { status: 404 });
		}
		emitLiveEvent('bulletin');
		const view = getBulletinPostView(updated.id, actor.key, isElevated);
		return json({ post: view });
	} catch (err) {
		return json(
			{ error: err instanceof Error ? err.message : 'Failed to update bulletin post' },
			{ status: 400 }
		);
	}
};

/** Elevated delete. */
export const DELETE: RequestHandler = async ({ params, locals }) => {
	const actor = getBulletinReviewerActor(locals.reviewer, locals.isMockDev);
	if (!actor) {
		return json({ error: 'Authentication required' }, { status: 401 });
	}
	const isElevated = locals.isMockDev || canManageProgramConfig(locals.reviewer?.roles ?? []);
	if (!isElevated) {
		return json(
			{ error: 'Only 2nd-pass reviewers, POCs, and organizers can delete bulletins.' },
			{ status: 403 }
		);
	}
	const deleted = deleteBulletinPost(params.id);
	if (!deleted) {
		return json({ error: 'Bulletin post not found' }, { status: 404 });
	}
	emitLiveEvent('bulletin');
	return json({ ok: true });
};
