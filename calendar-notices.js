// @ts-check
/**
 * calendar-notices.js — THE CALENDAR'S QUEUE OF ONE-TIME NOTICES: when each may ask for the screen, and whose it is.
 *
 * Owns: the gate every notice opens through (`_openWhenAllowed`), what each entry's `theirs` asks (`THEIRS`), what two
 *   notices do beyond being read (`ACTS`), and "Read in full" from App Notices.
 * Does NOT own: the notices themselves (calendar-notice-list.js, where a new one goes and nowhere else), the card
 *   (notice-card.js), its dates and answers (notice-engine.js).
 *
 * EVERY NOTICE WAITS FOR ACCESS (`calendarAccessReady`), else it covers a locked Calendar's sign-in card, and opens through
 * `openNoticeIfClear`, never `open()`, else one Escape flags a buried notice seen for good.
 */
import { lsGet, lsAvailable } from './ls.js';
import { noticeReadsAgain, readArchivedNotices, reviseArchivedNotice, dayHasPassed, READ_AGAIN_PARAM } from './notice-archive.js';
import { openNoticeIfClear, whenHistorySettled } from './overlay.js';
import { calendarAccessReady, getAccessType } from './calendar-access.js';
import { noticeAudienceAllows } from './calendar-access-core.js';
import { getSession } from './session.js';
import { teamMembers, hasTeamGradeLine } from './roster-data.js';
import { payCalculatorPrices, heldPricedGrade } from './pay-audience.js';   // the Pay page's own audience question
import { cameFromOldAddress, answeredOldAddress } from './old-address.js';
import { installRoute, promptInstall, yieldToInstallNotice, releaseInstallNoticeYield, retireInstallStrip } from './install-prompt.js';
import { canOpenNewlink, canOpenSelector } from './auth-policy.js';   // each drawer pill's own question
import { CALENDAR_NOTICES, REVISED_RECORDS } from './calendar-notice-list.js';
import { noticeCard, noticeIsDue } from './notice-engine.js';
import { installNoticeFor } from './install-notice.js';

/** @typedef {import('./notice-card.js').Notice} Notice */

/** What every notice waits for after access: set once by `initCalendarNotices`. @type {Promise<any>} */
let _after = Promise.resolve();

/**
 * Open a notice once access is decided AND somebody is signed in: asked here, the first moment the access type exists. A
 * device that is refused is left untouched, not opened and NOT flagged, so the notice arrives intact when it is signed in.
 * The 1500ms wait keeps a notice off the Huddle viewer's own opening.
 * @param {{ open: () => void }} card
 * @param {{ when?: () => boolean, decided?: () => void, refused?: () => void, wait?: number }} [o]
 *   `when`: whose it is, knowable only now. `decided`/`refused`: for the install notice, which makes the same ask as the
 *   strip on the page: it takes the strip down at once, and gives it back if it then cannot open. `wait`: 0 for a notice the
 *   reader ASKED to see again, still through this gate, so a locked Calendar still refuses it.
 */
function _openWhenAllowed(card, { when = () => true, decided = () => {}, refused = () => {}, wait = 1500 } = {}) {
    const signedIn = () => noticeAudienceAllows('members', getAccessType());
    // `_after` never rejects and never hangs (the coordinator bounds it), so this cannot silence a notice.
    // A QUESTION THAT THROWS SKIPS THE NOTICE QUIETLY: nothing has been flagged by then, so the next load asks again.
    calendarAccessReady.then(() => _after).then(() => {
        if (!signedIn() || !when()) return;
        decided();
        // ASKED AGAIN AT THE OPEN: access can be taken back inside the wait (granted on a cached answer, re-locked half a
        // second later), and the lock cards set no scroll lock, so the notice would open over the lock card.
        setTimeout(() => { if (!signedIn() || !openNoticeIfClear(card)) refused(); }, wait);
    }).catch(err => console.warn('[Notices] A notice’s check failed, so it waits for the next load:', err));
}

/** The days the 2025/26 payslips pay for, first to last (paid 11 April 2025 to 13 March 2026). calendar-notices.test.mjs
 *  holds them to the pay calendar; the Pay Calculator's own table is not loaded here. */
const PREMIUM_YEAR = { start: new Date(2025, 2, 9), cutoff: new Date(2026, 2, 7) };

const me = () => getSession()?.name;
const myRow = () => teamMembers.find(m => m.name === me()) ?? null;

/**
 * WHOSE A NOTICE IS, by its entry's `theirs`. Asked as it is about to open, NEVER at wiring: a member signing in at the front
 * door on this very load has no session yet. A refusal leaves the notice unflagged, for whoever signs in here next.
 * Each is the question the thing it points at asks, so a notice never sends anybody to a page that refuses them.
 * @type {Record<string, () => boolean>}
 */
const THEIRS = {
    install:  () => !!installRoute(),                      // a phone or tablet in a browser: never a computer, nor the installed app
    newlink:  () => canOpenNewlink(me()),
    selector: () => canOpenSelector(me()),
    // A line on a team grade (`hasTeamGradeLine`: whom Team View draws). NOT WIDER (owner decision): "See who you're on duty
    // with" is not true for a manager login with no line.
    team:     () => hasTeamGradeLine(myRow()),
    // Paid the 2025/26 premium, by the grade held in THAT year: a member since promoted to a grade with no rates still is, and
    // one who joined after it is not.
    premium:  () => payCalculatorPrices(myRow(), { periods: [PREMIUM_YEAR] }) && heldPricedGrade(myRow(), PREMIUM_YEAR.start, PREMIUM_YEAR.cutoff),
};
/** @param {Notice} n */
const isTheirs = n => !n.theirs || THEIRS[n.theirs]();

