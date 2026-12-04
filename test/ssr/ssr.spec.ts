import {afterAll, beforeAll, describe, expect, test, vi} from 'vitest';

/**
 * Runs in plain Node (the `ssr` project in vitest.workspace.ts): no `window`,
 * no `document`, no storage, the way Angular Universal or Next.js load the
 * package on the server.
 *
 * Before 0.12.0, importing was fine but calling was not: `resolveDevice()`
 * called `window.matchMedia` on a `{}` stand-in, `isDesktopModeEnabled()` read
 * `window.screen` from it, and `initSession()` called `{}.addEventListener`.
 * Every public function must now be a quiet no-op here — and, above all, must
 * never send anything: Node 18+ has a global `fetch`, so a missing guard would
 * be a real request from the server.
 */

const requests: string[] = [];
const realFetch = globalThis.fetch;

beforeAll((): void => {
	globalThis.fetch = vi.fn(async (input: any): Promise<Response> => {
		requests.push(String(input));
		throw new Error('a request was made during server-side rendering');
	}) as any;
});

afterAll((): void => {
	globalThis.fetch = realFetch;
});

describe('on the server', (): void => {

	test('there really is no window here', (): void => {
		expect(typeof window).toBe('undefined');
		expect(typeof document).toBe('undefined');
	});

	test('the package imports', async (): Promise<void> => {
		const sdk = await import('../../src/index');
		expect(typeof sdk.init).toBe('function');
		expect(typeof sdk.pageView).toBe('function');
		expect(typeof sdk.setTrackingEnabled).toBe('function');
	});

	test('every public function is a no-op that neither throws nor sends', async (): Promise<void> => {
		const sdk = await import('../../src/index');
		const token: string = '65d72f0b5e990c6028790156';

		expect((): void => {
			sdk.setTrackingEnabled(false);
			sdk.setTrackingEnabled(true);
			sdk.init({propertyToken: token, isDevelopmentMode: false});
			sdk.init({propertyToken: token, isDevelopmentMode: false, target: 'blooms-ai'});
			sdk.resolveSimpleEvent('65d735b122354c8ba6a489c2');
			sdk.resolveSimpleEvent('65d735b122354c8ba6a489c2', 'label');
			sdk.resolveDataEvent('65d735b122354c8ba6a489c2', {plan: 'pro'});
			sdk.pageViewObserver();
			sdk.pageView();
			sdk.pageView({path: '/checkout', title: 'Checkout'});
			sdk.configureEmail({target: 'blooms-ai'});
			sdk.sendEmail('GMAIL', 'e', 't', 'o', new FormData(), (): void => {}, (): void => {});
		}).not.toThrow();

		await new Promise(r => setTimeout(r, 2300));
		expect(requests).toEqual([]);
	}, 10000);

	test('the platform helpers used directly do not touch window', async (): Promise<void> => {
		const platform = await import('../../src/platform/platform');
		expect((): void => {
			platform.initPlatform();
			platform.resolveDevice();
			platform.resolveOS();
			platform.resolveBrowser();
			platform.isDesktopModeEnabled();
			platform.isWebView();
		}).not.toThrow();
		expect(platform.isDesktopModeEnabled()).toBe(false);
	});

	test('the core modules used directly do not throw either', async (): Promise<void> => {
		const session = await import('../../src/session/session');
		const user = await import('../../src/user/user');
		const local = await import('../../src/utils/local-storage');
		const sessionStore = await import('../../src/utils/session-storage');
		const bot = await import('../../src/utils/bot-handler');
		const dom = await import('../../src/dom');
		expect((): void => {
			session.initSession();
			session.refreshSessionIfExpired();
			user.initUser();
			local.storeInLocalStore('k', 'v');
			sessionStore.storeInSessionStore('k', 'v');
			bot.isBot();
			dom.resolveDOM('#x', (): void => {});
		}).not.toThrow();
		expect(local.retrieveFromLocalStore('k')).toBe('');
		expect(requests).toEqual([]);
	});
});
