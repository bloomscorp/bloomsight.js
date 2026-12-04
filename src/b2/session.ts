/**
 * B2 session id.
 *
 * B1 only ever had an `isNewSession` boolean, so two visits from one person
 * could not be told apart after the fact. blooms.ai stores a real `sessionId`
 * on every row, so B2 generates and carries one.
 *
 * **It follows B1's 30-minute inactivity session (0.12.0).** Before, the id
 * lived for as long as the tab did, so a tab left open overnight sent the next
 * morning's events under yesterday's session while B1's own bookkeeping —
 * which drives `newSession` — had long since started a new one. Now:
 *
 *   • a new id is made exactly when B1's session resets (src/session/session.ts
 *     calls `rotateB2Session` from `resetSession`), including the expiry check
 *     made just before an event or page view is stamped
 *   • B1's session is shared by every tab (localStorage), so the id is too:
 *     the current one is kept in `bs2-session-shared`, which a tab opened
 *     during a live session adopts, and which every tab re-reads before
 *     stamping, so a reset made in one tab reaches the others
 *
 * `bs2-session-id` (sessionStorage, per tab) is still written. A tab open
 * across the upgrade, before any shared id exists, keeps the id it had and
 * becomes the shared one.
 */
import {retrieveFromSessionStore, storeInSessionStore} from '../utils/session-storage';
import {retrieveFromLocalStore, storeInLocalStore} from '../utils/local-storage';
import {generateId} from '../utils/helper';
import {refreshSessionIfExpired} from '../session/session';

const B2_SESSION_ID_KEY: string = 'bs2-session-id';
const B2_SHARED_SESSION_ID_KEY: string = 'bs2-session-shared';

let activeSessionId: string = '';

function legacySessionId(): string {
	return `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`;
}

function generateSessionId(): string {
	return generateId(legacySessionId);
}

function adopt(sessionId: string): void {
	activeSessionId = sessionId;
	storeInSessionStore(B2_SESSION_ID_KEY, sessionId);
	storeInLocalStore(B2_SHARED_SESSION_ID_KEY, sessionId);
}

/** B1's session just reset: this is a new session. */
export function rotateB2Session(): void {
	adopt(generateSessionId());
}

export function initB2Session(): void {
	// Already set during this page load — by an earlier init, or by a reset
	// that `initSession()` made just before this ran.
	if (activeSessionId) return;

	adopt(
		retrieveFromLocalStore(B2_SHARED_SESSION_ID_KEY)
		|| retrieveFromSessionStore(B2_SESSION_ID_KEY)
		|| generateSessionId()
	);
}

export function resolveSessionId(): string {
	// An expired session is reset (and the id rotated) before it is used.
	refreshSessionIfExpired();

	// Another tab may have started the next session since this one last looked.
	const shared: string = retrieveFromLocalStore(B2_SHARED_SESSION_ID_KEY);
	if (shared && shared !== activeSessionId) {
		activeSessionId = shared;
		storeInSessionStore(B2_SESSION_ID_KEY, shared);
	}

	if (!activeSessionId) initB2Session();
	return activeSessionId;
}

/** Test seam. */
export function resetB2SessionForTests(): void {
	activeSessionId = '';
}
