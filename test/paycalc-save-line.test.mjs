// @ts-check
// @lane hygiene
/**
 * paycalc-save-line.test.mjs — the Pay Calculator's "not saved" line (paycalc-save-line.js).
 * Run: node scripts/run-tests.mjs test/paycalc-save-line.test.mjs   (part of `npm run test:hygiene`)
 *
 * @nodeps-safe — runs on a bare checkout with nothing installed.
 *
 * Organised by what a wrong answer costs. The expensive direction is a Retry that runs something the
 * words did not name (a Clear's delete under "Not saved — try again"), and a "saved" over a setting
 * storage never kept. The rendered page — the real writes, the real Retry button — is
 * e2e/paycalc-saving.spec.js's.
 */
import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import { createSaveLine, saveStatusWords, settingsReread } from '../paycalc-save-line.js';

const NOT_SAVED = '⚠ Not saved — try again';
const NOT_CLEARED = "⚠ Couldn’t clear this payslip — its saved entries are still there. Try again";

/** A fake page: the status line, the Retry button and the live region, sharing one activeElement. */
function fakePage() {
    /** @type {any} */ const doc = { activeElement: null };
    /** @param {string} name */
    const el = (name) => {
        /** @type {any} */ const e = {
            name, hidden: false, ownerDocument: doc, kids: /** @type {any[]} */ ([]),
            get textContent() { return e.kids.map((/** @type {any} */ k) => k.textContent).join(''); },
            set textContent(v) { e.kids = v ? [{ textContent: v }] : []; },
            appendChild(/** @type {any} */ k) { e.kids.push(k); },
            setAttribute() {},
            focus() { doc.activeElement = e; },
        };
        return e;
    };
    doc.createElement = () => el('span');
    doc.createTextNode = (/** @type {string} */ t) => ({ textContent: t });
    const statusEl = el('status'), retryBtn = el('retry'), liveEl = el('live');
    retryBtn.hidden = true;
    return { doc, statusEl, retryBtn, liveEl };
}

/** Paint as updateSaveStatus does: the status line's words first, then the line. */
function paint(/** @type {ReturnType<typeof createSaveLine>} */ line, /** @type {ReturnType<typeof fakePage>} */ page, savedWords = '✓ Entries saved for this payslip') {
    page.statusEl.textContent = line.text ?? savedWords;
    line.paint(page);
}

describe('the words and what Retry runs are one failure\'s', () => {
    test('a setting refused while a Clear\'s failure stands leaves the Clear\'s words AND its Retry', () => {
        const line = createSaveLine();
        const clearPeriod = () => {}, persist = () => {};
        line.fail(NOT_CLEARED, { from: 'form', retry: clearPeriod });
        line.fail(NOT_SAVED, { from: 'setting', retry: persist, fields: ['pension'] });
        assert.equal(line.text, NOT_CLEARED, 'the words still name the Clear');
        assert.equal(line.retry, clearPeriod, '…and Retry still runs the Clear they name');
    });
});

describe('"saved" only for what storage kept', () => {
    test('a second setting\'s write carries the first one\'s refused field', () => {
        const line = createSaveLine();
        line.fail(NOT_SAVED, { from: 'setting', retry: () => {}, fields: ['pension'] });
        assert.deepEqual(line.settingFields(['slSkip']).sort(), ['pension', 'slSkip']);
    });

    test('a setting stored without the refused field does not end the line', () => {
        const line = createSaveLine();
        line.fail(NOT_SAVED, { from: 'setting', retry: () => {}, fields: ['slSkip'] });
        line.settingStored(['pension']);
        assert.equal(line.text, NOT_SAVED, 'slSkip is still not stored');
    });

    test('a setting stored WITH the refused field ends the line', () => {
        const line = createSaveLine();
        line.fail(NOT_SAVED, { from: 'setting', retry: () => {}, fields: ['slSkip'] });
        line.settingStored(line.settingFields(['pension']));
        assert.equal(line.text, null);
        assert.equal(line.retry, null);
    });

    test('a setting stored never ends a line about the form', () => {
        const line = createSaveLine();
        line.fail(NOT_SAVED, { from: 'form', retry: () => {} });
        line.settingStored(['pension', 'slSkip']);
        assert.equal(line.text, NOT_SAVED);
    });

    test('a whole-form save or a fresh load forgets the refused fields', () => {
        const line = createSaveLine();
        line.fail(NOT_SAVED, { from: 'setting', retry: () => {}, fields: ['slSkip'] });
        line.stored();
        assert.deepEqual(line.settingFields(['pension']), ['pension']);
        line.fail(NOT_SAVED, { from: 'setting', retry: () => {}, fields: ['slSkip'] });
        line.reset();
        assert.deepEqual(line.settingFields(['pension']), ['pension']);
    });
});

