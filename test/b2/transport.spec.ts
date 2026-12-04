import {afterEach, beforeAll, beforeEach, describe, expect, test, vi} from 'vitest';
import {
	allItems, B2_EVENT, B2_PAGEVIEW, defaultAnswer, EVENT_TOKEN, ICall, installNetwork, itemsOf, net, posts, resetSdk,
	settleIo, TOKEN, useFakeTime
} from '../support/harness';
import * as sdk from '../../src/index';
import {MAX_BODY_BYTES, MAX_QUEUED, queuedCount} from '../../src/b2/queue';

/**
 * B2 delivery (0.12.0): batching, bounded retry, a bounded queue, and the
 * sendBeacon flush on page exit. Before, each event was one `fetch`, tried
 * once, and lost on any failure.
 */

let errors: any[] = [];

beforeAll((): void => installNetwork());

beforeEach((): void => {
	resetSdk();
	errors = [];
	useFakeTime();
	vi.spyOn(console, 'warn').mockImplementation((): void => {});
});

afterEach((): void => {
	vi.useRealTimers();
	vi.restoreAllMocks();
	Object.defineProperty(document, 'visibilityState', {value: 'visible', configurable: true});
});

const advance = (ms: number): Promise<void> => vi.advanceTimersByTimeAsync(ms) as unknown as Promise<void>;
const b2 = async (): Promise<void> => {
	sdk.init({
		propertyToken: TOKEN, isDevelopmentMode: false, target: 'blooms-ai',
		onError: (e: any) => errors.push(e),
	} as any);
	await advance(10);
	net.calls = [];
};
const eventPosts = (): ICall[] => posts(B2_EVENT);
const tokens = (): string[] => allItems(B2_EVENT, 'events').map(e => e.eventToken);
const failFirst = (n: number, answer: ReturnType<NonNullable<typeof net.responder>>): void => {
	let left: number = n;
	net.responder = (call: ICall) => (call.method === 'POST' && left-- > 0 ? answer : defaultAnswer(call));
};

describe('batching', (): void => {

	test('events fired together go as one request, in order', async (): Promise<void> => {
		await b2();
		sdk.resolveSimpleEvent('e1');
		sdk.resolveDataEvent('e2', {plan: 'pro'});
		sdk.resolveSimpleEvent('e3');
		await advance(50);

		expect(eventPosts()).toHaveLength(1);
		const [request] = eventPosts();
		expect(request!.body.property).toBe(TOKEN);
		expect(request!.body.events.map((e: any) => e.eventToken)).toEqual(['e1', 'e2', 'e3']);
		expect(request!.body.events[1].data).toEqual({plan: 'pro'});
		expect(request!.keepalive).toBe(true);
	});

	test('a lone event is sent in the single form, as before', async (): Promise<void> => {
		await b2();
		sdk.resolveSimpleEvent(EVENT_TOKEN);
		await advance(50);
		expect(eventPosts()[0]!.body.eventToken).toBe(EVENT_TOKEN);
		expect(eventPosts()[0]!.body.events).toBeUndefined();
	});

	test('events and page views go to their own endpoints', async (): Promise<void> => {
		await b2();
		sdk.resolveSimpleEvent('e1');
		sdk.pageView();
		sdk.resolveSimpleEvent('e2');
		await advance(50);
		await settleIo();   // two requests, one after the other
		expect(tokens()).toEqual(['e1', 'e2']);
		expect(allItems(B2_PAGEVIEW, 'pageViews')).toHaveLength(1);
	});

	test('a request never exceeds the keepalive budget; an oversized item goes alone, without keepalive', async (): Promise<void> => {
		await b2();
		const blob: string = 'x'.repeat(25000);
		sdk.resolveDataEvent('big1', {blob});
		sdk.resolveDataEvent('big2', {blob});
		sdk.resolveDataEvent('big3', {blob});
		sdk.resolveDataEvent('huge', {blob: 'y'.repeat(MAX_BODY_BYTES + 5000)});
		await advance(50);
		await settleIo();

		expect(tokens()).toEqual(['big1', 'big2', 'big3', 'huge']);
		for (const call of eventPosts()) {
			const size: number = new TextEncoder().encode(String(call.raw)).length;
			const isHuge: boolean = itemsOf(call, 'events').some(e => e.eventToken === 'huge');
			if (isHuge) {
				expect(itemsOf(call, 'events')).toHaveLength(1);
				expect(call.keepalive).toBe(false);
			} else {
				expect(size).toBeLessThanOrEqual(MAX_BODY_BYTES);
				expect(call.keepalive).toBe(true);
			}
		}
		expect(eventPosts().length).toBeGreaterThanOrEqual(3);
	});
});

