// @lane hygiene
/**
 * calendar-legend.test.mjs — A KEY TO A GRID THAT IS NOT THERE.
 * Run with: node scripts/run-tests.mjs test/calendar-legend.test.mjs
 *
 * ORGANISED BY WHAT A WRONG ANSWER COSTS.
 *   1. SPEAKING FOR A MONTH WE HAVE NOT GOT. The only one that says something untrue: the legend is derived from the BASE
 *      roster, so it can describe a month confidently while the grid beside it is withheld. `'stale'` is deliberately on
 *      the showing side: a cached month IS a grid, and a grid gets its key.
 *   2. A SYMBOL WITH NO EXPLANATION. The item rules are pinned in the direction that matters: present ⇒ shown.
 *   3. STANDING DOWN IS NOT HIDING. Team View owns the legend element while it is active. Writing `none` and writing
 *      NOTHING look identical today, so a collapse of the two would surface only the day Team View wants a legend.
 *
 * The Easter month is taken from the app's REAL `computeEaster`, not a literal, so the case tracks
 * whatever the app actually believes rather than asserting a date twice. March Easters (2024, 2027)
 * are exercised explicitly: "Easter is in April" is right about three years in four.
 */

import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

import { legendVisibility, legendShown, onDispatcherRosterIn, createLegend } from '../calendar-legend.js';
import { resolveMemberRoster } from '../roster-data.js';
import { computeEaster } from '../special-days.js';
import { domFrom, installDom } from './fake-dom.mjs';

/** Every conditional item the legend owns, so a case can assert the whole shape. */
const ROW_TWO = ['legend-spare', 'legend-rdw', 'legend-al', 'legend-sick', 'legend-other'];

const at = (/** @type {any} */ over = {}) => legendVisibility({
    types: new Set(),
    isDispatcher: false,
    displayMonth: 0,
    easterMonth: 3,
    ...over,
});

// 1. SPEAKING FOR A MONTH WE HAVE NOT GOT

describe('speaking for a month we have not got', () => {
    test('a withheld month hides the legend; a CACHED month keeps its key; an authoritative month renders', () => {
        for (const v of ['loading', 'unavailable']) assert.equal(legendShown(v, false), 'hide', `a month withheld (${v}) hides the legend`);
        assert.equal(legendShown('stale', false), 'render', 'a CACHED month keeps its key — stale is not withheld');
        assert.equal(legendShown('render', false), 'render', 'an authoritative month renders');
    });

    test('a FIRST RUN hides it — the grid is a prompt, and the key would be the default member\'s', () => {
        for (const v of ['render', 'stale']) assert.equal(legendShown(v, false, true), 'hide', `${v} on a first run`);
        // Team View still owns the element on a first run — stand-down, not hide.
        assert.equal(legendShown('render', true, true), 'stand-down');
    });

    test('anything the rule does not recognise HIDES', () => {
        for (const v of ['', 'pending', 'error', 'unknown']) {
            assert.equal(legendShown(v, false), 'hide', `${v} must not render`);
        }
    });
});

// 2. A SYMBOL WITH NO EXPLANATION

describe('a symbol with no explanation', () => {
    test('each row-2 item shows exactly when its type is in the month', () => {
        const TYPE = { 'legend-spare': 'SPARE', 'legend-rdw': 'RDW', 'legend-al': 'AL', 'legend-sick': 'SICK', 'legend-other': 'OTHER' };
        for (const id of ROW_TWO) {
            const on = at({ types: new Set([TYPE[id]]) });
            assert.equal(on[id], true, `${id} must show when ${TYPE[id]} is present`);
            // And the others must NOT — otherwise "shows when present" passes on a rule that
            // shows everything.
            for (const other of ROW_TWO) {
                if (other !== id) assert.equal(on[other], false, `${other} must stay hidden`);
            }
        }
    });

    test('row 2 shows when ANY of its five does, and hides only when none do', () => {
        // Rule 1 in the module header: the row is their container. A sixth item added to the row
        // and not to this test would leave the row collapsed over a key that is present.
        assert.equal(at({ types: new Set() })['legend-row-2'], false);
        for (const t of ['SPARE', 'RDW', 'AL', 'SICK', 'OTHER']) {
            assert.equal(at({ types: new Set([t]) })['legend-row-2'], true, `${t} alone must open row 2`);
        }
    });

    test('a Dispatcher\'s month keeps the Night key; anybody else\'s has it only with a night in it', () => {
        assert.equal(at({ isDispatcher: true })['legend-night'], true);
        assert.equal(at({ isDispatcher: false })['legend-night'], false);
    });

    test('a night in the month shows the Night key whatever the grade, and it is not one of row 2\'s', () => {
        const on = at({ types: new Set(['NIGHT']), isDispatcher: false });
        assert.equal(on['legend-night'], true);
        assert.equal(on['legend-row-2'], false, 'Night has its own place in the key');
    });

    test('a scheduled roster move decides the Night key month by month, through the REAL resolver', () => {
        const mover = { name: 'Fixture', rosterType: 'main', currentWeek: 1,
            rosterChanges: [{ from: new Date(2026, 6, 31), rosterType: 'dispatcher', currentWeek: 1 }] };
        assert.equal(onDispatcherRosterIn(mover, 2026, 5, resolveMemberRoster), false, 'June: still on main');
        assert.equal(onDispatcherRosterIn(mover, 2026, 6, resolveMemberRoster), true, 'July: moves on its last day');
        assert.equal(onDispatcherRosterIn(mover, 2026, 7, resolveMemberRoster), true, 'August: on Dispatch');
        const leaver = { name: 'Fixture', rosterType: 'dispatcher', currentWeek: 1,
            rosterChanges: [{ from: new Date(2026, 0, 1), rosterType: 'main', currentWeek: 1 }] };
        assert.equal(onDispatcherRosterIn(leaver, 2026, 2, resolveMemberRoster), false,
            'a move AWAY from Dispatch must take the key down');
        assert.equal(onDispatcherRosterIn(null, 2026, 2, resolveMemberRoster), false);
    });

    test('Christmas is December and only December', () => {
        for (let m = 0; m < 12; m++) {
            assert.equal(at({ displayMonth: m })['legend-christmas'], m === 11, `month ${m}`);
        }
    });

    test('Easter follows the YEAR, including the years it falls in March', () => {
        for (const year of [2024, 2025, 2026, 2027, 2028]) {
            const easterMonth = computeEaster(year).getMonth();
            assert.equal(at({ displayMonth: easterMonth, easterMonth })['legend-easter'], true,
                `${year}: Easter month ${easterMonth} must show the key`);
            const otherMonth = easterMonth === 3 ? 2 : 3;
            assert.equal(at({ displayMonth: otherMonth, easterMonth })['legend-easter'], false,
                `${year}: month ${otherMonth} must not`);
        }
        const months = [2024, 2025, 2026, 2027, 2028].map(y => computeEaster(y).getMonth());
        assert.ok(months.includes(2), `no March Easter in the sample (${months.join(',')}) — widen it`);
    });
});

