import {expect, test} from 'vitest';

/**
 * `pageView` and `setTrackingEnabled` are generic names. A script-tag site
 * that already has a global of that name keeps it: the UMD bundle defines its
 * own only where the name is free. The six older globals are unchanged.
 */
test("a site's own global of the same name is left alone", async (): Promise<void> => {
	const mine = (): string => 'the site\'s own';
	(window as any).pageView = mine;
	const sdk = await import('../../src/index');
	expect((window as any).pageView).toBe(mine);
	expect((window as any).setTrackingEnabled).toBe(sdk.setTrackingEnabled);
	expect((window as any).init).toBe(sdk.init);
});
