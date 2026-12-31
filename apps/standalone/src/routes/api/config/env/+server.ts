import { json } from '@sveltejs/kit';
import { isMockDevMode, resolveReviewer } from '$lib/server/auth';
import { applyEnvUpdates, getEnvFilePath, listEnvStatuses } from '$lib/server/env-config';
import { emitLiveEvent } from '$lib/server/live-events';
import { loadExternalModules } from '$lib/server/modules';
import { canManageProgramConfig } from '$lib/server/ysws-config-store';
import type { RequestHandler } from './$types';

function isAuthorized(roles: string[], mockDev: boolean): boolean {
	if (process.env.NODE_ENV !== 'production' && mockDev) return true;
	return canManageProgramConfig(roles);
}

export const GET: RequestHandler = async ({ cookies }) => {
	const mockDev = isMockDevMode();
	const reviewer = await resolveReviewer(cookies);
	const roles = reviewer?.roles ?? [];
	if (!isAuthorized(roles, mockDev)) {
		return json({ error: 'Elevated role required to inspect environment config' }, { status: 403 });
	}
	await loadExternalModules();
	return json({
		envFile: getEnvFilePath(),
		vars: listEnvStatuses()
	});
};

export const POST: RequestHandler = async ({ request, cookies }) => {
	const mockDev = isMockDevMode();
	const reviewer = await resolveReviewer(cookies);
	const roles = reviewer?.roles ?? [];
	if (!isAuthorized(roles, mockDev)) {
		return json({ error: 'Elevated role required to update environment config' }, { status: 403 });
	}
	let body: unknown;
	try {
		body = await request.json();
	} catch {
		return json({ error: 'Invalid JSON body' }, { status: 400 });
	}
	if (!body || typeof body !== 'object' || Array.isArray(body)) {
		return json({ error: 'Expected { updates: Record<string, string | null> }' }, { status: 400 });
	}
	const updates = (body as { updates?: Record<string, string | null> }).updates;
	if (!updates || typeof updates !== 'object' || Array.isArray(updates)) {
		return json({ error: 'Missing updates object' }, { status: 400 });
	}
	try {
		await loadExternalModules();
		const result = applyEnvUpdates(updates);
		emitLiveEvent('config');
		return json({
			ok: true,
			...result,
			vars: listEnvStatuses()
		});
	} catch {
		return json({ error: 'Failed to write .env file (check filesystem permissions)' }, { status: 500 });
	}
};
