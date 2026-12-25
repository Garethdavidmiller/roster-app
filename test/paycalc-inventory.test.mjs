// @ts-check
// @lane hygiene
/**
 * paycalc-inventory.test.mjs — what a stored pay key IS, and what a set of them adds up to.
 *
 * ORGANISED BY WHAT A WRONG ANSWER COSTS, not by function.
 *
 * This module replaced a hand-written regex that named five of the nine per-tax-year key types.
 * Nothing failed: the count on the "Move Your Pay Data" card was simply SMALLER than the truth, on
 * the one surface whose entire job is to tell a member what they are about to carry to a new phone.
 * So the two directions are:
 *
 *   UNDER-REPORTING — a real thing goes unnamed. Silent, and it is the shipped defect: a member
 *     decides "my old tax year isn't in there" and re-enters figures they already had, or worse,
 *     believes a backup is fuller than it is because the missing kind was the one they cared about.
 *
 *   OVER-REPORTING — a thing named that is not there, or damage claimed where there is none. Loud
 *     and correctable, but it teaches the member to distrust the card, after which the inventory
 *     is decoration.
 *
 * Contract 1 is the important one and is not a unit test at all: it drives the REAL key builders
 * out of the source tree and asserts every key they produce lands on a known kind. A hand-written
 * table checked by a hand-written test would reproduce exactly the defect this module exists to end.
 */

import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import {
    classifyPayKey, inventoryOf, keysWithFigures, inventoryLines, inventorySummary, damagedEntries, describePayKey,
    isSavedPeriodShape, isAppsOwn, SETUP_YEARS_MARKED,
} from '../paycalc-inventory.js';

const P = 'myb_pc_gmiller_';
const k = (/** @type {string} */ tail) => P + tail;

// ── CONTRACT 1: THE CLASSIFIER KNOWS EVERY KEY THE APP ACTUALLY BUILDS ──────────────────────────
//
// Read from SOURCE rather than by importing, because two of the three modules that build pay keys
// (paycalc-settings.js, paycalc-roster-hint.js) reach the gstatic Firebase SDK through their own
// imports and cannot load in Node at all. Scanning the tree is also the STRONGER check: it sees a
// key builder added in a module that does not exist yet, which an import list cannot.

/** Every template literal in the tree that opens with the member's prefix — `${pcPrefix()}…`, or a variable the file
 *  sets to it (paycalc-migrations.js builds the settings' keys that way) — as key TAILS. */
function builtKeyTails() {
    const files = readdirSync('.').filter(f => f.endsWith('.js') && !f.endsWith('.test.mjs'));
    /** @type {Map<string,string>} */
    const found = new Map();
    for (const f of files) {
        const src = readFileSync(f, 'utf8');
        const call = `${/\bpcPrefix\s+as\s+([\w$]+)/.exec(src)?.[1] ?? 'pcPrefix'}\\(\\s*\\)`;   // under the name it is imported by
        const held = [...src.matchAll(new RegExp(`([\\w$]+)\\s*=\\s*${call}`, 'g'))].map(m => m[1]);
        for (const m of src.matchAll(new RegExp(`\`\\$\\{\\s*(?:${[call, ...held].join('|')})\\s*\\}([^\`]*)\``, 'g'))) found.set(m[1], f);
    }
    return found;
}

/** Turn a template tail into a concrete example key: `hpp_est_${ty.label…}` → `hpp_est_2026_27`. */
function concrete(/** @type {string} */ tail) {
    // `taxYearSlug` makes a tax year's part of a key; anything else in a paycalc key is a period number.
    return tail.replace(/\$\{[^}]*\}/g, (expr) => (/taxYearSlug/.test(expr) ? '2026_27' : /SETUP_YEARS_MARKED/.test(expr) ? SETUP_YEARS_MARKED : '16'));
}