describe('a hidden Retry gives its focus to the line', () => {
    test('Retry focused and nothing left to retry: focus goes to the status line', () => {
        const line = createSaveLine(), page = fakePage();
        line.fail(NOT_SAVED, { retry: () => {} });
        paint(line, page);
        assert.equal(page.retryBtn.hidden, false);
        page.doc.activeElement = page.retryBtn;
        line.stored();
        paint(line, page);
        assert.equal(page.retryBtn.hidden, true);
        assert.equal(page.doc.activeElement, page.statusEl);
    });

    test('Retry hiding without focus moves nobody\'s focus', () => {
        const line = createSaveLine(), page = fakePage();
        line.fail(NOT_SAVED, { retry: () => {} });
        paint(line, page);
        page.doc.activeElement = { name: 'satH' };
        line.stored();
        paint(line, page);
        assert.equal(page.doc.activeElement.name, 'satH');
    });
});

describe('a change of state is spoken, a keystroke is not', () => {
    test('the line going up is spoken once, not again on the next refused keystroke', () => {
        const line = createSaveLine(), page = fakePage();
        paint(line, page);
        assert.equal(page.liveEl.textContent, '', 'an ordinary save says nothing');
        line.fail(NOT_SAVED, { retry: () => {} });
        paint(line, page);
        assert.equal(page.liveEl.textContent, NOT_SAVED);
        page.liveEl.kids = [{ textContent: 'sentinel' }];
        line.fail(NOT_SAVED, { retry: () => {} });
        paint(line, page);
        assert.equal(page.liveEl.textContent, 'sentinel', 'the same line again is not re-spoken');
    });

    test('a write that ends the line speaks the recovery', () => {
        const line = createSaveLine(), page = fakePage();
        line.fail(NOT_SAVED, { retry: () => {} });
        paint(line, page);
        line.stored();
        paint(line, page);
        assert.equal(page.liveEl.textContent, '✓ Entries saved for this payslip');
    });

    test('a payslip loaded afresh ends the line silently', () => {
        const line = createSaveLine(), page = fakePage();
        line.fail(NOT_SAVED, { retry: () => {} });
        paint(line, page);
        line.reset();
        paint(line, page, 'No entries saved for this payslip');
        assert.equal(page.liveEl.textContent, '');
    });

    test('where focus moved to the line, the region is emptied rather than said twice', () => {
        const line = createSaveLine(), page = fakePage();
        line.fail(NOT_SAVED, { retry: () => {} });
        paint(line, page);
        page.doc.activeElement = page.retryBtn;
        line.stored();
        paint(line, page);
        assert.equal(page.liveEl.textContent, '');
    });
});

