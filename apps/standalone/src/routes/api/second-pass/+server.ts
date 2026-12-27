import { json } from '@sveltejs/kit';
import { jsonWithEtag } from '$lib/server/http-cache';
import { store } from '$lib/server/store';
import { canManageProgramConfig } from '$lib/server/ysws-config-store';
import type { RequestHandler } from './$types';

export const GET: RequestHandler = async ({ request, locals }) => {
	if (!locals.isMockDev) {
		const reviewer = locals.reviewer;
		if (!reviewer) return json({ error: 'Authentication required' }, { status: 401 });
		if (!canManageProgramConfig(reviewer.roles)) {
			return json({ error: 'Elevated role required to access second-pass queue' }, { status: 403 });
		}
	}
	const items = await store.listQueue('second_pass');
	return jsonWithEtag(request, { items });
};
