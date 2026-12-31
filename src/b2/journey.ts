/**
 * B2 visitor journeys (0.13.0) — blooms.ai documentation/bloomsight/journeys.md §4–§9.
 *
 * Off unless the website's journey settings say on: the library reads
 * `GET /api/bloomsight/ingest/journey-config/:token` once (cached 5 minutes per
 * tab) and, until it answers "on", adds nothing to page views or events and
 * sends nothing extra. When on:
 *
 *   • a **tab id** per browser tab (sessionStorage `bs-tab`), with duplicated
 *     tabs told apart over a BroadcastChannel, and the tab that opened a new
 *     one remembered through the link click that did it;
 *   • a **view id** per page view, with how the page was reached (`navType`);
 *   • at the end of each view: time on screen, active time, how it ended
 *     (next page, closed, left for another site, a download), the deepest
 *     scroll and when each 25% mark was reached, and the clicks in order;
 *   • `identify(id)` joins a signed-in visitor's devices, if the site opts in.
 *
 * Nothing typed is ever kept: form fields record only their kind; emails, phone
 * numbers and long numbers in labels and links are masked here and again on the
 * server; `data-bs-private` and the site's private selectors drop clicks.
 */
import {config, resolvePropertyToken} from '../configuration/configuration';
import {isTrackingEnabled} from '../configuration/tracking';
import {isBrowser} from '../utils/browser-api';
import {retrieveFromSessionStore, storeInSessionStore} from '../utils/session-storage';
import {removeKeyFromLocalStore, retrieveFromLocalStore, storeInLocalStore} from '../utils/local-storage';
import {resolveUserId} from '../user/user';
import {INavigation} from '../event/navigation';
import {journeyConfigApi, jsonHeaders} from './request-mapper';
import {getJson} from './transmission';
import {resolveSessionId} from './session';
import {enqueue, flushWithBeacon} from './queue';
import {debugLog} from './error';

export interface IJourneyConfig {
	enabled: boolean;
	clicks: boolean;
	scroll: boolean;
	identity: boolean;
	honourGpc: boolean;
	/** Clicks, scrolling and identify() only after `setJourneyConsent('granted')` (0.14.0). */
	detailNeedsConsent: boolean;
	privateSelectors: string[];
}

interface IOpen { tabId: string; viewId: string; href: string; at: number; }

export type JourneyConsent = 'granted' | 'denied' | null;

interface IView {
	viewId: string;
	navigation: INavigation;
	navType: string;
	opener: {tabId: string; viewId: string} | null;
	/** Its page view was sent. Until then (the 2-second dwell) nothing about it is. */
	recorded: boolean;
	/** When the tab was on screen, in ms from `startedAt`. */
	spans: Array<[number, number]>;
	startedAt: number;
	visibleMs: number;
	activeMs: number;
	/** When visible time last started counting, or 0 while hidden. */
	visibleSince: number;
	lastActivity: number;
	maxScroll: number;
	scrollAt: Record<string, number>;
	clicks: IClick[];
	/** Clicks already sent (a hidden page sends what it has; the rest follow). */
	clicksSent: number;
	exit: {endedBy: 'outbound' | 'download'; host: string; path: string; at: number} | null;
}

interface IClick {
	t: number; el: string; id?: string; label?: string; type?: string; path: string;
	href?: string | null; x: number; y: number; rage?: boolean;
	/** Where on the page (0.16.0): px from its top, its height, the window's width; `fx` = stays put while scrolling, counted from the window's top. */
	py?: number; ph?: number; vw?: number; fx?: boolean;
	/** Looked clickable, and nothing happened (0.16.0). */
	dead?: boolean;
}

