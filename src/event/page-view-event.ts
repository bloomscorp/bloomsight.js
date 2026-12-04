import {config, isDevelopmentMode, isProperConfigProvided, resolvePropertyToken} from "../configuration/configuration";
import {initLocation, resolveCity, resolveCountry, resolveIPAddress, resolveRegion} from "../location/location";
import {isDesktopModeEnabled, resolveBrowser, resolveBrowserVersion, resolveDevice, resolveOS} from "../platform/platform";
import {IPageViewEventPayload} from "./interface/page-view-event-payload";
import {IUTMData} from "./interface/utm-data";
import {logPageViewEvent} from "../transmission/page-view-event-transmission";
import {ITransmissionResponse} from "../transmission/interface/transmission-response";
import {retrieveFromSessionStore, storeInSessionStore} from "../utils/session-storage";
import {resolveUTMData} from "../utils/utm-resolver";
import {isBot} from "../utils/bot-handler";
import {isNewUser, resolveUserId} from "../user/user";
import {retrieveEventList, storeEventList} from "./event";
import {resolveActiveUrl, resolveDocumentReferrer, resolveDocumentTitle, resolveSegmentUrl} from "../utils/browser-api";
import {retrieveFromLocalStore, storeInLocalStore} from "../utils/local-storage";
import {retrieveSessionActiveTabsCount, SESSION_DEBOUNCE_TRACKER_KEY} from "../session/session";
import {captureNavigation, INavigation, remainingDwell, resolveViewTitle} from "./navigation";
import {isTrackingEnabled} from "../configuration/tracking";

// The URL of the last page view sent from this tab — what the next one's
// referrer is. Before 0.12.0 the referrer was read from 'bs-start-url', a key
// nothing ever wrote, so `referredUrl` was empty for every view but the first.
const LAST_VIEW_URL_KEY: string = 'startUrl';
const PAGE_VIEW_COUNT_KEY: string = 'bs-page-views';
const PAGEVIEW_EVENT: string = 'SITE_VISITED';

// ── Shared with B2 (src/b2/pageview.ts): same keys, same meaning ──────────────

/**
 * How many views this tab has sent in the session, with B1's long-standing
 * rule that landing on the URL of the previous view (a reload) starts again at 0.
 */
export function resolvePageViewCount(href: string): number {
	const count: number = parseInt(retrieveFromSessionStore(PAGE_VIEW_COUNT_KEY)) || 0;
	return retrieveFromSessionStore(LAST_VIEW_URL_KEY) == href ? 0 : count;
}

export function recordPageViewSent(href: string, count: number): void {
	storeInSessionStore(LAST_VIEW_URL_KEY, href);
	storeInSessionStore(PAGE_VIEW_COUNT_KEY, (count + 1).toString());
}

/** The previous view's URL in this tab, or '' if there is none. */
export function resolveLastViewUrl(): string {
	return retrieveFromSessionStore(LAST_VIEW_URL_KEY);
}

/**
 * B1's `debounce` flag: set once per session, on the visitor's second page
 * view or when a second tab is open — i.e. the session did not bounce.
 */
export function claimDebounce(pageViewCount: number): boolean {
	if ((pageViewCount == 1 || retrieveSessionActiveTabsCount() == 2) &&
		!retrieveFromLocalStore(SESSION_DEBOUNCE_TRACKER_KEY)
	) {
		storeInLocalStore(SESSION_DEBOUNCE_TRACKER_KEY, 'true');
		return true;
	}
	return false;
}

/** B1's first-view-of-the-session flags, keyed on the shared event list. */
export function claimFirstVisitFlags(): {newUser?: boolean; returningUser?: boolean; newSession?: boolean} {
	const previouslyTriggeredEventList: string[] = retrieveEventList();
	if (previouslyTriggeredEventList.includes(PAGEVIEW_EVENT)) return {};

	storeEventList([...previouslyTriggeredEventList, PAGEVIEW_EVENT]);
	return isNewUser
		? {newUser: true, newSession: true}
		: {returningUser: true, newSession: true};
}

