import {afterAll, beforeAll, beforeEach, describe, expect, test} from 'vitest';
import {
	allItems, B2_EVENT, B2_JOURNEY, B2_PAGEVIEW, defaultAnswer, EVENT_TOKEN, goTo, installNetwork, net, posts, resetSdk,
	restoreUrl, settleIo, TOKEN
} from '../support/harness';
import * as sdk from '../../src/index';
import {currentViewForTests, maskText} from '../../src/b2/journey';

/**
 * 👣 Visitor journeys (0.13.0) — blooms.ai documentation/bloomsight/journeys.md §4–§9
 * and server/src/services/bloomsight-journey-ingest.service.js.
 */

const ON = {enabled: true, clicks: true, scroll: true, identity: true, honourGpc: true, privateSelectors: ['.secret-zone']};

function serve(journey: Record<string, unknown> | null): void {
	net.responder = (call) => {
		if (call.url.includes('/ingest/journey-config/')) return {status: 200, body: {success: true, data: journey ?? {enabled: false}}};
		return defaultAnswer(call);
	};
}

const b2 = (): void => sdk.init({propertyToken: TOKEN, isDevelopmentMode: false, target: 'blooms-ai'} as any);
const views = (): any[] => allItems(B2_PAGEVIEW, 'pageViews');
const items = (type?: string): any[] => allItems(B2_JOURNEY, 'items').filter((i: any) => !type || i.type === type);

function addEl(html: string): HTMLElement {
	const box: HTMLDivElement = document.createElement('div');
	box.innerHTML = html;
	// Never let a test click navigate the test page away.
	box.addEventListener('click', (e: Event) => e.preventDefault());
	document.body.appendChild(box);
	return box;
}
const click = (el: Element, init: MouseEventInit = {}): void => {
	el.dispatchEvent(new MouseEvent('click', {bubbles: true, cancelable: true, clientX: 100, clientY: 100, ...init}));
};

beforeAll((): void => installNetwork());
afterAll((): void => restoreUrl());
beforeEach((): void => {
	resetSdk();
	goTo('/collections/chairs', 'Chairs');
	document.body.innerHTML = '';
	Object.defineProperty(navigator, 'globalPrivacyControl', {configurable: true, value: undefined});
});

describe('journeys off (the default)', (): void => {
	test('page views and events carry nothing extra, nothing extra is sent or stored', async (): Promise<void> => {
		serve(null);
		b2();
		await settleIo(80);
		sdk.pageView();
		sdk.resolveSimpleEvent(EVENT_TOKEN);
		await settleIo(120);
		const [view] = views();
		expect(view).toBeTruthy();
		for (const k of ['viewId', 'tabId', 'navType', 'openerTabId']) expect(view).not.toHaveProperty(k);
		expect(allItems(B2_EVENT, 'events')[0]).not.toHaveProperty('viewId');
		expect(posts(B2_JOURNEY)).toHaveLength(0);
		expect(sessionStorage.getItem('bs-tab')).toBeNull();
	});
});

