import type { ProjectKind, QueueItem, ReturnSeverity } from '@urtk/types';

export type QueueSortMode = 'smart' | 'oldest' | 'returns' | 'newest';
export type PriorityBoostMode = 'day' | 'pin';

export interface PriorityFilterRule {
	kind?: ProjectKind | 'all';
	minTier?: number | null;
	resubmissionsOnly?: boolean;
	highFlagsOnly?: boolean;
	query?: string;
	boostMode?: PriorityBoostMode;
	expiresAt?: string | null;
	label?: string;
	setBy?: string;
	setAt?: string;
}

export interface ReviewerIdentity {
	userId?: string;
	slackId?: string;
	name?: string;
}

export const EXPRESS_WINDOW_MS = 7 * 86_400_000; // 7 days
export const EXPRESS_QUEUE_CAP = 10;

export const RETURN_SEVERITY_ORDER: Record<ReturnSeverity, number> = {
	low: 0,
	medium: 1,
	high: 2
};

export const RETURN_SEVERITY_META: Record<
	ReturnSeverity,
	{ label: string; short: string; hint: string }
> = {
	low: { label: 'Low', short: 'Low', hint: 'Quick fix — missing image, link, or typo' },
	medium: { label: 'Medium', short: 'Medium', hint: 'Small BOM, README, or detail fixes' },
	high: { label: 'High', short: 'High', hint: 'Major rework or missing core work' }
};

export function normalizeReturnSeverity(value: unknown): ReturnSeverity | undefined {
	if (value === 'low' || value === 'medium' || value === 'high') return value;
	return undefined;
}

export function isPriorityRuleExpired(
	rule: PriorityFilterRule | null | undefined,
	nowMs = Date.now()
): boolean {
	if (!rule?.expiresAt) return false;
	const exp = Date.parse(rule.expiresAt);
	return Number.isFinite(exp) && exp <= nowMs;
}

export function getActivePriorityRule(
	rule: PriorityFilterRule | null | undefined,
	nowMs = Date.now()
): PriorityFilterRule | null {
	if (!rule || isPriorityRuleExpired(rule, nowMs)) return null;
	return rule;
}

export function matchesPriorityRule(
	item: QueueItem,
	rule: PriorityFilterRule | null | undefined,
	nowMs = Date.now()
): boolean {
	const active = getActivePriorityRule(rule, nowMs);
	if (!active) return false;
	const hasAny =
		(active.kind && active.kind !== 'all') ||
		Boolean(active.minTier) ||
		Boolean(active.resubmissionsOnly) ||
		Boolean(active.highFlagsOnly) ||
		Boolean(active.query?.trim());
	if (!hasAny) return false;

	if (active.kind && active.kind !== 'all' && item.kind !== active.kind) return false;
	if (active.minTier && (!item.tier || item.tier < active.minTier)) return false;
	if (active.resubmissionsOnly && item.shipType !== 'resubmission') return false;
	if (active.highFlagsOnly && item.highFlagCount <= 0) return false;
	if (active.query?.trim()) {
		const needle = active.query.trim().toLowerCase();
		const hay = `${item.projectName} ${item.makerName} ${item.id}`.toLowerCase();
		if (!hay.includes(needle)) return false;
	}
	return true;
}

export function describePriorityRule(rule: PriorityFilterRule | null | undefined): string {
	if (!rule) return '';
	if (rule.label?.trim()) return rule.label.trim();
	const parts: string[] = [];
	if (rule.kind && rule.kind !== 'all') {
		parts.push(rule.kind === 'hardware' ? 'Hardware' : 'Software');
	}
	if (rule.minTier) parts.push(`T${rule.minTier}+`);
	if (rule.resubmissionsOnly) parts.push('Resubmissions');
	if (rule.highFlagsOnly) parts.push('High flags');
	if (rule.query?.trim()) parts.push(`"${rule.query.trim()}"`);
	return parts.join(' · ');
}

/**
 * Formats an ISO timestamp into YYYY-MM-DD in the reviewer's local timezone
 * (or UTC on the server when tzOffsetMinutes is omitted).
 */
