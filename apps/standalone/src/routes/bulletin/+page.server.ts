import { getBulletinReviewerActor, listBulletinPosts } from '$lib/server/bulletin-store';
import { getEmojiCatalog, isCustomEmojisEnabled } from '$lib/server/emojis';
import { isImageUploadConfigured } from '$lib/server/image-upload';
import { canManageProgramConfig, getResolvedYswsConfig, getYswsConfigOverrideForSsr } from '$lib/server/ysws-config-store';
import { isHostConnectorConfigured } from '$lib/server/connector';
import { DEFAULT_YSWS_CONFIG } from '$lib/ysws-config';
import type { PageServerLoad } from './$types';

export const load: PageServerLoad = async ({ locals }) => {
	const reviewer = locals.reviewer;
	const dbConfigured = isHostConnectorConfigured();
	const usingMock = !dbConfigured && process.env.URTK_USE_MOCK === '1';
	const isElevated = locals.isMockDev || canManageProgramConfig(reviewer?.roles ?? []);
	const actor = getBulletinReviewerActor(reviewer, locals.isMockDev);

	const { posts, unreadCount } = listBulletinPosts({
		reviewerKey: actor?.key ?? null,
		isElevated
	});

	const emojisEnabled = isCustomEmojisEnabled();
	const initialEmojis = emojisEnabled ? (await getEmojiCatalog()).emojis : {};
	const bulletinConfig = getResolvedYswsConfig().bulletin ?? DEFAULT_YSWS_CONFIG.bulletin!;

	return {
		posts,
		unreadCount,
		isElevated,
		uploadsConfigured: await isImageUploadConfigured(),
		emojisEnabled,
		customEmojis: initialEmojis,
		bulletinConfig,
		reviewerName: reviewer?.name ?? (locals.isMockDev ? 'You' : undefined),
		reviewerAvatarUrl: reviewer?.avatarUrl,
		yswsConfig: getYswsConfigOverrideForSsr(),
		usingMock,
		databaseConfigured: dbConfigured
	};
};