describe('journeys on', (): void => {
	beforeEach((): void => serve(ON));

	test('page views get a view id, a tab id and how the page was reached; events get the view and tab', async (): Promise<void> => {
		b2();
		await settleIo(80);
		sdk.pageView();
		sdk.resolveSimpleEvent(EVENT_TOKEN);
		await settleIo(120);
		const [view] = views();
		expect(view.viewId).toMatch(/^[A-Za-z0-9]{20}$/);
		expect(view.tabId).toBe(sessionStorage.getItem('bs-tab'));
		expect(typeof view.navType).toBe('string');
		const [event] = allItems(B2_EVENT, 'events');
		expect(event).toMatchObject({viewId: view.viewId, tabId: view.tabId});
	});

	test('the next page ends the view: next_view, with time on screen', async (): Promise<void> => {
		b2();
		await settleIo(80);
		sdk.pageView();
		await settleIo(150);
		const first: string = views()[0].viewId;
		goTo('/p/rl-928-teak-swing', 'Swing');
		sdk.pageView();
		await settleIo(120);
		const [end] = items('view_end');
		expect(end).toMatchObject({type: 'view_end', viewId: first, endedBy: 'next_view', property: TOKEN});
		expect(end.visibleMs).toBeGreaterThanOrEqual(0);
		expect(end.activeMs).toBeLessThanOrEqual(end.visibleMs);
		expect(views()[1].navType).toBe('push');
		expect(views()[1].viewId).not.toBe(first);
	});

	test('clicks: in order, labels masked, form fields never keep text, private areas dropped, rage spotted', async (): Promise<void> => {
		b2();
		await settleIo(80);
		sdk.pageView();
		await settleIo(60);
		const box: HTMLElement = addEl(`
			<button id="oak">Oak finish</button>
			<a href="/contact" id="call">Call +91 98765 43210</a>
			<input id="mail" type="email" value="me@example.com">
			<div data-bs-private><button id="hidden1">Pay</button></div>
			<div class="secret-zone"><button id="hidden2">Card</button></div>
			<button id="size">Size chart</button>`);
		click(box.querySelector('#oak')!);
		click(box.querySelector('#call')!, {});
		click(box.querySelector('#mail')!);
		click(box.querySelector('#hidden1')!);
		click(box.querySelector('#hidden2')!);
		for (let i = 0; i < 3; i++) click(box.querySelector('#size')!);
		const clicks = currentViewForTests()!.clicks;
		expect(clicks.map((c) => c.id)).toEqual(['oak', 'call', 'mail', 'size', 'size', 'size']);
		expect(clicks[1]!.label).not.toContain('98765');
		expect(clicks[2]).toMatchObject({el: 'input', type: 'email'});
		expect(clicks[2]).not.toHaveProperty('label');
		expect(clicks[5]!.rage).toBe(true);

		goTo('/next', 'Next'); sdk.pageView();
		await settleIo(120);
		const [sent] = items('clicks');
		expect(sent.items).toHaveLength(6);
		expect(JSON.stringify(sent)).not.toContain('me@example.com');
	});

	test('a click on plain text records where, never the text (0.14.0)', async (): Promise<void> => {
		b2();
		await settleIo(80);
		sdk.pageView();
		click(addEl('<p id="who">Asha Rao, 12 Park Street</p>').querySelector('#who')!);
		expect(currentViewForTests()!.clicks[0]).toMatchObject({el: 'p', id: 'who'});
		expect(JSON.stringify(currentViewForTests()!.clicks)).not.toContain('Asha');
	});

	test('a link to another site, then leaving: outbound, with the host', async (): Promise<void> => {
		b2();
		await settleIo(80);
		sdk.pageView();
		await settleIo(60);
		const box: HTMLElement = addEl('<a id="wa" href="https://wa.me/919876543210">WhatsApp</a>');
		const a: HTMLAnchorElement = box.querySelector('#wa')!;
		click(a);
		window.dispatchEvent(new Event('pagehide'));
		await settleIo(60);
		const end = [...net.calls].filter((c) => c.url === B2_JOURNEY).flatMap((c) => (Array.isArray(c.body?.items) ? c.body.items : [c.body])).find((i: any) => i.type === 'view_end');
		expect(end).toMatchObject({endedBy: 'outbound', outbound: {host: 'wa.me'}});
		expect(JSON.stringify(end)).not.toContain('9876543210');
	});

	test('a tab opened from a link click remembers which tab and view opened it', async (): Promise<void> => {
		const at: number = Date.now();
		const open = (n: number, href: string, when: number = at) => ({tabId: 'OpenerTab000000000' + n, viewId: 'OpenerView00000000' + n, href, at: when});
		localStorage.setItem('bs-open', JSON.stringify([open(1, window.location.href), open(2, '/p/other'), open(3, '/p/old', at - 16000)]));
		b2();
		await settleIo(80);
		sdk.pageView();
		await settleIo(120);
		expect(views()[0]).toMatchObject({openerTabId: 'OpenerTab0000000001', openerViewId: 'OpenerView000000001'});
		// Taken out by this tab; the other is left for its own; the old one is gone.
		expect(JSON.parse(localStorage.getItem('bs-open')!).map((o: any) => o.href)).toEqual(['/p/other']);
	});

	test('identify sends an opaque id and refuses emails and phone numbers', async (): Promise<void> => {
		b2();
		sdk.identify('someone@example.com');
		sdk.identify('+91 98765 43210');
		sdk.identify('customer-42');
		await settleIo(150);
		expect(items('identify').map((i: any) => i.id)).toEqual(['customer-42']);
	});

	test('a browser sending Global Privacy Control gets page views only', async (): Promise<void> => {
		Object.defineProperty(navigator, 'globalPrivacyControl', {configurable: true, value: true});
		b2();
		await settleIo(80);
		sdk.pageView();
		await settleIo(120);
		expect(views()[0]).not.toHaveProperty('viewId');
		expect(posts(B2_JOURNEY)).toHaveLength(0);
	});

	test('turning tracking off stops journeys too', async (): Promise<void> => {
		b2();
		await settleIo(80);
		sdk.setTrackingEnabled(false);
		sdk.pageView();
		await settleIo(120);
		expect(posts(B2_PAGEVIEW)).toHaveLength(0);
		expect(posts(B2_JOURNEY)).toHaveLength(0);
	});
});

