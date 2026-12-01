// @ts-check
// overtime-phase.js — WHERE THE WEEK STANDS, in the member's terms, and the deadlines that decide it: which
// phase the week is in, what that phase is called (sentence, chip, tone) and the two deadlines.
// overtime-format.js formats ANSWERS; this formats TIME. Every name is imported from here directly (one door
// each).

import { formatWeekdayDate, londonDate } from './date-format.js';

/**
 * A deadline instant, in London wall-clock words: "Tue 18 Aug · 12:00".
 *
 * Formatted through `Intl` in Europe/London rather than the device's own zone, so a phone left on
 * holiday time still shows staff the deadline the roster office means.
 * @param {number} ms
 */
export function deadlineLabel(ms) {
    if (!ms) return '';
    // `londonDate` converts the instant to its London calendar date, then the app's own composer
    // spells it: no comma to strip ("Tue, 18 Aug" reads as a stray separator beside the app's "·"
    // dividers) and no month-abbreviation to trim. This used to format through `Intl` and then
    // `.replace(/\bSept\b/, 'Sep')`, because en-GB abbreviates September to FOUR letters and every
    // other month to three, so a column of deadlines came out ragged — "Tue 25 Aug" above
    // "Tue 1 Sept". The composer reads MONTH_ABB, so the ragged month cannot come back.
    // The weekday still leads: a deadline staff act on is named by its day of the week first.
    const d = formatWeekdayDate(londonDate(ms));
    const t = new Intl.DateTimeFormat('en-GB', {
        timeZone: 'Europe/London', hour: '2-digit', minute: '2-digit', hourCycle: 'h23',
    }).format(new Date(ms));
    return `${d} · ${t}`;
}


/**
 * The phase a window is in at `nowMs` — the client twin of `phaseFor` in functions/overtime-core.js
 * (overtime-parity.test.mjs holds the two together).
 *
 * The reviewer's horizon rows are built from stored milestones and carry no `phase`; only the
 * member's own state does. So the workspace derives it here, from the deadlines and the corrected
 * clock, rather than reading a field the overview never sent — without it every week read as open.
 * @param {{ initialDeadlineAt: number, finalDeadlineAt: number }} win
 * @param {number} nowMs
 * @returns {'INITIAL_OPEN'|'FINAL_OPEN'|'CLOSED'}
 */
export function phaseAt(win, nowMs) {
    if (nowMs >= win.finalDeadlineAt) return 'CLOSED';
    if (nowMs >= win.initialDeadlineAt) return 'FINAL_OPEN';
    return 'INITIAL_OPEN';
}

/**
 * Staff-facing copy for a submission phase. Calm and factual — never a countdown.
 * IT MAY NOT NAME A DOCUMENT THE MEMBER NEVER SEES: "the draft roster has been planned" was read, rightly, as
 * untrue — staff never receive the draft; "the roster" to them is the final one. So the lines describe the
 * MEMBER'S OWN POSITION:
 *   before the first deadline   answering now gets you counted from the start
 *   after it, before the final  you can still change it, and later is worse
 * "Planning has started" is safe (it defines the first deadline). This line names no date — the lines beneath
 * do; two lines naming the SAME Tuesday is how a member stops reading either.
 * @param {string} phase
 */
export function phaseCopy(phase) {
    if (phase === 'INITIAL_OPEN') return 'Open — answer now to be included when this week is planned';
    if (phase === 'FINAL_OPEN')   return 'Still open — planning has started, so a change now may not fit';
    return 'Closed';
}

/**
 * The phase as a CHIP — two words at most. STATE IS A BADGE, NOT A SENTENCE (owner, 15 Sep 2026: "it looks
 * wordy… perhaps it lacks the use of colour to break it up like admin") — the reviewer's horizon and the
 * member's form share one visual grammar. INITIAL_OPEN's sentence is already the ANSWERS DUE label and the ?
 * panel; FINAL_OPEN's IS a warning, so `deadlineLines` marks it `warn` and the head renders only prose so
 * marked. Asymmetric on purpose.
 * @param {string} phase
 * @returns {string}
 */
export function phaseChip(phase) {
    if (phase === 'INITIAL_OPEN') return 'Open';
    if (phase === 'FINAL_OPEN')   return 'Still open';
    return 'Closed';
}

/**
 * The phase as a TONE, in the horizon's vocabulary — `ok` / `warn` / `done` — so the member's week
 * band and the reviewer's week row colour the same state the same way. `bad` is deliberately not
 * reachable from a member's form: a missed week has no form to render.
 * @param {string} phase
 * @returns {'ok'|'warn'|'done'}
 */
export function phaseTone(phase) {
    if (phase === 'INITIAL_OPEN') return 'ok';
    if (phase === 'FINAL_OPEN')   return 'warn';
    return 'done';
}

/**
 * Every line the form head carries about time, in order.
 * THE DEADLINE THAT MATTERS WAS THE ONE NOT ON SCREEN: printing only the FINAL deadline let members conclude
 * they had until then — accepted, but after the week was planned: an answer accepted and too late to be used,
 * while everyone believes it worked. Both dates now show in arrival order, the live one first; after the
 * first deadline its line stays in the past tense ("answers were due"). No countdown, no named document
 * (phaseCopy).
 * A DATE NEEDS A NAME BESIDE IT, NOT A SENTENCE AROUND IT: each line carries `label` and `value` (rendered as
 * a `.field-eyebrow` over the value) as well as `text`, which is still exactly `label + ' ' + value`, so
 * every rule pinned against it holds. The phase sentence has no label and renders BELOW the dates, as their
 * caption.
 * A form OPENED after its first deadline names only the live one ("were due" for a date before it existed
 * says they missed something never asked). No `openedAt` (an older server) keeps the two-deadline head.
 * @param {string} phase
 * @param {number} initialDeadlineAt
 * @param {number} finalDeadlineAt
 * @param {number|null} [openedAt] when the form was created, if the server said
 * @returns {{ text: string, lead: boolean, label?: string, value?: string, warn?: boolean }[]} `lead` marks the date
 *   that is still to come — the one the member can still act on, which is the ONLY one worth
 *   emphasising. A line with no `label` is prose; one with a label is a named date.
 */
export function deadlineLines(phase, initialDeadlineAt, finalDeadlineAt, openedAt = null) {
    // One place builds all three, so `text` can never drift from the label and value it is made of.
    const dated = (/** @type {string} */ label, /** @type {number} */ at, /** @type {boolean} */ lead) => {
        const value = deadlineLabel(at);
        return { text: `${label} ${value}`, label, value, lead };
    };
    if (phase === 'CLOSED') {
        return [dated('Closed', finalDeadlineAt, false)];
    }
    // `warn` on the FINAL_OPEN sentence only: it is the one that is a warning rather than a
    // description, and the head renders prose only when it carries this flag (see phaseChip).
    if (phase === 'FINAL_OPEN' && openedAt && openedAt >= initialDeadlineAt) {
        return [
            dated('Answer by', finalDeadlineAt, true),
            { text: 'This form opened after the first deadline, so planning has already started.',
                lead: false, warn: true },
        ];
    }
    if (phase === 'FINAL_OPEN') {
        return [
            dated('Answers were due', initialDeadlineAt, false),
            dated('Changes close', finalDeadlineAt, true),
            { text: phaseCopy(phase), lead: false, warn: true },
        ];
    }
    return [
        dated('Answers due', initialDeadlineAt, true),
        dated('Changes close', finalDeadlineAt, false),
        { text: phaseCopy(phase), lead: false },
    ];
}

