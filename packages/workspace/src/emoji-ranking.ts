import type { SlackEmojiSearchItem } from '@urtk/types';

export interface RecentEmojiEntry extends SlackEmojiSearchItem {
	count: number;
	lastUsedAt: number;
}

const STORAGE_KEY = 'urtk-recent-emojis';
const MAX_RECENTS = 24;
const MOSAIC_TILE_RE = /-\d+-\d+(?:-[a-z0-9]{4,})?$/i;

export function loadRecentEmojis(): RecentEmojiEntry[] {
	if (typeof localStorage === 'undefined') return [];
	try {
		const raw = localStorage.getItem(STORAGE_KEY);
		if (!raw) return [];
		const parsed = JSON.parse(raw) as unknown;
		if (!Array.isArray(parsed)) return [];
		const out: RecentEmojiEntry[] = [];
		for (const item of parsed) {
			if (!item || typeof item !== 'object') continue;
			const obj = item as Record<string, unknown>;
			if (typeof obj.name !== 'string' || typeof obj.imageUrl !== 'string') continue;
			const name = obj.name.trim().toLowerCase();
			if (!name || !obj.imageUrl.trim()) continue;
			out.push({
				name,
				imageUrl: obj.imageUrl.trim(),
				aliasOf: typeof obj.aliasOf === 'string' ? obj.aliasOf : null,
				count: typeof obj.count === 'number' && Number.isFinite(obj.count) ? Math.max(1, obj.count) : 1,
				lastUsedAt:
					typeof obj.lastUsedAt === 'number' && Number.isFinite(obj.lastUsedAt) ? obj.lastUsedAt : 0
			});
			if (out.length >= MAX_RECENTS) break;
		}
		return out;
	} catch {
		return [];
	}
}

export function recordRecentEmoji(item: SlackEmojiSearchItem): RecentEmojiEntry[] {
	if (typeof localStorage === 'undefined') return [];
	const name = item.name.trim().toLowerCase();
	if (!name || !item.imageUrl.trim()) return loadRecentEmojis();

	const now = Date.now();
	const current = loadRecentEmojis();
	const existing = current.find((r) => r.name === name);
	const updated: RecentEmojiEntry = {
		name,
		imageUrl: item.imageUrl.trim(),
		aliasOf: item.aliasOf ?? existing?.aliasOf ?? null,
		count: (existing?.count ?? 0) + 1,
		lastUsedAt: now
	};

	const next = [updated, ...current.filter((r) => r.name !== name)].slice(0, MAX_RECENTS);
	try {
		localStorage.setItem(STORAGE_KEY, JSON.stringify(next));
		window.dispatchEvent(new CustomEvent('urtk-recent-emojis-changed', { detail: next }));
	} catch {
		// ignore quota/private mode errors
	}
	return next;
}

function fuzzySubsequenceBonus(name: string, query: string): number {
	let qi = 0;
	let lastMatch = -1;
	let consecutive = 0;
	for (let ni = 0; ni < name.length && qi < query.length; ni++) {
		if (name[ni] === query[qi]) {
			if (lastMatch === ni - 1) consecutive++;
			lastMatch = ni;
			qi++;
		}
	}
	if (qi !== query.length) return -1;
	return 140 + consecutive * 20;
}

function scoreEmoji(
	item: SlackEmojiSearchItem,
	query: string,
	recentMap: Map<string, RecentEmojiEntry>,
	now: number
): number {
	const name = item.name.toLowerCase();
	let score = 0;

	if (query) {
		const segments = name.split(/[-_]+/);
		if (name === query) {
			score = 1000;
		} else if (segments[0] === query) {
			score = 780;
		} else if (segments.includes(query)) {
			score = 720;
		} else if (name.startsWith(query)) {
			score = 620;
		} else if (segments.some((seg) => seg.startsWith(query))) {
			score = 540;
		} else if (name.includes(query)) {
			score = 380;
		} else {
			const fuzzy = fuzzySubsequenceBonus(name, query);
			if (fuzzy < 0) return -1;
			score = fuzzy;
		}
	} else {
		score = 100;
	}

	// Prefer non-alias canonical emojis slightly on exact ties
	if (item.aliasOf) score -= 10;

	// Push Slack mosaic tile slices (e.g. catto-1-1-a2c9) below real standalone emojis
	if (MOSAIC_TILE_RE.test(name)) {
		score -= 220;
	}

	// Prefer concise, readable shortcodes
	score -= Math.min(80, name.length * 1.5);

	// Boost recently and frequently used custom emojis (Slack-like personalization)
	const recent = recentMap.get(name);
	if (recent) {
		const ageHours = (now - recent.lastUsedAt) / 3_600_000;
		if (ageHours < 24) score += 160;
		else if (ageHours < 24 * 7) score += 110;
		else score += 60;
		score += Math.min(60, recent.count * 6);
	}

	return score;
}

/**
 * Slack-like relevance ranker combining exact/segment/prefix/substring/fuzzy match,
 * mosaic-tile demotion, shortcode brevity, and recent/frequent emoji usage.
 */
export function rankEmojiMatches(
	items: SlackEmojiSearchItem[],
	query: string,
	recents: RecentEmojiEntry[] = [],
	limit = 24
): SlackEmojiSearchItem[] {
	const q = query.trim().toLowerCase();
	const recentMap = new Map<string, RecentEmojiEntry>();
	for (const r of recents) recentMap.set(r.name.toLowerCase(), r);

	const deduped = new Map<string, SlackEmojiSearchItem>();
	for (const r of recents) {
		if (!deduped.has(r.name.toLowerCase())) {
			deduped.set(r.name.toLowerCase(), { name: r.name, imageUrl: r.imageUrl, aliasOf: r.aliasOf ?? null });
		}
	}
	for (const item of items) {
		const key = item.name.toLowerCase();
		if (!deduped.has(key)) deduped.set(key, item);
	}

	const now = Date.now();
	const scored: Array<{ item: SlackEmojiSearchItem; score: number }> = [];
	for (const item of deduped.values()) {
		const score = scoreEmoji(item, q, recentMap, now);
		if (score >= 0) scored.push({ item, score });
	}

	scored.sort((a, b) => {
		if (b.score !== a.score) return b.score - a.score;
		if (a.item.name.length !== b.item.name.length) return a.item.name.length - b.item.name.length;
		return a.item.name.localeCompare(b.item.name);
	});

	return scored.slice(0, limit).map((entry) => entry.item);
}
