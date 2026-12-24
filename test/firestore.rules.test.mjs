// @lane rules
/**
 * Firestore security rules integration tests.
 *
 * Run:  npm run test:rules
 *       (firebase emulators:exec starts the Firestore emulator, runs these tests, stops it)
 *
 * Covers every top-level collection in firestore.rules — overrides, huddles, circulars,
 * newsletters, linkDesigns, linkTargetSets, staffContact, passwordStatus, resetRequests,
 * clientErrors, errorLogNotice, oneOffPushes, alUploads, leaveMoves, alAllowances, pushSubscriptions and
 * analytics — and two stores no rule matches any more: `viewerAttempts`, the retired staff PIN's
 * throttle, and `overtimeWindows`, the archived Overtime page's (its data deleted 19 Dec 2026). The rules file is the authority, and a new collection there needs its own
 * describe here.
 *
 * Each collection tests: auth boundaries, field validation, enum/format guards.
 */
import { test, describe, before, after, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { initializeTestEnvironment, assertFails, assertSucceeds } from '@firebase/rules-unit-testing';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';
import { nameToEmail } from '../auth-identity.js';
import { buildOverrideWrite } from '../override-utils.js';
import { manualOverrideId } from '../override-id.js';
import { planUndo } from '../al-leave-log.js';
import { teamMembers } from '../roster-member-data.js';
import { buildAnalyticsClient } from '../analytics-client.js';
import { APP_VERSION } from '../roster-data.js';
import { monthKey, dayKey } from '../usage-stats.js';
import { buildDocumentClient } from '../documents-client.js';
import { resolveUploadCommit } from '../upload-commit.js';
import { isDocxUpload, uploadMimeType, legacyDocPath, versionedDocPath } from '../storage-utils.js';
import {
    setDoc, getDoc, getDocFromServer, addDoc, deleteDoc, updateDoc, getDocs,
    collection, doc, serverTimestamp, increment, Timestamp,
    query, where, limit, deleteField, FieldPath, orderBy, onSnapshot, runTransaction,
} from 'firebase/firestore';

// Tests live in test/ but address files from the repository root (moved 24 Nov 2026).
const REPO_ROOT_URL = new URL('../', import.meta.url);

const __dir = fileURLToPath(REPO_ROOT_URL);

let testEnv;

before(async () => {
    testEnv = await initializeTestEnvironment({
        projectId: 'demo-myb-roster',
        firestore: {
            rules: readFileSync(join(__dir, 'firestore.rules'), 'utf8'),
        },
    });
});

after(async () => {
    await testEnv?.cleanup();
});

// ── Context helpers ───────────────────────────────────────────────────────────

/** Unauthenticated Firestore instance. */
function anonDb()                      { return testEnv.unauthenticatedContext().firestore(); }
/** Authenticated staff — no custom claims. */
function staffDb(uid = 'uid_staff')    { return testEnv.authenticatedContext(uid).firestore(); }
/** A token from the ANONYMOUS provider, which is still enabled on the project: anybody holding the
 *  public web API key can mint one. `staffDb` models a claim-less session in general; this is the
 *  exact shape that provider issues. */
function anonymousSessionDb(uid = 'uid_anon') {
    return testEnv.authenticatedContext(uid, { firebase: { sign_in_provider: 'anonymous' } }).firestore();
}
/** Authenticated admin (admin custom claim). */
function adminDb()                     { return testEnv.authenticatedContext('uid_admin', { admin: true, email: 'g.miller@myb-roster.local' }).firestore(); }
/**
 * The claims a REAL member's token carries (v24.23, v24.27). A `name` is believed only when the
 * session signed in with a password, its email is the one that name derives to, AND the server has
 * stamped `member` with that name — see the header of the
 * member helpers in firestore.rules. Every member-shaped context in this file goes through this, so
 * a test that forgot the binding would be testing a token production never issues.
 * @param {string} name @param {Record<string, any>} [extra]
 */
function memberClaims(name, extra = {}) {
    // Signed in now, as a real token says; the library's own `auth_time` default is 0, which every reset outranks.
    const auth_time = Math.floor(Date.now() / 1000);
    return { name, member: name, email: nameToEmail(name), firebase: { sign_in_provider: 'password' }, auth_time, ...extra };
}
/** A real member — the identity the telemetry and device collections ask for since v24.56. */
function memberDb(uid = 'uid_staff') { return namedDb('S. Boyexample', uid); }
function namedDb(name, uid = 'uid_n')  { return testEnv.authenticatedContext(uid, memberClaims(name)).firestore(); }
/** Authenticated manager (manager + name claims) — writes overrides on behalf of any member (B2). */
function managerDb(name, uid = 'uid_mgr') { return testEnv.authenticatedContext(uid, memberClaims(name, { manager: true })).firestore(); }
/** Authenticated links designer (linksDesigner + name claims) — writes linkDesigns (H2). */
function designerDb(name = 'S. Siexample', uid = 'uid_designer') { return testEnv.authenticatedContext(uid, memberClaims(name, { linksDesigner: true })).firestore(); }
/** A LEFTOVER staff-PIN session (v20.12; the PIN retired 23 Nov 2026). The token its custom-token
 *  sign-in carries: exactly one claim, `calendarViewer`, and no `name`. It was a CAPABILITY that could
 *  read the Calendar; since the PIN's server release it grants NOTHING, and a device may still hold one
 *  until the owner deletes the account. Modelled with the real uid so a rule that ever keyed on the
 *  uid rather than the claim would be caught here too. */
function viewerDb() { return testEnv.authenticatedContext('calendar-viewer', { calendarViewer: true, firebase: { sign_in_provider: 'custom' } }).firestore(); }

// ── Data builders ─────────────────────────────────────────────────────────────

const VALID_OVERRIDE = () => ({
    date: '2026-06-25', memberName: 'G. Miller',
    type: 'annual_leave', value: 'AL', note: '', source: 'manual',
    createdAt: serverTimestamp(),
});

const VALID_HUDDLE = (date = '2026-06-25') => ({
    date,
    storageUrl: 'https://storage.example.com/huddle.pdf',
    storagePath: `huddles/${date}-abc123.pdf`,
    // Short form — matches what uploadHuddle() actually writes (not a MIME type).
    fileType: 'pdf',
    uploadedAt: serverTimestamp(), uploadedBy: 'G. Miller',
});

const VALID_CONTACT = (memberName) => ({
    memberName,
    workEmail: 'test@chilternrailways.co.uk',
    updatedAt: serverTimestamp(),
});

const VALID_ERROR = () => ({
    memberName: 'G. Miller', page: 'admin.html',
    message: 'TypeError', stack: 'at foo (bar.js:1)',
    appVersion: '13.93', userAgent: 'Mozilla/5.0',
    timestamp: serverTimestamp(), resolved: false,
});

const VALID_CIRCULAR = (date = '2026-06-25') => ({
    date, storageUrl: 'https://storage.example.com/doc.pdf',
    fileType: 'pdf', uploadedAt: serverTimestamp(), uploadedBy: 'G. Miller',
});

const VALID_SUB = () => ({
    endpoint: 'https://fcm.googleapis.com/push/APA91b',
    keys: { p256dh: 'abc123', auth: 'xyz789' },
    subscribedAt: serverTimestamp(),
});

// ── Unique IDs (avoid cross-test interference) ────────────────────────────────
let _seq = 0;
function uid() { return `doc_${++_seq}`; }
// A document record's id IS its date (firestore.rules → docUploadOk, v29.75), so each case writes a day of its own.
let _daySeq = 0;
function dayId() { return new Date(Date.UTC(2030, 0, 1) + (++_daySeq) * 86_400_000).toISOString().slice(0, 10); }
/**
 * A fresh day's document and its record, dated as its id: `setDoc(...dayDoc(db, 'huddles', VALID_HUDDLE, { … }))`.
 * @param {any} db @param {string} coll @param {(date: string) => Record<string, unknown>} make @param {Record<string, unknown>} [extra]
 * @returns {[any, Record<string, unknown>]}
 */
function dayDoc(db, coll, make, extra = {}) { const day = dayId(); return [doc(db, coll, day), { ...make(day), ...extra }]; }
/** `assertFails`, naming the case that got through — it takes no message of its own.
 *  @param {Promise<any>} pr @param {string} what */
async function mustRefuse(pr, what) {
    try { await assertFails(pr); } catch (e) { throw new Error(`${what}: ${e instanceof Error ? e.message : e}`, { cause: e }); }
}
/** An id that no run has written — for a document that must NOT exist. `uid()` restarts at doc_1 in
 *  every process, so against an emulator that outlived an earlier run its id may already be taken,
 *  and an "already gone" case would quietly test a document that is there. */
function goneId() { return `gone_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 10)}`; }

// ── The REAL client writers (test audit, 7 Nov 2026) ──────────────────────────
// Most cases in this file write a literal, so a field a client writer gained would pass all of them
// and be refused in production. The telemetry writers SWALLOW that refusal by design, so the Error
// Log and the Usage card would simply stop changing. These helpers let a test drive the real writer
// against the emulator and still await the write the writer itself never reports.

/** Wrap one SDK write so every promise it returns is kept for the test to await. */
const recording = (/** @type {Function} */ fn, /** @type {Promise<unknown>[]} */ into) =>
    (/** @type {any[]} */ ...a) => { const p = fn(...a); into.push(p); return p; };

/** The real analytics-client.js on a test identity's Firestore, with the real SDK. */
function realAnalyticsClient(/** @type {any} */ db, /** @type {Record<string, Function>} */ swap = {}) {
    return buildAnalyticsClient({
        db,
        collections: { clientErrors: 'clientErrors', analytics: 'analytics' },
        fs: {
            doc, getDoc, getDocs, setDoc, addDoc, deleteDoc, updateDoc, collection, query, where, limit,
            serverTimestamp, increment, deleteField, FieldPath, ...swap,
        },
        writeWithClaimRetry: (/** @type {any} */ fn) => fn(),
        appVersion: APP_VERSION,
    });
}

/** The real documents-client.js upload engine on a test identity's Firestore, with the real SDK.
 *  Storage is not what these rules judge, so it is a stand-in that keeps nothing and hands back a
 *  URL; the Firestore write the engine builds is the real one. `swap` replaces Storage calls or path
 *  helpers, so a test can fix the upload's path and play an interleaving between the file and the record. */
function realDocumentClient(/** @type {any} */ db, /** @type {{ storage?: Record<string, any>, utils?: Record<string, any> }} */ swap = {}) {
    return buildDocumentClient({
        db,
        collections: { huddles: 'huddles', circulars: 'circulars', newsletters: 'newsletters' },
        fs: { doc, getDoc, getDocFromServer, setDoc, collection, query, where, orderBy, limit, getDocs, onSnapshot, runTransaction, serverTimestamp },
        getStorageSdk: async () => ({
            storage: {},
            ref: (/** @type {any} */ _s, /** @type {string} */ fullPath) => ({ fullPath }),
            uploadBytes: async () => {},
            getDownloadURL: async (/** @type {any} */ r) => `https://storage.example.com/${r.fullPath}`,
            deleteObject: async () => {},
            ...swap.storage,
        }),
        uploadBytesWithClaimRetry: (/** @type {any} */ upload, /** @type {any} */ ref, /** @type {any} */ body, /** @type {any} */ meta) => upload(ref, body, meta),
        utils: { isDocxUpload, uploadMimeType, legacyDocPath, versionedDocPath, ...swap.utils },
        resolveUploadCommit,
        pruneOldDocs: async () => {},
    });
}

// ─────────────────────────────────────────────────────────────────────────────
// overrides
// ─────────────────────────────────────────────────────────────────────────────

describe('overrides', () => {
    // ── READ (v20.12): a real member or the admin. Nobody else — since the staff PIN's server
    // release, not a leftover PIN session either. ─────────────────────────────────────────────
    //
    // This collection was `allow read;` — no auth at all — until v20.12. These four tests are the
    // proof that the door is shut, and the anonymous one is the substance of it: the Calendar used
    // to sign every visitor in anonymously, so a rule written as `request.auth != null` would look
    // closed and admit exactly the people it was meant to exclude (the trap linkDesigns fell into
    // until v19.39).
    // (From v20.16 an `allow read;` HOLD line kept the collection public while the client that
    // satisfies this rule soaked; it was removed, and these tests flipped to refusals, on 26 Aug 2026.)

    test('UNAUTHENTICATED cannot read the collection', async () => {
        await assertFails(getDocs(collection(anonDb(), 'overrides')));
    });

    test('UNAUTHENTICATED cannot read a specific document', async () => {
        await assertFails(getDoc(doc(anonDb(), 'overrides', uid())));
    });

    test('ANONYMOUS auth cannot read — a session with no claims grants nothing', async () => {
        await assertFails(getDocs(collection(staffDb(), 'overrides')));
        await assertFails(getDoc(doc(staffDb(), 'overrides', uid())));
    });

    test('a NAMED member can read', async () => {
        await assertSucceeds(getDocs(collection(namedDb('G. Miller'), 'overrides')));
    });

    test('a leftover STAFF-PIN session cannot read (the PIN\'s server release)', async () => {
        // It read the whole collection until the release; it is now a stranger here, by its claim and
        // by its uid alike.
        await assertFails(getDocs(collection(viewerDb(), 'overrides')));
        await assertFails(getDoc(doc(viewerDb(), 'overrides', uid())));
    });

    test('an ADMIN can read', async () => {
        await assertSucceeds(getDocs(collection(adminDb(), 'overrides')));
    });

    test('anon cannot create', async () => {
        await assertFails(setDoc(doc(anonDb(), 'overrides', uid()), VALID_OVERRIDE()));
    });

    test('auth can create a valid override', async () => {
        await assertSucceeds(setDoc(doc(namedDb('G. Miller'), 'overrides', uid()), VALID_OVERRIDE()));
    });

    test('auth can create with all valid type+value combinations', async () => {
        // These mirror the real client write contract — TYPES[*].fixedValue in
        // admin-overrides.js (spare_shift→SPARE, annual_leave→AL, correction→RD,
        // sick→SICK) and the plain HH:MM-HH:MM range that operations-roster-upload.js
        // writes for the timed types. Do NOT model spare_shift as a time range:
        // the app never writes that, and doing so masked a rule/app mismatch.
        const TYPE_VALUE_MAP = {
            spare_shift:  'SPARE',
            shift:        '14:30-22:30',
            rdw:          '22:00-06:00',
            annual_leave: 'AL',
            correction:   'RD',
            sick:         'SICK',
            other:        'TRG',
        };
        for (const [type, value] of Object.entries(TYPE_VALUE_MAP)) {
            await assertSucceeds(
                setDoc(doc(namedDb('G. Miller'), 'overrides', uid()), { ...VALID_OVERRIDE(), type, value })
            );
        }
    });

    test('auth cannot create a spare_shift with a time-range value (must be SPARE)', async () => {
        await assertFails(
            setDoc(doc(namedDb('G. Miller'), 'overrides', uid()), { ...VALID_OVERRIDE(), type: 'spare_shift', value: '06:30-14:30' })
        );
    });

    test('auth cannot create a correction with a non-RD value (e.g. OFF)', async () => {
        await assertFails(
            setDoc(doc(namedDb('G. Miller'), 'overrides', uid()), { ...VALID_OVERRIDE(), type: 'correction', value: 'OFF' })
        );
    });

    test('auth cannot create with mismatched type and value (shift type needs HH:MM-HH:MM)', async () => {
        await assertFails(
            setDoc(doc(namedDb('G. Miller'), 'overrides', uid()), { ...VALID_OVERRIDE(), type: 'shift', value: 'AL' })
        );
    });

    test('auth cannot create with mismatched type and value (annual_leave needs AL)', async () => {
        await assertFails(
            setDoc(doc(namedDb('G. Miller'), 'overrides', uid()), { ...VALID_OVERRIDE(), type: 'annual_leave', value: '09:00-17:00' })
        );
    });

    // EVERY PAIR, not a sample: each type takes its own value and no other type's. A sick day is the one that matters
    // most — its value is the fixed word, so no reason for an absence can ever be stored in its place.
    test('each type takes its own value alone — every other type\'s value, and a reason, is refused', async () => {
        const OWN = { spare_shift: ['SPARE'], shift: ['14:30-22:30'], rdw: ['14:30-22:30'], annual_leave: ['AL'], correction: ['RD'], sick: ['SICK'], other: ['TRG'] };
        const values = [...new Set(Object.values(OWN).flat()), 'flu'];
        for (const [type, own] of Object.entries(OWN)) {
            for (const value of values.filter(v => !own.includes(v))) {
                await mustRefuse(setDoc(doc(namedDb('G. Miller'), 'overrides', uid()), { ...VALID_OVERRIDE(), type, value }), `${type} = ${value}`);
            }
        }
    });

    test('auth cannot create with malformed time value for shift type', async () => {
        await assertFails(
            setDoc(doc(namedDb('G. Miller'), 'overrides', uid()), { ...VALID_OVERRIDE(), type: 'shift', value: 'garbage' })
        );
    });

    test('auth cannot create with invalid type', async () => {
        await assertFails(
            setDoc(doc(namedDb('G. Miller'), 'overrides', uid()), { ...VALID_OVERRIDE(), type: 'overtime' })
        );
    });

    // ── training value grammar (OTHER_DAYS.md): FLAVOUR [" RDW"] [" HH:MM-HH:MM"] ──

    test('training accepts every grammar form (flavours, RDW marker, actual times)', async () => {
        for (const value of ['TRG', 'IND', 'ASSESS', 'TEAM', 'UNION', 'MEET', 'TRG RDW', 'ASSESS RDW', 'TEAM RDW',
                             'UNION RDW', 'MEET RDW', 'IND 08:00-16:00', 'MEET 09:00-10:00', 'TRG RDW 08:00-16:00']) {
            await assertSucceeds(
                setDoc(doc(namedDb('G. Miller'), 'overrides', uid()), { ...VALID_OVERRIDE(), type: 'other', value })
            );
        }
    });

    test('training rejects a bare time value (flavour is mandatory)', async () => {
        await assertFails(
            setDoc(doc(namedDb('G. Miller'), 'overrides', uid()), { ...VALID_OVERRIDE(), type: 'other', value: '06:00-12:00' })
        );
    });

    test('training rejects malformed grammar and impossible times', async () => {
        for (const value of ['TRAINING', 'TRG BAD', 'ASS', 'TRG 25:00-30:00', 'RDW TRG', 'TRG RDW extra']) {
            await assertFails(
                setDoc(doc(namedDb('G. Miller'), 'overrides', uid()), { ...VALID_OVERRIDE(), type: 'other', value })
            );
        }
    });

    test('a training value on a NON-training type is rejected (shift needs a time)', async () => {
        await assertFails(
            setDoc(doc(namedDb('G. Miller'), 'overrides', uid()), { ...VALID_OVERRIDE(), type: 'shift', value: 'TRG' })
        );
    });

    test('auth cannot create with invalid source', async () => {
        await assertFails(
            setDoc(doc(namedDb('G. Miller'), 'overrides', uid()), { ...VALID_OVERRIDE(), source: 'unknown' })
        );
    });

    test('auth cannot create with date wrong length (not 10 chars)', async () => {
        await assertFails(
            setDoc(doc(namedDb('G. Miller'), 'overrides', uid()), { ...VALID_OVERRIDE(), date: '2026-6-5' })
        );
    });

    test('auth cannot create with missing required field', async () => {
        const { note: _n, ...missing } = VALID_OVERRIDE();
        await assertFails(setDoc(doc(namedDb('G. Miller'), 'overrides', uid()), missing));
    });

    test('auth can create with changedBy (manual / AL / sick path)', async () => {
        await assertSucceeds(
            setDoc(doc(namedDb('G. Miller'), 'overrides', uid()), { ...VALID_OVERRIDE(), changedBy: 'G. Miller' })
        );
    });

    test('auth cannot create with an unknown extra field (hasOnly)', async () => {
        await assertFails(
            setDoc(doc(namedDb('G. Miller'), 'overrides', uid()), { ...VALID_OVERRIDE(), injected: 'x' })
        );
    });

    test('auth cannot create with changedBy of the wrong type', async () => {
        await assertFails(
            setDoc(doc(namedDb('G. Miller'), 'overrides', uid()), { ...VALID_OVERRIDE(), changedBy: 123 })
        );
    });

    test('auth cannot create with a 10-char but malformed date', async () => {
        await assertFails(
            setDoc(doc(namedDb('G. Miller'), 'overrides', uid()), { ...VALID_OVERRIDE(), date: '2026/06/25' })
        );
    });

    test('auth cannot create a shift with an impossible time (99:99)', async () => {
        await assertFails(
            setDoc(doc(namedDb('G. Miller'), 'overrides', uid()), { ...VALID_OVERRIDE(), type: 'shift', value: '99:99-10:00' })
        );
    });

    test('auth can create a shift with a valid bounded time (overnight)', async () => {
        await assertSucceeds(
            setDoc(doc(namedDb('G. Miller'), 'overrides', uid()), { ...VALID_OVERRIDE(), type: 'shift', value: '23:00-05:30' })
        );
    });

    test('auth cannot create with note over 499 chars', async () => {
        await assertFails(
            setDoc(doc(namedDb('G. Miller'), 'overrides', uid()), { ...VALID_OVERRIDE(), note: 'x'.repeat(500) })
        );
        // A list has a size as well, so only the type check refuses it.
        await assertFails(setDoc(doc(namedDb('G. Miller'), 'overrides', uid()), { ...VALID_OVERRIDE(), note: ['x'] }));
    });

    // As the ADMIN: a member writing '' is refused for not being that member, whatever the name check says.
    test('nobody can create with an empty memberName, the admin included', async () => {
        await assertFails(setDoc(doc(adminDb(), 'overrides', uid()), { ...VALID_OVERRIDE(), memberName: '' }));
        await assertFails(setDoc(doc(adminDb(), 'overrides', uid()), { ...VALID_OVERRIDE(), memberName: ['G. Miller'] }));   // a list has a size too
        await assertFails(setDoc(doc(namedDb('G. Miller'), 'overrides', uid()), { ...VALID_OVERRIDE(), memberName: '' }));
    });

    test('auth cannot create with empty value string', async () => {
        await assertFails(
            setDoc(doc(namedDb('G. Miller'), 'overrides', uid()), { ...VALID_OVERRIDE(), value: '' })
        );
    });

    test('auth can delete', async () => {
        const id = uid();
        await setDoc(doc(namedDb('G. Miller'), 'overrides', id), VALID_OVERRIDE());
        await assertSucceeds(deleteDoc(doc(namedDb('G. Miller'), 'overrides', id)));
    });

    test('anon cannot delete', async () => {
        const id = uid();
        await setDoc(doc(namedDb('G. Miller'), 'overrides', id), VALID_OVERRIDE());
        await assertFails(deleteDoc(doc(anonDb(), 'overrides', id)));
    });

    // ── B2 date hardening: shape was validated but not real month/day ranges ──
    test('auth cannot create with impossible month (2026-13-01)', async () => {
        await assertFails(setDoc(doc(namedDb('G. Miller'), 'overrides', uid()), { ...VALID_OVERRIDE(), date: '2026-13-01' }));
    });
    test('auth cannot create with impossible date (2026-99-99)', async () => {
        await assertFails(setDoc(doc(namedDb('G. Miller'), 'overrides', uid()), { ...VALID_OVERRIDE(), date: '2026-99-99' }));
    });
    test('auth cannot create with month 00 / day 00 (2026-00-00)', async () => {
        await assertFails(setDoc(doc(namedDb('G. Miller'), 'overrides', uid()), { ...VALID_OVERRIDE(), date: '2026-00-00' }));
    });
    test('auth CAN create with a real edge date (2026-12-31)', async () => {
        await assertSucceeds(setDoc(doc(namedDb('G. Miller'), 'overrides', uid()), { ...VALID_OVERRIDE(), date: '2026-12-31' }));
    });
});

describe('overrides — replacedType (v21.55)', () => {
    // The field exists because a write is delete-then-set: recording annual leave DESTROYS the
    // override that said what the day was, and on a swapped-in day that doc was the only evidence
    // the member was contracted to work it. These pin the SERVER side of the client rule in
    // override-utils.js — the client decides what to send, the rules decide what may land.
    const WITH = (replacedType) => ({ ...VALID_OVERRIDE(), replacedType });

    test('a valid replacedType is accepted', async () => {
        await assertSucceeds(setDoc(doc(adminDb(), 'overrides', uid()), WITH('shift')));
    });
    test('a legacy type is accepted — those docs are still in the data', async () => {
        await assertSucceeds(setDoc(doc(adminDb(), 'overrides', uid()), WITH('swap')));
    });
    test('the field stays OPTIONAL — most writes replace nothing', async () => {
        await assertSucceeds(setDoc(doc(adminDb(), 'overrides', uid()), VALID_OVERRIDE()));
    });
    test('an unknown value is REFUSED — it names an override that could never have existed', async () => {
        await assertFails(setDoc(doc(adminDb(), 'overrides', uid()), WITH('not_a_type')));
    });
    test('a non-string is REFUSED', async () => {
        await assertFails(setDoc(doc(adminDb(), 'overrides', uid()), WITH(7)));
    });
    test('null is REFUSED, which is why the builders omit the key instead', async () => {
        await assertFails(setDoc(doc(adminDb(), 'overrides', uid()), WITH(null)));
    });
    test('a member may still only stamp it on their OWN override', async () => {
        await assertFails(setDoc(doc(namedDb('S. Boyexample'), 'overrides', uid()),
            { ...WITH('shift'), memberName: 'G. Miller' }));
    });
});

// ─────────────────────────────────────────────────────────────────────────────
// overrides — leaveYear (v25.18). A January leave day may come out of the PREVIOUS year's allowance
// (owner, 3 Nov 2026). The rules hold the shape: annual leave, dated in January, naming the year
// before as a whole number. Who may set it is the isolation the rest of the document already has —
// a member on their own leave, a manager or the admin on anyone's — and these pin that it did not
// widen or narrow. The cap ("no more than last year has left") is a count, which rules cannot take.
// ─────────────────────────────────────────────────────────────────────────────
describe('overrides — leaveYear (v25.18)', () => {
    const JAN = (over = {}) => ({ ...VALID_OVERRIDE(), date: '2027-01-04', leaveYear: 2026, ...over });

    test('a member CAN put their own January leave day on last year\'s allowance', async () => {
        await assertSucceeds(setDoc(doc(namedDb('G. Miller'), 'overrides', uid()), JAN()));
    });
    test('a manager CAN do it on anyone\'s, and so can the admin', async () => {
        await assertSucceeds(setDoc(doc(managerDb('S. Stewart'), 'overrides', uid()), JAN()));
        await assertSucceeds(setDoc(doc(adminDb(), 'overrides', uid()), JAN()));
    });
    test('a member CANNOT do it on a colleague\'s leave', async () => {
        await assertFails(setDoc(doc(namedDb('S. Boyexample'), 'overrides', uid()), JAN()));
    });
    test('both ends of January are accepted', async () => {
        await assertSucceeds(setDoc(doc(adminDb(), 'overrides', uid()), JAN({ date: '2027-01-01' })));
        await assertSucceeds(setDoc(doc(adminDb(), 'overrides', uid()), JAN({ date: '2027-01-31' })));
    });
    test('the field stays OPTIONAL — a January day with none counts against its own year', async () => {
        const { leaveYear, ...plain } = JAN();
        await assertSucceeds(setDoc(doc(namedDb('G. Miller'), 'overrides', uid()), plain));
    });
    test('outside January it is REFUSED — 31 December and 1 February alike', async () => {
        await assertFails(setDoc(doc(adminDb(), 'overrides', uid()), JAN({ date: '2026-12-31', leaveYear: 2025 })));
        await assertFails(setDoc(doc(adminDb(), 'overrides', uid()), JAN({ date: '2027-02-01' })));
    });
    test('on anything but annual leave it is REFUSED', async () => {
        await assertFails(setDoc(doc(adminDb(), 'overrides', uid()), JAN({ type: 'sick', value: 'SICK' })));
        await assertFails(setDoc(doc(adminDb(), 'overrides', uid()), JAN({ type: 'shift', value: '06:30-14:30' })));
    });
    test('only the year BEFORE — not its own year, not two back, not a year ahead', async () => {
        await assertFails(setDoc(doc(adminDb(), 'overrides', uid()), JAN({ leaveYear: 2027 })));
        await assertFails(setDoc(doc(adminDb(), 'overrides', uid()), JAN({ leaveYear: 2025 })));
        await assertFails(setDoc(doc(adminDb(), 'overrides', uid()), JAN({ leaveYear: 2028 })));
    });
    test('a string, a fraction or null is REFUSED — the builders omit the key instead', async () => {
        await assertFails(setDoc(doc(adminDb(), 'overrides', uid()), JAN({ leaveYear: '2026' })));
        await assertFails(setDoc(doc(adminDb(), 'overrides', uid()), JAN({ leaveYear: 2026.5 })));
        await assertFails(setDoc(doc(adminDb(), 'overrides', uid()), JAN({ leaveYear: null })));
    });
});

// ─────────────────────────────────────────────────────────────────────────────
// THE APP'S OWN PAYLOADS MEET THE RULES (Oct 2026 review). Every other override test here writes a
// hand-built object, so nothing tied the fields `buildOverrideWrite` produces to the rules' field
// list: a builder change could add a key the rules refuse, and every write in production would be
// denied with every suite green. These write the REAL builder's output, as each identity sends it.
// They are also the proof for the provenance pins (who saved it, when, and how).
// ─────────────────────────────────────────────────────────────────────────────
describe('overrides — the real builder, and provenance the writer cannot forge', () => {
    /** A real admin: password sign-in, bound name — what Operations actually runs as. */
    const namedAdminDb = () => testEnv.authenticatedContext('uid_admin_named', memberClaims('G. Miller', { admin: true })).firestore();
    const build = (/** @type {any} */ f) => buildOverrideWrite({
        memberName: 'G. Miller', date: '2026-06-25', type: 'shift', value: '06:30-14:30', source: 'manual', changedBy: 'G. Miller', ...f,
    }, serverTimestamp());
    const fixed = (/** @type {any} */ db, name = 'G. Miller') => doc(db, 'overrides', manualOverrideId(name, '2026-06-25'));

    test('a member\'s own save, as the builder writes it — create, then the fixed-id UPDATE', async () => {
        await assertSucceeds(setDoc(fixed(namedDb('G. Miller')), build({})));
        await assertSucceeds(setDoc(fixed(namedDb('G. Miller')), build({ type: 'annual_leave', value: 'AL', replacedType: 'shift' })));
    });
    test('a manager on behalf, stamping their OWN name', async () => {
        await assertSucceeds(setDoc(fixed(managerDb('S. Stewart')), build({ changedBy: 'S. Stewart' })));
    });
    test('a member moving their own January leave day between allowances, as the builder writes it (v25.18)', async () => {
        const JAN = '2027-01-05';
        const ref = doc(namedDb('G. Miller'), 'overrides', manualOverrideId('G. Miller', JAN));
        const leave = (/** @type {any} */ f) => build({ date: JAN, type: 'annual_leave', value: 'AL', ...f });
        await assertSucceeds(setDoc(ref, leave({})));                    // booked: its own year
        await assertSucceeds(setDoc(ref, leave({ leaveYear: 2026 })));   // moved back
        await assertSucceeds(setDoc(ref, leave({ leaveYear: null })));   // and forward again
        assert.equal(leave({ leaveYear: 2026 }).leaveYear, 2026, 'the builder sends what the rules accept');
    });
    test('an admin\'s roster import, as the builder writes it', async () => {
        await assertSucceeds(setDoc(doc(namedAdminDb(), 'overrides', uid()), build({ source: 'roster_import' })));
    });
    test('changedBy naming somebody else is REFUSED — "Last saved by" cannot be forged', async () => {
        await assertFails(setDoc(fixed(namedDb('G. Miller')), build({ changedBy: 'S. Stewart' })));
    });
    test('changedBy null from an admin token with no bound name is REFUSED — null must not match null', async () => {
        // memberName() is null for this token, so without `is string` a null changedBy equalled it.
        await assertFails(setDoc(doc(adminDb(), 'overrides', uid()), { ...VALID_OVERRIDE(), changedBy: null }));
        await assertSucceeds(setDoc(doc(adminDb(), 'overrides', uid()), VALID_OVERRIDE()));
    });
    test('a createdAt of the writer\'s choosing is REFUSED — newest-wins cannot be gamed', async () => {
        const past = { ...build({}), createdAt: Timestamp.fromDate(new Date('2020-01-01T00:00:00Z')) };
        await assertFails(setDoc(fixed(namedDb('G. Miller')), past));
    });
    test('source roster_import from anyone but the admin is REFUSED', async () => {
        await assertFails(setDoc(doc(namedDb('G. Miller'), 'overrides', uid()), build({ source: 'roster_import' })));
        await assertFails(setDoc(doc(managerDb('S. Stewart'), 'overrides', uid()), build({ source: 'roster_import', changedBy: 'S. Stewart' })));
    });
    // Two lines no test reached (test audit, Dec 2026): with either deleted from the rules, every test of this
    // collection passed. Both are asked of the ADMIN, the one writer no other line of the rule would have stopped.
    test('a source the app does not write is REFUSED, even from the admin — every reader sorts a save by it', async () => {
        const elsewhere = { ...build({}), source: 'elsewhere' };
        await assertFails(setDoc(doc(namedAdminDb(), 'overrides', uid()), elsewhere));
        await assertFails(setDoc(fixed(namedDb('G. Miller')), elsewhere));
        await assertSucceeds(setDoc(doc(namedAdminDb(), 'overrides', uid()), build({})));   // the control
    });
    test('a memberName of 100 characters is REFUSED and 99 is the longest taken, even from the admin', async () => {
        const named = (/** @type {number} */ length) => ({ ...build({}), memberName: 'x'.repeat(length) });
        await assertFails(setDoc(doc(namedAdminDb(), 'overrides', uid()), named(100)));
        await assertSucceeds(setDoc(doc(namedAdminDb(), 'overrides', uid()), named(99)));
    });

    // ── THE LEAVE SHEET SAVE'S MARK (v26.14) ─────────────────────────────────────────────────
    //
    // `uploadId` names the Annual Leave sheet Save that wrote a leave record, so that Save's Undo can
    // tell its own writes from a later change (firestore.rules → overrides). Backend-first: these
    // prove the rules ACCEPT what the Save will send — the builder's own output — before any client
    // sends it, and refuse a mark anybody else could use to make their change look like the Save's.
    describe('uploadId — the leave sheet Save\'s mark on its own writes (v26.14)', () => {
        const ID = 'Ab3dEf6hIj9kLm2nOp5q';   // the shape of a Firestore auto-id, which the log's id is
        const LEAVE = { memberName: 'S. Boyexample', type: 'annual_leave', value: 'AL', changedBy: 'G. Miller' };
        /** The Save's write of a day, exactly as the builder makes it. @param {any} [f] @param {any} [uploadId] */
        const marked = (f = {}, uploadId = ID) => buildOverrideWrite({
            memberName: 'G. Miller', date: '2026-06-25', type: 'shift', value: '06:30-14:30', source: 'manual', changedBy: 'G. Miller',
            ...LEAVE, ...f,
        }, serverTimestamp(), { uploadId });

        test('the admin\'s leave, on behalf, carrying the log\'s id: created, and updated at the fixed id', async () => {
            const ref = fixed(namedAdminDb(), 'S. Boyexample');
            assert.equal(marked().uploadId, ID, 'the builder sends the mark');
            await assertSucceeds(setDoc(ref, marked()));
            await assertSucceeds(setDoc(ref, marked({ replacedType: 'shift' })));   // the Save's "swapped" rewrite
            const jan = doc(namedAdminDb(), 'overrides', manualOverrideId('S. Boyexample', '2027-01-05'));
            await assertSucceeds(setDoc(jan, marked({ date: '2027-01-05', leaveYear: 2026 })));   // a next-January day
        });

        test('any other save of the day replaces the record whole, and the mark goes with it', async () => {
            const ref = fixed(namedAdminDb(), 'S. Boyexample');
            await assertSucceeds(setDoc(ref, marked()));
            // The admin's own leave card, the same day, the same name: everything the Save wrote but the mark.
            await assertSucceeds(setDoc(ref, build({ ...LEAVE })));
            const after = (await assertSucceeds(getDoc(ref))).data();
            assert.equal(after?.type, 'annual_leave', 'the day still holds leave');
            assert.ok(after && !('uploadId' in after), 'a rewrite leaves no mark behind for the Undo to find');
        });

        test('only the admin may write one — never a member on their own leave, never a manager on behalf', async () => {
            await assertFails(setDoc(fixed(namedDb('G. Miller')), marked({ memberName: 'G. Miller', changedBy: 'G. Miller' })));
            await assertFails(setDoc(fixed(managerDb('S. Stewart'), 'S. Boyexample'), marked({ changedBy: 'S. Stewart' })));
            // Guard the guard: the same writes without the mark are the ordinary saves, and pass.
            await assertSucceeds(setDoc(fixed(namedDb('G. Miller')), build({ ...LEAVE, memberName: 'G. Miller', changedBy: 'G. Miller' })));
            await assertSucceeds(setDoc(fixed(managerDb('S. Stewart'), 'S. Boyexample'), build({ ...LEAVE, changedBy: 'S. Stewart' })));
        });

        test('only on manual annual leave — the Save writes nothing else', async () => {
            const ref = fixed(namedAdminDb(), 'S. Boyexample');
            await assertFails(setDoc(ref, marked({ type: 'shift', value: '06:30-14:30' })));
            await assertFails(setDoc(ref, marked({ type: 'sick', value: 'SICK' })));
            await assertFails(setDoc(doc(namedAdminDb(), 'overrides', uid()), marked({ source: 'roster_import' })));
        });

        test('only an id of the log\'s own shape: twenty letters and digits', async () => {
            const ref = fixed(namedAdminDb(), 'S. Boyexample');
            for (const bad of [ID.slice(1), ID + 'x', 'Ab3dEf6hIj9kLm2nOp5-', 'Ab3dEf6hIj9kLm2nOp5_', 'Ab3dEf6hIj9kLm2n p5q']) {
                await assertFails(setDoc(ref, marked({}, bad)));
            }
            // The builder sends anything truthy as given (override-utils.js), so these reach the rules too.
            await assertFails(setDoc(ref, marked({}, 20262026)));
            await assertFails(setDoc(ref, { ...marked(), uploadId: null }));
            await assertFails(setDoc(ref, { ...marked(), uploadId: [ID] }));
        });

        test('the Undo of leave written over an absence puts the absence back at the fixed id — the real planner’s write, unmarked (owner, 29 Nov 2026)', async () => {
            // An INVENTED member: no roster name beside an absence (the admin writes on behalf of anybody).
            const who = 'C. Specimen';
            const ref = fixed(namedAdminDb(), who);
            // The Save's leave over an absence that had replaced a swapped-in shift: `replacedType` chained through.
            const leave = marked({ memberName: who, replacedType: 'shift' });
            await assertSucceeds(setDoc(ref, leave));
            const key = `${who}|${leave.date}`;
            const { reabsence } = planUndo({ log: /** @type {any} */ ({ id: ID, savedBy: 'G. Miller', writesMarked: true, added: [key], fromAbsence: [key] }),
                recordsByName: new Map([[who, [{ id: ref.id, ...leave }]]]), undoneBy: 'G. Miller' });
            assert.equal(reabsence.length, 1, 'premise: the planner rewrites the day');
            const write = buildOverrideWrite(/** @type {any} */ (reabsence[0].fields), serverTimestamp());
            await assertSucceeds(setDoc(ref, write));
            const after = (await assertSucceeds(getDoc(ref))).data();
            assert.deepEqual([after?.type, after?.replacedType, 'uploadId' in (after ?? {})], ['sick', 'shift', false]);
            // Guard the guard: the same absence carrying the Save's mark is refused — the mark is on leave alone.
            await assertFails(setDoc(ref, buildOverrideWrite(/** @type {any} */ (reabsence[0].fields), serverTimestamp(), { uploadId: ID })));
        });
    });

    // ── THE CHECK BEFORE A SAVE (v25.90) ─────────────────────────────────────────────────────
    //
    // Every online save now commits through ONE transaction that first READS each day it is about
    // to write (`commitChecked`, admin-override-store.js), and on the first save of a day that
    // document does not exist yet. So the read rule must let every identity that saves read a
    // document that is NOT THERE. Today it can, because it never consults `resource`. A read rule
    // that one day did — an owner check, say — would refuse that read for a missing document, and
    // with it every first save of a day by every identity, reported as a permission failure rather
    // than as a colleague's change. This runs the real shape for each identity that saves: read
    // the empty day, then write it, inside one transaction.
    test('every identity that saves may READ a day with no record yet, then write it, in one transaction (v25.90)', async () => {
        const cases = [
            { db: namedDb('G. Miller'), member: 'G. Miller', changedBy: 'G. Miller', who: 'a member, their own day' },
            { db: managerDb('S. Stewart'), member: 'G. Miller', changedBy: 'S. Stewart', who: 'a manager, on behalf' },
            { db: namedAdminDb(), member: 'S. Boyexample', changedBy: 'G. Miller', who: 'the admin, on behalf' },
        ];
        for (const [i, c] of cases.entries()) {
            const date = `2026-07-0${i + 1}`;
            const ref = doc(c.db, 'overrides', manualOverrideId(c.member, date));
            await assertSucceeds(runTransaction(c.db, async (tx) => {
                const snap = await tx.get(ref);
                assert.equal(snap.exists(), false, `${c.who}: the day starts empty — this is its first save`);
                tx.set(ref, build({ memberName: c.member, date, changedBy: c.changedBy }));
            }));
        }
    });
});

// ─────────────────────────────────────────────────────────────────────────────
// overrides — per-member write isolation (STRICT, B3)
// namedDb(name) carries a real member's claims (`memberClaims`: the name, bound by `member`, a
// password sign-in and the derived email); managerDb adds manager:true; adminDb carries admin:true;
// staffDb carries NO claim (a claim-less session — DENIED under B3 strict).
// ─────────────────────────────────────────────────────────────────────────────
describe('overrides — per-member isolation (STRICT, B3)', () => {
    const OWN = (name) => ({ ...VALID_OVERRIDE(), memberName: name });

    test('named staff CAN write their OWN override', async () => {
        await assertSucceeds(setDoc(doc(namedDb('S. Boyexample'), 'overrides', uid()), OWN('S. Boyexample')));
    });
    test('named staff CANNOT write another member\'s override', async () => {
        await assertFails(setDoc(doc(namedDb('S. Boyexample'), 'overrides', uid()), OWN('G. Miller')));
    });
    test('admin CAN write another member\'s override (on-behalf bypass)', async () => {
        await assertSucceeds(setDoc(doc(adminDb(), 'overrides', uid()), OWN('G. Miller')));
    });
    test('manager CAN write another member\'s override (on-behalf bypass)', async () => {
        await assertSucceeds(setDoc(doc(managerDb('S. Stewart'), 'overrides', uid()), OWN('G. Miller')));
    });
    test('admin roster_import write for another member still saves', async () => {
        await assertSucceeds(setDoc(doc(adminDb(), 'overrides', uid()),
            { ...OWN('G. Miller'), source: 'roster_import', type: 'shift', value: '06:30-14:30' }));
    });
    test('a name-less (legacy) session is DENIED create (permissive escape removed)', async () => {
        await assertFails(setDoc(doc(staffDb(), 'overrides', uid()), OWN('G. Miller')));
    });
    test('a name-less (legacy) session is DENIED delete (permissive escape removed)', async () => {
        const id = uid();
        await setDoc(doc(adminDb(), 'overrides', id), OWN('G. Miller'));
        await assertFails(deleteDoc(doc(staffDb(), 'overrides', id)));
    });

    // UPDATE must check the EXISTING doc's owner too, not just the new value (v16.80).
    // Without it, a member could overwrite another member's override doc by writing their
    // own name into it — the update twin of the delete-isolation check below.
    test('named staff CANNOT overwrite another member\'s override (update-path isolation)', async () => {
        const id = uid();
        await setDoc(doc(adminDb(), 'overrides', id), OWN('G. Miller'));
        // S. Boyexample tries to seize G. Miller's doc by relabelling it to themselves.
        await assertFails(setDoc(doc(namedDb('S. Boyexample'), 'overrides', id), OWN('S. Boyexample')));
    });
    test('named staff CAN update their OWN existing override', async () => {
        const id = uid();
        await setDoc(doc(namedDb('S. Boyexample'), 'overrides', id), OWN('S. Boyexample'));
        await assertSucceeds(setDoc(doc(namedDb('S. Boyexample'), 'overrides', id),
            { ...OWN('S. Boyexample'), note: 'edited' }));
    });
    test('manager CAN update another member\'s existing override (on-behalf)', async () => {
        const id = uid();
        await setDoc(doc(namedDb('G. Miller'), 'overrides', id), OWN('G. Miller'));
        await assertSucceeds(setDoc(doc(managerDb('S. Stewart'), 'overrides', id),
            { ...OWN('G. Miller'), note: 'mgr edit' }));
    });

    // A FIXED manual id must name the record it holds (v24.56). Before it, a member could create a
    // colleague's `m_` id under their OWN name, and the colleague's own save of that day became a
    // denied update — one write locked them out of their own day.
    const mId = (name, date) => `m_${date}_${encodeURIComponent(name)}`;
    test('a member CANNOT squat a colleague\'s fixed id with their own name', async () => {
        const id = mId('G. Miller', VALID_OVERRIDE().date);
        await assertFails(setDoc(doc(namedDb('S. Boyexample'), 'overrides', id), OWN('S. Boyexample')));
        await assertSucceeds(setDoc(doc(namedDb('G. Miller'), 'overrides', id), OWN('G. Miller')));
    });
    test('a fixed id whose date is not the record\'s date is refused', async () => {
        await assertFails(setDoc(doc(namedDb('S. Boyexample'), 'overrides', mId('S. Boyexample', '2026-01-02')),
            { ...OWN('S. Boyexample'), date: '2026-01-03' }));
    });
    test('a member, a manager and the admin CAN write the fixed id that names the record', async () => {
        const d = VALID_OVERRIDE().date;
        await assertSucceeds(setDoc(doc(namedDb('S. Boyexample'), 'overrides', mId('S. Boyexample', d)), OWN('S. Boyexample')));
        await assertSucceeds(setDoc(doc(managerDb('S. Stewart'), 'overrides', mId('G. Miller', d)), OWN('G. Miller')));
        await assertSucceeds(setDoc(doc(adminDb(), 'overrides', mId('S. Siexample', d)), OWN('S. Siexample')));
    });
    test('even the admin cannot file a record under a fixed id naming somebody else', async () => {
        await assertFails(setDoc(doc(adminDb(), 'overrides', mId('G. Miller', VALID_OVERRIDE().date)), OWN('S. Siexample')));
    });

    // deletes mirror the same three-tier check against the EXISTING doc's memberName
    test('named staff CANNOT delete another member\'s override', async () => {
        const id = uid();
        await setDoc(doc(adminDb(), 'overrides', id), OWN('G. Miller'));
        await assertFails(deleteDoc(doc(namedDb('S. Boyexample'), 'overrides', id)));
    });
    test('named staff CAN delete an override that is already gone — a no-op (v25.07)', async () => {
        // The replace path deletes ids from the member's cached overrides; a manager may have deleted
        // one a moment earlier, and the null `resource` used to refuse the member's whole save.
        await assertSucceeds(deleteDoc(doc(namedDb('S. Boyexample'), 'overrides', goneId())));
    });
    test('a session with no member name still CANNOT delete, even a missing override', async () => {
        await assertFails(deleteDoc(doc(anonDb(), 'overrides', goneId())));
        await assertFails(deleteDoc(doc(staffDb(), 'overrides', goneId())));
    });
    test('named staff CAN delete their OWN override', async () => {
        const id = uid();
        await setDoc(doc(namedDb('S. Boyexample'), 'overrides', id), OWN('S. Boyexample'));
        await assertSucceeds(deleteDoc(doc(namedDb('S. Boyexample'), 'overrides', id)));
    });
    test('manager CAN delete another member\'s override', async () => {
        const id = uid();
        await setDoc(doc(adminDb(), 'overrides', id), OWN('G. Miller'));
        await assertSucceeds(deleteDoc(doc(managerDb('S. Stewart'), 'overrides', id)));
    });
    test('admin CAN delete another member\'s override', async () => {
        const id = uid();
        await setDoc(doc(adminDb(), 'overrides', id), OWN('G. Miller'));
        await assertSucceeds(deleteDoc(doc(adminDb(), 'overrides', id)));
    });
});

// ─────────────────────────────────────────────────────────────────────────────
// huddles, circulars, newsletters — one rule, `docUploadOk(folder, …)`, CALLED once per collection
// ─────────────────────────────────────────────────────────────────────────────

// Each collection is driven through every case, because a call that passed the wrong folder, or a block that
// lost a clause, fails nothing in the other two. (Three near-identical describes until 21 Dec 2026, which ran
// the storagePath shapes on circulars alone and never tested the 250 KB cap on a Huddle's converted text.)
describe('huddles / circulars / newsletters — who reads, who writes, and the record\'s shape', () => {
    for (const [coll, make] of /** @type {const} */ ([['huddles', VALID_HUDDLE], ['circulars', VALID_CIRCULAR], ['newsletters', VALID_CIRCULAR]])) {
        // READ REQUIRES ACCESS (v23.18 — was `anon can read`). The same two doors as `overrides` (a bound member or
        // the admin); an anonymous session holds no claim and is refused, which is the substance of the change.
        test(`${coll}: a NAMED member and the ADMIN read; no session, an anonymous one or a leftover STAFF-PIN one do not`, async () => {
            for (const db of [anonDb(), staffDb(), viewerDb()]) await assertFails(getDocs(collection(db, coll)));
            for (const db of [namedDb('G. Miller'), adminDb()]) await assertSucceeds(getDocs(collection(db, coll)));
        });

        // A COLLEAGUE AND A MANAGER, not only a claim-less session: a rule widened to any named member, or to a
        // manager, left the old refusals (all `staffDb`) green — and any member could have erased the day's record.
        test(`${coll}: the admin alone creates and deletes — not anon, a bare session, a named member or a manager`, async () => {
            for (const db of [anonDb(), staffDb(), namedDb('A. Person'), managerDb('Q. Example')]) {
                await assertFails(setDoc(...dayDoc(db, coll, make)));
                const id = dayId();
                await setDoc(doc(adminDb(), coll, id), make(id));
                await assertFails(deleteDoc(doc(db, coll, id)));
            }
            await assertSucceeds(setDoc(...dayDoc(adminDb(), coll, make)));
            const id = dayId();
            await setDoc(doc(adminDb(), coll, id), make(id));
            await assertSucceeds(deleteDoc(doc(adminDb(), coll, id)));
        });

        test(`${coll}: a PDF or a DOCX, with a versioned or a legacy path of its own folder, or none at all`, async () => {
            // No path is the direction a tightening gets wrong: the first cut of the storagePath rule REQUIRED the
            // field and failed eight existing tests, because `legacyDocPath` exists for records that carry none.
            for (const extra of [{ fileType: 'docx' }, { storagePath: `${coll}/2026-06-25-abc123.pdf` },
                { storagePath: `${coll}/2026-06-25.pdf` }, { storagePath: `${coll}/2026-06-25-abc123.docx`, fileType: 'docx' }]) {
                await assertSucceeds(setDoc(...dayDoc(adminDb(), coll, make, extra)), JSON.stringify(extra));
            }
            const day = dayId();
            const { storagePath: _p, ...noPath } = make(day);
            await assertSucceeds(setDoc(doc(adminDb(), coll, day), noPath), 'no storagePath');
        });

        test(`${coll}: a missing link, a fileType outside pdf/docx, a non-string uploadedBy or an unknown field is refused`, async () => {
            const day = dayId();
            const { storageUrl: _s, ...missing } = make(day);
            await assertFails(setDoc(doc(adminDb(), coll, day), missing), 'missing storageUrl');
            // A MIME type (the old fixture value) is not a fileType.
            for (const fileType of ['application/pdf', 'txt', 'pdf2']) {
                await assertFails(setDoc(...dayDoc(adminDb(), coll, make, { fileType })), fileType);
            }
            await assertFails(setDoc(...dayDoc(adminDb(), coll, make, { uploadedBy: 12345 })), 'uploadedBy');
            await assertFails(setDoc(...dayDoc(adminDb(), coll, make, { extra: 'field' })), 'hasOnly');
        });

        test(`${coll}: uploadedAt is the server's clock — never one of the admin's choosing, nor a string`, async () => {
            // pruneOldDocs (doc-retention.js) takes this field as its TRUSTED clock for a destructive six-month
            // sweep, and only `== request.time` makes it one (whole-app fix, 10 Nov 2026).
            for (const uploadedAt of [Timestamp.fromDate(new Date('2099-01-01')), Timestamp.fromDate(new Date('2020-01-01')), '2026-06-25']) {
                await assertFails(setDoc(...dayDoc(adminDb(), coll, make, { uploadedAt })), String(uploadedAt));
            }
        });

        // THE DATE IS THE ID (v29.75). The readers take the newest record by `date`, and the Circular's and
        // Newsletter's retention sweep (doc-retention.js) selects by `date` and deletes by id: a record dated apart
        // from its id would show the wrong day and be kept, or swept, on the wrong one. The upload engine always
        // writes the two equal. A malformed date would also break the string-range prune.
        test(`${coll}: the record is dated as its id, in YYYY-MM-DD, on a real month`, async () => {
            const day = dayId();
            await assertSucceeds(setDoc(doc(adminDb(), coll, day), make(day)));
            await assertFails(setDoc(doc(adminDb(), coll, dayId()), make(day)), 'dated a day before its id');
            await assertFails(setDoc(doc(adminDb(), coll, `${day}-x`), make(day)), 'an id that only starts with the date');
            for (const bad of ['2026-6-5', '2026-6-25', '2026-13-01']) {
                await assertFails(setDoc(doc(adminDb(), coll, bad), make(bad)), bad);
            }
            await assertFails(setDoc(...dayDoc(adminDb(), coll, make, { date: '2026/06/25' })), 'slashes');
        });

        // ── storagePath is bound to its OWN collection (v24.18, external review of v24.17) ─────────
        // Until v24.18 this field was in `hasOnly` and otherwise unchecked, which was defensible while a wrong
        // value could only break a link. `getDocumentUrl` signs whatever path it reads, through the Admin SDK,
        // which bypasses storage.rules — so a record carrying another collection's path is a privileged read of
        // a file this rule never meant to release. The endpoint refuses it too (`isSignablePathForKind`); this is
        // the layer that stops it being STORED, the only one that helps for a record written before that check.
        test(`${coll}: a storagePath outside its own folder, or of any other shape, is refused`, async () => {
            const other = coll === 'huddles' ? 'circulars' : 'huddles';
            for (const [label, storagePath] of [
                ['another collection\'s path', `${other}/2026-06-25-abc123.pdf`],
                ['an unrelated bucket path',   'roster/2026-06-25.pdf'],
                ['a nested path',              `${coll}/nested/thing.pdf`],
                ['a traversing path',          `${coll}/../${other}/x.pdf`],
                ['an absolute path',           `/${coll}/2026-06-25.pdf`],
                ['a prefix-only path',         `${coll}/`],
                ['a lookalike collection',     `${coll}X/2026-06-25.pdf`],
                ['another file type',          `${coll}/2026-06-25.html`],
                ['a non-string',               42],
            ]) {
                await assertFails(setDoc(...dayDoc(adminDb(), coll, make, { storagePath })), label);
            }
        });
    }

    test('huddles alone carry a DOCX Huddle\'s converted text: optional, a string, at most 250 KB', async () => {
        await assertSucceeds(setDoc(...dayDoc(adminDb(), 'huddles', VALID_HUDDLE, { htmlContent: '<p>Hello</p>' })));
        await assertSucceeds(setDoc(...dayDoc(adminDb(), 'huddles', VALID_HUDDLE, { htmlContent: 'x'.repeat(250_000) })));
        await assertFails(setDoc(...dayDoc(adminDb(), 'huddles', VALID_HUDDLE, { htmlContent: 'x'.repeat(250_001) })), 'over the cap');
        await assertFails(setDoc(...dayDoc(adminDb(), 'huddles', VALID_HUDDLE, { htmlContent: 12345 })), 'a non-string');
        await assertFails(setDoc(...dayDoc(adminDb(), 'huddles', VALID_HUDDLE, { htmlContent: ['<p>'] })), 'a list, which has a size too');
        for (const coll of ['circulars', 'newsletters']) {
            await assertFails(setDoc(...dayDoc(adminDb(), coll, VALID_CIRCULAR, { htmlContent: '<p>' })), coll);
        }
    });
});

// ─────────────────────────────────────────────────────────────────────────────
// linkDesigns
// ─────────────────────────────────────────────────────────────────────────────

// THE PAGE THAT WROTE THESE LEFT THE APP on 23 Dec 2026 (DECISIONS.md → "The Link Designer page removed"). The saved designs
// are still there, so the rules stay, and so do these cases, until the data goes (ROADMAP.md → "Link Designer: close the back
// end"). The `link-designer-*.js` modules the comments below name are in the Linksdesigner repository's archive.
describe('linkDesigns — designer-write enforcement (H2)', () => {
    const DESIGN = () => ({ name: 'Line 1', patterns: {}, updatedAt: serverTimestamp(), updatedBy: 'S. Siexample' });

    test('anon cannot read', async () => {
        await assertFails(getDocs(collection(anonDb(), 'linkDesigns')));
    });
    // READ tightened at v19.39. The old rule was `request.auth != null`, documented as "any
    // authenticated session" — but calendar-app.js then signed EVERY visitor in anonymously (until
    // v24.34), so that included anyone who could open the app URL. These cases pin the new line: a
    // signed-in member is in, a claim-less (anonymous-equivalent) session is out, admin is in without
    // a name claim, and a designer whose token predates the linksDesigner claim can still LOAD — which
    // is the whole reason the read is not simply narrowed to isLinksWriter().
    test('a NAMED member can READ', async () => {
        await assertSucceeds(getDocs(collection(namedDb('J. Daexample'), 'linkDesigns')));
    });
    test('a name-less authenticated session CANNOT READ (the Calendar\'s old anonymous session)', async () => {
        await assertFails(getDocs(collection(staffDb(), 'linkDesigns')));
    });
    test('a designer on a token with `name` but NOT yet linksDesigner can still READ (self-heal path)', async () => {
        await assertSucceeds(getDocs(collection(namedDb('S. Siexample', 'uid_stale'), 'linkDesigns')));
    });
    test('an admin can READ', async () => {
        await assertSucceeds(getDocs(collection(adminDb(), 'linkDesigns')));
    });
    test('a designer can WRITE', async () => {
        await assertSucceeds(setDoc(doc(designerDb(), 'linkDesigns', uid()), DESIGN()));
    });
    test('an admin can WRITE (admin outranks)', async () => {
        await assertSucceeds(setDoc(doc(adminDb(), 'linkDesigns', uid()), DESIGN()));
    });
    test('a plain authenticated user (name only, no designer/admin) CANNOT WRITE', async () => {
        await assertFails(setDoc(doc(namedDb('J. Daexample'), 'linkDesigns', uid()), DESIGN()));
    });
    test('a name-less authenticated session CANNOT WRITE', async () => {
        await assertFails(setDoc(doc(staffDb(), 'linkDesigns', uid()), DESIGN()));
    });
    test('an anonymous session CANNOT WRITE', async () => {
        await assertFails(setDoc(doc(anonDb(), 'linkDesigns', uid()), DESIGN()));
    });

    // Shape validation (v17.02 — Finding #12): create/update are schema-checked.
    test('a designer CANNOT write an extra field (hasOnly)', async () => {
        await assertFails(setDoc(doc(designerDb(), 'linkDesigns', uid()), { ...DESIGN(), evil: true }));
    });
    test('a designer CANNOT write a missing name', async () => {
        const { name, ...noName } = DESIGN();
        await assertFails(setDoc(doc(designerDb(), 'linkDesigns', uid()), noName));
    });
    test('a designer CANNOT write a non-string name', async () => {
        await assertFails(setDoc(doc(designerDb(), 'linkDesigns', uid()), { ...DESIGN(), name: 42 }));
    });
    test('a designer CANNOT write an over-long name (>100)', async () => {
        await assertFails(setDoc(doc(designerDb(), 'linkDesigns', uid()), { ...DESIGN(), name: 'x'.repeat(101) }));
    });
    test('a designer CANNOT write a non-map patterns', async () => {
        await assertFails(setDoc(doc(designerDb(), 'linkDesigns', uid()), { ...DESIGN(), patterns: 'nope' }));
    });
    test('a designer CANNOT write a missing updatedAt timestamp', async () => {
        const { updatedAt, ...noTs } = DESIGN();
        await assertFails(setDoc(doc(designerDb(), 'linkDesigns', uid()), noTs));
    });
    // `revision` — the v22.15 concurrency identity, shipped rules-first and now stamped on every save
    // by link-designer-design-store.js (this said "no client writes it yet" long after one did; test audit,
    // 7 Nov 2026). Both directions matter and they are not symmetric: rejecting a legitimate revision
    // would permission-deny every Link Designer save, while accepting a bad one
    // lets a value through that the co-editing guard then compares against. A design with NO
    // revision must keep working, because every design that exists today is one.
    test('a designer CAN write a revision', async () => {
        await assertSucceeds(setDoc(doc(designerDb(), 'linkDesigns', uid()), { ...DESIGN(), revision: 1 }));
    });
    test('a design with NO revision still writes — every existing design is one', async () => {
        await assertSucceeds(setDoc(doc(designerDb(), 'linkDesigns', uid()), DESIGN()));
    });
    test('a designer CANNOT write a revision of 0 — it would read as "no revision"', async () => {
        await assertFails(setDoc(doc(designerDb(), 'linkDesigns', uid()), { ...DESIGN(), revision: 0 }));
    });
    test('a designer CANNOT write a negative revision', async () => {
        await assertFails(setDoc(doc(designerDb(), 'linkDesigns', uid()), { ...DESIGN(), revision: -3 }));
    });
    test('a designer CANNOT write a non-integer revision', async () => {
        // A float would break monotonic comparison; a string would compare as text.
        await assertFails(setDoc(doc(designerDb(), 'linkDesigns', uid()), { ...DESIGN(), revision: 1.5 }));
        await assertFails(setDoc(doc(designerDb(), 'linkDesigns', uid()), { ...DESIGN(), revision: '2' }));
    });
    test('a revision survives alongside the soft-delete pair and the window', async () => {
        // The four optional fields must be able to coexist — hasOnly is a ceiling, and a design in
        // the bin that also carries a window and a revision is an ordinary state, not a corner.
        await assertSucceeds(setDoc(doc(designerDb(), 'linkDesigns', uid()), {
            ...DESIGN(), revision: 7, window: { monSat: {} },
            deletedAt: serverTimestamp(), deletedBy: 'S. Siexample',
        }));
    });

    // A HARD DELETE IS ONLY LEGITIMATE AGAINST A DESIGN ALREADY IN THE BIN (v19.84, external
    // review P1). This test used to assert the opposite — that a designer could hard-delete a LIVE
    // design — which is exactly the hole that let a stale "Remove for good" destroy a design a
    // colleague had just restored. The client now purges through a transaction; this is the
    // defence in depth beneath it, so a future client with the same bug can only fail.
    test('a designer CANNOT hard-delete a LIVE design', async () => {
        const id = uid();
        await assertSucceeds(setDoc(doc(designerDb(), 'linkDesigns', id), DESIGN()));
        await assertFails(deleteDoc(doc(designerDb(), 'linkDesigns', id)));
    });
    test('a designer CAN hard-delete a design that is in the bin', async () => {
        const id = uid();
        await assertSucceeds(setDoc(doc(designerDb(), 'linkDesigns', id), DESIGN()));
        await assertSucceeds(setDoc(doc(designerDb(), 'linkDesigns', id),
            { ...DESIGN(), deletedAt: serverTimestamp(), deletedBy: 'S. Siexample' }));
        await assertSucceeds(deleteDoc(doc(designerDb(), 'linkDesigns', id)));
    });
    // Soft delete (v19.41). `deletedAt`/`deletedBy` are OPTIONAL — the live documents that
    // predate the field must keep working, which is the case the hasOnly change could break.
    test('a designer CAN soft-delete (write deletedAt + deletedBy)', async () => {
        const id = uid();
        await assertSucceeds(setDoc(doc(designerDb(), 'linkDesigns', id), DESIGN()));
        await assertSucceeds(setDoc(doc(designerDb(), 'linkDesigns', id),
            { deletedAt: serverTimestamp(), deletedBy: 'S. Siexample' }, { merge: true }));
    });
    test('a LIVE design still writes with neither field (they are optional, not required)', async () => {
        await assertSucceeds(setDoc(doc(designerDb(), 'linkDesigns', uid()), DESIGN()));
    });
    // A DESIGN LEAVES THE BIN ONLY THROUGH A RESTORE (16 Dec 2026). This test used to accept a FULL
    // write carrying neither bin field over a binned design — the shape no client restores with, and
    // exactly the shape of a save queued offline while a colleague binned the design, which undid the
    // delete on sync. The store's restore is the merge below; the full set is its refused twin.
    test('a designer CAN restore through the store\'s merge, and a full write over a binned design is refused', async () => {
        const id = uid();
        await assertSucceeds(setDoc(doc(designerDb(), 'linkDesigns', id),
            { ...DESIGN(), revision: 3, deletedAt: serverTimestamp(), deletedBy: 'S. Siexample' }));
        // What a queued save sends: new content, at a clock-sized revision (`queuedRevision`).
        await assertFails(setDoc(doc(designerDb(), 'linkDesigns', id),
            { ...DESIGN(), patterns: { 1: { sun: 'SPARE' } }, revision: Date.now() }));
        // Either half alone is refused too.
        await assertFails(setDoc(doc(designerDb(), 'linkDesigns', id), { ...DESIGN(), revision: Date.now() }));
        await assertFails(setDoc(doc(designerDb(), 'linkDesigns', id), { ...DESIGN(), patterns: { 1: { sun: 'SPARE' } }, revision: 4 }));
        await assertSucceeds(setDoc(doc(designerDb(), 'linkDesigns', id),
            { deletedAt: deleteField(), deletedBy: deleteField(), revision: 4, updatedAt: serverTimestamp(), updatedBy: 'S. Siexample' },
            { merge: true }));
        // NOTE what the rules CANNOT see: a full write leaving the grid and name exactly as binned, at the next
        // revision and stamped now, produces the very document a restore does, so it is accepted as one. No client
        // sends it — a queued save's revision is clock-sized, and an online save asks inside its transaction.
    });
    test('a restore must move the revision by exactly one, and carry nothing else', async () => {
        // A queued save stamps a clock-sized revision (`queuedRevision`), so even an unchanged grid
        // re-sent over a binned design cannot pass as a restore; nor can a restore that edits the grid.
        const id = uid();
        await assertSucceeds(setDoc(doc(designerDb(), 'linkDesigns', id),
            { ...DESIGN(), revision: 3, deletedAt: serverTimestamp(), deletedBy: 'S. Siexample' }));
        const unbin = (/** @type {Record<string, any>} */ extra) => setDoc(doc(designerDb(), 'linkDesigns', id),
            { deletedAt: deleteField(), deletedBy: deleteField(), updatedAt: serverTimestamp(), updatedBy: 'S. Siexample', ...extra },
            { merge: true });
        await assertFails(unbin({ revision: Date.now() }));
        await assertFails(unbin({ revision: 3 }));
        await assertFails(unbin({ revision: 4, patterns: { 1: { sun: 'RD' } } }));
        await assertFails(unbin({ revision: 4, name: 'Renamed' }));
        await assertSucceeds(unbin({ revision: 4 }));
    });
    test('a design with NO revision restores to revision 1, as nextRevision answers', async () => {
        const id = uid();
        await assertSucceeds(setDoc(doc(designerDb(), 'linkDesigns', id),
            { ...DESIGN(), deletedAt: serverTimestamp(), deletedBy: 'S. Siexample' }));
        await assertSucceeds(setDoc(doc(designerDb(), 'linkDesigns', id),
            { deletedAt: deleteField(), deletedBy: deleteField(), revision: 1, updatedAt: serverTimestamp(), updatedBy: 'S. Siexample' },
            { merge: true }));
    });
    test('a designer CANNOT write a non-timestamp deletedAt', async () => {
        await assertFails(setDoc(doc(designerDb(), 'linkDesigns', uid()),
            { ...DESIGN(), deletedAt: 'yesterday' }));
    });
    test('a designer CANNOT write a non-string deletedBy', async () => {
        await assertFails(setDoc(doc(designerDb(), 'linkDesigns', uid()),
            { ...DESIGN(), deletedAt: serverTimestamp(), deletedBy: 42 }));
    });
    test('a designer CANNOT write an over-long deletedBy (>100)', async () => {
        await assertFails(setDoc(doc(designerDb(), 'linkDesigns', uid()),
            { ...DESIGN(), deletedAt: serverTimestamp(), deletedBy: 'x'.repeat(101) }));
    });
    // As the ADMIN, whose name a stamp does not check: a designer's wrong `deletedBy` or `updatedBy` is refused for not
    // being their own, so with a designer the checks on the VALUE could go unseen.
    test('the values themselves are checked, whoever writes: an empty name, a window that is no map, a stamp that is no short string', async () => {
        const BIN = { deletedAt: serverTimestamp(), deletedBy: 'G. Miller' };
        await assertSucceeds(setDoc(doc(adminDb(), 'linkDesigns', uid()), { ...DESIGN(), ...BIN, name: 'x'.repeat(100), window: { sun: {} } }));   // the control
        for (const bad of [{ name: '' }, { window: '05:00' }, { updatedBy: ['x'] }, { updatedBy: 'x'.repeat(101) },
            { ...BIN, deletedBy: ['x'] }, { ...BIN, deletedBy: 'x'.repeat(101) }]) {
            await mustRefuse(setDoc(doc(adminDb(), 'linkDesigns', uid()), { ...DESIGN(), ...bad }), JSON.stringify(bad).slice(0, 80));
        }
    });
    test('the widened hasOnly still rejects an unknown field', async () => {
        // The soft-delete pair widened the allowlist; this pins that it widened by exactly two.
        await assertFails(setDoc(doc(designerDb(), 'linkDesigns', uid()),
            { ...DESIGN(), deletedAt: serverTimestamp(), archived: true }));
    });
    test('a NON-designer cannot hard-delete a design in the bin — a member, a manager or a bare session', async () => {
        // The bin check above is only half of the delete rule; the other half is WHO. A design in the
        // bin is the one a hard delete is aimed at, so it is the one a non-designer must be refused.
        const id = uid();
        await assertSucceeds(setDoc(doc(designerDb(), 'linkDesigns', id),
            { ...DESIGN(), deletedAt: serverTimestamp(), deletedBy: 'S. Siexample' }));
        for (const db of [namedDb('A. Person'), managerDb('Q. Example'), staffDb()]) {
            await assertFails(deleteDoc(doc(db, 'linkDesigns', id)));
        }
        await assertSucceeds(deleteDoc(doc(designerDb(), 'linkDesigns', id)));   // the control
    });
    test('a NON-designer cannot soft-delete either (same gate as a hard delete)', async () => {
        const id = uid();
        await assertSucceeds(setDoc(doc(designerDb(), 'linkDesigns', id), DESIGN()));
        await assertFails(setDoc(doc(namedDb('J. Daexample'), 'linkDesigns', id),
            { deletedAt: serverTimestamp(), deletedBy: 'J. Daexample' }, { merge: true }));
    });

    test('a designer CAN rename via merge:true (merge keeps patterns, so hasOnly still holds)', async () => {
        // The store's rename on a FRESH baseline writes { name, revision, updatedAt, updatedBy } with
        // merge:true (link-designer-design-store.js `rename`; the stale one is below) — request.resource.data
        // is the full post-merge doc (existing patterns preserved), so hasOnly passes.
        const id = uid();
        await assertSucceeds(setDoc(doc(designerDb(), 'linkDesigns', id), { ...DESIGN(), revision: 1 }));
        await assertSucceeds(setDoc(doc(designerDb(), 'linkDesigns', id),
            { name: 'Renamed', revision: 2, updatedAt: serverTimestamp(), updatedBy: 'S. Siexample' }, { merge: true }));
    });

    // "SAVED BY" AND "DELETED BY" ARE THE WRITER'S, AT THE SERVER'S TIME (22 Nov 2026). The store's
    // fallback conflict check trusts `updatedBy`, and the old-length move and Keep only the shortlist
    // read `updatedAt`, so a pair a client could choose let one designer sign a colleague's name or
    // backdate a design into the bin. Each refusal below has its legitimate twin beside it.
    describe('the save and delete stamps', () => {
        const M = () => designerDb('M. Roexample', 'uid_roexample');
        const past = () => Timestamp.fromMillis(Date.UTC(2026, 0, 1));
        test('a save signed with a colleague\'s name is refused; the writer\'s own is accepted', async () => {
            await assertFails(setDoc(doc(M(), 'linkDesigns', uid()), { ...DESIGN(), updatedBy: 'S. Siexample' }));
            await assertSucceeds(setDoc(doc(M(), 'linkDesigns', uid()), { ...DESIGN(), updatedBy: 'M. Roexample' }));
        });
        test('a backdated updatedAt is refused, on a create and on a save', async () => {
            await assertFails(setDoc(doc(designerDb(), 'linkDesigns', uid()), { ...DESIGN(), updatedAt: past() }));
            const id = uid();
            await assertSucceeds(setDoc(doc(designerDb(), 'linkDesigns', id), DESIGN()));
            await assertFails(setDoc(doc(designerDb(), 'linkDesigns', id), { ...DESIGN(), updatedAt: past() }));
        });
        test('a colleague\'s soft delete carries the saver\'s pair through untouched', async () => {
            const id = uid();
            await assertSucceeds(setDoc(doc(designerDb(), 'linkDesigns', id), DESIGN()));
            await assertSucceeds(setDoc(doc(M(), 'linkDesigns', id),
                { deletedAt: serverTimestamp(), deletedBy: 'M. Roexample' }, { merge: true }));
        });
        test('a soft delete signed with someone else\'s name, or backdated, is refused', async () => {
            const id = uid();
            await assertSucceeds(setDoc(doc(designerDb(), 'linkDesigns', id), DESIGN()));
            await assertFails(setDoc(doc(M(), 'linkDesigns', id),
                { deletedAt: serverTimestamp(), deletedBy: 'S. Siexample' }, { merge: true }));
            await assertFails(setDoc(doc(M(), 'linkDesigns', id),
                { deletedAt: past(), deletedBy: 'M. Roexample' }, { merge: true }));
        });
        test('a rename on a stale baseline leaves the pair as it was, and is accepted', async () => {
            // link-designer-design-store.js writes only { name, revision } then, so the colleague's save is
            // not signed as ours — the "unchanged" half of the rule.
            const id = uid();
            await assertSucceeds(setDoc(doc(designerDb(), 'linkDesigns', id), { ...DESIGN(), revision: 1 }));
            await assertSucceeds(setDoc(doc(M(), 'linkDesigns', id), { name: 'Renamed', revision: 2 }, { merge: true }));
        });
        test('a carried pair never covers new content — the patterns or window moved under a colleague\'s name', async () => {
            // The "unchanged" half was there for the soft delete and the stale rename; it also let a crafted
            // write change what the design SAYS while it still read "saved by" the colleague.
            const id = uid();
            await assertSucceeds(setDoc(doc(designerDb(), 'linkDesigns', id), { ...DESIGN(), revision: 1 }));
            await assertFails(setDoc(doc(M(), 'linkDesigns', id),
                { patterns: { 1: { sun: 'RD' } }, revision: 2 }, { merge: true }));
            await assertFails(setDoc(doc(M(), 'linkDesigns', id),
                { window: { monSat: { start: '05:00', end: '23:00' } }, revision: 2 }, { merge: true }));
            await assertFails(setDoc(doc(M(), 'linkDesigns', id),
                { name: 'Renamed', patterns: { 1: { sun: 'RD' } }, revision: 2 }, { merge: true }));
            // …the same content change, stamped by its writer now, is an ordinary save.
            await assertSucceeds(setDoc(doc(M(), 'linkDesigns', id),
                { patterns: { 1: { sun: 'RD' } }, revision: 2, updatedAt: serverTimestamp(), updatedBy: 'M. Roexample' }, { merge: true }));
        });
        test('a write that keeps the old time but swaps in another name is refused', async () => {
            const id = uid();
            await assertSucceeds(setDoc(doc(designerDb(), 'linkDesigns', id), DESIGN()));
            const env = testEnv;
            let kept = null;
            await env.withSecurityRulesDisabled(async ctx => {
                kept = (await getDoc(doc(ctx.firestore(), 'linkDesigns', id))).data().updatedAt;
            });
            await assertFails(setDoc(doc(M(), 'linkDesigns', id), { updatedAt: kept, updatedBy: 'Q. Example' }, { merge: true }));
        });
        test('…and so is one that changes who binned a design, or when, and keeps the other', async () => {
            const id = uid();
            await testEnv.withSecurityRulesDisabled(ctx => setDoc(doc(ctx.firestore(), 'linkDesigns', id),
                { ...DESIGN(), deletedAt: past(), deletedBy: 'S. Siexample' }));
            await assertFails(setDoc(doc(M(), 'linkDesigns', id), { deletedBy: 'M. Roexample' }, { merge: true }));
            await assertFails(setDoc(doc(M(), 'linkDesigns', id), { deletedAt: serverTimestamp() }, { merge: true }));
            await assertSucceeds(setDoc(doc(M(), 'linkDesigns', id), { name: 'Renamed' }, { merge: true }));   // the pair carried whole
        });
        test('a colleague\'s full write over a binned design is refused — it would undo the delete', async () => {
            // This test used to ACCEPT the write below as "a restore": a different designer replacing a
            // binned design with new content, which is exactly what a save queued offline does on sync.
            const id = uid();
            await assertSucceeds(setDoc(doc(designerDb(), 'linkDesigns', id),
                { ...DESIGN(), revision: 1, deletedAt: serverTimestamp(), deletedBy: 'S. Siexample' }));
            await assertFails(setDoc(doc(M(), 'linkDesigns', id),
                { name: 'Line 1', patterns: { 1: { sun: 'SPARE' } }, updatedAt: serverTimestamp(), updatedBy: 'M. Roexample', revision: 2 }));
        });
        test('the restore the store writes — a merge clearing the deleter with deleteField() — is accepted, and only stamped now', async () => {
            // link-designer-design-store.js's restore is THIS write, not the full set above: a merge, so the
            // rule sees the stored pattern and name plus the cleared pair.
            const id = uid();
            await assertSucceeds(setDoc(doc(designerDb(), 'linkDesigns', id),
                { ...DESIGN(), revision: 1, deletedAt: serverTimestamp(), deletedBy: 'S. Siexample' }));
            const restore = (/** @type {any} */ at, by = 'M. Roexample') => setDoc(doc(M(), 'linkDesigns', id),
                { deletedAt: deleteField(), deletedBy: deleteField(), revision: 2, updatedAt: at, updatedBy: by }, { merge: true });
            await assertFails(restore(past()));                       // backdated
            await assertFails(restore(serverTimestamp(), 'S. Siexample'));  // signed as somebody else
            await assertSucceeds(restore(serverTimestamp()));
        });
        test('the admin may stamp without a bound name — a break-glass token — but never another time', async () => {
            // adminDb() carries `admin` and no memberName, so the name half is the admin's word; the TIME never is.
            await assertSucceeds(setDoc(doc(adminDb(), 'linkDesigns', uid()), { ...DESIGN(), updatedBy: 'G. Miller' }));
            await assertFails(setDoc(doc(adminDb(), 'linkDesigns', uid()), { ...DESIGN(), updatedBy: 'G. Miller', updatedAt: past() }));
            const id = uid();
            await assertSucceeds(setDoc(doc(designerDb(), 'linkDesigns', id), DESIGN()));
            await assertFails(setDoc(doc(adminDb(), 'linkDesigns', id),
                { deletedAt: past(), deletedBy: 'G. Miller' }, { merge: true }));   // a backdated delete
            await assertSucceeds(setDoc(doc(adminDb(), 'linkDesigns', id),
                { deletedAt: serverTimestamp(), deletedBy: 'G. Miller' }, { merge: true }));
        });
    });
});

// ─────────────────────────────────────────────────────────────────────────────
// staffContact
// ─────────────────────────────────────────────────────────────────────────────

describe('staffContact', () => {
    const MEMBER = 'G. Miller';

    test('anon cannot read', async () => {
        await assertFails(getDoc(doc(anonDb(), 'staffContact', MEMBER)));
    });

    test('auth without name claim cannot read own doc', async () => {
        await assertFails(getDoc(doc(staffDb(), 'staffContact', MEMBER)));
    });

    test('auth with matching name claim can read own doc', async () => {
        await assertSucceeds(getDoc(doc(namedDb(MEMBER), 'staffContact', MEMBER)));
    });

    test('auth with mismatched name claim cannot read another member doc', async () => {
        await assertFails(getDoc(doc(namedDb('S. Siexample'), 'staffContact', MEMBER)));
    });

    test('admin can read any doc', async () => {
        await assertSucceeds(getDoc(doc(adminDb(), 'staffContact', MEMBER)));
    });

    // A MANAGER IS NOT AN ADMIN for this collection (test audit, 7 Nov 2026: adding `|| manager` to the
    // read rule left every rules test green — managers were tested only on overrides and Overtime).
    // Staff are told "only you and the admin can see this email", so a manager reading it is a broken promise.
    test("a manager cannot read a colleague's work email", async () => {
        await assertFails(getDoc(doc(managerDb('D. Waexample'), 'staffContact', MEMBER)));
    });

    // ON A MEMBER'S BEHALF (whole-app fix, 10 Nov 2026). Operations → Account status saves a work
    // email for a member through the same `saveStaffContact` merge, and nothing pinned the admin's
    // WRITE — the rule's comment said only that the admin "can read all records", so tidying the rule
    // to match it would have broken that save with every case here green. The manager stays out.
    test("the admin CAN save and replace a member's work email on their behalf; a manager cannot", async () => {
        const save = (/** @type {any} */ db, /** @type {string} */ workEmail) => setDoc(doc(db, 'staffContact', 'S. Boyexample'),
            { memberName: 'S. Boyexample', workEmail, updatedAt: serverTimestamp() }, { merge: true });
        await assertSucceeds(save(adminDb(), 'first@chilternrailways.co.uk'));
        await assertSucceeds(save(adminDb(), 'second@chilternrailways.co.uk'));
        await assertFails(save(managerDb('D. Waexample'), 'third@chilternrailways.co.uk'));
    });

    test('auth with name claim can create valid contact', async () => {
        await assertSucceeds(
            setDoc(doc(namedDb(MEMBER), 'staffContact', MEMBER), VALID_CONTACT(MEMBER))
        );
    });

    test('auth without name claim cannot create', async () => {
        await assertFails(
            setDoc(doc(staffDb(), 'staffContact', MEMBER), VALID_CONTACT(MEMBER))
        );
    });

    test('cannot create with extra field (hasOnly violation)', async () => {
        await assertFails(
            setDoc(doc(namedDb(MEMBER), 'staffContact', MEMBER), {
                ...VALID_CONTACT(MEMBER), verified: true,
            })
        );
    });

    test('cannot create when memberName field does not match doc ID', async () => {
        await assertFails(
            setDoc(doc(namedDb(MEMBER), 'staffContact', MEMBER), {
                ...VALID_CONTACT(MEMBER), memberName: 'S. Siexample',
            })
        );
    });

    test('cannot create with email lacking @', async () => {
        await assertFails(
            setDoc(doc(namedDb(MEMBER), 'staffContact', MEMBER), {
                ...VALID_CONTACT(MEMBER), workEmail: 'notanemail',
            })
        );
    });

    test('cannot create with a non-Chiltern domain', async () => {
        for (const bad of [
            'john@gmail.com',
            'john@arriva.co.uk',
            'x@evil-chilternrailways.co.uk',
            'x@sub.chilternrailways.co.uk',
            'x@chilternrailways.co.uk.evil.com',
        ]) {
            await assertFails(
                setDoc(doc(namedDb(MEMBER), 'staffContact', MEMBER), {
                    ...VALID_CONTACT(MEMBER), workEmail: bad,
                })
            );
        }
    });

    // AN OTHER STAFF RECORD MAY HOLD ANY DOMAIN (owner, 12 Dec 2026) — and only one. The rule asks of the
    // RECORD, so the admin saving on their behalf is answered the same; a rostered member, and the admin
    // on a rostered member's behalf, are still held to Chiltern's.
    test('an Other Staff record alone may save an address on another domain', async () => {
        // Read from the table, not named: an Other Staff login who joins the roster leaves the rules' list.
        const OTHER = teamMembers.find(m => m.otherStaff === true)?.name ?? '';
        assert.ok(OTHER, 'premise: an `otherStaff: true` row of teamMembers');
        const save = (/** @type {any} */ db, /** @type {string} */ who, /** @type {string} */ workEmail) =>
            setDoc(doc(db, 'staffContact', who), { memberName: who, workEmail, updatedAt: serverTimestamp() });
        await assertSucceeds(save(namedDb(OTHER), OTHER, 'someone@gmail.com'));
        await assertSucceeds(save(namedDb(OTHER), OTHER, 'someone@chilternrailways.co.uk'));
        await assertSucceeds(save(adminDb(), OTHER, 'someone@agency.example.co.uk'));
        await assertSucceeds(save(namedDb(OTHER), OTHER, "o'brien+roster@mail.example.ie"));
        await assertSucceeds(save(namedDb(OTHER), OTHER, 'a'.repeat(186) + '@example.co.uk'));   // 200: the cap itself
        for (const bad of ['notanemail', 'a@b', 'a@b.c', 'some one@gmail.com', 'someone@gmail', ' someone@gmail.com',
            'test@domain..com', 'someone@mail..example.com', 'test@example.co.uk,', '.a@x.com', 'a..b@x.com', 'a@-x.com', 'a'.repeat(190) + '@example.co.uk']) {
            await assertFails(save(namedDb(OTHER), OTHER, bad));
        }
        await assertFails(save(namedDb(MEMBER), MEMBER, 'someone@gmail.com'));
        await assertFails(save(adminDb(), MEMBER, 'someone@gmail.com'));
        await assertFails(save(namedDb(MEMBER), OTHER, 'someone@gmail.com'));   // still nobody else's record
    });

    test('cannot create with whitespace in the local part (mirrors client no-whitespace rule)', async () => {
        for (const bad of [
            'john smith@chilternrailways.co.uk',
            ' john@chilternrailways.co.uk',
            'john\t@chilternrailways.co.uk',
            'john\n@chilternrailways.co.uk',
        ]) {
            await assertFails(
                setDoc(doc(namedDb(MEMBER), 'staffContact', MEMBER), {
                    ...VALID_CONTACT(MEMBER), workEmail: bad,
                })
            );
        }
    });

    test('accepts the Chiltern domain in any case', async () => {
        await assertSucceeds(
            setDoc(doc(namedDb(MEMBER), 'staffContact', MEMBER), {
                ...VALID_CONTACT(MEMBER), workEmail: 'John.Smith@ChilternRailways.CO.UK',
            })
        );
    });

    test('cannot create with email shorter than 5 chars', async () => {
        await assertFails(
            setDoc(doc(namedDb(MEMBER), 'staffContact', MEMBER), {
                ...VALID_CONTACT(MEMBER), workEmail: 'a@b',
            })
        );
    });

    test('cannot create with updatedAt as string instead of timestamp', async () => {
        await assertFails(
            setDoc(doc(namedDb(MEMBER), 'staffContact', MEMBER), {
                ...VALID_CONTACT(MEMBER), updatedAt: '2026-06-25',
            })
        );
    });

    test('auth with name claim can delete own doc', async () => {
        const member = 'T. Tester';
        await setDoc(doc(namedDb(member, 'uid_tester'), 'staffContact', member), VALID_CONTACT(member));
        await assertSucceeds(deleteDoc(doc(namedDb(member, 'uid_tester'), 'staffContact', member)));
    });

    test('admin can delete any doc', async () => {
        const member = 'T. Admin';
        await setDoc(doc(namedDb(member, 'uid_tadmin'), 'staffContact', member), VALID_CONTACT(member));
        await assertSucceeds(deleteDoc(doc(adminDb(), 'staffContact', member)));
    });

    test('auth without claim cannot delete', async () => {
        const member = 'T. Staff';
        await setDoc(doc(namedDb(member, 'uid_tstaff'), 'staffContact', member), VALID_CONTACT(member));
        await assertFails(deleteDoc(doc(staffDb(), 'staffContact', member)));
    });

    // A COLLEAGUE AND A MANAGER, not only a claim-less session: with `staffDb` the only refusal, the
    // delete rule widened to any named member (`memberName() != null`) left every test here green,
    // and any member could have erased a colleague's saved work email. The read rule had a manager
    // test since the 7 Nov audit; the writes did not.
    test('a colleague and a manager can neither delete nor replace another member\'s work email', async () => {
        const owner = 'R. Sample';
        await setDoc(doc(namedDb(owner, 'uid_rsample'), 'staffContact', owner), VALID_CONTACT(owner));
        for (const db of [namedDb('A. Person', 'uid_aperson'), managerDb('Q. Example', 'uid_qexample')]) {
            await assertFails(deleteDoc(doc(db, 'staffContact', owner)));
            await assertFails(setDoc(doc(db, 'staffContact', owner), VALID_CONTACT(owner)));
        }
        // …nor create one for a member who has none yet.
        await assertFails(setDoc(doc(namedDb('A. Person', 'uid_aperson'), 'staffContact', 'S. Nobody'), VALID_CONTACT('S. Nobody')));
        // The owner still can (the control): the refusals above are about WHO, not the record.
        await assertSucceeds(deleteDoc(doc(namedDb(owner, 'uid_rsample'), 'staffContact', owner)));
    });
});

// ── resetRequests — the reset-request queue (AUTH_AND_SESSIONS.md → "The reset-request queue") ─────────────────
// This collection is written ONLY by the requestPasswordReset Cloud Function via the Admin SDK, which
// bypasses rules — so the interesting assertions are that EVERY client write fails, including the
// admin's. The reason is worth restating here because it looks over-tight: the member who needs this
// has forgotten their password, so they have no Firebase identity at all and cannot be the writer.
// Rather than open the collection to unauthenticated writes, the endpoint owns writing entirely.
describe('resetRequests (the reset-request queue)', () => {
    const NAME = 'G. Miller';

    test('anon and ordinary members cannot read the queue', async () => {
        await assertFails(getDoc(doc(anonDb(), 'resetRequests', NAME)));
        await assertFails(getDoc(doc(namedDb(NAME), 'resetRequests', NAME)));
    });

    test('admin can read', async () => {
        await assertSucceeds(getDoc(doc(adminDb(), 'resetRequests', NAME)));
    });

    // A MANAGER IS NOT AN ADMIN for this collection (test audit, 7 Nov 2026: adding `|| manager` to the
    // read rule left every rules test green — managers were tested only on overrides and Overtime).
    test('a manager cannot read the reset-request queue', async () => {
        await assertFails(getDoc(doc(managerDb('D. Waexample'), 'resetRequests', NAME)));
    });

    test('NO client may create — not anon, not the member, not even the admin', async () => {
        const payload = { memberName: NAME, requestedAt: new Date(), count: 1, provisioned: true };
        await assertFails(setDoc(doc(anonDb(), 'resetRequests', NAME), payload));
        await assertFails(setDoc(doc(namedDb(NAME), 'resetRequests', NAME), payload));
        await assertFails(setDoc(doc(adminDb(), 'resetRequests', NAME), payload));
    });

    test('NO client may update an existing row', async () => {
        await testEnv.withSecurityRulesDisabled(async ctx => {
            await setDoc(doc(ctx.firestore(), 'resetRequests', NAME), { memberName: NAME, count: 1 });
        });
        await assertFails(updateDoc(doc(anonDb(), 'resetRequests', NAME), { count: 99 }));
        await assertFails(updateDoc(doc(namedDb(NAME), 'resetRequests', NAME), { count: 99 }));
        await assertFails(updateDoc(doc(adminDb(), 'resetRequests', NAME), { count: 99 }));
    });

    test('the admin CAN delete — clearing a row they have actioned is the one client write', async () => {
        await testEnv.withSecurityRulesDisabled(async ctx => {
            await setDoc(doc(ctx.firestore(), 'resetRequests', NAME), { memberName: NAME, count: 1 });
        });
        await assertFails(deleteDoc(doc(namedDb(NAME), 'resetRequests', NAME)));
        await assertSucceeds(deleteDoc(doc(adminDb(), 'resetRequests', NAME)));
    });

    // A manager may not read the queue (above), and may not clear a request from it either: a cleared
    // row is a locked-out member the admin is no longer told about.
    test('a manager cannot clear a reset request', async () => {
        await testEnv.withSecurityRulesDisabled(async ctx => {
            await setDoc(doc(ctx.firestore(), 'resetRequests', 'R. Sample'), { memberName: 'R. Sample', count: 1 });
        });
        await assertFails(deleteDoc(doc(managerDb('Q. Example'), 'resetRequests', 'R. Sample')));
        await assertSucceeds(deleteDoc(doc(adminDb(), 'resetRequests', 'R. Sample')));
    });
});

// A TIER COUNTS ONLY AT A ROSTER SIGN-IN ADDRESS (owner, 21 Dec 2026): the claim stays on an account whose address has
// changed, and no reset, change of tier or leaver step finds it there. One rule per tier, each with its control.
describe('admin, manager and link designer count only at the account\'s own roster address', () => {
    const as = (/** @type {string} */ role, /** @type {string|undefined} */ email, /** @type {string|undefined} */ member = 'G. Miller') => {
        const claims = memberClaims('G. Miller', { [role]: true, email, member });
        if (email === undefined) delete claims.email;
        if (member === undefined) delete claims.member;
        return testEnv.authenticatedContext('uid_moved', claims).firestore();
    };
    const HOME = 'g.miller@myb-roster.local';
    const AWAY = ['someone@example.com', 'g.miller@myb-roster.local.example.com', 'a.nother@myb-roster.local', undefined];
    /** Deletes, because they turn on the tier alone: a write also checks the writer's own name. */
    const deleteAfresh = async (/** @type {any} */ db, /** @type {string} */ coll, /** @type {any} */ data) => {
        const id = uid();
        await testEnv.withSecurityRulesDisabled(ctx => setDoc(doc(ctx.firestore(), coll, id), data));
        return deleteDoc(doc(db, coll, id));
    };
    const ACTS = /** @type {Record<string, (db: any) => Promise<any>>} */ ({
        admin: db => getDoc(doc(db, 'resetRequests', 'R. Sample')),
        manager: db => deleteAfresh(db, 'overrides', { memberName: 'S. Siexample' }),
        linksDesigner: db => deleteAfresh(db, 'linkDesigns', { name: 'x', deletedAt: new Date('2026-01-01') }),
    });
    for (const [role, act] of Object.entries(ACTS)) {
        test(`${role}: at home it works, and at any other address it does not`, async () => {
            await assertSucceeds(act(as(role, HOME)));
            for (const email of AWAY) await assertFails(act(as(role, email)));
        });
    }
    test('an admin claim set by hand, naming nobody, still works at a roster address — the runbook\'s way back in', async () => {
        const byHand = (/** @type {string} */ email) => testEnv.authenticatedContext('uid_hand', { admin: true, email }).firestore();
        await assertSucceeds(ACTS.admin(byHand(HOME)));
        await assertFails(ACTS.admin(byHand('someone@example.com')));
    });
});

describe('passwordStatus (AUTH_AND_SESSIONS.md → "Password migration status")', () => {
    const NAME = 'G. Miller';
    test('anon cannot read', async () => {
        await assertFails(getDoc(doc(anonDb(), 'passwordStatus', NAME)));
    });
    test('the owner (name claim) reads their own record; admin reads any', async () => {
        await assertSucceeds(getDoc(doc(namedDb(NAME), 'passwordStatus', NAME)));
        await assertSucceeds(getDoc(doc(adminDb(), 'passwordStatus', NAME)));
    });
    test("a DIFFERENT named member cannot read someone else's record", async () => {
        await assertFails(getDoc(doc(namedDb('S. Siexample'), 'passwordStatus', NAME)));
    });
    // A MANAGER IS NOT AN ADMIN for this collection (test audit, 7 Nov 2026: adding `|| manager` to the
    // read rule left every rules test green — managers were tested only on overrides and Overtime).
    test("a manager cannot read a colleague's password record", async () => {
        await assertFails(getDoc(doc(managerDb('D. Waexample'), 'passwordStatus', NAME)));
    });
    test('the owner CREATEs with only passwordSetAt == server time', async () => {
        await assertSucceeds(setDoc(doc(namedDb(NAME), 'passwordStatus', NAME), { passwordSetAt: serverTimestamp() }));
    });
    // EACH "CANNOT CREATE" TEST WRITES A RECORD THAT DOES NOT EXIST YET (test audit, 7 Nov 2026).
    // The emulator is not cleared between tests, so once the test above had created G. Miller's
    // record these two were exercising the UPDATE rule, and the CREATE rule's hasOnly and its
    // server-time pin could be stripped with every rules test green.
    const freshRecord = async (/** @type {string} */ name) => {
        let exists = true;
        await testEnv.withSecurityRulesDisabled(async (ctx) => {
            exists = (await getDoc(doc(ctx.firestore(), 'passwordStatus', name))).exists();
        });
        assert.equal(exists, false, `fixture check: ${name}'s record must not exist, or this tests UPDATE`);
        return name;
    };
    test('the owner CANNOT create with resetAt (a client can never set the reset flag)', async () => {
        const who = await freshRecord('N. Soexample');
        await assertFails(setDoc(doc(namedDb(who), 'passwordStatus', who), { passwordSetAt: serverTimestamp(), resetAt: serverTimestamp() }));
    });
    test('a fixed (non-server) passwordSetAt is rejected — must be pinned to request.time', async () => {
        const who = await freshRecord('H. Crexample');
        await assertFails(setDoc(doc(namedDb(who), 'passwordStatus', who), { passwordSetAt: new Date('2020-01-01') }));
    });
    // The UPDATE rule's own pin (sign-in audit, 21 Dec 2026): dropping it left every rules test green, and a time in the
    // future would outrank every later reset, so that member would never be asked to choose a password again.
    test('an UPDATE to a time that is not the server\'s is rejected too', async () => {
        const who = 'P. Inexample';
        await testEnv.withSecurityRulesDisabled(ctx => setDoc(doc(ctx.firestore(), 'passwordStatus', who), { resetAt: new Date('2026-01-01') }));
        await assertFails(setDoc(doc(namedDb(who), 'passwordStatus', who), { passwordSetAt: new Date('2030-01-01') }, { merge: true }));
        await assertSucceeds(setDoc(doc(namedDb(who), 'passwordStatus', who), { passwordSetAt: serverTimestamp() }, { merge: true }));
    });
    test('a sign-in from before the last reset cannot mark the password as changed; one after it can', async () => {
        const who = 'L. Osexample', sec = Math.floor(Date.now() / 1000) - 600;
        await testEnv.withSecurityRulesDisabled(ctx => setDoc(doc(ctx.firestore(), 'passwordStatus', who), { resetAt: Timestamp.fromMillis(sec * 1000) }));
        const from = (/** @type {number} */ at) => testEnv.authenticatedContext('uid_lost', memberClaims(who, { auth_time: at, iat: at })).firestore();
        const stamp = (/** @type {number} */ at) => setDoc(doc(from(at), 'passwordStatus', who), { passwordSetAt: serverTimestamp() }, { merge: true });
        await assertFails(stamp(sec - 1800));
        await assertSucceeds(stamp(sec + 60));
    });
    test("a non-owner cannot write another member's record", async () => {
        await assertFails(setDoc(doc(namedDb('S. Siexample'), 'passwordStatus', NAME), { passwordSetAt: serverTimestamp() }));
    });
    test('the owner may UPDATE passwordSetAt without touching a server-written resetAt', async () => {
        await testEnv.withSecurityRulesDisabled(async (ctx) => {
            await setDoc(doc(ctx.firestore(), 'passwordStatus', NAME), { resetAt: new Date('2026-01-01') });
        });
        await assertSucceeds(setDoc(doc(namedDb(NAME), 'passwordStatus', NAME), { passwordSetAt: serverTimestamp() }, { merge: true }));
    });
    test('the owner CANNOT change the server-written resetAt (immutable to clients)', async () => {
        await testEnv.withSecurityRulesDisabled(async (ctx) => {
            await setDoc(doc(ctx.firestore(), 'passwordStatus', NAME), { resetAt: new Date('2026-01-01') });
        });
        await assertFails(setDoc(doc(namedDb(NAME), 'passwordStatus', NAME), { passwordSetAt: serverTimestamp(), resetAt: serverTimestamp() }, { merge: true }));
    });
    test('admin cannot write ANOTHER member\'s record from the client (resets go via the function)', async () => {
        await assertFails(setDoc(doc(adminDb(), 'passwordStatus', NAME), { passwordSetAt: serverTimestamp() }));
    });
    test('the REAL admin token shape {admin,name} still cannot write another member\'s record', async () => {
        // Production admins carry BOTH claims ({ admin: true, name: 'G. Miller' }) — setupRosterAuth's
        // admin tier. The create/update rule keys off `token.name == memberName`, so an admin can only
        // self-write; another member's doc still fails even WITH the admin claim (the `adminDb()` case
        // above passes partly because it has no name claim — this proves the constraint on the real token).
        const adminNamed = testEnv.authenticatedContext('uid_admin', memberClaims('G. Miller', { admin: true })).firestore();
        await assertFails(setDoc(doc(adminNamed, 'passwordStatus', 'S. Siexample'), { passwordSetAt: serverTimestamp() }));
        // …and CAN still stamp their OWN record (an admin is also a member setting their own password).
        // merge:true so it's an update touching ONLY passwordSetAt — this suite has no clearFirestore,
        // so G. Miller's doc already carries a resetAt from earlier tests; a non-merge replace would
        // (correctly) fail the affectedKeys().hasOnly(['passwordSetAt']) rule. Mirrors savePasswordSetAt.
        await assertSucceeds(setDoc(doc(adminNamed, 'passwordStatus', 'G. Miller'), { passwordSetAt: serverTimestamp() }, { merge: true }));
    });
    test('no client delete', async () => {
        await assertFails(deleteDoc(doc(namedDb(NAME), 'passwordStatus', NAME)));
    });
    // …and not by the admin (test audit, Dec 2026: with the delete opened to the admin this suite passed). The
    // record holds `resetAt`, which is what signs a reset account's other devices out — deleting it undoes that.
    test('the admin cannot delete a record either — it is what a reset signs the other devices out by', async () => {
        const adminBound = testEnv.authenticatedContext('uid_admin_ps', memberClaims('G. Miller', { admin: true })).firestore();
        await assertFails(deleteDoc(doc(adminBound, 'passwordStatus', NAME)));
        await assertFails(deleteDoc(doc(adminDb(), 'passwordStatus', NAME)));
    });
});


// ─────────────────────────────────────────────────────────────────────────────
// clientErrors
// ─────────────────────────────────────────────────────────────────────────────

describe('clientErrors', () => {
    // A MANAGER IS NOT AN ADMIN for this collection (test audit, 7 Nov 2026: adding `|| manager` to the
    // read rule left every rules test green — managers were tested only on overrides and Overtime).
    test('a manager cannot read the error log', async () => {
        await assertFails(getDoc(doc(managerDb('D. Waexample'), 'clientErrors', 'any')));
    });

    test('anon cannot create', async () => {
        await assertFails(addDoc(collection(anonDb(), 'clientErrors'), VALID_ERROR()));
    });

    test('auth can create a valid error report', async () => {
        await assertSucceeds(addDoc(collection(memberDb(), 'clientErrors'), VALID_ERROR()));
    });

    test('auth cannot create with resolved=true', async () => {
        await assertFails(
            addDoc(collection(memberDb(), 'clientErrors'), { ...VALID_ERROR(), resolved: true })
        );
    });

    test('auth cannot create with message over 300 chars', async () => {
        await assertFails(
            addDoc(collection(memberDb(), 'clientErrors'), {
                ...VALID_ERROR(), message: 'x'.repeat(301),
            })
        );
    });

    test('auth cannot create with stack over 800 chars', async () => {
        await assertFails(
            addDoc(collection(memberDb(), 'clientErrors'), {
                ...VALID_ERROR(), stack: 's'.repeat(801),
            })
        );
    });

    test('auth cannot create with userAgent over 150 chars', async () => {
        await assertFails(
            addDoc(collection(memberDb(), 'clientErrors'), {
                ...VALID_ERROR(), userAgent: 'u'.repeat(151),
            })
        );
    });

    // `context` (v28.78) is accepted a release before the client writes it, and is optional: a record
    // from an older client, without it, must still pass (the test above), or every phone not yet
    // updated would lose its reports the moment the rules deploy.
    test('auth can create a report that says where it ran (context)', async () => {
        await assertSucceeds(addDoc(collection(memberDb(), 'clientErrors'), {
            ...VALID_ERROR(), context: 'address: pages · installed: yes · caught: before sign-in',
        }));
    });

    test('auth cannot create with context over 120 chars, or not a string', async () => {
        await assertFails(addDoc(collection(memberDb(), 'clientErrors'), { ...VALID_ERROR(), context: 'c'.repeat(121) }));
        await assertFails(addDoc(collection(memberDb(), 'clientErrors'), { ...VALID_ERROR(), context: { address: 'pages' } }));
    });

    test('auth cannot create with extra field (hasOnly violation)', async () => {
        await assertFails(
            addDoc(collection(memberDb(), 'clientErrors'), {
                ...VALID_ERROR(), extra: 'field',
            })
        );
    });

    // BACKDATED, not only malformed: a real Timestamp of the writer's choosing is what the pin to the server's clock is
    // for (junk filed under last month never shows as new), and a rule asking only `is timestamp` passed on the string.
    test('auth cannot create with a timestamp that is not the server\'s — a string, a past one or a future one', async () => {
        for (const timestamp of ['2026-06-25', Timestamp.fromMillis(Date.UTC(2026, 0, 1)), Timestamp.fromMillis(Date.UTC(2099, 0, 1))]) {
            await mustRefuse(addDoc(collection(memberDb(), 'clientErrors'), { ...VALID_ERROR(), timestamp }), String(timestamp));
        }
    });

    test('auth cannot create with a name, page or version over its cap, or any words that are not a string', async () => {
        const at = { memberName: 'n'.repeat(100), page: 'p'.repeat(100), appVersion: '9'.repeat(20) };
        await assertSucceeds(addDoc(collection(memberDb(), 'clientErrors'), { ...VALID_ERROR(), ...at }));
        for (const [field, value] of Object.entries(at)) {
            await mustRefuse(addDoc(collection(memberDb(), 'clientErrors'), { ...VALID_ERROR(), [field]: value + 'x' }), `${field} over its cap`);
        }
        // A list has a size as well, so only the type check refuses it.
        for (const field of ['memberName', 'page', 'message', 'stack', 'appVersion', 'userAgent']) {
            await mustRefuse(addDoc(collection(memberDb(), 'clientErrors'), { ...VALID_ERROR(), [field]: ['x'] }), `${field} as a list`);
        }
    });

    test('auth (non-admin) cannot read clientErrors', async () => {
        await assertFails(getDocs(collection(memberDb(), 'clientErrors')));
    });

    test('admin can read clientErrors', async () => {
        await assertSucceeds(getDocs(collection(adminDb(), 'clientErrors')));
    });

    test('admin can update (resolve) an error', async () => {
        const ref = await addDoc(collection(memberDb(), 'clientErrors'), VALID_ERROR());
        await assertSucceeds(
            updateDoc(doc(adminDb(), 'clientErrors', ref.id), { resolved: true, resolvedAt: serverTimestamp() })
        );
    });

    test('auth (non-admin) cannot update', async () => {
        const ref = await addDoc(collection(memberDb(), 'clientErrors'), VALID_ERROR());
        await assertFails(
            updateDoc(doc(memberDb(), 'clientErrors', ref.id), { resolved: true })
        );
    });

    // DELETE had no test at all. The admin alone may remove an entry: a reporter who could delete
    // theirs, or a manager, could empty the log the admin learns of a fault from.
    test('only the admin may delete an error report — not its reporter, a manager or a leftover PIN session', async () => {
        const ref = await addDoc(collection(memberDb(), 'clientErrors'), VALID_ERROR());
        for (const db of [memberDb(), managerDb('Q. Example'), viewerDb(), staffDb()]) {
            await assertFails(deleteDoc(doc(db, 'clientErrors', ref.id)));
        }
        await assertSucceeds(deleteDoc(doc(adminDb(), 'clientErrors', ref.id)));
    });

    // THE REAL WRITER (test audit, 7 Nov 2026). Every case above writes VALID_ERROR. This is the
    // production `logClientError`, at the caps error-reporter.js slices to (message 300, stack 800,
    // user agent 150), for a member — and REFUSED for a leftover staff-PIN session, which reported
    // too until the PIN's server release. A refusal for a member is one the reporter would swallow,
    // leaving the Error Log empty exactly when something is wrong.
    test('the real error writer is accepted at the reporter\'s caps for a member, and refused for a leftover PIN session', async () => {
        for (const [db, memberName, accepted] of [[memberDb(), 'S. Boyexample', true], [viewerDb(), 'unknown', false]]) {
            /** @type {Promise<unknown>[]} */ const writes = [];
            realAnalyticsClient(db, { addDoc: recording(addDoc, writes) }).logClientError({
                memberName, page: 'index.html', message: 'm'.repeat(300), stack: 's'.repeat(800),
                appVersion: APP_VERSION, userAgent: 'u'.repeat(150),
            });
            assert.equal(writes.length, 1, 'the writer wrote');
            await (accepted ? assertSucceeds : assertFails)(writes[0]);
        }
    });

    test('the admin\'s real Resolve is accepted', async () => {
        const ref = await addDoc(collection(memberDb(), 'clientErrors'), VALID_ERROR());
        await assertSucceeds(realAnalyticsClient(adminDb()).resolveClientError(ref.id));
    });
});

// ─────────────────────────────────────────────────────────────────────────────
// errorLogNotice — the admin's Error Log notification record (v26.04)
// ─────────────────────────────────────────────────────────────────────────────

describe('errorLogNotice (the Error Log notification record)', () => {
    // Written only by the scheduled function, through the Admin SDK. A client that could WRITE it could
    // move the line past entries nobody has been told about, or hold the hourly gap shut for ever.
    const RECORD = () => ({ announcedThrough: Timestamp.fromMillis(0), lastAttemptAt: null });

    test('no client reads it — not even the admin, whose notification it is', async () => {
        for (const db of [adminDb(), memberDb(), managerDb('D. Waexample'), viewerDb(), anonDb()]) {
            await assertFails(getDoc(doc(db, 'errorLogNotice', 'state')));
        }
    });

    test('no client writes it — not even the admin', async () => {
        for (const db of [adminDb(), memberDb(), managerDb('D. Waexample'), viewerDb(), anonDb()]) {
            await assertFails(setDoc(doc(db, 'errorLogNotice', 'state'), RECORD()));
            await assertFails(deleteDoc(doc(db, 'errorLogNotice', 'state')));
        }
    });

    test('oneOffPushes, the one-off notification send record, is closed the same way (v26.94)', async () => {
        // A client that could write it could block the send, or delete the claim and let a second run send again.
        for (const db of [adminDb(), memberDb(), managerDb('D. Waexample'), viewerDb(), anonDb()]) {
            await assertFails(getDoc(doc(db, 'oneOffPushes', 'newlink-vote-2026')));
            await assertFails(setDoc(doc(db, 'oneOffPushes', 'newlink-vote-2026'), { outcome: 'sent' }));
            await assertFails(deleteDoc(doc(db, 'oneOffPushes', 'newlink-vote-2026')));
        }
    });

    test('the closed record closes nothing else: the admin still reads the Error Log itself', async () => {
        // Guard the guard — every assertion above is an assertFails, which a rules file denying
        // everything would also pass.
        await addDoc(collection(memberDb(), 'clientErrors'), VALID_ERROR());
        await assertSucceeds(getDocs(collection(adminDb(), 'clientErrors')));
    });
});

describe('alAllowances (a year\'s leave allowance from the clerks\' sheet)', () => {
    // Every person here is INVENTED. The admin is a member identity carrying the admin claim, as the real
    // admin's token does, because `setBy` must be the writer's own bound name.
    const ADMIN = 'A. Clerkson';
    const allowanceAdminDb = () => testEnv.authenticatedContext('uid_alw_admin', memberClaims(ADMIN, { admin: true })).firestore();
    const NAME = 'D. Example';
    const FIG = (over = {}) => ({ memberName: NAME, year: 2026, allowance: 24, source: 'leave_sheet',
        fileDigest: 'sha256:' + 'c3'.repeat(32), setAt: serverTimestamp(), setBy: ADMIN, ...over });
    /** @param {Promise<any>} pr @param {string} what */
    async function refused(pr, what) {
        try { await assertFails(pr); } catch (e) { throw new Error(`${what}: ${e instanceof Error ? e.message : e}`, { cause: e }); }
    }

    test('the admin sets, changes and removes a figure; every named member reads it; nobody else does either', async () => {
        const id = `2026_${NAME}`;
        await assertSucceeds(setDoc(doc(allowanceAdminDb(), 'alAllowances', id), FIG()));
        await assertSucceeds(setDoc(doc(allowanceAdminDb(), 'alAllowances', id), FIG({ allowance: 25 })));
        for (const db of [namedDb(NAME), namedDb('E. Colleague', 'uid_col'), managerDb('F. Manager'), allowanceAdminDb()]) {
            assert.equal((await assertSucceeds(getDoc(doc(db, 'alAllowances', id)))).data()?.allowance, 25);
        }
        for (const db of [anonDb(), staffDb(), anonymousSessionDb(), viewerDb()]) await refused(getDoc(doc(db, 'alAllowances', id)), 'an unnamed read');
        // Each writer stamps their OWN name (test audit, Dec 2026). Both used to send the member's, so the manager
        // was refused for a `setBy` that was not theirs — and with the write opened to managers this test passed.
        for (const [self, db] of /** @type {Array<[string, any]>} */ ([[NAME, namedDb(NAME)], ['F. Manager', managerDb('F. Manager')]])) {
            await refused(setDoc(doc(db, 'alAllowances', id), FIG({ setBy: self })), `a write by ${self}, who is not the admin`);
            await refused(deleteDoc(doc(db, 'alAllowances', id)), `a delete by ${self}, who is not the admin`);
        }
        await assertSucceeds(deleteDoc(doc(allowanceAdminDb(), 'alAllowances', id)));
    });

    test('every field is checked, and the id is the year and the name', async () => {
        const db = allowanceAdminDb();
        const at = (/** @type {any} */ over, /** @type {string} */ id = `2026_${NAME}`) => setDoc(doc(db, 'alAllowances', id), FIG(over));
        await refused(at({}, `2027_${NAME}`), 'an id naming another year');
        await refused(at({}, '2026_E. Somebody'), 'an id naming another member');
        for (const memberName of ['Xy', 'x'.repeat(61)]) await refused(at({ memberName }, `2026_${memberName}`), `a name of ${memberName.length} characters`);
        for (const [over, what] of /** @type {const} */ ([
            [{ allowance: -1 }, 'a negative allowance'], [{ allowance: 61 }, 'an allowance past 60'], [{ allowance: 24.5 }, 'a fraction'],
            [{ allowance: '24' }, 'a string allowance'], [{ year: 2024 }, 'a year before 2025'], [{ year: 2036 }, 'a year after 2035'],
            [{ source: 'manual' }, 'another source'], [{ fileDigest: ['x'] }, 'a digest that is a list'],
            [{ setBy: 'E. Colleague' }, 'somebody else named as the setter'], [{ setAt: new Date() }, 'a client clock'],
            [{ fileDigest: 'x'.repeat(101) }, 'a digest past 100'], [{ extra: 1 }, 'a field not in the shape'],
        ])) {
            const id = over.year ? `${over.year}_${NAME}` : `2026_${NAME}`;
            await refused(at(over, id), what);
        }
        // The bounds themselves are taken, or a refusal above could be of every write.
        for (const over of [{ allowance: 0 }, { allowance: 60 }, { year: 2025 }, { year: 2035 }]) {
            await assertSucceeds(at(over, `${over.year ?? 2026}_${NAME}`));
        }
        // An admin token that is no member identity cannot name itself, so it cannot write either.
        await refused(setDoc(doc(adminDb(), 'alAllowances', `2026_${NAME}`), FIG()), 'an admin with no bound name');
        // …not even as null, which memberName() returns for that token (null == null, without `is string`).
        await refused(setDoc(doc(adminDb(), 'alAllowances', `2026_${NAME}`), FIG({ setBy: null })), 'an admin with no bound name, setBy null');
    });
});

// ─────────────────────────────────────────────────────────────────────────────
// leaveMoves — booked leave put right for a new line, and its Undo (DATA_MODEL.md → leaveMoves)
// ─────────────────────────────────────────────────────────────────────────────

describe('leaveMoves (leave put right when a line changes)', () => {
    // Every person is INVENTED, the admin included, as in the alUploads tests below.
    const ADMIN = 'A. Clerkson', WHO = 'B. Example';
    const movingAdminDb = () => testEnv.authenticatedContext('uid_lm_admin', memberClaims(ADMIN, { admin: true })).firestore();
    const LOG = () => ({ memberName: WHO, moveFrom: '2027-01-17', savedAt: serverTimestamp(), savedBy: ADMIN, appVersion: APP_VERSION,
        added: [`${WHO}|2027-02-10`], removed: [`${WHO}|2027-01-20`, `${WHO}|2027-02-12`],
        removedReplaced: [`${WHO}|2027-02-12|shift`], removedYears: [`${WHO}|2027-01-20|2026`] });
    const UNDO = () => ({ undoneAt: serverTimestamp(), undoneBy: ADMIN, undone: LOG().added, restored: LOG().removed });
    /** @param {any} db */ const fresh = db => doc(collection(db, 'leaveMoves'));
    /** @param {Promise<any>} pr @param {string} what */
    async function refused(pr, what) {
        try { await assertFails(pr); } catch (e) { throw new Error(`${what}: ${e instanceof Error ? e.message : e}`, { cause: e }); }
    }
    async function written(more = {}) {
        const ref = fresh(movingAdminDb());
        await assertSucceeds(setDoc(ref, { ...LOG(), ...more }));
        return ref;
    }

    test('the admin writes one with the leave it describes, reads it, undoes it once and deletes it', async () => {
        const db = movingAdminDb(), ref = fresh(db), leave = doc(db, 'overrides', 'b_example_2027-02-10_manual');
        // As the card sends it: one transaction, the leave carrying the record's id.
        await assertSucceeds(runTransaction(db, async tx => {
            await tx.get(ref);
            tx.set(leave, { memberName: WHO, date: '2027-02-10', type: 'annual_leave', value: 'AL', note: '', source: 'manual',
                changedBy: ADMIN, createdAt: serverTimestamp(), uploadId: ref.id });
            tx.set(ref, LOG());
        }));
        await assertSucceeds(getDocs(collection(db, 'leaveMoves')));
        await assertSucceeds(updateDoc(ref, UNDO()));
        await refused(updateDoc(ref, UNDO()), 'a second undo');
        await assertSucceeds(deleteDoc(ref));
    });

    test('nobody but the admin reads, writes, undoes or deletes one — the colleague it names included', async () => {
        const { id } = await written();
        const others = [['a manager', managerDb('E. Sample'), 'E. Sample'], ['the colleague named', namedDb(WHO), WHO],
            ['a leftover PIN session', viewerDb(), ADMIN], ['a session with no claim', staffDb(), ADMIN], ['no session', anonDb(), ADMIN]];
        for (const [who, db, name] of others) {
            await refused(setDoc(fresh(db), { ...LOG(), savedBy: name }), `${who} created one`);
            await refused(getDoc(doc(db, 'leaveMoves', id)), `${who} read one`);
            await refused(getDocs(collection(db, 'leaveMoves')), `${who} listed them`);
            await refused(updateDoc(doc(db, 'leaveMoves', id), { ...UNDO(), undoneBy: name }), `${who} undid one`);
            await refused(deleteDoc(doc(db, 'leaveMoves', id)), `${who} deleted one`);
        }
    });

    test('every field is required, nothing else may ride in, and each is held to its shape', async () => {
        const db = movingAdminDb();
        for (const field of Object.keys(LOG())) {
            const log = LOG();
            delete log[field];
            await refused(setDoc(fresh(db), log), `one without ${field}`);
        }
        const many = n => Array.from({ length: n }, (_, i) => `${WHO}|day${i}`);
        for (const [what, more] of Object.entries({
            'an extra field': { note: '' }, 'one born undone': UNDO(),
            'somebody else as its author': { savedBy: WHO }, 'the device’s own clock': { savedAt: Timestamp.now() },
            'a move on no date': { moveFrom: '2027-13-01' }, 'a move that is a number': { moveFrom: 20270117 },
            'no days at all': { added: [], removed: [], removedReplaced: [], removedYears: [] },
            'a string for a list': { added: 'x' }, 'too many added': { added: many(201) }, 'too many returned': { removed: many(201) },
            'more replaced than returned': { removedReplaced: many(3) }, 'more years than returned': { removedYears: many(3) },
            'an empty version': { appVersion: '' }, 'no name': { memberName: '' }, 'a version past 16': { appVersion: '9'.repeat(17) },
            'a name past 60': { memberName: 'x'.repeat(61) }, 'a name that is a list': { memberName: ['x', 'y', 'z'] }, 'a version that is a list': { appVersion: ['1'] },
            // One entry, not in a list: a string has a size too, so only the type check refuses it.
            'a string for the days returned': { removed: 'xyz' }, 'a string for what they replaced': { removedReplaced: 'x' },
            'a string for their years': { removedYears: 'x' },
        })) await refused(setDoc(fresh(db), { ...LOG(), ...more }), what);
        // Only added, or only returned, is a whole confirmation too; and the caps themselves are allowed.
        await written({ removed: [], removedReplaced: [], removedYears: [] });
        await written({ added: [] });
        await written({ added: many(200), removed: many(200) });
        // The days left as they are: optional, a whole confirmation on their own, and held to a number like the rest.
        const none = { added: [], removed: [], removedReplaced: [], removedYears: [] };
        await written({ left: [`${WHO}|2027-02-13`] });
        await written({ left: [] });
        await assertSucceeds(updateDoc(await written({ ...none, left: many(200) }), { ...UNDO(), undone: [], restored: [] }));
        for (const [what, more] of Object.entries({ 'nothing at all, left included': { ...none, left: [] }, 'too many left': { left: many(201) },
            'a string for the days left': { ...none, left: 'xy' } })) await refused(setDoc(fresh(db), { ...LOG(), ...more }), what);
        await refused(setDoc(fresh(adminDb()), { ...LOG(), savedBy: null }), 'an admin token with no bound name');
    });

    test('an undo touches only its own four fields, claims no more than was done, and is the undoer’s own', async () => {
        const ref = await written();
        for (const [what, more] of Object.entries({
            'a changed day list': { added: [] }, 'more undone than added': { undone: ['a', 'b'] }, 'more put back than returned': { restored: ['a', 'b', 'c'] },
            'somebody else’s name': { undoneBy: WHO }, 'the device’s own clock': { undoneAt: Timestamp.now() },
            'a string for the days undone': { undone: 'x' }, 'a string for the days put back': { restored: 'x' },
        })) await refused(updateDoc(ref, { ...UNDO(), ...more }), what);
        await refused(updateDoc(doc(adminDb(), 'leaveMoves', ref.id), { ...UNDO(), undoneBy: null }), 'an undo by nobody, from an admin token with no bound name');
        await assertSucceeds(updateDoc(ref, { ...UNDO(), undone: [], restored: [] }));
    });
});

// ─────────────────────────────────────────────────────────────────────────────
// alUploads — the annual leave uploader's log (v26.11; DATA_MODEL.md → alUploads)
// ─────────────────────────────────────────────────────────────────────────────

describe('alUploads (the annual leave uploader\'s log)', () => {
    // A log names colleagues against their leave days, so every person here is INVENTED, the admin
    // included. `savedBy` must be the writer's own bound name (`memberName()`), so the admin is a
    // member identity that also carries the admin claim, as the real admin's token does.
    const ADMIN = 'A. Clerkson';
    const loggingAdminDb = () => testEnv.authenticatedContext('uid_al_admin', memberClaims(ADMIN, { admin: true })).firestore();
    const LOG = () => ({
        year: 2026,
        fileDigest: 'sha256:' + 'a1'.repeat(32),
        workbookSha256: 'b2'.repeat(32),
        clerksLastSaved: '2026-11-06T14:22:10Z',
        lastSavedByClerk: true,
        savedAt: serverTimestamp(),
        savedBy: ADMIN,
        appVersion: APP_VERSION,
        inLine: ['B. Example|2026-03-02', 'B. Example|2026-03-03', 'C. Specimen|2026-07-14'],
        added: ['B. Example|2026-03-03'],
    });
    const UNDO = () => ({ undoneAt: serverTimestamp(), undoneBy: ADMIN, undone: ['B. Example|2026-03-03'] });
    /** `assertFails`, naming the case that got through — it takes no message of its own.
     *  @param {Promise<any>} pr @param {string} what */
    async function refused(pr, what) {
        try { await assertFails(pr); } catch (e) { throw new Error(`${what}: ${e instanceof Error ? e.message : e}`, { cause: e }); }
    }
    /** A log the admin has written, for the tests that act on one. */
    async function writtenLog() {
        const ref = doc(collection(loggingAdminDb(), 'alUploads'));
        await assertSucceeds(setDoc(ref, LOG()));
        return ref.id;
    }
    /** @param {number} n */
    const entries = (n) => Array.from({ length: n }, (_, i) => `D. Placeholder${i}|2026-05-01`);

    test('the admin writes a log, reads it back, and finds the year\'s logs', async () => {
        const id = await writtenLog();
        const db = loggingAdminDb();
        const snap = await assertSucceeds(getDoc(doc(db, 'alUploads', id)));
        assert.equal(snap.data()?.savedBy, ADMIN);
        await assertSucceeds(getDocs(query(collection(db, 'alUploads'), where('year', '==', 2026))));
    });

    test('nobody but the admin reads, writes, undoes or deletes one', async () => {
        const id = await writtenLog();
        const others = [
            ['a manager', managerDb('E. Sample'), 'E. Sample'],
            ['a member', namedDb('F. Example'), 'F. Example'],
            ['a leftover PIN session', viewerDb(), ADMIN],
            ['a session with no claim', staffDb(), ADMIN],
            ['an anonymous session', anonymousSessionDb(), ADMIN],
            ['no session', anonDb(), ADMIN],
        ];
        for (const [who, db, name] of others) {
            await refused(setDoc(doc(collection(db, 'alUploads')), { ...LOG(), savedBy: name }), `${who} created a log`);
            await refused(getDoc(doc(db, 'alUploads', id)), `${who} read a log`);
            await refused(getDocs(collection(db, 'alUploads')), `${who} listed the logs`);
            await refused(updateDoc(doc(db, 'alUploads', id), { ...UNDO(), undoneBy: name }), `${who} undid a log`);
            await refused(deleteDoc(doc(db, 'alUploads', id)), `${who} deleted a log`);
        }
    });

    test('a log says who made it: the admin is signed in as themselves, and savedBy is their own name', async () => {
        await assertFails(setDoc(doc(collection(loggingAdminDb(), 'alUploads')), { ...LOG(), savedBy: 'B. Example' }));
        // The admin claim on a token with no bound name: memberName() is null, so no name will do.
        await assertFails(setDoc(doc(collection(adminDb(), 'alUploads')), LOG()));
        await refused(setDoc(doc(collection(adminDb(), 'alUploads')), { ...LOG(), savedBy: null }),
            'a log saying nobody made it, from an admin token with no bound name');
    });

    test('savedAt is the server\'s clock, never the device\'s', async () => {
        await assertFails(setDoc(doc(collection(loggingAdminDb(), 'alUploads')), { ...LOG(), savedAt: Timestamp.now() }));
    });

    test('every field is required, and nothing else may ride in', async () => {
        const db = loggingAdminDb();
        for (const field of Object.keys(LOG())) {
            const log = LOG();
            delete log[field];
            await refused(setDoc(doc(collection(db, 'alUploads')), log), `a log without ${field} was accepted`);
        }
        await assertFails(setDoc(doc(collection(db, 'alUploads')), { ...LOG(), note: '' }));
        // An undo's fields are the undo's: a log cannot be born undone.
        await assertFails(setDoc(doc(collection(db, 'alUploads')), { ...LOG(), ...UNDO() }));
    });

    test('each field holds the shape the leave file gives it', async () => {
        const db = loggingAdminDb();
        /** @type {Array<Record<string, any>>} each one changes the log in one way the rules must refuse */
        const bad = [
            { year: 2019 }, { year: 2101 }, { year: '2026' }, { year: 2026.5 },
            { fileDigest: 'a1'.repeat(32) }, { fileDigest: 'sha256:' + 'A1'.repeat(32) },
            { fileDigest: 'sha256:' + 'a'.repeat(63) }, { fileDigest: 'sha256:' + 'a'.repeat(65) },
            { fileDigest: ['sha256:' + 'a1'.repeat(32)] },
            { workbookSha256: 'sha256:' + 'b2'.repeat(32) }, { workbookSha256: 'B2'.repeat(32) }, { workbookSha256: 'b'.repeat(63) },
            { clerksLastSaved: null }, { clerksLastSaved: '2026-11-06' }, { clerksLastSaved: '2026-11-06T14:22:10.000Z' },
            { clerksLastSaved: Timestamp.fromMillis(Date.UTC(2026, 10, 6)) },
            { lastSavedByClerk: 'yes' }, { lastSavedByClerk: 1 },
            { savedBy: null },
            { appVersion: '' }, { appVersion: 'x'.repeat(17) }, { appVersion: 26.11 }, { appVersion: ['26.11'] },
            // One entry, not in a list: a string has a size too, so only the type check refuses it.
            { inLine: 'B. Example|2026-03-02' },
            { inLine: entries(40), added: 'B. Example|2026-03-03' },
            // A Save that brought nothing into line, removed nothing and set no allowance has nothing to record —
            // and an empty `removed` or `allowances` list is not something.
            { inLine: [], added: [] },
            { inLine: [], added: [], removed: [], allowances: [] },
            // Nor may an `added` day ride in with nothing in line (the rules hold `added` inside `inLine`).
            { inLine: [], added: ['B. Example|2026-03-03'], removed: ['B. Example|2026-03-02'] },
            // `startedAt`: a timestamp, at most an hour after the server's clock (a fast phone clock is allowed for).
            { startedAt: '2026-11-06T14:22:10Z' }, { startedAt: Date.UTC(2026, 10, 6) }, { startedAt: null },
            { startedAt: Timestamp.fromMillis(Date.now() + 2 * 60 * 60_000) },
        ];
        for (const change of bad) {
            await refused(setDoc(doc(collection(db, 'alUploads')), { ...LOG(), ...change }),
                `${JSON.stringify(change).slice(0, 80)} was accepted`);
        }
        // Guard the guard: the bounds themselves, and the other answers the file may give.
        // A Save that only REMOVED leave, or only SET allowances, holds nothing in line and is still recorded (1 Dec 2026).
        for (const change of [{ year: 2020 }, { year: 2100 }, { lastSavedByClerk: false }, { lastSavedByClerk: null }, { added: [] },
            { inLine: [], added: [], removed: ['B. Example|2026-03-02'] }, { inLine: [], added: [], allowances: ['B. Example|2026||30'] },
            { startedAt: Timestamp.fromMillis(Date.now() - 5 * 60_000) }, { startedAt: Timestamp.fromMillis(Date.now() + 5 * 60_000) }]) {
            await assertSucceeds(setDoc(doc(collection(db, 'alUploads')), { ...LOG(), ...change }));
        }
    });

    // v26.14, backend-first: a Save whose leave records carry its log's id says so, and its Undo then
    // asks for the id. A log without the flag is still written — the release live before it sends none.
    test('writesMarked: true is accepted, and nothing else; a log without it is still written', async () => {
        const db = loggingAdminDb();
        await assertSucceeds(setDoc(doc(collection(db, 'alUploads')), { ...LOG(), writesMarked: true }));
        await assertSucceeds(setDoc(doc(collection(db, 'alUploads')), LOG()));
        for (const writesMarked of [false, 'true', 1, null, ['true']]) {
            await refused(setDoc(doc(collection(db, 'alUploads')), { ...LOG(), writesMarked }),
                `writesMarked ${JSON.stringify(writesMarked)} was accepted`);
        }
    });

    // Owner, 29 Nov 2026: "the workbook is the highest authority" — a Save also REMOVES leave the app holds
    // and the sheet does not, and its Undo puts it back. Backend-first: the log may carry `removed`, an undo
    // `restored`; both optional, so the release live before writes neither and is still accepted.
    test('removed: an optional list of the days a Save took out, capped like the log', async () => {
        const db = loggingAdminDb();
        await assertSucceeds(setDoc(doc(collection(db, 'alUploads')), { ...LOG(), removed: ['C. Specimen|2026-08-03'] }));
        await assertSucceeds(setDoc(doc(collection(db, 'alUploads')), { ...LOG(), removed: [] }));
        await assertSucceeds(setDoc(doc(collection(db, 'alUploads')), { ...LOG(), removed: entries(4000) }));
        await refused(setDoc(doc(collection(db, 'alUploads')), { ...LOG(), removed: entries(4001) }), 'removed past the cap');
        for (const removed of ['C. Specimen|2026-08-03', null, 3, { a: 1 }]) {
            await refused(setDoc(doc(collection(db, 'alUploads')), { ...LOG(), removed }), `removed ${JSON.stringify(removed)} was accepted`);
        }
    });

    // owner, 29 Nov 2026: a sheet day the app held as an absence can be answered "leave", and the Save writes leave over
    // it; the log names those days so the Undo can put the absence back. Backend-first, like `removed`.
    test('fromAbsence: an optional list of added days that replaced an absence, never more than were added', async () => {
        const db = loggingAdminDb();
        const added = ['C. Specimen|2026-08-03', 'C. Specimen|2026-08-04'];
        await assertSucceeds(setDoc(doc(collection(db, 'alUploads')), { ...LOG(), added, fromAbsence: ['C. Specimen|2026-08-03'] }));
        await assertSucceeds(setDoc(doc(collection(db, 'alUploads')), { ...LOG(), added, fromAbsence: [] }));
        await refused(setDoc(doc(collection(db, 'alUploads')), { ...LOG(), added, fromAbsence: [...added, 'C. Specimen|2026-08-05'] }), 'fromAbsence past added');
        for (const fromAbsence of ['C. Specimen|2026-08-03', null, 3, { a: 1 }]) {
            await refused(setDoc(doc(collection(db, 'alUploads')), { ...LOG(), added, fromAbsence }), `fromAbsence ${JSON.stringify(fromAbsence)} was accepted`);
        }
        const ref = doc(collection(db, 'alUploads'));
        await assertSucceeds(setDoc(ref, { ...LOG(), added }));
        await refused(updateDoc(ref, { ...UNDO(), fromAbsence: [] }), 'an undo that wrote fromAbsence');
    });

    // owner, 29 Nov 2026: leave recorded over a swapped or changed day can be removed, one day at a time; the log keeps
    // what each one replaced so the Undo can put it back as it was. Backend-first, like `fromAbsence`.
    test('removedReplaced: an optional list beside removed, never longer than it, and only at creation', async () => {
        const db = loggingAdminDb();
        const removed = ['C. Specimen|2026-08-03', 'C. Specimen|2026-08-04'];
        await assertSucceeds(setDoc(doc(collection(db, 'alUploads')), { ...LOG(), removed, removedReplaced: ['C. Specimen|2026-08-03|shift'] }));
        await assertSucceeds(setDoc(doc(collection(db, 'alUploads')), { ...LOG(), removed, removedReplaced: [] }));
        await refused(setDoc(doc(collection(db, 'alUploads')), { ...LOG(), removed, removedReplaced: [...removed, 'C. Specimen|2026-08-05'] }), 'removedReplaced past removed');
        await refused(setDoc(doc(collection(db, 'alUploads')), { ...LOG(), removedReplaced: [] }), 'removedReplaced on a log with no removed');
        for (const removedReplaced of ['C. Specimen|2026-08-03|shift', null, 3, { a: 1 }]) {
            await refused(setDoc(doc(collection(db, 'alUploads')), { ...LOG(), removed, removedReplaced }), `removedReplaced ${JSON.stringify(removedReplaced)} was accepted`);
        }
        const ref = doc(collection(db, 'alUploads'));
        await assertSucceeds(setDoc(ref, { ...LOG(), removed }));
        await refused(updateDoc(ref, { ...UNDO(), removedReplaced: [] }), 'an undo that wrote removedReplaced');
    });

    // owner, 30 Nov 2026: the Save will set allowances from the sheet; the log keeps each old and new
    // figure so the Undo can put the old one back. Backend-first.
    test('allowances: an optional list of at most 400, only at creation', async () => {
        const db = loggingAdminDb();
        await assertSucceeds(setDoc(doc(collection(db, 'alUploads')), { ...LOG(), allowances: ['B. Example|2026||24', 'C. Specimen|2026|22|24'] }));
        await assertSucceeds(setDoc(doc(collection(db, 'alUploads')), { ...LOG(), allowances: [] }));
        await refused(setDoc(doc(collection(db, 'alUploads')), { ...LOG(), allowances: entries(401) }), 'allowances past 400');
        for (const allowances of ['B. Example|2026||24', null, 3, { a: 1 }]) {
            await refused(setDoc(doc(collection(db, 'alUploads')), { ...LOG(), allowances }), `allowances ${JSON.stringify(allowances)} was accepted`);
        }
        const ref = doc(collection(db, 'alUploads'));
        await assertSucceeds(setDoc(ref, LOG()));
        await refused(updateDoc(ref, { ...UNDO(), allowances: [] }), 'an undo that wrote allowances');
    });

    // owner, 29 Nov 2026: a sheet leave day the app holds as a SHIFT can be answered "leave"; the log keeps the shift so
    // the Undo can put it back. Backend-first, like `fromAbsence`.
    test('fromShift: an optional list of added days that replaced a shift, never more than were added, only at creation', async () => {
        const db = loggingAdminDb();
        const added = ['C. Specimen|2026-08-03', 'C. Specimen|2026-08-04'];
        await assertSucceeds(setDoc(doc(collection(db, 'alUploads')), { ...LOG(), added, fromShift: ['C. Specimen|2026-08-03|06:20-14:20'] }));
        await assertSucceeds(setDoc(doc(collection(db, 'alUploads')), { ...LOG(), added, fromShift: [] }));
        await refused(setDoc(doc(collection(db, 'alUploads')), { ...LOG(), added, fromShift: [...added, 'C. Specimen|2026-08-05|06:20-14:20'] }), 'fromShift past added');
        for (const fromShift of ['C. Specimen|2026-08-03|06:20-14:20', null, 3, { a: 1 }]) {
            await refused(setDoc(doc(collection(db, 'alUploads')), { ...LOG(), added, fromShift }), `fromShift ${JSON.stringify(fromShift)} was accepted`);
        }
        const ref = doc(collection(db, 'alUploads'));
        await assertSucceeds(setDoc(ref, { ...LOG(), added }));
        await refused(updateDoc(ref, { ...UNDO(), fromShift: [] }), 'an undo that wrote fromShift');
    });

    test('restored: only by the undo, a list, never more than the Save removed — and never on a log that removed nothing', async () => {
        const db = loggingAdminDb();
        const ref = doc(collection(db, 'alUploads'));
        await assertSucceeds(setDoc(ref, { ...LOG(), removed: ['C. Specimen|2026-08-03', 'C. Specimen|2026-08-04'] }));
        await refused(updateDoc(ref, { ...UNDO(), restored: entries(3) }), 'restoring more than was removed');
        await refused(updateDoc(ref, { ...UNDO(), restored: 'C. Specimen|2026-08-03' }), 'a restored list that is a string');
        await refused(updateDoc(ref, { ...UNDO(), removed: [] }), 'an undo that rewrote what was removed');
        await assertSucceeds(updateDoc(ref, { ...UNDO(), restored: ['C. Specimen|2026-08-03'] }));
        await refused(updateDoc(ref, { ...UNDO(), restored: [] }), 'a second undo');
        // A log with no `removed` cannot gain a `restored`; its undo still goes without one.
        const plain = await writtenLog();
        await refused(updateDoc(doc(db, 'alUploads', plain), { ...UNDO(), restored: [] }), 'restored on a log that removed nothing');
        await assertSucceeds(updateDoc(doc(db, 'alUploads', plain), UNDO()));
        // A log may not be born with what an undo restored.
        await refused(setDoc(doc(collection(db, 'alUploads')), { ...LOG(), removed: [], restored: [] }), 'a log born restored');
    });

    test('an undo cannot add writesMarked to a log written without it', async () => {
        const id = await writtenLog();
        await assertFails(updateDoc(doc(loggingAdminDb(), 'alUploads', id), { ...UNDO(), writesMarked: true }));
        await assertSucceeds(updateDoc(doc(loggingAdminDb(), 'alUploads', id), UNDO()));   // the undo alone still goes
    });

    test('the lists are capped: 4,000 days in line at most, and no more added than are in line', async () => {
        const db = loggingAdminDb();
        await assertSucceeds(setDoc(doc(collection(db, 'alUploads')), { ...LOG(), inLine: entries(4000) }));
        await assertFails(setDoc(doc(collection(db, 'alUploads')), { ...LOG(), inLine: entries(4001) }));
        await assertFails(setDoc(doc(collection(db, 'alUploads')), { ...LOG(), added: entries(4) }));
    });

    test('a first catch-up of a realistic size is written and undone', async () => {
        // About what the 6 Nov copy holds: some 1,300 dated days in line, a few hundred of them new.
        const db = loggingAdminDb();
        const ref = doc(collection(db, 'alUploads'));
        await assertSucceeds(setDoc(ref, { ...LOG(), inLine: entries(1300), added: entries(400) }));
        await assertSucceeds(updateDoc(ref, { ...UNDO(), undone: entries(390) }));
    });

    test('the undo: once, at the server\'s clock, by the admin as themselves, and nothing else moves', async () => {
        const db = loggingAdminDb();
        const id = await writtenLog();
        const ref = doc(db, 'alUploads', id);
        await refused(updateDoc(ref, { ...UNDO(), undoneAt: Timestamp.now() }), 'an undo at the device\'s clock');
        await refused(updateDoc(ref, { ...UNDO(), undoneBy: 'B. Example' }), 'an undo naming somebody else');
        await refused(updateDoc(doc(adminDb(), 'alUploads', id), UNDO()), 'an undo by an admin with no bound name');
        await refused(updateDoc(doc(adminDb(), 'alUploads', id), { ...UNDO(), undoneBy: null }),
            'an undo saying nobody made it, from an admin token with no bound name');
        await refused(updateDoc(ref, { undoneAt: serverTimestamp(), undoneBy: ADMIN }), 'an undo with no list of what it removed');
        await refused(updateDoc(ref, { ...UNDO(), undone: entries(2) }), 'an undo removing more than the Save added');
        await refused(updateDoc(ref, { ...UNDO(), inLine: ['B. Example|2026-03-02'] }), 'an undo that rewrote what was in line');
        await refused(updateDoc(ref, { added: [] }), 'a rewrite with no undo at all');
        await assertSucceeds(updateDoc(ref, UNDO()));
        await refused(updateDoc(ref, { ...UNDO(), undone: [] }), 'a second undo');
        const after = (await getDoc(ref)).data();
        assert.deepEqual(after?.undone, ['B. Example|2026-03-03']);
        assert.deepEqual(after?.inLine, LOG().inLine, 'what the Save brought into line is still on the log');
        // What an undo removed is a list too: one entry as a string has a size, and would fit here.
        const wide = doc(collection(db, 'alUploads'));
        await assertSucceeds(setDoc(wide, { ...LOG(), inLine: entries(40), added: entries(40) }));
        await refused(updateDoc(wide, { ...UNDO(), undone: 'B. Example|2026-03-03' }), 'an undo whose list is a string');
    });

    test('a create sent again is refused, so the Save writes its log in a transaction that reads first', async () => {
        // When a create's answer is lost, the SDK sends it again. The copy finds the log already there,
        // so it is an UPDATE, and its savedAt is a new server time: the undo-only rule refuses it.
        const db = loggingAdminDb();
        const ref = doc(collection(db, 'alUploads'));
        await assertSucceeds(setDoc(ref, LOG()));
        await assertFails(setDoc(ref, LOG()));
        // The shape the Save will use instead: read inside the transaction, write only if absent.
        const writeOnce = () => runTransaction(db, async (tx) => {
            const there = await tx.get(ref);
            if (there.exists()) return 'already written';
            tx.set(ref, LOG());
            return 'written';
        });
        const fresh = doc(collection(db, 'alUploads'));
        const writeFresh = () => runTransaction(db, async (tx) => {
            if ((await tx.get(fresh)).exists()) return 'already written';
            tx.set(fresh, LOG());
            return 'written';
        });
        assert.equal(await assertSucceeds(writeOnce()), 'already written');
        assert.equal(await assertSucceeds(writeFresh()), 'written');
        assert.equal(await assertSucceeds(writeFresh()), 'already written');
    });

    test('the admin deletes a log: it names people, so it is kept no longer than it is needed', async () => {
        const id = await writtenLog();
        await assertSucceeds(deleteDoc(doc(loggingAdminDb(), 'alUploads', id)));
    });
});

describe('linkTargetSets — saved generator target sets, per-creator write (v21.04)', () => {
    // The one promise: anyone may save a NEW set; only the creator (or admin) may overwrite or
    // delete one. Every case here has a client-side twin in link-designer-target-sets.test.mjs — that copy
    // drives the Save button, THIS is the protection, and the two must answer alike.
    const SET = (createdBy = 'G. Miller', updatedBy = createdBy) => ({
        name: 'Set A',
        slots: [{ time: '06:20-14:20', weekday: 1, sat: 1, sun: 0 }],
        spareLines: 4,
        createdBy, updatedBy,
        updatedAt: serverTimestamp(),
    });
    /** A set already on the server, owned by G. Miller, written past the rules. */
    async function seedSet(id, createdBy = 'G. Miller') {
        await testEnv.withSecurityRulesDisabled(async ctx => {
            await setDoc(doc(ctx.firestore(), 'linkTargetSets', id),
                { ...SET(createdBy), updatedAt: new Date() });
        });
    }
    const designerAs = (name, uidSuffix) =>
        testEnv.authenticatedContext('uid_' + uidSuffix, memberClaims(name, { linksDesigner: true })).firestore();

    test('read matches linkDesigns: named yes, admin yes, anonymous and claim-less no', async () => {
        await assertSucceeds(getDocs(collection(namedDb('S. Siexample'), 'linkTargetSets')));
        await assertSucceeds(getDocs(collection(adminDb(), 'linkTargetSets')));
        await assertFails(getDocs(collection(anonDb(), 'linkTargetSets')));
        await assertFails(getDocs(collection(staffDb(), 'linkTargetSets')));
    });

    test('a designer can CREATE a set owned as THEMSELVES', async () => {
        await assertSucceeds(setDoc(doc(designerAs('S. Siexample', 'siexample'), 'linkTargetSets', uid()),
            SET('S. Siexample')));
    });

    test('a designer CANNOT create a set owned as somebody else — ownership is not forgeable', async () => {
        await assertFails(setDoc(doc(designerAs('S. Siexample', 'siexample'), 'linkTargetSets', uid()),
            SET('G. Miller', 'S. Siexample')));
    });

    test('THE PROMISE: a colleague cannot overwrite the creator\'s set', async () => {
        const id = uid();
        await seedSet(id, 'G. Miller');
        await assertFails(setDoc(doc(designerAs('S. Siexample', 'siexample'), 'linkTargetSets', id),
            { ...SET('G. Miller', 'S. Siexample') }));
    });

    test('…and cannot delete it either — losing the set is the whole thing being prevented', async () => {
        const id = uid();
        await seedSet(id, 'G. Miller');
        await assertFails(deleteDoc(doc(designerAs('S. Siexample', 'siexample'), 'linkTargetSets', id)));
    });

    // The claim is asked for at the DELETE too, not only the name (test audit, Dec 2026: with the delete opened
    // to any member this suite passed). The case it decides is a designer taken off the list, whose sets are
    // still in their name.
    test('a creator who is no longer a designer can neither overwrite nor delete their own set — the claim is asked for, not only the name', async () => {
        const id = uid();
        await seedSet(id, 'S. Siexample');
        await assertFails(setDoc(doc(namedDb('S. Siexample'), 'linkTargetSets', id), SET('S. Siexample')));
        await assertFails(deleteDoc(doc(namedDb('S. Siexample'), 'linkTargetSets', id)));
        await assertSucceeds(deleteDoc(doc(designerAs('S. Siexample', 'siexample'), 'linkTargetSets', id)));   // the control
    });

    test('the creator CAN overwrite and delete their own set', async () => {
        const id = uid();
        await seedSet(id, 'G. Miller');
        const mine = designerAs('G. Miller', 'miller');
        await assertSucceeds(setDoc(doc(mine, 'linkTargetSets', id), SET('G. Miller')));
        await assertSucceeds(deleteDoc(doc(mine, 'linkTargetSets', id)));
    });

    test('the ADMIN can overwrite and delete anyone\'s set (break-glass, as the design bin has)', async () => {
        const id = uid();
        await seedSet(id, 'S. Siexample');
        const adminNamed = testEnv.authenticatedContext('uid_admin', memberClaims('G. Miller', { admin: true })).firestore();
        await assertSucceeds(setDoc(doc(adminNamed, 'linkTargetSets', id), SET('S. Siexample', 'G. Miller')));
        await assertSucceeds(deleteDoc(doc(adminNamed, 'linkTargetSets', id)));
    });

    test('an overwrite may not MOVE createdBy — ownership is not transferable by editing', async () => {
        const id = uid();
        await seedSet(id, 'G. Miller');
        // Even the creator cannot hand the set to somebody else (nor, more to the point, can a
        // future client bug silently re-own every set it touches).
        await assertFails(setDoc(doc(designerAs('G. Miller', 'miller'), 'linkTargetSets', id),
            SET('S. Siexample', 'G. Miller')));
    });

    test('a plain named member (no designer claim) cannot create', async () => {
        await assertFails(setDoc(doc(namedDb('J. Daexample'), 'linkTargetSets', uid()), SET('J. Daexample')));
    });

    test('shape is validated: extra keys, bad types and empty tables are refused', async () => {
        const db = designerAs('S. Siexample', 'siexample');
        await assertFails(setDoc(doc(db, 'linkTargetSets', uid()), { ...SET('S. Siexample'), extra: 1 }));
        await assertFails(setDoc(doc(db, 'linkTargetSets', uid()), { ...SET('S. Siexample'), slots: [] }));
        await assertFails(setDoc(doc(db, 'linkTargetSets', uid()), { ...SET('S. Siexample'), slots: 'x' }));
        await assertFails(setDoc(doc(db, 'linkTargetSets', uid()), { ...SET('S. Siexample'), spareLines: 2.5 }));
        await assertFails(setDoc(doc(db, 'linkTargetSets', uid()), { ...SET('S. Siexample'), name: '' }));
        await assertFails(setDoc(doc(db, 'linkTargetSets', uid()), { ...SET('S. Siexample'), updatedAt: 'now' }));
        // One past each limit; the limits themselves are taken by the test below.
        const row = SET().slots[0];
        for (const over of [{ name: 'n'.repeat(61) }, { slots: Array(61).fill(row) }, { spareLines: 30 }, { spareLines: -1 }]) {
            await mustRefuse(setDoc(doc(db, 'linkTargetSets', uid()), { ...SET('S. Siexample'), ...over }), Object.keys(over)[0]);
        }
    });

    test('a full table at the rules\' own limits is accepted, on a create and an overwrite', async () => {
        const db = designerAs('S. Siexample', 'siexample');
        const id = uid();
        const full = { ...SET('S. Siexample'), name: 'n'.repeat(60), spareLines: 29,
            slots: Array.from({ length: 60 }, (_, i) => ({ time: '06:20-14:20', weekday: i % 3, sat: 1, sun: 0 })) };
        await assertSucceeds(setDoc(doc(db, 'linkTargetSets', id), full));
        await assertSucceeds(setDoc(doc(db, 'linkTargetSets', id), { ...full, spareLines: 0 }));
    });

    // THE SAVE STAMP IS THE WRITER'S, AT THE SERVER'S TIME (16 Dec 2026), as a design's is.
    // `writeIfUnchanged` (link-designer-target-sets-store.js) decides "unchanged" from `updatedAt`, so a
    // stamp a client could choose would blind the creator's and the admin's version checks to each other.
    describe('the save stamp', () => {
        const past = () => Timestamp.fromMillis(Date.UTC(2026, 0, 1));
        test('a backdated updatedAt is refused, on a create and an overwrite', async () => {
            const db = designerAs('S. Siexample', 'siexample');
            await assertFails(setDoc(doc(db, 'linkTargetSets', uid()), { ...SET('S. Siexample'), updatedAt: past() }));
            const id = uid();
            await seedSet(id, 'S. Siexample');
            await assertFails(setDoc(doc(db, 'linkTargetSets', id), { ...SET('S. Siexample'), updatedAt: past() }));
            await assertSucceeds(setDoc(doc(db, 'linkTargetSets', id), SET('S. Siexample')));   // the control
        });
        test('an updatedBy naming somebody else is refused', async () => {
            const db = designerAs('S. Siexample', 'siexample');
            await assertFails(setDoc(doc(db, 'linkTargetSets', uid()), SET('S. Siexample', 'G. Miller')));
            const id = uid();
            await seedSet(id, 'S. Siexample');
            await assertFails(setDoc(doc(db, 'linkTargetSets', id), SET('S. Siexample', 'G. Miller')));
        });
        test('the admin may stamp an overwrite without a bound name — never another time', async () => {
            // adminDb() carries `admin` and no memberName (a break-glass token): the client writes `currentUser ?? ''`.
            const id = uid();
            await seedSet(id, 'S. Siexample');
            await assertSucceeds(setDoc(doc(adminDb(), 'linkTargetSets', id), SET('S. Siexample', '')));
            await assertFails(setDoc(doc(adminDb(), 'linkTargetSets', id), { ...SET('S. Siexample', ''), updatedAt: past() }));
        });
    });
});

// ── A DOCUMENT'S STORED LINK MOVES ONLY WITH ITS FILE (13 Nov 2026) ──────────────────────────
// The SDK sends an upload's record write again when its acknowledgement was lost, possibly hours
// later. If Operations → Document links had moved the record onto a new key in between (the Admin
// SDK, which these rules do not see), the re-send put the first link back, and once the run had taken
// the old key away the stored link opened nothing. So a browser write that keeps the path may not
// change the link. Every collection is checked, because the rule is CALLED once per block, and a call
// left out of one block fails nothing in the other two. The record is seeded with the rules off, as
// the server writes it.
describe('huddles / circulars / newsletters — the stored link moves only with its file', () => {
    const FIRST = 'https://storage.example.com/x?alt=media&token=first';
    const REPLACED = 'https://storage.example.com/x?alt=media&token=after-replace';
    const record = (/** @type {string} */ coll, /** @type {string|null} */ path, /** @type {string} */ url, /** @type {string} */ day) => {
        const { storagePath: _p, ...base } = coll === 'huddles' ? VALID_HUDDLE(day) : VALID_CIRCULAR(day);
        return { ...base, ...(path === null ? {} : { storagePath: path }), storageUrl: url };
    };
    const seed = (/** @type {string} */ coll, /** @type {string} */ id, /** @type {any} */ data) =>
        testEnv.withSecurityRulesDisabled(ctx => setDoc(doc(ctx.firestore(), coll, id), data));

    for (const coll of ['huddles', 'circulars', 'newsletters']) {
        const OURS = `${coll}/2026-06-25-ours.pdf`;
        const NEXT = `${coll}/2026-06-25-next.pdf`;

        test(`${coll}: the SAME path with a different link is refused — the re-send after Replace`, async () => {
            const id = dayId();
            await seed(coll, id, record(coll, OURS, REPLACED, id));
            await assertFails(setDoc(doc(adminDb(), coll, id), record(coll, OURS, FIRST, id)));
        });
        test(`${coll}: the same path with the SAME link is allowed — a re-send with no run between`, async () => {
            const id = dayId();
            await seed(coll, id, record(coll, OURS, FIRST, id));
            await assertSucceeds(setDoc(doc(adminDb(), coll, id), record(coll, OURS, FIRST, id)));
        });
        test(`${coll}: a NEW path is allowed, with its own link — every real upload`, async () => {
            const id = dayId();
            await seed(coll, id, record(coll, OURS, REPLACED, id));
            await assertSucceeds(setDoc(doc(adminDb(), coll, id), record(coll, NEXT, FIRST, id)));
        });
        test(`${coll}: a record from before v13.99, with no storagePath, can still be uploaded over`, async () => {
            const id = dayId();
            await seed(coll, id, record(coll, null, REPLACED, id));
            await assertSucceeds(setDoc(doc(adminDb(), coll, id), record(coll, NEXT, FIRST, id)));
        });
        test(`${coll}: a create is unaffected — there is no record to compare`, async () => {
            const id = dayId();
            await assertSucceeds(setDoc(doc(adminDb(), coll, id), record(coll, OURS, FIRST, id)));
        });
        test(`${coll}: a non-admin is still refused, even writing exactly what is there`, async () => {
            const id = dayId();
            await seed(coll, id, record(coll, OURS, FIRST, id));
            await assertFails(setDoc(doc(namedDb('S. Boyexample'), coll, id), record(coll, OURS, FIRST, id)));
        });
    }
});

// ── THE ADMIN'S REAL UPLOAD WRITER (whole-app fix, 10 Nov 2026) ──────────────────────────────
// `uploadedAt` is pinned to the server's clock on all three document rules. The cases above write a
// literal; this drives the real engine (documents-client.js) the Operations page uploads through, so
// a field the engine gains, or a clock it stops taking from the server, fails here rather than as a
// refused upload. Dates in 2025 keep these documents away from every other case's.
describe('huddles / circulars / newsletters — the real upload writer', () => {
    const pdf = () => new File([new TextEncoder().encode('%PDF-1.7 rules test')], 'doc.pdf', { type: 'application/pdf' });
    const docx = () => new File([new Uint8Array([0x50, 0x4B, 0x03, 0x04, 0x14, 0x00])], 'doc.docx',
        { type: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document' });

    test('every upload the admin can make is accepted, and stamped with the server\'s time', async () => {
        const client = realDocumentClient(adminDb());
        const before = Date.now();
        await client.uploadHuddle('2025-03-03', pdf(), 'G. Miller');
        await client.uploadHuddle('2025-03-04', docx(), 'G. Miller', '<p>The day plan</p>');
        await client.uploadHuddle('2025-03-04', pdf(), 'G. Miller');   // a replacement: an UPDATE
        await client.uploadCircular('2025-03-05', pdf(), 'G. Miller');
        await client.uploadNewsletter('2025-03-06', docx(), 'G. Miller');
        await testEnv.withSecurityRulesDisabled(async ctx => {
            for (const [coll, date] of [['huddles', '2025-03-03'], ['huddles', '2025-03-04'],
                ['circulars', '2025-03-05'], ['newsletters', '2025-03-06']]) {
                const at = (await getDoc(doc(ctx.firestore(), coll, date))).data()?.uploadedAt;
                assert.ok(at instanceof Timestamp && at.toMillis() >= before - 60_000,
                    `${coll}/${date} carries the server's upload time`);
            }
        });
    });

    test('a non-admin\'s upload is still refused', async () => {
        // …and reported as the refusal it is (13 Nov 2026): the engine reads a refused write back from
        // the server before believing it, finds no record of its own, and lets the refusal stand.
        await assert.rejects(realDocumentClient(namedDb('S. Boyexample')).uploadCircular('2025-03-07', pdf(), 'S. Boyexample'),
            (/** @type {any} */ e) => e.code === 'permission-denied');
    });

    // THE SDK'S RE-SEND, END TO END (13 Nov 2026): the real engine, the real SDK and the real rules.
    // Our first write committed and its answer was lost, Operations → Document links then moved the
    // record onto a new key, and the SDK sent our write again. The rules must refuse it, and the engine
    // must read that refusal as its own commit: Replace's link stays, and our file is not rolled back.
    // A lost answer cannot be forced through the real SDK, so the commit and the run are played between
    // the file and the record (`uploadBytes`), on a path fixed so the record can name it in advance.
    test('a re-send refused because Replace moved its link is this upload\'s own commit — nothing is undone', async () => {
        const date = '2025-03-08';
        const OLD = `circulars/${date}-old.pdf`;
        const OURS = `circulars/${date}-ours.pdf`;
        const replaced = `https://storage.example.com/${OURS}?alt=media&token=after-replace`;
        await testEnv.withSecurityRulesDisabled(ctx => setDoc(doc(ctx.firestore(), 'circulars', date),
            { ...VALID_CIRCULAR(date), storagePath: OLD, storageUrl: `https://storage.example.com/${OLD}` }));
        /** @type {string[]} */ const deleted = [];
        const client = realDocumentClient(adminDb(), {
            utils: { versionedDocPath: () => OURS },
            storage: {
                uploadBytes: () => testEnv.withSecurityRulesDisabled(ctx =>
                    updateDoc(doc(ctx.firestore(), 'circulars', date), { storagePath: OURS, storageUrl: replaced })),
                deleteObject: async (/** @type {any} */ r) => { deleted.push(r.fullPath); },
            },
        });
        await client.uploadCircular(date, pdf(), 'G. Miller');
        assert.deepEqual(deleted, [OLD], 'the file it superseded is swept, and ours is NOT rolled back');
        await testEnv.withSecurityRulesDisabled(async ctx => {
            const rec = (await getDoc(doc(ctx.firestore(), 'circulars', date))).data();
            assert.equal(rec?.storagePath, OURS);
            assert.equal(rec?.storageUrl, replaced, 'the re-send put the first link back');
        });
    });
});

// ─────────────────────────────────────────────────────────────────────────────
// pushSubscriptions
// ─────────────────────────────────────────────────────────────────────────────

describe('pushSubscriptions', () => {
    test('a signed-in member can create a valid subscription', async () => {
        await assertSucceeds(setDoc(doc(memberDb(), 'pushSubscriptions', uid()), VALID_SUB()));
    });

    test('unauthenticated cannot create subscription', async () => {
        await assertFails(setDoc(doc(anonDb(), 'pushSubscriptions', uid()), VALID_SUB()));
    });

    // THE FIELD CHECKS ARE RUN AS A SIGNED-IN MEMBER (test audit, 7 Nov 2026). These five used
    // `anonDb()`, which is refused by `request.auth != null` before any field is looked at, so the
    // whole 13-condition validation block could be deleted with all 405 rules tests green. A member
    // passes the sign-in check, so only the field rule can refuse them; the four after them cover the
    // limits nothing tested at all.
    test('a member cannot create with missing endpoint', async () => {
        const { endpoint: _e, ...missing } = VALID_SUB();
        await assertFails(setDoc(doc(memberDb(), 'pushSubscriptions', uid()), missing));
    });

    test('a member cannot create with missing keys.p256dh', async () => {
        await assertFails(
            setDoc(doc(memberDb(), 'pushSubscriptions', uid()), {
                ...VALID_SUB(), keys: { auth: 'xyz789' },
            })
        );
    });

    test('a member cannot create with an extra field in the keys map (hasOnly)', async () => {
        await assertFails(
            setDoc(doc(memberDb(), 'pushSubscriptions', uid()), {
                ...VALID_SUB(), keys: { p256dh: 'abc123', auth: 'xyz789', injected: 'x' },
            })
        );
    });

    test('a member cannot create without subscribedAt', async () => {
        const { subscribedAt: _s, ...missing } = VALID_SUB();
        await assertFails(setDoc(doc(memberDb(), 'pushSubscriptions', uid()), missing));
    });

    test('a member cannot create with empty endpoint string', async () => {
        await assertFails(
            setDoc(doc(memberDb(), 'pushSubscriptions', uid()), { ...VALID_SUB(), endpoint: '' })
        );
    });

    test('a member cannot create with an extra top-level field (hasOnly)', async () => {
        await assertFails(setDoc(doc(memberDb(), 'pushSubscriptions', uid()), { ...VALID_SUB(), injected: 'x' }));
    });

    test('a member cannot create with an endpoint of 2048 characters or more', async () => {
        await assertFails(setDoc(doc(memberDb(), 'pushSubscriptions', uid()),
            { ...VALID_SUB(), endpoint: 'https://fcm.googleapis.com/' + 'x'.repeat(2048) }));
    });

    test('a member cannot create with an oversized p256dh or auth key, keys that are not a map, or an address or key that is no string', async () => {
        await assertFails(setDoc(doc(memberDb(), 'pushSubscriptions', uid()), { ...VALID_SUB(), keys: { p256dh: 'p'.repeat(256), auth: 'a' } }));
        await assertFails(setDoc(doc(memberDb(), 'pushSubscriptions', uid()), { ...VALID_SUB(), keys: { p256dh: 'p', auth: 'a'.repeat(64) } }));
        await assertFails(setDoc(doc(memberDb(), 'pushSubscriptions', uid()), { ...VALID_SUB(), keys: 'p256dh:p,auth:a' }));
        // A list has a size as well, so only the type check refuses it — and the sender could send to none of these.
        const { endpoint, keys } = VALID_SUB();
        for (const bad of [{ endpoint: [endpoint] }, { keys: { ...keys, p256dh: ['abc123'] } }, { keys: { ...keys, auth: ['xyz789'] } }]) {
            await mustRefuse(setDoc(doc(memberDb(), 'pushSubscriptions', uid()), { ...VALID_SUB(), ...bad }), JSON.stringify(bad));
        }
    });

    test('a member cannot create with a subscribedAt that is not a timestamp', async () => {
        await assertFails(setDoc(doc(memberDb(), 'pushSubscriptions', uid()), { ...VALID_SUB(), subscribedAt: '2026-11-07' }));
    });

    test('anon cannot read', async () => {
        await assertFails(getDocs(collection(anonDb(), 'pushSubscriptions')));
    });

    test('auth cannot read (client read disabled — Cloud Function uses Admin SDK)', async () => {
        await assertFails(getDocs(collection(memberDb(), 'pushSubscriptions')));
    });

    // The two readers the rule would most plausibly be opened to (test audit, Dec 2026: opened to the admin, every
    // test here passed). A record is the address a notification is sent to, and whose device it is.
    test('the admin and a manager cannot read the records either — nobody reads them from a browser', async () => {
        const id = uid();
        await testEnv.withSecurityRulesDisabled(async ctx => { await setDoc(doc(ctx.firestore(), 'pushSubscriptions', id), { endpoint: 'https://push.example/x' }); });
        const adminNamed = testEnv.authenticatedContext('uid_admin_push', memberClaims('G. Miller', { admin: true })).firestore();
        for (const [who, db] of /** @type {Array<[string, any]>} */ ([['the admin', adminDb()], ['the admin, signed in by name', adminNamed], ['a manager', managerDb('S. Stewart')]])) {
            await assertFails(getDocs(collection(db, 'pushSubscriptions')), who);
            await assertFails(getDoc(doc(db, 'pushSubscriptions', id)), who);
        }
    });

    test('unauthenticated cannot delete', async () => {
        const id = uid();
        await setDoc(doc(memberDb(), 'pushSubscriptions', id), VALID_SUB());
        await assertFails(deleteDoc(doc(anonDb(), 'pushSubscriptions', id)));
    });

    test('auth can delete', async () => {
        const id = uid();
        await setDoc(doc(memberDb(), 'pushSubscriptions', id), VALID_SUB());
        await assertSucceeds(deleteDoc(doc(memberDb(), 'pushSubscriptions', id)));
    });

    // ── Per-owner ownership (A5, F-SEC-5) ───────────────────────────────────────────
    test('can create with owner === own uid', async () => {
        await assertSucceeds(
            setDoc(doc(memberDb('uid_owner'), 'pushSubscriptions', uid()), { ...VALID_SUB(), owner: 'uid_owner' })
        );
    });

    test('cannot create claiming a FOREIGN owner uid', async () => {
        await assertFails(
            setDoc(doc(memberDb('uid_owner'), 'pushSubscriptions', uid()), { ...VALID_SUB(), owner: 'someone_else' })
        );
    });

    test('owner can delete their OWN (owner-stamped) subscription', async () => {
        const id = uid();
        await setDoc(doc(memberDb('uid_owner'), 'pushSubscriptions', id), { ...VALID_SUB(), owner: 'uid_owner' });
        await assertSucceeds(deleteDoc(doc(memberDb('uid_owner'), 'pushSubscriptions', id)));
    });

    test('a DIFFERENT authed identity cannot delete an owner-stamped subscription', async () => {
        const id = uid();
        await setDoc(doc(memberDb('uid_owner'), 'pushSubscriptions', id), { ...VALID_SUB(), owner: 'uid_owner' });
        await assertFails(deleteDoc(doc(memberDb('uid_intruder'), 'pushSubscriptions', id)));
    });

    test('legacy (no-owner) subscription stays deletable by any member (backward-compat escape)', async () => {
        const id = uid();
        await setDoc(doc(memberDb('uid_owner'), 'pushSubscriptions', id), VALID_SUB()); // no owner field
        await assertSucceeds(deleteDoc(doc(memberDb('uid_other'), 'pushSubscriptions', id)));
    });

    // THE DELETE HALF OF THE v24.56 SWEEP (whole-app fix, 10 Nov 2026). Create and update asked for a
    // known identity from v24.56; delete still asked only for a session, so a token from the
    // anonymous provider (still enabled on the project) could delete any owner-less record by id.
    test('an ANONYMOUS session cannot delete a legacy (no-owner) subscription', async () => {
        const id = uid();
        await setDoc(doc(memberDb('uid_owner'), 'pushSubscriptions', id), VALID_SUB()); // no owner field
        await assertFails(deleteDoc(doc(anonymousSessionDb(), 'pushSubscriptions', id)));
        await assertFails(deleteDoc(doc(staffDb(), 'pushSubscriptions', id)));
    });

    // A SIGN-OUT AFTER AN EARLIER SIGN-OUT (whole-app fix, 10 Nov 2026). Signing out deletes this
    // device's record and keeps the browser subscription, and only a signed-in Calendar load saves the
    // record again. A member who next signs in on another page and signs out again deletes a record
    // that is not there: `resource` is null, `resource.data` was an error, the delete was refused, and
    // `releaseDevicePush` (notif.js) read the refusal as "not the owner" and dropped the browser
    // subscription — notifications off, with nobody having switched them off. Same shape, and same
    // remedy, as deleting an override that is already gone (v25.07).
    test('a member or the admin CAN delete a subscription that is already gone — a no-op', async () => {
        await assertSucceeds(deleteDoc(doc(memberDb('uid_owner'), 'pushSubscriptions', goneId())));
        await assertSucceeds(deleteDoc(doc(adminDb(), 'pushSubscriptions', goneId())));
    });

    test('…but a session that could not delete a real one cannot delete a missing one either', async () => {
        await assertFails(deleteDoc(doc(anonDb(), 'pushSubscriptions', goneId())));
        await assertFails(deleteDoc(doc(anonymousSessionDb(), 'pushSubscriptions', goneId())));
        await assertFails(deleteDoc(doc(viewerDb(), 'pushSubscriptions', goneId())));
    });

    test('owner can UPDATE their own owner-stamped subscription', async () => {
        const id = uid();
        await setDoc(doc(memberDb('uid_owner'), 'pushSubscriptions', id), { ...VALID_SUB(), owner: 'uid_owner' });
        await assertSucceeds(
            setDoc(doc(memberDb('uid_owner'), 'pushSubscriptions', id), { ...VALID_SUB(), owner: 'uid_owner' })
        );
    });

    test('a DIFFERENT identity cannot OVERWRITE an owner-stamped subscription by re-labelling it (update owner re-check)', async () => {
        // Mirrors the per-owner DELETE rule: update must re-check the EXISTING doc's owner, not just
        // the incoming value — otherwise a session that knew the doc id could hijack another user's
        // subscription by stamping its own uid as owner.
        // Since Oct 2026 the SAME BROWSER may take its record over (same endpoint and keys, below), so
        // the intruder modelled here is the one the rule exists for: they know the document but not
        // the keys, which live only in the victim's browser and in this unreadable record.
        const id = uid();
        await setDoc(doc(memberDb('uid_owner'), 'pushSubscriptions', id), { ...VALID_SUB(), owner: 'uid_owner' });
        await assertFails(
            setDoc(doc(memberDb('uid_intruder'), 'pushSubscriptions', id),
                { ...VALID_SUB(), keys: { p256dh: 'guessed', auth: 'guessed' }, owner: 'uid_intruder' })
        );
    });

    test('the SAME browser may take its record over when the device changes hands (Oct 2026)', async () => {
        // A session that ended without a sign-out left the record owned by the last member; the next
        // member on that phone re-saves the identical endpoint and keys, and now may.
        const id = uid();
        await setDoc(doc(memberDb('uid_owner'), 'pushSubscriptions', id), { ...VALID_SUB(), owner: 'uid_owner' });
        await assertSucceeds(
            setDoc(doc(memberDb('uid_next'), 'pushSubscriptions', id), { ...VALID_SUB(), owner: 'uid_next' })
        );
    });

    test('…but not by pointing it at another endpoint', async () => {
        const id = uid();
        await setDoc(doc(memberDb('uid_owner'), 'pushSubscriptions', id), { ...VALID_SUB(), owner: 'uid_owner' });
        await assertFails(setDoc(doc(memberDb('uid_next'), 'pushSubscriptions', id),
            { ...VALID_SUB(), endpoint: 'https://fcm.googleapis.com/fcm/send/elsewhere', owner: 'uid_next' }));
    });

    test('a legacy (no-owner) subscription can still be CLAIMED by the same device (re-subscribe hardening path)', async () => {
        const id = uid();
        await setDoc(doc(memberDb('uid_owner'), 'pushSubscriptions', id), VALID_SUB()); // no owner field
        await assertSucceeds(
            setDoc(doc(memberDb('uid_other'), 'pushSubscriptions', id), { ...VALID_SUB(), owner: 'uid_other' })
        );
    });
    test('a legacy (no-owner) subscription CANNOT be repointed at another endpoint (v24.56)', async () => {
        // Anybody could otherwise rewrite a colleague's record to a URL of their own, and the
        // colleague's notifications would stop with nothing to say why.
        const id = uid();
        await setDoc(doc(memberDb('uid_owner'), 'pushSubscriptions', id), VALID_SUB());
        await assertFails(setDoc(doc(memberDb('uid_other'), 'pushSubscriptions', id),
            { ...VALID_SUB(), endpoint: 'https://fcm.googleapis.com/fcm/send/somebody-else', owner: 'uid_other' }));
    });
    test('an ANONYMOUS session cannot write a subscription, an error report or a counter (v24.56)', async () => {
        // The anonymous provider is still enabled on the project, so anybody with the public API
        // key can mint one of these. `staffDb` is exactly that: a uid and no claims.
        await assertFails(setDoc(doc(staffDb(), 'pushSubscriptions', uid()), VALID_SUB()));
        await assertFails(setDoc(doc(staffDb(), 'clientErrors', uid()), VALID_ERROR()));
        await assertFails(setDoc(doc(staffDb(), 'analytics', 'activeAccounts'), { months: {}, daily: {} }));
    });
});

// ── A SIGN-IN FROM BEFORE THE MEMBER'S LAST RESET SAVES NO RECORD (13 Nov 2026) ──────────────────
// A reset revokes the member's sessions, but a token still inside its hour passed this rule, so a lost
// phone opened in that hour saved its record again — after a lost-phone reset had deleted it — and went
// on receiving the member's targeted notices. The rule compares the token's `auth_time` (the sign-in it
// descends from, in whole seconds) with `passwordStatus/{member}.resetAt`. The test library builds each
// token from the claims it is handed, over its own defaults, so `auth_time` is set here exactly as
// Firebase Auth sets it; `iat` is the same moment, so each token is one minted at that sign-in and still
// inside its hour. Every case has its own member: the emulator keeps documents for the whole run.
describe('pushSubscriptions — a sign-in from before the member\'s last reset saves no record', () => {
    // A reset ten minutes ago, at .300 of its second, so the same second has room on either side of it.
    const SEC = Math.floor(Date.now() / 1000) - 600;
    const RESET_MS = SEC * 1000 + 300;
    const uidOf = (/** @type {string} */ name) => `uid_${name.replace(/\W/g, '')}`;
    /** A member's Firestore as a sign-in at `authTimeSec` (whole seconds) gives it, under its own uid. */
    const signedInAt = (/** @type {string} */ name, /** @type {number} */ authTimeSec) =>
        testEnv.authenticatedContext(uidOf(name), memberClaims(name, { auth_time: authTimeSec, iat: authTimeSec })).firestore();
    /** The member's push record saved from that sign-in — a new one, or the re-save of `id`. */
    const save = (/** @type {string} */ name, /** @type {number} */ authTimeSec, id = uid()) =>
        setDoc(doc(signedInAt(name, authTimeSec), 'pushSubscriptions', id), { ...VALID_SUB(), owner: uidOf(name) });
    /** What the server writes: `resetAt` on a reset, a new account, a take-back or a re-enable. */
    const status = (/** @type {string} */ name, /** @type {Record<string, any>} */ data) =>
        testEnv.withSecurityRulesDisabled(ctx => setDoc(doc(ctx.firestore(), 'passwordStatus', name), data));
    const resetAt = (/** @type {string} */ name, ms = RESET_MS) => status(name, { resetAt: Timestamp.fromMillis(ms) });
    /** The member's own record, already saved — the daily re-save is an UPDATE of it. */
    const ownRecord = async (/** @type {string} */ name) => {
        const id = uid();
        await testEnv.withSecurityRulesDisabled(ctx => setDoc(doc(ctx.firestore(), 'pushSubscriptions', id),
            { ...VALID_SUB(), owner: uidOf(name) }));
        return id;
    };

    test('signed in BEFORE the reset: a new record is refused — the lost phone in its last hour', async () => {
        await resetAt('R. Before');
        await assertFails(save('R. Before', SEC - 1800));
    });
    test('signed in BEFORE the reset: the re-save of its own record is refused too', async () => {
        await resetAt('R. Resave');
        await assertFails(save('R. Resave', SEC - 1800, await ownRecord('R. Resave')));
    });
    test('signed in AFTER the reset: a new record and a re-save are both allowed', async () => {
        await resetAt('R. After');
        await assertSucceeds(save('R. After', SEC + 300));
        await assertSucceeds(save('R. After', SEC + 300, await ownRecord('R. After')));
    });
    test('no passwordStatus record, or one with no resetAt: allowed, however old the sign-in', async () => {
        await assertSucceeds(save('R. Nostatus', SEC - 86400));
        await status('R. Ownpassword', { passwordSetAt: Timestamp.fromMillis(RESET_MS) });
        await assertSucceeds(save('R. Ownpassword', SEC - 86400));
    });
    test('the reset\'s own second reads as before it; a second later is always after it', async () => {
        // `auth_time` is whole seconds and `resetAt` is finer: a sign-in in second SEC may have been
        // before the reset at SEC.300 or after it, and is refused either way — the safe direction.
        await resetAt('R. Second');
        await assertFails(save('R. Second', SEC));
        await assertSucceeds(save('R. Second', SEC + 1));
    });
    test('a reset on a whole second: a sign-in in that second is at or after it, and allowed', async () => {
        await resetAt('R. Whole', SEC * 1000);
        await assertSucceeds(save('R. Whole', SEC));
        await assertFails(save('R. Whole', SEC - 1));
    });
    test('a token bound to no member is judged by the other clauses, as before', async () => {
        // An admin-only token: no member to look a reset up for, so nothing to compare — and no error.
        // No record is consulted for it at all. Without the `memberName() == null` guard the rule would
        // look one up under the null name, which a path reads as the word "null" (measured: a mutation
        // dropping the guard passed every other case here), so a record of that name is planted to show
        // that it is never read.
        await resetAt('null');
        const adminOnly = testEnv.authenticatedContext('uid_admin_only', { admin: true, email: 'g.miller@myb-roster.local', auth_time: 1, iat: 1 }).firestore();
        await assertSucceeds(setDoc(doc(adminOnly, 'pushSubscriptions', uid()), { ...VALID_SUB(), owner: 'uid_admin_only' }));
        // …and a leftover staff-PIN session is refused, reset or none: it is not a known identity.
        await assertFails(setDoc(doc(viewerDb(), 'pushSubscriptions', uid()), VALID_SUB()));
    });
    test('the delete is unchanged: a sign-in from before the reset may still remove its own record', async () => {
        // Sign-out, and a session the reset refuses, RELEASE the record (`releaseDevicePush`); a refusal
        // there would leave exactly the record this rule is keeping from coming back.
        await resetAt('R. Release');
        const id = await ownRecord('R. Release');
        await assertSucceeds(deleteDoc(doc(signedInAt('R. Release', SEC - 1800), 'pushSubscriptions', id)));
    });
});

// ─────────────────────────────────────────────────────────────────────────────
// analytics (anonymous usage counters)
// ─────────────────────────────────────────────────────────────────────────────

describe('analytics', () => {
    // ── THE MONTH IS THE PRESENT ONE (whole-app fix, 10 Nov 2026) ─────────────────────────────
    // The rules accept a `pv_`/`perf_` document only for this month or one either side, by the
    // SERVER's clock (UTC), so every case here writes a month computed at the moment it runs, never a
    // literal. These cases used twelve different months purely to stay out of each other's way; with
    // three writable months, `beforeEach` clears those documents instead, so each case still starts
    // from a document that does not exist.
    /** "YYYY-MM", `offset` months from now by UTC — the clock the rules read. */
    const monthAt = (offset = 0) => {
        const now = new Date();
        const d = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() + offset, 1));
        return `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, '0')}`;
    };
    const pvId = (offset = 0) => `pv_${monthAt(offset)}`;
    const perfId = (offset = 0) => `perf_${monthAt(offset)}`;
    const VALID_PV = () => ({ month: monthAt(), counts: { calendar: 1, paycalc: 1 } });
    const VALID_ACTIVE = () => ({ months: { '2026-06': 3 }, daily: { '2026-06-25': 2 } });
    const VALID_PERF = () => ({ month: monthAt(), samples: { '14_88|calendar|ttfb|lt500ms|browser|4g': 3 } });

    beforeEach(async () => {
        await testEnv.withSecurityRulesDisabled(async ctx => {
            for (const offset of [-1, 0, 1]) {
                await deleteDoc(doc(ctx.firestore(), 'analytics', pvId(offset)));
                await deleteDoc(doc(ctx.firestore(), 'analytics', perfId(offset)));
            }
        });
    });

    test('admin can read', async () => {
        await assertSucceeds(getDoc(doc(adminDb(), 'analytics', pvId())));
    });

    test('staff (non-admin) cannot read — a member, and a manager, whose claim is for leave and shifts', async () => {
        await assertFails(getDoc(doc(memberDb(), 'analytics', pvId())));
        await assertFails(getDoc(doc(managerDb('S. Boyexample'), 'analytics', pvId())));
    });

    test('anon cannot read', async () => {
        await assertFails(getDoc(doc(anonDb(), 'analytics', pvId())));
    });

    test('auth can write a page-view counter doc', async () => {
        await assertSucceeds(setDoc(doc(memberDb(), 'analytics', pvId()), VALID_PV()));
    });

    // The Trains page retired on 20 Dec 2026: a device still on an older release writes its page view, and is refused.
    test('auth can no longer write the retired Trains page-view counter', async () => {
        await assertFails(setDoc(doc(memberDb(), 'analytics', pvId()), {
            month: monthAt(), counts: { trains: 1 },
        }));
    });

    test('auth can write the new link page-view counter (v25.06), and only as a number', async () => {
        await assertSucceeds(setDoc(doc(memberDb(), 'analytics', pvId()), {
            month: monthAt(), counts: { newlink: 1 },
        }));
        await assertFails(setDoc(doc(memberDb(), 'analytics', pvId(1)), {
            month: monthAt(1), counts: { newlink: 'one' },
        }));
    });

    test('auth can write the eight document/guide OPEN counters (v18.20; the fifth guide v20.05)', async () => {
        // Huddle/Circular/Newsletter opens + all five guide opens share the pv_ counts map.
        await assertSucceeds(setDoc(doc(memberDb(), 'analytics', pvId()), {
            month: monthAt(),
            counts: { huddle: 1, circular: 2, newsletter: 3,
                      'guide-staff': 4, 'guide-paycalc': 5, 'guide-railcard': 6, 'guide-fip': 7, 'guide-rangers': 8 },
        }));
    });

    test('auth can write the six Travel link counters and the Travel button\'s, and only as whole numbers (20 and 21 Dec 2026)', async () => {
        await assertSucceeds(setDoc(doc(memberDb(), 'analytics', pvId()), {
            month: monthAt(), counts: { 'train-board': 1, 'train-rtt': 2, 'train-disruptions': 3, 'train-tfl': 4, 'train-planner': 5, 'train-signals': 6, 'travel-sheet': 7 },
        }));
        await assertFails(setDoc(doc(memberDb(), 'analytics', pvId(1)), {
            month: monthAt(1), counts: { 'travel-sheet': 'one' },
        }));
        await assertFails(setDoc(doc(memberDb(), 'analytics', pvId(1)), {
            month: monthAt(1), counts: { 'train-board': 'one' },
        }));
        await assertFails(setDoc(doc(memberDb(), 'analytics', pvId(1)), {
            month: monthAt(1), counts: { 'train-tfl': 'one' },
        }));
    });

    test('an UNKNOWN counts key is still rejected (open-id allowlist has teeth)', async () => {
        // This used 'guide-staff' until v19.95, when that became a real id — a teeth test whose
        // example is promoted to legal quietly stops having teeth, and would have gone green here
        // for the wrong reason. The key below is deliberately not on any roadmap.
        await assertFails(setDoc(doc(memberDb(), 'analytics', pvId()), {
            month: monthAt(), counts: { 'guide-nonexistent': 1 },
        }));
    });

    // EVERY id on the rules' own list, because each has its own line there: a string stored in one is read as nought by
    // the Usage card, so that page's bar is gone for the month, and `increment` then starts it again from one.
    test('every counter the rules allow must be a whole number', async () => {
        const list = /function pvCountIds\(\) \{\s*return \[([\s\S]*?)\];/.exec(readFileSync(join(__dir, 'firestore.rules'), 'utf8'))?.[1] ?? '';
        const ids = [...list.matchAll(/'([^']+)'/g)].map(m => m[1]);
        assert.ok(ids.length >= 15 && ids.includes('huddle'), `the rules' list was not read: ${ids}`);
        for (const id of ids) {
            await mustRefuse(setDoc(doc(memberDb(), 'analytics', pvId()), { month: monthAt(), counts: { [id]: 'lots' } }), id);
        }
        await assertSucceeds(setDoc(doc(memberDb(), 'analytics', pvId()), { month: monthAt(), counts: Object.fromEntries(ids.map(id => [id, 1])) }));
    });

    // A RETIRED ID (whole-app fix, 10 Nov 2026). Rules judge the RESULTING document, and the allowlist
    // used to be applied to every key in it. So an id taken off the list — which the parity test
    // demands as soon as no client writes it — left this month's document holding a key the list
    // refused, and every later page view, on every page, was refused until the month ended (the
    // writer swallows the refusal, so the Usage card just stopped). The list now judges what a
    // write ADDS or CHANGES; a key the document already holds is left alone.
    // Both this UTC month and the month the real writer names by the local clock (the same month
    // except near a boundary); `beforeEach` clears either.
    const seedWithRetiredId = () => testEnv.withSecurityRulesDisabled(async ctx => {
        for (const month of new Set([monthAt(), monthKey(new Date())])) {
            await setDoc(doc(ctx.firestore(), 'analytics', `pv_${month}`),
                { month, counts: { calendar: 4, 'retired-page': 2 } });
        }
    });

    test('an id retired from the allowlist mid-month does not stop the month\'s other counters', async () => {
        await seedWithRetiredId();
        await assertSucceeds(setDoc(doc(memberDb(), 'analytics', pvId()),
            { month: monthAt(), counts: { calendar: increment(1) } }, { merge: true }));
        // …and the real writer, which is what every page calls.
        /** @type {Promise<unknown>[]} */ const writes = [];
        const client = realAnalyticsClient(memberDb(), { setDoc: recording(setDoc, writes) });
        client.recordPageView('admin');
        client.recordPageView('huddle');
        assert.equal(writes.length, 2, 'each call wrote once');
        for (const w of writes) await assertSucceeds(w);
    });

    test('…but no write may add an id that is not on the list, or change a retired one', async () => {
        await seedWithRetiredId();
        await assertFails(setDoc(doc(memberDb(), 'analytics', pvId()),
            { month: monthAt(), counts: { 'retired-page': increment(1) } }, { merge: true }));
        await assertFails(setDoc(doc(memberDb(), 'analytics', pvId()),
            { month: monthAt(), counts: { 'guide-nonexistent': increment(1) } }, { merge: true }));
        await assertFails(setDoc(doc(adminDb(), 'analytics', pvId()),
            { month: monthAt(), counts: { 'retired-page': 9 } }, { merge: true }));
    });

    // A MONTH NOBODY IS IN (whole-app fix, 10 Nov 2026). The id was pinned to a YYYY-MM SHAPE and
    // not to the present, so any member could create a document for any of 120,000
    // months in each family — documents no client can delete. One month either side stays open: the
    // client names the month by its own clock, which runs ahead of UTC in London summer time.
    test('a counter for this month or one either side is accepted', async () => {
        for (const offset of [-1, 0, 1]) {
            await assertSucceeds(setDoc(doc(memberDb(), 'analytics', pvId(offset)),
                { month: monthAt(offset), counts: { calendar: increment(1) } }, { merge: true }));
            await assertSucceeds(setDoc(doc(memberDb(), 'analytics', perfId(offset)),
                { month: monthAt(offset), samples: { k: increment(1) } }, { merge: true }));
        }
    });

    test('a counter for any other month is REFUSED — to a member, a leftover PIN session and the admin alike', async () => {
        const far = [monthAt(-2), monthAt(2), monthAt(-120), '2001-01', '9999-12'];
        for (const db of [memberDb(), viewerDb(), adminDb()]) {
            for (const month of far) {
                await assertFails(setDoc(doc(db, 'analytics', `pv_${month}`),
                    { month, counts: { calendar: increment(1) } }, { merge: true }));
                await assertFails(setDoc(doc(db, 'analytics', `perf_${month}`),
                    { month, samples: { k: increment(1) } }, { merge: true }));
            }
        }
    });

    test('auth can write an active-accounts doc', async () => {
        await assertSucceeds(setDoc(doc(memberDb(), 'analytics', 'activeAccounts'), VALID_ACTIVE()));
    });

    test('auth can write an active-accounts doc with only one bucket present', async () => {
        // Seed a months-only state via admin first (this suite has no clearFirestore, so a prior test
        // may have left a `daily` bucket — and since B4 the anti-wipe guard blocks a non-admin write
        // that DROPS `daily`; admin may). The point of this test is the shape (one optional bucket is
        // valid), so seed clean, then the non-admin months-only write preserves keys → allowed.
        await assertSucceeds(setDoc(doc(adminDb(), 'analytics', 'activeAccounts'), { months: { '2026-06': 1 } }));
        await assertSucceeds(setDoc(doc(memberDb(), 'analytics', 'activeAccounts'), { months: { '2026-06': 1 } }));
    });

    // The counters carry nobody's name: the pv_ and perf_ documents were held to that, and this one was not.
    test('auth cannot write an active-accounts doc with an extra field, or a bucket that is no map', async () => {
        await assertSucceeds(setDoc(doc(adminDb(), 'analytics', 'activeAccounts'), {}));   // nothing stored, so no wipe is in question
        for (const bad of [{ ...VALID_ACTIVE(), memberName: 'G. Miller' }, { months: 'lots' }, { daily: 3 }]) {
            await mustRefuse(setDoc(doc(memberDb(), 'analytics', 'activeAccounts'), bad), JSON.stringify(bad));
        }
        await assertSucceeds(setDoc(doc(memberDb(), 'analytics', 'activeAccounts'), VALID_ACTIVE()));   // the control
        await mustRefuse(setDoc(doc(memberDb(), 'analytics', perfId()), { month: monthAt(), samples: 'fast' }), 'perf samples that are no map');
    });

    test('auth can write a perf-latency doc (Project 0)', async () => {
        await assertSucceeds(setDoc(doc(memberDb(), 'analytics', perfId()), VALID_PERF()));
    });

    // ── THE REAL WRITER, NOT A HAND-WRITTEN EXAMPLE (App Speed review, Oct 2026) ──────────────────
    // Every case here writes a literal. A field the client added would pass all of them and then be
    // refused in production — and the client SWALLOWS that refusal (analytics is best-effort), so the
    // App Speed card would simply stop changing, with nothing anywhere to say why. This drives the
    // real `recordPerfSample` → batcher → merged `setDoc`, with the real SDK, against the emulator: a
    // first write, and a merge onto it, which is the write every later open of the month makes.
    test('the real speed-sample writer is accepted — a first write and the merge onto it', async () => {
        /** @type {Promise<unknown>[]} */ const writes = [];
        const client = buildAnalyticsClient({
            db: memberDb(),
            collections: { clientErrors: 'clientErrors', analytics: 'analytics' },
            fs: {
                doc, getDoc, getDocs, addDoc, deleteDoc, updateDoc, collection, query, where, limit,
                serverTimestamp, increment, deleteField, FieldPath,
                setDoc: (/** @type {any[]} */ ...a) => { const p = /** @type {any} */ (setDoc)(...a); writes.push(p); return p; },
            },
            writeWithClaimRetry: (/** @type {any} */ fn) => fn(),
            appVersion: '24.98',
        });
        const flushed = async (/** @type {number} */ n) => {
            for (let i = 0; i < 60 && writes.length < n; i++) await new Promise(r => setTimeout(r, 100));
            assert.equal(writes.length, n, 'the batcher wrote');
        };
        // The shapes perf-reporter.js writes: a page metric, and sign-in time under the page id `login`.
        client.recordPerfSample({ page: 'calendar', metric: 'ready', bucket: 'lt500ms', mode: 'standalone', device: '4g' });
        client.recordPerfSample({ page: 'login', metric: 'loginTotal', bucket: '1-3s', mode: 'browser', device: 'unknown' });
        await flushed(1);
        await assertSucceeds(writes[0]);
        client.recordPerfSample({ page: 'calendar', metric: 'readyUpdate', bucket: 'lt500ms', mode: 'standalone', device: '4g' });
        await flushed(2);
        await assertSucceeds(writes[1]);
    });

    // THE REAL USAGE-COUNTER WRITERS (test audit, 7 Nov 2026). The "real increment()" cases below
    // COPY the payloads these build; this CALLS them, with arguments shaped the way usage-reporter.js
    // shapes them: page and document ids, a first month and day, and a rolling count MOVED from an
    // earlier day (-1 there and +1 today in one merged write).
    test('the real usage-counter writers are accepted — a first count, and a moved day', async () => {
        const now = new Date();
        const today = dayKey(now);
        const earlier = dayKey(new Date(now.getTime() - 10 * 86_400_000));
        // The cases around this one share these documents, and nothing clears activeAccounts, so
        // whatever they held is put back afterwards: this test leaves no state behind.
        const ids = [`pv_${monthKey(now)}`, 'activeAccounts'];
        /** @type {Map<string, any>} */ const before = new Map();
        await testEnv.withSecurityRulesDisabled(async ctx => {
            for (const id of ids) {
                const snap = await getDoc(doc(ctx.firestore(), 'analytics', id));
                before.set(id, snap.exists() ? snap.data() : null);
            }
        });
        /** @type {Promise<unknown>[]} */ const writes = [];
        try {
            const client = realAnalyticsClient(memberDb(), { setDoc: recording(setDoc, writes) });
            client.recordPageView('calendar');
            client.recordPageView('guide-fip');
            client.recordActiveAccount({ month: monthKey(now), day: earlier, fromDay: null });
            client.recordActiveAccount({ month: null, day: today, fromDay: earlier });
            assert.equal(writes.length, 4, 'each call wrote once');
            for (const w of writes) await assertSucceeds(w);
        } finally {
            // Every write landed or was refused BEFORE the documents go back. A refusal throws above
            // with the later writes still in flight, and a restore racing them left their keys behind
            // for the next case to trip over (seen while proving this test, 7 Nov 2026).
            await Promise.allSettled(writes);
            await testEnv.withSecurityRulesDisabled(async ctx => {
                for (const [id, data] of before) {
                    const ref = doc(ctx.firestore(), 'analytics', id);
                    if (data) await setDoc(ref, data); else await deleteDoc(ref);
                }
            });
        }
    });

    // ── B4: anti-wipe guard — a non-admin overwrite may not REMOVE existing keys (destructive wipe),
    //    but incrementing (adding/preserving keys) stays open, and admin may prune. (Each month
    //    document starts absent — `beforeEach` above.)
    test('B4: a non-admin increment that preserves keys is allowed (update)', async () => {
        await assertSucceeds(setDoc(doc(memberDb(), 'analytics', pvId()), { month: monthAt(), counts: { calendar: 1 } }));
        await assertSucceeds(setDoc(doc(memberDb(), 'analytics', pvId()), { month: monthAt(), counts: { calendar: 2, admin: 1 } }));
    });
    test('B4: a non-admin CANNOT wipe pv counts (removes existing keys)', async () => {
        await assertSucceeds(setDoc(doc(memberDb(), 'analytics', pvId()), { month: monthAt(), counts: { calendar: 5, admin: 2 } }));
        await assertFails(setDoc(doc(memberDb(), 'analytics', pvId()), { month: monthAt(), counts: {} }));
    });
    test('B4: a non-admin CANNOT wipe perf samples (removes existing keys)', async () => {
        await assertSucceeds(setDoc(doc(memberDb(), 'analytics', perfId()), { month: monthAt(), samples: { 'k1': 1 } }));
        await assertFails(setDoc(doc(memberDb(), 'analytics', perfId()), { month: monthAt(), samples: {} }));
    });
    test('B4: a non-admin CANNOT wipe activeAccounts, but admin CAN prune a daily key', async () => {
        // Seed a known state via admin (admin may set/remove any valid shape).
        await assertSucceeds(setDoc(doc(adminDb(), 'analytics', 'activeAccounts'), { months: { '2026-06': 3 }, daily: { '2026-06-25': 2, '2026-05-01': 1 } }));
        // A non-admin overwrite dropping keys is a WIPE → blocked.
        await assertFails(setDoc(doc(memberDb(), 'analytics', 'activeAccounts'), { months: {}, daily: {} }));
        // …and each half on its own: with both gone at once, either check alone refuses the write above.
        const months = { '2026-06': 3 }, daily = { '2026-06-25': 2, '2026-05-01': 1 };
        for (const [what, left] of /** @type {const} */ ([['no months', { daily }], ['months emptied', { months: {}, daily }],
            ['no daily', { months }], ['one day dropped', { months, daily: { '2026-06-25': 2 } }]])) {
            await mustRefuse(setDoc(doc(memberDb(), 'analytics', 'activeAccounts'), left), what);
        }
        await assertSucceeds(setDoc(doc(memberDb(), 'analytics', 'activeAccounts'), { months, daily }));   // the control
        // The admin prune removes the stale daily bucket → allowed.
        await assertSucceeds(setDoc(doc(adminDb(), 'analytics', 'activeAccounts'), { months: { '2026-06': 3 }, daily: { '2026-06-25': 2 } }));
    });

    // The per-address counters (v19.23, analytics/origins) went with the Pages mirror: their rule at v29.75. A
    // device still on v29.72 or before has its write refused, and its reporter takes a refusal as "not counted".
    test('the retired origins doc: no one writes or deletes it, the admin included', async () => {
        await assertFails(setDoc(doc(memberDb(), 'analytics', 'origins'), { daily: { '2026-06-25|web': 3 } }));
        await testEnv.withSecurityRulesDisabled(ctx => setDoc(doc(ctx.firestore(), 'analytics', 'origins'), { daily: { '2026-06-25|web': 3 } }));
        // The admin's one-off delete (v29.78's Retired data card) went once it had run (v29.90): it is refused again.
        await assertFails(deleteDoc(doc(adminDb(), 'analytics', 'origins')));
        await assertFails(deleteDoc(doc(memberDb(), 'analytics', 'origins')));
        await assertFails(deleteDoc(doc(managerDb('H. Crexample'), 'analytics', 'origins')));
        await assertFails(deleteDoc(doc(adminDb(), 'analytics', 'activeAccounts')));
        await assertFails(deleteDoc(doc(adminDb(), 'analytics', perfId())));
    });

    test('an unknown analytics doc id is still refused', async () => {
        // Every analytics clause is pinned to its exact id or id shape: a near-miss opens nothing.
        await assertFails(setDoc(doc(memberDb(), 'analytics', 'origin'), { daily: {} }));
        await assertFails(setDoc(doc(memberDb(), 'analytics', 'origins_2026-06'), { daily: {} }));
    });

    test('auth cannot write a perf doc with an extra field', async () => {
        await assertFails(setDoc(doc(memberDb(), 'analytics', perfId()), { ...VALID_PERF(), memberName: 'G. Miller' }));
    });

    test('auth cannot write a perf doc whose month != the doc id', async () => {
        // Both months are open ones, so only the mismatch can refuse it.
        await assertFails(setDoc(doc(memberDb(), 'analytics', perfId()), { month: monthAt(1), samples: {} }));
    });

    test('auth cannot write a perf doc whose id is not perf_YYYY-MM', async () => {
        await assertFails(setDoc(doc(memberDb(), 'analytics', 'perf_2026-6'), { month: '2026-6', samples: {} }));
    });

    test('anon (no Firebase session) cannot write a perf doc', async () => {
        await assertFails(setDoc(doc(anonDb(), 'analytics', perfId()), VALID_PERF()));
    });

    test('anon (no Firebase session) cannot write', async () => {
        // No session at all is refused before the shape is read. (The Calendar stopped signing its
        // visitors in anonymously at v24.34; an anonymous token is refused too, since v24.56.)
        await assertFails(setDoc(doc(anonDb(), 'analytics', pvId()), VALID_PV()));
    });

    test('auth cannot write a page-view doc with an extra field', async () => {
        await assertFails(setDoc(doc(memberDb(), 'analytics', pvId()), { ...VALID_PV(), memberName: 'G. Miller' }));
    });

    test('auth cannot write a page-view doc with non-string month', async () => {
        await assertFails(setDoc(doc(memberDb(), 'analytics', pvId()), { month: 6, counts: { calendar: 1 } }));
    });

    test('auth cannot write a doc with unrecognised shape', async () => {
        await assertFails(setDoc(doc(memberDb(), 'analytics', 'whatever'), { foo: 'bar' }));
    });

    test('auth cannot write a page-view doc whose id is not pv_YYYY-MM', async () => {
        await assertFails(setDoc(doc(memberDb(), 'analytics', 'pv_2026-6'), { month: '2026-6', counts: { calendar: 1 } }));
    });

    test('auth cannot write a page-view doc whose month != the doc id', async () => {
        // Both months are open ones, so only the mismatch can refuse it.
        await assertFails(setDoc(doc(memberDb(), 'analytics', pvId()), { month: monthAt(1), counts: { calendar: 1 } }));
    });

    test('auth cannot write a page-view doc with an unknown counts key', async () => {
        await assertFails(setDoc(doc(memberDb(), 'analytics', pvId()), { month: monthAt(), counts: { hacker: 1 } }));
    });

    test('auth cannot write a page-view doc with a non-int count value', async () => {
        await assertFails(setDoc(doc(memberDb(), 'analytics', pvId()), { month: monthAt(), counts: { calendar: 'evil' } }));
    });

    test('auth cannot write an active-accounts shape under any other doc id', async () => {
        await assertFails(setDoc(doc(memberDb(), 'analytics', 'aa_2026'), VALID_ACTIVE()));
    });

    test('client cannot delete an analytics doc', async () => {
        const ref = doc(adminDb(), 'analytics', pvId());
        await assertSucceeds(setDoc(ref, VALID_PV()));
        await assertFails(deleteDoc(doc(memberDb(), 'analytics', pvId())));
        await assertFails(deleteDoc(doc(adminDb(), 'analytics', pvId())));
    });

    // These exercise the EXACT FieldValue.increment() payloads the app writes
    // (recordPageView / recordActiveAccount), not plain numbers — so the rule is
    // validated against the real client contract, not an invented stand-in.
    test('real increment() page-view write (merge create) is allowed', async () => {
        await assertSucceeds(setDoc(
            doc(memberDb(), 'analytics', pvId()),
            { month: monthAt(), counts: { calendar: increment(1) } },
            { merge: true },
        ));
    });

    test('real increment() page-view write (merge update onto existing) is allowed', async () => {
        const ref = doc(memberDb(), 'analytics', pvId());
        await assertSucceeds(setDoc(ref, { month: monthAt(), counts: { calendar: increment(1) } }, { merge: true }));
        await assertSucceeds(setDoc(ref, { month: monthAt(), counts: { paycalc: increment(1) } }, { merge: true }));
    });

    test('real increment() active-account write (both buckets) is allowed', async () => {
        await assertSucceeds(setDoc(
            doc(memberDb(), 'analytics', 'activeAccounts'),
            { months: { '2026-06': increment(1) }, daily: { '2026-06-25': increment(1) } },
            { merge: true },
        ));
    });

    test('real increment() active-account write (month bucket only) is allowed', async () => {
        await assertSucceeds(setDoc(
            doc(memberDb(), 'analytics', 'activeAccounts'),
            { months: { '2026-06': increment(1) } },
            { merge: true },
        ));
    });

    // v25.00: a rolling count MOVES to the latest active day (usage-stats.rollingMove) — +1 on today
    // and -1 on the day it left, in ONE merged write. The rules never enforced increment-only, so
    // this needs no rules change; what it must not do is trip the anti-wipe guard (it removes no
    // key). It worked for the staff-PIN viewer too until the PIN's server release; a leftover PIN
    // session is now refused it, as every write.
    test('real MOVED-count write (+1 today, -1 on the old day) is allowed for a member, and refused for a leftover PIN session', async () => {
        await testEnv.withSecurityRulesDisabled(async ctx => {
            await setDoc(doc(ctx.firestore(), 'analytics', 'activeAccounts'), { months: { '2026-06': 3 }, daily: { '2026-06-20': 2 } });
        });
        for (const [db, accepted] of [[memberDb(), true], [viewerDb(), false]]) {
            const verdict = accepted ? assertSucceeds : assertFails;
            await verdict(setDoc(doc(db, 'analytics', 'activeAccounts'),
                { daily: { '2026-06-25': increment(1), '2026-06-20': increment(-1) } }, { merge: true }));
        }
    });
});

// ─────────────────────────────────────────────────────────────────────────────
// A leftover staff-PIN session — it grants NOTHING (v20.12; the PIN's server release, Nov 2026)
// ─────────────────────────────────────────────────────────────────────────────
//
// From v20.12 the viewer was a CAPABILITY — one claim, no `name` — that could read the Calendar and
// the three documents and add to the Error Log and the usage counters. The PIN was retired on 23 Nov
// 2026 and its server release took every one of those grants away; a device can still hold such a
// session until the owner deletes the `calendar-viewer` account. So this block walks the WHOLE
// surface, reads and writes alike, and the question at each is now: does a leftover PIN session get
// anything at all? If any of these ever flips to `assertSucceeds`, a retired shared code is a
// credential again.
describe('a leftover staff-PIN session — refused everywhere', () => {

    test('it CANNOT read the Calendar or the three documents', async () => {
        for (const col of ['overrides', 'huddles', 'circulars', 'newsletters']) {
            await assertFails(getDocs(collection(viewerDb(), col)));
        }
    });

    test('it CANNOT create an override', async () => {
        await assertFails(setDoc(doc(viewerDb(), 'overrides', uid()), VALID_OVERRIDE()));
    });

    test('it CANNOT update an existing override', async () => {
        const id = uid();
        await testEnv.withSecurityRulesDisabled(async ctx => {
            await setDoc(doc(ctx.firestore(), 'overrides', id), VALID_OVERRIDE());
        });
        await assertFails(setDoc(doc(viewerDb(), 'overrides', id), { ...VALID_OVERRIDE(), value: 'SICK', type: 'sick' }));
    });

    test('it CANNOT delete an override', async () => {
        const id = uid();
        await testEnv.withSecurityRulesDisabled(async ctx => {
            await setDoc(doc(ctx.firestore(), 'overrides', id), VALID_OVERRIDE());
        });
        await assertFails(deleteDoc(doc(viewerDb(), 'overrides', id)));
    });

    test('it CANNOT write on behalf of a named member', async () => {
        // The on-behalf path is the manager/admin bypass. A viewer reaching it would mean anyone
        // with the staff code could book somebody else's leave.
        await assertFails(setDoc(doc(viewerDb(), 'overrides', uid()),
            { ...VALID_OVERRIDE(), memberName: 'S. Siexample' }));
    });

    test('it CANNOT read a work email — its own, or anybody\'s', async () => {
        const name = 'G. Miller';
        await testEnv.withSecurityRulesDisabled(async ctx => {
            await setDoc(doc(ctx.firestore(), 'staffContact', name), VALID_CONTACT(name));
        });
        await assertFails(getDoc(doc(viewerDb(), 'staffContact', name)));
        await assertFails(getDocs(collection(viewerDb(), 'staffContact')));
    });

    test('it CANNOT write a work email', async () => {
        await assertFails(setDoc(doc(viewerDb(), 'staffContact', 'G. Miller'), VALID_CONTACT('G. Miller')));
    });

    test('it CANNOT read or write password status', async () => {
        await assertFails(getDoc(doc(viewerDb(), 'passwordStatus', 'G. Miller')));
        await assertFails(setDoc(doc(viewerDb(), 'passwordStatus', 'G. Miller'),
            { memberName: 'G. Miller', passwordSetAt: serverTimestamp() }));
    });

    test('it CANNOT read link designs — the v19.39 `name`-claim rule holds against it', async () => {
        // linkDesigns read was tightened from `request.auth != null` to a `name` claim precisely
        // because the anonymous calendar session satisfied the old rule. The viewer is the new
        // identity in that shape, so this is the same test re-run against it.
        await assertFails(getDocs(collection(viewerDb(), 'linkDesigns')));
    });

    test('it CANNOT write a link design', async () => {
        await assertFails(setDoc(doc(viewerDb(), 'linkDesigns', uid()),
            { name: 'Proposal', patterns: {}, updatedAt: serverTimestamp(), updatedBy: 'x' }));
    });

    test('it CANNOT read reset requests', async () => {
        await assertFails(getDocs(collection(viewerDb(), 'resetRequests')));
    });

    test('it CANNOT read the error log, or add to it any more', async () => {
        // Until the PIN's server release an office PC that hit a bug could still report it. A
        // leftover session is not a known identity now, so both halves are refused.
        await assertFails(setDoc(doc(viewerDb(), 'clientErrors', uid()), VALID_ERROR()));
        await assertFails(getDocs(collection(viewerDb(), 'clientErrors')));
    });

    test('it CANNOT read usage analytics, or increment them any more', async () => {
        // This month by UTC: the only months open, so a refusal here is the identity's, not the month's.
        const month = new Date().toISOString().slice(0, 7);
        await assertFails(setDoc(doc(viewerDb(), 'analytics', `pv_${month}`),
            { month, counts: { calendar: increment(1) } }, { merge: true }));
        await assertFails(getDoc(doc(viewerDb(), 'analytics', `pv_${month}`)));
    });

    test('it CANNOT write a push subscription — every office PC shared this uid', async () => {
        // The one rule TIGHTENED for the PIN rather than merely audited (v20.12). A subscription
        // written here would be `owner`ed by an identity fifty people shared: any of them could delete
        // any other's, and it would sit on a shared machine pushing one person's Huddle for ever.
        await assertFails(setDoc(doc(viewerDb(), 'pushSubscriptions', uid()), VALID_SUB()));
        await assertFails(setDoc(doc(viewerDb(), 'pushSubscriptions', uid()),
            { ...VALID_SUB(), owner: 'calendar-viewer' }));
    });

    test('it CANNOT delete a push subscription', async () => {
        const id = uid();
        await testEnv.withSecurityRulesDisabled(async ctx => {
            await setDoc(doc(ctx.firestore(), 'pushSubscriptions', id), VALID_SUB());
        });
        await assertFails(deleteDoc(doc(viewerDb(), 'pushSubscriptions', id)));
    });

    test('a signed-in member can still write a push subscription', async () => {
        // The anonymous bootstrap this once allowed for was retired at v24.34, and since v24.56 an
        // anonymous token is refused here outright (see pushSubscriptions above).
        await assertSucceeds(setDoc(doc(memberDb(), 'pushSubscriptions', uid()), VALID_SUB()));
    });

    test('it CANNOT upload or alter a Huddle, Circular or Newsletter', async () => {
        await assertFails(setDoc(doc(viewerDb(), 'huddles', '2026-08-12'), VALID_HUDDLE('2026-08-12')));
        await assertFails(setDoc(doc(viewerDb(), 'circulars', '2026-08-12'), VALID_CIRCULAR('2026-08-12')));
        await assertFails(setDoc(doc(viewerDb(), 'newsletters', '2026-08-12'), VALID_CIRCULAR('2026-08-12')));
    });

    test('no client reads or writes the retired PIN throttle store — no rule matches it', async () => {
        // Its block went with its writer in the PIN's server release; an unmatched path is refused to
        // every client, the admin included, until the owner purges it.
        await assertFails(getDoc(doc(viewerDb(), 'viewerAttempts', 'abc')));
        await assertFails(setDoc(doc(viewerDb(), 'viewerAttempts', 'abc'), { failures: 0 }));
        await assertFails(getDoc(doc(adminDb(), 'viewerAttempts', 'abc')));
        await assertFails(setDoc(doc(namedDb('G. Miller'), 'viewerAttempts', 'abc'), { failures: 0 }));
    });

    test('a member is unaffected — the isolation rules still work exactly as before', async () => {
        // Guard the guard. Every assertion above is a `assertFails`, and a rules file that denied
        // everything to everybody would satisfy all of them.
        await assertSucceeds(setDoc(doc(namedDb('G. Miller'), 'overrides', uid()), VALID_OVERRIDE()));
        await assertSucceeds(getDocs(collection(namedDb('G. Miller'), 'overrides')));
        await assertSucceeds(setDoc(doc(managerDb('S. Siexample'), 'overrides', uid()), VALID_OVERRIDE()));
        await assertSucceeds(getDocs(collection(adminDb(), 'huddles')));
        await assertSucceeds(setDoc(doc(memberDb(), 'clientErrors', uid()), VALID_ERROR()));
    });
});

// ── overtimeWindows — ARCHIVED with the Overtime page (owner, 4 Dec 2026) ─────────────────────
//
// No client reads, writes or deletes it, the admin included. What the beta stored was deleted on 19 Dec 2026 by a
// one-off admin card (v29.78), and the admin's temporary read and delete went with the card (v29.90). Each level is
// tried by name: a rule that "obviously" covers every level is exactly the kind of claim that has turned out wrong
// here before.
describe('overtimeWindows (archived)', () => {
    const WEEK = '2026-09-05';
    const PATHS = [
        ['the window itself',     ['overtimeWindows', WEEK]],
        ['a participant',         ['overtimeWindows', WEEK, 'participants', 'G. Miller']],
        ['a submission head',     ['overtimeWindows', WEEK, 'submissions', 'G. Miller']],
        ['an immutable revision', ['overtimeWindows', WEEK, 'submissions', 'G. Miller', 'revisions', '000001']],
    ];

    /** Seed the tree behind the rules, the way the Admin SDK did. */
    async function seed() {
        await testEnv.withSecurityRulesDisabled(async ctx => {
            const db = ctx.firestore();
            await setDoc(doc(db, 'overtimeWindows', WEEK), { weekEnding: WEEK });
            await setDoc(doc(db, 'overtimeWindows', WEEK, 'participants', 'G. Miller'), { memberName: 'G. Miller' });
            await setDoc(doc(db, 'overtimeWindows', WEEK, 'submissions', 'G. Miller'), { currentRevision: 1 });
            await setDoc(doc(db, 'overtimeWindows', WEEK, 'submissions', 'G. Miller', 'revisions', '000001'), { revision: 1 });
        });
    }

    test('the tree is really there (guard the guard: every denial below would pass on nothing)', async () => {
        await seed();
        await testEnv.withSecurityRulesDisabled(async ctx => {
            for (const [what, path] of PATHS) {
                assert.ok((await getDoc(doc(ctx.firestore(), ...path))).exists(), `${what} was not seeded`);
            }
        });
    });

    const OTHERS = () => [adminDb(), managerDb('H. Crexample'), namedDb('G. Miller'), viewerDb(), anonDb()];

    test('nobody reads any level of it — admin, manager, member, PIN or anonymous', async () => {
        await seed();
        for (const db of OTHERS()) {
            for (const [, path] of PATHS) await assertFails(getDoc(doc(db, ...path)));
            await assertFails(getDocs(collection(db, 'overtimeWindows')));
            await assertFails(getDocs(collection(db, 'overtimeWindows', WEEK, 'submissions', 'G. Miller', 'revisions')));
        }
    });

    test('nobody writes or deletes any level of it, the admin included', async () => {
        await seed();
        for (const db of OTHERS()) {
            await assertFails(setDoc(doc(db, 'overtimeWindows', WEEK), { weekEnding: WEEK }));
            await assertFails(setDoc(doc(db, 'overtimeWindows', '2026-12-26'), { weekEnding: '2026-12-26' }));
            await assertFails(setDoc(doc(db, 'overtimeWindows', WEEK, 'submissions', 'G. Miller'), { currentRevision: 9 }));
        }
        for (const db of OTHERS()) {
            for (const [, path] of PATHS) await assertFails(deleteDoc(doc(db, ...path)));
        }
    });
});

// ── A `name` IS BELIEVED ONLY FROM THE MEMBER'S OWN ACCOUNT (v24.23 — critical) ────────────────────
//
// Firebase fills a token's `name` from the account's DISPLAY NAME, which any session may set for
// itself. Until v24.23 every member rule trusted that field on sight, and the audit proved in the
// emulator that an anonymous session calling itself "G. Miller" could read every override, read his
// work email and write annual leave into his record. Each case below is one of the four ways a
// `name` can arrive WITHOUT being the member, and every one must now be refused — while the real
// member, whose token is the same name on the account that name derives to, still gets through.
describe('a name claim is believed only from the member\'s own account (v24.23)', () => {
    const as = (/** @type {string} */ uid, /** @type {Record<string, any>} */ claims) =>
        testEnv.authenticatedContext(uid, claims).firestore();
    const alFor = (/** @type {string} */ who) => ({
        date: '2026-10-05', memberName: who, type: 'annual_leave', value: 'AL', note: '',
        source: 'manual', createdAt: serverTimestamp(), changedBy: who,
    });
    const IMPOSTORS = {
        // An anonymous session that set its own display name — the route the audit exploited.
        'anonymous + self-set name': { name: 'G. Miller', firebase: { sign_in_provider: 'anonymous' } },
        // The shared PIN account: a custom-token session. Its display name must never count.
        'PIN session + a name': { name: 'G. Miller', calendarViewer: true, firebase: { sign_in_provider: 'custom' } },
        // The next three carry a `member` claim for the name they use, so each is refused by the ONE
        // clause its label names. Without it, the `member` clause refused all three first, and deleting
        // the provider or the email clause from isMember() left every test here green.
        // A password account somebody registered for themselves, renamed to a member.
        'password account, wrong email': { name: 'G. Miller', member: 'G. Miller', email: 'attacker@myb-roster.local', firebase: { sign_in_provider: 'password' } },
        // The right email but not a password sign-in (e.g. a federated provider, were one enabled).
        'right email, wrong provider': { name: 'G. Miller', member: 'G. Miller', email: nameToEmail('G. Miller'), firebase: { sign_in_provider: 'google.com' } },
        // A name with no email at all.
        'no email': { name: 'G. Miller', member: 'G. Miller', firebase: { sign_in_provider: 'password' } },
        // v24.27 — the door the binding alone left open. Somebody registered the member's DERIVED
        // email before Set up accounts reached it: right email, password sign-in, a self-set name —
        // everything v24.23 checked. Only the server-set `member` claim tells them apart.
        'self-registered at the derived email': { name: 'G. Miller', email: nameToEmail('G. Miller'), firebase: { sign_in_provider: 'password' } },
        // A `member` claim that names somebody else — no single stamp may be read as another person.
        'member claim for someone else': { name: 'G. Miller', member: 'S. Siexample', email: nameToEmail('G. Miller'), firebase: { sign_in_provider: 'password' } },
    };

    for (const [label, claims] of Object.entries(IMPOSTORS)) {
        test(`${label}: cannot write another member's annual leave`, async () => {
            await assertFails(setDoc(doc(as('uid_x', claims), 'overrides', uid()), alFor('G. Miller')));
        });
        test(`${label}: cannot read that member's work email`, async () => {
            await assertFails(getDoc(doc(as('uid_x', claims), 'staffContact', 'G. Miller')));
        });
        test(`${label}: cannot read link designs through the member door`, async () => {
            await assertFails(getDocs(collection(as('uid_x', claims), 'linkDesigns')));
        });
    }

    test('an anonymous self-named session cannot read overrides at all', async () => {
        await assertFails(getDocs(collection(as('uid_x', IMPOSTORS['anonymous + self-set name']), 'overrides')));
    });

    test('the REAL member still reads, and still writes their own leave', async () => {
        const real = namedDb('G. Miller');
        await assertSucceeds(getDocs(collection(real, 'overrides')));
        await assertSucceeds(setDoc(doc(real, 'overrides', uid()), alFor('G. Miller')));
    });

    test('the real member of a hyphenated name is bound the same way', async () => {
        // nameToEmail strips the hyphen; the rules copy must too, or this member is locked out.
        const real = namedDb('C. Frexample-Chexample');
        await assertSucceeds(setDoc(doc(real, 'overrides', uid()), alFor('C. Frexample-Chexample')));
    });

    test('EVERY name on the roster is recognised on its own account — nobody is locked out', async () => {
        // The rules derive the expected email from the name (`memberEmailFor`), and the app derives
        // the account's real email the same way (`nameToEmail`). If the two ever disagree for one
        // name, that member's every read and write is refused — a lockout of one person that no
        // other test in this file would notice. So this runs the rules' derivation, in the real
        // rules engine, against the app's, for every name the roster holds, hidden rows included.
        const names = teamMembers.map(m => m.name);
        assert.ok(names.length > 40, `expected the whole roster, got ${names.length} names`);
        for (const name of names) {
            await assertSucceeds(getDocs(collection(namedDb(name, 'uid_' + name.replace(/\W/g, '')), 'overrides')))
                .catch(err => { throw new Error(`${name} (${nameToEmail(name)}) is locked out: ${err.message}`); });
        }
    });

    test('a real member still cannot write somebody else\'s leave', async () => {
        await assertFails(setDoc(doc(namedDb('G. Miller'), 'overrides', uid()), alFor('S. Siexample')));
    });

    // LETTERS OUTSIDE A–Z, not a person (whole-app fix, 10 Nov 2026). The roster holds plain A–Z
    // names today (the case above), so nothing exercised them. The rules engine's lower() lowers A–Z
    // only, while JavaScript's toLowerCase() is full Unicode, and in JavaScript exactly two letters
    // lower to a plain one: İ (U+0130 → "i̇") and the Kelvin sign K (U+212A → "k"). `nameToEmail`
    // lowers the SURNAME before stripping it, so it kept an "i" or "k" the rules dropped — "A. İnce"
    // was locked out of everything. The initials pin the other half: both copies strip an initial to
    // A–Z before the difference could matter.
    test('the rules derive the email exactly as the app does, for letters outside A–Z too', async () => {
        for (const name of ['İ. Test', 'K. Test', 'É. Test', 'A. İnce', 'A. Kay', 'A. Éclair']) {
            await assertSucceeds(getDocs(collection(namedDb(name, 'uid_probe'), 'overrides')))
                .catch(err => { throw new Error(`${name} (${nameToEmail(name)}) is locked out: ${err.message}`); });
        }
    });
});

// ── THE VIEWER CLAIM IS BELIEVED ON NO SESSION AT ALL (the staff PIN's server release, Nov 2026) ───
//
// `calendarViewer` is a custom claim on the SHARED `calendar-viewer` account. From the Sep 2026 review
// until the PIN's server release it counted only on the custom-token session the unlock minted,
// because any PIN holder could link an email/password to that account and a later PASSWORD sign-in
// would have carried the claim for good. Now it counts on none: whichever way a session on that
// account signed in — the PIN's own custom token, a linked password, or anonymously — and until the
// owner deletes the account, it reads nothing.
describe('the calendarViewer claim is believed on no session at all', () => {
    const as = (/** @type {Record<string, any>} */ claims) =>
        testEnv.authenticatedContext('calendar-viewer', claims).firestore();
    const LINKED = {
        'a password sign-in on the viewer account': { calendarViewer: true, email: 'x@example.com', firebase: { sign_in_provider: 'password' } },
        'an anonymous session carrying the claim': { calendarViewer: true, firebase: { sign_in_provider: 'anonymous' } },
        'the PIN\'s own custom-token session': { calendarViewer: true, firebase: { sign_in_provider: 'custom' } },
    };
    for (const [label, claims] of Object.entries(LINKED)) {
        for (const coll of ['overrides', 'huddles', 'circulars', 'newsletters']) {
            test(`${label}: cannot read ${coll}`, async () => {
                await assertFails(getDocs(collection(as(claims), coll)));
            });
        }
    }
    test('guard the guard: a member and the admin still read all four', async () => {
        for (const coll of ['overrides', 'huddles', 'circulars', 'newsletters']) {
            await assertSucceeds(getDocs(collection(namedDb('G. Miller'), coll)));
            await assertSucceeds(getDocs(collection(adminDb(), coll)));
        }
    });
});

// ── THE COUNTER WINDOW AT ANY DATE (sign-in check, 11 Nov 2026) ─────────────────────────────────────
// isCounterMonth (v25.65) reads `int(month[5:7])`, and every month it has met so far is 10, 11 or 12:
// nothing has yet asked it about a zero-padded month, or about a window across a year end, and the
// emulator's clock cannot be set. So the REAL function is lifted out of firestore.rules and run against a
// clock the test supplies. The one substitution is `request.time` → a field of the written document.
describe('isCounterMonth at any date — zero-padded months and the year end', () => {
    /** @type {any} */ let probeEnv;
    before(async () => {
        const fn = readFileSync(join(__dir, 'firestore.rules'), 'utf8').match(/function isCounterMonth\(month\) \{[\s\S]*?\n\s*\}/)?.[0];
        assert.ok(fn, 'isCounterMonth was not found in firestore.rules');
        const lifted = fn.replaceAll('request.time', 'request.resource.data.at');
        assert.notEqual(lifted, fn, 'isCounterMonth no longer reads request.time — update this probe');
        probeEnv = await initializeTestEnvironment({ projectId: 'demo-counter-month', firestore: { rules:
            `rules_version = '2';\nservice cloud.firestore {\n  match /databases/{db}/documents {\n${lifted}\n` +
            `    match /probe/{id} { allow write: if isCounterMonth(request.resource.data.m); }\n  }\n}\n` } });
    });
    after(async () => { await probeEnv?.cleanup(); });
    const write = (/** @type {string} */ m, /** @type {string} */ at) =>
        setDoc(doc(probeEnv.unauthenticatedContext().firestore(), 'probe', 'x'), { m, at: Timestamp.fromDate(new Date(at)) });

    test('a zero-padded month is read as its number', async () => {
        await assertSucceeds(write('2027-01', '2027-01-15T12:00:00Z'));
        await assertSucceeds(write('2027-09', '2027-08-15T12:00:00Z'));   // next month
        await assertSucceeds(write('2027-08', '2027-09-15T12:00:00Z'));   // last month
        await assertFails(write('2027-03', '2027-01-15T12:00:00Z'));      // two ahead
        await assertFails(write('2027-06', '2027-08-15T12:00:00Z'));      // two behind
    });

    test('the window crosses a year end in both directions', async () => {
        await assertSucceeds(write('2027-01', '2026-12-15T12:00:00Z'));   // next month, next year
        await assertSucceeds(write('2026-12', '2027-01-15T12:00:00Z'));   // last month, last year
        await assertFails(write('2026-11', '2027-01-15T12:00:00Z'));
        await assertFails(write('2027-02', '2026-12-15T12:00:00Z'));
    });
});
