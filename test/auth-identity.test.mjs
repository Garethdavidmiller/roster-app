// @lane hygiene
/**
 * Unit tests for auth-identity.js — the account-identity derivations extracted from
 * firebase-client.js (v16.50) so they're directly testable in Node.
 * Run (no mocks): node scripts/run-tests.mjs test/auth-identity.test.mjs
 *
 * These are IDENTITY-CRITICAL: nameToEmail is the Firebase Auth account key, so a silent
 * change (e.g. two display names collapsing to one email → a shared account, or an
 * initial-stripping regression) would lock people into the wrong identity. Pin the exact
 * outputs. (normaliseSurname's parity with the Cloud Functions copy is covered separately
 * by surname-parity.test.mjs.)
 */
import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import { teamMembers } from '../roster-data.js';
import { normaliseSurname, nameToEmail, surnamePassword, credentialCandidatesFor, isPasswordMigrated, isCredentialRejection, sessionPredatesReset, resetAtFromRestDoc, isRestCredentialRejection, isRestThrottled,
         validateNewPassword, MIN_PASSWORD_LENGTH, newPasswordProblemField, passwordChangeFailure, PASSWORD_UNCONFIRMED } from '../auth-identity.js';

/** Firestore Timestamp-like stub: an object exposing toMillis(). */
const ts = (/** @type {number} */ ms) => ({ toMillis: () => ms });

describe('normaliseSurname', () => {
    test('everything after the first word, lowercased, letters only — joined, apostrophes stripped', () => {
        for (const [name, surname, title] of [
            ['G. Miller', 'miller', 'everything after the first word, lowercased, letters only'],
            ['C. Example-Sample', 'examplesample', 'everything after the first word, lowercased, letters only'],
            ['L. Exampleviciene', 'exampleviciene', 'everything after the first word, lowercased, letters only'],
            ['A. Van Der Berg', 'vanderberg', 'joins a multi-word surname without spaces'],
            ["S. O'Brien", 'obrien', 'strips apostrophes and other non-alpha'],
        ]) assert.equal(normaliseSurname(name), surname, `${title}: ${name}`);
    });
    test('a name with no surname yields an empty string (padding is applied elsewhere)', () => {
        assert.equal(normaliseSurname('Madonna'), '');
    });
});

describe('nameToEmail', () => {
    test('initial.surname@myb-roster.local — the initial non-alpha stripped, two members never one email', () => {
        for (const [name, email, title] of [
            ['G. Miller', 'g.miller@myb-roster.local', 'initial.surname@myb-roster.local'],
            ['C. Example-Sample', 'c.examplesample@myb-roster.local', 'initial.surname@myb-roster.local'],
            ['L. Exampleviciene', 'l.exampleviciene@myb-roster.local', 'initial.surname@myb-roster.local'],
            ['A. Van Der Berg', 'a.vanderberg@myb-roster.local', 'the initial is the first letter of the first word, non-alpha stripped'],
            ['S. Miller', 's.miller@myb-roster.local', 'two DIFFERENT members must not collapse to the same email (identity collision guard)'],
        ]) assert.equal(nameToEmail(name), email, `${title}: ${name}`);
        assert.notEqual(nameToEmail('G. Miller'), nameToEmail('S. Miller'),
            'two DIFFERENT members must not collapse to the same email (identity collision guard)');
    });
    test('no two roster names share a login, leavers included', () => {
        // The ROSTER half of the guard above (12 Nov 2026). nameToEmail keeps only the letters a–z,
        // so "A. Mc Donald" and "A. McDonald" are ONE account. Set up accounts refuses to hand one
        // member's account to another, so a clash leaves the new starter with no login at all —
        // listed as failed, with nothing on the roster saying why. Hidden members count: a leaver's
        // account is disabled, not deleted, and still holds its email. The pay calculator's slug test
        // (paycalc-migrations.test.mjs) catches most clashes as a side effect, but its slug KEEPS the
        // digits a login drops, so 'Q. Example' and 'Q. Example2' pass it and fail this. The fix is
        // the NEW starter's name, never the existing one (/new-starter, step 1). Server parity of the
        // derivation itself: surname-parity.test.mjs.
        /** @type {Map<string, string>} */
        const seen = new Map();
        for (const { name } of teamMembers) {
            const email = nameToEmail(name);
            assert.ok(!seen.has(email),
                `${name} and ${seen.get(email)} would share the login ${email}. Rename the NEW ` +
                'starter (more of the first name), never the existing member: /new-starter, step 1.');
            seen.set(email, name);
        }
        assert.ok(seen.size > 0, 'read no roster names — the import is wrong, not the roster clean');
    });
});

