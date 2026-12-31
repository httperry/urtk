import { createHash, createHmac, randomUUID } from 'node:crypto';

export const MAX_IMAGE_UPLOAD_BYTES = 5 * 1024 * 1024; // 5 MB

export type AllowedImageMime = 'image/png' | 'image/jpeg' | 'image/webp' | 'image/gif';

export interface R2Config {
	endpoint: string;
	bucket: string;
	accessKeyId: string;
	secretAccessKey: string;
	publicBaseUrl: string;
	region: string;
}

export interface R2UploadResult {
	url: string;
	key: string;
	contentType: AllowedImageMime;
	size: number;
}

function normalizeHttpBase(raw: string): string | null {
	const trimmed = raw.trim().replace(/\/+$/, '');
	if (!trimmed) return null;
	try {
		const u = new URL(trimmed);
		if (u.protocol !== 'https:' && u.protocol !== 'http:') return null;
		// Allow plain HTTP only for local/loopback development
		if (u.protocol === 'http:' && u.hostname !== 'localhost' && u.hostname !== '127.0.0.1') {
			return null;
		}
		return u.toString().replace(/\/+$/, '');
	} catch {
		return null;
	}
}

export function getR2Config(): R2Config | null {
	const accountId = (process.env.R2_ACCOUNT_ID || '').trim();
	const rawEndpoint =
		(process.env.R2_ENDPOINT || '').trim() ||
		(accountId && /^[a-z0-9-]+$/i.test(accountId)
			? `https://${accountId}.r2.cloudflarestorage.com`
			: '');
	const bucket = (process.env.R2_BUCKET || '').trim();
	const accessKeyId = (process.env.R2_ACCESS_KEY_ID || '').trim();
	const secretAccessKey = (process.env.R2_SECRET_ACCESS_KEY || '').trim();
	const rawPublicBase = (process.env.R2_PUBLIC_BASE_URL || '').trim();

	const endpoint = normalizeHttpBase(rawEndpoint);
	const publicBaseUrl = normalizeHttpBase(rawPublicBase);

	if (!endpoint || !bucket || !accessKeyId || !secretAccessKey || !publicBaseUrl) {
		return null;
	}
	if (!/^[a-z0-9][a-z0-9.-]{1,61}[a-z0-9]$/i.test(bucket)) {
		return null;
	}

	return {
		endpoint,
		bucket,
		accessKeyId,
		secretAccessKey,
		publicBaseUrl,
		region: 'auto'
	};
}

