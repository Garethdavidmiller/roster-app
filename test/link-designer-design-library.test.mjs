// @ts-check
// @lane unit
/**
 * link-designer-design-library.test.mjs — the import panel and the Recently deleted bin, driven through the
 * listeners the module actually wires (v24.51, when they left link-designer-app.js).
 * Run with: node --test --experimental-test-module-mocks test/link-designer-design-library.test.mjs
 *
 * WHAT THIS PINS. The split moved two panels across a module boundary, and the boundary is where a
 * refactor goes wrong silently: a context callback never called, a list the coordinator still
 * thinks it owns, a wait that used to be a closure over a map now living somewhere else. So these
 * tests drive the module the way the page does — a click on a row, the Check and Save buttons — and
 * assert on what reached the store and the coordinator, not on what a helper returns.
 *
 * The e2e suite (e2e/link-designer.spec.js, the `links:` bin and import tests) still covers the panels as a
 * user sees them; this file covers the seam between the library and the coordinator, which a browser
 * test cannot see.
 */

import { test, describe, mock } from 'node:test';
import assert from 'node:assert/strict';

// ── A FAKE DOM: elements on demand, listeners recorded so a test can fire them ──────────────────
/** @type {Record<string, any>} */
let _els = {};
function el(/** @type {string} */ id) {
    return (_els[id] ??= {
        id, value: '', hidden: false, disabled: false, textContent: '', className: '', innerHTML: '', style: {},
        /** @type {Record<string, Function[]>} */ _on: {},
        addEventListener(/** @type {string} */ t, /** @type {Function} */ fn) { (this._on[t] ??= []).push(fn); },
    });
}
/** @param {string} id @param {string} type @param {any} [ev] */
async function fire(id, type, ev = {}) { for (const fn of el(id)._on[type] ?? []) await fn(ev); }
global.document = /** @type {any} */ ({ getElementById: (/** @type {string} */ id) => el(id) });

// ── MOCKS: the CDN-loading Firebase client, and the overlay (DOM lifecycle) ─────────────────────
/** @type {boolean} */ let _confirmAnswer = true;
/** Every confirm's message, in order. @type {string[]} */ let _confirmed = [];
mock.module('../firebase-client.js', { namedExports: { serverTimestamp: () => 'SERVER_TS' } });
// page-session.js loads the session machinery; the library needs only its discard question, the same words.
const DISCARD_QUESTION = Object.freeze({ title: 'Discard your unsaved changes?', message: 'They will be lost if you move on now.', confirmLabel: 'Discard changes', cancelLabel: 'Keep editing', danger: true });
mock.module('../page-session.js', { namedExports: { DISCARD_QUESTION } });
mock.module('../overlay.js', {
    namedExports: {
        // Runs the lifecycle callbacks a real lightbox runs, so a panel's open/closed state is real.
        createLightbox: (/** @type {any} */ o) => ({ open() { o.onOpen?.(); }, close() { o.onClose?.(); } }),
        confirmDialog: async (/** @type {any} */ o) => { _confirmed.push(o?.message ?? ''); return _confirmAnswer; },
    },
});

const { createDesignLibrary } = await import('../link-designer-design-library.js');
const { PROPOSALS, proposalDisplayName } = await import('../link-designer-proposals.js');
const { OLDER_BEFORE, isOlderDesign } = await import('../link-designer-shortlist.js');

/** A recording store and context.
 *  @param {{ restore?: Function, create?: Function, purge?: Function, binIfStill?: Function, activeId?: () => any, kept?: boolean, loadFailed?: () => boolean, isLoading?: () => boolean, getHeader?: () => any }} [over] */
