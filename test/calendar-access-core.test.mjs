// @lane hygiene
/**
 * calendar-access-core.test.mjs — the Calendar access decision, pinned.
 * Run: node scripts/run-tests.mjs test/calendar-access-core.test.mjs   (part of `npm run test:hygiene`)
 *
 * WHY THESE CASES AND NOT A MATRIX. `decideAccess` has two inputs and two outputs, so a full
 * matrix is a handful of trivially-passing assertions that would all still pass if the function returned
 * `named` for the wrong identity. The cases below are chosen the other way round: each one is a state the
 * SHIPPED app can genuinely be in, and each has a specific wrong answer that would ship a bug.
 *
 * The two that matter most are the halves of the `named` rule, because each rejects a real
 * situation the other cannot see — a local session with no restorable Firebase identity (on an
 * iPhone its IndexedDB read can fail; Safari's seven-day rule deletes both), and a Firebase identity
 * with no local session (the exact shape
 * `reconcileExpiredIdentity` exists to tear down). Answering `named` in either case would put the
 * base roster on screen as though it were current, which is the failure the whole feature is
 * built to prevent.
 */
import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import {
    decideAccess, noticeAudienceAllows,
    personalActionsAllowed, heldLockReason, noAnswerKind,
} from '../calendar-access-core.js';

import { nameToEmail as _email } from '../auth-identity.js';
const member  = { uid: 'abc123', isAnonymous: false, email: _email('G. Miller') };
const anon    = { uid: 'anon-1', isAnonymous: true };
const session = { name: 'G. Miller' };

describe('decideAccess', () => {
    test('a Firebase user who is somebody ELSE is not this session\'s member (v24.38)', async () => {
        const { nameToEmail } = await import('../auth-identity.js');
        const s = { name: 'G. Miller' };
        assert.equal(decideAccess({ session: s, firebaseUser: { uid: 'a', isAnonymous: false, email: nameToEmail('G. Miller') } }), 'named');
        assert.equal(decideAccess({ session: s, firebaseUser: { uid: 'b', isAnonymous: false, email: nameToEmail('S. Siexample') } }), 'none',
            'another tab signed a colleague in: the page must not show G. Miller over their reads');
    });

    test('a member with a live session and a restored identity → named', () => {
        assert.equal(decideAccess({ session, firebaseUser: member }), 'named');
    });

    test('a session with NO restorable Firebase identity → none, not named', () => {
        // The identity can fail to restore (on an iPhone its IndexedDB read can fail) while the
        // 60-day local session survives. Answering `named` would render the Calendar and let every
        // override read be denied — the base roster, presented as current.
        assert.equal(decideAccess({ session, firebaseUser: null }), 'none');
    });

    test('a Firebase identity with NO local session → none', () => {
        // Precisely what reconcileExpiredIdentity tears down. Trusting it here would let an expired
        // member keep reading the roster indefinitely.
        assert.equal(decideAccess({ session: null, firebaseUser: member }), 'none');
    });

    test('no input can produce any answer but `named` or `none`', () => {
        const sessions = [null, session, { name: '' }];
        const users = [null, member, anon, { uid: 'x', isAnonymous: false, email: 'someone@example.invalid' }];
        for (const s of sessions) for (const u of users) {
            assert.ok(['named', 'none'].includes(decideAccess({ session: s, firebaseUser: u })),
                `${JSON.stringify(s)} / ${JSON.stringify(u)}`);
        }
    });

    test('ANONYMOUS GRANTS NOTHING — the whole point of the change', () => {
        // The Calendar used to sign every visitor in anonymously. If this returned anything but
        // `none`, the feature would be re-admitting exactly the people it closes out.
        assert.equal(decideAccess({ session: null, firebaseUser: anon }), 'none');
        assert.equal(decideAccess({ session, firebaseUser: anon }), 'none');
    });

    test('a blank or whitespace session name is not a session', () => {
        assert.equal(decideAccess({ session: { name: '' }, firebaseUser: member }), 'none');
        assert.equal(decideAccess({ session: { name: '   ' }, firebaseUser: member }), 'none');
    });

    test('nothing at all → none', () => {
        assert.equal(decideAccess({ session: null, firebaseUser: null }), 'none');
        assert.equal(decideAccess({}), 'none');
    });
});

describe('the constants are the contract', () => {
    test('no PIN helper is left in the client (the staff PIN is retired, 23 Nov 2026)', async () => {
        const core = await import('../calendar-access-core.js');
        // The second half went in the cleanup release (27 Nov 2026), with the account.
        for (const gone of ['PIN_LENGTH', 'PIN_FIRST_HASH', 'normalisePin', 'isCompletePin', 'classifyUnlockFailure', 'attemptBackoffMs',
            'isViewerUser', 'CALENDAR_VIEWER_UID', 'CALENDAR_VIEWER_CLAIM']) {
            assert.equal(gone in core, false, `${gone} came back`);
        }
    });
});

