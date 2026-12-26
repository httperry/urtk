import { Pool } from 'pg';
import type { ProjectKind, ReturnSeverity } from '@urtk/types';
import { ishostConfigured } from './host';

export type CompletedReviewStatus = 'returned' | 'approved' | 'rejected' | 'pending_second_pass';

export interface CompletedReviewItem {
	id: string;
	shipId?: string;
	projectName: string;
	kind: ProjectKind;
	tier?: number;
	coverImageUrl?: string;
	makerName: string;
	makerAvatarUrl?: string;
	reviewerName: string;
	reviewerAvatarUrl?: string;
	secondPassReviewerName?: string;
	secondPassReviewerAvatarUrl?: string;
	status: CompletedReviewStatus;
	returnSeverity?: ReturnSeverity;
	hoursLogged?: number;
	approvedHours?: number;
	completedAt: string;
	note?: string;
	isSecondPassDone?: boolean;
}

export interface CompletedReviewsResult {
	items: CompletedReviewItem[];
	source: 'database' | 'mock' | 'none';
	error?: string;
}

let completedPool: Pool | null = null;
let completedPoolUrl: string | undefined;

function getDatabaseUrl(): string | undefined {
	const raw = process.env.HOST_DATABASE_URL || process.env.DATABASE_URL;
	return raw?.trim() || undefined;
}

function getReadOnlyPool(): Pool {
	const url = getDatabaseUrl();
	if (!url) {
		throw new Error('HOST_DATABASE_URL is not configured');
	}
	if (!completedPool || completedPoolUrl !== url) {
		const prev = completedPool;
		completedPool = new Pool({
			connectionString: url,
			max: 5,
			idleTimeoutMillis: 30_000,
			connectionTimeoutMillis: 3_000
		});
		completedPool.on('error', (err) => {
			console.error('[pg] completed pool idle client error', err);
		});
		completedPoolUrl = url;
		if (prev) {
			void prev.end().catch(() => {});
		}
	}
	return completedPool;
}

function tierToNumber(tier: string | null | undefined): number | undefined {
	if (!tier) return undefined;
	const m = /^tier(\d+)$/.exec(tier);
	return m ? Number(m[1]) : undefined;
}

function joinName(first: string | null | undefined, last: string | null | undefined, fallback: string): string {
	return [first, last].filter(Boolean).join(' ').trim() || fallback;
}

function normalizeSeverity(val: string | null | undefined): ReturnSeverity | undefined {
	if (val === 'low' || val === 'medium' || val === 'high') return val;
	return undefined;
}

/**
 * Builds an ISO timestamp anchored to `daysAgo` calendar days before today
 * at the given local-friendly hour/minute (UTC-based offset with fixed clock times
 * so intra-day completion order is unmistakable across any run date).
 */
function relativeIso(daysAgo: number, hours: number, minutes: number): string {
	const now = new Date();
	const d = new Date(
		now.getFullYear(),
		now.getMonth(),
		now.getDate() - daysAgo,
		hours,
		minutes,
		0,
		0
	);
	return d.toISOString();
}