const TAB_KEY: string = 'bs-tab';
const CONFIG_KEY: string = 'bs-jcfg';
const OPEN_KEY: string = 'bs-open';
const CONFIG_TTL_MS: number = 5 * 60 * 1000;
const OPEN_TTL_MS: number = 15 * 1000;
const MAX_OPENS: number = 5;
const CLICKS_EVERY_MS: number = 10 * 1000;
/** How long something clicked has to react. */
const REACT_MS: number = 1500;
const ACTIVE_WINDOW_MS: number = 15 * 1000;
const TICK_MS: number = 1000;
export const MAX_CLICKS: number = 200;
const MAX_SPANS: number = 50;
const RAGE_MS: number = 800;
const RAGE_PX: number = 30;
const FILE_RE: RegExp = /\.(pdf|zip|rar|7z|docx?|xlsx?|pptx?|csv|dmg|exe|apk|mp3|mp4|mov)$/i;
const CLICKABLE: string = 'a,button,[role="button"],input,select,textarea,label,summary,[data-bs-label]';

const OFF: IJourneyConfig = {enabled: false, clicks: false, scroll: false, identity: false, honourGpc: true, detailNeedsConsent: false, privateSelectors: []};

let cfg: IJourneyConfig = OFF;
let cfgLoaded: boolean = false;
let tabId: string = '';
let opener: {tabId: string; viewId: string} | null = null;
let firstView: boolean = true;
let popAt: number = 0;
let clicksSentAt: number = 0;
/** Clicks still waiting to see whether anything happens. */
let judging: IClick[] = [];
let judge: ReturnType<typeof setTimeout> | null = null;
let watcher: MutationObserver | null = null;
let restored: boolean = false;
let consent: JourneyConsent = null;
/** The page whose dwell is running while the settings are still loading. */
let waiting: INavigation | null = null;
let onRestore: (() => void) | null = null;
/** The page being left had a recorded view, so it gets a new one if it comes back. */
let leftRecorded: boolean = false;
let view: IView | null = null;
let ticker: ReturnType<typeof setInterval> | null = null;
let listenersBound: boolean = false;
let channel: BroadcastChannel | null = null;
const bound: Array<[EventTarget, string, EventListener, AddEventListenerOptions | undefined]> = [];
function on(target: EventTarget, type: string, fn: EventListener, opts?: AddEventListenerOptions): void {
	target.addEventListener(type, fn, opts);
	bound.push([target, type, fn, opts]);
}
/** The last id given to identify(), sent when it may be: settings known, and consent given if needed. */
let identity: string = '';

// ── ids ───────────────────────────────────────────────────────────────────────

/** 20 url-safe characters (the server accepts 8–40 of [A-Za-z0-9_-]). */
export function journeyId(): string {
	const chars: string = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789';
	const bytes: Uint8Array = new Uint8Array(20);
	try {
		(globalThis as {crypto?: Crypto}).crypto!.getRandomValues(bytes);
	} catch {
		for (let i = 0; i < bytes.length; i++) bytes[i] = Math.floor(Math.random() * 256);
	}
	let out: string = '';
	for (const b of bytes) out += chars[b % chars.length];
	return out;
}

// ── masking (the server masks again) ─────────────────────────────────────────

export function maskText(value: unknown, max: number = 60): string {
	return String(value ?? '')
		.replace(/\s+/g, ' ').trim()
		.replace(/[^\s@]+@[^\s@]+\.[^\s@]+/g, '•••')
		.replace(/\+?\d[\d\s().-]{7,}\d/g, '•••')
		.replace(/\d{6,}/g, '•••')
		.slice(0, max);
}

function maskHref(href: string): string {
	try {
		const u: URL = new URL(href, location.href);
		const path: string = maskText(u.pathname, 200);
		return (u.host === location.host ? '' : u.origin) + path;
	} catch {
		return '';
	}
}

// ── config ────────────────────────────────────────────────────────────────────

function gpcOn(): boolean {
	return (navigator as {globalPrivacyControl?: boolean}).globalPrivacyControl === true;
}

function adoptConfig(value: Partial<IJourneyConfig> | null | undefined): void {
	const on: boolean = value?.enabled === true;
	cfg = on ? {
		enabled: true,
		clicks: value!.clicks !== false,
		scroll: value!.scroll !== false,
		identity: value!.identity === true,
		honourGpc: value!.honourGpc !== false,
		detailNeedsConsent: value!.detailNeedsConsent === true,
		privateSelectors: Array.isArray(value!.privateSelectors) ? value!.privateSelectors.filter((s: unknown) => typeof s === 'string') : [],
	} : OFF;
	if (cfg.enabled && cfg.honourGpc && gpcOn()) {
		debugLog('journeys: this browser asks not to be tracked (GPC), so page views only');
		cfg = OFF;
	}
	cfgLoaded = true;
	// The tab id is only written once the website collects journeys.
	if (cfg.enabled && !tabId) resolveTab();
	if (cfg.enabled) startCollecting();
	if (waiting) beginView(waiting);
	waiting = null;
	sendIdentity();
}

