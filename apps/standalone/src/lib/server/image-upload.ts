import { randomUUID } from 'node:crypto';
import { getHostConnector, isHostConnectorConfigured } from './connector';

export const MAX_IMAGE_UPLOAD_BYTES = 5 * 1024 * 1024; // 5 MB
const UPLOAD_TIMEOUT_MS = 30_000;

export type AllowedImageMime = 'image/png' | 'image/jpeg' | 'image/webp' | 'image/gif';

export interface HostImageUploadResult {
	url: string;
	key?: string;
	contentType: AllowedImageMime;
	size: number;
}

export class ImageUploadNotConfiguredError extends Error {
	constructor(
		message = 'Image uploads are not configured. Set URTK_UPLOAD_API_URL or implement connector.uploadImage().'
	) {
		super(message);
		this.name = 'ImageUploadNotConfiguredError';
	}
}

export class ImageUploadValidationError extends Error {
	constructor(message: string) {
		super(message);
		this.name = 'ImageUploadValidationError';
	}
}

export class ImageUploadUpstreamError extends Error {
	constructor(message: string) {
		super(message);
		this.name = 'ImageUploadUpstreamError';
	}
}

function normalizeUploadUrl(raw: string): string | null {
	const trimmed = raw.trim();
	if (!trimmed) return null;
	try {
		const u = new URL(trimmed);
		if (u.protocol !== 'https:' && u.protocol !== 'http:') return null;
		// Allow plain HTTP only for loopback/local host servers
		if (u.protocol === 'http:' && u.hostname !== 'localhost' && u.hostname !== '127.0.0.1') {
			return null;
		}
		return u.toString();
	} catch {
		return null;
	}
}

export function getUploadApiUrl(): string | null {
	return normalizeUploadUrl(process.env.URTK_UPLOAD_API_URL || '');
}

export async function isImageUploadConfigured(): Promise<boolean> {
	if (getUploadApiUrl()) return true;
	if (!isHostConnectorConfigured()) return false;
	const connector = await getHostConnector();
	return typeof connector.uploadImage === 'function';
}

/**
 * Inspect magic bytes to verify actual image format instead of trusting client Content-Type.
 * SVG and HTML are intentionally excluded to prevent stored XSS.
 */
export function detectImageType(bytes: Uint8Array): { mime: AllowedImageMime; ext: string } | null {
	if (bytes.byteLength < 12) return null;

	// PNG: 89 50 4E 47 0D 0A 1A 0A
	if (
		bytes[0] === 0x89 &&
		bytes[1] === 0x50 &&
		bytes[2] === 0x4e &&
		bytes[3] === 0x47 &&
		bytes[4] === 0x0d &&
		bytes[5] === 0x0a &&
		bytes[6] === 0x1a &&
		bytes[7] === 0x0a
	) {
		return { mime: 'image/png', ext: 'png' };
	}

	// JPEG: FF D8 FF
	if (bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) {
		return { mime: 'image/jpeg', ext: 'jpg' };
	}

	// GIF: GIF87a or GIF89a
	if (
		bytes[0] === 0x47 &&
		bytes[1] === 0x49 &&
		bytes[2] === 0x46 &&
		bytes[3] === 0x38 &&
		(bytes[4] === 0x37 || bytes[4] === 0x39) &&
		bytes[5] === 0x61
	) {
		return { mime: 'image/gif', ext: 'gif' };
	}

	// WEBP: RIFF....WEBP
	if (
		bytes[0] === 0x52 &&
		bytes[1] === 0x49 &&
		bytes[2] === 0x46 &&
		bytes[3] === 0x46 &&
		bytes[8] === 0x57 &&
		bytes[9] === 0x45 &&
		bytes[10] === 0x42 &&
		bytes[11] === 0x50
	) {
		return { mime: 'image/webp', ext: 'webp' };
	}

	return null;
}

function sanitizePrefix(prefix?: string): string {
	const cleaned = (prefix || 'bulletin')
		.toLowerCase()
		.replace(/[^a-z0-9_-]/g, '')
		.slice(0, 32);
	return cleaned || 'bulletin';
}