describe('surnamePassword — the padded surname credential', () => {
    test('surnames ≥6 chars are used verbatim', () => {
        assert.equal(surnamePassword('G. Miller'), 'miller');
        assert.equal(surnamePassword('K. Exampleski'), 'exampleski');
    });
    test('short surnames are repeated to the Firebase 6-char minimum', () => {
        assert.equal(surnamePassword('A. Exam'), 'examex');       // exam → examex
        assert.equal(surnamePassword('T. Samp'), 'sampsa');       // samp → sampsa
        assert.ok(surnamePassword('C. Ample').length >= 6);       // ample → amplea
        assert.equal(surnamePassword('C. Ample'), 'amplea');
    });
    test('no surname → an unusable all-x password (never throws, unlike functions)', () => {
        assert.equal(surnamePassword('Madonna'), 'xxxxxx');
    });
});

describe('credentialCandidatesFor — gated dual-attempt (AUTH_AND_SESSIONS.md → "The gated dual-attempt")', () => {
    test('a custom password is the sole candidate (does NOT normalise to the surname)', () => {
        assert.deepEqual(credentialCandidatesFor('G. Miller', 'Str0ng!pass'), ['Str0ng!pass']);
    });
    test('typing the exact lowercase surname → one candidate (raw == derived, deduped)', () => {
        assert.deepEqual(credentialCandidatesFor('G. Miller', 'miller'), ['miller']);
    });
    test('typing a mixed-case surname → the derived surname FIRST, then the raw value (v26.12)', () => {
        assert.deepEqual(credentialCandidatesFor('G. Miller', 'Miller'), ['miller', 'Miller']);
        assert.deepEqual(credentialCandidatesFor('G. Miller', 'MILLER'), ['miller', 'MILLER']);
    });
    test('a short surname typed as the form asks (lower case) → the PADDED default first, then the raw value', () => {
        // The case v26.12 is for: the sign-in form says "your surname in lowercase", and for a surname
        // under six letters that is never the account's password — the padded default is.
        assert.deepEqual(credentialCandidatesFor('T. Samp', 'samp'), ['sampsa', 'samp']);
        assert.deepEqual(credentialCandidatesFor('T. Samp', 'Samp'), ['sampsa', 'Samp']);
        // typing the padded form itself dedupes to one
        assert.deepEqual(credentialCandidatesFor('T. Samp', 'sampsa'), ['sampsa']);
    });
    test('WHY the default goes first: whenever it is added, the typed text is a password nobody may choose', () => {
        // The order is only safe while this holds. Raw-first existed for a member whose OWN password
        // the typed text might be; `validateNewPassword` refuses every choice that spells the surname,
        // so behind an open gate the typed text can only be right when it IS the default — and then
        // the two are deduped to one. If the refusal is ever relaxed, this fails, and the order in
        // credentialCandidatesFor must be argued again (AUTH_AND_SESSIONS.md → "The gated dual-attempt").
        let pairs = 0;
        for (const { name, hidden } of teamMembers) {
            if (hidden) continue;
            const surname = normaliseSurname(name);
            if (!surname) continue;
            const cap = surname[0].toUpperCase() + surname.slice(1);
            for (const typed of [surname, cap, surname.toUpperCase(), `${cap}2024`, `${surname}!!!!`]) {
                const c = credentialCandidatesFor(name, typed);
                if (c.length < 2) continue;
                pairs++;
                assert.equal(c[0], surnamePassword(name), `the default must be tried first for ${JSON.stringify(typed)}`);
                assert.notEqual(validateNewPassword(name, c[1], c[1]), null,
                    'a typed value behind an open gate is a password the app lets someone choose — raw-first could be the right order again');
            }
        }
        assert.ok(pairs > 100, `premise: the roster should produce many gated pairs, got ${pairs}`);
    });
    test('the fallback is GATED: a non-surname password never yields the surname candidate', () => {
        // The security-critical case — an attacker typing junk must NOT get the surname attempt.
        assert.deepEqual(credentialCandidatesFor('G. Miller', 'anything'), ['anything']);
        assert.deepEqual(credentialCandidatesFor('G. Miller', 'x'), ['x']);
    });
    test('leading/trailing whitespace is trimmed (iOS keyboard lockout guard); empty → no candidates', () => {
        assert.deepEqual(credentialCandidatesFor('G. Miller', '  Str0ng!  '), ['Str0ng!']);
        assert.deepEqual(credentialCandidatesFor('G. Miller', '   '), []);
        assert.deepEqual(credentialCandidatesFor('G. Miller', ''), []);
    });
});