/**
 * What a notice does beyond being read, by its record's id: `gate` for `_openWhenAllowed`, the rest for `noticeCard`.
 * @type {Record<string, (n: Notice) => { always?: boolean, gate?: Parameters<typeof _openWhenAllowed>[1] } & import('./notice-engine.js').NoticeActs>}
 */
const ACTS = {
    // ONE ASK AT A TIME with the install strip: once decided, the strip and the notification ask leave for the visit; once
    // answered, the strip does not ask again here. Asked again on EVERY arrival through the old address (owner, 23 Dec 2026).
    'install-app-2026': n => {
        const old = cameFromOldAddress();
        /** The route the gate saw, for the open 1500ms later: a tablet's keyboard may be attached meanwhile. */
        let seen = /** @type {NonNullable<ReturnType<typeof installRoute>>} */ ({ how: 'menu' });
        return {
            always: !!old,
            gate: { decided: () => { seen = installRoute() ?? seen; yieldToInstallNotice(); }, refused: releaseInstallNoticeYield },
            // The Pay page's own test, with no payslips: only TODAY's grade counts, and the page asks today too.
            row: () => installNoticeFor(n, { how: (installRoute() ?? seen).how, pay: payCalculatorPrices(myRow()), old }),
            answered: () => { retireInstallStrip(); answeredOldAddress(); },
            go: card => { promptInstall(); card.close(); },   // first, while the tap still counts as the member's
        };
    },
    // "Open Team Week View": closed, then the page's own 👥 Team button pressed, so its guards and its announcement are Team
    // View's own. Not when Team View is showing: the press would toggle it back to the month. Once the close's Back has landed,
    // else that Back takes Team View's own entry and one Back from Team View leaves the page.
    'team-view-2026': () => ({
        go: card => {
            card.close();
            whenHistorySettled(() => {
                if (!document.body?.classList.contains('team-view-active')) document.getElementById('teamViewBtn')?.click();
            });
        },
    }),
};

/** Each notice's own card, by its record's id: App Notices shows it again as it was the first time.
 *  @type {Map<string, { open: () => void }>} */
const _cards = new Map();

/**
 * Put one notice in the queue: every one that is due asks for the screen in turn, and the first to have it keeps it for the visit
 * (`openNoticeIfClear` refuses the rest, unflagged, for the next). Whose it is, and its last day again, are asked at the open (a
 * page can sit on the sign-in card past midnight, and a Christmas message opened on the 28th). @param {Notice} n
 */
function _queue(n) {
    const acts = ACTS[n.record.id]?.(n) ?? {};
    const card = noticeCard(n, acts);
    _cards.set(n.record.id, card);
    if (!acts.always && !noticeIsDue(n)) return;
    _openWhenAllowed(card, {
        ...acts.gate,
        when: () => (acts.always || !dayHasPassed(n.lastDay)) && !(n.alsoAnswers && lsGet(n.alsoAnswers)) && isTheirs(n),
    });
}

/**
 * Show an App Notices record's notice again in full (owner decision): the drawer's "Read in full" on this page, once the
 * drawer has gone (nav-panel.js), and the Calendar's `?notice=` from any other. Through the one gate, but at once.
 * ONLY A NOTICE THIS DEVICE HAS ALREADY BEEN SHOWN (owner decision): its id must have a record in this device's archive, or a
 * crafted `?notice=` would open one before its day, and its close would flag it.
 * @param {string} id  the record's id
 * @returns {boolean} whether this page holds that notice (it opens once the gate allows)
 */
export function readNoticeAgain(id) {
    const card = noticeReadsAgain(id) ? _cards.get(id) : undefined;
    if (!card || !readArchivedNotices().some(n => n.id === id)) return false;
    _openWhenAllowed(card, { wait: 0 });
    return true;
}

/**
 * The Calendar asked, by its address, to show a notice again (`?notice=<id>`: "Read in full" on another page, nav-panel.js).
 * Read ONCE and taken off the address at once (`replaceState`), so a reload or a Back to this entry does not open it again.
 * An id this page cannot show leaves the address clean and does nothing.
 */
function _openRequestedNotice() {
    /** @type {string|null} */ let id;
    try {
        const url = new URL(location.href);
        id = url.searchParams.get(READ_AGAIN_PARAM);
        if (id === null) return;
        url.searchParams.delete(READ_AGAIN_PARAM);
        history.replaceState(history.state, '', url.pathname + url.search + url.hash);
    } catch { return; }
    readNoticeAgain(id);
}

/**
 * Queue every notice this page carries. Called once from calendar-app.js.
 * @param {{ after?: Promise<any> }} [opts]  `after`: settle before any notice opens. The coordinator passes the forced
 *   set-password step's promise, so a notice can never race a mandatory overlay (paycalc-notice-order.test.mjs).
 */
export function initCalendarNotices({ after } = {}) {
    REVISED_RECORDS.forEach(reviseArchivedNotice);
    if (!lsAvailable()) return;   // storage that keeps no flag: nothing is shown, and nothing is shown again
    if (after) _after = Promise.resolve(after).catch(() => {});
    for (const n of CALENDAR_NOTICES) _queue(n);
    _openRequestedNotice();
}
