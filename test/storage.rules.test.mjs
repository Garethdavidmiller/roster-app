// @lane rules
/**
 * Firebase Storage security rules integration tests.
 *
 * Run:  npm run test:rules
 *       (firebase emulators:exec starts both the Firestore and Storage emulators,
 *        runs this file alongside firestore.rules.test.mjs, then stops both)
 *
 * Covers storage.rules' one document block, folder by folder (huddles, circulars, newsletters):
 *   read: admin only; create/update: admin + ≤20 MB (inclusive) + PDF or DOCX;
 *   delete: admin only (no request.resource check); the admin claim counts at the account's own roster address only
 *   catch-all — everything else, a look-alike folder included: allow read, write: if false
 *
 * The 20 MB cap is proved by BEHAVIOUR, at its boundary in each folder (exactly 20 MiB stored, one
 * byte more refused) — one allocation each, not the "impractical" buffer this suite once assumed, so
 * the cap no longer rests on reading the rules' text.
 */
import { test, describe, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { initializeTestEnvironment, assertFails, assertSucceeds } from '@firebase/rules-unit-testing';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';
import { ref, uploadBytes, getBytes, deleteObject } from 'firebase/storage';
import { nameToEmail } from '../auth-identity.js';
import { teamMembers } from '../roster-data.js';

// Tests live in test/ but address files from the repository root (moved 24 Nov 2026).
const REPO_ROOT_URL = new URL('../', import.meta.url);

const __dir = fileURLToPath(REPO_ROOT_URL);

// Minimal valid file payloads for upload tests.
const PDF_BYTES  = new Uint8Array([0x25, 0x50, 0x44, 0x46, 0x2D, 0x31, 0x2E, 0x34]); // %PDF-1.4
const DOCX_BYTES = new Uint8Array([0x50, 0x4B, 0x03, 0x04, 0x14, 0x00, 0x00, 0x00]); // PK (ZIP) header
const TEXT_BYTES = new Uint8Array([0x68, 0x65, 0x6C, 0x6C, 0x6F]);                    // "hello"

const DOCX_CONTENT_TYPE = 'application/vnd.openxmlformats-officedocument.wordprocessingml.document';

let testEnv;

before(async () => {
    testEnv = await initializeTestEnvironment({
        projectId: 'demo-myb-roster',
        storage: {
            rules: readFileSync(join(__dir, 'storage.rules'), 'utf8'),
            host:  '127.0.0.1',
            port:  9199,
        },
    });

    // Seed one readable file per secured collection so that permission-denied read
    // tests fail on access (not on "not found"), and likewise for the catch-all test.
    await testEnv.withSecurityRulesDisabled(async (ctx) => {
        const s = ctx.storage();
        await uploadBytes(ref(s, 'huddles/seed.pdf'),     PDF_BYTES, { contentType: 'application/pdf' });
        await uploadBytes(ref(s, 'circulars/seed.pdf'),   PDF_BYTES, { contentType: 'application/pdf' });
        await uploadBytes(ref(s, 'newsletters/seed.pdf'), PDF_BYTES, { contentType: 'application/pdf' });
        await uploadBytes(ref(s, 'other/seed.pdf'),       PDF_BYTES, { contentType: 'application/pdf' });
    });
});

after(async () => {
    await testEnv?.cleanup();
});

// ── Context helpers ───────────────────────────────────────────────────────────

/** Unauthenticated Storage instance. */
function anonStorage() {
    return testEnv.unauthenticatedContext().storage();
}
/** Authenticated staff — no custom claims. */
function staffStorage(uid = 'uid_staff') {
    return testEnv.authenticatedContext(uid).storage();
}
/**
 * The claims a REAL member's token carries, as firestore.rules.test.mjs builds them: the name, the server's
 * `member` stamp, the email that name derives to, and a password sign-in. A test with a bare `{ name }` token
 * tests a token production never issues.
 * @param {string} name @param {Record<string, any>} [extra]
 */
function memberClaims(name, extra = {}) {
    return { name, member: name, email: nameToEmail(name), firebase: { sign_in_provider: 'password' }, ...extra };
}
/** A named member — the ordinary signed-in staff session. */
function memberStorage() {
    return testEnv.authenticatedContext('uid_member', memberClaims('G. Miller')).storage();
}
/** A manager: a named member with the `manager` claim, who writes leave and shifts on anyone's behalf — never documents. */
function managerStorage() {
    return testEnv.authenticatedContext('uid_manager', memberClaims('S. Boyexample', { manager: true })).storage();
}
/** The retired staff PIN's shared session: its claim grants nothing (AUTH_AND_SESSIONS 20). */
function viewerStorage() {
    return testEnv.authenticatedContext('calendar-viewer', { calendarViewer: true }).storage();
}
/** The admin as Set up accounts makes one: a named member with the `admin` claim. */
function adminStorage(name = 'G. Miller') {
    return testEnv.authenticatedContext('uid_admin', memberClaims(name, { admin: true })).storage();
}
/** The admin claim set by hand (RECOVERY_RUNBOOK.md), which names nobody: a roster address is enough. */
function handSetAdminStorage() {
    return testEnv.authenticatedContext('uid_hand_admin', { admin: true, email: 'g.miller@myb-roster.local' }).storage();
}
/** The admin claim at a roster address that is not the one its `member` derives to. */
function mismatchedAdminStorage() {
    return testEnv.authenticatedContext('uid_other_admin', memberClaims('G. Miller', { admin: true, email: 'q.example@myb-roster.local' })).storage();
}
/**
 * The admin claim on an account whose address has LEFT the roster domain (AUTH_AND_SESSIONS 26): no reset,
 * change of tier or leaver step finds that account, so its claim counts for nothing here either.
 */
function movedAdminStorage() {
    return testEnv.authenticatedContext('uid_moved_admin', { admin: true, email: 'g.miller@example.com' }).storage();
}
/** The admin claim on a token with no address at all. */
function addresslessAdminStorage() {
    return testEnv.authenticatedContext('uid_bare_admin', { admin: true }).storage();
}

/** `assertFails`, naming WHO got through: it takes no message of its own, so a label passed to it is dropped and one failure
 *  among eight sessions reads the same as any other. @param {Promise<any>} attempt @param {string} what */
const refused = (attempt, what) => assertFails(attempt).catch(err => { throw new Error(`${what}: ${err.message}`); });

// ── Unique upload paths (avoid cross-test write interference) ─────────────────

let _seq = 0;
function upath(col) { return `${col}/file_${++_seq}.pdf`; }

// ── Seed helper — used inside delete tests to ensure the target file exists. ──

async function seedFile(path) {
    await testEnv.withSecurityRulesDisabled(async (ctx) => {
        await uploadBytes(ref(ctx.storage(), path), PDF_BYTES, { contentType: 'application/pdf' });
    });
}

// ─────────────────────────────────────────────────────────────────────────────
// huddles, circulars, newsletters — ONE block (`match /{folder}/{fileName}`, `isDocFolder`), driven per folder
// ─────────────────────────────────────────────────────────────────────────────
// Three identical describes until 21 Dec 2026. The refusals name every token production issues to staff — a
// member's, and a manager's, who writes leave and shifts on anyone's behalf — beside a claimless session and
// none: an OVERWRITE matters most, since getDocumentUrl signs whatever object sits at the stored path, so a
// write here would replace the file every member opens.

describe('huddles / circulars / newsletters', () => {
    const OTHERS = /** @type {const} */ ([['a claimless session (anonymous sign-in, self-registered account)', staffStorage],
        ['a named member', memberStorage], ['a manager', managerStorage], ['the retired staff PIN\'s session', viewerStorage],
        // The address half of `isAdmin()`: until the test audit of Dec 2026 only its TEXT was held
        // (storage-rules-static.test.mjs), and deleting the clause left every case in this file green.
        ['an admin claim at an address outside the roster domain', movedAdminStorage],
        ['an admin claim with no address', addresslessAdminStorage],
        ['an admin claim at another member\'s address', mismatchedAdminStorage],
        ['no session', anonStorage]]);
    const pdf = (/** @type {any} */ storage, /** @type {string} */ p) => uploadBytes(ref(storage, p), PDF_BYTES, { contentType: 'application/pdf' });

    for (const col of ['huddles', 'circulars', 'newsletters']) {
        test(`${col}: the admin alone reads — members open a minted URL, never the bucket`, async () => {
            await assertSucceeds(getBytes(ref(adminStorage(), `${col}/seed.pdf`)));
            for (const [who, storage] of OTHERS) await refused(getBytes(ref(storage(), `${col}/seed.pdf`)), who);
        });

        test(`${col}: the admin uploads a PDF or a DOCX and overwrites a file; nothing else, and nobody else`, async () => {
            await assertSucceeds(pdf(adminStorage(), upath(col)));
            await assertSucceeds(uploadBytes(ref(adminStorage(), upath(col)), DOCX_BYTES, { contentType: DOCX_CONTENT_TYPE }));
            const p = upath(col);
            await seedFile(p);
            await assertSucceeds(pdf(adminStorage(), p));
            await refused(uploadBytes(ref(adminStorage(), upath(col)), TEXT_BYTES, { contentType: 'text/plain' }), 'text/plain');
            for (const [who, storage] of OTHERS) {
                await refused(pdf(storage(), upath(col)), `${who} created`);
                await refused(pdf(storage(), p), `${who} overwrote`);
            }
        });

        // Admin delete IS allowed: the upload clears the file a re-upload replaced, and the six-month prune
        // runs, from the admin's browser session.
        test(`${col}: the admin alone deletes`, async () => {
            for (const [who, storage] of OTHERS) {
                const p = upath(col);
                await seedFile(p);
                await refused(deleteObject(ref(storage(), p)), who);
            }
            const p = upath(col);
            await seedFile(p);
            await assertSucceeds(deleteObject(ref(adminStorage(), p)));
        });
    }
});

// The other direction, a LOCKOUT: the address rule must admit the real admin whoever holds the claim. Every name is
// tried, because the rules work the address out from the name themselves.
describe('the real admin is never locked out', () => {
    test('an admin claim set by hand, naming nobody, still reads, uploads and deletes', async () => {
        const p = upath('circulars');
        await assertSucceeds(uploadBytes(ref(handSetAdminStorage(), p), PDF_BYTES, { contentType: 'application/pdf' }));
        await assertSucceeds(getBytes(ref(handSetAdminStorage(), p)));
        await assertSucceeds(deleteObject(ref(handSetAdminStorage(), p)));
    });
    test('every name on the roster, and letters outside A–Z, would be recognised as admin at its own address', async () => {
        const names = [...teamMembers.map(m => m.name), 'C. Frexample-Chexample', 'İ. Test', '\u212A. Test', 'A. İnce', 'A. \u212Aay', 'A. Éclair'];
        assert.ok(names.length > 40, `expected the whole roster, got ${names.length} names`);
        for (const name of names) {
            await assertSucceeds(getBytes(ref(adminStorage(name), 'huddles/seed.pdf')))
                .catch(err => { throw new Error(`${name} (${nameToEmail(name)}) is locked out: ${err.message}`); });
        }
    });
});

// ─────────────────────────────────────────────────────────────────────────────
// catch-all — paths outside the three named collections are denied entirely
// ─────────────────────────────────────────────────────────────────────────────

describe('catch-all', () => {
    test('authenticated staff cannot read an arbitrary path', async () => {
        // 'other/seed.pdf' was seeded via withSecurityRulesDisabled in before().
        await assertFails(getBytes(ref(staffStorage(), 'other/seed.pdf')));
    });

    test('admin cannot read an arbitrary path', async () => {
        await assertFails(getBytes(ref(adminStorage(), 'other/seed.pdf')));
    });

    test('admin cannot write to an arbitrary path', async () => {
        await assertFails(
            uploadBytes(ref(adminStorage(), 'other/new.pdf'), PDF_BYTES, { contentType: 'application/pdf' })
        );
    });

    test('admin cannot delete from an arbitrary path', async () => {
        // The delete rule's own `isDocFolder`: the read and the write had a case here and the delete had
        // none, so dropping the folder check from it left this file green (test audit, Dec 2026).
        for (const p of ['other/delete-me.pdf', 'huddles-old/delete-me.pdf']) {
            await seedFile(p);
            await refused(deleteObject(ref(adminStorage(), p)), p);
        }
    });

    test('unauthenticated cannot write to an arbitrary path', async () => {
        await assertFails(
            uploadBytes(ref(anonStorage(), 'other/new.pdf'), PDF_BYTES, { contentType: 'application/pdf' })
        );
    });

    test('a folder that only LOOKS like a document folder is refused to the admin', async () => {
        // The document block matches ANY folder and admits only the three `isDocFolder` names, so
        // this is the case that would open if that check were ever loosened to a prefix.
        for (const p of ['huddles-old/x.pdf', 'Huddles/x.pdf', 'circular/x.pdf']) {
            await refused(uploadBytes(ref(adminStorage(), p), PDF_BYTES, { contentType: 'application/pdf' }), p);
        }
    });
});

// ─────────────────────────────────────────────────────────────────────────────
// the 20 MB cap, at its boundary — exactly 20 MiB is stored, one byte more is refused
// ─────────────────────────────────────────────────────────────────────────────
// Inclusive, as the client (`> MAX_UPLOAD_BYTES` refuses) and ingestHuddle (`> MAX_FILE_BYTES`) are:
// upload-cap-parity.test.mjs holds the three numbers equal; this proves the rule's own behaviour.

describe('the 20 MB cap', () => {
    const CAP = 20 * 1024 * 1024;
    for (const col of ['huddles', 'circulars', 'newsletters']) {
        test(`${col}: exactly 20 MiB is accepted, 20 MiB and one byte is refused`, async () => {
            await assertSucceeds(uploadBytes(ref(adminStorage(), upath(col)), new Uint8Array(CAP), { contentType: 'application/pdf' }));
            await assertFails(uploadBytes(ref(adminStorage(), upath(col)), new Uint8Array(CAP + 1), { contentType: 'application/pdf' }));
        });
    }
});
