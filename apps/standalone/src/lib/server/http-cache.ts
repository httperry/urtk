import { createHash } from 'node:crypto';

/**
 * Returns a JSON response with a strong SHA-256 ETag and `Cache-Control: private, no-cache`
 * by default so cross-device edits always reflect immediately while unchanged payloads
 * short-circuit to `304 Not Modified` (0-byte body).
 */
export function jsonWithEtag(
	request: Request,
	payload: unknown,
	options: { status?: number; cacheControl?: string } = {}
): Response {
	const body = JSON.stringify(payload);
	const etag = `"${createHash('sha256').update(body).digest('base64url').slice(0, 22)}"`;
	const cacheControl = options.cacheControl ?? 'private, no-cache';
	const status = options.status ?? 200;

	const ifNoneMatch = request.headers.get('if-none-match');
	if (ifNoneMatch && ifNoneMatch.split(',').map((s) => s.trim()).includes(etag)) {
		return new Response(null, {
			status: 304,
			headers: {
				ETag: etag,
				'Cache-Control': cacheControl,
				Vary: 'Cookie, Accept-Encoding'
			}
		});
	}

	return new Response(body, {
		status,
		headers: {
			'Content-Type': 'application/json; charset=utf-8',
			ETag: etag,
			'Cache-Control': cacheControl,
			Vary: 'Cookie, Accept-Encoding'
		}
	});
}
