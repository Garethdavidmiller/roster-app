// @ts-check
/**
 * perf-stats.js — PURE latency maths for the performance-instrumentation pipeline (Project 0). No DOM, no
 * Firebase, no timing reads: bucketing + the Firestore sample-key shape. Tested by perf-stats.test.mjs (part
 * of test:hygiene).
 *
 * The reporter (perf-reporter.js) calls firebase-client.recordPerfSample, which increments an anonymous
 * monthly counter `analytics/perf_<YYYY-MM>.samples[<key>]`. NO member identity is ever part of a key — only
 * app version, page, metric, a duration BUCKET (never raw milliseconds), PWA display mode, and the kind of
 * device (`deviceClass`: iPhone or iPad, Android, computer — the connection class sat in that slot until
 * 19 Dec 2026, read by nothing).
 */

import { storedCount } from './usage-stats.js';

/**
 * Bucket a duration in milliseconds into one of the five coarse latency buckets, fast→slow: `lt500ms`,
 * `500ms-1s`, `1-3s`, `3-8s`, `over8s` (ids are Firestore-map-key-safe: no `.`, `|`, `<`). Null for a
 * non-finite or non-positive value (a timing field never populated), so the caller skips it.
 * @param {number} ms
 * @returns {string|null}
 */
export function bucketDuration(ms) {
    // <= 0 (not < 0): an UNPOPULATED PerformanceNavigationTiming field reads 0, and bucketing it recorded a
    // fake "Quick" sample. A genuine 0ms is not a real page-load measurement.
    if (typeof ms !== 'number' || !isFinite(ms) || ms <= 0) return null;
    if (ms < 500)  return 'lt500ms';
    if (ms < 1000) return '500ms-1s';
    if (ms < 3000) return '1-3s';
    if (ms < 8000) return '3-8s';
    return 'over8s';
}

/**
 * Build the flat Firestore sample key from its dimensions, pipe-separated. A `.` is HAZARDOUS in a Firestore
 * map key (read as a field path, nesting the value wrongly), so the version's dots become `_` (`14.89` →
 * `14_89`). Every other component is a dot-free, `|`-free fixed token, so the key round-trips with
 * parsePerfSampleKey.
 * @param {{ version: string, page: string, metric: string, bucket: string, mode: string, device: string }} d
 * @returns {string}
 */
export function perfSampleKey({ version, page, metric, bucket, mode, device }) {
    // Sanitise EVERY component (`.` nests the value; `|` breaks parsePerfSampleKey): a key is built from values a
    // browser hands over, and any one of them could carry either.
    const safe = (/** @type {unknown} */ x) => String(x).replace(/[.|]/g, '_');
    return [version, page, metric, bucket, mode, device].map(safe).join('|');
}

/**
 * Inverse of perfSampleKey — split a stored key back into its dimensions, keeping the read side pure and
 * tested alongside the write side.
 * @param {string} key
 * @returns {{ version: string, page: string, metric: string, bucket: string, mode: string, device: string }}
 */
export function parsePerfSampleKey(key) {
    const [version, page, metric, bucket, mode, device] = String(key).split('|');
    return { version, page, metric, bucket, mode, device };
}

/**
 * The kind of device, in three coarse values — never a model, a version or anything else that narrows a
 * person down: 'ios' (an iPhone or iPad; an iPad asks for the desktop site and reports itself as a Mac, so a
 * "Mac" with a touch screen is one), 'android', or 'computer'; 'unknown' when the browser says nothing.
 * The owner serves both phone platforms equally (CLAUDE.md), and the iOS hazards are platform facts, so "slow
 * for whom" is first a question of which phone.
 * @param {{ userAgent?: unknown, maxTouchPoints?: unknown }|null|undefined} nav
 * @returns {'ios'|'android'|'computer'|'unknown'}
 */
export function deviceClass(nav) {
    const ua = typeof nav?.userAgent === 'string' ? nav.userAgent : '';
    if (!ua) return 'unknown';
    if (/iPhone|iPad|iPod/.test(ua)) return 'ios';
    if (/Macintosh/.test(ua) && Number(nav?.maxTouchPoints) > 1) return 'ios';
    if (/Android/.test(ua)) return 'android';
    return 'computer';
}