async function loadConfig(): Promise<void> {
	const token: string = resolvePropertyToken();
	try {
		const cached = JSON.parse(retrieveFromSessionStore(CONFIG_KEY) || 'null');
		if (cached && cached.token === token && Date.now() - cached.at < CONFIG_TTL_MS) {
			adoptConfig(cached.value);
			return;
		}
	} catch { /* not cached */ }
	const result = await getJson<IJourneyConfig>(journeyConfigApi(token), jsonHeaders(), {report: false});
	const value: IJourneyConfig | undefined = result.ok ? result.body?.data : undefined;
	storeInSessionStore(CONFIG_KEY, JSON.stringify({token, at: Date.now(), value: value ?? OFF}));
	adoptConfig(value);
}

export function journeysOn(): boolean {
	return cfg.enabled && isTrackingEnabled() && !config?.stopAll && !config?.logOnly;
}

/** Clicks, scrolling and joining devices: only with the visitor's yes, where the site asks for one. */
function detailOn(): boolean {
	return !cfg.detailNeedsConsent || consent === 'granted';
}

/**
 * The visitor's answer on the site's own banner; `null` = not answered. It
 * travels with journey data, so blooms.ai can show the two groups apart. Call
 * it on every page load. Taking a yes back also unlinks this browser from the
 * person `identify()` joined it to.
 */
export function setJourneyConsentB2(answer: JourneyConsent): void {
	const next: JourneyConsent = answer === 'granted' || answer === 'denied' ? answer : null;
	const before: JourneyConsent = consent;
	if (next === before) return;
	if (before === 'granted' && journeysOn()) {
		// What was agreed to goes out under that answer; nothing more is added.
		if (view?.recorded) sendView('hidden', false);
		if (cfg.identity) enqueue('journey', {...base(), type: 'forget'});
	}
	consent = next;
	if (next === 'granted') {
		measureScroll();
		sendIdentity();
	}
}

// ── tabs ──────────────────────────────────────────────────────────────────────

function resolveTab(): void {
	const existing: string = retrieveFromSessionStore(TAB_KEY);
	tabId = existing || journeyId();
	if (!existing) {
		storeInSessionStore(TAB_KEY, tabId);
		// A tab opened from a link click in another tab of this site.
		try {
			const opens: IOpen[] = readOpens();
			const mine: IOpen | undefined = opens.find((o: IOpen) => samePage(o.href, location.href));
			if (mine) {
				opener = {tabId: mine.tabId, viewId: mine.viewId};
				writeOpens(opens.filter((o: IOpen) => o !== mine));
			}
		} catch { /* no opener */ }
	}
	// Two live tabs with one id: this one is a duplicate (copied sessionStorage).
	if (typeof BroadcastChannel === 'function') {
		try {
			const nonce: string = journeyId();
			channel = new BroadcastChannel('bs-tabs');
			channel.onmessage = (e: MessageEvent): void => {
				const m = e.data || {};
				if (m.q === tabId && m.n !== nonce) channel?.postMessage({a: tabId, n: m.n, v: view?.viewId || ''});
				else if (m.a === tabId && m.n === nonce) {
					opener = {tabId, viewId: m.v || ''};
					tabId = journeyId();
					storeInSessionStore(TAB_KEY, tabId);
					debugLog('journeys: duplicated tab, new tab id');
				}
			};
			if (existing) channel.postMessage({q: tabId, n: nonce});
		} catch { channel = null; }
	}
}

/** Links just opened in new tabs, oldest first, so several opened in a row each find their origin. */
function readOpens(): IOpen[] {
	try {
		const list: unknown = JSON.parse(retrieveFromLocalStore(OPEN_KEY) || '[]');
		return Array.isArray(list) ? list.filter((o: IOpen) => o && Date.now() - o.at < OPEN_TTL_MS) : [];
	} catch {
		return [];
	}
}

