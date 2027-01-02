// @ts-check
/**
 * al-leave-words.js — every sentence the Annual Leave sheet card says (operations-al-sheet.js). Pure: the
 * comparison (al-leave-compare.js) decides each day, and this only says it.
 *
 * ── WRITTEN FOR THE PERSON ACTING ON IT ──
 * The reader is the admin with the clerks' sheet in one hand and Admin's Change a Shift in the other. So each day
 * says what the SHEET says, then what the APP SHOWS: what the Calendar draws (`drawn`), never a stored record no
 * surface draws. A difference is a fact about the records, never an instruction or one side being wrong: the
 * workbook is a quota grid and the app a leave record, and both can be right (AL_WORKBOOK.md §9).
 *
 * A day that needs a person's knowledge is asked about, because only the booker knows: "was it a swapped working
 * day?" (`swapQuestion`); "was it leave?" over an absence or a timed shift (`absenceQuestion`, `shiftQuestion`; owner
 * decision), saying "absence", never its reason; and "remove this leave?" of app-only leave recorded over a swapped or
 * changed day (the `replaced` verdict; owner decision), because that leave is the only record of the swap.
 *
 * The allowance is explained from each side's OWN parts, never from a rule restated here: the sheet's printed
 * figures, and the app's own note (`entitlementNote`).
 *
 * Calm, UK English, no exclamation marks (staff-copy.md); "the admin" is never named, because the reader is the admin.
 */
import { formatWeekdayDate, formatDayMonthYear, NO_DATE, parseISODate } from './date-format.js';
import { londonDayOf, paidByYearBefore } from './al-leave-file.js';
import { isTimeRange, parseOtherValue, OTHER_FLAVOURS } from './override-utils.js';
import { USE_A_LEAVE_DAY } from './admin-week-collect.js';
import { asksReload, andList } from './status-text.js';

/** "Tue 24 February 2026": always with the year, because the sheet runs into the next. @param {string} iso */
export const dayLabel = iso => formatWeekdayDate(parseISODate(iso), true);

/** @param {number} n @param {string} one @param {string} many */
const plural = (n, one, many) => (n === 1 ? one : many);
/**
 * What the SHEET says about a day.
 * @param {string} foundIn @param {string} kind
 * @returns {string}
 */
export function sheetWords(foundIn, kind) {
    if (kind === 'sunday-counted') return 'A plain name on a Sunday — the sheet counts it';
    switch (foundIn) {
    case 'grid': return 'In the grid';
    case 'grid-misspelt': return 'In the grid under another spelling — the sheet’s own total misses it';
    case 'column-e': return 'Over quota — dated in the note, not in the grid';
    case 'column-e-uncounted': return 'Dated in the over-quota note, but the count beside it is blank';
    case 'no-totals-row': return 'In the grid — the sheet has no totals row for them';
    case 'slot-comment': return 'Named in a comment on a closed (N/A) slot — the sheet’s own total doesn’t count it';
    case 'grid-tag': return 'A Sunday tag — the clerks mark the day, never as leave';
    default: return 'On the sheet';
    }
}

/** "06:00–14:00" for a worked time range, '' for anything else. @param {string|null|undefined} v */
const rangeWords = v => (isTimeRange(v) ? String(v).replace('-', '–') : '');

/** A pattern shift in words: 'a rest day', '06:00–14:00', or the code as it stands. @param {string} shift */
export function patternWords(shift) {
    if (shift === 'RD' || shift === 'OFF') return 'a rest day';
    if (shift === 'SPARE') return 'a Spare day';
    const range = rangeWords(shift);
    if (range) return range;
    // An Other day is the word the Calendar shows, never its code ("TRG" means nothing to most readers).
    const other = parseOtherValue(shift ?? '');
    if (other) {
        const t = rangeWords(other.time);
        return `${OTHER_FLAVOURS[other.flavour].full}${other.rdw ? ' (Rest Day Working)' : ''}${t ? ` ${t}` : ''}`;
    }
    return String(shift ?? '');
}

/**
 * What the Calendar draws on a day, in words: the pattern when no record is shown there, otherwise the drawn shift,
 * so an absence on a rest day reads as the rest day the Calendar shows.
 * @param {{ pattern: string, drawn: { shift: string, rdwTime: string, fromPattern: boolean, type: string|null } }} day
 * @returns {string}
 */
export function drawnWords(day) {
    const d = day.drawn;
    if (d.fromPattern) return `${patternWords(day.pattern)} on their pattern`;
    if (d.type === 'other') return 'an Other day (training, a meeting or similar)';
    if (d.shift === 'RD' || d.shift === 'OFF') return 'a rest day';
    if (d.shift === 'SPARE') return 'a Spare turn';
    if (d.shift === 'AL') return 'annual leave';
    if (d.shift === 'SICK') return 'an absence';
    if (d.shift === 'RDW') {
        const t = rangeWords(d.rdwTime);
        return `Rest Day Working (RDW)${t ? `, ${t}` : ''}`;
    }
    const t = rangeWords(d.shift);
    return t ? `a shift, ${t}` : 'a change of shift';
}

/**
 * What the APP has on a day, given the comparison's state for it. The day's question ends the line only where the
 * Save ASKS it, with its answers under the row, never where nothing on screen could answer it.
 * @param {{ state: string, pattern: string, sheetYear?: number, appYear?: number|null, swapQuestion?: boolean, absenceQuestion?: boolean,
 *           shiftQuestion?: boolean, drawn: { shift: string, rdwTime: string, fromPattern: boolean, type: string|null }
 *           }} day
 * @param {number} year the sheet's year
 * @param {boolean} [asked] this day is in the plan's `questions`, on a copy that can be saved (a check only says so
 *   instead: `ASKED_CHECK_ONLY`, `SWAP_CHECK_ONLY`)
 * @returns {string}
 */
export function appWords(day, year, asked = false) {
    switch (day.state) {
    case 'match': return day.appYear && day.appYear !== year ? `In the app as annual leave, from ${day.appYear}’s allowance` : 'In the app as annual leave';
    case 'spare-week': return 'In the app as annual leave — past the first 4 days of leave in this Spare week, so it costs nothing there';
    case 'not-in-app': return `Not in the app — ${patternWords(day.pattern)} on their pattern`;
    case 'rest-day': return `Not in the app — a rest day on their pattern${asked ? '. Was it a swapped working day?' : ''}`;
    case 'free-in-app': return day.swapQuestion
        ? `In the app, but on a rest day on their pattern, so it costs nothing there${asked ? '. Was it a swapped working day?' : ''}`
        // A working day in the pattern is named, or the line contradicts Admin's row (owner decision).
        : day.pattern && day.pattern !== 'RD' && day.pattern !== 'OFF'
            ? `In the app, but recorded over a rest day, so it costs nothing there — their pattern has ${patternWords(day.pattern)} that day`
            : 'In the app, but recorded over a rest day, so it costs nothing there';
    case 'other-year': return `In the app, but from ${day.appYear}’s allowance — the sheet has it as a ${day.sheetYear ?? year} day`;
    case 'carried': return `In the app from ${day.appYear}’s allowance — the sheet counts it in ${year} and carries a day forward from ${day.appYear} to pay for it`;
    case 'differs': return `The app shows ${drawnWords(day)} instead${(day.absenceQuestion || day.shiftQuestion) && asked ? '. Was it leave?' : ''}`;
    case 'worked': return `The app shows ${drawnWords(day)} — work, which an upload would never overwrite`;
    case 'before-start': return 'Before their start date in the app, which shows and counts nothing then';
    case 'sunday': return `The app shows ${drawnWords(day)} that Sunday`;
    default: return '';
    }
}

