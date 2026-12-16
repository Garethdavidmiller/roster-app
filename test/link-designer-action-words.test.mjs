// @lane hygiene
/**
 * link-designer-action-words.test.mjs — what the Link Designer's design actions say (link-designer-action-words.js,
 * out of link-designer-app.js on 1 Dec 2026): the save conversation's three questions, the queued and refused lines,
 * and the lines a create, a copy, a delete and the old-length bin leave behind.
 * Run: node scripts/run-tests.mjs test/link-designer-action-words.test.mjs   (part of `npm run test:hygiene`)
 *
 * The inputs are the coordinator's own: the store's conflict (`{ by, at }`, `at` a Firestore timestamp), a deleted
 * document's data or null, the list of saved designs left. Pure, so no DOM; the dialogs' journeys are
 * e2e/link-designer.spec.js's.
 */
import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import {
    QUEUED_SAVE, REFUSED_SAVE, stillMakingLine, madeNotOpenedLine, proposalInPlaceLine, oldLengthBinLine,
    overwriteQuestion, deletedElsewhereQuestion, keepBothQuestion,
    UPDATE_RELOAD_QUESTION, saveCopyQuestion, deleteQuestion, underWayLine, stillSavingLine, notDeletedLine,
    editedWhileDeletedLine, stillOnScreenLine, NOT_SAVED_STILL_HERE, savedButLaterLine, notSavedMovedOnLine,
    queuedRefusedNotOpenLine, nameFirstSavePrompt,
} from '../link-designer-action-words.js';
import { PREVIOUS_LINK_LENGTH } from '../link-designer-design-doc.js';

/** A Firestore-ish timestamp at 14:05. */
const at1405 = { toDate: () => new Date(2026, 10, 30, 14, 5) };

describe('the save conversation\'s questions', () => {
    test('a colleague\'s version is named, with its time, and "Replace" opens on the safe side', () => {
        const q = overwriteQuestion({ by: 'S. Silva', at: at1405 }, 'G. Miller');
        assert.equal(q.title, 'Someone else saved');
        assert.equal(q.message, 'S. Silva saved a different version at 14:05 after you opened this page.\n\nSave anyway and replace their changes?');
        assert.equal(q.confirmLabel, 'Replace');
        assert.equal(q.danger, true);
    });

    test('your OWN name is another tab or device: there is no "them"', () => {
        const q = overwriteQuestion({ by: 'G. Miller', at: at1405 }, 'G. Miller');
        assert.equal(q.title, 'This design changed');
        assert.match(q.message, /^A different version was saved at 14:05 after you opened this page — from another tab or device, or by a rename this page could not confirm with the server\./);
        assert.match(q.message, /replace that version\?$/);
    });

    test('an unreadable time is left out, never "at Invalid Date"', () => {
        for (const at of [null, undefined, {}, { toDate: () => new Date(NaN) }]) {
            assert.equal(overwriteQuestion({ by: 'S. Silva', at }, 'G. Miller').message,
                'S. Silva saved a different version after you opened this page.\n\nSave anyway and replace their changes?');
        }
    });

    test('a design deleted elsewhere: binned names who did it, removed for good says so, and both offer a NEW design', () => {
        const binned = deletedElsewhereQuestion({ deletedBy: ' S. Silva ' });
        assert.equal(binned.message, 'S. Silva deleted this design while you had it open. It is in Recently deleted.\n\nYour version can be saved as a NEW design so your work is not lost.');
        assert.match(deletedElsewhereQuestion({ deletedBy: '' }).message, /^Someone deleted this design/);
        assert.match(deletedElsewhereQuestion(null).message, /^Someone removed this design for good while you had it open\.\n\n/);
        assert.deepEqual([binned.title, binned.confirmLabel, binned.cancelLabel], ['This design was deleted', 'Save mine as new', 'Not now']);
    });

    test('declining "Replace" keeps both, worded like the dialog it answers', () => {
        assert.match(keepBothQuestion({ by: 'S. Silva' }, 'G. Miller').message, /^Their version stays as it is\./);
        assert.match(keepBothQuestion({ by: 'G. Miller' }, 'G. Miller').message, /^That version stays as it is\./);
        assert.match(keepBothQuestion(null, 'G. Miller').message, /^Their version/);
        assert.equal(keepBothQuestion(null, 'G. Miller').confirmLabel, 'Save mine as new');
    });
});