// ── WHO A NOTICE IS ADDRESSED TO (v21.81; members only since the PIN was retired, 23 Nov 2026) ──────
//
// Reported by the owner the day the PIN went live: the Calendar's one-time notices were opening on
// the station PC, because they waited only for `calendarAccessReady`. Each notice has declared an
// audience since. The two that existed for the PIN — 'signed-out' and 'everyone' — went with it (no
// live notice used either), so the rule is members-only, and refuses anything else.
describe('which devices a notice is addressed to', () => {
    test('a members-only notice reaches a signed-in member and nobody else', () => {
        assert.equal(noticeAudienceAllows('members', 'named'), true);
        assert.equal(noticeAudienceAllows('members', 'none'), false);
        assert.equal(noticeAudienceAllows('members', 'viewer'), false, 'an access type that no longer exists');
    });

    test("the retired audiences, 'signed-out' and 'everyone', reach nobody", () => {
        for (const audience of ['signed-out', 'everyone']) {
            for (const type of ['named', 'none', 'viewer']) {
                assert.equal(noticeAudienceAllows(audience, type), false, `${audience} / ${type}`);
            }
        }
    });

    test('an audience nobody recognises reaches nobody, a signed-in member included', () => {
        // Fails towards the direction whose cost is visible: a notice that does not appear gets
        // noticed in testing.
        for (const audience of ['member', 'Members', 'staff', '', undefined, null]) {
            assert.equal(noticeAudienceAllows(/** @type {any} */ (audience), 'named'), false, String(audience));
        }
    });
});

describe('personalActionsAllowed — a button that says "yours" must mean it', () => {
    // Organised by what each wrong answer COSTS, and they are not symmetrical.
    //
    //   · OFFERING TOO MUCH is the reported defect and the quiet one. Nothing errors: the member
    //     taps "Leave dates" on a colleague's annual-leave day and arrives at a correct, complete
    //     list of their OWN leave, which they then have to work out is not what they asked for.
    //   · OFFERING TOO LITTLE costs a signed-in member on their own calendar one tap through the
    //     nav drawer. Real, and an order of magnitude cheaper, which is why every ambiguous input
    //     below is asserted to refuse.

    const OWN = { accessType: 'named', sessionName: 'G. Miller', shownMember: 'G. Miller' };

    test('your own calendar, signed in — the case both buttons exist for', () => {
        assert.equal(personalActionsAllowed(OWN), true);
    });

    test('a COLLEAGUE’s calendar refuses, however you are signed in', () => {
        // Browsing somebody else's roster is an ordinary thing every signed-in member may do —
        // that is what the member selector is — so this is not an edge case, it is the report.
        for (const type of ['named', 'none']) {
            assert.equal(
                personalActionsAllowed({ ...OWN, accessType: type, shownMember: 'S. Siexample' }), false,
                `${type}: a colleague's day must offer no personal action`);
        }
    });

    test('anything but a NAMED grant refuses, even with a live session name', () => {
        // THE CASE AN IDENTITY-ONLY RULE GETS WRONG. A name can still be in localStorage on a page that
        // was not granted to it (an identity that failed to restore leaves a valid 60-day session), so
        // the name alone must not light either button. It was `viewer` mode this refused until the
        // staff PIN was retired; asking for `named` refuses that and every other state.
        for (const type of ['none', 'viewer', '', undefined]) {
            assert.equal(personalActionsAllowed({ ...OWN, accessType: /** @type {any} */ (type) }), false,
                `${String(type)}: a stale local name must not count as a grant`);
        }
    });

    test('no name, a blank name and a missing member all refuse', () => {
        // A convenience fails closed. `undefined === undefined` is TRUE, which is the shape that
        // turns "both unknown" into "it is yours" — asserted rather than reasoned about.
        for (const [who, shown] of [[null, 'G. Miller'], [undefined, undefined], ['', ''],
                                    ['   ', '   '], ['G. Miller', null], ['G. Miller', '']]) {
            assert.equal(personalActionsAllowed({ accessType: 'named', sessionName: who, shownMember: shown }),
                false, `${JSON.stringify(who)} vs ${JSON.stringify(shown)} must refuse`);
        }
    });

    test('the comparison survives stored whitespace, on either side', () => {
        assert.equal(personalActionsAllowed({ ...OWN, sessionName: ' G. Miller ' }), true);
        assert.equal(personalActionsAllowed({ ...OWN, shownMember: 'G. Miller ' }), true);
    });

    test('a non-string on either side is refused rather than coerced', () => {
        for (const bad of [42, {}, [], true]) {
            assert.equal(personalActionsAllowed({ accessType: 'named', sessionName: bad, shownMember: bad }),
                false, `${JSON.stringify(bad)} is not a name`);
        }
    });
});