export function isR2Configured(): boolean {
	return getR2Config() !== null;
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

function sha256Hex(data: string | Uint8Array): string {
	return createHash('sha256').update(data).digest('hex');
}

function hmac(key: string | Buffer, data: string): Buffer {
	return createHmac('sha256', key).update(data, 'utf8').digest();
}

function encodeRfc3986(segment: string): string {
	return encodeURIComponent(segment).replace(/[!'()*]/g, (ch) =>
		`%${ch.charCodeAt(0).toString(16).toUpperCase()}`
	);
}

function buildAmzDate(date: Date): { amzDate: string; dateStamp: string } {
	const iso = date.toISOString().replace(/[:-]|\.\d{3}/g, '');
	return {
		amzDate: iso, // YYYYMMDDTHHMMSSZ
		dateStamp: iso.slice(0, 8) // YYYYMMDD
	};
}

export function buildUploadObjectKey(ext: string, prefix = 'bulletin'): string {
	const now = new Date();
	const yyyy = String(now.getUTCFullYear());
	const mm = String(now.getUTCMonth() + 1).padStart(2, '0');
	const safePrefix = prefix.replace(/[^a-z0-9_-]/gi, '').toLowerCase() || 'bulletin';
	return `${safePrefix}/${yyyy}/${mm}/${randomUUID()}.${ext}`;
}

/**
 * Zero-dependency AWS Signature V4 PUT upload to Cloudflare R2 (S3-compatible API).
 */
export async function uploadImageToR2(
	bytes: Uint8Array,
	options: { prefix?: string; declaredMime?: string } = {}
): Promise<R2UploadResult> {
	const config = getR2Config();
	if (!config) {
		throw new R2NotConfiguredError();
	}
	if (bytes.byteLength === 0) {
		throw new R2ValidationError('Image file is empty.');
	}
	if (bytes.byteLength > MAX_IMAGE_UPLOAD_BYTES) {
		throw new R2ValidationError('Image exceeds the 5 MB upload limit.');
	}

	const detected = detectImageType(bytes);
	if (!detected) {
		throw new R2ValidationError('Unsupported image format. Upload PNG, JPEG, WebP, or GIF.');
	}

	const key = buildUploadObjectKey(detected.ext, options.prefix ?? 'bulletin');
	const endpointUrl = new URL(config.endpoint);
	const encodedKey = key.split('/').map(encodeRfc3986).join('/');
	const canonicalUri = `/${encodeRfc3986(config.bucket)}/${encodedKey}`;
	const targetUrl = `${endpointUrl.origin}${canonicalUri}`;

	const payloadHash = sha256Hex(bytes);
	const { amzDate, dateStamp } = buildAmzDate(new Date());
	const host = endpointUrl.host;

	const canonicalHeaders =
		`content-type:${detected.mime}\n` +
		`host:${host}\n` +
		`x-amz-content-sha256:${payloadHash}\n` +
		`x-amz-date:${amzDate}\n`;
	const signedHeaders = 'content-type;host;x-amz-content-sha256;x-amz-date';

	const canonicalRequest = [
		'PUT',
		canonicalUri,
		'',
		canonicalHeaders,
		signedHeaders,
		payloadHash
	].join('\n');

	const credentialScope = `${dateStamp}/${config.region}/s3/aws4_request`;
	const stringToSign = [
		'AWS4-HMAC-SHA256',
		amzDate,
		credentialScope,
		sha256Hex(canonicalRequest)
	].join('\n');

	const kDate = hmac(`AWS4${config.secretAccessKey}`, dateStamp);
	const kRegion = hmac(kDate, config.region);
	const kService = hmac(kRegion, 's3');
	const kSigning = hmac(kService, 'aws4_request');
	const signature = createHmac('sha256', kSigning).update(stringToSign, 'utf8').digest('hex');

	const authorization =
		`AWS4-HMAC-SHA256 Credential=${config.accessKeyId}/${credentialScope}, ` +
		`SignedHeaders=${signedHeaders}, Signature=${signature}`;

	const controller = new AbortController();
	const timeout = setTimeout(() => controller.abort(), 15_000);
	try {
		const res = await fetch(targetUrl, {
			method: 'PUT',
			headers: {
				'Content-Type': detected.mime,
				'Cache-Control': 'public, max-age=31536000, immutable',
				'x-amz-content-sha256': payloadHash,
				'x-amz-date': amzDate,
				Authorization: authorization
			},
			body: Buffer.from(bytes),
			signal: controller.signal
		});

		if (!res.ok) {
			const detail = await res.text().catch(() => '');
			console.error(`[r2-upload] PUT failed (${res.status}):`, detail.slice(0, 300));
			throw new R2UpstreamError(`Storage upload failed (HTTP ${res.status}).`);
		}
	} finally {
		clearTimeout(timeout);
	}

	return {
		url: `${config.publicBaseUrl}/${encodedKey}`,
		key,
		contentType: detected.mime,
		size: bytes.byteLength
	};
}

export class R2NotConfiguredError extends Error {
	constructor(message = 'R2 image uploads are not configured on the server.') {
		super(message);
		this.name = 'R2NotConfiguredError';
	}
}

export class R2ValidationError extends Error {
	constructor(message: string) {
		super(message);
		this.name = 'R2ValidationError';
	}
}

export class R2UpstreamError extends Error {
	constructor(message: string) {
		super(message);
		this.name = 'R2UpstreamError';
	}
}