export function buildMockCompletedReviews(): CompletedReviewItem[] {
	const MU_ATLAS_RAW = 'https://raw.githubusercontent.com/httperry/muAtlas/main';
	return [
		// Today (5 reviews — all 4 statuses visible with clear finish-time order)
		{
			id: 'done-101',
			shipId: 'ship-hw-1',
			projectName: 'Project μAtlas',
			kind: 'hardware',
			tier: 3,
			coverImageUrl: `${MU_ATLAS_RAW}/Resources/blender_renders/h5715ib4.png`,
			makerName: 'Priyadarshan Mahankuda',
			reviewerName: 'Maya Chen',
			status: 'approved',
			hoursLogged: 42.5,
			approvedHours: 40.0,
			completedAt: relativeIso(0, 16, 42),
			note: '2nd pass verified Gerber DRC, BOM pricing, and NVMe differential pairs. Minor rounding trim on power rail research hours.',
			isSecondPassDone: true
		},
		{
			id: 'done-102',
			shipId: 'ship-sw-2',
			projectName: 'FocusTimer CLI',
			kind: 'software',
			tier: 1,
			makerName: 'Arjun Patel',
			reviewerName: 'Liam Torres',
			status: 'returned',
			returnSeverity: 'low',
			hoursLogged: 8.2,
			completedAt: relativeIso(0, 15, 18),
			note: 'Needs a short demo GIF in README showing desktop notifications and updated Cargo.toml version.'
		},
		{
			id: 'done-103',
			shipId: 'done-103',
			projectName: 'SplitKeys 36 Ortho',
			kind: 'hardware',
			tier: 2,
			makerName: 'Sofia Alvarez',
			reviewerName: 'Noah Brooks',
			status: 'pending_second_pass',
			hoursLogged: 19.5,
			completedAt: relativeIso(0, 13, 55),
			note: 'Cleared 1st pass: KiCad schematic & footprint review clean, BOM checked against LCSC. Held for 2nd pass sign-off.',
			isSecondPassDone: false
		},
		{
			id: 'done-104',
			shipId: 'done-104',
			projectName: 'WeatherPulse E-Ink',
			kind: 'hardware',
			tier: 2,
			makerName: 'Kaito Tanaka',
			reviewerName: 'Maya Chen',
			status: 'approved',
			hoursLogged: 24.0,
			approvedHours: 24.0,
			completedAt: relativeIso(0, 11, 27),
			note: '2nd pass complete. Deep-sleep draw matches datasheet expectations and enclosure STEP clearances look solid.',
			isSecondPassDone: true
		},
		{
			id: 'done-105',
			shipId: 'done-105',
			projectName: 'CopyPaste Landing Template',
			kind: 'software',
			tier: 1,
			makerName: 'Devon Reed',
			reviewerName: 'Hannah Kim',
			status: 'rejected',
			hoursLogged: 14.0,
			completedAt: relativeIso(0, 9, 45),
			note: 'Repository is largely an unmodified template fork with no meaningful original engineering work.'
		},

		// Yesterday (4 reviews)
		{
			id: 'done-106',
			shipId: 'done-106',
			projectName: 'PatchBay Synth MIDI',
			kind: 'hardware',
			tier: 3,
			makerName: 'Nadia Okafor',
			reviewerName: 'Noah Brooks',
			status: 'pending_second_pass',
			hoursLogged: 36.8,
			completedAt: relativeIso(1, 18, 12),
			note: '1st pass cleared. Audio DAC isolation and MIDI optocoupler look great; routed to 2nd pass for final tier-3 check.',
			isSecondPassDone: false
		},
		{
			id: 'done-107',
			shipId: 'done-107',
			projectName: 'TinySQLite Studio',
			kind: 'software',
			tier: 2,
			makerName: 'Ethan Park',
			reviewerName: 'Liam Torres',
			status: 'approved',
			hoursLogged: 28.4,
			approvedHours: 26.5,
			completedAt: relativeIso(1, 16, 5),
			note: '2nd pass complete. Verified query planner visualizer, WASM bundle builds cleanly, and live demo works offline.',
			isSecondPassDone: true
		},
		{
			id: 'done-108',
			shipId: 'done-108',
			projectName: 'SolarNode LoRa Relay',
			kind: 'hardware',
			tier: 2,
			makerName: 'Amira Hassan',
			reviewerName: 'Hannah Kim',
			status: 'returned',
			returnSeverity: 'high',
			hoursLogged: 31.2,
			completedAt: relativeIso(1, 13, 30),
			note: 'MPPT charge controller is missing thermal vias and battery protection IC. Please revise schematic and re-run DRC.'
		},
		{
			id: 'done-109',
			shipId: 'done-109',
			projectName: 'GitTrail Diff Viewer',
			kind: 'software',
			tier: 2,
			makerName: 'Tomasz Nowak',
			reviewerName: 'Maya Chen',
			status: 'returned',
			returnSeverity: 'medium',
			hoursLogged: 16.0,
			completedAt: relativeIso(1, 10, 14),
			note: 'Good prototype, but live demo throws a 500 on large commits and code-tracker session notes need clearer breakdown.'
		},

		// 3 days ago (4 reviews)
		{
			id: 'done-110',
			shipId: 'done-110',
			projectName: 'Kinetik Macro Dial',
			kind: 'hardware',
			tier: 2,
			makerName: 'Chloe Martin',
			reviewerName: 'Noah Brooks',
			status: 'approved',
			hoursLogged: 21.5,
			approvedHours: 21.5,
			completedAt: relativeIso(3, 17, 48),
			note: '2nd pass complete. Rotary encoder debounce firmware and CNC knob tolerances verified from journal photos.',
			isSecondPassDone: true
		},
		{
			id: 'done-111',
			shipId: 'done-111',
			projectName: 'MeshChat P2P',
			kind: 'software',
			tier: 3,
			makerName: 'Rohan Desai',
			reviewerName: 'Hannah Kim',
			status: 'pending_second_pass',
			hoursLogged: 48.0,
			completedAt: relativeIso(3, 14, 22),
			note: '1st pass cleared after testing WebRTC relay handshake across two browsers. Waiting on 2nd pass sign-off.',
			isSecondPassDone: false
		},
		{
			id: 'done-112',
			shipId: 'done-112',
			projectName: 'QuickNote Wrapper',
			kind: 'software',
			tier: 1,
			makerName: 'Samira Ali',
			reviewerName: 'Liam Torres',
			status: 'rejected',
			hoursLogged: 9.5,
			completedAt: relativeIso(3, 11, 5),
			note: 'Duplicate submission of previously approved project without substantial new features or updated commits.'
		},
		{
			id: 'done-113',
			shipId: 'done-113',
			projectName: 'USB-PD Bench Supply',
			kind: 'hardware',
			tier: 4,
			makerName: 'Mateo Silva',
			reviewerName: 'Maya Chen',
			status: 'approved',
			hoursLogged: 64.2,
			approvedHours: 60.0,
			completedAt: relativeIso(3, 9, 18),
			note: '2nd pass complete. 4-layer layout, buck-boost thermal analysis, and safety fusing reviewed thoroughly.',
			isSecondPassDone: true
		},

		// 5 days ago (5 reviews)
		{
			id: 'done-114',
			shipId: 'done-114',
			projectName: 'PixelForge Sprite Studio',
			kind: 'software',
			tier: 2,
			makerName: 'Grace Lin',
			reviewerName: 'Liam Torres',
			status: 'approved',
			hoursLogged: 27.6,
			approvedHours: 27.6,
			completedAt: relativeIso(5, 19, 10),
			note: '2nd pass complete. Onion-skin animation timeline and spritesheet export work cleanly in both Chrome and Firefox.',
			isSecondPassDone: true
		},
		{
			id: 'done-115',
			shipId: 'done-115',
			projectName: 'PicoScope Logic Probe',
			kind: 'hardware',
			tier: 1,
			makerName: 'Owen Gallagher',
			reviewerName: 'Noah Brooks',
			status: 'returned',
			returnSeverity: 'medium',
			hoursLogged: 11.4,
			completedAt: relativeIso(5, 16, 33),
			note: 'Missing ESD diodes on input header and BOM unit prices do not match the declared total ($18.40 vs $29.10).'
		},
		{
			id: 'done-116',
			shipId: 'done-116',
			projectName: 'ChronoHabit Sync',
			kind: 'software',
			tier: 1,
			makerName: 'Zoe Kowalski',
			reviewerName: 'Hannah Kim',
			status: 'returned',
			returnSeverity: 'low',
			hoursLogged: 12.1,
			completedAt: relativeIso(5, 14, 0),
			note: 'App works well; please attach a working public demo link instead of a localhost URL.'
		},
		{
			id: 'done-117',
			shipId: 'done-117',
			projectName: 'QuadWing Gimbal Hat',
			kind: 'hardware',
			tier: 3,
			makerName: 'Daniel Wu',
			reviewerName: 'Maya Chen',
			status: 'pending_second_pass',
			hoursLogged: 39.0,
			completedAt: relativeIso(5, 11, 47),
			note: '1st pass cleared: IMU SPI routing and servo power bus checked. Escalated for 2nd pass mechanical clearance review.',
			isSecondPassDone: false
		},
		{
			id: 'done-118',
			shipId: 'done-118',
			projectName: 'AirQuality Sense Hat',
			kind: 'hardware',
			tier: 1,
			makerName: 'Isla Bennett',
			reviewerName: 'Noah Brooks',
			status: 'rejected',
			hoursLogged: 6.5,
			completedAt: relativeIso(5, 9, 12),
			note: 'Submitted files only contain an example datasheet schematic with no custom PCB layout or build log.'
		}
	];
}

