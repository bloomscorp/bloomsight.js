import {IBrowser} from "./constant/browser";
import {IOperatingSystem} from "./constant/operating-system";
import {IDevice} from "./constant/device";
import {isDevelopmentMode} from "../configuration/configuration";
import {isBrowser, resolveUserAgent} from "../utils/browser-api";

// Captured once, at module load. The exported detectors take an optional user
// agent so they can be tested against real strings rather than whatever browser
// happens to be running them — the same shape as `isBot(agent?)` in
// src/utils/bot-handler.ts. Passing nothing uses the live one, so no call site
// changes.
//
// `resolveUserAgent()` is '' on the server. Nothing else here touches `window`,
// `document`, `matchMedia` or `screen` at import time, or at all outside a
// browser: before 0.12.0 this module aliased `window`/`document` to `{}` on the
// server and then called `window.matchMedia(...)` on it, so `resolveDevice()` or
// `isDesktopModeEnabled()` crashed any server-side render that reached them.
const _userAgent: string = resolveUserAgent();

function hasTouchEnd(): boolean {
	return isBrowser() && 'ontouchend' in document;
}


export function initPlatform(): void {
	const browser: string = resolveBrowser();
	const version: string = resolveBrowserVersion();
	const os: string = resolveOS();
	const device: string = resolveDevice();

	if (!isDevelopmentMode()) return;

	console.log(`browser: ${browser}`);
	console.log(`version: ${version}`);
	console.log(`os: ${os}`);
	console.log(`device: ${device}`);
}

export function resolveBrowser(agent: string = _userAgent): IBrowser | string {

	// Not named `_userAgent`: shadowing the module-level one is what terser
	// mis-minified in the UMD bundle — the default parameter ended up pointing
	// at the wrong binding, so `resolveBrowser()` threw (0.8.0–0.9.2).
	const ua: string = agent;

	let nameOffset: number = 0;
	let verOffset: number = 0;

	switch (true) {
		case ua.includes("CriOS"):
			return IBrowser.Chrome_iOS;
		case ua.includes("Edge"):
			return IBrowser.ME_Legacy;
		case ua.includes("Edg"):
			return IBrowser.ME_Chromium;
		case ua.includes("OPR"):
			return IBrowser.Opera_Next;
		case ua.includes("Opera"):
			return IBrowser.Opera;
		case ua.includes("Chrome"):
			return IBrowser.Chrome;
		case ua.includes("Safari"):
			return IBrowser.Safari;
		case ua.includes("Firefox"):
			return IBrowser.Firefox;
		case ua.includes("MSIE") || ua.includes("Trident"):
			return IBrowser.IE;
		case ((nameOffset = ua.lastIndexOf(' ') + 1) < (verOffset = ua.lastIndexOf('/'))):
			return ua.substring(nameOffset, verOffset);
		default:
			return "Unknown";
	}
}

export function resolveBrowserVersion(agent: string = _userAgent): string {
	const match: RegExpMatchArray | null = agent.match(/(Chrome|Firefox|Safari|Edge|IE|Opera|Trident)[\/\s](\d+(\.\d+)*)/);
	return match && match[2] ? match[2] : 'Unknown';
}

export function resolveOS(agent: string = _userAgent): IOperatingSystem {

	// Not named `_userAgent`: shadowing the module-level one is what terser
	// mis-minified in the UMD bundle — the default parameter ended up pointing
	// at the wrong binding, so `resolveBrowser()` threw (0.8.0–0.9.2).
	const ua: string = agent;

	switch (true) {
		case /Android/i.test(ua):
			return IOperatingSystem.Android;
		case /Windows/i.test(ua):
			return IOperatingSystem.Windows;
		case /iPhone|iPad|iPod/i.test(ua):
			return IOperatingSystem.iOS
		case /Mac OS/i.test(ua):
			return /iPad|Macintosh/.test(ua) && hasTouchEnd()
				? IOperatingSystem.iOS
				: IOperatingSystem.MacOS;
		case /Linux/i.test(ua) && !/Android/i.test(ua):
			return IOperatingSystem.Linux;
		default:
			return IOperatingSystem.Unknown
	}
}

/** What the page, not the user agent, says about being inside an app. */
export interface IWebViewSignals {
	/** Running as an installed app: `display-mode: standalone`, or iOS `navigator.standalone`. */
	standalone: boolean;
	/** Opened by an app: an `android-app://` or `ios-app://` referrer. */
	appReferrer: boolean;
}

function readWebViewSignals(): IWebViewSignals {
	if (!isBrowser()) return {standalone: false, appReferrer: false};

	let standalone: boolean = false;
	try {
		standalone = typeof window.matchMedia === 'function'
			&& window.matchMedia('(display-mode: standalone)').matches;
	} catch {
		standalone = false;
	}
	if ((window.navigator as any)?.standalone === true) standalone = true;

	const referrer: string = (typeof document.referrer === 'string' && document.referrer) || '';

	return {
		standalone,
		appReferrer: referrer.startsWith('android-app://') || referrer.startsWith('ios-app://'),
	};
}

const WEBVIEW_USER_AGENT: RegExp =
	/(WebView|(iPhone|iPod|iPad)(?!.*Safari)|Android.*(;\s+wv|Version\/\d.\d\s+Chrome\/\d+(\.0){3})|Linux; U; Android)/i;

/**
 * Before 0.12.0 this also returned true whenever `navigator.userAgentData` was
 * missing. Only Chromium has that API, and only on HTTPS — so every Firefox and
 * Safari visitor, and every Chrome visitor on plain HTTP, was reported as
 * `WebView`. The user agent and the two page signals are what identify one.
 */
export function isWebView(agent: string = _userAgent, signals?: IWebViewSignals): boolean {
	const page: IWebViewSignals = signals ?? readWebViewSignals();
	return WEBVIEW_USER_AGENT.test(agent) || page.standalone || page.appReferrer;
}

export function resolveDevice(agent: string = _userAgent): IDevice {

	if (isWebView(agent)) return IDevice.WebView;

	if (
		/iPad/i.test(agent) ||
		(/Macintosh/.test(agent) && hasTouchEnd())
	) return IDevice.Tablet;

	if (/Mobile|iPhone|Android|BlackBerry|IEMobile|Kindle|Silk-Accelerated|hpw|webOS/i.test(agent)) {
		return IDevice.Mobile;
	}

	return IDevice.Desktop;
}

export function isDesktopModeEnabled(): boolean {
	if (!isBrowser()) return false;
	try {
		return window.innerWidth > window.screen.availWidth;
	} catch {
		return false;
	}
}