describe('0.14.0: views start with the navigation', (): void => {
	beforeEach((): void => serve(ON));

	test('clicks in the first 2 seconds belong to the new page, and the page before ends at the navigation', async (): Promise<void> => {
		b2();
		await settleIo(80);
		sdk.pageView();
		await settleIo(300);
		const first: string = views()[0].viewId;
		goTo('/p/swing', 'Swing');
		sdk.pageViewObserver();
		const left: number = Date.now();
		click(addEl('<button id="early">Early</button>').querySelector('#early')!);
		await settleIo(2300);
		const second: string = views()[1].viewId;
		const end: any = items('view_end').find((i: any) => i.viewId === first);
		expect(Math.abs(new Date(end.at).getTime() - left)).toBeLessThan(100);
		expect(end.visibleMs).toBeLessThan(1500);
		expect(currentViewForTests()!.viewId).toBe(second);
		expect(currentViewForTests()!.clicks.map((c) => c.id)).toEqual(['early']);
	});

	test('a page left before it is recorded sends nothing', async (): Promise<void> => {
		b2();
		await settleIo(80);
		sdk.pageViewObserver();
		await settleIo(60);
		window.dispatchEvent(new Event('pagehide'));
		await settleIo(60);
		expect(posts(B2_JOURNEY)).toHaveLength(0);
	});

	test('the page open while the settings load is counted from its start', async (): Promise<void> => {
		b2();
		sdk.pageViewObserver();
		const at: number = Date.now();
		await settleIo(80);
		expect(Math.abs(currentViewForTests()!.startedAt - at)).toBeLessThan(50);
	});

	test('on-screen spans add up to the time on screen', async (): Promise<void> => {
		b2();
		await settleIo(80);
		sdk.pageView();
		await settleIo(200);
		window.dispatchEvent(new Event('pagehide'));
		await settleIo(60);
		const [end] = items('view_end');
		expect(end.spans).toHaveLength(1);
		expect(end.spans.reduce((n: number, [a, b]: number[]) => n + b! - a!, 0)).toBe(end.visibleMs);
	});

	test('a page brought back by the Back button is a new view', async (): Promise<void> => {
		b2();
		await settleIo(80);
		sdk.pageView();
		await settleIo(60);
		window.dispatchEvent(new Event('pagehide'));
		window.dispatchEvent(new PageTransitionEvent('pageshow', {persisted: true}));
		await settleIo(2200);
		expect(views()).toHaveLength(2);
		expect(views()[1].navType).toBe('bfcache');
		expect(views()[1].viewId).not.toBe(views()[0].viewId);
	});

	test('a right click is not a click, but may open a tab', async (): Promise<void> => {
		b2();
		await settleIo(80);
		sdk.pageView();
		const a: Element = addEl('<a id="go" href="/p/swing">Go</a>').querySelector('#go')!;
		a.dispatchEvent(new MouseEvent('auxclick', {bubbles: true, cancelable: true, button: 2}));
		expect(currentViewForTests()!.clicks).toHaveLength(0);
		expect(JSON.parse(localStorage.getItem('bs-open')!)[0]).toMatchObject({viewId: currentViewForTests()!.viewId});
	});
});

describe('0.15.0', (): void => {
	beforeEach((): void => serve(ON));

	test('the last 5 links opened in new tabs are remembered', async (): Promise<void> => {
		b2();
		await settleIo(80);
		sdk.pageView();
		for (let i = 1; i <= 6; i++) click(addEl(`<a id="n${i}" href="/p/${i}" target="_blank">P${i}</a>`).querySelector('a')!);
		expect(JSON.parse(localStorage.getItem('bs-open')!).map((o: any) => new URL(o.href).pathname)).toEqual(['/p/2', '/p/3', '/p/4', '/p/5', '/p/6']);
	});

	test('clicks go out while the visitor is still on the page, each one once', async (): Promise<void> => {
		b2();
		await settleIo(80);
		sdk.pageView();
		click(addEl('<button id="a1">A</button>').querySelector('#a1')!);
		await settleIo(2900);
		expect(items('clicks').flatMap((i: any) => i.items.map((c: any) => c.id))).toEqual(['a1']);
		click(addEl('<button id="a2">B</button>').querySelector('#a2')!);
		await settleIo(1300);
		expect(items('clicks')).toHaveLength(1);
		goTo('/next', 'Next');
		sdk.pageView();
		await settleIo(120);
		expect(items('clicks').flatMap((i: any) => i.items.map((c: any) => c.id))).toEqual(['a1', 'a2']);
	});
});

