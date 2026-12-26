import { randomUUID } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, renameSync, unlinkSync, writeFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import type {
	CheckState,
	NewReviewFlag,
	PastProject,
	PreCheckResult,
	ProjectKind,
	QueueItem,
	ReviewDecision,
	ReviewFlag,
	RubricItem,
	ShipSnapshot
} from '@urtk/types';
import { createMockAdapter } from '../mock-adapter';
import { buildMockCompletedReviews, type CompletedReviewItem } from './completed';
import { engineDiff, engineInspect, enginePrechecks } from './engine';
import {
	getHostConnector,
	isHostConnectorConfigured,
	type HostOwnerIdentity
} from './connector';

const MAX_CHECKS_SHIPS = 500;

interface StoredShip {
	snapshot: ShipSnapshot;
	treeHash?: string;
	checks: Map<string, CheckState>;
	preChecks: PreCheckResult[];
	flags: ReviewFlag[];
	decision?: ReviewDecision & { decidedAt: string };
}

class ReviewStore {
	private ships = new Map<string, StoredShip>();
	private checksByShip = new Map<string, Map<string, CheckState>>();
	private rubricLoaded = false;
	private rubricLoadedPath: string | null = null;
	private rubric: RubricItem[] = [
		{
			id: 'r-readme',
			kind: 'both',
			key: 'readme_clear',
			label: 'README explains what it does & how to run',
			required: true,
			sortOrder: 1
		},
		{
			id: 'r-original',
			kind: 'both',
			key: 'original_work',
			label: 'Appears to be original work (no double-dip)',
			required: true,
			sortOrder: 2
		},
		{
			id: 'r-pcb',
			kind: 'hardware',
			key: 'drc_clean',
			label: 'DRC/ERC reviewed with no blocking errors',
			required: true,
			sortOrder: 3
		},
		{
			id: 'r-bom',
			kind: 'hardware',
			key: 'bom_matches',
			label: 'BOM pricing matches declared total',
			required: true,
			sortOrder: 4
		},
		{
			id: 'r-demo',
			kind: 'software',
			key: 'runs_or_demo',
			label: 'Demo / app behavior verified',
			required: true,
			sortOrder: 3
		}
	];
	private pastProjects = new Map<string, PastProject[]>();
	private seeded = false;

	private shouldUseMock(): boolean {
		return (
			process.env.NODE_ENV !== 'production' &&
			!isHostConnectorConfigured() &&
			process.env.URTK_USE_MOCK === '1'
		);
	}

	async ensureSeeded() {
		if (!this.shouldUseMock() || this.seeded) return;
		this.seeded = true;
		const mock = createMockAdapter();
		const queue = await mock.listQueue();
		for (const q of queue) {
			const snap = await mock.loadShip(q.id);
			const preChecks = await mock.loadPreChecks(q.id);
			const flags = await mock.loadFlags(q.id);
			this.ships.set(q.id, {
				snapshot: snap,
				checks: new Map(),
				preChecks,
				flags
			});
			if (!this.pastProjects.has(snap.makerId)) {
				this.pastProjects.set(snap.makerId, await mock.loadPastProjects(snap.makerId));
			}
		}
		// Seed mock ships awaiting 2nd-pass QA so the elevated 2nd-pass queue is populated
		for (const item of buildMockCompletedReviews()) {
			if (item.status !== 'pending_second_pass') continue;
			const sid = item.shipId ?? item.id;
			if (!this.ships.has(sid)) {
				this.ships.set(sid, this.synthesizeMockCompletedEntry(item));
			}
		}
	}

