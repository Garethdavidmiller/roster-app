// @ts-check
/**
 * admin-leave-year.js — the Annual Leave card's "which year's allowance" panel: the selected member's January leave
 * days that may come out of the PREVIOUS year's allowance, each with the two years to choose between, and both years'
 * figures.
 *
 * It decides neither which days are listed nor the cap (`leaveYearChoices`, al-entitlement.js); the owner's decisions
 * are in leave-year.js. It draws that answer and sends a tap to the save it is given.
 *
 * ── A TAP IS THE SAVE ──
 * A two-way choice put back with the other tap does not earn a Save button and unsaved-changes guards. While a day
 * saves, every year button is disabled and the line under the panel says so; a refused save says why, and the day
 * redraws as it is.
 *
 * A REFUSAL IS NEVER HIDDEN WITH THE PANEL: it can arrive with the redraw that empties the list, so the panel stays
 * shown while its line holds an error, until the member changes or the next tap.
 *
 * ── THE CAP IS SHOWN, NOT SURPRISED ──
 * A day may move back while the earlier year has a day left, or stays at 0 or above once it has moved, because a
 * January day charged back can spend that year's Boxing Day day in lieu (`movesBackWithin`, al-entitlement.js). When
 * neither holds, the earlier year's button is disabled and one line says why; when only the day in lieu holds, it
 * stays open beside "0 days left" and one line says what pays. A moved day can always move forward again. The figures
 * are the banner's own (`alPosition`).
 *
 * ── WHO SEES IT ──
 * Whoever may book the leave: a member for themselves, a manager or the admin for anyone (owner, decision 1). Hidden
 * while the switch is off (`leaveYearChoiceEnabled`), while the records are unread, and when nothing is listed.
 *
 * ── THE EARLIER YEAR'S ROOM IS THE CLERKS' FIGURE, OR NO MOVE ──
 * Until the clerks' figures (`alAllowances`) are `'loaded'` this visit, the room would be the code's own figure, and
 * a tap is a save with no bar to ask again. So the earlier year's button is closed and one line says why; a tap that
 * does move a day back waits for a read still out (`whenReady`, bounded) and asks again before it saves. Moving a day
 * FORWARD is never held.
 */

import { leaveYearChoiceEnabled } from './leave-year.js';
import { leaveYearChoices } from './al-entitlement.js';
import { fmtPeriodDate } from './admin-period-dates.js';
import { formatISO, londonNow } from './date-format.js';
import { saveFailureMessage } from './claim-retry.js';
import { withClearedDays } from './admin-own-write.js';
import { offerReload, setStatus } from './status-text.js';
/** @typedef {import('./roster-data.js').TeamMember} TeamMember */

/** A remaining figure as a reader says it: "3 days left", "2 over". @param {number} n */
export function leftWords(n) {
    if (n < 0) return `${-n} over`;
    return `${n} day${n === 1 ? '' : 's'} left`;
}

/**
 * The panel's markup for the model `leaveYearChoices` returns. Pure. Every value interpolated is a year or a date the
 * model built.
 * @param {ReturnType<typeof leaveYearChoices>} groups
 * @param {{ busyDate?: string|null, unchecked?: boolean }} [opts] `busyDate`: the day being saved; `unchecked`: the
 *   clerks' figures are not known, so the earlier year is closed (header)
 * @returns {string}
 */