describe('isPasswordMigrated — the Operations/Settings status predicate (AUTH_AND_SESSIONS.md → "Password migration status")', () => {
    test('no status doc / null / undefined → not migrated', () => {
        assert.equal(isPasswordMigrated(null), false);
        assert.equal(isPasswordMigrated(undefined), false);
        assert.equal(isPasswordMigrated({}), false);
    });
    test('passwordSetAt present, no resetAt → migrated', () => {
        assert.equal(isPasswordMigrated({ passwordSetAt: ts(1000) }), true);
    });
    test('resetAt present, no passwordSetAt → not migrated (still on surname default)', () => {
        assert.equal(isPasswordMigrated({ resetAt: ts(1000) }), false);
    });
    test('set AFTER the last reset → migrated', () => {
        assert.equal(isPasswordMigrated({ passwordSetAt: ts(2000), resetAt: ts(1000) }), true);
    });
    test('reset AFTER the set → NOT migrated (a later admin reset re-flags surname default)', () => {
        assert.equal(isPasswordMigrated({ passwordSetAt: ts(1000), resetAt: ts(2000) }), false);
    });
    test('set EXACTLY equal to reset → migrated (>=, boundary)', () => {
        assert.equal(isPasswordMigrated({ passwordSetAt: ts(1500), resetAt: ts(1500) }), true);
    });
    test('a zero passwordSetAt is treated as absent (not migrated)', () => {
        assert.equal(isPasswordMigrated({ passwordSetAt: ts(0) }), false);
    });
    test('a field without toMillis() is treated as 0 (no throw)', () => {
        assert.equal(isPasswordMigrated({ passwordSetAt: {} }), false);
        assert.equal(isPasswordMigrated({ passwordSetAt: ts(1000), resetAt: {} }), true);
    });
});

describe('isCredentialRejection — the shared candidate-ladder stop predicate (AUTH_AND_SESSIONS.md → "The gated dual-attempt")', () => {
    test('definitive credential-rejection codes → true (try the next candidate)', () => {
        for (const code of ['auth/wrong-password', 'auth/invalid-credential', 'auth/invalid-login-credentials', 'auth/user-not-found']) {
            assert.equal(isCredentialRejection(code), true, code);
        }
    });
    test('transient / non-credential failures → false (STOP, do not retry the surname candidate)', () => {
        // These are exactly the codes the sign-in AND Settings-reauth ladders must NOT keep retrying on.
        for (const code of ['auth/network-request-failed', 'auth/too-many-requests', 'auth/operation-not-allowed',
                            'auth/requires-recent-login', 'auth/internal-error', 'auth/user-disabled']) {
            assert.equal(isCredentialRejection(code), false, code);
        }
    });
    test('undefined / empty / unknown code → false (fail safe: stop rather than loop)', () => {
        assert.equal(isCredentialRejection(undefined), false);
        assert.equal(isCredentialRejection(''), false);
        assert.equal(isCredentialRejection('auth/something-new'), false);
    });
});

