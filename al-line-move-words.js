// @ts-check
/**
 * al-line-move-words.js — every sentence of the "Booked leave on a new line" card (operations-line-move.js). Pure.
 * What a day IS is al-line-move.js's. Tests: al-line-move-words.test.mjs.
 *
 * The clerks' list is the one text that leaves the app: names and dates, and nothing about why anybody is off.
 */
import { formatWeekdayDate, parseISODate } from './date-format.js';
import { leftWords, dayLabel } from './al-leave-words.js';
import { andList } from './status-text.js';

/** @typedef {import('./al-line-move.js').LineMove} LineMove */
/** @typedef {import('./al-line-move-save.js').MoveRecord} MoveRecord */

/** @param {number} n @param {string} one @param {string} many */
const count = (n, one, many) => `${n} ${n === 1 ? one : many}`;
const days = (/** @type {number} */ n) => count(n, 'day', 'days');
/** "Name|2027-02-10" → the date. @param {string} key */
const dateOf = key => key.split('|')[1] ?? '';

export const MOVE_WORDS = Object.freeze({
    again: 'Check again',
    checking: 'Checking everybody’s booked leave…',
    saving: 'Saving…',
    undoing: 'Undoing…',
    offline: 'You’re offline, so the leave couldn’t be read. Reconnect and check again.',
    readFailed: 'The leave couldn’t be read, so nothing is shown. Check your connection and try again.',
    saveOffline: 'No connection to the server. Reconnect, then check again to see whether this was saved.',
    unsure: 'The server’s answer wasn’t clear. The list below shows what the app holds now.',
    recheckFailed: 'The leave couldn’t be read again, so the list below may be out of date. Check again before going on.',
    noName: 'Your name couldn’t be read, so nothing can be saved. Please sign out and back in.',
    mention: 'Nothing to change, but worth telling them',
    settled: 'Nothing to put right',
    done: 'Put right',
    undo: 'Undo',
    undoTitle: 'Undo this?',
    undoUnread: 'Not undone: the leave couldn’t be read first. Check your connection and try again.',
    undoNothing: 'Every one of those days has been changed since, so nothing was undone.',
    clerks: 'For the clerks’ workbook',
    clerksHow: 'The clerks keep their own sheet, so tell them about these days. Until they change it, their next leave file will disagree with the app.',
    copy: 'Copy the list',
    copied: 'Copied',
    copyFailed: 'Couldn’t copy. Select the list and copy it.',
    marked: 'Rest day on the new line, but this leave was recorded over a swapped or changed shift. If that swap still stands, leave it unticked and it stays leave.',
    giveBack: 'Give this day back',
    addDay: 'Add',
});

/** What the move does to days of one kind. Never what a day COSTS, but for `costs`: a Spare week uses at most four leave
 *  days, so a day added there can be free and one given back can return nothing (`allowanceWords` has the figure).
 *  @type {Record<'add'|'back'|'costs'|'held'|'beside'|'left', (n: number) => string>} */
export const KIND_WORDS = Object.freeze({
    add: n => `Works on the new line. ${n === 1 ? 'It becomes' : 'They become'} leave, so the holiday stays whole. If they booked this leave knowing the new line, ask them: untick a day they mean to work.`,
    left: n => `Already answered: left as ${n === 1 ? 'it is' : 'they are'}.`,
    back: n => (n === 1 ? 'Rest day on the new line, so the leave comes off it.' : 'Rest days on the new line, so the leave comes off them.'),
    costs: n => `This leave costs nothing on the old line and ${n === 1 ? 'a day' : days(n)} on the new one. Nothing changes here: let them know.`,
    held: n => `Works on the new line, but something else is recorded, so ${n === 1 ? 'it’s' : 'they’re'} left alone. Look at ${n === 1 ? 'it' : 'them'} in Admin.`,
    beside: n => `Works on the new line, next to the holiday. Not booked off: ask them whether they want ${n === 1 ? 'it' : 'them'}.`,
});
/** A tile's dates; `year` only where no holiday heading gives it. @param {string[]} dates @param {boolean} year */
export const tileDates = (dates, year) => andList(dates.map(d => formatWeekdayDate(parseISODate(d), year)));

/** Who is moving, before any check. @param {Array<{ name: string, from: string }>} moves @returns {string} */
export function movingWords(moves) {
    const starts = [...new Set(moves.map(m => m.from))].sort();
    const who = count(new Set(moves.map(m => m.name)).size, 'person', 'people');
    return starts.length === 1 ? `${who} on a new line from ${dayLabel(starts[0])}.`
        : `${who} on a new line, from ${andList(starts.map(dayLabel))}.`;
}

/** A row's name. @param {string} name @param {string|null} from the move's start day, where the person has two */
export const rowWords = (name, from) => (from ? `${name}, from ${dayLabel(from)}` : name);

/** The headline over the list. @param {number} look people with something to put right @param {number} all */
export const headline = (look, all) => (look === 0 ? `Nothing left to put right for ${all === 1 ? 'the person' : `the ${all} people`} moving.`
    : `${count(look, 'person has', 'people have')} leave to put right, out of ${all}.`);

/** A holiday's own heading. @param {{ start: string, end: string }} h */
export const holidayWords = h => (h.start === h.end ? dayLabel(h.start) : `${dayLabel(h.start)} to ${dayLabel(h.end)}`);

/** "12 days left", "2 days over allowance": never a minus (al-entitlement.js, OVER, NOT MINUS). @param {number} n */
const leftDays = n => (n < 0 ? `${days(-n)} over allowance` : `${days(n)} left`);
/** A person's allowance, one phrase a year: what is left once the button is pressed, and what it was where the new line
 *  or the button changes it. @param {LineMove} move @returns {string} */