function setup(over = {}) {
    _els = {};
    _confirmAnswer = true;
    _confirmed = [];
    // `seq` is the ORDER of the calls that matter to the masthead: whether a design is recorded as
    // queued before or after the open (or the picker repaint) that draws it.
    const calls = /** @type {Record<string, any[]>} */ ({ restore: [], purge: [], create: [], add: [], activate: [], picker: [], status: [], tone: [], removed: [], marks: [], queued: [], refreshed: [], seq: [], moves: [] });
    /** @type {any[]} */ const designs = [];
    let open = false;
    let dirty = false;
    const store = {
        restore: over.restore ?? (async (/** @type {string} */ id) => { calls.restore.push(id); return { status: 'ok', updatedAt: null, revision: 2 }; }),
        purge: over.purge ?? (async (/** @type {string} */ id) => { calls.purge.push(id); return 'removed'; }),
        create: over.create ?? (async (/** @type {any} */ payload) => { calls.create.push(payload); return { id: 'new1', updatedAt: null, baseline: { loadedRevision: 1 } }; }),
        // Records what each move is ASKED with — the rule above all: a harness that ignored it let the press move
        // every design whatever the rule said, with this file green (link audit, Dec 2026).
        binIfStill: over.binIfStill ?? (async (/** @type {any[]} */ ...args) => { calls.seq.push('move'); calls.moves.push(args); return 'moved'; }),
    };
    const lib = createDesignLibrary({
        store, currentUser: 'G. Miller',
        getDesigns: () => designs,
        addDesign: (d) => { designs.push(d); calls.add.push(d.id); },
        activate: (d) => { calls.activate.push(d.id); calls.seq.push(`activate:${d.id}`); open = true; },
        isDirty: () => dirty,
        hasOpenDesign: () => open,
        renderPicker: () => { calls.picker.push(1); calls.seq.push('picker'); },
        refreshLists: async () => { calls.refreshed.push(1); calls.seq.push('refresh'); },
        actionStatus: (msg, tone) => { calls.status.push(msg); calls.tone.push(tone); },
        getHeader: over.getHeader ?? (() => null),
        removeDesigns: (ids, mark) => { calls.removed.push([...ids]); calls.marks.push(mark); calls.seq.push('removed'); return over.kept ?? false; },
        snapshot: () => { calls.seq.push('snapshot'); return { taken: calls.seq.length }; },
        markQueued: (id) => { calls.queued.push(id); calls.seq.push(`queued:${id}`); },
        ...(over.activeId ? { activeId: over.activeId } : {}),
        ...(over.loadFailed ? { loadFailed: over.loadFailed } : {}),
        ...(over.isLoading ? { isLoading: over.isLoading } : {}),
    });
    return { lib, calls, designs, setOpen: (/** @type {boolean} */ v) => { open = v; }, setDirty: (/** @type {boolean} */ v) => { dirty = v; } };
}

/** Let the work a listener STARTED finish — the bin's click handler fires restore/purge and does not
 *  return the promise, exactly as a browser event listener would not. */
const settle = () => new Promise(r => setTimeout(r, 10));
/** Click a bin row's button the way the delegated listener sees it, and let it finish.
 *  @param {'.bin-restore'|'.bin-purge'} kind @param {string} id */
const clickBin = async (kind, id) => {
    await fire('designBinList', 'click', {
        target: { closest: (/** @type {string} */ sel) => sel === kind ? { dataset: { id } } : null },
    });
    await settle();
};

const BINNED = (/** @type {string} */ id, /** @type {string} */ name) => ({ id, name, patterns: {}, window: null, deletedAt: null, deletedBy: 'S. Siexample' });

