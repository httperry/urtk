import { store } from '$lib/server/store';
import type { PageServerLoad } from './$types';

export const load: PageServerLoad = async () => {
	const items = await store.listQueue('second_pass');
	return { items };
};