/** "3 left", "0 left", "1 over allowance", as the Admin banner says it. @param {number} n */
export const leftWords = n => (n < 0 ? `${-n} over allowance` : `${n} left`);

/** The per-person figures line. @param {import('./al-leave-compare.js').PersonComparison} p */
export function figuresLine(p) {
    const app = p.app.remaining === null ? 'App: no allowance on record' : `App: ${leftWords(p.app.remaining)}`;
    if (!p.sheet) return `Sheet: no totals row · ${app}`;
    const sheet = p.sheet.corrected !== p.sheet.remaining
        ? `Sheet: ${leftWords(p.sheet.remaining)} (corrected: ${leftWords(p.sheet.corrected)})`
        : `Sheet: ${leftWords(p.sheet.remaining)}`;
    return `${sheet} · ${app}`;
}

/**
 * Why the sheet's own figure is corrected: days its total misses, a Sunday it counts, and the owner's rulings on the
 * sheet's defects (al-leave-file.js → `rulings`). The figure can rise or fall, so the words assume neither.
 * @param {import('./al-leave-compare.js').PersonComparison} p @param {number} year the sheet's
 */
function correctionWords(p, year) {
    const count = (/** @type {(d: any) => boolean} */ f) => p.days.filter(f).length;
    const misspelt = count(d => d.foundIn === 'grid-misspelt');
    const blank = count(d => d.foundIn === 'column-e-uncounted');
    const sundays = count(d => d.kind === 'sunday-counted');
    const slots = count(d => d.foundIn === 'slot-comment' && !paidByYearBefore(d, year));
    /** @type {string[]} */ const parts = [];
    if (misspelt) parts.push(`its total misses ${misspelt} ${plural(misspelt, 'day', 'days')} under another spelling`);
    if (slots) parts.push(`it doesn’t count ${slots} ${plural(slots, 'day', 'days')} named only in a comment on a closed slot`);
    if (blank) parts.push(`${blank} ${plural(blank, 'day is', 'days are')} dated over quota with the count beside ${plural(blank, 'it', 'them')} left blank`);
    if (sundays) parts.push(`it counts ${sundays} ${plural(sundays, 'Sunday', 'Sundays')}, and a Sunday is never annual leave`);
    const s = /** @type {NonNullable<typeof p.sheet>} */ (p.sheet);
    const typed = s.typedUsed;
    if (typed && typed.typed !== typed.counted) {
        parts.push(`its Used is typed in as ${typed.typed} instead of being counted, and the grid holds ${typed.counted} ${plural(typed.counted, 'day', 'days')} under that name`);
    }
    const twice = s.doubleSlots ?? [];
    if (twice.length) {
        parts.push(`it counts ${twice.length} ${plural(twice.length, 'day', 'days')} twice, where the same name fills two slots on `
            + `${andList(twice.map(dayLabel))}, ${plural(twice.length, 'which is one day', 'each one day')} of leave`);
    }
    // A day its over-quota column dates that the grid already counts: taken off twice (`countedTwice`).
    const again = s.countedTwice ?? 0;
    if (again) parts.push(`its over-quota column counts ${again} ${plural(again, 'day', 'days')} the grid already counts, so ${plural(again, 'that day is', 'those days are')} taken off twice`);
    // In the Admin banner's words: a bare "-1" reads as a typo.
    return `Corrected, the sheet says ${leftWords(s.corrected)}, not ${leftWords(s.remaining)}: ${parts.join('; ')}.`;
}

/** "includes 1 day…" from "Includes 1 day…" — the app's own note, inside a sentence. @param {string} s */
const lowerFirst = s => s.charAt(0).toLowerCase() + s.slice(1);

/**
 * The lines that explain a person's figures beyond their days.
 * @param {import('./al-leave-compare.js').PersonComparison} p
 * @param {number} year the sheet's year
 * @param {{ canTick?: boolean }} [o] does “January leave” below hold a day that can be ticked? Not on a copy that cannot be saved, nor where last year has none left
 * @returns {string[]}
 */
export function personNotes(p, year, { canTick = true } = {}) {
    /** @type {string[]} */ const out = [];
    const s = p.sheet;
    if (s && s.corrected !== s.remaining) out.push(correctionWords(p, year));
    if (s && p.carried > 0) {
        out.push(`The sheet carries ${s.carriedForward} ${plural(s.carriedForward, 'day', 'days')} forward from ${year - 1}; `
            + `the app takes ${p.carried} January ${plural(p.carried, 'day', 'days')} from ${year - 1}’s allowance instead, `
            + 'marked as carried below.');
    }
    // Carried days the app holds no moved day for: which days they are, only the admin can say.
    const toPlace = s ? s.carriedForward - p.carried : 0;
    if (toPlace > 0) {
        const january = (/** @type {string} */ state) => p.days.some(d => d.kind === 'leave' && d.state === state && d.date.startsWith(`${year}-01-`));
        const how = january('not-in-app') ? (canTick ? ' If they are January days, tick them under “January leave” below.' : '')
            : january('match') ? ` If they are January days the app already has, move them on the Admin page, under “Which year’s allowance”.` : '';
        out.push(`The sheet carries ${toPlace} ${plural(toPlace, 'day', 'days')} forward from ${year - 1}, but not which ${plural(toPlace, 'day it pays for', 'days they pay for')}.${how}`);
    }
    if (s && p.allowanceDiffers) {
        const forward = s.carriedForward - p.carried;
        /** @type {string[]} */ const parts = [];
        if (forward) parts.push(`plus ${forward} carried forward`);
        if (s.joinerReduction) parts.push(`less ${s.joinerReduction} for starting part way through the year`);
        out.push(`The sheet allows ${forward + s.allowance - s.joinerReduction}${parts.length ? ` (${s.allowance}, ${parts.join(', ')})` : ''}, `
            + `and the app ${p.app.entitlement}${p.app.note ? ` (${lowerFirst(p.app.note)})` : ''}.`);
    }
    if (s && s.undated > 0) out.push(`The sheet deducts ${s.undated} more ${plural(s.undated, 'day', 'days')} over quota with no date, so ${plural(s.undated, 'it cannot', 'they cannot')} be checked against the app.`);
    if (s && p.counts.figures > 0) out.push(`The sheet says ${leftWords(s.corrected)} and the app ${leftWords(/** @type {number} */ (p.app.remaining))}, and nothing on the sheet shows why.`);
    if (p.otherRows > 0) {
        // A row carrying a different number of days forward is said, never resolved: only the clerks can say.
        const differs = (p.otherCarry ?? []).map(c => ` ${p.otherRows === 1 ? 'The other' : 'Another'} carries ${c} `
            + `${plural(c, 'day', 'days')} forward from ${year - 1}, and this one ${s?.carriedForward ?? 0}: only the clerks can say which is right.`);
        out.push(`The sheet lists them on ${p.otherRows + 1} rows; this uses the one with their days.${differs.join('')}`);
    }
    return out;
}

