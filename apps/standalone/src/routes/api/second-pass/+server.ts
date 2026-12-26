import { json } from '@sveltejs/kit';
import { isMockDevMode, resolveReviewer } from '$lib/server/auth';
import { store } from '$lib/server/store';
import { canManageProgramConfig } from '$lib/server/ysws-config-store';
import type { RequestHandler } from './$types';

export const GET: RequestHandler = async ({ cookies }) => {
	if (!isMockDevMode()) {
		const reviewer = await resolveReviewer(cookies);
		if (!reviewer) return json({ error: 'Authentication required' }, { status: 401 });
		if (!canManageProgramConfig(reviewer.roles)) {
			return json({ error: 'Elevated role required to access second-pass queue' }, { status: 403 });
		}
	}
	const items = await store.listQueue('second_pass');
	return json({ items });
};
