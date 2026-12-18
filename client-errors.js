// @ts-check
/**
 * client-errors.js — the pure RULES of the client error log: what gets captured, and how what is captured is
 * ordered and retained.
 *
 * No DOM, no Firebase: the "humble object" core of getClientErrors() in analytics-client.js, which keeps only
 * the I/O (three queries — unresolved, resolved, the expired — and the deletes). Tested by client-errors.test.mjs.
 *
 * Records are plain objects shaped like a Firestore doc: { id, resolved, timestamp, resolvedAt }, the times
 * Firestore Timestamps or absent. The helpers only call `.toMillis?.()`, so any object of that shape works.
 */

import { NAV_PAGES } from './nav-destinations.js';

/** Origins the app's OWN dependencies load from — a crash inside those is a real failure. */
const APP_SCRIPT_ORIGINS = ['www.gstatic.com', 'cdn.jsdelivr.net'];

/**
 * PURE: should this error reach the Error Log?
 *
 * A filter too NARROW leaves visible noise; a filter too BROAD silently swallows real errors and nothing ever
 * says so. That failure is invisible by construction, so these filters need tests more than most code.
 * @param {string} message trimmed error message
 * @param {string} src     source URL (window.onerror) or the current pathname
 * @param {string} hostname `location.hostname`
 * @param {string} [stack] the error's stack, when it has one. An unhandled rejection carries no
 *                         source URL, so its stack is the only place that names the script it came from
 * @returns {boolean} true → write it to Firestore
 */
