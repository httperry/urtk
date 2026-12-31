import { error, redirect } from '@sveltejs/kit';
import { isCustomEmojisEnabled } from '$lib/server/emojis';
import { isPreventSelfReviewEnabled, isSamePerson } from '$lib/server/self-review';
import { store } from '$lib/server/store';
import {
	canManageProgramConfig,
	getResolvedYswsConfig,
	getYswsConfigOverrideForSsr
} from '$lib/server/ysws-config-store';
import type { PageServerLoad } from './$types';

export const load: PageServerLoad = async ({ params, locals }) => {
	const reviewer = locals.reviewer;
	const [found, ownerIdentity] = await Promise.all([
		store.getShip(params.ship),
		store.getShipOwnerIdentity(params.ship)
	]);
	if (!found) error(404, 'Ship not found');

	const isElevated = locals.isMockDev || canManageProgramConfig(reviewer?.roles ?? []);
	if (found.ship.stage === 'decided') {
		redirect(307, `/completed/${encodeURIComponent(params.ship)}`);
	}
	if (found.ship.stage === 'second_pass' && !isElevated) {
		redirect(307, `/completed/${encodeURIComponent(params.ship)}`);
	}

	const preventSelfReview = isPreventSelfReviewEnabled(getResolvedYswsConfig());
	const isOwnProject = reviewer ? isSamePerson(reviewer, ownerIdentity) : false;

	return {
		shipId: params.ship,
		initialShipPayload: {
			ship: found.ship,
			pastProjects: found.pastProjects,
			rubric: found.rubric,
			preChecks: found.preChecks,
			flags: found.flags
		},
		reviewerName: reviewer?.name ?? 'You',
		reviewerAvatarUrl: reviewer?.avatarUrl,
		draftScopeKey: (reviewer?.userId || reviewer?.slackId || reviewer?.email || reviewer?.name || 'anon').toLowerCase(),
		yswsConfig: getYswsConfigOverrideForSsr(),
		isElevated,
		secondPassMode: found.ship.stage === 'second_pass' && isElevated,
		isOwnProject,
		preventSelfReview,
		emojisEnabled: isCustomEmojisEnabled()
	};
};
