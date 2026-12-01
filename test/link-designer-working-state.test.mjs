// @lane hygiene
/**
 * link-designer-working-state.test.mjs — the Link Designer's working state and its transitions
 * (link-designer-working-state.js; out of link-designer-app.js on 1 Dec 2026). Organised by the paths that call them.
 *
 * Run: node scripts/run-tests.mjs test/link-designer-working-state.test.mjs   (part of `npm run test:hygiene`)
 *
 * Every input is what the coordinator really hands in: entries made by `restoredEntryFrom` (as a create, a copy or a
 * first save lists them), the proposal entries built from `PROPOSALS`, a store's `{ loadedRevision, loadedUpdatedAt,
 * baselineUnknown }`, a kept draft's baseline through `draftBaseline`, and a save's `written` built as `buildDoc`
 * builds it. What these protect is a colleague's save: every wrong answer below either lets the next Save overwrite
 * it without asking, or calls unsaved work saved.
 */
import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import { createWorkingState } from '../link-designer-working-state.js';
import { restoredEntryFrom, deepCopyPatterns } from '../link-designer-design-doc.js';
import { PROPOSALS, proposalDisplayName } from '../link-designer-proposals.js';
import { normaliseWindow } from '../link-designer-window.js';
import { draftBaseline } from '../unsaved-draft.js';

/** A Firestore Timestamp, as far as the page reads one. @param {number} ms */
const stamp = (ms) => ({ toMillis: () => ms });
/** A saved design as the list holds it after a create or a load. @param {string} id @param {number|null} revision */
const saved = (id, revision = 3, ms = 1_000) => restoredEntryFrom(
    { id, name: `Design ${id}`, patterns: { 1: { mon: '06:20-14:20' } }, window: null },
    { updatedAt: stamp(ms), updatedBy: 'A Colleague', revision });
/** A proposal entry, exactly as the coordinator builds PROPOSAL_ENTRIES. */
const proposal = (() => { const p = PROPOSALS[0]; return { id: p.id, name: proposalDisplayName(p), ref: p.ref, patterns: p.patterns, window: null, updatedAt: null, updatedBy: '' }; })();
/** What a save wrote, as `buildDoc` builds it from the copy. @param {any} d */
const writtenFrom = (d) => ({ patterns: deepCopyPatterns(d.patterns), window: normaliseWindow(d.window) });
const KNOWN = { loadedRevision: 7, loadedUpdatedAt: 7_000, baselineUnknown: false };
const UNKNOWN = { loadedRevision: null, loadedUpdatedAt: null, baselineUnknown: true };

/** A state with what it remembered recorded, not discarded. */
function fresh() {
    /** @type {string[]} */ const remembered = [];
    const ws = createWorkingState({ remember: (id) => remembered.push(id) });
    return { ws, remembered };
}

describe('open — the ONE way the working copy is replaced', () => {
    test('a saved design opens CLEAN, on its own baseline, and is remembered', () => {
        const { ws, remembered } = fresh();
        const entry = saved('d1', 3, 1_500);
        ws.open(entry);
        assert.equal(ws.designId, 'd1');
        assert.equal(ws.proposalId, null);
        assert.equal(ws.dirty, false);
        assert.deepEqual(ws.baseline(), { loadedRevision: 3, loadedUpdatedAt: 1_500, baselineUnknown: false });
        assert.deepEqual(remembered, ['d1']);
        ws.design.patterns[1].mon = 'RD';
        assert.equal(entry.patterns[1].mon, '06:20-14:20', 'the working copy deep-copies: an edit never reaches the list entry');
    });

    test('a proposal opens with NO saved id, so no write can address it', () => {
        const { ws } = fresh();
        ws.open(proposal);
        assert.equal(ws.designId, null);
        assert.equal(ws.proposalId, proposal.id);
        assert.equal(ws.openId, proposal.id, 'compare, the targets and a draft are keyed by the proposal');
        assert.equal(ws.dirty, false);
    });

    test('an entry whose last save was only QUEUED opens on an UNKNOWN baseline, so its next save asks', () => {
        const { ws } = fresh();
        const entry = { ...saved('d1', null), savedAt: new Date() };
        ws.open(entry);
        assert.equal(ws.baseline().baselineUnknown, true);
    });

    test('every open moves activation, so a write in flight knows the page has moved on', () => {
        const { ws } = fresh();
        const act = ws.activation;
        ws.open(saved('d1'));
        assert.equal(ws.isCurrent(act), false);
        assert.equal(ws.isCurrent(ws.activation), true);
    });

    test('a NEW unsaved copy is dirty, has no ids, and keeps the baseline already held', () => {
        const { ws } = fresh();
        ws.open(saved('d1', 3, 1_500));
        ws.open(null, { copy: { id: null, name: '', patterns: { 1: {} }, window: null } });
        assert.equal(ws.dirty, true);
        assert.equal(ws.designId, null);
        assert.equal(ws.proposalId, null);
        assert.deepEqual(ws.baseline(), { loadedRevision: 3, loadedUpdatedAt: 1_500, baselineUnknown: false });
    });

    test('a load that opens nothing leaves nothing open, clean, and remembers nothing', () => {
        const { ws, remembered } = fresh();
        ws.open(null, { remember: false });   // loadDesigns with nothing saved
        assert.equal(ws.design, null);
        assert.equal(ws.dirty, false);
        assert.deepEqual(remembered, []);
    });
});