export function shouldReport(message, src, hostname, stack = '') {
    // Cross-origin script errors arrive as the literal string "Script error." with no useful
    // stack — useless and very frequent from browser extensions.
    if (!message || message === 'Script error.') return false;

    // Chrome fires this for layout side-effects of third-party content; cosmetic, unactionable.
    if (message.includes('ResizeObserver loop')) return false;

    // The DECLARATIVE cross-document view transition the app opts into (`@view-transition { navigation: auto
    // }`, shared.css) emits these whenever the browser abandons one. Not thrown app code (no stack; the app
    // never calls startViewTransition()), so it surfaces as an unhandled rejection, and the navigation it
    // names has already completed correctly.
    //
    // Three wordings, one cause: Chromium's worded skip, the DOMException when the document stops being fully
    // active mid-navigation (aborted), and the one when it is SKIPPED (below). Each MATCHED IN FULL, not on a
    // fragment: "Transition was aborted" alone would also swallow a future overlay or animation failure, and
    // this log's failure direction is the filter that is too broad.
    if (message.includes('Skipping view transition')) return false;
    if (message.includes('Transition was aborted because of invalid state')) return false;
    // ANCHORED, NOT A SUBSTRING: Chromium's message is the whole string, bare or behind its error name, and a
    // plain `includes` would also swallow "Transition was skipped by the overlay because it never opened" —
    // an app fault. `skip` is an ordinary word in this app (a skipped save, a skipped roster row).
    // Chrome 158 (Dec 2026) appends the REASON as a second sentence, "Navigation aborted" — the member
    // tapped on, or went Back, before the animation ran. That one reason is named in full too, so a
    // different second sentence still reaches the log.
    if (/(^|:\s*)Transition was skipped\.?(\s+Navigation aborted\.?)?$/.test(message.trim())) return false;

    // Chrome emits this as an unhandled rejection when its own background SW-update check fails on a network
    // blip. Suppressed only alongside a recognised network phrase — a genuine SW installation failure is
    // worded differently and must log.
    if (message.includes('Failed to update a ServiceWorker') &&
        (message.includes('net::') || message.includes('NetworkError') ||
         message.includes('Failed to fetch') || message.includes('Load failed'))) return false;

    // WebKit tears down IndexedDB connections when it suspends or reclaims a page (backgrounding, screen
    // lock, memory pressure). Firebase Auth's indexedDBLocalPersistence POLLS its store, so a poll in that
    // window throws from inside the SDK once `_withRetries` is spent. The identity is already restored and
    // the connection reopens on the next foreground — environmental noise, on every iPhone.
    //
    // SCOPED TO THE AUTH SCRIPT BY NAME, NOT TO THE SDK'S ORIGIN: Firestore's persistent cache uses IndexedDB
    // from the same origin (firebase-firestore.js), and an origin rule swallowed exactly that failure — the
    // cache the Calendar's offline-first paint depends on. The app's own code does not touch IndexedDB. So
    // the rule names the Auth file, in the source URL or anywhere in the stack.
    if (_IDB_TEARDOWN.some(p => message.includes(p)) &&
        (_AUTH_SDK_SCRIPT.test(src) || _AUTH_SDK_SCRIPT.test(stack))) return false;

    // Browser extensions inject scripts under their own URL scheme. Matched EXPLICITLY rather than by "not
    // http", because an unhandledrejection passes `location.pathname` ("/index.html"), which is also not http
    // — a blanket rule would swallow every rejection the app makes. Safari names a web extension's script
    // `safari-web-extension://…`, and since Safari 16 often hides it as `webkit-masked-url://hidden/` (WebKit
    // bug 246010).
    if (/^(?:(?:chrome|moz|safari|safari-web|ms-browser)-extension|webkit-masked-url):\/\//.test(src)) return false;

    // A different origin usually means an extension or injected script — out of scope. But the app's own
    // dependencies load from CDNs, and a crash inside those must reach the Error Log.
    if (src && src.startsWith('http') && !src.includes(hostname) &&
        !APP_SCRIPT_ORIGINS.some(o => src.includes(o))) return false;

    return true;
}

/** WebKit's transient IndexedDB teardown/instability messages. Exact phrases, never a bare "IDB". */
const _IDB_TEARDOWN = [
    'The database connection is closing',
    'Connection to Indexed Database server lost',
    'An internal error was encountered in the Indexed Database server',
];

/** The Firebase Auth SDK script, as a source URL or a stack frame names it (any SDK version) —
 *  the one file the IndexedDB teardown noise comes from. Firestore's file is never this. */
const _AUTH_SDK_SCRIPT = /www\.gstatic\.com\/firebasejs\/[^/\s]+\/firebase-auth\.js/;

/** Retention window for resolved records (ms) — measured from RESOLUTION, not the error time. */
export const CLIENT_ERROR_RETENTION_MS = 90 * 24 * 60 * 60 * 1000;

/**
 * True if a resolved record is past the retention window, measured from when it was resolved. Records with no
 * `resolvedAt` are never expired — left alone rather than guessed at.
 * @param {{resolved?: boolean, resolvedAt?: {toMillis?: () => number}}} rec
 * @param {number} now - Date.now()
 * @param {number} [retentionMs]
 */
export function isResolvedErrorExpired(rec, now, retentionMs = CLIENT_ERROR_RETENTION_MS) {
    const ms = rec.resolvedAt?.toMillis?.();
    return rec.resolved === true && typeof ms === 'number' && (now - ms) > retentionMs;
}

/** Newest-first comparator on a record's `timestamp` (the time the error occurred). */
function _byNewest(/** @type {any} */ a, /** @type {any} */ b) {
    const ms = (/** @type {any} */ e) => e.timestamp?.toMillis?.() ?? 0;
    return ms(b) - ms(a);
}

/**
 * IDs of resolved records that should be pruned (expired past retention from resolution).
 * @param {any[]} resolved
 * @param {number} now
 * @returns {string[]}
 */
export function expiredResolvedIds(resolved, now, retentionMs = CLIENT_ERROR_RETENTION_MS) {
    return resolved.filter((/** @type {any} */ r) => isResolvedErrorExpired(r, now, retentionMs)).map((/** @type {any} */ r) => r.id);
}

/**
 * Build the ordered list for the Error Log card: every UNRESOLVED record first (newest-first), then up to
 * `resolvedLimit` recent, non-expired resolved records (newest-first), so a backlog of resolved records
 * cannot displace an unresolved one.
 * @param {any[]} unresolved
 * @param {any[]} resolved
 * @param {number} now
 * @param {{retentionMs?: number, resolvedLimit?: number}} [opts]
 */
export function orderClientErrors(unresolved, resolved, now, { retentionMs = CLIENT_ERROR_RETENTION_MS, resolvedLimit = 30 } = {}) {
    const u = [...unresolved].sort(_byNewest);
    const r = resolved
        .filter(x => !isResolvedErrorExpired(x, now, retentionMs))
        .sort(_byNewest)
        .slice(0, resolvedLimit);
    return [...u, ...r];
}

/**
 * The prefix every slow-save DIAGNOSTIC entry starts with (error-reporter.js). The admin's Error Log
 * notification counts these apart through a CommonJS copy in functions/error-log-notice.js, held equal to
 * this one by error-log-notice.test.mjs.
 */
export const DIAGNOSTIC_PREFIX = 'Slow save (diagnostic)';

/**
 * Whether an Error Log entry is a DIAGNOSTIC rather than an error. They share the collection (the rules allow
 * a client one write-only log), but counted as "unresolved errors" they buried real ones under the count
 * chip, the Needs-attention strip and the 100-row cap. They stay listed and resolvable; they are not COUNTED.
 * @param {{ message?: string }} e
 * @returns {boolean}
 */
export function isDiagnosticEntry(e) {
    return typeof e?.message === 'string' && e.message.startsWith(DIAGNOSTIC_PREFIX);
}

/**
 * Split the over-fetched unresolved rows into the shown set + a truncation flag. getClientErrors fetches `cap
 * + 1` rows so a (cap+1)th row PROVES "> cap exist" — `limit(cap)` can't tell "exactly cap" from "cap+" — so
 * the card shows a "showing the first N" banner rather than silently hiding the overflow.
 * @template T
 * @param {T[]} fetchedUnresolved  rows fetched with `limit(cap + 1)`
 * @param {number} cap
 * @returns {{ shown: T[], truncated: boolean }}
 */
export function capUnresolvedErrors(fetchedUnresolved, cap) {
    return { shown: fetchedUnresolved.slice(0, cap), truncated: fetchedUnresolved.length > cap };
}

/**
 * PURE: fold the Error Log's ordered entries into groups of the SAME fault (v28.79, owner, 11 Dec 2026).
 *
 * One fault on ten phones was ten rows, and the admin read the same message ten times to learn one thing —
 * and missed the one that mattered beneath them. Entries are the same fault when they share the page, the
 * message and the resolved state: a resolved fault that comes back is a NEW group, because "it came back" is
 * the finding. A group keeps the order of its first (newest) entry, which is its representative row, and
 * carries every id, so resolving the group resolves every copy.
 *
 * `people` counts distinct names, and an "unknown" (a session that named nobody) is not a person, so it is
 * counted apart as `unnamed`; neither is ever a guess.
 * @template {{ id: string, page?: string, message?: string, resolved?: boolean, memberName?: string }} T
 * @param {T[]} entries  already ordered (orderClientErrors)
 * @returns {{ first: T, entries: T[], ids: string[], count: number, people: number, unnamed: number }[]}
 */
export function groupClientErrors(entries) {
    /** @type {Map<string, { first: T, entries: T[], ids: string[], count: number, people: number, unnamed: number, _names: Set<string> }>} */
    const groups = new Map();
    for (const e of entries) {
        const key = JSON.stringify([e.resolved === true, e.page ?? '', e.message ?? '']);
        let g = groups.get(key);
        if (!g) { g = { first: e, entries: [], ids: [], count: 0, people: 0, unnamed: 0, _names: new Set() }; groups.set(key, g); }
        // Both of getClientErrors' reads can return one record (a test harness does): it counts, and resolves, once.
        if (g.ids.includes(e.id)) continue;
        g.entries.push(e);
        g.ids.push(e.id);
        g.count++;
        const name = typeof e.memberName === 'string' ? e.memberName : '';
        if (!name || name === 'unknown') g.unnamed++; else g._names.add(name);
        g.people = g._names.size;
    }
    return [...groups.values()].map(({ _names, ...g }) => g);
}

/**
 * PURE: the line a group of more than one entry shows — "Seen 4 times · 3 people" — or '' for one entry.
 * @param {{ count: number, people: number, unnamed: number }} g
 */
export function groupSeenLine(g) {
    if (g.count < 2) return '';
    const who = [g.people ? `${g.people} ${g.people === 1 ? 'person' : 'people'}` : '', g.unnamed ? `${g.unnamed} unnamed` : '']
        .filter(Boolean).join(', ');
    return `Seen ${g.count} times${who ? ` · ${who}` : ''}`;
}

/**
 * PURE: is this message a browser refusing to LINK one script to another — the shape of an UPDATE THAT ARRIVED WHILE
 * THE PAGE WAS LOADING (owner, 11 Dec 2026: "label them as updates mid-load")?
 *
 * The service worker takes over an open page the moment a new version installs (service-worker.js: skipWaiting, then
 * clients.claim), so a page still fetching its scripts can get the old version of one and the new version of another.
 * When the new one asks the old one for something it does not have yet, the browser refuses to run it, in its own
 * words: Safari "Importing binding name 'x' is not found." (or "… cannot be resolved by star export entries."), Chrome
 * "The requested module './y.js' does not provide an export named 'x'", Firefox "import not found: x". The page's own
 * fallbacks carry it, and the reload that follows an update loads one version throughout (the 28.81 report, 11 Dec 2026).
 *
 * The same words would come from a script genuinely asking for something that was never there, but that fails on EVERY
 * load of the page — the test suite loads every page on every release — so in the field it is the mid-load update. The
 * record is still written, labelled, so a run of them stays visible.
 * @param {unknown} message
 * @returns {boolean}
 */
export function isMidLoadUpdateError(message) {
    const m = String(message ?? '');
    return /Importing binding name '[^']*' (is not found|cannot be resolved)/.test(m)
        || /does not provide an export named/.test(m)
        || /\bimport not found:/.test(m);
}

