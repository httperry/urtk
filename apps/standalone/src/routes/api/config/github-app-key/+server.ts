import { chmodSync, existsSync, mkdirSync, renameSync, unlinkSync, writeFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { join, resolve } from 'node:path';
import { randomUUID } from 'node:crypto';
import { json } from '@sveltejs/kit';
import { isMockDevMode, resolveReviewer } from '$lib/server/auth';
import { applyEnvUpdates, listEnvStatuses } from '$lib/server/env-config';
import { emitLiveEvent } from '$lib/server/live-events';
import { canManageProgramConfig } from '$lib/server/ysws-config-store';
import type { RequestHandler } from './$types';

const MAX_PEM_BYTES = 16 * 1024;
const MANAGED_KEY_NAME = 'github-app.private-key.pem';

function isAuthorized(roles: string[], mockDev: boolean): boolean {
	if (process.env.NODE_ENV !== 'production' && mockDev) return true;
	return canManageProgramConfig(roles);
}

function getSecretsDir(): string {
	return resolve(process.env.URTK_SECRETS_DIR || join(homedir(), '.config', 'urtk', 'secrets'));
}

function isValidPrivateKeyPem(text: string): boolean {
	const trimmed = text.trim();
	return (
		/^-----BEGIN (?:RSA |EC )?PRIVATE KEY-----/.test(trimmed) &&
		/-----END (?:RSA |EC )?PRIVATE KEY-----\s*$/.test(trimmed)
	);
}

export const POST: RequestHandler = async ({ request, cookies }) => {
	const mockDev = isMockDevMode();
	const reviewer = await resolveReviewer(cookies);
	if (!isAuthorized(reviewer?.roles ?? [], mockDev)) {
		return json({ error: 'Elevated role required' }, { status: 403 });
	}

	const contentType = request.headers.get('content-type') || '';
	if (!contentType.includes('multipart/form-data')) {
		return json({ error: 'Expected multipart/form-data with a .pem file' }, { status: 400 });
	}

	let form: FormData;
	try {
		form = await request.formData();
	} catch {
		return json({ error: 'Could not read uploaded form data' }, { status: 400 });
	}

	const file = form.get('file');
	if (!(file instanceof File)) {
		return json({ error: 'Missing .pem file' }, { status: 400 });
	}
	if (file.size === 0 || file.size > MAX_PEM_BYTES) {
		return json({ error: 'Private key file must be between 1 byte and 16 KB' }, { status: 400 });
	}

	const text = await file.text();
	if (!isValidPrivateKeyPem(text)) {
		return json({ error: 'That file does not look like a valid PEM private key' }, { status: 400 });
	}

	const secretsDir = getSecretsDir();
	mkdirSync(secretsDir, { recursive: true, mode: 0o700 });
	try {
		chmodSync(secretsDir, 0o700);
	} catch {
		// ignore on filesystems without POSIX chmod
	}

	const dest = join(secretsDir, MANAGED_KEY_NAME);
	const tmp = join(secretsDir, `.${MANAGED_KEY_NAME}.${randomUUID()}.tmp`);
	writeFileSync(tmp, text.trim() + '\n', { mode: 0o600 });
	renameSync(tmp, dest);
	try {
		chmodSync(dest, 0o600);
	} catch {
		// ignore
	}

	applyEnvUpdates({
		GITHUB_APP_PRIVATE_KEY_PATH: dest,
		GITHUB_APP_PRIVATE_KEY: null
	});
	emitLiveEvent('config');

	return json({
		ok: true,
		hasAppPrivateKey: true,
		filename: file.name,
		size: file.size
	});
};

export const DELETE: RequestHandler = async ({ cookies }) => {
	const mockDev = isMockDevMode();
	const reviewer = await resolveReviewer(cookies);
	if (!isAuthorized(reviewer?.roles ?? [], mockDev)) {
		return json({ error: 'Elevated role required' }, { status: 403 });
	}

	const envByKey = new Map(listEnvStatuses().map((v) => [v.key, v]));
	const currentPath = envByKey.get('GITHUB_APP_PRIVATE_KEY_PATH')?.value ?? '';
	const managedPath = join(getSecretsDir(), MANAGED_KEY_NAME);
	if (currentPath === managedPath && existsSync(managedPath)) {
		try {
			unlinkSync(managedPath);
		} catch {
			// ignore
		}
	}

	applyEnvUpdates({
		GITHUB_APP_PRIVATE_KEY_PATH: null,
		GITHUB_APP_PRIVATE_KEY: null
	});
	emitLiveEvent('config');

	return json({ ok: true, hasAppPrivateKey: false });
};
