// @lane unit
/**
 * Unit tests for the money-critical grade lookups in paycalc-settings.js:
 *   gradeForRole (roster-data.js: which pay grade a member's ROLE is — its own block follows gradeToOffer's),
 *   settledRate / settledRateFor (the hourly rate for a tax year, by grade and by a payslip's
 *   grade days) and getPensionDefault (the period's
 *   default pension). These were previously ONLY ever mocked (paycalc-hpp/-year-summary tests
 *   mock the whole module), so a regression in the wrapper — e.g. delegating to the wrong grade,
 *   or losing the award/period lookup — would ship green. The underlying maths (AWARD_RATES,
 *   awardRatesFor, getPensionForPeriod, PENSION_STEPS) is covered by paycalc-calc.test.mjs; here we
 *   assert the WRAPPERS delegate to it correctly (compared against the real functions, not magic
 *   numbers, so award/pension figure changes don't churn this file).
 *
 * Run: node --experimental-test-module-mocks scripts/run-tests.mjs test/paycalc-settings.test.mjs
 * Mock strategy mirrors paycalc-periods.test.mjs (firebase-client / session / ls / roster-data /
 * roster-suggestions stubbed; paycalc-calc + paycalc-migrations are REAL).
 */
import { test, describe, before, beforeEach, afterEach, mock } from 'node:test';
import assert from 'node:assert/strict';

const _ls = new Map();
/** Keys whose write the fake storage REFUSES (the write throws or is dropped): `lsSetVerified` answers false. */
const _refuse = new Set();
/** Keys whose NEXT read storage refuses, once (`lsGetChecked` answers `ok: false` and `lsGet` null, as ls.js's do
 *  under a transient SecurityError) — the read after it works. */
const _refuseReadOnce = new Set();
let _session = null;
/** The roster the module under test reads. Mutable so a case can BE a joiner: `getLoggedMember`
 *  finds the session name in here, and everything pro-rate hangs off what it finds. */
const _members = /** @type {any[]} */ ([]);

mock.module('../firebase-client.js', {
    namedExports: {
        auth: {}, authReady: Promise.resolve(), onAuthStateChanged: () => () => {},
        signInWithEmailAndPassword: async () => {}, createUserWithEmailAndPassword: async () => {},
        signInAnonymously: async () => {}, signOut: async () => {}, db: null,
        collection: () => {}, query: () => {}, where: () => {},
        getDocs: async () => ({ forEach: () => {}, docs: [] }),
        COLLECTIONS: { overrides: 'overrides', clientErrors: 'clientErrors' },
        nameToEmail: n => n + '@test', normaliseSurname: n => n,
    },
});
mock.module('../session.js', {
    namedExports: {
        AUTH_KEY: 'myb_admin_session', SESSION_MS: 1,
        getSession: () => _session, saveSession: () => {}, clearSession: async () => {},
        ensureFirebaseSession: async () => {}, sessionReady: Promise.resolve(),
        resolveSession: () => {},
    },
});
mock.module('../ls.js', {
    namedExports: {
        lsGet: k => _refuseReadOnce.delete(k) || !_ls.has(k) ? null : _ls.get(k),
        lsSet: (k, v) => { if (!_refuse.has(k)) _ls.set(k, String(v)); },
        lsSetBothVerified: (/** @type {string} */ a, /** @type {string} */ va, /** @type {string} */ b, /** @type {string} */ vb) => {
            if (_refuse.has(a) || _refuse.has(b)) return false;
            _ls.set(a, va); _ls.set(b, vb); return true;
        },
        lsDel: k => { _ls.delete(k); }, lsDelVerified: (/** @type {string} */ k) => { _ls.delete(k); return true; }, lsKeys: () => [..._ls.keys()], lsGetChecked: (/** @type {string} */ k) => (_refuseReadOnce.delete(k) ? { ok: false, value: null } : { ok: true, value: _ls.has(k) ? _ls.get(k) : null }), lsKeysChecked: () => ({ ok: true, keys: [..._ls.keys()] }),
        // Real semantics, not an always-succeeds stub: the Map cannot fail, so these mirror
        // what ls.js does when storage works.
        lsSetVerified: (k, v) => { if (_refuse.has(k)) return false; _ls.set(k, String(v)); return true; },
        lsMove: (a, b, v) => {
            const val = v === undefined ? (_ls.has(a) ? _ls.get(a) : null) : v;
            if (val === null) return false;
            _ls.set(b, String(val)); _ls.delete(a); return true;
        },
    },
});
// The REAL money parser, reached past the mock below via `?real` (roster-data.js loads in Node):
// the confirmSettings block pastes "£151.86", and a stub parseFloat would test the stub.
const _realRosterData = await import('../roster-data.js?real');
mock.module('../roster-data.js', {
    namedExports: {
        // The shipped module — gradeForRole and the money parsers included, so the gradeForRole block below
        // tests the rule and not a copy; only what is listed below is replaced.
        ..._realRosterData,
        teamMembers: _members, APP_VERSION: '13.00',
        getBankHolidays: () => [],   // No bank holidays (paycalc-periods.js reads them here since bhsForYear moved there, Nov 2026).
        CONFIG: { ADMIN_NAMES: [], LINKS_DESIGNERS: [], MAX_YEAR: 2027, MIN_YEAR: 2025 },
    },
});
mock.module('../paycalc-roster-suggestions.js', {
    namedExports: { getRosterSuggestion: async () => ({}), fetchOverridesForPeriod: async () => {} },
});

const { SK, periodKey } = await import('../paycalc-migrations.js');
const {
    settledRate, settledRateFor, getPensionDefault, isPensionOptedOut,
    periodDefaultPension, joinerDefaultPension, getProRateFactor, getEffectiveContr, periodRate,
} = await import('../paycalc-settings.js');
const { gradeForRole } = await import('../roster-data.js');
const { gradeToOffer } = await import('../paycalc-grade-setting.js');
const { awardRatesFor, getPensionForPeriod, GRADES, computeGross, getRateForPeriod, getLondonAllowanceForPeriod, pricePayslip, getThresholds } = await import('../paycalc-calc.js');
// The REAL period grid and the REAL year engine, both running against the REAL settings module
// above. Nothing about the pro-rate is mocked in the joining-period blocks at the foot of this file
// — that is the whole point of them, and it is only possible because this file mocks the LEAF
// modules (Firebase, session, storage, the roster) rather than paycalc-settings itself.
const { getPeriods, CONFIG: PERIOD_CONFIG } = await import('../paycalc-periods.js');
const { computeYearSoFar } = await import('../paycalc-year-summary.js');
// The REAL roster people table, NOT the `./roster-data.js` stub above — this file mocks that
// specifier only, and `roster-member-data.js` imports nothing, so it loads in Node as it is.
// The role→grade contract is derived from it rather than from a list kept here.
const { teamMembers } = await import('../roster-member-data.js');

// getGradeSetting() reads SK.grade from (mocked) localStorage and CACHES on first call — so pin the
// grade before any settings function runs. One grade per module load is enough to prove the wiring:
// a grade saved before grades had dates reads as covering every payslip.
before(() => { _ls.set(SK.grade, 'cea'); });

describe('settledRate / settledRateFor — delegate to awardRatesFor, with the grade default as fallback', () => {
    const P = (/** @type {number} */ n) => /** @type {any} */ (getPeriods().find((/** @type {any} */ p) => p.num === n));
    test('a payslip\'s settled rate is its grade\'s, read off the saved setting', () => {
        // The saved CEA (pinned in `before`) covers every payslip; the period's year decides the figure.
        assert.equal(settledRateFor(P(50)), awardRatesFor('cea', '2026/27').rate);
        assert.equal(settledRateFor(P(40)), awardRatesFor('cea', '2025/26').rate);
    });

    test('a stale rate left in storage is never read (invariant 8; contracts-b-6)', () => {
        // The legacy `rate`/`rates` keys still sit on devices that had them. Read "as a fallback" by a
        // later edit, they would price a member at a pre-award rate — the failure class invariant 8
        // exists to end, and every case above runs with them absent, so none of them would notice.
        _ls.set(SK.rate, '19.99');
        _ls.set(SK.rates, JSON.stringify({ '2025/26': 19.99, '2026/27': 19.99 }));
        try {
            assert.equal(settledRate('cea', { label: '2026/27' }), awardRatesFor('cea', '2026/27').rate);
            assert.equal(settledRate('cea', { label: '2025/26' }), awardRatesFor('cea', '2025/26').rate);
            assert.equal(settledRate('cea', { label: '2099/00' }), GRADES.cea.rate);
            assert.equal(settledRateFor(P(50)), awardRatesFor('cea', '2026/27').rate);
        } finally {
            _ls.delete(SK.rate);
            _ls.delete(SK.rates);
        }
    });
});

// ── NO MEMBER-LEVEL PENSION IS STORED (paycalc-3-15) ─────────────────────────────────────────────
// `SK.pension` was written on every settings keystroke and read only into a field that the payslip's
// own paint replaced in the same start-up — no figure ever came from it, but every backup carried it,
// and the rules file described it as the default later payslips inherit. Each payslip keeps its own
// figure; one with none takes its period default.
describe('saveSettings stores no member-level pension', () => {
    test('a save writes nothing under the retired pension key', async () => {
        const { saveSettings } = await import('../paycalc-settings.js');
        beNobody();
        _ls.clear(); _ls.set(SK.grade, 'cea');
        const els = /** @type {Record<string, any>} */ ({});
        global.document = /** @type {any} */ ({ getElementById: (/** @type {string} */ id) => (els[id] ??= { value: '', checked: false }) });
        els.periodSelect = { value: String(getPeriods()[20].num) };
        els.gradeSelect = { value: 'cea' };
        els.pensionAmt = { value: '0.00' };
        saveSettings();
        assert.equal(_ls.get(SK.pension), undefined, 'a member-level pension default was written');
    });
});

// ── periodRate — the rate a payslip was paid at, one answer for the rate field and the summary ───
// The Settings summary worked this out for itself beside updateRateForPeriod until both asked here.
// Paydays from the real grid: 24 Oct 2025 and 28 Aug 2026 are the two award payslips.
describe('periodRate — the rate a payslip was PAID at', () => {
    const TY = (/** @type {string} */ l) => /** @type {any} */ (PERIOD_CONFIG.TAX_YEARS.find((/** @type {any} */ t) => t.label === l));
    const P = (/** @type {number} */ n) => /** @type {any} */ (getPeriods().find((/** @type {any} */ p) => p.num === n));
    test('fixture: P44 and P55 are the award payslips, and each year has a rate before its award', () => {
        assert.equal(P(44).payday.toDateString(), 'Fri Oct 24 2025');
        assert.equal(P(55).payday.toDateString(), 'Fri Aug 28 2026');
        for (const l of ['2025/26', '2026/27']) assert.notEqual(awardRatesFor('cea', l).pre, awardRatesFor('cea', l).rate);
    });
    test('a payslip before its year\'s award was paid the rate before it, and says so', () => {
        assert.deepEqual(periodRate(TY('2025/26'), P(43)), { rate: awardRatesFor('cea', '2025/26').pre, preAward: true });
        assert.deepEqual(periodRate(TY('2026/27'), P(54)), { rate: awardRatesFor('cea', '2026/27').pre, preAward: true });
    });
    test('from the award payslip on, the year\'s settled rate', () => {
        assert.deepEqual(periodRate(TY('2025/26'), P(44)), { rate: awardRatesFor('cea', '2025/26').rate, preAward: false });
        assert.deepEqual(periodRate(TY('2026/27'), P(55)), { rate: awardRatesFor('cea', '2026/27').rate, preAward: false });
    });
    test('the Settings summary says "pre-rise" beside the rate of a payslip paid before the award, and only there', async () => {
        // The collapsed card is the one place the rate is on screen without opening Settings. Without
        // the two words, a pre-award payslip shows the lower rate beside the year, as though that were
        // the year's rate.
        const { settingsSummary } = await import('../paycalc-settings.js');
        const { pre, rate } = awardRatesFor('cea', '2026/27');
        assert.equal(settingsSummary(TY('2026/27'), P(54)), `✓ 2026/27 — £${pre.toFixed(2)}/hr · pre-rise`);
        assert.equal(settingsSummary(TY('2026/27'), P(55)), `✓ 2026/27 — £${rate.toFixed(2)}/hr`);
    });
});