// ── validateNewPassword — the SHARED chosen-password rules (AUTH_AND_SESSIONS.md → "Chosen passwords") ──────────────────
// Shared by the Settings card and the forced overlay (password-force.js). It exists BECAUSE two
// copies of a validation rule is how the Other-day grammar drifted (v18.91): if these surfaces
// disagreed, a member could set a password through one that the other rejects — or set their surname
// back through the overlay and be flagged "migrated ✓" while still on a guessable credential.
describe('validateNewPassword', () => {
    test('accepts a sound password', () => {
        assert.equal(validateNewPassword('G. Miller', 'correct horse 9', 'correct horse 9'), null);
    });

    test('rejects anything under the minimum length, and names the number', () => {
        const err = validateNewPassword('G. Miller', 'a'.repeat(MIN_PASSWORD_LENGTH - 1), 'a'.repeat(MIN_PASSWORD_LENGTH - 1));
        assert.match(String(err), new RegExp(String(MIN_PASSWORD_LENGTH)));
        assert.equal(validateNewPassword('G. Miller', 'a'.repeat(MIN_PASSWORD_LENGTH), 'a'.repeat(MIN_PASSWORD_LENGTH)), null);
    });

    test('rejects a mismatch', () => {
        assert.match(String(validateNewPassword('G. Miller', 'longenough1', 'longenough2')), /don’t match/);
    });

    // An EMPTY Confirm box is not a mismatch (review, Nov 2026): "don’t match" had a member who had not
    // typed it twice yet looking for a difference. Blank after trimming counts as empty; a short new
    // password still gets the length line first.
    test('an empty Confirm box asks for the password again, rather than calling it a mismatch', () => {
        const ask = 'Type your new password again in the second box to confirm it.';
        assert.equal(validateNewPassword('G. Miller', 'longenough1', ''), ask);
        assert.equal(validateNewPassword('G. Miller', 'longenough1', '   '), ask);
        assert.match(String(validateNewPassword('G. Miller', 'short', '')), /at least/);
    });

    // The rule that keeps the migration flag honest.
    test('blocks the surname back, however it is cased or punctuated', () => {
        const refusal = 'Your new password can’t be your surname, even with numbers or symbols added.';
        assert.equal(validateNewPassword('G. Miller', 'Miller!!', 'Miller!!'), refusal);
        assert.equal(validateNewPassword('G. Miller', 'm i l l e r', 'm i l l e r'), refusal);
        // The case the old sentence ("Choose something other than your surname") read as untrue for:
        // digits added are still the surname, because the rule compares letters only.
        assert.equal(validateNewPassword('G. Miller', 'Miller2026!', 'Miller2026!'), refusal);
    });

    test('a surname-CONTAINING password is fine — only an exact match is blocked', () => {
        assert.equal(validateNewPassword('G. Miller', 'miller-and-more', 'miller-and-more'), null);
    });

    // The guard that stops the surname rule swallowing unrelated passwords. normaliseSurname('') is
    // '' for a single-word display name, and an all-digits password also normalises to '' — without
    // the `surname &&` guard the two would compare equal and EVERY numeric password would be
    // rejected as "your surname".
    test('an all-digits password is not mistaken for a single-word member’s empty surname', () => {
        assert.equal(validateNewPassword('Reception', '48159263', '48159263'), null);
        assert.equal(validateNewPassword('', '48159263', '48159263'), null);
    });

    test('trims surrounding whitespace before judging (iOS keyboards add it)', () => {
        assert.equal(validateNewPassword('G. Miller', '  longenough1  ', 'longenough1'), null);
        assert.match(String(validateNewPassword('G. Miller', '  short  ', 'short')), /at least/);
    });

    test('tolerates junk input without throwing', () => {
        assert.match(String(validateNewPassword('G. Miller', /** @type {any} */ (undefined), /** @type {any} */ (null))), /at least/);
    });
});

// WHICH BOX THE CARET GOES BACK TO (sign-in check, 11 Nov 2026). Settings used to send it to Confirm
// whenever the two boxes differed, so a too-short new password with Confirm still empty left the caret
// in Confirm under a message about the NEW password. Tied to validateNewPassword's own messages, so a
// reordered rule cannot leave the caret pointing at the wrong box.
describe('newPasswordProblemField — the caret follows the refusal', () => {
    const NAME = 'L. Examples';
    const cases = [
        ['short', ''],                // too short, Confirm empty — the reported case
        ['short', 'short'],           // too short and matching
        ['longenough1', ''],          // long enough, Confirm empty — asked to type it again, in Confirm
        ['longenough1', 'longenough2'],
        ['examples', 'examples'],     // matching, refused as the surname
        ['Examples!!', 'Examples!!'],
        // THE BOUNDARY, both sides: exactly the minimum and mismatched is a Confirm problem; one short of
        // it is a New problem. No case sat on it, so `>` for `>=` sent an 8-character password's caret to
        // the wrong box with this table green.
        ['eightch8', 'eightch9'],     // exactly MIN_PASSWORD_LENGTH, mismatched → Confirm
        ['seven77', 'seven78'],       // one short of it, mismatched → New
    ];
    for (const [next, confirm] of cases) {
        test(`"${next}" / "${confirm}"`, () => {
            const message = validateNewPassword(NAME, next, confirm);
            assert.ok(message, 'fixture check: every case is refused');
            const expected = /match|confirm it/.test(message) ? 'confirm' : 'new';
            assert.equal(newPasswordProblemField(next, confirm), expected, message);
        });
    }
});