describe('the classifier knows every key the app builds', () => {
    test('every key builder in the tree produces a recognised kind', () => {
        const found = builtKeyTails();
        // The scan itself must keep working. If the template shape ever changes, this number is
        // what turns a silently-empty scan into a failure instead of a pass.
        assert.ok(found.size >= 25, `the key-builder scan found only ${found.size} tails — has the template shape changed?`);

        /** @type {string[]} */
        const unknown = [];
        for (const [tail, file] of found) {
            const example = concrete(tail);
            assert.ok(!example.includes('$'), `could not build an example key from ${tail} (${file})`);
            if (classifyPayKey(example).kind === 'unknown') unknown.push(`${example} (built in ${file})`);
        }
        assert.deepEqual(unknown, [], 'these keys the app writes are not classified — add them to KEY_KINDS');
    });

    test('every key the app builds is judged: the member’s, or only the app’s own', () => {
        const own = [...builtKeyTails().keys()].map(concrete).filter(tail => isAppsOwn(tail, '{}x')).sort();
        assert.deepEqual([...new Set(own)], ['grade_from', 'grade_kept', 'grade_note', 'hpp_est_2026_27', 'setup', 'setup_2026_27',
            'setup_years_migrated', 'snap_16', 'ytd_src_2026_27'], 'a new key: would losing it lose something a member entered?');
    });

    test('every per-tax-year key builder yields a readable tax year', () => {
        // The original defect in one assertion: a key can be recognised and still not surrender its
        // year, which is exactly how `hpp_actual` and `setup_<year>` went missing from the count.
        const perYear = [...builtKeyTails().keys()]
            .filter(t => /taxYearSlug/.test(t))
            .map(concrete);
        assert.ok(perYear.length >= 9, `expected at least nine per-year key builders, found ${perYear.length}`);
        for (const key of perYear) {
            assert.equal(classifyPayKey(key).taxYear, '2026/27', `${key} did not yield its tax year`);
        }
    });
});

// ── UNDER-REPORTING: a real thing goes unnamed ─────────────────────────────────────────────────

describe('under-reporting', () => {
    test('a tax year known only by a setup, an HPP actual or a YTD source still counts', () => {
        // Each of these four was invisible to the pre-v22.14 regex. One key per year, one year each.
        for (const tail of ['setup_2024_25', 'hpp_actual_2024_25', 'hpp_inc_2024_25', 'ytd_src_2024_25']) {
            const inv = inventoryOf([k(tail)], P);
            assert.deepEqual(inv.taxYears, ['2024/25'], `${tail} did not report its tax year`);
        }
    });

    test('every tax year present is named, not counted', () => {
        const inv = inventoryOf(['setup_2024_25', 'bp_state_2025_26', 'hpp_mode_2026_27'].map(k), P);
        assert.deepEqual(inv.taxYears, ['2024/25', '2025/26', '2026/27']);
        assert.ok(inventoryLines(inv).some(l => l === 'Tax years 2024/25, 2025/26 and 2026/27'),
            'three years must read as a list, not "a and b and c"');
    });

    test('a key this version has never heard of is carried and SAID, never dropped', () => {
        const inv = inventoryOf([k('p16'), k('brass_2027_28')], P);
        assert.equal(inv.unknown, 1);
        assert.equal(inv.keys, 2, 'an unrecognised key still counts toward what is being carried');
        assert.ok(inventoryLines(inv).some(l => /does not recognise/.test(l) && /carried across unchanged/.test(l)));
    });

    test('a box saved empty is not listed as a figure somebody entered', () => {
        const held = /** @type {Record<string, string>} */ ({ [k('ytd_pay_2026_27')]: '', [k('pension_timeline')]: '[]', [k('rate')]: '20.74' });
        const lines = inventoryLines(inventoryOf(keysWithFigures(Object.keys(held), P, (key) => held[key]), P));
        assert.deepEqual(lines, ['Your settings']);
    });

    test('a payslip saved with nothing in it is not counted as entered; one holding anything at all is', () => {
        const none = { satH: 0, satM: 0, peer: 0, slSkip: false, noSpecialHours: false, otherAdj: 0, pension: null, actualNet: null };
        const held = /** @type {Record<string, string>} */ (Object.fromEntries(Object.entries({
            p40: none, p41: { ...none, satH: 8 }, p42: { ...none, noSpecialHours: true }, p43: { ...none, pension: 0 },
            p44: { ...none, actualNet: 2100 }, snap_p40: none,
        }).map(([tail, d]) => [k(tail), JSON.stringify(d)])));
        held[k('p45')] = '{"satH":8';   // damaged: it held something, so it is counted — and named as damaged elsewhere
        const kept = keysWithFigures(Object.keys(held), P, (key) => held[key]);
        assert.deepEqual(Object.keys(held).filter(x => !kept.includes(x)), [k('p40')], 'only the empty payslip goes, and only as a payslip');
        assert.equal(inventoryOf(kept, P).periods, 5);
    });

    test('the whole namespace is described, not just payslips', () => {
        const keys = ['p16', 'bp_state_2026_27', 'ytd_pay_2026_27', 'pension_timeline', 'actuals', 'rate'].map(k);
        const lines = inventoryLines(inventoryOf(keys, P));
        for (const expected of ['Back pay', 'Year to Date figures', 'Pension', 'Payslip comparison', 'Your settings']) {
            assert.ok(lines.includes(expected), `"${expected}" was not named — it used to hide inside "plus your settings"`);
        }
    });

    test('a damaged payslip is named by name, not by storage key', () => {
        const bad = damagedEntries({ [k('p16')]: '{"satH":1', [k('p17')]: '{}' }, P);
        assert.equal(bad.length, 1);
        assert.equal(bad[0].label, 'payslip 16');
        assert.ok(!bad[0].label.includes('myb_pc_'), 'a member is never shown a storage key');
    });
});

