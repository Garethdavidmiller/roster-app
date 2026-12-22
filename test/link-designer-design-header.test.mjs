// @ts-check
// @lane hygiene
/**
 * link-designer-design-header.test.mjs — the design masthead, organised by what a wrong answer COSTS.
 *
 * The expensive direction is a masthead that LIES about state: "Saved" over a design with edits the
 * server never saw, or a saved-looking label on a design that has no document at all. Both are
 * silent — nothing throws, the grid looks the same — and the designer closes the page. The cheap
 * direction is nagging: an amber pill over a clean design costs attention and nothing else.
 *
 * The render half runs against a two-line fake DOM, because everything worth checking about it is
 * what the markup SAYS and whether the select was rebuilt when it need not have been (rule 4 in the
 * module header — a rebuild mid-paint on Android closes an open picker).
 */
import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import {
    groupDesigns, saveButtonLabel, statusCopy, whoCopy, proposeNewDesignName, toDate, createDesignHeader, lastSaveTime,
} from '../link-designer-design-header.js';

const ME = 'G. Miller';
const at = (/** @type {number} */ ms) => ({ toDate: () => new Date(ms) });
const NOW = new Date(2026, 8, 8, 14, 32);   // Tue 8 Sep 2026 14:32 local

describe('grouping — your own first, others alphabetical, newest first inside a group', () => {
    const designs = [
        { id: 'c', name: 'Dec 26 proposal v3', updatedBy: 'S. Siexample', updatedAt: at(3_000) },
        { id: 'a', name: 'Option A',           updatedBy: ME,         updatedAt: at(2_000) },
        { id: 'd', name: 'Trial',              updatedBy: 'M. Roexample', updatedAt: at(9_000) },
        { id: 'b', name: 'Option B',           updatedBy: ME,         updatedAt: at(5_000) },
    ];
    test('the current user leads, whatever the alphabet says', () => {
        const g = groupDesigns(designs, ME);
        assert.deepEqual(g.map(x => x.label),
            ['Last saved by you', 'Last saved by M. Roexample', 'Last saved by S. Siexample']);
        assert.equal(g[0].own, true);
        assert.equal(g[1].own, false);
    });
    test('inside a group the most recently saved design comes first', () => {
        const mine = groupDesigns(designs, ME)[0].designs.map(d => d.id);
        assert.deepEqual(mine, ['b', 'a']);
    });
    // THE ORDER AGREES WITH THE DATES SHOWN (16 Dec 2026). A row shows `lastSaveTime` — the newer of the server's stamp
    // and this device's `savedAt` — but the sort read the stamp alone, so "Saved 10 Dec" sat above "Saved 16 Dec".
    test('newest first by the time each row SHOWS — a stampless save counts by its own time', () => {
        const g = groupDesigns([
            { id: 'bravo', name: 'Bravo', updatedBy: ME, updatedAt: at(10_000) },
            { id: 'alpha', name: 'Alpha', updatedBy: ME, updatedAt: at(1_000), savedAt: new Date(20_000) },
        ], ME);
        assert.deepEqual(g[0].designs.map(d => d.id), ['alpha', 'bravo']);
    });
    test('designs saved at the same moment, or with no time recorded, are listed by name — in whatever order they arrive', () => {
        // "A name tie-break keeps the order stable" (groupDesigns). No test tied: with the tie-break reading no name, the
        // list came out in arrival order — a picker that reshuffles between two reads of the same designs (gap check, 22 Dec 2026).
        const tied = [
            { id: 'c', name: 'Charlie', updatedBy: ME, updatedAt: at(4_000) },
            { id: 'a', name: 'alpha',   updatedBy: ME, updatedAt: at(4_000) },   // lower case: last by character code, first by the alphabet
            { id: 'z', name: 'Zulu',    updatedBy: ME, updatedAt: null },
            { id: 'b', name: 'Bravo',   updatedBy: ME, updatedAt: at(4_000) },
            { id: 'y', name: 'Yankee',  updatedBy: ME, updatedAt: null },
        ];
        const order = (/** @type {any[]} */ list) => groupDesigns(list, ME)[0].designs.map(d => d.id);
        assert.deepEqual(order(tied), ['a', 'b', 'c', 'y', 'z'], 'A to Z whatever the case, the timeless ones after');
        assert.deepEqual(order([...tied].reverse()), ['a', 'b', 'c', 'y', 'z'], 'and the same from the other end');
    });
    test('a design with no saver is still offered — under the not-recorded group, last', () => {
        const g = groupDesigns([...designs, { id: 'x', name: 'Legacy', updatedAt: null }], ME);
        assert.equal(g.at(-1)?.label, 'Last saver not recorded');
        assert.equal(g.at(-1)?.designs[0].id, 'x');
        assert.equal(g.flatMap(x => x.designs).length, 5, 'nothing dropped');
    });
    test('a user who has saved nothing gets no empty "Last saved by you" group', () => {
        const g = groupDesigns(designs, 'Somebody Else');
        assert.ok(g.every(x => x.label !== 'Last saved by you'));
    });

    // The labels above are strings and could be reworded; THIS is the rule behind them, and it is
    // the one an edit can silently break. The grouping key is `updatedBy` — last saver — so a
    // heading that claims OWNERSHIP is false the moment a colleague saves your design, and it says
    // so about a design you are looking at, in a workspace where designs are shared. Pinned as a
    // property of every label rather than as three more literals.
    test('no group heading claims OWNERSHIP — the key is last-saver, so only that may be stated', () => {
        for (const who of [ME, 'S. Siexample', 'Somebody Else']) {
            for (const { label } of groupDesigns([...designs, { id: 'x', name: 'Legacy' }], who)) {
                assert.doesNotMatch(label, /^Your\b/,  `"${label}" claims the reader owns these`);
                assert.doesNotMatch(label, /'s designs$/, `"${label}" claims somebody else owns these`);
            }
        }
    });

    test('a design you created MOVES when a colleague saves it — and the heading is still true', () => {
        // The known wobble, stated as a test rather than only in the header: same design, same
        // reader, different last saver. It is not a defect, so nothing here asserts it stays put —
        // what is asserted is that the heading describes SAVING, which survives the move.
        const mine  = groupDesigns([{ id: 'd', name: 'Option A', updatedBy: ME }], ME);
        const after = groupDesigns([{ id: 'd', name: 'Option A', updatedBy: 'S. Siexample' }], ME);
        assert.equal(mine[0].label,  'Last saved by you');
        assert.equal(after[0].label, 'Last saved by S. Siexample');
        assert.equal(mine[0].own,  true);
        assert.equal(after[0].own, false);
    });
});

describe('the Save button says what pressing it will do', () => {
    test('a design with no document yet: Save as…, because the press will ASK for a name', () => {
        assert.equal(saveButtonLabel({ saved: false, dirty: true }), 'Save as…');
        assert.equal(saveButtonLabel({ saved: false, dirty: false }), 'Save as…');
    });
    test('a saved design: Save while dirty, Saved when clean', () => {
        assert.equal(saveButtonLabel({ saved: true, dirty: true }), 'Save');
        assert.equal(saveButtonLabel({ saved: true, dirty: false }), 'Saved');
    });
});

describe('the status pill — lying about saved state is the expensive direction', () => {
    test('unsaved edits are never reported as saved, whatever the timestamp says', () => {
        const s = statusCopy({ saved: true, dirty: true, updatedAt: at(NOW.getTime()), now: NOW });
        assert.equal(s.tone, 'dirty');
        assert.ok(!/saved/i.test(s.long) || /unsaved/i.test(s.long), s.long);
        assert.equal(s.short, 'Unsaved');
    });
    test('a design with no document is "not saved", not "saved" and not "unsaved changes"', () => {
        const s = statusCopy({ saved: false, dirty: true, now: NOW });
        assert.equal(s.tone, 'new');
        assert.equal(s.long, 'Not saved yet');
    });
    test('saving overrides everything else while it is in flight', () => {
        assert.equal(statusCopy({ saved: true, dirty: true, saving: true }).tone, 'saving');
    });
    test('a save today states the time; an older one the date and time; another year names the year', () => {
        assert.equal(statusCopy({ saved: true, dirty: false, updatedAt: at(NOW.getTime()), now: NOW }).long, 'Saved today at 14:32');
        assert.equal(statusCopy({ saved: true, dirty: false, updatedAt: at(NOW.getTime()), now: NOW }).short, 'Saved 14:32');
        const earlier = statusCopy({ saved: true, dirty: false, updatedAt: at(new Date(2026, 8, 3, 9, 5).getTime()), now: NOW });
        assert.equal(earlier.long, 'Saved 3 Sep at 09:05');
        assert.equal(earlier.short, 'Saved 3 Sep');
        const lastYear = statusCopy({ saved: true, dirty: false, updatedAt: at(new Date(2025, 8, 3, 9, 5).getTime()), now: NOW });
        assert.match(lastYear.long, /2025/);
    });
    test('the time is the app\'s one 24-hour clock, even where the locale would reach 12-hour', () => {
        // date-format.js's formatClock names the hour cycle because "a locale fallback can reach
        // 12-hour"; the pill's own bare toLocaleTimeString did not, so there it read "Saved today at
        // 12:05 am" beside a save row reading "00:05" (whole-app fix, Nov 2026). Simulated by a locale
        // whose DEFAULT is 12-hour: a call that names its cycle is unaffected, as the real one is.
        const real = Date.prototype.toLocaleTimeString;
        Date.prototype.toLocaleTimeString = function (/** @type {any} */ _locale, /** @type {any} */ opts) {
            return real.call(this, 'en-GB-u-hc-h12', opts);
        };
        try {
            const at05 = new Date(2026, 8, 8, 0, 5);
            assert.equal(statusCopy({ saved: true, dirty: false, updatedAt: at(at05.getTime()), now: at05 }).long, 'Saved today at 00:05');
        } finally { Date.prototype.toLocaleTimeString = real; }
    });

    test('a saved design whose timestamp has not resolved yet still says Saved, with no invented time', () => {
        const s = statusCopy({ saved: true, dirty: false, updatedAt: null, now: NOW });
        assert.equal(s.long, 'Saved');
    });

    // A WRITE ONLY IN THIS BROWSER'S QUEUE (links-app-4): made offline, or not answered by the server.
    // "Saved" — or "Saved today at 14:32", read off this device's clock by `recordSave` — told the
    // designer a colleague could already see it. It is neither a success nor a failure.
    test('a write still in this browser\'s queue says so, whatever time this device recorded', () => {
        const s = statusCopy({ saved: true, dirty: false, queued: true, updatedAt: at(NOW.getTime()), now: NOW });
        assert.deepEqual(s, { tone: 'queued', long: 'Saved in this browser', short: 'Saved here' });
        assert.equal(statusCopy({ saved: true, dirty: true, queued: true, now: NOW }).tone, 'dirty', 'later edits are still unsaved');
        assert.equal(statusCopy({ saved: true, dirty: false, saving: true, queued: true }).tone, 'saving');
    });
});

describe('who the badge names', () => {
    test('an unsaved design is attributed to whoever is about to save it', () => {
        assert.deepEqual(whoCopy({ saved: false, updatedBy: 'S. Siexample', currentUser: ME }), { name: ME, role: 'Will be saved by you' });
    });
    test('a saved design names its last saver, and says "you" when that is the reader', () => {
        assert.deepEqual(whoCopy({ saved: true, updatedBy: ME, currentUser: ME }), { name: ME, role: 'Last saved by you' });
        assert.deepEqual(whoCopy({ saved: true, updatedBy: 'S. Siexample', currentUser: ME }), { name: 'S. Siexample', role: 'Last saved by' });
    });
});

describe('the pre-filled first-save name', () => {
    test('names the designer and the day', () => {
        assert.equal(proposeNewDesignName(ME, [], NOW), 'G. Miller · 8 Sep');
    });
    test('steps past a clash rather than proposing a name the check will refuse', () => {
        const existing = [{ id: '1', name: 'G. Miller · 8 Sep' }, { id: '2', name: 'g. miller · 8 sep 2' }];
        assert.equal(proposeNewDesignName(ME, existing, NOW), 'G. Miller · 8 Sep 3');
    });
});

describe('toDate accepts every shape a timestamp arrives in', () => {
    test('Timestamp-like, Date, epoch ms; nothing for junk', () => {
        assert.equal(toDate(at(1_000))?.getTime(), 1_000);
        assert.equal(toDate(new Date(2_000))?.getTime(), 2_000);
        assert.equal(toDate(3_000)?.getTime(), 3_000);
        assert.equal(toDate(null), null);
        assert.equal(toDate('yesterday'), null);
        assert.equal(toDate(new Date('nope')), null);
    });
});

// ─── the render, against a fake DOM ────────────────────────────────────────────────────────────

/** Just enough element for the renderer: text, classList, dataset, style, disabled, children. */
function el(tag = 'div') {
    /** @type {any} */
    const e = {
        tagName: tag.toUpperCase(), textContent: '', disabled: false, hidden: false, value: '', selected: false,
        style: {}, dataset: {}, children: /** @type {any[]} */ ([]), className: '', label: '',
        _classes: new Set(),
        classList: {
            toggle(/** @type {string} */ c, /** @type {boolean} */ on) { on ? e._classes.add(c) : e._classes.delete(c); },
            contains(/** @type {string} */ c) { return e._classes.has(c); },
        },
        attrs: /** @type {Record<string, string>} */ ({}),
        parent: /** @type {any} */ (null),
        listeners: /** @type {Record<string, Function[]>} */ ({}),
        addEventListener(/** @type {string} */ t, /** @type {Function} */ f) { (e.listeners[t] ||= []).push(f); },
        appendChild(/** @type {any} */ c) { c.parent = e; e.children.push(c); return c; },
        append(/** @type {any[]} */ ...cs) { for (const c of cs) e.appendChild(c); },
        setAttribute(/** @type {string} */ k, /** @type {string} */ v) { e.attrs[k] = String(v); },
        getAttribute(/** @type {string} */ k) { return e.attrs[k] ?? null; },
        /** Only the one selector the delegated handler uses — enough, and it fails loudly on any other. */
        closest(/** @type {string} */ sel) {
            assert.equal(sel, '.picker-opt[data-id]', 'the harness models only the picker row selector');
            for (let n = e; n; n = n.parent) if (String(n.className).includes('picker-opt') && n.dataset?.id) return n;
            return null;
        },
        rebuilds: 0,
    };
    Object.defineProperty(e, 'textContent', {
        get() { return e._text ?? ''; },
        // Clearing textContent removes children, as it does in a real DOM — which is exactly how
        // both the select (before v23.32) and the picker list are emptied before a rebuild.
        set(v) { e._text = String(v); if (e.children.length || v === '') { e.children = []; e.rebuilds += 1; } },
    });
    return e;
}

/** The visible name of a built picker row, and its meta line. */
const rowName = (/** @type {any} */ row) => row.children[0].children[0].textContent;
/** Every built row in the picker list, group headings and the inert unsaved row included. */
const allRows = (/** @type {any} */ list) => {
    const out = /** @type {any[]} */ ([]);
    const walk = (/** @type {any} */ n) => {
        if (String(n.className).split(' ').includes('picker-opt')) { out.push(n); return; }
        for (const c of n.children || []) walk(c);
    };
    for (const c of list.children) walk(c);
    return out;
};
const tickedRows = (/** @type {any} */ list) => allRows(list).filter(r => r.attrs?.['aria-current'] === 'true');
const rowMeta = (/** @type {any} */ row) => row.children[0].children[1].textContent;

/** Let a sheet's close land and the action queued behind it run. */
const flush = () => new Promise(r => setImmediate(r));

/** @param {{ closeLands?: (tag: string) => any, sheetActions?: any[] }} [opts] `closeLands` is what
 *  each fake `close()` returns — the real one returns the promise of the close LANDING. */
function harness({ closeLands = () => undefined, sheetActions = [] } = {}) {
    const els = {
        pickList: el(), pickerSub: el(), pickerButton: el('button'),
        faceName: el(), eyebrow: el(), count: el(), masthead: el(),
        avatar: el(), whoName: el(), whoRole: el(), status: el(), statusLong: el(), statusShort: el(),
        saveButtons: [el('button'), el('button')], renameButtons: [el('button')],
        renameMenuButton: el('button'), deleteButton: el('button'),
        sheetAvatar: el(), sheetName: el(), sheetSub: el(),
    };
    const calls = /** @type {string[]} */ ([]);
    globalThis.document = /** @type {any} */ ({ createElement: (/** @type {string} */ t) => el(t) });
    // Two fake lightboxes, injected exactly as the coordinator injects createLightbox. Without them
    // the module's OWN wiring — which control opens which sheet — is untestable, and that is not a
    // hypothetical gap: `pickerButton` was read from the wrong argument when the sheet first shipped
    // and every unit test here still passed, because none of them pressed the face.
    const opened = /** @type {string[]} */ ([]);
    const lb = (/** @type {string} */ tag) => ({
        open: () => opened.push(`open:${tag}`),
        close: () => { opened.push(`close:${tag}`); return closeLands(tag); },
    });
    const extra = {
        moreButton: el('button'),
        sheet:  { overlay: el(), content: el(), create: () => lb('more') },
        picker: { overlay: el(), content: el(), create: () => lb('picker') },
        sheetActions,
    };
    const h = createDesignHeader(/** @type {any} */ (els), { onSelect: id => calls.push(`select:${id}`), onRename: () => calls.push('rename') }, /** @type {any} */ (extra));
    return { els, h, calls, extra, opened };
}
const DESIGNS = [
    { id: 'a', name: 'Option A', updatedBy: ME, updatedAt: at(NOW.getTime()) },
    { id: 'c', name: 'Proposal', updatedBy: 'S. Siexample', updatedAt: at(NOW.getTime() - 86_400_000) },
];

describe('render — what the masthead SAYS', () => {
    test('a saved, clean design: its name, its saver, Saved, both Save buttons disabled and labelled Saved', () => {
        const { els, h } = harness();
        h.render({ designs: DESIGNS, activeId: 'a', design: { name: 'Option A' }, dirty: false, currentUser: ME, now: NOW });
        assert.equal(els.faceName.textContent, 'Option A');
        assert.equal(els.whoName.textContent, ME);
        assert.equal(els.whoRole.textContent, 'Last saved by you');
        assert.equal(els.status.className, 'dm-status dm-status--saved');
        assert.equal(els.statusLong.textContent, 'Saved today at 14:32');
        for (const b of els.saveButtons) { assert.equal(b.textContent, 'Saved'); assert.equal(b.disabled, true); }
        assert.equal(els.deleteButton.disabled, false);
        assert.equal(els.count.textContent, '2 saved');
        // The face is aria-hidden, so the BUTTON has to carry the name a <select> announced for free.
        assert.match(els.pickerButton.attrs['aria-label'], /Option A/);
    });
    test('a design whose last write is only in this browser says so in the pill and the sheet, not "Saved"', () => {
        const { els, h } = harness();
        h.render({ designs: DESIGNS, activeId: 'a', design: { name: 'Option A' }, dirty: false, currentUser: ME, now: NOW, queued: true });
        assert.equal(els.status.className, 'dm-status dm-status--queued');
        assert.equal(els.statusLong.textContent, 'Saved in this browser');
        assert.equal(els.statusShort.textContent, 'Saved here');
        assert.equal(els.sheetSub.textContent, `Saved by ${ME} in this browser`);
    });
    // THE BUG (Sep 2026 polish): after a save whose read-back returned no stamp — every queued
    // offline save, and any failed read — the pill kept the PREVIOUS save's time ("Saved 24 Jun at
    // 16:40") while the save row said "at 09:00". `recordSave` now records `savedAt`; the pill,
    // the sheet and the picker row must read it.
    test('a save that came back without a server stamp shows the NEW time, not the previous save', () => {
        const { els, h } = harness();
        const old = at(NOW.getTime() - 20 * 86_400_000);
        const designs = [{ id: 'a', name: 'Option A', updatedBy: ME, updatedAt: old, savedAt: NOW }];
        h.render({ designs, activeId: 'a', design: { name: 'Option A' }, dirty: false, currentUser: ME, now: NOW });
        assert.equal(els.statusLong.textContent, 'Saved today at 14:32');
        assert.equal(els.statusShort.textContent, 'Saved 14:32');
        assert.equal(els.sheetSub.textContent, `Saved by ${ME} today at 14:32`);
    });
    test('a saved design with no save time yet says "Saved" in its row, as the pill does', () => {
        // A create that had to be queued, or whose read-back failed, carries no stamp yet. The pill
        // said "Saved" and the picker row "Not saved yet" — one design, two answers, and the row's
        // was the false one: the design has a document (whole-app fix, Nov 2026).
        const { els, h } = harness();
        const designs = [{ id: 'q', name: 'Queued', updatedBy: ME, updatedAt: null }];
        h.render({ designs, activeId: 'q', design: { name: 'Queued' }, dirty: false, currentUser: ME, now: NOW });
        assert.equal(els.statusLong.textContent, 'Saved');
        assert.equal(rowMeta(allRows(els.pickList)[0]), 'Saved');
    });

    test('the ··· More sheet names the last SAVE, whatever the working copy is doing', () => {
        // It was built from the status pill's words, so with unsaved edits it read "Saved by
        // G. Miller Unsaved changes" and mid-save "Saved by G. Miller Saving…".
        const { els, h } = harness();
        for (const [dirty, saving] of [[false, false], [true, false], [true, true]]) {
            h.render({ designs: DESIGNS, activeId: 'a', design: { name: 'Option A' }, dirty, saving, currentUser: ME, now: NOW });
            assert.equal(els.sheetSub.textContent, `Saved by ${ME} today at 14:32`, JSON.stringify({ dirty, saving }));
        }
    });
    // Any save not made today dropped its preposition: "Saved by S. Siexample 7 Sep at 14:32" (5 Dec 2026).
    test('the ··· More sheet says "on" before the date of a save made on another day', () => {
        const { els, h } = harness();
        h.render({ designs: DESIGNS, activeId: 'c', design: { name: 'Proposal' }, dirty: false, currentUser: ME, now: NOW });
        assert.equal(els.statusLong.textContent, 'Saved 7 Sep at 14:32', 'premise: the pill keeps its own words');
        assert.equal(els.sheetSub.textContent, 'Saved by S. Siexample on 7 Sep at 14:32');
    });
    test('a design fresh from the generator: Untitled, Not saved yet, Save as… ENABLED, rename and delete disabled', () => {
        const { els, h } = harness();
        h.render({ designs: DESIGNS, activeId: null, design: { name: '' }, dirty: true, currentUser: ME, now: NOW });
        assert.equal(els.faceName.textContent, 'Untitled design');
        assert.equal(els.eyebrow.textContent, 'New design');
        assert.ok(els.masthead.classList.contains('is-unnamed'));
        assert.equal(els.status.className, 'dm-status dm-status--new');
        for (const b of els.saveButtons) { assert.equal(b.textContent, 'Save as…'); assert.equal(b.disabled, false); }
        assert.equal(els.renameButtons[0].disabled, true);
        assert.equal(els.deleteButton.disabled, true);
        assert.equal(els.pickList.children[0].className, 'picker-opt is-current');
        assert.equal(els.pickList.children[0].disabled, true, 'the unsaved row has no id to select by, so it is inert');
        assert.equal(rowName(els.pickList.children[0]), 'Untitled design');
    });
    // The last saved design may be deleted too (links-app-23): the row was greyed with no reason
    // given, for a rule whose reason no longer held. Delete needs a saved design, and nothing else.
    test('the only saved design can be deleted; an unsaved one cannot', () => {
        const { els, h } = harness();
        h.render({ designs: DESIGNS.slice(0, 1), activeId: 'a', design: { name: 'Option A' }, dirty: false, currentUser: ME, now: NOW });
        assert.equal(els.deleteButton.disabled, false);
        h.render({ designs: DESIGNS.slice(0, 1), activeId: null, design: { name: '' }, dirty: true, currentUser: ME, now: NOW });
        assert.equal(els.deleteButton.disabled, true);
    });
    test('no design open: the face says so, the status is hidden, Save is disabled', () => {
        const { els, h } = harness();
        h.render({ designs: [], activeId: null, design: null, dirty: false, currentUser: ME, now: NOW });
        assert.equal(els.faceName.textContent, 'No design open');
        assert.equal(els.status.hidden, true);
        for (const b of els.saveButtons) assert.equal(b.disabled, true);
        assert.ok(els.masthead.classList.contains('is-empty'));
    });
    test('the picker list is grouped by designer, and the open design is the one marked current', () => {
        const { els, h } = harness();
        h.render({ designs: DESIGNS, activeId: 'c', design: { name: 'Proposal' }, dirty: false, currentUser: ME, now: NOW });
        assert.deepEqual(els.pickList.children.map((/** @type {any} */ g) => g.attrs['aria-label']),
            ['Last saved by you', 'Last saved by S. Siexample']);
        const row = els.pickList.children[1].children[1];   // [0] is the group's own label
        assert.equal(row.dataset.id, 'c');
        assert.equal(rowName(row), 'Proposal');
        assert.equal(rowMeta(row), 'Saved 7 Sep');
        assert.equal(row.attrs['aria-current'], 'true');
        assert.equal(row.children[1].textContent, '✓', 'the tick is a second signal beside the tint — never colour alone');
        // and the one that is NOT open carries neither marker
        const other = els.pickList.children[0].children[1];
        assert.equal(other.attrs['aria-current'], undefined);
        assert.equal(other.children[1].textContent, '');
        assert.equal(els.pickerSub.textContent, '2 saved designs');
    });
    test('RULE 4: a dirty flip does not rebuild the picker list; a new design does', () => {
        const { els, h } = harness();
        const base = { designs: DESIGNS, activeId: 'a', design: { name: 'Option A' }, currentUser: ME, now: NOW };
        h.render({ ...base, dirty: false });
        const after1 = els.pickList.rebuilds;
        h.render({ ...base, dirty: true });
        h.render({ ...base, dirty: true });
        assert.equal(els.pickList.rebuilds, after1, 'painting cells must not tear the rows out from under a reader');
        h.render({ ...base, dirty: true, designs: [...DESIGNS, { id: 'z', name: 'New', updatedBy: ME, updatedAt: at(1) }] });
        assert.equal(els.pickList.rebuilds, after1 + 1);
    });
    test('a saving render freezes the button label rather than flipping it back to Save mid-write', () => {
        const { els, h } = harness();
        for (const b of els.saveButtons) b.textContent = 'Saving…';
        h.render({ designs: DESIGNS, activeId: 'a', design: { name: 'Option A' }, dirty: true, currentUser: ME, saving: true, now: NOW });
        for (const b of els.saveButtons) assert.equal(b.textContent, 'Saving…');
        assert.equal(els.status.className, 'dm-status dm-status--saving');
    });
    test('the wiring: a tap anywhere inside a row reports THAT row\'s id; the pencil reports a rename', async () => {
        const { els, h, calls } = harness();
        h.render({ designs: DESIGNS, activeId: 'a', design: { name: 'Option A' }, dirty: false, currentUser: ME, now: NOW });
        // The handler is delegated to the list, so the event target is whatever was under the
        // finger — here the name INSIDE the row, which is what a real tap almost always hits.
        const row = els.pickList.children[1].children[1];
        // The selection waits for the sheet's close to land, so that has to settle for it to run.
        for (const f of els.pickList.listeners.click) f({ target: row.children[0].children[0] });
        assert.deepEqual(calls, [], 'nothing is selected until the sheet has gone');
        await flush();
        for (const f of els.renameButtons[0].listeners.click) f();
        assert.deepEqual(calls, ['select:c', 'rename']);
    });
    test('the wiring: the FACE opens the picker and ··· opens the More sheet — each its own', () => {
        const { els, extra, opened } = harness();
        for (const f of els.pickerButton.listeners.click || []) f();
        assert.deepEqual(opened, ['open:picker'], 'the heading face is the picker\'s only trigger');
        for (const f of extra.moreButton.listeners.click || []) f();
        assert.deepEqual(opened, ['open:picker', 'open:more']);
    });
    test('choosing a row closes the picker BEFORE the coordinator loads the design', () => {
        const { els, h, opened } = harness();
        h.render({ designs: DESIGNS, activeId: 'a', design: { name: 'Option A' }, dirty: false, currentUser: ME, now: NOW });
        const row = els.pickList.children[1].children[1];
        for (const f of els.pickList.listeners.click) f({ target: row });
        // A dialog opened during the close races overlay.js's own history.back(), so the close comes
        // first and the selection follows it — never the other way round.
        assert.deepEqual(opened, ['close:picker']);
    });
    test('a tap on a group heading, or on the inert unsaved row, selects nothing', async () => {
        const { els, h, calls } = harness();
        h.render({ designs: DESIGNS, activeId: null, design: { name: '' }, dirty: true, currentUser: ME, now: NOW });
        for (const f of els.pickList.listeners.click) f({ target: els.pickList.children[1].children[0] });
        for (const f of els.pickList.listeners.click) f({ target: els.pickList.children[0] });
        await flush();
        assert.deepEqual(calls, []);
    });
});

// ─── ONE ACTION PER OPENING, ONCE THE CLOSE HAS LANDED (whole-app fix, Nov 2026) ───────────────
//
// A sheet stays tappable through its fade, and a second close() hands back the SAME landing promise,
// so every extra tap ran the row again: a double tap on Delete stacked two confirms and filed the
// design in the bin twice; on New blank design, two prompts and two designs. And the action waited a
// fixed 500 ms rather than for the close to land — no promise at all about the history echo a dialog
// opened from it races. select-sheet.js cured both for every other dropdown; this is the same cure.
describe('one action per opening of a sheet', () => {
    test('a double tap on a picker row selects ONCE; opening the sheet again re-arms it', async () => {
        const { els, h, calls } = harness();
        h.render({ designs: DESIGNS, activeId: 'a', design: { name: 'Option A' }, dirty: false, currentUser: ME, now: NOW });
        const row = els.pickList.children[1].children[1];
        const tap = () => { for (const f of els.pickList.listeners.click) f({ target: row }); };
        for (const f of els.pickerButton.listeners.click) f();
        tap(); tap();
        await flush();
        assert.deepEqual(calls, ['select:c'], 'the second tap landed during the fade and must not run again');
        for (const f of els.pickerButton.listeners.click) f();
        tap();
        await flush();
        assert.deepEqual(calls, ['select:c', 'select:c']);
    });

    test('a double tap on a ··· More row runs it once — and a row wired elsewhere shares the opening', async () => {
        const del = el('button');
        const ran = /** @type {string[]} */ ([]);
        const { h, extra } = harness({ sheetActions: [[del, () => ran.push('delete')]] });
        for (const f of extra.moreButton.listeners.click) f();
        for (const f of del.listeners.click) f();
        for (const f of del.listeners.click) f();
        h.viaSheet(() => ran.push('bin'));   // Recently deleted is wired by the library, through viaSheet
        await flush();
        assert.deepEqual(ran, ['delete']);
    });

    test('the action waits for the close to LAND — not a timer, and with nothing passed to it', async () => {
        /** @type {(v: any) => void} */ let land = () => {};
        const landed = new Promise(r => { land = r; });
        const got = /** @type {any[]} */ ([]);
        const del = el('button');
        const { extra } = harness({ closeLands: () => landed, sheetActions: [[del, (/** @type {any[]} */ ...a) => got.push(a)]] });
        for (const f of extra.moreButton.listeners.click) f();
        for (const f of del.listeners.click) f();
        await new Promise(r => setTimeout(r, 600));
        assert.deepEqual(got, [], 'still fading: well past the old 500 ms, and nothing has run');
        land('what the close resolved with');
        await flush();
        assert.deepEqual(got, [[]], 'it ran once it landed, given no argument — duplicateDesign(originalGone) reads one');
    });
});

// ─── v23.33: TWO WAYS TO SAY NO, AND BOTH WERE WRONG ───────────────────────────────────────────
//
// Both defects below were found in a browser, not by reading, and both are the same shape: a
// control that CONTRADICTS the one beside it. Neither throws, neither shows in a screenshot, and
// the reader's conclusion in each case is that the app is broken.
describe('a control offered twice is disabled in both places', () => {
    test('an unsaved design disables the pencil AND the sheet Rename row', () => {
        const { els, h } = harness();
        h.render({ designs: DESIGNS, activeId: null, design: { name: '' }, dirty: true, currentUser: ME, now: NOW });
        assert.equal(els.renameButtons[0].disabled, true, 'the pencil (always was)');
        assert.equal(els.renameMenuButton.disabled, true,
            'the sheet row too — it shipped live from v23.30, and pressing it closed the sheet and did nothing');
    });
    test('a saved design enables both', () => {
        const { els, h } = harness();
        h.render({ designs: DESIGNS, activeId: 'a', design: { name: 'Option A' }, dirty: false, currentUser: ME, now: NOW });
        assert.equal(els.renameButtons[0].disabled, false);
        assert.equal(els.renameMenuButton.disabled, false);
    });
});

describe('the picker always names the design that is actually OPEN', () => {
    // THE v23.33 DEFECT, AND WHY ITS TEST CHANGED SHAPE AT v23.35. A `<select>` HOLDS a value, and
    // `change` moved it the instant a reader picked — so when the coordinator then asked "discard
    // unsaved changes?" and they answered no, the picker was left naming a design nobody had
    // opened. The fix was to re-point the select on every render, and these two cases pinned it.
    //
    // The sheet holds no value at all: it reports an id, closes, and every visible thing — the
    // face, the ticked row — is rendered from `design`/`activeId`. So the assertion is no longer
    // "the control was put back" but "the control never left", which is the stronger property and
    // the reason the whole class is gone. Kept because a future picker that caches a selection
    // would reintroduce it, and this is where that would be caught.
    test('a render after a declined switch still names the OPEN design, not the picked one', () => {
        const { els, h } = harness();
        h.render({ designs: DESIGNS, activeId: 'a', design: { name: 'Option A' }, dirty: false, currentUser: ME, now: NOW });
        // The reader picked Proposal and the switch was declined: the coordinator re-renders with
        // the design that is still open, and nothing anywhere holds the id they touched.
        h.render({ designs: DESIGNS, activeId: 'a', design: { name: 'Option A' }, dirty: true, currentUser: ME, now: NOW });
        assert.equal(els.faceName.textContent, 'Option A', 'the face may never name a design nobody opened');
        const ticked = tickedRows(els.pickList);
        assert.equal(ticked.length, 1, 'exactly one row is ever marked current');
        assert.equal(ticked[0].dataset.id, 'a');
    });
    test('with an UNSAVED design open, the current row is the inert one — never a saved id', () => {
        const { els, h } = harness();
        h.render({ designs: DESIGNS, activeId: null, design: { name: '' }, dirty: true, currentUser: ME, now: NOW });
        const ticked = tickedRows(els.pickList);
        assert.equal(ticked.length, 1);
        assert.equal(ticked[0].dataset.id, undefined, 'an unsaved design has no id, so no saved row may wear the tick');
    });
});

describe('the source stays TEXT', () => {
    // v23.30 wrote the no-designer sentinel as a literal NUL byte. It worked — and made the file
    // BINARY to git, so the module landed showing `Bin 0 -> 17180 bytes` and every later change to
    // it would have shown no diff at all on a pull request. A module whose diffs cannot be read is
    // where a silent change lives.
    test('no control character is written literally into the module', async () => {
        const src = await (await import('node:fs/promises')).readFile('./link-designer-design-header.js', 'utf8');
        const bad = [...src].filter(c => c.charCodeAt(0) < 9 || (c.charCodeAt(0) > 13 && c.charCodeAt(0) < 32));
        assert.deepEqual(bad, [], 'write it as an escape (\\u0000), never as the byte');
    });
    test('…and the sentinel still groups a design with no updatedBy under the not-recorded label', () => {
        assert.equal(groupDesigns([{ id: 'x', name: 'N' }], ME)[0].label, 'Last saver not recorded');
    });
});

describe('lastSaveTime — the display reading of a save time', () => {
    test('the newer of the server stamp and the device record wins', () => {
        const server = at(5_000), local = new Date(9_000);
        assert.equal(lastSaveTime({ updatedAt: server, savedAt: local })?.getTime(), 9_000);
        assert.equal(lastSaveTime({ updatedAt: at(12_000), savedAt: local })?.getTime(), 12_000);
    });
    test('either alone is used, and nothing is null', () => {
        assert.equal(lastSaveTime({ updatedAt: at(5_000) })?.getTime(), 5_000);
        assert.equal(lastSaveTime({ savedAt: new Date(7_000) })?.getTime(), 7_000);
        assert.equal(lastSaveTime({}), null);
        assert.equal(lastSaveTime(null), null);
    });
    test('an unresolved serverTimestamp() sentinel does not hide the device record', () => {
        assert.equal(lastSaveTime({ updatedAt: { _methodName: 'serverTimestamp' }, savedAt: new Date(7_000) })?.getTime(), 7_000);
    });
});

// ── THE BUILT-IN SHORTLIST (v24.47) ─────────────────────────────────────────────────────────────
// A proposal is opened as an UNSAVED working copy (no activeId), so these pin that the masthead does
// not then describe it as "Untitled design · Not saved" — and that its own group, not a designer's,
// is where it is listed.
describe('render — a built-in proposal', () => {
    const PROPS = [{ id: 'proposal:LC-26-T10', name: 'Level Crossing — Dec 2026', ref: 'LC-26-T10 · 32241e32' },
                   { id: 'proposal:MB-26-V6', name: 'Balanced V6 — Dec 2026', ref: 'MB-26-V6 · 1818a1c2' },
                   { id: 'proposal:MG-26-T8', name: 'Middle Ground — Dec 2026', ref: 'MG-26-T8 · 20668ac9' }];
    const open = (/** @type {boolean} */ dirty) => {
        const { els, h } = harness();
        h.render({ designs: DESIGNS, activeId: null, design: { name: PROPS[0].name }, dirty, currentUser: ME, now: NOW,
                   proposals: PROPS, proposalId: PROPS[0].id });
        return els;
    };

    test('untouched: its own name, "Shortlisted proposal", a "Built in" status, Save a copy… enabled', () => {
        const els = open(false);
        assert.equal(els.faceName.textContent, PROPS[0].name);
        assert.equal(els.eyebrow.textContent, 'Shortlisted proposal');
        assert.equal(els.status.className, 'dm-status dm-status--proposal');
        assert.equal(els.statusLong.textContent, 'Built in — edits save as a copy');
        assert.equal(els.whoName.textContent, 'Shortlisted');
        assert.equal(els.whoRole.textContent, 'LC-26-T10 · 32241e32', 'the ref that matches the printed sheet');
        assert.equal(els.avatar.textContent, '★', 'a mark, not the initials of a person who does not exist');
        assert.ok(!els.masthead.classList.contains('is-unnamed'), 'a proposal has a name');
        assert.ok(els.masthead.classList.contains('is-proposal'));
        for (const b of els.saveButtons) { assert.equal(b.textContent, 'Save a copy…'); assert.equal(b.disabled, false); }
        assert.equal(els.renameButtons[0].disabled, true, 'a proposal cannot be renamed');
        assert.equal(els.deleteButton.disabled, true, 'or deleted');
        assert.match(els.sheetSub.textContent, /saving makes your own copy/);
    });

    test('edited: still the copy of THAT proposal, now with unsaved changes', () => {
        const els = open(true);
        assert.equal(els.eyebrow.textContent, 'Copy of a proposal');
        assert.equal(els.status.className, 'dm-status dm-status--dirty');
        for (const b of els.saveButtons) assert.equal(b.textContent, 'Save a copy…');
    });

    test('listed FIRST, in their own group, the open one ticked — and no inert "Untitled" row', () => {
        const els = open(false);
        const groups = els.pickList.children;
        assert.equal(groups[0].attrs['aria-label'], 'Shortlisted proposals');
        assert.deepEqual(groups.map((/** @type {any} */ g) => g.attrs['aria-label']),
            ['Shortlisted proposals', 'Last saved by you', 'Last saved by S. Siexample']);
        const rows = allRows(els.pickList);
        assert.equal(rows[0].dataset.id, PROPS[0].id);
        assert.equal(rowMeta(rows[0]), 'LC-26-T10 · 32241e32 · built in');
        assert.deepEqual(tickedRows(els.pickList).map((/** @type {any} */ r) => r.dataset.id), [PROPS[0].id]);
        assert.ok(!rows.some((/** @type {any} */ r) => rowName(r) === 'Untitled design'));
        assert.equal(els.pickerSub.textContent, '3 shortlisted · 2 saved designs', 'both counts, neither folded into the other');
    });

    test('the open proposal\'s row follows its edits — the one row whose words depend on `dirty`', () => {
        // Rule 4 keeps a dirty flip from rebuilding the list, and that was right while no row's words
        // depended on it. The open PROPOSAL's does, so a list built clean went on saying "read-only"
        // under a masthead saying "Copy of a proposal · Unsaved changes" (whole-app fix, Nov 2026).
        const { els, h } = harness();
        const base = { designs: DESIGNS, activeId: null, design: { name: PROPS[0].name }, currentUser: ME, now: NOW,
                       proposals: PROPS, proposalId: PROPS[0].id };
        h.render({ ...base, dirty: false });
        h.render({ ...base, dirty: true });
        assert.equal(rowMeta(allRows(els.pickList)[0]), 'Open · edited, not saved');
        h.render({ ...base, dirty: false });   // the edit undone
        assert.equal(rowMeta(allRows(els.pickList)[0]), 'LC-26-T10 · 32241e32 · built in');
    });

    test('a saved design open: the proposals are listed, none of them ticked', () => {
        const { els, h } = harness();
        h.render({ designs: DESIGNS, activeId: 'a', design: { name: 'Option A' }, dirty: false, currentUser: ME, now: NOW,
                   proposals: PROPS, proposalId: null });
        assert.equal(els.pickList.children[0].attrs['aria-label'], 'Shortlisted proposals');
        assert.deepEqual(tickedRows(els.pickList).map((/** @type {any} */ r) => r.dataset.id), ['a']);
        assert.equal(els.eyebrow.textContent, 'Editing');
    });
});

// ─── THE PICKER STAYS SHUT WHILE THE DESIGNS' READ IS LOADING OR HAS FAILED (4 Dec 2026) ───
//
// The coordinator shut the face in `renderDesignPicker`, and then `_renderAll` ended in `updateSaveBtn` →
// `render`, which decided the face again from the list alone: with the shortlist present that is "open", so
// after every FAILED load the face was live, a proposal opened over the failed card, and Try again went with
// it. The lock is now part of the state `render` is given, so no later render can undo it. Driven through the
// real `render`, with the button shut first exactly as the coordinator used to leave it.
describe('the picker face while the designs have not loaded', () => {
    const PROPOSALS = [
        { id: 'proposal:a', name: 'Alpha', ref: 'A · 1' },
        { id: 'proposal:b', name: 'Bravo', ref: 'B · 2' },
        { id: 'proposal:c', name: 'Charlie', ref: 'C · 3' },
    ];
    /** The failed-load state: nothing listed, nothing open, the shortlist present. */
    const failed = { designs: [], activeId: null, design: null, dirty: false, currentUser: ME, now: NOW, proposals: PROPOSALS, proposalId: null };

    // LOADING and FAILED are one flag, `pickerLocked`, so this covers the first read still in flight as well.
    test('while LOADING or after a FAILED load every render leaves the face disabled — the Save buttons\' refresh included', () => {
        const { els, h } = harness();
        els.pickerButton.disabled = true;   // what the coordinator's own guard set before this render
        h.render({ ...failed, pickerLocked: true });
        assert.equal(els.pickerButton.disabled, true, 'the face reopened over the failed card');
        // `updateSaveBtn` renders again on its own; the lock must hold through that too.
        h.render({ ...failed, pickerLocked: true });
        assert.equal(els.pickerButton.disabled, true);
    });
    // "Designs · 0 saved" above "Couldn't load your designs" (link audit, 16 Dec 2026): a failure is not an empty list.
    test('while LOADING or FAILED no count is stated — not on the face, its accessible name, or the picker\'s head', () => {
        const { els, h } = harness();
        h.render({ ...failed, pickerLocked: true });
        assert.equal(els.count.textContent, '');
        assert.equal(els.count.hidden, true, 'hidden, so its separator goes with it');
        assert.doesNotMatch(els.pickerButton.attrs['aria-label'], /saved/);
        assert.equal(els.pickerSub.textContent, '3 shortlisted');
        h.render({ ...failed, pickerLocked: false });
        assert.equal(els.count.textContent, '0 saved', 'an ANSWERED empty list states its count');
        assert.equal(els.count.hidden, false);
        assert.equal(els.pickerSub.textContent, '3 shortlisted · 0 saved designs');
    });
    test('once the read has answered, the same state opens the shortlist — the lock is the only difference', () => {
        const { els, h } = harness();
        h.render({ ...failed, pickerLocked: false });
        assert.equal(els.pickerButton.disabled, false, 'a loaded page with only the shortlist must still offer it');
    });
});
