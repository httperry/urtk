import { redirect } from '@sveltejs/kit';
import { DOC_SECTIONS } from '$lib/docs-content';
import type { PageServerLoad } from './$types';

export const load: PageServerLoad = ({ url }) => {
	const legacySection = url.searchParams.get('section');
	const legacySub = url.searchParams.get('sub');
	if (legacySection) {
		const sec = DOC_SECTIONS.find((s) => s.id === legacySection);
		if (sec) {
			if (legacySub && sec.subsections.some((sub) => sub.id === legacySub)) {
				redirect(307, `/docs/${sec.id}/${legacySub}`);
			}
			redirect(307, `/docs/${sec.id}`);
		}
	}
	redirect(307, `/docs/${DOC_SECTIONS[0].id}`);
};
