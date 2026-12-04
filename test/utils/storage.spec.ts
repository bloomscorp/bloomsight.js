import {afterEach, beforeAll, beforeEach, describe, expect, test, vi} from 'vitest';
import {allItems, B2_EVENT, installNetwork, resetSdk, settleIo, TOKEN} from '../support/harness';
import * as sdk from '../../src/index';
import {retrieveFromLocalStore, storeInLocalStore, hasKeyInLocalStore, removeKeyFromLocalStore} from '../../src/utils/local-storage';
import {retrieveFromSessionStore, storeInSessionStore} from '../../src/utils/session-storage';
import {retrieveEventList} from '../../src/event/event';

/**
 * Storage that throws (0.12.0). Safari private mode, sandboxed iframes, blocked
 * site data and a full quota all make Web Storage throw; before, every access
 * was unguarded, and so was `JSON.parse` of `bs-event-list`.
 */

beforeAll((): void => installNetwork());
beforeEach((): void => resetSdk());
afterEach((): void => vi.restoreAllMocks());

const breakStorage = (...methods: Array<'getItem' | 'setItem' | 'removeItem'>): void => {
	for (const m of methods) {
		vi.spyOn(Storage.prototype, m).mockImplementation((): never => {
			throw new DOMException('The operation is insecure.', 'SecurityError');
		});
	}
};

describe('when Web Storage throws', (): void => {

	test('nothing throws, and values written are read back from memory', (): void => {
		breakStorage('getItem', 'setItem', 'removeItem');
		expect((): void => {
			storeInLocalStore('bs-user-token', 'abc');
			storeInSessionStore('bs2-session-id', 'sid');
		}).not.toThrow();
		expect(retrieveFromLocalStore('bs-user-token')).toBe('abc');
		expect(retrieveFromSessionStore('bs2-session-id')).toBe('sid');
		expect(hasKeyInLocalStore('bs-user-token')).toBe(true);
		removeKeyFromLocalStore('bs-user-token');
		expect(retrieveFromLocalStore('bs-user-token')).toBe('');
	});

	test('a full quota (setItem only) falls back for that key, and real storage is still read', (): void => {
		localStorage.setItem('written-before', 'real');
		breakStorage('setItem');
		storeInLocalStore('bs-event-list', '["x"]');
		expect(retrieveFromLocalStore('bs-event-list')).toBe('["x"]');
		expect(retrieveFromLocalStore('written-before')).toBe('real');
	});

	test('a key written successfully is never masked by memory (another tab removed it)', (): void => {
		storeInLocalStore('bs-debounce-tracked', 'true');
		localStorage.removeItem('bs-debounce-tracked');
		expect(retrieveFromLocalStore('bs-debounce-tracked')).toBe('');
	});

	test('window.localStorage itself throwing on access is survived', (): void => {
		const own = Object.getOwnPropertyDescriptor(window, 'localStorage');
		Object.defineProperty(window, 'localStorage', {configurable: true, get(): never { throw new DOMException('denied', 'SecurityError'); }});
		try {
			expect((): void => storeInLocalStore('k', 'v')).not.toThrow();
			expect(retrieveFromLocalStore('k')).toBe('v');
		} finally {
			if (own) Object.defineProperty(window, 'localStorage', own);
			else delete (window as any).localStorage;
		}
	});

	test('the SDK still sends an event', async (): Promise<void> => {
		breakStorage('getItem', 'setItem', 'removeItem');
		sdk.init({propertyToken: TOKEN, isDevelopmentMode: false, target: 'blooms-ai'});
		await settleIo();
		sdk.resolveSimpleEvent('e1');
		sdk.pageView();
		await settleIo();
		const [event] = allItems(B2_EVENT, 'events');
		expect(event.eventToken).toBe('e1');
		expect(event.userId).toBeTruthy();
		expect(event.sessionId).toBeTruthy();
	});
});

describe('an unreadable bs-event-list', (): void => {

	for (const garbage of ['{not json', '"a string"', '{"an":"object"}', '[1, null, "ok"]']) {
		test(`${garbage} reads as a list of strings, without throwing`, (): void => {
			localStorage.setItem('bs-event-list', garbage);
			expect((): string[] => retrieveEventList()).not.toThrow();
			const list: string[] = retrieveEventList();
			expect(Array.isArray(list)).toBe(true);
			expect(list.every(i => typeof i === 'string')).toBe(true);
		});
	}

	test('events keep flowing, and the first one counts as new', async (): Promise<void> => {
		sdk.init({propertyToken: TOKEN, isDevelopmentMode: false, target: 'blooms-ai'});
		await settleIo();
		localStorage.setItem('bs-event-list', '{corrupt');
		sdk.resolveSimpleEvent('e1');
		await settleIo();
		expect(allItems(B2_EVENT, 'events')[0]).toMatchObject({eventToken: 'e1', newSession: true});
		expect(JSON.parse(localStorage.getItem('bs-event-list')!)).toEqual(['e1']);
	});
});