describe('0.16.0', (): void => {
	beforeEach((): void => serve(ON));
	const page = async (html: string): Promise<HTMLElement> => {
		b2();
		await settleIo(80);
		sdk.pageView();
		await settleIo(60);
		return addEl(html);
	};
	const clicks = () => currentViewForTests()!.clicks;

	test('a click knows its place on the page, and what stays put is counted from the window', async (): Promise<void> => {
		const box: HTMLElement = await page('<div style="height:3000px"><button id="in">In</button></div><div style="position:fixed;top:0"><button id="bar">Bar</button></div>');
		window.scrollTo(0, 500);
		await settleIo(60);
		click(box.querySelector('#in')!);
		click(box.querySelector('#bar')!);
		window.scrollTo(0, 0);
		expect(clicks()[0]).toMatchObject({py: 600, vw: window.innerWidth});
		expect(clicks()[0]!.ph).toBeGreaterThanOrEqual(3000);
		expect(clicks()[0]).not.toHaveProperty('fx');
		expect(clicks()[1]).toMatchObject({py: 100, fx: true});
	});

	test('a button that does nothing is dead; one that changes anything, a field, plain text and a new tab are not', async (): Promise<void> => {
		const box: HTMLElement = await page(`<button id="works">W</button><button id="broken">B</button><input id="field">
			<p id="text">Text</p><div id="card" style="cursor:pointer">Card</div><a id="tab" href="/x" target="_blank">T</a>`);
		box.querySelector('#works')!.addEventListener('click', () => box.setAttribute('data-open', '1'));
		click(box.querySelector('#works')!);
		await settleIo(1700);
		for (const id of ['field', 'text', 'tab']) click(box.querySelector('#' + id)!);
		await settleIo(1700);
		click(box.querySelector('#broken')!);
		click(box.querySelector('#card')!);
		await settleIo(1700);
		expect(clicks().filter((c) => c.dead).map((c) => c.id)).toEqual(['broken', 'card']);
	}, 12000);

	test('a click still being judged waits; leaving the page settles it', async (): Promise<void> => {
		const box: HTMLElement = await page('<button id="go">Go</button>');
		await settleIo(1100);
		click(box.querySelector('#go')!);
		await settleIo(1200);
		expect(items('clicks')).toHaveLength(0);
		window.dispatchEvent(new Event('pagehide'));
		await settleIo(60);
		const [sent] = net.calls.filter((c) => c.url === B2_JOURNEY).flatMap((c) => c.body.items).filter((i: any) => i.type === 'clicks');
		expect(sent.items).toHaveLength(1);
		expect(sent.items[0]).not.toHaveProperty('dead');
	});
});

describe('0.14.0: consent', (): void => {
	const ASK = {...ON, detailNeedsConsent: true};
	const visit = async (): Promise<void> => {
		click(addEl('<button id="b1">One</button>').querySelector('#b1')!);
		goTo('/next', 'Next');
		sdk.pageView();
		await settleIo(120);
	};

	test('no answer: tabs and time only, labelled as not answered', async (): Promise<void> => {
		serve(ASK);
		b2();
		sdk.identify('customer-42');
		await settleIo(80);
		sdk.pageView();
		await visit();
		expect(views()[0]).toMatchObject({consent: 'none', viewId: expect.any(String), tabId: expect.any(String)});
		expect(items().map((i: any) => i.type)).toEqual(['view_end']);
		expect(items()[0]).toMatchObject({consent: 'none', spans: expect.any(Array)});
		expect(items()[0]).not.toHaveProperty('maxScroll');
	});

	test('accepting on the page starts the rest, and sends the held sign-in', async (): Promise<void> => {
		serve(ASK);
		b2();
		sdk.identify('customer-42');
		await settleIo(80);
		sdk.pageView();
		click(addEl('<button id="b0">Before</button>').querySelector('#b0')!);
		sdk.setJourneyConsent('granted');
		await visit();
		expect(items('identify')).toHaveLength(1);
		expect(items('clicks')[0]).toMatchObject({consent: 'granted'});
		expect(items('clicks')[0].items.map((c: any) => c.id)).toEqual(['b1']);
		expect(items('view_end')[0]).toMatchObject({consent: 'granted', maxScroll: expect.any(Number)});
	});

	test('taking it back unlinks this browser and stops the rest', async (): Promise<void> => {
		serve(ASK);
		b2();
		sdk.setJourneyConsent('granted');
		await settleIo(80);
		sdk.pageView();
		sdk.setJourneyConsent('denied');
		await visit();
		expect(items('forget')).toHaveLength(1);
		expect(items('clicks')).toHaveLength(0);
	});

	test('a site that does not ask is unchanged', async (): Promise<void> => {
		serve(ON);
		b2();
		await settleIo(80);
		sdk.pageView();
		await visit();
		expect(items('clicks')).toHaveLength(1);
	});
});

describe('masking', (): void => {
	test('emails, phones and long numbers', (): void => {
		expect(maskText('Mail a@b.co or call +91 98765 43210, order 1234567')).toBe('Mail ••• or call •••, order •••');
	});
});
