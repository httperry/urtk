import type { Cookies } from '@sveltejs/kit';
import {
	getHostConnector,
	isHostConnectorConfigured,
	type HostSessionUser
} from './connector';

export const SESSION_COOKIE_NAME = 'session';

export function isMockDevMode(): boolean {
	return (
		process.env.NODE_ENV !== 'production' &&
		!isHostConnectorConfigured() &&
		process.env.URTK_USE_MOCK === '1'
	);
}

/**
 * Returns true when the user holds at least one reviewer/staff role from the host connector.
 */
export function hasAnyReviewerRole(roles: string[] | undefined | null): boolean {
	if (!Array.isArray(roles)) return false;
	return roles.some((r) => typeof r === 'string' && r.trim().length > 0);
}

/**
 * Resolves the signed-in reviewer from the host program's shared `session` cookie
 * when hosted on the same domain (e.g. under /review). Falls back to optional env
 * vars only in local non-production development when no session cookie is present.
 */
export async function resolveReviewer(cookies: Cookies): Promise<HostSessionUser | null> {
	const token = cookies.get(SESSION_COOKIE_NAME);
	if (token && isHostConnectorConfigured()) {
		const connector = await getHostConnector();
		const user = await connector.resolveSessionUser(token);
		if (user) return user;
	}

	if (process.env.NODE_ENV === 'production') {
		return null;
	}

	const envSlackId = process.env.URTK_REVIEWER_SLACK_ID?.trim() || undefined;
	const envUserIdRaw = process.env.URTK_REVIEWER_USER_ID?.trim();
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

	const roles =
		envSlackId && isHostConnectorConfigured()
			? await (await getHostConnector()).getReviewerRoles(envSlackId)
			: [];
	return {
		userId: envUserId ? String(envUserId) : envSlackId ?? 'local',
		numericUserId: envUserId ?? 0,
		slackId: envSlackId,
		name: 'Reviewer',
		roles,
		source: 'env'
	};
}
