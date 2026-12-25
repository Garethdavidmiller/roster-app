// @ts-check
// The "Other day" grammar (OTHER_DAYS.md): the value an `other` override stores, how it is read and written, and how
// such a day pays. Pure: no DOM, no Firestore.
//
// Import from override-utils.js, which RE-EXPORTS every name here; this module is where the grammar is CHANGED. It
// may not import override-utils.js back (a cycle: import-graph.test.mjs), which is why `isRestShift` lives here.

import { timePairError } from './clock-input.js';   // ONE time rule, with a Shift's

/**
 * A non-working rest day (RD or OFF).
 * @param {string} shift
 * @returns {boolean}
 */
export function isRestShift(shift) {
    return shift === 'RD' || shift === 'OFF';
}

// ── TRAINING / INDUCTION / ASSESSMENT (OTHER_DAYS.md) ──
// One override type ('other') whose value mirrors the roster's own language:
//
//   value := FLAVOUR [" RDW"] [" HH:MM-HH:MM"]
//   FLAVOUR := "TRG" | "IND" | "ASSESS" | "TEAM" | "UNION" | "MEET"
//
// " RDW" marks a rest day; the optional range is the ACTUAL hours, entered by the admin — or, for a MEETING only,
// printed on the roster ("10:00-14:00 MTG" imports as 'MEET 10:00-14:00'). The RECOGNITION grammar (OTHER_DAY_ALIASES
// and BARE_OTHER_DAY) has a deliberate CommonJS duplicate in functions/roster-other-days.js: if the grammar changes,
// update both.

/**
 * Per flavour: `badge` for the calendar cell, `full` for the day detail and aria. `hideBaseTime` suppresses the
 * base-shift time in the hours slot. @type {Record<string, { badge: string, full: string, hideBaseTime?: boolean }>}
 */
export const OTHER_FLAVOURS = {
    TRG:    { badge: 'Train',  full: 'Training'   },
    IND:    { badge: 'Ind',    full: 'Induction'  },
    ASSESS: { badge: 'Assess', full: 'Assessment' },
    TEAM:   { badge: 'Team',   full: 'Team Day'   },
    // Meetings and Union duties are not tied to the rostered shift time, so NO time shows unless one is entered or on
    // the roster; the others happen DURING your shift. Pay is unaffected. (Owner decision.)
    UNION:  { badge: 'Union',  full: 'Union',     hideBaseTime: true },
    MEET:   { badge: 'Meet',   full: 'Meeting',   hideBaseTime: true },
};

/**
 * Credited to an Other-family REST-DAY with no actual times: 8 hours, pre-filled for the member to correct (owner
 * decision). Single source — never inline 480.
 */
export const OTHER_RDW_DEFAULT_MINS = 480;

/**
 * Every flavour's full word, then Spare (its own type, but the same pill), for a "choose the type of Other day"
 * refusal.
 */
export const OTHER_DAY_KINDS = `${Object.values(OTHER_FLAVOURS).map(f => f.full).join(', ')} or Spare`;

/**
 * A time range no clock could refuse, letter for letter as firestore.rules bounds a stored shift (al-leave-compare.test.mjs
 * holds the two together). Here because this module may not import override-utils.js (above), whose `isTimeRange` is the
 * LOOSER test of what a page or a PDF may have written.
 */
export const CLOCK_RANGE = '([01][0-9]|2[0-3]):[0-5][0-9]-([01][0-9]|2[0-3]):[0-5][0-9]';

// `CLOCK_RANGE`, so an impossible time can never ride in. The flavours are DERIVED from OTHER_FLAVOURS: the composer
// accepts any of its keys, so a literal list here would let it write a value this regex rejects — unparseable,
// permanently.
const _OTHER_RE = new RegExp(
    `^(${Object.keys(OTHER_FLAVOURS).join('|')})( RDW)?( ${CLOCK_RANGE})?$`
);

/**
 * Is this an Other-family value (any flavour, with or without the RDW marker and times)?
 * @param {unknown} v
 * @returns {boolean}
 */
export function isOtherValue(v) {
    return typeof v === 'string' && _OTHER_RE.test(v);
}