	async listQueue(stageFilter?: string): Promise<QueueItem[]> {
		if (isHostConnectorConfigured()) {
			const connector = await getHostConnector();
			return connector.listQueue(stageFilter);
		}
		if (!this.shouldUseMock()) {
			return [];
		}
		await this.ensureSeeded();
		const items = Array.from(this.ships.values())
			.filter((s) => !stageFilter || s.snapshot.stage === stageFilter)
			.map((s) => ({
				id: s.snapshot.id,
				projectName: s.snapshot.projectName,
				projectDescription: s.snapshot.projectDescription,
				makerName: s.snapshot.makerName,
				makerAvatarUrl: s.snapshot.maker?.avatarUrl,
				coverImageUrl: s.snapshot.coverImageUrl,
				hoursLogged: s.snapshot.hours?.rawHours,
				kind: s.snapshot.kind,
				tier: s.snapshot.tier,
				shipType: s.snapshot.shipType,
				stage: s.snapshot.stage,
				reviewStage: s.snapshot.reviewStage,
				createdAt: s.snapshot.createdAt,
				previousReviewerName: s.snapshot.previousReviewerName,
				...(s.snapshot.id === 'ship-sw-2'
					? {
							returnedAt: '2026-12-18T14:00:00Z',
							resubmittedAt: s.snapshot.createdAt,
							returnSeverity: 'low' as const
						}
					: {}),
				priorityForYou: s.snapshot.priorityForCurrentReviewer,
				flagCount: s.flags.length,
				highFlagCount: s.flags.filter((f) => f.severity === 'high' && !f.resolvedAt).length
			}));
		items.sort((a, b) => Number(Boolean(b.priorityForYou)) - Number(Boolean(a.priorityForYou)));
		return items;
	}

	async getShip(id: string) {
		if (isHostConnectorConfigured()) {
			const connector = await getHostConnector();
			const data = await connector.getShip(id);
			if (!data) return null;
			const savedChecks = this.checksByShip.get(id);
			return {
				ship: {
					...data.ship,
					initialChecks: savedChecks ? Array.from(savedChecks.values()) : []
				},
				pastProjects: data.pastProjects,
				rubric: this.listRubric(data.ship.kind),
				preChecks: data.preChecks,
				flags: data.flags,
				decision: data.decision
			};
		}
		if (!this.shouldUseMock()) return null;
		await this.ensureSeeded();
		let entry = this.ships.get(id);
		if (!entry) {
			const mockDone = buildMockCompletedReviews().find(
				(c) => (c.shipId ?? c.id) === id || c.id === id
			);
			if (mockDone) {
				entry = this.synthesizeMockCompletedEntry(mockDone);
				this.ships.set(id, entry);
			}
		}
		if (!entry) return null;
		return {
			ship: {
				...entry.snapshot,
				initialChecks: Array.from(entry.checks.values())
			},
			pastProjects: this.pastProjects.get(entry.snapshot.makerId) ?? [],
			rubric: this.listRubric(entry.snapshot.kind),
			preChecks: entry.preChecks,
			flags: entry.flags,
			decision: entry.decision ?? null
		};
	}

	private synthesizeMockCompletedEntry(item: CompletedReviewItem): StoredShip {
		const isCut =
			item.status === 'approved' &&
			item.hoursLogged !== undefined &&
			item.approvedHours !== undefined &&
			item.approvedHours < item.hoursLogged;
		const outcome =
			item.status === 'rejected'
				? 'rejected'
				: item.status === 'returned'
					? 'changes_requested'
					: isCut
						? 'approved_with_hours_cut'
						: 'approved';
		const rawHours = item.hoursLogged ?? 0;
		const makerId = `maker-${item.makerName.toLowerCase().replace(/[^a-z0-9]+/g, '-')}`;
		const snapshot: ShipSnapshot = {
			id: item.shipId ?? item.id,
			shipNumber: 1,
			projectId: `proj-${item.id}`,
			projectName: item.projectName,
			projectDescription: item.note ?? `Finalized ${item.kind} review record.`,
			makerId,
			makerName: item.makerName,
			maker: {
				id: makerId,
				fullName: item.makerName,
				avatarUrl: item.makerAvatarUrl
			},
			kind: item.kind,
			tier: item.tier,
			shipType: 'new',
			stage: item.status === 'pending_second_pass' ? 'second_pass' : 'decided',
			createdAt: item.completedAt,
			coverImageUrl: item.coverImageUrl,
			repoUrl: `https://github.com/hackclub/${item.id}`,
			hours: {
				rawHours,
				source: 'journal + lapses',
				breakdown:
					rawHours > 0
						? [
								{
									label: 'Journal',
									kind: 'journal',
									hours: Math.round(rawHours * 0.65 * 10) / 10
								},
								{
									label: 'Lapse',
									kind: 'lapses',
									hours: Math.round(rawHours * 0.2 * 10) / 10
								},
								{
									label: 'Journal',
									kind: 'journal',
									hours: Math.round(rawHours * 0.15 * 10) / 10
								}
							]
						: []
			},
			files: [],
			commits: [],
			diffSinceLastShip: [],
			bom: [],
			cadFiles: [],
			pcbFiles: [],
			pastReviews: [
				{
					id: `rev-${item.id}`,
					shipNumber: 1,
					reviewerName: item.reviewerName,
					pass: item.isSecondPassDone ? 'second_pass' : 'first_pass',
					outcome,
					reviewedAt: item.completedAt,
					loggedHours: item.hoursLogged,
					approvedHours: item.approvedHours,
					noteToMaker: item.note ?? '',
					justification: item.note
				}
			]
		};
		return {
			snapshot,
			checks: new Map(),
			preChecks: [],
			flags: [],
			decision: {
				outcome,
				returnSeverity: item.returnSeverity,
				approvedHours: item.approvedHours,
				deflationReasonTags: [],
				makerFeedback: item.note ?? '',
				holdForSecondPass: item.status === 'pending_second_pass',
				decidedAt: item.completedAt
			}
		};
	}

