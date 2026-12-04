import {createSafeStore, ISafeStore} from "./safe-storage";

// Every access is guarded (src/utils/safe-storage.ts): a blocked or full
// localStorage degrades to memory instead of throwing into the host page.
const store: ISafeStore = createSafeStore('localStorage');

export function storeInLocalStore(key: string, value: string): void {
	store.set(key, value);
}

export function retrieveFromLocalStore(key: string): string {
	return store.get(key);
}

export function hasKeyInLocalStore(key: string): boolean {
	return store.has(key);
}

export function removeKeyFromLocalStore(key: string) {
	if (!hasKeyInLocalStore(key)) return;
	store.remove(key);
}

export function clearLocalStore(): void {
	store.clear();
}

/** Test seam: the in-memory fallback is module state. */
export function resetLocalStoreFallback(): void {
	store.resetMemory();
}
