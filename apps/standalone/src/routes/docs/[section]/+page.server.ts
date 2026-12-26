import { error } from '@sveltejs/kit';
import { DOC_SECTIONS } from '$lib/docs-content';
import type { PageServerLoad } from './$types';

export const load: PageServerLoad = ({ params }) => {
	const sec = DOC_SECTIONS.find((s) => s.id === params.section);
	if (!sec) {
		error(404, `Docs section "${params.section}" not found`);
	}
	return {
		section: sec.id,
		sub: sec.subsections[0].id,
		title: sec.subsections[0].title,
		sectionLabel: sec.label
	};
};
