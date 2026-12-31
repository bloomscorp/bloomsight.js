/**
 * B2 delivery queue — events and page views to blooms.ai.
 *
 * Before 0.12.0 every B2 event was one `fetch`, sent once: a dropped
 * connection, a deploy's 502 or a flaky mobile network lost it for good. Now:
 *
 *   • **Batched.** Calls made close together (same tick, or within
 *     `FLUSH_DELAY_MS`) go as one request — `{property, events: [...]}` or
 *     `{property, pageViews: [...]}`, at most 100 events / 50 page views and
 *     `MAX_BODY_BYTES` per request. A lone item is sent in the single form.
 *   • **Retried.** A network failure, a 408/429/5xx, or a non-JSON answer is
 *     tried again with exponential backoff, at most `MAX_TRIES` times in all.
 *     A 4xx the server meant (ORIGIN_REJECTED, UNKNOWN_PROPERTY, …) is not —
 *     resending it cannot succeed.
 *   • **Bounded.** At most `MAX_QUEUED` items wait; past that the oldest is
 *     dropped (and reported), so an offline visitor cannot grow memory forever.
 *   • **Flushed on exit.** On `pagehide`, or the page going hidden, whatever is
 *     waiting is handed to `navigator.sendBeacon` as a text/plain JSON body,
 *     which the browser delivers after the page is gone.
 *
 * Failures reach `onError` once per item when the queue gives up — not on
 * every attempt — with the server's code, as before.
 */
import {isBrowser} from '../utils/browser-api';
import {isTrackingEnabled} from '../configuration/tracking';
import {ingestEventApi, ingestJourneyApi, ingestPageViewApi, jsonHeaders} from './request-mapper';
import {IB2Result, postJsonText, sendBeaconText} from './transmission';
import {debugLog, IBloomsightError, reportError} from './error';

export type B2Kind = 'event' | 'pageview' | 'journey';

export interface IB2QueuedPayload {
	property: string;
	eventToken?: string;
	[key: string]: unknown;
}

interface IQueued {
	kind: B2Kind;
	payload: IB2QueuedPayload;
	/** Attempts made so far. */
	tries: number;
	/** Not sent before this time (backoff). */
	dueAt: number;
}

interface IKindSpec {
	api: () => string;
	batchKey: 'events' | 'pageViews' | 'items';
	maxBatch: number;
	label: string;
}

const SPECS: Record<B2Kind, IKindSpec> = {
	event: {api: ingestEventApi, batchKey: 'events', maxBatch: 100, label: 'event'},
	pageview: {api: ingestPageViewApi, batchKey: 'pageViews', maxBatch: 50, label: 'page view'},
	journey: {api: ingestJourneyApi, batchKey: 'items', maxBatch: 100, label: 'journey item'},
};

export const MAX_QUEUED: number = 50;
export const MAX_TRIES: number = 3;
export const BASE_BACKOFF_MS: number = 1000;
export const FLUSH_DELAY_MS: number = 20;
/** Under the 64 KB browsers allow a keepalive request or a beacon, with room for headers. */
export const MAX_BODY_BYTES: number = 60000;

interface IIngestData {
	accepted?: number;
	rejected?: Array<{index?: number; code?: string; message?: string; statusCode?: number}>;
	warnings?: unknown[];
	overQuota?: boolean;
	dropped?: {bot?: number};
}

let queue: IQueued[] = [];
let timer: ReturnType<typeof setTimeout> | null = null;
let timerAt: number = 0;
let flushing: boolean = false;
let exitListenersBound: boolean = false;

// ── sizing ────────────────────────────────────────────────────────────────────

function byteLength(text: string): number {
	try {
		return new TextEncoder().encode(text).length;
	} catch {
		return text.length * 3;
	}
}

function bodyFor(kind: B2Kind, items: IQueued[]): unknown {
	// Always a batch for journeys: a lone `clicks` item has an `items` list of its own.
	if (items.length === 1 && kind !== 'journey') return items[0]!.payload;
	return {property: items[0]!.payload.property, [SPECS[kind].batchKey]: items.map((i: IQueued) => i.payload)};
}

/**
 * Splits `items` (one kind, oldest first) into request-sized chunks. An item
 * that alone exceeds the byte budget still goes, by itself.
 */