	async ingestShip(input: {
		projectName: string;
		makerName: string;
		makerId?: string;
		kind: ProjectKind;
		tier?: number;
		shipType?: 'new' | 'update' | 'resubmission';
		repoUrl: string;
		commitSha?: string;
		previousShipCommitSha?: string;
		previousFeedback?: string;
		demoUrl?: string;
		journalUrl?: string;
		makerNotes?: string;
		bomTotalDeclared?: number;
	}): Promise<ShipSnapshot> {
		await this.ensureSeeded();
		const id = `ship-${randomUUID()}`;
		let files = [] as ShipSnapshot['files'];
		let commits = [] as ShipSnapshot['commits'];
		let diffSinceLastShip = [] as ShipSnapshot['diffSinceLastShip'];
		let readmeMarkdown: string | undefined;
		let cadFiles: string[] = [];
		let pcbFiles: string[] = [];
		let resolvedSha = input.commitSha;
		let treeHash: string | undefined;
		let preChecks: PreCheckResult[] = [];
		const flags: ReviewFlag[] = [];

		try {
			const inspected = await engineInspect(input.repoUrl, input.commitSha);
			resolvedSha = inspected.commitSha;
			treeHash = inspected.treeHash;
			files = inspected.files;
			commits = inspected.commits;
			readmeMarkdown = inspected.readmeMarkdown;
			cadFiles = inspected.cadFiles;
			pcbFiles = inspected.pcbFiles;

			const pc = await enginePrechecks({
				repoUrl: input.repoUrl,
				commitSha: resolvedSha,
				previousSha: input.previousShipCommitSha,
				kind: input.kind,
				bomTotalDeclared: input.bomTotalDeclared
			});
			preChecks = pc.checks;

			if (input.previousShipCommitSha && resolvedSha) {
				const d = await engineDiff(input.repoUrl, input.previousShipCommitSha, resolvedSha);
				diffSinceLastShip = d.files;
			}

			if (treeHash) {
				for (const [otherId, other] of this.ships.entries()) {
					if (other.treeHash && other.treeHash === treeHash) {
						flags.push({
							id: `flag-dup-${randomUUID()}`,
							source: 'precheck',
							kind: 'possible_double_dip',
							severity: 'high',
							summary: `Identical repo tree hash matches existing ship "${other.snapshot.projectName}" (${otherId}).`,
							createdAt: new Date().toISOString()
						});
					}
				}
			}
		} catch (err) {
			preChecks = [
				{
					id: `pc-engine-offline-${randomUUID()}`,
					checkKey: 'engine_inspect',
					status: 'warn',
					summary: `Could not reach @urtk/engine: ${err instanceof Error ? err.message : 'offline'}`,
					createdAt: new Date().toISOString()
				}
			];
		}

		const snapshot: ShipSnapshot = {
			id,
			shipNumber: 1,
			projectId: `proj-${randomUUID()}`,
			projectName: input.projectName,
			makerId: input.makerId ?? `maker-${input.makerName.toLowerCase().replace(/[^a-z0-9]+/g, '-')}`,
			makerName: input.makerName,
			kind: input.kind,
			tier: input.tier,
			shipType: input.shipType ?? (input.previousShipCommitSha ? 'resubmission' : 'new'),
			stage: flags.some((f) => f.severity === 'high') ? 'second_pass' : 'review',
			createdAt: new Date().toISOString(),
			repoUrl: input.repoUrl,
			repoCommitSha: resolvedSha,
			previousShipCommitSha: input.previousShipCommitSha,
			previousFeedback: input.previousFeedback,
			priorityForCurrentReviewer: Boolean(input.previousShipCommitSha),
			demoUrl: input.demoUrl,
			journalUrl: input.journalUrl,
			makerNotes: input.makerNotes,
			readmeMarkdown,
			bomTotalDeclared: input.bomTotalDeclared,
			files,
			commits,
			diffSinceLastShip,
			bom: [],
			cadFiles,
			pcbFiles
		};

		this.ships.set(id, {
			snapshot,
			treeHash,
			checks: new Map(),
			preChecks,
			flags
		});
		return snapshot;
	}