// ── Plain-language summary for the Operations "App speed" card ──────────────────
// The five fine buckets (`bucketDuration`) roll up into THREE bands a non-technical admin reads — "Quick / A moment / Slow",
// never milliseconds. Order matters: good → bad (drives bar/legend order).
/** @typedef {{ label: string, sub: string, tone: 'good'|'ok'|'bad', buckets: string[] }} SpeedGroup */
/** @type {Record<'quick'|'ok'|'slow', SpeedGroup>} */
export const SPEED_GROUPS = {
    // `sub` is written the way every panel's figures are ("56% under 1s · 31% 1–3s · 13% over 3s"), so
    // the key and the line it decodes use one notation — and it fits a phone in two lines, not three.
    quick: { label: 'Quick',    sub: 'under 1s', tone: 'good', buckets: ['lt500ms', '500ms-1s'] },
    ok:    { label: 'A moment', sub: '1–3s',     tone: 'ok',   buckets: ['1-3s'] },
    slow:  { label: 'Slow',     sub: 'over 3s',  tone: 'bad',  buckets: ['3-8s', 'over8s'] },
};

/**
 * bucket id → speed group id ('quick'|'ok'|'slow'). NO PROTOTYPE: the bucket comes from a sample key any
 * signed-in session can write, and `constructor` found the inherited `Object` — truthy, counted in a total
 * while landing in no band.
 */
const _BUCKET_GROUP = (() => {
    /** @type {Record<string, 'quick'|'ok'|'slow'>} */ const m = Object.create(null);
    for (const g of /** @type {Array<'quick'|'ok'|'slow'>} */ (Object.keys(SPEED_GROUPS))) {
        for (const b of SPEED_GROUPS[g].buckets) m[b] = g;
    }
    return m;
})();

/**
 * Add the total and three whole percentages that ALWAYS SUM TO 100 (rounding each printed 34 + 34 + 33 =
 * 101). Largest remainder: floor every band, then hand the points left over to the bands that lost most to
 * the floor (ties to the faster band, so the order is stable).
 * @param {{quick:number, ok:number, slow:number}} g
 */
function _withPct(g) {
    const total = g.quick + g.ok + g.slow;
    const pcts = [0, 0, 0];
    if (total) {
        const exact = [g.quick, g.ok, g.slow].map(n => (n / total) * 100);
        exact.forEach((x, i) => { pcts[i] = Math.floor(x); });
        const left = 100 - pcts[0] - pcts[1] - pcts[2];
        const order = exact.map((x, i) => [x - Math.floor(x), i]).sort((a, b) => (b[0] - a[0]) || (a[1] - b[1]));
        for (let k = 0; k < left; k++) pcts[order[k][1]] += 1;
    }
    return { quick: g.quick, ok: g.ok, slow: g.slow, total, pctQuick: pcts[0], pctOk: pcts[1], pctSlow: pcts[2] };
}

/** What a written page id looks like — see `summarisePerf`. */
const PAGE_ID_TOKEN = /^[a-z][a-z0-9-]{0,39}$/;

/**
 * A stored sample count, or 0 for anything a real counter could not hold — the one reading of a forgeable counter
 * (`storedCount`, usage-stats.js), and never below zero: a speed counter only ever goes up.
 * @param {unknown} raw @returns {number}
 */
function _count(raw) {
    return Math.max(0, storedCount(raw));
}

/**
 * Roll the raw `analytics/perf_<month>.samples` map up into the three speed bands — overall and per page —
 * for ONE metric (default 'domReady', how fast the page opened). PURE; the keys never carry an identity.
 * Malformed/zero counts are skipped.
 * @param {Record<string, number>} samples
 * @param {{ metric?: string }} [opts]
 * @returns {{ total: number, overall: ReturnType<typeof _withPct>, byPage: Array<{ page: string } & ReturnType<typeof _withPct>> }}
 */
export function summarisePerf(samples, { metric = 'domReady' } = {}) {
    const overall = { quick: 0, ok: 0, slow: 0 };
    /** @type {Record<string, {quick:number, ok:number, slow:number}>} */
    const pages = Object.create(null);
    let total = 0;
    for (const [key, raw] of Object.entries(samples || {})) {
        const n = _count(raw);
        if (!n) continue;
        const { page, metric: mtr, bucket } = parsePerfSampleKey(key);
        if (mtr !== metric) continue;
        const group = _BUCKET_GROUP[bucket];
        // A page id is a fixed lower-case token ('calendar', 'guide-staff'). Sample keys are writable by any
        // signed-in session, and the busiest page's id is RENDERED on the admin's card — so anything else is
        // dropped here, before it can reach the DOM. So is a token every object inherits (`constructor`),
        // which counted in the total with no row (the card looks page ids up in a plain object).
        if (!group || !PAGE_ID_TOKEN.test(page || '') || Object.hasOwn(Object.prototype, page)) continue;
        overall[group] += n;
        (pages[page] || (pages[page] = { quick: 0, ok: 0, slow: 0 }))[group] += n;
        total += n;
    }
    const byPage = Object.keys(pages)
        .map(p => ({ page: p, ..._withPct(pages[p]) }))
        .sort((a, b) => b.total - a.total || a.page.localeCompare(b.page));
    return { total, overall: _withPct(overall), byPage };
}

