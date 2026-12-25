// @lane hygiene
/**
 * Static guard: every paycalc localStorage key stays compatible with per-member isolation AND with
 * the backup format. Run: node scripts/run-tests.mjs test/paycalc-key-parity.test.mjs   (part of `npm run test:hygiene`)
 *
 * WHY THIS EXISTS — the owner's question, Jul 2026: "the pay data function probably needs to be
 * checked every time a significant pay calculator change happens?" Yes — and a habit someone has to
 * remember is the weakest form of that, so it is a test instead.
 *
 * Both failure modes here are SILENT, which is what makes them worth a guard:
 *
 *   · A key built WITHOUT `pcPrefix()` is not namespaced, so on a shared device two members read
 *     each other's pay figures — the exact thing the v14.11 namespacing exists to prevent. It is
 *     also invisible to `selectBackupKeys`, so it never appears in a backup.
 *   · A key whose tail is not `[A-Za-z0-9_]+` fails `paycalc-transfer.js`'s KEY_RE and is dropped
 *     from every backup silently — the member is told "Restored", and that key simply is not there.
 *
 * Neither throws, neither logs, and neither shows up in any other test. Nothing else in the suite
 * looks at key SHAPE — `paycalc-transfer.test.mjs` tests the rules against keys it makes up itself,
 * which cannot notice a real key that stopped conforming.
 */
import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { DEVICE_KEYS, RETIRED_DEVICE_KEYS } from '../paycalc-migrations.js';
import * as SHARED_KEYS from '../storage-keys.js';
import { TAX_YEARS } from '../paycalc-calc.js';
// The shape `paycalc-transfer.js` accepts — ITS regex, imported, so what is checked is what the backup uses.
import { KEY_RE, selectBackupKeys } from '../paycalc-transfer.js';

const SOURCES = readdirSync('.').filter(f => f.endsWith('.js') && !f.endsWith('.test.mjs'));
const ALL_SRC = SOURCES.map(f => readFileSync(f, 'utf8')).join('\n');

/**
 * The source with comments removed, for the literal scan. Comments name keys in backticks all the
 * time (`myb_pc_rate` in a JSDoc), and the scan now reads backtick and double-quoted literals too —
 * so a comment would otherwise read as code. Block comments, whole-line comments, and a trailing
 * ` // ` comment (space on both sides, so `https://` in a string is never taken for one) go.
 */
