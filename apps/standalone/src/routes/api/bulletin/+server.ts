import { json } from '@sveltejs/kit';
import {
	createBulletinPost,
	getBulletinPostView,
	getBulletinReviewerActor,
	listBulletinPosts,
	type BulletinAudience,
	type BulletinScope,
	type BulletinTag
} from '$lib/server/bulletin-store';
import { isCustomEmojisEnabled } from '$lib/server/emojis';
import { jsonWithEtag } from '$lib/server/http-cache';
import { emitLiveEvent } from '$lib/server/live-events';
import { isImageUploadConfigured } from '$lib/server/image-upload';
import { canManageProgramConfig } from '$lib/server/ysws-config-store';
import type { RequestHandler } from './$types';

export const GET: RequestHandler = async ({ request, locals }) => {
	const actor = getBulletinReviewerActor(locals.reviewer, locals.isMockDev);
	if (!actor) {
		return json({ error: 'Authentication required' }, { status: 401 });
	}
	const isElevated = locals.isMockDev || canManageProgramConfig(locals.reviewer?.roles ?? []);
	const { posts, unreadCount } = listBulletinPosts({
		reviewerKey: actor.key,
		isElevated
	});

	return jsonWithEtag(request, {
		posts,
		unreadCount,
		isElevated,
		uploadsConfigured: await isImageUploadConfigured(),
		emojisEnabled: isCustomEmojisEnabled()
	});
};

export const POST: RequestHandler = async ({ request, locals }) => {
	const actor = getBulletinReviewerActor(locals.reviewer, locals.isMockDev);
	if (!actor) {
		return json({ error: 'Authentication required' }, { status: 401 });
	}
	const isElevated = locals.isMockDev || canManageProgramConfig(locals.reviewer?.roles ?? []);
	if (!isElevated) {
		return json(
			{ error: 'Only 2nd-pass reviewers, POCs, and organizers can publish bulletins.' },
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

	const title = typeof body.title === 'string' ? body.title : '';
	const markdown = typeof body.body === 'string' ? body.body : '';
	if (!title.trim() || !markdown.trim()) {
		return json({ error: 'Title and body are required.' }, { status: 400 });
	}

	try {
		const created = createBulletinPost(
			{
				title,
				body: markdown,
				tag: typeof body.tag === 'string' ? (body.tag as BulletinTag) : undefined,
				scope: typeof body.scope === 'string' ? (body.scope as BulletinScope) : undefined,
				audience:
					typeof body.audience === 'string' ? (body.audience as BulletinAudience) : undefined,
				pinned: Boolean(body.pinned),
				expiresAt: typeof body.expiresAt === 'string' ? body.expiresAt : null
			},
			actor
		);
		emitLiveEvent('bulletin');
		const view = getBulletinPostView(created.id, actor.key, isElevated);
		return json({ post: view }, { status: 201 });
	} catch (err) {
		return json(
			{ error: err instanceof Error ? err.message : 'Failed to create bulletin post' },
			{ status: 400 }
		);
	}
};
