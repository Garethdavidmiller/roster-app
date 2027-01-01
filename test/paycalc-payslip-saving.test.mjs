// @ts-check
// @lane unit
/**
 * paycalc-payslip-saving.test.mjs — the payslip on screen, kept (paycalc-payslip-saving.js), on the page's own markup.
 * Run: node --experimental-test-module-mocks scripts/run-tests.mjs test/paycalc-payslip-saving.test.mjs
 *
 * Until 27 Dec 2026 this lived inside paycalc-app.js's init(), where only a browser could reach it
 * (e2e/paycalc-saving.spec.js and -unread, which still drive it through the real page). Here: storage that refuses, a
 * second tab and a question answered, each over the REAL ls.js, write gate and form code. Figures invented.
 */
import { test, describe, beforeEach, afterEach, mock } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { installMemoryStorage } from '../test-fixtures/memory-storage.mjs';
import { domFrom, installDom } from './fake-dom.mjs';
import { fakeSession } from './lib/fake-session.mjs';

const { store: _ls, refuse } = installMemoryStorage();
fakeSession(mock);   // nobody signed in: the page as a test harness opens it
mock.module('../paycalc-roster-suggestions.js', {
    namedExports: { getOverridesFetchState: () => 'loaded', resetOverrides: () => {}, getRosterSuggestion: () => null,
        fetchOverridesForPeriod: async () => 'loaded' },
});
/** The questions asked, and what the member answers. @type {any[]} */ let asked = [];
/** @type {boolean|null} */ let answer = null;
mock.module('../overlay.js', { namedExports: { confirmDialog: async (/** @type {any} */ q) => { asked.push(q); return answer; } } });

const BODY = /<body[^>]*>([\s\S]*)<\/body>/.exec(readFileSync(new URL('../paycalc.html', import.meta.url), 'utf8'))?.[1] ?? '';
const { createPayslipSaving } = await import('../paycalc-payslip-saving.js');
const { createAdjSign } = await import('../paycalc-hours-inputs.js');
const { snapKey } = await import('../paycalc-roster-hint.js');
const { SK, bpKey, periodKey, ytdPayKey, ytdTaxKey, ytdSrcKey } = await import('../paycalc-migrations.js');
const { TAX_YEARS, firstPNumOf } = await import('../paycalc-calc.js');
const { periodByNum } = await import('../paycalc-periods.js');
const { setUnread, unreadNow } = await import('../paycalc-store.js');
const { loadSettings } = await import('../paycalc-settings.js');
const { TWO_TAP_MIN_MS } = await import('../two-tap.js');

const TY26 = /** @type {any} */ (TAX_YEARS.find((/** @type {any} */ t) => t.label === '2026/27'));
const [OCT, NOV] = [firstPNumOf(TY26) + 7, firstPNumOf(TY26) + 8];
/** @type {Document} */ let doc;
/** The page's window, for the `storage` event another tab's save arrives as. */ let win = new EventTarget();
const NodeEvent = globalThis.Event;   // before the page's own is installed
/** @type {() => void} */ let restore;
/** @type {ReturnType<typeof createPayslipSaving>} */ let form;
/** The rows that are the member's own on this visit (paycalc-app.js). @type {Set<string>} */ let typed;
/** The adjustment's + or −. @type {ReturnType<typeof createAdjSign>} */ let sign;
let forgot = 0, priced = 0;
const box = (/** @type {string} */ id) => /** @type {HTMLInputElement} */ (doc.getElementById(id));
const status = () => doc.getElementById('saveStatus')?.textContent ?? '';
/** A field as payslip `n` is stored, in words; '' for none. */ const kept = (/** @type {number} */ n, /** @type {string} */ f) => String(JSON.parse(_ls.get(periodKey(n)) ?? '{}')[f] ?? '');
const settle = () => new Promise(r => setImmediate(r));
/** Open payslip `n` as the page does. */
function show(n = +box('periodSelect').value) {
    form.leave();
    /** @type {HTMLElement} */ (doc.getElementById('periodSelect')).innerHTML = [OCT, NOV].map(x => `<option value="${x}"${x === n ? ' selected' : ''}>x</option>`).join('');
    const p = /** @type {any} */ (periodByNum(n));
    form.load(n, form.readFor(TY26, p));
    form.bringBack(n);
}
const type = (/** @type {Record<string, string>} */ boxes) => { for (const [id, v] of Object.entries(boxes)) box(id).value = v; form.autosave(); };

