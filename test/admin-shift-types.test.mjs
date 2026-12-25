// @lane hygiene
// admin-shift-types.test.mjs — the shift-type table, and what a Saved Changes row prints.
//
// `rowValueText` exists because the Admin page's list of everything ever recorded was printing the
// stored value beside a badge that already said it: "Absent  SICK", "Annual Leave  AL". The first is
// not merely redundant — `SICK` is a word this app does not put in front of staff.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { TYPES, PILL_TYPES, rowValueText, pillName, typePillHtml } from '../admin-shift-types.js';
import { OTHER_FLAVOURS } from '../override-utils.js';
import { sheetFiles } from '../scripts/app-pages.mjs';

// Tests live in test/ but address files from the repository root (moved 24 Nov 2026).
const REPO_ROOT_URL = new URL('../', import.meta.url);

test('a fixed type prints nothing — its value only repeats the badge', () => {
    /** @type {string[]} */ const checked = [];
    for (const [type, meta] of Object.entries(TYPES)) {
        if (!meta.fixed) continue;
        checked.push(type);
        assert.equal(rowValueText(type, meta.fixedValue), '',
            `${type} carries a derivable value and must not print it twice`);
    }
    // Guard the guard: a table with no fixed type left (the flag renamed, say) would check nothing above.
    for (const type of ['annual_leave', 'sick', 'correction', 'spare_shift']) assert.ok(checked.includes(type), `${type} was not checked: it is no longer read as a fixed type`);
});

test('SICK never reaches the screen', () => {
    // The specific defect, named: the absence row read "Absent  SICK" on the Admin page.
    assert.equal(rowValueText('sick', 'SICK'), '');
    assert.equal(TYPES.sick.label, 'Absent', 'the visible word for an absence is "Absent"');
});

test('a value that CARRIES something is always kept', () => {
    // Times and Other-family flavours are the whole reason the column exists.
    assert.equal(rowValueText('shift', '08:00-16:30'), '08:00-16:30');
    assert.equal(rowValueText('rdw', '09:00-17:00'), '09:00-17:00');
});

test('an Other day prints its WORD, never its code — as the save receipt does', () => {
    // This pinned the raw code ("TRG RDW 09:00-17:00") until Nov 2026, while the receipt, the week grid
    // and the leave sheet check all said "Training". The words are OTHER_FLAVOURS', every one of them.
    assert.equal(rowValueText('other', 'TRG RDW 09:00-17:00'), 'Training RDW 09:00-17:00');
    assert.equal(rowValueText('other', 'MEET 10:00-14:00'), 'Meeting 10:00-14:00');
    assert.equal(rowValueText('other', 'IND RDW'), 'Induction RDW');
    for (const [code, f] of Object.entries(OTHER_FLAVOURS)) assert.equal(rowValueText('other', code), f.full, code);
    // A value the grammar cannot read is printed as stored: the fail-toward-showing rule below.
    assert.equal(rowValueText('other', 'TRG 25:00-26:00'), 'TRG 25:00-26:00');
});

test('it fails toward SHOWING — a row that contradicts its own type stays visible', () => {
    // Hiding this would make a real data inconsistency invisible on the one page that lists it.
    assert.equal(rowValueText('sick', 'SOMETHING-ELSE'), 'SOMETHING-ELSE');
    assert.equal(rowValueText('annual_leave', '08:00-16:30'), '08:00-16:30');
    assert.equal(rowValueText('a-type-added-later', 'WHATEVER'), 'WHATEVER');
});

test('a missing value is empty text, never "undefined" on screen', () => {
    assert.equal(rowValueText('shift', /** @type {any} */ (undefined)), '');
    assert.equal(rowValueText('shift', /** @type {any} */ (null)), '');
});

test('the rule is the `fixed` flag, so a type added later needs no edit here', () => {
    // If this ever fails, a fixed type has been given a value that is not its fixedValue — which
    // would mean the table itself disagrees about what the type means.
    /** @type {string[]} */ const checked = [];
    for (const type of PILL_TYPES) {
        const meta = TYPES[type];
        if (!meta?.fixed) continue;
        checked.push(type);
        assert.ok(meta.fixedValue, `${type} is fixed but declares no fixedValue`);
    }
    // Guard the guard: the pills that write a value nobody types are these three, and each was looked at.
    for (const type of ['annual_leave', 'sick', 'correction']) assert.ok(checked.includes(type), `${type} was not checked: the pill row no longer holds it as a fixed type`);
});

