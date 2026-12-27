import { createHash } from 'node:crypto';
import { getResolvedYswsConfig } from '$lib/server/ysws-config-store';
import type { RequestHandler } from './$types';

const ALLOWED_IMAGE_MIMES = new Set(['image/png', 'image/jpeg', 'image/webp']);
const ALLOWED_FONT_MIMES = new Set([
	'font/woff2',
	'font/woff',
	'font/ttf',
	'font/otf',
	'application/font-woff2',
	'application/font-woff',
	'application/x-font-ttf',
	'application/x-font-otf'
]);

function decodeDataUrl(dataUrl: string, allowedMimes: Set<string>): { mime: string; bytes: Buffer } | null {
	const match = /^data:([^;,]+);base64,([A-Za-z0-9+/=]+)$/.exec(dataUrl);
	if (!match) return null;
	const mime = match[1].toLowerCase();
	if (!allowedMimes.has(mime)) return null;
	try {
		return { mime, bytes: Buffer.from(match[2], 'base64') };
	} catch {
		return null;
	}
}

export const GET: RequestHandler = async ({ params, request }) => {
	const resolved = getResolvedYswsConfig();
	const { branding } = resolved;
	let decoded: { mime: string; bytes: Buffer } | null = null;

	if (params.kind === 'icon' && branding.iconDataUrl) {
		decoded = decodeDataUrl(branding.iconDataUrl, ALLOWED_IMAGE_MIMES);
	} else if (params.kind === 'wordmark' && branding.wordmarkDataUrl) {
		decoded = decodeDataUrl(branding.wordmarkDataUrl, ALLOWED_IMAGE_MIMES);
	} else if (params.kind === 'font' && branding.fontDataUrl) {
		decoded = decodeDataUrl(branding.fontDataUrl, ALLOWED_FONT_MIMES);
	} else if (params.kind.startsWith('tour-')) {
		const stepId = params.kind.slice(5);
		const step = resolved.onboarding?.reviewerSteps?.find((s) => s.id === stepId);
		if (step?.imageUrl) {
			decoded = decodeDataUrl(step.imageUrl, ALLOWED_IMAGE_MIMES);
		}
	} else {
		return new Response('Not Found', { status: 404 });
	}

	if (!decoded) {
		return new Response('Not Found', { status: 404 });
	}

	const etag = `"${createHash('sha256').update(decoded.bytes).digest('base64url').slice(0, 16)}"`;
	const ifNoneMatch = request.headers.get('if-none-match');
	if (ifNoneMatch && ifNoneMatch.split(',').map((s) => s.trim()).includes(etag)) {
		return new Response(null, {
			status: 304,
			headers: {
				ETag: etag,
				'Cache-Control': 'public, max-age=31536000, immutable'
			}
		});
	}

	return new Response(new Uint8Array(decoded.bytes), {
		status: 200,
		headers: {
			'Content-Type': decoded.mime,
			'Content-Length': String(decoded.bytes.byteLength),
			ETag: etag,
			'Cache-Control': 'public, max-age=31536000, immutable',
			'X-Content-Type-Options': 'nosniff'
		}
	});
};
