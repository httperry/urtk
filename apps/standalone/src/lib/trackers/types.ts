import type { TimeTrackerCapability } from '@urtk/types';

export type ReviewPassLevel = 'first_pass' | 'second_pass';

export interface TrackerActivityDay {
	/** Local or UTC YYYY-MM-DD date string. */
	date: string;
	seconds: number;
	/** Repo commit count recorded on this day (optional overlay). */
	commits?: number;
	/** Combined heatmap source classification. */
	sourceKind?: 'none' | 'tracker' | 'commit' | 'both';
	/** Heatmap intensity bucket: 0 (none) to 4 (heavy). */
	level: 0 | 1 | 2 | 3 | 4;
}

export interface TrackerLanguageStat {
	name: string;
	seconds: number;
	percent: number;
}

export interface TrackerProjectStat {
	name: string;
	seconds: number;
	percent: number;
}

export interface TrackerFocusBreakdown {
	editing: number;
	typing: number;
	reading: number;
	terminal: number;
}

export interface TrackerCategoryBreakdown {
	coding: number;
	aiCoding: number;
	runningTests: number;
	researching: number;
}

export interface TrackerTrustInfo {
	/** From Read API trust_factor (e.g. 'green', 'blue', 'yellow', 'red'). */
	trustLevel?: string;
	trustValue?: number;
	/** From external-tracker Inspect Review API (1-10). */
	inspectScore?: number;
	inspectState?: 'awaiting_review' | 'reviewed';
	reviewNote?: string;
	reviewerName?: string;
	reviewedAt?: string;
}

/**
 * Full normalized report returned by any time-tracker adapter (external-tracker, code-tracker, etc.).
 * Second-pass-only fields are stripped server-side via `redactReportForPass()` before
 * sending responses to first-pass reviewers.
 */
export interface TrackerEvidenceReport {
	trackerId: string;
	label: string;
	color: string;
	capabilities: TimeTrackerCapability[];
	pass: ReviewPassLevel;
	source: 'live' | 'mock';
	projectName: string;
	totalSeconds: number;
	streakDays?: number;
	dailyAverageSeconds?: number;
	totalCommits?: number;
	activityDays: TrackerActivityDay[];
	languages: TrackerLanguageStat[];
	projects: TrackerProjectStat[];
	framesUrl?: string;
	framesCount?: number;
	/** Second-pass+ only: omitted for first-pass reviewers. */
	agentSeconds?: number;
	focusBreakdown?: TrackerFocusBreakdown;
	categories?: TrackerCategoryBreakdown;
	code-trackerCrossCheck?: {
		seconds: number;
		status: string;
	};
	trust?: TrackerTrustInfo;
	/** Optional deep link out to an external review/inspect tool (no fraud logic in URTK). */
	externalInspectUrl?: string;
	note?: string;
}

export interface TrackerFetchInput {
	/** Slack ID, external-tracker user ID, code-tracker ID, or username. */
	userIdentifier?: string;
	/** Ship/project name in URTK. */
	projectName: string;
	/** Optional specific project names configured on the tracker. */
	trackerProjects?: string[];
	/** Optional ISO-8601 window bounds. */
	startDate?: string;
	endDate?: string;
	/** Optional external-tracker Inspect project UUID (for trustScore + review note). */
	inspectProjectId?: string;
	/** Optional custom base URL configured in /config for this tracker. */
	baseUrl?: string;
	/** Optional journal entries loaded from host `journal_entries` (for Journal & Lapse adapters). */
	journalEntries?: Array<{
		id?: string;
		title?: string;
		hours: number;
		loggedAt: string;
		lapseUrls?: string[];
	}>;
	/** Force mock fallback when running offline. */
	useMock?: boolean;
}

export interface TimeTrackerAdapter {
	id: string;
	label: string;
	color: string;
	capabilities: TimeTrackerCapability[];
	isConfigured(): boolean;
	fetchReport(input: TrackerFetchInput): Promise<TrackerEvidenceReport | null>;
}

/** Convert raw heartbeat spans into 84-day (12-week) GitHub-style heatmap buckets. */
export function buildActivityDaysFromSpans(
	spans: Array<{ start_time: string | number; duration: number }>,
	daysCount = 84,
	endIso?: string
): TrackerActivityDay[] {
	const end = endIso ? new Date(endIso) : new Date();
	const endUtc = Date.UTC(end.getUTCFullYear(), end.getUTCMonth(), end.getUTCDate());
	const totals = new Map<string, number>();

	for (const span of spans) {
		const dt =
			typeof span.start_time === 'number'
				? new Date(span.start_time < 1e12 ? span.start_time * 1000 : span.start_time)
				: new Date(span.start_time);
		if (!Number.isFinite(dt.getTime())) continue;
		const key = dt.toISOString().slice(0, 10);
		totals.set(key, (totals.get(key) ?? 0) + Math.max(0, span.duration || 0));
	}

	const maxSec = Math.max(1, ...totals.values());
	const out: TrackerActivityDay[] = [];
	for (let i = daysCount - 1; i >= 0; i--) {
		const d = new Date(endUtc - i * 86_400_000);
		const date = d.toISOString().slice(0, 10);
		const seconds = Math.round(totals.get(date) ?? 0);
		let level: 0 | 1 | 2 | 3 | 4 = 0;
		if (seconds > 0) {
			const ratio = seconds / maxSec;
			if (ratio >= 0.75) level = 4;
			else if (ratio >= 0.45) level = 3;
			else if (ratio >= 0.2) level = 2;
			else level = 1;
		}
		out.push({ date, seconds, level });
	}
	return out;
}

