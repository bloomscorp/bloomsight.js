/**
 * Start-up: `init()`, `setTrackingEnabled()`, and the calls held until a
 * backend has started. Kept apart from src/index.ts so it has a test seam
 * without one appearing in the package's public surface.
 */
import {initPlatform} from "./platform/platform";
import {initUser} from "./user/user";
import {initSession} from "./session/session";
import {cancelPendingPageViewB1} from "./event/page-view-event";
import {IConfig} from "./configuration/interface/config";
import {config, initConfig, isConfiguredProperly, isDevelopmentMode} from "./configuration/configuration";
import {isTrackingEnabled, setTrackingFlag} from "./configuration/tracking";
import {validateProperty} from "./property/property";
import {isBrowser, resolveHost} from "./utils/browser-api";
import {cancelPendingPageViewB2, clearQueue, initB2} from "./b2";
import {isBloomsAiTarget} from "./b2/config";
import {debugLog} from "./b2/error";

// ── start-up state ────────────────────────────────────────────────────────────

/** A backend has been started; calls go straight to it. */
let isStarted: boolean = false;
/** `init()` ran while tracking was off; the backend starts when it is turned on. */
let isStartDeferred: boolean = false;
/** The config of the last `init()` that did anything, to make repeats no-ops. */
let lastAppConfig: IConfig | null = null;

/**
 * Calls made before `init()` — before the target is even known. Before 0.12.0
 * they were dropped (B2) or failed with a console error (B1). They are now
 * held, oldest dropped past the limit, and run once a backend starts, each
 * keeping the time and page it was made on.
 */
const MAX_HELD_CALLS: number = 50;
const heldCalls: Array<() => void> = [];

export function whenStarted(call: () => void): void {
	if (isStarted) {
		call();
		return;
	}
	heldCalls.push(call);
	if (heldCalls.length > MAX_HELD_CALLS) heldCalls.shift();
}

function runHeldCalls(): void {
	for (const call of heldCalls.splice(0)) {
		try {
			call();
		} catch (error) {
			console.error('bloomsight.js:', error);
		}
	}
}

/**
 * `onSettled` runs once the property check has answered (or failed). B1 makes
 * the visitor id only then, so calls held from before `init()` wait for it —
 * sent any earlier, a new visitor's first event would carry an empty `userId`,
 * which the standalone server rejects.
 */
function initB1(onSettled: () => void): void {
	// The property check below is async. Whatever `stopAll` is when it lands —
	// the site's own `stopAll: true`, or B1's bot latch — is kept: before
	// 0.12.0 a valid property reset it to false.
	const startedConfig: IConfig = config;

	validateProperty(config.propertyToken, resolveHost())
		.then((isValid: boolean): void => {

			if (!isValid) {
				console.error(`bloomsight.js: propertyToken is not valid for ${resolveHost()}`);
				startedConfig.stopAll = true;
			} else {
				startedConfig.stopAll = startedConfig.stopAll === true;
			}

			initPlatform();
			initUser();
			initSession();
			onSettled();
		})
		.catch((error: string): void => {
			console.error(error)
			onSettled();
		})
}

function startBackend(): void {
	isStarted = true;
	if (isBloomsAiTarget()) {
		initB2();
		runHeldCalls();
	} else {
		initB1(runHeldCalls);
	}
}

function isSameConfig(a: IConfig, b: IConfig): boolean {
	const keys: string[] = Array.from(new Set([...Object.keys(a), ...Object.keys(b)]));
	return keys.every((key: string): boolean => (a as any)[key] === (b as any)[key]);
}

/**
 * Safe to call more than once. A repeat with the same settings does nothing;
 * one with different settings applies them, but the once-per-page work —
 * activity listeners, the tab count, the visitor id — is never repeated.
 */
export function init(appConfig: IConfig): void {

	if (!isBrowser()) return;

	if (!isConfiguredProperly(appConfig)) {
		console.error('bloomsight.js: propertyToken, isDevelopmentMode are mandatory parameters');
		return;
	}

	if (lastAppConfig && isSameConfig(lastAppConfig, appConfig)) {
		if (isDevelopmentMode()) console.log('bloomsight.js: init() was already called with these settings');
		return;
	}
	lastAppConfig = {...appConfig};

	initConfig(appConfig);

	if (!isTrackingEnabled()) {
		isStartDeferred = true;
		debugLog('tracking is turned off (setTrackingEnabled); starting when it is turned on');
		return;
	}

	startBackend();
}

/**
 * The visitor's consent / opt-out switch. Off: nothing is recorded or sent,
 * anything waiting is discarded, and an `init()` made while off does not touch
 * storage or the network until tracking is turned on. Callable before or after
 * `init()`. Not persisted — call it on each page load. Email is not affected.
 */
export function setTrackingEnabled(enabled: boolean): void {
	if (!isBrowser()) return;

	setTrackingFlag(enabled === true);

	if (enabled !== true) {
		heldCalls.length = 0;
		cancelPendingPageViewB1();
		cancelPendingPageViewB2();
		clearQueue();
		return;
	}

	if (isStartDeferred) {
		isStartDeferred = false;
		startBackend();
	}
}

/** Test seam: start-up state is module state. */
export function resetLifecycleForTests(): void {
	isStarted = false;
	isStartDeferred = false;
	lastAppConfig = null;
	heldCalls.length = 0;
}