// ── WHY a page is slow, not just THAT it is ── Every sample carries VERSION, PWA MODE and DEVICE
// (`perfSampleKey`); breaking a page down by them distinguishes fixes of very different cost (vendoring the
// SDK, bisecting a release, a platform's own behaviour). Read-side only: no new privacy surface. A key written
// before 19 Dec 2026 holds a CONNECTION class in the device slot ('4g', 'unknown'), which the device breakdown
// reads as 'unknown' — not recorded.

/** The dimensions a breakdown can group by, and how each renders for a non-technical reader. */
export const PERF_DIMENSIONS = {
    mode: {
        label: 'By how it was opened',
        labels: { standalone: 'Installed app', browser: 'Browser tab' },
        order: ['standalone', 'browser'],
    },
    version: {
        label: 'By app version',
        labels: {},
        order: null,   // newest first, computed — versions are not a fixed set
    },
    device: {
        label: 'By device',
        labels: { ios: 'iPhone or iPad', android: 'Android', computer: 'Computer', unknown: 'Not recorded' },
        order: ['ios', 'android', 'computer', 'unknown'],
    },
};

/**
 * Break ONE page's samples down by one dimension ("slow for whom"; `summarisePerf`'s `byPage` is "which
 * page"). Same three bands and row shape, so one bar builder renders both. **Rows carry their own `total` and
 * the card must show it**: four samples can read 100% slow and mean nothing.
 * @param {Record<string, number>} samples raw `analytics/perf_<month>.samples`
 * @param {{ page: string, metric?: string, dimension: 'mode'|'version'|'device', minSamples?: number, splitAt?: string }} opts
 *   `minSamples` and `splitAt` only affect `version` — see `_bucketVersions`.
 * @returns {{ total: number, rows: Array<{ value: string, label: string, afterSplit?: boolean } & ReturnType<typeof _withPct>> }}
 */
export function summarisePerfBy(samples, { page, metric = 'domReady', dimension, minSamples = 0, splitAt = '' }) {
    const dim = PERF_DIMENSIONS[dimension];
    // NO PROTOTYPE: the dimension value comes from a sample KEY any signed-in session can write, and
    // `…|__proto__` landed on Object.prototype, dropping its row while still counting in `total`.
    /** @type {Record<string, {quick:number, ok:number, slow:number}>} */
    const groups = Object.create(null);
    let total = 0;
    for (const [key, raw] of Object.entries(samples || {})) {
        const n = _count(raw);
        if (!n) continue;
        const parsed = parsePerfSampleKey(key);
        if (parsed.page !== page || parsed.metric !== metric) continue;
        const group = _BUCKET_GROUP[parsed.bucket];
        if (!group) continue;
        // A key from an older/odd client may lack a component. Bucket it as 'unknown' rather than dropping
        // it: a silently shrinking total would make the breakdown disagree with the per-page count above it.
        let value = /** @type {any} */ (parsed)[dimension] || 'unknown';
        // An older key's connection class in the device slot is not a device: it was never recorded.
        if (dimension === 'device' && !Object.hasOwn(dim.labels, value)) value = 'unknown';
        (groups[value] || (groups[value] = { quick: 0, ok: 0, slow: 0 }))[group] += n;
        total += n;
    }
    // Versions get ROLLED UP rather than listed. See `_bucketVersions`.
    if (dimension === 'version') return { total, rows: _bucketVersions(groups, minSamples, splitAt) };

    const keys = Object.keys(groups);
    const order = /** @type {string[]|null} */ (dim.order);
    const ordered = order
        // Declared order first, then anything unrecognised, so a value the table has never heard of
        // appears rather than vanishing.
        ? [...order.filter(k => keys.includes(k)), ...keys.filter(k => !order.includes(k)).sort()]
        : keys.sort(_compareVersionsDesc);
    return {
        total,
        rows: ordered.map(v => ({
            value: v,
            // Own keys only (48-hour review): `__proto__` or `constructor` as a written value labelled
            // its row "[object Object]" or a function's source, off the plain labels object.
            label: (Object.hasOwn(dim.labels, v) && /** @type {Record<string,string>} */ (dim.labels)[v]) || _versionLabel(v, dimension),
            ..._withPct(groups[v]),
        })),
    };
}