/** The short chips on a person's row: only what needs a look. */
const CHIP_WORDS = /** @type {Record<string, (n: number) => string>} */ ({
    'not-in-app': n => `${n} not in the app`,
    'rest-day': n => `${n} ${plural(n, 'rest day', 'rest days')} to ask about`,
    'rest-settled': n => `${n} ${plural(n, 'rest day', 'rest days')}, nothing recorded`,
    'free-in-app': n => `${n} ${plural(n, 'costs', 'cost')} nothing in the app`,
    'other-year': n => `${n} from another year’s allowance`,
    'differs': n => `${n} ${plural(n, 'differs', 'differ')}`,
    'worked': n => `${n} with work recorded`,
    'before-start': n => `${n} before their start date`,
    'app-only': n => `${n} only in the app`,
    'beyond': n => `${n} after the sheet ends`,
    'undated': n => `${n} undated over quota`,
    'figures': () => 'figures differ',
});

/**
 * A person's chips. An allowance that differs gets one, first: a person can need a look for that alone.
 * A REST DAY IS "TO ASK ABOUT" ONLY WHILE ITS QUESTION STANDS: answered, or never asked because the app took the day away since an earlier Save, it
 * still differs, and is said as its answer says it: one to be added is a day not in the app yet. The comparison cannot know which, so the plan's own
 * lists are handed in (2 Jan 2027).
 * @param {Record<string, number>} counts @param {boolean} [allowanceDiffers] @param {{ toAsk: number, toAdd: number }} [rest] of the rest days
 * @returns {Array<{ key: string, text: string }>}
 */
export function chipsFor(counts, allowanceDiffers = false, { toAsk, toAdd } = { toAsk: counts['rest-day'] ?? 0, toAdd: 0 }) {
    /** @type {Record<string, number>} */ const split = { ...counts, 'not-in-app': (counts['not-in-app'] ?? 0) + toAdd, 'rest-day': toAsk,
        'rest-settled': (counts['rest-day'] ?? 0) - toAsk - toAdd };
    const out = allowanceDiffers ? [{ key: 'allowance', text: 'allowance differs' }] : [];
    return [...out, ...Object.entries(CHIP_WORDS)
        .filter(([k]) => (split[k] ?? 0) > 0)
        .map(([k, words]) => ({ key: k, text: words(split[k]) }))];
}

/** The summary's lines, one per kind of difference found anywhere. */
const TOTAL_WORDS = /** @type {Record<string, [string, string]>} */ ({
    'not-in-app': ['day of leave on the sheet is not in the app', 'days of leave on the sheet are not in the app'],
    'rest-day': ['day of leave falls on a rest day — was it a swapped working day?', 'days of leave fall on rest days — were they swapped working days?'],
    'free-in-app': ['day of leave is in the app on a rest day, costing nothing', 'days of leave are in the app on rest days, costing nothing'],
    'other-year': ['day of leave comes out of a different year’s allowance in the app', 'days of leave come out of a different year’s allowance in the app'],
    'differs': ['day has a shift, an absence or a rest day in the app instead', 'days have a shift, an absence or a rest day in the app instead'],
    'worked': ['day has work recorded in the app', 'days have work recorded in the app'],
    'before-start': ['day of leave on the sheet comes before a start date in the app', 'days of leave on the sheet come before a start date in the app'],
    'app-only': ['day of leave is in the app and not on the sheet', 'days of leave are in the app and not on the sheet'],
    // Explained, not a difference to chase, but the sheet may charge it, so the clerks are told.
    'spare-week': ['day of leave is past the first 4 days of leave in a Spare week, so it costs nothing in the app', 'days of leave are past the first 4 days of leave in a Spare week, so they cost nothing in the app'],
    'beyond': ['day of leave after the sheet’s last date comes out of this year’s allowance in the app', 'days of leave after the sheet’s last date come out of this year’s allowance in the app'],
    'undated': ['day over quota is on the sheet with no date, so it cannot be checked', 'days over quota are on the sheet with no date, so they cannot be checked'],
    'figures': ['person’s figures differ with nothing on the sheet to show why', 'people’s figures differ with nothing on the sheet to show why'],
});

/**
 * The summary's lines, each keyed as its chips are, so the card can colour them alike.
 * @param {Record<string, number>} totals @param {number} [allowances] how many people's allowance differs
 * @returns {Array<{ key: string, text: string }>}
 */
export function totalsEntries(totals, allowances = 0) {
    const out = allowances > 0
        ? [{ key: 'allowance', text: `${allowances} ${allowances === 1 ? 'person’s allowance differs' : 'people’s allowances differ'} between the sheet and the app` }]
        : [];
    return [...out, ...Object.entries(TOTAL_WORDS)
        .filter(([k]) => (totals[k] ?? 0) > 0)
        .map(([k, [one, many]]) => ({ key: k, text: `${totals[k]} ${totals[k] === 1 ? one : many}` }))];
}

/** Why a person is not compared. @param {string} reason */
export function reasonWords(reason) {
    switch (reason) {
    case 'leaver': return 'no longer on the roster';
    case 'manager': return 'a manager — the app keeps no leave figures for managers';
    case 'no-allowance': return 'no leave allowance on record in the app for this year';
    case 'not-in-app': return 'not in the app';
    case 'since': return 'left out when this file was made — a new leave file would include them';
    default: return 'not compared';
    }
}

/** The card's fixed lines and headings. */
export const CARD_WORDS = Object.freeze({
    checking: 'Checking the file and reading the app’s records…',
    unreadable: 'That file couldn’t be read. Choose it again.',
    offline: 'You’re offline, so the app’s own records can’t be read, and a check against this device’s copy could call leave missing that isn’t. Try again with a connection.',
    readFailed: 'The app’s records couldn’t be read. Check your connection and try again.',
    failed: 'The check stopped part way. Nothing was saved. Try again, and if it happens again, make a fresh leave file.',
    notByClerk: 'Somebody other than the clerks saved the sheet last, so its date may say less about when the leave was checked.',
    ageUnknown: 'So the card can’t tell how old the copy is. Ask the clerks for a fresh copy before relying on what follows.',
    needsALook: 'Needs a look',
    agree: 'Agree with the app',
    notCompared: 'On the sheet, not compared',
    absent: 'In the app, not on the sheet',
    appOnlyHead: 'Leave in the app that the sheet does not have',
    beyondDay: 'After the sheet’s last date, so the sheet cannot show it',
    noDays: 'No days on the sheet for them this year.',
    checkOnly: 'This is a check only: nothing has been saved. To change a day, use Change a Shift on the Admin page.',
});

/**
 * Whether a Save takes away a day of leave the sheet lacks, and if not, why not: one line per verdict
 * (al-leave-compare.js → "App-only leave"; owner decision). `replaced` is the question the Save asks of that day.
 */
/** @type {Readonly<Record<string, string>>} */
export const REMOVAL_WORDS = Object.freeze({
    remove: 'The Save removes it once you confirm this person.',
    newer: 'Kept: it was recorded or changed after the clerks saved this copy, so the sheet may not have it yet.',
    replaced: 'Remove this leave? It was recorded over a swapped or changed day, so the day goes back to what the roster has for it.',
    'other-year': 'Kept: it comes out of another year’s allowance, so that year’s sheet is the one to check it against.',
    'roster-week': 'Not removed yet: the weekly roster put it there, and that week isn’t over, so the next roster upload could put it back. A Save removes it once the week has been worked.',
    'no-totals': 'Kept: this person has no totals row on the sheet, so leave over the depot quota has nowhere to be recorded there, and this could be such a day.',
    undated: 'Kept: this person’s sheet has over-quota days with no dates, so this could be one of them.',
});