	async saveCheck(shipId: string, rubricId: string, passed: boolean, note?: string) {
		if (isHostConnectorConfigured()) {
			const connector = await getHostConnector();
			const exists = await connector.shipExists(shipId);
			if (!exists) return false;
			let map = this.checksByShip.get(shipId);
			if (!map) {
				if (this.checksByShip.size >= MAX_CHECKS_SHIPS) {
					const oldest = this.checksByShip.keys().next().value;
					if (oldest !== undefined) this.checksByShip.delete(oldest);
				}
				map = new Map();
				this.checksByShip.set(shipId, map);
			}
			map.set(rubricId, { rubricId, passed, note });
			return true;
		}
		if (!this.shouldUseMock()) return false;
		await this.ensureSeeded();
		const entry = this.ships.get(shipId);
		if (!entry) return false;
		entry.checks.set(rubricId, { rubricId, passed, note });
		return true;
	}

	async addFlag(shipId: string, flag: NewReviewFlag): Promise<ReviewFlag | null> {
		if (isHostConnectorConfigured()) {
			const connector = await getHostConnector();
			return connector.addFlag(shipId, flag);
		}
		if (!this.shouldUseMock()) return null;
		await this.ensureSeeded();
		const entry = this.ships.get(shipId);
		if (!entry) return null;
		const created: ReviewFlag = {
			...flag,
			id: `flag-${randomUUID()}`,
			createdAt: new Date().toISOString()
		};
		entry.flags = [created, ...entry.flags];
		if (flag.severity === 'high') {
			entry.snapshot.stage = 'second_pass';
		}
		return created;
	}

	async resolveFlag(shipId: string, flagId: string): Promise<boolean> {
		if (isHostConnectorConfigured()) {
			const connector = await getHostConnector();
			return connector.resolveFlag(shipId, flagId);
		}
		if (!this.shouldUseMock()) return false;
		await this.ensureSeeded();
		const entry = this.ships.get(shipId);
		if (!entry) return false;
		const flag = entry.flags.find((f) => f.id === flagId);
		if (!flag) return false;
		flag.resolvedAt = new Date().toISOString();
		return true;
	}

	async submitDecision(
		shipId: string,
		decision: ReviewDecision,
		actor?: { userId?: number; slackId?: string },
		options?: { allowOverride?: boolean }
	): Promise<boolean> {
		if (isHostConnectorConfigured()) {
			const connector = await getHostConnector();
			return connector.submitDecision(shipId, decision, actor, options);
		}
		if (!this.shouldUseMock()) return false;
		await this.ensureSeeded();
		const entry = this.ships.get(shipId);
		if (!entry) return false;
		const nowIso = new Date().toISOString();
		const wasAlreadyReviewed = Boolean(entry.snapshot.pastReviews && entry.snapshot.pastReviews.length > 0);
		entry.decision = { ...decision, decidedAt: nowIso };
		entry.snapshot.stage = decision.holdForSecondPass ? 'second_pass' : 'decided';
		if (wasAlreadyReviewed && entry.snapshot.pastReviews) {
			// Keep the 1st-pass (main) review entry intact; append the 2nd-pass QA/override entry
			const base = entry.snapshot.pastReviews[0];
			entry.snapshot.pastReviews = [
				{
					id: `rev-sp-${randomUUID()}`,
					shipNumber: base.shipNumber,
					pass: 'second_pass',
					outcome: decision.outcome,
					reviewerName: '2nd pass reviewer',
					reviewedAt: nowIso,
					loggedHours: base.loggedHours,
					approvedHours: decision.approvedHours,
					noteToMaker: decision.makerFeedback,
					justification: decision.internalNote,
					deflationJustification: decision.deflationNote
				},
				...entry.snapshot.pastReviews
			];
		}
		if (decision.outcome === 'changes_requested') {
			entry.snapshot.previousFeedback = decision.makerFeedback;
			entry.snapshot.previousReviewerName = 'Previous Reviewer';
		}
		return true;
	}

