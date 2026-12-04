/**
 * The visitor-level on/off switch behind `setTrackingEnabled()` — for consent
 * banners and opt-outs.
 *
 * Separate from `IConfig.stopAll` on purpose: `stopAll` is the site's own
 * setting (and B1's property check writes to it), while this is the visitor's
 * choice, made at any time, before or after `init()`. Neither overrides the
 * other: tracking happens only when both allow it.
 *
 * Not persisted. A site keeps the visitor's choice in its own consent store
 * and calls `setTrackingEnabled()` on every page load, before `init()`.
 */
let trackingEnabled: boolean = true;

export function isTrackingEnabled(): boolean {
	return trackingEnabled;
}

export function setTrackingFlag(enabled: boolean): void {
	trackingEnabled = enabled === true;
}

/** Test seam. */
export function resetTrackingForTests(): void {
	trackingEnabled = true;
}