describe('the status lines', () => {
    test('a queued save never says "✓ Saved", nor promises an upload "when you\'re back online"', () => {
        assert.doesNotMatch(QUEUED_SAVE, /✓|Saved\b(?! in this browser)|back online/);
        assert.match(QUEUED_SAVE, /^Saved in this browser/);
        assert.match(REFUSED_SAVE, /^Not saved — the server refused/);
        assert.match(REFUSED_SAVE, /contact the admin\.$/, 'a broken save is the admin\'s, not the manager\'s');
    });

    test('a design made but not opened says why, and says it is only in this browser when it is', () => {
        assert.equal(madeNotOpenedLine({ made: '“Option A”', queued: false, switched: true }),
            '“Option A” is in the list. It was not opened, because another design was opened meanwhile.');
        assert.equal(madeNotOpenedLine({ made: 'The copy “Option B”', queued: true, switched: false }),
            'The copy “Option B” is in the list, saved in this browser — it uploads the next time the Link Designer is open here with a connection. '
            + 'It was not opened, because the open design was edited meanwhile — those edits are still here, not saved.');
        assert.equal(stillMakingLine('Option A'), '“Option A” is still being created — try again once it is in the list.');
    });

    test('a proposal opened in a deleted design\'s place says which saved designs are still saving', () => {
        const o = 'Deleted “Option A”.';
        assert.equal(proposalInPlaceLine(o, []), 'Deleted “Option A”. No saved design is left, so a shortlisted proposal is open.');
        assert.equal(proposalInPlaceLine(o, [{ name: 'Option B' }]), 'Deleted “Option A”. “Option B” is still saving, so a shortlisted proposal is open.');
        assert.equal(proposalInPlaceLine(o, [{ name: 'B' }, { name: 'C' }]), 'Deleted “Option A”. The other designs are still saving, so a shortlisted proposal is open.');
    });

    test('the old-length bin: what moved, else what could not, else nothing', () => {
        assert.deepEqual(oldLengthBinLine(1, 0), { kind: 'ok',
            msg: `1 design drawn for the ${PREVIOUS_LINK_LENGTH}-line link is in Recently deleted — restore from there if you still need it.` });
        // BOTH, when both are true (owner's call, 16 Dec 2026): the failed one reappeared in the list without a word.
        assert.deepEqual(oldLengthBinLine(3, 1), { kind: 'err',
            msg: `3 designs drawn for the ${PREVIOUS_LINK_LENGTH}-line link are in Recently deleted — restore from there if you still need them. 1 could not be moved, so it is still in your list.` });
        assert.deepEqual(oldLengthBinLine(1, 2), { kind: 'err',
            msg: `1 design drawn for the ${PREVIOUS_LINK_LENGTH}-line link is in Recently deleted — restore from there if you still need it. 2 could not be moved, so they are still in your list.` });
        assert.deepEqual(oldLengthBinLine(0, 1), { kind: 'err',
            msg: `A design drawn for the ${PREVIOUS_LINK_LENGTH}-line link could not be moved to Recently deleted, so it is still in your list.` });
        assert.deepEqual(oldLengthBinLine(0, 2), { kind: 'err',
            msg: `2 designs drawn for the ${PREVIOUS_LINK_LENGTH}-line link could not be moved to Recently deleted, so they are still in your list.` });
        assert.deepEqual(oldLengthBinLine(0, 0), { kind: 'ok', msg: '' });
    });
});

