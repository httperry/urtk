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
import { engineDiff, engineInspect, enginePrechecks } from './engine';
import {
	addhostFlag,
	gethostShip,
	ishostConfigured,
	listhostQueue,
	resolvehostFlag,
	submithostDecision
} from './host';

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
		return !ishostConfigured() && process.env.URTK_USE_MOCK === '1';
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
	}

	async listQueue(stageFilter?: string): Promise<QueueItem[]> {
		if (ishostConfigured()) {
			return listhostQueue(stageFilter);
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
				makerName: s.snapshot.makerName,
				kind: s.snapshot.kind,
				tier: s.snapshot.tier,
				shipType: s.snapshot.shipType,
				stage: s.snapshot.stage,
				createdAt: s.snapshot.createdAt,
				priorityForYou: s.snapshot.priorityForCurrentReviewer,
				flagCount: s.flags.length,
				highFlagCount: s.flags.filter((f) => f.severity === 'high' && !f.resolvedAt).length
			}));
		items.sort((a, b) => Number(Boolean(b.priorityForYou)) - Number(Boolean(a.priorityForYou)));
		return items;
	}

	async getShip(id: string) {
		if (ishostConfigured()) {
			const data = await gethostShip(id);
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
		const entry = this.ships.get(id);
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
		const id = `ship-${Date.now()}`;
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
							id: `flag-dup-${Date.now()}`,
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
					id: `pc-engine-offline-${Date.now()}`,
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
			projectId: `proj-${Date.now()}`,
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
		if (ishostConfigured()) {
			let map = this.checksByShip.get(shipId);
			if (!map) {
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
		if (ishostConfigured()) {
			return addhostFlag(shipId, flag);
		}
		if (!this.shouldUseMock()) return null;
		await this.ensureSeeded();
		const entry = this.ships.get(shipId);
		if (!entry) return null;
		const created: ReviewFlag = {
			...flag,
			id: `flag-${Date.now()}`,
			createdAt: new Date().toISOString()
		};
		entry.flags = [created, ...entry.flags];
		if (flag.severity === 'high') {
			entry.snapshot.stage = 'second_pass';
		}
		return created;
	}

	async resolveFlag(shipId: string, flagId: string): Promise<boolean> {
		if (ishostConfigured()) {
			return resolvehostFlag(shipId, flagId);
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
		actor?: { userId?: number; slackId?: string }
	): Promise<boolean> {
		if (ishostConfigured()) {
			return submithostDecision(shipId, decision, actor);
		}
		if (!this.shouldUseMock()) return false;
		await this.ensureSeeded();
		const entry = this.ships.get(shipId);
		if (!entry) return false;
		entry.decision = { ...decision, decidedAt: new Date().toISOString() };
		entry.snapshot.stage = decision.holdForSecondPass ? 'second_pass' : 'decided';
		if (decision.outcome === 'changes_requested') {
			entry.snapshot.previousFeedback = decision.makerFeedback;
			entry.snapshot.previousReviewerName = 'Previous Reviewer';
		}
		return true;
	}

	listRubric(kind?: ProjectKind): RubricItem[] {
		return this.rubric
			.filter((r) => !kind || r.kind === 'both' || r.kind === kind)
			.sort((a, b) => a.sortOrder - b.sortOrder);
	}

	addRubricItem(item: Omit<RubricItem, 'id'>): RubricItem {
		const created: RubricItem = { ...item, id: `r-${Date.now()}` };
		this.rubric.push(created);
		return created;
	}

	deleteRubricItem(id: string): boolean {
		const before = this.rubric.length;
		this.rubric = this.rubric.filter((r) => r.id !== id);
		return this.rubric.length < before;
	}
}

export const store = new ReviewStore();
