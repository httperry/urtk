import { randomUUID } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, renameSync, unlinkSync, writeFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import type { HostSessionUser } from './connector';

export type BulletinTag = string;
export type BulletinScope = string;
export type BulletinAudience = 'all' | 'first_pass' | 'elevated';

const SLUG_ID_RE = /^[a-z0-9][a-z0-9_-]{0,47}$/;

function sanitizeSlugId(raw: unknown, fallback: string): string {
	if (typeof raw !== 'string') return fallback;
	const clean = raw.trim().toLowerCase();
	return SLUG_ID_RE.test(clean) ? clean : fallback;
}

export const VALID_BULLETIN_AUDIENCES: ReadonlySet<BulletinAudience> = new Set([
	'all',
	'first_pass',
	'elevated'
]);

export interface BulletinAuthor {
	key: string;
	name: string;
	username?: string;
	avatarUrl?: string;
}

export interface BulletinReceipt {
	reviewerKey: string;
	name: string;
	username?: string;
	avatarUrl?: string;
	readAt: string;
	acknowledged: boolean;
	acknowledgedAt?: string;
}

export interface BulletinPost {
	id: string;
	title: string;
	body: string;
	tag: BulletinTag;
	scope: BulletinScope;
	audience: BulletinAudience;
	pinned: boolean;
	expiresAt?: string;
	author: BulletinAuthor;
	createdAt: string;
	updatedAt?: string;
	readBy: BulletinReceipt[];
}

export interface BulletinPostView {
	id: string;
	title: string;
	body: string;
	tag: BulletinTag;
	scope: BulletinScope;
	audience: BulletinAudience;
	pinned: boolean;
	expired: boolean;
	expiresAt?: string;
	author: BulletinAuthor;
	createdAt: string;
	updatedAt?: string;
	isRead: boolean;
	isAcknowledged: boolean;
	readCount: number;
	ackCount: number;
	/** Only populated for elevated users (`canManageProgramConfig`). */
	readBy?: BulletinReceipt[];
}

const MAX_POSTS = 250;
const MAX_TITLE_LEN = 140;
const MAX_BODY_LEN = 20_000;
const MAX_RECEIPTS_PER_POST = 1_500;

let loaded = false;
let loadedPath: string | null = null;
let posts: BulletinPost[] = [];

function getStatePath(): string {
	return resolve(process.env.URTK_BULLETIN_STATE_PATH || '.urtk-bulletin.json');
}

function isMockSeedAllowed(): boolean {
	return (
		process.env.NODE_ENV !== 'production' &&
		!(process.env.URTK_CONNECTOR || '').trim() &&
		process.env.URTK_USE_MOCK === '1'
	);
}