// 3. STANDING DOWN IS NOT HIDING

describe('standing down is not hiding', () => {
    test('Team View gets stand-down whatever the month says', () => {
        for (const v of ['render', 'stale', 'loading', 'unavailable', 'anything']) {
            assert.equal(legendShown(v, true), 'stand-down', `${v} in Team View`);
        }
    });
});

// 4. THE WIRING — driven through `update`, the function every navigation path calls.
describe('createLegend().update — the page is told what the rules decide', () => {
    // index.html's own legend, drawn in a real DOM (test/fake-dom.mjs), so every id the module writes is the page's.
    const HTML = readFileSync(new URL('../index.html', import.meta.url), 'utf8');
    const start = HTML.indexOf('<div class="legend" id="calendarLegend"');
    const LEGEND = HTML.slice(start, HTML.indexOf('</div>', HTML.indexOf('id="legend-christmas"', start))) + '</div></div></div>';
    /** The month is `month` of `year` and the types are THAT month's: asked for any other, there are none.
     *  @param {{ verdict: string, team?: boolean, types?: Set<string>, firstRun?: boolean, month?: number, year?: number, roster?: string }} o */
    function run({ verdict, team = false, types = new Set(), firstRun = false, month = 8, year = 2026, roster = 'main' }) {
        const { document, window } = domFrom(LEGEND);
        const legend = /** @type {HTMLElement} */ (document.getElementById('calendarLegend'));
        legend.style.display = 'unset';
        const undo = installDom(document, window);
        try {
            createLegend({
                getCurrentMember: () => ({ name: 'Fixture' }),
                getShiftTypesInMonth: (m, y, mo) => (m?.name === 'Fixture' && y === year && mo === month ? types : new Set()),
                getDisplayYear: () => year, getDisplayMonth: () => month, computeEaster, isFirstRun: () => firstRun,
                displayVerdict: () => verdict, isTeamViewMode: () => team, resolveMemberRoster: () => ({ rosterType: roster }),
            }).update();
        } finally { undo(); }
        const key = (/** @type {string} */ id) => document.getElementById(id)?.style.display;
        return { legend: legend.style.display, night: key('legend-night'), christmas: key('legend-christmas'), easter: key('legend-easter') };
    }
    test('premise: index.html\'s legend is read, Night key and all', () => {
        assert.ok(LEGEND.includes('id="legend-night"') && LEGEND.includes('id="legend-row-2"'), 're-anchor this test');
    });
    test('a month drawn shows the legend, and a month withheld hides it', () => {
        assert.equal(run({ verdict: 'render' }).legend, '');
        assert.equal(run({ verdict: 'stale' }).legend, '');
        assert.equal(run({ verdict: 'loading' }).legend, 'none');
    });
    test('Team View is written nothing at all', () => {
        assert.equal(run({ verdict: 'render', team: true }).legend, 'unset');
    });
    test('a month with a night shows the Night key, through the same update', () => {
        assert.equal(run({ verdict: 'render', types: new Set(['NIGHT']) }).night, '');
        assert.equal(run({ verdict: 'render' }).night, 'none');
        assert.equal(run({ verdict: 'render', roster: 'dispatcher' }).night, '', 'a month on the Dispatcher roster keeps it');
    });
    test('Christmas and Easter are asked of the month on screen; the choose-your-name prompt has no key at all', () => {
        // Easter 2027 is 28 March.
        for (const [month, christmas, easter] of [[11, '', 'none'], [2, 'none', ''], [3, 'none', 'none']]) {
            const got = run({ verdict: 'render', month: Number(month), year: 2027 });
            assert.deepEqual([got.christmas, got.easter], [christmas, easter], `month ${month}`);
        }
        assert.equal(run({ verdict: 'render', firstRun: true }).legend, 'none');
    });
});
