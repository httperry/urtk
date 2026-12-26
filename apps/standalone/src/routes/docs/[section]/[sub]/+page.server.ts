import { error } from '@sveltejs/kit';
import { DOC_SECTIONS } from '$lib/docs-content';
import type { PageServerLoad } from './$types';

export const load: PageServerLoad = ({ params }) => {
	const sec = DOC_SECTIONS.find((s) => s.id === params.section);
	if (!sec) {
		error(404, `Docs section "${params.section}" not found`);
	}
	const sub = sec.subsections.find((s) => s.id === params.sub);
	if (!sub) {
		error(404, `Docs subsection "${params.sub}" not found in "${params.section}"`);
	}
	return {
		section: sec.id,
		sub: sub.id,
		title: sub.title,
		sectionLabel: sec.label
	};
};
