/**
 * Imported first by every spec that loads the SDK: headless Chrome's own user
 * agent ("HeadlessChrome") is on the bot list, and the platform module reads
 * the user agent once, when it loads.
 */
export const REAL_UA: string =
	'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0.0.0 Safari/537.36';

Object.defineProperty(window.navigator, 'userAgent', {value: REAL_UA, configurable: true});