function chunk(kind: B2Kind, items: IQueued[]): IQueued[][] {
	const spec: IKindSpec = SPECS[kind];
	const chunks: IQueued[][] = [];
	let current: IQueued[] = [];
	let bytes: number = 0;
	const overhead: number = 64;

	for (const item of items) {
		const size: number = byteLength(JSON.stringify(item.payload)) + 1;
		if (current.length && (current.length >= spec.maxBatch || bytes + size + overhead > MAX_BODY_BYTES)) {
			chunks.push(current);
			current = [];
			bytes = 0;
		}
		current.push(item);
		bytes += size;
	}
	if (current.length) chunks.push(current);
	return chunks;
}

// ── scheduling ────────────────────────────────────────────────────────────────

function schedule(delay: number): void {
	if (!isBrowser()) return;
	const at: number = Date.now() + Math.max(0, delay);
	if (timer !== null && timerAt <= at) return;
	if (timer !== null) clearTimeout(timer);
	timerAt = at;
	timer = setTimeout((): void => {
		timer = null;
		void flushQueue();
	}, Math.max(0, delay));
}

function scheduleNext(): void {
	if (!queue.length) return;
	const next: number = Math.min(...queue.map((i: IQueued) => i.dueAt));
	schedule(next - Date.now());
}

function trim(): void {
	while (queue.length > MAX_QUEUED) {
		const dropped: IQueued | undefined = queue.shift();
		if (!dropped) break;
		reportError({
			code: 'QUEUE_FULL',
			message: `more than ${MAX_QUEUED} items were waiting to be sent, so the oldest ${SPECS[dropped.kind].label} was dropped`,
			eventToken: dropped.payload.eventToken,
		});
	}
}

// ── outcomes ──────────────────────────────────────────────────────────────────

/** Worth sending again: the request never got a real answer from the API. */
function isRetryable(result: IB2Result): boolean {
	if (result.status === 0) return true;                       // network failure
	if (result.status === 408 || result.status === 429) return true;
	if (result.status >= 500) return true;
	if (result.body?.code === 'RATE_LIMITED') return true;
	// blooms.ai's ingest rate limiter answers 200 `{success:false}` with no
	// code (so the old SDK stays quiet). Every other ingest failure has a code.
	return result.status === 200 && result.body !== null && result.body.success === false && !result.body.code;
}

function failItems(items: IQueued[], error: IBloomsightError | undefined, triesMade: number): void {
	const base: IBloomsightError = error ?? {code: 'SEND_FAILED', message: 'the request failed'};
	const kind: B2Kind = items[0]!.kind;
	const suffix: string = triesMade > 1 ? ` (gave up after ${triesMade} tries)` : '';

	if (kind === 'event') {
		for (const item of items) {
			reportError({...base, message: `${base.message}${suffix}`, eventToken: item.payload.eventToken});
		}
	} else {
		reportError({...base, message: `${base.message}${suffix} — ${items.length} ${SPECS[kind].label}(s) not recorded`});
	}
}

function settleAccepted(kind: B2Kind, items: IQueued[], data: IIngestData | undefined): void {
	for (const rejected of data?.rejected ?? []) {
		const item: IQueued | undefined = typeof rejected.index === 'number' ? items[rejected.index] : undefined;
		reportError({
			code: rejected.code || 'REJECTED',
			message: rejected.message || `the ${SPECS[kind].label} was rejected`,
			status: rejected.statusCode,
			eventToken: item?.payload.eventToken,
		});
	}

	// The server accepts a payload whose metadata contains keys the event never
	// declared, and tells us about them rather than failing. Worth surfacing: it
	// almost always means a typo in a key name.
	if (data?.warnings?.length) debugLog('ingest warnings', data.warnings);
	if (data?.overQuota) debugLog('this project is over its monthly event allowance; events are still being collected');
	if (data?.dropped?.bot) debugLog(`blooms.ai dropped ${data.dropped.bot} ${SPECS[kind].label}(s) as bot traffic`);

	if (kind === 'event') {
		for (const item of items) debugLog(`event ${item.payload.eventToken} accepted`);
	} else {
		debugLog(`${items.length} ${SPECS[kind].label}(s) accepted`);
	}
}