beforeEach(() => {
    _ls.clear(); for (const s of Object.values(refuse)) s.clear();
    setUnread(null); asked = []; answer = null; typed = new Set(); forgot = 0; priced = 0;
    const d = domFrom(BODY); doc = d.document; restore = installDom(d.document, d.window);
    win = new EventTarget(); /** @type {any} */ (globalThis).window = win;
    /** @type {any} */ (doc).getElementsByName = (/** @type {string} */ n) => doc.querySelectorAll(`[name="${n}"]`);
    _ls.set(SK.grade, 'roster'); _ls.set(SK.setup, '1');
    box('periodSelect').innerHTML = `<option value="${OCT}" selected>x</option>`;
    sign = createAdjSign();
    form = createPayslipSaving({ adj: sign, calculate: () => { priced++; }, showPayslip: () => show(), repaintSheets: () => {},
        typed, forgetCheck: () => { forgot++; } });
    loadSettings();
    show(OCT);
});
afterEach(() => { setUnread(null); restore(); delete (/** @type {any} */ (globalThis)).window; });

test('what is typed is stored, and said so only once it reads back', () => {
    type({ satH: '7', satM: '30' });
    assert.deepEqual([kept(OCT, 'satH'), kept(OCT, 'satM')], ['7', '30']);
    assert.match(status(), /^✓ Entries saved/);
    assert.equal(form.busy(), false);
    refuse.write.add(periodKey(OCT));
    type({ satH: '8' });
    assert.equal(status(), '⚠ Not saved — try again');
    assert.equal(kept(OCT, 'satH'), '7');
    assert.equal(form.busy(), true, 'an update would reload over the 8');
});

// The calendar's own refresh empties a box whose record has been moved or deleted. What is saved next is what is on screen: kept from the saved copy, those
// hours came back as the member's own beside the day they had moved to, and were paid twice (v31.84, for an hour on 1 Jan 2027).
test('hours the calendar took off the screen go at the next save; the last of them leaves the payslip entered, with none', () => {
    type({ rdwH: '8', rdwM: '30', satH: '3' });
    const gone = () => { box('rdwH').value = ''; box('rdwM').value = ''; typed.clear(); };   // as paycalc-roster-hint.js → refreshFromCalendarInBackground leaves it
    gone();
    type({ pensionAmt: '170' });
    const tick = /** @type {HTMLInputElement} */ (doc.getElementById('noSpecialCheck'));
    assert.deepEqual([Number(kept(OCT, 'rdwH')), Number(kept(OCT, 'rdwM')), kept(OCT, 'satH'), tick.checked], [0, 0, '3', false]);
    assert.match(status(), /^✓ Entries saved for this payslip/);
    type({ satH: '' }); type({ rdwH: '8', satH: '' }); gone(); typed.add('sat');
    type({ pensionAmt: '171' });
    assert.deepEqual([Number(kept(OCT, 'rdwH')), kept(OCT, 'noSpecialHours')], [0, 'true'], 'all noughts and no tick is “Not entered yet”: its whole pay leaves the year so far');
    for (const zero of [{ otH: '0' }, { satM: '00' }]) {   // a nought left in a box is no hours, and hid the tick
        tick.checked = false; type({ rdwH: '8' }); gone();
        type(/** @type {Record<string, string>} */ (zero));
        assert.equal(kept(OCT, 'noSpecialHours'), 'true', JSON.stringify(zero));
        type({ otH: '', satM: '' });
    }
    tick.checked = false; type({ rdwH: '8' }); typed.add('rdw'); box('rdwH').value = ''; type({ pensionAmt: '172' });
    assert.equal(tick.checked, false, 'emptied by hand, the tick is theirs to give');
});

test('figures the device refused are held while another payslip is open, then put back and saved', () => {
    refuse.write.add(periodKey(OCT));
    type({ satH: '8' });
    show(NOV);
    assert.equal(box('satH').value, '', 'November is its own payslip');
    assert.deepEqual([form.onScreenOnly(OCT), form.onScreenOnly(NOV), form.busy()], [true, false, true]);
    refuse.write.clear();
    show(OCT);
    assert.equal(box('satH').value, '8');
    assert.equal(kept(OCT, 'satH'), '8');
    assert.equal(form.busy(), false);
});

