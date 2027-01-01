// @ts-check
// @lane hygiene
/**
 * doc-dates.test.mjs — the ☰ menu's date beside the Daily Huddle, Weekly Retail Circular and Marylebone
 * Newsletter (doc-dates.js, owner, 27 Nov 2026).
 * Run: node scripts/run-tests.mjs test/doc-dates.test.mjs
 */
import { test, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { installMemoryStorage } from '../test-fixtures/memory-storage.mjs';

const { store } = installMemoryStorage();
const { recordDocDate, docDate, docDateLabel, checkLatest, noteUploaded, DOC_DATE_KEYS, huddleForDate: huddleForAnyDate, HUDDLE_NEXT_DAY_FROM_HOUR, HUDDLE_FLOW_UPLOADER } = await import('../doc-dates.js');
const { recordLatestNewsletter, newsletterInMenu, NEWSLETTER_LATEST_KEY, DOC_DATES_CHANGED } = await import('../newsletter-recency.js');

const NOW = new Date(2026, 10, 27, 12);
/** @type {Array<'huddle'|'circular'|'newsletter'>} */ const KINDS = ['huddle', 'circular', 'newsletter'];
/** Where each kind's date is kept on the device. */
const KEY_OF = { huddle: DOC_DATE_KEYS.huddle, circular: DOC_DATE_KEYS.circular, newsletter: NEWSLETTER_LATEST_KEY };
beforeEach(() => { store.clear(); for (const k of KINDS) recordDocDate(k, null); store.clear(); });

test('a Huddle is worded for the day it plans, an issue by its own date', () => {
    recordDocDate('huddle', '2026-11-28');
    recordDocDate('circular', '2026-11-27');
    recordLatestNewsletter('2026-11-02');
    assert.equal(docDateLabel('huddle', NOW), 'for Sat 28 Nov');
    assert.equal(docDateLabel('circular', NOW), 'Fri 27 Nov');
    assert.equal(docDateLabel('newsletter', NOW), 'Mon 2 Nov', 'the Newsletter\'s date is newsletter-recency.js\'s');
});

test('another year\'s date carries its year, in full', () => {
    recordDocDate('circular', '2025-12-30');
    assert.equal(docDateLabel('circular', NOW), 'Tue 30 December 2025');
});

test('a date this device does not know, or cannot read, is never guessed', () => {
    assert.equal(docDateLabel('huddle', NOW), '', 'never heard');
    recordDocDate('huddle', 'tomorrow');
    assert.equal(docDate('huddle'), '', 'not a date: kept as none');
    recordDocDate('huddle', '2026-02-30');
    assert.equal(docDateLabel('huddle', NOW), '', 'not a real date');
});

// ── ONE STORE, ONE CHECK, ONE UPLOAD RULE FOR ALL THREE KINDS (docs-notifs-15, 18 Dec 2026) ───────────────────────────
// They were written three times in two modules — two upload rules here byte for byte, the Newsletter's in
// newsletter-recency.js, two checks with one body — each with its own tests. One parameterised suite now.
for (const kind of KINDS) {
    test(`${kind}: the check waits for the session, then keeps the server's answer — "none" included`, async () => {
        /** @type {(v?: any) => void} */ let open = () => {};
        const ready = new Promise(r => { open = r; });
        let reads = 0;
        const done = checkLatest(kind, { ready, canRead: () => true, fetchLatest: async () => { reads++; return { date: '2026-11-27', storageUrl: 'x' }; } });
        await new Promise(r => setTimeout(r, 0));
        assert.equal(reads, 0, 'it read before the page had a session');
        open();
        await done;
        assert.equal(store.get(KEY_OF[kind]), '2026-11-27');
        assert.equal(docDate(kind), '2026-11-27');
        await checkLatest(kind, { ready: Promise.resolve(), canRead: () => true, fetchLatest: async () => null });
        assert.equal(docDate(kind), '', 'the server said there is none');
    });

    test(`${kind}: a shut gate asks nothing, and a read that fails or is refused changes nothing — and never rejects`, async (t) => {
        t.mock.method(console, 'warn', () => {});
        recordDocDate(kind, '2026-11-27');
        let reads = 0;
        await checkLatest(kind, { ready: Promise.resolve(), canRead: () => false, fetchLatest: async () => { reads++; return { date: '2026-12-04' }; } });
        assert.equal(reads, 0, 'a locked Calendar asked anyway');
        for (const err of [new Error('offline'), Object.assign(new Error('denied'), { code: 'permission-denied' })]) {
            await checkLatest(kind, { ready: Promise.resolve(), canRead: () => true, fetchLatest: () => Promise.reject(err) });
        }
        // A session that never arrives is a check that never finishes — not one that throws.
        await checkLatest(kind, { ready: Promise.reject(new Error('no session')), canRead: () => true, fetchLatest: async () => null });
        assert.equal(docDate(kind), '2026-11-27', 'what the device knew was overwritten');
    });

    // AN UPLOAD ON THIS DEVICE is its ☰ date at once — unless the device knows a later one.
    test(`${kind}: an upload here moves the date forward, never back, and an unreadable date changes nothing`, () => {
        noteUploaded(kind, '2026-11-27');
        assert.equal(docDate(kind), '2026-11-27', 'after "never heard", the first upload is the latest');
        noteUploaded(kind, '2026-11-20');
        assert.equal(docDate(kind), '2026-11-27', 'an older one filed for the record stood in for the newer one');
        noteUploaded(kind, '2026-12-04');
        assert.equal(docDate(kind), '2026-12-04');
        for (const bad of ['not a date', '2026-02-30', '']) noteUploaded(kind, bad);
        assert.equal(docDate(kind), '2026-12-04', 'an unreadable date replaced the latest');
        recordDocDate(kind, null);
        for (const bad of ['not a date', '2026-02-30']) noteUploaded(kind, bad);
        assert.equal(store.get(KEY_OF[kind]), '', 'an unreadable date replaced "none"');
        noteUploaded(kind, '2026-11-10');
        assert.equal(docDate(kind), '2026-11-10', 'after "none", the first upload is the latest');
        // The evening's Huddle, known here as tomorrow's, replaced by an upload: the server says this one is the newest now.
        noteUploaded(kind, '2026-11-09', true);
        assert.equal(docDate(kind), '2026-11-09', 'the newest there is did not stand');
    });
}

test('the Newsletter\'s date is the one its ☰ button reads: an upload shows the button at once', () => {
    recordDocDate('newsletter', '2026-07-31');
    assert.equal(newsletterInMenu(new Date(2026, 10, 14, 12)), false, 'premise: an old issue hides the button');
    noteUploaded('newsletter', '2026-11-10');
    assert.equal(newsletterInMenu(new Date(2026, 10, 14, 12)), true);
});

// A HUDDLE THAT ARRIVES AFTER MIDDAY IS TOMORROW'S (owner, 27 Nov 2026). The flow files a Huddle under the
// London date its email arrived; the evening's Huddle plans the next day.
const utc = (/** @type {number[]} */ ...a) => Date.UTC(a[0], a[1] - 1, a[2], a[3], a[4] ?? 0);
/** A Huddle the FLOW delivered — the only uploads the after-midday rule moves. @param {unknown} date @param {unknown} at */
const huddleForDate = (date, at) => huddleForAnyDate(date, at, HUDDLE_FLOW_UPLOADER);

test('the flow\'s uploader is the value the flow writes', () => {
    const ingest = readFileSync(new URL('../functions/huddle-ingest.js', import.meta.url), 'utf8');
    assert.match(ingest, new RegExp(`const FLOW_UPLOADER = '${HUDDLE_FLOW_UPLOADER}';`), 'functions/huddle-ingest.js writes another uploadedBy');
});

test('a Huddle put up BY HAND is for the day chosen, whenever it went up', () => {
    // The Operations card offers today's date; a hand upload writes uploadedAt too, and the member's name.
    assert.equal(huddleForAnyDate('2026-11-27', utc(2026, 11, 27, 13), 'G. Miller'), '2026-11-27', 'by hand for today at 13:00');
    assert.equal(huddleForAnyDate('2026-11-27', utc(2026, 11, 27, 19), 'G. Miller'), '2026-11-27', 'by hand for today in the evening');
    assert.equal(huddleForAnyDate('2026-11-27', utc(2026, 11, 27, 19), undefined), '2026-11-27', 'nobody recorded: taken as filed');
    assert.equal(huddleForAnyDate('2026-11-27', utc(2026, 11, 27, 19), ''), '2026-11-27');
    assert.equal(huddleForAnyDate('2026-11-27', utc(2026, 11, 27, 19), HUDDLE_FLOW_UPLOADER), '2026-11-28', 'the flow\'s evening Huddle still moves');
});

test('a Huddle filed under the day it arrived, arriving at 12:00 London or later, is the next day\'s', () => {
    assert.equal(HUDDLE_NEXT_DAY_FROM_HOUR, 12);
    assert.equal(huddleForDate('2026-11-27', utc(2026, 11, 27, 19)), '2026-11-28', 'the evening Huddle (GMT)');
    assert.equal(huddleForDate('2026-11-27', utc(2026, 11, 27, 12)), '2026-11-28', '12:00 itself is after midday');
    assert.equal(huddleForDate('2026-11-27', utc(2026, 11, 27, 11, 59)), '2026-11-27', '11:59 is the morning: that day\'s');
    assert.equal(huddleForDate('2026-11-27', utc(2026, 11, 27, 6, 30)), '2026-11-27', 'a morning Huddle is that day\'s');
});

test('the hour is LONDON\'s, on both sides of the clock change', () => {
    assert.equal(huddleForDate('2026-07-10', utc(2026, 7, 10, 11)), '2026-07-11', '11:00 UTC is 12:00 BST: the next day\'s');
    assert.equal(huddleForDate('2026-07-10', utc(2026, 7, 10, 10, 59)), '2026-07-10', '10:59 UTC is 11:59 BST: that day\'s');
    assert.equal(huddleForDate('2026-07-10', utc(2026, 7, 9, 23, 30)), '2026-07-10', '23:30 UTC on the 9th is 00:30 BST on the 10th: a morning');
});

test('the next day crosses a month and a year', () => {
    assert.equal(huddleForDate('2026-11-30', utc(2026, 11, 30, 18)), '2026-12-01');
    assert.equal(huddleForDate('2026-12-31', utc(2026, 12, 31, 18)), '2027-01-01');
});

test('a date not filed under the day it arrived is taken as filed, so no date moves twice', () => {
    assert.equal(huddleForDate('2026-11-28', utc(2026, 11, 27, 19)), '2026-11-28', 'filed under tomorrow already');
    assert.equal(huddleForDate('2026-11-20', utc(2026, 11, 27, 15)), '2026-11-20', 'an older one filled in later');
});

test('an arrival this device cannot read leaves the date as filed; a date that is not one is none', () => {
    assert.equal(huddleForDate('2026-11-27', undefined), '2026-11-27', 'a write still pending in the cache');
    assert.equal(huddleForDate('2026-11-27', null), '2026-11-27');
    assert.equal(huddleForDate('2026-11-27', 'yesterday'), '2026-11-27');
    assert.equal(huddleForDate('2026-11-27', { toMillis: () => utc(2026, 11, 27, 19) }), '2026-11-28', 'a Firestore Timestamp');
    assert.equal(huddleForDate('2026-11-27', new Date(utc(2026, 11, 27, 19))), '2026-11-28', 'a Date');
    assert.equal(huddleForDate(null, utc(2026, 11, 27, 19)), null);
    assert.equal(huddleForDate('27/11/2026', utc(2026, 11, 27, 19)), null);
});

test('the menu words the evening Huddle for the day it plans', () => {
    recordDocDate('huddle', huddleForDate('2026-11-27', utc(2026, 11, 27, 19)));
    assert.equal(docDateLabel('huddle', NOW), 'for Sat 28 Nov');
});

// ── WHETHER THE LATEST HUDDLE OPENS AS A FILE (11 Dec 2026) — the ☰ row opens a file Huddle in one tap ──────────────
const { recordHuddleForm, huddleOpensAsFile, HUDDLE_FORM_KEY } = await import('../doc-dates.js');
test('a PDF Huddle opens as a file; a converted one is read in the app; none, or unknown, is not a file', () => {
    recordHuddleForm({ date: '2026-12-11', storageUrl: 'x', fileType: 'pdf' });
    assert.equal(huddleOpensAsFile(), true);
    assert.equal(localStorage.getItem(HUDDLE_FORM_KEY), 'file');
    recordHuddleForm({ date: '2026-12-11', storageUrl: 'x', fileType: 'docx', htmlContent: '<p>Plan</p>' });
    assert.equal(huddleOpensAsFile(), false, 'converted: the viewer');
    recordHuddleForm({ date: '2026-12-11', storageUrl: 'x', fileType: 'docx', htmlContent: '   ' });
    assert.equal(huddleOpensAsFile(), true, 'a Word Huddle whose conversion left nothing opens as a file, as the viewer does');
    recordHuddleForm(null);
    assert.equal(huddleOpensAsFile(), false, 'none: the viewer says so');
});

// ── A HAND UPLOAD ASKS BEFORE IT REPLACES A HUDDLE ALREADY FILED (docs-notifs-2, 18 Dec 2026) ─────────────────────────
// The words for every kind of Huddle already there; the card that asks them is driven in doc-upload.test.mjs.
const { huddleReplaceQuestion } = await import('../doc-dates.js');
test('the replace question says who filed the Huddle there, and when it is tomorrow\'s plan, which day it is for', () => {
    const filed = (/** @type {unknown} */ uploadedBy, /** @type {unknown} */ uploadedAt) => ({ storageUrl: 'x', uploadedBy, uploadedAt });
    const ask = (/** @type {any} */ r, user = 'G. Miller') => huddleReplaceQuestion(r, '2026-11-27', user)?.message;
    assert.equal(huddleReplaceQuestion(filed('G. Miller', 1), '2026-11-27')?.title, 'Replace the Huddle for 27 November 2026?');
    assert.equal(ask(filed(HUDDLE_FLOW_UPLOADER, utc(2026, 11, 27, 19, 42))), 'The Huddle email delivered a Huddle for this date at 19:42. It arrived after '
        + 'midday, so it is the plan for 28 November 2026. Uploading replaces it with your file. If your file is the plan for 28 November 2026, choose that date instead.');
    assert.equal(ask(filed(HUDDLE_FLOW_UPLOADER, utc(2026, 11, 27, 6, 5))), 'The Huddle email delivered a Huddle for this date at 06:05. Uploading replaces it with your file.');
    assert.equal(ask(filed('G. Miller', utc(2026, 11, 27, 13))), 'You uploaded a Huddle for this date at 13:00. Uploading replaces it with your file.',
        'the admin\'s own — and by hand is the day chosen, whatever the hour');
    assert.equal(ask(filed('A. Other', utc(2026, 7, 27, 8))), 'A. Other uploaded a Huddle for this date on 27 July 2026 at 09:00. Uploading replaces it with your file.', 'London time, and the day when it is another');
    assert.equal(ask(filed(HUDDLE_FLOW_UPLOADER, undefined)), 'The Huddle email delivered a Huddle for this date. Uploading replaces it with your file.',
        'no arrival time: no time named, and never guessed to be tomorrow\'s');
    assert.equal(ask(filed(undefined, undefined)), 'A Huddle is already filed for this date. Uploading replaces it with your file.');
    assert.equal(huddleReplaceQuestion(null, '2026-11-27'), null, 'nothing filed: nothing to ask');
    assert.equal(huddleReplaceQuestion({ uploadedBy: 'G. Miller' }, '2026-11-27'), null, 'a record pointing at no file is no Huddle to lose');
});

// ── THE NEXT PAGE, AND THE OPEN ☰ MENU (test audit, 22 Dec 2026) ─────────────────────────────────────────────────────
// Every test above reads the page that RECORDED the date, whose own copy answers first. The module's point is the other
// page: the Calendar hears the date and Operations' drawer shows it. With the read from the device taken out of
// `docDate` and `huddleOpensAsFile`, this file passed; so it did with the announcement an open drawer redraws on deleted.
test('a later page reads what this device heard: each date, and whether the Huddle opens as a file', async () => {
    recordDocDate('huddle', '2026-11-28');
    recordDocDate('circular', '2026-11-27');
    recordHuddleForm({ date: '2026-11-28', storageUrl: 'x', fileType: 'pdf' });
    // A later page: a second copy of the module, with nothing of its own in memory.
    const nextPage = await import('../doc-dates.js?page=2');
    assert.equal(nextPage.docDate('huddle'), '2026-11-28');
    assert.equal(nextPage.docDateLabel('circular', NOW), 'Fri 27 Nov');
    assert.equal(nextPage.huddleOpensAsFile(), true);
    store.clear();
    assert.deepEqual([nextPage.docDate('huddle'), nextPage.docDate('circular'), nextPage.huddleOpensAsFile()], ['', '', false],
        'a device that has heard nothing was given a date');
});

test('a recorded date is announced to the page, under the name the drawer listens for', () => {
    /** @type {string[]} */ const heard = [];
    /** @type {any} */ (globalThis).window = { dispatchEvent: (/** @type {Event} */ e) => { heard.push(e.type); return true; } };
    try {
        for (const kind of KINDS) recordDocDate(kind, '2026-11-27');
        assert.deepEqual(heard, [DOC_DATES_CHANGED, DOC_DATES_CHANGED, DOC_DATES_CHANGED], 'one announcement for each kind recorded');
    } finally {
        delete (/** @type {any} */ (globalThis)).window;
    }
});
