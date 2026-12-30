// @ts-check
// @lane unit
/**
 * paycalc-welcome.test.mjs — the first-visit welcome's list and its button (paycalc-welcome.js).
 * Run: node scripts/run-tests.mjs test/paycalc-welcome.test.mjs
 *
 * The words are worked out by a pure function (`welcomeDefaults`), tested case by case; the list is painted into,
 * and read from, the page's OWN markup (paycalc.html, in test/fake-dom.mjs), so a control renamed in the page fails
 * here rather than showing an empty line. The page's wiring — that the list follows each change and the button
 * saves what Save settings saves — is e2e/paycalc-welcome.spec.js.
 */

import { test, describe, beforeEach, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { domFrom, installDom } from './fake-dom.mjs';
import { welcomeDefaults, readWelcomeSettings, paintWelcomeDefaults, confirmFromWelcome, clearWelcomeLine, clearWelcomeWarning, WELCOME_GLOSS } from '../paycalc-welcome.js';

/** @typedef {import('../paycalc-welcome.js').WelcomeSettings} WelcomeSettings */

/** A CEA on the roster, 1257L, the payslip's pension, no loan — a first visit's settings. @param {Partial<WelcomeSettings>} [o] @returns {WelcomeSettings} */
const settings = (o = {}) => ({
    grades: ['cea'], chosen: false, code: '1257L', optedOut: false, pension: 151.86,
    plan: 'none', planName: 'None (or paid by direct debit)', pg: false, stopped: false, ...o,
});
/** The value of one line. @param {WelcomeSettings} s @param {string} key */
const valueOf = (s, key) => welcomeDefaults(s).find(l => l.key === key)?.value;

describe('welcomeDefaults — the four lines, in the order a payslip is read', () => {
    test('grade, tax code, pension and loan, each with its plain sentence', () => {
        const lines = welcomeDefaults(settings());
        assert.deepEqual(lines.map(l => [l.key, l.label, l.value]), [
            ['grade', 'Grade', 'CEA \u2014 from the roster'],
            ['code', 'Tax code', '1257L'],
            ['pension', 'Pension', '\u00A3151.86 on this payslip'],
            ['loan', 'Student loan', 'None'],
        ]);
        assert.deepEqual(lines.map(l => l.gloss), [WELCOME_GLOSS.grade, WELCOME_GLOSS.code, WELCOME_GLOSS.pension, WELCOME_GLOSS.loan]);
        assert.match(WELCOME_GLOSS.code, /printed on your payslip/, 'never confirm blind: the code\u2019s line says where to check it');
    });

    test('the grade: chosen, or a payslip that spans a change of grade', () => {
        assert.equal(valueOf(settings({ grades: ['ces'], chosen: true }), 'grade'), 'CES \u2014 chosen in Settings');
        assert.equal(valueOf(settings({ grades: ['cea', 'ces'] }), 'grade'), 'CEA, then CES \u2014 from the roster');
    });

    test('a payslip under a role with no rates: no grade and no pension figure (invariants 1 and 13)', () => {
        for (const grades of [[null], ['ces', null], []]) {
            const lines = welcomeDefaults(settings({ grades }));
            assert.equal(lines[0].value, 'No rates for your role on this payslip');
            assert.equal(lines[0].gloss, WELCOME_GLOSS.unpriced);
            assert.equal(lines[2].value, 'Railways Pension Scheme', 'the scheme\u2019s name, never the box\u2019s default figure');
        }
    });

    test('the tax code: what the estimate actually uses', () => {
        assert.equal(valueOf(settings({ code: ' 1185l ' }), 'code'), '1185L');
        assert.equal(valueOf(settings({ code: '1257L W1' }), 'code'), '1257L W1', 'as the Settings box shows it');
        assert.equal(valueOf(settings({ code: '' }), 'code'), 'Not entered \u2014 the estimate uses 1257L');
        assert.equal(valueOf(settings({ code: '1257Q' }), 'code'), '1257Q \u2014 not recognised, so the estimate uses 1257L');
        assert.equal(valueOf(settings({ code: 'BR' }), 'code'), 'BR');
    });

    test('the pension: out of the scheme, or no figure in the box', () => {
        assert.equal(valueOf(settings({ optedOut: true }), 'pension'), 'None \u2014 not in the scheme');
        assert.equal(valueOf(settings({ pension: null }), 'pension'), 'Railways Pension Scheme');
        assert.equal(valueOf(settings({ pension: 140 }), 'pension'), '\u00A3140.00 on this payslip');
    });

    test('the student loan: a plan, a Postgraduate Loan, both, and stopped', () => {
        const plan2 = { plan: 'plan2', planName: 'Plan 2' };
        assert.equal(valueOf(settings(plan2), 'loan'), 'Plan 2');
        assert.equal(valueOf(settings({ pg: true }), 'loan'), 'A Postgraduate Loan');
        assert.equal(valueOf(settings({ ...plan2, pg: true }), 'loan'), 'Plan 2 and a Postgraduate Loan');
        assert.equal(valueOf(settings({ ...plan2, stopped: true }), 'loan'), 'Plan 2 \u2014 no longer deducted');
        assert.equal(valueOf(settings({ stopped: true }), 'loan'), 'None', 'a stop with no loan is no loan');
    });
});

// ── THE PAGE'S OWN MARKUP ─────────────────────────────────────────────────────────────────────────────────────────
const PAGE = readFileSync(new URL('../paycalc.html', import.meta.url), 'utf8');
const BODY = /<body[^>]*>([\s\S]*)<\/body>/.exec(PAGE)?.[1] ?? '';

describe('the welcome on the page — read from the Settings card, painted into the banner', () => {
    /** @type {() => void} */ let restore;
    /** @type {Document} */ let doc;
    beforeEach(() => { const d = domFrom(BODY); doc = d.document; restore = installDom(d.document, d.window); });
    afterEach(() => restore());
    const byId = (/** @type {string} */ id) => /** @type {any} */ (doc.getElementById(id));
    const rows = () => [...doc.querySelectorAll('#setupDefaults .sd-row')].map(r => [
        /** @type {HTMLElement} */ (r).dataset.setting, r.querySelector('dt')?.textContent, r.querySelector('.sd-value')?.textContent]);

    test('the values Settings shows, the loan included', () => {
        byId('taxCode').value = '1185L';
        byId('pensionAmt').value = '151.86';
        byId('studentLoan').value = 'plan2';
        byId('pgLoanCheck').checked = true;
        paintWelcomeDefaults(readWelcomeSettings({ grades: ['cea'], chosen: false, pNum: 59, optedOut: false, pensionDefault: 151.86 }));
        assert.deepEqual(rows(), [
            ['grade', 'Grade', 'CEA \u2014 from the roster'],
            ['code', 'Tax code', '1185L'],
            ['pension', 'Pension', '\u00A3151.86 on this payslip'],
            ['loan', 'Student loan', 'Plan 2 and a Postgraduate Loan'],
        ]);
        assert.equal(byId('setupDefaults').hidden, false);
        assert.equal(byId('setupConfirmRow').hidden, false);
    });

    // The list read a loan that has stopped as still deducted, whatever "Student loan stopped being deducted?" held.
    test('a loan that has stopped by this payslip says so; one that stops later, or never, does not', () => {
        byId('studentLoan').value = 'plan2';
        const stop = byId('slPaidOffFrom');
        for (const n of [59, 60]) { const o = doc.createElement('option'); o.value = String(n); o.textContent = `payslip ${n}`; stop.appendChild(o); }
        const loan = (/** @type {string} */ from) => {
            for (const o of stop.options) o.selected = false;
            for (const o of stop.options) if (o.value === from) o.selected = true;   // last: linkedom's select answers with the last one set
            paintWelcomeDefaults(readWelcomeSettings({ grades: ['cea'], chosen: false, pNum: 59, optedOut: false, pensionDefault: 151.86 }));
            return rows()[3][2];
        };
        assert.equal(loan('59'), 'Plan 2 \u2014 no longer deducted', 'from this payslip on');
        assert.equal(loan('60'), 'Plan 2', 'still deducted on this one');
        assert.equal(loan(''), 'Plan 2', '"No \u2014 still deducted"');
    });

    test('the pension: out of the scheme by the timeline, never by the box\u2019s lock; a blank box is the default', () => {
        const read = (/** @type {boolean} */ optedOut) => readWelcomeSettings({ grades: ['cea'], chosen: false, pNum: 59, optedOut, pensionDefault: 151.86 });
        byId('pensionAmt').value = '0.00';
        byId('pensionAmt').disabled = true;
        paintWelcomeDefaults(read(true));
        assert.equal(rows()[2][2], 'None \u2014 not in the scheme');
        // Locked because the payslip could not be read (paycalc-unread.js): in the scheme, its figure unknown.
        byId('pensionAmt').value = '';
        paintWelcomeDefaults(read(false));
        assert.equal(rows()[2][2], 'Railways Pension Scheme');
        byId('pensionAmt').disabled = false;
        paintWelcomeDefaults(read(false));
        assert.equal(rows()[2][2], '\u00A3151.86 on this payslip', 'a blank box is priced at the default, and says so');
    });

    test('settings that could not be read: no list and no button — the tax code box holds nothing of theirs', () => {
        paintWelcomeDefaults(readWelcomeSettings({ grades: ['cea'], chosen: false, pNum: 59, optedOut: false, pensionDefault: 151.86 }));
        paintWelcomeDefaults(null);
        assert.equal(rows().length, 0);
        assert.equal(byId('setupDefaults').hidden, true);
        assert.equal(byId('setupConfirmRow').hidden, true);
        assert.equal(byId('setupBannerBody').hidden, true, '"Change them" would refer to nothing');
        assert.equal(byId('setupLeadList').hidden, true, '"…from these settings:" would end on nothing');
        assert.equal(byId('setupLeadUnread').hidden, false);
        assert.match(byId('setupLeadUnread').textContent, /couldn\u2019t be loaded/);
        paintWelcomeDefaults(readWelcomeSettings({ grades: ['cea'], chosen: false, pNum: 59, optedOut: false, pensionDefault: 151.86 }));
        assert.equal(byId('setupLeadUnread').hidden, true, 'read again, the list is back');
        assert.equal(byId('setupBannerBody').hidden, false);
    });

    test('"Mine match" saved: the receipt, and focus on it — the welcome it was in has gone', () => {
        let confirmed = 0;
        byId('setupBanner').classList.remove('hidden');
        confirmFromWelcome(() => { confirmed++; return { outcome: 'saved', line: '\u2713 Settings saved' }; }, '2026/27');
        assert.equal(confirmed, 1, 'it runs Save settings itself, once');
        const line = byId('setupSaveFeedback');
        assert.equal(line.textContent, '\u2713 Settings saved for 2026/27. Next, add your hours under Your Hours This Period.');
        assert.equal(line.classList.contains('is-ok'), true);
        assert.equal(line.getAttribute('aria-live'), 'off', 'focused, it is read once — as focus, not as a live region too');
        assert.equal(doc.activeElement?.id, 'setupSaveFeedback', 'focus on the receipt');   // ids: a failing diff of two nodes inspects the whole page
        clearWelcomeLine();
        assert.equal(line.textContent, '', 'another payslip takes it down');
        // Told to ADD the hours the page had just counted from the calendar (UX audit, 29 Dec 2026). Asked after the save, which prices it.
        let priced = false;
        confirmFromWelcome(() => { priced = true; return { outcome: 'saved', line: '' }; }, '2026/27', () => priced);
        assert.equal(line.textContent, '\u2713 Settings saved for 2026/27. Hours from your calendar are already counted. Next, check them under Your Hours This Period.');
    });

    test('"Mine match" refused: the Settings card\u2019s reason beside the button, and focus stays', () => {
        byId('setupBanner').classList.remove('hidden');
        byId('setupConfirmBtn').focus();
        const refused = '\u26A0 Not saved \u2014 this device didn\u2019t keep your settings. Try again.';
        confirmFromWelcome(() => ({ outcome: 'refused', line: refused }), '2026/27');
        const line = byId('setupSaveFeedback');
        assert.equal(line.textContent, refused);
        assert.equal(line.classList.contains('is-warn'), true);
        assert.equal(line.getAttribute('aria-live'), null, 'not focused: the status line speaks it');
        assert.equal(doc.activeElement?.id, 'setupConfirmBtn', 'focus stays on the button');
        clearWelcomeWarning();
        assert.equal(line.textContent, '', 'a later save that kept ends the warning');
    });

    test('"Mine match" saved but for the payslip\u2019s pension: the card\u2019s own words, never "saved"', () => {
        const partial = '\u26A0 Settings saved, but this payslip\u2019s pension figure couldn\u2019t be updated on this device. Try Save again.';
        confirmFromWelcome(() => ({ outcome: 'partial', line: partial }), '2026/27');
        const line = byId('setupSaveFeedback');
        assert.equal(line.textContent, partial);
        assert.equal(line.classList.contains('is-warn'), true);
        assert.equal(doc.activeElement?.id, 'setupSaveFeedback', 'the welcome has gone: focus on what happened');
        line.classList.remove('is-warn'); line.classList.add('is-ok'); line.textContent = '\u2713 kept';
        clearWelcomeWarning();
        assert.equal(line.textContent, '\u2713 kept', 'a "saved" receipt is never taken down as a warning');
    });
});
