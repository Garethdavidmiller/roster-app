// @lane unit
// @ts-check
/**
 * tips-render.test.mjs — how a help tip's one string becomes a row (tips-render.js): its name, its number, its colour, its
 * points, and who it is for. And the promise that file makes of every `?` panel: no run of words longer than a paragraph.
 * The panel on the screen is e2e/admin-layout.spec.js's and e2e/glossary.spec.js's.
 */
import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import '../test-fixtures/firebase-in-node.mjs';
import { nameOfTip, tipsHtml } from '../tips-render.js';

const said = (/** @type {string} */ html) => html.replace(/<[^>]+>/g, '').replace(/&nbsp;/g, ' ').trim();
const row = (/** @type {Partial<import('../tips-render.js').Tip>} */ tip) => tipsHtml([{ items: [{ icon: '📅', html: 'Words.', ...tip }] }], false);

describe('nameOfTip', () => {
    /** @type {Array<[string, string, string]>} */
    const TIPS = [
        ['<strong>Shift</strong> — the times you work.', 'Shift', 'The times you work.'],
        ['<strong>Yes</strong>, or <strong>Save</strong> — keeps it.', 'Yes, or Save', 'Keeps it.'],
        ['<strong>Tax code:</strong> on your payslip.', 'Tax code', 'On your payslip.'],
        ['<strong>Tax code</strong>: on your payslip.', 'Tax code', 'On your payslip.'],
        ['<strong>Made a mistake?</strong> Tap Undo.', 'Made a mistake?', 'Tap Undo.'],
        ['<strong>Nothing is saved yet.</strong> Tap Save.', 'Nothing is saved yet', 'Tap Save.'],
        // The rest are sentences, drawn whole: taking the bold words off would leave half of one.
        ['<strong>Save</strong> keeps the week.', '', '<strong>Save</strong> keeps the week.'],
        ['Tap <strong>Save</strong> — it keeps the week.', '', 'Tap <strong>Save</strong> — it keeps the week.'],
        ['<strong>Save.</strong>', '', '<strong>Save.</strong>'],
    ];
    for (const [html, name, text] of TIPS) test(html, () => assert.deepEqual(nameOfTip(html), { name, text }));
    test('nothing but the dash, the colon and a name\'s own full stop is ever dropped, in any panel of any page', async () => {
        let seen = 0;
        for (const { html } of await everyTip()) {
            const { name, text } = nameOfTip(html);
            const letters = (/** @type {string} */ s) => said(s).toLowerCase().replace(/[^\p{L}\p{N}£%]/gu, '');
            assert.equal(letters(`${name} ${text}`), letters(html), html);
            if (name) seen++;
        }
        assert.ok(seen > 50, `premise: many tips are named (${seen})`);
    });
});

describe('a row', () => {
    test('a named tip has its name on a line of its own; a sentence has none', () => {
        assert.match(row({ html: '<strong>Shift</strong> — times.' }), /<div class="tips-lb-words"><div class="tips-lb-name">Shift<\/div> Times\.<\/div>/);
        assert.doesNotMatch(row({}), /tips-lb-name/);
    });
    test('a kind colours it, a warning is amber, and every other row is quiet', () => {
        const wears = (/** @type {Partial<import('../tips-render.js').Tip>} */ tip) => /<li class="tips-lb-item ?([^"]*)"/.exec(row(tip))?.[1];
        assert.deepEqual([wears({ kind: 'rdw' }), wears({ icon: '⚠️' }), wears({ icon: '⚠️', kind: 'al' }), wears({})], ['pn-k--rdw', 'tips-lb-item--warn', 'pn-k--al', '']);
    });
    test('a keycap emoji is a step, drawn as its number; the picture is never read out', () => {
        assert.match(row({ icon: '2️⃣' }), /<span class="tips-lb-icon tips-lb-step" aria-hidden="true">2<\/span>/);
        assert.match(row({}), /<span class="tips-lb-icon" aria-hidden="true">📅<\/span>/);
    });
    test('words after its points stand clear of them', () => {
        assert.match(row({ html: 'Both:<ul><li>one</li></ul>Then save.' }), /<\/ul><div class="tips-lb-after">Then save\.<\/div><\/div><\/li>/);
        assert.doesNotMatch(row({ html: 'Both:<ul><li>one</li></ul>' }), /tips-lb-after/);
    });
});

