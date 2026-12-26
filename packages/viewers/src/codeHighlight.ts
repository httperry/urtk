import type { HighlighterCore, LanguageRegistration } from 'shiki/core';
import { CODE_LANG_LOGOS, FALLBACK_CODE_LOGO } from './codeLogos.js';

type LangLoader = () => Promise<{ default: LanguageRegistration | LanguageRegistration[] }>;

const LANG_ALIASES: Record<string, string> = {
	ts: 'typescript',
	mts: 'typescript',
	cts: 'typescript',
	dts: 'typescript-def',
	js: 'javascript',
	mjs: 'javascript',
	cjs: 'javascript',
	sh: 'bash',
	shell: 'bash',
	shellscript: 'bash',
	zsh: 'bash',
	fish: 'bash',
	ps: 'powershell',
	ps1: 'powershell',
	pwsh: 'powershell',
	cmd: 'bat',
	py: 'python',
	rs: 'rust',
	yml: 'yaml',
	md: 'markdown',
	postgres: 'sql',
	postgresql: 'sql',
	mysql: 'sql',
	sqlite: 'sql',
	'c++': 'cpp',
	cxx: 'cpp',
	cc: 'cpp',
	hpp: 'cpp',
	cs: 'csharp',
	'c#': 'csharp',
	fs: 'fsharp',
	'f#': 'fsharp',
	rb: 'ruby',
	kt: 'kotlin',
	kts: 'kotlin',
	ex: 'elixir',
	exs: 'elixir',
	hs: 'haskell',
	jl: 'julia',
	sol: 'solidity',
	cr: 'crystal',
	ml: 'ocaml',
	mli: 'ocaml',
	clj: 'clojure',
	cljs: 'clojure',
	erl: 'erlang',
	gql: 'graphql',
	objc: 'objective-c',
	'obj-c': 'objective-c',
	'objc++': 'objective-cpp',
	tf: 'terraform',
	tfvars: 'terraform',
	gradle: 'groovy',
	make: 'makefile',
	mk: 'makefile',
	docker: 'dockerfile',
	wat: 'wasm',
	protobuf: 'proto',
	env: 'dotenv',
	conf: 'ini',
	patch: 'diff'
};

