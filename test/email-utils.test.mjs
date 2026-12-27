// @lane hygiene
/**
 * email-utils.test.mjs — what a work email may be: its shape, the Chiltern domain, the Other Staff
 * exception, and the Settings field's local-part round trip (email-utils.js). Moved out of
 * roster-data.test.mjs (whole-app review, Dec 2026) so a module's tests are found under its name.
 */
import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import { teamMembers, isOtherStaff, CONFIG } from '../roster-data.js';
import { inventedRow, serveInventedRows } from '../test-fixtures/invented-members.mjs';
import { isChilternWorkEmail, workEmailLocalPart, workEmailFrom, emailMayBeAnyDomain, contactEmailProblem, CONTACT_EMAIL_MAX } from '../email-utils.js';

describe('isChilternWorkEmail', () => {
    test('accepts a valid Chiltern work email (any case on the domain)', () => {
        assert.equal(isChilternWorkEmail('john.smith@chilternrailways.co.uk'), true);
        assert.equal(isChilternWorkEmail('  John.Smith@ChilternRailways.CO.UK  '), true);
    });
    test('rejects a valid email on the wrong domain', () => {
        assert.equal(isChilternWorkEmail('john.smith@gmail.com'), false);
        assert.equal(isChilternWorkEmail('john@arriva.co.uk'), false);
    });
    test('rejects look-alike and subdomain spoofs', () => {
        assert.equal(isChilternWorkEmail('x@evil-chilternrailways.co.uk'), false);
        assert.equal(isChilternWorkEmail('x@sub.chilternrailways.co.uk'), false);
        assert.equal(isChilternWorkEmail('x@chilternrailways.co.uk.evil.com'), false);
    });
    test('rejects non-emails and non-strings', () => {
        assert.equal(isChilternWorkEmail('notanemail'), false);
        assert.equal(isChilternWorkEmail(''), false);
        assert.equal(isChilternWorkEmail(/** @type {any} */ (null)), false);
    });
});

// The Settings field shows `@chilternrailways.co.uk` beside itself, so it holds the LOCAL
// PART. Organised by what each wrong answer costs, because the two directions are not
// remotely symmetrical:
//
//   SILENTLY CHANGING AN ADDRESS is the dangerous one. Strip any `@…` rather than only our
//   own, and `g.miller@gmail.com` becomes `g.miller`, which the save path then completes
//   into a Chiltern address the member never gave — stored, validated, and pointing at
//   somebody else's mailbox for the account recovery this field exists to enable. Nothing
//   errors; the card says "✓ Saved".
//
//   SHOWING THE DOMAIN TWICE is the reported defect (v22.39 external review) — visible the
//   moment a member with a saved address opens the card, and it costs them a retype.
// AN OTHER STAFF LOGIN'S EMAIL MAY BE ON ANY DOMAIN (owner, 12 Dec 2026) — and only theirs. The record's name decides,
// never who is typing, so the admin saving on their behalf gets the same answer (Operations → Account status).
describe('emailMayBeAnyDomain / contactEmailProblem', () => {
    // INVENTED, one of each kind: found on the live table, these went red the day the one Other Staff login left.
    const OTHER = 'Q. Otherexample', ROSTERED = 'Q. Example';
    serveInventedRows(teamMembers, [inventedRow({ name: OTHER, role: 'Other Staff', otherStaff: true }), inventedRow({ name: ROSTERED })]);
    test('the fixture has both kinds of member', () => {
        assert.deepEqual([OTHER, ROSTERED].map(n => isOtherStaff(teamMembers.find(m => m.name === n))), [true, false]);
    });
    test('only an Other Staff row may hold another domain', () => {
        assert.equal(emailMayBeAnyDomain(OTHER), true);
        assert.equal(emailMayBeAnyDomain(ROSTERED), false);
        for (const nobody of [null, undefined, '', 'Not A. Member']) assert.equal(emailMayBeAnyDomain(nobody), false);
    });
    test('an Other Staff record takes any valid address, and still refuses a non-address', () => {
        for (const ok of ['someone@gmail.com', ' someone@agency.example.co.uk ', 'someone@chilternrailways.co.uk', "o'brien@example.ie", 'a.b-c+d@mail.example.org']) {
            assert.equal(contactEmailProblem(ok, OTHER), null, ok);
        }
        for (const bad of ['someone', 'someone@gmail', 'some one@gmail.com']) assert.equal(contactEmailProblem(bad, OTHER), 'invalid', bad);
        assert.equal(contactEmailProblem('', OTHER), 'empty');
        assert.equal(contactEmailProblem('   ', OTHER), 'empty');
    });
    // THE OUTSIDE REVIEW'S THREE (12 Dec 2026): each passed the old `[^\s@]+@[^\s@]+\.…` and the first two still would
    // have been saved by the rule, while the third passed here and was refused by it as a "sign out" error.
    test('a doubled dot, a trailing comma and an address over the cap are refused, each for what it is', () => {
        assert.equal(contactEmailProblem('test@domain..com', OTHER), 'invalid');
        assert.equal(contactEmailProblem('test@example.co.uk,', OTHER), 'invalid');
        const long = 'a'.repeat(CONTACT_EMAIL_MAX) + '@example.co.uk';
        assert.equal(contactEmailProblem(long, OTHER), 'too-long');
        assert.equal(contactEmailProblem('a'.repeat(CONTACT_EMAIL_MAX - 15) + '@example.co.uk', OTHER), null, 'under the cap is fine');
        // THE CAP ITSELF, AND ONE OVER (test audit, 22 Dec 2026). "At the cap" above is one character under it and the
        // refused address fourteen over, so `>` could become `>=`, or the cap ten characters looser, with this file
        // passing. The rule takes `size() <= 200`: an address of exactly the cap is saved, and one of cap + 1 would be
        // let through here only to be refused by the rule as a permission error.
        const sized = (/** @type {number} */ n) => 'a'.repeat(n - '@example.co.uk'.length) + '@example.co.uk';
        assert.equal(sized(CONTACT_EMAIL_MAX).length, CONTACT_EMAIL_MAX, 'premise: an address of exactly the cap');
        assert.equal(contactEmailProblem(sized(CONTACT_EMAIL_MAX), OTHER), null, 'exactly the cap is what the rule accepts');
        assert.equal(contactEmailProblem(sized(CONTACT_EMAIL_MAX + 1), OTHER), 'too-long', 'one over is what the rule refuses');
        assert.equal(contactEmailProblem(`  ${sized(CONTACT_EMAIL_MAX)}  `, OTHER), null, 'the spaces round it are not saved, so they are not counted');
        for (const bad of ['.a@x.com', 'a.@x.com', 'a..b@x.com', 'someone@mail..example.com', 'a@-x.com', 'a@x-.com', 'a@x.c', 'a@x.c0m', 'a(b)@x.com', 'a,b@x.com', 'a;b@x.com', '<a@x.com>']) {
            assert.equal(contactEmailProblem(bad, OTHER), 'invalid', bad);
        }
    });
    test('everyone else is still held to Chiltern\'s domain', () => {
        assert.equal(contactEmailProblem('someone@gmail.com', ROSTERED), 'not-chiltern');
        assert.equal(contactEmailProblem('someone@chilternrailways.co.uk', ROSTERED), null);
        assert.equal(contactEmailProblem('someone@gmail.com', null), 'not-chiltern');
        assert.equal(contactEmailProblem('some..one@chilternrailways.co.uk', ROSTERED), 'invalid', 'the shape is asked first');
    });
});

