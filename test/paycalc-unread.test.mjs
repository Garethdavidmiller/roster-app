// @ts-check
// @lane hygiene
/**
 * paycalc-unread.test.mjs — a payslip whose saved figures could not be read (paycalc-unread.js).
 * Run: node scripts/run-tests.mjs test/paycalc-unread.test.mjs   (part of `npm run test:hygiene`)
 *
 * @nodeps-safe — runs on a bare checkout with nothing installed.
 *
 * The expensive wrong answers: "could not read" taken for "nothing saved" (a default dressed as the
 * member's figure, then saved over theirs), an estimate drawn from figures nobody read, and "saved"
 * beside them. The page — the real read failing, Try again, the writers refusing — is
 * e2e/paycalc-unread.spec.js's.
 */
import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import { UNREAD_LINE, SETTINGS_UNREAD_LINE, HPP_UNREAD_LINE, unreadPart, unreadLine, unreadNote, notSavedWhileUnread, paintUnread, skippedAdvice,
    UNREAD_INERT, UNREAD_DISABLED } from '../paycalc-unread.js';
import { createSaveLine, saveStatusWords } from '../paycalc-save-line.js';

describe('could not read is not nothing saved', () => {
    test('every read worked — nothing is unread, whatever the reads found', () => {
        assert.equal(unreadPart({ entriesRead: true, ytdRead: true }), null);
    });
    test('the payslip\'s own entries first, then its Year to Date figures, then the settings', () => {
        assert.equal(unreadPart({ entriesRead: false, ytdRead: true }), 'entries');
        assert.equal(unreadPart({ entriesRead: false, ytdRead: false, settingsRead: false }), 'entries');
        assert.equal(unreadPart({ entriesRead: true, ytdRead: false, settingsRead: false }), 'ytd');
        assert.equal(unreadPart({ entriesRead: true, ytdRead: true, settingsRead: false }), 'settings');
        assert.equal(unreadPart({ entriesRead: true, ytdRead: true, settingsRead: true }), null);
    });
    test('the line names what could not be loaded', () => {
        assert.equal(unreadLine('entries'), "⚠ We couldn’t load this payslip — try again");
        // Its own words (5 Dec 2026): "this payslip" told a member the payslip failed when its entries were fine.
        assert.equal(unreadLine('ytd'), "⚠ We couldn’t load this tax year’s Year to Date figures — try again");
        assert.notEqual(unreadLine('ytd'), UNREAD_LINE);
        assert.equal(unreadLine('settings'), "⚠ We couldn’t load your settings — try again");
        assert.equal(unreadLine('hpp'), "⚠ We couldn’t load this payslip’s Holiday Pay Premium — try again");
        assert.equal(unreadLine('backpay'), "⚠ We couldn’t load this tax year’s Pay Rise Back Pay — try again");
    });
});

describe('no estimate from figures nobody read — the note says why', () => {
    test('a note for each, and none when everything was read', () => {
        assert.equal(unreadNote('entries'), "No estimate until this payslip’s saved entries have loaded.");
        assert.equal(unreadNote('ytd'), "No estimate until this tax year’s Year to Date figures have loaded.");
        assert.equal(unreadNote('settings'), 'No estimate until your settings have loaded.');
        assert.equal(unreadNote('hpp'), "No estimate until this payslip’s Holiday Pay Premium has loaded.");
        assert.equal(unreadNote('backpay'), "No estimate until this tax year’s Pay Rise Back Pay has loaded.");
        assert.equal(unreadNote(null), '');
    });
    test('calm, and Year to Date spelled out', () => {
        for (const s of [UNREAD_LINE, SETTINGS_UNREAD_LINE, HPP_UNREAD_LINE, unreadNote('entries'), unreadNote('ytd'), unreadNote('settings'),
            unreadNote('hpp'), notSavedWhileUnread('entries'), notSavedWhileUnread('settings'), notSavedWhileUnread('hpp'),
            unreadLine('backpay'), unreadNote('backpay'), notSavedWhileUnread('backpay'), unreadLine('ytd'), notSavedWhileUnread('ytd'),
            skippedAdvice({ unread: 1, damaged: 1 })]) {
            assert.doesNotMatch(s, /!|\bYTD\b/, s);
        }
    });
});