/** The `roster-week` verdict of a day that falls to `replaced` once its week is worked (`afterWeek`): after the
 *  week a Save asks before removing it. */
export const ROSTER_WEEK_ASKED = 'Not removed yet: the weekly roster put it there, and that week isn’t over, so the next roster upload could put it back. '
    + 'It was recorded over a swapped or changed day, so once the week has been worked a Save asks before removing it.';

/**
 * The line under a day of leave the sheet lacks. On a card that cannot be saved it promises no Save and asks nothing.
 * @param {{ removal: string, afterWeek?: string|null }} a an app-only day (al-leave-compare.js)
 * @param {{ checkOnly?: boolean }} [o]
 * @returns {string}
 */
export function removalNote(a, { checkOnly = false } = {}) {
    if (checkOnly && a.removal === 'remove') return REMOVAL_CHECK_ONLY;
    if (checkOnly && a.removal === 'replaced') return REPLACED_CHECK_ONLY;
    if (a.removal === 'roster-week' && a.afterWeek === 'replaced') return ROSTER_WEEK_ASKED;
    return REMOVAL_WORDS[a.removal] ?? '';
}

/** The `remove` verdict on a card that cannot be saved: it must not promise a Save will happen. */
export const REMOVAL_CHECK_ONLY = 'Not on the sheet, so a Save would remove it, but this copy can’t be saved.';

/** Sheet leave over a shift or an absence on a card that cannot be saved: no question, since no answer could be. */
export const ASKED_CHECK_ONLY = 'A Save would ask whether this was leave, but this copy can’t be saved. To change the day now, use Change a Shift on the Admin page.';

/** The same, for sheet leave on a rest day. */
export const SWAP_CHECK_ONLY = 'A Save would ask whether this was a swapped working day, but this copy can’t be saved. To book it now, use the Admin page.';

/** Sheet leave over a record made after the clerks saved their copy (`newerRecord`): not asked. */
export const NEWER_NOT_ASKED = 'Not asked: it was recorded or changed after the clerks saved this copy, so the sheet may not know of it. To change the day, use Change a Shift on the Admin page.';

/** The `replaced` verdict on a card that cannot be saved: no question. */
export const REPLACED_CHECK_ONLY = 'Not on the sheet, but recorded over a swapped or changed day, so a Save would ask before removing it. This copy can’t be saved.';

/** The heading over leave the app takes from this year after the sheet ends. @param {number} year */
export const beyondHeadWords = year => `Leave after the sheet ends that comes out of ${year}’s allowance in the app`;

/** The status line once a check is done. @param {number} n people compared */
export const checkedWords = n => `Checked ${n} ${n === 1 ? 'person' : 'people'} against the app. Nothing was saved.`;

/** The summary's headline. @param {number} look people needing a look @param {number} people people compared */
export function overallWords(look, people) {
    if (people === 0) return 'Nobody on the sheet could be compared with the app.';
    if (people === 1) return look ? 'The one person compared needs a look.' : 'The one person compared agrees with the app.';
    if (look) return `${look} of ${people} people ${look === 1 ? 'needs' : 'need'} a look.`;
    return `All ${people} agree with the app.`;
}

/** The warning under an old copy. @param {number} maxAge */
export const oldWords = maxAge => `That is more than ${maxAge} days old. Ask the clerks for a fresh copy before relying on what follows.`;

/** Sunday tags nobody could be tied to. @param {number} n */
export const unplacedWords = n => `${n} Sunday ${n === 1 ? 'tag' : 'tags'} on the sheet couldn’t be tied to anybody the app holds.`;

/** A day of leave only the app holds. @param {number|null} chargedTo the year whose allowance it costs; null when it costs nothing */
export const appOnlyWords = chargedTo => (chargedTo === null ? 'Costs nothing in the app' : `Costs a day of ${chargedTo}’s allowance in the app`);

/** The fold holding a person's other days. @param {number} n */
export const moreDaysWords = n => (n === 1
    ? '1 more day on the sheet that agrees, or that the app cannot hold'
    : `${n} more days on the sheet that agree, or that the app cannot hold`);

/** A line under "On the sheet, not compared". @param {{ name: string, reason: string }} n */
export const notComparedWords = n => `${n.name} — ${reasonWords(n.reason)}`;

/** "6 November 2026" from an ISO instant or a server stamp. @param {any} at */
const dateOf = at => {
    // The London day, as the clerks and the admin live it. An invalid Date would throw in toISOString.
    const day = londonDayOf(at instanceof Date ? (Number.isNaN(at.getTime()) ? '' : at.toISOString()) : String(at));
    return day ? formatDayMonthYear(parseISODate(day)) : NO_DATE;
};

/**
 * How old the clerks' copy is, with the warning when past the limit. A file with no save time is valid (the workbook
 * may have none) and is `unknown`, never "too old"; so is one saved on a day still to come (`saveRefusal`).
 * @param {{ saved: string|null, ageDays: number|null, maxAge: number }} a  `saved` is the ISO instant
 * @returns {{ line: string, old: boolean, unknown: boolean }}
 */
export function ageWords({ saved, ageDays, maxAge }) {
    if (!saved || ageDays === null) return { line: 'This file does not say when the clerks last saved the sheet.', old: false, unknown: true };
    const when = dateOf(saved);
    if (ageDays < 0) return { line: `This file says the clerks last saved the sheet on ${when}, which is still to come, so a computer’s clock may be wrong.`, old: false, unknown: true };
    const ago = ageDays === 0 ? 'today' : ageDays === 1 ? 'yesterday' : `${ageDays} days ago`;
    return { line: `The clerks last saved this sheet on ${when} (${ago}). Anything booked since then shows as only in the app.`,
             old: ageDays > maxAge, unknown: false };
}

// ── THE SAVE ──
// What the Save says (operations-al-save.js). The answer that records leave on a rest day IS the week grid's own
// “Use a leave day” (`USE_A_LEAVE_DAY`), so it reads the same everywhere. A refusal says why and what to do; nothing
// says the admin is wrong, nor anything about a colleague but that a day changed.

