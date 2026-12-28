// @lane hygiene
/**
 * admin-deep-link.test.mjs — a deep link must arrive with the thing it NAMED already open.
 *
 * Organised by what each wrong answer costs, because they are not symmetrical:
 *
 *   · OPENING TOO LITTLE is the shipped defect and the silent one. The link scrolls to an element
 *     with no height and the member sees a page that did not move — a button that appears to do
 *     nothing, which is worse than no button. Nothing errors, and no behavioural assertion
 *     elsewhere can see it.
 *   · OPENING THE WRONG FOLD is what a guessed selector produces: the page moves, something opens,
 *     and it is not what was asked for. Louder, but it teaches a member to distrust the link.
 *   · LANDING SHORT is the same cost as opening too little, arrived at differently: the folds open
 *     correctly and the page still does not end up showing the box, because the card's scroll and
 *     the box's scroll are two smooth animations and the later one silently loses. Reported 6 Sep
 *     2026 as "it takes me to admin and not to the Recorded Annual Leave dates sub card" AFTER the
 *     folds were already being opened correctly, which is why it has its own block.
 *   · THROWING is the one with history. A malformed hash fed to `querySelector` raises a
 *     SyntaxError, which on admin's in-place-login path is caught into a reload — and the bad hash
 *     survives that reload, so it loops. That is why the id is looked up, never selected.
 *
 * Runs against a fake document, which is the whole reason `resolveDeepLink` takes one: the rule is
 * a decision about elements, and a decision can be tested without a browser. Part of test:hygiene.
 */
import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

import { resolveDeepLink, NESTED_DEEP_LINKS, createDeepLinkLanding, createDayArrival, CARD_SCROLL_IN_FLIGHT_MS } from '../admin-deep-link.js';
import { domFrom } from './fake-dom.mjs';

/**
 * The smallest document that can answer the two questions this module asks of one: find an element
 * by id, and walk from it to the card around it.
 * @param {Record<string, {card?: string, body?: Element|null, chevron?: Element|null, isCard?: boolean}>} spec
 */
function fakeDoc(spec) {
    /** @type {Record<string, any>} */
    const els = {};
    for (const [id, cfg] of Object.entries(spec)) {
        els[id] = {
            id,
            _cfg: cfg,
            closest(/** @type {string} */ sel) {
                if (sel !== '.card') return null;
                if (cfg.isCard) return els[id];
                return cfg.card ? els[cfg.card] : null;
            },
            querySelector(/** @type {string} */ sel) {
                if (sel === '.card-collapsible-body') return cfg.body ?? null;
                if (sel === '.collapse-chevron') return cfg.chevron ?? null;
                return null;
            },
        };
    }
    return /** @type {any} */ ({ getElementById: (/** @type {string} */ id) => els[id] || null, _els: els });
}

const CARD_BODY = { name: 'alBody' };
const CARD_CHEV = { name: 'alChevron' };

/** admin.html as this module sees it: the AL card, with the Recorded AL dates box inside it. */
const ADMIN = () => fakeDoc({
    'book-annual-leave': { isCard: true, body: CARD_BODY, chevron: CARD_CHEV },
    alBookedBox:         { card: 'book-annual-leave' },
    alBookedBody:        {},
    alBookedChevron:     {},
});

describe('opening too little — the link that appears to do nothing', () => {
    test('a nested target opens the CARD around it, then the box\'s OWN fold, and scrolls to the card', () => {
        const doc = ADMIN();
        const plan = resolveDeepLink('#alBookedBox', doc);
        assert.ok(plan, 'the box is on the page; this must resolve');
        // The box itself holds no `.card-collapsible-body`, which is exactly why looking only INSIDE the target
        // found nothing and left the card folded over a hidden element.
        assert.deepEqual(plan.folds, [
            { body: CARD_BODY, chevron: CARD_CHEV },
            { body: doc.getElementById('alBookedBody'), chevron: doc.getElementById('alBookedChevron') },
        ], 'two folds: the card (or the target has no height to scroll to), then the box (or it lands on it, closed)');
        assert.equal(plan.scrollTo, doc.getElementById('book-annual-leave'),
            'the box carries `hidden` until an async render un-hides it — scrolling to it now ' +
            'aims at a zero-height element, and the card is on the page from the start');
    });

    test('…and names the box to land on LATER (`settleOn`) — a card link names nothing', () => {
        // The caller hands this straight to the landing: null here and the second scroll never happens, the box
        // left below the fold (the 6 Sep 2026 report).
        assert.equal(resolveDeepLink('#alBookedBox', ADMIN()).settleOn, 'alBookedBox');
        assert.equal(resolveDeepLink('#book-annual-leave', ADMIN()).settleOn, null);
    });
});

