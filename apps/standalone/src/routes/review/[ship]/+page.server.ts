import { error, redirect } from '@sveltejs/kit';
import { isMockDevMode, resolveReviewer } from '$lib/server/auth';
import { isPreventSelfReviewEnabled, isSamePerson } from '$lib/server/self-review';
import { store } from '$lib/server/store';
import {
	canManageProgramConfig,
	getResolvedYswsConfig,
	getYswsConfigOverride
} from '$lib/server/ysws-config-store';
import type { PageServerLoad } from './$types';

export const load: PageServerLoad = async ({ params, cookies }) => {
	const [found, reviewer, ownerIdentity] = await Promise.all([
		store.getShip(params.ship),
		resolveReviewer(cookies),
		store.getShipOwnerIdentity(params.ship)
	]);
	if (!found) error(404, 'Ship not found');

	const isElevated = isMockDevMode() || canManageProgramConfig(reviewer?.roles ?? []);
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
		reviewerName: reviewer?.name ?? 'You',
		reviewerAvatarUrl: reviewer?.avatarUrl,
		yswsConfig: getYswsConfigOverride() ?? undefined,
		isElevated,
		secondPassMode: found.ship.stage === 'second_pass' && isElevated,
		isOwnProject,
		preventSelfReview
	};
};
