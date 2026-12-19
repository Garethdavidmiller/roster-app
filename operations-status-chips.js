// @ts-check
/**
 * operations-status-chips.js — each folded Operations section says where it stands on its own row, in Satin (owner,
 * 10 Dec 2026: "What can we do to make it easier to scan at a glance", then "Only do A and B" — B being "show each
 * section's status on its folded row, so you don't have to open it").
 *
 * WHAT GETS A CHIP, AND WHERE ITS WORDS COME FROM
 *  - The Daily Huddle, the Weekly Retail Circular and the Marylebone Newsletter: the latest one's date, in the ☰ menu's
 *    own words (`docDateLabel`, doc-dates.js — "for Fri 11 Dec", "Mon 8 Dec"). The Huddle's is GREEN when it is for
 *    today or later, which is the one question the admin opens the page with. The Weekly Retail Circular's is GREEN
 *    from its Friday until the next Friday, when the next one is due (owner, 10 Dec 2026: "The weekly retail circular
 *    comes out every Friday so the chip should read green until the following Friday when the next one is due") — so on
 *    a Friday last week's goes grey until this week's is uploaded. The Newsletter's has no rhythm: a plain fact, grey.
 *  - Staff Login Accounts: the audit's own counts (operations-account-setup.js), the ones the Needs-attention strip
 *    shows — green "All set up", or orange with what is outstanding.
 *  - Password Reset Requests and the Error Log already carry their counts (operations-accounts.js, operations-errors.js).
 *  - Usage and App Speed paint their own, from the read their card already makes — this month's active accounts, a
 *    plain fact (operations-usage.js, `usageStatusChip`); and this month's "Usable" quick share, green when its verdict
 *    is good, orange when slow, a plain fact between, and blank until there are Usable timings (operations-speed.js, `pageSpeedStatusChip`). Neither is a
 *    second read, so neither is here.
 *  - The Weekly Roster and the Annual Leave sheet get NONE: the page reads nothing that says how far the roster runs or
 *    when the sheet was last checked, and a chip is never a guess.
 *
 * NEVER A DATE THIS PAGE HAS NOT HEARD. The ☰ menu shows the dates the Calendar last heard, which can be days old on a
 * device that came straight here — and a stale Huddle date on the very card that uploads Huddles would send the admin
 * to upload one that is already there. So a date chip shows only once THIS load has read that kind from the server
 * (a cache-only answer does not count), or this page has just uploaded one. A read that fails leaves it blank. The
 * reads keep what they learn exactly as the Calendar's do (`recordDocDate`, `recordLatestNewsletter`), so the ☰ menu
 * on this page agrees with the chips.
 *
 * A CHIP IS TRUE OF NOW, NOT OF THE LOAD (an audit, 16 Dec 2026). A chip's green is a question about today — the
 * Huddle for today, the circular for this Friday's week — so a chip painted once went on saying yesterday's Huddle was
 * current the next morning on a page left open, which the installed app resumes without a reload; and a Huddle the
 * flow delivered overnight was never shown. `refresh()` repaints every chip against the clock at once and reads the
 * three again (a cached answer refused, as at load); the page calls it on a return to the tab. Only the read asked
 * LAST for a kind — or this page's own upload, after it — may record, so an earlier answer landing late cannot step a
 * date back.
 *
 * Wired by operations-app.js. The reads are handed in, so the module is tested with fakes
 * (operations-status-chips.test.mjs) and through the page (e2e/satin-pages.spec.js).
 */
import { docDate, docDateLabel, recordDocDate, recordHuddleForm, huddleForDate } from './doc-dates.js';
import { recordLatestNewsletter } from './newsletter-recency.js';
import { londonDate } from './date-format.js';

/** Each document's chip, by kind. */
export const DOC_CHIP_IDS = Object.freeze({ huddle: 'huddleDateChip', circular: 'circularDateChip', newsletter: 'newsletterDateChip' });
/** The Staff Login Accounts chip. */
export const ACCOUNTS_CHIP_ID = 'authSetupStatusChip';

/** @typedef {{ text: string, tone: ''|'ok'|'warn' }} Chip */
/** @type {Chip} */
const BLANK = Object.freeze({ text: '', tone: '' });

/** 'YYYY-MM-DD' of a Date's own calendar day. @param {Date} d */
const isoOf = d => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;

/** The circular's week: the latest Friday on or before this London day. @param {Date} now @returns {string} */
export function circularWeekStart(now) {
    const d = londonDate(now);
    const f = new Date(d.getFullYear(), d.getMonth(), d.getDate() - ((d.getDay() + 2) % 7));   // Fri → 0 back, Thu → 6
    return isoOf(f);
}

/** Is this document's latest the current one? @param {'huddle'|'circular'|'newsletter'} kind @param {Date} now */
function isCurrent(kind, now) {
    if (kind === 'huddle') return docDate('huddle') >= isoOf(londonDate(now));
    if (kind === 'circular') return docDate('circular') >= circularWeekStart(now);
    return false;
}