// THE CALENDAR'S "Absence dates" (owner, 19 Dec 2026): the same journey as "Leave dates", into the Absence card's
// Recorded Absence dates list. Without its NESTED_DEEP_LINKS entry the link opened the card and left the list folded.
describe('the absence list — the leave link\'s twin', () => {
    const SICK_BODY = { name: 'sickBody' };
    const SICK_CHEV = { name: 'sickChevron' };
    const ADMIN_SICK = () => fakeDoc({
        'record-sick-days': { isCard: true, body: SICK_BODY, chevron: SICK_CHEV },
        sickBookedBox:      { card: 'record-sick-days' },
        sickBookedBody:     {},
        sickBookedChevron:  {},
    });

    test('opens the Absence card AND the list\'s own fold, lands on the card, then settles on the list', () => {
        const doc = ADMIN_SICK();
        const plan = resolveDeepLink('#sickBookedBox', doc);
        assert.ok(plan, 'the list is on the page; this must resolve');
        assert.deepEqual(plan.folds, [
            { body: SICK_BODY, chevron: SICK_CHEV },
            { body: doc.getElementById('sickBookedBody'), chevron: doc.getElementById('sickBookedChevron') },
        ], 'two folds: the Absence card, then the Recorded Absence dates list');
        assert.equal(plan.scrollTo, doc.getElementById('record-sick-days'));
        assert.equal(plan.settleOn, 'sickBookedBox', 'no second scroll: the list is left below the fold');
    });
});

describe('opening the wrong thing — what a guessed selector would do', () => {
    test('an existing card deep link resolves to what it always did', () => {
        // The v22.91 change walks up to the containing card; for a link that NAMES a card that is
        // the target itself, so every pre-existing deep link is untouched. Pinned, because this is
        // the regression the change could have caused and nothing else would have reported it.
        const plan = resolveDeepLink('#book-annual-leave', ADMIN());
        assert.deepEqual(plan.folds, [{ body: CARD_BODY, chevron: CARD_CHEV }]);
    });

    test('the nested map names only ids that resolve to a body and a chevron', () => {
        // Against the real page: a renamed id in admin.html would leave the map pointing at nothing, and the
        // link would land on a box that never unfolds.
        const html = readFileSync(new URL('../admin.html', import.meta.url), 'utf8');
        for (const [id, entry] of Object.entries(NESTED_DEEP_LINKS)) {
            assert.ok(entry.body && entry.chevron, `${id} must name both halves of its fold`);
            assert.notEqual(entry.body, entry.chevron, `${id}: the body is not the chevron`);
            for (const named of [id, entry.body, entry.chevron]) {
                assert.ok(html.includes(`id="${named}"`), `${id}: admin.html has no element with id "${named}"`);
            }
        }
    });
});