function writeOpens(opens: IOpen[]): void {
	if (opens.length) storeInLocalStore(OPEN_KEY, JSON.stringify(opens.slice(-MAX_OPENS)));
	else removeKeyFromLocalStore(OPEN_KEY);
}

function samePage(a: string, b: string): boolean {
	try {
		const x: URL = new URL(a, location.href), y: URL = new URL(b, location.href);
		return x.host === y.host && x.pathname === y.pathname;
	} catch {
		return false;
	}
}

function firstNavType(): string {
	try {
		const entry = performance.getEntriesByType('navigation')[0] as PerformanceNavigationTiming | undefined;
		if (entry?.type) return entry.type;
	} catch { /* old browser */ }
	return 'navigate';
}

// ── views ─────────────────────────────────────────────────────────────────────

/**
 * The visitor arrived on a page. Its view starts here, not when the page view
 * is recorded 2 seconds later: before 0.14.0 those 2 seconds, and clicks made
 * in them, were counted for the page before. A page left before then was never
 * recorded, so its view is dropped with it.
 */
export function beginView(navigation: INavigation): void {
	if (!cfgLoaded) { waiting = navigation; return; }
	if (!journeysOn() || view?.navigation === navigation) return;
	endView('next_view', navigation.at);
	view = {
		viewId: journeyId(), navigation, recorded: false,
		navType: restored ? 'bfcache' : firstView ? firstNavType() : (navigation.at - popAt < 1500 ? 'pop' : 'push'),
		opener: firstView ? opener : null,
		startedAt: navigation.at, visibleMs: 0, activeMs: 0,
		visibleSince: document.visibilityState === 'visible' ? navigation.at : 0, spans: [],
		lastActivity: Date.now(), maxScroll: 0, scrollAt: {}, clicks: [], clicksSent: 0, exit: null,
	};
	restored = false;
	measureScroll();
}

/** The journey fields of a page view now being recorded. Empty when off. */
export function journeyPageViewFields(navigation: INavigation): Record<string, string> {
	if (!journeysOn()) return {};
	beginView(navigation);
	if (!view) return {};
	view.recorded = true;
	const from = view.opener || (firstView ? opener : null);
	firstView = false;
	return {
		viewId: view.viewId, tabId, navType: view.navType, consent: consent ?? 'none',
		...(from ? {openerTabId: from.tabId, ...(from.viewId ? {openerViewId: from.viewId} : {})} : {}),
	};
}

/** The view and tab an event happened in. */
export function journeyEventFields(): Record<string, string> {
	if (!journeysOn() || !view) return {};
	return {viewId: view.viewId, tabId};
}

function base(): {property: string; userId: string; sessionId: string} {
	return {property: resolvePropertyToken(), userId: resolveUserId(), sessionId: resolveSessionId()};
}

function settleVisible(now: number): void {
	if (!view || !view.visibleSince) return;
	const from: number = view.visibleSince - view.startedAt;
	const to: number = now - view.startedAt;
	if (to > from) {
		view.visibleMs += to - from;
		const last = view.spans[view.spans.length - 1];
		if (last && from - last[1] < 1000) last[1] = to;
		else if (view.spans.length < MAX_SPANS) view.spans.push([from, to]);
	}
	view.visibleSince = document.visibilityState === 'visible' ? now : 0;
}

/** Sends what this view has. `final` ends it; otherwise (page hidden) it may continue. */
function sendView(endedBy: string, final: boolean, now: number = Date.now()): void {
	if (!view) return;
	const detail: boolean = detailOn();
	settleVisible(now);
	// Still on the site: whatever was opened beside it, this view ended with the next page.
	const exit = endedBy !== 'next_view' && view.exit && now - view.exit.at < 5000 ? view.exit : null;
	const how: string = exit ? exit.endedBy : endedBy;
	const b = {...base(), consent: consent ?? 'none'};
	enqueue('journey', {
		...b, type: 'view_end', viewId: view.viewId, tabId,
		visibleMs: Math.round(view.visibleMs), activeMs: Math.round(Math.min(view.activeMs, view.visibleMs)),
		endedBy: how, at: new Date(now).toISOString(), spans: view.spans.map((s) => [...s]),
		...(cfg.scroll && detail ? {maxScroll: Math.round(view.maxScroll)} : {}),
		...(exit ? {outbound: {host: exit.host, path: exit.path}} : {}),
	});
	if (cfg.scroll && detail && Object.keys(view.scrollAt).length) {
		enqueue('journey', {...b, type: 'scroll', viewId: view.viewId, maxScroll: Math.round(view.maxScroll), at: {...view.scrollAt}});
	}
	sendClicks(true);
	if (final) view = null;
}