interface CompletedRow {
	id: number;
	status: string;
	reviewed_at: Date | null;
	second_pass_reviewed_at: Date | null;
	updated_at: Date;
	created_at: Date;
	claimed_hours: string | null;
	approved_hours: string | null;
	tier_at_review: string | null;
	note_to_maker: string | null;
	internal_notes: string | null;
	project_name: string;
	project_kind: ProjectKind;
	project_tier: string | null;
	cover_image_url: string | null;
	tracked_seconds: number;
	maker_first: string | null;
	maker_last: string | null;
	maker_avatar_url: string | null;
	rev_first: string | null;
	rev_last: string | null;
	rev_avatar_url: string | null;
	sp_first: string | null;
	sp_last: string | null;
	sp_avatar_url: string | null;
	return_severity: string | null;
}

const COMPLETED_REVIEWS_SQL = `
	SELECT
		s.id,
		s.status,
		s.reviewed_at,
		s.second_pass_reviewed_at,
		s.updated_at,
		s.created_at,
		s.claimed_hours,
		s.approved_hours,
		s.tier_at_review,
		s.note_to_maker,
		s.internal_notes,
		p.name AS project_name,
		p.kind AS project_kind,
		p.tier AS project_tier,
		p.cover_image_url,
		p.tracked_seconds,
		u.first_name AS maker_first,
		u.last_name AS maker_last,
		u.slack_avatar_url AS maker_avatar_url,
		ru.first_name AS rev_first,
		ru.last_name AS rev_last,
		ru.slack_avatar_url AS rev_avatar_url,
		spu.first_name AS sp_first,
		spu.last_name AS sp_last,
		spu.slack_avatar_url AS sp_avatar_url,
		(
			SELECT ae.details->>'returnSeverity'
			FROM audit_events ae
			WHERE ae.target_type = 'ship'
				AND ae.target_id = s.id::text
				AND ae.details->>'returnSeverity' IN ('low', 'medium', 'high')
			ORDER BY ae.created_at DESC
			LIMIT 1
		) AS return_severity
	FROM ships s
	INNER JOIN projects p ON p.id = s.project_id
	INNER JOIN users u ON u.id = p.user_id
	LEFT JOIN users ru ON ru.id = s.reviewed_by_id
	LEFT JOIN users spu ON spu.id = s.second_pass_reviewed_by_id
	WHERE p.deleted_at IS NULL
		AND (
			s.status = 'sent_back'
			OR s.status = 'rejected'
			OR (s.status IN ('approved', 'approved_with_hours_cut') AND s.second_pass_reviewed_at IS NOT NULL)
			OR (s.status = 'pending' AND s.reviewed_at IS NOT NULL AND s.second_pass_reviewed_at IS NULL)
		)
	ORDER BY
		CASE
			WHEN s.status = 'pending' THEN s.reviewed_at
			ELSE COALESCE(s.second_pass_reviewed_at, s.reviewed_at, s.updated_at, s.created_at)
		END DESC,
		s.id DESC
	LIMIT 500
`;

