/**
 * B2 page views — blooms.ai `POST /api/bloomsight/ingest/pageview`
 * (blooms.ai documentation/bloomsight/page-views.md §3–§4).
 *
 * Before 0.12.0 `pageViewObserver()` was a no-op under `target: 'blooms-ai'`,
 * because blooms.ai had no page-view endpoint, so a migrated site lost every
 * page view. Now it records them, with the same 2-second dwell and the same
 * `newUser` / `returningUser` / `newSession` / `debounce` meanings as B1, using
 * the same storage keys — so a site that migrates mid-session carries on.
 *
 * What B2 sends that B1 does not: the full `url` (B1 sends the path only, as
 * `url`), `path`, `occurredAt`, `sessionId`, and `referrer` that is actually
 * filled in. What it does not send: IP and location — blooms.ai derives both
 * from the request.
 */
import {config, isProperConfigProvided, resolvePropertyToken} from '../configuration/configuration';
import {isDesktopModeEnabled, resolveBrowser, resolveBrowserVersion, resolveDevice, resolveOS} from '../platform/platform';
import {isBot} from '../utils/bot-handler';
import {resolveUserId} from '../user/user';
import {resolveUTMData} from '../utils/utm-resolver';
import {IUTMData} from '../event/interface/utm-data';
import {INavigation, remainingDwell, resolveViewTitle} from '../event/navigation';
import {claimDebounce, claimFirstVisitFlags, recordPageViewSent, resolvePageViewCount} from '../event/page-view-event';
import {isTrackingEnabled} from '../configuration/tracking';
import {resolveSessionId} from './session';
import {enqueue} from './queue';
import {debugLog, reportError} from './error';
import {beginView, journeyPageViewFields} from './journey';

export interface IB2PageViewPayload {
	property: string;
	url: string;
	path: string;
	title: string;
	referrer: string;
	utmSource: string;
	utmMedium: string;
	utmCampaign: string;
	utmTerm: string;
	utmContent: string;
	userId: string;
	sessionId: string;
	occurredAt: string;
	newUser: boolean;
	returningUser: boolean;
	newSession: boolean;
	debounce: boolean;
	browserName: string;
	browserVersion: string;
	osName: string;
	deviceType: string;
	isDesktopModeEnabled: boolean;
	/** 👣 Only when the website collects journeys (0.13.0). */
	viewId?: string;
	tabId?: string;
	openerTabId?: string;
	openerViewId?: string;
	navType?: string;
	consent?: string;
}

let pendingPageView: ReturnType<typeof setTimeout> | null = null;

export function cancelPendingPageViewB2(): void {
	if (pendingPageView !== null) clearTimeout(pendingPageView);
	pendingPageView = null;
}

function shouldSendPageView(): boolean {

	if (!isProperConfigProvided) {
		reportError({code: 'NOT_CONFIGURED', message: 'propertyToken and isDevelopmentMode are mandatory parameters'});
		return false;
	}

	if (!isTrackingEnabled()) {
		debugLog('skipping page view — tracking is turned off (setTrackingEnabled)');
		return false;
	}

	// Skipped, not latched — the same as B2 events.
	if (isBot()) {
		debugLog('skipping page view — the user agent looks like a bot');
		return false;
	}

	if (config?.stopAll || config?.stopPageViewEvent) {
		debugLog('skipping page view — tracking is disabled by configuration');
		return false;
	}

	return true;
}

export function buildPageViewPayload(navigation: INavigation): IB2PageViewPayload {
	// First: an expired session is reset here, which clears the session's
	// event list and debounce mark that the flags below are read from.
	const sessionId: string = resolveSessionId();
	const count: number = resolvePageViewCount(navigation.href);
	const flags = claimFirstVisitFlags();
	const utm: IUTMData = resolveUTMData(navigation.href);

	const payload: IB2PageViewPayload = {
		property: resolvePropertyToken(),
		url: navigation.url,
		path: navigation.path,
		title: resolveViewTitle(navigation) || '',
		referrer: navigation.referrer || '',
		utmSource: utm.utmSource,
		utmMedium: utm.utmMedium,
		utmCampaign: utm.utmCampaign,
		utmTerm: utm.utmTerm,
		utmContent: utm.utmContent,
		userId: resolveUserId(),
		sessionId,
		occurredAt: new Date(navigation.at).toISOString(),
		newUser: flags.newUser === true,
		returningUser: flags.returningUser === true,
		newSession: flags.newSession === true,
		debounce: claimDebounce(count),
		browserName: resolveBrowser(),
		browserVersion: resolveBrowserVersion(),
		osName: resolveOS(),
		deviceType: resolveDevice(),
		isDesktopModeEnabled: isDesktopModeEnabled(),
	};

	Object.assign(payload, journeyPageViewFields(navigation));
	recordPageViewSent(navigation.href, count);
	return payload;
}

/** One view, now: `pageView()`, and the observer once its dwell is over. */
export function recordPageViewB2(navigation: INavigation): void {
	if (!shouldSendPageView()) return;

	if (config?.logOnly) {
		debugLog('logOnly: would have sent page view', navigation.url);
		return;
	}

	const payload: IB2PageViewPayload = buildPageViewPayload(navigation);
	debugLog('page view payload', payload);
	enqueue('pageview', payload as unknown as {property: string});
}

/**
 * Records the page once the visitor has stayed 2 seconds on it. A newer
 * navigation cancels a view still waiting.
 */
export function pageViewObserverB2(navigation: INavigation): void {
	cancelPendingPageViewB2();
	beginView(navigation);
	pendingPageView = setTimeout((): void => {
		pendingPageView = null;
		recordPageViewB2(navigation);
	}, remainingDwell(navigation));
}
