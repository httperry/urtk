import { json } from '@sveltejs/kit';
import type { ProjectKind } from '@urtk/types';
import { isMockDevMode, resolveReviewer } from '$lib/server/auth';
import { jsonWithEtag } from '$lib/server/http-cache';
import { emitLiveEvent } from '$lib/server/live-events';
import { store } from '$lib/server/store';
import { canManageProgramConfig } from '$lib/server/ysws-config-store';
import type { RequestHandler } from './$types';

const ALLOWED_KINDS = new Set<ProjectKind | 'both'>(['hardware', 'software', 'both']);
const MAX_RUBRIC_ITEMS = 100;

async function ensureConfigRole(cookies: Parameters<typeof resolveReviewer>[0]) {
	if (isMockDevMode()) return null;
	const reviewer = await resolveReviewer(cookies);
	if (!reviewer) return json({ error: 'Authentication required' }, { status: 401 });
	if (!canManageProgramConfig(reviewer.roles)) {
		return json({ error: 'Elevated role required to manage checklist items' }, { status: 403 });
	}
	return null;
}

export const GET: RequestHandler = async ({ url, request }) => {
	const rawKind = url.searchParams.get('kind');
	const kind = rawKind === 'hardware' || rawKind === 'software' ? rawKind : undefined;
	return jsonWithEtag(request, { items: store.listRubric(kind) });
};

export const POST: RequestHandler = async ({ request, cookies }) => {
	const denied = await ensureConfigRole(cookies);
	if (denied) return denied;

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
	const key = typeof body.key === 'string' ? body.key.trim() : '';
	const label = typeof body.label === 'string' ? body.label.trim() : '';
	const kind = body.kind;
	if (!key || !label || typeof kind !== 'string' || !ALLOWED_KINDS.has(kind as ProjectKind | 'both')) {
		return json({ error: 'key, label, and kind (hardware|software|both) are required' }, { status: 400 });
	}
	if (key.length > 80 || label.length > 200) {
		return json({ error: 'key (max 80) or label (max 200) exceeds length limit' }, { status: 400 });
	}
	if (body.description !== undefined && (typeof body.description !== 'string' || body.description.length > 500)) {
		return json({ error: 'description must be a string up to 500 characters' }, { status: 400 });
	}
	if (body.required !== undefined && typeof body.required !== 'boolean') {
		return json({ error: 'required must be a boolean' }, { status: 400 });
	}
	const sortOrder =
		body.sortOrder === undefined
			? 99
			: typeof body.sortOrder === 'number' && Number.isFinite(body.sortOrder)
				? Math.max(0, Math.min(1000, Math.floor(body.sortOrder)))
				: (null as never);
	if (sortOrder === null) {
		return json({ error: 'sortOrder must be a finite number' }, { status: 400 });
	}
	if (store.listRubric().length >= MAX_RUBRIC_ITEMS) {
		return json({ error: `Maximum of ${MAX_RUBRIC_ITEMS} checklist items reached` }, { status: 400 });
	}

	const item = store.addRubricItem({
		key,
		label,
		kind: kind as ProjectKind | 'both',
		description: typeof body.description === 'string' ? body.description.trim() : undefined,
		required: body.required ?? true,
		sortOrder
	});
	emitLiveEvent('checklist');
	return json({ item }, { status: 201 });
};

export const DELETE: RequestHandler = async ({ url, cookies }) => {
	const denied = await ensureConfigRole(cookies);
	if (denied) return denied;

	const id = url.searchParams.get('id')?.trim();
	if (!id || id.length > 100) return json({ error: 'id query param required' }, { status: 400 });
	const ok = store.deleteRubricItem(id);
	if (!ok) return json({ error: 'Checklist item not found' }, { status: 404 });
	emitLiveEvent('checklist');
	return json({ ok: true });
};
