import {afterAll, afterEach, beforeAll, beforeEach, describe, expect, test, vi} from 'vitest';
import {
	allItems, B1_PAGEVIEW, B2_PAGEVIEW, goTo, installNetwork, itemsOf, net, posts, resetSdk, restoreUrl, settleIo, TOKEN,
	useFakeTime
} from '../support/harness';
import * as sdk from '../../src/index';

/**
 * Page views on blooms.ai (0.12.0). Before, `pageViewObserver()` was a no-op
 * under `target: 'blooms-ai'`, so every migrated site lost its page views.
 *
 * The server contract: blooms.ai documentation/bloomsight/page-views.md §3–§4
 * and `buildPageViewDocument` in server/src/services/bloomsight-pageview.service.js.
 */

const LANDING: string = '/landing?utm_source=news&utm_medium=email&utm_campaign=launch&utm_term=shoes&utm_content=hero';

beforeAll((): void => installNetwork());
afterAll((): void => restoreUrl());

beforeEach((): void => {
	resetSdk();
	goTo(LANDING, 'Landing');
	useFakeTime();
});

afterEach((): void => {
	vi.useRealTimers();
});

const b2 = (extra: Record<string, unknown> = {}): void =>
	sdk.init({propertyToken: TOKEN, isDevelopmentMode: false, target: 'blooms-ai', ...extra} as any);
const b1 = (): void => sdk.init({propertyToken: TOKEN, isDevelopmentMode: false});
const advance = (ms: number): Promise<void> => vi.advanceTimersByTimeAsync(ms) as unknown as Promise<void>;
const views = (): any[] => allItems(B2_PAGEVIEW, 'pageViews');

describe("pageViewObserver() under target 'blooms-ai'", (): void => {

	test('posts every field blooms.ai reads, and nothing it derives itself', async (): Promise<void> => {
		b2();
		await advance(50);
		sdk.pageViewObserver();
		await advance(2100);

		const [view] = views();
		expect(posts(B2_PAGEVIEW)).toHaveLength(1);
		expect(view).toMatchObject({
			property: TOKEN,
			url: window.location.href,
			path: '/landing',
			title: 'Landing',
			referrer: document.referrer,
			utmSource: 'news', utmMedium: 'email', utmCampaign: 'launch', utmTerm: 'shoes', utmContent: 'hero',
			userId: localStorage.getItem('bs-user-token'),
			sessionId: sessionStorage.getItem('bs2-session-id'),
			newUser: true, returningUser: false, newSession: true, debounce: false,
			browserName: 'Google Chrome', browserVersion: '124.0.0.0', osName: 'MacOS',
		});
		expect(typeof view.deviceType).toBe('string');
		expect(typeof view.isDesktopModeEnabled).toBe('boolean');
		expect(new Date(view.occurredAt).toISOString()).toBe(view.occurredAt);
		for (const derived of ['ipAddress', 'city', 'region', 'countryCode', 'referredUrl']) {
			expect(view).not.toHaveProperty(derived);
		}
		expect(net.calls.some(c => c.url.includes('get-my-ip') || c.url.includes('footprint-api'))).toBe(false);
	});

	test('waits 2 seconds on the page before recording it', async (): Promise<void> => {
		b2();
		await advance(50);
		sdk.pageViewObserver();
		await advance(1990);
		expect(posts(B2_PAGEVIEW)).toHaveLength(0);
		await advance(100);
		expect(posts(B2_PAGEVIEW)).toHaveLength(1);
	});

	test('a newer navigation cancels the view still waiting', async (): Promise<void> => {
		b2();
		await advance(50);
		goTo('/a', 'A'); sdk.pageViewObserver();
		await advance(500);
		goTo('/b', 'B'); sdk.pageViewObserver();
		await advance(500);
		goTo('/c', 'C'); sdk.pageViewObserver();
		await advance(2100);

		expect(views().map(v => v.path)).toEqual(['/c']);
	});

	test('records the page as it was at navigation, not when the timer fires', async (): Promise<void> => {
		b2();
		await advance(50);
		goTo('/a?utm_source=ad', 'Page A');
		sdk.pageViewObserver();
		await advance(300);
		goTo('/b', 'Page B');          // a URL change the app did not report
		await advance(2000);

		const [view] = views();
		expect(view.path).toBe('/a');
		expect(view.url).toMatch(/\/a\?utm_source=ad$/);
		expect(view.utmSource).toBe('ad');
		expect(view.title).toBe('Page A');
	});

	test('a title the app sets just after navigating is still picked up', async (): Promise<void> => {
		b2();
		await advance(50);
		goTo('/a', 'Previous page');
		sdk.pageViewObserver();
		await advance(100);
		document.title = 'Page A';     // e.g. Angular's TitleStrategy, a tick later
		await advance(2000);
		expect(views()[0].title).toBe('Page A');
	});

	test('referrer: document.referrer first, then the previous in-app URL', async (): Promise<void> => {
		b2();
		await advance(50);
		goTo('/one', 'One'); sdk.pageViewObserver();
		await advance(2100);
		const first: string = window.location.href;
		goTo('/two', 'Two'); sdk.pageViewObserver();
		await advance(500);
		const second: string = window.location.href;   // cancelled below, but still where the visitor came from
		goTo('/three', 'Three'); sdk.pageViewObserver();
		await advance(2100);

		const recorded = views();
		expect(recorded.map(v => v.path)).toEqual(['/one', '/three']);
		expect(recorded[0].referrer).toBe(document.referrer);
		expect(recorded[1].referrer).toBe(second);
		expect(recorded[1].referrer).not.toBe(first);
	});

	test('newSession / newUser only on the first view of the session; debounce once, on the second', async (): Promise<void> => {
		b2();
		await advance(50);
		for (const path of ['/p1', '/p2', '/p3']) {
			goTo(path, path); sdk.pageViewObserver();
			await advance(2100);
		}
		const recorded = views();
		expect(recorded.map(v => [v.newSession, v.newUser, v.debounce])).toEqual([
			[true, true, false],
			[false, false, true],
			[false, false, false],
		]);
		// Same storage as B1, so a project that migrates mid-session carries on.
		expect(sessionStorage.getItem('startUrl')).toBe(window.location.href);
		expect(sessionStorage.getItem('bs-page-views')).toBe('3');
		expect(JSON.parse(localStorage.getItem('bs-event-list')!)).toContain('SITE_VISITED');
	});

	test('stopPageViewEvent and stopAll still turn page views off', async (): Promise<void> => {
		b2({stopPageViewEvent: true});
		await advance(50);
		sdk.pageViewObserver(); sdk.pageView();
		await advance(2100);
		expect(posts(B2_PAGEVIEW)).toHaveLength(0);
	});
});

