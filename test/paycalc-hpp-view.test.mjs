// @lane unit
/**
 * paycalc-hpp-view.test.mjs — every situation the Holiday Pay Premium card can be in (test-fixtures/premium-situations.mjs),
 * through the real estimate (paycalc-hpp.js → hppFigureFor, with the real settings, periods and storage readers) and the
 * module that decides the card (paycalc-hpp-view.js). Only Firebase and the session are stood in for. The same list runs
 * against the real page in e2e/paycalc-premium.spec.js. The rules behind one figure: paycalc-hpp.test.mjs.
 * Run: node --experimental-test-module-mocks scripts/run-tests.mjs test/paycalc-hpp-view.test.mjs
 */
import { test, describe, mock } from 'node:test';
import assert from 'node:assert/strict';
import { installMemoryStorage } from '../test-fixtures/memory-storage.mjs';
import { inventedRow, serveInventedRows } from '../test-fixtures/invented-members.mjs';
import { SITUATIONS } from '../test-fixtures/premium-situations.mjs';

const { store } = installMemoryStorage();
/** @type {{ name: string }|null} */
let _session = null;
mock.module('../firebase-client.js', {
    namedExports: { auth: {}, authReady: Promise.resolve(), db: null, onAuthStateChanged: () => () => {}, signOut: async () => {},
        collection: () => {}, query: () => {}, where: () => {}, getDocs: async () => ({ forEach: () => {}, docs: [] }),
        COLLECTIONS: { overrides: 'overrides', clientErrors: 'clientErrors' } },
});
mock.module('../session.js', { namedExports: { getSession: () => _session, saveSession: () => {}, sessionReady: Promise.resolve() } });
mock.module('../paycalc-roster-suggestions.js', { namedExports: { getRosterSuggestion: async () => ({}), fetchOverridesForPeriod: async () => {} } });
const _select = { value: '' };
/** @type {any} */ (globalThis).document ??= { activeElement: null, getElementById: (/** @type {string} */ id) => (id === 'periodSelect' ? _select : null), querySelector: () => null };

const { teamMembers } = await import('../roster-data.js');
const { setPaycalcNamespace, pcPrefix } = await import('../paycalc-migrations.js');
const { getPeriods } = await import('../paycalc-periods.js');
const { taxYearForPeriod } = await import('../paycalc-calc.js');
const { hppFigureFor, hppLeadYear } = await import('../paycalc-hpp.js');
const { premiumView, confirmView } = await import('../paycalc-hpp-view.js');
const { formatISO } = await import('../date-format.js');

const text = (/** @type {string} */ html) => html.replace(/<[^>]+>/g, '');

describe('every situation the premium card can be in: what it says, and the one thing it asks', () => {
    for (const s of SITUATIONS) {
        test(s.name, (t) => {
            const now = new Date(s.clock);
            t.mock.timers.enable({ apis: ['Date'], now });
            const row = inventedRow({ name: 'P. Premiumexample', ...s.fields });
            const undo = serveInventedRows(teamMembers, [row]);
            t.after(undo);
            _session = { name: row.name };
            store.clear();
            setPaycalcNamespace(row.name);
            for (const [k, v] of Object.entries({ setup: '1', code: '1257L', ...s.seed })) store.set(pcPrefix() + k, v);
            const p = getPeriods().find((/** @type {any} */ x) => formatISO(x.payday) === s.payday);
            assert.ok(p, `a payslip is paid on ${s.payday}`);
            _select.value = String(p.num);

            const ty = hppLeadYear(p);
            assert.equal(ty?.label, s.year ?? '2025/26', 'the year the card leads with');
            const r = hppFigureFor(/** @type {any} */ (ty));
            const v = premiumView(r, { isLead: true, viewedTy: taxYearForPeriod(p), viewedP: p, now });
            assert.equal(v.tile.figure, s.figure);
            if (!r.hasActual) assert.equal(v.amounts[r.choice], !/£/.test(s.figure) ? '' : r.choice === 'exact' ? s.figure : `≈ ${s.figure}`, 'the £ beside the source in use');
            assert.equal(v.tile.green, s.green, 'green is a figure the member can rely on');
            assert.equal(v.tile.title, s.title ?? `${ty?.label} premium`);
            assert.match(text(v.tile.basis), s.says);
            if (s.notSays) assert.doesNotMatch(text(v.tile.basis), s.notSays);
            assert.equal(v.ask.kind, s.ask, 'the one thing it asks for');
            if (s.askSays) assert.match(`${v.ask.label} ${text(v.ask.html)}`.trim(), s.askSays);
            assert.equal(v.before ? (v.before.raw ? 'held' : 'asked') : undefined, s.before, 'the premium already inside the year’s pay');
            const c = confirmView(r, now), want = s.confirm ?? 'shut';
            assert.equal(c.open, want !== 'shut', 'the box for the payslip’s own figure');
            const rows = c.rows && { estimate: c.rows.estimate, payslip: c.rows.payslip, diff: c.rows.diff };
            assert.deepEqual(rows, typeof want === 'object' ? want : null);
        });
    }

    test('the list holds every kind of ask, so a new one cannot arrive without its situation', async () => {
        const src = (await import('node:fs')).readFileSync(new URL('../paycalc-hpp-view.js', import.meta.url), 'utf8');
        const kinds = [...new Set([...src.matchAll(/\bkind:\s*['"]([a-z-]+)['"][,\s]/g)].map(m => m[1]))].sort();
        assert.ok(kinds.length >= 7, 'the reader found the kinds');
        assert.deepEqual(kinds, [...new Set(SITUATIONS.map(s => s.ask))].sort());
    });
});