/** `all`: also those still being judged (the page is going away, which is an answer). */
function sendClicks(all: boolean = false): void {
	if (all) somethingHappened();
	if (!view?.recorded || !cfg.clicks || !detailOn()) return;
	const open: number = judging.length ? view.clicks.indexOf(judging[0]!) : -1;
	const until: number = open >= 0 ? open : view.clicks.length;
	if (until <= view.clicksSent) return;
	enqueue('journey', {...base(), consent: consent ?? 'none', type: 'clicks', viewId: view.viewId, items: view.clicks.slice(view.clicksSent, until)});
	view.clicksSent = until;
	clicksSentAt = Date.now();
}

function endView(endedBy: string, at: number = Date.now()): void {
	somethingHappened();
	if (view?.recorded) sendView(endedBy, true, Math.max(at, view.startedAt));
	view = null;
}

// ── listeners ─────────────────────────────────────────────────────────────────

function measureScroll(): void {
	if (!view || !cfg.scroll || !detailOn()) return;
	const doc: HTMLElement = document.documentElement;
	const height: number = Math.max(doc.scrollHeight, document.body?.scrollHeight || 0);
	const seen: number = (window.scrollY || doc.scrollTop || 0) + (window.innerHeight || doc.clientHeight || 0);
	const pct: number = height > 0 ? Math.min(100, (seen / height) * 100) : 100;
	if (pct <= view.maxScroll) return;
	view.maxScroll = pct;
	const t: number = Date.now() - view.startedAt;
	for (const p of [25, 50, 75, 100]) if (pct >= p - 0.5 && view.scrollAt[`p${p}`] === undefined) view.scrollAt[`p${p}`] = t;
}

function isPrivate(el: Element): boolean {
	if (el.closest('[data-bs-private]')) return true;
	for (const sel of cfg.privateSelectors) {
		try { if (el.closest(sel)) return true; } catch { /* bad selector */ }
	}
	return false;
}

function shortPath(el: Element): string {
	const parts: string[] = [];
	let node: Element | null = el;
	for (let i = 0; node && i < 4 && node !== document.body; i++, node = node.parentElement) {
		const tag: string = node.tagName.toLowerCase();
		const id: string = node.id && /^[A-Za-z][\w-]{0,40}$/.test(node.id) ? `#${node.id}` : '';
		const cls: string = !id && typeof node.className === 'string' && node.className.trim()
			? '.' + node.className.trim().split(/\s+/)[0]!.replace(/[^\w-]/g, '').slice(0, 30) : '';
		parts.unshift(tag + (id || cls));
		if (id) break;
	}
	return parts.join(' > ').slice(0, 160);
}

// ── clicks that do nothing (0.16.0) ──────────────────────────────────────────
// Any change at all clears every click being judged, so a page that moves by
// itself can hide a dead click but never invent one.

function somethingHappened(): void {
	judging = [];
	if (judge) clearTimeout(judge);
	judge = null;
	watcher?.disconnect();
}

function judgeClick(click: IClick, el: Element, anchor: HTMLAnchorElement | null): void {
	// These act outside the page, where we cannot see it.
	if (anchor?.href && (anchor.target === '_blank' || anchor.hasAttribute('download') || !/^https?:$/.test(anchor.protocol))) return;
	if (el.closest('audio,video,iframe,object,embed,canvas,label,option') || (el as HTMLButtonElement).disabled) return;
	if (typeof MutationObserver !== 'function') return;
	watcher ??= new MutationObserver(somethingHappened);
	watcher.observe(document, {subtree: true, childList: true, attributes: true, characterData: true});
	judging.push(click);
	if (judge) clearTimeout(judge);
	judge = setTimeout((): void => {
		for (const c of judging) c.dead = true;
		somethingHappened();
	}, REACT_MS);
}