/**
 * PURE: the `context` a record carries (v28.79; the rules accept it from v28.78): where and how the page ran — the
 * address as a closed label (`originLabel`, usage-stats.js: web / pages / fb / other), the design, the installed
 * app, whether the error was caught before the page's sign-in settled (error-reporter.js holds those), and whether
 * it is an update that arrived while the page was loading (`isMidLoadUpdateError`). Short words a person can read in
 * the Firestore console too; at most 120 characters, the rule's cap.
 * @param {{ address: string, satin: boolean, installed: boolean, early?: boolean, midLoad?: boolean }} c
 * @returns {string}
 */
export function errorContext({ address, satin, installed, early = false, midLoad = false }) {
    return [`address: ${address}`, `design: ${satin ? 'Satin' : 'previous'}`, `installed: ${installed ? 'yes' : 'no'}`,
        ...(early ? ['caught: before sign-in'] : []), ...(midLoad ? ['update: mid-load'] : [])].join(' · ').slice(0, 120);
}

/**
 * PURE: read `errorContext`'s words back. A record from before v28.79 has none, and anything unrecognised is left
 * out rather than guessed — each field is null when it is not known.
 * @param {unknown} text
 * @returns {{ address: string|null, design: string|null, installed: boolean|null, early: boolean, midLoad: boolean }}
 */
