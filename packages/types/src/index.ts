export type ProjectKind = 'software' | 'hardware';

export type ReviewStage = 'queue' | 'review' | 'second_pass' | 'decided';

export type DecisionOutcome = 'approved' | 'approved_with_hours_cut' | 'changes_requested' | 'rejected';

export type ReturnSeverity = 'low' | 'medium' | 'high';

export type PreCheckStatus = 'pass' | 'warn' | 'fail' | 'error' | 'skipped';

export type FlagSeverity = 'info' | 'warn' | 'high';

export type FlagSource = 'precheck' | 'mcp' | 'reviewer';

export type DeflationReasonTag =
	| 'ai_ratio'
	| 'boilerplate'
	| 'unverified_time'
	| 'duplicate_work'
	| 'scope_mismatch'
	| 'missing_evidence';

export interface FileNode {
	path: string;
	name: string;
	kind: 'file' | 'dir';
	size?: number;
	language?: string;
	children?: FileNode[];
	content?: string;
}

export interface CommitSummary {
	sha: string;
	shortSha: string;
	message: string;
	author: string;
	timestamp: string;
	filesChanged: number;
	insertions: number;
	deletions: number;
}

export interface DiffFile {
	path: string;
	status: 'added' | 'modified' | 'deleted' | 'renamed';
	insertions: number;
	deletions: number;
	hunks: DiffLine[];
}

export interface DiffLine {
	kind: 'context' | 'add' | 'del' | 'hunk';
	content: string;
	oldLine?: number;
	newLine?: number;
}

export interface BomItem {
	ref?: string;
	part: string;
	description?: string;
	quantity: number;
	unitPrice?: number;
	supplier?: string;
	url?: string;
	verified?: boolean;
}

export interface DrcViolation {
	severity: 'error' | 'warning' | 'info';
	code: string;
	message: string;
	location?: string;
}

export interface PreCheckResult {
	id: string;
	checkKey: string;
	status: PreCheckStatus;
	summary: string;
	details?: Record<string, unknown>;
	commitSha?: string;
	createdAt: string;
}

export interface ReviewFlag {
	id: string;
	source: FlagSource;
	kind: string;
	severity: FlagSeverity;
	summary: string;
	details?: Record<string, unknown>;
	createdBy?: string;
	resolvedAt?: string | null;
	createdAt: string;
}

export interface NewReviewFlag {
	source: FlagSource;
	kind: string;
	severity: FlagSeverity;
	summary: string;
	details?: Record<string, unknown>;
}

export interface RubricItem {
	id: string;
	kind: ProjectKind | 'both';
	shipType?: string;
	tier?: number;
	key: string;
	label: string;
	description?: string;
	required: boolean;
	sortOrder: number;
}

export interface CheckState {
	rubricId: string;
	passed: boolean;
	note?: string;
}

export interface PastProject {
	id: string;
	name: string;
	kind: ProjectKind;
	shipCount: number;
	lastStatus: DecisionOutcome | 'pending';
	totalHoursApproved: number;
	repoUrl?: string;
	demoUrl?: string;
	screenshotUrl?: string;
	program?: string;
	source?: string;
	lastReviewedAt?: string;
	reviewerNote?: string;
}

export interface MakerQuery {
	makerId?: string;
	githubUsername?: string;
	slackId?: string;
	email?: string;
	name?: string;
	excludeRepoUrl?: string;
	limit?: number;
}

export interface PastProjectsProvider {
	id: string;
	label: string;
	search(maker: MakerQuery): Promise<PastProject[]>;
}

export interface HoursSegment {
	label: string;
	hours: number;
	kind?: 'journal' | 'lapses' | 'other' | (string & {});
	note?: string;
	/** Optional AI-assisted portion in hours (e.g. from an external tracker module). */
	aiHours?: number;
	/** Optional human-authored portion in hours. */
	humanHours?: number;
}

export type TimeTrackerCapability =
	| 'coding_time'
	| 'ai_time'
	| 'timelapse'
	| 'sessions'
	| 'heartbeats'
	| 'languages'
	| 'editors'
	| 'projects'
	| 'manual_journal';

/** Normalized summary shape shared by built-in and external time trackers. */
export interface TimeTrackerSummary {
	trackerId: string;
	label: string;
	totalHours: number;
	humanHours?: number;
	aiHours?: number;
	sessionCount?: number;
	externalUrl?: string;
	evidenceUrls?: Array<{ label: string; url: string }>;
	breakdown?: Array<{ label: string; hours: number; pct?: number }>;
	meta?: Record<string, unknown>;
}

export interface HoursSummary {
	rawHours: number;
	aiPercent?: number;
	source: string;
	breakdown?: HoursSegment[];
}

export type ReviewPass = 'first_pass' | 'second_pass' | 'sent_back';

export interface PastReviewEntry {
	id: string;
	shipNumber: number;
	projectVersion?: number;
	pass?: ReviewPass;
	outcome: DecisionOutcome;
	reviewerName: string;
	reviewedAt: string;
	loggedHours?: number;
	approvedHours?: number;
	justification?: string;
	deflationJustification?: string;
	noteToMaker: string;
}

export interface MakerProfile {
	id: string;
	fullName: string;
	firstName?: string;
	lastName?: string;
	avatarUrl?: string;
	slackId?: string;
	slackUsername?: string;
	githubUsername?: string;
	trackerUserId?: string;
	yswsEligible?: boolean;
	verificationStatus?: string;
}

export interface LapseLink {
	label?: string;
	url: string;
}

export interface JournalEntryItem {
	id: string;
	title: string;
	content: string;
	hours: number;
	loggedAt?: string;
	lapseLinks?: LapseLink[];
}