describe('never "saved" for entries not read', () => {
    test('the line goes up over saved entries, with Try again, and says so — not "Entries saved"', () => {
        const line = createSaveLine();
        let retried = 0;
        line.fail(UNREAD_LINE, { retry: () => { retried++; } });
        const words = saveStatusWords({ failure: line.text, saved: { data: { satH: 3 }, error: false }, defaultPension: 0 });
        assert.deepEqual(words, { text: "⚠ We couldn’t load this payslip — try again", cls: 'failed' });
        line.retry?.();
        assert.equal(retried, 1, 'Try again runs the load it was given');
    });
    test('a fresh load that reads ends it', () => {
        const line = createSaveLine();
        line.fail(UNREAD_LINE, { retry: () => {} });
        line.reset();
        assert.equal(line.text, null);
        assert.equal(saveStatusWords({ failure: line.text, saved: { data: { satH: 3 }, error: false }, defaultPension: 0 }).text,
            '✓ Entries saved for this payslip');
    });
    test('a setting refused while it stands does not replace it', () => {
        const line = createSaveLine();
        line.fail(UNREAD_LINE, { retry: () => {} });
        line.fail('⚠ Not saved — try again', { from: 'setting', retry: () => {} });
        assert.equal(line.text, UNREAD_LINE);
    });
});

/** A fake page: the hours card's body, the Settings card's and its line, Clear, the pension box, the
 *  Year to Date card's three controls, the premium and back-pay cards' bodies, the banner ticks and the fill. */
function fakeDoc() {
    const hours = { inert: false }, clear = { disabled: false }, pension = { disabled: false }, settings = { inert: false };
    const ytd = { ytdPay: { disabled: false }, ytdTax: { disabled: false }, ytdSrcSelect: { disabled: false } }, said = { textContent: '' };
    /** @type {Record<string, any>} */ const cards = Object.fromEntries(UNREAD_INERT.map(id => [id, { inert: false }]));
    /** @type {Record<string, any>} */ const lone = Object.fromEntries(UNREAD_DISABLED.map(id => [id, { disabled: false, dataset: {} }]));
    /** @type {Record<string, any>} */ const byId = { clearBtn: clear, pensionAmt: pension, settingsBody: settings, settingsSaveFeedback: said, ...ytd, ...cards, ...lone };
    /** @type {any} */ const doc = {
        querySelector: (/** @type {string} */ s) => (s === '#hoursCard > .card-body' ? hours : null),
        getElementById: (/** @type {string} */ id) => byId[id] ?? null,
    };
    return { doc, hours, clear, pension, settings, ytd, said, cards, lone };
}

describe('nothing writes until a read has worked', () => {
    test('unread: the hours card is inert, Clear and the pension box are disabled', () => {
        const f = fakeDoc();
        paintUnread('entries', f.doc);
        assert.equal(f.hours.inert, true);
        assert.equal(f.clear.disabled, true);
        assert.equal(f.pension.disabled, true);
    });
    // The Settings card's Save patched the unread payslip's pension from a box holding the DEFAULT, and
    // the Year to Date card stored a source for figures nobody read: both lock for ANY part.
    for (const part of /** @type {const} */ (['entries', 'ytd', 'settings', 'hpp', 'backpay'])) {
        test(`unread ${part}: the Settings card and the whole Year to Date card are locked too`, () => {
            const f = fakeDoc();
            paintUnread(part, f.doc);
            assert.equal(f.settings.inert, true);
            for (const [id, c] of Object.entries(f.ytd)) assert.equal(c.disabled, true, id);
            paintUnread(null, f.doc);
            assert.equal(f.settings.inert, false);
            for (const [id, c] of Object.entries(f.ytd)) assert.equal(c.disabled, false, id);
        });
    }
    test('a refused Settings write is said — and the line goes once a read has worked, never Save\'s own', () => {
        assert.equal(notSavedWhileUnread('entries'), '⚠ Not saved — this payslip couldn\u2019t be loaded. Select Try again first.');
        assert.equal(notSavedWhileUnread('ytd'), '⚠ Not saved — this tax year\u2019s Year to Date figures couldn\u2019t be loaded. Select Try again first.',
            'the Year to Date figures are named, never "this payslip", whose entries are fine');
        assert.equal(notSavedWhileUnread('settings'), '⚠ Not saved — your settings couldn\u2019t be loaded. Select Try again first.');
        assert.equal(notSavedWhileUnread('hpp'), '⚠ Not saved — this payslip\u2019s Holiday Pay Premium couldn\u2019t be loaded. Select Try again first.');
        assert.equal(notSavedWhileUnread('backpay'), '⚠ Not saved — this tax year\u2019s Pay Rise Back Pay couldn\u2019t be loaded. Select Try again first.');
        const f = fakeDoc();
        f.said.textContent = notSavedWhileUnread('settings');
        paintUnread('settings', f.doc);
        assert.equal(f.said.textContent, notSavedWhileUnread('settings'), 'kept while still unread');
        paintUnread(null, f.doc);
        assert.equal(f.said.textContent, '');
        f.said.textContent = '✓ Settings saved';
        paintUnread(null, f.doc);
        assert.equal(f.said.textContent, '✓ Settings saved');
    });
    test('the Year to Date line a refused write said goes too, once a read has worked (5 Dec 2026)', () => {
        const f = fakeDoc();
        f.said.textContent = notSavedWhileUnread('ytd');
        paintUnread('ytd', f.doc);
        assert.equal(f.said.textContent, notSavedWhileUnread('ytd'), 'kept while still unread');
        paintUnread(null, f.doc);
        assert.equal(f.said.textContent, '', 'a read that worked left "Not saved" up about the Year to Date figures');
    });
    test('unread settings: the Settings card is locked too — each edit there saves every setting', () => {
        const f = fakeDoc();
        paintUnread('settings', f.doc);
        assert.equal(f.settings.inert, true);
        assert.equal(f.hours.inert, true);
        paintUnread(null, f.doc);
        assert.equal(f.settings.inert, false);
    });
    test('read: released — except the pension box, whose lock is the opt-out\'s to say', () => {
        const f = fakeDoc();
        paintUnread('ytd', f.doc);
        paintUnread(null, f.doc);
        assert.equal(f.hours.inert, false);
        assert.equal(f.clear.disabled, false);
        assert.equal(f.pension.disabled, true, 'left as it was: loadPeriodData has just applied the opt-out');
    });
});