// Moved out of link-designer-app.js on 16 Dec 2026 (the shell audit), word for word, so a unit test pins them: the e2e
// suite pinned some, and four had no assertion anywhere.
describe('the coordinator\'s other dialogs and lines', () => {
    test('the update question promises the work is kept, and so must never be followed by "Leave site?"', () => {
        assert.equal(UPDATE_RELOAD_QUESTION.title, 'Update available');
        assert.match(UPDATE_RELOAD_QUESTION.message, /unsaved changes are kept in this browser/);
        assert.equal(UPDATE_RELOAD_QUESTION.confirmLabel, 'Reload');
    });

    test('Save a copy as… says the work goes INTO the copy — never "changes will be lost"', () => {
        const q = saveCopyQuestion('Option A');
        assert.equal(q.message, 'Your unsaved changes will go into the copy, and “Option A” will go back to its last save. Save the copy anyway?');
        assert.doesNotMatch(q.message, /lost/);
        assert.match(saveCopyQuestion('').message, /“this design” will go back/);
        assert.equal(q.danger, undefined, 'it discards nothing, so it is not a danger question');
    });

    test('Delete: with unsaved work it saves first; without, it names the bin and no countdown', () => {
        const dirty = deleteQuestion('Option A', true), clean = deleteQuestion('Option A', false);
        assert.equal(dirty.confirmLabel, 'Save, then delete');
        assert.match(dirty.message, /^“Option A” has unsaved changes\.\n\n/);
        assert.equal(clean.confirmLabel, 'Delete');
        assert.equal(clean.message, 'Delete “Option A”?\n\nIt moves to Recently deleted, where it stays until someone restores it or removes it for good.');
        for (const q of [dirty, clean]) {
            assert.equal(q.danger, true);
            assert.doesNotMatch(q.message, /\bdays?\b|expire|until \d/, 'the bin is permanent: a countdown is a promise');
        }
    });

    test('the lines under way, and the refusals that say what is still on screen', () => {
        assert.equal(underWayLine('create', 'A'), 'Creating “A”…');
        assert.equal(underWayLine('copy', 'A'), 'Saving a copy as “A”…');
        assert.equal(underWayLine('delete', 'A'), 'Deleting “A”…');
        assert.equal(stillSavingLine('A', 'delete'), '“A” is still saving — delete it once its save has finished.');
        assert.equal(stillSavingLine('A', 'open'), '“A” is still saving — open it again once its save has finished.');
        assert.equal(notDeletedLine('A'), 'Couldn’t save “A”, so nothing was deleted.');
        assert.equal(editedWhileDeletedLine('Deleted “A”.'), 'Deleted “A”. What you changed while it was being deleted is still here, not saved — Save keeps it as a new design.');
        assert.equal(stillOnScreenLine('“A” was deleted.'), '“A” was deleted. What is on screen is still here — Save a copy as… keeps it.');
        assert.equal(NOT_SAVED_STILL_HERE, 'Not saved — your changes are still here. Save asks again, and can keep them as a new design.');
    });

    test('a save that landed under later edits says so — and a queued one never with a tick', () => {
        assert.equal(savedButLaterLine(false), '✓ Saved — your later changes are not saved yet');
        assert.equal(savedButLaterLine(true), 'Saved in this browser — your later changes are not saved yet');
        assert.doesNotMatch(savedButLaterLine(true), /✓/);
    });

    test('a save refused after the page moved on, or queued and refused while another design is open', () => {
        assert.equal(notSavedMovedOnLine('A', 'conflict'), '“A” was not saved — it changed elsewhere while saving. Open it to check.');
        assert.equal(notSavedMovedOnLine('A', 'deleted-elsewhere'), '“A” was not saved — it was deleted elsewhere while saving.');
        assert.equal(queuedRefusedNotOpenLine('A'), '“A” was not saved — the server refused the save made in this browser. Open it to save it again.');
        assert.match(queuedRefusedNotOpenLine(undefined), /^A design was not saved/);
    });

    test('a first save asks for the name with the default it is given', () => {
        const p = nameFirstSavePrompt('Option N');
        assert.deepEqual([p.title, p.defaultValue, p.confirmLabel], ['Name this design', 'Option N', 'Save']);
    });
});
