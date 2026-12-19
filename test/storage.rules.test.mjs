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
 *   delete: admin only (no request.resource check)
 *   catch-all — everything else, a look-alike folder included: allow read, write: if false
 *
 * The 20 MB cap is proved by BEHAVIOUR, at its boundary in each folder (exactly 20 MiB stored, one
 * byte more refused) — one allocation each, not the "impractical" buffer this suite once assumed, so
 * the cap no longer rests on reading the rules' text.
 */
import { test, describe, before, after } from 'node:test';
import { initializeTestEnvironment, assertFails, assertSucceeds } from '@firebase/rules-unit-testing';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';
import { ref, uploadBytes, getBytes, deleteObject } from 'firebase/storage';
import { nameToEmail } from '../auth-identity.js';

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
/** The shared Calendar PIN session. */
function viewerStorage() {
    return testEnv.authenticatedContext('calendar-viewer', { calendarViewer: true }).storage();
}
/** Authenticated admin (admin custom claim). */
function adminStorage() {
    return testEnv.authenticatedContext('uid_admin', { admin: true }).storage();
}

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
// huddles
// ─────────────────────────────────────────────────────────────────────────────

describe('huddles', () => {
    test('admin can read', async () => {
        await assertSucceeds(getBytes(ref(adminStorage(), 'huddles/seed.pdf')));
    });

    test('a claimless session cannot read (anonymous sign-in, self-registered account)', async () => {
        await assertFails(getBytes(ref(staffStorage(), 'huddles/seed.pdf')));
    });

    test('a named member cannot read — members open a minted URL, never the bucket', async () => {
        await assertFails(getBytes(ref(memberStorage(), 'huddles/seed.pdf')));
    });

    test('the shared calendar viewer cannot read', async () => {
        await assertFails(getBytes(ref(viewerStorage(), 'huddles/seed.pdf')));
    });

    test('unauthenticated cannot read', async () => {
        await assertFails(getBytes(ref(anonStorage(), 'huddles/seed.pdf')));
    });

    test('admin can upload a PDF', async () => {
        await assertSucceeds(
            uploadBytes(ref(adminStorage(), upath('huddles')), PDF_BYTES, { contentType: 'application/pdf' })
        );
    });

    test('admin can upload a DOCX', async () => {
        await assertSucceeds(
            uploadBytes(ref(adminStorage(), upath('huddles')), DOCX_BYTES, { contentType: DOCX_CONTENT_TYPE })
        );
    });

    test('non-admin staff cannot upload', async () => {
        await assertFails(
            uploadBytes(ref(staffStorage(), upath('huddles')), PDF_BYTES, { contentType: 'application/pdf' })
        );
    });

    test('unauthenticated cannot upload', async () => {
        await assertFails(
            uploadBytes(ref(anonStorage(), upath('huddles')), PDF_BYTES, { contentType: 'application/pdf' })
        );
    });

    test('admin cannot upload an unsupported MIME type', async () => {
        await assertFails(
            uploadBytes(ref(adminStorage(), upath('huddles')), TEXT_BYTES, { contentType: 'text/plain' })
        );
    });

    // Admin delete IS allowed (split create/update + delete, mirroring circulars):
    // uploadHuddle() performs browser-side old-file cleanup when replacing a date's
    // file, so the delete must succeed for an authenticated admin session.
    test('admin can delete a huddle file', async () => {
        const p = upath('huddles');
        await seedFile(p);
        await assertSucceeds(deleteObject(ref(adminStorage(), p)));
    });

    test('non-admin staff cannot delete', async () => {
        const p = upath('huddles');
        await seedFile(p);
        await assertFails(deleteObject(ref(staffStorage(), p)));
    });

    test('unauthenticated cannot delete', async () => {
        const p = upath('huddles');
        await seedFile(p);
        await assertFails(deleteObject(ref(anonStorage(), p)));
    });
});

// ─────────────────────────────────────────────────────────────────────────────
// circulars
// ─────────────────────────────────────────────────────────────────────────────