// ── THE RATE'S LABEL SAYS "current rate" ONLY FOR THE RATE PAID TODAY (5 Dec 2026) ───────────────
// A 2025/26 payslip after that year's award showed "2025/26 · current rate" beside its post-rise rate while
// the member's rate today is 2026/27's. Through the real updateRateForPeriod, at a pinned clock.
describe('updateRateForPeriod — "current rate" only for the rate paid today', () => {
    const TY = (/** @type {string} */ l) => /** @type {any} */ (PERIOD_CONFIG.TAX_YEARS.find((/** @type {any} */ t) => t.label === l));
    const P = (/** @type {number} */ n) => /** @type {any} */ (getPeriods().find((/** @type {any} */ p) => p.num === n));
    /** Everything the rate field's painter wrote for payslip `n` of `year`, on day `now`. */
    const paintedAt = async (/** @type {Date} */ now, /** @type {string} */ year, /** @type {number} */ n) => {
        const { updateRateForPeriod } = await import('../paycalc-settings.js');
        const els = /** @type {Record<string, any>} */ ({});
        global.document = /** @type {any} */ ({ getElementById: (/** @type {string} */ id) => (els[id] ??= { value: '', textContent: '', hidden: false }) });
        mock.timers.enable({ apis: ['Date'], now });
        try { updateRateForPeriod(TY(year), P(n)); } finally { mock.timers.reset(); }
        return els;
    };
    const labelAt = async (/** @type {Date} */ now, /** @type {string} */ year, /** @type {number} */ n) =>
        (await paintedAt(now, year, n)).rateYearLabel.textContent;
    const NOV_2026 = new Date(2026, 10, 25, 12);   // 2026/27, after its 28 Aug award
    test('an earlier year\'s payslip after its award: that year\'s post-rise rate, never "current"', async () => {
        assert.equal(await labelAt(NOV_2026, '2025/26', 48), '2025/26 · post-rise rate');
    });
    test('this year\'s payslip after its award: the current rate', async () => {
        assert.equal(await labelAt(NOV_2026, '2026/27', 58), '2026/27 · current rate');
    });
    test('this year\'s payslip before its award: the pre-rise rate', async () => {
        assert.equal(await labelAt(NOV_2026, '2026/27', 54), '2026/27 · pre-rise rate');
    });
    test('this year\'s award not yet paid: a payslip after it shows the post-rise rate, not today\'s', async () => {
        assert.equal(await labelAt(new Date(2026, 6, 15, 12), '2026/27', 58), '2026/27 · post-rise rate');
    });
    // THE FIGURE BESIDE THE LABEL, AND THE SENTENCE UNDER IT. Every test above reads the label alone; the
    // rate box itself could be left blank, and the sentence that explains a lower rate dropped, with
    // each of them green. The rates are read off the award table, so no figure is pinned here.
    test('the rate box holds the rate the payslip was paid at — read-only — and a pre-rise payslip says why it is lower', async () => {
        const { pre, rate } = awardRatesFor('cea', '2026/27');
        assert.notEqual(pre, rate, 'premise: 2026/27 has a rate before its award');
        const before = await paintedAt(NOV_2026, '2026/27', 54);
        assert.equal(before.hourlyRate.value, /** @type {number} */ (pre).toFixed(2));
        assert.equal(before.hourlyRate.readOnly, true, 'the rate is fixed by grade: never typed (invariant 8)');
        assert.equal(before.rateStepNote.textContent,
            'This payslip was paid before the 28 Aug pay rise — later payslips switch to the new rate automatically.');
        assert.equal(before.rateStepNote.hidden, false);
        const after = await paintedAt(NOV_2026, '2026/27', 58);
        assert.equal(after.hourlyRate.value, rate.toFixed(2));
        assert.equal(after.rateStepNote.textContent, '', 'a payslip at the settled rate has nothing to explain');
        assert.equal(after.rateStepNote.hidden, true);
    });
    // 2027/28 was offered before any 2027 award was agreed (owner, 23 Dec 2026): the rate carries on, and says so.
    test('a year with no pay rise on record keeps today\'s rate, and says that is what it is', async () => {
        const page = await paintedAt(NOV_2026, '2027/28', 63);
        assert.equal(page.hourlyRate.value, awardRatesFor('cea', '2026/27').rate.toFixed(2));
        assert.match(page.rateYearLabel.textContent, /^2027\/28 · current rate$/);
        assert.equal(page.rateStepNote.textContent, 'There’s no pay rise on record for 2027/28 yet, so this uses the rate you’re on now. It updates automatically once a rise reaches your payslip.');
        assert.equal(page.rateStepNote.hidden, false);
    });
});

describe('getPensionDefault — delegates to getPensionForPeriod for a dated period', () => {
    test('a period with a payday returns that period-step pension (not just the flat default)', () => {
        // A payday in an OLDER pension era must return the historic step, proving the payday branch
        // delegates to getPensionForPeriod rather than always returning GRADES.pension.
        const payday = new Date(2025, 6, 1); // 1 Jul 2025
        assert.equal(getPensionDefault({ payday }), getPensionForPeriod('cea', payday));
        // sanity: the historic step differs from today's flat default, so this actually exercises delegation
        assert.notEqual(getPensionForPeriod('cea', payday), GRADES.cea.pension);
    });
    test('no payday → the grade flat pension default', () => {
        assert.equal(getPensionDefault({}), GRADES.cea.pension);
        assert.equal(getPensionDefault(null), GRADES.cea.pension);
    });
});

// ── OUT OF THE PENSION SCHEME (v21.64) ───────────────────────────────────────────────────────────
//
// Organised by what a wrong answer COSTS, not by function. Both directions are money, and only one
// of them is visible: answering "the scheme rate" for somebody who has withdrawn understates her
// take-home by the whole contribution on every payslip she has not hand-edited, and it does so
// silently — the figure looks exactly like everyone else's. Answering "£0" for somebody still IN
// the scheme is the opposite error and would be spotted the same day, because the take-home would
// be too high by the same contribution.
//
// These assert through `getPensionDefault` deliberately. It is the one function the field default,
// calculate()'s fallback, the HPP estimate and the year summary all consult, so a case that passes
// here is a case those four cannot disagree about.
describe('getPensionDefault — a member who is not in the pension scheme', () => {
    // ⚠️ THIS BLOCK USED TO ASSERT THE DEFECT. Until v21.78 its first case read "opted out → £0 for
    // EVERY period, including a historic pension era", which is precisely what external review
    // found and what was then reproduced in a browser: a 2025/26 payslip's deduction went
    // £160.78 → £0.00 and its take-home rose £115.92 because the member ticked a box in August
    // 2026. The test passed throughout, because it had encoded the behaviour rather than the
    // requirement. Left recorded here: a test can only defend the question it was asked.
    const OUT_FROM = 56;
    const optedOutFrom = (/** @type {number} */ p) =>
        _ls.set(SK.pensionTimeline, JSON.stringify([{ from: p, out: true }]));

    test('a payslip BEFORE she left keeps the scheme default for its own era', () => {
        optedOutFrom(OUT_FROM);
        const payday = new Date(2025, 6, 1);
        assert.equal(getPensionDefault({ num: OUT_FROM - 1, payday }), getPensionForPeriod('cea', payday), 'the payslip just before');
        assert.equal(getPensionDefault({ num: 37, payday }), getPensionForPeriod('cea', payday), 'the reproduced case: a prior tax year');
        assert.equal(getPensionDefault({ num: 1, payday }), getPensionForPeriod('cea', payday));
    });

    test('the payslip she named, and every one after it, is £0', () => {
        optedOutFrom(OUT_FROM);
        assert.equal(getPensionDefault({ num: OUT_FROM, payday: new Date(2026, 7, 28) }), 0);
        assert.equal(getPensionDefault({ num: OUT_FROM + 9, payday: new Date(2026, 7, 28) }), 0);
        assert.equal(getPensionDefault({ num: 999, payday: new Date(2026, 7, 28) }), 0, 'with no end, the spell runs on');
    });

    test('with no payslip in hand the answer is the scheme default, not £0', () => {
        // Reached on the field paint before a period is resolved. Answering "out" because the
        // newest change says so would be the retroactive bug in miniature.
        optedOutFrom(OUT_FROM);
        assert.equal(getPensionDefault({}), GRADES.cea.pension);
        assert.equal(getPensionDefault(null), GRADES.cea.pension);
        assert.equal(getPensionDefault(), GRADES.cea.pension);
    });

    test('rejoining restores the scheme WITHOUT restoring it to the months she was out', () => {
        _ls.set(SK.pensionTimeline, JSON.stringify([
            { from: OUT_FROM, out: true }, { from: 95, out: false },
        ]));
        const payday = new Date(2026, 7, 28);
        assert.equal(getPensionDefault({ num: OUT_FROM, payday }), 0);
        assert.equal(getPensionDefault({ num: 94, payday }), 0);
        assert.equal(getPensionDefault({ num: 95, payday }), getPensionForPeriod('cea', payday));
    });

    test('no timeline restores the scheme default — nothing else changed', () => {
        // The state of every member but one, and the answer that changes no stored figure: absent, blank or empty.
        const payday = new Date(2025, 6, 1);
        for (const stored of [null, '', '[]']) {
            if (stored === null) _ls.delete(SK.pensionTimeline); else _ls.set(SK.pensionTimeline, stored);
            assert.equal(getPensionDefault({ num: 60, payday }), getPensionForPeriod('cea', payday), `timeline ${JSON.stringify(stored)}`);
            assert.equal(getPensionDefault({}), GRADES.cea.pension);
        }
        _ls.delete(SK.pensionTimeline);
    });

    test('a timeline that will not parse fails SAFE — still in the scheme, still deducting', () => {
        // The unsafe direction is the one that silently stops a real deduction, so anything this
        // cannot read whole must land on "contributing". Parsing itself is covered case-by-case in
        // paycalc-pension.test.mjs; this asserts the CONSUMER inherits that answer.
        for (const junk of ['1', 'true', '{}', '[{"from":56}]', '[{"from":"56","out":true}]', 'null']) {
            _ls.set(SK.pensionTimeline, junk);
            assert.equal(isPensionOptedOut({ num: 60 }), false, `"${junk}" must not read as opted out`);
            assert.equal(getPensionDefault({ num: 60 }), GRADES.cea.pension);
        }
        _ls.delete(SK.pensionTimeline);
    });
});

// ── THE ROSTER NAMES A DIFFERENT GRADE: ASK, NEVER APPLY (owner, 10 Nov 2026) ────────────────────
// A saved grade outranks the roster role, so a member moved from CEA to CES kept CEA rates with nothing
// saying so. The page now asks — and only in the one situation that needs a question.
describe('gradeToOffer — when the page asks whether to use the roster\'s grade', () => {
    test('a member the roster moved to CES, still on CEA here, is offered CES — and the reverse', () => {
        assert.equal(gradeToOffer('cea', 'CES', null), 'ces');
        assert.equal(gradeToOffer('ces', 'CEA', null), 'cea');
    });
    test('nothing is asked when the two agree', () => {
        assert.equal(gradeToOffer('cea', 'CEA', null), null);
        assert.equal(gradeToOffer('ces', 'CES', null), null);
    });
    test('a "Keep" is remembered against the grade it declined — and only that grade', () => {
        assert.equal(gradeToOffer('cea', 'CES', 'ces'), null, 'asked again after the member said keep');
        assert.equal(gradeToOffer('ces', 'CEA', 'ces'), 'cea', 'a keep against CES silenced a different question');
    });
    test('nothing saved yet: no question — the page adopts the roster\'s grade itself', () => {
        assert.equal(gradeToOffer('', 'CES', null), null);
        assert.equal(gradeToOffer(null, 'CES', null), null);
        assert.equal(gradeToOffer('zzz', 'CES', null), null, 'an unrecognised saved value is not a grade to compare');
    });
    test('a role with no confirmed rates is never offered a grade — the page refuses instead', () => {
        for (const role of ['Dispatcher', 'Management', '', null, undefined]) {
            assert.equal(gradeToOffer('cea', role, null), null, `${role} was offered a grade`);
        }
    });
    // A grade has a DATE (roleHistory, owner 13 Nov 2026): the page compares against the grades the roster
    // gives over the payslip on screen, so a promotion released days early asks nothing about the payslips
    // worked before it, nor about the one it starts part-way through.
    test('the roster\'s grades over the payslip on screen: a saved grade that is either of them is not contradicted', () => {
        assert.equal(gradeToOffer('cea', ['CEA'], null), null, 'a payslip worked wholly as a CEA');
        assert.equal(gradeToOffer('cea', ['CEA', 'CES'], null), null, 'the payslip the promotion starts in, saved CEA');
        assert.equal(gradeToOffer('ces', ['CEA', 'CES'], null), null, 'the same payslip, saved CES');
        assert.equal(gradeToOffer('cea', ['CES'], null), 'ces', 'the first payslip worked wholly as a CES asks');
        assert.equal(gradeToOffer('ces', ['CES', 'Management'], null), null, 'a move into management: the saved grade is one of them');
        assert.equal(gradeToOffer('cea', ['CES', 'Management'], null), null, 'two grades, neither saved: one grade cannot price it, so none is offered');
    });
});

// ── WHICH PAY GRADE A ROLE IS (v21.78) ───────────────────────────────────────────────────────────
//
// `gradeForRole` had no test anywhere in the repo, and it is the function every figure on the page
// eventually hangs off: `loadSettings` calls it to auto-detect a member's grade, and the grade
// picks the hourly rate, every premium bucket, the Holiday Pay Premium base and the back-pay
// accrual. Organised by what a wrong answer COSTS, and the two directions are not remotely equal:
//
//   · SOMEBODY ELSE'S RATE is the expensive one and it is SILENT. Map 'CES' to 'cea' and every
//     supervisor is computed at the CEA rate — the figure is complete, formatted, plausible, and
//     wrong by the gap asserted below on contracted basic alone, before a single premium hour.
//     Nothing on screen says so, because nothing knows.
//   · A REFUSAL the app did not mean costs a CEA or a CES the calculator entirely — loud, and the
//     member reports it the same day. It is still a bug, which is why the positive cases are here.
//
// The third case is the one `.claude/rules/paycalc.md` invariant 13 names: a role with no confirmed
// rates gets NO figure, not a caption over somebody else's. `null` is what makes that possible, so
// it is a return value with a job, not an absence.
describe('gradeForRole — the role → pay-grade map every figure hangs off', () => {
    test('a CES is a CES and a CEA a CEA, and the gap is the reason that matters', () => {
        assert.equal(gradeForRole('CES'), 'ces');
        // Stated as MONEY, not as a string match: what a wrong mapping costs is this, per payslip,
        // on contracted hours alone. Derived from the real tables so an award never churns it.
        const perPeriod = (GRADES.ces.rate - GRADES.cea.rate) * GRADES.ces.contr;
        assert.ok(perPeriod > 100,
            `the two grades must be far enough apart for this test to mean anything (gap £${perPeriod.toFixed(2)})`);
        assert.equal(gradeForRole('CEA'), 'cea');
    });

    test('a role with no confirmed rates gets NULL, never a fallback grade', () => {
        // invariant 13. A role with no rates gives a payslip no grade, and every consumer then falls
        // back to `GRADES.cea` until the page refuses, so returning a grade here for an unmodelled
        // role is not a smaller error than a wrong one — it is the same error, arriving quietly.
        for (const role of ['Dispatcher', 'Management', 'Other Staff', 'Supervisor', 'CEA ', 'cea', '', null, undefined]) {
            assert.equal(gradeForRole(/** @type {any} */ (role)), null,
                `"${String(role)}" was handed a pay grade the app has no rates for`);
        }
    });

    test('and every role the REAL roster carries is answered deliberately', () => {
        // Derived from the file that owns the roster rather than from a list kept here, so a role
        // added to the establishment fails HERE — where the answer is decided — instead of handing
        // that person a plausible CEA estimate on a page nobody thought about.
        const KNOWN = { CEA: 'cea', CES: 'ces', Dispatcher: null, Management: null, 'Other Staff': null };
        const roles = [...new Set(teamMembers.map(m => m.role))];
        assert.ok(roles.length >= 2, 'the roster produced no roles — this case is checking nothing');
        for (const role of roles) {
            assert.ok(role in KNOWN, `the roster carries a role this test has never decided about: ${role}`);
            assert.equal(gradeForRole(role), KNOWN[/** @type {'CEA'} */ (role)], `role ${role}`);
        }
    });
});

