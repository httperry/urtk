import { EXPRESS_QUEUE_CAP, scoreQueueItem, sortQueueItems } from '$lib/queue-scoring';
import { resolveReviewer } from '$lib/server/auth';
import { canManageQueuePriority, getPriorityRule } from '$lib/server/queue-priority';
import { getYswsConfigOverride } from '$lib/server/ysws-config-store';
import { store } from '$lib/server/store';
import {
	checkHostHealth,
	getHostConnector,
	type ActivityPoint
} from '$lib/server/connector';
import type { PageServerLoad } from './$types';

function computeMedian(values: number[]): number {
	if (values.length === 0) return 0;
	const sorted = [...values].sort((a, b) => a - b);
	const mid = Math.floor(sorted.length / 2);
	return sorted.length % 2 === 0 ? (sorted[mid - 1] + sorted[mid]) / 2 : sorted[mid];
}

export type DashboardRoleView = 'reviewer' | 'second_pass' | 'lead';

function inferRoleView(roles: string[], canManagePriority: boolean): DashboardRoleView {
	if (canManagePriority) return 'lead';
	const norm = roles.map((r) => r.toLowerCase());
	if (norm.some((r) => r.includes('second') || r.includes('2nd'))) return 'second_pass';
	return 'reviewer';
}

function buildDemoActivitySeries(days = 30): ActivityPoint[] {
	// Deterministic smooth demo series clearly marked as demo data in the UI
	const out: ActivityPoint[] = [];
	const now = new Date();
	for (let i = days - 1; i >= 0; i--) {
		const dt = new Date(now.getTime() - i * 86_400_000);
		const t = (days - 1 - i) / Math.max(1, days - 1);
		const wave = Math.sin(t * Math.PI * 3.1) * 4 + Math.cos(t * Math.PI * 5.2) * 2.2;
		const peak = Math.exp(-Math.pow((t - 0.62) / 0.14, 2)) * 9;
		const submissions = Math.max(2, Math.round(14 + wave + peak));
		const approvals = Math.max(1, Math.round(submissions * 0.64 + Math.sin(t * 9) * 1.4));
		const returns = Math.max(0, Math.round(submissions * 0.24 + Math.cos(t * 7) * 0.9));
		out.push({
			date: dt.toISOString().slice(0, 10),
			label: dt.toLocaleDateString('en-US', { month: 'short', day: 'numeric' }),
			submissions,
			approvals,
			returns
		});
	}
	return out;
}

export const load: PageServerLoad = async ({ cookies }) => {
	const [rawItems, dbHealth, reviewer] = await Promise.all([
		store.listQueue(),
		checkHostHealth(),
		resolveReviewer(cookies)
	]);
	const usingMock = !dbHealth.configured && process.env.URTK_USE_MOCK === '1';
	const activitySeries = dbHealth.connected
		? await (await getHostConnector()).getActivitySeries(30)
		: usingMock
			? buildDemoActivitySeries(30)
			: [];

	const priorityRule = getPriorityRule();
	const roles = reviewer?.roles ?? [];
	const canManagePriority = canManageQueuePriority(roles);
	const viewer = reviewer
		? { slackId: reviewer.slackId, userId: reviewer.userId, name: reviewer.name }
		: undefined;
	const items = sortQueueItems(
		rawItems.map((item) => scoreQueueItem(item, priorityRule, Date.now(), viewer)),
		'smart',
		priorityRule
	);

	// True express count preserves overflow beyond the top-10 display limit
	const expressShown = items.filter((i) => i.isExpressResub).length;
	const expressOverflow = items.filter((i) => i.isExpressOverflow).length;
	const expressTotal = expressShown + expressOverflow;

	const resubCount = items.filter((i) => i.shipType === 'resubmission').length;
	const resubLow = items.filter((i) => i.shipType === 'resubmission' && i.returnSeverity === 'low').length;
	const resubMed = items.filter(
		(i) => i.shipType === 'resubmission' && (i.returnSeverity === 'medium' || !i.returnSeverity)
	).length;
	const resubHigh = items.filter((i) => i.shipType === 'resubmission' && i.returnSeverity === 'high').length;
	const hardwareCount = items.filter((i) => i.kind === 'hardware').length;
	const softwareCount = items.filter((i) => i.kind === 'software').length;
	const flaggedCount = items.filter((i) => i.flagCount > 0).length;
	const highFlagCount = items.filter((i) => i.highFlagCount > 0).length;
	const claimedCount = items.filter((i) => Boolean(i.claimedBy)).length;
	const secondPassReady = items.filter((i) => i.reviewStage === 'first_pass').length;
	const waits = items.map((i) => i.daysQueued ?? 0);
	const medianWaitDays = computeMedian(waits);
	const oldestWaitDays = waits.length > 0 ? Math.max(...waits) : 0;

	const ageBuckets = [
		{ label: 'Under 7d', count: waits.filter((d) => d < 7).length, color: '#22c55e' },
		{ label: '7–30d', count: waits.filter((d) => d >= 7 && d < 30).length, color: '#f59e0b' },
		{ label: 'Over 30d', count: waits.filter((d) => d >= 30).length, color: '#f43f5e' }
	];

	const tierBuckets = [
		{ label: 'Tier 1', short: 'T1', count: items.filter((i) => i.tier === 1).length, color: '#22c55e' },
		{ label: 'Tier 2', short: 'T2', count: items.filter((i) => i.tier === 2).length, color: '#6366f1' },
		{ label: 'Tier 3', short: 'T3', count: items.filter((i) => i.tier === 3).length, color: '#f59e0b' },
		{ label: 'Tier 4', short: 'T4', count: items.filter((i) => i.tier === 4).length, color: '#f43f5e' }
	];

	return {
		roleView: inferRoleView(roles, canManagePriority),
		roles,
		canManagePriority,
		hasActivePriorityRule: Boolean(priorityRule),
		upNext: items.slice(0, 5),
		ageBuckets,
		tierBuckets,
		activitySeries,
		activityIsDemo: !dbHealth.connected && usingMock,
		stats: {
			total: items.length,
			expressShown,
			expressOverflow,
			expressTotal,
			expressDisplayLimit: EXPRESS_QUEUE_CAP,
			resubCount,
			resubLow,
			resubMed,
			resubHigh,
			freshCount: Math.max(0, items.length - resubCount),
			hardwareCount,
			softwareCount,
			flaggedCount,
			highFlagCount,
			claimedCount,
			secondPassReady,
			medianWaitDays,
			oldestWaitDays,
			reviewed30d: dbHealth.stats?.reviewed30d ?? null
		},
		reviewerName: reviewer?.name,
		reviewerAvatarUrl: reviewer?.avatarUrl,
		yswsConfig: getYswsConfigOverride() ?? undefined,
		database: dbHealth,
		usingMock
	};
};