// ── EACH TYPE PILL IS NAMED IN FULL, AND KEEPS ITS SHORT LABEL (review, Nov 2026) ───────────────────
// "RDW" had no name but its letters, and "Rest Day Working" was in the ? tips alone. The visible labels
// stay as they are (AL stays AL, .claude/rules/admin.md); the expansion is the accessible name, which
// LEADS with what the pill shows wherever it can, so a voice user still says what they see (WCAG 2.5.3).
test('every pill\'s name holds both what it shows and its full name', () => {
    for (const type of PILL_TYPES) {
        const { pill, label } = TYPES[type], name = pillName(type);
        assert.ok(new RegExp(`(^|\\s)${pill}(\\s|,|$)`).test(name), `${type}: "${name}" does not contain what the pill shows, "${pill}"`);
        assert.ok(name.includes(label), `${type}: "${name}" does not say its full name, "${label}"`);
    }
    assert.equal(pillName('rdw'), 'RDW, Rest Day Working');
    assert.equal(pillName('annual_leave'), 'AL, Annual Leave');
    assert.equal(pillName('correction'), 'Set as Rest Day', 'the full label already holds "Rest Day": said once');
    assert.equal(pillName('shift'), 'Shift');
});

test('the pill shows its short label, and carries a name only where the name says more', () => {
    for (const type of PILL_TYPES) {
        const html = typePillHtml(type), { pill } = TYPES[type];
        assert.ok(html.endsWith(`>${pill}</button>`), `${type}: the visible label must stay "${pill}"`);
        assert.ok(html.includes(`data-type="${type}"`) && html.includes(`pill-${type}`) && html.includes('aria-pressed="false"'), type);
        const named = /aria-label="([^"]*)"/.exec(html)?.[1] ?? null;
        assert.equal(named, pillName(type) === pill ? null : pillName(type), type);
    }
    assert.match(typePillHtml('rdw'), /aria-label="RDW, Rest Day Working">RDW<\/button>$/);
});

// ── Every type has its colour rule (Nov 2026) ───────────────────────────────────────────────────
// `typePillHtml` names each pill `.pill-<type>`, and a Saved Changes row names its badge
// `.lpill-<type>` (admin-saved-changes-render.js). Neither is checked anywhere else: a type added to the
// table without its rule draws as an uncoloured pill or badge, and nothing fails. Read as text, with
// comments stripped so a selector only mentioned in a comment does not count.
// Admin's whole sheet (STYLESHEET_PARTS, scripts/app-pages.mjs) and the one that says each kind's colour.
const adminCss = ['shared-header.css', ...sheetFiles('admin.css')].map(f => readFileSync(new URL(`./${f}`, REPO_ROOT_URL), 'utf8')).join('\n')
    .replace(/\/\*[\s\S]*?\*\//g, '');
/** What the rules whose selector list names the class `sel` alone (or with its own family's class) set. @param {string} sel */
const ruleOf = (sel) => [...adminCss.matchAll(/([^{}]+)\{([^{}]*)\}/g)]
    .filter(([, list]) => new RegExp(`(^|[\\s,])(\\.(type-pill-btn|list-type-pill))?${sel.replace(/[.]/g, '\\.')}\\s*(,|$)`).test(list)).map(m => m[2]).join(' ');
/** @param {string} sel */
const hasRule = (sel) => ruleOf(sel) !== '';

test('every pill type has its colour, and a chosen pill is filled with it', () => {
    const missing = PILL_TYPES.map(t => `.pill-${t}`).filter(sel => !hasRule(sel));
    assert.deepEqual(missing, [], `no rule for ${missing.join(', ')} — add it to its kind in shared-header.css`);
    // One rule fills every chosen pill, from the colour (`--k`) its type's rule declares.
    assert.match(adminCss, /(^|[\s,}])\.type-pill-btn\.active\s*\{[^}]*background:\s*var\(--k\)/);
    for (const t of PILL_TYPES.filter(t => t !== 'correction')) assert.match(ruleOf(`.pill-${t}`), /--k:/, `.pill-${t} names its colour`);
});

test('every type in TYPES has its .lpill-<type> rule', () => {
    const missing = Object.keys(TYPES).map(t => `.lpill-${t}`).filter(sel => !hasRule(sel));
    assert.deepEqual(missing, [], `no rule for ${missing.join(', ')} — add it to its kind in shared-header.css`);
});
