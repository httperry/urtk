import type { Cookies } from '@sveltejs/kit';
import {
	gethostReviewerRoles,
	gethostSessionUser,
	type hostSessionUser
} from './host';

export const SESSION_COOKIE_NAME = 'session';

/**
 * Resolves the signed-in reviewer from host's shared HCA `session` cookie
 * when hosted on the same domain (e.g. under /review). Falls back to optional env
 * vars only in local development when no session cookie is present.
 */
export async function resolveReviewer(cookies: Cookies): Promise<hostSessionUser | null> {
	const token = cookies.get(SESSION_COOKIE_NAME);
	if (token) {
		const user = await gethostSessionUser(token);
		if (user) return user;
	}

	const envSlackId = process.env.HOST_REVIEWER_SLACK_ID?.trim() || undefined;
	const envUserIdRaw = process.env.HOST_REVIEWER_USER_ID?.trim();
	const envUserId = envUserIdRaw && /^\d+$/.test(envUserIdRaw) ? Number(envUserIdRaw) : undefined;
	if (!envSlackId && !envUserId) return null;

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
