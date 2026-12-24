// @ts-check
// @lane unit
/**
 * calendar-notif-prompt.test.mjs — the two ACCESS rules behind the Calendar's notification strip.
 * Run: node --experimental-test-module-mocks scripts/run-tests.mjs test/calendar-notif-prompt.test.mjs   (part of test:unit)
 *
 * WHY THIS FILE EXISTS (v24.28 review). module-coverage-parity counted calendar-notif-prompt.js as
 * named only because a COMMENT in coordinator-ratchet.test.mjs mentions it. Nothing loaded it — and
 * headless Chromium has no push service, so the e2e suite can never reach it either (calendar-notices.spec.js
 * says so and forces the strip on by hand). Yet its header states two rules with real teeth:
 *
 *   1. RENEWAL runs only for a member signed in by name — it re-stamps a subscription's owner with
 *      the current uid, so it must be the member's own.
 *   2. THE PROMPT is offered to a member signed in by name only — somebody who wants notifications
 *      wants them on their own phone, where they are signed in.
 * (Both once guarded against the shared Calendar viewer too, whose uid fifty people shared; the staff PIN that
 * made it went on 23 Nov 2026, so the only other access type is `none`.)
 *
 * Both are pinned here through the real `initNotifPrompt`, with notif.js and ls.js stubbed.
 */