/** Does it stay in place while the page scrolls? */
function isPinned(el: Element): boolean {
	for (let n: Element | null = el; n && n !== document.documentElement; n = n.parentElement) {
		const p: string = getComputedStyle(n).position;
		if (p === 'fixed') return true;
		if (p === 'sticky') return Math.abs(n.getBoundingClientRect().top - (parseFloat(getComputedStyle(n).top) || 0)) < 2;
	}
	return false;
}

function onClick(e: MouseEvent): void {
	if (!journeysOn() || !view || !(e.target instanceof Element)) return;
	const control: Element | null = e.target.closest(CLICKABLE);
	const el: Element = control || e.target;
	if (isPrivate(el)) return;
	const tag: string = el.tagName.toLowerCase();
	const anchor: HTMLAnchorElement | null = el.closest('a');
	const now: number = Date.now();

	// Right click: perhaps "open in new tab", never a click on the page.
	const menu: boolean = e.button === 2;
	if (anchor?.href) {
		try {
			const u: URL = new URL(anchor.href, location.href);
			const download: boolean = anchor.hasAttribute('download') || FILE_RE.test(u.pathname);
			if (!menu && (download || (u.host && u.host !== location.host && /^https?:$/.test(u.protocol)))) {
				view.exit = {endedBy: download ? 'download' : 'outbound', host: u.host.toLowerCase(), path: maskText(u.pathname, 200), at: now};
			}
			// A new tab of this site: tell it who opened it.
			const newTab: boolean = anchor.target === '_blank' || e.ctrlKey || e.metaKey || e.shiftKey || e.button === 1 || menu;
			if (newTab && u.host === location.host) writeOpens([...readOpens(), {tabId, viewId: view.viewId, href: u.href, at: now}]);
		} catch { /* not a URL */ }
	}

	if (menu || !cfg.clicks || !detailOn() || view.clicks.length >= MAX_CLICKS) return;
	const isField: boolean = tag === 'input' || tag === 'textarea' || tag === 'select';
	const x: number = window.innerWidth ? e.clientX / window.innerWidth : 0;
	const y: number = window.innerHeight ? e.clientY / window.innerHeight : 0;
	const recent: IClick[] = view.clicks.slice(-2);
	const t: number = now - view.startedAt;
	const rage: boolean = recent.length === 2 && recent.every((c: IClick) => t - c.t < RAGE_MS * 2
		&& Math.abs(c.x - x) * (window.innerWidth || 1) < RAGE_PX && Math.abs(c.y - y) * (window.innerHeight || 1) < RAGE_PX);
	// Only a control has a label. Plain page text can be a name or an address, so it is never kept.
	const label: string = isField || !control ? '' : maskText(el.getAttribute('data-bs-label') || el.getAttribute('aria-label') || (el as HTMLElement).innerText || el.textContent || '', 60);
	const pinned: boolean = isPinned(el);
	const click: IClick = {
		t, el: tag, path: shortPath(el), x: Math.round(x * 1000) / 1000, y: Math.round(y * 1000) / 1000,
		...(el.id ? {id: el.id.slice(0, 60)} : {}),
		...(label ? {label} : {}),
		...(isField ? {type: (el as HTMLInputElement).type || tag} : {}),
		...(anchor?.href ? {href: maskHref(anchor.href)} : {}),
		...(rage ? {rage: true} : {}),
		py: Math.max(0, Math.round(e.clientY + (pinned ? 0 : window.scrollY || 0))), vw: window.innerWidth,
		ph: Math.max(document.documentElement.scrollHeight, document.body?.scrollHeight || 0),
		...(pinned ? {fx: true} : {}),
	};
	view.clicks.push(click);
	const looksClickable: boolean = control ? !isField && tag !== 'label' : getComputedStyle(el).cursor === 'pointer';
	if (looksClickable && !e.ctrlKey && !e.metaKey && !e.shiftKey && e.button === 0) judgeClick(click, el, anchor);
}

