import { subscribeLiveEvents, type LiveEventPayload } from '$lib/server/live-events';
import type { RequestHandler } from './$types';

const HEARTBEAT_MS = 25_000;

export const GET: RequestHandler = async ({ request }) => {
	const encoder = new TextEncoder();
	let cleanup: (() => void) | null = null;

	const stream = new ReadableStream<Uint8Array>({
		start(controller) {
			let closed = false;
			const safeSend = (chunk: string) => {
				if (closed) return;
				try {
					controller.enqueue(encoder.encode(chunk));
				} catch {
					close();
				}
			};

			const onEvent = (evt: LiveEventPayload) => {
				safeSend(`event: change\ndata: ${JSON.stringify(evt)}\n\n`);
			};

			const unsubscribe = subscribeLiveEvents(onEvent);
			const heartbeat = setInterval(() => {
				safeSend(': ping\n\n');
			}, HEARTBEAT_MS);

			const close = () => {
				if (closed) return;
				closed = true;
				clearInterval(heartbeat);
				unsubscribe();
				try {
					controller.close();
				} catch {
					// already closed
				}
			};

			cleanup = close;
			request.signal.addEventListener('abort', close, { once: true });

			// Flush initial comment immediately so browser marks stream open.
			safeSend('retry: 3000\n: connected\n\n');
		},
		cancel() {
			cleanup?.();
		}
	});

	return new Response(stream, {
		headers: {
			'Content-Type': 'text/event-stream; charset=utf-8',
			'Cache-Control': 'no-cache, no-transform',
			Connection: 'keep-alive',
			'X-Accel-Buffering': 'no'
		}
	});
};
