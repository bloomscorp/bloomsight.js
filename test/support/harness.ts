/**
 * Shared by the 0.12.0 specs. Nothing here — or in any spec — ever reaches a
 * network: `fetch` and `navigator.sendBeacon` are replaced with recorders, and
 * every answer is made up below.
 */
import './ua';
import {vi} from 'vitest';
import {resetConfigForTests} from '../../src/configuration/configuration';
import {resetTrackingForTests} from '../../src/configuration/tracking';
import {resetLifecycleForTests} from '../../src/lifecycle';
import {resetQueueForTests} from '../../src/b2/queue';
import {resetJourneyForTests} from '../../src/b2/journey';
import {resetB2SessionForTests} from '../../src/b2/session';
import {resetSessionStateForTests} from '../../src/session/session';
import {resetUserStateForTests} from '../../src/user/user';
import {resetNavigationForTests} from '../../src/event/navigation';
import {resetErrorDedupe} from '../../src/b2/error';
import {cancelPendingPageViewB1} from '../../src/event/page-view-event';
import {cancelPendingPageViewB2} from '../../src/b2/pageview';
import {resetLocalStoreFallback} from '../../src/utils/local-storage';
import {resetSessionStoreFallback} from '../../src/utils/session-storage';

export const TOKEN: string = '65d72f0b5e990c6028790156';
export const EVENT_TOKEN: string = '65d735b122354c8ba6a489c2';
export const B1_HOST: string = 'footprint-api.bloomscorp.com';
export const B2_BASE: string = 'https://z.bloomscorp.com';
export const B2_EVENT: string = `${B2_BASE}/api/bloomsight/ingest/event`;
export const B2_PAGEVIEW: string = `${B2_BASE}/api/bloomsight/ingest/pageview`;
export const B2_JOURNEY: string = `${B2_BASE}/api/bloomsight/ingest/journey`;
export const B2_JOURNEY_CONFIG: string = `${B2_BASE}/api/bloomsight/ingest/journey-config/${'65d72f0b5e990c6028790156'}`;
export const B1_PAGEVIEW: string = `https://${B1_HOST}/api/v1/page-view-data/add`;

export interface ICall {
	via: 'fetch' | 'beacon';
	url: string;
	method: string;
	/** Parsed JSON body, when there is one. */
	body: any;
	/** The raw body as sent. */
	raw: unknown;
	keepalive?: boolean;
}

export interface IAnswer {
	status: number;
	body: unknown;
}

export type Responder = (call: ICall) => IAnswer | 'network-error' | 'hang';

export const net = {
	calls: [] as ICall[],
	responder: null as Responder | null,
	beaconAccepts: true,
};

function parse(raw: unknown): any {
	if (typeof raw !== 'string') return undefined;
	try { return JSON.parse(raw); } catch { return undefined; }
}

export function defaultAnswer(call: ICall): IAnswer {
	if (call.url.includes('get-my-ip')) {
		return {status: 200, body: {success: true, message: 'ok', information: {ip: '203.0.113.9', city: 'Kolkata', region: 'WB', country: 'IN'}}};
	}
	if (call.method === 'GET') {
		// B1 compares the property name with `location.host` (port included).
		return {status: 200, body: {
			success: true, message: 'ok',
			property: {name: window.location.host, _id: TOKEN, verified: true, status: 'active'},
			data: {name: window.location.host, _id: TOKEN, token: TOKEN, verified: true, status: 'active'},
		}};
	}
	return {status: 202, body: {success: true, message: 'Accepted', data: {accepted: 1, rejected: [], warnings: []}}};
}

export function installNetwork(): void {
	window.fetch = vi.fn(async (input: any, init: any = {}): Promise<Response> => {
		const call: ICall = {
			via: 'fetch', url: String(input), method: init.method || 'GET',
			body: parse(init.body), raw: init.body, keepalive: init.keepalive,
		};
		net.calls.push(call);
		const answer = (net.responder ?? defaultAnswer)(call);
		if (answer === 'network-error') throw new TypeError('Failed to fetch');
		if (answer === 'hang') return new Promise<Response>((): void => {});
		return new Response(JSON.stringify(answer.body), {status: answer.status, headers: {'Content-Type': 'application/json'}});
	}) as any;

	Object.defineProperty(window.navigator, 'sendBeacon', {
		configurable: true,
		value: vi.fn((url: string, data: unknown): boolean => {
			net.calls.push({via: 'beacon', url: String(url), method: 'POST', body: parse(data), raw: data});
			return net.beaconAccepts;
		}),
	});
}

/** Every piece of module state back to a fresh page load, and empty storage. */
export function resetSdk(): void {
	cancelPendingPageViewB1();
	cancelPendingPageViewB2();
	resetQueueForTests();
	resetLifecycleForTests();
	resetConfigForTests();
	resetTrackingForTests();
	resetB2SessionForTests();
	resetSessionStateForTests();
	resetUserStateForTests();
	resetNavigationForTests();
	resetJourneyForTests();
	resetErrorDedupe();
	resetLocalStoreFallback();
	resetSessionStoreFallback();
	localStorage.clear();
	sessionStorage.clear();
	net.calls = [];
	net.responder = null;
	net.beaconAccepts = true;
}

export const posts = (url?: string): ICall[] =>
	net.calls.filter((c: ICall) => c.method === 'POST' && (!url || c.url === url));

/** The items in a request, whether it was sent single or batched. */
export function itemsOf(call: ICall, key: 'events' | 'pageViews' | 'items'): any[] {
	return Array.isArray(call.body?.[key]) ? call.body[key] : [call.body];
}

export const allItems = (url: string, key: 'events' | 'pageViews' | 'items'): any[] =>
	posts(url).flatMap((c: ICall) => itemsOf(c, key));

export const sleep = (ms: number): Promise<void> => new Promise(r => setTimeout(r, ms));

/** Moves the page without a reload; restored by `restoreUrl`. */
const ORIGINAL_URL: string = window.location.href;
export function goTo(path: string, title?: string): void {
	window.history.replaceState(null, '', path);
	if (title !== undefined) document.title = title;
}
export function restoreUrl(): void {
	window.history.replaceState(null, '', ORIGINAL_URL);
}

/** The timers the specs fake. Response bodies are read by the browser, not by timers. */
export const FAKED: Array<'setTimeout' | 'clearTimeout' | 'Date'> = ['setTimeout', 'clearTimeout', 'Date'];

export function useFakeTime(): void {
	vi.useFakeTimers({toFake: FAKED});
}

/**
 * Fake timers do not advance the browser's own work, such as reading a
 * `Response` body, so B1's callbacks (which run after `response.json()`) need
 * a moment of real time. Only call this with no fake timer pending.
 */
export async function settleIo(ms: number = 60): Promise<void> {
	const fake: boolean = vi.isFakeTimers();
	if (fake) vi.useRealTimers();
	await sleep(ms);
	if (fake) useFakeTime();
}
