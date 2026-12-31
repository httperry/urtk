import { error } from '@sveltejs/kit';
import { buildMockCompletedReviews } from '$lib/server/completed';
import { isCustomEmojisEnabled } from '$lib/server/emojis';
import { isPreventSelfReviewEnabled, isSamePerson } from '$lib/server/self-review';
import { store } from '$lib/server/store';
import {
	canManageProgramConfig,
	getResolvedYswsConfig,
	getYswsConfigOverrideForSsr
} from '$lib/server/ysws-config-store';
import type { PageServerLoad } from './$types';

function formatDecisionLabel(
	outcome?: string,
	holdForSecondPass?: boolean,
	mockStatus?: string
): string | null {
	if (mockStatus === 'pending_second_pass' || holdForSecondPass) return 'Pending 2nd pass';
	if (mockStatus === 'approved' || outcome === 'approved') return 'Approved';
	if (outcome === 'approved_with_hours_cut') return 'Hours cut';
	if (mockStatus === 'returned' || outcome === 'changes_requested') return 'Returned';
	if (mockStatus === 'rejected' || outcome === 'rejected') return 'Rejected';
	return null;
}

export const load: PageServerLoad = async ({ params, locals }) => {
	const reviewer = locals.reviewer;
	const [found, ownerIdentity] = await Promise.all([
		store.getShip(params.ship),
		store.getShipOwnerIdentity(params.ship)
	]);
	if (!found) error(404, 'Completed review not found');

	const mockDev = locals.isMockDev;
	const mockItem = mockDev
		? buildMockCompletedReviews().find((c) => (c.shipId ?? c.id) === params.ship || c.id === params.ship)
		: undefined;
	const isElevated = mockDev || canManageProgramConfig(reviewer?.roles ?? []);
	const preventSelfReview = isPreventSelfReviewEnabled(getResolvedYswsConfig());
	const isOwnProject = reviewer ? isSamePerson(reviewer, ownerIdentity) : false;
	const selfReviewBlocked = preventSelfReview && isOwnProject;
	const isSuperseded =
		Array.isArray(found.ship.pastReviews) &&
		found.ship.pastReviews.some((r) => r.shipNumber > found.ship.shipNumber);

	const statusLabel = formatDecisionLabel(
		found.decision?.outcome ?? found.ship.pastReviews?.[0]?.outcome,
		found.decision?.holdForSecondPass,
		mockItem?.status
	);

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
		statusLabel,
		isOwnProject,
		preventSelfReview,
		canReopen:
			isElevated &&
			!selfReviewBlocked &&
			!isSuperseded &&
			(found.ship.stage === 'decided' || found.ship.stage === 'second_pass'),
		canEdit: isElevated && !selfReviewBlocked && !isSuperseded,
		emojisEnabled: isCustomEmojisEnabled()
	};
};