function buildMockSeedPosts(): BulletinPost[] {
	const now = Date.now();
	const ago = (hours: number) => new Date(now - hours * 3_600_000).toISOString();
	return [
		{
			id: 'bul-mock-1',
			title: 'Updated DRC & silkscreen checklist before returning hardware ships',
			body: [
				'Before returning a hardware submission for DRC/ERC issues, please double-check:',
				'',
				'- **Unconnected power flags** (`PWR_FLAG` warnings only) are acceptable if the schematic clearly powers the net.',
				'- Missing **mounting holes** or **missing BOM quantities** count as **Low** (1–3 small issues).',
				'- Please attach a brief screenshot or quote the exact component designator (`U1`, `R4`, `J2`) so makers know what to fix right away. :sparkles:',
				'',
				'> Need a quick sanity check on a borderline PCB? Ping a 2nd-pass reviewer in the review thread before rejecting.'
			].join('\n'),
			tag: 'rule_update',
			scope: 'hardware',
			audience: 'all',
			pinned: true,
			author: {
				key: 'demo-lead',
				name: 'Maya Patel',
				username: 'maya'
			},
			createdAt: ago(6),
			readBy: [
				{
					reviewerKey: 'demo-lead',
					name: 'Maya Patel',
					username: 'maya',
					readAt: ago(6),
					acknowledged: true,
					acknowledgedAt: ago(6)
				},
				{
					reviewerKey: 'demo-r1',
					name: 'Devon Park',
					username: 'devon',
					readAt: ago(4),
					acknowledged: true,
					acknowledgedAt: ago(3.5)
				},
				{
					reviewerKey: 'demo-r2',
					name: 'Sora Takahashi',
					username: 'sora',
					readAt: ago(2),
					acknowledged: false
				}
			]
		},
		{
			id: 'bul-mock-2',
			title: 'Software ships: verify live demo link and README setup steps',
			body: [
				'Quick heads up for this week’s queue :rocket:',
				'',
				'A few recent web apps shipped with placeholder `.env.example` instructions or dead preview URLs. When reviewing software ships:',
				'',
				'1. Open the deployed demo link in a fresh tab (incognito if auth-gated).',
				'2. Verify the repository contains actual source code matching the demo.',
				'3. Check that the README lists required run steps if there is no hosted preview.'
			].join('\n'),
			tag: 'checklist',
			scope: 'software',
			audience: 'first_pass',
			pinned: false,
			author: {
				key: 'demo-poc',
				name: 'Liam Chen',
				username: 'liam'
			},
			createdAt: ago(28),
			readBy: [
				{
					reviewerKey: 'demo-poc',
					name: 'Liam Chen',
					username: 'liam',
					readAt: ago(28),
					acknowledged: true,
					acknowledgedAt: ago(28)
				},
				{
					reviewerKey: 'mock-you',
					name: 'You',
					readAt: ago(18),
					acknowledged: true,
					acknowledgedAt: ago(18)
				}
			]
		},
		{
			id: 'bul-mock-3',
			title: 'Weekend review sprint starts Friday 18:00 UTC',
			body: [
				'We are aiming to clear the oldest **express** and **resubmission** buckets before Sunday evening. :yay:',
				'',
				'Claim one ship at a time so locks stay fresh, and use **Return to 1st pass** only if you are on 2nd pass and spot an unchecked prerequisite.'
			].join('\n'),
			tag: 'heads_up',
			scope: 'all',
			audience: 'all',
			pinned: false,
			author: {
				key: 'demo-lead',
				name: 'Maya Patel',
				username: 'maya'
			},
			createdAt: ago(54),
			readBy: [
				{
					reviewerKey: 'demo-lead',
					name: 'Maya Patel',
					username: 'maya',
					readAt: ago(54),
					acknowledged: true,
					acknowledgedAt: ago(54)
				}
			]
		}
	];
}

function sanitizeSafeAvatarUrl(raw: unknown): string | undefined {
	if (typeof raw !== 'string') return undefined;
	const trimmed = raw.trim();
	if (!trimmed) return undefined;
	if (trimmed.startsWith('/') && !trimmed.startsWith('//')) return trimmed.slice(0, 500);
	try {
		const u = new URL(trimmed);
		if (u.protocol === 'https:' || u.protocol === 'http:') return u.toString().slice(0, 500);
	} catch {
		// ignore invalid URL
	}
	return undefined;
}