// ── B1 page views ─────────────────────────────────────────────────────────────

let pendingPageView: ReturnType<typeof setTimeout> | null = null;

export function cancelPendingPageViewB1(): void {
	if (pendingPageView !== null) clearTimeout(pendingPageView);
	pendingPageView = null;
}

/**
 * Records the page once the visitor has stayed 2 seconds. A newer navigation
 * cancels a view still waiting, and the view describes the page at the moment
 * of navigation, not whatever is on screen when the timer fires.
 */
export function pageViewObserver(navigation: INavigation = captureNavigation()): void {
	cancelPendingPageViewB1();
	pendingPageView = setTimeout((): void => {
		pendingPageView = null;
		recordPageViewB1(navigation);
	}, remainingDwell(navigation));
}

/** One view, now: `pageView()` under B1, and the observer once its dwell is over. */
export function recordPageViewB1(navigation: INavigation = captureNavigation()): void {
	initLocation((): void => {
		if (!isTrackingEnabled()) return;

		const pageViewCount: number = resolvePageViewCount(navigation.href);

		resolvePageViewEvent(
			pageViewCount == 0,
			resolveUTMData(navigation.href),
			navigation,
			pageViewCount
		);
	});
}

function resolveReferredUrlFromSession(isFirstPageViewOccurrence: boolean): string {
	return isFirstPageViewOccurrence ? resolveDocumentReferrer() : resolveLastViewUrl();
}

export function resolvePageViewEvent(
	isFirstPageViewOccurrence: boolean,
	utmInfo: IUTMData,
	navigation?: INavigation,
	pageViewCount: number = resolvePageViewCount(resolveActiveUrl())
): void {

	if (isBot() && config) config.stopAll = true;

	if (!isProperConfigProvided) {
		console.error('bloomsight.js: propertyToken, isDevelopmentMode are mandatory parameters');
		return;
	}

	if (config?.stopAll || config?.stopPageViewEvent) {
		console.error('bloomsight.js: tracking page view event is disabled!')
		return;
	}

	const viewedHref: string = navigation ? navigation.href : resolveActiveUrl();

	const payload: IPageViewEventPayload = {
		property: resolvePropertyToken(),
		userId: resolveUserId(),
		referredUrl: resolveReferredUrlFromSession(isFirstPageViewOccurrence),
		ipAddress: resolveIPAddress(),
		city: resolveCity(),
		countryCode: resolveCountry(),
		region: resolveRegion(),
		browserName: resolveBrowser(),
		browserVersion: resolveBrowserVersion(),
		osName: resolveOS(),
		deviceType: resolveDevice(),
		isDesktopModeEnabled: isDesktopModeEnabled(),
		// B1's `url` has always been the path only.
		url: (navigation ? navigation.path : resolveSegmentUrl()) || '',
		title: (navigation ? resolveViewTitle(navigation) : resolveDocumentTitle()) || '',
		utmCampaign: utmInfo.utmCampaign,
		utmContent: utmInfo.utmContent,
		utmMedium: utmInfo.utmMedium,
		utmSource: utmInfo.utmSource,
		utmTerm: utmInfo.utmTerm
	};

	Object.assign(payload, claimFirstVisitFlags());

	if (claimDebounce(pageViewCount)) payload.debounce = true;

	if (isDevelopmentMode())
		console.log('page view data: ', payload);

	if (config?.logOnly) {
		recordPageViewSent(viewedHref, pageViewCount);
	}

	logPageViewEvent(
		payload,
		(): void => {
		},
		(response: ITransmissionResponse): void => {
		},
		(response: ITransmissionResponse): void => {
			if (isDevelopmentMode()) console.log(`page view event logged successfully`);
		},
		(error: string): void => {
			if (isDevelopmentMode()) console.log(`event log error: ${error}`);
		},
		(): void => {
			recordPageViewSent(viewedHref, pageViewCount);
		}
	);
}