// ── THE STATUS LINE'S WORDS (saveStatusWords, out of paycalc-app.js on 28 Nov 2026) ──────────────
// What a wrong answer costs: "saved" over figures storage never kept, or "No entries saved" over
// entries that cannot be read — the member types over them believing there was nothing there.
describe('saveStatusWords — what the status line says about a payslip', () => {
    const DEF = 147.36;
    /** @param {any} data */ const saved = (data) => ({ data, error: false });

    test('a failure on the line is said as it stands, whatever storage holds', () => {
        assert.deepEqual(saveStatusWords({ failure: NOT_SAVED, saved: saved({ satH: 3 }), defaultPension: DEF }),
            { text: NOT_SAVED, cls: 'failed' });
    });

    test('entries that cannot be read say so, never "No entries saved"', () => {
        const w = saveStatusWords({ failure: null, saved: { data: null, error: 'bad' }, defaultPension: DEF });
        assert.equal(w.cls, 'corrupt');
        assert.match(w.text, /Couldn’t read this payslip’s saved entries/);
    });

    test('entries are "Entries saved"; a pension of the payslip\'s own alone is saved, but not an entry', () => {
        const yes = { text: '✓ Entries saved for this payslip', cls: 'saved' };
        const pension = { text: '✓ Pension saved for this payslip', cls: 'saved' };
        assert.deepEqual(saveStatusWords({ failure: null, saved: saved({ satH: 3 }), defaultPension: DEF }), yes);
        assert.deepEqual(saveStatusWords({ failure: null, saved: saved({ satH: 3, pension: 0 }), defaultPension: DEF }), yes);
        assert.deepEqual(saveStatusWords({ failure: null, saved: saved({ pension: 0 }), defaultPension: DEF }), pension, 'a £0 opt-out alone');
        assert.deepEqual(saveStatusWords({ failure: null, saved: saved({ pension: 147.37 }), defaultPension: DEF }), pension);
        assert.equal(saveStatusWords({ failure: null, saved: saved({ pension: 147.364 }), defaultPension: DEF }).cls, 'unsaved',
            'within half a penny of the default is the default');
    });

    test('only payslip figures are named as the comparison they are', () => {
        for (const o of [{ actualNet: 0 }, { actualGross: 0 }, { actualTax: 0 }, { actualNi: 0 }, { actualPension: 0 }, { askAbout: 'hpp:0' }, { matched: 'bank:0.00' }]) {
            assert.equal(saveStatusWords({ failure: null, saved: saved(o), defaultPension: DEF }).text, '✓ Payslip check saved', Object.keys(o)[0]);
        }
    });

    test('nothing stored, or an empty record, is "No entries saved"', () => {
        const no = { text: 'No entries saved for this payslip', cls: 'unsaved' };
        assert.deepEqual(saveStatusWords({ failure: null, saved: null, defaultPension: DEF }), no);
        assert.deepEqual(saveStatusWords({ failure: null, saved: saved({ satH: 0, slSkip: false }), defaultPension: DEF }), no);
    });

    // OWNER'S CALL 1 (19 Dec 2026): the calendar's figures on screen are counted in the £ and saved nowhere until the
    // member acts (invariant 11). "No entries saved" beside them, or "✓ Entries saved" over them, said nothing of the
    // figures the £ was made of; the line now counts them and names the act that keeps them.
    test('calendar figures not saved are counted, and the line says how to keep them', () => {
        assert.deepEqual(saveStatusWords({ failure: null, saved: null, defaultPension: DEF, unsavedShown: 2 }),
            { text: '2 figures from your calendar are counted but not saved yet. Select Fill from calendar to save them, or type your own.', cls: 'unsaved' });
        assert.equal(saveStatusWords({ failure: null, saved: null, defaultPension: DEF, unsavedShown: 1 }).text,
            '1 figure from your calendar is counted but not saved yet. Select Fill from calendar to save it, or type your own.');
        // With entries of the member's saved the card's button reads "Replace with calendar values", which overwrites
        // them: the act named is the figure's own row.
        assert.deepEqual(saveStatusWords({ failure: null, saved: saved({ otH: 2 }), defaultPension: DEF, unsavedShown: 1 }),
            { text: '✓ Entries saved, except 1 figure from your calendar — select its row under “From your calendar” to save it', cls: 'unsaved' });
        // Any row's tap saves every figure beside it (a save stores the whole payslip), so the plural says so.
        assert.equal(saveStatusWords({ failure: null, saved: saved({ otH: 2 }), defaultPension: DEF, unsavedShown: 3 }).text,
            '✓ Entries saved, except 3 figures from your calendar — select any of their rows under “From your calendar” to save them all');
        assert.equal(saveStatusWords({ failure: null, saved: saved({ pension: 0 }), defaultPension: DEF, unsavedShown: 1 }).text,
            '✓ Pension saved for this payslip. 1 figure from your calendar is counted but not saved yet. Select Fill from calendar to save it, or type your own.',
            'a pension alone is not an entry: Fill from calendar is the button then, and what IS kept is still said');
        assert.match(saveStatusWords({ failure: null, saved: saved({ actualNet: 1750 }), defaultPension: DEF, unsavedShown: 2 }).text,
            /^✓ Payslip check saved\. 2 figures from your calendar are counted but not saved/);
    });

    // Review of Release 6: a payslip nothing priced (a grade with no rates; £–) counted nothing, and a browser that will
    // not save cannot be told to Fill or type to save.
    test('figures on a payslip with no estimate are "on this payslip", never "counted"', () => {
        assert.equal(saveStatusWords({ failure: null, saved: null, defaultPension: DEF, unsavedShown: 2, counted: false }).text,
            '2 figures from your calendar are on this payslip but not saved yet. Select Fill from calendar to save them, or type your own.');
    });

    test('a browser that will not save keeps its plain words: no act is offered that cannot work', () => {
        assert.deepEqual(saveStatusWords({ failure: null, saved: null, defaultPension: DEF, unsavedShown: 2, canSave: false }),
            { text: 'No entries saved for this payslip', cls: 'unsaved' });
    });

    // 1 Jan 2027: a record deleted after a Fill left the card's £ without the hours, the year so far with them, and "✓ Entries saved" over both.
    test('hours saved here that the calendar no longer has are named, with both ways on; figures to be saved are said first', () => {
        const say = (/** @type {string[]} */ gone, more = {}) => saveStatusWords({ failure: null, saved: saved({ rdwH: 8, otH: 2, satH: 3 }), defaultPension: DEF, gone, ...more });
        assert.deepEqual(say(['rdw']), { cls: 'unsaved',
            text: '✓ Entries saved, but your calendar no longer has the Rest Day Working hours. Select Replace with calendar values to take them off, or type them in again to keep them.' });
        assert.match(say(['rdw'], { ownToo: true }).text, /hours\. They come off the next time you change anything here, or type them in again to keep them\.$/, 'Replace would write over the rows they typed');
        assert.match(say(['ot', 'rdw']).text, /no longer has the Overtime and Rest Day Working hours\./);
        assert.match(say(['sat', 'ot', 'rdw']).text, /no longer has the Rostered Saturday, Overtime and Rest Day Working hours\./);
        assert.match(say(['rdw'], { unsavedShown: 1 }).text, /except 1 figure from your calendar/, 'saving that one takes the other off');
        assert.equal(say(['rdw'], { failure: NOT_SAVED }).text, NOT_SAVED);
        assert.equal(say([]).cls, 'saved');
    });
    test('…never over a failure or unreadable entries, and nothing unsaved changes nothing', () => {
        assert.equal(saveStatusWords({ failure: NOT_SAVED, saved: null, defaultPension: DEF, unsavedShown: 2 }).text, NOT_SAVED);
        assert.equal(saveStatusWords({ failure: null, saved: { data: null, error: true }, defaultPension: DEF, unsavedShown: 2 }).cls, 'corrupt');
        assert.deepEqual(saveStatusWords({ failure: null, saved: saved({ satH: 3 }), defaultPension: DEF, unsavedShown: 0 }),
            { text: '✓ Entries saved for this payslip', cls: 'saved' }, 'saved and gold says nothing unsaved');
    });
});

