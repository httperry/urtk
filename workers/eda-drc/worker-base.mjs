import { createHash, timingSafeEqual } from 'node:crypto';
import { mkdtemp, rm } from 'node:fs/promises';
import { createServer } from 'node:http';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const DONE_TTL_MS = 7 * 24 * 60 * 60 * 1000;
const FAIL_TTL_MS = 10 * 60 * 1000;
const MAX_BODY_BYTES = 64 * 1024 * 1024;

function tokenMatches(authHeader, expected) {
	if (!expected) return true;
	const supplied = (authHeader || '').replace(/^Bearer\s+/i, '');
	const a = Buffer.from(supplied);
	const b = Buffer.from(expected);
	return a.length === b.length && timingSafeEqual(a, b);
}

function sendJson(res, status, payload) {
	const body = JSON.stringify(payload);
	res.writeHead(status, {
		'Content-Type': 'application/json; charset=utf-8',
		'Content-Length': Buffer.byteLength(body)
	});
	res.end(body);
}

async function readBody(req, limitBytes = MAX_BODY_BYTES) {
	const chunks = [];
	let total = 0;
	for await (const chunk of req) {
		total += chunk.length;
		if (total > limitBytes) {
			throw Object.assign(new Error(`Payload exceeds ${Math.round(limitBytes / 1048576)} MB limit`), {
				status: 413
			});
		}
		chunks.push(chunk);
	}
	return Buffer.concat(chunks);
}

/**
 * Formats coordinates in the unified URTK location format so `Locate →` jumps accurately.
 */
export function formatLocation(layer, xMm, yMm) {
	const coords =
		Number.isFinite(xMm) && Number.isFinite(yMm)
			? `(${xMm.toFixed(2)}mm, ${yMm.toFixed(2)}mm)`
			: '';
	if (layer && coords) return `${layer} @ ${coords}`;
	return layer || coords || undefined;
}

export function startEdaWorker({ engine, version, formats, runCheck }) {
	const port = Number(process.env.PORT ?? 8080);
	const token = process.env.WORKER_TOKEN ?? '';
	const timeoutMs = Number(process.env.JOB_TIMEOUT_MS ?? 90_000);
	const cache = new Map();

	const server = createServer(async (req, res) => {
		const url = new URL(req.url ?? '/', `http://${req.headers.host ?? 'localhost'}`);

		if (req.method === 'GET' && url.pathname === '/health') {
			return sendJson(res, 200, {
				ok: true,
				engine,
				version,
				formats,
				maxUploadMb: Math.round(MAX_BODY_BYTES / 1048576)
			});
		}

		if (req.method === 'POST' && url.pathname === '/check') {
			if (!tokenMatches(req.headers.authorization, token)) {
				return sendJson(res, 401, { ok: false, error: 'Unauthorized' });
			}

			const contentType = req.headers['content-type'] ?? '';
			let raw;
			try {
				raw = await readBody(req);
			} catch (err) {
				return sendJson(res, err.status ?? 400, { ok: false, error: err.message });
			}

			let meta;
			let bundleBytes = null;
			try {
				if (contentType.includes('multipart/form-data')) {
					const parsed = await new Response(raw, { headers: { 'content-type': contentType } }).formData();
					meta = JSON.parse(String(parsed.get('meta') ?? '{}'));
					const file = parsed.get('bundle');
					if (file && typeof file.arrayBuffer === 'function') {
						bundleBytes = Buffer.from(await file.arrayBuffer());
					}
				} else {
					meta = JSON.parse(raw.toString('utf8'));
					if (meta.bundleBase64) {
						bundleBytes = Buffer.from(meta.bundleBase64, 'base64');
					}
				}
			} catch (err) {
				return sendJson(res, 400, { ok: false, error: `Invalid request payload: ${err.message}` });
			}

			if (!meta?.target || !bundleBytes) {
				return sendJson(res, 400, { ok: false, error: 'Missing required meta.target or bundle' });
			}

			const cacheKey = createHash('sha256')
				.update(`${engine}:${version}:${meta.repo ?? ''}:${meta.sha ?? ''}:${meta.target}`)
				.digest('hex');

			const cached = cache.get(cacheKey);
			if (cached && cached.expiresAt > Date.now()) {
				return sendJson(res, cached.status, { ...cached.payload, cached: true });
			}

			const workDir = await mkdtemp(join(tmpdir(), 'urtk-eda-'));
			const started = Date.now();
			try {
				const result = await Promise.race([
					runCheck({ workDir, meta, bundleBytes }),
					new Promise((_, reject) =>
						setTimeout(() => reject(new Error(`Check timed out after ${timeoutMs}ms`)), timeoutMs)
					)
				]);
				const payload = { ok: true, durationMs: Date.now() - started, ...result };
				cache.set(cacheKey, { status: 200, payload, expiresAt: Date.now() + DONE_TTL_MS });
				return sendJson(res, 200, payload);
			} catch (err) {
				const payload = {
					ok: false,
					durationMs: Date.now() - started,
					error: err instanceof Error ? err.message : String(err)
				};
				cache.set(cacheKey, { status: 500, payload, expiresAt: Date.now() + FAIL_TTL_MS });
				return sendJson(res, 500, payload);
			} finally {
				await rm(workDir, { recursive: true, force: true }).catch(() => {});
			}
		}

		return sendJson(res, 404, { ok: false, error: 'Not found' });
	});

	server.listen(port, '0.0.0.0', () => {
		console.log(JSON.stringify({ event: 'worker_listening', engine, version, port }));
	});
}