/**
 * A document's chip: blank until this page has heard the date; green when it is the current one — the Huddle for today
 * (London) or later, the circular for this week's Friday or later.
 * @param {'huddle'|'circular'|'newsletter'} kind @param {boolean} heard @param {Date} now @returns {Chip}
 */
export function docChip(kind, heard, now) {
    if (!heard) return BLANK;
    const text = docDateLabel(kind, now);
    if (!text) return BLANK;
    return { text, tone: isCurrent(kind, now) ? 'ok' : '' };
}

/**
 * The login accounts' chip from the audit's counts — what pressing Set up accounts would fix, and leavers who can
 * still sign in, in the strip's words; `null` (the audit withdrawn, or never answered) is blank, never "All set up".
 * @param {{ setUp: number, leavers: number }|null} counts @returns {Chip}
 */
export function accountsChip(counts) {
    if (!counts) return BLANK;
    const { setUp, leavers } = counts;
    if (!setUp && !leavers) return { text: 'All set up', tone: 'ok' };
    const parts = [];
    if (setUp) parts.push(`${setUp} not set up`);
    if (leavers) parts.push(`${leavers} ${leavers === 1 ? 'leaver' : 'leavers'} active`);
    return { text: parts.join(' · '), tone: 'warn' };
}

/** @param {HTMLElement|null} el @param {Chip} chip */
function paintChip(el, chip) {
    if (!el) return;
    if (el.textContent !== chip.text) el.textContent = chip.text;
    el.classList.toggle('ops-chip--ok', chip.tone === 'ok');
    el.classList.toggle('ops-chip--warn', chip.tone === 'warn');
}

/**
 * Read the three latest documents, and paint every chip as its answer arrives — at load, and again on `refresh()`.
 * @param {{
 *   ready: Promise<any>,
 *   fetchLatest: { huddle: () => Promise<any>, circular: () => Promise<any>, newsletter: () => Promise<any> },
 *   doc?: Document, now?: () => Date,
 * }} deps
 * @returns {{ uploaded: (kind: 'huddle'|'circular'|'newsletter') => void, accounts: (counts: {setUp: number, leavers: number}|null) => void,
 *   refresh: () => Promise<void>, settled: Promise<void> }}  `settled` is the load's reads; `refresh` resolves when its own have
 */
export function initStatusChips({ ready, fetchLatest, doc = document, now = () => new Date() }) {
    /** @type {Set<string>} */
    const heard = new Set();
    const paint = () => {
        for (const [kind, id] of Object.entries(DOC_CHIP_IDS)) {
            paintChip(doc.getElementById(id), docChip(/** @type {'huddle'|'circular'|'newsletter'} */ (kind), heard.has(kind), now()));
        }
    };
    /** @type {Record<string, (latest: any) => void>} */
    const keep = {
        huddle:     l => { recordDocDate('huddle', l ? huddleForDate(l.date, l.uploadedAt, l.uploadedBy) : null); recordHuddleForm(l); },
        circular:   l => recordDocDate('circular', l?.date ?? null),
        newsletter: l => recordLatestNewsletter(l?.date ?? null),
    };
    /** The read asked last, by kind: only it may record (the header). @type {Record<string, number>} */
    const asked = {};
    /** Read every kind, and paint each chip as its answer arrives. @returns {Promise<void>} */
    const readAll = () => Promise.all(Object.keys(DOC_CHIP_IDS).map(async kind => {
        const mine = asked[kind] = (asked[kind] ?? 0) + 1;
        try {
            await ready;
            const latest = await /** @type {Record<string, () => Promise<any>>} */ (fetchLatest)[kind]();
            if (mine !== asked[kind]) return;   // a later read is on its way: it has the last word
            if (latest?.fromCache) return;   // the device's copy, not the server's: say nothing
            keep[kind](latest);
            heard.add(kind);
            paint();
        } catch (err) {
            // A failed re-read leaves what was heard: the chip still says the date it last heard, judged against NOW.
            console.warn(`[ops] could not read the latest ${kind}; its row keeps what it last heard`, /** @type {{ code?: string }|null|undefined} */ (err)?.code ?? err);
        }
    })).then(() => {});
    const settled = readAll();
    return {
        // The card has just recorded its own upload (doc-dates.js / newsletter-recency.js): that date is heard. It counts
        // as the last word, so a read sent before the upload committed, landing after it, cannot step the date back.
        uploaded(kind) { asked[kind] = (asked[kind] ?? 0) + 1; heard.add(kind); paint(); },
        accounts(counts) { paintChip(doc.getElementById(ACCOUNTS_CHIP_ID), accountsChip(counts)); },
        // Repaint against the clock NOW — yesterday's Huddle is grey this morning even if the read fails — then read again.
        refresh() { paint(); return readAll(); },
        settled,
    };
}
