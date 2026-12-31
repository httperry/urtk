import { getEmojiCatalog, getMockEmojiGlyphSvg } from '$lib/server/emojis';
import { jsonWithEtag } from '$lib/server/http-cache';
import type { RequestHandler } from './$types';

export const GET: RequestHandler = async ({ request, url }) => {
	const glyphName = url.searchParams.get('glyph');
	if (glyphName) {
		const svg = getMockEmojiGlyphSvg(glyphName);
		if (!svg) return new Response('Not Found', { status: 404 });
		return new Response(svg, {
			headers: {
				'Content-Type': 'image/svg+xml; charset=utf-8',
				'Cache-Control': 'public, max-age=86400',
				'X-Content-Type-Options': 'nosniff'
			}
		});
	}

	const namesParam = url.searchParams.get('names');
	const qParam = url.searchParams.get('q');
	const limitRaw = Number(url.searchParams.get('limit'));
	const limit =
		Number.isFinite(limitRaw) && limitRaw > 0 ? Math.min(50, Math.floor(limitRaw)) : 24;

	const names = namesParam
		? namesParam
				.split(',')
				.map((s) => s.trim())
				.filter(Boolean)
				.slice(0, 100)
		: undefined;

	const catalog = await getEmojiCatalog({
		names,
		query: qParam !== null ? qParam : undefined,
		limit
	});

	let cacheControl = 'private, no-cache';
	if (catalog.enabled) {
		if (catalog.ready === false) cacheControl = 'no-store';
		else if (qParam !== null) cacheControl = 'private, max-age=120';
		else if (names) cacheControl = 'private, max-age=300, stale-while-revalidate=600';
		else cacheControl = 'private, max-age=60';
	}

	return jsonWithEtag(request, catalog, { cacheControl });
};