export type SlackEmojiMap = Readonly<Record<string, string>>;

export interface SlackEmojiSearchItem {
	name: string;
	imageUrl: string;
	aliasOf?: string | null;
}

export interface HardwarePreviewAsset {
	id: string;
	category: 'render' | 'pcb' | 'schematic' | 'gerber';
	label: string;
	path: string;
	url: string;
	rawUrl?: string;
}

export interface ShipSnapshot {
	id: string;
	shipNumber: number;
	projectId: string;
	projectName: string;
	projectDescription?: string;
	projectVersion?: number;
	makerId: string;
	makerName: string;
	maker?: MakerProfile;
	kind: ProjectKind;
	tier?: number;
	shipType: 'new' | 'update' | 'resubmission';
	stage: ReviewStage;
	/** Host ship completion stage: null = not reviewed yet, 'first_pass' = 1st pass done, 'second_pass' = completely done. */
	reviewStage?: 'first_pass' | 'second_pass' | null;
	createdAt: string;
	repoUrl?: string;
	repoCommitSha?: string;
	previousShipCommitSha?: string;
	previousReviewerName?: string;
	previousFeedback?: string;
	priorityForCurrentReviewer?: boolean;
	demoUrl?: string;
	journalUrl?: string;
	journalMarkdown?: string;
	journalEntries?: JournalEntryItem[];
	readmeMarkdown?: string;
	makerNotes?: string;
	usedAi?: boolean;
	aiUsageDetails?: string;
	bomTotalDeclared?: number;
	coverImageUrl?: string;
	screenshots?: string[];
	hours?: HoursSummary;
	files: FileNode[];
	commits: CommitSummary[];
	diffSinceLastShip: DiffFile[];
	bom: BomItem[];
	drcReport?: {
		tool: string;
		passed: boolean;
		errors: number;
		warnings: number;
		violations: DrcViolation[];
	};
	ercReport?: {
		tool: string;
		passed: boolean;
		errors: number;
		warnings: number;
		violations: DrcViolation[];
	};
	cadFiles?: string[];
	pcbFiles?: string[];
	hardwarePreviews?: HardwarePreviewAsset[];
	initialChecks?: CheckState[];
	pastReviews?: PastReviewEntry[];
}

export interface ReviewDecision {
	outcome: DecisionOutcome;
	returnSeverity?: ReturnSeverity;
	approvedHours?: number;
	deflationReasonTags: DeflationReasonTag[];
	deflationNote?: string;
	makerFeedback: string;
	justification?: string;
	internalNote?: string;
	technicalFeatures?: string;
	holdForSecondPass?: boolean;
}

export interface QueueItem {
	id: string;
	projectName: string;
	projectDescription?: string;
	makerName: string;
	makerAvatarUrl?: string;
	coverImageUrl?: string;
	hoursLogged?: number;
	kind: ProjectKind;
	tier?: number;
	shipType: 'new' | 'update' | 'resubmission';
	stage: ReviewStage;
	/** Host ship completion stage: null = not reviewed yet, 'first_pass' = 1st pass done, 'second_pass' = completely done. */
	reviewStage?: 'first_pass' | 'second_pass' | null;
	createdAt: string;
	firstSubmittedAt?: string;
	resubmittedAt?: string;
	returnedAt?: string;
	returnSeverity?: ReturnSeverity;
	previousReviewerId?: string;
	previousReviewerName?: string;
	previousStatus?: string;
	isExpressResub?: boolean;
	isExpressOverflow?: boolean;
	dayBucket?: string;
	returnCount?: number;
	daysQueued?: number;
	daysSinceResubmission?: number;
	priorityScore?: number;
	priorityReasons?: string[];
	scoreBreakdown?: { label: string; points: number }[];
	slaBreached?: boolean;
	priorityMatched?: boolean;
	claimedBy?: string;
	claimedByAvatarUrl?: string;
	priorityForYou?: boolean;
	flagCount: number;
	highFlagCount: number;
}

/**
 * Golden boundary between `@urtk/workspace` and any host YSWS platform.
 * Host apps implement this interface with zero coupling inside URTK packages.
 */
export interface ReviewAdapter {
	listQueue(): Promise<QueueItem[]>;
	loadShip(shipId: string): Promise<ShipSnapshot>;
	loadPastProjects(makerId: string): Promise<PastProject[]>;
	loadRubric(ctx: { kind: ProjectKind; tier?: number; shipType?: string }): Promise<RubricItem[]>;
	loadPreChecks(shipId: string): Promise<PreCheckResult[]>;
	loadFlags(shipId: string): Promise<ReviewFlag[]>;
	saveCheck(shipId: string, rubricId: string, passed: boolean, note?: string): Promise<void>;
	addFlag(shipId: string, flag: NewReviewFlag): Promise<ReviewFlag>;
	submitDecision(shipId: string, decision: ReviewDecision): Promise<void>;
	/** Optional: acquire or heartbeat a review lock (30-min idle expiry). */
	claimShip?(shipId: string): Promise<{ mine: true; expiresAt?: string } | { mine: false; holder: string }>;
	/** Optional: release the current reviewer's lock on a ship. */
	releaseClaim?(shipId: string): Promise<void>;
	/** Optional: resolve Slack custom emoji names (`{ rocket: 'https://...' }`) for Markdown rendering. */
	loadSlackEmojis?(names: string[]): Promise<SlackEmojiMap>;
	/** Optional: search custom Slack emojis for `:` autocomplete flyouts. */
	searchSlackEmojis?(query: string, limit?: number): Promise<SlackEmojiSearchItem[]>;
	/** Optional: forward a review image to the host backend and return its public URL. */
	uploadImage?(file: File, prefix?: string): Promise<string>;
}
