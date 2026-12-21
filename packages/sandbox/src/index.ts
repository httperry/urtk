import type { ProjectKind } from '@urtk/types';

export interface SandboxLaunchOptions {
	repoUrl: string;
	commitSha?: string;
	kind: ProjectKind;
	allowNetwork?: boolean;
	memoryLimit?: string;
	cpuLimit?: string;
	runtime?: 'docker' | 'podman';
	image?: string;
}

const SAFE_REF = /^[a-zA-Z0-9._/-]+$/;

function shellQuote(value: string): string {
	return `'${value.replace(/'/g, `'\\''`)}'`;
}

function repoNameFromUrl(url: string): string {
	const cleaned = url.replace(/\.git$/, '').replace(/\/+$/, '');
	const last = cleaned.split('/').pop() || 'project';
	return last.replace(/[^a-zA-Z0-9._-]/g, '-');
}

/**
 * Generates a strict, user-space-only command for Hack Club Spaces (no sudo).
 * Note: only VS Code and Godot auto-clone in Spaces today; CAD desktop images
 * require cloning manually inside the space terminal.
 */
export function buildSpacesCommand(repoUrl: string, commitSha?: string): string {
	const repo = repoNameFromUrl(repoUrl);
	const lines = [`git clone ${shellQuote(repoUrl)} ${shellQuote(repo)}`, `cd ${shellQuote(repo)}`];
	if (commitSha && SAFE_REF.test(commitSha)) {
		lines.push(`git checkout ${shellQuote(commitSha)}`);
	}
	return lines.join(' && ');
}

export function getSpacesInfo(kind: ProjectKind): {
	url: string;
	recommendedTool: string;
	autoClonesRepo: boolean;
	note: string;
} {
	if (kind === 'hardware') {
		return {
			url: 'https://spaces.hackclub.com',
			recommendedTool: 'KiCad / FreeCAD / Blender',
			autoClonesRepo: false,
			note: 'CAD desktop spaces do not auto-clone yet — open a terminal inside the space and paste the user-space clone command (no sudo needed).'
		};
	}
	return {
		url: 'https://spaces.hackclub.com',
		recommendedTool: 'VS Code / Godot',
		autoClonesRepo: true,
		note: 'VS Code and Godot spaces support pasting the GitHub URL on creation. Use the command below to pin the exact shipped commit.'
	};
}

/**
 * Generates an isolated, disposable local container script for reviewing
 * untrusted submissions safely without mounting host $HOME, SSH keys, or dotfiles.
 */
export function buildSandboxedScript(opts: SandboxLaunchOptions): string {
	const runtime = opts.runtime ?? 'docker';
	const memory = opts.memoryLimit ?? '2g';
	const cpus = opts.cpuLimit ?? '2';
	const image =
		opts.image ??
		(opts.kind === 'hardware'
			? 'ghcr.io/urtk/reviewer-hardware:latest'
			: 'ghcr.io/urtk/reviewer-software:latest');
	const netFlag = opts.allowNetwork ? '--network=bridge' : '--network=none';
	const safeCommit = opts.commitSha && SAFE_REF.test(opts.commitSha) ? opts.commitSha : 'HEAD';
	const repo = repoNameFromUrl(opts.repoUrl);

	return `#!/usr/bin/env bash
set -euo pipefail

# URTK isolated review sandbox (disposable, no host $HOME/SSH/dotfiles mounted)
VOL="urtk-review-${repo}-$(date +%s)"
cleanup() {
  ${runtime} volume rm -f "$VOL" >/dev/null 2>&1 || true
}
trap cleanup EXIT

${runtime} volume create "$VOL" >/dev/null

echo "[1/2] Cloning pinned snapshot into isolated volume..."
${runtime} run --rm \\
  --user 1000:1000 \\
  --cap-drop=ALL \\
  --security-opt=no-new-privileges \\
  --memory=512m --cpus=1 \\
  -v "$VOL:/workspace" \\
  alpine/git:latest \\
  sh -c "git clone --depth=25 ${shellQuote(opts.repoUrl)} /workspace/repo && cd /workspace/repo && git checkout ${shellQuote(safeCommit)}"

echo "[2/2] Launching sandbox (${netFlag}, mem=${memory}, cpus=${cpus})..."
${runtime} run --rm -it \\
  --user 1000:1000 \\
  --cap-drop=ALL \\
  --security-opt=no-new-privileges \\
  ${netFlag} \\
  --memory=${shellQuote(memory)} \\
  --cpus=${shellQuote(cpus)} \\
  --read-only \\
  --tmpfs /tmp:rw,noexec,nosuid,size=256m \\
  -v "$VOL:/workspace" \\
  -w /workspace/repo \\
  ${shellQuote(image)} \\
  /bin/bash
`;
}

/**
 * Safe no-Docker fallback for passive hardware inspection (no code execution).
 */
export function buildPassiveDownloadCommand(repoUrl: string, commitSha?: string): string {
	const ref = commitSha && SAFE_REF.test(commitSha) ? commitSha : 'HEAD';
	const repo = repoNameFromUrl(repoUrl);
	return [
		`DIR=$(mktemp -d -t urtk-${repo}-XXXXXX)`,
		`git clone --depth=10 ${shellQuote(repoUrl)} "$DIR/repo"`,
		`git -C "$DIR/repo" checkout ${shellQuote(ref)}`,
		`echo "Downloaded passive files to: $DIR/repo (no scripts executed)"`
	].join(' && ');
}