export function toLocalDayBucket(iso: string, tzOffsetMinutes?: number): string {
	const ms = Date.parse(iso);
	if (!Number.isFinite(ms)) return '1970-01-01';
	if (typeof tzOffsetMinutes === 'number' && Number.isFinite(tzOffsetMinutes)) {
		if (
			typeof Intl !== 'undefined' &&
			typeof Intl.DateTimeFormat === 'function' &&
			new Date().getTimezoneOffset() === tzOffsetMinutes
		) {
			try {
				const tz = Intl.DateTimeFormat().resolvedOptions().timeZone;
				if (tz) {
					const parts = new Intl.DateTimeFormat('en-CA', {
						timeZone: tz,
						year: 'numeric',
						month: '2-digit',
						day: '2-digit'
					}).formatToParts(new Date(ms));
					const y = parts.find((p) => p.type === 'year')?.value;
					const m = parts.find((p) => p.type === 'month')?.value;
					const day = parts.find((p) => p.type === 'day')?.value;
					if (y && m && day) return `${y}-${m}-${day}`;
				}
			} catch {
				// fall through to fixed-offset calculation
			}
		}
		// JS getTimezoneOffset() returns minutes *behind* UTC (e.g. IST = -330)
		const local = new Date(ms - tzOffsetMinutes * 60_000);
		return local.toISOString().slice(0, 10);
	}
	const d = new Date(ms);
	const y = d.getUTCFullYear();
	const m = String(d.getUTCMonth() + 1).padStart(2, '0');
	const day = String(d.getUTCDate()).padStart(2, '0');
	return `${y}-${m}-${day}`;
}

export function formatDayHeading(dayBucket: string, todayBucket: string, yesterdayBucket: string): string {
	if (dayBucket === todayBucket) return 'Today';
	if (dayBucket === yesterdayBucket) return 'Yesterday';
	const [y, m, d] = dayBucket.split('-').map(Number);
	if (!y || !m || !d) return dayBucket;
	const dt = new Date(Date.UTC(y, m - 1, d));
	return dt.toLocaleDateString('en-US', {
		timeZone: 'UTC',
		weekday: 'short',
		month: 'short',
		day: 'numeric',
		year: y !== Number(todayBucket.slice(0, 4)) ? 'numeric' : undefined
	});
}

function isSameReviewer(item: QueueItem, viewer: ReviewerIdentity | undefined): boolean {
	if (!viewer) return false;
	if (item.previousReviewerId) {
		if (viewer.slackId && item.previousReviewerId === viewer.slackId) return true;
		if (viewer.userId && item.previousReviewerId === viewer.userId) return true;
	}
	if (viewer.name && item.previousReviewerName) {
		return item.previousReviewerName.trim().toLowerCase() === viewer.name.trim().toLowerCase();
	}
	return false;
}

const MS_PER_DAY = 86_400_000;

export function scoreQueueItem(
	item: QueueItem,
	rule: PriorityFilterRule | null | undefined,
	nowMs = Date.now(),
	viewer?: ReviewerIdentity,
	tzOffsetMinutes?: number
): QueueItem {
	const createdMs = Date.parse(item.createdAt);
	const hasValidCreated = Number.isFinite(createdMs);
	const daysQueued = hasValidCreated ? Math.max(0, (nowMs - createdMs) / MS_PER_DAY) : 0;
	const dayBucket = toLocalDayBucket(item.createdAt, tzOffsetMinutes);

	const isResub = item.shipType === 'resubmission';
	const resubMs = isResub
		? item.resubmittedAt
			? Date.parse(item.resubmittedAt)
			: createdMs
		: NaN;
	const returnedMs = isResub && item.returnedAt ? Date.parse(item.returnedAt) : NaN;
	const daysSinceResubmission = Number.isFinite(resubMs)
		? Math.max(0, (nowMs - resubMs) / MS_PER_DAY)
		: undefined;

	const withinWeek =
		isResub &&
		Number.isFinite(resubMs) &&
		Number.isFinite(returnedMs) &&
		resubMs >= returnedMs &&
		resubMs - returnedMs <= EXPRESS_WINDOW_MS;

	const qualifiesExpress = withinWeek && isSameReviewer(item, viewer);
	const activeRule = getActivePriorityRule(rule, nowMs);
	const priorityMatched = matchesPriorityRule(item, activeRule, nowMs);

	const reasons: string[] = [];
	if (priorityMatched && activeRule) {
		reasons.push(activeRule.boostMode === 'pin' ? 'Pinned' : 'Priority');
	}
	if (item.previousStatus === 'rejected') {
		reasons.push('Prev. rejected');
	} else if (isResub) {
		if (item.returnSeverity) {
			reasons.push(`Resubmission · ${RETURN_SEVERITY_META[item.returnSeverity].short}`);
		} else {
			reasons.push('Resubmission');
		}
	}
	if (item.reviewStage === 'first_pass') {
		reasons.push('2nd pass');
	}
	if (item.highFlagCount > 0) {
		reasons.push(`${item.highFlagCount} high flag${item.highFlagCount > 1 ? 's' : ''}`);
	}

	return {
		...item,
		dayBucket,
		daysQueued: Math.round(daysQueued * 100) / 100,
		daysSinceResubmission:
			daysSinceResubmission !== undefined ? Math.round(daysSinceResubmission * 100) / 100 : undefined,
		isExpressResub: qualifiesExpress,
		isExpressOverflow: false,
		priorityMatched,
		priorityReasons: reasons
	};
}