/** The Save's fixed lines. */
export const SAVE_WORDS = Object.freeze({
    swapped: USE_A_LEAVE_DAY,
    free: 'Rest day — nothing recorded',
    // "Was it leave?" over an absence (al-leave-plan.js → ABSENCE_ANSWERS).
    leave: 'Yes, leave — uses a leave day',
    absence: 'No, keep the absence',
    // …and over a shift (SHIFT_ANSWERS): "Yes" is `leave` above.
    keepShift: 'No, keep the shift',
    // "Remove this leave?" over a swapped or changed day (REPLACED_ANSWERS).
    removeReplaced: 'Yes, remove it',
    keepReplaced: 'No, keep it',
    intro: 'Only the people you confirm are saved. For each of them, leave on the sheet that the app is missing is added, leave in the app that the sheet doesn’t have is removed, and an allowance that differs is set to the sheet’s figure, where the line about it says so. Each day is checked again as it is written, and a day somebody has changed since this check is left as it is.',
    removedSince: 'Removed in the app since this sheet was last saved here, so the Save will not put it back. If it should be there, add it in Admin.',
    // A day an earlier Save brought into line that now holds a shift or an absence.
    changedSince: 'Changed in the app since this sheet was last saved here, so the Save will not write over it. If it should be leave, use Change a Shift on the Admin page.',
    // Every question is answered and no answer writes anything.
    nothingToSave: 'Nothing to save: every day asked about is kept as answered',
    undoAlreadyDone: 'This Save had already been undone, so nothing was changed.',
    nothingForSave: 'Nothing here is for the Save: a day that differs another way is changed in Admin, with Change a Shift.',
    confirmFirst: 'Confirm a person to save',
    // Only what the Save cannot do: `intro` says who is saved.
    saveable: 'A day that differs another way is changed in Admin, with Change a Shift.',
    logsUnreadable: 'The record of earlier Saves couldn’t be read, so this file can’t be saved. Check again with a connection.',
    noName: 'You need to be signed in as yourself to save, so this file can’t be saved here.',
    offlineNow: 'You’re offline. Save again with a connection.',
    lost: 'The connection was lost, so the Save stopped. Check again when you’re back online: whatever was saved shows as already right, and saving again finishes it.',
    failed: 'The Save stopped part way. Check again to see what was saved, then save again to finish it.',
    // It stopped at no part, so there is nothing to finish.
    failedBeforeSending: 'The Save couldn’t send anything, so nothing was saved. Try again; if it happens again, reload the page.',
    // Save pressed on a later day than the check, when this copy can no longer be saved.
    dayChanged: 'Nothing was saved. This check was made on an earlier day, and this copy can’t be saved today, so it has been checked again below.',
    unreadAfter: 'The app’s records couldn’t be read after the Save, so it isn’t recorded yet. Check again with a connection to see what was saved and record it.',
    recorded: 'This Save is recorded, so it can be undone.',
    recordedUndoLater: 'This Save is recorded. Its Undo shows once the record of earlier Saves can be read: check again with a connection.',
    notRecorded: 'This Save couldn’t be recorded, so it can’t be undone here. What it saved is in the app.',
    notRecordedYet: 'This Save isn’t recorded yet, so it can’t be undone until it is. Check again with a connection to record it.',
    nowRecorded: 'The earlier Save is now recorded, so it can be undone.',
    undo: 'Undo this Save',
    undoUnmarked: 'This Save can’t be undone here. It was made before the app marked the days a Save adds, so a day changed since can’t be told apart from one it added. To take a day back, change it in Admin.',
    undoing: 'Undoing the Save…',
    undoStopped: 'The Undo stopped part way. Select Undo again to finish it: what it has already taken back counts as taken back.',
    undoNothing: 'Nothing was taken back: every day it added has changed since.',
    undoNothingRemoved: 'Nothing was put back: every day it removed has changed since.',
    undoNothingEither: 'Nothing was undone: every day it added or removed has changed since.',
    undoAllGone: 'There was nothing left to take back: every day it added is already gone.',
    undoNothingLeft: 'Nothing was taken back: each day it added has changed since, or is already gone.',
    undoNothingLeftBoth: 'Nothing was undone: each day it added or removed has changed since, or is already gone.',
    notStarted: asksReload('The Save couldn’t start, so nothing was saved. Reload the page, then check again and save.'),
    undoNotStarted: asksReload('The Undo couldn’t start, so nothing was taken back. Reload the page and select Undo again.'),
    undoOffline: 'You’re offline, so nothing was taken back. Select Undo again with a connection.',
    undoUnread: 'The app’s records couldn’t be read, so nothing was taken back. Check your connection and select Undo again.',
    recheckFailed: 'The check after it stopped part way. Check again to see what the app now holds.',
    // A title and a line: untitled, the dialog's accessible name would be the whole sentence.
    clearTitle: 'Clear the check?',
    clearAsk: 'Your answers, and the people you have confirmed, go with it.',
});

/**
 * The words of a person's January days (al-leave-plan.js → `januaryDays`). What last year is left on is said again when
 * no more can move, so a greyed box is explained.
 * @param {{ prev: number, dates: string[], moved: string[], left: number|null, open: boolean }} j
 */
export const januaryWords = j => ({
    head: `January leave — ${j.moved.length} of ${j.dates.length} from ${j.prev}’s allowance`,
    how: `Each day comes out of ${j.prev + 1}’s allowance. Tick a day that ${j.prev} is paying for.`,
    left: j.left === null ? `The app has no allowance on record for ${j.prev}.`
        : `${j.moved.length ? `After this Save, ${j.prev}` : `${j.prev}`} has ${leftWords(j.left)} in the app${!j.open && j.moved.length < j.dates.length ? ', so no more days can come out of it' : ''}.`,
});

/** The question over a rest day. @param {string} date */
export const questionWords = date => `Was ${dayLabel(date)} a swapped working day?`;

/** The question over sheet leave the app holds as an absence. @param {string} date */
export const absenceQuestionWords = date => `The app shows an absence on ${dayLabel(date)}. Was it leave?`;

/** The question over sheet leave the app holds as a shift. @param {string} date */
export const shiftQuestionWords = date => `The app shows a shift on ${dayLabel(date)}. Was it leave?`;

/** The question over app-only leave recorded over a swapped or changed day. @param {string} date */
export const replacedQuestionWords = date => `Remove the leave on ${dayLabel(date)}? It was recorded over a swapped or changed day.`;

/** " over an absence" / ", 1 of them over an absence and 1 over a shift": how many of `add` days are.
 * @param {number} add @param {number} absences @param {number} [shifts] */
const overAbsenceWords = (add, absences, shifts = 0) => {
    const kinds = [absences ? [absences, plural(absences, 'an absence', 'absences')] : null,
        shifts ? [shifts, plural(shifts, 'a shift', 'shifts')] : null].filter(k => k !== null);
    if (!kinds.length) return '';
    if (kinds.length === 1 && kinds[0][0] === add) return ` over ${kinds[0][1]}`;
    return `, ${kinds.map(([n, w], i) => `${n}${i ? '' : ' of them'} over ${w}`).join(' and ')}`;
};

/** How many of `remove` days were recorded over a swapped or changed day. @param {number} remove @param {number} over */
const overSwapWords = (remove, over) => (!over ? ''
    : over === remove ? `, recorded over ${plural(over, 'a swapped or changed day', 'swapped or changed days')}`
    : `, ${over} of them recorded over ${plural(over, 'a swapped or changed day', 'swapped or changed days')}`);

/**
 * What a person's confirmation does.
 * @param {{ name: string, add: number, swap: number, remove?: number, overAbsence?: number, overShift?: number, overSwap?: number,
 *           allowance?: { next: number, app: number }|null, fromLast?: { days: number, year: number }|null }} a
 *   `swap`: booked days a swap now makes count; `fromLast`: of `add`, the January days last year's allowance pays for;
 *   `overAbsence` and `overShift`: of `add`; `overSwap`: of `remove`; `allowance`: the sheet's figure and the app's
 */