function validateReturnedUrl(raw: unknown): string | null {
	if (typeof raw !== 'string') return null;
	return normalizeUploadUrl(raw);
}

/**
 * Validates an uploaded image locally, then delegates storage to either:
 *   1. `connector.uploadImage()` on the loaded host connector, or
 *   2. `POST $URTK_UPLOAD_API_URL` (multipart `file` + `prefix`) returning `{ url }`.
 */
export async function uploadImageToHost(
	bytes: Uint8Array,
	options: { prefix?: string; declaredMime?: string } = {}
): Promise<HostImageUploadResult> {
	if (bytes.byteLength === 0) {
		throw new ImageUploadValidationError('Image file is empty.');
	}
	if (bytes.byteLength > MAX_IMAGE_UPLOAD_BYTES) {
		throw new ImageUploadValidationError('Image exceeds the 5 MB upload limit.');
	}

	const detected = detectImageType(bytes);
	if (!detected) {
		throw new ImageUploadValidationError(
			'Unsupported image format. Upload a PNG, JPEG, WEBP, or GIF image.'
		);
	}

	const prefix = sanitizePrefix(options.prefix);
	const filename = `${prefix}-${randomUUID().slice(0, 12)}.${detected.ext}`;

	// 1. Prefer host connector hook when available
	if (isHostConnectorConfigured()) {
		const connector = await getHostConnector();
		if (typeof connector.uploadImage === 'function') {
			let result: { url: string; key?: string; contentType?: string; size?: number };
			try {
				result = await connector.uploadImage(bytes, {
					contentType: detected.mime,
					ext: detected.ext,
					prefix,
					filename
				});
			} catch (err) {
				console.error('[image-upload] connector.uploadImage failed:', err);
				throw new ImageUploadUpstreamError('Host image upload failed.');
			}
			const safeUrl = validateReturnedUrl(result?.url);
			if (!safeUrl) {
				throw new ImageUploadUpstreamError('Host connector did not return a valid image URL.');
			}
			return {
				url: safeUrl,
				key: result.key,
				contentType: detected.mime,
				size: bytes.byteLength
			};
		}
	}

	// 2. Otherwise forward multipart upload to configured host endpoint
	const uploadUrl = getUploadApiUrl();
	if (!uploadUrl) {
		throw new ImageUploadNotConfiguredError();
	}

	const copy = new Uint8Array(bytes.byteLength);
	copy.set(bytes);
	const form = new FormData();
	form.append('file', new Blob([copy], { type: detected.mime }), filename);
	form.append('prefix', prefix);

	const headers: Record<string, string> = { accept: 'application/json' };
	const token = (process.env.URTK_UPLOAD_API_TOKEN || '').trim();
	if (token) {
		headers.authorization = `Bearer ${token}`;
	}

	let res: Response;
	try {
		res = await fetch(uploadUrl, {
			method: 'POST',
			headers,
			body: form,
			signal: AbortSignal.timeout(UPLOAD_TIMEOUT_MS)
		});
	} catch (err) {
		console.error('[image-upload] host endpoint request failed:', err);
		throw new ImageUploadUpstreamError('Could not reach host image upload endpoint.');
	}

	const payload = (await res.json().catch(() => null)) as
		| { url?: unknown; key?: unknown; id?: unknown; error?: unknown }
		| null;

	if (!res.ok) {
		const msg =
			payload && typeof payload.error === 'string' && payload.error.trim()
				? payload.error.trim()
				: `Host image upload failed (HTTP ${res.status}).`;
		throw new ImageUploadUpstreamError(msg);
	}

	const safeUrl = validateReturnedUrl(payload?.url);
	if (!safeUrl) {
		throw new ImageUploadUpstreamError('Host image upload endpoint did not return a valid URL.');
	}

	const key =
		payload && typeof payload.key === 'string'
			? payload.key
			: payload && typeof payload.id === 'string'
				? payload.id
				: undefined;

	return {
		url: safeUrl,
		key,
		contentType: detected.mime,
		size: bytes.byteLength
	};
}
