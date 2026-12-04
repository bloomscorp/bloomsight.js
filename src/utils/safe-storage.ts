/**
 * Web Storage that never throws.
 *
 * `localStorage` / `sessionStorage` can throw on *access*, not only on write:
 * Safari private mode (older), a sandboxed iframe, a browser with site data
 * blocked, or a full quota all raise a `SecurityError` / `QuotaExceededError`.
 * Before 0.12.0 every read and write here was unguarded, so any of those took
 * the whole SDK down — and with it, often, the host page's own click handler.
 *
 * Each store falls back to an in-memory map **only for the keys it could not
 * write**. A key that was written successfully is always read back from real
 * storage, so a change made by another tab (the session code shares
 * `bs-active-tabs-count` and `bs-debounce-tracked` across tabs) is never masked
 * by a stale in-memory copy.
 *
 * The keys themselves are unchanged — visitor ids written by every earlier
 * version are read exactly as before.
 */
import {isBrowser} from './browser-api';

export interface ISafeStore {
	get(key: string): string;
	set(key: string, value: string): void;
	has(key: string): boolean;
	remove(key: string): void;
	clear(): void;
	/** Test seam. */
	resetMemory(): void;
}

export function createSafeStore(kind: 'localStorage' | 'sessionStorage'): ISafeStore {

	const memory: Map<string, string> = new Map<string, string>();

	function storage(): Storage | null {
		if (!isBrowser()) return null;
		try {
			return window[kind] || null;
		} catch {
			return null;
		}
	}

	function readReal(key: string): string | null | undefined {
		try {
			const s: Storage | null = storage();
			// `undefined` = storage unusable; `null` = usable, key absent.
			return s ? s.getItem(key) : undefined;
		} catch {
			return undefined;
		}
	}

	return {
		get(key: string): string {
			if (!isBrowser()) return '';
			const real: string | null | undefined = readReal(key);
			if (typeof real === 'string') return real;
			return memory.get(key) ?? '';
		},

		set(key: string, value: string): void {
			if (!isBrowser()) return;
			try {
				const s: Storage | null = storage();
				if (!s) throw new Error('storage unavailable');
				s.setItem(key, value);
				memory.delete(key);
			} catch {
				memory.set(key, value);
			}
		},

		has(key: string): boolean {
			if (!isBrowser()) return false;
			const real: string | null | undefined = readReal(key);
			if (typeof real === 'string') return true;
			return memory.has(key);
		},

		remove(key: string): void {
			if (!isBrowser()) return;
			memory.delete(key);
			try {
				storage()?.removeItem(key);
			} catch {
				/* nothing to remove from */
			}
		},

		clear(): void {
			if (!isBrowser()) return;
			memory.clear();
			try {
				storage()?.clear();
			} catch {
				/* nothing to clear */
			}
		},

		resetMemory(): void {
			memory.clear();
		},
	};
}
