// @ts-check
/**
 * operations-status-chips.js — each folded Operations section says where it stands on its own row, so the admin need
 * not open it to know (owner decision).
 *
 * WHAT GETS A CHIP
 * - The Daily Huddle, Weekly Retail Circular and Marylebone Newsletter: the latest one's date, in the ☰ menu's own
 *   words (`docDateLabel`, doc-dates.js). The Huddle's is GREEN when it is for today or later; the Circular's from
 *   its Friday until the next Friday, when the next one is due (owner decision). The Newsletter has no rhythm: always
 *   grey.
 * - Staff Login Accounts: the audit's own counts (operations-account-setup.js) — green "All set up", or orange with
 *   what is outstanding.
 * - NOT HERE: Password Reset Requests, the Error Log, Usage and App Speed paint their own, from the read their card
 *   already makes. The Weekly Roster and the Annual Leave sheet get NONE: the page reads nothing that says how they
 *   stand, and a chip is never a guess.
 *
 * NEVER A DATE THIS PAGE HAS NOT HEARD. The dates the Calendar last heard can be days old, and a stale Huddle date
 * here would send the admin to upload one already there. So a date chip shows only once THIS load has read that kind
 * from the server (a cache-only answer does not count), or this page has just uploaded one. What is read is kept as
 * the Calendar keeps it, so the ☰ menu agrees with the chips.
 *
 * A CHIP IS TRUE OF NOW, NOT OF THE LOAD. Its green is a question about today, and the installed app resumes without
 * a reload. `refresh()`, called on a return to the tab, repaints every chip against the clock at once and reads the
 * three again. Only the read asked LAST for a kind — or this page's own upload, after it — may record, so an earlier
 * answer landing late cannot step a date back.
 *
 * The reads are handed in. Tests: operations-status-chips.test.mjs, e2e/satin-pages.spec.js.
 */
import { docDate, docDateLabel, recordDocDate, recordHuddleForm, huddleForDate } from './doc-dates.js';
import { recordLatestNewsletter } from './newsletter-recency.js';
import { londonDate } from './date-format.js';

export const DOC_CHIP_IDS = Object.freeze({ huddle: 'huddleDateChip', circular: 'circularDateChip', newsletter: 'newsletterDateChip' });
export const ACCOUNTS_CHIP_ID = 'authSetupStatusChip';

/** @typedef {{ text: string, tone: ''|'ok'|'warn' }} Chip */
/** @type {Chip} */
const BLANK = Object.freeze({ text: '', tone: '' });

/** @param {Date} d */
const isoOf = d => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;

/** The latest Friday on or before this London day. @param {Date} now @returns {string} */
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
 * A document's chip: blank until this page has heard the date; green when it is the current one (header).
 * @param {'huddle'|'circular'|'newsletter'} kind @param {boolean} heard @param {Date} now @returns {Chip}
 */
export function docChip(kind, heard, now) {
    if (!heard) return BLANK;
    const text = docDateLabel(kind, now);
    if (!text) return BLANK;
    return { text, tone: isCurrent(kind, now) ? 'ok' : '' };
}

/**
 * The login accounts' chip, in the strip's words. `null` (the audit withdrawn, or never answered) is blank, never
 * "All set up".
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
 * Read the three latest documents, and paint every chip as its answer arrives.
 * @param {{
 *   ready: Promise<any>,
 *   fetchLatest: { huddle: () => Promise<any>, circular: () => Promise<any>, newsletter: () => Promise<any> },
 *   doc?: Document, now?: () => Date,
 * }} deps
 * @returns {{ uploaded: (kind: 'huddle'|'circular'|'newsletter') => void, accounts: (counts: {setUp: number, leavers: number}|null) => void,
 *   refresh: () => Promise<void>, settled: Promise<void> }}  `settled` is the load's reads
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
    /** The read asked last, by kind: only it may record (header). @type {Record<string, number>} */
    const asked = {};
    /** @returns {Promise<void>} */
    const readAll = () => Promise.all(Object.keys(DOC_CHIP_IDS).map(async kind => {
        const mine = asked[kind] = (asked[kind] ?? 0) + 1;
        try {
            await ready;
            const latest = await /** @type {Record<string, () => Promise<any>>} */ (fetchLatest)[kind]();
            if (mine !== asked[kind]) return;   // a later read is on its way
            if (latest?.fromCache) return;   // the device's copy, not the server's
            keep[kind](latest);
            heard.add(kind);
            paint();
        } catch (err) {
            // The chip keeps the date it last heard, judged against NOW.
            console.warn(`[ops] could not read the latest ${kind}; its row keeps what it last heard`, /** @type {{ code?: string }|null|undefined} */ (err)?.code ?? err);
        }
    })).then(() => {});
    const settled = readAll();
    return {
        // Counts as the last word: a read sent before the upload committed must not step the date back.
        uploaded(kind) { asked[kind] = (asked[kind] ?? 0) + 1; heard.add(kind); paint(); },
        accounts(counts) { paintChip(doc.getElementById(ACCOUNTS_CHIP_ID), accountsChip(counts)); },
        // Repaint first: yesterday's Huddle is grey this morning even if the read fails.
        refresh() { paint(); return readAll(); },
        settled,
    };
}
