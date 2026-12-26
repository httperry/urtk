import type { Cookies } from '@sveltejs/kit';
import {
	gethostReviewerRoles,
	gethostSessionUser,
	ishostConfigured,
	type hostSessionUser
} from './host';

export const SESSION_COOKIE_NAME = 'session';

export function isMockDevMode(): boolean {
	return (
		process.env.NODE_ENV !== 'production' &&
		!ishostConfigured() &&
		process.env.URTK_USE_MOCK === '1'
	);
}

/**
 * Returns true when the user holds at least one reviewer/staff role from `team_members.roles`.
 */
export function hasAnyReviewerRole(roles: string[] | undefined | null): boolean {
	if (!Array.isArray(roles)) return false;
	return roles.some((r) => typeof r === 'string' && r.trim().length > 0);
}

/**
 * Resolves the signed-in reviewer from host's shared HCA `session` cookie
 * when hosted on the same domain (e.g. under /review). Falls back to optional env
 * vars only in local non-production development when no session cookie is present.
 */
export async function resolveReviewer(cookies: Cookies): Promise<hostSessionUser | null> {
	const token = cookies.get(SESSION_COOKIE_NAME);
	if (token) {
		const user = await gethostSessionUser(token);
		if (user) return user;
	}

	if (process.env.NODE_ENV === 'production') {
		return null;
	}

	const envSlackId = process.env.HOST_REVIEWER_SLACK_ID?.trim() || undefined;
	const envUserIdRaw = process.env.HOST_REVIEWER_USER_ID?.trim();
	const parsedUserId =
		envUserIdRaw && /^\d+$/.test(envUserIdRaw) ? Number(envUserIdRaw) : undefined;
	const envUserId =
		parsedUserId !== undefined && Number.isSafeInteger(parsedUserId) && parsedUserId > 0
			? parsedUserId
			: undefined;

	if (!envSlackId && !envUserId) {
		if (isMockDevMode()) {
			return {
				userId: 'mock-you',
				numericUserId: 0,
				name: 'You',
				roles: [],
				source: 'env'
			};
		}
		return null;
	}

	const roles = envSlackId ? await gethostReviewerRoles(envSlackId) : [];
	return {
		userId: envUserId ? String(envUserId) : envSlackId ?? 'local',
		numericUserId: envUserId ?? 0,
		slackId: envSlackId,
		name: 'Reviewer',
		roles,
		source: 'env'
	};
}
