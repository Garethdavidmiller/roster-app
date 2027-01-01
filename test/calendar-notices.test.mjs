// @lane unit
// @ts-nocheck
/**
 * calendar-notices.test.mjs — THE CALENDAR'S QUEUE, driven through `initCalendarNotices`: when a notice may ask for the
 * screen, whose it is, and that a device it is not for is left untouched.
 * Run with: node --experimental-test-module-mocks scripts/run-tests.mjs test/calendar-notices.test.mjs
 *
 * EVERY NOTICE IN THE LIST IS ASKED THE SAME QUESTIONS ("each notice", below), so a new one is tested by being added. What a
 * notice says is notice-words.test.mjs's; its card, dates and answers are notice-engine.test.mjs's.
 * WHY IT DRIVES THE WIRING: every notice here once opened on a shared computer with nobody signed in. The rule was right, and
 * no notice asked it. Faked: the access decision, the session, what the browser can install, and the page
 * (test-fixtures/notice-page.mjs). The list, the engine, the archive, the roster and every page's own door are real.
 */
import { test, describe, mock, beforeEach, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import { NoticePage } from '../test-fixtures/notice-page.mjs';

const page = new NoticePage(mock);
let access, accessType = 'none', session = null, route = null, old = null, installCalls = [];
mock.module('../calendar-access.js', { namedExports: { calendarAccessReady: { then: fn => access.promise.then(fn) }, getAccessType: () => accessType } });
mock.module('../session.js', { namedExports: { getSession: () => session } });
mock.module('../old-address.js', { namedExports: { cameFromOldAddress: () => old, answeredOldAddress: () => { old = null; } } });
mock.module('../install-prompt.js', { namedExports: {
    installRoute: () => route, promptInstall: () => { installCalls.push('prompt'); return true; },
    yieldToInstallNotice: () => { installCalls.push('yield'); }, releaseInstallNoticeYield: () => { installCalls.push('release'); },
    retireInstallStrip: () => { installCalls.push('retire'); },
} });

const { CALENDAR_NOTICES, REVISED_RECORDS } = await import('../calendar-notice-list.js');
const { READ_AGAIN_IDS } = await import('../notice-archive.js');
const { runsOf } = await import('../notice-card.js');
const { teamMembers, isOtherStaff, hasTeamGradeLine } = await import('../roster-data.js');
const { isPayday, isCutoffDate } = await import('../special-days.js');
const { serveInventedRows, inventedRow } = await import('../test-fixtures/invented-members.mjs');
// The readers, one of each kind the questions tell apart, each on the roster the page reads. No colleague among them.
const CEA = 'Q. Example', BILINGUAL = 'B. Sample', OTHER = 'O. Exampleton', UNPRICED = 'D. Miexample';
serveInventedRows(teamMembers, [inventedRow({ name: CEA }),
    inventedRow({ name: BILINGUAL, rosterType: 'bilingual', bilingualContract: true }),
    // A login with no line is hidden from every picker; this one was a CEA for the premium's year, and may not open the Pay page now.
    inventedRow({ name: OTHER, role: 'Other Staff', hidden: true, otherStaff: true, roleHistory: [{ role: 'CEA', until: new Date(2026, 5, 1) }] }),
    inventedRow({ name: UNPRICED, rosterType: 'dispatcher', role: 'Dispatcher' }),
    inventedRow({ name: 'J. Inside', startDate: new Date(2026, 2, 2) }), inventedRow({ name: 'J. After', startDate: new Date(2026, 2, 8) })]);
const { canOpenNewlink, canOpenSelector } = await import('../auth-policy.js');
const { heldPricedGrade } = await import('../pay-audience.js');

const NOTICE = Object.fromEntries(CALENDAR_NOTICES.map(n => [n.record.id, n]));
const at = (y, m, d, h = 9, min = 0) => new Date(y, m - 1, d, h, min).getTime();
/** The last day of a notice, at a time on it IN LONDON: midnight on whatever machine runs this is not when it ends. */
const lastDay = (n, h, min = 0) => { const noon = new Date(`${n.lastDay} 12:00 GMT`), hour = noon.toLocaleString('en-GB', { timeZone: 'Europe/London', hour: '2-digit', hourCycle: 'h23' }); return +noon + ((h - Number(hour)) * 60 + min) * 60_000; };
/** Every notice answered long ago but these. */
const answeredBut = (...ids) => Object.fromEntries(CALENDAR_NOTICES.filter(n => !ids.includes(n.record.id)).flatMap(runsOf).map(n => [n.doneKey, '1']));

/** A manager login with no line: which of them may open the Selector is CONFIG's list, so one is FOUND, never named. */
const NO_LINE = teamMembers.find(m => m.managerOnly && !isOtherStaff(m) && !hasTeamGradeLine(m) && canOpenSelector(m.name))?.name;
assert.ok(NO_LINE, 'the roster has no manager login with no line');
const LOGINS  = teamMembers.filter(m => !m.hidden || [OTHER, NO_LINE].includes(m.name));

let n = 0;
/** A Calendar opened: the notices queued, the access decision still to come. `name: null` is a Calendar nobody has signed in to. */
async function open({ name = CEA, answered = {}, on = null, now, archive = null, after, storageWorks = true } = {}) {
    if (now) mock.timers.setTime(now);
    page.load({ ...answered, ...(archive ? { myb_app_notices: JSON.stringify(archive) } : {}) });
    page.storageWorks = storageWorks;
    accessType = name ? 'named' : 'none'; session = name ? { name } : null; route = on; installCalls = [];
    let decide; access = { promise: new Promise(r => { decide = r; }) }; access.decide = decide;
    const mod = await import(`../calendar-notices.js?n=${++n}`);
    mod.initCalendarNotices({ after });
    return mod;
}
/** Let everything waiting on a promise run: not a count of awaits, which is right until the next one is added. */
const drain = async () => { for (let i = 0; i < 12; i++) await Promise.resolve(); };
/** The access decision lands, and the notice's own wait runs out. */
async function decided() { access.decide(); await drain(); mock.timers.tick(2000); await drain(); }
/** Open the Calendar, let access land: which notice has the screen. */
async function shown(o) { await open(o); await decided(); return page.opened; }

beforeEach(() => { mock.timers.enable({ apis: ['setTimeout', 'Date'], now: at(2026, 12, 23) }); old = null; });
afterEach(() => { mock.timers.reset(); });

describe('each notice in the list', () => {
    for (const notice of CALENDAR_NOTICES.flatMap(runsOf)) {
        const { record, starts } = notice, id = notice.id, run = `${id}, posted ${record.date}`;
        /** One of its own readers, on their own device: a phone browser for the install notice, a computer for the rest. */
        const reader = { name: CEA, on: record.id === 'install-app-2026' ? { how: 'menu' } : null,
            answered: Object.fromEntries(Object.entries(answeredBut()).filter(([key]) => key !== notice.doneKey)) };
        const firstDay = Math.max(starts.getTime(), new Date(starts).setHours(9, 0));

        test(`${run}: on its first morning it opens for its reader, once; nothing is flagged until it is answered`, async () => {
            assert.deepEqual(await shown({ ...reader, now: firstDay }), [id]);
            assert.deepEqual(page.flags, []);
            assert.deepEqual(page.filed.map(r => [r.id, r.date]), [[record.id, record.date]], 'App Notices has it as it opens');
            page.close(id);
            assert.deepEqual(page.flags, [notice.doneKey], 'closing it is the answer');
            assert.deepEqual(await shown({ ...reader, answered: page.store, now: firstDay }), [], 'and it is not asked again');
        });

        test(`${run}: never on a Calendar nobody has signed in to, nor before its day — and neither flags the device`, async () => {
            assert.deepEqual(await shown({ ...reader, name: null, now: firstDay }), []);
            assert.deepEqual(page.flags, []);
            // Its start is LONDON's, on any machine.
            const near = (/** @type {number} */ min) => lastDay({ lastDay: starts.toDateString() }, starts.getHours(), starts.getMinutes() + min);
            assert.deepEqual(await shown({ ...reader, now: near(-1) }), []);
            assert.deepEqual(page.flags, []);
            assert.deepEqual(await shown({ ...reader, now: near(1) }), [id]);
        });

        test(`${run}: through the whole of ${notice.lastDay}, then flagged without being shown`, async () => {
            assert.deepEqual(await shown({ ...reader, now: lastDay(notice, 23, 30) }), [id]);
            await open({ ...reader, now: lastDay(notice, 23, 58) });
            mock.timers.setTime(lastDay(notice, 24, 5));
            await decided();
            assert.deepEqual([page.opened, page.flags], [[], []], 'a slow sign-in that crosses midnight: not shown, and not flagged');
            assert.deepEqual(await shown({ ...reader, now: lastDay(notice, 24, 5) }), []);
            assert.deepEqual(page.flags, [notice.doneKey]);
        });
    }

    test('the record of the vote says when it opened, never "now" or "soon": the owner\'s decision, so ask before rewording it', () => {
        const { body } = REVISED_RECORDS.find(r => r.id === 'newlink-vote-open-2026') ?? { body: '' };
        assert.match(body, /opened on 4\u00a0December 2026/);
        assert.doesNotMatch(body, /\b(?:now|soon)\b/i);
    });

    test('the Valentine\'s message is asked on 14 February alone: the owner\'s decision (25 Dec 2026), so ask before giving it longer', () => {
        const { starts, lastDay: last } = NOTICE['valentines-2027'];
        assert.deepEqual([starts.toDateString(), new Date(last).toDateString()], ['Sun Feb 14 2027', 'Sun Feb 14 2027']);
    });

    test('the order is the queue: the season, then what asks something, then the history, each after the one before', () => {
        const history = CALENDAR_NOTICES.filter(x => x.tile === 'history');
        assert.deepEqual(CALENDAR_NOTICES.map(x => x.id), ['christmasNotice', 'newYearNotice', 'valentineNotice', 'trainSitesNotice', 'installNotice', 'newlinkNotice', 'premiumNotice',
            'teamNotice', 'selectorNotice', ...history.map(x => x.id)]);
        history.forEach((x, i) => {
            assert.equal(x.series, `${i + 1} of ${history.length}`, x.id);
            if (i) assert.ok(x.starts > history[i - 1].starts, x.id);
        });
    });

    test('the history: down on 4 January 2027, then one every two weeks from 1 February, last in the queue: the owner\'s decision (28 Dec 2026), so ask first', () => {
        const history = CALENDAR_NOTICES.slice(-12), day = n => new Date(2027, 1, 1 + n).toDateString();
        assert.deepEqual([history.length, ...new Set(history.map(x => `${x.tile} ${x.lastDay}`))], [12, 'history 3 Jan 2027']);
        history.forEach((x, i) => assert.deepEqual([x.again.starts.toDateString(), new Date(x.again.lastDay).toDateString()], [day(14 * i), day(14 * i + 13)], x.id));
    });
});

describe('when: after access is decided, and never over anything', () => {
    const one = { answered: answeredBut('great-central-2026') };

    test('not before the decision, nor inside the 1.5 seconds that keep it off the Huddle\'s own opening', async () => {
        await open(one);
        mock.timers.tick(10_000); await drain();
        assert.deepEqual(page.opened, []);
        access.decide(); await drain(); mock.timers.tick(1400); await drain();
        assert.deepEqual(page.opened, []);
        mock.timers.tick(200); await drain();
        assert.deepEqual(page.opened, ['greatCentralNotice']);
    });
    test('access taken back inside that wait: not over the lock card, and not flagged', async () => {
        await open(one);
        access.decide(); await drain();
        accessType = 'none';
        mock.timers.tick(2000); await drain();
        assert.deepEqual([page.opened, page.flags], [[], []]);
    });
    test('it waits for what the page must ask first, and that failing does not silence it', async () => {
        for (const settle of ['resolve', 'reject']) {
            const after = Promise.withResolvers();
            await open({ ...one, after: after.promise });
            await decided();
            assert.deepEqual(page.opened, [], 'the set-password step may still be coming');
            after[settle](new Error('offline')); await drain(); mock.timers.tick(2000); await drain();
            assert.deepEqual(page.opened, ['greatCentralNotice'], settle);
        }
    });
    test('two due: the first in the list has the visit, even once closed, and the other is left for the next, unflagged', async () => {
        const two = { answered: answeredBut('christmas-2026', 'project-evergreen-2026') };
        assert.deepEqual(await shown(two), ['christmasNotice']);
        assert.deepEqual(page.flags, []);
        page.close('christmasNotice'); page.screenTaken = false;
        mock.timers.tick(60_000); await drain();
        assert.deepEqual(page.opened, ['christmasNotice'], 'a second notice in one visit');
        assert.deepEqual(await shown({ answered: { ...two.answered, [NOTICE['christmas-2026'].doneKey]: '1' } }), ['evergreenNotice']);
    });
    test('storage that keeps no flag: nothing is shown, asked for or not', async () => {
        const mod = await open({ ...one, storageWorks: false });
        assert.equal(mod.readNoticeAgain('great-central-2026'), false);
        await decided();
        assert.deepEqual([page.opened, page.writes], [[], []]);
        old = { pay: false };   // asked on EVERY arrival, so with no flag kept it would never stop
        await open({ ...one, storageWorks: false, on: { how: 'menu' } });
        await decided();
        assert.deepEqual(page.opened, []);
    });
    test('a question that throws opens nothing, flags nothing, and says so in the console alone', async () => {
        const unhandled = [], hear = r => unhandled.push(r), warn = mock.method(console, 'warn', () => {});
        process.on('unhandledRejection', hear);
        try {
            await open({ answered: answeredBut('newlink-week-2026') });
            session = { get name() { throw new Error('the roster could not be read'); } };
            await decided();
            await new Promise(r => setImmediate(r));
            assert.deepEqual([page.opened, page.flags, unhandled], [[], [], []]);
            assert.ok(warn.mock.calls.some(c => /check failed/.test(c.arguments[0])));
        } finally { process.off('unhandledRejection', hear); warn.mock.restore(); }
    });
});

describe('whose: exactly the people the page it points at lets in', () => {
    const premiumDue = m => !(m.startDate instanceof Date && !m.noProRate && m.startDate > new Date(2026, 2, 7)) && !isOtherStaff(m)
        && heldPricedGrade(m, new Date(2025, 2, 9), new Date(2026, 2, 7));
    const row = name => teamMembers.find(m => m.name === name);
    for (const [id, theirs] of [
        ['newlink-week-2026', canOpenNewlink], ['links-selector-2026', canOpenSelector],
        ['team-view-2026', name => hasTeamGradeLine(row(name))], ['hpp_2526_2', name => premiumDue(row(name))],
    ]) {
        test(`${id}: every name on the roster, and one that is not`, async () => {
            const wrong = [], told = { true: 0, false: 0 };
            for (const m of [...LOGINS, null]) {
                const name = m?.name ?? 'Not On The Roster', who = `row ${teamMembers.indexOf(m)}`, want = !!m && !!theirs(name);
                const got = (await shown({ name, answered: answeredBut(id), now: Math.max(NOTICE[id].starts.getTime(), at(2026, 11, 28)) })).length === 1;
                if (got !== want) wrong.push(`${who}: ${got ? 'told' : 'not told'}`);
                if (page.flags.length) wrong.push(`${who}: flagged`);
                told[want]++;
            }
            assert.deepEqual(wrong, []);
            assert.ok(told.true && told.false, `both kinds are on the roster: ${JSON.stringify(told)}`);
        });
    }
    // The year is held to the pay calendar: the module may not load the Pay Calculator's own table.
    test('the premium notice\'s year is the days its payslips pay for', () => {
        assert.ok(isPayday(new Date(2026, 2, 13)) && isCutoffDate(new Date(2026, 2, 7)), '13 March 2026 pays to Saturday 7 March');
        assert.ok(isCutoffDate(new Date(2025, 2, 8)), 'and the year\'s first payslip starts the day after 8 March 2025');
    });
    test('one that is not this reader\'s does not hold up the next', async () => {
        for (const [who, name, first] of [['CEA', CEA, 'teamNotice'], ['bilingual', BILINGUAL, 'teamNotice'], ['Other Staff', OTHER, 'historyNotice'], ['manager', NO_LINE, 'selectorNotice']]) {
            assert.deepEqual(await shown({ name, answered: answeredBut('team-view-2026', 'links-selector-2026', 'balcombe-street-2026'), now: at(2026, 12, 3) }), [first], who);
        }
    });
    // A CEA who joined inside the year was paid some of it; one who joined after its last payslip's hours was not.
    test('the premium notice reads the joining day against the year\'s last payslip', async () => {
        for (const [name, told] of [['J. Inside', true], ['J. After', false]]) {
            assert.equal((await shown({ name, answered: answeredBut('hpp_2526_2'), now: at(2026, 12, 28) })).length === 1, told, name);
        }
    });
    test('the premium notice is one ask with the Pay page\'s: answered there, not asked here; its link answers both, its ✕ this one alone', async () => {
        const answered = answeredBut('hpp_2526_2'), id = 'premiumNotice', { doneKey, alsoAnswers: PAY_PAGE } = NOTICE.hpp_2526_2;
        const now = at(2026, 12, 28);
        assert.deepEqual(await shown({ now, answered: { ...answered, [PAY_PAGE]: '1' } }), []);
        assert.deepEqual(page.flags, []);
        assert.deepEqual(await shown({ now, answered }), [id]);
        page.close(id);
        assert.deepEqual(page.flags, [doneKey]);
        await shown({ now, answered });
        page.press(id);
        assert.deepEqual([...page.flags].sort(), [doneKey, PAY_PAGE].sort());
    });
});

describe('the install notice: one ask at a time, in this browser\'s own words', () => {
    const { id, doneKey } = NOTICE['install-app-2026'], answered = answeredBut('install-app-2026');

    test('not on a computer nor in the installed app, and the strip keeps its own ask', async () => {
        assert.deepEqual(await shown({ answered, on: null }), []);
        assert.deepEqual([page.flags, installCalls], [[], []]);
        await shown({ name: null, answered, on: { how: 'menu' } });
        assert.deepEqual(installCalls, [], 'nor is it stood down on a Calendar nobody has signed in to');
    });
    test('decided, the strip goes at once; it comes back only if the notice then cannot open', async () => {
        await open({ answered, on: { how: 'menu' } });
        access.decide(); await drain();
        assert.deepEqual([installCalls, page.opened], [['yield'], []]);
        mock.timers.tick(1600); await drain();
        assert.deepEqual([installCalls, page.opened], [['yield'], [id]]);
        await open({ answered, on: { how: 'menu' } });
        page.screenTaken = true;
        await decided();
        assert.deepEqual([installCalls, page.opened, page.flags], [['yield', 'release'], [], []]);
    });
    test('what the browser can do is asked as it opens, and what the gate saw stands if it stops answering', async () => {
        for (const [then, says] of [[{ how: 'prompt' }, /Install the app/], [null, /Tap Share .* Tap Add to Home Screen/]]) {
            await open({ answered, on: { how: 'ios' } });
            access.decide(); await drain();
            route = then;
            mock.timers.tick(1600); await drain();
            assert.match(page.words(id), says);
        }
    });
    test('its button spends the browser\'s offer first, while the tap still counts; every close retires the strip', async () => {
        await shown({ answered, on: { how: 'prompt' } });
        installCalls = [];
        page.press(id);
        assert.deepEqual([installCalls, page.closed, page.flags], [['prompt', 'retire'], [id], [doneKey]]);
        await shown({ answered, on: { how: 'menu' } });
        installCalls = [];
        page.close(id);
        assert.deepEqual([installCalls, page.flags], [['retire'], [doneKey]]);
    });
    // @guards notice-pay-audience
    test('pay words only for a member the Pay page prices', async () => {
        for (const how of ['ios', 'menu', 'prompt']) for (const [name, pay] of [[CEA, true], [UNPRICED, false]]) {
            await shown({ name, answered, on: { how } });
            assert.equal(/\bpay\b/i.test(page.words(id)), pay, `the card: ${how}, ${name}`);
            assert.equal(/\bpay\b/i.test(page.filed[0].body), pay, `App Notices: ${how}, ${name}`);
        }
    });
    test('asked again of a member who came in through the old address, long answered or past its end, until they answer', async () => {
        for (const now of [at(2026, 12, 23), at(2027, 1, 25)]) for (const [left, name, says] of [[true, CEA, true], [false, CEA, false], [true, UNPRICED, false]]) {
            old = { pay: left };
            assert.deepEqual(await shown({ name, answered: answeredBut(), on: { how: 'ios' }, now }), [id]);
            assert.match(page.words(id), /You came in through the old address/);
            assert.equal(/Save my pay figures/.test(page.words(id)), says, `pay left there: ${left}, ${name}`);
            assert.doesNotMatch(page.words(id), /works better from your home screen/, 'the general lines stand down');
            page.close(id);
            assert.equal(old, null, 'answered');
        }
    });
});

describe('the Team View notice\'s button is the page\'s own', () => {
    test('closed, then 👥 Team pressed — but not when Team View is up, or it would toggle back to the month', async () => {
        for (const up of [false, true]) {
            await shown({ answered: answeredBut('team-view-2026') });
            if (up) document.body.classList.add('team-view-active');
            page.press('teamNotice');
            assert.deepEqual([page.closed, page.flags, page.pressed], [['teamNotice'], [NOTICE['team-view-2026'].doneKey], up ? [] : ['teamViewBtn']]);
        }
    });
});

describe('App Notices: read again in full, and words put right', () => {
    const ARCHIVE = READ_AGAIN_IDS.map(id => ({ ...NOTICE[id]?.record, archivedAt: new Date(at(2026, 12, 20)).toISOString() }));
    const LATER = { answered: answeredBut(), now: at(2027, 3, 1), archive: ARCHIVE };   // every one past its end
    const withAddress = async (search, run) => {
        const had = { location: globalThis.location, history: globalThis.history }, put = [];
        globalThis.location = { href: `https://myb-roster.web.app/${search}` };
        globalThis.history = { state: { keep: 1 }, replaceState: (state, _, url) => put.push([state, url]) };
        try { await run(put); } finally { Object.assign(globalThis, had); }
    };

    test('each one on the drawer\'s list is a notice this page holds, and opens at once, flagging nothing', async () => {
        for (const id of READ_AGAIN_IDS) {
            const mod = await open(LATER);
            assert.equal(mod.readNoticeAgain(id), true, id);
            access.decide(); await drain(); mock.timers.tick(0); await drain();
            assert.deepEqual([page.opened, page.flags], [[NOTICE[id].id], []]);
        }
    });
    test('between its two runs, it opens as first posted, and closing it leaves the second to come', async () => {
        const { id, doneKey, again, record } = NOTICE['balcombe-street-2026'], before = { ...LATER, now: at(2027, 1, 20), answered: { ...answeredBut(record.id), [doneKey]: '1' } };
        assert.deepEqual(await shown(before), [], 'down');
        (await open(before)).readNoticeAgain(record.id);
        await decided();
        assert.match(page.words(id), /Posted 2 December 2026/);
        page.close(id);
        assert.ok(!page.store[again.doneKey], 'the run to come is not answered');
        assert.deepEqual(await shown({ answered: page.store, now: at(2027, 2, 1) }), [id]);
        assert.match(page.words(id), /Posted 1 February 2027/);
    });
    test('never one that acts or dates, one unknown, one this device was never shown, nor over a locked Calendar', async () => {
        const acts = ['install-app-2026', 'newlink-week-2026', 'christmas-2026'];   // each on record, so only the drawer's list refuses it
        const mod = await open({ ...LATER, archive: [...ARCHIVE.filter(r => r.id !== 'christmas-carol-2026'), ...acts.map(id => ({ ...ARCHIVE[0], id }))] });
        for (const id of [...acts, 'nonsense', '', 'christmas-carol-2026']) assert.equal(mod.readNoticeAgain(id), false, id);
        await decided();
        assert.deepEqual(page.opened, []);
        const locked = await open({ ...LATER, name: null });
        assert.equal(locked.readNoticeAgain('balcombe-street-2026'), true);
        await decided();
        assert.deepEqual(page.opened, []);
    });
    test('asked for by address: taken off it once, the rest kept, and opened — unless this device was never shown it', async () => {
        await withAddress('?date=2026-12-05&notice=balcombe-street-2026#x', async put => {
            assert.deepEqual(await shown(LATER), ['historyNotice']);
            assert.deepEqual(put, [[{ keep: 1 }, '/?date=2026-12-05#x']]);
        });
        await withAddress('?notice=christmas-carol-2026', async put => {
            assert.deepEqual(await shown({ answered: answeredBut('christmas-carol-2026'), now: at(2026, 12, 16), archive: [] }), []);
            assert.deepEqual([put.length, page.flags], [1, []]);
        });
        await withAddress('?date=2026-12-05', async put => { await shown(LATER); assert.deepEqual(put, []); });
    });
    test('every load puts right the records whose words went out of date', async () => {
        const stale = REVISED_RECORDS.map(r => ({ ...r, title: 'old', body: 'old', archivedAt: new Date(at(2026, 12, 20)).toISOString() }));
        assert.ok(stale.length, 'premise');
        await open({ answered: answeredBut(), archive: stale });
        assert.deepEqual(page.filed.map(({ id, title, body }) => ({ id, title, body })), REVISED_RECORDS.map(({ id, title, body }) => ({ id, title, body })));
    });
});
