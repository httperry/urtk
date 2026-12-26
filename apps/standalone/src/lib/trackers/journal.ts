import { isHostConnectorConfigured } from '$lib/server/connector';
import {
	buildActivityDaysFromSpans,
	type TimeTrackerAdapter,
	type TrackerEvidenceReport,
	type TrackerFetchInput,
	type TrackerProjectStat
} from './types';

function computeStreak(days: Array<{ seconds: number }>): number {
	let best = 0;
	let cur = 0;
	for (const d of days) {
		if (d.seconds > 0) {
			cur++;
			if (cur > best) best = cur;
		} else {
			cur = 0;
		}
	}
	return best;
}

export const journalAdapter: TimeTrackerAdapter = {
	id: 'journal',
	label: 'Journal',
	color: '#f59e0b',
	capabilities: ['manual_journal'],
	isConfigured() {
		return (
			isHostConnectorConfigured() ||
			(process.env.NODE_ENV !== 'production' && process.env.URTK_USE_MOCK === '1')
		);
	},
	async fetchReport(input: TrackerFetchInput): Promise<TrackerEvidenceReport | null> {
		const entries = input.journalEntries ?? [];
		const spans = entries
			.filter((e) => e.loggedAt && Number.isFinite(e.hours) && e.hours > 0)
			.map((e) => ({
				start_time: e.loggedAt,
				duration: Math.round(e.hours * 3600)
			}));

		const totalSeconds = spans.reduce((s, x) => s + x.duration, 0);
		const activityDays = buildActivityDaysFromSpans(spans, 252);
		const activeDayCount = activityDays.filter((d) => d.seconds > 0).length;

		const projects: TrackerProjectStat[] = [...entries]
			.filter((e) => Number.isFinite(e.hours) && e.hours > 0)
			.sort((a, b) => b.hours - a.hours)
			.slice(0, 6)
			.map((e) => {
				const seconds = Math.round(e.hours * 3600);
				return {
					name: e.title?.trim() || 'Journal entry',
					seconds,
					percent: totalSeconds > 0 ? Math.round((seconds / totalSeconds) * 100) : 0
				};
			});

		return {
			trackerId: 'journal',
			label: 'Journal',
			color: '#f59e0b',
			capabilities: ['manual_journal'],
			pass: 'first_pass',
			source: input.useMock ? 'mock' : 'live',
			projectName: input.projectName,
			totalSeconds,
			streakDays: computeStreak(activityDays),
			dailyAverageSeconds: activeDayCount > 0 ? Math.round(totalSeconds / activeDayCount) : 0,
			activityDays,
			languages: [],
			projects
		};
	}
};
