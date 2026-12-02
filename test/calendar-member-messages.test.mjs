// @lane unit
/**
 * calendar-member-messages.test.mjs — the words the Calendar says when the saved name has gone from the roster
 * (calendar-member-messages.js → `staleMemberLine`, out of calendar-app.js on 1 Dec 2026).
 * Run: node --experimental-test-module-mocks scripts/run-tests.mjs test/calendar-member-messages.test.mjs   (part of test:unit)
 *
 * The inputs are the two call sites' (calendar-app.js): `renderCalendar` names the member it falls back to, in the
 * Calendar; the start-up block names nobody on a first run, and says Team View when the page opens there.
 */
import { test, describe } from 'node:test';
import assert from 'node:assert/strict';

const { staleMemberLine } = await import('../calendar-member-messages.js');

describe('staleMemberLine', () => {
    // Names are joined by NON-BREAKING spaces, so a name is never split across lines ("G. / Miller"; whole-app check).
    test('a colleague\'s saved name is quoted, and the member now shown is named', () => {
        assert.equal(staleMemberLine({ staleName: 'A. Leaver', fallbackName: 'B. Shown', ownName: 'C. Reader' }),
            '"A.\u00a0Leaver" is no longer in the roster — showing B.\u00a0Shown’s calendar. Choose a name from the list below.');
    });

    test('the reader\'s OWN name is said to them, not about them in quotes', () => {
        assert.equal(staleMemberLine({ staleName: 'C. Reader', fallbackName: 'B. Shown', ownName: 'C. Reader' }),
            'Your name is no longer in the roster — showing B.\u00a0Shown’s calendar. Choose a name from the list below.');
    });

    test('a first run shows nobody, so the line names nobody', () => {
        assert.equal(staleMemberLine({ staleName: 'A. Leaver', fallbackName: null }),
            '"A.\u00a0Leaver" is no longer in the roster. Choose a name from the list below.');
    });

    test('in Team View, where the picker is hidden, it says how to reach it', () => {
        assert.equal(staleMemberLine({ staleName: 'A. Leaver', fallbackName: 'B. Shown', inTeamView: true }),
            '"A.\u00a0Leaver" is no longer in the roster — showing B.\u00a0Shown’s calendar. Select 📅 Month, then choose a name from the list.');
    });

    test('signed out, no name is the reader\'s own', () => {
        assert.match(staleMemberLine({ staleName: 'A. Leaver', fallbackName: 'B. Shown', ownName: null }), /^"A\.\u00a0Leaver"/);
    });
});
