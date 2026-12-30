import {afterAll, afterEach, beforeAll, beforeEach, describe, expect, test, vi} from 'vitest';
import {
	allItems, B1_HOST, B2_EVENT, B2_PAGEVIEW, EVENT_TOKEN, goTo, installNetwork, net, posts, resetSdk, restoreUrl,
	settleIo, TOKEN, useFakeTime
} from '../support/harness';
import * as sdk from '../../src/index';

/**
 * `init()` is idempotent, a site's own `stopAll: true` is respected, and
 * `setTrackingEnabled()` is a real consent switch (all 0.12.0).
 */

beforeAll((): void => installNetwork());
afterAll((): void => restoreUrl());

beforeEach((): void => {
	resetSdk();
	goTo('/page', 'Page');
});

afterEach((): void => {
	vi.useRealTimers();
	vi.restoreAllMocks();
});

const B1 = {propertyToken: TOKEN, isDevelopmentMode: false};
const B2 = {propertyToken: TOKEN, isDevelopmentMode: false, target: 'blooms-ai' as const};
const SESSION_LISTENERS: string[] = ['keydown', 'mousemove', 'click', 'scroll', 'wheel', 'beforeunload'];
const eventPosts = (): any[] => posts().filter(c => c.url === B2_EVENT || c.url.endsWith('/simple-event-data/add'));

describe('init() is idempotent', (): void => {

	for (const [name, settings] of [['B1', B1], ['B2', B2]] as const) {
		test(`${name}: calling it again adds no listeners, bumps no tab count, and makes no requests`, async (): Promise<void> => {
			const added = vi.spyOn(window, 'addEventListener');
			sdk.init({...settings});
			await settleIo();
			const listeners: number = added.mock.calls.filter(([type]) => SESSION_LISTENERS.includes(type as string)).length;
			const tabs: string | null = localStorage.getItem('bs-active-tabs-count');
			const requests: number = net.calls.length;
			expect(listeners).toBe(SESSION_LISTENERS.length);
			expect(tabs).toBe('1');

			sdk.init({...settings});
			sdk.init({...settings});
			await settleIo();

			expect(added.mock.calls.filter(([type]) => SESSION_LISTENERS.includes(type as string)).length).toBe(listeners);
			expect(localStorage.getItem('bs-active-tabs-count')).toBe(tabs);
			expect(net.calls.length).toBe(requests);
		});
	}

	test('new settings are applied, but the once-per-page work is not repeated', async (): Promise<void> => {
		const added = vi.spyOn(window, 'addEventListener');
		sdk.init({...B2});
		await settleIo();
		sdk.init({...B2, apiBase: 'https://staging.example.test'});
		await settleIo();
		net.calls = [];

		sdk.resolveSimpleEvent(EVENT_TOKEN);
		await settleIo();
		expect(posts()[0]!.url).toBe('https://staging.example.test/api/bloomsight/ingest/event');
		expect(added.mock.calls.filter(([type]) => type === 'mousemove')).toHaveLength(1);
		expect(localStorage.getItem('bs-active-tabs-count')).toBe('1');
	});

	test("a new visitor stays new across a second init (it used to flip to returning)", async (): Promise<void> => {
		sdk.init({...B2});
		sdk.init({...B2, debug: false});
		await settleIo();
		net.calls = [];
		sdk.resolveSimpleEvent(EVENT_TOKEN);
		await settleIo();
		expect(allItems(B2_EVENT, 'events')[0]).toMatchObject({newUser: true});
	});
});

describe("a site's own stopAll: true", (): void => {

	test('B1: stays on after the property check passes (it used to be reset to false)', async (): Promise<void> => {
		const error = vi.spyOn(console, 'error').mockImplementation((): void => {});
		sdk.init({...B1, stopAll: true});
		await settleIo();
		sdk.resolveSimpleEvent(EVENT_TOKEN);
		sdk.pageView();
		await settleIo();
		expect(posts().filter(c => c.url.includes(B1_HOST))).toHaveLength(0);
		expect(error).toHaveBeenCalledWith('bloomsight.js: tracking simple event is disabled!');
	});

	test('B2: stays on (it used to be reset to false by init)', async (): Promise<void> => {
		sdk.init({...B2, stopAll: true});
		await settleIo();
		sdk.resolveSimpleEvent(EVENT_TOKEN);
		sdk.pageView();
		await settleIo();
		expect(posts(B2_EVENT)).toHaveLength(0);
		expect(posts(B2_PAGEVIEW)).toHaveLength(0);
	});

	test('B1 still sends when the site did not set it', async (): Promise<void> => {
		sdk.init({...B1});
		await settleIo();
		sdk.resolveSimpleEvent(EVENT_TOKEN);
		await settleIo();
		expect(eventPosts()).toHaveLength(1);
	});
});