// ── THE JOINING PERIOD'S PENSION (seams 1 and 2 of the v23.63 mutation sweep) ─────────────────────
//
// `periodDefaultPension(p)` is `getPensionDefault(p) × getProRateFactor(p)`, rounded to the penny,
// and DELETING THE PRO-RATE FACTOR LEFT EVERY SUITE IN THIS REPO GREEN. So did deleting the same
// multiplication from `computeYearSoFar`. Two copies of one rule, neither protected.
//
// What a wrong answer COSTS, and the directions are not symmetrical:
//
//   · NOT PRO-RATING is the silent one. A member who joined ten days before the cut-off is shown a
//     full period's pension deduction. It comes off gross BEFORE tax and NI, so the error is not
//     confined to one line — it moves the tax, the National Insurance and the take-home together,
//     and every figure stays perfectly plausible. Nothing is out of range, nothing says "this was
//     built for a whole period", and the one member it happens to is a new starter with no earlier
//     payslip from this employer to compare against. It is their FIRST payslip that is wrong.
//   · PRO-RATING SOMEBODY WHO SHOULD NOT BE is the other direction and has a real population: a
//     secondment return carries `startDate` (to suppress the shifts before they came back) with
//     `noProRate: true`, because their pay and leave are full-year. Scaling their pension
//     understates the deduction and OVERSTATES take-home, which is the direction a member does not
//     query.
//
// Every figure is derived from the real period grid and the real pension table, so an award or a
// pension step moves these cases rather than breaking them.

/** Put a single member on the (mocked) roster and make them the session. */
function beMember(/** @type {any} */ fields) {
    _members.length = 0;
    _members.push({ name: 'Z. Joiner', role: 'CEA', ...fields });
    _session = /** @type {any} */ ({ name: 'Z. Joiner' });
}
function beNobody() { _members.length = 0; _session = null; }

/** The real 2026/27 tax year, so the post-award rates and the current pension step apply. */
const TY_2627 = () => PERIOD_CONFIG.TAX_YEARS.find(/** @param {any} t */ t => t.label === '2026/27');
const periodsInYear = () => {
    const ty = TY_2627();
    return getPeriods().filter(/** @param {any} p */ p => p.num - 48 >= ty.first && p.num - 48 <= ty.last);
};
/** Joined `days` days before this period's cut-off — so the factor is days/28, never 0 or 1. */
function joinedPartWay(/** @type {any} */ p, /** @type {number} */ days) {
    const d = new Date(p.cutoff);
    d.setDate(d.getDate() - (days - 1));
    return d;
}

describe('the joining period’s pension is pro-rated — and only for somebody who should be', () => {
    test('a part-period joiner pays part of the contribution, to the penny', () => {
        const p = periodsInYear()[6];
        beMember({ startDate: joinedPartWay(p, 10) });

        const factor = getProRateFactor(p);
        assert.ok(factor > 0 && factor < 1, `the fixture is not a part period (factor ${factor})`);

        const full = getPensionDefault(p);
        assert.ok(full > 0, 'no scheme pension on record for this period — the case proves nothing');
        assert.equal(periodDefaultPension(p), parseFloat((full * factor).toFixed(2)));

        // Stated as MONEY, because that is what a missing factor costs. It is not a rounding
        // difference; it is most of a pension contribution, taken off gross before tax and NI.
        const missed = full - periodDefaultPension(p);
        assert.ok(missed > 90, `a dropped pro-rate would overstate the deduction by £${missed.toFixed(2)} — too small a gap to prove anything`);
    });

    test('a secondment return is NOT pro-rated — `noProRate` is what says so', () => {
        const p = periodsInYear()[6];
        beMember({ startDate: joinedPartWay(p, 10), noProRate: true });
        assert.equal(getProRateFactor(p), 1);
        assert.equal(periodDefaultPension(p), getPensionDefault(p));
        // The same fixture WITHOUT the flag must differ, or this case is passing on the date rather
        // than on the flag it names.
        beMember({ startDate: joinedPartWay(p, 10) });
        assert.notEqual(periodDefaultPension(p), getPensionDefault(p));
    });

    test('a long-server with no start date pays the full contribution', () => {
        const p = periodsInYear()[6];
        beMember({});
        assert.equal(getProRateFactor(p), 1);
        assert.equal(periodDefaultPension(p), getPensionDefault(p));
        beNobody();
        assert.equal(periodDefaultPension(p), getPensionDefault(p), 'no session at all must behave like a long-server, not throw');
    });

    test('a payslip entirely before they joined has no contribution at all', () => {
        // Factor 0 is a real value the ladder must carry through, not a falsy case that quietly
        // becomes 1 — and it is the one assertion here that a `?? 1` fallback would fail.
        const ps = periodsInYear();
        beMember({ startDate: joinedPartWay(ps[6], 10) });
        assert.equal(getProRateFactor(ps[2]), 0);
        assert.equal(periodDefaultPension(ps[2]), 0);
    });

    test('the figure is a 2dp MONEY value, not a raw float', () => {
        // The field writes it with `.toFixed(2)`, and `readFormData` compares a typed figure against
        // it within half a penny to decide whether the member overrode the default. An unrounded
        // value here would make that comparison ask a slightly different question.
        const p = periodsInYear()[6];
        beMember({ startDate: joinedPartWay(p, 9) });
        const v = periodDefaultPension(p);
        assert.equal(v, parseFloat(v.toFixed(2)));
        assert.notEqual(getPensionDefault(p) * getProRateFactor(p), v, 'the raw product is already 2dp — this case proves nothing');
    });

    // ONE RULE, NOT THREE (28 Nov 2026): the field's figure and the figure a saved payslip with no
    // pension of its own is priced on (paycalc-hpp-reads.js → savedPeriodPension) were each a copy of
    // "default × pro-rate". Both now ask `joinerDefaultPension`; this sweep holds every payslip of the
    // grid, for joiners on every day of a period and the three who are never scaled, to that product
    // rounded to the penny, restated below — strictly equal for every member and payslip swept here.
    test('every payslip prices on one default pension, to the penny', async () => {
        const { savedPeriodPension } = await import('../paycalc-hpp-reads.js');
        const ps = getPeriods(), anchor = periodsInYear()[6];
        const who = [{}, { startDate: joinedPartWay(anchor, 10), noProRate: true },
            ...Array.from({ length: 28 }, (_, i) => ({ startDate: joinedPartWay(anchor, i + 1) }))];
        let scaled = 0;
        for (const fields of who) {
            beMember(fields);
            for (const p of ps) {
                const f = getProRateFactor(p), full = getPensionDefault(p);
                if (f > 0 && f < 1) scaled++;
                // To the penny, all three (22 Dec 2026): a saved payslip was priced on the unrounded product, a
                // fraction of a penny from the field's figure — and so from the result card's take-home.
                const penny = parseFloat(((parseFloat(String(full)) || 0) * f).toFixed(2));
                assert.equal(joinerDefaultPension(p), penny, `P${p.num}: the default moved`);
                assert.equal(savedPeriodPension(p, null, f), penny, `P${p.num}: a saved payslip's pension moved`);
                assert.equal(periodDefaultPension(p), penny, `P${p.num}: the field's figure moved`);
            }
        }
        assert.ok(scaled >= 27, `the sweep reached ${scaled} part periods — too few to prove the joining case`);
        beNobody();
    });

    test('no period in hand returns the bare default — the boot paint, before a payslip is resolved', () => {
        beMember({ startDate: joinedPartWay(periodsInYear()[6], 10) });
        assert.equal(periodDefaultPension(null), GRADES.cea.pension);
        assert.equal(periodDefaultPension(undefined), GRADES.cea.pension);
    });
});

// ── AND THE YEAR CARD MUST NOT DISAGREE WITH THE FIELD ───────────────────────────────────────────
//
// `computeYearSoFar` re-runs the calculator headlessly over every entered payslip and multiplies the
// SAME two things by hand: `getPensionDefault(p) * proRate`. Two copies of one rule in two modules,
// which is the exact shape of the v18.84 year-summary defect — the card and the calculator reporting
// different money for the same payslip, both plausible, neither flagged.
//
// So the property is asserted rather than each copy separately: for a joiner, the pension the YEAR
// ENGINE actually used must be the pension the FIELD would have shown. It is recovered from the
// engine's own output (taxable = gross − pension) rather than read out of it, which is what makes
// this a test of the assembly and not of the expression.
//
// The year engine once priced the UNROUNDED default while the field rounded to the penny: under half a
// penny of pension, but enough to move the tax (the sweep below). Both are the one rounded figure now.
// A dropped pro-rate at either end moves the same comparison by ninety pounds, which is the distance
// the first case is watching.
describe('the pay field and the year card agree about a joiner’s pension', () => {
    /** Run the real year engine over one entered payslip and hand back what it and the field say. */
    function priceOnePayslip(/** @type {any} */ p, { london = 1 } = {}) {
        const ty = TY_2627();
        _ls.clear();
        _ls.set(SK.grade, 'cea');
        _ls.set(periodKey(p.num), JSON.stringify({ otH: 4, otM: 0 }));
        const now = new Date(p.payday);
        now.setDate(now.getDate() + 1);
        const y = computeYearSoFar(ty, { taxCode: '1257L', plan: 'none', pgLoan: false, now });
        // Rebuild the gross the engine priced, from the same REAL settings module it read. Nothing
        // here is a restatement of the engine's own line — every input comes from the shipped code.
        const g = computeGross({
            rate:     getRateForPeriod(p, 'cea', ty.label, settledRate('cea', ty)),
            effContr: getEffectiveContr(p),
            satHrs: 0, bhHrs: 0, bhOtHrs: 0,
            oHrs: 4, rHrs: 0, sHrs: 0, bHrs: 0, peerDays: 0,
            london:   getLondonAllowanceForPeriod(p, ty) * london,
            otherAdj: 0,
        });
        return { y, engine: g.gross - y.taxable, field: periodDefaultPension(p) };
    }

    test('the pension the year engine used is the one the field would show', () => {
        const p = periodsInYear()[4];
        beMember({ startDate: joinedPartWay(p, 10) });
        const { y, engine, field } = priceOnePayslip(p, { london: getProRateFactor(p) });
        assert.equal(y.entered, 1, 'the fixture did not reach the engine — nothing below means anything');
        assert.ok(Math.abs(engine - field) < 0.005,
            `the year card priced this payslip's pension at £${engine.toFixed(4)} and the field would show £${field.toFixed(2)}`);

        // …and the agreement is not the trivial one: without the pro-rate at either end the two
        // would stand this far apart.
        const gapIfEitherDropped = getPensionDefault(p) - field;
        assert.ok(gapIfEitherDropped > 90,
            `a divergence would only be £${gapIfEitherDropped.toFixed(2)} — the fixture is too close to a full period`);
    });

    // TO THE PENNY, AND SO TO THE POUND OF TAX (review, 22 Dec 2026). The year engine priced a joining payslip on the
    // UNROUNDED default, the result card on the box's two decimals: under half a penny of pension, which the
    // whole-pound floor on taxable pay turns into 20p of tax — the year so far was not the sum of the payslips shown.
    test('a joining payslip left on its default pension is priced exactly as the result card prices it', () => {
        const p = periodsInYear()[4];
        let between = 0;
        for (let days = 1; days <= 27; days++) {
            beMember({ startDate: joinedPartWay(p, days) });
            const f = getProRateFactor(p), { y, engine, field } = priceOnePayslip(p, { london: f });
            if (Math.abs(getPensionDefault(p) * f - field) > 1e-9) between++;
            const card = pricePayslip({ gross: engine + y.taxable, pension: field, taxCode: '1257L', thresholds: getThresholds('2026/27'), plan: 'none', pgLoan: false });
            assert.equal(y.net.toFixed(2), card.net.toFixed(2), `joined ${days} days before the cut-off: the year so far and the result card disagree`);
            assert.equal(y.tax.toFixed(2), card.tax.toFixed(2), `${days} days: income tax`);
        }
        assert.ok(between >= 20, `only ${between} of 27 defaults land between two pennies — the sweep proves little`);
    });

    test('and they agree for a long-server too — the case with no pro-rate in it at all', () => {
        const p = periodsInYear()[4];
        beMember({});
        const { engine, field } = priceOnePayslip(p);
        assert.ok(Math.abs(engine - field) < 0.005);
        assert.equal(field, getPensionDefault(p), 'a long-server must be charged the whole contribution');
    });
});