/** Try again, beside a line that says something could not be read. */ const tryAgain = () => /** @type {HTMLElement} */ (doc.getElementById('saveRetryBtn')).click();

test('a row emptied by hand while the device refused it comes back emptied, and the tick stays theirs to give', () => {
    type({ rdwH: '8' });
    refuse.write.add(periodKey(OCT));
    typed.add('rdw'); type({ rdwH: '' });
    show(NOV); typed.clear();
    refuse.write.clear();
    show(OCT);
    assert.deepEqual([Number(kept(OCT, 'rdwH')), kept(OCT, 'noSpecialHours')], [0, 'false']);
});

// A row the CALENDAR emptied is not one they emptied: held and brought back, the payslip lost its last hours with no tick, and left the year so far (1 Jan 2027).
test('a row the calendar emptied, held while the device refused it, is not taken for one they emptied', () => {
    type({ rdwH: '8' }); typed.clear();
    refuse.write.add(periodKey(OCT));
    type({ rdwH: '' });
    show(NOV); typed.clear();
    refuse.write.clear();
    show(OCT);
    assert.equal(typed.has('rdw'), false, 'the calendar’s emptying was put down to them');
});

// The version a held figure is compared with is the one it was TYPED over. Compared with what is stored now, another tab's
// figure looks like this tab's own starting point and is written over with no question.
// @guards pay-held-figure-version
test('a refused figure brought back over another tab’s newer one asks, and writes over nothing', () => {
    type({ satH: '7' });
    refuse.write.add(periodKey(OCT));
    type({ satH: '8' });
    show(NOV);
    refuse.write.clear();
    _ls.set(periodKey(OCT), JSON.stringify({ ...JSON.parse(_ls.get(periodKey(OCT)) ?? '{}'), satH: 5 }));
    show(OCT);
    assert.deepEqual([asked.length, kept(OCT, 'satH'), box('satH').value], [1, '5', '8']);
});

test('a refused figure whose payslip then cannot be read is still held, and comes back with Try again', () => {
    type({ satH: '7' });
    refuse.write.add(periodKey(OCT));
    type({ satH: '8' });
    show(NOV);
    refuse.write.clear(); refuse.read.add(periodKey(OCT));
    show(OCT);
    assert.deepEqual([unreadNow(), form.busy()], ['entries', true]);
    refuse.read.clear();
    tryAgain();
    assert.deepEqual([box('satH').value, kept(OCT, 'satH'), form.busy()], ['8', '8', false]);
});

test('a browser that keeps nothing says “Not saved”: nothing was cleared elsewhere, so nothing is asked', () => {
    type({ satH: '7' });
    _ls.clear();
    refuse.write.add('myb_ls_probe'); refuse.write.add(periodKey(OCT));
    type({ satH: '8' });
    assert.deepEqual([asked.length, status(), box('satH').value], [0, '⚠ Not saved — try again', '8']);
});

test('a clear the device refused is said, and the stored figure is back on screen', (t) => {
    type({ satH: '7' });
    refuse.remove.add(periodKey(OCT)); refuse.write.add(periodKey(OCT));
    type({ satH: '8' });
    const clear = /** @type {HTMLElement} */ (doc.getElementById('clearBtn'));
    clear.click();
    const now = performance.now() + TWO_TAP_MIN_MS + 1;
    t.mock.method(performance, 'now', () => now);
    clear.click();
    assert.match(status(), /Couldn’t clear this payslip/);
    assert.deepEqual([box('satH').value, kept(OCT, 'satH'), forgot], ['7', '7', 0]);
});