/**
 * Roll the version dimension into buckets big enough to mean something (one version alone gives rows of a few
 * loads). Walk newest→oldest, closing a bucket once it holds enough (`v20.10–v20.19`), so the release being
 * judged is not diluted by old ones. The oldest remainder MERGES into the previous bucket (no trailing
 * "(few)" row), unless it is the only bucket. NO ROW CROSSES `splitAt`: timings are taken differently from
 * CLEAN_TIMINGS_FROM, so a bucket closes at the split even when thin, and each row says its side
 * (`afterSplit`).
 * @param {Record<string, {quick:number, ok:number, slow:number}>} groups
 * @param {number} minSamples
 * @param {string} [splitAt] a version; '' for none
 */
function _bucketVersions(groups, minSamples, splitAt = '') {
    const versions = Object.keys(groups).sort(_compareVersionsDesc);
    const floor = splitAt ? _versionNum(splitAt) : 0;
    const after = (/** @type {string} */ ver) => floor > 0 && _versionNum(ver) >= floor;
    /** @type {Array<{ newest: string, oldest: string, quick: number, ok: number, slow: number }>} */
    const buckets = [];
    /** @type {{ newest: string, oldest: string, quick: number, ok: number, slow: number }|null} */
    let cur = null;
    for (const v of versions) {
        if (cur && after(v) !== after(cur.newest)) { buckets.push(cur); cur = null; }
        if (!cur) cur = { newest: v, oldest: v, quick: 0, ok: 0, slow: 0 };
        cur.oldest = v;
        cur.quick += groups[v].quick; cur.ok += groups[v].ok; cur.slow += groups[v].slow;
        if (cur.quick + cur.ok + cur.slow >= minSamples) { buckets.push(cur); cur = null; }
    }
    if (cur) {
        const last = buckets[buckets.length - 1];
        if (last && after(last.newest) === after(cur.newest)) {
            last.oldest = cur.oldest;
            last.quick += cur.quick; last.ok += cur.ok; last.slow += cur.slow;
        } else {
            buckets.push(cur);
        }
    }
    return buckets.map(b => ({
        value: b.newest,
        label: b.newest === b.oldest ? _versionText(b.newest) : `${_versionText(b.oldest)}–${_versionText(b.newest)}`,
        ...(floor > 0 ? { afterSplit: after(b.newest) } : {}),
        ..._withPct(b),
    }));
}

/**
 * A stored version as the card prints it: `20_18` → `v20.18` (stored dot-swapped — a `.` is a field-path
 * hazard). A leading `v` is dropped first: a key any session can write may carry one ("vv24.98").
 *  @param {string} value
 */
function _versionText(value) {
    return 'v' + String(value).replace(/^v/i, '').replace(/_/g, '.');
}

/** @param {string} value @param {string} dimension */
function _versionLabel(value, dimension) {
    return dimension === 'version' ? _versionText(value) : String(value);
}

/** Newest version first. Numeric per segment, so `20_9` sorts below `20_18` (string sort does not).
 *  @param {string} a @param {string} b */
function _compareVersionsDesc(a, b) {
    const parts = (/** @type {string} */ v) => String(v).split('_').map(Number);
    const [aMaj = 0, aMin = 0] = parts(a);
    const [bMaj = 0, bMin = 0] = parts(b);
    return (bMaj - aMaj) || (bMin - aMin) || String(b).localeCompare(String(a));
}

/**
 * WHAT A MEMBER SEES BEFORE THE SIGN-IN CHECK — the moment their shifts first appear.
 *
 * The Calendar paints a signed-in member's own roster from the copy on their phone (calendar-snapshot.js)
 * before the check answers, and "Usable" times the grid AFTER the check — so without this the card could not
 * say whether the stored copy does its job. Reported only when the copy was painted (the member's own
 * calendar, signed in, a copy under 14 days old; Team View and a first visit have none), so its count is also
 * how often the copy got the chance.
 */
export const EARLY_ROSTER = /** @type {const} */ ([
    { metric: 'rosterSnapshot', label: 'Own roster', sub: 'from opening the Calendar until the stored copy was on screen' },
]);

/** @param {Record<string, number>} samples @param {{page: string}} opts */
export function summariseEarlyRoster(samples, { page }) {
    return _summariseMetricRows(samples, page, EARLY_ROSTER);
}

/** The first app version that reports `rosterSnapshot`. Opens on an older version cannot. */
export const EARLY_ROSTER_FROM = '24.85';

/** A stored version as one comparable number: '24_85', 'v24.85' and '24.85' all read 2485; an
 *  unreadable one reads 0, below every release. @param {string|undefined} v */
function _versionNum(v) {
    const m = /^v?(\d+)[._](\d+)/i.exec(String(v ?? ''));
    return m ? Number(m[1]) * 100 + Number(m[2]) : 0;
}

/** The samples written by app versions at or after `from`.
 *  @param {Record<string, number>} samples @param {string} from @returns {Record<string, number>} */