// Explicit precompiled grammar map lets Vite split each language into an on-demand
// chunk without pulling 722 unused grammars or the runtime Oniguruma parser into client JS.
const PRECOMPILED_LOADERS: Record<string, LangLoader> = {
	typescript: () => import('@shikijs/langs-precompiled/typescript'),
	tsx: () => import('@shikijs/langs-precompiled/tsx'),
	javascript: () => import('@shikijs/langs-precompiled/javascript'),
	jsx: () => import('@shikijs/langs-precompiled/jsx'),
	svelte: () => import('@shikijs/langs-precompiled/svelte'),
	html: () => import('@shikijs/langs-precompiled/html'),
	css: () => import('@shikijs/langs-precompiled/css'),
	scss: () => import('@shikijs/langs-precompiled/scss'),
	sass: () => import('@shikijs/langs-precompiled/sass'),
	less: () => import('@shikijs/langs-precompiled/less'),
	stylus: () => import('@shikijs/langs-precompiled/stylus'),
	json: () => import('@shikijs/langs-precompiled/json'),
	jsonc: () => import('@shikijs/langs-precompiled/jsonc'),
	yaml: () => import('@shikijs/langs-precompiled/yaml'),
	markdown: () => import('@shikijs/langs-precompiled/markdown'),
	mdx: () => import('@shikijs/langs-precompiled/mdx'),
	diff: () => import('@shikijs/langs-precompiled/diff'),
	toml: () => import('@shikijs/langs-precompiled/toml'),
	ini: () => import('@shikijs/langs-precompiled/ini'),
	dotenv: () => import('@shikijs/langs-precompiled/dotenv'),
	c: () => import('@shikijs/langs-precompiled/c'),
	cpp: () => import('@shikijs/langs-precompiled/cpp'),
	csharp: () => import('@shikijs/langs-precompiled/csharp'),
	fsharp: () => import('@shikijs/langs-precompiled/fsharp'),
	java: () => import('@shikijs/langs-precompiled/java'),
	groovy: () => import('@shikijs/langs-precompiled/groovy'),
	scala: () => import('@shikijs/langs-precompiled/scala'),
	perl: () => import('@shikijs/langs-precompiled/perl'),
	r: () => import('@shikijs/langs-precompiled/r'),
	powershell: () => import('@shikijs/langs-precompiled/powershell'),
	bat: () => import('@shikijs/langs-precompiled/bat'),
	bash: () => import('@shikijs/langs-precompiled/bash'),
	python: () => import('@shikijs/langs-precompiled/python'),
	rust: () => import('@shikijs/langs-precompiled/rust'),
	go: () => import('@shikijs/langs-precompiled/go'),
	sql: () => import('@shikijs/langs-precompiled/sql'),
	ruby: () => import('@shikijs/langs-precompiled/ruby'),
	php: () => import('@shikijs/langs-precompiled/php'),
	kotlin: () => import('@shikijs/langs-precompiled/kotlin'),
	swift: () => import('@shikijs/langs-precompiled/swift'),
	lua: () => import('@shikijs/langs-precompiled/lua'),
	dart: () => import('@shikijs/langs-precompiled/dart'),
	elixir: () => import('@shikijs/langs-precompiled/elixir'),
	haskell: () => import('@shikijs/langs-precompiled/haskell'),
	zig: () => import('@shikijs/langs-precompiled/zig'),
	nix: () => import('@shikijs/langs-precompiled/nix'),
	astro: () => import('@shikijs/langs-precompiled/astro'),
	vue: () => import('@shikijs/langs-precompiled/vue'),
	prisma: () => import('@shikijs/langs-precompiled/prisma'),
	graphql: () => import('@shikijs/langs-precompiled/graphql'),
	wasm: () => import('@shikijs/langs-precompiled/wasm'),
	proto: () => import('@shikijs/langs-precompiled/proto'),
	http: () => import('@shikijs/langs-precompiled/http'),
	xml: () => import('@shikijs/langs-precompiled/xml'),
	latex: () => import('@shikijs/langs-precompiled/latex'),
	clojure: () => import('@shikijs/langs-precompiled/clojure'),
	erlang: () => import('@shikijs/langs-precompiled/erlang'),
	julia: () => import('@shikijs/langs-precompiled/julia'),
	solidity: () => import('@shikijs/langs-precompiled/solidity'),
	nim: () => import('@shikijs/langs-precompiled/nim'),
	crystal: () => import('@shikijs/langs-precompiled/crystal'),
	ocaml: () => import('@shikijs/langs-precompiled/ocaml'),
	elm: () => import('@shikijs/langs-precompiled/elm'),
	hcl: () => import('@shikijs/langs-precompiled/hcl'),
	terraform: () => import('@shikijs/langs-precompiled/terraform'),
	cmake: () => import('@shikijs/langs-precompiled/cmake'),
	makefile: () => import('@shikijs/langs-precompiled/makefile'),
	dockerfile: () => import('@shikijs/langs-precompiled/dockerfile')
};

const MAX_CODE_CACHE = 256;
const codeCache = new Map<string, string>();
const pendingLangLoads = new Map<string, Promise<boolean>>();
const loadedLangSet = new Set<string>();
const warmedLangs = new Set<string>(['text', 'plaintext']);

let highlighter: HighlighterCore | null = null;
let highlighterInit: Promise<HighlighterCore> | null = null;