// ── THE SETTINGS SAVE PATCHES THE ON-SCREEN PAYSLIP'S PENSION (72-hour review) ──────────────────────
//
// `confirmSettings` writes the pension field into the saved period it is showing. It did so with
// `parseFloat(raw) || 0`, which broke both halves of the round trip `readFormData` keeps:
//   · a value EQUAL to the period default was stored as a number, not null — freezing that payslip
//     onto today's default so it stops following `PENSION_STEPS` (the 28 Aug £147.36 → £151.86 step
//     is exactly the kind of change it would then silently ignore);
//   · "£151.86", a figure pasted from the payslip, parsed to NaN → 0, a £0 opt-out nobody chose.
// Driven through the REAL confirmSettings over a fake DOM, so the call site is what is tested.
describe('confirmSettings — the pension it writes into the viewed payslip obeys the round trip', () => {
    // Fake timers, so a move after the save would be seen (`mock.timers.runAll`, below) and a callback that throws on this
    // fake page fails the test that queued it.
    beforeEach(() => { mock.timers.enable({ apis: ['setTimeout'] }); });
    afterEach(() => { try { mock.timers.runAll(); } finally { mock.timers.reset(); } });

    /** @type {Record<string, any>} */ let els = {};
    const makeEl = () => {
        /** @type {any} */ const el = {
            value: '', checked: false, textContent: '', innerHTML: '', disabled: false, style: {},
            dataset: {}, classList: { add() {}, remove() {}, toggle() {}, contains: () => false },
            setAttribute() {}, getAttribute: () => null, closest: () => null, appendChild() {},
            querySelector: () => null,
        };
        el.ownerDocument = { createElement: () => makeEl(), createTextNode: () => ({}) };
        return el;
    };
    /** Save Settings on payslip `p` with the pension field reading `raw`; return what was stored. */
    async function saveWithPension(/** @type {any} */ p, /** @type {string} */ raw) {
        const { confirmSettings } = await import('../paycalc-settings.js');
        els = {};
        global.document = /** @type {any} */ ({ getElementById: (/** @type {string} */ id) => (els[id] ??= makeEl()) });
        els.periodSelect = makeEl(); els.periodSelect.value = String(p.num);
        els.gradeSelect  = makeEl(); els.gradeSelect.value = 'cea';
        els.taxCode      = makeEl(); els.taxCode.value = '1257L';
        els.studentLoan  = makeEl(); els.studentLoan.value = 'none';
        els.pensionAmt   = makeEl(); els.pensionAmt.value = raw;
        _ls.set(periodKey(p.num), JSON.stringify({ otH: 4, otM: 0 }));
        confirmSettings(() => {});
        return JSON.parse(/** @type {string} */ (_ls.get(periodKey(p.num)))).pension;
    }
    /** A 2026/27 payslip on or after the 28 Aug 2026 award step, so its default is the current era. */
    const postAward = () => /** @type {any} */ (periodsInYear().find(
        /** @param {any} p */ p => p.payday >= new Date(2026, 7, 28)));
    const fresh = () => { beNobody(); _ls.clear(); _ls.set(SK.grade, 'cea'); };

    test('the period default is stored as NULL, so the payslip keeps following the pension table', async () => {
        fresh();
        const p = postAward();
        const def = periodDefaultPension(p).toFixed(2);
        assert.equal(await saveWithPension(p, def), null,
            `saving Settings over the default £${def} froze it onto the payslip`);
    });

    test('a payslip figure pasted with its £ sign is the default, not a £0 opt-out', async () => {
        fresh();
        const p = postAward();
        assert.equal(await saveWithPension(p, `£${periodDefaultPension(p).toFixed(2)}`), null);
    });

    test('a genuinely different figure is kept, and a typed 0 is still a real opt-out', async () => {
        fresh();
        const p = postAward();
        assert.equal(await saveWithPension(p, '£200.00'), 200);
        assert.equal(await saveWithPension(p, '0'), 0);
        assert.equal(await saveWithPension(p, ''), null, 'blank → the default, never £0');
        assert.equal(await saveWithPension(p, 'abc'), null, 'garbage → the default, never £0');
    });

    // A PERIOD SAVED IN THE WRONG SHAPE IS DAMAGED, NOT SAVED (Nov 2026). A JSON list parses, so the
    // bare `JSON.parse` patch set `.pension` on an array, `JSON.stringify` dropped it, the same bytes
    // went back — and the card said "✓ Settings saved" over a payslip it had not touched. It now asks
    // `parseSavedPeriod`, the Pay screen's own reader, and says the payslip kept its old figure.
    for (const raw of ['[1,2]', '"text"', '7', 'null']) {
        test(`a payslip saved as ${raw} is reported as damaged and left exactly as it was`, async () => {
            fresh();
            const p = postAward();
            const { confirmSettings } = await import('../paycalc-settings.js');
            els = {};
            global.document = /** @type {any} */ ({ getElementById: (/** @type {string} */ id) => (els[id] ??= makeEl()) });
            els.periodSelect = makeEl(); els.periodSelect.value = String(p.num);
            els.gradeSelect  = makeEl(); els.gradeSelect.value = 'cea';
            els.pensionAmt   = makeEl(); els.pensionAmt.value = '£200.00';
            // The feedback line is written by setStatus as a glyph span and a text node: record both.
            /** @type {string[]} */ const said = [];
            els.settingsSaveFeedback = { ...makeEl(), set textContent(/** @type {string} */ t) { said.length = 0; if (t) said.push(t); },
                get textContent() { return said.join(''); },
                appendChild(/** @type {any} */ n) { said.push(n.textContent); return n; },
                ownerDocument: { createElement: () => ({ setAttribute() {}, textContent: '' }),
                    createTextNode: (/** @type {string} */ t) => ({ textContent: t }) } };
            _ls.set(periodKey(p.num), raw);
            let calculated = 0;
            confirmSettings(() => { calculated++; });
            assert.equal(_ls.get(periodKey(p.num)), raw, 'the damaged period is never rewritten');
            assert.match(els.settingsSaveFeedback.textContent, /saved data is damaged and kept its old pension figure/,
                'and the card says so rather than "Settings saved"');
            assert.doesNotMatch(els.settingsSaveFeedback.textContent, /✓/);
            assert.equal(calculated, 1);
        });
    }

    // A WRITE THE DEVICE DID NOT KEEP IS NEVER "SAVED" (Nov 2026). Every settings write reads back; a
    // refused one keeps the card open with the not-saved line, and the year is not marked confirmed.
    /** Save on payslip `p` with `refused` keys refused; return what the card said and what was stored. */
    async function saveRefusing(/** @type {any} */ p, /** @type {string[]} */ refused) {
        const { confirmSettings } = await import('../paycalc-settings.js');
        els = {};
        global.document = /** @type {any} */ ({ getElementById: (/** @type {string} */ id) => (els[id] ??= makeEl()) });
        els.periodSelect = makeEl(); els.periodSelect.value = String(p.num);
        els.gradeSelect  = makeEl(); els.gradeSelect.value = 'cea';
        els.taxCode      = makeEl(); els.taxCode.value = '1257L';
        els.studentLoan  = makeEl(); els.studentLoan.value = 'none';
        els.pensionAmt   = makeEl(); els.pensionAmt.value = '£200.00';
        /** @type {string[]} */ const said = [];
        els.settingsSaveFeedback = { ...makeEl(), set textContent(/** @type {string} */ t) { said.length = 0; if (t) said.push(t); },
            get textContent() { return said.join(''); },
            appendChild(/** @type {any} */ n) { said.push(n.textContent); return n; },
            ownerDocument: { createElement: () => ({ setAttribute() {}, textContent: '' }),
                createTextNode: (/** @type {string} */ t) => ({ textContent: t }) } };
        _ls.set(periodKey(p.num), JSON.stringify({ otH: 4, otM: 0 }));
        _refuse.clear(); refused.forEach(k => _refuse.add(k));
        let calculated = 0;
        try { confirmSettings(() => { calculated++; }); } finally { _refuse.clear(); }
        return { said: els.settingsSaveFeedback.textContent, calculated };
    }

    test('a tax code the device did not keep is "Not saved", and the year is not marked confirmed', async () => {
        fresh();
        const p = postAward();
        const { said, calculated } = await saveRefusing(p, [SK.code]);
        assert.match(said, /Not saved/);
        assert.doesNotMatch(said, /✓/);
        assert.equal(_ls.has(SK.setup), false, 'a refused save marked the settings as set up');
        assert.deepEqual([..._ls.keys()].filter(k => /setup_\d{4}_\d{2}$/.test(k)), [], 'and this year as confirmed');
        assert.equal(calculated, 1);
    });

    test('a refused grade write is "Not saved" too', async () => {
        fresh();
        const { said } = await saveRefusing(postAward(), [SK.grade]);
        assert.match(said, /Not saved/);
    });

    test('a payslip whose pension patch did not keep says so — not "Settings saved"', async () => {
        fresh();
        const p = postAward();
        const { said } = await saveRefusing(p, [periodKey(p.num)]);
        assert.match(said, /pension figure couldn\u2019t be updated on this device/);
        assert.doesNotMatch(said, /✓/);
    });

    test('a confirmed mark the device did not keep is "Not saved"', async () => {
        fresh();
        const { said } = await saveRefusing(postAward(), [SK.setup]);
        assert.match(said, /Not saved/);
    });

    test('the autosave while typing says "Not saved" over a refused write, and takes it down once a write keeps', async () => {
        fresh();
        const p = postAward();
        const { saveSettings } = await import('../paycalc-settings.js');
        await saveRefusing(p, []);                       // builds the fake card
        _refuse.add(SK.code);
        try { assert.equal(saveSettings(), false); } finally { _refuse.clear(); }
        assert.match(els.settingsSaveFeedback.textContent, /Not saved/);
        assert.equal(saveSettings(), true);
        assert.equal(els.settingsSaveFeedback.textContent, '', 'the warning stayed after the setting was kept');
    });

    test('control: nothing refused → "Settings saved"', async () => {
        fresh();
        const { said } = await saveRefusing(postAward(), []);
        assert.match(said, /Settings saved/);
    });

    // NOTHING MOVES ON A TIMER AFTER A SAVE (23 Dec 2026). The card used to fold itself 2.5 s after "✓ Settings saved", and
    // everything under it jumped as a finger came down. The welcome's save folds it in the tap; Save settings never does.
    /** Save payslip `p` over a page whose card body records each open/shut. @param {object} [o] confirmSettings' options */
    const saveWatched = async (o) => {
        fresh();
        const { confirmSettings } = await import('../paycalc-settings.js');
        await saveRefusing(postAward(), []);                      // builds the fake page
        /** @type {boolean[]} */ const opens = [];
        els.settingsBody = { ...makeEl(), contains: () => false,
            dataset: {}, classList: { add() {}, remove() {}, contains: () => false, toggle: (/** @type {string} */ _c, /** @type {boolean} */ on) => { opens.push(on); } } };
        const { outcome } = confirmSettings(() => {}, o);
        return { outcome, opens, confirmSettings };
    };
    test('Save settings leaves its card open and its line up, for good', async () => {
        const { outcome, opens } = await saveWatched();
        assert.equal(outcome, 'saved', 'premise');
        mock.timers.runAll();
        assert.match(els.settingsSaveFeedback.textContent, /Settings saved/);
        assert.deepEqual(opens, [], 'the card moved after the tap was over');
    });
    test('the welcome\'s save folds the card at once, with no line left inside it', async () => {
        const { outcome, opens } = await saveWatched({ foldOnSaved: true });
        assert.equal(outcome, 'saved', 'premise');
        assert.deepEqual(opens, [false], 'folded in the tap itself, not on a timer');
        assert.equal(els.settingsSaveFeedback.textContent, '');
    });
    test('the welcome\'s save that is not whole leaves the card open under its warning', async () => {
        fresh();
        const p = postAward();
        const { confirmSettings } = await import('../paycalc-settings.js');
        await saveRefusing(p, []);
        _refuse.add(periodKey(p.num));
        try { assert.equal(confirmSettings(() => {}, { foldOnSaved: true }).outcome, 'partial'); } finally { _refuse.clear(); }
        assert.match(els.settingsSaveFeedback.textContent, /pension figure couldn\u2019t be updated/);
    });
    test('an edit that keeps ends "Settings saved", so the next Save is seen to answer; one refused says so', async () => {
        await saveWatched();
        const { saveSettings } = await import('../paycalc-settings.js');
        assert.equal(saveSettings(), true);
        assert.equal(els.settingsSaveFeedback.textContent, '');
        _refuse.add(SK.code);
        try { saveSettings(); } finally { _refuse.clear(); }
        assert.match(els.settingsSaveFeedback.textContent, /Not saved/);
    });

    // OUT OF THE SCHEME, SAVE LEAVES A PAYSLIP'S OWN FIGURE DORMANT (shell audit test gap): the box shows the lock's
    // £0.00, and storing it would turn a figure the member typed into a £0 deduction once they rejoin.
    test('Save while out of the scheme leaves the payslip\'s own pension figure as it was', async () => {
        fresh();
        const p = postAward();
        _ls.set(SK.pensionTimeline, JSON.stringify([{ from: p.num - 2, out: true }]));
        const { confirmSettings } = await import('../paycalc-settings.js');
        els = {};
        global.document = /** @type {any} */ ({ getElementById: (/** @type {string} */ id) => (els[id] ??= makeEl()) });
        els.periodSelect = makeEl(); els.periodSelect.value = String(p.num);
        els.gradeSelect  = makeEl(); els.gradeSelect.value = 'cea';
        els.pensionOptOutCheck = makeEl(); els.pensionOptOutCheck.checked = true;
        els.pensionOptOutFrom = makeEl(); els.pensionOptOutFrom.value = String(p.num - 2);
        els.pensionAmt   = makeEl(); els.pensionAmt.value = '0.00';   // the lock's
        _ls.set(periodKey(p.num), JSON.stringify({ otH: 4, otM: 0, pension: 150 }));
        confirmSettings(() => {});
        assert.equal(JSON.parse(String(_ls.get(periodKey(p.num)))).pension, 150, 'the lock\'s £0.00 was stored over her own figure');
    });
});