function _fromVersion(samples, from) {
    const floor = _versionNum(from);
    return Object.fromEntries(Object.entries(samples || {}).filter(([k]) => _versionNum(parsePerfSampleKey(k).version) >= floor));
}

/** How many valid samples one page holds for one metric. @param {Record<string, number>} samples
 *  @param {string} page @param {string} metric */
function _metricTotal(samples, page, metric) {
    let n = 0;
    for (const [key, raw] of Object.entries(samples || {})) {
        const c = _count(raw);
        if (!c) continue;
        const p = parsePerfSampleKey(key);
        if (p.page === page && p.metric === metric && _BUCKET_GROUP[p.bucket]) n += c;
    }
    return n;
}

/**
 * A share in words: "under 1%" for one that is real but rounds to nothing, "over 99%" for one that rounds up
 * to a whole it is not, otherwise the whole percent. Null with nothing to divide, or a part LARGER than its
 * whole — judged on the raw counts (a check on the rounded figure let 251 of 250 through as "100%").
 * @param {number} part @param {number} whole @returns {string|null}
 */
export function shareLabel(part, whole) {
    if (!(part > 0) || !(whole > 0) || part > whole) return null;
    const pct = (part / whole) * 100;
    if (pct < 1) return 'under 1%';
    if (pct > 99 && part < whole) return 'over 99%';
    return `${Math.round(pct)}%`;
}

/**
 * A band's whole percentage as a narrow column prints it — `shareLabel`'s rule in three characters. The
 * rounded figure alone lies at both ends: 1 in 400 reads "0%" (none at all), 399 in 400 "100%" (every one).
 * @param {number} pct the rounded percentage @param {number} count the opens in the band
 * @param {number} total @returns {string}
 */
export function compactPct(pct, count, total) {
    if (count > 0 && pct === 0) return '<1%';
    if (count < total && pct === 100) return '>99%';
    return `${pct}%`;
}

/**
 * How often a member was shown the stored copy, in words: `rosterSnapshot` over `ready`, BOTH counted only on
 * versions at or after EARLY_ROSTER_FROM (every version's `ready` as divisor printed 19% for a true 60%), and
 * only once there are enough opens to make a claim (THIN_SAMPLE).
 * @param {Record<string, number>} samples @param {{ page: string }} opts @returns {string|null}
 */
export function earlyRosterShareLabel(samples, { page }) {
    const counted = _fromVersion(samples, EARLY_ROSTER_FROM);
    const ready = _metricTotal(counted, page, 'ready');
    if (ready < THIN_SAMPLE) return null;
    return shareLabel(_metricTotal(counted, page, 'rosterSnapshot'), ready);
}

/**
 * AFTER A RELEASE — how long a person waited for a page an update had just reloaded. The Calendar reloads
 * onto an update while nobody looks (`deferWhileVisible`), so from UPDATE_OPENS_FROM such a reload is timed
 * from coming back to the page until usable; one watched from its start is timed as any open and also counts
 * in "Usable". Earlier versions timed the background load, so the block reads only from this version on. No
 * share of all opens: a background reload is not in `ready`, so the ratio would mean nothing.
 */
export const UPDATE_OPENS = /** @type {const} */ ([
    { metric: 'readyUpdate', label: 'Until usable', sub: 'from coming back to the page, or from the reload if somebody watched it' },
]);

/** The first app version that times `readyUpdate` as the wait. MUST be the release that ships the
 *  recorder change (perf-reporter.js); an earlier figure would mix two measurements. */
export const UPDATE_OPENS_FROM = '24.98';

/** @param {Record<string, number>} samples @param {{page: string}} opts */
export function summariseUpdateOpens(samples, { page }) {
    return _summariseMetricRows(_fromVersion(samples, UPDATE_OPENS_FROM), page, UPDATE_OPENS);
}

/**
 * THE FIRST VERSION THAT RECORDS AN OPEN LEFT BEFORE IT WAS USABLE, AND TIMES DOCUMENT OPENS (perf-reporter.js →
 * `_armLeftBeforeReady`, `startDocTiming`). MUST be the release that ships them: a share of "left before usable"
 * over every version's `ready` would count, as opens nobody left, the opens of versions that could not say.
 */
export const LEFT_AND_DOCS_FROM = '30.12';

/**
 * OPENS NOBODY STAYED FOR — how many watched opens were left before they were usable, as a share of every
 * watched open that either got there or was left (both counted from LEFT_AND_DOCS_FROM). `slow` is how many of
 * those had waited over 3 seconds: gave up on a slow page, rather than tapped away at once. `top` is the page
 * left most. The share is withheld below THIN_SAMPLE opens, as every claim on the card is.
 * @param {Record<string, number>} samples
 * @returns {{ left: number, opens: number, share: string|null, slow: number, top: { page: string, total: number }|null }}
 */
