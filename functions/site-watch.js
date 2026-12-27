'use strict';

/**
 * functions/site-watch.js — tell the MASTER ADMIN's devices when the app's website stops loading, and when it loads
 * again. documents.js runs it every half hour (`watchSite`). An installed phone opens from its own saved copy, so nobody
 * sees a broken website; and GitHub, which has the fuller check in a real browser (live-health.yml), drops scheduled
 * work when it is busy. A page that arrives whole and then sticks on its splash is still that check's to find.
 *
 *   1. TWO LOOKS, HALF A MINUTE APART, before anybody is told: a blip mends itself.
 *   2. ONE NOTICE WHEN IT STOPS, one more each six hours it lasts, and one when it is back.
 *   3. ONLY A NOTICE THAT REACHED A DEVICE COUNTS: any other is tried again at the next check, the news that it is back
 *      for six hours and then left unsaid. "Loading again" goes only to somebody who was told it had stopped.
 *   4. THE MASTER ADMIN ONLY (roster-members.json `roles.master`): ./admin-recipients.js.
 *
 * THE RECORD, errorLogNotice/siteWatch (docs/DATA_MODEL.md), is there while the site is not loading, and until the news
 * that it is back is heard or left unsaid. No client may read it. No transaction: one run at a time, half an hour apart.
 */

const { setTimeout: sleep } = require('node:timers/promises');
const { getFirestore, FieldValue } = require('firebase-admin/firestore');
const { resolveRosterAuthConfig } = require('./account-rules');
const { enabledAdminUids } = require('./admin-recipients');
const { fieldsOf } = require('./caught');
const { buildPushPayload } = require('./push-notices');
const { setupWebPush, sendTargetedPush } = require('./push');

/** The front door, and the two pages with the most behind them. */
const PAGES = ['/', '/admin.html', '/paycalc.html'];
/** Every app page draws the menu button, and no error page does. */
const APP_PAGE_MARK = 'id="navMenuBtn"';
const PAGE_SCRIPT = /<script type="module"[^>]*\ssrc="\.(\/[\w.-]+\.js)"/g;
const ANSWER_WITHIN_MS = 10_000;
const SECOND_LOOK_AFTER_MS = 30_000;
/** Rule 2's six hours, counted in checks: a little under, so it is the TWELFTH check after a notice and not the next. */
const REPEAT_AFTER_MS = 5.75 * 60 * 60 * 1000;
const BACK_TRIED_FOR_MS = 6 * 60 * 60 * 1000;   // rule 3

