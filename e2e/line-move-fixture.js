// @ts-check
/**
 * line-move-fixture.js — three INVENTED colleagues moving to a new line, and the leave they have booked, for the "Booked
 * leave on a new line" card (operations-line-move.js). The lines are the main link's own, found by what each person needs,
 * so a change to the link cannot quietly empty the test; the clock is fixed, so the days are the same every run.
 */
import { CONFIG, getBaseShift } from '../roster-data.js';
import { formatISO, isSunday, parseISODate } from '../date-format.js';
import { isRestShift } from '../override-utils.js';
import { lineMoveFor } from '../al-line-move.js';

/** The day it is on the page: a Monday, four weeks and more before the move. In 2030, past every move the real roster holds: a
 *  colleague really moving (everybody, onto the new CEA link) would be on the card too. */
export const MOVE_TODAY = '2030-01-28', MOVE_FROM = '2030-03-03';
const add = (/** @type {string} */ iso, /** @type {number} */ n) => { const d = parseISODate(iso); return formatISO(new Date(d.getFullYear(), d.getMonth(), d.getDate() + n)); };
const works = (/** @type {any} */ m, /** @type {string} */ d) => !isSunday(d) && !isRestShift(getBaseShift(m, parseISODate(d)));

/** Everything a test needs: the roster rows as source, the leave records, and what each person's check should find. */
export function lineMoveFixture() {
    const weeks = CONFIG.MAIN_ROSTER_WEEKS;
    /** @param {string} name @param {number} was @param {number} now @returns {any} */
    const member = (name, was, now) => ({ name, role: 'CEA', rosterType: 'main', currentWeek: was, bilingualContract: false,
        rosterChanges: [{ from: parseISODate(MOVE_FROM), rosterType: 'main', currentWeek: now }] });
    let stamp = Date.parse('2029-11-01T10:00:00Z');
    /** @param {string} name @param {string} date @param {Record<string, unknown>} [more] */
    const leave = (name, date, more = {}) => ({ id: `${name.replace(/\W+/g, '_')}_${date}`, memberName: name, date, type: 'annual_leave', value: 'AL',
        note: '', source: 'manual', changedBy: name, createdAt: ++stamp, ...more });
    /** The first line pair and fortnight whose move `fits`. @param {string} name @param {(m: any, mon: string) => any[]} book @param {(move: any) => boolean} fits */
    const find = (name, book, fits) => {
        for (let was = 1; was <= weeks; was++) for (let now = 1; now <= weeks; now++) {
            const m = member(name, was, now), before = { ...m, rosterChanges: [] };
            const records = book(before, '2030-03-11');
            if (!records.length) continue;
            const move = lineMoveFor({ member: m, change: m.rosterChanges[0], records, todayStr: MOVE_TODAY });
            if (fits(move)) return { member: m, records, move };
        }
        throw new Error(`line-move-fixture: no line fits ${name}`);
    };
    const week = (/** @type {any} */ m, /** @type {string} */ mon) => Array.from({ length: 13 }, (_, i) => add(mon, i)).filter(d => works(m, d)).map(d => leave(m.name, d));
    const both = find('A. Holidaymaker', week, mv => mv.add.length === 2 && mv.back.length === 2 && mv.beside.length > 0);
    const swapped = find('B. Swapper', (m, mon) => [0, 1, 2].map(i => add(mon, i)).filter(d => !works(m, d)).slice(0, 1).map(d => leave(m.name, d, { replacedType: 'shift' })),
        mv => mv.marked.length === 1 && !mv.add.length);
    const settled = find('C. Settled', (m, mon) => week(m, mon).slice(0, 1), mv => !mv.add.length && !mv.back.length && !mv.beside.length);
    const people = { both, swapped, settled };
    const rows = Object.values(people).map(({ member: m }) => `{ name: ${JSON.stringify(m.name)}, role: 'CEA', rosterType: 'main', currentWeek: ${m.currentWeek}, `
        + `rosterChanges: [{ from: new Date(2030, 2, 3), rosterType: 'main', currentWeek: ${m.rosterChanges[0].currentWeek} }] }`);
    return { ...people, rows, records: Object.values(people).flatMap(p => p.records) };
}