export function parseErrorContext(text) {
    /** @type {Record<string, string>} */
    const f = {};
    for (const part of String(text ?? '').split(' · ')) {
        const at = part.indexOf(': ');
        if (at > 0) f[part.slice(0, at)] = part.slice(at + 2);
    }
    return {
        address: f.address ?? null,
        design: f.design ?? null,
        installed: f.installed === 'yes' ? true : f.installed === 'no' ? false : null,
        early: f.caught === 'before sign-in',
        midLoad: f.update === 'mid-load',
    };
}

/** Built FROM the menu, so a new page's faults take its colour without a second list: each pill's file → its id
 *  (the Calendar's url './' is ''), plus the Calendar's other two spellings. @type {Readonly<Record<string, string>>} */
const PAGE_ID_BY_FILE = Object.freeze(Object.fromEntries([
    ...NAV_PAGES.map(p => [p.url.replace(/^\.\//, ''), p.id]),
    ['index.html', 'calendar'], ['calendar', 'calendar'],
]));

/**
 * PURE: the page a record names, as the menu's id (nav-destinations.js → NAV_PAGES), so the Error Log can draw each
 * fault in its page's colour and emoji. A record names the FILE ('admin.html'); the Calendar is the site's root, so
 * '' and 'index.html' are it. A file the menu does not list (a guide) is null.
 * @param {unknown} page
 * @returns {string|null}
 */
export function errorPageId(page) {
    const file = String(page ?? '').trim().toLowerCase().replace(/^.*\//, '');
    return Object.hasOwn(PAGE_ID_BY_FILE, file) ? PAGE_ID_BY_FILE[file] : null;
}

/**
 * PURE: the kind of device a user agent names, in the words a person uses — the row's chip, never a guess past
 * these. An iPad that reports itself as a Mac cannot be told apart from its user agent alone, so it reads "Mac".
 * @param {unknown} userAgent
 * @returns {'iPhone'|'iPad'|'Android'|'Windows'|'Mac'|'Linux'|null}
 */
export function deviceLabel(userAgent) {
    const ua = String(userAgent ?? '');
    if (/iPhone|iPod/.test(ua)) return 'iPhone';
    if (/iPad/.test(ua)) return 'iPad';
    if (/Android/.test(ua)) return 'Android';
    if (/Windows/.test(ua)) return 'Windows';
    if (/Macintosh|Mac OS X/.test(ua)) return 'Mac';
    if (/Linux|CrOS/.test(ua)) return 'Linux';
    return null;
}