test('a section is a heading over its own list, and what is not for this reader is not drawn, heading and all', () => {
    const SECTIONS = [
        { heading: 'Pay & leave', items: [{ icon: '📅', html: 'All.' }, { icon: '📅', html: 'Admin.', adminOnly: true }, { icon: '📅', html: 'Staff.', staffOnly: true }] },
        { heading: 'Admin only', adminOnly: true, items: [{ icon: '📅', html: 'One.' }] },
        { heading: 'Nothing left', items: [{ icon: '📅', html: 'Two.', adminOnly: true }] },
    ];
    const read = (/** @type {boolean} */ isAdmin) => [...tipsHtml(SECTIONS, isAdmin).matchAll(/aria-level="3">([^<]+)|tips-lb-words">([^<]+)/g)].map(m => m[1] ?? m[2]);
    assert.deepEqual(read(false), ['Pay &amp; leave', 'All.', 'Staff.']);
    assert.deepEqual(read(true), ['Pay &amp; leave', 'All.', 'Admin.', 'Admin only', 'One.', 'Nothing left', 'Two.']);
    assert.equal(tipsHtml(SECTIONS, false).split('<ul class="tips-lb-list" role="list">').length - 1, 1, 'an iPhone reads a list with no bullets only by its role');
});

/** Every tip of every page's panels, with where it is. */
async function everyTip() {
    /** @type {Array<{ html: string, at: string }>} */ const all = [];
    for (const js of readdirSync(new URL('../', import.meta.url)).filter(f => /-tips\.js$/.test(f) || f === 'paycalc-help.js')) {
        const m = await import(`../${js}`);
        for (const [card, panel] of Object.entries(/** @type {Record<string, any>} */ (m.CARD_TIPS ?? m.HELP_CONTENT))) {
            for (const s of panel.sections) for (const { html } of s.items) all.push({ html, at: `${js} → ${card}` });
        }
    }
    assert.ok(all.length > 200, `premise: ${all.length} tips`);
    return all;
}

// The longest was 155 words in one block: nobody reads that on a phone at a gateline.
test('no run of words in any help panel is over 45: past that it is written as points', async () => {
    const long = (await everyTip()).flatMap(({ html, at }) => nameOfTip(html).text.split(/<\/?(?:ul|li)>/).map(said)
        .filter(run => run.split(/\s+/).length > 45).map(run => `${at}: ${run.split(/\s+/).length} words — ${run.slice(0, 60)}…`));
    assert.deepEqual(long, []);
});

// The same rule everywhere: with `list-style: none`, an iPhone's VoiceOver stops calling it a list, so nobody hears how many
// steps there are. The class is what a sheet takes the bullets off; the role is in the page.
test('a list drawn without bullets says it is one, on every page and in everything a script draws', () => {
    const root = new URL('../', import.meta.url), files = readdirSync(root);
    const read = (/** @type {string} */ f) => readFileSync(new URL(f, root), 'utf8').replace(/<!--[\s\S]*?-->|\/\*[\s\S]*?\*\//g, '');
    const plain = new Set(files.filter(f => f.endsWith('.css'))
        .flatMap(f => [...read(f).matchAll(/([^{}]+)\{[^{}]*list-style: none/g)].flatMap(m => [...m[1].matchAll(/\.([\w-]+)/g)].map(c => c[1]))));
    const bare = [], held = [];
    for (const f of files.filter(n => /\.(?:html|js)$/.test(n))) {
        for (const [tag, cls] of read(f).matchAll(/<[uo]l class="([^"]+)"[^>]*>/g)) if (cls.split(' ').some(c => plain.has(c))) (tag.includes('role="list"') ? held : bare).push(`${f} ${tag}`);
    }
    assert.ok(held.length > 40, `premise: ${held.length} lists`);
    assert.deepEqual(bare, []);
    // …and the points inside a tip, which the panel writes for whoever wrote the tip.
    assert.match(tipsHtml([{ items: [{ icon: '📄', html: 'How it opens:<ul><li>One</li></ul>' }] }], false), /How it opens:<ul role="list"><li>One/);
});
