// @ts-check
// @lane hygiene
/**
 * paycalc-store-parity.test.mjs — every Pay Calculator write of a member's pay data goes through the
 * write gate (paycalc-store.js), which refuses while the page is unread (paycalc-unread.js rule 4).
 * Run: node scripts/run-tests.mjs test/paycalc-store-parity.test.mjs   (part of `npm run test:hygiene`)
 *
 * @nodeps-safe — runs on a bare checkout with nothing installed.
 *
 * WHY (review of v27.69): the rule was a guard in every writer, and three writers had been missed —
 * each a way to write a default over a member's real figures. The gate holds the rule once; this holds
 * the gate's one hole shut: a paycalc*.js file calling ls.js's write helpers itself.
 *
 * HOW A KEY IS CLASSIFIED. Deny by default: a raw ls.js write is PAY DATA unless its key is shown not to
 * be. Every key built from `pcPrefix()`/`SK` (paycalc.md invariant 3 — a payslip, its calendar snapshot,
 * a tax year's figures, its premium, its back pay, the settings) is a member's, so it goes through the
 * gate. Not pay data, and so written directly:
 *   · a DEVICE flag — a key that resolves to a literal `DEVICE_KEYS` declares (paycalc-migrations.js:
 *     the notices' seen-flags, the migration markers). It describes the browser, not the member;
 *   · NOT_PAY_DATA below — a member's answer to a one-time question, never a figure.
 * A key this cannot resolve (a variable, a template) is pay data. The rest are EXEMPT, each argued.
 */
import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import * as migrations from '../paycalc-migrations.js';

const GATE = 'paycalc-store.js';
const FILES = readdirSync('.').filter(f => /^paycalc.*\.js$/.test(f) && f !== GATE).sort();

/** ls.js's WRITE helpers, read off ls.js itself: a new one (an `lsSetChecked`) is covered on the day it lands. */
const WRITERS = [...readFileSync('ls.js', 'utf8').matchAll(/^export function (ls(?:Set|Del|Move)\w*)/gm)].map(m => m[1]);

/** Per-member keys that are not pay data: what the member ANSWERED, never a figure or what one is priced from. */
const NOT_PAY_DATA = {
    'SK.gradeKept': 'the grade prompt\'s "Keep my grade" — the question is asked only after every grade read worked '
        + '(loadGradeSetting), and refused it would say "✓ Keeping … rates" over an answer it dropped',
    'SK.gradeNote': 'the one-time note on a change of grade has been seen — a notice flag kept per member',
};

const MIGRATION = 'runs at the page\'s start (`runMigrations`, before any read can make the page unread) or on the member\'s '
    + 'answer to the ownership question; it moves a device\'s LEGACY copies, reading each destination back before the source '
    + 'goes (ls.js `lsMove`), and never writes a figure off the screen. Refused, it would re-run on every load';
const CONVERSION = 'a load\'s one-time conversion of an older format, decided only by that load\'s own CHECKED reads a moment '
    + 'before. Try again runs it while the page is still unread; refused, the unconverted value stays on screen for the next '
    + 'Settings save to write as the member\'s (the retired opt-out flag\'s conversion would end in "contributing")';
const RESTORE = 'the backup card\'s REPLACE: a file the member chose, checked (`validateBackup`, invariant 10), written over '
    + 'keys the restore read itself, with its own read-back and rollback (`applyStorageRestore`). It is how a member puts '
    + 'right a device whose storage went wrong — refusing it while a read fails would refuse the remedy';

/**
 * Raw ls.js writes of pay data outside the gate, each pinned by its call text and COUNT, so another
 * call — even an identical one — fails until it is argued here too.
 * @type {{ file: string, why: string, calls: Record<string, number> }[]}
 */
const EXEMPT = [
    { file: 'paycalc-migrations.js', why: MIGRATION, calls: {
        'lsSetVerified(flagKey': 1, 'lsDelVerified(k': 3, 'lsDelVerified(oldKey': 1, 'lsMove(oldKey': 1, 'lsMove(k': 1,
        'lsSetVerified(dstKey': 1, 'lsDel(srcKey': 1, 'lsSetVerified(periodKey(p.num)': 1, 'lsDel(`${pcPrefix()}bp_state`': 2 } },
    { file: 'paycalc-settings.js', why: CONVERSION, calls: {
        'lsSet(SK.sl': 1, 'lsSet(SK.pgLoan': 1, 'lsSetVerified(SK.pensionTimeline': 1, 'lsSet(settingsKey(ty)': 1, 'lsSet(migratedKey': 1 } },
    { file: 'paycalc-grade-setting.js', why: CONVERSION, calls: {
        'lsSet(SK.grade': 1, 'lsDel(SK.gradeFrom': 1, 'lsSet(SK.gradeFrom': 1 } },
    { file: 'paycalc-transfer-card.js', why: RESTORE, calls: { 'lsSet': 1, 'lsDel': 1 } },
];