function sanitizePost(raw: unknown): BulletinPost | null {
	if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null;
	const obj = raw as Record<string, unknown>;
	const id = typeof obj.id === 'string' && obj.id.trim() ? obj.id.trim().slice(0, 80) : '';
	const title = typeof obj.title === 'string' ? obj.title.trim().slice(0, MAX_TITLE_LEN) : '';
	const body = typeof obj.body === 'string' ? obj.body.slice(0, MAX_BODY_LEN) : '';
	if (!id || !title || !body.trim()) return null;

	const tag = sanitizeSlugId(obj.tag, 'general');
	const scope = sanitizeSlugId(obj.scope, 'all');
	const audience = VALID_BULLETIN_AUDIENCES.has(obj.audience as BulletinAudience)
		? (obj.audience as BulletinAudience)
		: 'all';
	const pinned = Boolean(obj.pinned);
	const expiresAt =
		typeof obj.expiresAt === 'string' && Number.isFinite(Date.parse(obj.expiresAt))
			? new Date(obj.expiresAt).toISOString()
			: undefined;
	const createdAt =
		typeof obj.createdAt === 'string' && Number.isFinite(Date.parse(obj.createdAt))
			? new Date(obj.createdAt).toISOString()
			: new Date().toISOString();
	const updatedAt =
		typeof obj.updatedAt === 'string' && Number.isFinite(Date.parse(obj.updatedAt))
			? new Date(obj.updatedAt).toISOString()
			: undefined;

	const rawAuthor =
		obj.author && typeof obj.author === 'object' && !Array.isArray(obj.author)
			? (obj.author as Record<string, unknown>)
			: {};
	const author: BulletinAuthor = {
		key: typeof rawAuthor.key === 'string' && rawAuthor.key.trim() ? rawAuthor.key.trim().slice(0, 160) : 'unknown',
		name: typeof rawAuthor.name === 'string' && rawAuthor.name.trim() ? rawAuthor.name.trim().slice(0, 120) : 'Reviewer',
		...(typeof rawAuthor.username === 'string' && rawAuthor.username.trim()
			? { username: rawAuthor.username.trim().slice(0, 80) }
			: {}),
		...(sanitizeSafeAvatarUrl(rawAuthor.avatarUrl)
			? { avatarUrl: sanitizeSafeAvatarUrl(rawAuthor.avatarUrl) }
			: {})
	};

	const readBy: BulletinReceipt[] = [];
	const seenKeys = new Set<string>();
	if (Array.isArray(obj.readBy)) {
		for (const item of obj.readBy) {
			if (!item || typeof item !== 'object' || Array.isArray(item)) continue;
			const r = item as Record<string, unknown>;
			const rKey = typeof r.reviewerKey === 'string' ? r.reviewerKey.trim().slice(0, 160) : '';
			if (!rKey || seenKeys.has(rKey)) continue;
			seenKeys.add(rKey);
			readBy.push({
				reviewerKey: rKey,
				name: typeof r.name === 'string' && r.name.trim() ? r.name.trim().slice(0, 120) : 'Reviewer',
				...(typeof r.username === 'string' && r.username.trim()
					? { username: r.username.trim().slice(0, 80) }
					: {}),
				...(sanitizeSafeAvatarUrl(r.avatarUrl)
					? { avatarUrl: sanitizeSafeAvatarUrl(r.avatarUrl) }
					: {}),
				readAt:
					typeof r.readAt === 'string' && Number.isFinite(Date.parse(r.readAt))
						? new Date(r.readAt).toISOString()
						: createdAt,
				acknowledged: Boolean(r.acknowledged),
				...(typeof r.acknowledgedAt === 'string' && Number.isFinite(Date.parse(r.acknowledgedAt))
					? { acknowledgedAt: new Date(r.acknowledgedAt).toISOString() }
					: {})
			});
			if (readBy.length >= MAX_RECEIPTS_PER_POST) break;
		}
	}

	return {
		id,
		title,
		body,
		tag,
		scope,
		audience,
		pinned,
		...(expiresAt ? { expiresAt } : {}),
		author,
		createdAt,
		...(updatedAt ? { updatedAt } : {}),
		readBy
	};
}

function ensureLoaded() {
	const statePath = getStatePath();
	if (loaded && loadedPath === statePath) return;
	if (!existsSync(statePath)) {
		posts = isMockSeedAllowed() ? buildMockSeedPosts() : [];
		loaded = true;
		loadedPath = statePath;
		return;
	}
	try {
		const raw = JSON.parse(readFileSync(statePath, 'utf8'));
		if (Array.isArray(raw)) {
			posts = raw.map(sanitizePost).filter((p): p is BulletinPost => p !== null);
		} else {
			posts = [];
		}
	} catch (err) {
		console.error('[bulletin-store] failed to load state', err);
		posts = [];
	}
	loaded = true;
	loadedPath = statePath;
}

