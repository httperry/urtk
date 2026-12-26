import { createHash, timingSafeEqual } from 'node:crypto';
import { execFile } from 'node:child_process';
import { mkdtemp, rm } from 'node:fs/promises';
import { createServer } from 'node:http';
import { tmpdir } from 'node:os';
import { isAbsolute, join, resolve, sep } from 'node:path';
import { promisify } from 'node:util';

const execFileAsync = promisify(execFile);

const DONE_TTL_MS = 7 * 24 * 60 * 60 * 1000;
const FAIL_TTL_MS = 10 * 60 * 1000;
const MAX_BODY_BYTES = 64 * 1024 * 1024;
const MAX_CACHE_ENTRIES = 100;
const MAX_ZIP_ENTRIES = 500;
const MAX_ZIP_UNCOMPRESSED_BYTES = 100 * 1024 * 1024;

function tokenMatches(authHeader, expected) {
	if (!expected) return false;
	const supplied = (authHeader || '').replace(/^Bearer\s+/i, '');
	const a = Buffer.from(supplied);
	const b = Buffer.from(expected);
	return a.length === b.length && timingSafeEqual(a, b);
}

/**
 * Validates that a user-supplied target path stays strictly inside `workDir`,
 * contains no NUL bytes, and cannot be interpreted as a CLI flag.
 */
export function resolveSafeTarget(workDir, target) {
	if (typeof target !== 'string' || target.length === 0) {
		throw Object.assign(new Error('Invalid meta.target'), { status: 400 });
	}
	if (target.includes('\0') || target.startsWith('-') || target.trimStart().startsWith('-')) {
		throw Object.assign(new Error('Invalid meta.target'), { status: 400 });
	}
	if (isAbsolute(target) || target.includes('\\') || /^[A-Za-z]:/.test(target)) {
		throw Object.assign(new Error('meta.target must be a relative path inside the bundle'), {
			status: 400
		});
	}
	const root = resolve(workDir);
	const full = resolve(root, target);
	if (!full.startsWith(`${root}${sep}`)) {
		throw Object.assign(new Error('meta.target escapes working directory'), { status: 400 });
	}
	return full;
}

/**
 * Inspects a ZIP bundle's Central Directory to reject traversal paths, symlinks,
 * excessive entry counts, and zip bombs before extraction.
 */
export function validateZipBuffer(buf) {
	if (!Buffer.isBuffer(buf) || buf.length < 22) {
		throw Object.assign(new Error('Invalid zip archive'), { status: 400 });
	}
	const minEocdOffset = Math.max(0, buf.length - 65557);
	let eocdOffset = -1;
	for (let i = buf.length - 22; i >= minEocdOffset; i--) {
		if (buf.readUInt32LE(i) === 0x06054b50) {
			eocdOffset = i;
			break;
		}
	}
	if (eocdOffset === -1) {
		throw Object.assign(new Error('Invalid zip archive: missing end-of-central-directory'), {
			status: 400
		});
	}

	const entryCount = buf.readUInt16LE(eocdOffset + 10);
	const cdSize = buf.readUInt32LE(eocdOffset + 12);
	const cdOffset = buf.readUInt32LE(eocdOffset + 16);

	if (entryCount === 0xffff || cdSize === 0xffffffff || cdOffset === 0xffffffff) {
		throw Object.assign(new Error('ZIP64 archives are not supported'), { status: 400 });
	}
	if (entryCount > MAX_ZIP_ENTRIES) {
		throw Object.assign(
			new Error(`Archive exceeds maximum entry count (${MAX_ZIP_ENTRIES})`),
			{ status: 400 }
		);
	}
	if (cdOffset + cdSize > eocdOffset || cdOffset + cdSize > buf.length) {
		throw Object.assign(new Error('Invalid zip archive: corrupt central directory'), {
			status: 400
		});
	}

	let offset = cdOffset;
	let totalUncompressed = 0;
	let seen = 0;
	while (offset < cdOffset + cdSize) {
		if (offset + 46 > buf.length || buf.readUInt32LE(offset) !== 0x02014b50) {
			throw Object.assign(new Error('Invalid zip archive: bad central directory entry'), {
				status: 400
			});
		}
		const versionMadeBy = buf.readUInt16LE(offset + 4);
		const uncompressedSize = buf.readUInt32LE(offset + 24);
		const nameLen = buf.readUInt16LE(offset + 28);
		const extraLen = buf.readUInt16LE(offset + 30);
		const commentLen = buf.readUInt16LE(offset + 32);
		const extAttrs = buf.readUInt32LE(offset + 38);

		const headerEnd = offset + 46 + nameLen + extraLen + commentLen;
		if (headerEnd > buf.length) {
			throw Object.assign(new Error('Invalid zip archive: truncated entry'), { status: 400 });
		}

		seen++;
		if (seen > MAX_ZIP_ENTRIES) {
			throw Object.assign(
				new Error(`Archive exceeds maximum entry count (${MAX_ZIP_ENTRIES})`),
				{ status: 400 }
			);
		}
		if (uncompressedSize === 0xffffffff) {
			throw Object.assign(new Error('ZIP64 entry sizes are not supported'), { status: 400 });
		}
		totalUncompressed += uncompressedSize;
		if (totalUncompressed > MAX_ZIP_UNCOMPRESSED_BYTES) {
			throw Object.assign(
				new Error(
					`Archive exceeds maximum uncompressed size (${Math.round(MAX_ZIP_UNCOMPRESSED_BYTES / 1048576)} MB)`
				),
				{ status: 400 }
			);
		}

		const unixMadeBy = (versionMadeBy >> 8) === 3;
		const fileType = (extAttrs >>> 16) & 0o170000;
		if (unixMadeBy && fileType === 0o120000) {
			throw Object.assign(new Error('Archive contains disallowed symlink entry'), { status: 400 });
		}

		const name = buf.subarray(offset + 46, offset + 46 + nameLen).toString('utf8');
		if (
			!name ||
			name.includes('\0') ||
			name.startsWith('/') ||
			name.includes('\\') ||
			/^[A-Za-z]:/.test(name) ||
			name.split('/').some((seg) => seg === '..')
		) {
			throw Object.assign(new Error('Archive contains disallowed file path'), { status: 400 });
		}

		offset = headerEnd;
	}

	if (seen !== entryCount) {
		throw Object.assign(new Error('Invalid zip archive: entry count mismatch'), { status: 400 });
	}
}

