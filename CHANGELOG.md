

# [0.16.0](https://github.com/bloomscorp/bloomsight.js/compare/v0.15.0...v0.16.0) (2026-12-31)


### Features

* visitor journeys — where on the page a click was, and clicks that did nothing ([6cdb343](https://github.com/bloomscorp/bloomsight.js/commit/6cdb343ddbe3a8a99a7aa52ef7390f411a3ba966))

## What changed in 0.16.0

👣 Visitor journeys (blooms.ai documentation/bloomsight/journeys.md §22).

* Clicks say where on the **page** they were (`py`, `ph`, `vw`, and `fx` for things that stay put while scrolling), for heatmaps.
* **Clicks that did nothing** are marked `dead`: something that looks clickable was clicked, and for 1.5 seconds nothing changed, scrolled, opened, played or navigated. Fields, labels, plain text, new tabs, downloads and embedded content never count.



# [0.15.0](https://github.com/bloomscorp/bloomsight.js/compare/v0.14.0...v0.15.0) (2026-12-31)


### Features

* visitor journeys — remember the last 5 opened tabs, send clicks every 10 seconds ([9d784fa](https://github.com/bloomscorp/bloomsight.js/commit/9d784fae04a9af7a5328d1b957620c40b97e55a3))

## What changed in 0.15.0

👣 Visitor journeys (blooms.ai documentation/bloomsight/journeys.md §21).

* Several links opened in new tabs in a row each keep the page they came from: the last 5 are remembered, 15 seconds each. Before, only the last one was.
* Clicks are sent every 10 seconds, not only when the page is hidden, left or closed, so a crash loses less.



# [0.14.0](https://github.com/bloomscorp/bloomsight.js/compare/v0.13.0...v0.14.0) (2026-12-31)


### Features

* visitor journeys — consent, on-screen spans, views that start with the navigation ([e80f0f6](https://github.com/bloomscorp/bloomsight.js/commit/e80f0f60b1ddad98b5ad1cb46c5382a3b5049026))

## What changed in 0.14.0

👣 Visitor journeys, round 2 (blooms.ai documentation/bloomsight/journeys.md §20). Nothing changes for a
website whose journeys are off.

### Features

* **`setJourneyConsent('granted' | 'denied' | null)`** (and `window.bloomsightJourneyConsent`): the visitor's answer on your own banner; call it on every page load and when they answer. If the website's settings ask for consent, clicks, scrolling and `identify()` wait for `'granted'`; page views, tabs and time do not. The answer travels with the data as `consent`. Taking a yes back unlinks this browser from the person it was joined to.
* `view_end` carries `spans`, when the tab was on screen, so parallel tabs can be drawn truthfully.
* A page the Back button restores from the browser's cache is a new view, `navType: 'bfcache'`.

### Fixes

* **A view starts when the visitor arrives**, not 2 seconds later when the page view is recorded. In 0.13.0 those 2 seconds, and clicks made in them, were counted for the page before.
* **A click on plain text no longer records the text**, which could be a name or an address. Only buttons, links and other controls keep a label.
* Opening another site in a new tab and then moving on in this one no longer counts as leaving.
* A right click is not a click; it can still tell which tab opened a new one.
* `logOnly` sends no journey items.



# [0.13.0](https://github.com/bloomscorp/bloomsight.js/compare/v0.12.0...v0.13.0) (2026-12-30)


### Features

* visitor journeys on blooms.ai — tabs, views, time on page, exits, scroll, clicks, identify() ([4b87766](https://github.com/bloomscorp/bloomsight.js/commit/4b877662a89a162ede43d2a93226a44e79937d17))

## What changed in 0.13.0

👣 **Visitor journeys** on blooms.ai (blooms.ai documentation/bloomsight/journeys.md). Off unless the
website's journey settings in blooms.ai say on; until then nothing extra is sent or stored (only a
5-minute cache of the settings, `bs-jcfg`, in sessionStorage). B1 is untouched.

### Features

* At start-up under `target: 'blooms-ai'` the library reads `GET {apiBase}/api/bloomsight/ingest/journey-config/:token`.
* When on: page views carry `viewId`, `tabId`, `navType`, and `openerTabId` / `openerViewId` for a tab opened from a link in another tab of the site; events carry `viewId` and `tabId`.
* Each view's end is posted to `{apiBase}/api/bloomsight/ingest/journey` through the same delivery queue (batched, retried, sent by beacon on exit): time on screen, active time, how it ended (`next_view`, `hidden`, `pagehide`, `outbound` with the host, `download`), the deepest scroll and when 25/50/75/100% were reached, and the clicks in order (≤200 per view, rage clicks marked).
* **`identify(id)`** (and `window.bloomsightIdentify`): joins a signed-in visitor's devices when the website allows it. Emails and phone numbers are refused.
* Privacy: form fields record only their kind, never a value or label; emails, phone numbers and long numbers are masked in labels and links; clicks inside `data-bs-private` or the website's private selectors are not recorded; browsers sending Global Privacy Control get page views only (unless the site turns that off); `setTrackingEnabled(false)` stops journeys too.
* New storage keys, only while journeys are on: `bs-tab` (sessionStorage), `bs-open` (localStorage, a few seconds, while a link opens a new tab).



# [0.12.0](https://github.com/bloomscorp/bloomsight.js/compare/v0.11.0...v0.12.0) (2026-12-04)


### Features

* page views on blooms.ai, delivery queue and consent switch ([ba14c68](https://github.com/bloomscorp/bloomsight.js/commit/ba14c6882f5949842ffef65326dbe09d769d1ff5))

## What changed in 0.12.0

Page views and events reach blooms.ai with no data loss, plus fixes to defects
that affected every site. **The default target is still B1**, and B1's URLs,
field names, flag meanings and storage keys are unchanged.

### Features

* **page views on blooms.ai.** Under `target: 'blooms-ai'`, `pageViewObserver()` now posts to `{apiBase}/api/bloomsight/ingest/pageview` (it was a no-op). It sends `url`, `path`, `title`, `referrer`, the five UTM fields, `userId`, `sessionId`, `occurredAt`, `newUser` / `returningUser` / `newSession` / `debounce` (B1's meanings), and the browser, OS and device fields. IP and location are derived by the server.
* **`pageView(options?: {path?, title?})`**: record one page view now, with no dwell, optionally under another path or title. Works on both targets; B1 gets its usual payload.
* **`setTrackingEnabled(enabled)`**: a consent / opt-out switch. While it is off, nothing is recorded or sent, anything waiting is discarded, and an `init()` made then does not touch storage or the network until tracking is turned on. Not persisted. Email is not affected.
* **a delivery queue for blooms.ai.** Events and page views made close together go as one batch request (`{property, events: [...]}` / `{property, pageViews: [...]}`, at most 100 / 50 per request and 60 KB per body). Network failures, 408, 429, 5xx and blooms.ai's rate limiter are retried, at most 3 tries in all with 1 s / 2 s backoff. At most 50 items wait; past that the oldest is dropped and reported as `QUEUE_FULL`. On `pagehide` or when the page goes hidden, what is waiting goes by `navigator.sendBeacon` as a text/plain JSON body.
* **calls made before `init()` are kept.** Up to 50 are held and sent once `init()` has started, each with the time and page it was made on (both targets). They used to be dropped.
* the B2 `sessionId` now follows the 30-minute inactivity session: a new id exactly when that session resets, shared across the visitor's tabs (new key `bs2-session-shared`, localStorage). `bs2-session-id` is kept.
* new visitor and session ids use `crypto.randomUUID()` where the browser has it. Ids already stored are kept.
* `pageView` and `setTrackingEnabled` are window globals for script-tag sites, defined only where the site has no global of that name already.
* `IPageViewOptions` type export.

### Bug Fixes

* **B1 UTM**: the first query parameter was lost (`new URLSearchParams(href)`), and that is nearly always `utm_source`. Hash routes (`/#/page?utm_source=…`) are now read too.
* **B1 `referredUrl`** was empty after the first page view. It was read from `bs-start-url`, which nothing wrote. It is now the previous view's URL (`startUrl`, the key B1 has always written).
* **page-view timer**: the 2-second timer was never cancelled and read the URL when it fired, so clicking through A → B → C quickly sent three views, all of C. The page is now captured at navigation, and a newer navigation cancels the view still waiting. Both targets.
* **`stopAll: true`** set by a site was overwritten by `init()`: B1 reset it to false once the property check passed, and B2 always did.
* **`init()` is idempotent.** Calling it again added five more activity listeners, counted the tab again in `bs-active-tabs-count`, and turned a new visitor into a returning one. A repeat with the same settings now does nothing. One with different settings applies them without redoing that work.
* **bot check on Safari < 16.4**: five patterns used regex lookbehind, so building the expression threw a `SyntaxError` on every event there. They are rewritten without lookbehind and give the same results (checked against the old expression in the tests). The expression is compiled once instead of on every call.
* **storage**: every `localStorage` / `sessionStorage` access, and the `JSON.parse` of `bs-event-list`, could throw (private mode, sandboxed iframes, blocked site data, full quota, a corrupted value). They are now guarded, with an in-memory fallback for keys that could not be written. `removeKeyFromSessionStore` checked the key in localStorage.
* **WebView detection**: any browser without `navigator.userAgentData` counted as a WebView, so most Firefox and Safari visitors, and Chrome on plain HTTP, were reported as `WebView`.
* **server-side rendering**: `resolveDevice()`, `isDesktopModeEnabled()`, `initSession()` and `sendEmail()` crashed outside a browser. Every public function is now a no-op when `typeof window === 'undefined'`, and nothing reads `window` / `document` / `matchMedia` / `screen` at import.
* B1's bot latch (`config.stopAll = true`) threw a `TypeError` when an event fired before `init()`.

### Tests and gates

* new specs for every item above, with `fetch` and `sendBeacon` stubbed. Nothing reaches a server.
* `vitest.workspace.ts`: the browser project runs one file at a time (all spec iframes share one origin's storage), and a new `ssr` project runs `test/ssr` in plain Node.
* `verify:package` expects the two new exports and calls every export in Node to check it is a server-side no-op. `verify:umd` checks the new globals and B2 page views from the built bundle.



# [0.11.0](https://github.com/bloomscorp/bloomsight.js/compare/v0.10.0...v0.11.0) (2026-11-12)


### Features

* bot check and honeypot for email on blooms.ai ([51f78ef](https://github.com/bloomscorp/bloomsight.js/commit/51f78ef06b9446e82be0dc537ef067fdc0cdc53a))

# [0.10.0](https://github.com/bloomscorp/bloomsight.js/compare/v0.9.2...v0.10.0) (2026-10-25)


### Bug Fixes

* sendEmail threw in the UMD bundle (0.8.0–0.9.2), and gate on running it ([812bb78](https://github.com/bloomscorp/bloomsight.js/commit/812bb785df7e4f19b4832fccf5fd083194633a4a))


### Features

* configureEmail() moves email to blooms.ai, independent of events ([00e4ba6](https://github.com/bloomscorp/bloomsight.js/commit/00e4ba687ba4555bb3ee48a33d1b5d7375757e25))

## [0.9.2](https://github.com/bloomscorp/bloomsight.js/compare/v0.9.1...v0.9.2) (2026-10-15)


### Bug Fixes

* depend on bmx-pastebox 1.1.0, and gate on a Node consumer loading the package ([b09eb28](https://github.com/bloomscorp/bloomsight.js/commit/b09eb28cf6222377a64664f3af4beee86fd23859))
* run the export gate after bundle, not before ([1a9ec3e](https://github.com/bloomscorp/bloomsight.js/commit/1a9ec3ea3935c8901303d8692dc46ba8719513b7))

## [0.9.1](https://github.com/bloomscorp/bloomsight.js/compare/v0.9.0...v0.9.1) (2026-10-12)


### Bug Fixes

* stop the bundle step writing declarations into dist/ ([ab27f86](https://github.com/bloomscorp/bloomsight.js/commit/ab27f8679a8b7803618d05ca3a034f3181aaffe7))

# [0.9.0](https://github.com/bloomscorp/bloomsight.js/compare/v0.8.0...v0.9.0) (2026-10-12)


### Bug Fixes

* ship EmailEngineTypeEnum at runtime and accept plain strings (P6) ([55ece65](https://github.com/bloomscorp/bloomsight.js/commit/55ece6561db0bf8d98c2b99bbd2ece0fa3be88fe))

# [0.8.0](https://github.com/bloomscorp/bloomsight.js/compare/v0.7.0...v0.8.0) (2026-10-08)


### Bug Fixes

* **ci:** stop husky's stdout from corrupting the packaging check ([769bf60](https://github.com/bloomscorp/bloomsight.js/commit/769bf60121da426cf9396ede68b7e875a57ea2e9))
* make platform detection testable instead of machine-dependent ([bba1918](https://github.com/bloomscorp/bloomsight.js/commit/bba19181dbff5618b1bd609d6180eb7ccf5c6551))


### Features

* add blooms.ai (B2) target alongside the standalone backend ([0f095c4](https://github.com/bloomscorp/bloomsight.js/commit/0f095c47e3ff954e8b2c4355ab9a4253727cf65f))

# [0.6.0](https://github.com/bloomscorp/bloomsight.js/compare/v0.5.0...v0.6.0) (2025-07-23)


### Features

* add support for custom SMTP server ([d26f01c](https://github.com/bloomscorp/bloomsight.js/commit/d26f01ce26dd7f532cd444203ef2c1990928a728))

# [0.5.0](https://github.com/bloomscorp/bloomsight.js/compare/v0.4.1...v0.5.0) (2025-02-16)


### Bug Fixes

* improve platform detection ([ba36526](https://github.com/bloomscorp/bloomsight.js/commit/ba365269408bcf6770388ec52318d84198249a91))


### Features

* add browser version as metadata ([8871935](https://github.com/bloomscorp/bloomsight.js/commit/887193587295f25fa786637bb1ec7d31231c5cfe))
* add desktop site mode detection ([58ab759](https://github.com/bloomscorp/bloomsight.js/commit/58ab7597df9c7e9cc56cc1d72223d91094dccc6e))
* add WebView as a device type ([9a1555f](https://github.com/bloomscorp/bloomsight.js/commit/9a1555f78783926fe126ab4704f35e99db9d45fe))


### Performance Improvements

* improve webview detection logic ([a0ed98c](https://github.com/bloomscorp/bloomsight.js/commit/a0ed98cb8d7bf3e04547f99af6a9d1cff53d4c87))

## [0.4.1](https://github.com/bloomscorp/bloomsight.js/compare/v0.4.0...v0.4.1) (2024-08-01)


### Bug Fixes

* add fix for SyntaxError during JSON.parse ([e0fe5fe](https://github.com/bloomscorp/bloomsight.js/commit/e0fe5fe5c2dd5987cb70a91e05c8f0e8838c3d61))
* manage debounce on a single session ([6a0dc5e](https://github.com/bloomscorp/bloomsight.js/commit/6a0dc5e5d1e05029066e286429a11ae0d2f55627))

# [0.4.0](https://github.com/bloomscorp/bloomsight.js/compare/v0.3.15...v0.4.0) (2024-05-21)


### Features

* add event resolution using DOM ([988d55b](https://github.com/bloomscorp/bloomsight.js/commit/988d55b51082356423e4ab12be3d34b5f6e3f022))

## [0.3.15](https://github.com/bloomscorp/bloomsight.js/compare/v0.3.14...v0.3.15) (2024-05-18)


### Performance Improvements

* improve page view tracking with location info ([794f1f0](https://github.com/bloomscorp/bloomsight.js/commit/794f1f0242e99fb936e4645444b34d9f546a4db9))

## [0.3.14](https://github.com/bloomscorp/bloomsight.js/compare/v0.3.13...v0.3.14) (2024-05-17)


### Bug Fixes

* add fix for debounce issue ([dbfbfac](https://github.com/bloomscorp/bloomsight.js/commit/dbfbfac3ad699102b38c2d8951ae87b5cc6051c9))


### Performance Improvements

* optimise location metadata API request ([682b4e1](https://github.com/bloomscorp/bloomsight.js/commit/682b4e18f856b6a264c348de8418c81a3ac42d5c))

## [0.3.13](https://github.com/bloomscorp/bloomsight.js/compare/v0.3.12...v0.3.13) (2024-05-14)


### Bug Fixes

* resolve url without base url ([5286a49](https://github.com/bloomscorp/bloomsight.js/commit/5286a4986c2bd3d181e5727b5016d2b69249f282))

## [0.3.12](https://github.com/bloomscorp/bloomsight.js/compare/v0.3.11...v0.3.12) (2024-05-14)

## [0.3.11](https://github.com/bloomscorp/bloomsight.js/compare/v0.3.10...v0.3.11) (2024-05-14)


### Bug Fixes

* handle www while validating hostname ([4ef2c44](https://github.com/bloomscorp/bloomsight.js/commit/4ef2c4404a7ccc4808aa11888931563e278197c6))

## [0.3.10](https://github.com/bloomscorp/bloomsight.js/compare/v0.3.9...v0.3.10) (2024-05-11)


### Bug Fixes

* add fix for new session always true issue ([6953f67](https://github.com/bloomscorp/bloomsight.js/commit/6953f67565231447e301a5f4bad60778d36b9e75))

## [0.3.9](https://github.com/bloomscorp/bloomsight.js/compare/v0.3.8...v0.3.9) (2024-05-08)


### Bug Fixes

* update load to DOMContentLoaded event for page view ([178fe3a](https://github.com/bloomscorp/bloomsight.js/commit/178fe3ab1d8d32530b85a02621a6c66c306c0c66))

## [0.3.8](https://github.com/bloomscorp/bloomsight.js/compare/v0.3.7...v0.3.8) (2024-05-03)


### Bug Fixes

* add fix for sendEmail method ([533f746](https://github.com/bloomscorp/bloomsight.js/commit/533f746bd5e5c217715ee95f37638635a49c30b7))

## [0.3.7](https://github.com/bloomscorp/bloomsight.js/compare/v0.3.6...v0.3.7) (2024-04-30)


### Bug Fixes

* add fix for wrong chrome spelling ([28558ff](https://github.com/bloomscorp/bloomsight.js/commit/28558ff25edd91ad53df15c75cb8f63626c1fbba))

## [0.3.6](https://github.com/bloomscorp/bloomsight.js/compare/v0.3.5...v0.3.6) (2024-04-30)


### Bug Fixes

* remove metainfo restriction for sendEmail ([13e9f6e](https://github.com/bloomscorp/bloomsight.js/commit/13e9f6ea9db979177fe9d64cbcc1f0bbf34e3af0))

## [0.3.5](https://github.com/bloomscorp/bloomsight.js/compare/v0.3.4...v0.3.5) (2024-04-19)


### Bug Fixes

* add minor fix for browser context issue ([8ea9ac0](https://github.com/bloomscorp/bloomsight.js/commit/8ea9ac0eb2b27a664ada940d00d246019b839064))

## [0.3.4](https://github.com/bloomscorp/bloomsight.js/compare/v0.3.3...v0.3.4) (2024-04-19)


### Bug Fixes

* add support for non-browser environment ([76839ed](https://github.com/bloomscorp/bloomsight.js/commit/76839ed9648cbe1c95ff0beb71cd414200bcbf3f))

## [0.3.3](https://github.com/bloomscorp/bloomsight.js/compare/v0.3.2...v0.3.3) (2024-04-14)


### Bug Fixes

* add callback handlers for sendEmail ([67a0352](https://github.com/bloomscorp/bloomsight.js/commit/67a0352efdbf713a82d1db31cd15de1374ecf393))

## [0.3.2](https://github.com/bloomscorp/bloomsight.js/compare/v0.3.1...v0.3.2) (2024-04-13)


### Bug Fixes

* add fix for email request content-type issue ([b7c8a3f](https://github.com/bloomscorp/bloomsight.js/commit/b7c8a3f728bf87bcd12b92e68777cc803821096f))

## [0.3.1](https://github.com/bloomscorp/bloomsight.js/compare/v0.3.0...v0.3.1) (2024-04-07)

# [0.3.0](https://github.com/bloomscorp/bloomsight.js/compare/v0.2.0...v0.3.0) (2024-04-05)


### Features

* add hostname validation ([b2c9e1b](https://github.com/bloomscorp/bloomsight.js/commit/b2c9e1b7c930a67c2e802bcfada0d19b72036e2e))

# [0.2.0](https://github.com/bloomscorp/bloomsight.js/compare/v0.1.4...v0.2.0) (2024-03-13)


### Features

* add api to send email ([fc207ac](https://github.com/bloomscorp/bloomsight.js/commit/fc207ac46bcc043bb910df265ade3172f54d558a))

## [0.1.4](https://github.com/bloomscorp/bloomsight.js/compare/v0.1.3...v0.1.4) (2024-03-03)


### Performance Improvements

* optimize bundle size ([7fdfe3e](https://github.com/bloomscorp/bloomsight.js/commit/7fdfe3e08af52c2f08a7f137044976326dde7f75))

## [0.1.3](https://github.com/bloomscorp/bloomsight.js/compare/v0.1.2...v0.1.3) (2024-03-03)


### Bug Fixes

* attach event handlers to `window` for umd ([690539f](https://github.com/bloomscorp/bloomsight.js/commit/690539fb0c36352a85dbbf3737bff4a7d289020a))


### Performance Improvements

* improve bot detection ([af7cfff](https://github.com/bloomscorp/bloomsight.js/commit/af7cfff87ba144d76b674de81a3326391fb5bd47))

## [0.1.2](https://github.com/bloomscorp/bloomsight.js/compare/v0.1.1...v0.1.2) (2024-02-22)

## [0.1.1](https://github.com/bloomscorp/bloomsight.js/compare/v0.1.0...v0.1.1) (2024-02-22)


### Bug Fixes

* remove setTimeout for page view ([5c24e83](https://github.com/bloomscorp/bloomsight.js/commit/5c24e83bf1e5d335256ab590e63c8f0e8bd175fe))


### Performance Improvements

* change `sourcemap`` to `false` to reduce overall size ([88436b6](https://github.com/bloomscorp/bloomsight.js/commit/88436b6adabf75f45cb9259869f25f8bd0fe88fb))

# 0.1.0 (2024-02-22)


### Bug Fixes

* add initializer function ([adc0a6d](https://github.com/bloomscorp/bloomsight.js/commit/adc0a6d142ac87057cf958be8352711e59969fa1))
* add page view initializer ([92ebaff](https://github.com/bloomscorp/bloomsight.js/commit/92ebaffe121996ca6ec9b10b23569c901535ef38))
* minor type fix ([029a911](https://github.com/bloomscorp/bloomsight.js/commit/029a9115a0f6e99eb08485add36e2b75c526b7f0))
* store referred url when `logOnly` is `true` ([17155e2](https://github.com/bloomscorp/bloomsight.js/commit/17155e2c94c629341b6b6734ad6357d7f73a4851))


### Features

* add base transmission support ([2b21c57](https://github.com/bloomscorp/bloomsight.js/commit/2b21c573600783883590086cf13772b9dae1b4f4))
* add basic get http api ([5fb4017](https://github.com/bloomscorp/bloomsight.js/commit/5fb4017dba0a231fff5cba2c5e26126d21dcf206))
* add config to manage web api page view observer ([3c009c1](https://github.com/bloomscorp/bloomsight.js/commit/3c009c1cf67f2458c87924c261365cc06e8fe4f2))
* add data event api ([c79cbc4](https://github.com/bloomscorp/bloomsight.js/commit/c79cbc4a3c2713d67faf90e04fe2dfc18c2774c0))
* add initial config support ([f9dfc71](https://github.com/bloomscorp/bloomsight.js/commit/f9dfc712f41cb506413eca6c9a16b264bc310b9c))
* add location detection api implementation ([0b75d1b](https://github.com/bloomscorp/bloomsight.js/commit/0b75d1b6b722bb53e0914f95a4096104d1d7e06d))
* add location info interface ([520d514](https://github.com/bloomscorp/bloomsight.js/commit/520d514de4402e6b46487495e603c2277dc59af3))
* add log only support ([fd75512](https://github.com/bloomscorp/bloomsight.js/commit/fd755123e13de2bf7dc712eee31fa62db422d831))
* add observePageViewViaWebAPI option ([fca961b](https://github.com/bloomscorp/bloomsight.js/commit/fca961bd33130ff9bcef4c195d4911079d51494f))
* add page view event handler ([1ab5993](https://github.com/bloomscorp/bloomsight.js/commit/1ab59933477ce4227a2da7e4bba38e6ddcf8c337))
* add page view listener ([dc128c8](https://github.com/bloomscorp/bloomsight.js/commit/dc128c8625788a70cc8bccf13e9a70f8d3b4a727))
* add simple event handler ([d22530a](https://github.com/bloomscorp/bloomsight.js/commit/d22530a5b987c0bf4a64cb320b6de38226a879e9))
* add stop flag for individual service ([65945a5](https://github.com/bloomscorp/bloomsight.js/commit/65945a5870c0aa515cd215e68e1c1be989de2e5c))
* add support for filtering bot UA ([8006498](https://github.com/bloomscorp/bloomsight.js/commit/800649845c8728633dbc44e70bf1af6b5175c97a))
* add support for local storage ([b502731](https://github.com/bloomscorp/bloomsight.js/commit/b5027311b19e76652998166fec35391b3882260b))
* add support for location detection ([931eb4f](https://github.com/bloomscorp/bloomsight.js/commit/931eb4f57e3025ab1887cfb8769f0be986511066))
* add support for platform detection ([a08ba7c](https://github.com/bloomscorp/bloomsight.js/commit/a08ba7c013578e3f217aa90f6ab796f644cf8c37))
* add support for session detection ([f3062f4](https://github.com/bloomscorp/bloomsight.js/commit/f3062f4624264e00be633c0f0008aeb02f1a69c6))
* add support for session storage ([fcc970b](https://github.com/bloomscorp/bloomsight.js/commit/fcc970b65e6ce99f712b9798a48651f298817bd0))
* add support for user detection ([32ca949](https://github.com/bloomscorp/bloomsight.js/commit/32ca94933f0c20fa66811dca4425ccf6ae50b88c))
* add support to log event per session ([8e482a7](https://github.com/bloomscorp/bloomsight.js/commit/8e482a78fa03980e2c8d70fdd2a4fd47cce00787))
* add tsup config file ([e3ff2f9](https://github.com/bloomscorp/bloomsight.js/commit/e3ff2f96681fab21264d08feb1c85eb3be5311d9))