describe('another tab on the same payslip', () => {
    const elsewhere = (/** @type {object} */ d) => _ls.set(periodKey(OCT), JSON.stringify({ ...JSON.parse(_ls.get(periodKey(OCT)) ?? '{}'), ...d }));
    beforeEach(() => type({ satH: '7', sunH: '6' }));

    test('its other figures are kept beside this tab’s, with no question', () => {
        elsewhere({ rdwH: 4 });
        type({ satH: '9' });
        assert.deepEqual([kept(OCT, 'satH'), kept(OCT, 'rdwH'), box('rdwH').value, asked.length], ['9', '4', '4', 0]);
    });

    for (const [says, mine] of /** @type {const} */ ([[true, '9'], [false, '5'], [null, '5']])) test(`the same figure in both is asked about: ${says === null ? '“not now” writes nothing' : says ? 'this screen’s' : 'the other tab’s'}`, async () => {
        elsewhere({ satH: 5 });
        answer = says;
        type({ satH: '9' });
        assert.equal(asked.length, 1);
        assert.equal(kept(OCT, 'satH'), '5', 'nothing is written while it asks');
        await settle();
        assert.equal(kept(OCT, 'satH'), mine);
        assert.equal(box('satH').value, says === false ? '5' : '9');
    });

    for (const mine of [true, false]) test(`answered (${mine ? 'this screen’s' : 'the other tab’s'}) once another payslip is open: neither payslip takes the other’s figures`, async () => {
        _ls.set(periodKey(NOV), JSON.stringify({ sunH: 3 }));
        elsewhere({ satH: 5 }); answer = mine;
        type({ satH: '9' });
        show(NOV);
        await settle();
        assert.deepEqual([asked.length, box('satH').value, box('sunH').value], [1, '', '3'], 'November’s boxes took October’s figures');
        assert.deepEqual([kept(OCT, 'satH'), kept(OCT, 'sunH'), kept(NOV, 'satH'), kept(NOV, 'sunH')], ['5', '6', '', '3']);
    });

    test('changed a third time while it asks: asked afresh, never written over; and unread then, nothing is', async () => {
        elsewhere({ satH: 5 }); answer = true;
        type({ satH: '9' });
        elsewhere({ satH: 6 });
        await settle(); await settle();
        assert.deepEqual([asked.length, kept(OCT, 'satH')], [2, '9'], 'the 6 was written over with no question of its own');
        elsewhere({ satH: 5 });
        type({ satH: '8' });
        refuse.read.add(periodKey(OCT));
        await settle();
        assert.deepEqual([kept(OCT, 'satH'), status(), box('satH').value], ['5', '⚠ Not saved — try again', '8']);
    });

    for (const [says, sat] of /** @type {const} */ ([[true, '7'], [false, '']])) test(`cleared there, then a figure typed here: ${says ? 'this screen’s are all saved' : 'it stays cleared'}, and the estimate follows`, async () => {
        _ls.delete(periodKey(OCT)); answer = says;
        type({ sunH: '5' });
        assert.deepEqual([asked.length, _ls.has(periodKey(OCT))], [1, false], 'nothing is brought back unasked');
        const before = priced;
        await settle();
        assert.deepEqual([box('satH').value, kept(OCT, 'satH'), kept(OCT, 'sunH')], [sat, sat, says ? '5' : '']);
        assert.ok(priced > before, 'the take-home on screen is of the figures before the answer');
    });

    test('an answer the page went unread under is held, through another payslip too, until it can be saved', async () => {
        elsewhere({ satH: 5 }); answer = true;
        type({ satH: '9' });
        setUnread('ytd');
        await settle();
        assert.deepEqual([kept(OCT, 'satH'), form.busy()], ['5', true]);
        show(NOV);
        show(OCT);
        assert.deepEqual([box('satH').value, kept(OCT, 'satH'), form.busy()], ['9', '9', false]);
    });

    test('a figure this device refused is not painted over by its save, heard as it lands', () => {
        refuse.write.add(periodKey(OCT));
        type({ satH: '9' });
        elsewhere({ satH: 5 });
        win.dispatchEvent(Object.assign(new NodeEvent('storage'), { key: periodKey(OCT) }));
        assert.deepEqual([box('satH').value, status(), asked.length], ['9', '⚠ Not saved — try again', 0]);
    });

    test('a page brought back by Back reads what was saved while it was away', () => {
        elsewhere({ satH: 5 });
        win.dispatchEvent(Object.assign(new NodeEvent('pageshow'), { persisted: false }));
        assert.equal(box('satH').value, '7', 'premise: an ordinary opening reads nothing twice');
        win.dispatchEvent(Object.assign(new NodeEvent('pageshow'), { persisted: true }));
        assert.equal(box('satH').value, '5');
    });

    test('its Clear empties this screen too, or an old figure is saved back; a read refused then is not a Clear', () => {
        const hear = () => win.dispatchEvent(Object.assign(new NodeEvent('storage'), { key: periodKey(OCT) }));
        refuse.read.add(periodKey(OCT)); hear();
        assert.equal(box('satH').value, '7');
        refuse.read.clear(); _ls.delete(periodKey(OCT)); hear();
        assert.equal(box('satH').value, '');
        assert.equal(asked.length, 0);
    });

    test('its save alone, heard as a storage event, is brought up to date here', () => {
        elsewhere({ satH: 5 });
        win.dispatchEvent(Object.assign(new NodeEvent('storage'), { key: periodKey(OCT) }));
        assert.equal(box('satH').value, '5');
    });
});