export function confirmWords({ name, add, swap, remove = 0, overAbsence = 0, overShift = 0, overSwap = 0, allowance = null, fromLast = null }) {
    const parts = [
        add ? `add ${add} ${plural(add, 'day', 'days')} of leave${overAbsenceWords(add, overAbsence, overShift)}`
            + (fromLast ? ` (${fromLast.days === add ? '' : `${fromLast.days} `}from ${fromLast.year}’s allowance)` : '') : '',
        swap ? `count ${swap} booked rest ${plural(swap, 'day', 'days')} as swapped` : '',
        remove ? `remove ${remove} ${plural(remove, 'day', 'days')} of leave the sheet doesn’t have${overSwapWords(remove, overSwap)}` : '',
        allowance ? `set the allowance to ${allowance.next} (the app has ${allowance.app})` : '',
    ].filter(Boolean);
    const what = parts.length > 1 ? `${parts.slice(0, -1).join(', ')}, and ${parts[parts.length - 1]}` : parts[0] ?? '';
    return `${what.charAt(0).toUpperCase()}${what.slice(1)} for ${name}`;
}

/** The person's figures once the Save is done. @param {import('./al-leave-compare.js').PersonComparison} p */
export const afterWords = p => `After this Save — ${figuresLine(p)}`;

/** What the Save leaves different, in the chips' own words. @param {Array<{ text: string }>} chips */
export const stillDiffersWords = chips => `Still different after it: ${chips.map(c => c.text).join(' · ')}`;

/**
 * Days not yet answered, which the Save leaves alone.
 * @param {number} n every question still to answer @param {number} [absences] of them, over an absence
 * @param {number} [swaps] of them, app-only leave recorded over a swapped or changed day
 * @param {number} [shifts] of them, over a shift
 */
export const unansweredWords = (n, absences = 0, swaps = 0, shifts = 0) => {
    const what = absences === 0 && swaps === 0 && shifts === 0 ? plural(n, 'rest day above is', 'rest days above are')
        : absences === n ? plural(n, 'day above shown as an absence is', 'days above shown as an absence are')
        : shifts === n ? plural(n, 'day above shown as a shift is', 'days above shown as a shift are')
        : swaps === n ? plural(n, 'day of leave above recorded over a swapped or changed day is', 'days of leave above recorded over swapped or changed days are')
        : 'days above are';
    return `${n} ${what} still to answer, and won’t be saved until ${plural(n, 'it is', 'they are')}.`;
};

/** The Save button. @param {{ days: number, people: number, allowances?: number }} t
 * @param {boolean} [settled] nothing left to confirm or answer: every answer kept its day */
export const saveButtonWords = (t, settled = false) => {
    const n = t.allowances ?? 0;
    const what = [t.days > 0 ? `${t.days} ${plural(t.days, 'day', 'days')}` : '', n > 0 ? `${n} ${plural(n, 'allowance', 'allowances')}` : '']
        .filter(Boolean).join(' and ');
    return what ? `Save ${what} for ${t.people} ${plural(t.people, 'person', 'people')}`
        : settled ? SAVE_WORDS.nothingToSave : SAVE_WORDS.confirmFirst;
};

/**
 * What a person's allowance is, where it differs from the sheet's (al-leave-compare.js → `allowanceSet`; owner
 * decision): the sheet's figure and why, in the sheet's own parts, then what a Save does with it.
 * @param {import('./al-leave-compare.js').AllowanceSet} a @param {{ checkOnly?: boolean }} [o]
 * @returns {string}
 */
export function allowanceSetWords(a, { checkOnly = false } = {}) {
    const why = a.reason === 'lieu' ? ` (${a.sheet - a.lieu} and ${a.lieu} ${plural(a.lieu, 'day', 'days')} in lieu for bank holidays worked)`
        : a.reason === 'joiner' ? ' (for starting part way through the year)' : '';
    const said = `The sheet’s ${a.year} allowance is ${a.sheet}${why}, and the app’s ${a.app}.`;
    if (a.blocked === 'boxing-day') {
        return `${said} A Save won’t set it: the app adds a day in lieu for working Boxing Day to this allowance itself, `
            + 'and the sheet’s figure may already hold it. Ask the clerks which it is.';
    }
    if (a.blocked === 'range') return `${said} A Save won’t set it: the app can’t hold that figure for ${a.year}.`;
    if (checkOnly) return `${said} A Save would set the app’s to the sheet’s, but this copy can’t be saved.`;
    return `${said} When you confirm below, the Save sets the app’s figure to the sheet’s.`;
}

/**
 * A person's days answered "No", so nothing is written, named under their row BEFORE a Save: with no day to confirm
 * there is no box, and the receipt names only people a Save wrote for. A day answered "Rest day" that already holds
 * leave (`leftFreeHeld`) is never said to stay a rest day: the Calendar shows leave there.
 * @param {{ leftFree?: string[], leftFreeHeld?: string[], keptAbsence?: string[], keptShift?: string[], keptReplaced?: string[] }} a
 * @returns {string} '' when there are none
 */
export function answeredNoWords({ leftFree = [], leftFreeHeld = [], keptAbsence = [], keptShift = [], keptReplaced = [] }) {
    const list = (/** @type {string[]} */ ds) => ds.map(dayLabel).join(', ');
    const held = new Set(leftFreeHeld);
    const rest = leftFree.filter(d => !held.has(d));
    const heldDays = leftFree.filter(d => held.has(d));
    const parts = [
        rest.length ? `${list(rest)} ${plural(rest.length, 'stays a rest day', 'stay rest days')}` : '',
        heldDays.length ? `the leave on ${list(heldDays)} stays, costing nothing` : '',
        keptAbsence.length ? `${list(keptAbsence)} ${plural(keptAbsence.length, 'stays an absence', 'stay absences')}` : '',
        keptShift.length ? `${list(keptShift)} ${plural(keptShift.length, 'stays a shift', 'stay shifts')}` : '',
        keptReplaced.length ? `the leave on ${list(keptReplaced)} stays` : '',
    ].filter(Boolean);
    if (!parts.length) return '';
    const n = leftFree.length + keptAbsence.length + keptShift.length + keptReplaced.length;
    return `As answered, nothing will be written for ${plural(n, 'this day', 'these days')}: ${parts.join('; ')}.`;
}

/**
 * While the Save runs: the days written so far or, for one that sets only allowances, how many (never "0 of 0 days").
 * @param {number} done @param {number} total days @param {number} [allowances]
 */
export const savingWords = (done, total, allowances = 0) => (total === 0 && allowances > 0
    ? `Saving… ${allowances} ${plural(allowances, 'allowance', 'allowances')}`
    : `Saving… ${done} of ${total} ${plural(total, 'day', 'days')}`);


/**
 * Why this file cannot be saved (al-leave-plan.js → `saveRefusal`), with what to do instead.
 * @param {'age-unknown'|'too-old'|'older-copy'|'old-year'} code
 * @param {{ maxAge: number, year?: number, newest?: { clerksLastSaved: string, savedAt?: any }|null }} a `savedAt` as a Date
 */
export function refusalWords(code, { maxAge, year, newest = null }) {
    const fresh = 'Ask the clerks for a fresh copy and make a new leave file.';
    if (code === 'age-unknown') return `It isn’t clear when the clerks last saved this sheet, so it can’t be saved. ${fresh}`;
    if (code === 'too-old') return `This copy is more than ${maxAge} days old, so it can’t be saved. ${fresh}`;
    if (code === 'old-year') return `${year ? `This is the ${year} sheet` : 'This is an earlier year’s sheet'}. Only this year’s sheet and last year’s can be saved here, so this one is a check only.`;
    const when = newest?.savedAt instanceof Date ? ` on ${dateOf(newest.savedAt)}` : '';
    return `A newer copy of this sheet, saved by the clerks on ${newest ? dateOf(newest.clerksLastSaved) : 'a later date'}, was saved here${when}. `
        + 'This copy is older, so it can’t be saved: it could put back leave cancelled since.';
}

