# Using `@bloomscorp/bloomsight.js`

The public surface as of 0.12.0. The library has two backends: the standalone
Bloomsight server (**B1**, the default) and Bloomsight in blooms.ai (**B2**,
with `target: 'blooms-ai'`). Every call works on both. MIGRATION.md covers
moving a site from B1 to B2.

## Loading

Script tag. The functions are window globals:

```html
<script src="https://cdn.jsdelivr.net/npm/@bloomscorp/bloomsight.js@0.12.0/umd/production.js"></script>
<!-- optional click helper, after the core -->
<script src="https://cdn.jsdelivr.net/npm/@bloomscorp/bloomsight.js@0.12.0/umd/dom.js"></script>
```

Bundled app:

```ts
import {init, resolveSimpleEvent, resolveDataEvent, pageViewObserver, pageView,
        setTrackingEnabled, sendEmail, configureEmail} from '@bloomscorp/bloomsight.js';
```

Angular apps use `@bloomscorp/ngx-bloomsight`, which calls these for you.

## Functions

| Call | What it does |
|---|---|
| `init(config: IConfig)` | Starts the SDK. Safe to call more than once: a repeat with the same settings does nothing, and new settings are applied without re-adding listeners or recounting the tab |
| `resolveSimpleEvent(token, label?)` | Records an event. `label` is accepted and ignored |
| `resolveDataEvent(token, data, label?)` | Records an event with data |
| `pageViewObserver()` | Call on every navigation. The page is recorded after the visitor has stayed 2 s. A newer navigation cancels a view still waiting |
| `pageView(options?: IPageViewOptions)` | **0.12.0.** Records one page view now, with no dwell. `{path?, title?}` record it under another path or title |
| `setTrackingEnabled(enabled: boolean)` | **0.12.0.** Consent / opt-out. Off means nothing is recorded or sent, and anything waiting is discarded. Before `init()`, it also keeps `init()` from writing storage or making requests until it is turned on. Not persisted |
| `sendEmail(engine, engineId, templateId, ownerId, form, onSuccess, onError)` | Sends a form through an email template |
| `configureEmail(options: IEmailConfig)` | Chooses where email goes, independent of `target` |

Calls made before `init()` are held, up to 50, and sent once it runs. On the
server (`typeof window === 'undefined'`) every function does nothing.

### Window globals

`init`, `resolveSimpleEvent`, `resolveDataEvent`, `pageViewObserver`,
`sendEmail`, `configureEmail`, and from 0.12.0 `pageView` and
`setTrackingEnabled`. The two new ones are only defined if the page has no
global of that name already.

## Config (`IConfig`)

| Field | Default | |
|---|---|---|
| `propertyToken` | — | required |
| `isDevelopmentMode` | — | required. Logs everything. B1 also skips its property check |
| `stopSimpleEvent` `stopDataEvent` `stopPageViewEvent` | `false` | turn one kind off |
| `stopAll` | `false` | turn everything off. Kept as set from 0.12.0 (it used to be overwritten by `init()`) |
| `logOnly` | `false` | build payloads, send nothing |
| `target` | `'bloomsight'` | `'blooms-ai'` sends events and page views to blooms.ai |
| `apiBase` | `https://z.bloomscorp.com` | blooms.ai origin (B2 only) |
| `onError(error: IBloomsightError)` | — | every B2 failure, with the server's code |
| `debug` | `false` | B2 logging without `isDevelopmentMode` |
| `emailTarget`, `emailApiBase` | — | the email switch, if `configureEmail()` is not used |

## Delivery to blooms.ai

Events and page views are queued. Calls close together go as one request.
Network failures, 408, 429 and 5xx are retried, at most 3 tries in all. At most
50 items wait. When the page is closed or hidden, what is waiting goes by
`navigator.sendBeacon`. `onError` hears about each item the queue gives up on.

## Storage

| Key | Where | |
|---|---|---|
| `bs-user-token` | localStorage | visitor id |
| `bs-event-list` | localStorage | tokens already fired this session |
| `bs-session-last-activity`, `bs-session-end` | localStorage | the 30-minute session |
| `bs-active-tabs-count`, `bs-debounce-tracked` | localStorage | tab count, debounce mark |
| `bs2-session-shared` | localStorage | **0.12.0.** The current B2 session id, shared by tabs |
| `bs-tab-tracked`, `startUrl`, `bs-page-views` | sessionStorage | per-tab page-view bookkeeping |
| `bs-ip`, `bs-city`, `bs-region`, `bs-country` | sessionStorage | B1 location |
| `bs2-session-id` | sessionStorage | this tab's B2 session id |

If storage is unavailable or full, the SDK keeps working from memory for that
page.
