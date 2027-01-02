import { createHash, createHmac, randomBytes, timingSafeEqual } from 'node:crypto';
import type { Cookies } from '@sveltejs/kit';
import { getResolvedYswsConfig } from './ysws-config-store';

export const SETUP_UNLOCK_COOKIE = 'urtk_setup_unlock';

const UNLOCK_TTL_MS = 12 * 60 * 60 * 1000; // 12 hours
const RATE_WINDOW_MS = 60_000;
const RATE_MAX_ATTEMPTS = 8;

const ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789'; // unambiguous (no 0/O/1/I)

let activePassword: string | null = null;
let signingKey: Buffer | null = null;
let announceScheduled = false;
let announcedForPassword: string | null = null;

const attemptsByKey = new Map<string, { count: number; resetAt: number }>();

export function isSetupCompleted(): boolean {
	return Boolean(getResolvedYswsConfig().onboarding?.completed);
}

function generateReadablePassword(): string {
	const bytes = randomBytes(16);
	let chars = '';
	for (let i = 0; i < 16; i++) {
		chars += ALPHABET[bytes[i] % ALPHABET.length];
	}
	return `${chars.slice(0, 4)}-${chars.slice(4, 8)}-${chars.slice(8, 12)}-${chars.slice(12, 16)}`;
}

function ensurePassword(): string | null {
	if (isSetupCompleted()) {
		activePassword = null;
		signingKey = null;
		announcedForPassword = null;
		return null;
	}
	if (!activePassword || !signingKey) {
		activePassword = generateReadablePassword();
		signingKey = randomBytes(32);
	}
	return activePassword;
}

function printSetupBanner(password: string): void {
	const line = '─'.repeat(58);
	// Print strictly to server terminal stdout; never returned by any API endpoint.
	console.info(
		[
			'',
			`┌${line}┐`,
			'│  URTK first-time setup required                          │',
			'│                                                          │',
			`│  Setup password:  ${password.padEnd(39)}│`,
			'│  Open /onboarding as a 2nd-pass / POC / admin reviewer.  │',
			'│  All other pages return 404 until onboarding finishes.   │',
			`└${line}┘`,
			''
		].join('\n')
	);
}

/**
 * Generates a boot-time setup password while onboarding is incomplete and prints it
 * below startup logs (deferred briefly so Vite / adapter-node boot lines print first).
 */
export function ensureSetupPasswordAnnounced(): void {
	if (isSetupCompleted()) {
		invalidateSetupPassword();
		return;
	}
	const pw = ensurePassword();
	if (!pw) return;
	if (announcedForPassword === pw || announceScheduled) return;

	announceScheduled = true;
	const timer = setTimeout(() => {
		announceScheduled = false;
		if (isSetupCompleted()) {
			invalidateSetupPassword();
			return;
		}
		const current = ensurePassword();
		if (current && announcedForPassword !== current) {
			announcedForPassword = current;
			printSetupBanner(current);
		}
	}, 900);
	if (typeof timer.unref === 'function') timer.unref();
}

export function invalidateSetupPassword(): void {
	activePassword = null;
	signingKey = null;
	announcedForPassword = null;
	attemptsByKey.clear();
}

function signUnlockToken(expiresAt: number): string | null {
	const pw = ensurePassword();
	if (!pw || !signingKey) return null;
	const payload = `${expiresAt}`;
	const sig = createHmac('sha256', signingKey).update(`${pw}:${payload}`).digest('base64url');
	return `${payload}.${sig}`;
}

export function isSetupUnlocked(cookies: Cookies): boolean {
	if (isSetupCompleted()) return true;
	const pw = ensurePassword();
	if (!pw || !signingKey) return false;

	const raw = cookies.get(SETUP_UNLOCK_COOKIE);
	if (!raw) return false;
	const dot = raw.indexOf('.');
	if (dot <= 0) return false;

	const expStr = raw.slice(0, dot);
	const sig = raw.slice(dot + 1);
	const exp = Number(expStr);
	if (!Number.isFinite(exp) || exp <= Date.now()) return false;

	const expected = createHmac('sha256', signingKey).update(`${pw}:${expStr}`).digest('base64url');
	const a = Buffer.from(sig, 'utf8');
	const b = Buffer.from(expected, 'utf8');
	if (a.length !== b.length) return false;
	return timingSafeEqual(a, b);
}

export function checkSetupRateLimit(clientKey: string): { allowed: true } | { allowed: false; retryAfterSec: number } {
	const now = Date.now();
	const key = clientKey || 'unknown';
	const existing = attemptsByKey.get(key);
	if (!existing || existing.resetAt <= now) {
		return { allowed: true };
	}
	if (existing.count >= RATE_MAX_ATTEMPTS) {
		return { allowed: false, retryAfterSec: Math.max(1, Math.ceil((existing.resetAt - now) / 1000)) };
	}
	return { allowed: true };
}

export function recordFailedSetupAttempt(clientKey: string): void {
	const now = Date.now();
	const key = clientKey || 'unknown';
	const existing = attemptsByKey.get(key);
	if (!existing || existing.resetAt <= now) {
		attemptsByKey.set(key, { count: 1, resetAt: now + RATE_WINDOW_MS });
		return;
	}
	existing.count++;
}

export function clearFailedSetupAttempts(clientKey: string): void {
	attemptsByKey.delete(clientKey || 'unknown');
}

export function verifySetupPassword(candidate: string): boolean {
	if (isSetupCompleted()) return true;
	const pw = ensurePassword();
	if (!pw) return false;

	const normalized = candidate.trim().toUpperCase();
	if (!normalized) return false;

	const digestA = createHash('sha256').update(normalized, 'utf8').digest();
	const digestB = createHash('sha256').update(pw, 'utf8').digest();
	return timingSafeEqual(digestA, digestB);
}

export function setSetupUnlockCookie(cookies: Cookies): void {
	const exp = Date.now() + UNLOCK_TTL_MS;
	const token = signUnlockToken(exp);
	if (!token) return;
	cookies.set(SETUP_UNLOCK_COOKIE, token, {
		path: '/',
		httpOnly: true,
		sameSite: 'lax',
		secure: process.env.NODE_ENV === 'production',
		maxAge: Math.floor(UNLOCK_TTL_MS / 1000)
	});
}

export function clearSetupUnlockCookie(cookies: Cookies): void {
	cookies.delete(SETUP_UNLOCK_COOKIE, { path: '/' });
}
