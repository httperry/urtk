/**
 * Example HostConnector template for URTK (`URTK_CONNECTOR`).
 *
 * Copy this file outside the URTK repo, implement each method against your
 * database or API, and point `URTK_CONNECTOR` to it at server startup:
 *
 *   URTK_CONNECTOR=/path/to/my-connector/index.mjs
 *
 * Full TypeScript contract: apps/standalone/src/lib/server/connector.ts
 */

export function createConnector() {
	return {
		/** Return true when required env vars (e.g. DATABASE_URL) are set. */
		isConfigured() {
			return Boolean(process.env.DATABASE_URL?.trim());
		},

		/** Returned by GET /api/health and shown in /config. */
		async healthCheck() {
			if (!process.env.DATABASE_URL?.trim()) {
				return { configured: false, connected: false };
			}
			// TODO: run a lightweight ping query (e.g. `SELECT 1`) and optional counts.
			return {
				configured: true,
				connected: true,
				stats: { waiting: 0, reviewed30d: 0 }
			};
		},

		/**
		 * Resolve a signed-in user from the host program's `session` cookie.
		 * Return `null` when unauthenticated or expired.
		 *
		 * Shape:
		 * {
		 *   userId: string,
		 *   numericUserId: number,
		 *   hcaUserId?: string,
		 *   email?: string,
		 *   slackId?: string,
		 *   name: string,
		 *   avatarUrl?: string,
		 *   roles: string[], // e.g. ['reviewer'], ['second_pass'], ['admin']
		 *   source: 'session'
		 * }
		 */
		async resolveSessionUser(_token) {
			return null;
		},

		/** Return role strings for a reviewer by Slack ID (used in local dev fallback). */
		async getReviewerRoles(_slackUserId) {
			return [];
		},

		/**
		 * Return pending queue items (`QueueItem[]` from `@urtk/types`).
		 * Optional `stageFilter`: e.g. 'first_pass' | 'second_pass'.
		 */
		async listQueue(_stageFilter) {
			return [];
		},

		/**
		 * Load full review payload for a ship ID, or `null` if not found.
		 *
		 * Shape:
		 * {
		 *   ship: ShipSnapshot,
		 *   pastProjects: PastProject[],
		 *   preChecks: PreCheckResult[],
		 *   flags: ReviewFlag[],
		 *   decision: (ReviewDecision & { decidedAt: string }) | null
		 * }
		 */
		async getShip(_id) {
			return null;
		},

		/**
		 * Used by the server-side self-review guard.
		 * Return `{ userId, numericUserId, hcaUserId?, email?, slackId? }` or `null`.
		 */
		async getShipOwnerIdentity(_id) {
			return null;
		},

		/** Return true if a ship with this ID exists. */
		async shipExists(_id) {
			return false;
		},

		/**
		 * Acquire or renew a review lock for `numericUserId`.
		 * Return `{ mine: true, expiresAt: ISOString }` or `{ mine: false, holder: string }`.
		 */
		async claimShip(_shipId, _numericUserId) {
			return {
				mine: true,
				expiresAt: new Date(Date.now() + 5 * 60_000).toISOString()
			};
		},

		/** Release a review lock owned by `numericUserId`. */
		async releaseClaim(_shipId, _numericUserId) {},

		/** Persist a new `ReviewFlag` on a ship and return it (or `null` on failure). */
		async addFlag(_shipId, _flag) {
			return null;
		},

		/** Mark a flag resolved. Return true on success. */
		async resolveFlag(_shipId, _flagId) {
			return false;
		},

		/**
		 * Persist a review decision (`ReviewDecision` from `@urtk/types`).
		 * `actor`: `{ userId?: number, slackId?: string }`
		 * `options.allowOverride`: true when an elevated reviewer edits a finalized decision.
		 * Return true on success.
		 */
		async submitDecision(_shipId, _decision, _actor, _options) {
			return false;
		},

		/**
		 * Reopen a decided ship back to `'first_pass'` or `'second_pass'`.
		 * Return `'ok' | 'not_found' | 'unsupported'`.
		 */
		async reopenShip(_shipId, _target, _actor) {
			return 'unsupported';
		},

		/**
		 * Return completed reviews for `/completed`.
		 * Shape: `{ items: CompletedReviewItem[], error?: string }`
		 */
		async listCompletedReviews() {
			return { items: [] };
		},

		/**
		 * Return daily overview chart series for the last `days` days.
		 * Shape: `Array<{ date: string, label: string, submissions: number, approvals: number, returns: number }>`
		 */
		async getActivitySeries(_days = 30) {
			return [];
		}
	};
}

export default createConnector;
