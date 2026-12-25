// @ts-check
// @lane unit
/**
 * paycalc-card-inputs.test.mjs — the premium card's Taxable Pay box, through its REAL listeners (paycalc-card-inputs.js
 * → wireHppInputs) on the page's own markup. Run: node --experimental-test-module-mocks scripts/run-tests.mjs test/paycalc-card-inputs.test.mjs
 *
 * What the box WRITES is paycalc-ytd-in-place.test.mjs's, and the journey is e2e/paycalc-ytd-in-place.spec.js's. This
 * holds what only the wiring can lose: the Year to Date card's own boxes are brought up to the pair AT THE WRITE,
 * not in the repaint that waits for the tap to land — because every Settings save writes those two boxes, and
 * a blank one written in between wiped the figure (review, 22 Dec 2026). The REAL ls.js, write gate and settings
 * save, over memory storage; only the Firebase leaves are stubbed. Figures invented.
 */
import { test, describe, beforeEach, afterEach, mock } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { installMemoryStorage } from '../test-fixtures/memory-storage.mjs';
import { domFrom, installDom } from './fake-dom.mjs';

const { store: _ls } = installMemoryStorage();
// session.js and paycalc-roster-suggestions.js reach firebase-client.js, which Node cannot load (paycalc-year-card.test.mjs).
mock.module('../session.js', { namedExports: { getSession: () => null } });
mock.module('../paycalc-roster-suggestions.js', {
    namedExports: { getOverridesFetchState: () => 'loaded', resetOverrides: () => {}, getRosterSuggestion: () => null,
        fetchOverridesForPeriod: async () => 'loaded' },
});

const BODY = /<body[^>]*>([\s\S]*)<\/body>/.exec(readFileSync(new URL('../paycalc.html', import.meta.url), 'utf8'))?.[1] ?? '';
const { wireHppInputs } = await import('../paycalc-card-inputs.js');
const { saveSettings } = await import('../paycalc-settings.js');
const { hppBlockYear } = await import('../paycalc-hpp.js');
const { readHppState } = await import('../paycalc-hpp-reads.js');
const { ytdPayKey, ytdTaxKey, ytdSrcKey, hppModeKey } = await import('../paycalc-migrations.js');
const { TAX_YEARS, lastPNumOf } = await import('../paycalc-calc.js');
const { setUnread } = await import('../paycalc-store.js');

const TY25 = /** @type {any} */ (TAX_YEARS.find((/** @type {any} */ t) => t.label === '2025/26'));
/** @type {Document} */ let doc;
/** @type {() => void} */ let restore;
const $ = (/** @type {string} */ id) => /** @type {any} */ (doc.getElementById(id));

beforeEach(() => {
    _ls.clear(); setUnread(null);
    const d = domFrom(BODY); doc = d.document; restore = installDom(d.document, d.window);
    // linkedom has no getElementsByName; a browser's answers the same question as this attribute selector.
    /** @type {any} */ (doc).getElementsByName = (/** @type {string} */ n) => doc.querySelectorAll(`[name="${n}"]`);
    // The payslip on screen: 2025/26's last, whose card leads with 2025/26 — the year whose pair the box writes.
    $('periodSelect').innerHTML = `<option value="${lastPNumOf(TY25)}" selected>x</option>`;
});
afterEach(() => restore());