/**
 * What the receipt's first line counts: the days a Save landed, how many were removals, and for how many PEOPLE with a
 * day among them. An allowance-only change has its own line, so it never adds to "2 people".
 * @param {{ plans: Array<{ name: string, writes: Array<{ kind: string, date: string }> }>, saved: Map<string, string[]> }} a
 * @returns {{ days: number, people: number, removed: number }}
 */
export function savedCounts({ plans, saved }) {
    let days = 0, people = 0, removed = 0;
    for (const [name, dates] of saved) {
        if (!dates.length) continue;
        // A removed day is never also an added one, since it is not on the sheet.
        const removes = new Set((plans.find(p => p.name === name)?.writes ?? []).filter(w => w.kind === 'remove').map(w => w.date));
        days += dates.length;
        people++;
        removed += dates.filter(d => removes.has(d)).length;
    }
    return { days, people, removed };
}

/**
 * The receipt's first lines: what was saved, and for whom nothing was; then the allowances set and refused (owner
 * decision). `unsure`: writes may have landed and the server could not be read since, so "Nothing was saved" would be
 * a guess. A refused person is refused whole, unless the read after shows some of their days landed anyway
 * (`landedFor`: a part whose answer was lost, re-run after a colleague's change).
 * @param {{ days: number, people: number, refused: Map<string, string[]>, unsure?: boolean,
 *           landedFor?: Set<string>, removed?: number,
 *           allowances?: { set: Array<{ name: string, year: number, next: number, app: number }>, refused: string[] }
 *   }} a `removed`: how many of `days` were leave taken away
 * @returns {string[]}
 */
export function receiptWords({ days, people, refused, unsure = false, landedFor = new Set(), removed = 0, allowances = { set: [], refused: [] } }) {
    /** @type {string[]} */ const out = [];
    const forWhom = `for ${people} ${plural(people, 'person', 'people')}`;
    if (days && removed === days) out.push(`Removed ${days} ${plural(days, 'day', 'days')} of leave ${forWhom}.`);
    else if (days) out.push(`Saved ${days} ${plural(days, 'day', 'days')} ${forWhom}${removed ? `, ${removed} of them removed` : ''}.`);
    for (const [name, dates] of refused) {
        const list = dates.map(dayLabel).join(', ');
        out.push(landedFor.has(name)
            ? `Some of ${name}’s days were saved, but ${list} changed after the check and ${plural(dates.length, 'was', 'were')} left as `
              + `${plural(dates.length, 'it is', 'they are')}. Look at them again below.`
            : `Nothing was saved for ${name}: ${list} changed after the check. Their answers are kept; look at them again below.`);
    }
    for (const a of allowances.set) out.push(`Set ${a.name}’s ${a.year} allowance to ${a.next}, the sheet’s figure (the app had ${a.app}).`);
    for (const name of allowances.refused) {
        out.push(`${name}’s allowance wasn’t set: it changed after the check. Look at it again below.`);
    }
    if (!out.length && !unsure) out.push('Nothing was saved.');
    return out;
}

/** Green only when all of it was saved; orange when some was; red when none was. @param {number} landed @param {number} refused
 *  @param {string|null} stopped @returns {'ok'|'warn'|'err'} */
const receiptTone = (landed, refused, stopped) => (!refused && !stopped ? 'ok' : landed ? 'warn' : 'err');

/**
 * Everything a Save's receipt says once it has run (operations-al-save.js → `runSave`), from what landed.
 * READ BACK WHOLE, IT DID NOT STOP PART WAY: when the read after shows every chosen person's days and allowance landed
 * (or refused), the stop is not reported.
 * A SAVE THAT SENT NOTHING SAYS SO ONCE: a stop line that itself says nothing was saved stands alone, and one that
 * failed before sending never says "part way".
 * @param {{ plans: import('./al-leave-plan.js').PersonPlan[], saved: Map<string, string[]>, setNames: string[],
 *           refused: Map<string, string[]>, allowancesRefused: string[],
 *           stopped: null|'offline'|'unconfirmed'|'failed'|'not-started', partial: boolean, readBack: boolean,
 *           sentNothing: boolean, unconfirmedLine?: string|null, logLines?: string[] }} a
 *   `saved`: each person's days that landed (read back, or as confirmed when the read failed); `setNames`: the people
 *   whose allowance was set, the same way; `readBack`: the records were read after the Save;
 *   `unconfirmedLine`: what claim-retry.js says of an unconfirmed write, or null
 * @returns {{ lines: string[], tone: 'ok'|'warn'|'err' }}  `warn`: some of it was saved and some was not
 */
export function saveReceipt({ plans, saved, setNames, refused, allowancesRefused, stopped: why, partial, readBack, sentNothing,
    unconfirmedLine = null, logLines = [] }) {
    const finished = readBack && plans.every(p => refused.has(p.name) || ((saved.get(p.name)?.length ?? 0) === p.writes.length
        && (!p.allowance || setNames.includes(p.name) || allowancesRefused.includes(p.name))));
    const stopped = finished ? null : why;
    const failed = sentNothing ? SAVE_WORDS.failedBeforeSending : SAVE_WORDS.failed;
    const stopLine = stopped === 'offline' ? (saved.size || partial ? SAVE_WORDS.lost : SAVE_WORDS.offlineNow)
        : stopped === 'unconfirmed' ? unconfirmedLine ?? failed
        : stopped === 'not-started' ? SAVE_WORDS.notStarted
        : stopped === 'failed' ? failed : null;
    const tone = receiptTone(saved.size + setNames.length, refused.size + allowancesRefused.length, stopped);
    if (sentNothing && (stopLine === SAVE_WORDS.notStarted || stopLine === SAVE_WORDS.failedBeforeSending)) return { lines: [stopLine], tone };
    const { days, people, removed } = savedCounts({ plans, saved });
    const allowances = { refused: allowancesRefused, set: plans.flatMap(p => (p.allowance && setNames.includes(p.name)
        ? [{ name: p.name, year: p.allowance.year, next: p.allowance.next, app: p.allowance.app }] : [])) };
    const lines = receiptWords({ days, people, refused, unsure: !readBack && partial, landedFor: new Set(saved.keys()), removed, allowances });
    if (stopLine) lines.push(stopLine);
    // The days left as answered, for each person the Save reached.
    const reached = plans.filter(p => saved.get(p.name)?.length || setNames.includes(p.name));
    for (const p of reached) {
        const held = new Set(p.leftFreeHeld ?? []);
        if (p.leftFree.length) lines.push(leftFreeWords(p.name, p.leftFree.map(date => ({ date, held: held.has(date) }))));
    }
    for (const p of reached) if (p.keptAbsence.length) lines.push(keptAbsenceWords(p.name, p.keptAbsence));
    for (const p of reached) if (p.keptShift.length) lines.push(keptShiftWords(p.name, p.keptShift));
    for (const p of reached) if (p.keptReplaced.length) lines.push(keptReplacedWords(p.name, p.keptReplaced));
    lines.push(...logLines);
    return { lines, tone };
}