function escapeCodeHtml(raw: string): string {
	return raw
		.replace(/&/g, '&amp;')
		.replace(/</g, '&lt;')
		.replace(/>/g, '&gt;')
		.replace(/"/g, '&quot;')
		.replace(/'/g, '&#39;');
}

function renderPlainShikiPre(code: string): string {
	const lines = code.split('\n');
	const inner = lines
		.map((line) => `<span class="line"><span>${escapeCodeHtml(line)}</span></span>`)
		.join('\n');
	return `<pre class="shiki shiki-themes light-plus dark-plus" tabindex="0"><code>${inner}</code></pre>`;
}

async function getHighlighter(): Promise<HighlighterCore> {
	if (highlighter) return highlighter;
	if (!highlighterInit) {
		highlighterInit = (async () => {
			const [{ createHighlighterCore }, { createJavaScriptRawEngine }, lightPlusMod, darkPlusMod] =
				await Promise.all([
					import('shiki/core'),
					import('shiki/engine/javascript'),
					import('shiki/themes/light-plus.mjs'),
					import('shiki/themes/dark-plus.mjs')
				]);
			const instance = await createHighlighterCore({
				themes: [lightPlusMod.default, darkPlusMod.default],
				langs: [],
				engine: createJavaScriptRawEngine()
			});
			highlighter = instance;
			return instance;
		})().catch((err) => {
			highlighterInit = null;
			throw err;
		});
	}
	return highlighterInit;
}

/**
 * Work around @shikijs/vscode-textmate's cold-start bug where the very first
 * single-line comment (`//`, `#`, `--`) on a newly initialized grammar can
 * bleed into the next line until that end-of-line rule has compiled once.
 */
function ensureLangWarmed(instance: HighlighterCore, lang: string): void {
	if (warmedLangs.has(lang)) return;
	warmedLangs.add(lang);
	try {
		instance.codeToTokens('// # -- warmup\nx = 1', {
			lang,
			theme: 'light-plus'
		});
	} catch {
		// ignore warmup errors
	}
}

export function normalizeHighlightLang(raw?: string): string {
	const token = (raw ?? '').trim().toLowerCase().split(/\s+/)[0] ?? '';
	if (!token) return 'text';
	return LANG_ALIASES[token] ?? token;
}

export function getCodeLangLogoSvg(rawLang?: string): string {
	const normalized = normalizeHighlightLang(rawLang);
	return CODE_LANG_LOGOS[normalized] ?? FALLBACK_CODE_LOGO;
}

/**
 * Resolve a coding/config/markup language SVG icon from a filename or path,
 * returning null for unknown non-code files so callers can fall back to generic icons.
 */
export function getFileLogoSvg(filename: string): string | null {
	const base = (filename.split(/[\\/]/).pop() ?? '').trim().toLowerCase();
	if (!base) return null;
	if (base === 'dockerfile' || base.startsWith('dockerfile.')) return CODE_LANG_LOGOS.dockerfile;
	if (base === 'makefile' || base === 'gnumakefile') return CODE_LANG_LOGOS.makefile;
	if (base === '.env' || base.startsWith('.env.')) return CODE_LANG_LOGOS.dotenv;
	if (base.endsWith('.d.ts')) return CODE_LANG_LOGOS['typescript-def'];
	const dot = base.lastIndexOf('.');
	if (dot === -1 || dot === base.length - 1) return null;
	const ext = base.slice(dot + 1);
	const normalized = normalizeHighlightLang(ext);
	if (normalized === 'text') return null;
	return CODE_LANG_LOGOS[normalized] ?? null;
}

export function isHighlightLangLoaded(rawLang?: string): boolean {
	const lang = normalizeHighlightLang(rawLang);
	return lang === 'text' || lang === 'plaintext' || loadedLangSet.has(lang);
}

/**
 * Lazy-load a precompiled VS Code TextMate grammar on demand (plus Shiki core on
 * first code block) and clear the highlighted-block cache so next render upgrades.
 */
export async function ensureHighlightLang(rawLang?: string): Promise<boolean> {
	const lang = normalizeHighlightLang(rawLang);
	if (lang === 'text' || lang === 'plaintext' || loadedLangSet.has(lang)) return false;

	const loader = PRECOMPILED_LOADERS[lang];
	if (!loader) return false;

	const existing = pendingLangLoads.get(lang);
	if (existing) return existing;

	const job = (async () => {
		try {
			const [instance, grammarMod] = await Promise.all([getHighlighter(), loader()]);
			await instance.loadLanguage(grammarMod.default);
			for (const id of instance.getLoadedLanguages()) {
				loadedLangSet.add(id);
			}
			// Guard against alias names that don't expose their exact loader key.
			loadedLangSet.add(lang);
			codeCache.clear();
			return true;
		} catch {
			return false;
		} finally {
			pendingLangLoads.delete(lang);
		}
	})();

	pendingLangLoads.set(lang, job);
	return job;
}

/**
 * Highlight code synchronously when its Shiki grammar is already loaded,
 * or emit a lightweight structure-identical `<pre class="shiki">` placeholder in < 0.05ms.
 */
export function highlightCodeVsCode(
	code: string,
	rawLang?: string
): { html: string; lang: string } {
	const normalized = normalizeHighlightLang(rawLang);
	if (!highlighter || !loadedLangSet.has(normalized)) {
		return { html: renderPlainShikiPre(code), lang: 'text' };
	}

	const key = `${normalized}\0${code}`;
	const cached = codeCache.get(key);
	if (cached !== undefined) {
		return { html: cached, lang: normalized };
	}

	ensureLangWarmed(highlighter, normalized);

	const html = highlighter.codeToHtml(code, {
		lang: normalized,
		themes: {
			light: 'light-plus',
			dark: 'dark-plus'
		},
		defaultColor: 'light'
	});

	if (codeCache.has(key)) codeCache.delete(key);
	codeCache.set(key, html);
	if (codeCache.size > MAX_CODE_CACHE) {
		const oldest = codeCache.keys().next().value;
		if (oldest !== undefined) codeCache.delete(oldest);
	}

	return { html, lang: normalized };
}
