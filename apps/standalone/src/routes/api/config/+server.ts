import { json } from '@sveltejs/kit';
import { isMockDevMode, resolveReviewer } from '$lib/server/auth';
import { emitLiveEvent } from '$lib/server/live-events';
import {
	canManageProgramConfig,
	getResolvedYswsConfig,
	getYswsConfigOverride,
	setYswsConfigOverride
} from '$lib/server/ysws-config-store';
import type { YswsConfigOverride } from '$lib/ysws-config';
import type { RequestHandler } from './$types';

function isAuthorized(roles: string[], mockDev: boolean): boolean {
	if (process.env.NODE_ENV !== 'production' && mockDev) return true;
	return canManageProgramConfig(roles);
}

function isSafeHttpOrRelativeUrl(raw: string): boolean {
	const trimmed = raw.trim();
	if (!trimmed || /[\u0000-\u001f\u007f\\]/.test(trimmed)) return false;
	if (/^\/[\/\\]/.test(trimmed)) return false;
	if (/^(javascript|data|vbscript):/i.test(trimmed)) return false;
	if (trimmed.startsWith('/')) {
		try {
			const parsed = new URL(trimmed, 'https://urtk.local');
			return parsed.origin === 'https://urtk.local' && (parsed.protocol === 'https:' || parsed.protocol === 'http:');
		} catch {
			return false;
		}
	}
	try {
		const parsed = new URL(trimmed);
		return parsed.protocol === 'https:' || parsed.protocol === 'http:';
	} catch {
		return false;
	}
}

function isSafeTrackerBaseUrl(raw: string): boolean {
	const trimmed = raw.trim();
	if (!trimmed || /[\u0000-\u001f\u007f\\]/.test(trimmed)) return false;
	try {
		const parsed = new URL(trimmed);
		if (parsed.username || parsed.password || parsed.hash) return false;
		if (parsed.protocol === 'https:') return true;
		if (
			process.env.NODE_ENV !== 'production' &&
			parsed.protocol === 'http:' &&
			(parsed.hostname === 'localhost' || parsed.hostname === '127.0.0.1')
		) {
			return true;
		}
		return false;
	} catch {
		return false;
	}
}

function isSafeSearchEndpoint(raw: string): boolean {
	const trimmed = raw.trim();
	if (!trimmed || /[\u0000-\u001f\u007f\\]/.test(trimmed)) return false;
	if (!trimmed.startsWith('/api/') || trimmed.startsWith('//') || trimmed.startsWith('/\\')) {
		return false;
	}
	try {
		const parsed = new URL(trimmed, 'https://urtk.local');
		return parsed.origin === 'https://urtk.local' && parsed.pathname.startsWith('/api/');
	} catch {
		return false;
	}
}

export const GET: RequestHandler = async ({ cookies }) => {
	const mockDev = isMockDevMode();
	const reviewer = await resolveReviewer(cookies);
	const roles = reviewer?.roles ?? [];
	return json({
		override: getYswsConfigOverride(),
		resolved: getResolvedYswsConfig(),
		canManageConfig: isAuthorized(roles, mockDev)
	});
};

