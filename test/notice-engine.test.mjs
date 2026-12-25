// @lane unit
// @ts-nocheck
/**
 * notice-engine.test.mjs — WHAT EVERY ONE-TIME NOTICE DOES, and the card it does it with: when it is due, what answers it,
 * what it files, and Admin's and the Pay page's own notices, driven through the function each page calls.
 * Run with: node --experimental-test-module-mocks scripts/run-tests.mjs test/notice-engine.test.mjs
 *
 * The Calendar's queue is calendar-notices.test.mjs's, and every notice's words notice-words.test.mjs's.
 */
import { test, describe, mock, beforeEach, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import { NoticePage } from '../test-fixtures/notice-page.mjs';

const page = new NoticePage(mock);
let passwordStep = false;
mock.module('../password-force.js', { namedExports: { passwordStepMayBeDue: () => passwordStep } });
let owed = 'estimate', leads = '2025/26';
mock.module('../paycalc-hpp-rough.js', { namedExports: { premiumStillToEstimate: () => owed } });
mock.module('../paycalc-hpp.js', { namedExports: { hppLeadYear: () => ({ label: leads }) } });
mock.module('../paycalc-periods.js', { namedExports: { viewedPeriod: () => ({}) } });
mock.module('../paycalc-migrations.js', { namedExports: { NOTICE_HPP_KEY: 'hpp_shown', hppActualKey: ty => `actual_${ty.label}` } });

const { noticeIsDue, noticeCard, afterTheClose } = await import('../notice-engine.js');
const { noticeCardHtml, mountNoticeCard } = await import('../notice-card.js');
const { openNoticeIfClear } = await import('../overlay.js');
const { showLeaveNotice, LEAVE_NOTICE } = await import('../admin-notice.js');
const { showPremiumNotice } = await import('../paycalc-notice.js');
const { teamMembers, resolveMemberRoster } = await import('../roster-data.js');
const { serveInventedRows, inventedRow } = await import('../test-fixtures/invented-members.mjs');
serveInventedRows(teamMembers, [inventedRow({ name: 'T. Rainer', role: 'Trainer' })]);   // a grade the leave rules hold no figure for
const { entitlementFor } = await import('../al-entitlement.js');
const { isNormalCeaContract } = await import('../auth-policy.js');

const N = Object.freeze({
    id: 'testNotice', badge: '📣', tile: 'general', doneKey: 'test_done', starts: new Date(2026, 11, 23), lastDay: '31 Jan 2027',
    words: ['One.', 'Read <a href="https://example.org/more">more</a>.', '<div class="tips-lb-item">A row</div>'],
    go: { label: 'Open it', href: './admin.html' }, record: { id: 'test-2026', section: 'General', date: '23 Dec 2026', title: 'A “test”', body: 'Kept.' },
});
const at = (y, m, d, h = 9, min = 0) => new Date(y, m - 1, d, h, min).getTime();
/** Open a notice built from `row`, as a page does. */
const show = (row = N, acts) => { const card = noticeCard(row, acts); openNoticeIfClear(card); page.screenTaken = false; return card; };

beforeEach(() => { mock.timers.enable({ apis: ['Date'], now: at(2026, 12, 24) }); page.load(); passwordStep = false; });
afterEach(() => { mock.timers.reset(); });

describe('when a notice is due', () => {
    test('from its day, through the whole of its last; then flagged unseen; before its day left alone', () => {
        for (const [now, due, flagged] of [[at(2026, 12, 22, 23, 59), false, false], [at(2026, 12, 23, 0, 0), true, false],
            [at(2027, 1, 31, 23, 59), true, false], [at(2027, 2, 1, 0, 0), false, true]]) {
            page.load(); mock.timers.setTime(now);
            assert.deepEqual([noticeIsDue(N), page.flags.length > 0], [due, flagged], String(new Date(now)));
        }
    });
    test('not once answered, and that writes nothing', () => {
        page.load({ test_done: '1' });
        assert.deepEqual([noticeIsDue(N), page.writes], [false, []]);
    });
    // Every write fails silently there, so a one-off would open on every load.
    test('never where storage will not keep the flag', () => {
        page.storageWorks = false;
        assert.equal(noticeIsDue(N), false);
    });
});

describe('what a card does', () => {
    test('filed as it opens, answered as it closes, and built once however often it is shown', () => {
        const answered = mock.fn(), card = show(N, { answered });
        assert.deepEqual([page.filed.map(r => r.id), page.flags, answered.mock.callCount()], [['test-2026'], [], 0]);
        const first = page.card(N.id);
        card.close();
        assert.deepEqual([page.flags, answered.mock.callCount()], [['test_done'], 1]);
        openNoticeIfClear(card);
        assert.equal(page.card(N.id), first);
        assert.equal(page.opened.length, 2);
    });
    test('a photo\'s credit is no answer', () => {
        show({ ...N, photo: { src: 'a.webp', width: 1, height: 1, focus: '0 0', alt: 'x', credit: { place: 'X', by: 'Y', from: 'https://e.org' } } });
        page.press(N.id, 'https://e.org');
        assert.deepEqual([page.flags, page.closed, page.followed], [[], [], []]);
    });
    test('a link inside the app answers, then takes the notice\'s own place in Back', () => {
        show({ ...N, alsoAnswers: 'other_done' });
        page.press(N.id, './admin.html');
        assert.deepEqual(page.flags, ['test_done', 'other_done']);
        assert.deepEqual([page.followed.length, page.followed[0].lb, page.followed[0].click.type, page.closed], [1, page.lightboxes.get(N.id), 'click', []]);
    });
    test('a link out of the app answers and closes, and the browser opens the new tab', () => {
        const words = N.words.map(w => w.replace('more">', 'more" target="_blank">'));
        const answered = mock.fn(), card = show({ ...N, words }, { answered });
        page.press(N.id, 'https://example.org/more');
        assert.deepEqual([page.followed, page.closed], [[], [N.id]]);
        assert.ok(page.flags.includes('test_done'));
        assert.equal(answered.mock.callCount(), 1, 'the press answered, and its own close answered again');
        openNoticeIfClear(card); card.close();
        assert.equal(answered.mock.callCount(), 2, 'shown again, it is answered again');
    });
    test('its button only acts: what it says is asked as it opens, and it is the close that answers', () => {
        const go = mock.fn();
        let label = 'Too early';
        const card = noticeCard({ ...N, go: undefined }, { go, row: () => ({ go: { label } }) });
        label = 'Open it';
        openNoticeIfClear(card);
        assert.match(page.words(N.id), /Open it$/);
        page.press(N.id);
        assert.deepEqual([go.mock.calls[0].arguments[0], page.flags], [page.lightboxes.get(N.id), []]);
    });
    // One time in twelve the card's scroll stopped as it began: the browser puts back its own position just after the close.
    test('afterTheClose goes two frames after the close has landed, never before', async () => {
        const frames = [], go = mock.fn(), landed = Promise.withResolvers();
        globalThis.requestAnimationFrame = fn => frames.push(fn);
        afterTheClose({ open() {}, close: () => landed.promise }, go);
        await Promise.resolve();
        assert.equal(frames.length, 0);
        landed.resolve(); await landed.promise; await Promise.resolve();
        frames.shift()(); assert.equal(go.mock.callCount(), 0);
        frames.shift()(); assert.equal(go.mock.callCount(), 1);
    });
});

describe('the card itself', () => {
    test('a named dialog, its ✕ first, its parts found by the notice\'s id; mounted again, it takes the old one\'s place', () => {
        const first = mountNoticeCard(N), overlay = mountNoticeCard(N);
        assert.deepEqual([first.isConnected, overlay.isConnected], [false, true]);
        assert.deepEqual([overlay.id, overlay.className, ...['role', 'aria-label', 'aria-modal'].map(a => overlay.getAttribute(a))], ['testNoticeLb', 'lb-overlay', 'dialog', 'A “test”', 'true']);
        assert.match(noticeCardHtml(N), /^<div id="testNoticeContent" class="lb-content notice-lb-content"><button id="testNoticeClose" class="lb-close" type="button" aria-label="Close">✕<\/button><div class="notice-head">/);
        assert.match(noticeCardHtml(N), /<a href="\.\/admin\.html" id="testNoticeGo" class="notice-cta">Open it<\/a>/);
        assert.match(noticeCardHtml(N), /<\/p><div class="tips-lb-item">A row<\/div><\/div>/, 'a row of its own is not put in a paragraph');
    });
    test('its head: the section\'s tile, the title, then the section and the day, whose words never break', () => {
        assert.match(noticeCardHtml({ ...N, tile: 'history', badge: '📜', series: '2 of 12', section: 'History' }),
            /<span class="sp-ptile" aria-hidden="true" data-page="history">📜<\/span><div class="lightbox-app-name">A “test”<\/div><div class="notice-date" data-section="History">Posted 23\u00a0December\u00a02026 <span class="notice-series">· 2\u00a0of\u00a012<\/span><\/div>/);
    });
    test('a link out of the app opens a new tab that cannot reach back; one inside it does not', () => {
        assert.match(noticeCardHtml({ ...N, go: { label: 'Read', href: 'https://example.org/a?b&c' } }), /<a href="https:\/\/example\.org\/a\?b&amp;c" id="testNoticeGo" class="notice-cta" target="_blank" rel="noopener">/);
        assert.doesNotMatch(noticeCardHtml(N), /testNoticeGo[^>]*target/);
    });
    test('no act, no empty row of buttons', () => assert.doesNotMatch(noticeCardHtml({ ...N, go: undefined }), /notice-actions/));
    test('a photo opens larger, says so, waits to download, and is credited as its licence asks', () => {
        const photo = credit => noticeCardHtml({ ...N, photo: { src: 'a.webp', width: 680, height: 400, focus: '50% 40%', alt: 'A "sign"', credit } });
        const html = photo({ place: 'Here, 2011', by: 'A. Name', from: 'https://example.org/p', licence: 'CC BY-SA 2.0' });
        assert.match(html, /notice-lb-content--photo/);
        assert.match(html, /<button type="button" class="notice-photo-open"><span class="visually-hidden">Show the whole photo: <\/span><img src="\.\/images\/notices\/a\.webp" width="680" height="400" loading="lazy" decoding="async" style="--photo-focus: 50% 40%" alt="A &quot;sign&quot;">/);
        assert.match(html, /credit">Here, 2011 · <a href="https:\/\/example\.org\/p" target="_blank" rel="noopener">A\.\u00a0Name<\/a>, <a href="https:\/\/creativecommons\.org\/licenses\/by-sa\/2\.0\/" target="_blank" rel="noopener">CC\u00a0BY\u2011SA\u00a02\.0<\/a><\/figcaption>/);
        assert.match(photo({ place: 'X', by: 'Y', from: 'https://e.org', licence: 'public domain' }), /<\/a>, public\u00a0domain<\/figcaption>/);
        assert.match(photo({ place: 'X', by: 'public domain', from: 'https://e.org' }), />public\u00a0domain<\/a><\/figcaption>/);
    });
});

describe('Admin\'s notice, record your 2027 leave', () => {
    const openLeaveCard = mock.fn();
    const ask = (member, store) => { page.load(store); return showLeaveNotice({ member, openLeaveCard }); };
    const member = fits => teamMembers.find(m => !m.hidden && fits(m)).name;
    const pattern = m => resolveMemberRoster(m, new Date(2026, 11, 24, 12)).rosterType;
    const CEA = member(m => isNormalCeaContract(m.name) && pattern(m) !== 'fixed' && entitlementFor(m, 2027) !== null);
    const FIXED = member(m => isNormalCeaContract(m.name) && pattern(m) === 'fixed');
    const CES = member(m => m.role === 'CES' && entitlementFor(m, 2027) !== null);
    beforeEach(() => { globalThis.location = { hash: '' }; });

    test('for whoever has a 2027 allowance; only a colleague whose rest days the new link moves is told to check again', () => {
        assert.equal(ask(CEA), true);
        assert.match(page.words('leaveNotice'), /Balanced V6, will change your rest days\. .*check each holiday again/);
        for (const name of [CES, FIXED]) {
            assert.equal(ask(name), true);
            assert.doesNotMatch(page.words('leaveNotice'), /Balanced/);
            assert.match(page.words('leaveNotice'), /record it now/);
        }
        for (const name of [null, 'Not On The Roster', 'T. Rainer']) assert.deepEqual([ask(name), page.flags], [false, []], String(name));
    });
    test('not once answered, nor after 31 January', () => {
        assert.equal(ask(CEA, { [LEAVE_NOTICE.doneKey]: '1' }), false);
        mock.timers.setTime(at(2027, 2, 1));
        assert.equal(ask(CEA), false);
    });
    test('it gives way, unflagged: a list inside a card, a password step that may still come, a screen already taken', () => {
        globalThis.location.hash = '#alBookedBox';
        assert.deepEqual([ask(CEA), page.flags], [false, []]);
        globalThis.location.hash = '#al';
        assert.equal(ask(CEA), true, 'a link to the leave card itself is this notice\'s reader');
        passwordStep = true;
        assert.deepEqual([ask(CEA), page.flags], [false, []]);
        passwordStep = false; page.load(); page.screenTaken = true;
        assert.deepEqual([showLeaveNotice({ member: CEA, openLeaveCard }), page.flags], [false, []]);
    });
    test('its button closes it, which answers it, then opens the leave card', async () => {
        globalThis.requestAnimationFrame = fn => { fn(); return 0; };
        ask(CEA);
        page.press('leaveNotice');
        assert.deepEqual([page.closed, page.flags], [['leaveNotice'], [LEAVE_NOTICE.doneKey]]);
        await Promise.resolve();
        assert.equal(openLeaveCard.mock.callCount(), 1);
    });
});

describe('the Pay page\'s notice, check your premium estimate', () => {
    const showPremiumCard = mock.fn();
    let held = false;
    const ask = store => { page.load(store); return showPremiumNotice({ held, openPremiumCard: showPremiumCard }); };
    // A day inside its run, or every refusal below would pass because it was not due.
    beforeEach(() => { owed = 'estimate'; leads = '2025/26'; held = false; mock.timers.setTime(+at(2026, 12, 29)); });

    test('for a member with a 2025/26 payslip, an estimate made or not, until the premium is confirmed; refused, it stays unflagged', () => {
        assert.equal(ask(), true);
        owed = 'made';
        assert.equal(ask(), true, 'going back to adjust one is what it is for');
        assert.deepEqual([ask({ 'actual_2025/26': '500' }), page.flags], [false, []]);
        owed = 'none';
        assert.deepEqual([ask(), page.flags], [false, []]);
    });
    test('held, on a load that is for something else, it is left for the next', () => {
        held = true;
        assert.deepEqual([ask(), page.flags], [false, []]);
    });
    test('on a payslip whose card leads with another year it waits: its button could not show the box it names', () => {
        leads = '2026/27';
        assert.deepEqual([ask(), page.flags], [false, []]);
    });
    test('its button closes it, which answers it, then opens the premium card', async () => {
        globalThis.requestAnimationFrame = fn => { fn(); return 0; };
        ask();
        page.press('hppNotice');
        assert.deepEqual([page.closed, page.flags, showPremiumCard.mock.callCount()], [['hppNotice'], ['hpp_shown'], 0]);
        await Promise.resolve();
        assert.equal(showPremiumCard.mock.callCount(), 1);
    });
});