describe('the bin is the library\'s, and the coordinator reaches it through the interface', () => {
    test('setBin / addToBin / upsertBin keep one list, newest first, no duplicates', () => {
        const { lib } = setup();
        lib.setBin([BINNED('a', 'A')]);
        lib.addToBin(BINNED('b', 'B'));
        lib.upsertBin(BINNED('a', 'A again'));
        assert.deepEqual(lib.binList().map((/** @type {any} */ d) => d.id), ['a', 'b']);
        assert.equal(lib.binList()[0].name, 'A again');
    });

    test('a restore into an EMPTY workspace opens the design; into an open one it only lists it', async () => {
        const { lib, calls, setOpen } = setup();
        lib.setBin([BINNED('a', 'Alpha'), BINNED('b', 'Beta')]);
        await clickBin('.bin-restore', 'a');
        assert.deepEqual(calls.restore, ['a']);
        assert.deepEqual(calls.add, ['a']);
        assert.deepEqual(calls.activate, ['a'], 'nothing was open, so the restored design opens');
        assert.deepEqual(lib.binList().map((/** @type {any} */ d) => d.id), ['b']);
        setOpen(true);
        await clickBin('.bin-restore', 'b');
        assert.deepEqual(calls.activate, ['a'], 'a design is open now — the restore must not replace it');
        assert.equal(calls.picker.length, 1);
    });

    test('a restore of a design whose AUTOMATIC move is still in flight waits for it (v24.48)', async () => {
        const { lib, calls } = setup();
        lib.setBin([BINNED('old', 'Old 24')]);
        let land = () => {};
        lib.trackBinMove('old', new Promise(r => { land = () => r('moved'); }));
        await clickBin('.bin-restore', 'old');
        assert.deepEqual(calls.restore, [], 'it must not reach the store while the move is pending');
        land();
        await settle();
        assert.deepEqual(calls.restore, ['old']);
    });

    test('a move that FAILED does not fail the restore that was waiting for it', async () => {
        const { lib, calls } = setup();
        lib.setBin([BINNED('old', 'Old 24')]);
        lib.trackBinMove('old', Promise.reject(new Error('offline')));
        await clickBin('.bin-restore', 'old');
        assert.deepEqual(calls.restore, ['old']);
        assert.match(el('designBinStatus').textContent, /restored/);
    });

    // The store's half of this is pinned in link-designer-design-store.test.mjs; this is the WIRING — the
    // restored entry the coordinator receives must be built from `res.data`, because the bin row
    // here is the stale copy a colleague's save has since replaced (whole-app review, Oct 2026).
    test('a restored design is built from the server\'s copy, never from the stale bin row', async () => {
        const theirs = { 1: { sun: 'RD', mon: '07:15-15:15', tue: 'RD', wed: 'RD', thu: 'RD', fri: 'RD', sat: 'RD' } };
        const { lib, designs } = setup({
            restore: async () => ({ status: 'ok', updatedAt: null, revision: 10,
                data: { name: 'Alpha', patterns: theirs, window: null } }),
        });
        lib.setBin([{ ...BINNED('a', 'Alpha'), patterns: { 1: { sun: 'RD', mon: 'RD', tue: 'RD', wed: 'RD', thu: 'RD', fri: 'RD', sat: 'RD' } } }]);
        await clickBin('.bin-restore', 'a');
        assert.equal(designs.length, 1);
        assert.deepEqual(designs[0].patterns, theirs,
            'the server holds the colleague\'s newer patterns; pairing the bin row with revision 10 lets the next save overwrite them silently');
        assert.equal(designs[0].revision, 10);
    });

    test('the duplicate-name rule holds on the way back from the bin', async () => {
        const { lib, calls, designs } = setup();
        designs.push({ id: 'live', name: 'Alpha' });
        lib.setBin([BINNED('a', 'Alpha')]);
        await clickBin('.bin-restore', 'a');
        assert.deepEqual(calls.restore, [], 'two designs of one name cannot be told apart in the list');
        assert.match(el('designBinStatus').textContent, /already a design called/);
    });

    test('remove for good asks first, and a cancel touches nothing', async () => {
        const { lib, calls } = setup();
        lib.setBin([BINNED('a', 'Alpha')]);
        _confirmAnswer = false;
        await clickBin('.bin-purge', 'a');
        assert.deepEqual(calls.purge, []);
        _confirmAnswer = true;
        await clickBin('.bin-purge', 'a');
        assert.deepEqual(calls.purge, ['a']);
        assert.deepEqual(lib.binList(), []);
    });
});