describe('a hash that names nothing, or cannot be read', () => {
    test('a malformed hash is no target — never a throw', () => {
        // `%` alone makes decodeURIComponent throw. Fed to querySelector it would be a SyntaxError,
        // caught into a reload on the in-place-login path, with the bad hash surviving to loop.
        for (const bad of ['#%', '#%E0%A4%A', '#[', '#..']) {
            assert.doesNotThrow(() => resolveDeepLink(bad, ADMIN()), `${bad} must not throw`);
            assert.equal(resolveDeepLink(bad, ADMIN()), null, `${bad} names nothing`);
        }
    });

    test('an unknown id, an empty hash and no hash all resolve to nothing', () => {
        for (const none of ['#nosuchthing', '#', '']) {
            assert.equal(resolveDeepLink(none, ADMIN()), null, `"${none}" must resolve to null`);
        }
    });

    test('a hash works with or without its leading #', () => {
        assert.ok(resolveDeepLink('alBookedBox', ADMIN()), 'callers pass location.hash, but the ' +
            'leading # is punctuation and must not be part of the id');
    });

    test('no document is no answer rather than a crash', () => {
        assert.equal(resolveDeepLink('#alBookedBox', /** @type {any} */ (null)), null);
    });
});


describe('landing on the box — the scroll, and the one that has to be cancelled', () => {
    /** A window that records the order of everything a landing does to it. */
    function fakeWin(ids = ['alBookedBox']) {
        /** @type {string[]} */ const log = [];
        /** @type {(()=>void)[]} */ const frames = [];
        const els = Object.fromEntries(ids.map((id) => [id, {
            id, scrollIntoView: (/** @type {any} */ o) => log.push(`into:${id}:${o?.block}:${o?.behavior}`),
        }]));
        return {
            log,
            /** Run every queued frame callback, twice — `scrollTo` waits two frames. */
            flush() { for (let i = 0; i < 4; i++) { const q = frames.splice(0); for (const f of q) f(); } },
            win: {
                scrollY: 40, scrollX: 0,
                requestAnimationFrame: (/** @type {()=>void} */ f) => { frames.push(f); return 1; },
                // Two-argument form on purpose — see the module. Recorded as given, so a switch to
                // the options form (and its `behavior` enum) shows up here as a changed signature
                // rather than as a silent TypeError inside a requestAnimationFrame.
                scrollTo: (/** @type {any} */ x, /** @type {any} */ y) => log.push(`win:${x},${y}`),
                document: { getElementById: (/** @type {string} */ id) => els[id] || null },
            },
            els,
        };
    }

    test('the box scroll is preceded by an instant scroll to where we already are', () => {
        // THE WHOLE FIX. Two smooth scrolls a frame apart do not resolve to the later one: a box a
        // short page cannot lift to the top clamps to the maximum the page is already at, Chrome
        // finds nothing to do, and the card's animation finishes on top of it. The instant scroll
        // aborts the animation in flight. Measured at 390x844 — without it the box landed with its
        // last 32px below the fold, which is exactly what was reported.
        const f = fakeWin();
        const landing = createDeepLinkLanding(/** @type {any} */ (f.win));
        landing.arrive({ scrollTo: /** @type {any} */ (f.els.alBookedBox), settleOn: 'alBookedBox' });
        f.flush();
        landing.settle('alBookedBox');
        f.flush();
        assert.deepEqual(f.log, [
            'win:0,40', 'into:alBookedBox:start:smooth',   // the card
            'win:0,40', 'into:alBookedBox:start:smooth',   // the box, once it has a height
        ], 'every scroll must cancel whatever is still in flight before it aims');
    });

    test('settle fires ONCE — a later re-render must not yank the page', () => {
        // The box re-renders on every member change, every save and every delete. Re-scrolling on a
        // later render would move the page under somebody who is already using the card.
        const f = fakeWin();
        const landing = createDeepLinkLanding(/** @type {any} */ (f.win));
        landing.arrive({ scrollTo: /** @type {any} */ (f.els.alBookedBox), settleOn: 'alBookedBox' });
        f.flush();
        f.log.length = 0;
        landing.settle('alBookedBox');
        landing.settle('alBookedBox');
        landing.settle('alBookedBox');
        f.flush();
        assert.equal(f.log.filter((l) => l.startsWith('into:')).length, 1, 'exactly one settle scroll');
    });

    // Shell audit B4, 16 Dec 2026: a member with nothing LISTED never shows the box, so the wait outlived the arrival
    // and the next booking that showed it — perhaps for somebody else — scrolled the page there.
    test('a landing that is dropped does not scroll on a later render', () => {
        const f = fakeWin();
        const landing = createDeepLinkLanding(/** @type {any} */ (f.win));
        landing.arrive({ scrollTo: /** @type {any} */ (f.els.alBookedBox), settleOn: 'alBookedBox' });
        f.flush();
        f.log.length = 0;
        landing.drop();
        landing.settle('alBookedBox');
        f.flush();
        assert.deepEqual(f.log, [], 'the box appearing later yanked the page');
    });

    // A box that renders a frame or two after the card's smooth scroll was issued (the Absence list, read at once): Chrome
    // does not cancel a smooth scroll it has accepted but not yet started with a scroll to where the page already is,
    // and the page stayed where it began. Measured in e2e/calendar-day-detail.spec.js; this pins the choice.
    test('a box that appears while the card\'s scroll may still be moving is landed on INSTANTLY, and later smoothly', () => {
        for (const [gap, want] of [[50, 'into:sickBookedBox:start:undefined'], [CARD_SCROLL_IN_FLIGHT_MS + 1, 'into:sickBookedBox:start:smooth']]) {
            const f = fakeWin(['sickBookedBox']);
            let t = 0;
            /** @type {any} */ (f.win).performance = { now: () => t };
            const landing = createDeepLinkLanding(/** @type {any} */ (f.win));
            landing.arrive({ scrollTo: /** @type {any} */ (f.els.sickBookedBox), settleOn: 'sickBookedBox' });
            f.flush();
            t += Number(gap);
            landing.settle('sickBookedBox');
            f.flush();
            assert.deepEqual(f.log.slice(2), ['win:0,40', want], `${gap}ms after the card's scroll`);
        }
    });

    // The two lists render one after the other on every refresh: the LEAVE list, empty for a member with no leave,
    // must not cancel a landing that waits for the ABSENCE list, which has not drawn yet — nor the other way round.
    test('a list\'s own drop leaves a landing on the OTHER list waiting', () => {
        const f = fakeWin(['sickBookedBox']);
        const landing = createDeepLinkLanding(/** @type {any} */ (f.win));
        landing.arrive({ scrollTo: /** @type {any} */ (f.els.sickBookedBox), settleOn: 'sickBookedBox' });
        f.flush();
        f.log.length = 0;
        landing.drop('alBookedBox');            // the leave list rendered empty first
        landing.settle('sickBookedBox');        // …then the absence list drew
        f.flush();
        assert.deepEqual(f.log, ['win:0,40', 'into:sickBookedBox:start:smooth'],
            'the leave list\'s empty render cancelled the landing on the absence list');
        // …and its OWN drop still gives the wait up.
        landing.arrive({ scrollTo: /** @type {any} */ (f.els.sickBookedBox), settleOn: 'sickBookedBox' });
        f.flush();
        f.log.length = 0;
        landing.drop('sickBookedBox');
        landing.settle('sickBookedBox');
        f.flush();
        assert.deepEqual(f.log, [], 'a list that stayed hidden kept its landing alive');
    });

    // Test audit, third pass (22 Dec 2026): `settle`'s guard read as "anything is waiting" kept this file green. The
    // leave list draws FIRST on every refresh, so a link to the absence list would have landed on the leave list, and
    // the wait for the absence list — the one the link named — would have been spent.
    test('the OTHER list gaining a height neither scrolls to itself nor spends the landing', () => {
        const f = fakeWin(['alBookedBox', 'sickBookedBox']);
        const landing = createDeepLinkLanding(/** @type {any} */ (f.win));
        landing.arrive({ scrollTo: /** @type {any} */ (f.els.sickBookedBox), settleOn: 'sickBookedBox' });
        f.flush();
        f.log.length = 0;
        landing.settle('alBookedBox');          // the leave list drew, with rows, first
        f.flush();
        assert.deepEqual(f.log, [], 'the page was scrolled to the leave list, which the link did not name');
        landing.settle('sickBookedBox');        // …then the absence list
        f.flush();
        assert.deepEqual(f.log, ['win:0,40', 'into:sickBookedBox:start:smooth'], 'the landing the link asked for was already spent');
    });

    test('settle on a box that has since left the DOM is silent, not a throw', () => {
        const f = fakeWin();
        const landing = createDeepLinkLanding(/** @type {any} */ (f.win));
        landing.arrive({ scrollTo: /** @type {any} */ (f.els.alBookedBox), settleOn: 'gone' });
        f.flush();
        assert.doesNotThrow(() => { landing.settle('gone'); f.flush(); });
    });
});