describe('every control whose write the gate would refuse is locked, so no edit is dropped in silence', () => {
    test('the two money cards, the cards a gate-refused edit would vanish from, and the lone controls', () => {
        assert.deepEqual(UNREAD_INERT, ['hppCardBody', 'backPayBody']);
        assert.deepEqual(UNREAD_DISABLED, ['hppBannerTick', 'bpBannerTick', 'fillYearBtn', 'gradePromptUse', 'gradePromptKeep']);
    });
    for (const part of /** @type {const} */ (['entries', 'ytd', 'settings', 'hpp', 'backpay'])) {
        test(`unread ${part}: locked, and released exactly`, () => {
            const f = fakeDoc();
            paintUnread(part, f.doc);
            for (const [id, c] of Object.entries(f.cards)) assert.equal(c.inert, true, id);
            for (const [id, c] of Object.entries(f.lone)) assert.equal(c.disabled, true, id);
            paintUnread(part, f.doc);   // a second paint while still unread changes nothing
            paintUnread(null, f.doc);
            for (const [id, c] of Object.entries(f.cards)) assert.equal(c.inert, false, id);
            for (const [id, c] of Object.entries(f.lone)) { assert.equal(c.disabled, false, id); assert.equal(c.dataset.unreadLock, undefined, id); }
        });
    }
    test('a refused grade answer\'s line on the prompt goes once a read has worked, as the Settings card\'s does', () => {
        const f = fakeDoc();
        const prompt = { textContent: notSavedWhileUnread('entries'), hidden: false };
        const doc = { ...f.doc, getElementById: (/** @type {string} */ id) => (id === 'gradePromptDone' ? prompt : f.doc.getElementById(id)) };
        paintUnread('entries', /** @type {any} */ (doc));
        assert.equal(prompt.hidden, false, 'kept while still unread');
        paintUnread(null, /** @type {any} */ (doc));
        assert.deepEqual(prompt, { textContent: '', hidden: true });
        prompt.textContent = '✓ Now using CES rates.'; prompt.hidden = false;
        paintUnread(null, /** @type {any} */ (doc));
        assert.equal(prompt.textContent, '✓ Now using CES rates.', 'never an answer that landed');
    });
    test('releasing never unlocks what another rule locked — a fill under way keeps its button disabled', () => {
        const f = fakeDoc();
        f.lone.fillYearBtn.disabled = true;   // `_filling`
        paintUnread('entries', f.doc);
        paintUnread(null, f.doc);
        assert.equal(f.lone.fillYearBtn.disabled, true);
        assert.equal(f.lone.hppBannerTick.disabled, false);
    });
});

describe('a total that left payslips out says what to do about each kind', () => {
    test('a read storage refused: open it to load it again — its entries are intact, nothing to re-enter', () => {
        assert.equal(skippedAdvice({ unread: 1, damaged: 0 }), 'open that payslip above to load it again');
        assert.equal(skippedAdvice({ unread: 2, damaged: 0 }), 'open those payslips above to load them again');
    });
    test('a damaged record, and only that: enter the hours again', () => {
        assert.equal(skippedAdvice({ unread: 0, damaged: 1 }), 'open that payslip above and enter the hours again');
        assert.equal(skippedAdvice({ unread: 0, damaged: 3 }, { noun: 'period' }), 'open those periods above and enter the hours again');
    });
    test('both: words true for each', () => {
        assert.equal(skippedAdvice({ unread: 1, damaged: 1 }, { where: '' }),
            "open those payslips to load them again, and enter the hours again on any that still can’t be read");
    });
});