describe('the fields have one owner', () => {
    test('no path can assign a field: it throws instead of forking the state', () => {
        const { ws } = fresh();
        for (const field of ['design', 'dirty', 'designId', 'proposalId', 'openId', 'activation']) {
            assert.throws(() => { /** @type {any} */ (ws)[field] = 1; }, TypeError, field);
        }
    });

    test('baseline() is a copy: changing it changes nothing', () => {
        const { ws } = fresh();
        ws.open(saved('d1', 3));
        ws.baseline().loadedRevision = 99;
        assert.equal(ws.baseline().loadedRevision, 3);
    });

    test('contentKey is the content only — a rename is not an edit', () => {
        const { ws } = fresh();
        assert.equal(ws.contentKey(), 'null');
        ws.open(saved('d1'));
        const before = ws.contentKey();
        ws.renamed('d1', 'Another name');
        assert.equal(ws.contentKey(), before);
        ws.edit(d => ({ ...d, patterns: { 1: { mon: 'RD' } } }));
        assert.notEqual(ws.contentKey(), before);
    });
});

describe('edits', () => {
    test('a window edit or a build replaces the copy and makes it unsaved', () => {
        const { ws } = fresh();
        ws.open(saved('d1'));
        const act = ws.activation;
        assert.equal(ws.edit(d => ({ ...d, window: { monSat: { start: '06:00', end: '23:55' } } })), true);
        assert.equal(ws.dirty, true);
        assert.equal(ws.design.window.monSat.start, '06:00');
        assert.equal(ws.isCurrent(act), true, 'an edit is not a replacement: a save in flight still owns this copy');
    });

    test('with nothing open, an edit changes nothing', () => {
        const { ws } = fresh();
        assert.equal(ws.edit(d => ({ ...d, window: {} })), false);
        assert.equal(ws.design, null);
        assert.equal(ws.dirty, false);
    });

    test('a grid press marks the copy unsaved', () => {
        const { ws } = fresh();
        ws.open(saved('d1'));
        ws.markDirty();
        assert.equal(ws.dirty, true);
    });
});

describe('a refused save, and a newer save followed', () => {
    test('a refused queued save is unsaved again, on the baseline from BEFORE it', () => {
        const { ws } = fresh();
        ws.open(saved('d1', 3));
        ws.unsavedOn(UNKNOWN);
        assert.equal(ws.dirty, true);
        assert.deepEqual(ws.baseline(), UNKNOWN);
    });

    test('a clean design follows its entry\'s newer version without moving activation', () => {
        const { ws } = fresh();
        ws.open(saved('d1', 3, 1_000));
        const act = ws.activation;
        const newer = saved('d1', 4, 2_000);
        newer.patterns = { 1: { mon: '07:00-15:00' } };
        ws.follow(newer);
        assert.equal(ws.design.patterns[1].mon, '07:00-15:00');
        assert.deepEqual(ws.baseline(), { loadedRevision: 4, loadedUpdatedAt: 2_000, baselineUnknown: false });
        assert.equal(ws.isCurrent(act), true);
    });
});

