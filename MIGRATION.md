# Migrating a project from Bloomsight to blooms.ai

This library talks to **two** backends, and which one it uses is decided by a
single config field.

| | Where it lives | What selects it |
|---|---|---|
| **B1** — the standalone Bloomsight server | everything in `src/` except `src/b2/` | the default |
| **B2** — Bloomsight inside blooms.ai | `src/b2/` | `target: 'blooms-ai'` |

**Upgrading the library is not a migration.** With no `target`, a project keeps
hitting the same URLs with the same payloads it always did. Nothing about B1's
code was changed to add B2, so a version bump cannot alter how an existing site
behaves.

## Step 1 — bump the library, change nothing else

```html
<script src="https://cdn.jsdelivr.net/npm/@bloomscorp/bloomsight.js@0.8.0/umd/production.js"></script>
<script src="https://cdn.jsdelivr.net/npm/@bloomscorp/bloomsight.js@0.8.0/umd/dom.js"></script>
```

> ⚠️ **The CDN URL form changed in 0.8.0.** It used to be
> `cdn.jsdelivr.net/gh/bloomscorp/bloomsight.js@v0.7.0/...`, served from the git
> tag. From 0.8.0 the bundle is published to npm and jsDelivr serves it from
> there — `/npm/@bloomscorp/bloomsight.js@0.8.0/...`, no `v` on the version.
>
> Old `gh/` URLs keep working for the versions that already have them, so no
> site breaks. But **`gh/...@v0.8.0` does not exist** — `umd/` is no longer
> committed to git. Since every site is re-embedding anyway, use the npm form.

For an Angular project there is no script tag; bump the dependency instead:

```
npm install @bloomscorp/bloomsight.js@^0.8.0
```

```js
init({
  propertyToken: '65d72f0b5e990c6028790156',
  isDevelopmentMode: false,
});
// → still B1, exactly as before
```

**`@bloomscorp/ngx-bloomsight` 1.6.0 needs no release.** It declares
`@bloomscorp/bloomsight.js` as a *peer* dependency with the range
`>=0.7.0 <1.0.0`, which `0.8.0` already satisfies — so the Angular app bumps the
SDK itself and the wrapper is untouched. It also forwards the whole config
object into `init()`, so `target` flows through on its own.

**With `@bloomscorp/ngx-bloomsight` 2.0.0** (published 2026-10-15) the Angular
app never calls `init()` or imports this package; the same fields go to
`provideBloomsight()`:

```ts
provideBloomsight({
  propertyToken: '65d72f0b5e990c6028790156',
  isDevelopmentMode: false,
  target: 'blooms-ai',                          // ← the migration
})
```