describe('circulars', () => {
    test('admin can read', async () => {
        await assertSucceeds(getBytes(ref(adminStorage(), 'circulars/seed.pdf')));
    });

    test('a claimless session cannot read (anonymous sign-in, self-registered account)', async () => {
        await assertFails(getBytes(ref(staffStorage(), 'circulars/seed.pdf')));
    });

    test('a named member cannot read — members open a minted URL, never the bucket', async () => {
        await assertFails(getBytes(ref(memberStorage(), 'circulars/seed.pdf')));
    });

    test('the shared calendar viewer cannot read', async () => {
        await assertFails(getBytes(ref(viewerStorage(), 'circulars/seed.pdf')));
    });

    test('unauthenticated cannot read', async () => {
        await assertFails(getBytes(ref(anonStorage(), 'circulars/seed.pdf')));
    });

    test('admin can create a PDF', async () => {
        await assertSucceeds(
            uploadBytes(ref(adminStorage(), upath('circulars')), PDF_BYTES, { contentType: 'application/pdf' })
        );
    });

    test('admin can update (overwrite) an existing PDF', async () => {
        const p = upath('circulars');
        await seedFile(p);
        await assertSucceeds(
            uploadBytes(ref(adminStorage(), p), PDF_BYTES, { contentType: 'application/pdf' })
        );
    });

    test('admin can delete a circular', async () => {
        const p = upath('circulars');
        await seedFile(p);
        await assertSucceeds(deleteObject(ref(adminStorage(), p)));
    });

    test('non-admin staff cannot create', async () => {
        await assertFails(
            uploadBytes(ref(staffStorage(), upath('circulars')), PDF_BYTES, { contentType: 'application/pdf' })
        );
    });

    test('unauthenticated cannot create', async () => {
        await assertFails(
            uploadBytes(ref(anonStorage(), upath('circulars')), PDF_BYTES, { contentType: 'application/pdf' })
        );
    });

    test('admin cannot upload a non-PDF MIME type', async () => {
        await assertFails(
            uploadBytes(ref(adminStorage(), upath('circulars')), TEXT_BYTES, { contentType: 'text/plain' })
        );
    });

    test('admin CAN upload a DOCX (Word uploads allowed)', async () => {
        await assertSucceeds(
            uploadBytes(ref(adminStorage(), upath('circulars')), DOCX_BYTES, { contentType: DOCX_CONTENT_TYPE })
        );
    });

    test('non-admin cannot delete', async () => {
        const p = upath('circulars');
        await seedFile(p);
        await assertFails(deleteObject(ref(staffStorage(), p)));
    });

    test('unauthenticated cannot delete', async () => {
        const p = upath('circulars');
        await seedFile(p);
        await assertFails(deleteObject(ref(anonStorage(), p)));
    });
});

// ─────────────────────────────────────────────────────────────────────────────
// newsletters  (identical rules to circulars — duplicate coverage is intentional)
// ─────────────────────────────────────────────────────────────────────────────