// ONE DAY TO CHANGE — the Calendar's "Change this day" (`?change=`). Opened too early, on the wrong week, twice or on a
// colleague's roster, it puts the reader's next press on a day they did not ask for.
describe('a day to change (`?change=`)', () => {
    const DAY = '2027-01-21';
    /** Admin's window at an address, with the days its week has drawn. @param {string} search */
    function arrive(search) {
        /** @type {string[]} */ const opened = [], /** @type {string[]} */ addresses = [];
        const win = { location: { search, pathname: '/admin.html' }, history: { state: { n: 1 }, replaceState: (/** @type {any} */ st, /** @type {string} */ _t, /** @type {string} */ url) => addresses.push(`${st.n} ${url}`) } };
        const arrival = createDayArrival(/** @type {any} */ (win), (row) => opened.push(/** @type {string} */ (row.dataset.date)));
        const grid = (/** @type {string[]} */ ...days) => /** @type {any} */ (domFrom(days.map(d => `<div class="day-row" data-date="${d}"></div>`).join('')).document);
        return { arrival, opened, addresses, grid };
    }

    test('the day is opened once its week is drawn, once only, and the address becomes that week\'s own', () => {
        const { arrival, opened, addresses, grid } = arrive(`?change=${DAY}`);
        assert.equal(arrival.date, DAY, 'Admin opens on the day asked for');
        arrival.settle(grid(), { date: DAY, own: true });
        assert.deepEqual([opened, addresses], [[], []], 'the week was still loading: there was no day to open');
        arrival.settle(grid('2027-01-20', DAY), { date: DAY, own: true });
        assert.deepEqual(opened, [DAY]);
        assert.deepEqual(addresses, [`1 /admin.html?date=${DAY}`], 'a reload after the save would open the day again');
        arrival.settle(grid(DAY), { date: DAY, own: true });
        assert.deepEqual(opened, [DAY], 'the next load, or the save landing, opened it again');
    });

    test('never on a colleague\'s week, nor on a week the reader has moved on to — and not later either', () => {
        for (const on of [{ date: DAY, own: false }, { date: '2027-01-28', own: true }]) {
            const { arrival, opened, grid } = arrive(`?change=${DAY}`);
            arrival.settle(grid(DAY), on);
            arrival.settle(grid(DAY), { date: DAY, own: true });
            assert.deepEqual(opened, [], JSON.stringify(on));
        }
    });

    test('no day, or one that is not a real date the roster covers, asks for nothing and leaves the address alone', () => {
        for (const search of ['', '?date=2027-01-21', '?change=', '?change=2027-02-30', '?change=2027-1-5', '?change=1999-01-01', '?change=2999-01-01', '?change=today"]']) {
            const { arrival, opened, addresses, grid } = arrive(search);
            assert.equal(arrival.date, null, search);
            arrival.settle(grid(DAY), { date: DAY, own: true });
            assert.deepEqual([opened, addresses], [[], []], search);
        }
    });

    test('an address the browser will not rewrite still opens the day', () => {
        const { arrival, opened, grid } = arrive(`?change=${DAY}`);
        const blocked = createDayArrival(/** @type {any} */ ({ location: { search: `?change=${DAY}`, pathname: '/' }, history: { state: null, replaceState() { throw new Error('SecurityError'); } } }), (row) => opened.push(/** @type {string} */ (row.dataset.date)));
        blocked.settle(grid(DAY), { date: DAY, own: true });
        assert.deepEqual(opened, [DAY]);
        assert.equal(arrival.date, DAY);
    });
});