describe('import: check first, then save as a NEW design', () => {
    const GOOD = JSON.stringify({ name: 'Option A', patterns: { 1: { sun: 'RD', mon: '06:20-14:20', tue: 'SP', wed: 'RD', thu: 'RD', fri: 'RD', sat: 'RD' } } });

    test('unparseable text is refused and Save never appears', async () => {
        const { lib } = setup();
        await lib.openImport();
        el('linksImportText').value = '{oops';
        await fire('linksImportCheck', 'click');
        assert.equal(el('linksImportSave').hidden, true);
        assert.match(el('linksImportStatus').className, /li-status--bad/);
    });

    test('a good paste is checked, saved through the store, added and opened', async () => {
        const { lib, calls } = setup();
        await lib.openImport();
        el('linksImportText').value = GOOD;
        await fire('linksImportCheck', 'click');
        assert.equal(el('linksImportSave').hidden, false, 'Save appears only after a successful check');
        assert.equal(el('linksImportCheck').hidden, true, 'and takes Check\'s place: one button at a time');
        assert.equal(el('linksImportName').value, 'Option A', 'the pasted name fills an empty field');
        await fire('linksImportSave', 'click');
        assert.equal(calls.create.length, 1);
        assert.equal(calls.create[0].name, 'Option A');
        assert.deepEqual(calls.add, ['new1']);
        assert.deepEqual(calls.activate, ['new1']);
    });

    test('editing the paste after a check disarms Save — no saving one design having checked another', async () => {
        const { lib } = setup();
        await lib.openImport();
        el('linksImportText').value = GOOD;
        await fire('linksImportCheck', 'click');
        await fire('linksImportText', 'input');
        assert.equal(el('linksImportSave').hidden, true);
        // …and Check comes back: left hidden, the panel had no button at all for the edited paste (gap check, 22 Dec 2026)
        assert.equal(el('linksImportCheck').hidden, false);
    });

    test('Save is held while the design is on its way, and given back when the save fails — so it can be pressed again', async () => {
        // The one way to try again after a failed save. Left held for good, a designer on a dropped connection had a
        // checked design and a dead button, and every test passed (gap check, 22 Dec 2026).
        /** @type {(err: Error) => void} */ let fail = () => {};
        const { lib, calls } = setup({ create: () => new Promise((_, reject) => { fail = reject; }) });
        await lib.openImport();
        el('linksImportText').value = GOOD;
        await fire('linksImportCheck', 'click');
        assert.equal(el('linksImportSave').disabled, false, 'premise: on offer once checked');
        const pressed = fire('linksImportSave', 'click');
        assert.equal(el('linksImportSave').disabled, true, 'held while the write is out');
        fail(new Error('the connection dropped'));
        await pressed;
        assert.equal(el('linksImportSave').disabled, false, 'given back');
        assert.match(el('linksImportStatus').className, /li-status--bad/, 'with the failure said');
        assert.deepEqual([calls.add, calls.activate], [[], []], 'and nothing added or opened');
    });

    test('after the designs\' read FAILED, Import opens nothing and says to press Try again first', async () => {
        // An import opens a design, which takes the grid card's Try again away, and its name is checked against a
        // list that is not there — so it waits for the list, as New blank design and Build the link do.
        const { LOAD_FAILED_NO_MAKE } = await import('../link-designer-action-words.js');
        let failed = true;
        const { lib, calls } = setup({ loadFailed: () => failed });
        el('linksImportText').value = 'left over';
        await lib.openImport();
        assert.equal(el('linksImportText').value, 'left over', 'the panel was not reset or opened');
        assert.deepEqual(calls.status, [LOAD_FAILED_NO_MAKE]);
        assert.deepEqual(_confirmed, [], 'nothing was asked either');
        failed = false;                                       // Try again answered
        await lib.openImport();
        assert.equal(el('linksImportText').value, '', 'with the list in, the panel opens');
    });

    test('while the designs are still LOADING, Import opens nothing — never resting on the shut ··· button (16 Dec 2026)', async () => {
        let loading = true;
        const { lib } = setup({ isLoading: () => loading });
        el('linksImportText').value = 'left over';
        await lib.openImport();
        assert.equal(el('linksImportText').value, 'left over', 'the panel was not reset or opened');
        assert.deepEqual(_confirmed, [], 'nothing was asked either');
        loading = false;
        await lib.openImport();
        assert.equal(el('linksImportText').value, '', 'with the list in, the panel opens');
    });

    test('a name the reader TYPED is kept — the pasted one fills only an empty field', async () => {
        // The comment beside the line stated this; nothing tested it (a mutation removing the guard stayed green).
        const { lib } = setup();
        await lib.openImport();
        el('linksImportName').value = 'My name for it';
        el('linksImportText').value = GOOD;
        await fire('linksImportCheck', 'click');
        assert.equal(el('linksImportName').value, 'My name for it');
    });

    test('with unsaved work open, a declined confirm opens nothing', async () => {
        const { lib, setDirty } = setup();
        setDirty(true);
        _confirmAnswer = false;
        el('linksImportText').value = 'left over';
        await lib.openImport();
        assert.equal(el('linksImportText').value, 'left over', 'the panel was not reset or opened');
        assert.deepEqual(_confirmed, [DISCARD_QUESTION.message], 'the page\'s one discard question');
        // …and the mock's words are page-session.js's own, so the copy above cannot drift from them.
        const src = (await import('node:fs')).readFileSync(new URL('../page-session.js', import.meta.url), 'utf8');
        assert.ok(src.includes(`title: '${DISCARD_QUESTION.title}'`) && src.includes(`message: '${DISCARD_QUESTION.message}'`));
    });
});

// ── WHOLE-APP FIX, NOV 2026 ─────────────────────────────────────────────────────────────────────
const GOOD_IMPORT = JSON.stringify({ name: 'Option A', patterns: { 1: { sun: 'RD', mon: '06:20-14:20', tue: 'SP', wed: 'RD', thu: 'RD', fri: 'RD', sat: 'RD' } } });
/** Paste, check, and press Save; returns the Save's promise. */
const importIt = async (/** @type {any} */ lib, name = '') => {
    await lib.openImport();
    el('linksImportText').value = GOOD_IMPORT;
    await fire('linksImportCheck', 'click');
    if (name) el('linksImportName').value = name;
    return fire('linksImportSave', 'click');
};

