import {resolveUserAgent} from "./browser-api";

/**
 * Bot detection.
 *
 * 0.12.0 changes how this list is *run*, not what it matches:
 *
 *   • Five patterns used lookbehind (`(?<! cu)bot`, …), which Safari only
 *     supports from 16.4. On older Safari the `new RegExp(...)` threw a
 *     `SyntaxError` on **every** event call. They are now `LOOKBEHIND_RULES`
 *     below: the same match, followed by a check on the text just before it.
 *   • The combined expression was rebuilt on every call. It is compiled once.
 *
 * `test/utils/bot-handler.spec.ts` asserts the result is identical to the old
 * lookbehind expression over a corpus of real user agents.
 */
export const BOT_PATTERNS: string[] = [
	" daum[ /]",
	" deusu/",
	" yadirectfetcher",
	"(?:^|[^g])news",
	"@",
	"\\(\\)",
	"\\.com",
	"^12345",
	"^<",
	"^[\\w \\.\\-\\(?:\\):]+(?:/v?\\d+(?:\\.\\d+)?(?:\\.\\d{1,10})*?)?(?:,|$)",
	"^[^ ]{50,}$",
	"^\\w+/[\\w\\(\\)]*$",
	"^active",
	"^ad muncher",
	"^amaya",
	"^avsdevicesdk/",
	"^biglotron",
	"^bot",
	"^clamav[ /]",
	"^client/",
	"^cobweb/",
	"^custom",
	"^ddg[_-]android",
	"^discourse",
	"^dispatch/\\d",
	"^downcast/",
	"^duckduckgo",
	"^facebook",
	"^getright/",
	"^gozilla/",
	"^hatena",
	"^hobbit",
	"^hotzonu",
	"^hwcdn/",
	"^jeode/",
	"^jetty/",
	"^jigsaw",
	"^microsoft bits",
	"^movabletype",
	"^mozilla/\\d\\.\\d \\(compatible;?\\)$",
	"^mozilla/\\d\\.\\d \\w*$",
	"^navermailapp",
	"^netsurf",
	"^offline explorer",
	"^postman",
	"^python",
	"^rank",
	"^read",
	"^reed",
	"^rest",
	"^serf",
	"^snapchat",
	"^space bison",
	"^svn",
	"^swcd ",
	"^taringa",
	"^thumbor/",
	"^track",
	"^valid",
	"^w3c",
	"^webbandit/",
	"^webcopier",
	"^wget",
	"^whatsapp",
	"^wordpress",
	"^xenu link sleuth",
	"^yahoo",
	"^yandex",
	"^zdm/\\d",
	"^zoom marketplace/",
	"^{{.*}}$",
	"archive",
	"ask jeeves/teoma",
	"bit\\.ly/",
	"bluecoat drtr",
	"browsex",
	"burpcollaborator",
	"capture",
	"catch",
	"check",
	"chrome-lighthouse",
	"chromeframe",
	"classifier",
	"cloud",
	"crawl",
	"dareboost",
	"datanyze",
	"dejaclick",
	"dmbrowser",
	"download",
	"evc-batch/",
	"feed",
	"firephp",
	"gomezagent",
	"headless",
	"httrack",
	"hubspot marketing grader",
	"hydra",
	"ibisbrowser",
	"images",
	"insight",
	"inspect",
	"iplabel",
	"ips-agent",
	"java(?!;)",
	"library",
	"mail\\.ru/",
	"manager",
	"neustar wpm",
	"node",
	"nutch",
	"offbyone",
	"optimize",
	"pageburst",
	"parser",
	"perl",
	"phantom",
	"pingdom",
	"powermarks",
	"preview",
	"proxy",
	"ptst[ /]\\d",
	"reputation",
	"resolver",
	"retriever",
	"rexx;",
	"rigor",
	"robot",
	"rss",
	"scan",
	"scrape",
	"server",
	"sogou",
	"sparkler/",
	"speedcurve",
	"spider",
	"splash",
	"statuscake",
	"supercleaner",
	"synapse",
	"synthetic",
	"tools",
	"torrent",
	"trace",
	"transcoder",
	"url",
	"virtuoso",
	"wappalyzer",
	"webglance",
	"webkit2png",
	"whatcms/",
	"zgrab"
]

interface ILookbehindRule {
	/** The match itself (global, so every occurrence is checked). */
	match: RegExp;
	/** Disqualifies a match when the text before it ends with this. */
	notPrecededBy: RegExp;
}

/** The five former lookbehind patterns, as `(?<!notPrecededBy)match`. */
const LOOKBEHIND_RULES: ILookbehindRule[] = [
	// (?<! (?:channel/|google/))google(?!(app|/google| pixel))
	{match: /google(?!app|\/google| pixel)/gi, notPrecededBy: / (?:channel\/|google\/)$/i},
	// (?<! cu)bot(?:[^\w]|_|$)
	{match: /bot(?:[^\w]|_|$)/gi, notPrecededBy: / cu$/i},
	// (?<! ya(?:yandex)?)search
	{match: /search/gi, notPrecededBy: / ya(?:yandex)?$/i},
	// (?<!(?:lib))http
	{match: /http/gi, notPrecededBy: /lib$/i},
	// (?<![hg]m)score
	{match: /score/gi, notPrecededBy: /[hg]m$/i},
];

const BOT_REGEX: RegExp = new RegExp(BOT_PATTERNS.join('|'), 'i');

function matchesLookbehindRule(userAgent: string, rule: ILookbehindRule): boolean {
	rule.match.lastIndex = 0;
	let found: RegExpExecArray | null;
	while ((found = rule.match.exec(userAgent)) !== null) {
		if (!rule.notPrecededBy.test(userAgent.slice(0, found.index))) {
			rule.match.lastIndex = 0;
			return true;
		}
		// Retry from the next character, as the engine's own scan would.
		rule.match.lastIndex = found.index + 1;
	}
	return false;
}

export function isBot(agent?: string | null): boolean {
	// Read at call time, not captured at import: nothing touches `navigator`
	// while the module loads, which keeps server-side imports safe.
	const userAgent: string = agent ? agent : resolveUserAgent();

	if (BOT_REGEX.test(userAgent)) return true;
	for (const rule of LOOKBEHIND_RULES) {
		if (matchesLookbehindRule(userAgent, rule)) return true;
	}
	return false;
}