describe('setTrackingEnabled()', (): void => {

	test('off before init: init touches neither storage nor the network, and calls are dropped', async (): Promise<void> => {
		sdk.setTrackingEnabled(false);
		sdk.init({...B2});
		sdk.resolveSimpleEvent(EVENT_TOKEN);
		sdk.pageView();
		sdk.pageViewObserver();
		await settleIo(2300);

		expect(net.calls).toHaveLength(0);
		expect(localStorage.length).toBe(0);
		expect(sessionStorage.length).toBe(0);
	});

	test('turning it on starts the deferred init; calls from then on are sent, earlier ones are not', async (): Promise<void> => {
		sdk.setTrackingEnabled(false);
		sdk.init({...B2});
		sdk.resolveSimpleEvent('before-consent');
		sdk.setTrackingEnabled(true);
		await settleIo();
		expect(net.calls.some(c => c.url.includes('/ingest/property/'))).toBe(true);

		sdk.resolveSimpleEvent('after-consent');
		await settleIo();
		expect(allItems(B2_EVENT, 'events').map(e => e.eventToken)).toEqual(['after-consent']);
		expect(localStorage.getItem('bs-user-token')).toBeTruthy();
	});

	test('off after init: nothing more is sent, a waiting page view is cancelled, queued items are discarded', async (): Promise<void> => {
		useFakeTime();
		sdk.init({...B2});
		await vi.advanceTimersByTimeAsync(10);
		net.calls = [];

		sdk.pageViewObserver();
		sdk.resolveSimpleEvent('queued');     // in the queue, not sent yet
		sdk.setTrackingEnabled(false);
		sdk.resolveSimpleEvent('while-off');
		window.dispatchEvent(new Event('pagehide'));
		await vi.advanceTimersByTimeAsync(3000);
		expect(net.calls).toHaveLength(0);

		sdk.setTrackingEnabled(true);
		sdk.resolveSimpleEvent('back-on');
		await vi.advanceTimersByTimeAsync(50);
		expect(allItems(B2_EVENT, 'events').map(e => e.eventToken)).toEqual(['back-on']);
	});

	test('off and straight back on: what was queued while on does not go out', async (): Promise<void> => {
		useFakeTime();
		sdk.init({...B2});
		await vi.advanceTimersByTimeAsync(10);
		net.calls = [];
		sdk.resolveSimpleEvent('queued-before-opt-out');
		sdk.setTrackingEnabled(false);
		sdk.setTrackingEnabled(true);
		await vi.advanceTimersByTimeAsync(100);
		expect(posts(B2_EVENT)).toHaveLength(0);
	});

	test('B1 honours it too', async (): Promise<void> => {
		sdk.init({...B1});
		await settleIo();
		net.calls = [];
		sdk.setTrackingEnabled(false);
		sdk.resolveSimpleEvent(EVENT_TOKEN);
		sdk.resolveDataEvent(EVENT_TOKEN, {a: 1});
		sdk.pageView();
		await settleIo();
		expect(net.calls).toHaveLength(0);
	});
});

describe('compatibility', (): void => {

	test('only the documented storage keys are written', async (): Promise<void> => {
		sdk.init({...B2});
		await settleIo();
		sdk.resolveSimpleEvent(EVENT_TOKEN);
		sdk.pageView();
		await settleIo();
		sdk.init({...B1});
		await settleIo();
		sdk.resolveSimpleEvent(EVENT_TOKEN);
		sdk.pageView();
		await settleIo(150);

		const known: RegExp = /^(bs-user-token|bs-event-list|bs-session-.+|bs-active-tabs-count|bs-tab-tracked|bs-debounce-tracked|startUrl|bs-page-views|bs-ip|bs-city|bs-region|bs-country|bs2-session-id|bs2-session-shared|bs-jcfg)$/;
		const keys: string[] = [...Object.keys(localStorage), ...Object.keys(sessionStorage)];
		expect(keys.length).toBeGreaterThan(5);
		expect(keys.filter(k => !known.test(k))).toEqual([]);
	});

	test('the window globals for script-tag sites, old and new', (): void => {
		for (const name of ['init', 'resolveSimpleEvent', 'resolveDataEvent', 'pageViewObserver', 'sendEmail', 'configureEmail', 'pageView', 'setTrackingEnabled']) {
			expect(typeof (window as any)[name]).toBe('function');
		}
		expect((window as any).init).toBe(sdk.init);
		expect((window as any).pageView).toBe(sdk.pageView);
		expect((window as any).setTrackingEnabled).toBe(sdk.setTrackingEnabled);
	});

	test('the label argument is still accepted and still ignored', async (): Promise<void> => {
		sdk.init({...B2});
		await settleIo();
		net.calls = [];
		sdk.resolveSimpleEvent(EVENT_TOKEN, 'a label');
		sdk.resolveDataEvent(EVENT_TOKEN, {a: 1}, 'another');
		await settleIo();
		for (const e of allItems(B2_EVENT, 'events')) expect(e).not.toHaveProperty('label');
	});
});