// ── A FAKE SETTINGS CARD, FOR THE BLOCKS BELOW THAT DRIVE loadSettings / saveSettings ─────────────
//
// A <select> with the two HTML rules these depend on: setting `.value` to a value no option carries
// selects NOTHING (value '' and selectedIndex -1), and a dropdown that gains options while nothing
// has been chosen shows its first one. Everything else is the plain input the module reads.
const classes = () => {
    const s = new Set();
    return {
        add: (/** @type {string} */ x) => s.add(x), remove: (/** @type {string} */ x) => s.delete(x),
        contains: (/** @type {string} */ x) => s.has(x),
        toggle(/** @type {string} */ x, /** @type {boolean} [on] */ on) { (on === undefined ? !s.has(x) : on) ? s.add(x) : s.delete(x); return s.has(x); },
    };
};
const fakeOption = (/** @type {string} */ value = '', /** @type {string} */ text = '') =>
    ({ tagName: 'OPTION', value, textContent: text, disabled: false });
const fakeOptgroup = () => ({ tagName: 'OPTGROUP', label: '', /** @type {any[]} */ children: [],
    appendChild(/** @type {any} */ c) { this.children.push(c); return c; } });
function fakeSelect() {
    /** @type {any} */ const sel = {
        tagName: 'SELECT', /** @type {any[]} */ children: [], classList: classes(),
        _chosen: /** @type {any} */ (null), _cleared: false,
        get options() { return this.children.flatMap((/** @type {any} */ c) => c.tagName === 'OPTGROUP' ? c.children : [c]); },
        get selectedIndex() {
            const opts = this.options;
            if (this._chosen && opts.includes(this._chosen)) return opts.indexOf(this._chosen);
            return this._cleared || !opts.length ? -1 : 0;
        },
        get value() { const i = this.selectedIndex; return i === -1 ? '' : this.options[i].value; },
        set value(v) {
            this._chosen = this.options.find((/** @type {any} */ o) => o.value === String(v)) ?? null;
            this._cleared = !this._chosen;
        },
        set innerHTML(_v) { this.children = []; this._chosen = null; this._cleared = false; },
        get innerHTML() { return ''; },
        appendChild(/** @type {any} */ c) { this.children.push(c); this._cleared = false; return c; },
        insertBefore(/** @type {any} */ c, /** @type {any} */ ref) {
            const nodes = c.nodeType === 11 ? c.children.splice(0) : [c];   // a fragment moves its children
            const i = ref ? this.children.indexOf(ref) : -1;
            if (i === -1) this.children.push(...nodes); else this.children.splice(i, 0, ...nodes);
            this._cleared = false;
            return c;
        },
        querySelector(/** @type {string} */ q) {
            return q === 'optgroup' ? (this.children.find((/** @type {any} */ c) => c.tagName === 'OPTGROUP') ?? null) : null;
        },
        /** @type {Record<string, Function[]>} */ listeners: {},
        addEventListener(/** @type {string} */ t, /** @type {Function} */ f) { (this.listeners[t] ||= []).push(f); },
        fire(/** @type {string} */ t) { for (const f of this.listeners[t] || []) f({ target: this }); },
    };
    return sel;
}
/** An <input>: `value` is always a string, as the page's is. */
const fakeInput = () => {
    let v = '';
    /** @type {any} */ const el = { checked: false, disabled: false, textContent: '', dataset: {}, classList: classes(),
        get value() { return v; }, set value(x) { v = String(x); },
        closest: () => null, setAttribute() {}, focus() {}, querySelector: () => null, style: {},
        // What setStatus builds a ⚠/✓ line with (a card that says "Not saved" is one of these too).
        ownerDocument: { createElement: () => ({ setAttribute() {}, textContent: '' }), createTextNode: (/** @type {string} */ t) => ({ textContent: t }) },
        appendChild(/** @type {any} */ n) { this.textContent += n.textContent; return n; },
        /** @type {Record<string, Function[]>} */ listeners: {},
        addEventListener(/** @type {string} */ t, /** @type {Function} */ f) { (this.listeners[t] ||= []).push(f); },
        fire(/** @type {string} */ t) { for (const f of this.listeners[t] || []) f({ target: this }); } };
    return el;
};
/** @type {Record<string, any>} */ let card = {};
/**
 * The Settings card as the coordinator leaves it before loadSettings: the loan stop's static
 * "No — still deducted" option, then one group per tax year of the payslips the member can see.
 */
async function settingsCard(/** @type {number} */ viewing) {
    const { appendPayslipOptions, visiblePeriods } = await import('../paycalc-periods.js');
    card = {};
    global.document = /** @type {any} */ ({
        getElementById: (/** @type {string} */ id) => (card[id] ??= fakeInput()),
        createElement: (/** @type {string} */ tag) => tag === 'optgroup' ? fakeOptgroup() : fakeOption(),
        createDocumentFragment: () => ({ nodeType: 11, /** @type {any[]} */ children: [],
            appendChild(/** @type {any} */ c) { this.children.push(c); return c; } }),
        activeElement: null,
    });
    card.periodSelect = fakeInput(); card.periodSelect.value = String(viewing);
    card.gradeSelect = fakeInput(); card.gradeSelect.value = 'cea';
    card.taxCode = fakeInput(); card.taxCode.value = '1257L';
    card.studentLoan = fakeInput(); card.studentLoan.value = 'plan2';
    card.pensionOptOutFrom = fakeSelect();
    card.gradeFrom = fakeSelect();   // the page's "use this grade from which payslip?" control (v26.00)
    card.slPaidOffFrom = fakeSelect();
    card.slPaidOffFrom.appendChild(fakeOption('', 'No — still deducted'));
    appendPayslipOptions(card.slPaidOffFrom, visiblePeriods());
}
const chosenText = (/** @type {any} */ sel) => String(sel.options[sel.selectedIndex]?.textContent ?? '');

// ── A PAYSLIP ON RECORD THAT THE LIST NO LONGER OFFERS (paycalc-3-8) ─────────────────────────────
//
// The pension opt-out start and the student-loan stop each name ONE payslip, picked from a list of
// the payslips the member can see. A select set to a value none of its options carries selects
// NOTHING, and that blank used to be read and saved as an answer: `calculate()` read the loan stop
// as "still deducted", the next save erased it, and the same save MOVED the opt-out start to the
// payslip on screen — so every payslip in between got its pension deduction back. Nothing said so.
//
// The list gets shorter in two real ways, and both are here: a start date added after the choice
// was made (the new-starter clamp hides the earlier tax year), and a tax year dropped from the grid
// at a rollover (the period is no longer generated at all).
describe('a payslip on record that the list no longer offers is kept (paycalc-3-8)', () => {
    /** A member who joined in 2026/27, so the lists start at that year's first payslip. */
    const JOINER = { startDate: new Date(2026, 5, 15) };
    /** @type {any} */ let P = null;
    /** @type {any} */ let S = null;
    before(async () => { P = await import('../paycalc-periods.js'); S = await import('../paycalc-settings.js'); });
    beforeEach(() => {
        beNobody();
        _ls.clear(); _ls.set(SK.grade, 'cea'); _ls.set(SK.setup, '1'); _ls.set(SK.sl, 'plan2');
    });
    afterEach(() => { P.setEarliestVisiblePeriod(null); });

    test('a loan stop dated before the list starts is shown, read and kept', async () => {
        P.setEarliestVisiblePeriod(JOINER);
        const RECORDED = P.visiblePeriods()[0].num - 3;
        assert.ok(getPeriods().some((/** @type {any} */ p) => p.num === RECORDED), 'premise: the grid still has that payslip');
        _ls.set(SK.slPaidOff, String(RECORDED));
        await settingsCard(P.todaysPeriodNum());
        S.loadSettings();
        assert.equal(card.slPaidOffFrom.value, String(RECORDED),
            'the control came up blank — and calculate() reads a blank loan stop as "still deducted"');
        assert.match(chosenText(card.slPaidOffFrom), /^Paid \d{1,2} [A-Z][a-z]+ \d{4} · P\d+$/, 'named the way every payslip list names one');
        S.saveSettings();                    // one keystroke in the tax code box
        assert.equal(_ls.get(SK.slPaidOff), String(RECORDED), 'the next save erased the stop');
    });

    test('a pension opt-out dated before the list starts stays where it began', async () => {
        P.setEarliestVisiblePeriod(JOINER);
        const RECORDED = P.visiblePeriods()[0].num - 3;
        const timeline = JSON.stringify([{ from: RECORDED, out: true }]);
        _ls.set(SK.pensionTimeline, timeline);
        await settingsCard(P.todaysPeriodNum());
        S.loadSettings();
        assert.equal(card.pensionOptOutCheck.checked, true, 'premise: still out of the scheme');
        assert.equal(card.pensionOptOutFrom.value, String(RECORDED), 'the control came up blank');
        S.saveSettings();
        assert.equal(_ls.get(SK.pensionTimeline), timeline,
            'the save MOVED the opt-out to the payslip on screen — every payslip between the two got its deduction back');
    });

    test('a payslip the grid no longer generates at all is kept too, and labelled without a guess', async () => {
        const GONE = 48 + PERIOD_CONFIG.FIRST_OFFSET - 5;     // a tax year dropped at a rollover
        assert.ok(!getPeriods().some((/** @type {any} */ p) => p.num === GONE), 'premise: no such period in the grid');
        const timeline = JSON.stringify([{ from: GONE, out: true }]);
        _ls.set(SK.slPaidOff, String(GONE));
        _ls.set(SK.pensionTimeline, timeline);
        await settingsCard(P.todaysPeriodNum());
        S.loadSettings();
        assert.equal(card.slPaidOffFrom.value, String(GONE));
        assert.equal(card.pensionOptOutFrom.value, String(GONE));
        assert.equal(chosenText(card.slPaidOffFrom), 'An earlier payslip, before this list starts');
        S.saveSettings();
        assert.equal(_ls.get(SK.slPaidOff), String(GONE));
        assert.equal(_ls.get(SK.pensionTimeline), timeline);
    });

    test('a select with nothing chosen never overwrites what is on record', async () => {
        // The second line of defence: whatever leaves a select holding nothing, a save must not write
        // that nothing over a recorded payslip. Built by hand, so loadSettings cannot repair it first.
        const RECORDED = P.todaysPeriodNum() - 4;
        const timeline = JSON.stringify([{ from: RECORDED, out: true }]);
        _ls.set(SK.slPaidOff, String(RECORDED));
        _ls.set(SK.pensionTimeline, timeline);
        await settingsCard(P.todaysPeriodNum());
        P.appendPayslipOptions(card.pensionOptOutFrom, P.visiblePeriods());
        card.pensionOptOutCheck = fakeInput(); card.pensionOptOutCheck.checked = true;
        card.pensionOptOutFrom.value = 'none of these';
        card.slPaidOffFrom.value = 'none of these';
        assert.equal(card.slPaidOffFrom.selectedIndex, -1, 'premise: nothing is selected');
        S.saveSettings();
        assert.equal(_ls.get(SK.slPaidOff), String(RECORDED), 'a blank select erased the loan stop');
        assert.equal(_ls.get(SK.pensionTimeline), timeline, 'a blank select moved the opt-out start');
    });

    test('CONTROL: a payslip the member PICKS is still saved, and "No — still deducted" still clears', async () => {
        const RECORDED = P.todaysPeriodNum() - 4;
        _ls.set(SK.slPaidOff, String(RECORDED));
        _ls.set(SK.pensionTimeline, JSON.stringify([{ from: RECORDED, out: true }]));
        await settingsCard(P.todaysPeriodNum());
        S.loadSettings();
        card.pensionOptOutFrom.value = String(RECORDED + 1);
        card.slPaidOffFrom.value = String(RECORDED + 2);
        S.saveSettings();
        assert.equal(_ls.get(SK.slPaidOff), String(RECORDED + 2));
        assert.equal(_ls.get(SK.pensionTimeline), JSON.stringify([{ from: RECORDED + 1, out: true }]));
        card.slPaidOffFrom.value = '';
        S.saveSettings();
        assert.equal(_ls.get(SK.slPaidOff), '', '"No — still deducted" must still clear the stop');
    });
});