function mapRowToItem(row: CompletedRow): CompletedReviewItem {
	const shipId = `ue-${row.id}`;
	let status: CompletedReviewStatus;
	let completedDate: Date;
	let isSecondPassDone: boolean | undefined;

	// Main (1st-pass) reviewer always keeps primary credit
	const reviewerName = joinName(
		row.rev_first ?? row.sp_first,
		row.rev_last ?? row.sp_last,
		'Reviewer'
	);
	const reviewerAvatarUrl = row.rev_avatar_url ?? row.sp_avatar_url ?? undefined;

	// 2nd-pass QA reviewer tracked separately (only shown when present)
	const hasSecondPassReviewer = Boolean(row.sp_first || row.sp_last);
	const secondPassReviewerName = hasSecondPassReviewer
		? joinName(row.sp_first, row.sp_last, '2nd pass')
		: undefined;
	const secondPassReviewerAvatarUrl = hasSecondPassReviewer
		? row.sp_avatar_url ?? undefined
		: undefined;

	if (row.status === 'pending') {
		status = 'pending_second_pass';
		completedDate = row.reviewed_at ?? row.updated_at ?? row.created_at;
		isSecondPassDone = false;
	} else if (row.status === 'sent_back') {
		status = 'returned';
		completedDate = row.second_pass_reviewed_at ?? row.reviewed_at ?? row.updated_at ?? row.created_at;
		isSecondPassDone = Boolean(row.second_pass_reviewed_at);
	} else if (row.status === 'rejected') {
		status = 'rejected';
		completedDate = row.second_pass_reviewed_at ?? row.reviewed_at ?? row.updated_at ?? row.created_at;
		isSecondPassDone = Boolean(row.second_pass_reviewed_at);
	} else {
		// Only reachable when status IN ('approved', 'approved_with_hours_cut') AND second_pass_reviewed_at IS NOT NULL
		status = 'approved';
		completedDate = row.second_pass_reviewed_at ?? row.reviewed_at ?? row.updated_at ?? row.created_at;
		isSecondPassDone = true;
	}

	const parsedClaimed =
		row.claimed_hours !== null && row.claimed_hours.trim() !== ''
			? Number(row.claimed_hours)
			: undefined;
	const rawHours =
		parsedClaimed !== undefined && Number.isFinite(parsedClaimed)
			? parsedClaimed
			: row.tracked_seconds > 0
				? Math.round((row.tracked_seconds / 3600) * 10) / 10
				: undefined;
	const parsedApproved =
		row.approved_hours !== null && row.approved_hours.trim() !== ''
			? Number(row.approved_hours)
			: undefined;
	const approvedHours =
		parsedApproved !== undefined && Number.isFinite(parsedApproved) ? parsedApproved : undefined;
	const note = (row.note_to_maker || row.internal_notes || '').trim() || undefined;

	return {
		id: shipId,
		shipId,
		projectName: row.project_name,
		kind: row.project_kind,
		tier: tierToNumber(row.tier_at_review ?? row.project_tier),
		coverImageUrl: row.cover_image_url ?? undefined,
		makerName: joinName(row.maker_first, row.maker_last, 'Unknown Maker'),
		makerAvatarUrl: row.maker_avatar_url ?? undefined,
		reviewerName,
		reviewerAvatarUrl,
		secondPassReviewerName,
		secondPassReviewerAvatarUrl,
		status,
		returnSeverity: status === 'returned' ? normalizeSeverity(row.return_severity) : undefined,
		hoursLogged: rawHours && rawHours > 0 ? rawHours : undefined,
		approvedHours: approvedHours && approvedHours > 0 ? approvedHours : undefined,
		completedAt: completedDate.toISOString(),
		note,
		isSecondPassDone
	};
}

