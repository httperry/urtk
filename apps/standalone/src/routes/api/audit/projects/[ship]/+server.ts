import { createHash, timingSafeEqual } from 'node:crypto';
import { json } from '@sveltejs/kit';
import { store } from '$lib/server/store';
import { getHostConnector, isHostConnectorConfigured } from '$lib/server/connector';
import { loadShipTrackerReports } from '$lib/trackers/registry';
import { getResolvedYswsConfig } from '$lib/server/ysws-config-store';
import type { RequestHandler } from './$types';

const MIN_AUDIT_KEY_LENGTH = 24;
const FAIL_WINDOW_MS = 60_000;
const MAX_FAILS_PER_WINDOW = 10;
const MAX_TRACKED_IPS = 500;
const failedAttempts = new Map<string, { count: number; resetAt: number }>();

function sha256(value: string): Buffer {
	return createHash('sha256').update(value, 'utf8').digest();
}

function verifyBearerKey(authHeader: string | null, expected: string): boolean {
	if (!authHeader || !expected) return false;
	const prefix = 'Bearer ';
	if (!authHeader.startsWith(prefix)) return false;
	const token = authHeader.slice(prefix.length).trim();
	if (!token) return false;
	return timingSafeEqual(sha256(token), sha256(expected));
}

function isRateLimited(ip: string, now: number): boolean {
	const entry = failedAttempts.get(ip);
	if (!entry) return false;
	if (entry.resetAt <= now) {
		failedAttempts.delete(ip);
		return false;
	}
	return entry.count >= MAX_FAILS_PER_WINDOW;
}

function recordFailure(ip: string, now: number) {
	for (const [k, v] of failedAttempts) {
		if (v.resetAt <= now) failedAttempts.delete(k);
	}
	const entry = failedAttempts.get(ip);
	if (entry && entry.resetAt > now) {
		entry.count++;
		return;
	}
	if (failedAttempts.size >= MAX_TRACKED_IPS) {
		const oldest = failedAttempts.keys().next().value;
		if (oldest !== undefined) failedAttempts.delete(oldest);
	}
	failedAttempts.set(ip, { count: 1, resetAt: now + FAIL_WINDOW_MS });
}

/**
 * Optional read-only external audit endpoint (disabled by default).
 *
 * Designed so Fraud Squad or an external program service can query clean
 * project + time-tracker metadata with a scoped, revocable bearer key
 * (`URTK_AUDIT_API_KEY`, min 24 chars) without embedding fraud heuristics
 * or third-party runtime modules inside URTK.
 */
export const GET: RequestHandler = async ({ params, request, getClientAddress }) => {
	const expectedKey = (process.env.URTK_AUDIT_API_KEY || '').trim();
	if (expectedKey.length < MIN_AUDIT_KEY_LENGTH) {
		return json(
			{
				error: 'Audit endpoint disabled',
				message: 'Set URTK_AUDIT_API_KEY (at least 24 characters) to enable scoped read-only access.'
			},
			{ status: 503 }
		);
	}

	const clientIp = (() => {
		try {
			return getClientAddress();
		} catch {
			return 'unknown';
		}
	})();
	const now = Date.now();
	if (isRateLimited(clientIp, now)) {
		return json({ error: 'Too many failed authentication attempts' }, { status: 429 });
	}

	if (!verifyBearerKey(request.headers.get('authorization'), expectedKey)) {
		recordFailure(clientIp, now);
		return json({ error: 'Unauthorized' }, { status: 401 });
	}

	failedAttempts.delete(clientIp);

	const shipId = params.ship;
	const usingLiveDb = isHostConnectorConfigured();
	const usingMock =
		process.env.NODE_ENV !== 'production' && !usingLiveDb && process.env.URTK_USE_MOCK === '1';

	const ship = (
		usingLiveDb ? await (await getHostConnector()).getShip(shipId) : await store.getShip(shipId)
	)?.ship;
	if (!ship) {
		return json({ error: 'Ship not found' }, { status: 404 });
	}

	const trackers = await loadShipTrackerReports(
		{
			userIdentifier: ship.maker?.trackerUserId || ship.maker?.slackId || ship.maker?.fullName,
			projectName: ship.projectName,
			useMock: usingMock
		},
		'second_pass',
		getResolvedYswsConfig()
	);

	return json({
		shipId: ship.id,
		projectName: ship.projectName,
		kind: ship.kind,
		tier: ship.tier ?? null,
		repoUrl: ship.repoUrl ?? null,
		demoUrl: ship.demoUrl ?? null,
		submittedAt: ship.createdAt,
		maker: ship.maker
			? {
					id: ship.maker.id,
					name: ship.maker.fullName,
					slackId: ship.maker.slackId ?? null,
					trackerUserId: ship.maker.trackerUserId ?? null
				}
			: null,
		hours: ship.hours ?? null,
		commitsCount: ship.commits.length,
		trackers
	});
};