// ── A ONE-TIME LEGACY MIGRATION RUNS FOR LEGACY DATA ONLY (paycalc-3-16) ────────────────────────
// Two steps in loadSettings call themselves one-time legacy migrations and did not ask whether the
// data in front of them was legacy. (1) The per-year setup stamp ran for EVERY member on their second
// load, marking every tax year in the table confirmed — so a 2026/27 joiner's backup claimed "Tax
// years 2025/26 and 2026/27", and nobody was ever asked to check their settings for a year they had
// not set up. (2) The retired opt-out flag was dated from the first payslip of TODAY's tax year; it
// could only ever have been set in 2026/27, and from the 2027/28 rollover "today" would have put a
// pension deduction back on the 2026/27 payslips the member was out of the scheme for.
describe('the one-time legacy migrations run for legacy data only (paycalc-3-16)', () => {
    /** @type {any} */ let P = null;
    /** @type {any} */ let S = null;
    before(async () => { P = await import('../paycalc-periods.js'); S = await import('../paycalc-settings.js'); });
    beforeEach(() => { beNobody(); _ls.clear(); _ls.set(SK.grade, 'cea'); _ls.set(SK.setup, '1'); });
    const Y = (/** @type {string} */ label) => ({ label });
    const MIGRATED = () => `${SK.setup}_years_migrated`;

    test('a member who confirmed one tax year is not stamped confirmed for the others', async () => {
        _ls.set(S.settingsKey(Y('2026/27')), '1');                   // what Save settings writes
        await settingsCard(P.todaysPeriodNum());
        S.loadSettings();
        assert.equal(_ls.get(S.settingsKey(Y('2025/26'))), undefined, 'a year never set up was stamped confirmed');
        assert.equal(_ls.get(MIGRATED()), '1', 'the step is still recorded as done, so it never runs again');
    });

    test('CONTROL: a member from before per-year tracking still has every year confirmed — but none that has not begun', async () => {
        mock.timers.enable({ apis: ['Date'], now: new Date(2026, 11, 23, 9) });
        try {
            await settingsCard(P.todaysPeriodNum());                     // `setup`, and no per-year flag at all
            S.loadSettings();
            assert.deepEqual(PERIOD_CONFIG.TAX_YEARS.map((/** @type {any} */ ty) => _ls.get(S.settingsKey(ty))), ['1', '1', undefined]);
        } finally { mock.timers.reset(); }
    });

    test('the retired opt-out flag is dated to 2026/27, whatever the clock says', async () => {
        const ty = PERIOD_CONFIG.TAX_YEARS.find((/** @type {any} */ t) => t.label === '2026/27');
        const first2627 = 48 + ty.first;
        _ls.set(SK.pensionOptOut, '1');
        mock.timers.enable({ apis: ['Date'], now: new Date(2026, 0, 15) });   // a clock in another tax year
        try {
            assert.notEqual(P.todaysPeriodNum() - 48 >= ty.first, true, 'premise: "today" is outside 2026/27');
            await settingsCard(P.todaysPeriodNum());
            S.loadSettings();
        } finally { mock.timers.reset(); }
        assert.equal(_ls.get(SK.pensionTimeline), JSON.stringify([{ from: first2627, out: true }]),
            'the flag was dated by the clock, not by the one tax year it can have been set in');
    });
});

// ── WHAT A SAVE WRITES, AND WHAT A LOAD SHOWS AGAIN (test audit, 22 Dec 2026) ───────────────────
//
// Every test above saves through `saveSettings` and reads back ONE key: the tax code, the grade, the
// pension timeline or the loan stop. The student loan plan, the Postgraduate Loan tick and the Year to
// Date pair were written by the same save and read by nothing — the loan plan's write could be
// deleted, the tick's inverted and the Year to Date pair's dropped, with every test in the Node pay
// suite green. Each of them prices a deduction, so each is read back here, through the real save and
// the real load, off the page the two share.
describe('a Settings save stores the loan answers and the Year to Date pair, and a load shows them again', () => {
    /** @type {any} */ let P = null;
    /** @type {any} */ let S = null;
    /** @type {any} */ let M = null;
    before(async () => { P = await import('../paycalc-periods.js'); S = await import('../paycalc-settings.js'); M = await import('../paycalc-migrations.js'); });
    beforeEach(() => { beNobody(); _ls.clear(); _ls.set(SK.grade, 'cea'); _ls.set(SK.setup, '1'); });
    const TY = (/** @type {string} */ label) => PERIOD_CONFIG.TAX_YEARS.find((/** @type {any} */ t) => t.label === label);
    /** The Settings card over the FIRST payslip of 2026/27, loaded as the page loads it. */
    async function cardOn2627() {
        const viewing = 48 + TY('2026/27').first;
        await settingsCard(viewing);
        S.loadSettings();
        assert.equal(S.updateYtdForTaxYear(TY('2026/27')), true, 'premise: the Year to Date pair was read');
        return viewing;
    }

    test('the loan plan and the Postgraduate Loan tick are stored as chosen', async () => {
        await cardOn2627();
        card.studentLoan.value = 'plan1';
        card.pgLoanCheck.checked = true;
        assert.equal(S.saveSettings(), true);
        assert.equal(_ls.get(SK.sl), 'plan1', 'the plan chosen was not the plan stored');
        assert.equal(_ls.get(SK.pgLoan), '1', 'a ticked Postgraduate Loan was not stored as ticked');
        card.pgLoanCheck.checked = false;
        assert.equal(S.saveSettings(), true);
        assert.equal(_ls.get(SK.pgLoan), '', 'an unticked Postgraduate Loan was stored as ticked');
    });

    test('the Year to Date pair is stored under the tax year ON SCREEN, each figure under its own key', async () => {
        const other = TY('2025/26');
        _ls.set(M.ytdPayKey(other), '30000.00'); _ls.set(M.ytdTaxKey(other), '3000.00');
        await cardOn2627();
        card.ytdPay.value = '12345.67';
        card.ytdTax.value = '1234.56';
        assert.equal(S.saveSettings(), true);
        assert.equal(_ls.get(M.ytdPayKey(TY('2026/27'))), '12345.67');
        assert.equal(_ls.get(M.ytdTaxKey(TY('2026/27'))), '1234.56');
        assert.equal(_ls.get(M.ytdPayKey(other)), '30000.00', 'another tax year\'s Taxable Pay was written over');
        assert.equal(_ls.get(M.ytdTaxKey(other)), '3000.00', 'another tax year\'s Tax Paid was written over');
    });

    test('a load shows the stored tick, and an unticked one stays unticked', async () => {
        _ls.set(SK.sl, 'plan2'); _ls.set(SK.pgLoan, '1');
        await cardOn2627();
        assert.equal(card.pgLoanCheck.checked, true, 'a stored Postgraduate Loan came up unticked — and the next save stores that');
        assert.equal(card.studentLoan.value, 'plan2');
        _ls.set(SK.pgLoan, '');
        S.loadSettings();
        assert.equal(card.pgLoanCheck.checked, false);
    });

    test('the retired "postgrad" plan becomes no plan with the Postgraduate Loan ticked — on screen and in storage', async () => {
        _ls.set(SK.sl, 'postgrad');
        await cardOn2627();
        assert.equal(card.studentLoan.value, 'none');
        assert.equal(card.pgLoanCheck.checked, true, 'the loan this member repays was dropped by the conversion');
        assert.equal(_ls.get(SK.sl), 'none');
        assert.equal(_ls.get(SK.pgLoan), '1');
    });

    // Written one at a time, a plan that landed beside a tick that did not was, on the next load, a member with no loan.
    test('…and where the device will not keep the tick, the plan is not written alone, so the next load converts it', async () => {
        _ls.set(SK.sl, 'postgrad');
        _refuse.add(SK.pgLoan);
        try { await cardOn2627(); } finally { _refuse.clear(); }
        assert.equal(card.pgLoanCheck.checked, true, 'this visit still deducts the loan');
        assert.equal(_ls.get(SK.sl), 'postgrad', 'half the conversion was kept: a member with no loan at all');
        S.loadSettings();
        assert.deepEqual([_ls.get(SK.sl), _ls.get(SK.pgLoan), card.pgLoanCheck.checked], ['none', '1', true]);
    });

    test('Year to Date figures changed elsewhere are painted over a box left focused, or the next save puts the old ones back', async () => {
        const ty = TY('2026/27');
        _ls.set(M.ytdPayKey(ty), '10000.00');
        await cardOn2627();
        global.document.activeElement = card.ytdPay;
        _ls.set(M.ytdPayKey(ty), '12000.00');            // another tab
        S.updateYtdForTaxYear(ty);
        S.saveSettings();
        assert.equal(_ls.get(M.ytdPayKey(ty)), '12000.00');
    });

    test('a load leaves today\'s own pension figure in the box — the scheme\'s for a member in it, £0 for one out of it', async () => {
        await cardOn2627();
        const today = P.periodByNum(P.todaysPeriodNum());
        const scheme = periodDefaultPension(today);
        assert.ok(scheme > 0, 'premise: today\'s payslip has a pension contribution');
        assert.equal(card.pensionAmt.value, scheme.toFixed(2), 'the box was left on £0 for a member who is in the scheme');
        _ls.set(SK.pensionTimeline, JSON.stringify([{ from: today.num, out: true }]));
        S.loadSettings();
        assert.equal(card.pensionAmt.value, '0.00', 'CONTROL: out of the scheme from today\'s payslip');
    });

    test('Save marks the tax year on screen as checked, and no other', async () => {
        _ls.delete(SK.setup);
        const viewing = await cardOn2627();
        _ls.set(`${SK.setup}_years_migrated`, '1');
        mock.timers.enable({ apis: ['setTimeout'] });
        try {
            const out = S.confirmSettings(() => {});
            assert.equal(out.outcome, 'saved', out.line);
            mock.timers.runAll();
        } finally { mock.timers.reset(); }
        assert.equal(String(card.periodSelect.value), String(viewing), 'premise: the payslip on screen did not move');
        assert.equal(_ls.get(S.settingsKey(TY('2026/27'))), '1', 'the year on screen was not marked checked — the card asks again on every visit');
        assert.equal(_ls.get(SK.setup), '1');
        assert.equal(_ls.has(S.settingsKey(TY('2025/26'))), false, 'a tax year nobody looked at was marked checked');
    });

    // A first Save made over a year that has not begun left `setup` alone in storage — the shape of a member from before
    // the per-year marks, so the next visit took 2025/26 and 2026/27 as checked and never asked.
    test('somebody new who saves while looking at next year has checked no other year, on the next visit either', async () => {
        _ls.delete(SK.setup);
        await settingsCard(63);
        mock.timers.enable({ apis: ['Date', 'setTimeout'], now: new Date(2026, 11, 23, 12).getTime() });
        try {
            S.loadSettings();
            card.periodSelect.value = '63';
            S.updateYtdForTaxYear(TY('2027/28'));
            assert.equal(S.confirmSettings(() => {}).outcome, 'saved');
            assert.equal(_ls.get(SK.setup), '1');
            assert.equal(_ls.has(S.settingsKey(TY('2027/28'))), false, 'premise: a year not begun is not marked');
            S.loadSettings();   // the next visit
        } finally { mock.timers.reset(); }
        for (const y of ['2025/26', '2026/27']) assert.equal(_ls.has(S.settingsKey(TY(y))), false, `${y} is marked checked, and nobody checked it`);
    });
});

// ── THE RETIRED OPT-OUT FLAG IS CONVERTED ONCE (paycalc-settings.js → loadSettings) ──────────────
// "The timeline key's EXISTENCE ends the migration, so an emptied one stays empty": a member who has
// rejoined the scheme holds an empty timeline beside the old flag, which nothing deletes. Converted
// again on every load, the flag would take the pension deduction off every 2026/27 payslip once more.
describe('the retired opt-out flag is not converted a second time', () => {
    /** @type {any} */ let P = null;
    /** @type {any} */ let S = null;
    before(async () => { P = await import('../paycalc-periods.js'); S = await import('../paycalc-settings.js'); });
    beforeEach(() => { beNobody(); _ls.clear(); _ls.set(SK.grade, 'cea'); _ls.set(SK.setup, '1'); });

    test('a timeline the member has since emptied stays empty beside the old flag', async () => {
        _ls.set(SK.pensionOptOut, '1');
        _ls.set(SK.pensionTimeline, '[]');
        await settingsCard(P.todaysPeriodNum());
        S.loadSettings();
        assert.equal(_ls.get(SK.pensionTimeline), '[]', 'the flag was converted again, over a member who rejoined');
        assert.equal(card.pensionOptOutCheck.checked, false, 'and the tick came back');
    });

    test('CONTROL: with no timeline at all, the flag is converted and the tick shows it', async () => {
        _ls.set(SK.pensionOptOut, '1');
        await settingsCard(P.todaysPeriodNum());
        S.loadSettings();
        assert.notEqual(_ls.get(SK.pensionTimeline) ?? '[]', '[]', 'premise of the test above: the flag does convert');
        assert.equal(card.pensionOptOutCheck.checked, true);
    });

    // Not kept, the conversion left "contributing" on screen; the next setting saved that as an empty timeline, which
    // ends the conversion for good, and every payslip was priced with a pension from then on.
    test('a conversion the device did not keep still reads as opted out, and the next setting stores the spell', async () => {
        _ls.set(SK.pensionOptOut, '1');
        const today = P.periodByNum(P.todaysPeriodNum());
        await settingsCard(today.num);
        _refuse.add(SK.pensionTimeline);
        try { S.loadSettings(); } finally { _refuse.clear(); }
        assert.equal(_ls.has(SK.pensionTimeline), false, 'premise: nothing was kept');
        assert.equal(card.pensionOptOutCheck.checked, true, 'an opted-out member is shown as contributing');
        assert.equal(periodDefaultPension(today), 0, 'and priced with a pension');
        assert.equal(S.saveSettings(), true);
        assert.equal(JSON.parse(_ls.get(SK.pensionTimeline)).at(-1).out, true, 'the next setting stored "contributing" over the opt-out');
        // …and a rejoin made first ENDS that spell at the payslip on screen, rather than erasing it.
        _ls.delete(SK.pensionTimeline);
        card.pensionOptOutCheck.checked = false; card.pensionOptOutFrom.value = String(today.num);
        S.saveSettings();
        assert.deepEqual(JSON.parse(_ls.get(SK.pensionTimeline)).map((/** @type {any} */ c) => c.out), [true, false]);
    });

    test('a read of the timeline refused after the load prices nobody as contributing', async () => {
        const today = P.periodByNum(P.todaysPeriodNum());
        _ls.set(SK.pensionTimeline, JSON.stringify([{ from: today.num, out: true }]));
        await settingsCard(today.num);
        S.loadSettings();
        _refuseReadOnce.add(SK.pensionTimeline);
        assert.equal(periodDefaultPension(today), 0, 'one refused read put the full pension on an opted-out member\'s payslip');
    });
});

