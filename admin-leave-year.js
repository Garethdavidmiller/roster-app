// @ts-check
/**
 * admin-leave-year.js — the Annual Leave card's "which year's allowance" panel.
 *
 * Lists the selected member's January leave days that may come out of the PREVIOUS year's allowance,
 * each with the two years to choose between, and both years' figures. The owner's decisions, and why
 * the choice is a per-day record rather than a carried-forward number, are in leave-year.js; which
 * days are listed, and the cap, are `leaveYearChoices` in al-entitlement.js. This module draws that
 * answer and sends a tap to the save it is given — it decides neither.
 *
 * ── A TAP IS THE SAVE ───────────────────────────────────────────────────────────────────────────
 *
 * There is no Save button. A handful of days, each a two-way choice that is put back with the other
 * tap, does not earn a staged form with unsaved-changes guards; the control IS the record, as the
 * drawer's notification bell is. While a day saves, its two buttons are disabled and the line under
 * the panel says so; a refused save says why, and the day redraws as it really is.
 *
 * ── THE CAP IS SHOWN, NOT SURPRISED ─────────────────────────────────────────────────────────────
 *
 * When the earlier year has no days left, its button is disabled on every day still on the later
 * year, and one line says why. A day already moved can always move forward again — that is never
 * refused. The figures are the banner's own (`alPosition`), so the panel and the banner above it
 * cannot disagree about whether a year has room.
 *
 * ── WHO SEES IT ─────────────────────────────────────────────────────────────────────────────────
 *
 * Anyone on the card for themselves, and a manager or the admin for anyone: the same people who may
 * book the leave in the first place (owner, decision 1). Hidden while the switch is off
 * (`leaveYearChoiceEnabled`), while the member's records are unread, and when nothing is listed.
 *
 * ── THE EARLIER YEAR'S ROOM IS THE CLERKS' FIGURE, OR NO MOVE ───────────────────────────────────
 *
 * Whether the earlier year has room is its allowance less its leave, and the allowance is the clerks'
 * figure where they set one (`alAllowances`, al-entitlement.js). Until that figure has been read this
 * visit — still on its way, failed, or a refresh that failed — the room is the code's own figure, and a
 * tap is a save with no bar to ask again (review, 1 Dec 2026: Admin's other saves waited, this one did
 * not). So, unless the figures are `'loaded'`, the earlier year's button is closed on every day still on
 * the later year and one line says why; a tap that does move a day back waits for a read still out
 * (`whenReady`, bounded) and asks again before it saves. Moving a day FORWARD is never held.
 */

import { leaveYearChoiceEnabled } from './leave-year.js';
import { leaveYearChoices } from './al-entitlement.js';
import { fmtPeriodDate } from './admin-period-dates.js';
import { formatISO } from './roster-data.js';
import { saveFailureMessage } from './claim-retry.js';
import { withClearedDays } from './admin-own-write.js';
/** @typedef {import('./roster-data.js').TeamMember} TeamMember */

/** "3 days left", "1 day left", "2 over" — a remaining figure as a reader says it. @param {number} n */
export function leftWords(n) {
    if (n < 0) return `${-n} over`;
    return `${n} day${n === 1 ? '' : 's'} left`;
}

/**
 * The panel's markup for the model `leaveYearChoices` returns. Pure, so the words and the disabled
 * states are tested without a page. Every value interpolated is a year or a date the model built.
 * @param {ReturnType<typeof leaveYearChoices>} groups
 * @param {{ busyDate?: string|null, unchecked?: boolean }} [opts]  `unchecked`: the clerks' figures are not
 *   known this visit, so the earlier year is closed as if full (header)
 * @returns {string}
 */