// ── ANOTHER TAB'S SETTING IS ALWAYS READ, AND NEVER RELOADS THE PAYSLIP OVER THE LINE ─────────────
// A re-read of the settings reloads the payslip with them, and while this line is up the typed figures are on screen
// only. Skipping the whole read kept them and left this tab's old settings to be written over the other tab's. The
// decision is `settingsReread`; its wiring is e2e/paycalc-saving.spec.js's.
describe('what another tab\'s write re-reads', () => {
    const watched = ['myb_pc_x_code', 'myb_pc_x_ytd_pay_2026_27'];
    const ask = (/** @type {Partial<{ key: string|null, unread: boolean, lineText: string|null, asking: boolean }>} */ o) =>
        settingsReread({ key: 'myb_pc_x_code', watched, unread: false, lineText: null, asking: false, ...o });

    test('a watched key, or another tab\'s clear(), re-reads the settings and the payslip', () => {
        assert.equal(ask({}), 'all');
        assert.equal(ask({ key: 'myb_pc_x_ytd_pay_2026_27' }), 'all');
        assert.equal(ask({ key: null }), 'all', 'clear() names no key');
    });

    test('a key the page does not watch re-reads nothing', () => {
        for (const o of [{}, { unread: true }, { lineText: NOT_SAVED }, { asking: true }]) assert.equal(ask({ key: 'myb_pc_x_p60', ...o }), null);
    });

    test('with figures on screen only, or anything unread, the settings alone', () => {
        for (const o of [{ lineText: NOT_SAVED }, { asking: true }, { unread: true }]) {
            assert.equal(ask(o), 'settings', JSON.stringify(o));
            assert.equal(ask({ key: null, ...o }), 'settings', `clear() ${JSON.stringify(o)}`);
        }
    });

    test('the line is about the form only while a form write is what failed', () => {
        const line = createSaveLine();
        assert.equal(line.aboutForm, false);
        line.fail(NOT_SAVED, { from: 'setting' });
        assert.equal(line.aboutForm, false, 'a setting\'s');
        line.fail(NOT_SAVED);
        assert.equal(line.aboutForm, true);
        line.stored();
        assert.equal(line.aboutForm, false);
    });

    test('the line holds text for as long as the failure stands, and none once a write lands', () => {
        const line = createSaveLine();
        assert.equal(line.text, null);
        line.fail(NOT_SAVED, { retry: () => {} });
        assert.equal(line.text, NOT_SAVED);
        line.stored();
        assert.equal(line.text, null);
    });
});
