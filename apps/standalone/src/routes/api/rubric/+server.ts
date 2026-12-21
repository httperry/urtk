import { json } from '@sveltejs/kit';
import type { ProjectKind } from '@urtk/types';
import { store } from '$lib/server/store';
import type { RequestHandler } from './$types';

export const GET: RequestHandler = async ({ url }) => {
	const kind = url.searchParams.get('kind') as ProjectKind | null;
	return json({ items: store.listRubric(kind ?? undefined) });
};

export const POST: RequestHandler = async ({ request }) => {
	const body = await request.json();
	if (!body?.key || !body?.label || !body?.kind) {
		return json({ error: 'key, label, and kind are required' }, { status: 400 });
	}
	const item = store.addRubricItem({
		key: body.key,
		label: body.label,
		kind: body.kind,
		description: body.description,
		required: body.required ?? true,
		sortOrder: body.sortOrder ?? 99
	});
	return json({ item }, { status: 201 });
};

export const DELETE: RequestHandler = async ({ url }) => {
	const id = url.searchParams.get('id');
	if (!id) return json({ error: 'id query param required' }, { status: 400 });
	const ok = store.deleteRubricItem(id);
	if (!ok) return json({ error: 'Rubric item not found' }, { status: 404 });
	return json({ ok: true });
};
