import { error } from '@sveltejs/kit';
import type { LayoutServerLoad } from './$types';
import { hasAnyReviewerRole } from '$lib/server/auth';
import { getBrandingForSsr, getResolvedYswsConfig } from '$lib/server/ysws-config-store';

export const load: LayoutServerLoad = async ({ locals }) => {
	const reviewer = locals.reviewer;
	const isReviewer = locals.isMockDev
		? true
		: Boolean(reviewer && hasAnyReviewerRole(reviewer.roles));

	// Return a generic 404 for unauthenticated visitors or signed-in users with no reviewer role
	// so private review routes cannot be enumerated.
	if (!isReviewer) {
		error(404, 'Not Found');
	}

	const cfg = getResolvedYswsConfig();
	return {
		isReviewer: true,
		yswsBranding: getBrandingForSsr(),
		yswsSearch: cfg.search
	};
};