export async function safeExtractZip(bundlePath, bundleBytes, workDir) {
	validateZipBuffer(bundleBytes);
	await execFileAsync('unzip', ['-q', '-o', bundlePath, '-d', workDir]);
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
	const devNoAuth = process.env.DEV_NO_AUTH === '1';
	const timeoutMs = Number(process.env.JOB_TIMEOUT_MS ?? 90_000);
	const cache = new Map();

	if (!token && !devNoAuth) {
		console.warn(
			JSON.stringify({
				event: 'worker_auth_warning',
				engine,
				message: 'WORKER_TOKEN is unset; /check requests will fail closed (401). Set WORKER_TOKEN or DEV_NO_AUTH=1.'
			})
		);
	}

	function setCache(key, entry) {
		if (cache.has(key)) cache.delete(key);
		cache.set(key, entry);
		while (cache.size > MAX_CACHE_ENTRIES) {
			const oldestKey = cache.keys().next().value;
			if (oldestKey === undefined) break;
			cache.delete(oldestKey);
		}
	}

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
			if (!devNoAuth && !tokenMatches(req.headers.authorization, token)) {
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
			try {
				resolveSafeTarget(workDir, meta.target);
			} catch (err) {
				await rm(workDir, { recursive: true, force: true }).catch(() => {});
				return sendJson(res, err.status ?? 400, {
					ok: false,
					error: err instanceof Error ? err.message : String(err)
				});
			}

			const started = Date.now();
			let timeoutHandle;
			try {
				const result = await Promise.race([
					runCheck({ workDir, meta, bundleBytes }),
					new Promise((_, reject) => {
						timeoutHandle = setTimeout(
							() => reject(new Error(`Check timed out after ${timeoutMs}ms`)),
							timeoutMs
						);
					})
				]);
				const payload = { ok: true, durationMs: Date.now() - started, ...result };
				setCache(cacheKey, { status: 200, payload, expiresAt: Date.now() + DONE_TTL_MS });
				return sendJson(res, 200, payload);
			} catch (err) {
				const status = err && typeof err.status === 'number' ? err.status : 500;
				const payload = {
					ok: false,
					durationMs: Date.now() - started,
					error: err instanceof Error ? err.message : String(err)
				};
				if (status >= 500) {
					setCache(cacheKey, { status, payload, expiresAt: Date.now() + FAIL_TTL_MS });
				}
				return sendJson(res, status, payload);
			} finally {
				clearTimeout(timeoutHandle);
				await rm(workDir, { recursive: true, force: true }).catch(() => {});
			}
		}

		return sendJson(res, 404, { ok: false, error: 'Not found' });
	});

	server.listen(port, '0.0.0.0', () => {
		console.log(JSON.stringify({ event: 'worker_listening', engine, version, port }));
	});
}