function persist() {
	const statePath = getStatePath();
	const tmpPath = `${statePath}.tmp-${process.pid}-${randomUUID()}`;
	try {
		mkdirSync(dirname(statePath), { recursive: true });
		writeFileSync(tmpPath, JSON.stringify(posts, null, 2), 'utf8');
		renameSync(tmpPath, statePath);
	} catch (err) {
		console.error('[bulletin-store] failed to persist state', err);
		try {
			if (existsSync(tmpPath)) unlinkSync(tmpPath);
		} catch {
			// ignore cleanup error
		}
	}
}

export function getBulletinReviewerActor(
	reviewer: HostSessionUser | null | undefined,
	mockDev = false
): BulletinAuthor | null {
	if (reviewer) {
		const rawKey = (reviewer.userId || reviewer.slackId || reviewer.email || '').trim().toLowerCase();
		if (rawKey) {
			return {
				key: rawKey.slice(0, 160),
				name: (reviewer.name || reviewer.username || 'Reviewer').trim().slice(0, 120),
				...(reviewer.username?.trim() ? { username: reviewer.username.trim().slice(0, 80) } : {}),
				...(sanitizeSafeAvatarUrl(reviewer.avatarUrl)
					? { avatarUrl: sanitizeSafeAvatarUrl(reviewer.avatarUrl) }
					: {})
			};
		}
	}
	if (mockDev) {
		return { key: 'mock-you', name: 'You' };
	}
	return null;
}

function isPostExpired(post: BulletinPost, nowMs: number): boolean {
	if (!post.expiresAt) return false;
	const ts = Date.parse(post.expiresAt);
	return Number.isFinite(ts) && ts <= nowMs;
}

function isVisibleToReviewer(post: BulletinPost, isElevated: boolean, nowMs: number): boolean {
	if (isElevated) return true;
	if (post.audience === 'elevated') return false;
	if (isPostExpired(post, nowMs)) return false;
	return true;
}

function sortPosts(items: BulletinPost[]): BulletinPost[] {
	return [...items].sort((a, b) => {
		if (a.pinned !== b.pinned) return a.pinned ? -1 : 1;
		return b.createdAt.localeCompare(a.createdAt);
	});
}

function toView(post: BulletinPost, reviewerKey: string | null, isElevated: boolean, nowMs: number): BulletinPostView {
	const mine = reviewerKey ? post.readBy.find((r) => r.reviewerKey === reviewerKey) : undefined;
	const ackCount = post.readBy.reduce((acc, r) => acc + (r.acknowledged ? 1 : 0), 0);
	return {
		id: post.id,
		title: post.title,
		body: post.body,
		tag: post.tag,
		scope: post.scope,
		audience: post.audience,
		pinned: post.pinned,
		expired: isPostExpired(post, nowMs),
		...(post.expiresAt ? { expiresAt: post.expiresAt } : {}),
		author: post.author,
		createdAt: post.createdAt,
		...(post.updatedAt ? { updatedAt: post.updatedAt } : {}),
		isRead: Boolean(mine),
		isAcknowledged: Boolean(mine?.acknowledged),
		readCount: post.readBy.length,
		ackCount,
		...(isElevated
			? {
					readBy: [...post.readBy].sort((a, b) =>
						(b.acknowledgedAt || b.readAt).localeCompare(a.acknowledgedAt || a.readAt)
					)
				}
			: {})
	};
}

export function listBulletinPosts(options: {
	reviewerKey: string | null;
	isElevated: boolean;
}): { posts: BulletinPostView[]; unreadCount: number } {
	ensureLoaded();
	const nowMs = Date.now();
	const visible = sortPosts(posts.filter((p) => isVisibleToReviewer(p, options.isElevated, nowMs)));
	const views = visible.map((p) => toView(p, options.reviewerKey, options.isElevated, nowMs));
	const unreadCount = views.reduce((acc, p) => acc + (!p.expired && !p.isRead ? 1 : 0), 0);
	return { posts: views, unreadCount };
}