describe('newsletters', () => {
    test('admin can read', async () => {
        await assertSucceeds(getBytes(ref(adminStorage(), 'newsletters/seed.pdf')));
    });

    test('a claimless session cannot read (anonymous sign-in, self-registered account)', async () => {
        await assertFails(getBytes(ref(staffStorage(), 'newsletters/seed.pdf')));
    });

    test('a named member cannot read — members open a minted URL, never the bucket', async () => {
        await assertFails(getBytes(ref(memberStorage(), 'newsletters/seed.pdf')));
    });

    test('the shared calendar viewer cannot read', async () => {
        await assertFails(getBytes(ref(viewerStorage(), 'newsletters/seed.pdf')));
    });

    test('unauthenticated cannot read', async () => {
        await assertFails(getBytes(ref(anonStorage(), 'newsletters/seed.pdf')));
    });

    test('admin can create a PDF', async () => {
        await assertSucceeds(
            uploadBytes(ref(adminStorage(), upath('newsletters')), PDF_BYTES, { contentType: 'application/pdf' })
        );
    });

    test('admin can update (overwrite) an existing PDF', async () => {
        const p = upath('newsletters');
        await seedFile(p);
        await assertSucceeds(
            uploadBytes(ref(adminStorage(), p), PDF_BYTES, { contentType: 'application/pdf' })
        );
    });

    test('admin can delete a newsletter', async () => {
        const p = upath('newsletters');
        await seedFile(p);
        await assertSucceeds(deleteObject(ref(adminStorage(), p)));
    });

    test('non-admin staff cannot create', async () => {
        await assertFails(
            uploadBytes(ref(staffStorage(), upath('newsletters')), PDF_BYTES, { contentType: 'application/pdf' })
        );
    });

    test('unauthenticated cannot create', async () => {
        await assertFails(
            uploadBytes(ref(anonStorage(), upath('newsletters')), PDF_BYTES, { contentType: 'application/pdf' })
        );
    });

    test('admin cannot upload a non-PDF MIME type', async () => {
        await assertFails(
            uploadBytes(ref(adminStorage(), upath('newsletters')), TEXT_BYTES, { contentType: 'text/plain' })
        );
    });

    test('admin CAN upload a DOCX (Word uploads allowed)', async () => {
        await assertSucceeds(
            uploadBytes(ref(adminStorage(), upath('newsletters')), DOCX_BYTES, { contentType: DOCX_CONTENT_TYPE })
        );
    });

    test('non-admin cannot delete', async () => {
        const p = upath('newsletters');
        await seedFile(p);
        await assertFails(deleteObject(ref(staffStorage(), p)));
    });

    test('unauthenticated cannot delete', async () => {
        const p = upath('newsletters');
        await seedFile(p);
        await assertFails(deleteObject(ref(anonStorage(), p)));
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

    test('unauthenticated cannot write to an arbitrary path', async () => {
        await assertFails(
            uploadBytes(ref(anonStorage(), 'other/new.pdf'), PDF_BYTES, { contentType: 'application/pdf' })
        );
    });

    test('a folder that only LOOKS like a document folder is refused to the admin', async () => {
        // The document block matches ANY folder and admits only the three `isDocFolder` names, so
        // this is the case that would open if that check were ever loosened to a prefix.
        for (const p of ['huddles-old/x.pdf', 'Huddles/x.pdf', 'circular/x.pdf']) {
            await assertFails(uploadBytes(ref(adminStorage(), p), PDF_BYTES, { contentType: 'application/pdf' }));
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

// ─────────────────────────────────────────────────────────────────────────────
// the documents are the ADMIN's alone — a member and a manager are refused every write
// ─────────────────────────────────────────────────────────────────────────────
// The tests above refuse a claimless token. These refuse the two tokens production DOES issue to
// staff: a member's, and a manager's, who writes leave and shifts on anyone's behalf. An overwrite
// matters most: getDocumentUrl signs whatever object sits at the stored path, so a write here
// would replace the file every member opens.

describe('a member and a manager cannot write any document', () => {
    for (const col of ['huddles', 'circulars', 'newsletters']) {
        for (const [who, storage] of [['a named member', memberStorage], ['a manager', managerStorage]]) {
            test(`${col}: ${who} cannot create`, async () => {
                await assertFails(
                    uploadBytes(ref(storage(), upath(col)), PDF_BYTES, { contentType: 'application/pdf' })
                );
            });

            test(`${col}: ${who} cannot overwrite an existing file`, async () => {
                const p = upath(col);
                await seedFile(p);
                await assertFails(uploadBytes(ref(storage(), p), PDF_BYTES, { contentType: 'application/pdf' }));
            });

            test(`${col}: ${who} cannot delete`, async () => {
                const p = upath(col);
                await seedFile(p);
                await assertFails(deleteObject(ref(storage(), p)));
            });
        }
    }
});