export const POST: RequestHandler = async ({ request, cookies }) => {
	const mockDev = isMockDevMode();
	const reviewer = await resolveReviewer(cookies);
	const roles = reviewer?.roles ?? [];
	if (!isAuthorized(roles, mockDev)) {
		return json({ error: 'Elevated role required to update program config' }, { status: 403 });
	}
	let body: unknown;
	try {
		body = await request.json();
	} catch {
		return json({ error: 'Invalid JSON body' }, { status: 400 });
	}
	if (!body || typeof body !== 'object' || Array.isArray(body)) {
		return json({ error: 'Config override must be a JSON object' }, { status: 400 });
	}
	const candidate = body as YswsConfigOverride;
	const safeDataUrlRe = /^data:image\/(png|jpeg|webp);base64,[A-Za-z0-9+/=]+$/;
	const maxDataUrlLen = 520_000;
	if (candidate.branding?.iconDataUrl) {
		if (
			candidate.branding.iconDataUrl.length > maxDataUrlLen ||
			!safeDataUrlRe.test(candidate.branding.iconDataUrl)
		) {
			return json({ error: 'Icon must be a PNG, JPEG, or WEBP image under ~380 KB' }, { status: 400 });
		}
	}
	if (candidate.branding?.wordmarkDataUrl) {
		if (
			candidate.branding.wordmarkDataUrl.length > maxDataUrlLen ||
			!safeDataUrlRe.test(candidate.branding.wordmarkDataUrl)
		) {
			return json({ error: 'Logo image must be a PNG, JPEG, or WEBP image under ~380 KB' }, { status: 400 });
		}
	}
	const safeFontUrlRe =
		/^data:(font\/(woff2|woff|ttf|otf)|application\/(font-woff2|font-woff|x-font-ttf|x-font-opentype|octet-stream));base64,[A-Za-z0-9+/=]+$/;
	if (candidate.branding?.fontDataUrl) {
		if (
			candidate.branding.fontDataUrl.length > 960_000 ||
			!safeFontUrlRe.test(candidate.branding.fontDataUrl)
		) {
			return json({ error: 'Font must be a WOFF2, WOFF, TTF, or OTF file under ~700 KB' }, { status: 400 });
		}
	}
	if (candidate.review?.preventSelfReview !== undefined) {
		if (typeof candidate.review.preventSelfReview !== 'boolean') {
			return json({ error: 'review.preventSelfReview must be a boolean' }, { status: 400 });
		}
	}
	if (candidate.disabledModules !== undefined) {
		if (
			!Array.isArray(candidate.disabledModules) ||
			candidate.disabledModules.some((m) => typeof m !== 'string')
		) {
			return json({ error: 'disabledModules must be an array of module IDs' }, { status: 400 });
		}
	}
	if (candidate.search?.endpoint !== undefined) {
		if (typeof candidate.search.endpoint !== 'string' || !isSafeSearchEndpoint(candidate.search.endpoint)) {
			return json(
				{ error: 'search.endpoint must be a relative path starting with /api/' },
				{ status: 400 }
			);
		}
	}
	const searchPagesToCheck = [
		...(Array.isArray(candidate.search?.pages?.replace) ? candidate.search.pages.replace : []),
		...(Array.isArray(candidate.search?.pages?.add) ? candidate.search.pages.add : [])
	];
	for (const page of searchPagesToCheck) {
		if (!page || typeof page !== 'object' || typeof page.href !== 'string' || !isSafeHttpOrRelativeUrl(page.href)) {
			return json(
				{ error: 'Search page href must use https://, http://, or a safe relative /path' },
				{ status: 400 }
			);
		}
	}
	const trackersToCheck = [
		...(Array.isArray(candidate.timeTrackers?.replace) ? candidate.timeTrackers.replace : []),
		...(Array.isArray(candidate.timeTrackers?.add) ? candidate.timeTrackers.add : [])
	];
	for (const tracker of trackersToCheck) {
		if (tracker && typeof tracker === 'object' && tracker.baseUrl !== undefined && tracker.baseUrl !== '') {
			if (typeof tracker.baseUrl !== 'string' || !isSafeTrackerBaseUrl(tracker.baseUrl)) {
				return json(
					{
						error: `Time tracker "${String(tracker.label || tracker.id)}" baseUrl must use https:// (or localhost http:// in dev) without credentials or fragments`
					},
					{ status: 400 }
				);
			}
		}
	}
	if (candidate.customModules !== undefined) {
		if (!Array.isArray(candidate.customModules)) {
			return json({ error: 'customModules must be an array' }, { status: 400 });
		}
		for (const mod of candidate.customModules) {
			if (!mod || typeof mod !== 'object' || !mod.id || !mod.name || !mod.url) {
				return json({ error: 'Each custom module requires id, name, and url' }, { status: 400 });
			}
			if (mod.type !== 'iframe' && mod.type !== 'link') {
				return json({ error: 'Custom module type must be "iframe" or "link"' }, { status: 400 });
			}
			if (typeof mod.url !== 'string' || !isSafeHttpOrRelativeUrl(mod.url)) {
				return json(
					{ error: `Custom module "${mod.name}" URL must use https://, http://, or a relative /path` },
					{ status: 400 }
				);
			}
		}
	}
	const resolved = setYswsConfigOverride(candidate);
	emitLiveEvent('config');
	return json({
		ok: true,
		override: getYswsConfigOverride(),
		resolved
	});
};

export const DELETE: RequestHandler = async ({ cookies }) => {
	const mockDev = isMockDevMode();
	const reviewer = await resolveReviewer(cookies);
	const roles = reviewer?.roles ?? [];
	if (!isAuthorized(roles, mockDev)) {
		return json({ error: 'Elevated role required to reset program config' }, { status: 403 });
	}
	const resolved = setYswsConfigOverride(null);
	emitLiveEvent('config');
	return json({
		ok: true,
		override: null,
		resolved
	});
};