export function summariseLeftBeforeReady(samples) {
    const counted = _fromVersion(samples, LEFT_AND_DOCS_FROM);
    const left = summarisePerf(counted, { metric: 'leftBeforeReady' });
    const ready = summarisePerf(counted, { metric: 'ready' });
    const opens = left.total + ready.total;
    const top = left.byPage[0];
    return {
        left: left.total,
        opens,
        share: opens >= THIN_SAMPLE ? shareLabel(left.total, opens) : null,
        slow: left.overall.slow,
        top: top ? { page: top.page, total: top.total } : null,
    };
}

/** The three documents a tap opens, in the drawer's order and words. Their ids are the sample's page slot. */
export const DOC_KINDS = /** @type {const} */ ([
    { kind: 'huddle',     label: 'Daily Huddle' },
    { kind: 'circular',   label: 'Weekly Retail Circular' },
    { kind: 'newsletter', label: 'Marylebone Newsletter' },
]);

/**
 * DOCUMENT OPENS — each document's time from the tap until it was on screen (or its "Open" button ready), as a
 * band row, with how many opens failed ("Couldn't load") and how many were closed or left before either. A
 * document nobody opened has no row. Only the three known ids are read: the page slot is writable by any
 * signed-in session, and a page's open is never a document's.
 * @param {Record<string, number>} samples
 * @returns {{ rows: Array<ReturnType<typeof _withPct> & { kind: string, label: string, failed: number, left: number }>, shown: number, failed: number, left: number }}
 */
export function summariseDocOpens(samples) {
    const shown = summarisePerf(samples, { metric: 'docOpen' });
    const failed = summarisePerf(samples, { metric: 'docFailed' });
    const left = summarisePerf(samples, { metric: 'docLeft' });
    const zero = _withPct({ quick: 0, ok: 0, slow: 0 });
    const countOf = (/** @type {ReturnType<typeof summarisePerf>} */ s, /** @type {string} */ kind) => s.byPage.find(p => p.page === kind)?.total ?? 0;
    const rows = DOC_KINDS.map(({ kind, label }) => {
        const bands = shown.byPage.find(p => p.page === kind);
        return { ...(bands ? _withPct(bands) : zero), kind, label, failed: countOf(failed, kind), left: countOf(left, kind) };
    }).filter(r => r.total || r.failed || r.left);
    const sum = (/** @type {'total'|'failed'|'left'} */ f) => rows.reduce((n, r) => n + r[f], 0);
    return { rows, shown: sum('total'), failed: sum('failed'), left: sum('left') };
}

/**
 * THE MONTH THE MEASUREMENT CHANGED. From CLEAN_TIMINGS_FROM a load nobody watched, and time spent typing,
 * are left out of every page timing (perf-reporter.js); older versions counted both, so no version row on
 * the App Speed card crosses it (`_bucketVersions`). Like UPDATE_OPENS_FROM, this MUST be the release that
 * ships the recorder change. (The card's "timed the older way" banner went on 19 Dec 2026: it reads only
 * this month and last, both timed this way throughout.)
 */
export const CLEAN_TIMINGS_FROM = '24.98';

/** Firestore refuses a document over 1 MiB, or with more than 20,000 fields — every entry of a map
 *  is a field. */
const PERF_RECORD_LIMIT_BYTES = 1024 * 1024;
const PERF_RECORD_LIMIT_FIELDS = 20000;

/**
 * How full the month's record is, as a fraction of whichever Firestore limit is nearer (1 = full).
 *
 * Every release adds keys (the version is part of each), and once the record is full the merged write is
 * refused, the app swallows the error as it must, and the card silently stops changing for the month — so the
 * card states the figure.
 *
 * Bytes by Firestore's own sizing rules: a field name is its UTF-8 length plus one, a count is 8 bytes, and
 * the document's name, its `month` field and the `samples` map come to under 128. Unindexing the counters
 * (firestore.indexes.json) lifted the 40,000-index-entry ceiling; these two are what is left.
 * @param {Record<string, number>} samples @returns {number}
 */
export function perfRecordFullness(samples) {
    const keys = Object.keys(samples || {});
    const encoder = new TextEncoder();
    let bytes = 128;
    for (const key of keys) bytes += encoder.encode(key).length + 1 + 8;
    // +2 fields: `month`, and the `samples` map itself.
    return Math.max(bytes / PERF_RECORD_LIMIT_BYTES, (keys.length + 2) / PERF_RECORD_LIMIT_FIELDS);
}