describe('workEmailLocalPart / workEmailFrom', () => {
    describe('never silently changes an address', () => {
        test('a foreign domain survives the strip, so the validator can refuse it', () => {
            assert.equal(workEmailLocalPart('g.miller@gmail.com'), 'g.miller@gmail.com');
            assert.equal(workEmailFrom('g.miller@gmail.com'),      'g.miller@gmail.com');
            assert.equal(isChilternWorkEmail(workEmailFrom('g.miller@gmail.com')), false);
        });
        test('a look-alike domain is not treated as ours', () => {
            assert.equal(workEmailLocalPart('x@evil-chilternrailways.co.uk'), 'x@evil-chilternrailways.co.uk');
            assert.equal(workEmailLocalPart('x@sub.chilternrailways.co.uk'),  'x@sub.chilternrailways.co.uk');
        });
        test('an address whose @ was deleted is left as it is, for the validator to refuse', () => {
            // edit-sequence tests, 25 Nov 2026: completing it gave a.haexamplechilternrailways.co.uk@chilternrailways.co.uk
            assert.equal(workEmailFrom('a.haexamplechilternrailways.co.uk'), 'a.haexamplechilternrailways.co.uk');
            assert.equal(workEmailFrom('A.Haexample ChilternRailways.CO.UK'), 'A.Haexample ChilternRailways.CO.UK');
            assert.equal(workEmailFrom('a.haexample'), 'a.haexample@chilternrailways.co.uk', 'a local part is still completed');
        });
        test('an empty field saves nothing rather than a bare domain', () => {
            assert.equal(workEmailFrom(''),     '');
            assert.equal(workEmailFrom('   '),  '');
            assert.equal(workEmailFrom(/** @type {any} */ (null)), '');
        });
    });

    describe('never shows the domain twice', () => {
        test('a saved full address loads as the local part', () => {
            assert.equal(workEmailLocalPart('g.miller@chilternrailways.co.uk'), 'g.miller');
        });
        test('autofill in any case is stripped', () => {
            assert.equal(workEmailLocalPart('G.Miller@ChilternRailways.CO.UK'), 'G.Miller');
            assert.equal(workEmailLocalPart('  g.miller@CHILTERNRAILWAYS.CO.UK  '), 'g.miller');
        });
        test('a local part is left alone', () => {
            assert.equal(workEmailLocalPart('g.miller'), 'g.miller');
            assert.equal(workEmailLocalPart(''), '');
            assert.equal(workEmailLocalPart(/** @type {any} */ (undefined)), '');
        });
    });

    describe('the round trip', () => {
        test('full → local → full is the same address, and local → full → local the same local part', () => {
            for (const e of ['g.miller@chilternrailways.co.uk', 's.siexample@chilternrailways.co.uk']) {
                assert.equal(workEmailFrom(workEmailLocalPart(e)), e, 'full → local → full is the same address');
            }
            for (const l of ['g.miller', 'm.roexample', "o'brien.x"]) {
                assert.equal(workEmailLocalPart(workEmailFrom(l)), l, 'local → full → local is the same local part');
            }
        });
        test('completing a local part produces an address the validator accepts', () => {
            assert.equal(isChilternWorkEmail(workEmailFrom('g.miller')), true);
        });
        test('workEmailFrom is idempotent, so calling it on an autofilled value is safe', () => {
            const once = workEmailFrom('g.miller');
            assert.equal(workEmailFrom(once), once);
        });
        test('both read the domain from CONFIG rather than a literal', () => {
            assert.equal(workEmailFrom('a'), 'a@' + CONFIG.WORK_EMAIL_DOMAIN);
            assert.equal(workEmailLocalPart('a@' + CONFIG.WORK_EMAIL_DOMAIN), 'a');
        });
    });
});