describe('retry', (): void => {

	test('a 503 is retried with backoff, and the event is delivered', async (): Promise<void> => {
		await b2();
		failFirst(2, {status: 503, body: {success: false, code: 'UNAVAILABLE', message: 'down'}});
		sdk.resolveSimpleEvent(EVENT_TOKEN);
		await advance(50);
		expect(eventPosts()).toHaveLength(1);
		await advance(900);
		expect(eventPosts()).toHaveLength(1);       // backoff: not yet
		await advance(200);
		expect(eventPosts()).toHaveLength(2);       // ~1 s
		await advance(2100);
		expect(eventPosts()).toHaveLength(3);       // ~2 s more
		expect(tokens()).toEqual([EVENT_TOKEN, EVENT_TOKEN, EVENT_TOKEN]);
		expect(errors).toEqual([]);
	});

	test('a network failure is retried', async (): Promise<void> => {
		await b2();
		failFirst(1, 'network-error');
		sdk.resolveSimpleEvent(EVENT_TOKEN);
		await advance(1200);
		expect(eventPosts()).toHaveLength(2);
		expect(errors).toEqual([]);
	});

	test("blooms.ai's rate limiter (200, success:false, no code) is retried", async (): Promise<void> => {
		await b2();
		failFirst(1, {status: 200, body: {success: false, message: 'Event ingest rate limit reached, please slow down.', actionCode: 0}});
		sdk.resolveSimpleEvent(EVENT_TOKEN);
		await advance(1200);
		expect(eventPosts()).toHaveLength(2);
		expect(errors).toEqual([]);
	});

	test('gives up after 3 tries in all, and reports each event once', async (): Promise<void> => {
		await b2();
		net.responder = (call: ICall) => call.method === 'POST'
			? {status: 502, body: {success: false, code: 'BAD_GATEWAY', message: 'upstream down'}}
			: defaultAnswer(call);
		sdk.resolveSimpleEvent('e1');
		sdk.resolveSimpleEvent('e2');
		await advance(10000);

		expect(eventPosts()).toHaveLength(3);
		expect(errors.map(e => [e.code, e.eventToken])).toEqual([['BAD_GATEWAY', 'e1'], ['BAD_GATEWAY', 'e2']]);
		expect(errors[0].message).toMatch(/3 tries/);
		expect(queuedCount()).toBe(0);
	});

	test('a rejection the server meant (403) is not retried', async (): Promise<void> => {
		await b2();
		net.responder = (call: ICall) => call.method === 'POST'
			? {status: 403, body: {success: false, code: 'ORIGIN_REJECTED', message: "Origin 'x.test' is not allowed"}}
			: defaultAnswer(call);
		sdk.resolveSimpleEvent(EVENT_TOKEN);
		await advance(10000);
		expect(eventPosts()).toHaveLength(1);
		expect(errors).toHaveLength(1);
		expect(errors[0]).toMatchObject({code: 'ORIGIN_REJECTED', status: 403, eventToken: EVENT_TOKEN});
	});

	test('one bad event in a batch is reported with its own token; the rest are kept', async (): Promise<void> => {
		await b2();
		net.responder = (call: ICall) => call.method === 'POST'
			? {status: 202, body: {success: true, data: {accepted: 2, rejected: [{index: 1, code: 'EVENT_ARCHIVED', message: 'archived', statusCode: 410}]}}}
			: defaultAnswer(call);
		sdk.resolveSimpleEvent('ok1');
		sdk.resolveSimpleEvent('archived');
		sdk.resolveSimpleEvent('ok2');
		await advance(5000);
		expect(eventPosts()).toHaveLength(1);
		expect(errors).toEqual([expect.objectContaining({code: 'EVENT_ARCHIVED', eventToken: 'archived', status: 410})]);
	});
});