export function countUnreadBulletins(options: {
	reviewerKey: string | null;
	isElevated: boolean;
}): number {
	ensureLoaded();
	const nowMs = Date.now();
	let unread = 0;
	for (const p of posts) {
		if (!isVisibleToReviewer(p, options.isElevated, nowMs)) continue;
		if (isPostExpired(p, nowMs)) continue;
		if (!options.reviewerKey || !p.readBy.some((r) => r.reviewerKey === options.reviewerKey)) {
			unread++;
		}
	}
	return unread;
}

export interface CreateBulletinInput {
	title: string;
	body: string;
	tag?: BulletinTag;
	scope?: BulletinScope;
	audience?: BulletinAudience;
	pinned?: boolean;
	expiresAt?: string | null;
}

export function createBulletinPost(
	input: CreateBulletinInput,
	author: BulletinAuthor
): BulletinPost {
	ensureLoaded();
	const title = input.title.trim().slice(0, MAX_TITLE_LEN);
	const body = input.body.trim().slice(0, MAX_BODY_LEN);
	if (!title) throw new Error('Title is required.');
	if (!body) throw new Error('Body is required.');

	const tag = sanitizeSlugId(input.tag, 'general');
	const scope = sanitizeSlugId(input.scope, 'all');
	const audience =
		input.audience && VALID_BULLETIN_AUDIENCES.has(input.audience) ? input.audience : 'all';
	const expiresAt =
		input.expiresAt && Number.isFinite(Date.parse(input.expiresAt))
			? new Date(input.expiresAt).toISOString()
			: undefined;

	const now = new Date().toISOString();
	const post: BulletinPost = {
		id: `bul-${randomUUID().slice(0, 12)}`,
		title,
		body,
		tag,
		scope,
		audience,
		pinned: Boolean(input.pinned),
		...(expiresAt ? { expiresAt } : {}),
		author,
		createdAt: now,
		readBy: [
			{
				reviewerKey: author.key,
				name: author.name,
				...(author.username ? { username: author.username } : {}),
				...(author.avatarUrl ? { avatarUrl: author.avatarUrl } : {}),
				readAt: now,
				acknowledged: true,
				acknowledgedAt: now
			}
		]
	};

	posts = [post, ...posts];
	if (posts.length > MAX_POSTS) {
		posts = sortPosts(posts).slice(0, MAX_POSTS);
	}
	persist();
	return post;
}

export interface UpdateBulletinInput {
	title?: string;
	body?: string;
	tag?: BulletinTag;
	scope?: BulletinScope;
	audience?: BulletinAudience;
	pinned?: boolean;
	expiresAt?: string | null;
	resetReceipts?: boolean;
}

export function updateBulletinPost(
	id: string,
	patch: UpdateBulletinInput,
	actor: BulletinAuthor
): BulletinPost | null {
	ensureLoaded();
	const idx = posts.findIndex((p) => p.id === id);
	if (idx === -1) return null;
	const existing = posts[idx];

	const nextTitle = patch.title !== undefined ? patch.title.trim().slice(0, MAX_TITLE_LEN) : existing.title;
	const nextBody = patch.body !== undefined ? patch.body.trim().slice(0, MAX_BODY_LEN) : existing.body;
	if (!nextTitle) throw new Error('Title cannot be empty.');
	if (!nextBody) throw new Error('Body cannot be empty.');

	const nextExpiresAt =
		patch.expiresAt === null || patch.expiresAt === ''
			? undefined
			: patch.expiresAt !== undefined
				? Number.isFinite(Date.parse(patch.expiresAt))
					? new Date(patch.expiresAt).toISOString()
					: existing.expiresAt
				: existing.expiresAt;

	const now = new Date().toISOString();
	const nextReadBy = patch.resetReceipts
		? [
				{
					reviewerKey: actor.key,
					name: actor.name,
					...(actor.username ? { username: actor.username } : {}),
					...(actor.avatarUrl ? { avatarUrl: actor.avatarUrl } : {}),
					readAt: now,
					acknowledged: true,
					acknowledgedAt: now
				}
			]
		: existing.readBy;

	const updated: BulletinPost = {
		...existing,
		title: nextTitle,
		body: nextBody,
		tag: patch.tag !== undefined ? sanitizeSlugId(patch.tag, existing.tag) : existing.tag,
		scope: patch.scope !== undefined ? sanitizeSlugId(patch.scope, existing.scope) : existing.scope,
		audience:
			patch.audience && VALID_BULLETIN_AUDIENCES.has(patch.audience)
				? patch.audience
				: existing.audience,
		pinned: patch.pinned !== undefined ? Boolean(patch.pinned) : existing.pinned,
		...(nextExpiresAt ? { expiresAt: nextExpiresAt } : {}),
		updatedAt: now,
		readBy: nextReadBy
	};
	if (!nextExpiresAt) {
		delete updated.expiresAt;
	}

	posts = posts.map((p, i) => (i === idx ? updated : p));
	persist();
	return updated;
}