async function sendChunk(kind: B2Kind, items: IQueued[]): Promise<void> {
	const text: string = JSON.stringify(bodyFor(kind, items));
	const keepalive: boolean = byteLength(text) <= MAX_BODY_BYTES;
	const first: IQueued = items[0]!;

	debugLog(`sending ${items.length} ${SPECS[kind].label}(s)`, items.length === 1 ? first.payload : items.map((i: IQueued) => i.payload));

	const result: IB2Result<IIngestData> = await postJsonText<IIngestData>(
		SPECS[kind].api(), text, jsonHeaders(),
		{report: false, eventToken: items.length === 1 ? first.payload.eventToken : undefined},
		keepalive
	);

	if (result.ok) {
		settleAccepted(kind, items, result.body?.data);
		return;
	}

	// Items in one chunk always share a try count: they were sent together.
	const triesMade: number = first.tries + 1;

	if (isRetryable(result) && triesMade < MAX_TRIES && isTrackingEnabled()) {
		const dueAt: number = Date.now() + BASE_BACKOFF_MS * Math.pow(2, triesMade - 1);
		debugLog(`${SPECS[kind].label} delivery failed (${result.error?.code || result.status}); retrying in ${dueAt - Date.now()} ms`);
		queue.unshift(...items.map((i: IQueued): IQueued => ({...i, tries: triesMade, dueAt})));
		trim();
		return;
	}

	failItems(items, result.error, triesMade);
}

/** Sends everything that is due. One flush at a time; chunks go one after another. */
export async function flushQueue(): Promise<void> {
	if (flushing) return;
	flushing = true;
	try {
		while (isTrackingEnabled()) {
			const now: number = Date.now();
			const due: IQueued[] = queue.filter((i: IQueued) => i.dueAt <= now);
			if (!due.length) break;

			const kind: B2Kind = due[0]!.kind;
			const ofKind: IQueued[] = due.filter((i: IQueued) => i.kind === kind);
			const [next] = chunk(kind, ofKind);
			if (!next || !next.length) break;

			queue = queue.filter((i: IQueued) => !next.includes(i));
			await sendChunk(kind, next);
		}
		if (!isTrackingEnabled()) queue = [];
	} finally {
		flushing = false;
		scheduleNext();
	}
}

// ── page exit ─────────────────────────────────────────────────────────────────

/**
 * Last chance before the page goes: everything still waiting, retries
 * included, goes by `sendBeacon`. Whatever the browser refuses goes by
 * keepalive `fetch` instead.
 */
export function flushWithBeacon(): void {
	if (!isBrowser() || !queue.length) return;
	if (!isTrackingEnabled()) {
		queue = [];
		return;
	}

	const waiting: IQueued[] = queue;
	queue = [];
	const refused: IQueued[] = [];

	for (const kind of ['event', 'pageview', 'journey'] as B2Kind[]) {
		const ofKind: IQueued[] = waiting.filter((i: IQueued) => i.kind === kind);
		for (const items of chunk(kind, ofKind)) {
			const text: string = JSON.stringify(bodyFor(kind, items));
			if (sendBeaconText(SPECS[kind].api(), text)) {
				debugLog(`handed ${items.length} ${SPECS[kind].label}(s) to sendBeacon`);
			} else {
				refused.push(...items);
			}
		}
	}

	if (refused.length) {
		queue = refused.map((i: IQueued): IQueued => ({...i, dueAt: 0}));
		void flushQueue();
	}
}

function bindExitListeners(): void {
	if (exitListenersBound || !isBrowser()) return;
	exitListenersBound = true;
	try {
		window.addEventListener('pagehide', (): void => flushWithBeacon());
		document.addEventListener('visibilitychange', (): void => {
			if (document.visibilityState === 'hidden') flushWithBeacon();
		});
	} catch {
		/* no exit flush; the normal timer still runs */
	}
}

// ── public to the B2 modules ──────────────────────────────────────────────────

export function enqueue(kind: B2Kind, payload: IB2QueuedPayload): void {
	if (!isBrowser() || !isTrackingEnabled()) return;
	bindExitListeners();
	queue.push({kind, payload, tries: 0, dueAt: 0});
	trim();
	schedule(FLUSH_DELAY_MS);
}

/** `setTrackingEnabled(false)`: nothing waiting may still go out. */
export function clearQueue(): void {
	queue = [];
	if (timer !== null) clearTimeout(timer);
	timer = null;
}

/** Test seam. */
export function queuedCount(): number {
	return queue.length;
}

/** Test seam. */
export function resetQueueForTests(): void {
	clearQueue();
	flushing = false;
}
