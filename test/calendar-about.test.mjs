// @lane unit
/**
 * calendar-about.test.mjs — the line the Calendar's About panel adds to a bug report, saying whose Calendar was
 * on screen (calendar-about.js → `calendarShownLine`, out of calendar-app.js on 1 Dec 2026).
 * Run: node --experimental-test-module-mocks scripts/run-tests.mjs test/calendar-about.test.mjs   (part of test:unit)
 *
 * The panel's lifecycle is about-lightbox.js's and its own suites'; the logo's journey is e2e's.
 */
import { test, describe, mock } from 'node:test';
import assert from 'node:assert/strict';

// The two panels' modules wire a page at import (overlay-history.js listens on `window`); this suite reads a rule.
mock.module('../about-lightbox.js', { namedExports: { initAboutLightbox: () => null } });
mock.module('../tips-lightbox.js', { namedExports: { initTipsLightbox: () => null } });

const { calendarShownLine } = await import('../calendar-about.js');

describe('calendarShownLine', () => {
    test('a locked Calendar shows nobody, whatever the picker holds', () => {
        assert.equal(calendarShownLine({ accessType: 'none', firstRun: false, memberName: 'B. Shown' }), 'Calendar shown: None (locked)');
    });

    test('a first run has picked nobody: the default member is not named', () => {
        assert.equal(calendarShownLine({ accessType: 'named', firstRun: true, memberName: 'Default Admin' }), 'Calendar shown: Not selected');
    });

    test('otherwise the member on screen — a colleague\'s as often as the reader\'s own', () => {
        assert.equal(calendarShownLine({ accessType: 'named', firstRun: false, memberName: 'B. Shown' }), 'Calendar shown: B. Shown');
        assert.equal(calendarShownLine({ accessType: 'named', firstRun: false, memberName: undefined }), 'Calendar shown: Not selected');
    });
});