/**
 * Loads completed reviews along with source metadata and optional DB error details.
 * Strictly read-only against PostgreSQL.
 */
export async function loadCompletedReviews(): Promise<CompletedReviewsResult> {
	const allowMock = process.env.NODE_ENV !== 'production' && process.env.URTK_USE_MOCK === '1';
	if (ishostConfigured()) {
		try {
			const p = getReadOnlyPool();
			const res = await p.query<CompletedRow>(COMPLETED_REVIEWS_SQL);
			return {
				items: res.rows.map(mapRowToItem),
				source: 'database'
			};
		} catch (err) {
			console.error('[pg] completed reviews query failed', err);
			const message = 'Failed to load completed reviews from database';
			if (allowMock) {
				return {
					items: buildMockCompletedReviews(),
					source: 'mock',
					error: message
				};
			}
			return {
				items: [],
				source: 'database',
				error: message
			};
		}
	}

	if (allowMock) {
		return {
			items: buildMockCompletedReviews(),
			source: 'mock'
		};
	}

	return {
		items: [],
		source: 'none'
	};
}

/**
 * Fetches finished reviews classified into returned, approved (2nd pass complete only),
 * rejected, and pending_second_pass. Uses read-only PostgreSQL when configured or rich
 * mock data when URTK_USE_MOCK=1.
 */
export async function listCompletedReviews(): Promise<CompletedReviewItem[]> {
	const result = await loadCompletedReviews();
	return result.items;
}