// ── OVER-REPORTING: a thing named that is not there ────────────────────────────────────────────

describe('over-reporting', () => {
    test('a scalar value is never JSON-parsed, so a healthy device is never called damaged', () => {
        // `code` holds `1257L` and `rate` holds `21.49`; neither is JSON. Parsing them to look for
        // damage would report every member in the app as corrupt.
        const entries = { [k('code')]: '1257L', [k('rate')]: '21.49', [k('sl')]: 'plan2', [k('ytd_pay_2026_27')]: '21758.94' };
        assert.deepEqual(damagedEntries(entries, P), []);
    });

    test('only entries the table declares structured are ever parsed', () => {
        // Per KEY, not per kind: `pension` is a MIXED kind — an amount and a retired boolean that
        // are plain scalars, plus `pension_timeline`, which is a JSON array. Asserting at kind
        // level would pass with the timeline unchecked or the amount wrongly parsed.
        const tails = ['p16', 'snap_16', 'bp_state_2026_27', 'actuals', 'pension_timeline',
                       'code', 'rate', 'grade', 'hpp_est_2026_27', 'ytd_tax_2026_27',
                       'pension', 'pension_optout', 'setup_2026_27',
                       'hpp_mode_2026_27', 'hpp_inc_2026_27', 'hpp_actual_2026_27'];
        const entries = Object.fromEntries(tails.map(t => [k(t), 'definitely not json']));
        const flagged = new Set(damagedEntries(entries, P).map(d => d.tail));
        const declared = tails.filter(t => classifyPayKey(t).structured);
        assert.deepEqual([...flagged].sort(), declared.sort(),
            'the parsed set must be exactly the structured set — no more, no fewer');
        // …and the table itself must be right about the mixed kind, or the line above is circular.
        assert.equal(classifyPayKey('pension_timeline').structured, true, 'a JSON timeline must be checked');
        assert.equal(classifyPayKey('pension').structured, false, 'a pension AMOUNT is not JSON');
        // `hpp` is mixed too (paycalc-3-9): the estimate, the actual and the tick are scalars, but
        // `hpp_mode_<year>` is the JSON blob `saveHppState` writes — the mode and the member's own typed
        // premium. Undeclared, a truncated one restored silently: the typed figure gone, nothing said.
        assert.equal(classifyPayKey('hpp_mode_2026_27').structured, true, 'the amount-source blob must be checked');
        assert.equal(classifyPayKey('hpp_est_2026_27').structured, false, 'an HPP estimate is a plain figure');
    });

    test('a structured entry that parses to nothing its reader can use is named too', () => {
        // `null` and bare numbers are valid JSON, so a parse alone lets them through — and a reader
        // that expects an object cannot use them: `JSON.parse('null').mode` throws (paycalc-2-7). No
        // structured key this app writes holds anything but an object or a list.
        const entries = { [k('hpp_mode_2026_27')]: 'null', [k('p16')]: '5', [k('snap_16')]: '"x"',
                          [k('hpp_mode_2025_26')]: '{"mode":"exact","exact":"320.00"}', [k('pension_timeline')]: '[]' };
        assert.deepEqual(damagedEntries(entries, P).map(d => d.label).sort(),
            ['Holiday Pay Premium 2026/27', 'figures filled from your calendar for payslip 16', 'payslip 16']);
    });

    test('a payslip period must be an OBJECT — a list, a string, null or a number is damaged, never empty', () => {
        // `[]` is valid JSON and an object to `typeof`, so it passed as a healthy, empty payslip, and
        // the Pay screen showed "No entries saved" over it. One shape check serves the screen's reader
        // (parseSavedPeriod) and this preflight; the reader's half is in paycalc-migrations.test.mjs.
        const cases = { '[]': true, '"text"': true, 'null': true, '42': true, '{bad': true, '{"satH":8}': false, '{}': false };
        for (const [raw, damaged] of Object.entries(cases)) {
            const flagged = damagedEntries({ [k('p16')]: raw }, P).map(d => d.label);
            assert.deepEqual(flagged, damaged ? ['payslip 16'] : [], `a payslip holding ${raw}`);
            assert.equal(isSavedPeriodShape((() => { try { return JSON.parse(raw); } catch { return undefined; } })()), !damaged,
                `isSavedPeriodShape(${raw})`);
        }
        // Scoped to the PERIOD record: a pension timeline IS a list, and stays healthy — while it is one its own reader
        // takes whole. One it refuses read back as "always in the scheme", with nothing said at the restore.
        for (const ok of ['[]', '[{"from":56,"out":true}]', '[{"from":56,"out":false}]'])
            assert.deepEqual(damagedEntries({ [k('pension_timeline')]: ok }, P), [], ok);
        for (const bad of ['{"a":1}', '[{"from":"56","out":true}]', '[{"from":56,"out":true},{"from":56,"out":false}]'])
            assert.deepEqual(damagedEntries({ [k('pension_timeline')]: bad }, P).map(d => d.label), ['your pension history'], bad);
    });

    test('setup_years_migrated is not a tax year, and ytd_pay is not ytd_pay_2026_27', () => {
        // Three near-misses in one assertion, and this is the case that pins RULE 3. What keeps
        // them apart is the `\d{4}_\d{2}$` inside each KIND's own test — mutating that to
        // `setup_.+` fails here. The end-anchor in `taxYearOf` looks like the guard and is not, for
        // these: no key in today's vocabulary has anything after its year. Worth knowing before anyone
        // "simplifies" the kind tests trusting that anchor. The anchor's own case is the next test.
        assert.equal(classifyPayKey('setup_years_migrated').taxYear, '');
        assert.equal(classifyPayKey('setup_years_migrated').kind, 'settings');
        assert.equal(classifyPayKey('ytd_pay').taxYear, '');
        assert.equal(classifyPayKey('ytd_pay_2026_27').taxYear, '2026/27');
    });

    test('RULE 3 itself: a year in the MIDDLE of a tail is not a tax year (storage audit T9, 16 Dec 2026)', () => {
        // The anchor above guards nothing in today's vocabulary, so this pins it on the case it is FOR: a
        // kind from a later version, carried unknown, whose year is not at the end. Unanchored, the card
        // would name a tax year it cannot vouch for.
        assert.equal(classifyPayKey('future_2026_27_detail').kind, 'unknown', 'premise: a kind this version does not know');
        assert.equal(classifyPayKey('future_2026_27_detail').taxYear, '');
        assert.deepEqual(inventoryOf([k('future_2026_27_detail')], P).taxYears, []);
    });

    test('a tax year setup is said once, as its tax year — never a "tax year setup" line of its own (storage audit T10)', () => {
        const inv = inventoryOf([k('setup_2026_27')], P);
        assert.deepEqual(inventoryLines(inv), ['Tax year 2026/27']);
        assert.equal(inventorySummary(inv).line, 'Tax year 2026/27');
    });

    test('an empty namespace claims nothing', () => {
        const inv = inventoryOf([], P);
        assert.deepEqual(inv, { periods: 0, taxYears: [], groups: [], unknown: 0, keys: 0 });
        assert.deepEqual(inventoryLines(inv), []);
    });

    test('payslip counts are stated once, in their own words', () => {
        // The list must not carry both "2 payslips of entered figures" and a second "Payslip
        // figures" group row saying the same thing again.
        const lines = inventoryLines(inventoryOf([k('p16'), k('p17')], P));
        assert.deepEqual(lines, ['2 payslips of entered figures']);
    });

    test('one payslip and one tax year read as singular', () => {
        const lines = inventoryLines(inventoryOf([k('p16'), k('bp_state_2026_27')], P));
        assert.ok(lines.includes('1 payslip of entered figures'));
        assert.ok(lines.includes('Tax year 2026/27'));
    });
});

