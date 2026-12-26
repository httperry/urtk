import { getExternalTrackerAdapters } from '$lib/server/modules';
import { getEnabledTimeTrackers, resolveYswsConfig, type YswsConfig } from '$lib/ysws-config';
import { journalAdapter } from './journal';
import { lapseAdapter } from './lapse';
import {
	redactReportForPass,
	type ReviewPassLevel,
	type TimeTrackerAdapter,
	type TrackerEvidenceReport,
	type TrackerFetchInput
} from './types';

export const BUILTIN_TRACKER_ADAPTERS: Record<string, TimeTrackerAdapter> = {
	journal: journalAdapter,
	lapses: lapseAdapter
};

export async function getAllTrackerAdapters(): Promise<Record<string, TimeTrackerAdapter>> {
	const external = await getExternalTrackerAdapters();
	return {
		...BUILTIN_TRACKER_ADAPTERS,
		...external
	};
}

export async function getTrackerAdapter(id: string): Promise<TimeTrackerAdapter | null> {
	const all = await getAllTrackerAdapters();
	return all[id] ?? null;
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
	const allAdapters = await getAllTrackerAdapters();
	const enabledTrackers = getEnabledTimeTrackers(config);
	const trackerMap = new Map(enabledTrackers.map((t) => [t.id, t]));
	const enabledIds = enabledTrackers
		.map((t) => t.id)
		.filter((id) => Boolean(allAdapters[id]));
	const hiddenIds = new Set(
		config.timeTrackers.filter((t) => t.visible === false).map((t) => t.id)
	);

	// External tracker modules loaded via URTK_MODULES are enabled by default
	// unless explicitly hidden in /config.
	for (const id of Object.keys(allAdapters)) {
		if (!enabledIds.includes(id) && !hiddenIds.has(id)) {
			enabledIds.push(id);
		}
	}

	const targetIds = includeIds?.length
		? includeIds.filter((id) => enabledIds.includes(id) && Boolean(allAdapters[id]))
		: enabledIds;

	const settled = await Promise.all(
		targetIds.map((id) => {
			const meta = trackerMap.get(id);
			return allAdapters[id].fetchReport({
				...input,
				baseUrl: meta?.baseUrl || input.baseUrl
			});
		})
	);

	return settled
		.filter((r): r is TrackerEvidenceReport => r !== null)
		.map((r) => redactReportForPass(r, pass));
}