/**
 * The shared body of the closer-look rows. One function, not one per block: the bucket banding, the
 * thin-sample total and the deliberately-inverted `pctOver1s` are one reading, and two copies is how a card
 * states the same figure two ways.
 * @param {Record<string, number>} samples @param {string} page
 * @param {ReadonlyArray<{metric: string, label: string, sub: string}>} wanted
 */
function _summariseMetricRows(samples, page, wanted) {
    /** @type {Record<string, Record<string, number>>} */
    const perMilestone = Object.create(null);   // keyed by written strings — no prototype to land on
    for (const [key, raw] of Object.entries(samples || {})) {
        const n = _count(raw);
        if (!n) continue;
        const parsed = parsePerfSampleKey(key);
        if (parsed.page !== page) continue;
        if (!wanted.some(m => m.metric === parsed.metric)) continue;
        (perMilestone[parsed.metric] || (perMilestone[parsed.metric] = Object.create(null)))[parsed.bucket] =
            (perMilestone[parsed.metric]?.[parsed.bucket] || 0) + n;
    }
    const rows = [];
    let grand = 0;
    for (const milestone of wanted) {
        const buckets = perMilestone[milestone.metric];
        if (!buckets) continue;
        const g = { quick: 0, ok: 0, slow: 0 };
        for (const [bucket, n] of Object.entries(buckets)) {
            const band = _BUCKET_GROUP[bucket];
            if (band) g[band] += n;
        }
        const p = _withPct(g);
        if (!p.total) continue;
        rows.push({
            metric: milestone.metric, label: milestone.label, sub: milestone.sub,
            // The share OVER a second — the complement of pctQuick, deliberately: every column in the section
            // states a bad-when-high number. Derived from the DISPLAYED pctQuick, as the breakdown rows do,
            // so one split never reads 87% in one block and 88% in another. `over1s` is the count behind it,
            // which tells a real "under 1%" from a true zero.
            pctOver1s: 100 - p.pctQuick,
            over1s: p.ok + p.slow,
            ...p,
        });
        grand = Math.max(grand, p.total);
    }
    return { total: grand, rows };
}

/**
 * Plain-English verdict copy per journey: 'login' signing in · 'fcp' first appearing · 'pages' the CODE
 * finishing (DOMContentLoaded) · 'ready' the page's own content on screen. `pages` is not "fully ready" —
 * that phrase belongs to `ready` (the Calendar's access decision can land after DCL on a blank page). `ok` is
 * a wide band, so it has several sentences, chosen by `perfVerdict`; `momentSlow` mentions slower loads only
 * when there were some. `none` and `thin` name no month: the headline also renders for a finished month.
 */
const VERDICT_TEXT = {
    pages: {
        good: 'The app\u2019s code loads quickly for staff.',
        ok:   'The app\u2019s code mostly loads quickly, with some slower loads.',
        moment:     'The app\u2019s code most often takes a moment to load.',
        momentSlow: 'The app\u2019s code most often takes a moment to load, and sometimes longer.',
        bad:  'The app\u2019s code is taking too long to load for some staff.',
        mixed:      'The app\u2019s code loads quickly on under half of opens; the rest take a moment or longer.',
        none: 'No page opens recorded for this period.',
        thin: 'Too few page opens to read as a trend.',
    },
    ready: {
        good: 'Pages become usable quickly for staff.',
        ok:   'Pages mostly become usable quickly, with some slower loads.',
        moment:     'Pages most often take a moment to become usable.',
        momentSlow: 'Pages most often take a moment to become usable, and some take longer.',
        bad:  'Some staff are waiting too long before a page is usable.',
        mixed:      'Pages are usable quickly on under half of opens; the rest take a moment or longer.',
        // A no-break space before the dash, so a phone never starts a line with it (polish pass).
        none: 'No usable-page timings for this period\u00a0\u2014 an open that stopped for a sign-in is not counted here.',
        thin: 'Too few page opens to read as a trend.',
    },
    fcp: {
        good: 'Pages appear on screen almost instantly.',
        ok:   'Pages mostly appear quickly, with some slower first paints.',
        moment:     'Pages most often take a moment to appear.',
        momentSlow: 'Pages most often take a moment to appear, and some take longer.',
        bad:  'Some staff wait too long before anything appears on screen.',
        mixed:      'Pages appear quickly on under half of opens; the rest take a moment or longer.',
        none: 'No page opens recorded for this period.',
        thin: 'Too few page opens to read as a trend.',
    },
    login: {
        good: 'Signing in is quick for staff.',
        ok:   'Signing in mostly feels quick, with some slower sign-ins.',
        moment:     'Sign-ins most often take a moment.',
        momentSlow: 'Sign-ins most often take a moment, and some take longer.',
        bad:  'Signing in is taking too long for some staff.',
        mixed:      'Under half of sign-ins are quick; the rest take a moment or longer.',
        none: 'No sign-ins recorded for this period.',   // month-neutral: this headline also renders in the Last-month view (v16.22)
        thin: 'Too few sign-ins to read as a trend.',
    },
};

