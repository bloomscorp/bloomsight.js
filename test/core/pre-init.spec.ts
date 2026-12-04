import {afterAll, afterEach, beforeAll, beforeEach, describe, expect, test, vi} from 'vitest';
import {
	allItems, B1_HOST, B2_EVENT, B2_PAGEVIEW, goTo, installNetwork, net, posts, resetSdk, restoreUrl, settleIo, TOKEN,
	useFakeTime
} from '../support/harness';
import * as sdk from '../../src/index';

/**
 * Calls made before `init()` (0.12.0). The target is not known yet, so they
 * used to be lost: B2 dropped them, B1 logged "mandatory parameters" and
 * dropped them. Now they are held — at most 50, oldest dropped — and sent once
 * `init()` has started a backend, each with the time and page it was made on.
 */

beforeAll((): void => installNetwork());
afterAll((): void => restoreUrl());

beforeEach((): void => {
	resetSdk();
	goTo('/early', 'Early');
	useFakeTime();
});

afterEach((): void => {
	vi.useRealTimers();
});

const advance = (ms: number): Promise<void> => vi.advanceTimersByTimeAsync(ms) as unknown as Promise<void>;

describe('before init()', (): void => {

	test('nothing is sent, and nothing throws', async (): Promise<void> => {
		expect((): void => {
			sdk.resolveSimpleEvent('e1');
			sdk.resolveDataEvent('e2', {a: 1});
			sdk.pageView();
			sdk.pageViewObserver();
		}).not.toThrow();
		await advance(3000);
		expect(net.calls).toHaveLength(0);
	});

	test("B2: held calls are sent after init, with the time and page they were made at", async (): Promise<void> => {
		const madeAt: number = Date.now();
		sdk.resolveSimpleEvent('early-event');
		sdk.pageView({title: 'Early view'});
		await advance(5000);
		goTo('/later', 'Later');

		sdk.init({propertyToken: TOKEN, isDevelopmentMode: false, target: 'blooms-ai'});
		await advance(50);
		await settleIo();   // event and page view are two requests, one after the other

		const [event] = allItems(B2_EVENT, 'events');
		expect(event).toMatchObject({eventToken: 'early-event', url: '/early'});
		expect(Date.parse(event.occurredAt)).toBe(madeAt);
		expect(event.userId).toBe(localStorage.getItem('bs-user-token'));   // the visitor id exists by now
		expect(event.newUser).toBe(true);

		const [view] = allItems(B2_PAGEVIEW, 'pageViews');
		expect(view).toMatchObject({path: '/early', title: 'Early view'});
		expect(Date.parse(view.occurredAt)).toBe(madeAt);
	});

	test('a navigation observed before init is recorded once its dwell is over, counted from the navigation', async (): Promise<void> => {
		sdk.pageViewObserver();
		await advance(1500);
		sdk.init({propertyToken: TOKEN, isDevelopmentMode: false, target: 'blooms-ai'});
		await advance(400);
		expect(posts(B2_PAGEVIEW)).toHaveLength(0);
		await advance(200);
		expect(allItems(B2_PAGEVIEW, 'pageViews').map(v => v.path)).toEqual(['/early']);
	});

	test('B1: held calls go to B1 after init instead of being dropped', async (): Promise<void> => {
		const error = vi.spyOn(console, 'error').mockImplementation((): void => {});
		sdk.resolveSimpleEvent('early-b1');
		sdk.init({propertyToken: TOKEN, isDevelopmentMode: false});
		await settleIo();

		const post = posts().find(c => c.url.endsWith('/simple-event-data/add'));
		expect(post!.url).toBe(`https://${B1_HOST}/api/v1/simple-event-data/add`);
		expect(post!.body.simpleEventToken).toBe('early-b1');
		// Sent after B1 made the visitor id, so a new visitor's event is not rejected.
		expect(post!.body.userId).toBe(localStorage.getItem('bs-user-token'));
		expect(post!.body.userId).toBeTruthy();
		expect(error).not.toHaveBeenCalledWith('bloomsight.js: propertyToken, isDevelopmentMode are mandatory parameters');
		error.mockRestore();
	});

	test('at most 50 calls are held; the oldest go first', async (): Promise<void> => {
		for (let i = 0; i < 60; i++) sdk.resolveSimpleEvent(`e${i}`);
		sdk.init({propertyToken: TOKEN, isDevelopmentMode: false, target: 'blooms-ai'});
		await advance(50);
		const sent: string[] = allItems(B2_EVENT, 'events').map(e => e.eventToken);
		expect(sent).toHaveLength(50);
		expect(sent[0]).toBe('e10');
	});
});