import { test, describe, mock, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

// Tests live in test/ but address files from the repository root (moved 24 Nov 2026).
const REPO_ROOT_URL = new URL('../', import.meta.url);

let renewals = 0;
/** Can this browser show notifications at all? */ let supported = true;
/** What `enableNotifications` answers — notif.js's own states. @type {string} */
let enableResult = 'on';
let enables = 0;
/** @type {Record<string, string>} */
let store = {};
mock.module('../notif.js', { namedExports: {
    notifSupported: () => supported,
    getNotifState: () => { renewals++; return Promise.resolve('on'); },
    enableNotifications: () => { enables++; return Promise.resolve(enableResult); },
} });
mock.module('../ls.js', { namedExports: {
    lsGet: (/** @type {string} */ k) => store[k] ?? null,
    lsSet: (/** @type {string} */ k, /** @type {string} */ v) => { store[k] = v; },
} });

/** @type {Record<string, any>} */
let els;
/** @param {{ hidden?: boolean, textContent?: string }} [init] */
function btn(init = {}) {
    /** @type {Record<string, Function>} */
    const on = {};
    return { on, style: { display: '' }, hidden: false, textContent: '', ...init,
             addEventListener: (/** @type {string} */ t, /** @type {Function} */ f) => { on[t] = f; } };
}
/** @type {Record<string, Function[]>} */
let docListeners = {};
globalThis.document = /** @type {any} */ ({ getElementById: (/** @type {string} */ id) => els[id] ?? null,
    addEventListener: (/** @type {string} */ t, /** @type {Function} */ f) => { (docListeners[t] ??= []).push(f); } });
/** What notif.js tells the page after a toggle elsewhere. @param {string} state */
const notifChanged = (state) => { for (const f of docListeners['myb:notif-changed'] ?? []) f({ type: 'myb:notif-changed', detail: { state } }); };
/** What the system's permission prompt answers. */
let permissionAnswer = 'denied';
/** How often the system has been asked. */
let asked = 0;
globalThis.Notification = /** @type {any} */ ({ permission: 'default', requestPermission: async () => { asked++; return permissionAnswer; } });
globalThis.requestAnimationFrame = /** @type {any} */ ((/** @type {Function} */ f) => setTimeout(f, 0));

/** Has the install notice taken this visit's ask (install-prompt.js)? False unless a test says so. */
let installHasVisit = false;
mock.module('../install-prompt.js', { namedExports: { installNoticeHasTheVisit: () => installHasVisit } });
/** Who is signed in — the offer's wording asks. @type {{ name: string } | null} */
let session = null;
mock.module('../session.js', { namedExports: { getSession: () => session } });
const { initNotifPrompt } = await import('../calendar-notif-prompt.js');
const { NOTIF_PROMPT_DONE } = await import('../storage-keys.js');
// The REAL roster and the REAL audience rule (pay-audience.js), so the strip is asked exactly as the page
// asks it. Members are chosen by grade here, never written down by name.
const { teamMembers } = await import('../roster-data.js');
/** The first current member of a grade, by name. @param {string} role */
const aMemberOf = (role) => /** @type {string} */ (teamMembers.find(m => m.role === role && !m.hidden && !m.managerOnly)?.name);

/** Let the authReady `.then` chains run. */
const settle = () => new Promise(r => setTimeout(r, 0));

/** The strip's failure line as index.html has it — read from the markup, so a test cannot pass on a
 *  line the page does not carry. */
const HTML = readFileSync(new URL('./index.html', REPO_ROOT_URL), 'utf8');
const FAILED_LINE = (/<span id="notifPromptFailedLine">([\s\S]*?)<\/span><\/span>/.exec(HTML)?.[1] ?? '')
    .replace(/<[^>]+>/g, '').trim();

/** The strip's elements as index.html starts them. */
const freshEls = () => ({ notifPrompt: btn(), notifPromptEnable: btn(), notifPromptDismiss: btn(),
    notifPromptOffer: btn(), notifPromptFailed: btn({ hidden: true }),
    notifPromptFailedLine: btn({ textContent: FAILED_LINE }), ariaAnnouncer: btn(),
    notifPromptOfferPay: btn({ hidden: true }) });

beforeEach(() => {
    renewals = 0;
    enables = 0;
    enableResult = 'on';
    permissionAnswer = 'denied';
    asked = 0;
    supported = true;
    store = {};
    docListeners = {};
    els = freshEls();
    /** @type {any} */ (globalThis.Notification).permission = 'default';
    session = null;
    installHasVisit = false;
});

// ── ONE ASK AT A TIME ──────────────────────────────────────────────
// The install notice takes the visit's ask and hides this strip when it yields; the strip's own late `authReady`
// must not then put it back up beside the notice. The mock fixed the answer at false, so nothing held this.
describe('the strip stays down once the install notice has the visit', () => {
    test('taken by the install notice: not shown; not taken: shown', async () => {
        session = { name: aMemberOf('CEA') };
        installHasVisit = true;
        initNotifPrompt({ authReady: Promise.resolve(), getAccessType: () => 'named' });
        await settle();
        assert.notEqual(els.notifPrompt.style.display, 'flex', 'two asks at once — the strip came up beside the install notice');
        els = freshEls();
        installHasVisit = false;
        initNotifPrompt({ authReady: Promise.resolve(), getAccessType: () => 'named' });
        await settle();
        assert.equal(els.notifPrompt.style.display, 'flex', 'premise: with the visit free it is offered');
    });

    // calendar audit D4: the offer's wording asks the roster (`sayWhatItBrings`); a throw there was an unhandled rejection.
    test('a throw while it is worded leaves the strip down and no unhandled rejection', async () => {
        /** @type {unknown[]} */ const unhandled = [];
        const onUnhandled = (/** @type {unknown} */ r) => { unhandled.push(r); };
        process.on('unhandledRejection', onUnhandled);
        const warn = mock.method(console, 'warn', () => {});
        try {
            session = /** @type {any} */ ({ get name() { throw new Error('the roster could not be read'); } });
            initNotifPrompt({ authReady: Promise.resolve(), getAccessType: () => 'named' });
            await settle(); await settle();
            assert.notEqual(els.notifPrompt.style.display, 'flex');
            assert.deepEqual(unhandled, [], 'the throw escaped as an unhandled rejection');
        } finally {
            process.off('unhandledRejection', onUnhandled);
            warn.mock.restore();
        }
    });
});

/** Show the strip to `name`, signed in, and say whether it promised the pay reminder. @param {string} name */
async function promisesPay(name) {
    els = freshEls();
    session = { name };
    initNotifPrompt({ authReady: Promise.resolve(), getAccessType: () => 'named' });
    await settle();
    assert.equal(els.notifPrompt.style.display, 'flex', 'premise: the strip is shown');
    return !els.notifPromptOfferPay.hidden;
}

// ── THE PAY REMINDER IS OFFERED TO THE MEMBERS IT IS SENT TO (whole-app check, 17 Nov 2026) ────────
// Since 10 Nov 2026 the reminder goes to CEA and CES only (functions/pay-reminder.js), and the strip went
// on offering it to everybody: a Dispatcher or a manager turned notifications on for a reminder that
// never comes. It shows the pay ending only where the Pay Calculator prices the member, as the server does.
describe('the offer names the pay reminder only to a member it is sent to', () => {
    for (const [role, gets] of /** @type {const} */ ([['CEA', true], ['CES', true], ['Dispatcher', false]])) {
        test(`a ${role} member is offered ${gets ? 'the documents and the pay reminder' : 'the documents alone'}`, async () => {
            const name = aMemberOf(role);
            assert.ok(name, `premise: the roster has a current ${role} member`);
            session = { name };
            initNotifPrompt({ authReady: Promise.resolve(), getAccessType: () => 'named' });
            await settle();
            assert.equal(els.notifPrompt.style.display, 'flex', 'premise: the strip is shown');
            assert.equal(els.notifPromptOfferPay.hidden, !gets, `${role}: the pay reminder ${gets ? 'was left out' : 'was promised'}`);
        });
    }

    // AS THE SERVER DECIDES IT. The strip asked the grade held TODAY; the server sends to
    // the RECORDED role of a visible row (functions/pay-reminder.js). So a CES whose move into
    // management was released was promised the reminder until the move's first day, and a hidden leaver
    // for good. Invented members, added to the real roster for the one test, so the rule is pinned
    // whatever the roster holds this week.
    test('a released move out of a priced grade, a hidden leaver and a login-only row are not promised it — a visible CEA is', async () => {
        const later = new Date(); later.setHours(0, 0, 0, 0); later.setDate(later.getDate() + 3);
        const invented = [
            { name: 'A. Person', role: 'Management', hidden: true, rosterType: 'fixed', currentWeek: 1,
              roleHistory: [{ role: 'CES', until: later }] },   // still CES today, by the dates
            { name: 'Q. Example', role: 'CEA', hidden: true, rosterType: 'main', currentWeek: 1 },
            { name: 'C. Login', role: 'CES', managerOnly: true, rosterType: 'fixed', currentWeek: 1 },   // a login-only row
            { name: 'B. Sample', role: 'CEA', rosterType: 'main', currentWeek: 1 },
        ];
        teamMembers.push(...invented);
        try {
            assert.equal(await promisesPay('A. Person'), false, 'a member whose move into management is released was promised the pay reminder');
            assert.equal(await promisesPay('Q. Example'), false, 'a hidden leaver was promised the pay reminder');
            assert.equal(await promisesPay('C. Login'), false, 'a login-only row is on neither of the server\'s lists');
            assert.equal(await promisesPay('B. Sample'), true, 'premise: a visible CEA is promised it');
        } finally {
            teamMembers.splice(teamMembers.length - invented.length, invented.length);
        }
    });

    test('every row on the roster is promised the pay reminder exactly where the server\'s own list sends it', async () => {
        // The server's lists are generated from the same table (scripts/generate-roster-members.mjs) and
        // checked against it by sw-asset-check.test.mjs, so this is the server's answer, read as it reads
        // it. A disagreement is reported by row and shape, never by name.
        const server = JSON.parse(readFileSync(new URL('./functions/roster-members.json', REPO_ROOT_URL), 'utf8'));
        const sentTo = new Set([...server.cea, ...server.ces]);
        assert.ok(sentTo.size > 0, 'premise: the server sends the reminder to somebody');
        const wrong = [];
        for (const [i, m] of teamMembers.entries()) {
            if (await promisesPay(m.name) !== sentTo.has(m.name)) wrong.push(`row ${i} (${m.role}${m.hidden ? ', hidden' : ''}${m.managerOnly ? ', login only' : ''})`);
        }
        assert.deepEqual(wrong, [], 'the strip and the server disagree about who is sent the pay reminder');
    });

    test('in the markup: the offer names the documents, and its pay ending starts hidden', () => {
        const offer = /<span class="top-prompt-text" id="notifPromptOffer">([\s\S]*?)<\/span>\s*\n/.exec(HTML)?.[1] ?? '';
        assert.match(offer, /Get a notification for each new Daily Huddle, Weekly Retail Circular and Marylebone Newsletter<span id="notifPromptOfferPay" hidden>, and a pay reminder on each pay cut-off day<\/span>/);
        assert.doesNotMatch(HTML, /notifPromptOfferDocs/, 'the "and other documents" ending is gone');
    });
});

describe('rule 1 — renewal runs only for a member signed in by name', () => {
    for (const [access, expected] of /** @type {const} */ ([['named', 1], ['none', 0]])) {
        test(`permission granted, ${access} session → ${expected ? 'renews' : 'writes nothing'}`, async () => {
            /** @type {any} */ (globalThis.Notification).permission = 'granted';
            initNotifPrompt({ authReady: Promise.resolve(), getAccessType: () => access });
            await settle();
            assert.equal(renewals, expected);
            assert.equal(els.notifPrompt.style.display, '', 'a granted device is never shown the prompt');
        });
    }
});

describe('rule 2 — the prompt is offered to a member signed in by name, never without one', () => {
    test('a named session sees the strip', async () => {
        initNotifPrompt({ authReady: Promise.resolve(), getAccessType: () => 'named' });
        await settle();
        assert.equal(els.notifPrompt.style.display, 'flex');
    });

    test('a page with nobody signed in does not', async () => {
        initNotifPrompt({ authReady: Promise.resolve(), getAccessType: () => 'none' });
        await settle();
        assert.equal(els.notifPrompt.style.display, '');
    });

    test('a device whose owner said no in the browser\'s own settings is not offered it', async () => {
        /** @type {any} */ (globalThis.Notification).permission = 'denied';
        initNotifPrompt({ authReady: Promise.resolve(), getAccessType: () => 'named' });
        await settle();
        assert.equal(els.notifPrompt.style.display, '', 'a Turn on the browser would refuse');
    });

    // A plain iPhone Safari tab has no `Notification` at all: reading it throws, and takes the menu and the keyboard down with it.
    test('a browser with no notifications: nothing is read, shown or thrown', async () => {
        const had = globalThis.Notification;
        delete /** @type {any} */ (globalThis).Notification;
        supported = false;
        try {
            assert.doesNotThrow(() => initNotifPrompt({ authReady: Promise.resolve(), getAccessType: () => 'named' }));
            await settle();
            assert.equal(els.notifPrompt.style.display, '');
        } finally { globalThis.Notification = had; }
    });

    test('an answered device is never asked again', async () => {
        store[NOTIF_PROMPT_DONE] = '1';
        initNotifPrompt({ authReady: Promise.resolve(), getAccessType: () => 'named' });
        await settle();
        assert.equal(els.notifPrompt.style.display, '');
    });

    test('Not now hides it and records the answer', async () => {
        initNotifPrompt({ authReady: Promise.resolve(), getAccessType: () => 'named' });
        await settle();
        els.notifPromptDismiss.on.click();
        assert.equal(els.notifPrompt.style.display, 'none');
        assert.equal(store[NOTIF_PROMPT_DONE], '1');
    });
});

describe('Enable is answered, not just acted on (cal-docs-5, whole-app review 10 Nov 2026)', () => {
    // The system grants, the subscription fails ('off-lapsed' — no signal, or a push service that
    // would not register). The strip used to have gone already, and with permission now 'granted' it
    // is never offered again: the member believed notifications were on.

    /** Show the strip to a member, tap Enable, and let every await run. @param {() => string} [access] */
    async function tapEnable(access = () => 'named') {
        initNotifPrompt({ authReady: Promise.resolve(), getAccessType: access });
        await settle();
        assert.equal(els.notifPrompt.style.display, 'flex', 'the strip was offered');
        permissionAnswer = 'granted';
        const done = els.notifPromptEnable.on.click();
        /** @type {any} */ (globalThis.Notification).permission = 'granted';
        await done;
        await settle();
    }

    test('granted but not switched on: the strip comes back saying so — and says it aloud', async () => {
        enableResult = 'off-lapsed';
        await tapEnable();
        assert.equal(enables, 1);
        assert.equal(els.notifPrompt.style.display, 'flex', 'the strip is back, not gone for good');
        assert.equal(els.notifPromptOffer.hidden, true, 'the offer line has stood down');
        assert.equal(els.notifPromptFailed.hidden, false, 'the failure line is shown');
        assert.ok(FAILED_LINE.length > 0, 'the markup carries the line');
        assert.equal(els.ariaAnnouncer.textContent, FAILED_LINE, 'and the Calendar\'s announcer speaks it');
    });

    // WHO RECORDS THE ANSWER (17 Nov 2026 — the rule file said "both Enable and × set it", and this
    // module sets it only on a no). Enable answers it for good in two places: here when the system
    // says no, and in notif.js once the subscription is SAVED (notif.test.mjs pins that half). Never
    // in between: a granted permission whose subscription failed must leave the strip free to return.
    test('asked and declined: the answer is recorded here, so the strip is never offered again', async () => {
        initNotifPrompt({ authReady: Promise.resolve(), getAccessType: () => 'named' });
        await settle();
        permissionAnswer = 'denied';
        await els.notifPromptEnable.on.click();
        assert.equal(store[NOTIF_PROMPT_DONE], '1', 'a member who said no would be asked again on every visit');
        assert.equal(enables, 0, 'a declined permission must not try to subscribe');
    });

    // The system's prompt CLOSED without an answer resolves 'default'. That is not a no, so it must not
    // retire the offer for good — the next visit offers the strip again.
    test('the system prompt closed unanswered: nothing is recorded, so a later visit asks again', async () => {
        initNotifPrompt({ authReady: Promise.resolve(), getAccessType: () => 'named' });
        await settle();
        permissionAnswer = 'default';
        await els.notifPromptEnable.on.click();
        assert.equal(store[NOTIF_PROMPT_DONE], undefined, 'closing the system prompt retired the offer for good');
        assert.equal(enables, 0, 'an unanswered permission must not try to subscribe');
    });

    // An iPhone silently refuses a request made outside the tap, and Chrome shows it as a quiet icon.
    test('the system is asked inside the tap itself, before anything is waited for', async () => {
        initNotifPrompt({ authReady: Promise.resolve(), getAccessType: () => 'named' });
        await settle();
        const done = els.notifPromptEnable.on.click();
        assert.equal(asked, 1, 'the permission request waited for something, and the tap no longer counted');
        await done;
    });

    test('granted but the subscription failed: nothing here records the answer', async () => {
        enableResult = 'off-lapsed';
        await tapEnable();
        assert.equal(store[NOTIF_PROMPT_DONE], undefined,
            'the answer was recorded before the subscription was saved — a failed one could not come back');
    });

    test('granted and switched on: the strip stays gone, and the announcer says they are on', async () => {
        enableResult = 'on';
        await tapEnable();
        assert.equal(els.notifPrompt.style.display, 'none');
        assert.equal(els.notifPromptFailed.hidden, true);
        assert.equal(els.ariaAnnouncer.textContent, 'Notifications are on.', 'the strip left the screen and nothing was said');
    });
    test('a dismissed system prompt is not announced as on', async () => {
        enableResult = 'off-default';
        await tapEnable();
        assert.equal(els.ariaAnnouncer.textContent, '');
    });

    test('a Calendar re-locked while the system asked is not shown the strip again', async () => {
        enableResult = 'off-lapsed';
        let access = 'named';
        initNotifPrompt({ authReady: Promise.resolve(), getAccessType: () => access });
        await settle();
        permissionAnswer = 'granted';
        const done = els.notifPromptEnable.on.click();
        access = 'none';                          // the lock card is up now
        await done;
        await settle();
        assert.equal(els.notifPrompt.style.display, 'none', 'the strip would sit above the lock card');
    });

    test('the failure line names where to try later, as one unbreakable route — and so does every route the Calendar tells', () => {
        // shared.css `.nav-path`: without it the wrap can land between ☰ and →, leaving a line that
        // starts "→ Settings". Every "☰ →" route in the page's markup is held to it (the Team View tip
        // was one until 22 Nov 2026; css-shared lead, whole-app review 10 Nov 2026).
        assert.match(HTML, /<span class="top-prompt-text" id="notifPromptFailed" hidden>/,
            'the failure line is in the markup, hidden until it is needed');
        // "☰ then ⚙️ Settings" since 26 Nov 2026 — the wording the notices use (owner); a route written with
        // ordinary spaces needs .nav-path, and one held by &nbsp; (the notices') is unbreakable already.
        assert.match(FAILED_LINE, /☰ then ⚙️ Settings/);
        const routes = [...HTML.matchAll(/☰(?: →| then)/g)].map(m => m.index ?? 0);
        // The Team View tip's "☰ → Daily Huddle" went with the duplicated About tips (lightbox review, 22 Nov
        // 2026): the strip's two routes (its offer and its failure line) are the ones left, and any route
        // added later is held to the same rule.
        assert.ok(routes.length >= 2, 'the strip\'s two routes, at least');
        for (const at of routes) {
            assert.match(HTML.slice(Math.max(0, at - 40), at), /class="nav-path">$/,
                `a route told without .nav-path: …${HTML.slice(at - 30, at + 25)}…`);
        }
    });
});

// ── TURNED ON ELSEWHERE (owner decision) ─────────────────────────────
describe('the strip follows the rest of the page', () => {
    test('turned on by the drawer\'s bell in the same visit: the strip goes', async () => {
        initNotifPrompt({ authReady: Promise.resolve(), getAccessType: () => 'named' });
        await settle();
        assert.equal(els.notifPrompt.style.display, 'flex', 'premise: the strip is shown');
        notifChanged('off-default');
        assert.equal(els.notifPrompt.style.display, 'flex', 'an off answer elsewhere leaves the offer standing');
        notifChanged('on');
        assert.equal(els.notifPrompt.style.display, 'none');
    });
});