/**
 * Parse an Other-family value into its parts, or null when it isn't one.
 * @param {unknown} v
 * @returns {{ flavour: 'TRG'|'IND'|'ASSESS'|'TEAM'|'UNION'|'MEET', rdw: boolean, time: string|null } | null}
 */
export function parseOtherValue(v) {
    if (typeof v !== 'string') return null;
    const m = v.match(_OTHER_RE);
    if (!m) return null;
    return {
        flavour: /** @type {'TRG'|'IND'|'ASSESS'|'TEAM'|'UNION'|'MEET'} */ (m[1]),
        rdw:     !!m[2],
        time:    m[3] ? m[3].trim() : null,
    };
}

/**
 * COMPOSE an Other-family value — the writer half of the grammar, next to `parseOtherValue` so the two cannot drift:
 * a compose bug writes bad data permanently.
 *
 * Returns `{ value }`, or `{ error }` with a bare, staff-facing sentence (the caller adds the date). Times are
 * OPTIONAL: both blank means "use the default hours", but a half-filled or malformed pair is an error, never a silent
 * drop.
 *
 * SPARE is deliberately NOT handled here: it shares the Admin pill but is its own override TYPE (`spare_shift`),
 * routed by the caller first.
 * @param {{ flavour?: string|null, rdwTicked?: boolean, baseIsRd?: boolean,
 *           start?: string, end?: string }} f
 *   `rdwTicked` is the row's RDW checkbox; `baseIsRd` (the day's BASE shift is a rest day) FORCES the marker: the
 *   display layers and the pay engine derive RDW-ness from the base anyway, so without it the stored value would lie.
 * @returns {{ value: string, error?: undefined } | { error: string, value?: undefined }}
 */
export function composeOtherValue(f) {
    const flavour = (f && f.flavour) || '';
    // An explicit choice, no silent Training default (owner decision): an induction would be saved as Training.
    if (!Object.prototype.hasOwnProperty.call(OTHER_FLAVOURS, flavour)) {
        return { error: `choose the type of Other day (${OTHER_DAY_KINDS})` };
    }
    const rdw = (f.rdwTicked || f.baseIsRd) ? ' RDW' : '';

    const s = (f.start || '').trim();
    const e = (f.end   || '').trim();
    let time = '';
    if (s || e) {
        if (!s || !e)                             return { error: 'fill in both times, or leave both blank to use the default hours' };
        const bad = timePairError(s, e);
        if (bad)                                  return { error: bad };
        time = ` ${s}-${e}`;
    }
    return { value: `${flavour}${rdw}${time}` };
}

/**
 * Minutes in an HH:MM-HH:MM range; overnight ranges wrap past midnight.
 * @param {string} time
 * @returns {number}
 */
function _shiftMins(time) {
    const [st, en] = time.split('-');
    const [sh, sm] = st.split(':').map(Number);
    const [eh, em] = en.split(':').map(Number);
    let mins = (eh * 60 + em) - (sh * 60 + sm);
    if (mins <= 0) mins += 24 * 60;
    return mins;
}

/**
 * How an Other-family day PAYS (OTHER_DAYS.md): the one place, for pay consumers only. Display shows the badge and
 * does NOT use this.
 *
 *   'rdw'     — a rest day: the " RDW" flag OR a rest-day base. Actual times when recorded, else the 8h default. All
 *   hours stay RDW — never split into OT.
 *   'timed'   — a rostered day with actual times: classified like a shift override (base cap, excess → overtime).
 *   'as-base' — a rostered day, no times: pays as the base shift, never less, even if the Other day runs short.
 *
 * @param {{ flavour: string, rdw: boolean, time: string|null }} parsed  from parseOtherValue()
 * @param {string} baseValue  the member's base roster shift for that date
 * @returns {{ mode: 'rdw', mins: number } | { mode: 'timed', time: string } | { mode: 'as-base' }}
 */
export function resolveOtherPay(parsed, baseValue) {
    const rdw = parsed.rdw || isRestShift(baseValue);
    if (rdw) return { mode: 'rdw', mins: parsed.time ? _shiftMins(parsed.time) : OTHER_RDW_DEFAULT_MINS };
    if (parsed.time) return { mode: 'timed', time: parsed.time };
    return { mode: 'as-base' };
}