describe('a kept draft restored', () => {
    const kept = { patterns: { 1: { mon: 'RD' } }, window: normaliseWindow(null) };

    test('on a SAVED design: its id and name, unsaved, on the baseline it was edited against', () => {
        const { ws } = fresh();
        ws.open(saved('d1', 5, 5_000));
        ws.restoreDraft(kept.patterns, kept.window, draftBaseline({ loadedRevision: 3, loadedUpdatedAt: 3_000, baselineUnknown: false }));
        assert.equal(ws.design.id, 'd1');
        assert.equal(ws.design.name, 'Design d1');
        assert.equal(ws.dirty, true);
        assert.deepEqual(ws.baseline(), { loadedRevision: 3, loadedUpdatedAt: 3_000, baselineUnknown: false },
            'on the NEWER baseline, a colleague\'s save since would be overwritten without asking');
    });

    test('on a proposal: the draft\'s baseline is not taken — a proposal has no version to protect', () => {
        const { ws } = fresh();
        ws.open(proposal);
        const opened = ws.baseline();
        ws.restoreDraft(kept.patterns, kept.window, draftBaseline({ loadedRevision: 3, loadedUpdatedAt: 3_000, baselineUnknown: false }));
        assert.deepEqual(ws.baseline(), opened);
        assert.equal(ws.dirty, true);
    });
});

describe('a save — saveChanges', () => {
    test('a first save names the copy, and hands back the name it had', () => {
        const { ws } = fresh();
        ws.open(proposal);
        assert.equal(ws.nameFirstSave('Option A'), proposal.name);
        assert.equal(ws.design.name, 'Option A');
    });

    test('landed with nothing edited since: clean, on the baseline it committed', () => {
        const { ws } = fresh();
        ws.open(saved('d1', 3));
        ws.markDirty();
        const act = ws.activation, written = writtenFrom(ws.design);
        assert.equal(ws.saveLanded(act, KNOWN, written), true);
        assert.equal(ws.dirty, false);
        assert.deepEqual(ws.baseline(), KNOWN);
    });

    test('landed after an edit in flight: the edit stays UNSAVED', () => {
        const { ws } = fresh();
        ws.open(saved('d1', 3));
        const act = ws.activation, written = writtenFrom(ws.design);
        ws.edit(d => ({ ...d, patterns: { 1: { mon: 'RD' } } }));
        assert.equal(ws.saveLanded(act, KNOWN, written), false);
        assert.equal(ws.dirty, true);
        assert.deepEqual(ws.baseline(), KNOWN, 'the baseline still moves: the server holds what was written');
    });

    test('landed after the page moved on: nothing on the open design changes', () => {
        const { ws } = fresh();
        ws.open(saved('d1', 3));
        const act = ws.activation, written = writtenFrom(ws.design);
        ws.open(saved('d2', 9, 9_000));
        ws.markDirty();
        assert.equal(ws.saveLanded(act, KNOWN, written), null);
        assert.equal(ws.dirty, true);
        assert.deepEqual(ws.baseline(), { loadedRevision: 9, loadedUpdatedAt: 9_000, baselineUnknown: false });
    });

    test('a first save adopts its new id while the page still shows it, and remembers it', () => {
        const { ws, remembered } = fresh();
        ws.open(proposal);
        const act = ws.activation;
        assert.equal(ws.adoptCreated(act, 'new1'), true);
        assert.equal(ws.designId, 'new1');
        assert.equal(ws.proposalId, null);
        assert.equal(ws.design.id, 'new1');
        assert.equal(remembered.at(-1), 'new1');
    });

    test('a first save that lands after the page moved on puts its id on nothing', () => {
        const { ws, remembered } = fresh();
        ws.open(proposal);
        const act = ws.activation;
        ws.open(saved('d2'));
        const before = remembered.length;
        assert.equal(ws.adoptCreated(act, 'new1'), false);
        assert.equal(ws.designId, 'd2');
        assert.equal(ws.design.id, 'd2');
        assert.equal(remembered.length, before);
    });

    test('a failed FIRST save takes off the name it gave, and stays unsaved', () => {
        const { ws } = fresh();
        ws.open(null, { copy: { id: null, name: '', patterns: {}, window: null } });
        const act = ws.activation, dsn = ws.design;
        const before = ws.nameFirstSave('Option A');
        assert.equal(ws.saveFailed(act, dsn, before), true);
        assert.equal(ws.design.name, '');
        assert.equal(ws.dirty, true);
    });

    test('a failed save of a SAVED design keeps its name', () => {
        const { ws } = fresh();
        ws.open(saved('d1'));
        const act = ws.activation, dsn = ws.design;
        assert.equal(ws.saveFailed(act, dsn, undefined), false);
        assert.equal(ws.design.name, 'Design d1');
        assert.equal(ws.dirty, true);
    });

    test('a failed first save does not rename a DIFFERENT copy on the same activation', () => {
        // A build replaces the copy object without moving activation (`edit`): the name belongs to the one it was put on.
        const { ws } = fresh();
        ws.open(null, { copy: { id: null, name: '', patterns: {}, window: null } });
        const act = ws.activation, dsn = ws.design;
        const before = ws.nameFirstSave('Option A');
        ws.edit(d => ({ ...d, patterns: { 1: { mon: 'RD' } } }));
        assert.equal(ws.saveFailed(act, dsn, before), false);
        assert.equal(ws.design.name, 'Option A');
    });

    test('a failed save whose press named nothing puts no name back', () => {
        // Defence in depth: today a press on an unsaved copy always names it, so `undefined` arrives only with a saved
        // design. Were that ever to change, "nothing named" must not become a name of `undefined` on the masthead.
        const { ws } = fresh();
        ws.open(proposal);
        const act = ws.activation, dsn = ws.design;
        assert.equal(ws.saveFailed(act, dsn, undefined), false);
        assert.equal(ws.design.name, proposal.name);
    });

    test('a failed save after the page moved on leaves the open design alone', () => {
        const { ws } = fresh();
        ws.open(saved('d1'));
        const act = ws.activation, dsn = ws.design;
        ws.open(saved('d2'));
        assert.equal(ws.saveFailed(act, dsn, undefined), null);
        assert.equal(ws.dirty, false);
    });
});

