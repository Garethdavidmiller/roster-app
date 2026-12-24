// @ts-check
// @lane hygiene
/**
 * newsletter-recency.test.mjs — the ☰ menu offers the Marylebone Newsletter only while its latest
 * issue is under six weeks old (newsletter-recency.js, owner, 14 Nov 2026).
 * Run: node scripts/run-tests.mjs test/newsletter-recency.test.mjs   (part of `npm run test:hygiene`)
 *
 * Every date here is FIXED, and "today" is handed in, so "six weeks later" is tested rather than
 * assumed: the boundary day, a clock change inside the window, a date that is not a date. The storage
 * is a real Map behind the real `ls.js`, so a key the module writes under one spelling and reads under
 * another would fail here. The browser half (the drawer, the Calendar's check, an Operations upload)
 * is e2e/calendar-documents.spec.js and e2e/operations-documents.spec.js.
 */
import { test, beforeEach } from 'node:test';
import assert from 'node:assert/strict';

/** @type {Map<string,string>} */
const store = new Map();
let storageWorks = true;
globalThis.localStorage = /** @type {any} */ ({
    getItem: (/** @type {string} */ k) => { if (!storageWorks) throw new Error('SecurityError'); return store.has(k) ? store.get(k) : null; },
    setItem: (/** @type {string} */ k, /** @type {string} */ v) => { if (!storageWorks) throw new Error('SecurityError'); store.set(k, String(v)); },
    removeItem: (/** @type {string} */ k) => { store.delete(k); },
});

const {
    NEWSLETTER_RECENT_DAYS, NEWSLETTER_LATEST_KEY, isRecentIssue, newsletterInMenu,
    recordLatestNewsletter, DOC_DATES_CHANGED,
} = await import('../newsletter-recency.js');

/** Noon local time, so no test depends on the hour it runs at. */
const day = (/** @type {string} */ iso) => new Date(`${iso}T12:00:00`);

/**
 * The module also keeps this page's answer in memory (for a device whose storage refuses it), and one
 * import is one page. So every test that reads the menu RECORDS its own starting answer first, through
 * the module, and the one test about a later page load imports a second copy of the module.
 */
beforeEach(() => { storageWorks = true; store.clear(); });

test('the window is six weeks, which the copy says in words (guide-app-parity.test.mjs holds the words)', () => {
    assert.equal(NEWSLETTER_RECENT_DAYS, 6 * 7);
});

test('an issue is recent from its own day until the day before it is six weeks old', () => {
    assert.equal(isRecentIssue('2026-11-14', day('2026-11-14')), true, 'issued today');
    assert.equal(isRecentIssue('2026-10-04', day('2026-11-14')), true, '41 days old');
    assert.equal(isRecentIssue('2026-10-03', day('2026-11-14')), false, 'six weeks old to the day');
    assert.equal(isRecentIssue('2026-07-31', day('2026-11-14')), false, 'July’s issue in November');
});

test('an issue dated after today is recent: it is the latest, and nothing newer can be offered instead', () => {
    assert.equal(isRecentIssue('2026-12-01', day('2026-11-14')), true);
});

// THE CLOCK CHANGES RUN IN LONDON TIME, whatever zone the run is in (admin-rangepicker.test.mjs has the
// same helper, and says why): CI runs in UTC, which changes no clocks, so a count by HOURS passes there.
// The premise checks make sure the zone really does change its clocks, so this cannot pass vacuously.
/** Run `fn` with the process clock in `tz`, restoring the previous zone afterwards. */
function inZone(/** @type {string} */ tz, /** @type {() => void} */ fn) {
    const prev = process.env.TZ;
    process.env.TZ = tz;
    try { fn(); } finally { if (prev === undefined) delete process.env.TZ; else process.env.TZ = prev; }
}

