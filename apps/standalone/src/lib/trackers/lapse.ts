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

export const lapseAdapter: TimeTrackerAdapter = {
	id: 'lapses',
	label: 'Lapse',
	color: '#10b981',
	capabilities: ['timelapse', 'sessions'],
	isConfigured() {
		return (
			isHostConnectorConfigured() ||
			(process.env.NODE_ENV !== 'production' && process.env.URTK_USE_MOCK === '1')
		);
	},
	async fetchReport(input: TrackerFetchInput): Promise<TrackerEvidenceReport | null> {
		const lapseEntries = (input.journalEntries ?? []).filter(
			(e) => Array.isArray(e.lapseUrls) && e.lapseUrls.length > 0
		);

		const spans = lapseEntries
			.filter((e) => e.loggedAt && Number.isFinite(e.hours) && e.hours > 0)
			.map((e) => ({
				start_time: e.loggedAt,
				duration: Math.round(e.hours * 3600)
			}));

		const allUrls = lapseEntries.flatMap((e) => e.lapseUrls ?? []).filter(Boolean);
		const totalSeconds = spans.reduce((s, x) => s + x.duration, 0);
		const activityDays = buildActivityDaysFromSpans(spans, 252);
		const activeDayCount = activityDays.filter((d) => d.seconds > 0).length;

		const projects: TrackerProjectStat[] = [...lapseEntries]
			.sort((a, b) => b.hours - a.hours)
			.slice(0, 6)
			.map((e) => {
				const seconds = Math.round(Math.max(0, e.hours) * 3600);
				return {
					name: `${e.title?.trim() || 'Timelapse session'} (${e.lapseUrls?.length ?? 1} clip${(e.lapseUrls?.length ?? 1) === 1 ? '' : 's'})`,
					seconds,
					percent: totalSeconds > 0 ? Math.round((seconds / totalSeconds) * 100) : 0
				};
			});

		return {
			trackerId: 'lapses',
			label: 'Lapse',
			color: '#10b981',
			capabilities: ['timelapse', 'sessions'],
			pass: 'first_pass',
			source: input.useMock ? 'mock' : 'live',
			projectName: input.projectName,
			totalSeconds,
			streakDays: computeStreak(activityDays),
			dailyAverageSeconds: activeDayCount > 0 ? Math.round(totalSeconds / activeDayCount) : 0,
			activityDays,
			languages: [],
			projects,
			framesUrl: allUrls[0],
			framesCount: allUrls.length
		};
	}
};
