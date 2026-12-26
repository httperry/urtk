import { getEnabledTimeTrackers, resolveYswsConfig, type YswsConfig } from '$lib/ysws-config';
import { code-trackerAdapter } from './code-tracker';
import { journalAdapter } from './journal';
import { external-trackerAdapter } from './external-tracker';
import { lapseAdapter } from './lapse';
import {
	redactReportForPass,
	type ReviewPassLevel,
	type TimeTrackerAdapter,
	type TrackerEvidenceReport,
	type TrackerFetchInput
} from './types';

export const BUILTIN_TRACKER_ADAPTERS: Record<string, TimeTrackerAdapter> = {
	code-tracker: code-trackerAdapter,
	external-tracker: external-trackerAdapter,
	journal: journalAdapter,
	lapses: lapseAdapter
};

export function getTrackerAdapter(id: string): TimeTrackerAdapter | null {
	return BUILTIN_TRACKER_ADAPTERS[id] ?? null;
}

/**
 * Load all enabled time-tracker reports for a ship, strictly redacted for the
 * caller's review pass (`first_pass` hides trust signals, agent/AI splits, and Inspect notes).
 */
export async function loadShipTrackerReports(
	input: TrackerFetchInput,
	pass: ReviewPassLevel,
	config: YswsConfig = resolveYswsConfig(),
	includeIds?: string[]
): Promise<TrackerEvidenceReport[]> {
	const enabledTrackers = getEnabledTimeTrackers(config);
	const trackerMap = new Map(enabledTrackers.map((t) => [t.id, t]));
	const enabled = enabledTrackers
		.map((t) => t.id)
		.filter((id) => Boolean(BUILTIN_TRACKER_ADAPTERS[id]));
	const targetIds = includeIds?.length
		? includeIds.filter((id) => enabled.includes(id) && Boolean(BUILTIN_TRACKER_ADAPTERS[id]))
		: enabled.length > 0
			? enabled
			: ['code-tracker'];

	const settled = await Promise.all(
		targetIds.map((id) => {
			const meta = trackerMap.get(id);
			return BUILTIN_TRACKER_ADAPTERS[id].fetchReport({
				...input,
				baseUrl: meta?.baseUrl || input.baseUrl
			});
		})
	);

	return settled
		.filter((r): r is TrackerEvidenceReport => r !== null)
		.map((r) => redactReportForPass(r, pass));
}