test('the days are counted by the calendar, so a clock change inside the window moves nothing', () => {
    inZone('Europe/London', () => {
        assert.notEqual(new Date(2026, 9, 24).getTimezoneOffset(), new Date(2026, 9, 26).getTimezoneOffset(),
            'premise: the clocks go back in this zone on 25 October 2026');
        assert.notEqual(new Date(2026, 2, 28).getTimezoneOffset(), new Date(2026, 2, 30).getTimezoneOffset(),
            'premise: the clocks go forward in this zone on 29 March 2026');
        // Every minute of a day gives that day's answer: a count by hours calls one minute past midnight on
        // 1 May only 41 days 23 hours after 20 March, because the clocks went forward in between.
        for (const [h, m] of [[0, 1], [12, 0], [23, 59]]) {
            const at = (/** @type {number} */ mo, /** @type {number} */ d) => new Date(2026, mo - 1, d, h, m);
            const when = `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}`;
            assert.equal(isRecentIssue('2026-10-25', at(12, 5)), true, `41 days across the autumn change, at ${when}`);
            assert.equal(isRecentIssue('2026-10-25', at(12, 6)), false, `42 days across the autumn change, at ${when}`);
            assert.equal(isRecentIssue('2026-03-20', at(4, 30)), true, `41 days across the spring change, at ${when}`);
            assert.equal(isRecentIssue('2026-03-20', at(5, 1)), false, `42 days across the spring change, at ${when}`);
        }
    });
});

test('a date that cannot be read is never recent', () => {
    for (const bad of [null, undefined, '', '2026-11', '14/11/2026', '2026-13-01', '2026-02-30', '2026-11-14T00:00', 20261114, {}]) {
        assert.equal(isRecentIssue(bad, day('2026-11-14')), false, `${JSON.stringify(bad)} counted as recent`);
    }
});

test('the menu offers it only while this device knows of a recent issue', () => {
    recordLatestNewsletter('2026-11-10');
    assert.equal(newsletterInMenu(day('2026-11-14')), true, 'a recent issue');
    assert.equal(newsletterInMenu(day('2026-12-22')), false, 'the same answer, six weeks on: it ages with no read at all');
    recordLatestNewsletter(null);
    assert.equal(newsletterInMenu(day('2026-11-14')), false, 'the server said none has been uploaded');
    assert.equal(store.get(NEWSLETTER_LATEST_KEY), '', '"none" is kept as an answer, not as never asked');
});

test('the answer is kept on the device, under the one key, as the date itself, for the next page to read', async () => {
    recordLatestNewsletter('2026-11-10');
    assert.equal(store.get(NEWSLETTER_LATEST_KEY), '2026-11-10');
    // A later page: a second copy of the module, with no answer of its own in memory, reads the device's.
    const nextPage = await import('../newsletter-recency.js?page=2');
    assert.equal(nextPage.newsletterInMenu(day('2026-11-14')), true, 'the next page did not read the answer this one kept');
    store.set(NEWSLETTER_LATEST_KEY, '2026-07-31');   // another page has since been told of nothing newer
    assert.equal(nextPage.newsletterInMenu(day('2026-11-14')), false);
    // …while the page that was TOLD of the 10 November issue goes by what it heard itself (the module's `_known`).
    assert.equal(newsletterInMenu(day('2026-11-14')), true, 'this page’s own answer did not come first');
});

// THE OPEN ☰ MENU IS TOLD (test audit, 22 Dec 2026). The drawer redraws its document rows on this event
// (nav-panel.js); with the announcement deleted, an issue recorded while the drawer was open left its row as
// it was, and no test in the suite said so.
test('a recorded answer is announced to the page, once, under the name the drawer listens for', () => {
    /** @type {string[]} */ const heard = [];
    /** @type {any} */ (globalThis).window = { dispatchEvent: (/** @type {Event} */ e) => { heard.push(e.type); return true; } };
    try {
        recordLatestNewsletter('2026-11-10');
        assert.deepEqual(heard, [DOC_DATES_CHANGED]);
        assert.equal(DOC_DATES_CHANGED, 'myb-doc-dates-changed');
        recordLatestNewsletter(null);
        assert.equal(heard.length, 2, '"none" is news to the menu too: the row must go');
    } finally {
        delete (/** @type {any} */ (globalThis)).window;
    }
});

test('a device whose storage refuses it still shows the button it has just been told about', () => {
    storageWorks = false;
    recordLatestNewsletter('2026-11-10');
    assert.equal(newsletterInMenu(day('2026-11-14')), true, 'held in memory for the page');
    recordLatestNewsletter(null);
    assert.equal(newsletterInMenu(day('2026-11-14')), false);
});

// The upload rule and the server check went to doc-dates.js on 18 Dec 2026 (`noteUploaded`, `checkLatest` — one of
// each for the three kinds, docs-notifs-15), and their tests with them, to doc-dates.test.mjs's one suite over the three.
