// @ts-check
/**
 * client-errors.js — the pure RULES of the client error log: what gets captured, and how it is ordered and retained.
 * No DOM, no Firebase: getClientErrors() in analytics-client.js keeps the I/O. Tests: client-errors.test.mjs.
 *
 * Records are plain objects shaped like a Firestore doc, { id, resolved, timestamp, resolvedAt }, the times Firestore
 * Timestamps (read by `.toMillis?.()`) or absent.
 */

import { NAV_PAGES } from './nav-destinations.js';

/**
 * How much of an error is kept, in characters: the one place to change it. firestore.rules → clientErrors refuses a
 * record with any field longer, and the writer swallows a refusal, so a cap raised here alone would silence the Error
 * Log: rules first, in their own push (firestore-contract-parity.test.mjs holds the two equal).
 */
export const ERROR_CAPS = Object.freeze({ memberName: 100, page: 100, message: 300, stack: 800, userAgent: 150, context: 120 });

/** Origins the app's OWN dependencies load from — a crash inside those is a real failure. Every script host in the CSP
 *  (error-reporter.test.mjs). */
const APP_SCRIPT_ORIGINS = ['www.gstatic.com', 'cdn.jsdelivr.net'];

/**
 * PURE: should this error reach the Error Log?
 *
 * A filter too NARROW leaves visible noise; one too BROAD silently swallows real errors and nothing ever says so. So
 * match whole messages, not fragments, and test every filter.
 * @param {string} message trimmed error message
 * @param {string} src     source URL (window.onerror) or the current pathname
 * @param {string} hostname `location.hostname`
 * @param {string} [stack] when there is one: an unhandled rejection has no source URL, so only its stack names the
 *   script it came from
 * @returns {boolean} true → write it to Firestore
 */
