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
const { HM_PAIRS } = await import('../paycalc-format.js');
const { giveRow, isCalendars, isTouched, snapKey } = await import('../paycalc-hours-rows.js');
const { SK, bpKey, periodKey, ytdPayKey, ytdTaxKey, ytdSrcKey } = await import('../paycalc-migrations.js');
const { TAX_YEARS, firstPNumOf } = await import('../paycalc-calc.js');
const { periodByNum } = await import('../paycalc-periods.js');
const { setUnread, unreadNow } = await import('../paycalc-store.js');
const { loadSettings, saveSettings, confirmSettings, paintSettingsForYear } = await import('../paycalc-settings.js');
const { TWO_TAP_MIN_MS } = await import('../two-tap.js');
const { wireSettingsInputs } = await import('../paycalc-settings-inputs.js');

const TY26 = /** @type {any} */ (TAX_YEARS.find((/** @type {any} */ t) => t.label === '2026/27'));
const [OCT, NOV] = [firstPNumOf(TY26) + 7, firstPNumOf(TY26) + 8];
/** @type {Document} */ let doc;
/** The page's window, for the `storage` event another tab's save arrives as. */ let win = new EventTarget();
const NodeEvent = globalThis.Event;   // before the page's own is installed
/** @type {() => void} */ let restore;
/** @type {ReturnType<typeof createPayslipSaving>} */ let form;
/** The adjustment's + or −. @type {ReturnType<typeof createAdjSign>} */ let sign;
let forgot = 0, priced = 0;
const box = (/** @type {string} */ id) => /** @type {HTMLInputElement} */ (doc.getElementById(id));
const status = () => doc.getElementById('saveStatus')?.textContent ?? '';
/** A field as payslip `n` is stored, in words; '' for none. */ const kept = (/** @type {number} */ n, /** @type {string} */ f) => String(JSON.parse(_ls.get(periodKey(n)) ?? '{}')[f] ?? '');
const settle = () => new Promise(r => setImmediate(r));
/** Open payslip `n` as the page does; `again`, as it reads the same one again. */
function show(n = +box('periodSelect').value, { again = false } = {}) {
    form.leave({ again });
    /** @type {HTMLElement} */ (doc.getElementById('periodSelect')).innerHTML = [OCT, NOV].map(x => `<option value="${x}"${x === n ? ' selected' : ''}>x</option>`).join('');
    const p = /** @type {any} */ (periodByNum(n));
    form.load(n, form.readFor(TY26, p));
    form.bringBack(n);
}
const type = (/** @type {Record<string, string>} */ boxes) => { for (const [id, v] of Object.entries(boxes)) box(id).value = v; form.autosave(); };

beforeEach(() => {
    _ls.clear(); for (const s of Object.values(refuse)) s.clear();
    setUnread(null); asked = []; answer = null; forgot = 0; priced = 0;
    const d = domFrom(BODY); doc = d.document; restore = installDom(d.document, d.window);
    win = new EventTarget(); /** @type {any} */ (globalThis).window = win;
    /** @type {any} */ (doc).getElementsByName = (/** @type {string} */ n) => doc.querySelectorAll(`[name="${n}"]`);
    _ls.set(SK.grade, 'roster'); _ls.set(SK.setup, '1');
    box('periodSelect').innerHTML = `<option value="${OCT}" selected>x</option>`;
    sign = createAdjSign();
    form = createPayslipSaving({ adj: sign, calculate: () => { priced++; }, showPayslip: () => show(undefined, { again: true }), repaintSheets: () => {},
        forgetCheck: () => { forgot++; } });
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
    const gone = () => { box('rdwH').value = ''; box('rdwM').value = ''; for (const cat of ['rdw', 'sat']) giveRow(cat, null); };   // as paycalc-roster-hint.js → refreshFromCalendarInBackground leaves it
    gone();
    type({ pensionAmt: '170' });
    const tick = /** @type {HTMLInputElement} */ (doc.getElementById('noSpecialCheck'));
    assert.deepEqual([Number(kept(OCT, 'rdwH')), Number(kept(OCT, 'rdwM')), kept(OCT, 'satH'), tick.checked], [0, 0, '3', false]);
    assert.match(status(), /^✓ Entries saved for this payslip/);
    type({ satH: '' }); type({ rdwH: '8', satH: '' }); gone(); giveRow('sat', 'member');
    type({ pensionAmt: '171' });
    assert.deepEqual([Number(kept(OCT, 'rdwH')), kept(OCT, 'noSpecialHours')], [0, 'true'], 'all noughts and no tick is “Not entered yet”: its whole pay leaves the year so far');
    for (const zero of [{ otH: '0' }, { satM: '00' }]) {   // a nought left in a box is no hours, and hid the tick
        tick.checked = false; type({ rdwH: '8' }); gone();
        type(/** @type {Record<string, string>} */ (zero));
        assert.equal(kept(OCT, 'noSpecialHours'), 'true', JSON.stringify(zero));
        type({ otH: '', satM: '' });
    }
    tick.checked = false; type({ rdwH: '8' }); giveRow('rdw', 'member'); box('rdwH').value = ''; type({ pensionAmt: '172' });
    assert.equal(tick.checked, false, 'emptied by hand, the tick is theirs to give');
});

