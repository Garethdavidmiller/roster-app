// @lane unit
/**
 * operations-link-designs.test.mjs — the one copy of what the removed Link Designer page had saved: whole, or not at all, and with no
 * colleague's name in it. Run with: node scripts/run-tests.mjs test/operations-link-designs.test.mjs
 *
 * @removeAfter 2027-03-31 with operations-link-designs.js
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { domFrom } from './fake-dom.mjs';
import { packDesigns, initLinkDesignsCard } from '../operations-link-designs.js';

const at = (/** @type {string} */ iso) => ({ toMillis: () => Date.parse(iso) });
const doc = (/** @type {string} */ id, /** @type {Record<string, any>} */ d) => ({ id, data: () => d });
const LIVE = doc('d1', { name: 'Design A', patterns: { 1: { mon: 'RD' } }, revision: 3, updatedAt: at('2026-11-05T10:00:00Z'), updatedBy: 'Q. Example' });
const BINNED = doc('d2', { name: 'Design B', patterns: {}, deletedAt: at('2026-11-06T10:00:00Z'), deletedBy: 'Q. Example', updatedBy: 'S. Siexample' });
const SETUP = doc('s1', { name: 'Weekday', slots: [1, 2], spareLines: 5, createdBy: 'Q. Example', updatedAt: at('2026-11-01T09:00:00Z') });

test('the file holds every design, the bin and the setups, with times a reader can read and nobody\'s name', () => {
    const f = packDesigns([LIVE, BINNED], [SETUP], new Date(2026, 11, 3));
    assert.equal(f.name, 'link-designs-2026-12-03.json');
    assert.deepEqual(JSON.parse(f.text), { savedOn: '2026-12-03',
        designs: [{ id: 'd1', name: 'Design A', patterns: { 1: { mon: 'RD' } }, revision: 3, updatedAt: '2026-11-05T10:00:00.000Z' },
            { id: 'd2', name: 'Design B', patterns: {}, deletedAt: '2026-11-06T10:00:00.000Z' }],
        staffingSetups: [{ id: 's1', name: 'Weekday', slots: [1, 2], spareLines: 5, updatedAt: '2026-11-01T09:00:00.000Z' }] });
    assert.equal(f.says, 'Downloaded 2 designs (1 from the bin) and 1 staffing setup. Nothing was deleted.');
    assert.equal(packDesigns([], [], new Date(2026, 0, 1)).says, 'Downloaded 0 designs and 0 staffing setups. Nothing was deleted.');
});

/** The card, over Firestore answering `answers` by collection. @param {Record<string, any>} answers */
async function press(answers) {
    const { document } = domFrom('<button id="linkDesignsBtn"></button><div id="linkDesignsResult"></div>');
    const g = /** @type {any} */ (globalThis), was = g.document, err = console.error; g.document = document; console.error = () => {};
    /** @type {string[][]} */ const saved = [];
    try {
        initLinkDesignsCard({ collections: { linkDesigns: 'linkDesigns', linkTargetSets: 'linkTargetSets' }, save: (n, t) => saved.push([n, t]),
            fs: { db: {}, collection: (/** @type {any} */ _db, /** @type {string} */ n) => n, getDocs: async (/** @type {string} */ n) => { if (answers[n] instanceof Error) throw answers[n]; return answers[n]; } } });
        const btn = /** @type {HTMLButtonElement} */ (document.getElementById('linkDesignsBtn'));
        btn.click(); assert.equal(btn.disabled, true, 'one press at a time');
        await new Promise(r => setTimeout(r, 0));
        assert.equal(btn.disabled, false, 'and it can be pressed again');
        return { saved, out: /** @type {HTMLElement} */ (document.getElementById('linkDesignsResult')) };
    } finally { g.document = was; console.error = err; }
}

test('a full answer from the server is saved; one from this device\'s own copy, or a refusal, saves nothing and says so', async () => {
    const full = { linkDesigns: { docs: [LIVE], metadata: { fromCache: false } }, linkTargetSets: { docs: [SETUP], metadata: { fromCache: false } } };
    const ok = await press(full);
    assert.equal(ok.saved.length, 1); assert.match(ok.out.className, /--ok/); assert.match(ok.out.textContent ?? '', /^Downloaded 1 design and 1 staffing setup/);
    for (const bad of [{ ...full, linkDesigns: { docs: [LIVE], metadata: { fromCache: true } } }, { ...full, linkTargetSets: { docs: [], metadata: { fromCache: true } } }, { ...full, linkDesigns: new Error('permission-denied') }]) {
        const r = await press(bad);
        assert.deepEqual(r.saved, [], 'a part of them was saved as if it were all'); assert.match(r.out.className, /--err/); assert.match(r.out.textContent ?? '', /nothing was downloaded/);
    }
});