export function shouldReport(message, src, hostname, stack = '') {
    // Cross-origin script errors arrive as this literal, with no useful stack.
    if (!message || message === 'Script error.') return false;

    // A layout side-effect of third-party content; cosmetic.
    if (message.includes('ResizeObserver loop')) return false;

    // The DECLARATIVE cross-document view transition (`@view-transition { navigation: auto }`, shared.css) emits
    // these when the browser abandons one. Not thrown app code, and the navigation has already completed. Three
    // wordings, each MATCHED IN FULL: "Transition was aborted" alone would also swallow an overlay failure.
    if (message.includes('Skipping view transition')) return false;
    if (message.includes('Transition was aborted because of invalid state')) return false;
    // ANCHORED, NOT A SUBSTRING: `includes` would also swallow "Transition was skipped by the overlay because it
    // never opened" — an app fault. Chrome 158 appends the REASON, "Navigation aborted" (the member moved on before
    // the animation ran); that one is named in full, so any other second sentence is still logged.
    if (/(^|:\s*)Transition was skipped\.?(\s+Navigation aborted\.?)?$/.test(message.trim())) return false;

    // Chrome's own background SW-update check failing on a network blip. Only alongside a recognised network phrase:
    // a genuine SW installation failure is worded differently and must log.
    if (message.includes('Failed to update a ServiceWorker') &&
        (message.includes('net::') || message.includes('NetworkError') ||
         message.includes('Failed to fetch') || message.includes('Load failed'))) return false;

    // WebKit tears down IndexedDB connections when it suspends a page, and Firebase Auth POLLS its store there, so a
    // poll in that window throws from inside the SDK. The identity is already restored and the connection reopens.
    //
    // SCOPED TO THE AUTH SCRIPT BY NAME, NOT TO THE SDK'S ORIGIN: Firestore's persistent cache, which the Calendar's
    // offline-first paint depends on, uses IndexedDB from the same origin, and its failures must log.
    if (_IDB_TEARDOWN.some(p => message.includes(p)) &&
        (_AUTH_SDK_SCRIPT.test(src) || _AUTH_SDK_SCRIPT.test(stack))) return false;

    // Browser extensions' own URL schemes, matched EXPLICITLY, never by "not http": an unhandledrejection passes
    // `location.pathname`, also not http, so that rule would swallow every rejection the app makes. Safari often
    // hides an extension as `webkit-masked-url://hidden/`.
    if (/^(?:(?:chrome|moz|safari|safari-web|ms-browser)-extension|webkit-masked-url):\/\//.test(src)) return false;

    // Another origin usually means an injected script — but the app's own CDN dependencies must reach the log.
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

/** The Firebase Auth SDK script, as a source URL or a stack frame names it (any SDK version). */
const _AUTH_SDK_SCRIPT = /www\.gstatic\.com\/firebasejs\/[^/\s]+\/firebase-auth\.js/;

/** Retention window for resolved records (ms) — measured from RESOLUTION, not the error time. */
export const CLIENT_ERROR_RETENTION_MS = 90 * 24 * 60 * 60 * 1000;

/**
 * Is a resolved record past retention, measured from when it was resolved? One with no `resolvedAt` never expires:
 * left alone rather than guessed at.
 * @param {{resolved?: boolean, resolvedAt?: {toMillis?: () => number}}} rec
 * @param {number} now - Date.now()
 * @param {number} [retentionMs]
 */
export function isResolvedErrorExpired(rec, now, retentionMs = CLIENT_ERROR_RETENTION_MS) {
    const ms = rec.resolvedAt?.toMillis?.();
    return rec.resolved === true && typeof ms === 'number' && (now - ms) > retentionMs;
}

/** Newest-first by `timestamp` (when the error occurred). */
function _byNewest(/** @type {any} */ a, /** @type {any} */ b) {
    const ms = (/** @type {any} */ e) => e.timestamp?.toMillis?.() ?? 0;
    return ms(b) - ms(a);
}

/**
 * IDs of the resolved records to prune.
 * @param {any[]} resolved
 * @param {number} now
 * @returns {string[]}
 */
export function expiredResolvedIds(resolved, now, retentionMs = CLIENT_ERROR_RETENTION_MS) {
    return resolved.filter((/** @type {any} */ r) => isResolvedErrorExpired(r, now, retentionMs)).map((/** @type {any} */ r) => r.id);
}

/**
 * The Error Log card's order: every UNRESOLVED record first, then up to `resolvedLimit` recent resolved ones, each
 * newest-first, so a resolved backlog cannot displace an unresolved record.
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
 * What every slow-save DIAGNOSTIC entry starts with (error-reporter.js). functions/error-log-notice.js holds a
 * CommonJS copy, held equal by error-log-notice.test.mjs.
 */
export const DIAGNOSTIC_PREFIX = 'Slow save (diagnostic)';

/**
 * Is this entry a DIAGNOSTIC rather than an error? They share the collection (the rules allow a client one write-only
 * log) and stay listed and resolvable, but are not COUNTED as unresolved errors, or they bury real ones.
 * @param {{ message?: string }} e
 * @returns {boolean}
 */
export function isDiagnosticEntry(e) {
    return typeof e?.message === 'string' && e.message.startsWith(DIAGNOSTIC_PREFIX);
}

/**
 * The unresolved rows to show, and whether there are more. getClientErrors fetches `cap + 1` rows because
 * `limit(cap)` cannot tell "exactly cap" from "more"; the card then says "showing the first N".
 * @template T
 * @param {T[]} fetchedUnresolved  rows fetched with `limit(cap + 1)`
 * @param {number} cap
 * @returns {{ shown: T[], truncated: boolean }}
 */
export function capUnresolvedErrors(fetchedUnresolved, cap) {
    return { shown: fetchedUnresolved.slice(0, cap), truncated: fetchedUnresolved.length > cap };
}

/**
 * PURE: fold the ordered entries into groups of the SAME fault (owner decision), so one fault on ten phones is not
 * ten rows burying the one that matters. Same fault = same page, message and resolved state: a resolved fault that
 * comes back is a NEW group, because "it came back" is the finding. A group's newest entry represents it, and it
 * carries every id, so resolving it resolves every copy.
 *
 * `people` counts distinct names; an "unknown" is not a person, so it is counted apart as `unnamed`.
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
        // Both of getClientErrors' reads can return one record: it counts, and resolves, once.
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
 * PURE: is this a browser refusing to LINK one script to another — the shape of an UPDATE THAT ARRIVED WHILE THE PAGE
 * WAS LOADING (owner decision: "label them as updates mid-load")?
 *
 * The service worker takes over an open page the moment a version installs, so a page still fetching its scripts can
 * get one script from the old version and another from the new. The page's own fallbacks carry it, and the reload
 * after an update loads one version throughout.
 *
 * A script genuinely asking for something that was never there uses the same words, but fails on EVERY load, which
 * the test suite catches before release; so in the field it is the mid-load update. The record is still written,
 * labelled, so a run of them stays visible.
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
 * PURE: the `context` a record carries — where and how the page ran: the address as a closed label (`originLabel`,
 * usage-stats.js), the installed app, whether it was caught before the page's sign-in settled, and whether it is a
 * mid-load update. Readable in the Firestore console too; cut at the rule's cap.
 * @param {{ address: string, installed: boolean, early?: boolean, midLoad?: boolean }} c
 * @returns {string}
 */
export function errorContext({ address, installed, early = false, midLoad = false }) {
    return [`address: ${address}`, `installed: ${installed ? 'yes' : 'no'}`,
        ...(early ? ['caught: before sign-in'] : []), ...(midLoad ? ['update: mid-load'] : [])].join(' · ').slice(0, ERROR_CAPS.context);
}

/**
 * PURE: read `errorContext`'s words back. Each field is null when not known (an older record has none).
 * @param {unknown} text
 * @returns {{ address: string|null, installed: boolean|null, early: boolean, midLoad: boolean }}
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
        installed: f.installed === 'yes' ? true : f.installed === 'no' ? false : null,
        early: f.caught === 'before sign-in',
        midLoad: f.update === 'mid-load',
    };
}

/**
 * Each pill's file → its id, built FROM the menu so a new page needs no second list, plus the Calendar's other
 * spellings (its url './' is ''). @type {Readonly<Record<string, string>>}
 */
const PAGE_ID_BY_FILE = Object.freeze(Object.fromEntries([
    ...NAV_PAGES.map(p => [p.url.replace(/^\.\//, ''), p.id]),
    ['index.html', 'calendar'], ['calendar', 'calendar'],
]));

/**
 * PURE: the page a record names, as the menu's id (NAV_PAGES), so the Error Log can use that page's colour and emoji.
 * A record names the FILE ('admin.html'; the Calendar is '' or 'index.html'). A file the menu does not list (a guide)
 * is null.
 * @param {unknown} page
 * @returns {string|null}
 */
export function errorPageId(page) {
    const file = String(page ?? '').trim().toLowerCase().replace(/^.*\//, '');
    return Object.hasOwn(PAGE_ID_BY_FILE, file) ? PAGE_ID_BY_FILE[file] : null;
}

/**
 * PURE: the kind of device a user agent names — the row's chip, never a guess past these. An iPad reporting itself as
 * a Mac cannot be told apart, so it reads "Mac".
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