/**
 * The days a Save left as rest days, as answered. Named, like the three lists below: a Save may not do nothing
 * silently. A day that already held leave says so, because the Calendar still shows it.
 * @param {string} name @param {Array<{ date: string, held: boolean }>} days
 */
export function leftFreeWords(name, days) {
    const line = `For ${name}, ${days.map(d => dayLabel(d.date)).join(', ')} ${plural(days.length, 'was left as a rest day', 'were left as rest days')}, `
        + 'as answered: nothing was written.';
    const held = days.filter(d => d.held).map(d => dayLabel(d.date));
    return held.length ? `${line} The leave already recorded on ${held.join(', ')} was left as it is.` : line;
}

/** Answered "No, keep the absence". @param {string} name @param {string[]} dates */
export const keptAbsenceWords = (name, dates) => `For ${name}, ${dates.map(dayLabel).join(', ')} `
    + `${plural(dates.length, 'was left as an absence', 'were left as absences')}, as answered: nothing was written.`;

/** Answered "No, keep the shift". @param {string} name @param {string[]} dates */
export const keptShiftWords = (name, dates) => `For ${name}, ${dates.map(dayLabel).join(', ')} `
    + `${plural(dates.length, 'was left as a shift', 'were left as shifts')}, as answered: nothing was written.`;

/** App-only leave over a swapped or changed day, answered "No, keep it". @param {string} name @param {string[]} dates */
export const keptReplacedWords = (name, dates) => `For ${name}, the leave on ${dates.map(dayLabel).join(', ')} `
    + 'was kept, as answered: nothing was removed.';

/**
 * The Save whose Undo the summary offers: the last of this year's sheet or, when a later Save changed no leave
 * (`latest` false), the last one that did, never called the last Save.
 * @param {{ savedAt: Date|null, savedBy: string, added: number, removed?: number, allowances?: number, latest?: boolean }} a
 */
export const lastSaveWords = ({ savedAt, savedBy, added, removed = 0, allowances = 0, latest = true }) => {
    const on = savedAt ? ` on ${dateOf(savedAt)}` : '';
    const did = [added ? `adding ${added} ${plural(added, 'day', 'days')} of leave` : '',
        removed ? `removing ${removed} ${plural(removed, 'day', 'days')}` : '',
        allowances ? `setting ${allowances} ${plural(allowances, 'allowance', 'allowances')}` : ''].filter(Boolean).join(' and ');
    return latest ? `This sheet was last saved here${on} by ${savedBy}, ${did}.`
        : `The last Save here that changed leave was${on} by ${savedBy}, ${did}. Later Saves changed none.`;
};

/**
 * The Undo's question.
 * @param {number} n days the Save added @param {number} [r] days it removed
 * @param {number} [a] of the `n`, over an absence, which the Undo puts back @param {number} [s] and over a shift
 * @param {number} [al] allowances it set
 */
export const undoConfirmWords = (n, r = 0, a = 0, s = 0, al = 0) => {
    const kinds = [a ? [a, plural(a, 'absence', 'absences')] : null, s ? [s, plural(s, 'shift', 'shifts')] : null].filter(k => k !== null);
    const under = !n || !kinds.length ? ''
        : kinds.length === 1 && kinds[0][0] === n ? `, putting back the ${kinds[0][1]} under ${plural(n, 'it', 'them')}`
        : `, putting back ${kinds.map(([c, w]) => `the ${w} under ${c} of them`).join(' and ')}`;
    const days = [n ? `takes back the ${n} ${plural(n, 'day', 'days')} of leave the Save added${under}` : '',
        r ? `puts back the ${r} ${plural(r, 'day', 'days')} ${n ? 'it' : 'of leave the Save'} removed` : ''].filter(Boolean).join(under ? ', and ' : ' and ');
    const allow = al ? `puts back the ${al} ${plural(al, 'allowance', 'allowances')} ${n || r ? 'it' : 'the Save'} set to what ${plural(al, 'it was', 'they were')}` : '';
    const what = days && allow ? `${days}, and ${allow}` : days || allow;
    return `This ${what} — except any that somebody has changed since.`;
};

/** "C. Specimen, Tue 3 March 2026" for a "Name|date" key. @param {string} key */
const keyWords = key => { const [name, date] = key.split('|'); return `${name}, ${dayLabel(date)}`; };

/**
 * What an Undo did.
 * @param {{ removed: string[], kept: string[], gone: string[], restored?: string[], reabsent?: string[], reshifted?: string[],
 *           did?: 'added'|'removed'|'both'|'allowances', allowancesBack?: Array<{ name: string, year: number, old: number|null }>,
 *           allowancesKept?: Array<{ name: string, year: number }> }} r
  *   `reabsent`: the added days put back as the absence the Save's leave replaced; `reshifted`: as the shift;
  *   `did`: what the Save itself did, so an Undo that changed nothing names the right days
  * @returns {string[]}
  */
export function undoneWords({ removed, kept, gone, restored = [], reabsent = [], reshifted = [], did = 'added', allowancesBack = [], allowancesKept = [] }) {
    /** @type {string[]} */ const out = [];
    if (removed.length) out.push(`Took back ${removed.length} ${plural(removed.length, 'day', 'days')} of leave.`);
    if (reabsent.length) out.push(`Took back ${reabsent.length} ${plural(reabsent.length, 'day', 'days')} of leave the Save wrote over an absence, and put the ${plural(reabsent.length, 'absence', 'absences')} back.`);
    if (reshifted.length) out.push(`Took back ${reshifted.length} ${plural(reshifted.length, 'day', 'days')} of leave the Save wrote over a shift, and put the ${plural(reshifted.length, 'shift', 'shifts')} back.`);
    if (restored.length) out.push(`Put back ${restored.length} ${plural(restored.length, 'day', 'days')} of leave the Save had removed.`);
    for (const a of allowancesBack) {
        out.push(a.old === null ? `Put ${a.name}’s ${a.year} allowance back to the app’s own figure.`
            : `Put ${a.name}’s ${a.year} allowance back to ${a.old}.`);
    }
    // Said by what the Save DID: a day kept may be one it removed, not only one it added.
    if (!removed.length && !restored.length && !reabsent.length && !reshifted.length && did !== 'allowances') out.push(!gone.length ? { added: SAVE_WORDS.undoNothing, removed: SAVE_WORDS.undoNothingRemoved, both: SAVE_WORDS.undoNothingEither }[did]
        : did === 'added' ? (!kept.length ? SAVE_WORDS.undoAllGone : SAVE_WORDS.undoNothingLeft)
        : did === 'both' ? SAVE_WORDS.undoNothingLeftBoth : SAVE_WORDS.undoNothingRemoved);
    for (const a of allowancesKept) {
        out.push(`${a.name}’s ${a.year} allowance was kept, because it has changed since.`);
    }
    if (kept.length) out.push(`${kept.length} ${plural(kept.length, 'day was', 'days were')} kept, because ${plural(kept.length, 'it has', 'they have')} changed since: ${kept.map(keyWords).join('; ')}.`);
    if (gone.length && (removed.length || restored.length || reabsent.length || reshifted.length || kept.length)) out.push(`${gone.length} ${plural(gone.length, 'day was', 'days were')} already gone.`);
    return out;
}
