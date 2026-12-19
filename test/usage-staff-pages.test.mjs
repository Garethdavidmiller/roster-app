// @lane unit
/**
 * usage-staff-pages.test.mjs — the Usage card lists every page open to staff, at 0 where nobody has opened it yet.
 * Run with: node scripts/run-tests.mjs test/usage-staff-pages.test.mjs
 *
 * Owner, 28 Nov 2026: "Links Selector should appear on the usage page on operations please." The card listed only a page
 * somebody had opened, and the admin's own opens are never counted, so a page that had just opened was absent — read as
 * "not counted" rather than "nobody yet". What a wrong answer costs: a page left off hides that it has had no visits; a
 * paused page or Operations listed would be a 0 that means nothing.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';

const { staffPageIds, popularityRows } = await import('../operations-reports.js');
const { NAV_PAGES } = await import('../nav-destinations.js');

test('the Links Selector is listed while it is open to staff — and every other open page with it', () => {
    const ids = staffPageIds({ selector: true });
    assert.ok(ids.includes('selector'));
    for (const id of ['calendar', 'admin', 'paycalc', 'trains', 'newlink', 'settings']) assert.ok(ids.includes(id), `${id} is open to staff`);
});

test('never the admin\'s own page, nor a paused one, nor a beta that is still the admin\'s — each read from its switch', () => {
    const ids = staffPageIds();
    assert.ok(!ids.includes('operations'), 'Operations: every open is an admin\'s, never counted');
    const p = staffPageIds({ linkDesigner: false, selector: false });
    for (const id of ['links', 'selector']) assert.ok(!p.includes(id), `${id} is listed while it is switched off`);
    const open = staffPageIds({ linkDesigner: true, selector: true });
    for (const id of ['links', 'selector']) assert.ok(open.includes(id), `${id} is left off when it is switched on`);
    // Every id is a real drawer page, so every row has its name and emoji (PAGE_META is read from NAV_PAGES).
    for (const id of open) assert.ok(NAV_PAGES.some(n => n.id === id));
});

test('a pause is read through auth-policy.js, the ONE client reading — so its e2e seam reaches this list too', () => {
    const was = globalThis.__E2E;
    try {
        globalThis.__E2E = { linkDesignerEnabled: true };
        assert.ok(staffPageIds().includes('links'), 'links: the seam switched it on');
        globalThis.__E2E = { linkDesignerEnabled: false };
        assert.ok(!staffPageIds().includes('links'), 'links: the seam switched it off');
    } finally { globalThis.__E2E = was; }
});

test('counted pages keep their order; the rest follow at 0, in the drawer\'s order; nothing is listed twice', () => {
    const ids = ['calendar', 'admin', 'paycalc', 'trains', 'selector', 'settings'];
    const counted = [{ page: 'calendar', count: 40 }, { page: 'trains', count: 7 }, { page: 'huddle-unknown', count: 2 }];
    const month = (/** @type {any[]} */ pageCounts) => popularityRows({ month: 'm', prevMonth: 'p', pageCounts, prevPageCounts: [] }, 'this', ids).counts;
    assert.deepEqual(month(counted), [
        { page: 'calendar', count: 40 }, { page: 'trains', count: 7 }, { page: 'huddle-unknown', count: 2 },
        { page: 'admin', count: 0 }, { page: 'paycalc', count: 0 }, { page: 'selector', count: 0 }, { page: 'settings', count: 0 },
    ]);
    assert.deepEqual(popularityRows({ month: 'm', prevMonth: 'p', pageCounts: [], prevPageCounts: [] }, 'this', []).counts, []);
});

// What the card draws for each month (operations-usage.js → `renderPop` draws exactly these rows).
test('THIS month lists every staff page, at 0 where unopened; LAST month as it was counted; opens apart', () => {
    const stats = {
        month: '2026-12', prevMonth: '2026-11',
        pageCounts: [{ page: 'calendar', count: 40 }, { page: 'huddle', count: 9 }],
        prevPageCounts: [{ page: 'calendar', count: 30 }, { page: 'guide-fip', count: 2 }],
    };
    const ids = ['calendar', 'admin', 'selector'];
    assert.deepEqual(popularityRows(stats, 'this', ids), {
        month: '2026-12',
        counts: [{ page: 'calendar', count: 40 }, { page: 'admin', count: 0 }, { page: 'selector', count: 0 }],
        opens: [{ page: 'huddle', count: 9 }],
    });
    assert.deepEqual(popularityRows(stats, 'last', ids), {
        month: '2026-11', counts: [{ page: 'calendar', count: 30 }], opens: [{ page: 'guide-fip', count: 2 }],
    }, 'a page that opened since had no month to be quiet in');
});

test('a page taken out of the drawer keeps its name on the reports while its counts last, and is never listed at 0', async () => {
    const { PAGE_META } = await import('../operations-reports.js');
    assert.deepEqual(PAGE_META.overtime, { emoji: '⏱️', label: 'Overtime (archived)' }, 'its old counts read as a named page, not a raw id');
    assert.ok(!staffPageIds().includes('overtime'), 'and it is not one of the pages a quiet month lists at 0');
});