function onActivity(): void {
	if (view) view.lastActivity = Date.now();
}

function tick(): void {
	if (journeysOn() && Date.now() - clicksSentAt >= CLICKS_EVERY_MS) sendClicks();
	if (!view || document.visibilityState !== 'visible') return;
	if (Date.now() - view.lastActivity < ACTIVE_WINDOW_MS) view.activeMs += TICK_MS;
}

function onVisibility(): void {
	if (!view) return;
	const now: number = Date.now();
	if (document.visibilityState === 'hidden') {
		settleVisible(now);
		if (journeysOn() && view.recorded) sendView('hidden', false);
	} else {
		view.visibleSince = now;
		view.lastActivity = now;
	}
}

function startCollecting(): void {
	if (listenersBound || !isBrowser()) return;
	listenersBound = true;
	const opts: AddEventListenerOptions = {capture: true, passive: true};
	on(document, 'click', onClick as EventListener, opts);
	on(document, 'auxclick', onClick as EventListener, opts);
	for (const type of ['pointerdown', 'keydown', 'wheel', 'touchstart', 'mousemove']) on(document, type, onActivity, opts);
	for (const type of ['focusin', 'input', 'play', 'copy', 'fullscreenchange']) on(document, type, somethingHappened, opts);
	for (const type of ['blur', 'hashchange', 'beforeprint']) on(window, type, somethingHappened);
	on(window, 'scroll', (): void => { somethingHappened(); onActivity(); measureScroll(); }, {passive: true});
	on(window, 'popstate', (): void => { popAt = Date.now(); });
	on(document, 'visibilitychange', onVisibility);
	// The view's end goes out in the same beacon as anything else waiting.
	on(window, 'pagehide', (): void => { leftRecorded = view?.recorded === true; if (journeysOn() && view) { endView('pagehide'); flushWithBeacon(); } });
	// The browser's Back button can bring a page back whole, with no load and no navigation.
	on(window, 'pageshow', ((e: PageTransitionEvent): void => { if (e.persisted && leftRecorded && journeysOn()) { restored = true; onRestore?.(); } }) as EventListener);
	ticker = setInterval(tick, TICK_MS);
}

// ── start-up and identify ─────────────────────────────────────────────────────

/** `onPageRestored` records a page view when the browser brings the page back from its cache. */
export function initJourneyB2(onPageRestored?: () => void): void {
	if (!isBrowser()) return;
	onRestore = onPageRestored ?? null;
	loadConfig().catch((): void => adoptConfig(null));
}

/**
 * Joins this visitor's journeys across devices after sign-in. Pass your own
 * opaque user id — never an email address or phone number (those are refused).
 * Does nothing unless the website switched "Join visits after sign-in" on.
 */
export function identifyB2(id: string): void {
	const raw: string = String(id ?? '').trim();
	if (!raw || raw.length > 200 || /@|^\+?\d[\d\s-]{7,}$/.test(raw)) {
		debugLog('identify: refused — pass an opaque id, not an email or phone number');
		return;
	}
	identity = raw;
	sendIdentity();
}

function sendIdentity(): void {
	if (!identity || !cfgLoaded || !journeysOn() || !cfg.identity || !detailOn()) return;
	enqueue('journey', {...base(), type: 'identify', id: identity, consent: consent ?? 'none'});
	identity = '';
}

/** Test seam. */
export function resetJourneyForTests(): void {
	cfg = OFF; cfgLoaded = false; tabId = ''; opener = null; firstView = true; popAt = 0; clicksSentAt = 0; somethingHappened(); watcher = null; view = null;
	if (ticker) clearInterval(ticker);
	ticker = null; listenersBound = false;
	for (const [t, type, fn, opts] of bound.splice(0)) t.removeEventListener(type, fn, opts);
	try { channel?.close(); } catch { /* */ }
	channel = null; identity = ''; consent = null; waiting = null; restored = false; onRestore = null; leftRecorded = false;
}

/** Test seam: the view on screen. */
export function currentViewForTests(): IView | null {
	return view;
}