export function leaveYearPanelHtml(groups, { busyDate = null, unchecked = false } = {}) {
    return groups.map(g => {
        const prevLeft = /** @type {number} */ (g.positions[g.prev].remaining);
        const ownLeft  = /** @type {number} */ (g.positions[g.january].remaining);
        const note = !g.prevOpen
            // Never "these days stay on 2027's": the panel also lists days already moved.
            ? `<p class="ly-note">${g.prev} has no days left, so no more days can be moved to ${g.prev}.</p>`
            : unchecked ? `<p class="ly-note">The allowance figures couldn’t be checked yet, so no more days can be moved to ${g.prev} for now.</p>`
            // Open at "0 days left" (header): without a word it reads as a fault.
            : prevLeft < 1 ? `<p class="ly-note">${g.prev} shows no days left, but its day in lieu for working Boxing Day can cover one more January day moved back to ${g.prev}.</p>`
            : '';
        const rows = g.days.map(d => {
            const label = fmtPeriodDate(d.date);
            // EVERY day's pair is closed while one saves: the click would be refused, and a button that looks
            // pressable but does nothing is worse than one that is waiting.
            const busy = busyDate !== null;
            const opt = (/** @type {number} */ y) => {
                const pressed = d.from === y;
                // …but never to a day already on it.
                const closed = y === g.prev && (!g.prevOpen || unchecked) && !pressed;
                return `<button type="button" class="leaveyear-opt" data-date="${d.date}" data-year="${y}"`
                    + ` aria-pressed="${pressed}"${busy || closed ? ' disabled' : ''}>${y}</button>`;
            };
            return `<div class="ly-row">`
                + `<span class="ly-date">${label}</span>`
                + `<div class="ly-opts" role="group" aria-label="Which year’s allowance ${label} comes out of">`
                + opt(g.prev) + opt(g.january) + `</div></div>`;
        }).join('');
        return `<div class="ly-group" data-january="${g.january}">`
            + `<div class="ly-head">January ${g.january}</div>`
            + `<p class="ly-figures">${g.prev}: ${leftWords(prevLeft)} · ${g.january}: ${leftWords(ownLeft)}</p>`
            + note + rows + `</div>`;
    }).join('');
}

/**
 * Wire the panel. Returns `refresh`, which the page calls wherever the leave banner refreshes, so the two never show
 * different moments. The elements default to admin.html's own.
 * @param {{
 *   root?: HTMLElement, body?: HTMLElement, feedback?: HTMLElement,
 *   getMember: () => any,
 *   hasAuthority: (name: string) => boolean,
 *   getOverrides: () => any[],
 *   todayStr?: () => string,
 *   save: (args: { memberName: string, date: string, leaveYear: number|null }) => Promise<string[]|void>,
 *   onSaved: () => void,
 *   failureMessage?: (err: any) => string,
 *   allowance?: { state: () => string, whenReady: () => Promise<any> },
 * }} given
 *   `allowance`: the clerks' figures' state (admin-override-store.js); omitted, they are taken as known
 * @returns {{ refresh: () => void }}
 */