test('a 0 typed is there when the payslip is opened again, nobody’s but the member’s, and it is the payslip’s entry', () => {
    type({ sunH: '8' }); type({ sunH: '0' });
    show(NOV);
    assert.equal(box('sunH').value, '', 'November says nothing of its own');
    show(OCT);
    assert.deepEqual([box('sunH').value, isCalendars('sun')], ['0', false]);
    assert.match(status(), /^✓ Entries saved for this payslip/);
    type({ sunH: '' });
    show(OCT);
    assert.equal(box('sunH').value, '', 'emptied, it says nothing again');
});

test('a payslip opened again knows which of its saved figures are the calendar’s, and a figure put back to what is saved is no unsaved work', () => {
    giveRow('sat', 'calendar'); type({ satH: '7', rdwH: '8' });
    show(NOV); show(OCT);
    assert.deepEqual([isCalendars('sat'), isCalendars('rdw')], [true, false]);
    refuse.write.add(periodKey(OCT));
    type({ rdwH: '9' }); type({ rdwH: '8' });
    assert.equal(form.busy(), true, 'premise: the line still says not saved');
    show(NOV);
    assert.equal(form.busy(), false, 'nothing of theirs is waiting, and an update would be held off for good');
});

// 2 Jan 2027: a tax code changed in another window put the calendar's 8h back in gold over a row just emptied, and the next save paid it.
test('a row emptied stays so when another window’s setting has the same payslip read again', () => {
    type({ rdwH: '8' });
    box('rdwH').value = ''; giveRow('rdw', 'member'); form.autosave();
    _ls.set(SK.code, '1000L');
    win.dispatchEvent(Object.assign(new NodeEvent('storage'), { key: SK.code }));
    assert.deepEqual([box('rdwH').value, isTouched('rdw')], ['', true]);
    show(NOV);
    assert.equal(isTouched('rdw'), false, 'November’s own row is nobody’s');
});

test('a 0 typed in another window is a 0 here, over a figure this one is only showing', () => {
    type({ satH: '7' });
    box('sunH').value = '6'; giveRow('sun', 'calendar');   // the calendar's, shown and not saved
    _ls.set(periodKey(OCT), JSON.stringify({ ...JSON.parse(_ls.get(periodKey(OCT)) ?? '{}'), sunNone: true }));
    win.dispatchEvent(Object.assign(new NodeEvent('storage'), { key: periodKey(OCT) }));
    assert.deepEqual([box('sunH').value, isCalendars('sun')], ['0', false]);
    type({ pensionAmt: '170' });
    assert.deepEqual([kept(OCT, 'sunH'), kept(OCT, 'sunNone'), kept(OCT, 'satH')], ['0', 'true', '7']);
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
    giveRow('rdw', 'member'); type({ rdwH: '' });
    show(NOV);
    refuse.write.clear();
    show(OCT);
    assert.deepEqual([Number(kept(OCT, 'rdwH')), kept(OCT, 'noSpecialHours')], [0, 'false']);
});

