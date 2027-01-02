import { json } from '@sveltejs/kit';
import { isMockDevMode, resolveReviewer } from '$lib/server/auth';
import { applyEnvUpdates, listEnvStatuses } from '$lib/server/env-config';
import { emitLiveEvent } from '$lib/server/live-events';
import {
	deleteModuleFileSecret,
	getModuleSetupSchemas,
	listModuleSummaries,
	loadExternalModules,
	saveModuleFileSecret,
	testLoadedModule
} from '$lib/server/modules';
import { canManageProgramConfig } from '$lib/server/ysws-config-store';
import type { RequestHandler } from './$types';

const MAX_UPLOAD_BYTES = 64 * 1024;

function isAuthorized(roles: string[], mockDev: boolean): boolean {
	if (process.env.NODE_ENV !== 'production' && mockDev) return true;
	return canManageProgramConfig(roles);
}

function buildEnvLookup() {
	return new Map(
		listEnvStatuses().map((row) => [
			row.key,
			{
				isSet: row.isSet,
				value: row.value,
				masked: row.masked,
				source: row.source
			}
		])
	);
}

export const GET: RequestHandler = async ({ cookies }) => {
	const mockDev = isMockDevMode();
	const reviewer = await resolveReviewer(cookies);
	if (!isAuthorized(reviewer?.roles ?? [], mockDev)) {
		return json({ error: 'Elevated role required to inspect modules' }, { status: 403 });
	}
	await loadExternalModules();
	const envLookup = buildEnvLookup();
	const [modules, schemas] = await Promise.all([
		listModuleSummaries(envLookup),
		getModuleSetupSchemas(envLookup)
	]);
	return json({ modules, schemas });
};

export const POST: RequestHandler = async ({ request, cookies }) => {
	const mockDev = isMockDevMode();
	const reviewer = await resolveReviewer(cookies);
	if (!isAuthorized(reviewer?.roles ?? [], mockDev)) {
		return json({ error: 'Elevated role required to configure modules' }, { status: 403 });
	}

	const contentType = request.headers.get('content-type') || '';

	if (contentType.includes('multipart/form-data')) {
		let form: FormData;
		try {
			form = await request.formData();
		} catch {
			return json({ error: 'Could not read uploaded form data' }, { status: 400 });
		}
		const moduleId = String(form.get('moduleId') ?? '').trim();
		const fieldKey = String(form.get('fieldKey') ?? '').trim();
		const file = form.get('file');
		if (!moduleId || !fieldKey) {
			return json({ error: 'Missing moduleId or fieldKey' }, { status: 400 });
		}
		if (!(file instanceof File)) {
			return json({ error: 'Missing file' }, { status: 400 });
		}
		if (file.size === 0 || file.size > MAX_UPLOAD_BYTES) {
			return json({ error: 'File must be between 1 byte and 64 KB' }, { status: 400 });
		}

		try {
			await loadExternalModules();
			const bytes = new Uint8Array(await file.arrayBuffer());
			const saved = await saveModuleFileSecret(moduleId, fieldKey, bytes, file.name);
			if (!saved.ok) {
				return json({ error: saved.error }, { status: saved.status });
			}
			applyEnvUpdates({ [saved.key]: saved.path });
			emitLiveEvent('config');
			const modules = await listModuleSummaries(buildEnvLookup());
			return json({
				ok: true,
				moduleId,
				fieldKey: saved.key,
				filename: saved.displayName,
				size: saved.size,
				modules
			});
		} catch {
			return json({ error: 'Failed to store module secret file' }, { status: 500 });
		}
	}

	let body: unknown;
	try {
		body = await request.json();
	} catch {
		return json({ error: 'Invalid JSON body' }, { status: 400 });
	}
	if (!body || typeof body !== 'object' || Array.isArray(body)) {
		return json({ error: 'Expected JSON object' }, { status: 400 });
	}
	const { action, moduleId } = body as { action?: unknown; moduleId?: unknown };
	if (action !== 'test' || typeof moduleId !== 'string' || !moduleId.trim()) {
		return json({ error: 'Unsupported action; expected { action: "test", moduleId }' }, { status: 400 });
	}

	const result = await testLoadedModule(moduleId.trim());
	if (!result.found) {
		return json({ error: result.message || 'Module not found' }, { status: 404 });
	}
	if (!result.hasTest) {
		return json({ error: result.message || 'Module does not define a test' }, { status: 400 });
	}
	return json({
		ok: result.ok,
		moduleId: moduleId.trim(),
		...(result.message ? { message: result.message } : {})
	});
};

export const DELETE: RequestHandler = async ({ request, url, cookies }) => {
	const mockDev = isMockDevMode();
	const reviewer = await resolveReviewer(cookies);
	if (!isAuthorized(reviewer?.roles ?? [], mockDev)) {
		return json({ error: 'Elevated role required to manage module secrets' }, { status: 403 });
	}

	let moduleId = url.searchParams.get('moduleId')?.trim() ?? '';
	let fieldKey = url.searchParams.get('fieldKey')?.trim() ?? '';
	if (!moduleId || !fieldKey) {
		try {
			const body = (await request.json()) as { moduleId?: unknown; fieldKey?: unknown };
			if (!moduleId && typeof body.moduleId === 'string') moduleId = body.moduleId.trim();
			if (!fieldKey && typeof body.fieldKey === 'string') fieldKey = body.fieldKey.trim();
		} catch {
			// allow missing body when params were provided
		}
	}
	if (!moduleId || !fieldKey) {
		return json({ error: 'Missing moduleId or fieldKey' }, { status: 400 });
	}

	try {
		await loadExternalModules();
		const result = await deleteModuleFileSecret(moduleId, fieldKey);
		if (!result.ok) {
			return json({ error: result.error }, { status: result.status });
		}
		applyEnvUpdates({ [result.key]: null });
		emitLiveEvent('config');
		const modules = await listModuleSummaries(buildEnvLookup());
		return json({
			ok: true,
			moduleId,
			fieldKey: result.key,
			removed: result.removed,
			modules
		});
	} catch {
		return json({ error: 'Failed to remove module secret file' }, { status: 500 });
	}
};
