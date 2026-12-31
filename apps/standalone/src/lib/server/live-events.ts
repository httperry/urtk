export type LiveEventTopic = 'queue' | 'completed' | 'ship' | 'config' | 'checklist' | 'priority' | 'bulletin';

export interface LiveEventPayload {
	topic: LiveEventTopic;
	shipId?: string;
	at: number;
}

type Listener = (event: LiveEventPayload) => void;

const listeners = new Set<Listener>();

export function subscribeLiveEvents(listener: Listener): () => void {
	listeners.add(listener);
	return () => {
		listeners.delete(listener);
	};
}

export function emitLiveEvent(topic: LiveEventTopic, shipId?: string): void {
	if (listeners.size === 0) return;
	const payload: LiveEventPayload = { topic, ...(shipId ? { shipId } : {}), at: Date.now() };
	for (const listener of listeners) {
		try {
			listener(payload);
		} catch {
			listeners.delete(listener);
		}
	}
}
