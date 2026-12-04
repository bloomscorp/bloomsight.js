import {afterEach, beforeAll, beforeEach, describe, expect, test, vi} from 'vitest';
import {allItems, B2_EVENT, installNetwork, net, resetSdk, settleIo, TOKEN} from '../support/harness';
import * as sdk from '../../src/index';
import {resetB2SessionForTests} from '../../src/b2/session';
import {resetSessionStateForTests} from '../../src/session/session';
import {resetUserStateForTests} from '../../src/user/user';
import {resetLifecycleForTests} from '../../src/lifecycle';
import {generateId} from '../../src/utils/helper';

/**
 * The B2 session id follows B1's 30-minute inactivity session (0.12.0).
 * Before, it lived as long as the tab, never expired, and disagreed with the
 * `newSession` flag sent beside it.
 */

const UUID: RegExp = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;
const B2 = {propertyToken: TOKEN, isDevelopmentMode: false, target: 'blooms-ai' as const};

beforeAll((): void => installNetwork());
beforeEach((): void => resetSdk());
afterEach((): void => vi.restoreAllMocks());

async function start(): Promise<void> {
	sdk.init({...B2});
	await settleIo();
	net.calls = [];
}

async function fire(token: string): Promise<any> {
	net.calls = [];
	sdk.resolveSimpleEvent(token);
	await settleIo();
	return allItems(B2_EVENT, 'events')[0];
}

/** A fresh page load in the same tab (sessionStorage kept) or a new tab (cleared). */
function reload(options: {newTab?: boolean} = {}): void {
	resetLifecycleForTests();
	resetB2SessionForTests();
	resetSessionStateForTests();
	resetUserStateForTests();
	if (options.newTab) sessionStorage.clear();
}

const expireSession = (): void => {
	localStorage.setItem('bs-session-end', JSON.stringify(Date.now() - 1000));
};

describe('B2 session id', (): void => {

	test('is a UUID, stored under bs2-session-id, and the same for every event in the session', async (): Promise<void> => {
		await start();
		const a = await fire('e1');
		const b = await fire('e2');
		expect(a.sessionId).toMatch(UUID);
		expect(b.sessionId).toBe(a.sessionId);
		expect(sessionStorage.getItem('bs2-session-id')).toBe(a.sessionId);
	});

	test('rotates when the 30-minute session runs out, with newSession on the next event', async (): Promise<void> => {
		await start();
		const before = await fire('e1');
		await fire('e2');
		expireSession();
		const after = await fire('e2');

		expect(after.sessionId).not.toBe(before.sessionId);
		expect(after.sessionId).toMatch(UUID);
		expect(after.newSession).toBe(true);          // B1's flag agrees: e2 is new in this session
		expect(Number(localStorage.getItem('bs-session-end'))).toBeGreaterThan(Date.now());
	});

	test('a page load after the session ran out starts a new id, even with one in sessionStorage', async (): Promise<void> => {
		await start();
		const before = await fire('e1');
		reload();
		expireSession();
		await start();
		const after = await fire('e1');
		expect(after.sessionId).not.toBe(before.sessionId);
	});

	test('a reload inside the session keeps the id', async (): Promise<void> => {
		await start();
		const before = await fire('e1');
		reload();
		await start();
		expect((await fire('e1')).sessionId).toBe(before.sessionId);
	});

	test('an id stored by 0.11 (per tab, no shared id yet) is kept across the upgrade', async (): Promise<void> => {
		localStorage.setItem('bs-session-end', JSON.stringify(Date.now() + 10 * 60 * 1000));
		localStorage.setItem('bs-user-token', 'lx9k2.abc');
		sessionStorage.setItem('bs2-session-id', 'lx9k2-oldtab01');
		sessionStorage.setItem('bs-tab-tracked', 'true');
		localStorage.setItem('bs-active-tabs-count', '1');
		await start();
		const event = await fire('e1');
		expect(event.sessionId).toBe('lx9k2-oldtab01');
		expect(event.userId).toBe('lx9k2.abc');      // visitor ids survive the upgrade too
		expect(localStorage.getItem('bs2-session-shared')).toBe('lx9k2-oldtab01');
	});

	test('a new tab opened during the session joins it, as B1\'s session does', async (): Promise<void> => {
		await start();
		const first = await fire('e1');
		reload({newTab: true});
		await start();
		expect((await fire('e1')).sessionId).toBe(first.sessionId);
	});

	test('a new session started in another tab reaches this one', async (): Promise<void> => {
		await start();
		await fire('e1');
		localStorage.setItem('bs2-session-shared', 'started-in-another-tab');
		expect((await fire('e1')).sessionId).toBe('started-in-another-tab');
		expect(sessionStorage.getItem('bs2-session-id')).toBe('started-in-another-tab');
	});
});

describe('new ids', (): void => {

	test('a new visitor id is a UUID; an existing one is kept as is', async (): Promise<void> => {
		await start();
		expect(localStorage.getItem('bs-user-token')).toMatch(UUID);
	});

	test('without crypto.randomUUID (plain HTTP), the old form is used', (): void => {
		const original = crypto.randomUUID;
		Object.defineProperty(crypto, 'randomUUID', {value: undefined, configurable: true});
		try {
			const id: string = generateId();
			expect(id).not.toMatch(UUID);
			expect(id.length).toBeGreaterThan(5);
			expect(generateId((): string => 'fallback')).toBe('fallback');
		} finally {
			Object.defineProperty(crypto, 'randomUUID', {value: original, configurable: true, writable: true});
		}
	});
});