// ── THE PENSION CONTROLS NEVER WIPE A PAYSLIP'S OWN FIGURE (paycalc-3-3) ─────────────────────────
//
// A member whose contribution differs from the scheme's has typed their own figure on the payslip on
// screen. Ticking "not in the pension scheme" by mistake and unticking it, or correcting the opt-out
// date while looking at an earlier payslip she was still paying into, used to replace that figure
// with the scheme default — in the box AND in storage, with no message. The guide promises the
// opposite: "Everything before it keeps the pension it was actually paid with". A figure inside an
// opt-out spell lies dormant behind the lock (priced at £0 by every surface), as every OTHER payslip
// in the spell already does. `persist` below is the coordinator's `persistSetting(['pension'])`,
// built from the REAL form-data functions it uses.
describe('the pension controls keep a payslip\'s own figure (paycalc-3-3)', () => {
    /** @type {any} */ let P = null;
    /** @type {any} */ let S = null;
    /** @type {any} */ let F = null;
    before(async () => {
        P = await import('../paycalc-periods.js');
        S = await import('../paycalc-settings.js');
        F = await import('../paycalc-form-data.js');
    });
    beforeEach(() => { beNobody(); _ls.clear(); _ls.set(SK.grade, 'cea'); _ls.set(SK.setup, '1'); unreadSaid = 0; _refuseReadOnce.clear(); });
    /** How many times the controls told the coordinator the payslip could not be read. */
    let unreadSaid = 0;

    const persist = () => {
        const pNum = Number(card.periodSelect.value);
        const p = getPeriods().find((/** @type {any} */ x) => x.num === pNum);
        const w = F.settingFieldsWrite(_ls.get(periodKey(pNum)) ?? null,
            F.readFormData({ adjNegative: false, periodDefaultPension: p ? S.periodDefaultPension(p) : null }), ['pension']);
        if (w) _ls.set(periodKey(pNum), w);
    };
    /** Open payslip `pNum` holding `blob` the way loadPeriodData paints it, with the controls wired. */
    async function open(/** @type {number} */ pNum, /** @type {any} */ blob) {
        _ls.set(periodKey(pNum), JSON.stringify(blob));
        await settingsCard(pNum);
        S.loadSettings();
        const p = getPeriods().find((/** @type {any} */ x) => x.num === pNum);
        card.pensionAmt.value = blob.pension != null ? blob.pension : S.periodDefaultPension(p).toFixed(2);
        S.applyPensionOptOutUI(p);
        S.wirePensionControls({ autosave: persist, unread: () => { unreadSaid++; } });
    }
    const storedPension = (/** @type {number} */ pNum) => JSON.parse(String(_ls.get(periodKey(pNum)))).pension;

    test('ticking "not in the scheme" by mistake and unticking it gives the payslip its figure back', async () => {
        const V = P.todaysPeriodNum();
        await open(V, { otH: 4, otM: 0, pension: 50 });
        card.pensionOptOutCheck.checked = true; card.pensionOptOutCheck.fire('change');
        assert.equal(card.pensionAmt.value, '0.00', 'premise: the lock shows £0.00');
        assert.equal(card.pensionAmt.disabled, true);
        assert.equal(storedPension(V), 50, 'the tick wrote the lock\'s £0.00 over the payslip\'s own figure');
        card.pensionOptOutCheck.checked = false; card.pensionOptOutCheck.fire('change');
        assert.equal(card.pensionAmt.value, '50.00', 'the untick painted the scheme default over her own figure');
        assert.equal(storedPension(V), 50);
    });

    test('correcting the opt-out date while viewing an earlier payslip leaves its figure alone', async () => {
        const V = P.todaysPeriodNum() - 4;
        _ls.set(SK.pensionTimeline, JSON.stringify([{ from: V + 2, out: true }]));
        await open(V, { otH: 4, otM: 0, pension: 50 });
        assert.equal(card.pensionAmt.disabled, false, 'premise: she was still paying in on this payslip');
        card.pensionOptOutFrom.value = String(V + 3); card.pensionOptOutFrom.fire('change');
        assert.equal(card.pensionAmt.value, '50.00', 'a payslip the correction never touched lost its figure');
        assert.equal(storedPension(V), 50);
    });

    test('CONTROL: a payslip holding no figure of its own still gets the scheme figure back on untick', async () => {
        const V = P.todaysPeriodNum();
        await open(V, { otH: 4, otM: 0 });
        const def = S.periodDefaultPension(getPeriods().find((/** @type {any} */ x) => x.num === V)).toFixed(2);
        card.pensionOptOutCheck.checked = true; card.pensionOptOutCheck.fire('change');
        assert.equal(card.pensionAmt.value, '0.00');
        card.pensionOptOutCheck.checked = false; card.pensionOptOutCheck.fire('change');
        assert.equal(card.pensionAmt.value, def, 'a frozen £0.00 left behind would save as a real opt-out');
        assert.equal(storedPension(V), null, 'the scheme default is stored as null, so it keeps following the table');
    });

    // COULD NOT READ IS NOT "NO FIGURE OF ITS OWN" (paycalc-unread.js rule 1). The untick read the payslip's
    // own figure to paint it back; storage refused that one read, so the box took the scheme DEFAULT — and
    // the save after it, its own read working again, stored that default as `null` over the dormant £50.
    test('a payslip\'s own figure storage would not read is neither painted over nor saved as the default', async () => {
        const V = P.todaysPeriodNum();
        await open(V, { otH: 4, otM: 0, pension: 50 });
        const def = S.periodDefaultPension(getPeriods().find((/** @type {any} */ x) => x.num === V)).toFixed(2);
        card.pensionOptOutCheck.checked = true; card.pensionOptOutCheck.fire('change');
        assert.equal(storedPension(V), 50, 'premise: dormant behind the lock');
        _refuseReadOnce.add(periodKey(V));                 // the untick's read is refused; the save's works
        card.pensionOptOutCheck.checked = false; card.pensionOptOutCheck.fire('change');
        assert.equal(storedPension(V), 50, 'the scheme default was saved over the payslip\'s own figure');
        assert.notEqual(card.pensionAmt.value, def, 'the scheme default was painted as the payslip\'s figure');
        assert.equal(unreadSaid, 1, 'the page was not told the payslip could not be read');
    });
});

// ── A CES PAYSLIP'S PENSION IS THE CEA FIGURE, AND SAYS SO (18 Nov 2026) ─────────────────────────
// PENSION_STEPS is one table for both grades, and every step in it was read off CEA payslips
// (VAL-PAY-007). It stays the default — no figure at all would be further out — but on a payslip
// worked as a CES the line beside the box says so and asks for the payslip's own. The member is the
// invented `beMember` row; the grade comes from the roster, as it does for every member by default.
describe('a payslip worked as a CES says its pension figure is the CEA one', () => {
    /** @type {any} */ let P = null;
    /** @type {any} */ let S = null;
    before(async () => { P = await import('../paycalc-periods.js'); S = await import('../paycalc-settings.js'); });
    beforeEach(() => { _ls.clear(); _ls.set(SK.grade, 'roster'); _ls.set(SK.setup, '1'); });
    afterEach(beNobody);

    /** Paint today's payslip for a member of `role`, as loadPeriodData does; is the line hidden? */
    async function noteHidden(/** @type {string} */ role, /** @type {any[]|null} */ timeline = null) {
        beMember({ role });
        if (timeline) _ls.set(SK.pensionTimeline, JSON.stringify(timeline));
        const V = P.todaysPeriodNum();
        await settingsCard(V);
        S.loadSettings();
        S.applyPensionOptOutUI(getPeriods().find((/** @type {any} */ x) => x.num === V));
        return card.pensionCesNote.hidden;
    }

    test('a CES payslip says the figure is the CEA one', async () => {
        assert.equal(await noteHidden('CES'), false, 'a CES member was shown the CEA figure as though it were theirs');
    });
    test('a CEA payslip has nothing to say — the table is read off CEA payslips', async () => {
        assert.equal(await noteHidden('CEA'), true);
    });
    test('inside an opt-out spell there is no deduction, so nothing to check', async () => {
        assert.equal(await noteHidden('CES', [{ from: P.todaysPeriodNum() - 2, out: true }]), true);
    });
});

// ── A REFUSED START IS NOT LEFT ON SCREEN (paycalc-1-10; whole-app check, 10 Nov 2026) ───────────
// A start moved at or before an earlier rejoin is refused — a spell that has already ENDED is left
// alone (`withOptOutStartAt`). The date's change handler saved, nothing moved, and the select went on
// naming the payslip it had just refused, while every figure used the start on record until a reload.
describe('the opt-out date shows the start on record after a refused correction (paycalc-1-10)', () => {
    /** @type {any} */ let P = null;
    /** @type {any} */ let S = null;
    before(async () => { P = await import('../paycalc-periods.js'); S = await import('../paycalc-settings.js'); });
    beforeEach(() => { beNobody(); _ls.clear(); _ls.set(SK.grade, 'cea'); _ls.set(SK.setup, '1'); });

    /** Out from V−6, back in from V−4, out again from V−2: viewing V, with the controls wired. */
    async function twoSpells() {
        const V = P.todaysPeriodNum();
        const timeline = JSON.stringify([{ from: V - 6, out: true }, { from: V - 4, out: false }, { from: V - 2, out: true }]);
        _ls.set(SK.pensionTimeline, timeline);
        await settingsCard(V);
        S.loadSettings();
        S.wirePensionControls({ autosave: () => {} });
        return { V, timeline };
    }

    test('a start moved into the spell that already ended is refused, and the control shows the start on record', async () => {
        const { V, timeline } = await twoSpells();
        assert.equal(card.pensionOptOutFrom.value, String(V - 2), 'premise: the control opens on the current spell\'s start');
        card.pensionOptOutFrom.value = String(V - 5); card.pensionOptOutFrom.fire('change');
        assert.equal(_ls.get(SK.pensionTimeline), timeline, 'premise: the refused start moved nothing');
        assert.equal(card.pensionOptOutFrom.value, String(V - 2), 'the control went on naming the payslip it had just refused');
        // …and the card says why, naming the rejoin in the way — not silence, then "Settings saved" (pay review R1-7).
        assert.match(card.settingsSaveFeedback.textContent, new RegExp(`^⚠ Not changed — you rejoined the pension scheme from your ${
            P.periodByNum(V - 4).payday.getDate()} [A-Z][a-z]{2} payslip, so being out of it again has to start on a later payslip\\.$`));
        card.pensionOptOutFrom.value = String(V - 1); card.pensionOptOutFrom.fire('change');
        assert.equal(card.settingsSaveFeedback.textContent, '', 'a start that was kept left the refusal on the card');
    });

    test('CONTROL: a start moved later than the rejoin is kept, and shown', async () => {
        const { V } = await twoSpells();
        card.pensionOptOutFrom.value = String(V - 1); card.pensionOptOutFrom.fire('change');
        assert.equal(_ls.get(SK.pensionTimeline),
            JSON.stringify([{ from: V - 6, out: true }, { from: V - 4, out: false }, { from: V - 1, out: true }]));
        assert.equal(card.pensionOptOutFrom.value, String(V - 1));
    });
});