test('another tab’s write elsewhere, and a Back Pay card that will not be read back, is said: no tick here would be kept', () => {
    const hear = () => win.dispatchEvent(Object.assign(new NodeEvent('storage'), { key: periodKey(NOV) }));
    hear();
    assert.equal(unreadNow(), null);
    refuse.read.add(bpKey(TY26));
    hear();
    assert.equal(unreadNow(), 'backpay');
    assert.match(status(), /Pay Rise Back Pay/);
});

test('Clear, confirmed, deletes the entries, empties the form and tells the page whose rows those now are', (t) => {
    sign.negative = true;
    type({ satH: '7', otherAdj: '20' });
    _ls.set(snapKey(OCT), JSON.stringify({ satH: 7, satM: 0 }));
    const clear = /** @type {HTMLElement} */ (doc.getElementById('clearBtn'));
    clear.click();
    assert.equal(kept(OCT, 'satH'), '7', 'one tap only asks');
    const now = performance.now() + TWO_TAP_MIN_MS + 1;   // a second tap, not the first one's bounce
    t.mock.method(performance, 'now', () => now);
    clear.click();
    assert.equal(_ls.has(periodKey(OCT)), false);
    assert.equal(box('satH').value, '');
    assert.equal(_ls.has(snapKey(OCT)), false, 'the same hours typed by hand later would come back gold, as the calendar’s');
    assert.ok(typed.has('sat'), 'a late calendar answer would refill the row');
    assert.equal(forgot, 1);
    assert.equal(sign.negative, false, 'the next adjustment typed would come off the pay');
});

test('entries storage will not read are never “none”: nothing is written until Try again reads them', () => {
    type({ satH: '7' });
    refuse.read.add(periodKey(OCT));
    show(OCT);
    assert.equal(unreadNow(), 'entries');
    type({ satH: '3' });
    assert.equal(kept(OCT, 'satH'), '7');
    refuse.read.clear();
    /** @type {HTMLElement} */ (doc.getElementById('saveRetryBtn')).click();
    assert.equal(unreadNow(), null);
    assert.equal(box('satH').value, '7');
});

// The write gate follows the payslip ARRIVING. Judged by the one left behind, it refused the stamp that says which payslip a
// Year to Date pair came from, and a later stamp could name another.
test('leaving a payslip that could not be read, the next may record where its Year to Date figures came from', () => {
    _ls.set(ytdPayKey(TY26), '20000'); _ls.set(ytdTaxKey(TY26), '2500');
    refuse.read.add(periodKey(OCT));
    show(OCT);
    assert.deepEqual([unreadNow(), _ls.has(ytdSrcKey(TY26))], ['entries', false], 'premise: nothing written while unread');
    show(NOV);
    assert.equal(unreadNow(), null);
    assert.equal(_ls.has(ytdSrcKey(TY26)), true);
});

test('each payslip opens on its own pension: the figure saved with it, or its own default', () => {
    const own = box('pensionAmt').value;
    assert.ok(Number(own) > 0, 'premise');
    type({ pensionAmt: '99.99' });
    show(NOV);
    assert.equal(box('pensionAmt').value, own, 'October’s figure was taken off November’s pay');
    show(OCT);
    assert.equal(box('pensionAmt').value, '99.99');
});

test('a setting the device refused says so, and stays said until that field is stored', () => {
    type({ satH: '7' });
    refuse.write.add(periodKey(OCT));
    box('slSkipCheck').checked = true;
    form.persistSetting(['slSkip'])();
    assert.equal(status(), '⚠ Not saved — try again');
    refuse.write.clear();
    form.persistSetting(['pension'])();
    assert.deepEqual([kept(OCT, 'slSkip'), form.busy()], ['true', false], 'the next setting carries the refused one');
});

test('a setting saves only its own field, never the calendar’s suggestion on screen', () => {
    type({ satH: '7' });
    box('sunH').value = '6'; box('sunH').classList.add('roster-suggested');
    box('slSkipCheck').checked = true;
    form.persistSetting(['slSkip'])();
    assert.equal(kept(OCT, 'slSkip'), 'true');
    assert.notEqual(kept(OCT, 'sunH'), '6');
});