	async reopenShip(
		shipId: string,
		target: 'first_pass' | 'second_pass',
		actor?: { userId?: number; slackId?: string }
	): Promise<'ok' | 'not_found' | 'unsupported'> {
		if (isHostConnectorConfigured()) {
			const connector = await getHostConnector();
			return connector.reopenShip(shipId, target, actor);
		}
		if (!this.shouldUseMock()) return 'not_found';
		await this.ensureSeeded();
		let entry = this.ships.get(shipId);
		if (!entry) {
			const mockDone = buildMockCompletedReviews().find(
				(c) => (c.shipId ?? c.id) === shipId || c.id === shipId
			);
			if (mockDone) {
				entry = this.synthesizeMockCompletedEntry(mockDone);
				this.ships.set(shipId, entry);
			}
		}
		if (!entry) return 'not_found';
		entry.snapshot.stage = target === 'second_pass' ? 'second_pass' : 'review';
		entry.snapshot.reviewStage = target === 'second_pass' ? 'first_pass' : undefined;
		return 'ok';
	}

	private getRubricStatePath(): string {
		const raw = (process.env.URTK_RUBRIC_STATE_PATH || '').trim();
		return raw ? resolve(process.cwd(), raw) : resolve(process.cwd(), '.urtk-rubric.json');
	}

	private ensureRubricLoaded(): void {
		const path = this.getRubricStatePath();
		if (this.rubricLoaded && this.rubricLoadedPath === path) return;
		if (!existsSync(path)) {
			this.rubricLoaded = true;
			this.rubricLoadedPath = path;
			return;
		}
		try {
			const parsed = JSON.parse(readFileSync(path, 'utf8')) as { rubric?: RubricItem[] };
			if (Array.isArray(parsed?.rubric)) {
				this.rubric = parsed.rubric;
			}
			this.rubricLoaded = true;
			this.rubricLoadedPath = path;
		} catch (err) {
			console.error('[store] failed to load rubric state', err);
		}
	}

	private persistRubric(): void {
		const path = this.getRubricStatePath();
		const tmpPath = `${path}.tmp-${process.pid}-${randomUUID()}`;
		try {
			mkdirSync(dirname(path), { recursive: true });
			writeFileSync(tmpPath, JSON.stringify({ rubric: this.rubric }, null, 2) + '\n', 'utf8');
			renameSync(tmpPath, path);
		} catch (err) {
			console.error('[store] failed to persist rubric state', err);
			try {
				if (existsSync(tmpPath)) unlinkSync(tmpPath);
			} catch {
				// ignore cleanup error
			}
		}
	}

	listRubric(kind?: ProjectKind): RubricItem[] {
		this.ensureRubricLoaded();
		return this.rubric
			.filter((r) => !kind || r.kind === 'both' || r.kind === kind)
			.sort((a, b) => a.sortOrder - b.sortOrder);
	}

	addRubricItem(item: Omit<RubricItem, 'id'>): RubricItem {
		this.ensureRubricLoaded();
		const created: RubricItem = { ...item, id: `r-${randomUUID()}` };
		this.rubric.push(created);
		this.persistRubric();
		return created;
	}

	/** Server-only lookup of a ship owner's unique identifiers for self-review prevention. */
	async getShipOwnerIdentity(
		id: string
	): Promise<Partial<HostOwnerIdentity> | null> {
		if (isHostConnectorConfigured()) {
			const connector = await getHostConnector();
			return await connector.getShipOwnerIdentity(id);
		}
		if (!this.shouldUseMock()) return null;
		await this.ensureSeeded();
		const s = this.ships.get(id);
		if (!s) return null;
		return {
			userId: s.snapshot.makerId || s.snapshot.maker?.id,
			slackId: s.snapshot.maker?.slackId
		};
	}

	deleteRubricItem(id: string): boolean {
		this.ensureRubricLoaded();
		const before = this.rubric.length;
		this.rubric = this.rubric.filter((r) => r.id !== id);
		if (this.rubric.length < before) {
			this.persistRubric();
			return true;
		}
		return false;
	}
}

export const store = new ReviewStore();
