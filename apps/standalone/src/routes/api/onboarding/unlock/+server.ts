import { json } from '@sveltejs/kit';
import {
	checkSetupRateLimit,
	clearFailedSetupAttempts,
	isSetupCompleted,
	isSetupUnlocked,
	recordFailedSetupAttempt,
	setSetupUnlockCookie,
	verifySetupPassword
} from '$lib/server/setup-password';
import { canManageProgramConfig } from '$lib/server/ysws-config-store';
import type { RequestHandler } from './$types';

export const GET: RequestHandler = async ({ cookies, locals }) => {
	const isElevated = locals.isMockDev || canManageProgramConfig(locals.reviewer?.roles ?? []);
	if (!isElevated) {
		return json({ error: 'Not Found' }, { status: 404 });
	}
	return json({
		completed: isSetupCompleted(),
		unlocked: isSetupUnlocked(cookies)
	});
};

export const POST: RequestHandler = async ({ request, cookies, locals, getClientAddress }) => {
	const isElevated = locals.isMockDev || canManageProgramConfig(locals.reviewer?.roles ?? []);
	if (!isElevated) {
		return json({ error: 'Not Found' }, { status: 404 });
	}
	if (isSetupCompleted()) {
		return json({ ok: true, completed: true, unlocked: true });
	}

	let clientKey = 'unknown';
	try {
		clientKey = getClientAddress();
	} catch {
		clientKey = locals.reviewer?.userId ?? 'local';
	}

	const rl = checkSetupRateLimit(clientKey);
	if (!rl.allowed) {
		return json(
			{ error: `Too many attempts. Try again in ${rl.retryAfterSec}s.` },
			{ status: 429, headers: { 'Retry-After': String(rl.retryAfterSec) } }
		);
	}

	let rawBody: unknown;
	try {
		rawBody = await request.json();
	} catch {
		return json({ error: 'Invalid JSON body' }, { status: 400 });
	}
	const password =
		rawBody && typeof rawBody === 'object' && typeof (rawBody as Record<string, unknown>).password === 'string'
			? String((rawBody as Record<string, unknown>).password)
			: '';

	if (!password.trim()) {
		return json({ error: 'Enter the setup password from the server terminal.' }, { status: 400 });
	}

	if (!verifySetupPassword(password)) {
		recordFailedSetupAttempt(clientKey);
		return json({ error: 'Incorrect setup password. Check the server terminal logs.' }, { status: 403 });
	}

	clearFailedSetupAttempts(clientKey);
	setSetupUnlockCookie(cookies);
	return json({ ok: true, completed: false, unlocked: true });
};
