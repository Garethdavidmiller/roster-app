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
import { UNREAD_LINE, unreadPart, unreadNote, paintUnread } from '../paycalc-unread.js';
import { createSaveLine, saveStatusWords } from '../paycalc-save-line.js';

describe('could not read is not nothing saved', () => {
    test('every read worked — nothing is unread, whatever the reads found', () => {
        assert.equal(unreadPart({ entriesRead: true, ytdRead: true }), null);
    });
    test('the payslip\'s own entries first, then its Year to Date figures', () => {
        assert.equal(unreadPart({ entriesRead: false, ytdRead: true }), 'entries');
        assert.equal(unreadPart({ entriesRead: false, ytdRead: false }), 'entries');
        assert.equal(unreadPart({ entriesRead: true, ytdRead: false }), 'ytd');
    });
});

describe('no estimate from figures nobody read — the note says why', () => {
    test('a note for each, and none when everything was read', () => {
        assert.equal(unreadNote('entries'), "No estimate until this payslip's saved entries have loaded.");
        assert.equal(unreadNote('ytd'), "No estimate until this tax year's Year to Date figures have loaded.");
        assert.equal(unreadNote(null), '');
    });
    test('calm, and Year to Date spelled out', () => {
        for (const s of [UNREAD_LINE, unreadNote('entries'), unreadNote('ytd')]) {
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
        assert.deepEqual(words, { text: "⚠ We couldn't load this payslip — try again", cls: 'failed' });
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

/** A fake page: the hours card's body, Clear, the pension box and <body>'s classes. */
function fakeDoc() {
    const classes = new Set();
    const hours = { inert: false }, clear = { disabled: false }, pension = { disabled: false };
    /** @type {any} */ const doc = {
        querySelector: (/** @type {string} */ s) => (s === '#hoursCard > .card-body' ? hours : null),
        getElementById: (/** @type {string} */ id) => ({ clearBtn: clear, pensionAmt: pension })[id] ?? null,
        body: { classList: { toggle: (/** @type {string} */ c, /** @type {boolean} */ on) => { if (on) classes.add(c); else classes.delete(c); } } },
    };
    return { doc, hours, clear, pension, classes };
}

describe('nothing writes until a read has worked', () => {
    test('unread: the hours card is inert, Clear and the pension box are disabled', () => {
        const f = fakeDoc();
        paintUnread('entries', f.doc);
        assert.equal(f.hours.inert, true);
        assert.equal(f.clear.disabled, true);
        assert.equal(f.pension.disabled, true);
        assert.ok(f.classes.has('payslip-unread'));
    });
    test('read: released — except the pension box, whose lock is the opt-out\'s to say', () => {
        const f = fakeDoc();
        paintUnread('ytd', f.doc);
        paintUnread(null, f.doc);
        assert.equal(f.hours.inert, false);
        assert.equal(f.clear.disabled, false);
        assert.equal(f.pension.disabled, true, 'left as it was: loadPeriodData has just applied the opt-out');
        assert.ok(!f.classes.has('payslip-unread'));
    });
});