/**
 * Below how many samples a set of percentages is not worth reading as a finding.
 *
 * DECLARED HERE, not in the card, so every figure applies it — the breakdown rows marked thin groups `(few)`
 * while the headline verdict and per-page table did not, and produced a confident headline from 19 samples
 * and a full RED bar for a page with three opens.
 *
 * Marked rather than hidden: a small group that is always slow is still a lead, just not yet a finding.
 */
export const THIN_SAMPLE = 20;

/**
 * One-line verdict with a status tone. ≥20% slow → bad; else ≥80% quick AND under 10% slow → good (GREEN
 * NEEDS THE TAIL SMALL TOO: 81/0/19 was green beside a red 80/0/20); else ok, one of THREE sentences:
 *   · `ok` ("mostly quick") only when quick is the larger band AND at least half;
 *   · `mixed` when quick is the larger band but under half;
 *   · `moment` when "a moment" is at least as common as quick.
 * Raw counts decide the bands (rounded percentages can tie). Empty → `none`. Below `THIN_SAMPLE` → `thin`
 * before any of those: a verdict is a claim, and the percentage still shows.
 * @param {ReturnType<typeof _withPct>} overall
 * @param {'pages'|'login'|'fcp'|'ready'} [kind]  which journey the copy describes
 * @returns {{ tone: 'good'|'ok'|'bad'|'none'|'thin', text: string }}
 */
export function perfVerdict(overall, kind = 'pages') {
    const text = VERDICT_TEXT[kind] || VERDICT_TEXT.pages;
    if (!overall || !overall.total) return { tone: 'none', text: text.none };
    if (overall.total < THIN_SAMPLE) return { tone: 'thin', text: text.thin };
    if (overall.pctSlow >= 20) return { tone: 'bad', text: text.bad };
    if (overall.pctQuick >= 80 && overall.pctSlow < 10) return { tone: 'good', text: text.good };
    if (overall.quick > overall.ok && overall.quick * 2 >= overall.total) return { tone: 'ok', text: text.ok };
    if (overall.quick > overall.ok) return { tone: 'ok', text: text.mixed };
    return { tone: 'ok', text: overall.pctSlow ? text.momentSlow : text.moment };
}

/** A login-to-usable span older than this is treated as a stale/abandoned marker and ignored. */
export const LOGIN_MAX_MS = 120000;   // 2 minutes

/**
 * Bucket a login-to-usable duration from a stored start timestamp (perf-reporter's sign-in marker).
 * Returns a `bucketDuration` bucket id, or null when the marker is missing/invalid, in the future, or implausibly
 * old (an abandoned sign-in — don't record a bogus huge time). PURE.
 * @param {number} t0   Date.now() captured at the Sign-in click
 * @param {number} now  Date.now() at the "page usable" point
 * @param {number} [maxMs]
 * @returns {string|null}
 */
export function loginDurationBucket(t0, now, maxMs = LOGIN_MAX_MS) {
    if (!(t0 > 0) || !(now >= t0)) return null;   // missing/invalid marker, or clock went backwards
    const elapsed = now - t0;
    if (elapsed >= maxMs) return null;            // stale/abandoned — ignore
    return bucketDuration(elapsed);
}

/**
 * Coalesce perf samples into ONE merged write per month. A Calendar open records a dozen or more samples, and
 * a `setDoc` each queued on Firestore's single operation queue beside the roster's own reads; batched, the
 * open costs one write, issued after the burst. Holds only counts; the TIMING is injected (`arm` is handed
 * the flush to schedule), so this stays free of timers and the DOM.
 * @param {(month: string, counts: Record<string, number>) => void} write  one merged write per month
 * @param {(flush: () => void) => void} arm  schedule `flush` — called once per batch, on its first sample
 * @returns {{ add: (month: string, key: string) => void, flush: () => void }}
 */
export function createPerfBatcher(write, arm) {
    /** @type {Map<string, Record<string, number>>} */
    let pending = new Map();
    let armed = false;
    const flush = () => {
        armed = false;
        const batch = pending;
        pending = new Map();
        for (const [month, counts] of batch) write(month, counts);
    };
    return {
        add(month, key) {
            const counts = pending.get(month) || {};
            counts[key] = (counts[key] || 0) + 1;
            pending.set(month, counts);
            if (!armed) { armed = true; arm(flush); }
        },
        flush,
    };
}
