import {createSafeStore, ISafeStore} from "./safe-storage";

// Every access is guarded (src/utils/safe-storage.ts): a blocked
// sessionStorage degrades to memory instead of throwing into the host page.
const store: ISafeStore = createSafeStore('sessionStorage');

export function storeInSessionStore(key: string, value: string): void {
	store.set(key, value);
}

export function retrieveFromSessionStore(key: string): string {
	return store.get(key);
}

export function hasKeyInSessionStore(key: string): boolean {
	return store.has(key);
}

export function removeKeyFromSessionStore(key: string) {
	// Before 0.12.0 this checked the key in *localStorage*, so it removed
	// nothing unless both stores happened to hold the same key.
	if (!hasKeyInSessionStore(key)) return;
	store.remove(key);
}

export function clearSessionStore(): void {
	store.clear();
}

/** Test seam: the in-memory fallback is module state. */
export function resetSessionStoreFallback(): void {
	store.resetMemory();
}
