/**
 * A fresh random id: `crypto.randomUUID()` where the browser has it (secure
 * contexts in every current browser), else the pre-0.12.0 form. Only **new**
 * ids use this — an id already in storage is always kept, so a visitor is the
 * same visitor after the upgrade.
 */
export function generateId(fallback: () => string = legacyId): string {
	try {
		const c: Crypto | undefined = (globalThis as {crypto?: Crypto}).crypto;
		if (c && typeof c.randomUUID === 'function') return c.randomUUID();
	} catch {
		/* fall through */
	}
	return fallback();
}

function legacyId(): string {
	return (Date.now() + Math.random()).toString(36);
}

export function generateUserId(): string {
	return generateId();
}