describe('import: what a create that had to WAIT is called, and where it lands', () => {
    test('one QUEUED in this browser is not announced as a success (links-design-8)', async () => {
        // The ordinary Save in that state says it is in this browser, without the success colour;
        // the import said "Imported …" in green, with nothing to say it existed only here.
        const { lib, calls } = setup({ create: async () => ({ id: 'q1', updatedAt: null, queued: true, baseline: { loadedRevision: 1 } }) });
        await importIt(lib);
        assert.match(calls.status.at(-1), /Saved in this browser — it uploads the next time the Link Designer is open here with a connection/);
        assert.notEqual(calls.tone.at(-1), 'ok', 'not in the success colour');
        assert.notEqual(calls.tone.at(-1), 'err', 'and not as an error either');
    });

    test('…while one the server confirmed is, in the success colour', async () => {
        const { lib, calls } = setup();
        await importIt(lib);
        assert.doesNotMatch(calls.status.at(-1), /in this browser/);
        assert.equal(calls.tone.at(-1), 'ok');
    });

    // THE PILL AS WELL AS THE LINE (whole-app fix, Nov 2026). The coordinator keeps the designs whose
    // last write is only in this browser's queue, and the masthead's pill reads them when it is drawn.
    // Nothing told it about a queued import, so the pill said "Saved" under a line saying the opposite.
    test('one QUEUED is recorded as queued, and before the open that draws the pill', async () => {
        const { lib, calls } = setup({ create: async () => ({ id: 'q1', updatedAt: null, queued: true, baseline: { loadedRevision: 1 } }) });
        await importIt(lib);
        assert.deepEqual(calls.queued, ['q1']);
        assert.deepEqual(calls.seq, ['queued:q1', 'activate:q1'], 'recorded after the open, the pill is drawn as "Saved"');
    });

    test('…one the server confirmed is not recorded as queued', async () => {
        const { lib, calls } = setup();
        await importIt(lib);
        assert.deepEqual(calls.queued, [], 'a confirmed import would read "Saved in this browser" when everybody has it');
        assert.deepEqual(calls.activate, ['new1']);
    });

    test('one queued that lands after the panel was closed is recorded too, for when it is opened', async () => {
        /** @type {() => void} */ let land = () => {};
        const { lib, calls } = setup({ create: () => new Promise(r => { land = () => r({ id: 'late1', updatedAt: null, queued: true, baseline: { loadedRevision: 1 } }); }) });
        const saving = importIt(lib);
        await settle();
        await fire('linksImportCancel', 'click');
        land();
        await saving;
        assert.deepEqual(calls.activate, [], 'premise: not opened over the work in front');
        assert.deepEqual(calls.seq, ['queued:late1', 'picker']);
    });

    test('one that lands after the panel was CLOSED is listed, never opened over the work in front (links-design-2)', async () => {
        // An online create resolves on the server's answer, so on a weak connection the designer
        // can close the panel and go back to their design while it waits. Opening the import when
        // it landed replaced whatever they had edited since.
        /** @type {() => void} */ let land = () => {};
        const { lib, calls } = setup({ create: () => new Promise(r => { land = () => r({ id: 'late1', updatedAt: null, baseline: { loadedRevision: 1 } }); }) });
        const saving = importIt(lib);
        await settle();
        await fire('linksImportCancel', 'click');
        land();
        await saving;
        assert.deepEqual(calls.add, ['late1'], 'the design exists, so it is in the list');
        assert.deepEqual(calls.activate, [], 'and it is NOT opened over the design the designer went back to');
        assert.match(calls.status.at(-1), /not opened/);
    });
});

describe('a saved design may not take a shortlisted proposal\'s name (links-design-6)', () => {
    // The proposals sit in the same picker and the same Compare chips as the saved designs, so a
    // design called "Balanced V6 — Dec 2026" beside the proposal of that name is the "cannot be told
    // apart in the list" case the naming rule exists to refuse. The rule was asked of saved designs only.
    test('an import refuses it, naming the proposal — whatever its case', async () => {
        const { lib, calls } = setup();
        await importIt(lib, PROPOSALS[0].name.toLowerCase());
        assert.deepEqual(calls.create, []);
        assert.match(el('linksImportStatus').textContent, /already a shortlisted proposal called/);
    });

    test('a binned design that has one comes back all the same — refusing would strand it — and is told to rename', async () => {
        // A proposal cannot be renamed, so "rename that one first" has no answer here: the restore
        // goes ahead, and the line says what to do about the clash.
        const name = PROPOSALS[0].name;
        const { lib, calls } = setup({ restore: async () => ({ status: 'ok', updatedAt: null, revision: 3, data: { name, patterns: {}, window: null } }) });
        lib.setBin([BINNED('b', name)]);
        await clickBin('.bin-restore', 'b');
        assert.equal(calls.add.length, 1);
        assert.match(el('designBinStatus').textContent, /shortlisted proposal has the same name — rename/);
    });

    // A proposal is SHOWN without its printed " — Dec 2026" (17 Nov 2026), so the shown name is the one a design
    // would be confused with in the list: both checks ask it too.
    test('the name a proposal is shown under counts as well, for an import and for a restore', async () => {
        const shown = proposalDisplayName(PROPOSALS[0]);
        assert.notEqual(shown, PROPOSALS[0].name, 'premise: the shown name is not the printed one');
        const imported = setup();
        await importIt(imported.lib, shown.toUpperCase());
        assert.deepEqual(imported.calls.create, []);
        assert.match(el('linksImportStatus').textContent, new RegExp(`already a shortlisted proposal called “${shown}”`));

        const restored = setup({ restore: async () => ({ status: 'ok', updatedAt: null, revision: 3, data: { name: shown, patterns: {}, window: null } }) });
        restored.lib.setBin([BINNED('b', shown)]);
        await clickBin('.bin-restore', 'b');
        assert.match(el('designBinStatus').textContent, /shortlisted proposal has the same name — rename/);
    });
});

