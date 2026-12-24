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
 *
 * ALSO HERE, AND APP-WIDE (20 Dec 2026): no root module but ls.js calls `localStorage` directly — the
 * paycalc files' half of that rule lived in this file, so the whole of it does (the last describe).
 */
import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import * as ls from '../ls.js';
import * as migrations from '../paycalc-migrations.js';
import { memoryStorage } from '../test-fixtures/memory-storage.mjs';

const GATE = 'paycalc-store.js';
const FILES = readdirSync('.').filter(f => /^paycalc.*\.js$/.test(f) && f !== GATE).sort();

/**
 * ls.js's WRITE helpers, and which of each one's arguments are KEYS it writes or deletes — found by CALLING each
 * over memory storage and seeing which arguments it set or removed, so a new helper (an `lsSetChecked`) is covered
 * on the day it lands. Every key counts, not only the first: `lsSetBothVerified` writes two, and `lsMove` deletes
 * its first and WRITES its second — a device flag in front hid either.
 * @type {Record<string, number[]>}
 */
const WRITERS = Object.fromEntries(Object.entries(ls).filter(([name]) => /^ls(?:Set|Del|Move)/.test(name)).map(([name, fn]) => {
    const { storage, log } = memoryStorage(), was = Object.getOwnPropertyDescriptor(globalThis, 'localStorage');
    Object.defineProperty(globalThis, 'localStorage', { value: storage, configurable: true });
    try { /** @type {(...args: string[]) => unknown} */ (fn)('0', '1', '2', '3'); }
    finally { if (was) Object.defineProperty(globalThis, 'localStorage', was); else Reflect.deleteProperty(globalThis, 'localStorage'); }
    return [name, [...new Set(log.filter(([op]) => op !== 'get').map(([, key]) => Number(key)))].sort()];
}));
const WRITER_NAMES = Object.keys(WRITERS);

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
        'lsSetVerified(flagKey': 1, 'lsDelVerified(k': 3, 'lsDelVerified(oldKey': 1, 'lsMove(oldKey, newKey': 1, 'lsMove(k, newKey': 1,
        'lsSetVerified(dstKey': 1, 'lsDel(srcKey': 1, 'lsSetVerified(periodKey(p.num)': 1, 'lsDel(`${pcPrefix()}bp_state`': 2 } },
    { file: 'paycalc-settings.js', why: CONVERSION, calls: {
        'lsSet(SK.sl': 1, 'lsSet(SK.pgLoan': 1, 'lsSetVerified(SK.pensionTimeline': 1, 'lsSet(settingsKey(ty)': 1, 'lsSet(migratedKey': 1 } },
    { file: 'paycalc-grade-setting.js', why: CONVERSION, calls: {
        'lsSet(SK.grade': 1, 'lsDel(SK.gradeFrom': 1, 'lsSet(SK.gradeFrom': 1 } },
    { file: 'paycalc-transfer-card.js', why: RESTORE, calls: { 'lsSet': 1, 'lsDel': 1 } },
];

/**
 * The source with every comment blanked — and, with `blankStrings`, every string and template's text
 * too — read TOKEN BY TOKEN, so a `//` or `/*` inside a string, a template or a regular expression is
 * never taken for a comment (a line-based strip cut `' // '` and everything after it, write included,
 * out of the scan). Newlines are kept, so nothing else moves. A `/` after an operator, a bracket or
 * `return` opens a regular expression; after a name or `)` it divides.
 * @param {string} src @param {boolean} [blankStrings]
 */