export function setBulletinReceipt(
	id: string,
	actor: BulletinAuthor,
	action: 'read' | 'acknowledge' | 'unread',
	isElevated: boolean
): BulletinPostView | null {
	ensureLoaded();
	const idx = posts.findIndex((p) => p.id === id);
	if (idx === -1) return null;
	const existing = posts[idx];
	const nowMs = Date.now();
	if (!isVisibleToReviewer(existing, isElevated, nowMs)) return null;

	const now = new Date(nowMs).toISOString();
	let nextReadBy: BulletinReceipt[];
	if (action === 'unread') {
		nextReadBy = existing.readBy.filter((r) => r.reviewerKey !== actor.key);
	} else {
		const prevIdx = existing.readBy.findIndex((r) => r.reviewerKey === actor.key);
		if (prevIdx !== -1) {
			const prev = existing.readBy[prevIdx];
			const updatedReceipt: BulletinReceipt = {
				...prev,
				name: actor.name,
				...(actor.username ? { username: actor.username } : {}),
				...(actor.avatarUrl ? { avatarUrl: actor.avatarUrl } : {}),
				acknowledged: action === 'acknowledge' ? true : prev.acknowledged,
				...(action === 'acknowledge' && !prev.acknowledgedAt ? { acknowledgedAt: now } : {})
			};
			nextReadBy = existing.readBy.map((r, i) => (i === prevIdx ? updatedReceipt : r));
		} else {
			const created: BulletinReceipt = {
				reviewerKey: actor.key,
				name: actor.name,
				...(actor.username ? { username: actor.username } : {}),
				...(actor.avatarUrl ? { avatarUrl: actor.avatarUrl } : {}),
				readAt: now,
				acknowledged: action === 'acknowledge',
				...(action === 'acknowledge' ? { acknowledgedAt: now } : {})
			};
			nextReadBy = [created, ...existing.readBy].slice(0, MAX_RECEIPTS_PER_POST);
		}
	}

	const updated: BulletinPost = { ...existing, readBy: nextReadBy };
	posts = posts.map((p, i) => (i === idx ? updated : p));
	persist();
	return toView(updated, actor.key, isElevated, nowMs);
}

export function deleteBulletinPost(id: string): boolean {
	ensureLoaded();
	const prevLen = posts.length;
	posts = posts.filter((p) => p.id !== id);
	if (posts.length === prevLen) return false;
	persist();
	return true;
}

export function getBulletinPostView(
	id: string,
	reviewerKey: string | null,
	isElevated: boolean
): BulletinPostView | null {
	ensureLoaded();
	const post = posts.find((p) => p.id === id);
	if (!post) return null;
	const nowMs = Date.now();
	if (!isVisibleToReviewer(post, isElevated, nowMs)) return null;
	return toView(post, reviewerKey, isElevated, nowMs);
}