// ── WHAT THE SETTINGS CARD SAYS FOR THE YEAR ON SCREEN (paintSettingsForYear — out of paycalc-app.js's
// onPeriodChange, 25 Nov 2026). Each case is a defect that shipped once: a checked year's hint left over
// an unchecked one's payslip, the "New tax year" notice left naming a year no longer on screen, and a
// card re-opened on every payslip of a year rather than once.
describe('paintSettingsForYear — the hint, the setup banner and the "New tax year" notice', () => {
    /** @type {Record<string, any>} */ let page;
    const el = () => {
        const cls = new Set();
        return {
            textContent: '', innerHTML: '', dataset: /** @type {Record<string, string>} */ ({}),
            classList: {
                add: (/** @type {string} */ c) => cls.add(c), remove: (/** @type {string} */ c) => cls.delete(c),
                contains: (/** @type {string} */ c) => cls.has(c),
                toggle: (/** @type {string} */ c, /** @type {boolean} */ on) => (on ? cls.add(c) : cls.delete(c)),
            },
            setAttribute() {}, querySelector: () => null, contains: () => false,
            ownerDocument: { createElement: () => ({ setAttribute() {}, textContent: '', dataset: {}, append() {} }), createTextNode: (/** @type {string} */ t) => ({ textContent: t }) },
            appendChild(/** @type {any} */ n) { this.textContent += n.textContent; },
            // The welcome's list is painted over the Settings controls (paycalc-welcome.js; its own suite reads the real markup).
            options: [], replaceChildren() {},
        };
    };
    /** @type {any} */ let S, TYS, P;
    before(async () => {
        S = await import('../paycalc-settings.js');
        const periods = await import('../paycalc-periods.js');
        TYS = periods.CONFIG.TAX_YEARS; P = (/** @type {number} */ n) => periods.getPeriods().find((/** @type {any} */ x) => x.num === n);
    });
    beforeEach(() => {
        mock.timers.enable({ apis: ['Date'], now: new Date(2026, 10, 25, 12) });   // the year's payslips still to come
        _ls.clear(); _ls.set(SK.grade, 'cea');
        page = {};
        global.document = /** @type {any} */ ({ activeElement: null, getElementById: (/** @type {string} */ id) => (page[id] ??= el()) });
        page.settingsHint = el(); page.settingsHint.textContent = 'Grade, tax code and pension';   // the markup's own
    });
    afterEach(() => { mock.timers.reset(); });
    const Y = (/** @type {string} */ label) => TYS.find((/** @type {any} */ t) => t.label === label);
    const lastOf = (/** @type {any} */ ty) => P(48 + ty.last);

    // FIRST: which years have been offered is the module's own for the page load (once per year).
    test('a returning member\'s card opens ONCE for a year not checked, with the notice naming it', () => {
        _ls.set(SK.setup, '1');
        const ty = Y('2026/27');
        S.paintSettingsForYear(ty, P(59));
        assert.equal(page.settingsBody.classList.contains('open'), true, 'the card is opened');
        assert.equal(page.settingsNewYearNotice.dataset.ty, '2026/27');
        assert.equal(page.settingsNewYearNotice.classList.contains('hidden'), false);
        page.settingsBody.classList.toggle('open', false);           // the member shuts it…
        S.paintSettingsForYear(ty, P(58));                            // …and steps to another payslip of the year
        assert.equal(page.settingsBody.classList.contains('open'), false, 'opened again on the next payslip of the same year');
        // The notice names ONE year: stepping to another year takes it away.
        S.paintSettingsForYear(Y('2025/26'), lastOf(Y('2025/26')));
        assert.equal(page.settingsNewYearNotice.classList.contains('hidden'), true, 'the 2026/27 notice stayed over 2025/26');
    });

    test('a CHECKED year: no setup banner, and the hint is the rate THIS payslip was paid at', () => {
        const ty = Y('2025/26');
        _ls.set(S.settingsKey(ty), '1');
        S.paintSettingsForYear(ty, lastOf(ty));
        assert.equal(page.setupBanner.classList.contains('hidden'), true);
        assert.equal(page.settingsHint.textContent, S.settingsSummary(ty, lastOf(ty)));
    });

    test('a year NOT checked gets the markup\'s hint back, and the setup banner', () => {
        const ty = Y('2025/26');
        _ls.set(S.settingsKey(ty), '1');
        S.paintSettingsForYear(ty, lastOf(ty));                     // a checked year's summary first…
        S.paintSettingsForYear(Y('2026/27'), P(59));                // …then a year never checked
        assert.equal(page.settingsHint.textContent, 'Grade, tax code and pension', 'the checked year\'s rate is left over this payslip');
        assert.equal(page.setupBanner.classList.contains('hidden'), false);
        assert.match(page.setupBannerYear.textContent, /2026\/27/);
    });

    // NEXT YEAR'S PAYSLIPS ARE OFFERED BEFORE IT BEGINS (2027/28, owner, 23 Dec 2026), and its tax codes are not out until
    // February: asked in December, "check your settings" would be answered for ever before there was anything to check.
    test('a year that has not begun asks nothing of a member who is set up, and asks once it begins', () => {
        _ls.set(SK.setup, '1');
        const ty = Y('2027/28');
        S.paintSettingsForYear(ty, P(63));
        assert.equal(page.setupBanner.classList.contains('hidden'), true, 'no "check your settings" over next year');
        assert.equal(page.settingsBody?.classList.contains('open') ?? false, false);
        assert.equal(page.settingsHint.textContent, '2027/28 — £21.49/hr', 'the card still says the rate, with no ✓ for a check nobody made');
        assert.notEqual(page.settingsCard.dataset.checked, 'yes', 'and never claims the year was checked');
        mock.timers.setTime(new Date(2027, 2, 13, 12).getTime());                          // the day after 12 Mar's payday
        S.paintSettingsForYear(ty, P(63));
        assert.equal(page.settingsBody.classList.contains('open'), true, 'asked now it is the year being earned');
        assert.match(page.settingsNewYearNotice.textContent, /^New tax year 2027\/28 — your hourly rate stays the same until a new pay rise reaches your payslip/);
    });

    test('somebody new, looking at next year first, is still welcomed', () => {
        S.paintSettingsForYear(Y('2027/28'), P(63));
        assert.equal(page.setupBanner.classList.contains('hidden'), false);
    });

    test('a year that is over is never offered as new', () => {
        _ls.set(SK.setup, '1');
        S.paintSettingsForYear(Y('2025/26'), lastOf(Y('2025/26')));
        assert.equal(page.settingsBody?.classList.contains('open') ?? false, false);
    });
});

// ── ANOTHER TAB'S EMPTY ANSWER IS PAINTED HERE TOO (shell audit B1, 16 Dec 2026) ─────────────────────────
// paycalc-app.js re-runs loadSettings when another tab changes a setting, so this tab does not write its old
// settings back. The paint skipped a falsy value, and "No — still deducted" is stored as '': tab A went on
// showing the old stop, priced every payslip from it with no loan deduction (`takeHomeInputs` reads the select
// first), and its next keystroke in any setting wrote the stop back over tab B's choice.
describe('the settings re-read paints an empty answer, and never writes the old one back', () => {
    /** @type {any} */ let P = null;
    /** @type {any} */ let S = null;
    before(async () => { P = await import('../paycalc-periods.js'); S = await import('../paycalc-settings.js'); });
    beforeEach(() => { beNobody(); _ls.clear(); _ls.set(SK.grade, 'cea'); _ls.set(SK.setup, '1'); _ls.set(SK.sl, 'plan2'); _refuseReadOnce.clear(); });

    test('a loan stop cleared in another tab is cleared here, and this tab\'s next setting keeps it cleared', async () => {
        const RECORDED = P.todaysPeriodNum() - 4;
        _ls.set(SK.slPaidOff, String(RECORDED));
        await settingsCard(P.todaysPeriodNum());
        S.loadSettings();
        assert.equal(card.slPaidOffFrom.value, String(RECORDED), 'premise: tab A shows the stop');
        _ls.set(SK.slPaidOff, '');                    // tab B: "No — still deducted"
        S.loadSettings({ again: true });              // tab A: the storage listener's re-read
        assert.equal(card.slPaidOffFrom.value, '', 'tab A still shows the old stop — and prices from it');
        S.saveSettings();                             // tab A: one keystroke in any setting
        assert.equal(_ls.get(SK.slPaidOff), '', 'tab A wrote the old stop back over tab B\'s choice');
    });

    test('a tax code emptied in another tab is emptied here; one no longer stored shows the markup\'s', async () => {
        _ls.set(SK.code, 'BR');
        await settingsCard(P.todaysPeriodNum());
        S.loadSettings();
        assert.equal(card.taxCode.value, 'BR', 'premise');
        _ls.set(SK.code, '');
        S.loadSettings({ again: true });
        assert.equal(card.taxCode.value, '', 'an emptied code stayed on screen, and the next save writes it back');
        _ls.set(SK.code, 'BR');
        S.loadSettings({ again: true });
        _ls.delete(SK.code);
        S.loadSettings({ again: true });
        assert.equal(card.taxCode.value, '1257L', 'a code no longer stored kept "BR" on screen, not the markup\'s default');
    });

    test('a student loan plan no longer stored shows the markup\'s default, not the old plan', async () => {
        _ls.set(SK.sl, 'plan1');
        await settingsCard(P.todaysPeriodNum());
        card.studentLoan.value = 'plan2';             // the stand-in markup's default (settingsCard)
        S.loadSettings();
        assert.equal(card.studentLoan.value, 'plan1', 'premise');
        _ls.delete(SK.sl);
        S.loadSettings({ again: true });
        assert.equal(card.studentLoan.value, 'plan2');
    });

    test('a re-read part-way through a visit never opens the card; a first look does', async () => {
        _ls.delete(SK.setup);                         // nothing set up: a first look opens the card
        await settingsCard(P.todaysPeriodNum());
        card.settingsBody = { ...fakeInput(), contains: () => false };
        S.loadSettings({ again: true });
        assert.equal(card.settingsBody.classList.contains('open'), false, 'another tab\'s setting opened this tab\'s card');
        S.loadSettings();
        assert.equal(card.settingsBody.classList.contains('open'), true, 'CONTROL: a first look opens it');
    });
});

// ── WHAT A REFUSED READ LEAVES ALONE (shell audit test gaps, 16 Dec 2026) ───────────────────────────────
// Each guard below survived its mutation in the unit lanes; e2e held some of them, none here.
describe('a read storage refused is never written back as nothing', () => {
    /** @type {any} */ let P = null;
    /** @type {any} */ let S = null;
    before(async () => { P = await import('../paycalc-periods.js'); S = await import('../paycalc-settings.js'); });
    beforeEach(() => { beNobody(); _ls.clear(); _ls.set(SK.grade, 'cea'); _ls.set(SK.setup, '1'); _refuseReadOnce.clear(); });

    test('Year to Date figures storage would not read are not saved over as blanks by the next setting', async () => {
        const V = P.todaysPeriodNum();
        const ty = PERIOD_CONFIG.TAX_YEARS.find((/** @type {any} */ t) => V - 48 >= t.first && V - 48 <= t.last);
        const { ytdPayKey, ytdTaxKey } = await import('../paycalc-migrations.js');
        _ls.set(ytdPayKey(ty), '12345.67'); _ls.set(ytdTaxKey(ty), '1234.56');
        await settingsCard(V);
        S.loadSettings();
        _refuseReadOnce.add(ytdPayKey(ty));
        assert.equal(S.updateYtdForTaxYear(ty), false, 'premise: the read was refused');
        assert.equal(card.ytdPay.value, '', 'premise: the box is blank');
        S.saveSettings();
        assert.equal(_ls.get(ytdPayKey(ty)), '12345.67', 'a blank was written over Taxable Pay nobody had read');
        assert.equal(_ls.get(ytdTaxKey(ty)), '1234.56');
    });

    test('a pension timeline storage would not read is not written over as "contributing"', async () => {
        const V = P.todaysPeriodNum();
        const timeline = JSON.stringify([{ from: V - 3, out: true }]);
        _ls.set(SK.pensionTimeline, timeline);
        await settingsCard(V);
        S.loadSettings();
        card.pensionOptOutCheck.checked = false;      // a box painted from nothing reads "in the scheme"
        _refuseReadOnce.add(SK.pensionTimeline);
        assert.equal(S.saveSettings(), false, 'the card did not say it was not saved');
        assert.equal(_ls.get(SK.pensionTimeline), timeline, 'a rejoin was written over the member\'s opt-out spell');
    });

    test('the one-time setup migration marks nothing while its own flag cannot be read', async () => {
        const MIGRATED = `${SK.setup}_years_migrated`;
        await settingsCard(P.todaysPeriodNum());
        _refuseReadOnce.add(MIGRATED);
        S.loadSettings();
        assert.equal(_ls.get(MIGRATED), undefined, 'the migration ran on a flag nobody read');
        assert.deepEqual([..._ls.keys()].filter(k => /setup_\d{4}_\d{2}$/.test(k)), [], 'every tax year was stamped confirmed');
        S.loadSettings();
        assert.equal(_ls.get(MIGRATED), '1', 'CONTROL: read, the migration runs once');
    });

    test('…nor while a tax year\'s own mark cannot be read', async () => {
        const MIGRATED = `${SK.setup}_years_migrated`;
        await settingsCard(P.todaysPeriodNum());
        _refuseReadOnce.add(S.settingsKey(PERIOD_CONFIG.TAX_YEARS[0]));
        S.loadSettings();
        assert.equal(_ls.get(MIGRATED), undefined);
    });
});

// ── THE HEADER'S £/hr FOLLOWS A CHANGE OF GRADE (shell audit B3, 16 Dec 2026) ─────────────────────────────
// `_onGradeChange` re-prices the payslip without a Save, and the collapsed header went on quoting the old
// grade's rate. paycalc-app.js now repaints it there through `paintSettingsHint`; e2e/paycalc-grades.spec.js
// holds the wiring, this the rule: a checked year's hint is what the payslip is priced at, an unchecked one's
// is left alone.
describe('paintSettingsHint — the header quotes the rate the payslip is priced at, after a grade change too', () => {
    /** @type {any} */ let P = null;
    /** @type {any} */ let S = null;
    before(async () => { P = await import('../paycalc-periods.js'); S = await import('../paycalc-settings.js'); });
    beforeEach(() => { beNobody(); _ls.clear(); _ls.set(SK.setup, '1'); _ls.set(SK.grade, 'cea'); _ls.set(SK.gradeFrom, '1'); });
    const hintEl = () => ({ textContent: '', setAttribute() {},
        ownerDocument: { createElement: () => ({ setAttribute() {}, textContent: '' }), createTextNode: (/** @type {string} */ t) => ({ textContent: t }) },
        appendChild(/** @type {any} */ n) { this.textContent += n.textContent; return n; } });

    test('a checked year: CEA, then CES chosen — the hint follows', async () => {
        const V = P.todaysPeriodNum(), p = P.periodByNum(V);
        const ty = PERIOD_CONFIG.TAX_YEARS.find((/** @type {any} */ t) => V - 48 >= t.first && V - 48 <= t.last);
        _ls.set(S.settingsKey(ty), '1');
        await settingsCard(V);
        S.loadSettings();
        card.settingsHint = hintEl();
        S.paintSettingsHint(ty, p);
        assert.match(card.settingsHint.textContent, new RegExp(`£${S.periodRate(ty, p).rate.toFixed(2)}/hr`));
        const cea = card.settingsHint.textContent;
        card.gradeSelect.value = 'ces';               // the Grade box, as _onGradeChange sees it
        S.saveSettings();
        S.paintSettingsHint(ty, p);
        assert.notEqual(card.settingsHint.textContent, cea, 'the header quoted the CEA rate over a payslip priced as CES');
        assert.equal(card.settingsHint.textContent, S.settingsSummary(ty, p));
        // The CES rate THIS payslip was paid at, not the year's settled one: on a day before the year's
        // award the two differ, and this line failed on the unchanged app (clock at 8 April 2026).
        assert.match(card.settingsHint.textContent, new RegExp(`£${getRateForPeriod(p, 'ces', ty.label, settledRate('ces', ty)).toFixed(2)}/hr`));
    });

    test('a year not checked keeps the markup\'s own words', async () => {
        const V = P.todaysPeriodNum();
        const ty = PERIOD_CONFIG.TAX_YEARS.find((/** @type {any} */ t) => V - 48 >= t.first && V - 48 <= t.last);
        await settingsCard(V);
        card.settingsHint = hintEl(); card.settingsHint.textContent = 'Grade, tax code and pension';
        S.paintSettingsHint(ty, P.periodByNum(V));
        assert.equal(card.settingsHint.textContent, 'Grade, tax code and pension');
    });
});