export function allowanceWords(move) {
    const same = move.add.length || move.back.length ? ', no change' : '';
    return move.years.filter(y => y.before !== null && y.after !== null).map(({ year, before, after }) =>
        `${year}: ${leftDays(/** @type {number} */ (after))}${before === after ? same : `, was ${/** @type {number} */ (before) < 0 ? leftWords(/** @type {number} */ (before)) : before}`}`).join(' · ');
}

/** A person's pills. @param {LineMove} move @returns {Array<{ key: string, text: string }>} */
export function movePills(move) {
    const back = move.back.filter(d => !move.marked.includes(d)).length;
    const add = move.add.length + move.leaving.filter(d => !move.marked.includes(d)).length;   // unticking one changes the button, not what the move did
    const mention = move.held.length + move.beside.length + move.costs.length;
    return [
        { key: 'to-leave', n: add, text: `${days(add)} to add` },
        { key: 'to-rest', n: back, text: `${days(back)} to give back` },
        { key: 'rest-day', n: move.marked.length, text: `${days(move.marked.length)} to ask about` },
        { key: move.held.length ? 'rest-day' : 'mention', n: mention, text: `${days(mention)} to mention` },
    ].filter(p => p.n > 0).map(({ key, text }) => ({ key, text }));
}

/** What pressing the person's button does. Their name heads the block, so it is in the button's accessible name only. @param {LineMove} move @returns {string} */
export function saveWords(move) {
    const said = andList([move.add.length ? `add ${days(move.add.length)}` : '', move.back.length ? `give back ${days(move.back.length)}` : '',
        move.leaving.length ? `leave ${days(move.leaving.length)} as ${move.leaving.length === 1 ? 'it is' : 'they are'}` : ''].filter(Boolean));
    return said ? `${said[0].toUpperCase()}${said.slice(1)}` : 'Nothing to save';
}

/** What a confirmation did. @param {Pick<MoveRecord, 'added'|'removed'|'left'>} r @returns {string} */
const didWords = r => andList([r.added.length ? `${days(r.added.length)} added` : '', r.removed.length ? `${days(r.removed.length)} given back` : '',
    r.left?.length ? `${days(r.left.length)} left as ${r.left.length === 1 ? 'it is' : 'they are'}` : ''].filter(Boolean));
/** The receipt. @param {string} name @param {Pick<MoveRecord, 'added'|'removed'|'left'>} r */
export const savedWords = (name, r) => `Saved for ${name}: ${didWords(r)}.`;
/** A confirmation kept, by date and who. @param {MoveRecord} r @param {Date|null} at */
export const keptWords = (r, at) => `${at ? `${formatWeekdayDate(at, true)}, by` : 'By'} ${r.savedBy}: ${didWords(r)}.`;
/** What the Undo asks. @param {MoveRecord} r */
export const undoAsk = r => {
    const n = r.left?.length ?? 0, again = n ? ` The card asks again about the ${n === 1 ? 'day' : `${n} days`} left as ${n === 1 ? 'it is' : 'they are'}.` : '';
    if (!r.added.length && !r.removed.length) return `No leave changes for ${r.memberName}.${again}`;
    return `${r.memberName}’s leave goes back to how it was before: ${andList([r.added.length ? `${days(r.added.length)} of leave taken off` : '',
        r.removed.length ? `${days(r.removed.length)} put back` : ''].filter(Boolean))}. A day changed since is left alone.${again}`;
};

/** What the Undo did. @param {{ undone: string[], restored: string[], kept: string[] }} u @param {string} name
 *  @param {number} [left] days the undone confirmation had left as they were @returns {string[]} */
export function undoneWords({ undone, restored, kept }, name, left = 0) {
    const did = andList([undone.length ? `${days(undone.length)} of leave taken off` : '', restored.length ? `${days(restored.length)} put back` : '', left ? `${days(left)} to look at again` : ''].filter(Boolean));
    return [did ? `Undone for ${name}: ${did}.` : MOVE_WORDS.undoNothing,
        ...(did && kept.length ? [`Left alone, because it has changed since: ${andList(kept.map(k => dayLabel(dateOf(k))))}.`] : [])];
}

/** A person whose days changed under the check. @param {string} name @param {string[]} dates @returns {string} */
export const changedWords = (name, dates) => `Nothing was saved for ${name}. ${dates.length ? `${andList(dates.map(dayLabel))} changed` : 'A day changed'} after the check, so look at the list below again first.`;

/**
 * The clerks' list, as text to copy: each person's days to write in and take off, over every confirmation of theirs
 * that still stands.
 * @param {MoveRecord[]} records not undone @returns {string}
 */
export function clerksList(records) {
    /** @type {Map<string, { from: string, add: Set<string>, off: Set<string> }>} */ const people = new Map();
    // Oldest first, so a day added by one and given back by a later one ends where the later one left it.
    for (const r of [...records].reverse()) {
        const p = people.get(r.memberName) ?? { from: r.moveFrom, add: new Set(), off: new Set() };
        p.from = r.moveFrom;
        for (const d of r.added.map(dateOf)) if (!p.off.delete(d)) p.add.add(d);
        for (const d of r.removed.map(dateOf)) if (!p.add.delete(d)) p.off.add(d);
        people.set(r.memberName, p);
    }
    const line = (/** @type {string} */ lead, /** @type {Set<string>} */ set) => (set.size ? [`${lead}: ${[...set].sort().map(dayLabel).join(', ')}`] : []);
    return [...people].filter(([, p]) => p.add.size || p.off.size).sort(([a], [b]) => a.localeCompare(b))
        .map(([name, p]) => [`${name} (new line from ${dayLabel(p.from)})`, ...line('Write in', p.add), ...line('Take off', p.off)].join('\n')).join('\n\n');
}