// ONE LADDER FOR BOTH PASSWORD SURFACES (sign-in check, 11 Nov 2026). The order is the content: by
// cause first, then by STAGE — a failure after re-authentication succeeded is never "incorrect".
describe('passwordChangeFailure — what a failed password change says, and where the caret goes', () => {
    test('a wrong current password, before re-authentication, says so and returns to it', () => {
        for (const code of ['auth/wrong-password', 'auth/invalid-credential', 'auth/invalid-login-credentials']) {
            const r = passwordChangeFailure(code, false);
            assert.match(r.message, /Current password incorrect/, code);
            assert.equal(r.focus, 'current', code);
        }
    });
    test('the same code AFTER re-authentication succeeded is not blamed on the current password', () => {
        const r = passwordChangeFailure('auth/invalid-credential', true);
        assert.doesNotMatch(r.message, /incorrect/);
        assert.equal(r.message, 'Your password wasn’t updated — try again shortly.');
        assert.equal(r.focus, null);
    });
    test('an unknown failure before re-authentication is a verification failure, not a wrong password', () => {
        const r = passwordChangeFailure('auth/internal-error', false);
        assert.equal(r.message, 'Couldn’t verify your current password — try again shortly.');
        assert.equal(r.focus, null);
    });
    test('a rate limit says so whatever the stage; a lost connection is "couldn’t connect" only BEFORE the change was sent', () => {
        for (const code of ['auth/network-request-failed', 'myb/timeout']) {
            assert.match(passwordChangeFailure(code, false).message, /Couldn’t connect/);
            assert.equal(passwordChangeFailure(code, true).message, PASSWORD_UNCONFIRMED, 'sent, and it may have landed');
        }
        for (const reauthed of [false, true]) assert.match(passwordChangeFailure('auth/too-many-requests', reauthed).message, /Too many attempts/);
    });
    test('only a failure no retyping gets past offers the forced change its way out (review, 11 Nov 2026)', () => {
        for (const reauthed of [false, true]) {
            for (const code of ['auth/too-many-requests', 'auth/network-request-failed', 'myb/timeout']) {
                assert.equal(passwordChangeFailure(code, reauthed).escape, true, code);
            }
            for (const code of ['auth/weak-password', 'auth/missing-password', 'auth/invalid-credential', 'auth/internal-error', '']) {
                assert.equal(passwordChangeFailure(code, reauthed).escape, undefined, `${code || 'no code'} trapped nobody`);
            }
        }
    });
    test('another account signed in on this browser says so, never blames a password, and offers the way out', () => {
        for (const reauthed of [false, true]) {
            const r = passwordChangeFailure('myb/account-mismatch', reauthed);
            assert.equal(r.message, 'This browser is signed in to another account — sign out, sign in as yourself, then try again.');
            assert.doesNotMatch(r.message, /incorrect|try again shortly/);
            assert.equal(r.focus, null);
            assert.equal(r.escape, true, 'no retyping gets past it');
        }
    });
    test('a weak new password returns to New; a missing current one to Current', () => {
        assert.equal(passwordChangeFailure('auth/weak-password', true).focus, 'new');
        assert.equal(passwordChangeFailure('auth/missing-password', false).focus, 'current');
    });
});

// The rule behind "a reset signs other devices out" (Oct 2026 production review): it is only as
// strong as its refusals, so every way it could wave a stale device through is pinned.
describe('sessionPredatesReset', () => {
    test('never reset → never refused', () => {
        assert.equal(sessionPredatesReset(1000, 0), false);
        assert.equal(sessionPredatesReset(null, 0), false);
    });
    test('a session older than the reset is refused; a newer one is not', () => {
        assert.equal(sessionPredatesReset(1000, 2000), true);
        assert.equal(sessionPredatesReset(3000, 2000), false);
        // The edge: a session that began in the reset's own millisecond is not OLDER than it (test audit, Dec 2026 —
        // `<` could become `<=` with this file green).
        assert.equal(sessionPredatesReset(2000, 2000), false);
    });
    test('an unknown reset time fails CLOSED', () => {
        assert.equal(sessionPredatesReset(3000, null), true);
        assert.equal(sessionPredatesReset(3000, NaN), true);
    });
    test('a session with no readable start fails closed against a real reset', () => {
        assert.equal(sessionPredatesReset(null, 2000), true);
        assert.equal(sessionPredatesReset(NaN, 2000), true);
    });
});


