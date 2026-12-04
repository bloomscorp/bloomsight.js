import {retrieveFromLocalStore, storeInLocalStore} from "../utils/local-storage";

const EVENT_LIST_KEY: string = 'bs-event-list';

export function storeEventList(eventList: string[]): void {
	storeInLocalStore(EVENT_LIST_KEY, JSON.stringify(eventList));
}

/**
 * The tokens already fired in this session. Anything unreadable — a value
 * another script overwrote, a truncated write — counts as "none yet" instead of
 * throwing a `SyntaxError` out of every event call, which is what an unguarded
 * `JSON.parse` did before 0.12.0.
 */
export function retrieveEventList(): string[] {
	const raw: string = retrieveFromLocalStore(EVENT_LIST_KEY);
	if (raw === '') return [];
	try {
		const parsed: unknown = JSON.parse(raw);
		return Array.isArray(parsed)
			? parsed.filter((item: unknown): item is string => typeof item === 'string')
			: [];
	} catch {
		return [];
	}
}