2.0.0 needs Angular 19–22 and this package at `>=0.9.2`. Upgrading an app from
1.x is a code change of its own — see ngx-bloomsight's
[MIGRATION.md](https://github.com/bloomscorp/ngx-bloomsight/blob/main/MIGRATION.md) —
so do it first, on the current `target`, and flip `target` as a separate step.

## Step 2 — flip the project, when it is ready

```js
init({
  propertyToken: '65d72f0b5e990c6028790156',   // unchanged, never regenerate it
  isDevelopmentMode: false,
  target: 'blooms-ai',                          // ← the migration
});
```

That is the whole change. The property token stays the same, and
`resolveSimpleEvent` / `resolveDataEvent` call sites stay the same.

### Config reference

| Field | Default | Notes |
|---|---|---|
| `target` | `'bloomsight'` | `'blooms-ai'` moves **events only** |
| `apiBase` | `https://z.bloomscorp.com` | B2 only. Point one project at staging first |
| `onError(err)` | — | Every B2 failure, with the server's own code |
| `debug` | `false` | Full logging without `isDevelopmentMode` |

## What changes when a project is on B2

**Email does not move with `target`.** `sendEmail` goes to the standalone
server whatever `target` says. Email has its own switch, `configureEmail()`
(below), so the two move independently.

**Page views are collected from 0.12.0.** Up to 0.11, `pageViewObserver()`
was a no-op under B2 because blooms.ai had no page-view endpoint, so a migrated
site lost its page views. See
[0.11 → 0.12: moving page views to blooms.ai](#011--012-moving-page-views-to-bloomsai).

**Events carry more.** B2 sends `occurredAt` (when the event happened, not when
it arrived) and a real `sessionId`, instead of B1's `newSession` boolean.

**Geo is resolved server-side.** B2 omits `ipAddress`, `city`, `region` and
`countryCode`; blooms.ai derives all four from the request's edge headers. So B2
never calls `/service/get-my-ip` — one fewer request per session, and better
data.

**Beacons survive navigation.** B2 sends with `keepalive: true`, so an event
fired from a link that navigates away is no longer cancelled. From 0.12.0 it
also batches, retries, and hands whatever is still waiting to
`navigator.sendBeacon` when the page is closed (below).

**The bot check no longer latches.** B1 sets `config.stopAll = true` the first
time it sees a bot user agent, which disables tracking for the rest of the page.
B2 skips that one event instead.

**Failures are visible.** This is the important one for whoever runs a cutover.
B1 reports failures with a `console.log` that only appears in development mode,
so a misconfigured site looks identical to a working one: the page behaves
normally and no data arrives. B2 always calls `onError`, logs everything in
`debug` mode, and otherwise warns **once per distinct failure code** so a broken
cutover is visible in the console without flooding it.

**The property pre-flight no longer kills the SDK.** B1 hard-stops everything
when its property lookup does not match. B2 only warns: the server authenticates
every beacon against the website's allowed origins anyway, so it is the authority
— and a client-side kill switch on information the client cannot be trusted about
only makes mistakes harder to diagnose.

## 0.11 → 0.12: moving page views to blooms.ai

blooms.ai has a page-view endpoint now (blooms.ai
documentation/bloomsight/page-views.md), and 0.12.0 sends to it. **For a site
already on `target: 'blooms-ai'`, the upgrade is the migration:** bump the
version, and page views start arriving. Nothing else in the site changes.

```html
<script src="https://cdn.jsdelivr.net/npm/@bloomscorp/bloomsight.js@0.12.0/umd/production.js"></script>
```

```
npm install @bloomscorp/bloomsight.js@^0.12.0
```

A site still on B1 (no `target`) keeps sending page views to the standalone
server, to the same URL with the same fields. It moves with events, when
`target: 'blooms-ai'` is added, as in Step 2.

### Order of work

1. **blooms.ai first.** The page-view endpoint and its report must be live on
   the blooms.ai the site points at (`apiBase`, default production). If the
   site's events already go there, the website and its allowed origins are set
   up already. Page views use the same check.
2. **Bump one site** to 0.12.0 and watch the website's page-view report. Use
   `debug: true` or `onError` to see failures.
3. **Then the rest.** No `init()` change is needed for any of them.

To roll back page views alone, pin the site to 0.11.0 again. Events keep going
to blooms.ai either way.

### What is sent

`POST {apiBase}/api/bloomsight/ingest/pageview`, one view or a batch
`{property, pageViews: [...]}` of up to 50:

| Field | Value |
|---|---|
| `property` | the property token |
| `url` | the full `location.href` (B1 sends only the path, as `url`) |
| `path` | `location.pathname`, or the `path` given to `pageView()` |
| `title` | `document.title`, or the `title` given to `pageView()` |
| `referrer` | `document.referrer` for the first view of the page load, then the previous in-app URL |
| `utmSource` `utmMedium` `utmCampaign` `utmTerm` `utmContent` | from the query string |
| `userId`, `sessionId` | the visitor id (`bs-user-token`) and the B2 session id |
| `occurredAt` | when the navigation happened (ISO 8601) |
| `newUser` `returningUser` `newSession` `debounce` | the same meanings as B1 |
| `browserName` `browserVersion` `osName` `deviceType` `isDesktopModeEnabled` | as for events |

IP and location are not sent; blooms.ai derives them from the request, as it
does for events. `stopPageViewEvent` and `stopAll` still turn page views off.

blooms.ai derives `path` from `url`. To record a virtual page,
`pageView({path})` therefore also sets `url` to that path on the site's origin.

### The calls

- **`pageViewObserver()`**, unchanged. Call it on every navigation;
  ngx-bloomsight does this for you. The view is recorded after the visitor has
  stayed **2 seconds**. A newer navigation cancels a view still waiting, and the
  page is captured at the moment of navigation. Up to 0.11, clicking quickly
  through three pages sent three views, all of the last page.
- **`pageView({path?, title?})`**, new. Records one view **now**, with no
  dwell. It is for pages the router does not see, such as a step in a wizard or
  a modal, or for recording under another path or title. It works on B1 too.

### Delivery

Events and page views share a queue. Calls made close together go as one
request. A failure that is not the server's final answer (network, 408, 429,
5xx, rate-limited) is retried twice more, after 1 s and 2 s. At most 50 items
wait. On `pagehide`, or when the page goes hidden, they go by
`navigator.sendBeacon` as a text/plain JSON body (no CORS preflight).
`onError` is called once per item the queue finally gives up on, with the
server's code. `QUEUE_FULL` means items were dropped because more than 50 were
waiting.

Calls made **before `init()`** used to be lost. Now up to 50 are held and sent
once `init()` runs, each with the time and page it was made on.

### Sessions

The B2 `sessionId` now follows the 30-minute inactivity session that also
drives `newSession`. A new id is made when that session resets, and it is shared
by the visitor's tabs (new localStorage key `bs2-session-shared`). Up to 0.11
the id lasted as long as the tab, so the two could disagree. Stored ids, visitor
and session, are kept across the upgrade.

### Consent

`setTrackingEnabled(false)` stops all recording and sending, and discards
anything waiting. Called **before** `init()`, it also keeps `init()` from
writing the visitor id or making any request until `setTrackingEnabled(true)`.
It is not remembered between page loads. Read the visitor's choice from your
own consent store and call it before `init()` on each page. Email
(`sendEmail`) is not affected.

```js
setTrackingEnabled(hasAnalyticsConsent());
init({ propertyToken: '…', isDevelopmentMode: false, target: 'blooms-ai' });
```

### Also fixed in 0.12, on both targets

The B1 UTM parser dropped the first parameter. B1's `referredUrl` was always
empty after the first view. A site's own `stopAll: true` was overwritten by
`init()`. A second `init()` re-added listeners and recounted the tab. The bot
check threw on Safari < 16.4. Storage errors could break the host page. Most
Firefox and Safari visitors were reported as `WebView`. Server-side rendering
crashed. CHANGELOG.md lists them all.

## Codes you are likely to see in `onError`

| Code | Meaning |
|---|---|
| `ORIGIN_REJECTED` | The page's origin is not allowed for this website. Add it to the website's allowed origins in blooms.ai |
| `UNKNOWN_PROPERTY` | The property token does not exist in blooms.ai — it has not been imported yet |
| `EVENT_PROPERTY_MISMATCH` | The event token belongs to a different website |
| `EVENT_ARCHIVED` | The event was archived and no longer accepts data |
| `PROPERTY_HOST_MISMATCH` | Advisory. The page is on a host this website is not registered for |
| `PROPERTY_PAUSED` | Advisory. The website is paused, so nothing is stored |
| `NETWORK_FAILURE` / `BAD_RESPONSE` | Could not reach blooms.ai, or it did not return JSON (after the retries, for events and page views) |
| `QUEUE_FULL` | More than 50 events / page views were waiting to be sent, so the oldest was dropped |

## Moving email

Email moves separately from events, with its own switch. It needs no `init()`,
because many sites use the library for email alone and never call it.

```html
<script src="https://cdn.jsdelivr.net/npm/@bloomscorp/bloomsight.js@0.10.0/umd/production.js"></script>
<script>configureEmail({ target: 'blooms-ai' });</script>
```

or, in a bundled app: `import {configureEmail} from '@bloomscorp/bloomsight.js'`.
A site that calls `init()` can pass `emailTarget` / `emailApiBase` there
instead. If both are given, `configureEmail()` wins.

| `configureEmail` field | Default | Notes |
|---|---|---|
| `target` | `'bloomsight'` | `'blooms-ai'` moves **email only** |
| `apiBase` | `https://z.bloomscorp.com` | blooms.ai only. Not shared with the events `apiBase` |
| `onError(err)` | `init`'s `onError`, if any | Every blooms.ai email failure, with the server's own code |
| `debug` | `false` | Full logging of email sends |

**`sendEmail` does not change.** Same signature and the same multipart fields,
so no form is edited. On blooms.ai:

- it posts to `{apiBase}/api/bloomsight/email/send`. The engine type argument is ignored, because Gmail and SMTP share one pipeline there
- `onSuccess` fires on HTTP 2xx with `success: true`; anything else calls `onError` and the `onError` handler, and warns once per failure code
- no `keepalive`, since its 64 KB cap would drop attachments
- `logOnly` (from `init`) still sends nothing

The default stays the standalone server, so bumping the library is not a
migration for email either. To roll back, remove the `configureEmail` line.

## Rolling back

Remove `target` and redeploy. Events written to blooms.ai in the meantime stay
there; the standalone server never lost anything.

## When the migration is finished

Once no project targets B1, `src/` can be collapsed down to `src/b2/` and this
file deleted. Note that this retires the *layer*, not the *server*: sites pin a
version tag on jsDelivr, so a bundle built against B1 keeps calling B1 forever.
The standalone server retires only when nothing deployed points at it.

## Tests

`test/b2/target-routing.spec.ts` exists to protect one guarantee: **with no
`target`, the library must behave exactly as B1 did.** It asserts both halves —
default traffic goes to the B1 host with B1's field names, and
`target: 'blooms-ai'` goes to the native blooms.ai endpoints with B2's — plus the
payload differences, the `apiBase` override, B2 page views, and that
`target` alone leaves email on B1.

`test/email/email-target.spec.ts` does the same for email: with no setting it
posts to B1 exactly as before. `configureEmail({ target: 'blooms-ai' })` moves
it to blooms.ai without `init()`, and does not move events. `init`'s
`emailTarget` works, and `configureEmail()` beats it. It also covers success
and failure callbacks, `onError`, `apiBase` and `logOnly`.

0.12.0 adds `test/b2/pageview.spec.ts`, `test/b2/transport.spec.ts`,
`test/b2/session.spec.ts`, `test/b1/page-view.spec.ts`, `test/core/*` and
`test/utils/storage.spec.ts`, and `test/ssr/ssr.spec.ts`, which runs in plain
Node (the `ssr` project in `vitest.workspace.ts`).

```
npx vitest run --project browser test/b2/target-routing.spec.ts
```
