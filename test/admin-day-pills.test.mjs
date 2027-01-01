// @ts-check
// @lane hygiene
/**
 * admin-day-pills.test.mjs — which changes one week-grid day takes, at its pills.
 * Run: node scripts/run-tests.mjs test/admin-day-pills.test.mjs   (part of `npm run test:hygiene`)
 *
 * No mocks. A small fake row, drawn with the same pills (`PILL_TYPES`) and Other chips
 * (`OTHER_FLAVOURS` + Spare) the week grid draws, is handed to the REAL `restrictDayPills` and the
 * REAL row state (`_activateRow`, `prefillRow`, admin-week-row-state.js). The browser half — the row
 * as the page builds it, and a Sunday Spare saved through it — is e2e/admin-week-grid.spec.js.
 *
 * Organised by what a wrong answer costs:
 *   1. A CHANGE OFFERED THAT CANNOT BE SAVED, or saved where it must not be: leave, absence or a plain
 *      shift on a Sunday, an Other day on a Sunday or Boxing Day, anything before the start date.
 *   2. A CHANGE THE SAVES ALLOW, REFUSED AT THE PILL: Spare on a Sunday (owner, Nov 2026; never on Boxing Day since 19 Nov 2026)
 *      — the saves took one, and the grid's dead Other pill was the only route to it.
 *   3. A DISABLED CONTROL WITH NO REASON: the reason goes in each one's accessible name.
 */
import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { restrictDayPills } from '../admin-day-pills.js';
import { _activateRow, prefillRow } from '../admin-week-row-state.js';
import { PILL_TYPES, TYPES, pillName } from '../admin-shift-types.js';
import { OTHER_FLAVOURS, SUNDAY_FORBIDDEN_TYPES } from '../override-utils.js';
import { CARD_TIPS } from '../admin-tips.js';

// Tests live in test/ but address files from the repository root (moved 24 Nov 2026).
const REPO_ROOT_URL = new URL('../', import.meta.url);

