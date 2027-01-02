import { json } from '@sveltejs/kit';
import { isMockDevMode, resolveReviewer } from '$lib/server/auth';
import { emitLiveEvent } from '$lib/server/live-events';
import {
	clearSetupUnlockCookie,
	ensureSetupPasswordAnnounced,
	invalidateSetupPassword
} from '$lib/server/setup-password';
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
	if (candidate.onboarding !== undefined) {
		if (!candidate.onboarding || typeof candidate.onboarding !== 'object' || Array.isArray(candidate.onboarding)) {
			return json({ error: 'onboarding must be an object' }, { status: 400 });
		}
		if (
			candidate.onboarding.completed !== undefined &&
			typeof candidate.onboarding.completed !== 'boolean'
		) {
			return json({ error: 'onboarding.completed must be a boolean' }, { status: 400 });
		}
		if (
			candidate.onboarding.enabled !== undefined &&
			typeof candidate.onboarding.enabled !== 'boolean'
		) {
			return json({ error: 'onboarding.enabled must be a boolean' }, { status: 400 });
		}
		if (
			candidate.onboarding.allowSkip !== undefined &&
			typeof candidate.onboarding.allowSkip !== 'boolean'
		) {
			return json({ error: 'onboarding.allowSkip must be a boolean' }, { status: 400 });
		}
		if (
			candidate.onboarding.completedAt !== undefined &&
			(typeof candidate.onboarding.completedAt !== 'string' || candidate.onboarding.completedAt.length > 64)
		) {
			return json({ error: 'onboarding.completedAt must be an ISO timestamp string' }, { status: 400 });
		}
		if (candidate.onboarding.reviewerSteps !== undefined) {
			if (!Array.isArray(candidate.onboarding.reviewerSteps)) {
				return json({ error: 'onboarding.reviewerSteps must be an array' }, { status: 400 });
			}
			if (candidate.onboarding.reviewerSteps.length > 25) {
				return json({ error: 'Maximum of 25 custom reviewer tour steps allowed' }, { status: 400 });
			}
			const existingSteps = getYswsConfigOverride()?.onboarding?.reviewerSteps ?? [];
			const existingById = new Map(existingSteps.map((s) => [s.id, s]));
			const allowedPages = new Set(['overview', 'queue', 'review', 'completed', 'completed_review']);
			const allowedAudiences = new Set(['all', 'first_pass', 'elevated']);
			const allowedPlacements = new Set(['top', 'bottom', 'left', 'right']);
			const seenIds = new Set<string>();
			const safeStepIdRe = /^[a-z0-9_-]{1,48}$/i;
			const safeSelectorRe = /^\[data-tour="[a-z0-9_-]{1,48}"\]$/i;

			const normalizedSteps = [];
			for (let idx = 0; idx < candidate.onboarding.reviewerSteps.length; idx++) {
				const step = candidate.onboarding.reviewerSteps[idx];
				if (!step || typeof step !== 'object' || Array.isArray(step)) {
					return json({ error: `Tour step ${idx + 1} must be an object` }, { status: 400 });
				}
				const id = typeof step.id === 'string' ? step.id.trim() : '';
				const page = typeof step.page === 'string' ? step.page.trim() : '';
				const title = typeof step.title === 'string' ? step.title.trim() : '';
				const body = typeof step.body === 'string' ? step.body.trim() : '';
				if (!safeStepIdRe.test(id) || seenIds.has(id)) {
					return json({ error: `Tour step ${idx + 1} requires a unique alphanumeric id` }, { status: 400 });
				}
				seenIds.add(id);
				if (!allowedPages.has(page)) {
					return json({ error: `Tour step "${title || id}" page must be overview, queue, review, completed, or completed_review` }, { status: 400 });
				}
				if (!title || title.length > 120) {
					return json({ error: `Tour step ${idx + 1} title must be 1–120 characters` }, { status: 400 });
				}
				if (body.length > 800) {
					return json({ error: `Tour step "${title}" body must be 800 characters or fewer` }, { status: 400 });
				}
				let imageUrl: string | undefined;
				if (typeof step.imageUrl === 'string' && step.imageUrl.trim()) {
					const rawImg = step.imageUrl.trim();
					if (rawImg.startsWith(`/api/config/asset/tour-${encodeURIComponent(id)}`) || rawImg.startsWith(`/api/config/asset/tour-${id}`)) {
						// Preserve previously stored base64 bytes when clients echo back the SSR asset URL.
						const prev = existingById.get(id);
						if (prev?.imageUrl) imageUrl = prev.imageUrl;
					} else if (rawImg.startsWith('data:')) {
						if (rawImg.length > maxDataUrlLen || !safeDataUrlRe.test(rawImg)) {
							return json({ error: `Tour step "${title}" image must be PNG, JPEG, or WEBP under ~380 KB` }, { status: 400 });
						}
						imageUrl = rawImg;
					} else if (isSafeHttpOrRelativeUrl(rawImg)) {
						imageUrl = rawImg;
					} else {
						return json({ error: `Tour step "${title}" image URL must be https://, http://, a relative /path, or an uploaded image` }, { status: 400 });
					}
				}
				let selector: string | undefined;
				if (typeof step.selector === 'string' && step.selector.trim()) {
					const rawSel = step.selector.trim();
					if (!safeSelectorRe.test(rawSel)) {
						return json({ error: `Tour step "${title}" target selector must use a valid data-tour attribute` }, { status: 400 });
					}
					selector = rawSel;
				}
				const imageAlt =
					typeof step.imageAlt === 'string' && step.imageAlt.trim()
						? step.imageAlt.trim().slice(0, 200)
						: undefined;
				const kbd =
					typeof step.kbd === 'string' && step.kbd.trim()
						? step.kbd.trim().slice(0, 40)
						: undefined;
				const audience =
					typeof step.audience === 'string' && allowedAudiences.has(step.audience)
						? (step.audience as 'all' | 'first_pass' | 'elevated')
						: 'all';
				const placement =
					typeof step.placement === 'string' && allowedPlacements.has(step.placement)
						? (step.placement as 'top' | 'bottom' | 'left' | 'right')
						: undefined;
				const order =
					typeof step.order === 'number' && Number.isFinite(step.order)
						? Math.max(0, Math.min(10_000, Math.floor(step.order)))
						: (idx + 1) * 10;

				normalizedSteps.push({
					id,
					page: page as 'overview' | 'queue' | 'review' | 'completed' | 'completed_review',
					title,
					body,
					...(imageUrl ? { imageUrl } : {}),
					...(imageAlt ? { imageAlt } : {}),
					...(selector ? { selector } : {}),
					...(kbd ? { kbd } : {}),
					audience,
					...(placement ? { placement } : {}),
					order
				});
			}
			candidate.onboarding.reviewerSteps = normalizedSteps;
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
	if (resolved.onboarding?.completed) {
		invalidateSetupPassword();
		clearSetupUnlockCookie(cookies);
	} else {
		ensureSetupPasswordAnnounced();
	}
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