function code(src, blankStrings = false) {
    const blank = (/** @type {string} */ t) => t.replace(/[^\n]/g, ' ');
    let out = '', i = 0, prev = '';
    /** @type {string[]} */ const stack = [];   // '`' while in a template's text, '{' for every open brace
    while (i < src.length) {
        const c = src[i], n = src[i + 1];
        if (stack[stack.length - 1] === '`') {   // template text, up to its end or a ${
            let j = i;
            while (j < src.length && src[j] !== '`' && !(src[j] === '$' && src[j + 1] === '{')) j += src[j] === '\\' ? 2 : 1;
            out += blankStrings ? blank(src.slice(i, j)) : src.slice(i, j);
            if (src[j] === '`') { out += '`'; stack.pop(); prev = '`'; i = j + 1; }
            else if (j < src.length) { out += '${'; stack.push('{'); prev = '{'; i = j + 2; }
            else i = j;
            continue;
        }
        if (c === '/' && n === '/') { const e = src.indexOf('\n', i) < 0 ? src.length : src.indexOf('\n', i); out += blank(src.slice(i, e)); i = e; continue; }
        if (c === '/' && n === '*') { const e = src.indexOf('*/', i + 2) < 0 ? src.length : src.indexOf('*/', i + 2) + 2; out += blank(src.slice(i, e)); i = e; continue; }
        if (c === '\'' || c === '"') {
            let j = i + 1;
            while (j < src.length && src[j] !== c && src[j] !== '\n') j += src[j] === '\\' ? 2 : 1;
            out += blankStrings ? c + blank(src.slice(i + 1, j)) + c : src.slice(i, j + 1);
            prev = c; i = j + 1; continue;
        }
        if (c === '`') { out += c; stack.push('`'); i++; continue; }
        if (c === '/' && (prev === '' || /[(,=:[!&|?{};+\-*%<>~^]/.test(prev) || /\b(return|typeof|case|void|delete|in|of)\s*$/.test(out))) {
            let j = i + 1, cls = false;
            for (; j < src.length && src[j] !== '\n'; j++) {
                if (src[j] === '\\') { j++; continue; }
                if (src[j] === '[') cls = true; else if (src[j] === ']') cls = false; else if (src[j] === '/' && !cls) break;
            }
            while (/[a-z]/i.test(src[j + 1] ?? '')) j++;   // its flags
            out += src.slice(i, j + 1); prev = 'x'; i = j + 1; continue;
        }
        if (c === '{') stack.push('{');
        else if (c === '}' && stack[stack.length - 1] === '{') stack.pop();
        out += c;
        if (!/\s/.test(c)) prev = c;
        i++;
    }
    return out;
}

/** Every argument of the call whose `(` is at `open`, as written (whitespace collapsed, and none inside a bracket). @param {string} s @param {number} open */
function callArgs(s, open) {
    /** @type {string[]} */ const args = [];
    let depth = 0, i = open + 1, from = i, quote = '';
    for (; i < s.length; i++) {
        const c = s[i];
        if (quote) { if (c === '\\') i++; else if (c === quote) quote = ''; continue; }
        if (c === '\'' || c === '"' || c === '`') quote = c;
        else if ('([{'.includes(c)) depth++;
        else if (')]}'.includes(c)) { if (depth === 0) break; depth--; }
        else if (c === ',' && depth === 0) { args.push(s.slice(from, i)); from = i + 1; }
    }
    args.push(s.slice(from, i));
    return args.map(a => a.replace(/\s+/g, ' ').replace(/([([{]) | (?=[)\]}])/g, '$1').trim());
}

/**
 * Every raw ls.js write in a file. `id` names it as the exemptions do — the helper and the KEYS it
 * writes, `lsMove(oldKey, newKey` — or the bare helper, `lsSet`, where the function itself is handed
 * on; `keys` is null then (a write whose keys cannot be seen).
 * @param {string} src @returns {{ id: string, keys: string[]|null }[]}
 */
function rawWrites(src) {
    const body = code(src).replace(/^import [^;]*;/gm, '');
    /** @type {{ id: string, keys: string[]|null }[]} */ const out = [];
    for (const m of body.matchAll(new RegExp(`\\b(${WRITER_NAMES.join('|')})\\b`, 'g'))) {
        const at = /** @type {number} */ (m.index) + m[1].length;
        const paren = /^\s*\(/.exec(body.slice(at));
        if (!paren) { out.push({ id: m[1], keys: null }); continue; }
        const args = callArgs(body, at + paren[0].length - 1);
        const keys = WRITERS[m[1]].map(i => args[i] ?? '');
        out.push({ id: `${m[1]}(${keys.join(', ')}`, keys });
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
    return new RegExp(`\\bconst\\s+${arg}\\s*=\\s*(['"])(.*?)\\1`).exec(src)?.[2] ?? null;
}

/** What one key is. @param {string} key @param {string} src @returns {'device'|'not-pay'|'pay'} */
function keyKind(key, src) {
    const lit = literalOf(key, src);
    if (lit !== null && migrations.DEVICE_KEYS.has(lit)) return 'device';
    if (key in NOT_PAY_DATA) return 'not-pay';
    return 'pay';
}

/** What a raw write is: pay data when ANY key it writes is (or its keys cannot be seen). @param {string[]|null} keys @param {string} src */
function kindOf(keys, src) {
    if (!keys) return 'pay';
    const kinds = keys.map(k => keyKind(k, src));
    return kinds.includes('pay') ? 'pay' : kinds.includes('not-pay') ? 'not-pay' : 'device';
}

describe('every pay-data write goes through the write gate', () => {
    test('the scan sees ls.js\'s write helpers, and the gate is built on them', () => {
        for (const w of ['lsSet', 'lsDel', 'lsSetVerified', 'lsDelVerified', 'lsMove', 'lsSetBothVerified']) {
            assert.ok(w in WRITERS, `${w} is one of ls.js's writers`);
        }
        for (const [w, keys] of Object.entries(WRITERS)) assert.ok(keys.length > 0, `${w}: called, it wrote and deleted nothing`);
        assert.deepEqual(WRITERS.lsSetBothVerified, [0, 2], 'both keys of a two-key write');
        assert.deepEqual(WRITERS.lsMove, [0, 1], 'a move deletes one key and writes the other');
        assert.ok(FILES.length > 30, `the paycalc files are found (${FILES.length})`);
        assert.match(readFileSync(GATE, 'utf8'), /\bfrom\s*['"]\.\/ls\.js['"]/);
    });

    test('no paycalc file writes pay data with ls.js itself, except as argued below', () => {
        /** @type {string[]} */ const bad = [];
        for (const f of FILES) {
            const src = readFileSync(f, 'utf8');
            const allowed = { ...(EXEMPT.find(e => e.file === f)?.calls ?? {}) };
            for (const { id, keys } of rawWrites(src)) {
                if (kindOf(keys, src) !== 'pay') continue;
                if (allowed[id] > 0) { allowed[id]--; continue; }
                bad.push(`${f}: ${id}…)`);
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
            const found = rawWrites(src).filter(w => kindOf(w.keys, src) === 'pay').map(w => w.id);
            for (const [call, n] of Object.entries(calls)) {
                const seen = found.filter(c => c === call).length;
                if (seen !== n) stale.push(`${file}: ${call}…) — pinned ${n}, found ${seen}`);
            }
        }
        assert.deepEqual(stale, [], 'An exemption that no longer matches the code is a hole kept open for nothing:\n  ' + stale.join('\n  '));
    });

    test('ls.js\'s writers reach a paycalc file only by name — no alias, no namespace', () => {
        /** @type {string[]} */ const bad = [];
        for (const f of FILES) {
            const src = code(readFileSync(f, 'utf8'));
            for (const m of src.matchAll(/^import\s([^;]*?)\bfrom\s*['"]\.\/ls\.js['"]/gm)) {
                if (/\*\s+as\b/.test(m[1])) bad.push(`${f}: import * from ls.js`);
                for (const w of WRITER_NAMES) if (new RegExp(`\\b${w}\\s+as\\b`).test(m[1])) bad.push(`${f}: ${w} imported under another name`);
            }
        }
        assert.deepEqual(bad, [], bad.join('\n'));
    });

    test('the not-pay-data keys are per-member answers the gate need not hold, and the device flags are declared', () => {
        for (const k of Object.keys(NOT_PAY_DATA)) assert.match(k, /^SK\.\w+$/, `${k} is an SK key`);
        // The resolver must know a device flag when it sees one — or every notice flag would read as pay data.
        assert.equal(kindOf(['NOTICE_HPP_KEY'], ''), 'device');
        assert.equal(kindOf(["'myb_pc_pension_v882_migrated'"], ''), 'device');
        assert.equal(kindOf(['periodKey(pNum)'], ''), 'pay');
        assert.equal(kindOf(['key'], 'const key = periodKey(1);'), 'pay', 'a key it cannot resolve is pay data');
        assert.equal(kindOf(['NOTICE_HPP_KEY', 'periodKey(pNum)'], ''), 'pay', 'a device flag in front hides no pay-data key');
        assert.equal(kindOf(null, ''), 'pay', 'a helper handed on writes keys nobody can see');
    });

    test('the scan reads code, not comments — and a comment marker inside a string or a pattern is not one', () => {
        const writes = (/** @type {string} */ s) => rawWrites(s).map(w => w.id);
        assert.deepEqual(writes("const s = ' // '; lsSet(hppEstKey(ty), v);"), ['lsSet(hppEstKey(ty)']);
        assert.deepEqual(writes('const s = " /* "; lsSet(a, v); // lsSet(b, v)'), ['lsSet(a']);
        assert.deepEqual(writes('const t = `${x} // ${y}`; lsDel(c);'), ['lsDel(c']);
        assert.deepEqual(writes(String.raw`const r = /\/\//g; lsDel(d); /* lsDel(e) */ const q = /['"]/; lsDel(i);`), ['lsDel(d', 'lsDel(i']);
        assert.deepEqual(writes('const u = `a${ { k: "}" }.k }b`; lsSet(f, 1);'), ['lsSet(f']);
        assert.deepEqual(writes('x = a / b; lsMove(g, h, v);'), ['lsMove(g, h']);
        assert.deepEqual(writes('lsSet( settingsKey( ty ),\n  v );'), ['lsSet(settingsKey(ty)'], 'spacing makes no other call');
    });
});

// ── NO MODULE TOUCHES localStorage EXCEPT THROUGH ls.js (20 Dec 2026) ─────────────────────────────────
//
// CLAUDE.md, the architecture table: iOS Safari's private mode throws `SecurityError` on ANY localStorage
// access, so `calendar-app.js`, `admin-app.js` and `paycalc-app.js` never call it directly — always
// `lsGet` / `lsSet` / `lsDel` / `lsKeys` from ls.js, which catch it. This file held that rule for the
// paycalc files alone, and a hygiene audit swapped `lsGet(TEAM_VIEW)` for `localStorage.getItem` in
// calendar-app.js and turned nothing red, across every suite that names the file. One uncaught throw at
// start-up is a blank Calendar on an iPhone in private mode.
//
// So the scan reads EVERY root module, not only the three the table names: today ls.js is the only one
// that needs the global, which makes "everything else goes through it" the simplest rule that holds —
// and a module that grew a direct call would be the next one a coordinator imports. It reads code, not
// comments or strings (`code(…, true)`), so prose ABOUT localStorage is not a call.
/** The modules that may name the global, each argued. */
const LOCALSTORAGE_ALLOWED = {
    'ls.js': 'the wrappers themselves — every access inside its own try/catch',
    'mirror-gate.js': 'a CLASSIC script that runs before any module (it cannot import ls.js), and its one read '
        + 'sits inside its own try/catch: an unreadable storage means "nothing here to move"',
};

describe('no module calls localStorage directly — only ls.js\'s wrappers (iOS private mode throws)', () => {
    const MODULES = readdirSync('.').filter(f => f.endsWith('.js')).sort();
    const touches = (/** @type {string} */ f) => /\blocalStorage\b/.test(code(readFileSync(f, 'utf8'), true));

    test('the scan sees the coordinators the rule names — guard the guard', () => {
        for (const f of ['calendar-app.js', 'admin-app.js', 'paycalc-app.js']) assert.ok(MODULES.includes(f), `${f} is scanned`);
        assert.ok(MODULES.length > 200, `only ${MODULES.length} root modules read — the listing is wrong`);
        assert.ok(touches('ls.js'), 'the scan cannot see ls.js\'s own calls — it has stopped reading code');
        assert.ok(!/\blocalStorage\b/.test(code('// localStorage.getItem(k)\nconst s = "localStorage";', true)),
            'a comment or a string naming localStorage is not a call');
    });

    test('no root module outside the allowed list names localStorage in code', () => {
        const bad = MODULES.filter(f => !(f in LOCALSTORAGE_ALLOWED) && touches(f));
        assert.deepEqual(bad, [], 'These call localStorage directly. iOS Safari\'s private mode throws SecurityError on '
            + 'any access, so use lsGet / lsSet / lsDel / lsKeys from ls.js (CLAUDE.md, the architecture table):\n  '
            + bad.join('\n  '));
    });

    test('every allowed module still needs it — an exemption nothing uses is a hole kept open', () => {
        const stale = Object.keys(LOCALSTORAGE_ALLOWED).filter(f => !touches(f));
        assert.deepEqual(stale, [], 'remove these from LOCALSTORAGE_ALLOWED: ' + stale.join(', '));
    });
});