const LONDON = new Intl.DateTimeFormat('en-GB', { timeZone: 'Europe/London', weekday: 'short', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' });

/** One look: each page is the app's own, and each script it starts with arrives.
 * @param {string} site  no final slash @param {typeof fetch} get @returns {Promise<string[]>} what is wrong, for the log */
async function lookAtSite(site, get) {
    /** @param {string} path @param {RegExp} type @returns {Promise<string>} the file's text; throws saying what is wrong */
    const read = async (path, type) => {
        const res = await get(`${site}${path}`, { signal: AbortSignal.timeout(ANSWER_WITHIN_MS) });
        if (res.status !== 200) throw new Error(`answered ${res.status}`);
        if (!type.test(res.headers.get('content-type') ?? '')) throw new Error('is not the kind of file it should be');
        return res.text();
    };
    /** @param {string} path @param {() => Promise<void>} check @returns {Promise<string[]>} */
    const wrongWith = async (path, check) => {
        try { await check(); return []; } catch (e) { return [`${path} ${fieldsOf(e).message}`]; }
    };
    /** @type {Set<string>} */ const scripts = new Set();
    const pages = await Promise.all(PAGES.map((path) => wrongWith(path, async () => {
        const html = await read(path, /^text\/html/);
        const starts = [...html.matchAll(PAGE_SCRIPT)].map((m) => m[1]);
        if (!html.includes(APP_PAGE_MARK) || starts.length === 0) throw new Error('is not the app’s page');
        for (const s of starts) scripts.add(s);
    })));
    const started = await Promise.all([...scripts].map((path) => wrongWith(path, async () => {
        if (!await read(path, /javascript/)) throw new Error('is empty');
    })));
    return [...pages, ...started].flat();
}

/** The notice's words, for a LOCK SCREEN: no address, page or file.
 * @param {number} downSinceMs @param {number|null} backAtMs null while it is still not loading */
function siteWatchWords(downSinceMs, backAtMs) {
    const since = LONDON.format(downSinceMs);
    return backAtMs === null
        ? { headline: 'App website — not loading', body: `Pages not loading since ${since}. Tap to open your phone’s saved copy.` }
        : { headline: 'App website — loading again', body: `Pages did not load from ${since} to ${LONDON.format(backAtMs)}. Tap to open the app.` };
}

/** One check.
 * @param {{ vapidPrivate: import('firebase-functions/params').SecretParam, vapidPublic: string, STAFF_SITE_URL: string,
 *   roster: Parameters<typeof resolveRosterAuthConfig>[0], now?: () => number, get?: typeof fetch, pause?: (ms: number) => Promise<unknown> }} o
 * @returns {Promise<{ outcome: 'loading'|'told'|'unreached'|'told already'|'back'|'back unreached' }>}
 */
async function checkSite({ vapidPrivate, vapidPublic, STAFF_SITE_URL, roster, now = Date.now, get = fetch, pause = sleep }) {
    let wrong = await lookAtSite(STAFF_SITE_URL, get);
    if (wrong.length > 0) {
        console.warn('[siteWatch] first look:', wrong.join('; '));
        await pause(SECOND_LOOK_AFTER_MS);
        wrong = await lookAtSite(STAFF_SITE_URL, get);
    }

    const ref = getFirestore().collection('errorLogNotice').doc('siteWatch');
    const kept = (await ref.get()).data();
    const record = wrong.length > 0 && kept?.backAt ? undefined : kept;   // down again before anybody heard it was back: a new outage
    const downSinceMs = record ? record.downSince.toMillis() : now();
    const toldAtMs = record && record.toldAt ? record.toldAt.toMillis() : null;

    /** @param {number|null} backAtMs @returns {Promise<number>} how many devices took it */
    const tell = async (backAtMs) => {
        const cfg = resolveRosterAuthConfig(roster);
        const uids = await enabledAdminUids(cfg.error ? [] : cfg.master, '[siteWatch]');
        if (uids.length === 0) return 0;
        setupWebPush(vapidPrivate, vapidPublic);
        return sendTargetedPush(buildPushPayload({ feature: 'siteWatch', ...siteWatchWords(downSinceMs, backAtMs),
            url: `${STAFF_SITE_URL}/` }), uids, '[siteWatch]');
    };

    if (wrong.length === 0) {
        if (!record) return { outcome: 'loading' };
        const backAtMs = record.backAt ? record.backAt.toMillis() : now();
        let how = 'nobody had been told';
        if (toldAtMs !== null && now() - backAtMs >= BACK_TRIED_FOR_MS) how = 'too long ago now to say so';
        else if (toldAtMs !== null) {
            // Marked first: a send that fails must not leave the site marked as down.
            if (!record.backAt) await ref.update({ backAt: FieldValue.serverTimestamp() });
            const accepted = await tell(backAtMs);
            if (accepted === 0) {
                console.warn('[siteWatch] loading again, but the notice reached no device: it is tried again at the next check');
                return { outcome: 'back unreached' };
            }
            how = `${accepted} device(s) accepted`;
        }
        await ref.delete();
        console.log(`[siteWatch] loading again; ${how}`);
        return { outcome: 'back' };
    }

    console.error('[siteWatch] NOT LOADING:', wrong.join('; '));
    if (!record) await ref.set({ downSince: FieldValue.serverTimestamp(), toldAt: null });
    if (toldAtMs !== null && now() - toldAtMs < REPEAT_AFTER_MS) return { outcome: 'told already' };
    if (await tell(null) === 0) {
        console.warn('[siteWatch] the notice reached no device: it is tried again at the next check');
        return { outcome: 'unreached' };
    }
    await ref.update({ toldAt: FieldValue.serverTimestamp() });
    return { outcome: 'told' };
}

module.exports = { checkSite, siteWatchWords };