// NO ANSWER IS NOT A REFUSAL (owner, 12 Dec 2026: no signal on a train asked for a password). The held session's
// card follows the auth store: the three statuses that mean "no answer yet" get the no-connection card, a definitive
// one gets the member's sign-in — and a browser that knows it is offline needs no answer at all.
describe('heldLockReason', () => {
    test('still starting or still trying is no answer', () => {
        for (const authStatus of ['initialising', 'resolving']) {
            assert.equal(heldLockReason({ online: true, authStatus }), 'no-answer', authStatus);
        }
    });
    test('a transient failure is no answer only when it is the CONNECTION\'s (review, 12 Dec 2026)', () => {
        for (const authError of ['auth/network-request-failed', 'auth/timeout', 'auth/reset-check-unavailable']) {
            assert.equal(heldLockReason({ online: true, authStatus: 'degraded', authError }), 'no-answer', authError);
        }
        // A rate limit is not helped by trying again; an internal or storage failure is not a connection.
        for (const authError of ['auth/too-many-requests', 'auth/internal-error', 'auth/previous-user-shed-failed', null]) {
            assert.equal(heldLockReason({ online: true, authStatus: 'degraded', authError }), 'refused', String(authError));
        }
    });
    test('an answer that was no is a refusal: the member signs in', () => {
        for (const authStatus of ['signedOut', 'error', 'anonymous', 'named']) {
            assert.equal(heldLockReason({ online: true, authStatus }), 'refused', authStatus);
        }
    });
    test('a browser that says it is offline makes any transient failure no answer…', () => {
        assert.equal(heldLockReason({ online: false, authStatus: 'degraded', authError: 'auth/internal-error' }), 'no-answer');
    });
    // CALENDAR AUDIT B3/O2 (16 Dec 2026): offline, NOTHING is a refusal. A member this device has flagged as migrated,
    // whose reset was checked in the last six hours, sends no attempt at all (silent-sign-in.js → `planSilentAttempt`),
    // so the store ends `signedOut` with no error — the device's own memory, not a server — and the card asked for a
    // password the sign-in could not then send. A wrong `navigator.onLine` is answered by "Sign in instead" on the card.
    test('…and offline, a "refusal" is no answer: the flagged member\'s `signedOut` with nothing sent included', () => {
        assert.equal(heldLockReason({ online: false, authStatus: 'signedOut', authError: null }), 'no-answer');
        for (const authStatus of ['signedOut', 'error', 'anonymous']) {
            assert.equal(heldLockReason({ online: false, authStatus, authError: 'auth/invalid-credential' }), 'no-answer', authStatus);
        }
    });
    test('online, the same answers are refusals — the come-back card, as before', () => {
        assert.equal(heldLockReason({ online: true, authStatus: 'signedOut', authError: null }), 'refused');
        assert.equal(heldLockReason({ online: undefined, authStatus: 'signedOut', authError: null }), 'refused', 'a browser that cannot say is not offline');
    });
});

// WHICH NO ANSWER (calendar audit O3, 16 Dec 2026): the card says "No connection" only when that is known — the
// browser is offline, or the attempt failed on the network — and "Still connecting" while an attempt is merely slow,
// which a working connection also produces.
describe('noAnswerKind', () => {
    test('offline, or a NETWORK failure, is "no connection"', () => {
        assert.equal(noAnswerKind({ online: false, authStatus: 'resolving' }), 'offline');
        assert.equal(noAnswerKind({ online: false, authStatus: 'signedOut' }), 'offline');
        for (const authError of ['auth/network-request-failed', 'auth/reset-check-unavailable']) {
            assert.equal(noAnswerKind({ online: true, authStatus: 'degraded', authError }), 'offline', authError);
        }
    });
    test('still starting, still trying, or timed out waiting is "still connecting"', () => {
        for (const authStatus of ['initialising', 'resolving']) {
            assert.equal(noAnswerKind({ online: true, authStatus }), 'waiting', authStatus);
        }
        assert.equal(noAnswerKind({ online: true, authStatus: 'degraded', authError: 'auth/timeout' }), 'waiting');
        assert.equal(noAnswerKind({ online: undefined, authStatus: 'resolving' }), 'waiting');
    });
});