describe('the bin: one action at a time on a row (links-design-9)', () => {
    test('a second tap on Restore before the first answers runs nothing, and the bin says "restored"', async () => {
        // It ran a second restore, which found the design already live and reported, in the error
        // style and over the success line, that "someone else" had restored it.
        let asked = 0;
        /** @type {(v: any) => void} */ let answer = () => {};
        const { lib } = setup({ restore: () => { asked++; return new Promise(r => { answer = r; }); } });
        lib.setBin([BINNED('a', 'Alpha')]);
        await clickBin('.bin-restore', 'a');
        await clickBin('.bin-restore', 'a');
        answer({ status: 'ok', updatedAt: null, revision: 2 });
        await settle();
        assert.equal(asked, 1);
        assert.equal(el('designBinStatus').textContent, '“Alpha” restored.');
    });

    test('…and Remove for good on that row asks nothing until the restore has answered', async () => {
        /** @type {(v: any) => void} */ let answer = () => {};
        let purged = 0;
        const { lib } = setup({ restore: () => new Promise(r => { answer = r; }), purge: async () => { purged++; return 'restored-elsewhere'; } });
        lib.setBin([BINNED('a', 'Alpha')]);
        await clickBin('.bin-restore', 'a');
        await clickBin('.bin-purge', 'a');
        assert.deepEqual(_confirmed, [], 'no confirm while the row is busy');
        answer({ status: 'ok', updatedAt: null, revision: 2 });
        await settle();
        assert.equal(purged, 0);
    });

    test('a double tap on Remove for good asks once', async () => {
        const { lib } = setup();
        lib.setBin([BINNED('a', 'Alpha')]);
        const ev = { target: { closest: (/** @type {string} */ sel) => sel === '.bin-purge' ? { dataset: { id: 'a' } } : null } };
        fire('designBinList', 'click', ev);
        fire('designBinList', 'click', ev);   // before the first has answered
        await settle();
        assert.equal(_confirmed.length, 1, 'two confirms stacked, and two removals behind them');
    });

    test('a Restore button says WHICH design it restores, as Remove for good does', () => {
        const { lib } = setup();
        lib.setBin([BINNED('a', 'Alpha')]);
        lib.renderBinList();
        assert.match(el('designBinList').innerHTML, /class="bin-restore[^"]*"[^>]*aria-label="Restore Alpha"/);
    });
});

// The row's cut-off date is stamped from OLDER_BEFORE as the ··· More sheet opens, never typed into the
// markup (whole-app review, 24 Nov 2026).
test('opening ··· More stamps the Keep only the shortlist row with OLDER_BEFORE, in words', async () => {
    setup();
    await fire('designMoreBtn', 'click');
    const expected = new Date(OLDER_BEFORE).toLocaleDateString('en-GB', { timeZone: 'UTC', day: 'numeric', month: 'long', year: 'numeric' });
    assert.equal(el('keepShortlistBefore').textContent, expected);
    assert.equal(expected, '2 November 2026', 'premise: the cut-off the owner asked for');
});