export function initLeaveYearPanel(given) {
    const byId = (/** @type {string} */ id) => /** @type {HTMLElement} */ (document.getElementById(id));
    const deps = {
        todayStr: () => formatISO(londonNow()), failureMessage: saveFailureMessage, ...given,
        root: given.root ?? byId('alLeaveYear'), body: given.body ?? byId('alLeaveYearBody'),
        feedback: given.feedback ?? byId('alLeaveYearFeedback'),
    };
    /** @type {string|null} the day being saved — every year button stays disabled until it lands */
    let busyDate = null;
    /** @type {string|null} whose panel is drawn — a member switch clears the last save's line */
    let shownFor = null;

    /** @param {string} text @param {'success'|'error'|''} kind */
    function say(text, kind) {
        setStatus(deps.feedback, (kind === 'success' ? '✓ ' : kind === 'error' ? '⚠ ' : '') + text);
        deps.feedback.className = `feedback${kind ? ' ' + kind : ''}`;
        offerReload(deps.feedback);
    }

    /** Are the clerks' figures known this visit (header)? */
    const figuresKnown = () => !deps.allowance || deps.allowance.state() === 'loaded';
    /** The panel's model for `member` now, or none. @param {TeamMember|null|undefined} member */
    const groupsFor = (member) => ((leaveYearChoiceEnabled() && member && deps.hasAuthority(member.name))
        ? leaveYearChoices({ overrides: deps.getOverrides(), member, todayStr: deps.todayStr() })
        : []);

    /** Why `date` may not move back to `year` after all, or ''. A day no longer listed (its leave went, or its records are
     *  being read again) is not a year with no days left. @param {TeamMember} member @param {string} date @param {number} year */
    function whyNotBack(member, date, year) {
        if (!figuresKnown()) return 'the allowance figures couldn’t be checked. Try again in a moment.';
        const group = groupsFor(member).find(g => g.prev === year && g.days.some(d => d.date === date));
        return !group ? 'this day is no longer listed as leave that can move. Check Saved Changes to see what it holds now.'
            : group.prevOpen ? '' : `${year} has no days left.`;
    }

    /** @type {{ date: string, year: string }|null} the year button a keyboard user was on when the panel redrew */
    let keepFocus = null;

    function refresh() {
        const member = deps.getMember();
        const name = member?.name ?? null;
        if (name !== shownFor) { shownFor = name; say('', ''); keepFocus = null; }
        // A REDRAW KEEPS THE KEYBOARD'S PLACE: the panel is rebuilt before and after the save, which drops focus to
        // <body>. It goes back to that day's button once one is pressable, unless something else has taken it.
        const active = /** @type {HTMLElement|null} */ (globalThis.document?.activeElement ?? null);
        if (active?.classList?.contains('leaveyear-opt') && deps.body.contains(active)) {
            keepFocus = { date: active.dataset.date || '', year: active.dataset.year || '' };
        } else if (active && active !== globalThis.document?.body) keepFocus = null;
        const groups = groupsFor(member);
        const errorShown = !!deps.feedback.textContent && /\berror\b/.test(deps.feedback.className);
        deps.root.hidden = groups.length === 0 && !errorShown;
        // Another member's panel drawn while the save is out is held too.
        deps.body.innerHTML = groups.length
            ? leaveYearPanelHtml(groups, { busyDate, unchecked: !figuresKnown() }) : '';
        if (!keepFocus) return;
        const kept = keepFocus;
        const day = /** @type {HTMLButtonElement[]} */ ([...deps.body.querySelectorAll('.leaveyear-opt')]).filter(b => b.dataset.date === kept.date);
        const target = day.find(b => b.dataset.year === kept.year && !b.disabled) ?? day.find(b => !b.disabled);
        if (target) { target.focus({ preventScroll: true }); keepFocus = null; }
        else if (!day.length) { /** @type {HTMLElement} */ (deps.feedback).focus?.({ preventScroll: true }); keepFocus = null; }
    }

    deps.body.addEventListener('click', async (e) => {
        const btn = /** @type {HTMLButtonElement|null} */ (/** @type {Element} */ (e.target).closest('.leaveyear-opt'));
        if (!btn || btn.disabled || btn.getAttribute('aria-pressed') === 'true' || busyDate) return;
        const member = deps.getMember();
        const date = btn.dataset.date || '';
        const year = Number(btn.dataset.year);
        if (!member || !date || !Number.isInteger(year)) return;
        // The day's own year is the default, recorded as nothing.
        const leaveYear = year === Number(date.slice(0, 4)) ? null : year;
        // THE LINE SAYS WHOSE DAY IT WAS when the panel now shows somebody else.
        const whose = () => (deps.getMember()?.name === member.name ? '' : `${member.name}’s `);
        const notDone = (/** @type {string} */ why) => say(`${whose() && `${whose()}${fmtPeriodDate(date)}: `}${why}`, 'error');
        // Held INSIDE the try, so nothing that throws can leave every year button disabled.
        try {
            busyDate = date;
            say('Saving…', '');
            refresh();
            // A day moved BACK spends the earlier year's room: asked again on the clerks' figures (header).
            if (leaveYear !== null && deps.allowance) {
                await deps.allowance.whenReady();
                const no = whyNotBack(member, date, leaveYear);
                if (no) { busyDate = null; notDone(`Not moved — ${no}`); refresh(); return; }
            }
            // The save hands back the day when it cleared a change staged on it (admin-own-write.js).
            const cleared = await deps.save({ memberName: member.name, date, leaveYear });
            busyDate = null;
            say(withClearedDays(`Saved — ${whose()}${fmtPeriodDate(date)} now comes out of ${year}’s allowance.`, cleared || []), 'success');
            deps.onSaved();
        } catch (err) {
            busyDate = null;
            console.error('[Admin] Leave-year save failed:', err);
            notDone(deps.failureMessage(err));
        }
        refresh();
    });

    return { refresh };
}
