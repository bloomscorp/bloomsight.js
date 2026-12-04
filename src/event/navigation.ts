/**
 * What a page view records, captured **when the navigation happens**.
 *
 * Before 0.12.0 the page-view timer read `location` and `document.title` when it
 * fired, two seconds later, and was never cancelled. A visitor clicking through
 * A → B → C inside two seconds produced three views, all of C. Now the
 * navigation is captured up front, and a newer navigation cancels the pending
 * one (src/event/page-view-event.ts for B1, src/b2/pageview.ts for B2).
 *
 * Shared by both backends, and by calls queued before `init()`, which must
 * describe the page they were made on, not the page `init()` happened to run on.
 */
import {resolveActiveUrl, resolveDocumentReferrer, resolveDocumentTitle, resolveSegmentUrl} from "../utils/browser-api";

/** `pageView()`'s options: record a page other than the one the browser shows. */
export interface IPageViewOptions {
	/** A path to record instead of `location.pathname`, e.g. '/checkout/step-2'. */
	path?: string;
	/** A title to record instead of `document.title`. */
	title?: string;
}

export interface INavigation {
	/** `location.href` when the navigation was captured — UTM is read from here. */
	href: string;
	/** What is recorded as the page's URL: `href`, or the `path` option resolved against it. */
	url: string;
	/** `location.pathname`, or the `path` option. */
	path: string;
	/** `document.title` at capture, or the `title` option. */
	title: string;
	/** True when `title` came from the caller and must not be refreshed. */
	explicitTitle: boolean;
	/** `document.referrer` for the first navigation of this page load, else the previous in-app URL. */
	referrer: string;
	/** `Date.now()` at capture. */
	at: number;
}

/** A page view is recorded once the visitor has stayed this long. */
export const PAGE_VIEW_DWELL_MS: number = 2000;

let previousUrl: string | null = null;

function resolveAgainst(path: string, base: string): {url: string; path: string} {
	try {
		const resolved: URL = new URL(path, base || undefined);
		return {url: resolved.href, path: resolved.pathname};
	} catch {
		return {url: base, path};
	}
}

export function captureNavigation(options: IPageViewOptions = {}): INavigation {
	const href: string = resolveActiveUrl();
	const hasPath: boolean = typeof options.path === 'string' && options.path !== '';
	const target = hasPath
		? resolveAgainst(options.path as string, href)
		: {url: href, path: resolveSegmentUrl()};
	const hasTitle: boolean = typeof options.title === 'string';

	const navigation: INavigation = {
		href,
		url: target.url,
		path: target.path,
		title: hasTitle ? options.title as string : resolveDocumentTitle(),
		explicitTitle: hasTitle,
		referrer: previousUrl ?? resolveDocumentReferrer(),
		at: Date.now(),
	};

	previousUrl = navigation.url;
	return navigation;
}

/**
 * The title to record when the view is finally sent. A single-page app often
 * sets `document.title` just *after* its router reports the navigation, so the
 * captured one can be the previous page's. If the visitor is still on the
 * captured URL, the current title is the right one; if they have moved on, the
 * captured one is.
 */
export function resolveViewTitle(navigation: INavigation): string {
	if (navigation.explicitTitle) return navigation.title;
	if (resolveActiveUrl() === navigation.href) return resolveDocumentTitle() || navigation.title;
	return navigation.title;
}

/** How much of the dwell is left, for a navigation captured earlier (e.g. before `init()`). */
export function remainingDwell(navigation: INavigation): number {
	return Math.max(0, PAGE_VIEW_DWELL_MS - (Date.now() - navigation.at));
}

/** Test seam. */
export function resetNavigationForTests(): void {
	previousUrl = null;
}