// THE PRESS, THROUGH ITS LISTENERS (T1, whole-app check, Dec 2026). These replaced static scans of the library's source
// in link-designer-shortlist.test.mjs: the harness ignored the rule a move was asked with, so only a text match saw it.
describe('Keep only the shortlist: the row, the press and the rule each move is asked with', () => {
    const OLD = { id: 'old1', name: 'Old', updatedBy: 'S. Siexample', updatedAt: { toMillis: () => Date.UTC(2026, 8, 1) } };
    const RECENT = { id: 'new1', name: 'Recent', updatedBy: 'G. Miller', updatedAt: { toMillis: () => Date.UTC(2026, 10, 9) } };
    test('each move is the store\'s binIfStill, asked with the SAME rule that listed it, by whoever pressed', async () => {
        const s = setup({ activeId: () => null });
        s.designs.push(OLD, RECENT);
        await fire('keepShortlistBtn', 'click');
        await settle();
        assert.equal(s.calls.moves.length, 1, 'only the older design moves');
        const [id, by, rule] = s.calls.moves[0];
        assert.equal(id, 'old1');
        assert.equal(by, 'G. Miller');
        assert.equal(rule, isOlderDesign, 'the transaction re-asks the listing rule, so a design saved since is spared');
    });
    test('opening ··· More shows the row only while something older is left', async () => {
        const s = setup();
        s.designs.push(RECENT);
        await fire('designMoreBtn', 'click');
        assert.equal(el('keepShortlistBtn').hidden, true, 'nothing older: no row');
        s.designs.push(OLD);
        await fire('designMoreBtn', 'click');
        assert.equal(el('keepShortlistBtn').hidden, false);
    });
    test('the row runs through the masthead\'s viaSheet when there is one, so the sheet has gone before the dialog', async () => {
        /** @type {Function[]} */ const via = [];
        const s = setup({ activeId: () => null, getHeader: () => ({ viaSheet: (/** @type {Function} */ fn) => { via.push(fn); } }) });
        s.designs.push(OLD);
        await fire('keepShortlistBtn', 'click');
        await settle();
        assert.equal(via.length, 1, 'handed to the sheet');
        assert.equal(_confirmed.length, 0, 'and not asked until the sheet runs it');
        await via[0]();
        await settle();
        assert.equal(_confirmed.length, 1);
    });
});

describe('Keep only the shortlist warns about unsaved work only when the open design moves (links-design-10)', () => {
    // `removeDesigns` replaces the working copy only when the open design is one of those moving, so
    // "Your unsaved changes to the open design will be lost" was false for every other open design.
    const OLD = { id: 'old1', name: 'Old', updatedBy: 'S. Siexample', updatedAt: { toMillis: () => Date.UTC(2026, 8, 1) } };
    const RECENT = { id: 'new1', name: 'Recent', updatedBy: 'G. Miller', updatedAt: { toMillis: () => Date.UTC(2026, 10, 9) } };
    const press = async (/** @type {any} */ activeId) => {
        const s = setup({ activeId });
        s.designs.push(OLD, RECENT);
        s.setDirty(true);
        _confirmAnswer = false;   // read the dialog, then decline it
        await fire('keepShortlistBtn', 'click');
        await settle();
        return _confirmed.at(-1) ?? '';
    };
    test('the open design is a recent one, so nothing of it is lost', async () => {
        assert.doesNotMatch(await press(() => 'new1'), /will be lost/);
    });
    test('the open design is one of those moving: the warning stands', async () => {
        assert.match(await press(() => 'old1'), /will be lost/);
    });
    test('an unsaved copy of a proposal has no saved id, and is not moving either', async () => {
        assert.doesNotMatch(await press(() => null), /will be lost/);
    });
    test('with no way to tell which design is open, it still warns — the safe direction', async () => {
        assert.match(await press(undefined), /will be lost/);
    });
});

