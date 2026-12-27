import { json } from '@sveltejs/kit';
import { jsonWithEtag } from '$lib/server/http-cache';
import { store } from '$lib/server/store';
import { getHostConnector, isHostConnectorConfigured } from '$lib/server/connector';
import { loadShipTrackerReports } from '$lib/trackers/registry';
import { mergeCommitsIntoActivityDays, type ReviewPassLevel } from '$lib/trackers/types';
import { getResolvedYswsConfig } from '$lib/server/ysws-config-store';
import type { RequestHandler } from './$types';

function canViewSecondPass(roles: string[]): boolean {
	const set = new Set(roles.map((r) => r.toLowerCase()));
	return (
		set.has('second_pass') ||
		set.has('2nd_pass') ||
		set.has('lead') ||
		set.has('admin') ||
		set.has('organizer') ||
		set.has('organiser') ||
		set.has('poc')
	);
}

export const GET: RequestHandler = async ({ params, url, request, locals }) => {
	const shipId = params.ship;
	const usingLiveDb = isHostConnectorConfigured();
	const usingMock =
		process.env.NODE_ENV !== 'production' && !usingLiveDb && process.env.URTK_USE_MOCK === '1';

	const reviewer = locals.reviewer;
	const isSecondPassAllowed = canViewSecondPass(reviewer?.roles ?? []);

	// Allow preview toggling strictly in offline mock mode
	const previewParam = url.searchParams.get('previewPass');
	let pass: ReviewPassLevel = isSecondPassAllowed ? 'second_pass' : 'first_pass';
	if (usingMock && (previewParam === 'first_pass' || previewParam === 'second_pass')) {
		pass = previewParam;
	}

	const ship = (
		usingLiveDb ? await (await getHostConnector()).getShip(shipId) : await store.getShip(shipId)
	)?.ship;
	if (!ship) {
		return json({ error: 'Ship not found' }, { status: 404 });
	}

	const requestedTracker = url.searchParams.get('tracker');
	const includeIds = requestedTracker ? [requestedTracker] : undefined;
	const yswsConfig = getResolvedYswsConfig();

	const journalEntries = (ship.journalEntries ?? []).map((j) => ({
		id: j.id,
		title: j.title,
		hours: Number(j.hours ?? 0),
		loggedAt: j.loggedAt ?? '',
		lapseUrls: (j.lapseLinks ?? []).map((l) => l.url).filter(Boolean)
	}));

	const rawReports = await loadShipTrackerReports(
		{
			userIdentifier: ship.maker?.trackerUserId || ship.maker?.slackId || ship.maker?.fullName,
			projectName: ship.projectName,
			journalEntries,
			useMock: usingMock
		},
		pass,
		yswsConfig,
		includeIds
	);

	const commitTimestamps = (ship.commits ?? []).map((c) => c.timestamp).filter(Boolean);
	const reports = rawReports.map((report) => {
		const { activityDays, totalCommits } = mergeCommitsIntoActivityDays(
			report.activityDays,
			commitTimestamps,
			usingMock ? ship.projectName : undefined
		);
		return {
			...report,
			activityDays,
			totalCommits
		};
	});

	return jsonWithEtag(request, {
		shipId,
		pass,
		canSwitchPreview: usingMock,
		trackers: reports
	});
};