describe('the rough source\'s Taxable Pay box, for the tax year on screen', () => {
    test('a Settings save between the write and the repaint keeps the figure: the Year to Date card holds it at once', async () => {
        assert.equal(hppBlockYear('lead')?.label, '2025/26', 'premise: the lead block is the year on screen');
        let runs = 0;
        wireHppInputs({ calculate: () => { runs++; } });
        $('hppYtdPayIn').value = '28,512.40';
        $('hppYtdPayIn').dispatchEvent(new Event('change'));
        const stored = () => [_ls.get(ytdPayKey(TY25)), _ls.get(ytdTaxKey(TY25)), _ls.get(ytdSrcKey(TY25))];
        assert.deepEqual(stored(), ['28,512.40', '', String(lastPNumOf(TY25))], 'premise: the pair was written');
        assert.equal(runs, 0, 'premise: the repaint is still waiting — the window a tap\'s own handler runs in');
        // The tap that left the box lands on a Settings control: its handler saves, the two Year to Date boxes included.
        assert.equal(saveSettings(), true);
        assert.deepEqual(stored(), ['28,512.40', '', String(lastPNumOf(TY25))], 'a Settings save wrote the blank box over the figure just typed');
        assert.equal($('ytdPay').value, '28,512.40', 'the Year to Date card shows what the pair holds');
        assert.equal($('ytdSrcSelect').value, String(lastPNumOf(TY25)), 'and its picker names the payslip it was stamped to');
        await new Promise(r => setTimeout(r, 5));
        assert.equal(runs, 1, 'the repaint still follows, once');
    });
});

// ONE YEAR PER BLOCK, THROUGH THE REAL CONTROLS (break-it report, 25 Dec 2026). Every premium test wrote the stored
// choice itself, so nothing typed a figure or pressed an option in the second block: with the typed figure never
// saved, and with the second block writing the FIRST block's year, every one of them passed.
describe('"Enter the figure yourself": the option and the figure are saved for the year of THEIR block', () => {
    const choose = (/** @type {'lead'|'next'} */ block, /** @type {string} */ figure) => {
        const [radio, box] = block === 'lead' ? ['hppModeExact', 'hppExactAmt'] : ['hppNextModeExact', 'hppNextExactAmt'];
        $(radio).checked = true; $(radio).dispatchEvent(new Event('change'));
        $(box).value = figure; $(box).dispatchEvent(new Event('input'));
    };
    test('the lead block: the choice and the typed figure, and the page priced again each time', () => {
        let runs = 0;
        wireHppInputs({ calculate: () => { runs++; } });
        choose('lead', '412.50');
        assert.deepEqual(JSON.parse(_ls.get(hppModeKey(TY25)) ?? 'null'), { mode: 'exact', exact: '412.50' });
        assert.equal(runs, 2, 'once for the option, once for the figure');
    });
    test('the block for the year after writes ITS year, and leaves the lead year\'s choice alone', () => {
        const next = hppBlockYear('next');
        assert.equal(next?.label, '2026/27', 'premise: the second block is the year after the one on screen');
        wireHppInputs({ calculate: () => {} });
        choose('lead', '412.50');
        choose('next', '95');
        assert.deepEqual(JSON.parse(_ls.get(hppModeKey(next)) ?? 'null'), { mode: 'exact', exact: '95' });
        assert.deepEqual(JSON.parse(_ls.get(hppModeKey(TY25)) ?? 'null'), { mode: 'exact', exact: '412.50' }, 'the lead year keeps its own');
    });
});

// "Choose an option below": the option wanted can be the one already ticked as the stand-in, whose press fires no `change`,
// so the card kept asking for a choice the member had just made (review R3-8, 22 Dec 2026).
describe('a saved choice that could not be read', () => {
    const press = (/** @type {string} */ stored) => {
        _ls.set(hppModeKey(TY25), stored);
        let runs = 0;
        wireHppInputs({ calculate: () => { runs++; } });
        assert.ok($('hppModeHours').matches(':checked'), 'premise: the stand-in is ticked as the page opens');
        $('hppModeHours').dispatchEvent(new Event('click'));
        return runs;
    };
    test('pressing the option already ticked is the choice: saved, and priced', () => {
        assert.equal(press('{"mode":"ho'), 1);
        assert.deepEqual([readHppState(TY25).damaged, readHppState(TY25).mode], [false, 'hours']);
    });
    test('with a choice that reads, the same press writes nothing and prices nothing', () => {
        const kept = '{"mode":"ytd","exact":""}';
        assert.equal(press(kept), 0);
        assert.equal(_ls.get(hppModeKey(TY25)), kept);
    });
});