// ── The pre-sign-in reset probe's two readings (Oct 2026 bug check) ──────────────────────────────
describe('resetAtFromRestDoc', () => {
    test('a stored resetAt is read as milliseconds', () => {
        assert.equal(resetAtFromRestDoc(200, { fields: { resetAt: { timestampValue: '2026-10-07T09:00:00Z' } } }), Date.parse('2026-10-07T09:00:00Z'));
    });
    test('no document, or a document without resetAt, is "never reset"', () => {
        assert.equal(resetAtFromRestDoc(404, null), 0);
        assert.equal(resetAtFromRestDoc(200, { fields: { passwordSetAt: { timestampValue: '2026-01-01T00:00:00Z' } } }), 0);
    });
    test('anything else is UNKNOWN — refused, failed, or unreadable', () => {
        assert.equal(resetAtFromRestDoc(403, { error: {} }), null);
        assert.equal(resetAtFromRestDoc(500, null), null);
        assert.equal(resetAtFromRestDoc(200, { fields: { resetAt: { timestampValue: 'not a date' } } }), null);
    });
});

describe('isRestCredentialRejection', () => {
    test('a wrong or disabled credential is a rejection', () => {
        for (const m of ['INVALID_LOGIN_CREDENTIALS', 'INVALID_PASSWORD', 'EMAIL_NOT_FOUND', 'USER_DISABLED : x']) {
            assert.equal(isRestCredentialRejection(400, { error: { message: m } }), true, m);
        }
    });
    test('throttling, other errors and non-400s are not', () => {
        assert.equal(isRestCredentialRejection(400, { error: { message: 'TOO_MANY_ATTEMPTS_TRY_LATER' } }), false);
        assert.equal(isRestCredentialRejection(500, { error: { message: 'INVALID_PASSWORD' } }), false);
        assert.equal(isRestCredentialRejection(400, null), false);
    });
});

describe('isRestThrottled', () => {
    test('Google\'s too-many-attempts answer is a throttle', () => {
        assert.equal(isRestThrottled(400, { error: { message: 'TOO_MANY_ATTEMPTS_TRY_LATER : Access disabled' } }), true);
    });
    test('a rejection, another status or no body is not', () => {
        assert.equal(isRestThrottled(400, { error: { message: 'INVALID_PASSWORD' } }), false);
        assert.equal(isRestThrottled(429, { error: { message: 'TOO_MANY_ATTEMPTS_TRY_LATER' } }), false);
        assert.equal(isRestThrottled(400, null), false);
    });
});

// ── A PASSWORD IS TRIMMED THE SAME WAY WHERE IT IS SET AND WHERE IT IS SENT (4 Dec 2026) ────────
// A review found the NEW password trimmed before it is set (Settings → Password and the forced change) and
// proposed setting it as typed. That would lock a member out: every sign-in, and Settings' re-authentication,
// sends the typed value TRIMMED (`credentialCandidatesFor`). Trimmed on both sides, a pasted trailing space —
// which the password manager keeps — reaches Firebase as the password that was set. One side changed alone
// breaks it. The sending half is pinned here; the setting half is own-password.js's `changeOwnPassword`, the one
// door every surface sets a password through, and firebase-client.test.mjs drives it ("stored trimmed").
describe('a password is trimmed alike where it is set and where it is sent', () => {
    test('sign-in sends what a password manager fills, trimmed: the value the set paths stored', () => {
        assert.deepEqual(credentialCandidatesFor('G. Miller', 'Abcdefgh1 '), ['Abcdefgh1']);
        assert.deepEqual(credentialCandidatesFor('G. Miller', '  Abcdefgh1'), ['Abcdefgh1']);
    });

    test('a new password and its confirmation are compared as they will be stored', () => {
        assert.equal(validateNewPassword('G. Miller', 'Abcdefgh1 ', 'Abcdefgh1'), null,
            'a trailing space the store drops cannot make two passwords differ');
        assert.match(String(validateNewPassword('G. Miller', '        ', '        ')), /at least/,
            'a password of spaces is no password');
    });
});
