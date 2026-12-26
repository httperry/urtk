/**
 * Example external time-tracker module for URTK (`URTK_MODULES`).
 *
 * Copy this file outside the URTK repo, implement `fetchReport(input)`,
 * and load it at server startup:
 *
 *   URTK_MODULES=/path/to/my-tracker/index.mjs
 *
 * URTK automatically calls `redactReportForPass()` server-side before
 * returning reports to 1st-pass reviewers, stripping `agentSeconds`,
 * `focusBreakdown`, `categories`, `crossCheck`, `trust`, and `externalInspectUrl`.
 */

const TRACKER_ID = 'example-tracker';
const TRACKER_LABEL = 'Example Tracker';
const TRACKER_COLOR = '#6366f1';

/** @type {import('../apps/standalone/src/lib/trackers/types').TimeTrackerAdapter} */
export const exampleTrackerAdapter = {
	id: TRACKER_ID,
	label: TRACKER_LABEL,
	color: TRACKER_COLOR,
	capabilities: ['coding_time', 'heartbeats', 'languages', 'projects'],

	isConfigured() {
		return Boolean(process.env.EXAMPLE_TRACKER_API_KEY?.trim());
	},

	async fetchReport(input) {
		const apiKey = process.env.EXAMPLE_TRACKER_API_KEY?.trim();
		const baseUrl = (input.baseUrl || process.env.EXAMPLE_TRACKER_URL || '').trim();
		if (!apiKey || !baseUrl || !input.userIdentifier) {
			return null;
		}

		// TODO: fetch stats & spans from your tracker API using `apiKey` and `input.userIdentifier`.
		return {
			trackerId: TRACKER_ID,
			label: TRACKER_LABEL,
			color: TRACKER_COLOR,
			capabilities: ['coding_time', 'heartbeats', 'languages', 'projects'],
			pass: 'second_pass',
			source: 'live',
			projectName: input.projectName,
			totalSeconds: 0,
			streakDays: 0,
			dailyAverageSeconds: 0,
			// Array of `{ date: 'YYYY-MM-DD', seconds: number, level: 0 | 1 | 2 | 3 | 4 }`
			activityDays: [],
			// Array of `{ name: string, seconds: number, percent: number }`
			languages: [],
			projects: [],

			// Optional 2nd-pass-only fields (automatically hidden from 1st-pass reviewers):
			// agentSeconds: 1800,
			// focusBreakdown: { editing: 3600, typing: 1800, reading: 900, terminal: 600 },
			// categories: { coding: 3600, aiCoding: 1800, runningTests: 600, researching: 0 },
			// crossCheck: { label: 'Reference', seconds: 3500, status: 'ok' },
			// trust: {
			//   trustLevel: 'green', // 'green' | 'yellow' | 'red' | 'blue'
			//   trustValue: 2,
			//   inspectScore: 8,     // 1-10
			//   inspectState: 'reviewed',
			//   reviewNote: 'Optional note shown only to 2nd-pass+ reviewers',
			//   reviewerName: 'Reviewer',
			//   reviewedAt: new Date().toISOString()
			// },
			// externalInspectUrl: 'https://tracker.example.com/inspect/...'
		};
	}
};

export function createModule() {
	return {
		kind: 'tracker',
		id: TRACKER_ID,
		name: TRACKER_LABEL,
		category: 'Time tracker',
		description: 'Example external time-tracker adapter loaded via URTK_MODULES',
		requiredEnv: ['EXAMPLE_TRACKER_API_KEY'],
		// Optional: surfaced automatically in /config/environment when this module is loaded.
		envVars: [
			{
				key: 'EXAMPLE_TRACKER_API_KEY',
				group: 'Time trackers',
				label: 'Example Tracker API Key',
				description: 'Server-side bearer token for Example Tracker',
				placeholder: 'tok_...',
				secret: true
			},
			{
				key: 'EXAMPLE_TRACKER_URL',
				group: 'Time trackers',
				label: 'Example Tracker Base URL',
				description: 'Origin URL for Example Tracker API endpoints',
				placeholder: 'https://tracker.example.com',
				secret: false
			}
		],
		adapter: exampleTrackerAdapter
	};
}

export default createModule;
