// @ts-check
/**
 * notice-engine.js — WHAT EVERY ONE-TIME NOTICE DOES, once: when it may be offered, what its card does as it opens and
 * closes, and what counts as an answer. A notice is a row (`Notice`, notice-card.js); nothing here knows which.
 *
 * Does NOT own: the queue, access, or who a notice is for. Those are each page's: calendar-notices.js, admin-notice.js,
 *   paycalc-notice.js. A page opens a notice through `openNoticeIfClear` (overlay.js), NEVER `open()`: two notices up
 *   share one Escape, and the buried one is flagged seen for good.
 *
 * A NOTICE IS A ONE-OFF (owner decision; no "Not now"): any close answers it, and so does its link or its button.
 * IT IS FILED AS IT OPENS, not as it closes: a link leaves the page, and the member may never come back to close it.
 * WHERE STORAGE WILL NOT KEEP A FLAG, NOTHING IS DUE: a one-off would open on every load.
 */
import { londonNow } from './date-format.js';
import { lsGet, lsSet, lsAvailable } from './ls.js';
import { archiveNotice, dayHasPassed } from './notice-archive.js';
import { createLightbox, followLinkOutOf } from './overlay.js';
import { mountNoticeCard, runsOf } from './notice-card.js';

/** @typedef {import('./notice-card.js').Notice} Notice */
/** @typedef {{ open: () => void, close: () => Promise<unknown> }} NoticeCard */
/**
 * What a notice whose card depends on the moment, or whose button acts, adds to its row: `row` asked as the card is
 * built, the first time it opens; `answered` told once an opening.
 * @typedef {{ row?: () => Partial<Notice>, go?: (card: NoticeCard) => void, answered?: () => void }} NoticeActs
 */

/**
 * The run a notice is on: its second FROM THE DAY THAT STARTS, never before. Read again from App Notices between the two, it is
 * still the first: else its card would carry a day to come, and closing it would answer a run nobody has been offered.
 * @param {Notice} n @returns {Notice}
 */
export function currentRun(n) {
    const now = londonNow();
    return runsOf(n).filter(run => now >= run.starts).at(-1) ?? n;
}

/**
 * May it be offered on this load? Past its end it is flagged unseen; before its start it is left alone, so the device
 * gets it on the day.
 * @param {Notice} n @returns {boolean}
 */
export function noticeIsDue(n) {
    if (!lsAvailable() || lsGet(n.doneKey)) return false;
    if (dayHasPassed(n.lastDay)) { lsSet(n.doneKey, '1'); return false; }
    return londonNow() >= n.starts;
}

/**
 * A notice's card, built the first time it opens. Its links answer it: one inside the app takes the notice's own place
 * in Back (`followLinkOutOf`, which says why); one out of the app opens a new tab and closes the notice, so the member
 * comes back to the page as they left it. A photo's credit is no answer.
 * @param {Notice} n @param {NoticeActs} [acts] @returns {NoticeCard}
 */
export function noticeCard(n, acts = {}) {
    /** @type {NoticeCard|null} */ let lb = null;
    // A link answers as it is pressed, for the page is about to go; the close it makes would answer again.
    let told = false;
    const answered = () => { if (told) return; told = true; lsSet(n.doneKey, '1'); acts.answered?.(); };
    const build = () => {
        const now = { ...n, ...acts.row?.() };
        const overlay = mountNoticeCard(now);
        const at = (/** @type {string} */ part) => /** @type {HTMLElement} */ (overlay.querySelector(`#${n.id}${part}`));
        const card = createLightbox({ overlay, content: at('Content'), closeBtn: at('Close'),
            onOpen: () => { told = false; archiveNotice(now.record); }, onClose: answered });
        for (const a of overlay.querySelectorAll('.notice-body a, .notice-actions a')) {
            a.addEventListener('click', e => {
                answered();
                if (n.alsoAnswers) lsSet(n.alsoAnswers, '1');
                if (/** @type {HTMLAnchorElement} */ (a).target === '_blank') card.close();
                else followLinkOutOf(card, /** @type {MouseEvent} */ (e));
            });
        }
        overlay.querySelector('.notice-actions button')?.addEventListener('click', () => acts.go?.(card));
        return card;
    };
    return { open: () => { lb ??= build(); lb.open(); }, close: () => lb?.close() ?? Promise.resolve() };
}

/**
 * Close a notice, then go to the part of this page its button names, TWO FRAMES after the close has landed: the browser
 * restores its own scroll position just after that history step, and sometimes stopped this scroll as it began.
 * @param {NoticeCard} card @param {() => void} go
 */
export function afterTheClose(card, go) {
    card.close().then(() => requestAnimationFrame(() => requestAnimationFrame(go)));
}
