/**
 * Shared client-side URL & data-URL validation helpers.
 */

const SAFE_IMAGE_DATA_URL_RE = /^data:image\/(png|jpeg|webp);base64,[A-Za-z0-9+/=]+$/;
const SAFE_FONT_DATA_URL_RE =
	/^data:(font\/(woff2|woff|ttf|otf)|application\/(font-woff2|font-woff|x-font-ttf|x-font-opentype|octet-stream));base64,[A-Za-z0-9+/=]+$/;

/**
 * Allows only `http:`, `https:`, `mailto:`, or single-`/` relative paths.
 * Explicitly rejects `//`, `/\`, `javascript:`, `data:`, `vbscript:`, and malformed URLs.
 */
export function safeHref(raw?: string | null): string | undefined {
	if (typeof raw !== 'string') return undefined;
	const trimmed = raw.trim();
	if (!trimmed) return undefined;
	// Reject ASCII control characters anywhere in the URL
	// eslint-disable-next-line no-control-regex
	if (/[\u0000-\u001f\u007f]/.test(trimmed)) return undefined;
	if (trimmed.startsWith('/')) {
		if (trimmed.startsWith('//') || trimmed.startsWith('/\\')) return undefined;
		return trimmed;
	}
	try {
		const parsed = new URL(trimmed);
		if (
			parsed.protocol === 'http:' ||
			parsed.protocol === 'https:' ||
			parsed.protocol === 'mailto:'
		) {
			return trimmed;
		}
		return undefined;
	} catch {
		return undefined;
	}
}

export function isSafeImageDataUrl(raw?: string | null): boolean {
	if (typeof raw !== 'string') return false;
	return SAFE_IMAGE_DATA_URL_RE.test(raw);
}

export function isSafeFontDataUrl(raw?: string | null): boolean {
	if (typeof raw !== 'string') return false;
	return SAFE_FONT_DATA_URL_RE.test(raw);
}