/** Source without comments (the key-parity test's rule: a ` // ` needs a space each side, so a URL survives). @param {string} src */
const code = (src) => src.replace(/\/\*[\s\S]*?\*\//g, '').replace(/^\s*\/\/.*$/gm, '').replace(/\s\/\/\s.*$/gm, '');

/** The first argument of the call whose `(` is at `open`, as written (whitespace collapsed). @param {string} s @param {number} open */
function firstArg(s, open) {
    let depth = 0, i = open + 1, quote = '';
    for (; i < s.length; i++) {
        const c = s[i];
        if (quote) { if (c === '\\') i++; else if (c === quote) quote = ''; continue; }
        if (c === '\'' || c === '"' || c === '`') quote = c;
        else if ('([{'.includes(c)) depth++;
        else if (')]}'.includes(c)) { if (depth === 0) break; depth--; }
        else if (c === ',' && depth === 0) break;
    }
    return s.slice(open + 1, i).replace(/\s+/g, ' ').trim();
}

/** Every raw ls.js write in a file: `lsSet(periodKey(pNum)` for a call, `lsSet` for the function handed on. @param {string} src */
function rawWrites(src) {
    const body = code(src).replace(/^import [^;]*;/gm, '');
    /** @type {string[]} */ const out = [];
    for (const m of body.matchAll(new RegExp(`\\b(${WRITERS.join('|')})\\b`, 'g'))) {
        const after = body.slice(/** @type {number} */ (m.index) + m[1].length);
        const paren = /^\s*\(/.exec(after);
        out.push(paren ? `${m[1]}(${firstArg(body, /** @type {number} */ (m.index) + m[1].length + paren[0].length - 1)}` : m[1]);
    }
    return out;
}

/** The literal a key argument names, where it can be known: a literal, an exported constant, or a `const` in the file. */
function literalOf(/** @type {string} */ arg, /** @type {string} */ src) {
    const lit = /^(['"`])([^'"`$]*)\1$/.exec(arg);
    if (lit) return lit[2];
    if (!/^\w+$/.test(arg)) return null;
    const exported = /** @type {Record<string, unknown>} */ (migrations)[arg];
    if (typeof exported === 'string') return exported;
    return new RegExp(`\\bconst ${arg} = '([^']*)'`).exec(src)?.[1] ?? null;
}

/** What a raw write is: 'device', 'not-pay', or 'pay'. @param {string} call @param {string} src */
function kindOf(call, src) {
    const arg = call.includes('(') ? call.slice(call.indexOf('(') + 1) : '';
    const lit = arg ? literalOf(arg, src) : null;
    if (lit !== null && migrations.DEVICE_KEYS.has(lit)) return 'device';
    if (arg in NOT_PAY_DATA) return 'not-pay';
    return 'pay';
}

describe('every pay-data write goes through the write gate', () => {
    test('the scan sees ls.js\'s write helpers, and the gate is built on them', () => {
        for (const w of ['lsSet', 'lsDel', 'lsSetVerified', 'lsDelVerified', 'lsMove', 'lsSetBothVerified']) {
            assert.ok(WRITERS.includes(w), `${w} is one of ls.js's writers`);
        }
        assert.ok(FILES.length > 30, `the paycalc files are found (${FILES.length})`);
        assert.match(readFileSync(GATE, 'utf8'), /from '\.\/ls\.js'/);
    });

    test('no paycalc file writes pay data with ls.js itself, except as argued below', () => {
        /** @type {string[]} */ const bad = [];
        for (const f of FILES) {
            const src = readFileSync(f, 'utf8');
            const allowed = { ...(EXEMPT.find(e => e.file === f)?.calls ?? {}) };
            for (const call of rawWrites(src)) {
                if (kindOf(call, src) !== 'pay') continue;
                if (allowed[call] > 0) { allowed[call]--; continue; }
                bad.push(`${f}: ${call}…)`);
            }
        }
        assert.deepEqual(bad, [], 'These write a member\'s pay data PAST the write gate, so they still write while the page is '
            + 'unread (paycalc-unread.js rule 4). Use paySet / payDel / paySetVerified / payDelVerified / paySetBothVerified '
            + 'from paycalc-store.js — or, if the key is not pay data or the write must happen while unread, argue it in this '
            + 'test:\n  ' + bad.join('\n  '));
    });

    test('every exemption is still used, exactly as many times as it says', () => {
        /** @type {string[]} */ const stale = [];
        for (const { file, calls } of EXEMPT) {
            const src = readFileSync(file, 'utf8');
            const found = rawWrites(src).filter(c => kindOf(c, src) === 'pay');
            for (const [call, n] of Object.entries(calls)) {
                const seen = found.filter(c => c === call).length;
                if (seen !== n) stale.push(`${file}: ${call}…) — pinned ${n}, found ${seen}`);
            }
        }
        assert.deepEqual(stale, [], 'An exemption that no longer matches the code is a hole kept open for nothing:\n  ' + stale.join('\n  '));
    });

    test('ls.js\'s writers reach a paycalc file only by name — no alias, no namespace, no localStorage', () => {
        /** @type {string[]} */ const bad = [];
        for (const f of FILES) {
            const src = code(readFileSync(f, 'utf8'));
            for (const m of src.matchAll(/^import ([^;]*) from '\.\/ls\.js';/gm)) {
                if (/\*\s+as\b/.test(m[1])) bad.push(`${f}: import * from ls.js`);
                for (const w of WRITERS) if (new RegExp(`\\b${w}\\s+as\\b`).test(m[1])) bad.push(`${f}: ${w} imported under another name`);
            }
            if (/\blocalStorage\b/.test(src.replace(/(['"`])(?:\\.|(?!\1).)*\1/g, ''))) bad.push(`${f}: localStorage directly`);
        }
        assert.deepEqual(bad, [], bad.join('\n'));
    });

    test('the not-pay-data keys are per-member answers the gate need not hold, and the device flags are declared', () => {
        for (const k of Object.keys(NOT_PAY_DATA)) assert.match(k, /^SK\.\w+$/, `${k} is an SK key`);
        // The resolver must know a device flag when it sees one — or every notice flag would read as pay data.
        assert.equal(kindOf('lsSet(NOTICE_YTD_KEY', ''), 'device');
        assert.equal(kindOf("lsSet('myb_pc_pension_v882_migrated'", ''), 'device');
        assert.equal(kindOf('lsSet(periodKey(pNum)', ''), 'pay');
        assert.equal(kindOf('lsSet(key', 'const key = periodKey(1);'), 'pay', 'a key it cannot resolve is pay data');
    });
});