describe('pageView(options)', (): void => {

	test('records now, with no dwell, under another path and title', async (): Promise<void> => {
		b2();
		await advance(50);
		sdk.pageView({path: '/checkout/step-2', title: 'Payment'});
		await advance(50);

		const [view] = views();
		expect(view.path).toBe('/checkout/step-2');
		expect(view.url).toBe(`${window.location.origin}/checkout/step-2`);
		expect(view.title).toBe('Payment');
		// UTM still comes from the page the visitor is really on.
		expect(view.utmSource).toBe('news');
	});

	test('with no options it records the current page', async (): Promise<void> => {
		b2();
		await advance(50);
		sdk.pageView();
		await advance(50);
		expect(views()[0]).toMatchObject({url: window.location.href, path: '/landing', title: 'Landing'});
	});

	test('views made together go as one batch request', async (): Promise<void> => {
		b2();
		await advance(50);
		sdk.pageView({path: '/x'});
		sdk.pageView({path: '/y'});
		await advance(50);

		const [request] = posts(B2_PAGEVIEW);
		expect(posts(B2_PAGEVIEW)).toHaveLength(1);
		expect(request!.body.property).toBe(TOKEN);
		expect(itemsOf(request!, 'pageViews').map(v => v.path)).toEqual(['/x', '/y']);
	});

	test('under B1 it posts the B1 payload to the B1 endpoint', async (): Promise<void> => {
		b1();
		await settleIo();
		sdk.pageView({path: '/pricing', title: 'Pricing'});
		await settleIo();

		const [post] = posts(B1_PAGEVIEW);
		expect(post).toBeDefined();
		expect(post!.body).toMatchObject({
			property: TOKEN, url: '/pricing', title: 'Pricing',
			utmSource: 'news', utmMedium: 'email',
			ipAddress: '203.0.113.9', city: 'Kolkata', countryCode: 'IN', region: 'WB',
		});
		expect(post!.body).toHaveProperty('referredUrl');
		for (const b2Only of ['occurredAt', 'sessionId', 'path', 'referrer']) {
			expect(post!.body).not.toHaveProperty(b2Only);
		}
		expect(posts(B2_PAGEVIEW)).toHaveLength(0);
	});
});