describe('a rename — renameDesign', () => {
    test('the open design is checked against the PAGE\'s baseline, another against its entry', () => {
        const { ws } = fresh();
        const d1 = saved('d1', 3, 1_000), d2 = saved('d2', 6, 6_000);
        ws.open(d1);
        ws.unsavedOn({ loadedRevision: 2, loadedUpdatedAt: 500, baselineUnknown: false });
        assert.deepEqual(ws.renameBaseline('d1', d1), { preBaseline: 500, preRevision: 2 });
        assert.deepEqual(ws.renameBaseline('d2', d2), { preBaseline: 6_000, preRevision: 6 });
        assert.deepEqual(ws.renameBaseline('d3', {}), { preBaseline: null, preRevision: null });
    });

    test('only the open copy takes the new name', () => {
        const { ws } = fresh();
        ws.open(saved('d1'));
        ws.renamed('d2', 'Elsewhere');
        assert.equal(ws.design.name, 'Design d1');
        ws.renamed('d1', 'Renamed');
        assert.equal(ws.design.name, 'Renamed');
    });

    test('a fresh rename moves the OPEN design\'s baseline to the revision it committed', () => {
        const { ws } = fresh();
        ws.open(saved('d1', 3, 1_000));
        const live = saved('d1', 4, 4_000);
        assert.equal(ws.renameAdvanced('d1', live, 4), true);
        assert.deepEqual(ws.baseline(), { loadedRevision: 4, loadedUpdatedAt: 4_000, baselineUnknown: false });
    });

    test('a rename with no server stamp or revision keeps what the baseline held', () => {
        const { ws } = fresh();
        ws.open(saved('d1', 3, 1_000));
        assert.equal(ws.renameAdvanced('d1', { updatedAt: null }, undefined), true);
        assert.deepEqual(ws.baseline(), { loadedRevision: 3, loadedUpdatedAt: 1_000, baselineUnknown: false });
    });

    test('a rename of a design no longer open moves nothing', () => {
        const { ws } = fresh();
        ws.open(saved('d2', 6, 6_000));
        assert.equal(ws.renameAdvanced('d1', saved('d1', 4, 4_000), 4), false);
        assert.deepEqual(ws.baseline(), { loadedRevision: 6, loadedUpdatedAt: 6_000, baselineUnknown: false });
    });
});
