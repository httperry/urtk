import { error } from '@sveltejs/kit';
import type { LayoutServerLoad } from './$types';
import { hasAnyReviewerRole, isMockDevMode, resolveReviewer } from '$lib/server/auth';
import { getResolvedYswsConfig } from '$lib/server/ysws-config-store';

export const load: LayoutServerLoad = async ({ cookies }) => {
	const mockDev = isMockDevMode();
	const reviewer = await resolveReviewer(cookies);
	const isReviewer = mockDev ? true : Boolean(reviewer && hasAnyReviewerRole(reviewer.roles));

	// Return a generic 404 for unauthenticated visitors or signed-in users with no reviewer role
	// so private review routes cannot be enumerated.
	if (!isReviewer) {
		error(404, 'Not Found');
	}

	const cfg = getResolvedYswsConfig();
	return {
		isReviewer: true,
		yswsBranding: cfg.branding,
		yswsSearch: cfg.search
	};
};
