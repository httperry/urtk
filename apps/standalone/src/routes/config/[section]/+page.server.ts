import { error, redirect } from '@sveltejs/kit';
import type { PageServerLoad } from './$types';

const VALID_CONFIG_SECTIONS: Record<string, string> = {
	general: 'General',
	modules: 'Modules',
	environment: 'Environment',
	'review-tabs': 'Review tabs',
	'overview-queue': 'Overview & queue',
	trackers: 'Time trackers',
	bulletin: 'Bulletin',
	search: 'Search & pages',
	checklist: "Reviewer's checklist",
	json: 'JSON & reset'
};

export const load: PageServerLoad = ({ params }) => {
	const section = params.section;
	if (section === 'rubric') {
		redirect(307, '/config/checklist');
	}
	if (!Object.prototype.hasOwnProperty.call(VALID_CONFIG_SECTIONS, section)) {
		error(404, `Config section "${section}" not found`);
	}
	return {
		section,
		sectionLabel: VALID_CONFIG_SECTIONS[section]
	};
};
