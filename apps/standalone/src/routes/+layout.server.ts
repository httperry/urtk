import { error } from '@sveltejs/kit';
import type { LayoutServerLoad } from './$types';
import { hasAnyReviewerRole } from '$lib/server/auth';
import {
	getReviewerCompletedTours,
	getReviewerOnboardingKey
} from '$lib/server/onboarding-state-store';
import {
	canManageProgramConfig,
	getBrandingForSsr,
	getOnboardingForSsr,
	getResolvedYswsConfig
} from '$lib/server/ysws-config-store';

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
	const isElevatedReviewer = locals.isMockDev || canManageProgramConfig(reviewer?.roles ?? []);
	const reviewerKey = getReviewerOnboardingKey(reviewer, locals.isMockDev);
	return {
		isReviewer: true,
		isElevatedReviewer,
		yswsBranding: getBrandingForSsr(),
		yswsSearch: cfg.search,
		yswsOnboarding: getOnboardingForSsr(),
		serverCompletedTours: getReviewerCompletedTours(reviewerKey)
	};
};