describe('the queue is bounded', (): void => {

	test(`at most ${MAX_QUEUED} wait; past that the oldest are dropped and reported`, async (): Promise<void> => {
		await b2();
		for (let i = 0; i < MAX_QUEUED + 10; i++) sdk.resolveSimpleEvent(`e${i}`);
		expect(queuedCount()).toBe(MAX_QUEUED);
		await advance(50);

		const sent: string[] = tokens();
		expect(sent).toHaveLength(MAX_QUEUED);
		expect(sent[0]).toBe('e10');
		expect(sent.at(-1)).toBe(`e${MAX_QUEUED + 9}`);
		expect(errors.filter(e => e.code === 'QUEUE_FULL').map(e => e.eventToken)).toEqual(
			Array.from({length: 10}, (_, i) => `e${i}`)
		);
	});
});

describe('page exit', (): void => {

	const beacons = (): ICall[] => net.calls.filter(c => c.via === 'beacon');

	test('pagehide hands what is waiting to sendBeacon, as a text/plain JSON body', async (): Promise<void> => {
		await b2();
		sdk.resolveSimpleEvent('e1');
		sdk.resolveSimpleEvent('e2');
		sdk.pageView({path: '/leaving'});
		window.dispatchEvent(new Event('pagehide'));

		const sent = beacons();
		expect(sent.map(b => b.url).sort()).toEqual([B2_EVENT, B2_PAGEVIEW].sort());
		// A string body is what makes the beacon text/plain: CORS-simple, no preflight.
		for (const b of sent) expect(typeof b.raw).toBe('string');
		const events = sent.find(b => b.url === B2_EVENT)!;
		expect(events.body.events.map((e: any) => e.eventToken)).toEqual(['e1', 'e2']);
		expect(sent.find(b => b.url === B2_PAGEVIEW)!.body.path).toBe('/leaving');

		await advance(100);
		expect(eventPosts().filter(c => c.via === 'fetch')).toHaveLength(0);   // not sent twice
	});

	test('the page going hidden does the same (mobile often never fires pagehide)', async (): Promise<void> => {
		await b2();
		sdk.resolveSimpleEvent('e1');
		Object.defineProperty(document, 'visibilityState', {value: 'hidden', configurable: true});
		document.dispatchEvent(new Event('visibilitychange'));
		expect(beacons().map(b => b.body.eventToken)).toEqual(['e1']);
	});

	test('an event waiting for its retry goes too', async (): Promise<void> => {
		await b2();
		failFirst(1, {status: 503, body: {success: false, code: 'UNAVAILABLE', message: 'down'}});
		sdk.resolveSimpleEvent('retrying');
		await advance(50);
		expect(queuedCount()).toBe(1);
		window.dispatchEvent(new Event('pagehide'));
		expect(beacons().map(b => b.body.eventToken)).toEqual(['retrying']);
		expect(queuedCount()).toBe(0);
	});

	test('if the browser refuses the beacon, keepalive fetch is used instead', async (): Promise<void> => {
		await b2();
		net.beaconAccepts = false;
		sdk.resolveSimpleEvent('e1');
		window.dispatchEvent(new Event('pagehide'));
		await advance(10);
		const fetched = eventPosts().filter(c => c.via === 'fetch');
		expect(fetched.map(c => c.body.eventToken)).toEqual(['e1']);
		expect(fetched[0]!.keepalive).toBe(true);
	});
});