// A row the CALENDAR emptied is not one they emptied: held and brought back, the payslip lost its last hours with no tick, and left the year so far (1 Jan 2027).
test('a row the calendar emptied, held while the device refused it, is not taken for one they emptied', () => {
    type({ rdwH: '8' });
    refuse.write.add(periodKey(OCT));
    type({ rdwH: '' });
    show(NOV);
    refuse.write.clear();
    show(OCT);
    assert.equal(isTouched('rdw'), false, 'the calendar’s emptying was put down to them');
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

    // 2 Jan 2027: their 3h was held as the calendar's, which this window had only been showing there, and the next calendar answer replaced it.
    test('…with each row it took from storage whose the note says it is, never whose this screen showed', async () => {
        box('sunH').value = '8'; giveRow('sun', 'calendar');
        elsewhere({ satH: 5, sunH: 3, rdwH: 6 }); _ls.set(snapKey(OCT), JSON.stringify({ rdwH: 6, rdwM: 0 })); answer = true;
        giveRow('sat', 'member'); type({ satH: '9' });
        setUnread('ytd');
        await settle();
        show(OCT);
        assert.deepEqual([kept(OCT, 'satH'), kept(OCT, 'sunH'), kept(OCT, 'rdwH')], ['9', '3', '6']);
        assert.deepEqual([isCalendars('sun'), isCalendars('rdw'), isTouched('sat')], [false, true, true]);
        assert.deepEqual(JSON.parse(_ls.get(snapKey(OCT)) ?? ''), { rdwH: 6, rdwM: 0 });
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

test('Clear, confirmed, deletes the entries, empties the form and makes its rows the member’s', (t) => {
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
    assert.ok(isTouched('sat'), 'a late calendar answer would refill the row');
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
    box('sunH').value = '6'; giveRow('sun', 'calendar');
    box('slSkipCheck').checked = true;
    form.persistSetting(['slSkip'])();
    assert.equal(kept(OCT, 'slSkip'), 'true');
    assert.notEqual(kept(OCT, 'sunH'), '6');
});

// WHOSE A FIGURE IS, where two records of it disagreed (1 Jan 2027, each seen on the page; paycalc-hours-rows.js).
test('minutes typed over the calendar’s hours stay the member’s, whatever else is saved after', () => {
    _ls.set(periodKey(OCT), JSON.stringify({ rdwH: 8, rdwM: 30, satH: 9 }));
    _ls.set(snapKey(OCT), JSON.stringify({ rdwH: 8, rdwM: 0, satH: 8, satM: 0 }));   // a payslip filled, then corrected, before v25.68
    show(OCT);
    assert.deepEqual([isCalendars('rdw'), isCalendars('sat')], [false, false], 'one box of the two matches the note');
    type({ pensionAmt: '170' });
    assert.equal(_ls.get(snapKey(OCT)), '{}', 'noted as the calendar’s, the next visit puts the calendar’s own 8h back');
});

test('the calendar’s figure another window saved is still the calendar’s here, and the figure it typed is not', () => {
    const hear = (/** @type {string} */ key) => win.dispatchEvent(Object.assign(new NodeEvent('storage'), { key }));
    for (const cat of ['rdw', 'sun']) giveRow(cat, 'calendar');
    type({ rdwH: '8', sunH: '6' });
    const was = JSON.parse(_ls.get(periodKey(OCT)) ?? '{}');
    _ls.set(periodKey(OCT), JSON.stringify({ ...was, rdwH: 9, rdwM: 30 }));
    hear(periodKey(OCT));
    assert.equal(box('rdwH').value, '9');
    _ls.set(snapKey(OCT), JSON.stringify({ rdwH: 9, rdwM: 30 }));   // it typed the same 6h of Sunday, so that is its own now
    hear(snapKey(OCT));
    assert.deepEqual([isCalendars('rdw'), isCalendars('sun')], [true, false]);
    type({ pensionAmt: '170' });
    assert.equal(_ls.get(snapKey(OCT)), '{"rdwH":9,"rdwM":30}');
});

test('a row typed here, and one the calendar suggests and nobody has saved, are not the other window’s to say', () => {
    type({ satH: '7' }); giveRow('sat', 'member');
    box('sunH').value = '6'; giveRow('sun', 'calendar');
    _ls.set(snapKey(OCT), JSON.stringify({ satH: 7, satM: 0 }));
    win.dispatchEvent(Object.assign(new NodeEvent('storage'), { key: snapKey(OCT) }));
    assert.deepEqual([isTouched('sat'), isCalendars('sun')], [true, true]);
});

// @guards pay-row-owner-other-window
test('a figure typed over the calendar’s in a window this one never heard from is taken as typed', () => {
    giveRow('rdw', 'calendar');
    type({ rdwH: '8' });
    _ls.set(periodKey(OCT), JSON.stringify({ ...JSON.parse(_ls.get(periodKey(OCT)) ?? '{}'), rdwH: 3 }));
    _ls.set(snapKey(OCT), '{}');
    type({ pensionAmt: '170' });
    assert.deepEqual([box('rdwH').value, isCalendars('rdw'), _ls.get(snapKey(OCT))], ['3', false, '{}'], 'kept as the calendar’s, the next visit replaces it');
});

test('a clear in another window, not taken up here, does not make the calendar’s figures the member’s', () => {
    giveRow('sun', 'calendar');
    type({ sunH: '6', satH: '7' });
    box('satH').value = '8';   // typed, and not saved: so the clear is asked about, not followed
    _ls.delete(periodKey(OCT)); _ls.delete(snapKey(OCT));
    for (const key of [periodKey(OCT), snapKey(OCT)]) win.dispatchEvent(Object.assign(new NodeEvent('storage'), { key }));
    assert.deepEqual([box('satH').value, isCalendars('sun')], ['8', true]);
});

test('figures the device refused come back whose they were: the calendar’s, and a row emptied by hand', () => {
    refuse.write.add(periodKey(OCT));
    giveRow('sun', 'calendar'); giveRow('rdw', 'member');
    type({ sunH: '6', satH: '8' });
    show(NOV);
    assert.deepEqual([isCalendars('sun'), isTouched('rdw')], [false, false], 'another payslip’s are its own');
    refuse.write.clear();
    show(OCT);
    assert.deepEqual([box('sunH').value, isCalendars('sun'), isTouched('rdw')], ['6', true, true]);
    assert.equal(_ls.get(snapKey(OCT)), '{"sunH":6,"sunM":0}');
});

// The next five were found by a fresh review of the one record, before it was released: each needs a second window, or a device that refuses.
const hearNote = () => win.dispatchEvent(Object.assign(new NodeEvent('storage'), { key: snapKey(OCT) }));

test('a whole-hours calendar figure, "8" and "00" in its boxes, is still the calendar’s when another window saves', () => {
    for (const cat of ['sat', 'sun', 'bh']) giveRow(cat, 'calendar');
    type({ satH: '8', satM: '00', sunH: '0', sunM: '30', bhH: '8', bhM: '05' });
    const note = JSON.parse(_ls.get(snapKey(OCT)) ?? '{}');
    _ls.set(snapKey(OCT), JSON.stringify({ ...note, otH: 1, otM: 0 }));
    hearNote();
    assert.deepEqual(['sat', 'sun', 'bh'].map(isCalendars), [true, true, true]);
});

/** The payslip check's Undo of a calendar row: its hours typed back, then the row handed back (paycalc-check-card.js → hoursBack). */
const undoTo8 = () => { giveRow('rdw', 'member'); type({ rdwH: '8' }); form.handBack('rdw'); };

test('a row an Undo puts back is the calendar’s once it is saved, and noted so', () => {
    giveRow('rdw', 'member'); type({ rdwH: '6' });
    undoTo8();
    assert.deepEqual([isCalendars('rdw'), _ls.get(snapKey(OCT))], [true, '{"rdwH":8,"rdwM":0}']);
});

test('an Undo the device refused is held as work, and is there on the way back', () => {
    giveRow('rdw', 'member'); type({ rdwH: '6' });
    refuse.write.add(periodKey(OCT));
    undoTo8();
    assert.equal(_ls.get(snapKey(OCT)), '{}', 'the 6h still stored was the member’s, and is not noted as the calendar’s');
    show(NOV);
    assert.equal(form.busy(), true, 'an update would reload over it');
    refuse.write.clear();
    show(OCT);
    assert.deepEqual([box('rdwH').value, kept(OCT, 'rdwH')], ['8', '8']);
});

test('an Undo another window’s figure is asked about keeps this screen’s, when that is the answer', async () => {
    giveRow('rdw', 'member'); type({ rdwH: '6' });
    _ls.set(periodKey(OCT), JSON.stringify({ ...JSON.parse(_ls.get(periodKey(OCT)) ?? '{}'), rdwH: 7 }));
    answer = true;
    undoTo8();
    await settle();
    assert.deepEqual([asked.length, box('rdwH').value, kept(OCT, 'rdwH')], [1, '8', '8']);
});

test('a payslip opened writes all seven rows, a blank one too: hours left behind in a hidden bank holiday row would be saved into it', () => {
    _ls.set(periodKey(NOV), JSON.stringify({ satH: 7, satM: 5 }));
    for (const { hId, mId } of HM_PAIRS) { box(hId).value = '9'; box(mId).value = '45'; }
    show(NOV);
    assert.deepEqual(HM_PAIRS.map(({ hId, mId }) => `${box(hId).value}:${box(mId).value}`), ['7:05', ...Array(HM_PAIRS.length - 1).fill(':')]);
});

test('a row made blank on this visit stays blank through another window’s save, and a clear the device refused', () => {
    giveRow('rdw', 'member'); giveRow('ot', 'member');
    type({ rdwH: '8', satH: '7' });
    _ls.set(periodKey(OCT), JSON.stringify({ ...JSON.parse(_ls.get(periodKey(OCT)) ?? '{}'), rdwH: 0 }));
    win.dispatchEvent(Object.assign(new NodeEvent('storage'), { key: periodKey(OCT) }));
    assert.deepEqual([box('rdwH').value, isTouched('rdw')], ['', true], 'a late calendar answer would fill it again');
    form.load(OCT);
    assert.deepEqual([isTouched('rdw'), isTouched('ot')], [true, true], 'the same visit, read again');
    show(OCT);
    assert.deepEqual([isTouched('rdw'), isTouched('ot')], [false, false], 'opened again, the calendar may suggest it');
});

test('a Fill the device refused is held as work too: the calendar’s figures, and nothing typed', () => {
    type({ satH: '3' });
    refuse.write.add(periodKey(OCT));
    giveRow('sat', 'calendar'); type({ satH: '8' });
    show(NOV);
    refuse.write.clear();
    show(OCT);
    assert.deepEqual([box('satH').value, kept(OCT, 'satH'), isCalendars('sat')], ['8', '8', true], 'the old 3h came back under “Entries saved”');
});

// SAVE SETTINGS HAD A WRITER OF ITS OWN FOR THE PAYSLIP'S PENSION, past the merge, and every edit wrote every setting from the screen (2 Jan 2027).
describe('Save settings, beside another tab', () => {
    const save = () => confirmSettings(() => {}, { unread: unreadNow(), settle: form.settle, readAgain: form.readAgain });
    /** Another tab's save of this payslip, whose news this one missed. @param {Record<string, any>} change */
    const other = (change) => _ls.set(periodKey(OCT), JSON.stringify({ ...JSON.parse(_ls.get(periodKey(OCT)) ?? '{}'), ...change }));

    test('a pension saved there stands: nothing was waiting here, so nothing is written', () => {
        type({ satH: '8' });
        other({ pension: 120 });
        const raw = _ls.get(periodKey(OCT));
        assert.equal(save().outcome, 'saved');
        assert.equal(_ls.get(periodKey(OCT)), raw);
    });

    test('a pension the device refused is tried again by Save, and correcting it after asks nothing', async () => {
        type({ satH: '8' });
        refuse.write.add(periodKey(OCT));
        type({ pensionAmt: '120' });
        assert.deepEqual([save().outcome, kept(OCT, 'pension')], ['partial', '']);
        assert.match(save().line, /^⚠ Settings saved, but this payslip’s figures couldn’t be saved on this device/);
        refuse.write.clear();
        assert.deepEqual([save().line, kept(OCT, 'pension')], ['✓ Settings saved', '120']);
        assert.match(status(), /^✓ Entries saved/);
        type({ pensionAmt: '130' }); await settle();
        assert.deepEqual([asked.length, kept(OCT, 'pension')], [0, '130'], 'it asked about “£120.00 in the other tab”, and there was no other tab');
    });

    test('a clash put off is asked about again, and theirs is never written over meanwhile', async () => {
        type({ satH: '8' });
        other({ pension: 120 });
        type({ pensionAmt: '130' }); await settle();
        assert.deepEqual([asked.length, kept(OCT, 'pension')], [1, '120'], 'premise: asked, and dismissed');
        answer = true;
        assert.equal(save().outcome, 'saved', 'the settings are; the payslip has its own question up');
        assert.equal(kept(OCT, 'pension'), '120', 'under a line still saying “Not saved”, it was written over');
        await settle();
        assert.deepEqual([asked.length, kept(OCT, 'pension')], [2, '130'], 'theirs to answer');
    });

    test('a damaged payslip is said, and left exactly as it is', () => {
        for (const raw of ['[1,2]', '"text"', '7', 'null', '{']) {
            _ls.set(periodKey(OCT), raw); show(OCT);
            assert.deepEqual([save().outcome, _ls.get(periodKey(OCT))], ['partial', raw]);
            assert.match(save().line, /saved data is damaged and kept its old pension figure/);
        }
    });

    test('a setting saved there stands when another is changed here; Save reads it onto the card first, to be checked', () => {
        _ls.set(SK.code, '1190L');
        _ls.set(SK.pensionTimeline, JSON.stringify([{ from: OCT - 3, out: true }]));
        box('pgLoanCheck').checked = true;
        assert.equal(saveSettings(), true);
        assert.deepEqual([_ls.get(SK.code), _ls.get(SK.pgLoan), JSON.parse(_ls.get(SK.pensionTimeline) ?? '')], ['1190L', '1', [{ from: OCT - 3, out: true }]]);
        assert.equal(box('taxCode').value, '1257L', 'premise: this tab has not heard');
        const first = save();
        assert.equal(first.outcome, 'refused');
        assert.match(first.line, /^⚠ Not saved — your settings were changed in another tab, and are shown here now\. Check them, then save\.$/);
        assert.deepEqual([box('taxCode').value, box('pgLoanCheck').checked, box('pensionOptOutCheck').checked], ['1190L', true, true]);
        assert.deepEqual([save().outcome, _ls.get(SK.code)], ['saved', '1190L']);
    });

    test('a grade saved there stands too, or every payslip since would be re-priced; Save shows it first', () => {
        for (const [mine, theirs] of [[['roster', null], ['ces', String(OCT - 2)]], [['cea', '49'], ['ces', String(OCT - 2)]], [['cea', '49'], ['cea', '52']]]) {
            const put = (/** @type {(string|null)[]} */ [g, from]) => { _ls.set(SK.grade, String(g)); if (from) _ls.set(SK.gradeFrom, from); else _ls.delete(SK.gradeFrom); };
            put(mine); loadSettings(); show(OCT);
            put(theirs);
            box('pgLoanCheck').checked = !box('pgLoanCheck').checked;
            assert.equal(saveSettings(), true);
            assert.deepEqual([_ls.get(SK.grade), _ls.get(SK.gradeFrom)], theirs);
            assert.deepEqual([save().outcome, box('gradeSelect').value, save().outcome, _ls.get(SK.gradeFrom)], ['refused', theirs[0], 'saved', theirs[1]]);
            put(mine); box('gradeSelect').value = 'cea' === theirs[0] ? 'ces' : 'cea';
            assert.equal(saveSettings(), true);
            assert.equal(_ls.get(SK.grade), box('gradeSelect').value, 'one picked here is this tab’s to save');
        }
    });

    test('a Clear the device refused is never finished by Save settings, and the payslip is whole', (t) => {
        type({ satH: '7' });
        refuse.remove.add(periodKey(OCT));
        box('clearBtn').click();
        const later = performance.now() + TWO_TAP_MIN_MS + 1; t.mock.method(performance, 'now', () => later);
        box('clearBtn').click();
        assert.match(status(), /^⚠ Couldn’t clear this payslip/, 'premise');
        refuse.remove.clear();
        assert.deepEqual([save().line, kept(OCT, 'satH'), box('satH').value], ['✓ Settings saved', '7', '7']);
    });

    test('ticked again and then dated to another payslip, the start moves, whatever the other tab has saved meanwhile', () => {
        _ls.set(SK.pensionTimeline, JSON.stringify([{ from: OCT - 2, out: true }]));
        loadSettings(); show(OCT);
        wireSettingsInputs({ calculate: () => {}, autosave: form.autosave, persistSetting: form.persistSetting, becomeUnread: form.becomeUnread });
        const change = (/** @type {string} */ id) => box(id).dispatchEvent(new Event('change', { bubbles: true }));
        for (const on of [false, true]) { box('pensionOptOutCheck').checked = on; change('pensionOptOutCheck'); }
        assert.equal(box('pensionOptOutFrom').value, String(OCT - 2), 'premise: ticked again, the list goes back to where it began');
        _ls.set(SK.pensionTimeline, JSON.stringify([{ from: OCT - 1, out: true }]));
        box('pensionOptOutFrom').value = String(OCT); change('pensionOptOutFrom');
        assert.deepEqual([_ls.get(SK.pensionTimeline), box('pensionOptOutFrom').value], [JSON.stringify([{ from: OCT, out: true }]), String(OCT)]);
    });

    test('“changed in another tab” goes once a setting is kept here, or another payslip is opened', () => {
        for (const next of [() => { box('taxCode').value = '1190L'; saveSettings(); }, () => paintSettingsForYear(TY26, periodByNum(NOV))]) {
            _ls.set(SK.sl, _ls.get(SK.sl) === 'plan2' ? 'plan1' : 'plan2');
            assert.equal(save().outcome, 'refused', 'premise');
            next();
            assert.equal(box('settingsSaveFeedback').textContent, '');
        }
    });

    test('Year to Date is saved as the pair one payslip prints, never one tab’s tax beside another’s pay', () => {
        const pair = () => [_ls.get(ytdPayKey(TY26)), _ls.get(ytdTaxKey(TY26))];
        _ls.set(ytdPayKey(TY26), '5000'); _ls.set(ytdTaxKey(TY26), '500'); loadSettings(); show(OCT);
        _ls.set(ytdPayKey(TY26), '9000'); _ls.set(ytdTaxKey(TY26), '900');
        box('pgLoanCheck').checked = true; saveSettings();
        assert.deepEqual(pair(), ['9000', '900'], 'nobody touched them here');
        box('ytdTax').value = '510'; saveSettings();
        assert.deepEqual(pair(), ['5000', '510']);
    });

    test('a setting the device kept but would not read back, then put back by hand, is not taken for another tab’s', () => {
        refuse.read.add(SK.code); box('taxCode').value = '1190L';
        assert.equal(saveSettings(), false, 'premise'); refuse.read.clear();
        box('taxCode').value = '1257L';
        assert.deepEqual([saveSettings(), _ls.get(SK.code)], [true, '1257L']);
    });

    test('a write refused for a setting nobody touched does not make the other tab’s next save this tab’s to write over', () => {
        refuse.write.add(SK.code); refuse.write.add(SK.grade); box('pgLoanCheck').checked = true;
        assert.equal(saveSettings(), false, 'premise'); refuse.write.clear();
        _ls.set(SK.code, '1190L'); _ls.set(SK.grade, 'ces'); _ls.set(SK.gradeFrom, String(OCT - 2));
        box('pgLoanCheck').checked = false; saveSettings();
        assert.deepEqual([_ls.get(SK.code), _ls.get(SK.grade), _ls.get(SK.pgLoan)], ['1190L', 'ces', '']);
    });

    test('one removed there, as a backup restored without it does, is not put back', () => {
        _ls.set(SK.slPaidOff, String(OCT)); loadSettings(); show(OCT);
        _ls.delete(SK.slPaidOff);
        box('pgLoanCheck').checked = true; saveSettings();
        assert.equal(_ls.has(SK.slPaidOff), false);
        assert.deepEqual([save().outcome, box('slPaidOffFrom').value], ['refused', '']);
    });

    test('one read refused as the settings are noted is not “changed in another tab” at the next Save', () => {
        const real = globalThis.localStorage.getItem;
        let loaded = 0;
        for (const key of [SK.code, SK.pensionTimeline, SK.grade, SK.gradeFrom]) for (let nth = 1; nth <= 8; nth++) {
            let n = 0;
            globalThis.localStorage.getItem = (/** @type {string} */ k) => { if (k === key && ++n === nth) throw new Error('busy'); return real.call(globalThis.localStorage, k); };
            let read; try { read = loadSettings({ again: true }); } finally { globalThis.localStorage.getItem = real; }
            if (read && n >= nth) { loaded++; assert.equal(save().outcome, 'saved', `${key}, read ${nth}`); }
            loadSettings({ again: true });
        }
        assert.ok(loaded >= 4, `premise: ${loaded} loads went on past a refused read`);
    });

    test('an old loan plan whose conversion was not kept goes when its tick is taken off', () => {
        refuse.write.add(SK.sl); _ls.set(SK.sl, 'postgrad'); loadSettings(); refuse.write.clear();
        box('pgLoanCheck').checked = false; saveSettings();
        assert.deepEqual([_ls.get(SK.sl), _ls.get(SK.pgLoan)], ['none', ''], 'the loan would be back at the next visit');
    });

    test('CONTROL: a setting changed here is this tab’s to save, and one put back to what it was is saved too', () => {
        for (const code of ['1190L', '1257L', 'BR', '1257L']) { box('taxCode').value = code; assert.equal(saveSettings(), true); assert.equal(_ls.get(SK.code), code); }
        assert.equal(save().outcome, 'saved');
    });
});
