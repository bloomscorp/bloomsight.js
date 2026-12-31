import {pageViewObserver as pageViewObserverB1, recordPageViewB1} from "./event/page-view-event";
import {isTrackingEnabled} from "./configuration/tracking";
import {init, setTrackingEnabled, whenStarted} from "./lifecycle";

import {resolveSimpleEvent as resolveSimpleEventB1} from './event/simple-event';
import {resolveDataEvent as resolveDataEventB1} from './event/data-event';
import {sendEmail} from "./email/email";
import {configureEmail} from "./email/email-config";
import {isBrowser, resolveSegmentUrl} from "./utils/browser-api";
import {captureNavigation, INavigation, IPageViewOptions} from "./event/navigation";

import {identifyB2, setJourneyConsentB2, pageViewObserverB2, recordPageViewB2} from "./b2";
import {isBloomsAiTarget} from "./b2/config";
import type {JourneyConsent} from "./b2/journey";
import {IB2EventContext, resolveSimpleEventB2, resolveDataEventB2} from "./b2/event";
import {EmailEngineTypeEnum} from "./email/enums/emailEngineTypeEnum";

/**
 * Two backends live in this library side by side:
 *
 *   B1 — the standalone Bloomsight server. Everything under `src/` except
 *        `src/b2/`. What you get by default; its URLs, field names and flags
 *        are unchanged.
 *   B2 — Bloomsight inside blooms.ai. Everything under `src/b2/`.
 *
 * The only thing that selects between them is `target` in the config. It is
 * absent by default, so bumping to this version and redeploying changes nothing
 * about where a project's data goes; a project moves to blooms.ai only when
 * someone adds `target: 'blooms-ai'` to its `init()` call.
 *
 * Email has its own switch, `configureEmail()` / `emailTarget`, independent of
 * `target` (src/email/email-config.ts).
 *
 * Each public function branches once, at call time rather than at load time,
 * because `initConfig()` has not run when this module is evaluated.
 *
 * Every public function is a safe no-op on the server (`typeof window ===
 * 'undefined'`), and nothing here touches `window` while the module loads.
 */

function eventContext(): IB2EventContext {
	return {occurredAt: Date.now(), url: resolveSegmentUrl()};
}

function resolveSimpleEvent(eventToken: string, label: string = ''): void {
	if (!isBrowser() || !isTrackingEnabled()) return;
	const context: IB2EventContext = eventContext();
	whenStarted((): void => {
		if (isBloomsAiTarget()) resolveSimpleEventB2(eventToken, label, context);
		else resolveSimpleEventB1(eventToken, label);
	});
}

function resolveDataEvent(
	eventToken: string,
	eventData: { [key: string]: any },
	label: string = ''
): void {
	if (!isBrowser() || !isTrackingEnabled()) return;
	const context: IB2EventContext = eventContext();
	whenStarted((): void => {
		if (isBloomsAiTarget()) resolveDataEventB2(eventToken, eventData, label, context);
		else resolveDataEventB1(eventToken, eventData, label);
	});
}

/**
 * Call on every navigation (ngx-bloomsight wires it to the router). The page
 * is recorded once the visitor has stayed 2 seconds; a newer navigation
 * cancels a view still waiting. Under `target: 'blooms-ai'` it posts to
 * blooms.ai — before 0.12.0 it was a no-op there.
 */
function pageViewObserver(): void {
	if (!isBrowser() || !isTrackingEnabled()) return;
	const navigation: INavigation = captureNavigation();
	whenStarted((): void => {
		if (isBloomsAiTarget()) pageViewObserverB2(navigation);
		else pageViewObserverB1(navigation);
	});
}

/**
 * Record one page view now, with no dwell — for a page the router does not
 * see (a step in a wizard, a modal), or under another path or title. Works on
 * both targets: B1 receives its usual page-view payload.
 */
function pageView(options?: IPageViewOptions): void {
	if (!isBrowser() || !isTrackingEnabled()) return;
	const navigation: INavigation = captureNavigation(options || {});
	whenStarted((): void => {
		if (isBloomsAiTarget()) recordPageViewB2(navigation);
		else recordPageViewB1(navigation);
	});
}

/**
 * 👣 Visitor journeys (0.13.0): after a visitor signs in, pass your own opaque
 * user id so their visits on phone and laptop are joined. Never an email or a
 * phone number — those are refused. Does nothing unless the website's journey
 * settings have "Join visits after sign-in" on, and nothing on the standalone server.
 */
function identify(id: string): void {
	if (!isBrowser() || !isTrackingEnabled()) return;
	whenStarted((): void => {
		if (isBloomsAiTarget()) identifyB2(id);
	});
}

/**
 * 👣 Visitor journeys (0.14.0): the visitor's answer on your cookie banner,
 * `null` while they have not answered. Call it on every page load and when they
 * answer. If the website's journey settings ask for consent, clicks, scrolling
 * and `identify()` wait for 'granted'; page views, tabs and time do not.
 */
function setJourneyConsent(answer: JourneyConsent): void {
	if (!isBrowser()) return;
	whenStarted((): void => {
		if (isBloomsAiTarget()) setJourneyConsentB2(answer);
	});
}

if (isBrowser()) {
	(window as any).init = init;
	(window as any).resolveSimpleEvent = resolveSimpleEvent;
	(window as any).resolveDataEvent = resolveDataEvent;
	(window as any).pageViewObserver = pageViewObserver;
	(window as any).sendEmail = sendEmail;
	(window as any).configureEmail = configureEmail;
	// New in 0.12.0. Generic names, so a global the site already defines is
	// left alone rather than overwritten.
	if (typeof (window as any).pageView === 'undefined') (window as any).pageView = pageView;
	if (typeof (window as any).setTrackingEnabled === 'undefined') (window as any).setTrackingEnabled = setTrackingEnabled;
	if (typeof (window as any).bloomsightIdentify === 'undefined') (window as any).bloomsightIdentify = identify;
	if (typeof (window as any).bloomsightJourneyConsent === 'undefined') (window as any).bloomsightJourneyConsent = setJourneyConsent;
}

/**
  * Exported as a **value**, which is the whole point.
  *
  * This enum previously existed only as a type: it was referenced in
  * `sendEmail`'s signature and nowhere as a value reachable from this entry
  * point, so `tsup`'s `treeshake: 'smallest'` dropped its runtime code while
  * `dts: true` still emitted `email/enums/emailEngineTypeEnum.d.ts`. The
  * result was a declaration promising a value the package did not ship —
  * nothing could import it, from the root (not exported) or by path (no
  * `.js`).
  *
  * The library's own routing was never affected, because the minifier
  * inlined the member comparison to a string literal inside the bundle. The
  * breakage was entirely on the consumer side.
  *
  * Exporting it here makes it reachable at runtime. Prefer passing a plain
  * `'GMAIL'` / `'CUSTOM_SMTP'` string — `EmailEngineType` accepts both — but
  * the enum is available for anyone who wants it.
  */
export {
	init,
	resolveSimpleEvent,
	resolveDataEvent,
	pageViewObserver,
	pageView,
	setTrackingEnabled,
	identify,
	setJourneyConsent,
	sendEmail,
	configureEmail,
	EmailEngineTypeEnum
};

export type {JourneyConsent} from "./b2/journey";
export type {IConfig} from "./configuration/interface/config";
export type {IBloomsightError} from "./b2/error";
export type {EmailEngineType} from "./email/enums/emailEngineTypeEnum";
export type {IEmailConfig, EmailTarget} from "./email/email-config";
export type {IPageViewOptions} from "./event/navigation";
