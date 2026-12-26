import type { ProjectKind, ReturnSeverity } from '@urtk/types';
import { getHostConnector, isHostConnectorConfigured } from './connector';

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
			note: 'Good prototype, but live demo throws a 500 on large commits and session notes need clearer breakdown.'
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

/**
 * Loads completed reviews via the configured host connector, or mock data in dev.
 */
export async function loadCompletedReviews(): Promise<CompletedReviewsResult> {
	const allowMock = process.env.NODE_ENV !== 'production' && process.env.URTK_USE_MOCK === '1';
	if (isHostConnectorConfigured()) {
		try {
			const connector = await getHostConnector();
			const res = await connector.listCompletedReviews();
			if (res.error && allowMock) {
				return {
					items: buildMockCompletedReviews(),
					source: 'mock',
					error: res.error
				};
			}
			return {
				items: res.items,
				source: 'database',
				error: res.error
			};
		} catch (err) {
			console.error('[connector] completed reviews query failed', err);
			const message = 'Failed to load completed reviews from host connector';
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
 * Fetches finished reviews via the configured host connector (or mock data in dev).
 */
export async function listCompletedReviews(): Promise<CompletedReviewItem[]> {
	const result = await loadCompletedReviews();
	return result.items;
}