function severityRank(item: QueueItem): number {
	return item.returnSeverity ? RETURN_SEVERITY_ORDER[item.returnSeverity] : 1; // unrated -> medium
}

function insideDayTier(item: QueueItem, rule: PriorityFilterRule | null | undefined): number {
	// 0 = Lead priority (same-day), 1 = Resubmission, 2 = Normal new / approved v2 update
	if (item.priorityMatched && rule?.boostMode !== 'pin') return 0;
	if (item.shipType === 'resubmission') return 1;
	return 2;
}

/**
 * Splits personal express resubmissions (capped at EXPRESS_QUEUE_CAP = 10, sorted
 * by low -> medium -> high then oldest first) from the normal local-day queue.
 * Overflow items beyond 10 stay in the normal date-sorted queue and automatically
 * refill the top 10 as items above them are cleared.
 */
export function sortQueueItems(
	items: QueueItem[],
	mode: QueueSortMode = 'smart',
	rule?: PriorityFilterRule | null
): QueueItem[] {
	const ts = (iso: string) => {
		const v = Date.parse(iso);
		return Number.isFinite(v) ? v : Number.MAX_SAFE_INTEGER;
	};
	const cmpOldest = (a: QueueItem, b: QueueItem) =>
		ts(a.createdAt) - ts(b.createdAt) || a.id.localeCompare(b.id);

	if (mode !== 'smart') {
		const copy = items.map((i) => ({ ...i, isExpressResub: false, isExpressOverflow: false }));
		copy.sort((a, b) => {
			if (mode === 'oldest') return cmpOldest(a, b);
			if (mode === 'newest') return ts(b.createdAt) - ts(a.createdAt) || a.id.localeCompare(b.id);
			// mode === 'returns': resubmissions first, low -> medium -> high, oldest first
			return (
				Number(b.shipType === 'resubmission') - Number(a.shipType === 'resubmission') ||
				severityRank(a) - severityRank(b) ||
				cmpOldest(a, b)
			);
		});
		return copy;
	}

	const expressCandidates = items
		.filter((i) => i.isExpressResub)
		.sort((a, b) => severityRank(a) - severityRank(b) || cmpOldest(a, b));

	const activeExpress = expressCandidates
		.slice(0, EXPRESS_QUEUE_CAP)
		.map((i) => ({ ...i, isExpressResub: true, isExpressOverflow: false }));

	const overflowIds = new Set(expressCandidates.slice(EXPRESS_QUEUE_CAP).map((i) => i.id));
	const activeIds = new Set(activeExpress.map((i) => i.id));

	const rest = items
		.filter((i) => !activeIds.has(i.id))
		.map((i) => ({
			...i,
			isExpressResub: false,
			isExpressOverflow: overflowIds.has(i.id)
		}));

	rest.sort((a, b) => {
		// Explicit global pin from a lead lifts above normal days
		if (rule?.boostMode === 'pin') {
			const pinDiff = Number(Boolean(b.priorityMatched)) - Number(Boolean(a.priorityMatched));
			if (pinDiff !== 0) return pinDiff;
		}
		// Strict oldest local day first — nobody gets left behind
		const dayA = a.dayBucket ?? toLocalDayBucket(a.createdAt);
		const dayB = b.dayBucket ?? toLocalDayBucket(b.createdAt);
		const dayDiff = dayA.localeCompare(dayB);
		if (dayDiff !== 0) return dayDiff;

		// Inside the same day: Priority > Resubmission > Normal (new / v2 update)
		const tierDiff = insideDayTier(a, rule) - insideDayTier(b, rule);
		if (tierDiff !== 0) return tierDiff;

		// Inside resubmissions on the same day: Low -> Medium -> High
		if (a.shipType === 'resubmission' && b.shipType === 'resubmission') {
			const sDiff = severityRank(a) - severityRank(b);
			if (sDiff !== 0) return sDiff;
		}

		return cmpOldest(a, b);
	});

	return [...activeExpress, ...rest];
}
