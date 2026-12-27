import { EXPRESS_QUEUE_CAP, scoreQueueItem, sortQueueItems } from '$lib/queue-scoring';
import { canManageQueuePriority, getPriorityRule } from '$lib/server/queue-priority';
import { getYswsConfigOverrideForSsr } from '$lib/server/ysws-config-store';
import { store } from '$lib/server/store';
import { checkHostHealth, getHostConnector, isHostConnectorConfigured, type ActivityPoint } from '$lib/server/connector';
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

export const load: PageServerLoad = async ({ locals }) => {
	const reviewer = locals.reviewer;
	const dbConfigured = isHostConnectorConfigured();
	const usingMock = !dbConfigured && process.env.URTK_USE_MOCK === '1';
	const priorityRule = getPriorityRule();
	const roles = reviewer?.roles ?? [];
	const canManagePriority = canManageQueuePriority(roles);
	const viewer = reviewer
		? { slackId: reviewer.slackId, userId: reviewer.userId, name: reviewer.name }
		: undefined;

	// Stream overview metrics, queue preview, activity series & health check unawaited
	// so the shell + shimmer skeletons (or cached SWR snapshot) flush immediately.
	const streamedOverview = Promise.all([
		store.listQueue(),
		checkHostHealth(),
		getHostConnector()
			.then((c) => (c.isConfigured() ? c.getActivitySeries(30) : []))
			.catch(() => [])
	]).then(([rawItems, dbHealth, rawActivity]) => {
		const activitySeries = dbHealth.connected
			? rawActivity
			: usingMock
				? buildDemoActivitySeries(30)
				: [];

		const items = sortQueueItems(
			rawItems.map((item) => scoreQueueItem(item, priorityRule, Date.now(), viewer)),
			'smart',
			priorityRule
		);

		// Single-pass stats fold over items (avoids 10+ separate filter iterations)
		let expressShown = 0;
		let expressOverflow = 0;
		let resubCount = 0;
		let resubLow = 0;
		let resubMed = 0;
		let resubHigh = 0;
		let hardwareCount = 0;
		let softwareCount = 0;
		let flaggedCount = 0;
		let highFlagCount = 0;
		let claimedCount = 0;
		let secondPassReady = 0;
		let ageUnder7 = 0;
		let age7to30 = 0;
		let ageOver30 = 0;
		let oldestWaitDays = 0;
		const tierCounts = [0, 0, 0, 0];
		const waits: number[] = [];

		for (const i of items) {
			if (i.isExpressResub) expressShown++;
			if (i.isExpressOverflow) expressOverflow++;
			if (i.shipType === 'resubmission') {
				resubCount++;
				if (i.returnSeverity === 'low') resubLow++;
				else if (i.returnSeverity === 'high') resubHigh++;
				else resubMed++;
			}
			if (i.kind === 'hardware') hardwareCount++;
			else if (i.kind === 'software') softwareCount++;
			if (i.flagCount > 0) flaggedCount++;
			if (i.highFlagCount > 0) highFlagCount++;
			if (i.claimedBy) claimedCount++;
			if (i.reviewStage === 'first_pass') secondPassReady++;
			const w = i.daysQueued ?? 0;
			waits.push(w);
			if (w > oldestWaitDays) oldestWaitDays = w;
			if (w < 7) ageUnder7++;
			else if (w < 30) age7to30++;
			else ageOver30++;
			if (i.tier && i.tier >= 1 && i.tier <= 4) tierCounts[i.tier - 1]++;
		}
		const expressTotal = expressShown + expressOverflow;
		const medianWaitDays = computeMedian(waits);

		const ageBuckets = [
			{ label: 'Under 7d', count: ageUnder7, color: '#22c55e' },
			{ label: '7–30d', count: age7to30, color: '#f59e0b' },
			{ label: 'Over 30d', count: ageOver30, color: '#f43f5e' }
		];

		const tierBuckets = [
			{ label: 'Tier 1', short: 'T1', count: tierCounts[0], color: '#22c55e' },
			{ label: 'Tier 2', short: 'T2', count: tierCounts[1], color: '#6366f1' },
			{ label: 'Tier 3', short: 'T3', count: tierCounts[2], color: '#f59e0b' },
			{ label: 'Tier 4', short: 'T4', count: tierCounts[3], color: '#f43f5e' }
		];

		return {
			upNext: items.slice(0, 5).map(({ projectDescription: _desc, scoreBreakdown: _sb, ...slim }) => slim),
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
			database: dbHealth
		};
	});

	return {
		streamedOverview,
		roleView: inferRoleView(roles, canManagePriority),
		roles,
		canManagePriority,
		hasActivePriorityRule: Boolean(priorityRule),
		reviewerName: reviewer?.name,
		reviewerAvatarUrl: reviewer?.avatarUrl,
		yswsConfig: getYswsConfigOverrideForSsr(),
		databaseConfigured: dbConfigured,
		usingMock
	};
};