export function leaveYearPanelHtml(groups, { busyDate = null, unchecked = false } = {}) {
    return groups.map(g => {
        const prevLeft = /** @type {number} */ (g.positions[g.prev].remaining);
        const ownLeft  = /** @type {number} */ (g.positions[g.january].remaining);
        const note = !g.prevOpen
            // "these days stay on 2027's" was untrue of a day already moved to 2026, which the panel lists
            // too (external review of v26.55). True of every day listed: no MORE can go.
            ? `<p class="ly-note">${g.prev} has no days left, so no more days can be moved to ${g.prev}.</p>`
            : unchecked ? `<p class="ly-note">The allowance figures could not be checked yet, so no more days can be moved to ${g.prev} for now.</p>`
            : '';
        const rows = g.days.map(d => {
            const label = fmtPeriodDate(d.date);
            const busy = d.date === busyDate;
            const opt = (/** @type {number} */ y) => {
                const pressed = d.from === y;
                // The earlier year is closed while it has no room — but never to a day already on it.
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
 * Wire the panel. Returns `refresh`, which the page calls wherever the leave banner refreshes —
 * a member switch, a load landing, a save — so the two can never show different moments. The three
 * elements default to admin.html's own; the rest is injected, so this module loads in Node.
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
 * }} given  `allowance`: what the page knows of the clerks' figures (admin-override-store.js); omitted, they
 *   are taken as known, as a page that reads none behaves
 * @returns {{ refresh: () => void }}
 */
export function initLeaveYearPanel(given) {
    const byId = (/** @type {string} */ id) => /** @type {HTMLElement} */ (document.getElementById(id));
    const deps = {
        todayStr: () => formatISO(new Date()), failureMessage: saveFailureMessage, ...given,
        root: given.root ?? byId('alLeaveYear'), body: given.body ?? byId('alLeaveYearBody'),
        feedback: given.feedback ?? byId('alLeaveYearFeedback'),
    };
    /** @type {string|null} the day being saved — its two buttons stay disabled until it lands */
    let busyDate = null;
    /** @type {string|null} whose day that is: another member's panel drawn meanwhile disables nothing */
    let busyFor = null;
    /** @type {string|null} whose panel is drawn — a member switch clears the last save's line */
    let shownFor = null;

    /** @param {string} text @param {'success'|'error'|''} kind */
    function say(text, kind) {
        deps.feedback.textContent = text;
        deps.feedback.className = `feedback${kind ? ' ' + kind : ''}`;
    }

    /** Are the clerks' figures known this visit (header)? */
    const figuresKnown = () => !deps.allowance || deps.allowance.state() === 'loaded';
    /** The panel's model for `member` now, or none. @param {TeamMember|null|undefined} member */
    const groupsFor = (member) => ((leaveYearChoiceEnabled() && member && deps.hasAuthority(member.name))
        ? leaveYearChoices({ overrides: deps.getOverrides(), member, todayStr: deps.todayStr() })
        : []);

    /** @type {{ date: string, year: string }|null} the year button a keyboard user was on when the panel redrew */
    let keepFocus = null;

    function refresh() {
        const member = deps.getMember();
        const name = member?.name ?? null;
        if (name !== shownFor) { shownFor = name; say('', ''); keepFocus = null; }
        // A REDRAW KEEPS THE KEYBOARD'S PLACE (review, 21 Nov 2026). The panel is rebuilt whole, before
        // the save and again after it, which sent the focus of the year just pressed to <body>. It goes
        // back to that day's button once one is pressable again (both are disabled while it saves),
        // and only while nothing else has taken the focus in between.
        const active = /** @type {HTMLElement|null} */ (globalThis.document?.activeElement ?? null);
        if (active?.classList?.contains('leaveyear-opt') && deps.body.contains(active)) {
            keepFocus = { date: active.dataset.date || '', year: active.dataset.year || '' };
        } else if (active && active !== globalThis.document?.body) keepFocus = null;
        const groups = groupsFor(member);
        deps.root.hidden = groups.length === 0;
        deps.body.innerHTML = groups.length
            ? leaveYearPanelHtml(groups, { busyDate: busyFor === name ? busyDate : null, unchecked: !figuresKnown() }) : '';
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
        // The earlier year is the one recorded; the day's own year is the default, recorded as nothing.
        const leaveYear = year === Number(date.slice(0, 4)) ? null : year;
        busyDate = date;
        busyFor = member.name;
        say('Saving…', '');
        refresh();
        // THE LINE SAYS WHOSE DAY IT WAS when the panel now shows somebody else (review, Nov 2026): a
        // manager who picks another member while the save is out had "Saved — Mon 4 Jan …" drawn under
        // that member's panel, about a day that is not theirs.
        const whose = () => (deps.getMember()?.name === member.name ? '' : `${member.name}’s `);
        // A day moved BACK spends the earlier year's room: asked again on the clerks' figures, waited for (header).
        if (leaveYear !== null && deps.allowance) {
            await deps.allowance.whenReady();
            const group = groupsFor(member).find(g => g.prev === leaveYear && g.days.some(d => d.date === date));
            if (!figuresKnown() || !group?.prevOpen) {
                busyDate = busyFor = null;
                say(`${whose() ? `${whose()}${fmtPeriodDate(date)}: ` : ''}${figuresKnown()
                    ? `Not moved — ${leaveYear} has no days left.`
                    : `Not moved — the allowance figures could not be checked. Try again in a moment.`}`, 'error');
                refresh();
                return;
            }
        }
        try {
            // The save hands back the day when a change staged on it in Change a Shift was cleared (admin-own-write.js).
            const cleared = await deps.save({ memberName: member.name, date, leaveYear });
            busyDate = busyFor = null;
            say(withClearedDays(`Saved — ${whose()}${fmtPeriodDate(date)} now comes out of ${year}’s allowance.`, cleared || []), 'success');
            deps.onSaved();
        } catch (err) {
            busyDate = busyFor = null;
            console.error('[Admin] Leave-year save failed:', err);
            const who = whose();
            say(`${who ? `${who}${fmtPeriodDate(date)}: ` : ''}${deps.failureMessage(err)}`, 'error');
        }
        refresh();
    });

    return { refresh };
}