/** @param {string} src */
const stripComments = (src) => src
    .replace(/\/\*[\s\S]*?\*\//g, '')
    .replace(/^\s*\/\/.*$/gm, '')
    .replace(/\s\/\/\s.*$/gm, '');
const CODE_SRC = stripComments(ALL_SRC);
/** The code that can READ or WRITE a device key: every source but mirror-gate.js, whose list is a copy. A key shared
 *  through storage-keys.js is read as its value wherever it is named. */
const USE_SRC = Object.entries(SHARED_KEYS).reduce((src, [name, key]) => src.replaceAll(new RegExp(`\\b${name}\\b`, 'g'), `'${key}'`),
    stripComments(SOURCES.filter(f => f !== 'mirror-gate.js' && f !== 'storage-keys.js').map(f => readFileSync(f, 'utf8')).join('\n')));

describe('hardcoded myb_pc_ keys must be declared device-level', () => {
    test('every literal key in the app is in DEVICE_KEYS', () => {
        // A hardcoded literal is BY DEFINITION not namespaced. So it is either a genuine
        // device-level flag — which must be declared, so the backup excludes it and it cannot be
        // carried to a fresh device (importing `ns_migrated` would suppress the legacy-ownership
        // prompt on a device that needs it) — or it is member data with no per-member isolation,
        // which is a privacy bug on a shared device.
        // EVERY quote style (test audit, 7 Nov 2026): this matched single quotes only, so writing a
        // member's tax code to `myb_pc_code` or "myb_pc_code" — un-namespaced, on a shared device —
        // passed, and ESLint has no quotes rule to force the single-quoted form this could see.
        const literals = [...CODE_SRC.matchAll(/(['"`])(myb_pc_[a-z0-9_]+)\1/g)]
            .map(m => m[2])
            .filter(k => k !== 'myb_pc_');            // the bare prefix itself, in pcPrefix()
        const undeclared = [...new Set(literals)].filter(k => !DEVICE_KEYS.has(k)).sort();
        assert.deepEqual(undeclared, [],
            `These keys are hardcoded (so NOT per-member namespaced) but are not in DEVICE_KEYS:\n  `
            + undeclared.join('\n  ')
            + '\nEither build them with pcPrefix() so each member gets their own, or add them to '
            + 'DEVICE_KEYS if they genuinely describe the browser rather than the member.');
    });

    test('DEVICE_KEYS has no ghosts (RETIRED keys exempt — having no writer is the point)', () => {
        // A stale entry is harmless to behaviour but means the list has drifted from the code, and
        // this list is what the backup path trusts to decide what NOT to carry.
        //
        // RETIRED_DEVICE_KEYS are deliberately exempt. A retired key by definition has no writer left
        // — that is what retiring a feature means — but it still SITS on devices, so it must stay
        // classified as device-level. Demanding a writer for those is what made v19.36 delete
        // `myb_pc_pay_welcome_shown` outright and fire the pay-data ownership prompt at members with
        // no legacy data at all. The exemption is the fix; do not "tidy" it away.
        //
        // THE DECLARATION IS NOT A USE (test audit, 22 Dec 2026). This asked whether `'key'` appears anywhere
        // in the source — and every entry does, on its own line of the list — so a ghost could never
        // fail it (measured: an invented entry nothing reads left it green). A key is live when the code names
        // it AGAIN: its literal beyond the one that declares it, or its constant beyond the declaration and the
        // list. mirror-gate.js is left out: its list is a copy of this one, kept to clear the closed mirror's
        // storage, and a copy is not a reader either.
        const count = (/** @type {string} */ re) => [...USE_SRC.matchAll(new RegExp(re, 'g'))].length;
        const usesOf = (/** @type {string} */ k) => {
            const name = new RegExp(`const\\s+(\\w+)\\s*=\\s*(['"\`])${k}\\2`).exec(USE_SRC)?.[1];
            return count(`(['"\`])${k}\\1`) - 1 + (name ? count(`\\b${name}\\b`) - 2 : 0);
        };
        assert.ok(usesOf('myb_pc_ns_migrated') >= 1, 'premise: a live key is counted at its use');
        const ghosts = [...DEVICE_KEYS]
            .filter(k => !RETIRED_DEVICE_KEYS.has(k))
            .filter(k => usesOf(k) < 1).sort();
        assert.deepEqual(ghosts, [], `DEVICE_KEYS entries the code names only in the list itself: ${ghosts.join(', ')}`);
    });

    test('a retired device key is still excluded from a backup', () => {
        // The other half of DEVICE_KEYS' job. Carrying a retired flag to a fresh device would
        // re-apply a decision made on the old one — the same reason `ns_migrated` is excluded.
        // Asked of the backup's own key selection, over the unnamespaced prefix these flags sit under. It compared
        // the retired list with a set built from it, which nothing could fail (24 Dec 2026).
        assert.ok(RETIRED_DEVICE_KEYS.size > 0, 'premise: there are retired flags on devices');
        assert.deepEqual(selectBackupKeys([...RETIRED_DEVICE_KEYS, 'myb_pc_p16'], 'myb_pc_'), ['myb_pc_p16'],
            'only the payslip is carried: a flag in the list is a decision made on the old device');
    });
});

describe('namespaced keys must survive a backup', () => {
    test('every pcPrefix()-built tail is KEY_RE-safe', () => {
        // Matches both `${pcPrefix()}tail` and a variable set to it (`const p = pcPrefix()`, _rebuildSK), whatever it is called.
        // The capture runs to the end of the LITERAL segment — the closing quote/backtick, or the
        // start of the next `${…}` interpolation (`p${pNum}`, `hpp_est_${ty.label…}`). It must NOT
        // be written as `([A-Za-z0-9_]*)`: a capture class listing only the LEGAL characters can
        // never see an illegal one — given `${p}sl-paid-off` it captures `sl` and the assertion
        // passes, which is the whole contract silently doing nothing. (It did, first time round.)
        const tails = SOURCES.flatMap(f => {
            const src = readFileSync(f, 'utf8');
            const call = `${/\bpcPrefix\s+as\s+([\w$]+)/.exec(src)?.[1] ?? 'pcPrefix'}\\(\\s*\\)`;   // under the name it is imported by
            const held = [...src.matchAll(new RegExp(`([\\w$]+)\\s*=\\s*${call}`, 'g'))].map(m => m[1]);
            return [...src.matchAll(new RegExp(`\\$\\{\\s*(?:${[call, ...held].join('|')})\\s*\\}([^\`'"$\\n]*)`, 'g'))].map(m => m[1]);
        });
        assert.ok(tails.length >= 30, `expected to find the paycalc key builders, found ${tails.length}`);
        const bad = [...new Set(tails)].filter(t => t && !KEY_RE.test(`myb_pc_${t}x`)).sort();
        assert.deepEqual(bad, [],
            `These key tails would fail paycalc-transfer.js's KEY_RE and be dropped from every `
            + `backup silently:\n  ${bad.join('\n  ')}`);
    });

    test('a tail containing anything but letters, digits or _ is rejected', () => {
        // Pins the rule itself, so the test above cannot be weakened into a no-op.
        for (const bad of ['ytd-pay', 'ytd.pay', 'ytd pay', 'ytd/pay'])
            assert.equal(KEY_RE.test(`myb_pc_${bad}`), false, bad);
        for (const ok of ['p16', 'hpp_est_2026_27', 'sl_paid_off', 'snap_54'])
            assert.equal(KEY_RE.test(`myb_pc_${ok}`), true, ok);
    });
});

describe('per-tax-year keys — the annual-edit hazard', () => {
    test('every TAX_YEARS label survives the /→_ transform as a safe key segment', () => {
        // The one DYNAMIC key segment that is not a plain number. TAX_YEARS is hand-edited every
        // year (the docs say "add the following year with pre = this rate"), so a label like
        // "2027/28 (est)" or "2027-28" would silently break hpp_est_/bp_state_/ytd_pay_ for that
        // year — every backup would quietly omit it, and the member would be told "Restored".
        const bad = TAX_YEARS
            .map(ty => ({ label: ty.label, seg: ty.label.replace('/', '_') }))
            .filter(({ seg }) => !KEY_RE.test(`myb_pc_hpp_est_${seg}`))
            .map(({ label, seg }) => `${label} → ${seg}`);
        assert.deepEqual(bad, [],
            `These tax-year labels do not produce a valid key segment:\n  ${bad.join('\n  ')}\n`
            + 'Keep labels to the YYYY/YY form — only the single "/" is transformed.');
    });
});
