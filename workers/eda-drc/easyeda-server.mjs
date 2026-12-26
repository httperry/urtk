import { execFile } from 'node:child_process';
import { writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { promisify } from 'node:util';
import { formatLocation, resolveSafeTarget, safeExtractZip, startEdaWorker } from './worker-base.mjs';

const execFileAsync = promisify(execFile);

async function detectEasyEdaVersion() {
	try {
		const { stdout } = await execFileAsync('easyeda-pro', ['--version']);
		return stdout.trim();
	} catch {
		return 'unavailable';
	}
}

function mapSeverity(raw) {
	const s = String(raw ?? '').toLowerCase();
	if (s === 'error' || s === 'fatal' || s === 'high') return 'error';
	if (s === 'warning' || s === 'warn' || s === 'medium') return 'warning';
	return 'info';
}

function normalizeEasyEdaViolations(items = []) {
	return items.map((v) => ({
		severity: mapSeverity(v.severity ?? v.level ?? v.type),
		code: String(v.rule ?? v.code ?? v.category ?? 'easyeda_rule'),
		message: String(v.message ?? v.description ?? v.msg ?? 'EasyEDA design rule issue'),
		location: formatLocation(v.layer ?? v.sheet ?? '', Number(v.xMm ?? v.x), Number(v.yMm ?? v.y))
	}));
}

function summarizeReport(tool, converted, violations) {
	const errors = violations.filter((v) => v.severity === 'error').length;
	const warnings = violations.filter((v) => v.severity === 'warning').length;
	return {
		tool,
		converted,
		passed: errors === 0 && warnings === 0,
		errors,
		warnings,
		violations
	};
}

async function runCheck({ workDir, meta, bundleBytes }) {
	const version = await detectEasyEdaVersion();
	if (version === 'unavailable') {
		throw new Error(
			'easyeda-pro CLI (v4.1.70+) is not installed in this worker image. Mount or install the official Linux build.'
		);
	}

	let projectPath = resolveSafeTarget(workDir, meta.target);
	const isStd = meta.kind === 'easyeda_std' || meta.target.toLowerCase().endsWith('.json');
	const tool = isStd ? `easyeda-std → pro ${version}` : `easyeda-pro ${version}`;
	const bundlePath = join(workDir, 'bundle.zip');
	await writeFile(bundlePath, bundleBytes);
	await safeExtractZip(bundlePath, bundleBytes, workDir);

	if (isStd) {
		// Convert EasyEDA Standard JSON into EasyEDA Pro .epro before running native DRC/ERC
		const convertedPath = join(workDir, 'converted.epro');
		await execFileAsync('easyeda-pro', ['import', '--from', 'std', '--input', projectPath, '--output', convertedPath]);
		projectPath = convertedPath;
	}

	const wants = new Set(Array.isArray(meta.run) ? meta.run : ['drc', 'erc']);
	const out = {};

	if (wants.has('drc')) {
		const { stdout } = await execFileAsync('easyeda-pro', [
			'drc',
			'--format',
			'json',
			'--input',
			projectPath
		]);
		const parsed = JSON.parse(stdout || '{}');
		out.drc = summarizeReport(tool, isStd, normalizeEasyEdaViolations(parsed.violations ?? []));
	}

	if (wants.has('erc')) {
		// Calls SCH_Drc.check(strict, false, true) via easyeda-pro headless CLI
		const { stdout } = await execFileAsync('easyeda-pro', [
			'erc',
			'--format',
			'json',
			...(meta.strict ? ['--strict'] : []),
			'--input',
			projectPath
		]);
		const parsed = JSON.parse(stdout || '{}');
		out.erc = summarizeReport(tool, isStd, normalizeEasyEdaViolations(parsed.violations ?? []));
	}

	return out;
}

const version = await detectEasyEdaVersion();
startEdaWorker({
	engine: 'easyeda-pro',
	version,
	formats: ['epro', 'epro2', 'eprj3', 'json'],
	runCheck
});