// EDITS MADE WHILE THE MOVES RUN ARE KEPT (Nov 2026). The moves are transactions, and on a slow server the
// designer carries on editing the open design; `removeDesigns` then replaced the working copy unasked. The
// coordinator decides from where the page stood as the moves BEGAN — so the snapshot is taken after the
// question and before the first move, and handed to the removal — and the line says what was kept.
describe('Keep only the shortlist keeps edits made while its moves run', () => {
    const OLD = { id: 'old1', name: 'Old', updatedBy: 'S. Siexample', updatedAt: { toMillis: () => Date.UTC(2026, 8, 1) } };
    test('the page is marked after the question and before the first move, and the mark reaches the removal', async () => {
        const s = setup({ activeId: () => 'old1' });
        s.designs.push(OLD);
        await fire('keepShortlistBtn', 'click');
        await settle();
        assert.deepEqual(s.calls.seq, ['snapshot', 'move', 'removed']);
        assert.deepEqual(s.calls.marks, [{ taken: 1 }], 'the removal is told where the page stood');
    });
    test('a second press while the moves are still running is refused — it would list designs already on their way', async () => {
        // `keeping` stated this and nothing tested it (a mutation removing it stayed green, link audit 16 Dec 2026).
        let release = () => {};
        const held = new Promise(r => { release = () => r('moved'); });
        const s = setup({ activeId: () => null, binIfStill: async () => { s.calls.seq.push('move'); return held; } });
        s.designs.push(OLD);
        await fire('keepShortlistBtn', 'click');
        await settle();
        assert.equal(_confirmed.length, 1, 'premise: the first press asked');
        await fire('keepShortlistBtn', 'click');
        await settle();
        assert.equal(_confirmed.length, 1, 'the second press asked nothing');
        assert.deepEqual(s.calls.seq.filter(x => x === 'move'), ['move'], 'and moved nothing');
        release();
        await settle();
    });
    test('the removal is handed exactly the designs that MOVED — a skipped one stays in the list', async () => {
        const s = setup({ activeId: () => null, binIfStill: async (/** @type {string} */ id) => (id === 'old1' ? 'moved' : 'skipped') });
        s.designs.push(OLD, { ...OLD, id: 'old2', name: 'Old two' });
        await fire('keepShortlistBtn', 'click');
        await settle();
        assert.deepEqual(s.calls.removed, [['old1']]);
    });
    test('kept edits are said, in the neutral voice — they are not saved', async () => {
        const s = setup({ activeId: () => 'old1', kept: true });
        s.designs.push(OLD);
        await fire('keepShortlistBtn', 'click');
        await settle();
        assert.match(s.calls.status.at(-1), /is in Recently deleted.*still here, not saved — Save keeps it as a new design/);
        assert.equal(s.calls.tone.at(-1), '');
    });
    test('…and kept edits are not claimed when no design moved at all', async () => {
        // Every design was saved by a colleague after the dialog opened, so each move is skipped and the page is left as
        // it was: no working copy was replaced, so there are no "kept" edits to speak of. Answering "kept" there passed
        // every test (gap check, 22 Dec 2026).
        const s = setup({ activeId: () => 'old1', kept: true, binIfStill: async () => 'skipped' });
        s.designs.push(OLD);
        await fire('keepShortlistBtn', 'click');
        await settle();
        assert.deepEqual(s.calls.removed, [], 'premise: nothing moved, so nothing was taken from the list');
        assert.equal(s.calls.status.at(-1), 'Nothing was moved — the older designs had already changed or gone.');
        assert.equal(s.calls.tone.at(-1), 'ok');
    });
    test('…and nothing is claimed when nothing was kept', async () => {
        const s = setup({ activeId: () => 'old1' });
        s.designs.push(OLD);
        await fire('keepShortlistBtn', 'click');
        await settle();
        assert.doesNotMatch(s.calls.status.at(-1), /still here/);
        assert.equal(s.calls.tone.at(-1), 'ok');
    });
});

// THE LISTS ARE RE-READ WHEN A COLLEAGUE HAS SETTLED SOMETHING, ONCE, AND OTHERWISE NOT (test audit, Nov 2026). The
// harness answered `refreshLists` with nothing and recorded nothing, so deleting any of the library's three calls
// left this file green. Each outcome a colleague settled re-reads both lists exactly once, before saying so; the
// library's own outcomes, which change nothing it does not already know, do not.
describe('the library re-reads the lists exactly when a colleague settled something', () => {
    const OLD = { id: 'old1', name: 'Old', updatedBy: 'S. Siexample', updatedAt: { toMillis: () => Date.UTC(2026, 8, 1) } };
    for (const status of ['gone', 'already-restored']) {
        test(`a restore that finds the design ${status === 'gone' ? 'removed for good' : 'already restored'} re-reads them once, then says so`, async () => {
            const s = setup({ restore: async () => ({ status }) });
            s.lib.setBin([BINNED('a', 'Alpha')]);
            await clickBin('.bin-restore', 'a');
            assert.deepEqual(s.calls.refreshed, [1]);
            assert.match(s.calls.seq.join(','), /refresh/);
        });
    }
    test('a restore that went through does not', async () => {
        const s = setup();
        s.lib.setBin([BINNED('a', 'Alpha')]);
        await clickBin('.bin-restore', 'a');
        assert.deepEqual(s.calls.refreshed, []);
    });
    test('a removal a colleague\'s restore spared re-reads them once; one that went through does not', async () => {
        const spared = setup({ purge: async () => 'restored-elsewhere' });
        spared.lib.setBin([BINNED('a', 'Alpha')]);
        await clickBin('.bin-purge', 'a');
        assert.deepEqual(spared.calls.refreshed, [1]);
        const removed = setup();
        removed.lib.setBin([BINNED('a', 'Alpha')]);
        await clickBin('.bin-purge', 'a');
        assert.deepEqual(removed.calls.refreshed, []);
    });
    test('Keep only the shortlist re-reads them once when a move was skipped, before the line — and not when all moved', async () => {
        const skipped = setup({ activeId: () => null, binIfStill: async (/** @type {string} */ id) => (id === 'old1' ? 'moved' : 'skipped') });
        skipped.designs.push(OLD, { ...OLD, id: 'old2', name: 'Old two' });
        await fire('keepShortlistBtn', 'click');
        await settle();
        assert.deepEqual(skipped.calls.refreshed, [1]);
        const all = setup({ activeId: () => null });
        all.designs.push(OLD);
        await fire('keepShortlistBtn', 'click');
        await settle();
        assert.deepEqual(all.calls.refreshed, []);
    });
});
