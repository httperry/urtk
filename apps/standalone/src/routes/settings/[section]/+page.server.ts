import { error } from '@sveltejs/kit';
import type { PageServerLoad } from './$types';

const VALID_SETTINGS_SECTIONS: Record<string, string> = {
	account: 'Account',
	appearance: 'Appearance',
	workspace: 'Review workspace',
	queue: 'Queue & overview',
	shortcuts: 'Keyboard shortcuts',
	data: 'Data & help'
};

export const load: PageServerLoad = ({ params }) => {
	const section = params.section;
	if (!Object.prototype.hasOwnProperty.call(VALID_SETTINGS_SECTIONS, section)) {
		error(404, `Settings section "${section}" not found`);
	}
	return {
		section,
		sectionLabel: VALID_SETTINGS_SECTIONS[section]
	};
};
