import {describe, expect, test} from "vitest";
import {isBot} from "../../src/utils/bot-handler";

const testBotUserAgents: string[] = [
	"Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) HeadlessChrome/104.0.5112.101 Safari/537.36",
	"Mozilla/5.0 (compatible; YandexBot/3.0; +http://yandex.com/bots)",
	"Mozilla/5.0 (Linux; Android 7.0;) AppleWebKit/537.36 (KHTML, like Gecko) Mobile Safari/537.36 (compatible;" +
	" PetalBot;+https://webmaster.petalsearch.com/site/petalbot)",
	"Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) HeadlessChrome/100.0.4896.127 Safari/537.36",
	"Mozilla/5.0 (Windows NT 6.1; WOW64) AppleWebKit/534+ (KHTML, like Gecko) BingPreview/1.0b"
]

const testRealUserAgents: string [] = [
	"Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/111.0.0.0 Safari/537.36",
	"Mozilla/5.0 (Macintosh; Intel Mac OS X 13_2.1) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/16.3 Safari/605.1.15",
	"Mozilla/5.0 (Linux; Android 13; Pixel 7 Pro) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/111.0.0.0 Mobile Safari/537.36",
	"Mozilla/5.0 (iPhone; CPU OS 16_3 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/16.3 Mobile/15E148 Safari/604.1",
	"Mozilla/5.0 (iPad; CPU OS 16_3 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/16.3 Mobile/15E148 Safari/604.1"
]

describe("should detect bots correctly", (): void => {

	testBotUserAgents.forEach((agent: string): void => {
		test("should detect as bot", (): void => {
			expect(isBot(agent)).toBeTruthy();
		})
	})

	testRealUserAgents.forEach((agent: string): void => {
		test("should detect as real users", (): void => {
			expect(isBot(agent)).toBeFalsy();
		})
	})

})

// ── 0.12.0: no lookbehind, compiled once, same answers ────────────────────────

import {afterEach, vi} from "vitest";
import {BOT_PATTERNS} from "../../src/utils/bot-handler";

/**
 * The exact pre-0.12.0 list, lookbehind included, rebuilt here as the oracle.
 * Headless Chrome supports lookbehind, so the old expression can still be
 * compiled in this test — what Safari < 16.4 could not do.
 */
const OLD_LOOKBEHIND_PATTERNS: string[] = [
	"(?<! (?:channel/|google/))google(?!(app|/google| pixel))",
	"(?<! cu)bot(?:[^\\w]|_|$)",
	"(?<! ya(?:yandex)?)search",
	"(?<!(?:lib))http",
	"(?<![hg]m)score",
];
const OLD_REGEX: RegExp = new RegExp([...BOT_PATTERNS, ...OLD_LOOKBEHIND_PATTERNS].join('|'), 'i');

const CORPUS: string[] = [
	...testBotUserAgents,
	...testRealUserAgents,
	// The cases each former lookbehind exists for:
	"Mozilla/5.0 (Linux; Android 10; Cubot X30) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0.0.0 Mobile Safari/537.36",
	"Mozilla/5.0 (Linux; Android 10; Cubot_X30) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0.0.0 Mobile Safari/537.36",
	"Mozilla/5.0 (Linux; Android 12; Pixel 6) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0.0.0 Mobile Safari/537.36 Google/12.1",
	"Mozilla/5.0 (Linux; Android 12) AppleWebKit/537.36 (KHTML, like Gecko) Version/4.0 Chrome/124.0.0.0 Mobile Safari/537.36 GoogleApp/15.1",
	"Mozilla/5.0 (Linux; Android 12) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0.0.0 Mobile Safari/537.36 channel/googleplay",
	"Mozilla/5.0 (Linux; Android 12; Pixel 7) AppleWebKit/537.36 Google pixel",
	"Mozilla/5.0 (compatible; Googlebot/2.1; +http://www.google.com/bot.html)",
	"Mozilla/5.0 (iPhone; CPU iPhone OS 16_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Mobile/15E148 yasearch/1.0",
	"Mozilla/5.0 (Linux; Android 11) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0.0.0 YaYandexSearch/1",
	"Mozilla/5.0 (Windows NT 10.0) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0 YaBrowser/23 Safari/537.36 search",
	"Mozilla/5.0 (X11; Linux) libhttp/1.0",
	"Mozilla/5.0 (X11; Linux) python-http/1.0",
	"Mozilla/5.0 (Linux; Android 12; HUAWEI) AppleWebKit/537.36 HMSCore/6.11 Chrome/124.0 Mobile Safari/537.36",
	"Mozilla/5.0 (Linux; Android 12) AppleWebKit/537.36 GMSCore Chrome/124.0 Mobile Safari/537.36",
	"Mozilla/5.0 (Linux; Android 12) AppleWebKit/537.36 PageScore Chrome/124.0 Mobile Safari/537.36",
	"Mozilla/5.0 (Linux; Android 12) AppleWebKit/537.36 robot_ Chrome/124.0",
	"Mozilla/5.0 cubot and also somebot/1.0",
	"Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/15.6 Safari/605.1.15",
	"Mozilla/5.0 (X11; Linux x86_64; rv:125.0) Gecko/20100101 Firefox/125.0",
	"Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0.0.0 Safari/537.36 Edg/124.0.0.0",
	"curl/8.4.0",
	"Wget/1.21",
	"",
];

describe('0.12.0: the rewritten bot check', (): void => {

	afterEach((): void => {
		vi.restoreAllMocks();
	});

	test('no pattern uses lookbehind, which Safari < 16.4 cannot compile', (): void => {
		for (const pattern of BOT_PATTERNS) expect(pattern).not.toMatch(/\(\?<[!=]/);
	});

	test('gives exactly the answers the old lookbehind expression gave', (): void => {
		const differences: string[] = CORPUS.filter((ua: string) => isBot(ua) !== OLD_REGEX.test(ua) && ua !== '');
		expect(differences).toEqual([]);
		// The corpus must exercise both answers, or the comparison proves little.
		expect(CORPUS.filter(ua => ua && isBot(ua)).length).toBeGreaterThan(8);
		expect(CORPUS.filter(ua => ua && !isBot(ua)).length).toBeGreaterThan(8);
	});

	test('does not build a RegExp per call', (): void => {
		const RealRegExp: RegExpConstructor = window.RegExp;
		const built = vi.fn();
		(window as any).RegExp = new Proxy(RealRegExp, {
			construct(target: RegExpConstructor, args: any[]): object { built(); return new target(...(args as [string, string])); },
			apply(target: RegExpConstructor, _this: unknown, args: any[]): RegExp { built(); return target(...(args as [string, string])); },
		});
		try {
			for (let i = 0; i < 20; i++) isBot(CORPUS[i % CORPUS.length]);
		} finally {
			(window as any).RegExp = RealRegExp;
		}
		expect(built).not.toHaveBeenCalled();
	});
});
