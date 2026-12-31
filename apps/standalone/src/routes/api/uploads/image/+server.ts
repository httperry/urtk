import { json } from '@sveltejs/kit';
import {
	MAX_IMAGE_UPLOAD_BYTES,
	R2NotConfiguredError,
	R2UpstreamError,
	R2ValidationError,
	uploadImageToR2
} from '$lib/server/r2-upload';
import { canManageProgramConfig } from '$lib/server/ysws-config-store';
import type { RequestHandler } from './$types';

export const POST: RequestHandler = async ({ request, locals }) => {
	const reviewer = locals.reviewer;
	if (!reviewer && !locals.isMockDev) {
		return json({ error: 'Authentication required' }, { status: 401 });
	}
	const isElevated = locals.isMockDev || canManageProgramConfig(reviewer?.roles ?? []);

	const contentLength = Number(request.headers.get('content-length') || 0);
	if (Number.isFinite(contentLength) && contentLength > MAX_IMAGE_UPLOAD_BYTES + 256 * 1024) {
		return json({ error: 'Image exceeds the 5 MB upload limit.' }, { status: 413 });
	}

	let formData: FormData;
	try {
		formData = await request.formData();
	} catch {
		return json({ error: 'Expected multipart/form-data containing an image file.' }, { status: 400 });
	}

	const prefixRaw = formData.get('prefix');
	const prefix =
		typeof prefixRaw === 'string' && prefixRaw.trim()
			? prefixRaw.trim().toLowerCase().slice(0, 32)
			: 'bulletin';

	// Bulletin uploads remain elevated-only; review evidence uploads are open to signed-in reviewers.
	if (prefix !== 'reviews' && !isElevated) {
		return json(
			{ error: 'Only 2nd-pass reviewers, POCs, and organizers can upload bulletin images.' },
			{ status: 403 }
		);
	}

	const rawFile = formData.get('file') ?? formData.get('image');
	if (!(rawFile instanceof File)) {
		return json({ error: 'Missing image file field ("file").' }, { status: 400 });
	}
	if (rawFile.size <= 0) {
		return json({ error: 'Image file is empty.' }, { status: 400 });
	}
	if (rawFile.size > MAX_IMAGE_UPLOAD_BYTES) {
		return json({ error: 'Image exceeds the 5 MB upload limit.' }, { status: 413 });
	}

	try {
		const bytes = new Uint8Array(await rawFile.arrayBuffer());
		const uploaded = await uploadImageToR2(bytes, {
			prefix,
			declaredMime: rawFile.type
		});
		return json(uploaded, { status: 201 });
	} catch (err) {
		if (err instanceof R2NotConfiguredError) {
			return json({ error: err.message }, { status: 503 });
		}
		if (err instanceof R2ValidationError) {
			return json({ error: err.message }, { status: 400 });
		}
		if (err instanceof R2UpstreamError) {
			return json({ error: err.message }, { status: 502 });
		}
		console.error('[api/uploads/image] unexpected error:', err);
		return json({ error: 'Failed to upload image.' }, { status: 500 });
	}
};