// ── NAMING ─────────────────────────────────────────────────────────────────────────────────────

describe('naming an entry', () => {
    test('each kind describes itself the way a message about it should read', () => {
        assert.equal(describePayKey('p16'), 'payslip 16');
        assert.equal(describePayKey('snap_16'), 'figures filled from your calendar for payslip 16');
        assert.equal(describePayKey('bp_state_2026_27'), 'back pay 2026/27');
        assert.equal(describePayKey('bp_state'), 'back pay');
        assert.equal(describePayKey('actuals'), 'payslip comparison');
        assert.equal(describePayKey('hpp_est_2025_26'), 'Holiday Pay Premium 2025/26');
        assert.equal(describePayKey('pension_timeline'), 'your pension history');
    });
});

// ── THE ONE-LINE SUMMARY (Settings' Pay Calculator Data card, settings review, Nov 2026) ─────────
// Settings counted payslips and tax years only, so a member whose only figures were pension history,
// their settings or back pay was told "None saved" — and the Install card hid its copy-them-first step.

describe('inventorySummary', () => {
    const sum = (/** @type {string[]} */ tails) => inventorySummary(inventoryOf(tails.map(k), P));

    test('nothing stored reads as nothing — and only then', () => {
        assert.deepEqual(sum([]), { any: false, line: '', chip: 'None saved' });
    });

    test('figures with no payslip are still figures: none of them reads "None saved"', () => {
        for (const tails of [['pension_timeline'], ['code'], ['bp_state_2026_27'], ['actuals'], ['taxcode_2026_27'], ['settings']]) {
            const s = sum(tails);
            assert.equal(s.any, true, `${tails}: stored, so the card must say so`);
            assert.notEqual(s.chip, 'None saved', `${tails}: the chip denies what is stored`);
            assert.ok(s.line, `${tails}: the line says nothing`);
        }
    });

    test('each kind is named in the words the backup card uses for it', () => {
        assert.equal(sum(['pension_timeline']).line, 'Pension');
        assert.equal(sum(['code', 'grade']).line, 'Your settings');
        assert.equal(sum(['bp_state_2026_27']).line, 'Tax year 2026/27 · back pay');
        assert.equal(sum(['settings']).line, '1 item this version does not recognise');
        assert.equal(sum(['p40', 'p41', 'hpp_est_2025_26', 'pension_timeline']).line,
            '2 payslips · tax year 2025/26 · Holiday Pay Premium · pension');
    });

    test('proper plurals, in the line and the chip', () => {
        assert.deepEqual([sum(['p40']).line, sum(['p40']).chip], ['1 payslip', '1 payslip']);
        assert.equal(sum(['p40', 'p41', 'p42']).chip, '3 payslips');
        assert.equal(sum(['hpp_est_2025_26']).chip, '1 tax year');
        assert.equal(sum(['hpp_est_2024_25', 'bp_state_2025_26', 'ytd_pay_2026_27']).line,
            'Tax years 2024/25, 2025/26 and 2026/27 · Holiday Pay Premium · back pay · Year to Date figures');
        assert.equal(sum(['hpp_est_2024_25', 'bp_state_2025_26']).chip, '2 tax years');
        assert.equal(sum(['code']).chip, 'Saved');
        assert.equal(sum(['settings', 'other_thing']).line, '2 items this version does not recognise');
    });

    test('it says what the itemised list says, one item to one line', () => {
        // The same device must not be described two ways on two cards.
        const inv = inventoryOf(['p40', 'p41', 'hpp_est_2025_26', 'pension', 'code', 'mystery'].map(k), P);
        const lines = inventoryLines(inv).map(l => l.replace(/ of entered figures| \(they will be carried across unchanged\)/, ''));
        assert.deepEqual(inventorySummary(inv).line.split(' · ').map(s => s.toLowerCase()), lines.map(s => s.toLowerCase()));
    });
});
