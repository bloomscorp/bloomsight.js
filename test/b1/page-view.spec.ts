import {afterAll, afterEach, beforeAll, beforeEach, describe, expect, test, vi} from 'vitest';
import {B1_PAGEVIEW, goTo, installNetwork, posts, resetSdk, restoreUrl, settleIo, TOKEN, useFakeTime} from '../support/harness';
import * as sdk from '../../src/index';
import {resolveUTMData} from '../../src/utils/utm-resolver';

/**
 * B1 page-view defects fixed in 0.12.0. The B1 endpoint, field names and
 * storage keys are unchanged; what changes is that the values are right.
 */

beforeAll((): void => installNetwork());
afterAll((): void => restoreUrl());

beforeEach((): void => {
	resetSdk();
	goTo('/start', 'Start');
	useFakeTime();
});

afterEach((): void => {
	vi.useRealTimers();
});

const advance = (ms: number): Promise<void> => vi.advanceTimersByTimeAsync(ms) as unknown as Promise<void>;
const b1 = async (): Promise<void> => {
	sdk.init({propertyToken: TOKEN, isDevelopmentMode: false});
	await settleIo();
};
/** The rest of the dwell, then B1's location lookup and POST. */
const dwell = async (ms: number = 2100): Promise<void> => {
	await advance(ms);
	await settleIo();
};
const b1Views = (): any[] => posts(B1_PAGEVIEW).map(c => c.body);

describe('UTM parameters', (): void => {

	// `new URLSearchParams(href)` made the first key "https://…/page?utm_source".
	test('the first parameter is read, not lost', (): void => {
		expect(resolveUTMData('https://shop.test/p?utm_source=google&utm_medium=cpc')).toMatchObject({
			utmSource: 'google', utmMedium: 'cpc',
		});
	});

	test('all five, in any order, decoded', (): void => {
		expect(resolveUTMData('https://shop.test/?utm_content=a%20b&utm_term=t&utm_campaign=c&utm_medium=m&utm_source=s')).toEqual({
			utmSource: 's', utmMedium: 'm', utmCampaign: 'c', utmTerm: 't', utmContent: 'a b',
		});
	});

	test('the fragment is not part of the last value; hash routes are read', (): void => {
		expect(resolveUTMData('https://shop.test/?utm_source=a#section').utmSource).toBe('a');
		expect(resolveUTMData('https://shop.test/#/products?utm_source=b').utmSource).toBe('b');
	});

	test('no query string, no UTM', (): void => {
		expect(resolveUTMData('https://shop.test/p')).toEqual({utmSource: '', utmMedium: '', utmCampaign: '', utmTerm: '', utmContent: ''});
		expect(resolveUTMData('')).toEqual({utmSource: '', utmMedium: '', utmCampaign: '', utmTerm: '', utmContent: ''});
	});

	test('a B1 page view carries the first parameter', async (): Promise<void> => {
		await b1();
		goTo('/ad?utm_source=newsletter&utm_campaign=sale');
		sdk.pageViewObserver();
		await dwell();
		expect(b1Views()[0]).toMatchObject({utmSource: 'newsletter', utmCampaign: 'sale'});
	});
});

describe('referredUrl', (): void => {

	// It was read from 'bs-start-url', which nothing ever wrote.
	test('after the first view it is the previous page, not empty', async (): Promise<void> => {
		await b1();
		goTo('/one'); sdk.pageViewObserver();
		await dwell();
		const first: string = window.location.href;
		goTo('/two'); sdk.pageViewObserver();
		await dwell();

		const [a, b] = b1Views();
		expect(a.referredUrl).toBe(document.referrer);
		expect(b.referredUrl).toBe(first);
		expect(sessionStorage.getItem('startUrl')).toBe(window.location.href);
		expect(sessionStorage.getItem('bs-start-url')).toBeNull();
	});
});

describe('the 2-second timer', (): void => {

	test('fast navigation records one view, of the page the visitor stayed on', async (): Promise<void> => {
		await b1();
		goTo('/a'); sdk.pageViewObserver();
		await advance(400);
		goTo('/b'); sdk.pageViewObserver();
		await advance(400);
		goTo('/c'); sdk.pageViewObserver();
		await dwell();

		expect(b1Views().map(v => v.url)).toEqual(['/c']);
	});

	test('views far enough apart are each recorded, each with its own page', async (): Promise<void> => {
		await b1();
		goTo('/a', 'A'); sdk.pageViewObserver();
		await dwell();
		goTo('/b', 'B'); sdk.pageViewObserver();
		await dwell();

		expect(b1Views().map(v => [v.url, v.title])).toEqual([['/a', 'A'], ['/b', 'B']]);
	});

	test('the page is captured at navigation, not read when the timer fires', async (): Promise<void> => {
		await b1();
		goTo('/a', 'A'); sdk.pageViewObserver();
		await advance(300);
		goTo('/elsewhere', 'Elsewhere');
		await dwell(2000);

		expect(b1Views().map(v => [v.url, v.title])).toEqual([['/a', 'A']]);
	});

	test('B1 still sends nothing before the dwell is over', async (): Promise<void> => {
		await b1();
		sdk.pageViewObserver();
		await advance(1900);
		expect(b1Views()).toHaveLength(0);
	});
});