// ── A fake row: flat children, and just enough of a selector engine for the row's own queries ─────
/** @param {string} sel @param {any} el @returns {boolean} */
function matches(sel, el) {
    for (const [, cls] of sel.matchAll(/\.([\w-]+)/g)) if (!el.classes.has(cls)) return false;
    for (const [, not, key, val] of sel.matchAll(/(:not\()?\[data-([\w-]+)="([^"]*)"\]/g)) {
        const has = el.dataset[key.replace(/-(\w)/g, (/** @type {string} */ _m, /** @type {string} */ c) => c.toUpperCase())] === val;
        if (not ? has : !has) return false;
    }
    return true;
}
/** @param {string[]} classes @param {Record<string, string>} [dataset] @param {string} [text] */
function el(classes, dataset = {}, text = '') {
    const node = {
        classes: new Set(classes), dataset: { ...dataset }, attrs: /** @type {Record<string, string>} */ ({}),
        disabled: false, checked: false, hidden: false, tabIndex: -1, value: '', textContent: text,
        classList: {
            add: (/** @type {string[]} */ ...c) => c.forEach(x => node.classes.add(x)),
            remove: (/** @type {string[]} */ ...c) => c.forEach(x => node.classes.delete(x)),
            toggle: (/** @type {string} */ c, /** @type {boolean|undefined} */ on) => ((on ?? !node.classes.has(c)) ? node.classes.add(c) : node.classes.delete(c)),
            contains: (/** @type {string} */ c) => node.classes.has(c),
        },
        setAttribute: (/** @type {string} */ k, /** @type {string} */ v) => { node.attrs[k] = v; },
        removeAttribute: (/** @type {string} */ k) => { delete node.attrs[k]; },
        getAttribute: (/** @type {string} */ k) => node.attrs[k] ?? null,
    };
    return node;
}
/** A day row with every pill and every Other chip on it, as `buildWeekGridInto` draws one. */
function drawRow() {
    const kids = [
        el(['day-cb']),
        ...PILL_TYPES.map(t => el(['type-pill-btn', `pill-${t}`], { type: t })),
        el(['other-opts']), el(['other-rdw-cb']), el(['day-start']), el(['day-end']), el(['col-al-swap']),
        ...Object.entries(OTHER_FLAVOURS).map(([k, f]) => el(['other-flavour-btn'], { flavour: k }, f.full)),
        el(['other-flavour-btn', 'other-flavour-spare'], { flavour: 'SPARE' }, '📋 Spare'),
    ];
    const row = el(['day-row'], { date: '2026-12-27' });
    Object.assign(row, {
        kids,
        querySelector: (/** @type {string} */ s) => kids.find(k => matches(s, k)) ?? null,
        querySelectorAll: (/** @type {string} */ s) => kids.filter(k => matches(s, k)),
    });
    return /** @type {any} */ (row);
}
const pill = (/** @type {any} */ row, /** @type {string} */ t) => row.querySelector(`.pill-${t}`);
const chips = (/** @type {any} */ row) => row.querySelectorAll('.other-flavour-btn');
const spare = (/** @type {any} */ row) => row.querySelector('.other-flavour-btn[data-flavour="SPARE"]');
// THE DAY IS HANDED AS WHAT THE ROW IS — its date and its member — and `restrictDayPills` works out the three facts
// itself, so these dates are the facts. An invented member on the fixed Mon–Fri line, and one who starts later.
const member = /** @type {any} */ ({ name: 'F. Fixture', role: 'CEA', rosterType: 'fixed', currentWeek: 1 });
const starter = /** @type {any} */ ({ ...member, startDate: new Date(2027, 0, 11) });
const WEEKDAY = '2026-12-23';            // a Wednesday
const SUNDAY = '2026-12-27';
const BOXING_DAY = '2026-12-26';         // a Saturday
const CHRISTMAS_WEEKDAY = '2026-12-25';  // a Friday
const CHRISTMAS_SUNDAY = '2022-12-25';
const BOXING_SUNDAY = '2021-12-26';
const ordinary = { dateISO: WEEKDAY, member };
const sundayRow = { dateISO: SUNDAY, member };

describe('a Sunday: no leave, absence or plain shift, and Other offers Spare alone', () => {
    const row = drawRow();
    restrictDayPills(row, sundayRow);

    test('leave, absence and a plain shift are refused, each saying why (layer 1 of the Sunday rule)', () => {
        // Every type the saves drop on a Sunday, from their own list. `other` is not refused at its pill (below).
        const refused = SUNDAY_FORBIDDEN_TYPES.filter(t => t !== 'other');
        assert.ok(refused.length >= 3, 'premise: the forbidden list is read');
        for (const t of refused) {
            assert.equal(pill(row, t)?.disabled, true, t);
            assert.match(pill(row, t).getAttribute('aria-label'), /Sunday/, t);
        }
    });

    test('RDW and Rest Day stay — Sunday work is overtime', () => {
        assert.equal(pill(row, 'rdw').disabled, false);
        assert.equal(pill(row, 'correction').disabled, false);
    });

    test('THE OTHER PILL STAYS ON, for Spare: every Other-family chip is off, and says why', () => {
        assert.equal(pill(row, 'other').disabled, false, 'the one route to a Spare must be open');
        assert.equal(pill(row, 'other').getAttribute('aria-label'), 'Other — only Spare on Sundays');
        assert.equal(spare(row).disabled, false);
        const family = chips(row).filter((/** @type {any} */ c) => c.dataset.flavour !== 'SPARE');
        assert.equal(family.length, Object.keys(OTHER_FLAVOURS).length, 'premise: every flavour drawn');
        for (const c of family) {
            assert.equal(c.disabled, true, c.dataset.flavour);
            assert.equal(c.getAttribute('aria-label'), `${c.textContent} — unavailable on Sundays`);
        }
        assert.equal(row.dataset.spareOnly, '1');
    });
});

describe('the words that say what a Sunday offers name what its row leaves on', () => {
    // The Change a Shift `?` tip and the Staff & Admin Guide each say it in a sentence, and both went on
    // saying "only RDW and Rest Day" after Spare joined them: nothing held the sentence to the row.
    const row = drawRow();
    restrictDayPills(row, sundayRow);
    const offered = [
        ...PILL_TYPES.filter(t => t !== 'other' && !pill(row, t).disabled).map(t => TYPES[t].pill),
        ...chips(row).filter((/** @type {any} */ c) => !c.disabled).map((/** @type {any} */ c) => c.textContent.replace(/^\P{L}+/u, '')),
    ];
    const refused = PILL_TYPES.filter(t => pill(row, t).disabled).map(t => TYPES[t].pill);
    const plain = (/** @type {string} */ html) => html.replace(/<[^>]+>/g, '').replace(/&mdash;/g, '—');
    const tipItem = CARD_TIPS['change-shift'].sections.flatMap(s => s.items).find(i => /Sunday<\/strong> offers only/.test(i.html));
    const guideBox = /<h2 id="sg-sundays">[^<]*<\/h2>\s*<div class="info">([\s\S]*?)<\/div>/
        .exec(readFileSync(new URL('./staff-guide.html', REPO_ROOT_URL), 'utf8'));
    for (const [where, html] of /** @type {Array<[string, string|undefined]>} */ ([['the Change a Shift tip', tipItem?.html],
        ['the Staff & Admin Guide', guideBox?.[1]]])) {
        test(`${where}: "offers only" lists every choice the row leaves on, and none it turns off`, () => {
            assert.ok(html, `${where}: the sentence saying what a Sunday offers was not found`);
            assert.deepEqual(offered.sort(), ['RDW', 'Rest Day', 'Spare'], 'premise: what a Sunday row offers');
            // The list runs to the first full stop or dash: what follows it is what a Sunday refuses.
            const list = /offers only ([^.—]*)/.exec(plain(html))?.[1] ?? '';
            for (const word of offered) assert.match(list, new RegExp(`\\b${word}\\b`), `${where} leaves out ${word}`);
            for (const word of refused) assert.doesNotMatch(list, new RegExp(`\\b${word}\\b`), `${where} offers ${word}`);
        });
    }
});

describe('Boxing Day: no Other day and no Spare turn, so no Other pill (owner, 19 Nov 2026)', () => {
    const row = drawRow();
    restrictDayPills(row, { dateISO: BOXING_DAY, member });

    test('leave, absence and shifts are not refused — the Sunday rule is not Boxing Day\'s', () => {
        for (const t of PILL_TYPES.filter(t => t !== 'other')) assert.equal(pill(row, t).disabled, false, t);
    });

    test('the Other pill is off and says why — Boxing Day cannot be a spare day either', () => {
        assert.equal(pill(row, 'other').disabled, true);
        assert.equal(pill(row, 'other').getAttribute('aria-label'), 'Other — unavailable on Boxing Day: no Other day or Spare turn');
        assert.equal(row.dataset.spareOnly, undefined, 'nothing is left to press for the manager');
    });

    test('every chip behind it is off too, saying why — the pill can be on again to remove a saved record (review, 20 Nov 2026)', () => {
        const chips = [...row.querySelectorAll('.other-flavour-btn')];
        assert.ok(chips.length > 1, 'premise: the strip has its chips');
        for (const b of chips) {
            assert.equal(b.disabled, true, b.dataset.flavour);
            assert.match(b.getAttribute('aria-label') ?? '', / — unavailable on Boxing Day$/, b.dataset.flavour);
        }
    });
});

describe('Christmas Day: no Other day and no Spare turn either, so no Other pill (owner, 21 Nov 2026)', () => {
    // "There cannot be training or meeting on December 25th or 26th." Until then a weekday Christmas
    // Day kept its Other days and lost the Spare chip alone.
    for (const sunday of [false, true]) {
        test(`${sunday ? 'a Sunday' : 'a weekday'} Christmas Day: the Other pill and every chip are off, saying why`, () => {
            const row = drawRow();
            restrictDayPills(row, { dateISO: sunday ? CHRISTMAS_SUNDAY : CHRISTMAS_WEEKDAY, member });
            assert.equal(pill(row, 'other').disabled, true);
            assert.equal(pill(row, 'other').getAttribute('aria-label'), 'Other — unavailable on Christmas Day: no Other day or Spare turn');
            for (const c of chips(row)) {
                assert.equal(c.disabled, true, c.dataset.flavour);
                assert.match(c.getAttribute('aria-label') ?? '', / — unavailable on Christmas Day$/, c.dataset.flavour);
            }
            assert.equal(row.dataset.spareOnly, undefined);
            // CONTROL: the rest is the Sunday rule's, never Christmas Day's.
            for (const t of ['annual_leave', 'sick', 'shift']) assert.equal(pill(row, t).disabled, sunday, t);
        });
    }
});

describe('before the start date: nothing at all', () => {
    test('every pill is off and says so — a Sunday before the start date too', () => {
        for (const sunday of [false, true]) {
            const row = drawRow();
            restrictDayPills(row, { dateISO: sunday ? SUNDAY : WEEKDAY, member: starter });
            for (const t of PILL_TYPES) {
                assert.equal(pill(row, t).disabled, true, t);
                assert.match(pill(row, t).getAttribute('aria-label'), /before their start date$/, t);
            }
        }
    });
});

// WCAG 2.5.3 LABEL IN NAME, FOR A PILL TURNED OFF TOO (drawing audit, 16 Dec 2026): "Annual Leave — unavailable on
// Sundays" and "Rest Day Working — unavailable before their start date" dropped the "AL" and "RDW" the pill shows, so a
// voice user saying what they see reached nothing. Every name a day gives a pill starts as the enabled pill's does.
describe('a pill turned off keeps what it shows in its name', () => {
    const days = /** @type {const} */ ([['a Sunday', sundayRow],
        ['before the start date', { dateISO: WEEKDAY, member: starter }],
        ['Christmas Day', { dateISO: CHRISTMAS_WEEKDAY, member }],
        ['a Boxing Day Sunday', { dateISO: BOXING_SUNDAY, member }]]);
    for (const [what, day] of days) {
        test(what, () => {
            const row = drawRow();
            restrictDayPills(row, day);
            let renamed = 0;
            for (const t of PILL_TYPES) {
                const name = pill(row, t).getAttribute('aria-label');
                if (name === null) continue;
                renamed++;
                assert.ok(name.startsWith(`${pillName(t)} — `), `${t}: "${name}" starts with the pill's own name, "${pillName(t)}"`);
                assert.match(name, new RegExp(`(^|\\s)${TYPES[t].pill}(\\W|$)`), `${t}: "${name}" holds what the pill shows, "${TYPES[t].pill}"`);
            }
            assert.ok(renamed > 0, 'premise: the day renamed some pill');
            for (const c of chips(row)) {
                const name = c.getAttribute('aria-label');
                if (name !== null) assert.ok(name.startsWith(c.textContent), `${c.dataset.flavour}: "${name}"`);
            }
        });
    }
});

describe('an ordinary day', () => {
    test('nothing is refused, and Other offers every chip', () => {
        const row = drawRow();
        restrictDayPills(row, ordinary);
        for (const t of PILL_TYPES) assert.equal(pill(row, t).disabled, false, t);
        for (const c of chips(row)) assert.equal(c.disabled, false, c.dataset.flavour);
        assert.equal(row.dataset.spareOnly, undefined);
    });
});

describe('choosing Other where Spare is the only choice (admin-week-row-state.js)', () => {
    const activate = (/** @type {any} */ row) => _activateRow(row, row.querySelector('.day-cb'), row.querySelectorAll('.type-pill-btn'),
        row.querySelector('.day-start'), row.querySelector('.day-end'), 'other');

    test('Spare is pressed at once, and the row is in Spare mode — no times, no RDW tick', () => {
        const row = drawRow();
        restrictDayPills(row, sundayRow);
        activate(row);
        assert.equal(spare(row).classList.contains('active'), true);
        assert.equal(spare(row).getAttribute('aria-pressed'), 'true');
        assert.equal(row.classList.contains('other-spare'), true);
    });

    test('CONTROL: on an ordinary day nothing is pressed for the manager — they choose', () => {
        const row = drawRow();
        restrictDayPills(row, ordinary);
        activate(row);
        assert.equal(row.querySelectorAll('.other-flavour-btn.active').length, 0);
        assert.equal(row.classList.contains('other-spare'), false);
    });

    test('a saved Spare on a Sunday is drawn as Other → Spare', () => {
        const row = drawRow();
        restrictDayPills(row, sundayRow);
        prefillRow(row, { id: 'x', type: 'spare_shift', value: 'SPARE' });
        assert.equal(pill(row, 'other').classList.contains('active'), true);
        assert.equal(spare(row).classList.contains('active'), true);
        assert.equal(row.classList.contains('other-spare'), true);
    });

    test('an older Other day saved on a Sunday is drawn as itself, not as a Spare', () => {
        // Activating Other there presses Spare first; the record's own flavour must replace it.
        const row = drawRow();
        restrictDayPills(row, sundayRow);
        prefillRow(row, { id: 'x', type: 'other', value: 'TRG' });
        assert.equal(row.querySelector('.other-flavour-btn[data-flavour="TRG"]').classList.contains('active'), true);
        assert.equal(spare(row).classList.contains('active'), false);
        assert.equal(row.classList.contains('other-spare'), false, 'its times and RDW tick are not hidden as a Spare\'s are');
    });
});

