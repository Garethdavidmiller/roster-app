// @lane hygiene
/**
 * upload-commit.test.mjs — the ambiguous-commit verdict (v21.86), organised by what each wrong one COSTS:
 *   · `retry` when another upload is live, or when we cannot SEE (that is `ambiguous`) → somebody else's file reference is
 *     overwritten, and the object ours points at may already be gone: a live document whose button 404s, reported as saved.
 *   · `committed` when nothing committed → the file is in Storage and NOTHING points at it: silent, and missing for the day.
 *   · `superseded` when nothing superseded us → an upload refused for no reason, and the admin tries again.
 */
import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import { resolveUploadCommit } from '../upload-commit.js';

const OURS = 'circulars/2026-08-27-aaa111.pdf';
const OLD  = 'circulars/2026-08-27-old000.pdf';
const THEIRS = 'circulars/2026-08-27-bbb222.pdf';
const at = (o) => resolveUploadCommit({ ourPath: OURS, oldPath: OLD, livePath: null, readable: true, ...o });

describe('never overwrite an upload that superseded ours', () => {
    test('a live path belonging to someone else is SUPERSEDED', () => {
        // The audit's interleaving, at the moment it is decidable: B committed and cleaned up our
        // predecessor while our first write was in doubt.
        assert.equal(at({ livePath: THEIRS }), 'superseded');
    });

    test('and that holds when there was no document to begin with', () => {
        // Two admins uploading the first file for a date. `oldPath` is null for both, so a live
        // path that is not ours can only have arrived after we started.
        assert.equal(resolveUploadCommit({ ourPath: OURS, oldPath: null, livePath: THEIRS, readable: true }),
            'superseded');
    });
});

describe('never write again when our own write already landed', () => {
    test('even if the document did not exist before', () => {
        assert.equal(resolveUploadCommit({ ourPath: OURS, oldPath: null, livePath: OURS, readable: true }),
            'committed');
    });
});

describe('retry only when the state genuinely has not moved', () => {
    test('the previous path still live means nothing of ours committed', () => {
        assert.equal(at({ livePath: OLD }), 'retry');
    });

    test('no document at all means nothing of ours committed', () => {
        assert.equal(at({ livePath: null }), 'retry');
    });

});

describe('uncertainty is not permission to write', () => {
    test('an UNREADABLE state is AMBIGUOUS — never retry', () => {
        // Asserted for every live state, and the point is now the opposite of what it was: under an
        // unreadable read `livePath` is not evidence, it is whatever the caller happened to hold. A
        // rule that consulted it would be right by luck on two of these four and wrong on the two
        // that matter. So the read failure decides, alone — and with it the whole rule: `retry`, the only
        // verdict that WRITES (and so the one that can cost a colleague their file), requires `readable`.
        for (const livePath of [null, OLD, OURS, THEIRS]) {
            assert.equal(resolveUploadCommit({ ourPath: OURS, oldPath: OLD, livePath, readable: false }),
                'ambiguous', `unreadable with live=${livePath}`);
        }
    });
});

test('the verdict never depends on path ORDERING or timestamps', () => {
    // A tempting "is theirs newer than ours?" rule would need a clock both writers agree on, and
    // the versioned paths carry a client-generated id — deliberately not a sortable one. Identity
    // is the only comparison this rule may make, so a path that merely SORTS after ours but equals
    // it must still read as committed.
    assert.equal(resolveUploadCommit({ ourPath: 'z/zzz.pdf', oldPath: 'a/aaa.pdf', livePath: 'z/zzz.pdf', readable: true }),
        'committed');
    assert.equal(resolveUploadCommit({ ourPath: 'z/zzz.pdf', oldPath: 'a/aaa.pdf', livePath: 'm/mmm.pdf', readable: true }),
        'superseded');
});
