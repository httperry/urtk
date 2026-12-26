import { execFile } from 'node:child_process';
import { readFile, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { promisify } from 'node:util';
import { formatLocation, resolveSafeTarget, safeExtractZip, startEdaWorker } from './worker-base.mjs';

const execFileAsync = promisify(execFile);

async function detectKicadVersion() {
	try {
		const { stdout } = await execFileAsync('kicad-cli', ['--version']);
		return stdout.trim();
	} catch {
		return 'unavailable';
	}
}

function mapSeverity(raw) {
	const s = String(raw ?? '').toLowerCase();
	if (s === 'error' || s === 'fatal') return 'error';
	if (s === 'warning') return 'warning';
	return 'info';
}

function normalizeKicadViolations(items = []) {
	return items.map((v) => {
		const firstItem = v.items?.[0];
		const pos = firstItem?.pos;
		const layer = firstItem?.layer || firstItem?.sheet || '';
		const xMm = typeof pos?.x === 'number' ? pos.x : NaN;
		const yMm = typeof pos?.y === 'number' ? pos.y : NaN;
		return {
			severity: mapSeverity(v.severity),
			code: v.type || 'kicad_violation',
			message: v.description || firstItem?.description || 'Design rule violation',
			location: formatLocation(layer, xMm, yMm)
		};
	});
}

function summarizeReport(tool, violations) {
	const errors = violations.filter((v) => v.severity === 'error').length;
	const warnings = violations.filter((v) => v.severity === 'warning').length;
	return {
		tool,
		converted: false,
		passed: errors === 0 && warnings === 0,
		errors,
		warnings,
		violations
	};
}

async function runCheck({ workDir, meta, bundleBytes }) {
	const version = await detectKicadVersion();
	if (version === 'unavailable') {
		throw new Error('kicad-cli is not installed in this worker image');
	}

	const targetPath = resolveSafeTarget(workDir, meta.target);
	const tool = `kicad-cli ${version}`;
	const bundlePath = join(workDir, 'bundle.zip');
	await writeFile(bundlePath, bundleBytes);
	await safeExtractZip(bundlePath, bundleBytes, workDir);

	const wants = new Set(Array.isArray(meta.run) ? meta.run : ['drc', 'erc']);
	const out = {};

	if (wants.has('drc') && meta.target.toLowerCase().endsWith('.kicad_pcb')) {
		const drcJson = join(workDir, 'urtk-drc.json');
		await execFileAsync('kicad-cli', [
			'pcb',
			'drc',
			'--format',
			'json',
			'--severity-all',
			'--output',
			drcJson,
			targetPath
		]);
		const parsed = JSON.parse(await readFile(drcJson, 'utf8'));
		const violations = normalizeKicadViolations([
			...(parsed.violations ?? []),
			...(parsed.unconnected_items ?? [])
		]);
		out.drc = summarizeReport(tool, violations);
	}

	if (wants.has('erc') && meta.target.toLowerCase().endsWith('.kicad_sch')) {
		const ercJson = join(workDir, 'urtk-erc.json');
		await execFileAsync('kicad-cli', [
			'sch',
			'erc',
			'--format',
			'json',
			'--severity-all',
			'--output',
			ercJson,
			targetPath
		]);
		const parsed = JSON.parse(await readFile(ercJson, 'utf8'));
		const violations = normalizeKicadViolations(
			(parsed.sheets ?? []).flatMap((s) =>
				(s.violations ?? []).map((v) => ({
					...v,
					items: (v.items ?? []).map((item) => ({ ...item, sheet: s.path }))
				}))
			)
		);
		out.erc = summarizeReport(tool, violations);
	}

	return out;
}

const version = await detectKicadVersion();
startEdaWorker({
	engine: 'kicad-cli',
	version,
	formats: ['kicad_pcb', 'kicad_sch', 'kicad_pro'],
	runCheck
});