/**
 * Deterministic seeded PRNG for clean offline mock telemetry.
 */
export function seededRandom(seedStr: string): () => number {
	let h = 2166136261 >>> 0;
	for (let i = 0; i < seedStr.length; i++) {
		h ^= seedStr.charCodeAt(i);
		h = Math.imul(h, 16777619);
	}
	let a = h >>> 0;
	return () => {
		a = (a + 0x6d2b79f5) >>> 0;
		let t = Math.imul(a ^ (a >>> 15), 1 | a);
		t ^= t + Math.imul(t ^ (t >>> 7), 61 | t);
		return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
	};
}

/**
 * Overlay repository commit counts onto tracker activity days without auto-flagging.
 * Each cell is tagged as `'none' | 'tracker' | 'commit' | 'both'` so the UI can color:
 * tracker-only with the tracker accent, commits-only green, and both purple.
 */
export function mergeCommitsIntoActivityDays(
	days: TrackerActivityDay[],
	commitTimestamps: string[],
	mockSeed?: string
): { activityDays: TrackerActivityDay[]; totalCommits: number } {
	const counts = new Map<string, number>();
	for (const ts of commitTimestamps) {
		const dt = new Date(ts);
		if (!Number.isFinite(dt.getTime())) continue;
		const key = dt.toISOString().slice(0, 10);
		counts.set(key, (counts.get(key) ?? 0) + 1);
	}

	// In mock mode, blend realistic repo commit dates so all 3 heatmap colors are visible
	if (mockSeed) {
		const rnd = seededRandom(`commits:${mockSeed}`);
		for (let i = 0; i < days.length; i++) {
			const day = days[i];
			const chance = day.seconds > 0 ? 0.52 : 0.09;
			if (rnd() < chance) {
				const add = Math.max(1, Math.round(rnd() * (day.seconds > 3600 ? 5 : 2)));
				counts.set(day.date, (counts.get(day.date) ?? 0) + add);
			}
		}
	}

	const maxSec = Math.max(1, ...days.map((d) => d.seconds));
	const maxCom = Math.max(1, ...counts.values());
	let totalCommits = 0;

	const merged = days.map((day): TrackerActivityDay => {
		const commits = counts.get(day.date) ?? 0;
		totalCommits += commits;
		const hasTracker = day.seconds > 0;
		const hasCommit = commits > 0;
		let sourceKind: 'none' | 'tracker' | 'commit' | 'both' = 'none';
		if (hasTracker && hasCommit) sourceKind = 'both';
		else if (hasTracker) sourceKind = 'tracker';
		else if (hasCommit) sourceKind = 'commit';

		let level: 0 | 1 | 2 | 3 | 4 = 0;
		if (sourceKind !== 'none') {
			const score =
				sourceKind === 'tracker'
					? day.seconds / maxSec
					: sourceKind === 'commit'
						? commits / maxCom
						: Math.max(day.seconds / maxSec, commits / maxCom);
			if (score >= 0.72) level = 4;
			else if (score >= 0.44) level = 3;
			else if (score >= 0.2) level = 2;
			else level = 1;
		}
		return {
			...day,
			commits,
			sourceKind,
			level
		};
	});

	return { activityDays: merged, totalCommits };
}

/**
 * Enforce server-side redaction so 1st-pass reviewers never receive
 * trust signals, agent/AI splits, fine focus telemetry, or Inspect review notes.
 */
export function redactReportForPass(
	report: TrackerEvidenceReport,
	pass: ReviewPassLevel
): TrackerEvidenceReport {
	if (pass === 'second_pass') {
		return { ...report, pass: 'second_pass' };
	}
	return {
		trackerId: report.trackerId,
		label: report.label,
		color: report.color,
		capabilities: report.capabilities,
		pass: 'first_pass',
		source: report.source,
		projectName: report.projectName,
		totalSeconds: report.totalSeconds,
		streakDays: report.streakDays,
		dailyAverageSeconds: report.dailyAverageSeconds,
		totalCommits: report.totalCommits,
		activityDays: report.activityDays,
		languages: report.languages,
		projects: report.projects,
		framesUrl: report.framesUrl,
		framesCount: report.framesCount
	};
}
