// @ts-check
// @lane unit
/**
 * calendar-notif-prompt.test.mjs — the two ACCESS rules behind the Calendar's notification strip.
 * Run: node --experimental-test-module-mocks scripts/run-tests.mjs test/calendar-notif-prompt.test.mjs   (part of test:unit)
 *
 * Headless Chromium has no push service, so the browser suite can never reach it (calendar-notices.spec.js forces the strip
 * on by hand). Its header states two rules with real teeth:
 *
 *   1. RENEWAL runs only for a member signed in by name — it re-stamps a subscription's owner with
 *      the current uid, so it must be the member's own.
 *   2. THE PROMPT is offered to a member signed in by name only — somebody who wants notifications
 *      wants them on their own phone, where they are signed in.
 *
 * Both are pinned through the real `initNotifPrompt`, with notif.js stubbed.
 */
import { test, describe, mock, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { installMemoryStorage } from '../test-fixtures/memory-storage.mjs';
import { inventedRow, serveInventedRows } from '../test-fixtures/invented-members.mjs';

const REPO_ROOT_URL = new URL('../', import.meta.url);

let renewals = 0;
/** Can this browser show notifications at all? */ let supported = true;
/** What `enableNotifications` answers — notif.js's own states. @type {string} */
let enableResult = 'on';
let enables = 0;
const { store } = installMemoryStorage();
mock.module('../notif.js', { namedExports: {
    notifSupported: () => supported,
    getNotifState: () => { renewals++; return Promise.resolve('on'); },
    enableNotifications: () => { enables++; return Promise.resolve(enableResult); },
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
// The REAL roster and the REAL audience rule (pay-audience.js), so the strip is asked exactly as the page asks it.
const { teamMembers } = await import('../roster-data.js');

/** Let the authReady `.then` chains run. */
const settle = () => new Promise(r => setTimeout(r, 0));
/** The page starts the strip, and it has decided. @param {() => string} [access] */
const start = async (access = () => 'named') => { initNotifPrompt({ authReady: Promise.resolve(), getAccessType: access }); await settle(); };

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
    store.clear();
    docListeners = {};
    els = freshEls();
    /** @type {any} */ (globalThis.Notification).permission = 'default';
    session = null;
    installHasVisit = false;
});

// The install notice takes the visit's ask and hides this strip when it yields; the strip's own late `authReady` must not then
// put it back up beside the notice.
describe('the strip stays down once the install notice has the visit', () => {
    test('taken by the install notice: not shown; not taken: shown', async () => {
        installHasVisit = true;
        await start();
        assert.notEqual(els.notifPrompt.style.display, 'flex', 'two asks at once — the strip came up beside the install notice');
        els = freshEls();
        installHasVisit = false;
        await start();
        assert.equal(els.notifPrompt.style.display, 'flex', 'premise: with the visit free it is offered');
    });

    // The offer's wording asks the roster (`sayWhatItBrings`).
    test('a throw while it is worded leaves the strip down and no unhandled rejection', async () => {
        /** @type {unknown[]} */ const unhandled = [];
        const onUnhandled = (/** @type {unknown} */ r) => { unhandled.push(r); };
        process.on('unhandledRejection', onUnhandled);
        const warn = mock.method(console, 'warn', () => {});
        try {
            session = /** @type {any} */ ({ get name() { throw new Error('the roster could not be read'); } });
            await start(); await settle();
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
    await start();
    assert.equal(els.notifPrompt.style.display, 'flex', 'premise: the strip is shown');
    return !els.notifPromptOfferPay.hidden;
}

// The reminder goes to CEA and CES only, by the RECORDED role of a visible row (functions/pay-reminder.js), not the grade
// held today: somebody turning notifications on for a reminder that never comes has been misled.
describe('the offer names the pay reminder only to a member it is sent to', () => {
    test('by grade; and not for a released move out of a priced grade, a hidden leaver or a login-only row', async () => {
        const later = new Date(); later.setHours(0, 0, 0, 0); later.setDate(later.getDate() + 3);
        const cases = /** @type {Array<[boolean, any]>} */ ([
            [true, { name: 'A. Sample' }],
            [true, { name: 'B. Sample', role: 'CES', rosterType: 'ces' }],
            [false, { name: 'C. Sample', role: 'Dispatcher', rosterType: 'dispatcher' }],
            [false, { name: 'D. Sample', role: 'Management', hidden: true, roleHistory: [{ role: 'CES', until: later }] }],   // still CES today, by the dates
            [false, { name: 'E. Sample', hidden: true }],
            [false, { name: 'F. Sample', role: 'CES', managerOnly: true, rosterType: 'fixed' }],
        ]);
        const undo = serveInventedRows(teamMembers, cases.map(([, row]) => inventedRow(row)));
        try { for (const [gets, row] of cases) assert.equal(await promisesPay(row.name), gets, JSON.stringify(row)); } finally { undo(); }
    });

    test('every row on the roster is promised the pay reminder exactly where the server\'s own list sends it', async () => {
        // The server's lists are generated from the same table and checked against it by sw-asset-check.test.mjs. A
        // disagreement is reported by row and shape, never by name.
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
            await start(() => access);
            assert.equal(renewals, expected);
            assert.equal(els.notifPrompt.style.display, '', 'a granted device is never shown the prompt');
        });
    }
});

describe('rule 2 — the prompt is offered to a member signed in by name, never without one', () => {
    test('a named session sees the strip', async () => {
        await start();
        assert.equal(els.notifPrompt.style.display, 'flex');
    });

    test('a page with nobody signed in does not', async () => {
        await start(() => 'none');
        assert.equal(els.notifPrompt.style.display, '');
    });

    test('a device whose owner said no in the browser\'s own settings is not offered it', async () => {
        /** @type {any} */ (globalThis.Notification).permission = 'denied';
        await start();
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
        store.set(NOTIF_PROMPT_DONE, '1');
        await start();
        assert.equal(els.notifPrompt.style.display, '');
    });

    test('Not now hides it and records the answer', async () => {
        await start();
        els.notifPromptDismiss.on.click();
        assert.equal(els.notifPrompt.style.display, 'none');
        assert.equal(store.get(NOTIF_PROMPT_DONE), '1');
    });
});

describe('Enable is answered, not just acted on', () => {
    // The system grants, the subscription fails ('off-lapsed' — no signal, or a push service that would not register). With
    // permission now 'granted' the strip is never offered again, so a strip simply gone says notifications are on.

    /** Show the strip to a member, tap Enable, and let every await run. @param {() => string} [access] */
    async function tapEnable(access = () => 'named') {
        await start(access);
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
        assert.equal(store.get(NOTIF_PROMPT_DONE), undefined, 'the answer was recorded before the subscription was saved');
    });

    // Enable answers it for good in two places: here when the system says no, and in notif.js once the subscription is SAVED
    // (notif.test.mjs). Never in between: a granted permission whose subscription failed leaves the strip free to return.
    test('asked and declined: the answer is recorded here, so the strip is never offered again', async () => {
        await start();
        await els.notifPromptEnable.on.click();
        assert.equal(store.get(NOTIF_PROMPT_DONE), '1', 'a member who said no would be asked again on every visit');
        assert.equal(enables, 0, 'a declined permission must not try to subscribe');
    });

    // The system's prompt CLOSED without an answer resolves 'default', which is not a no.
    test('the system prompt closed unanswered: nothing is recorded, so a later visit asks again', async () => {
        await start();
        permissionAnswer = 'default';
        await els.notifPromptEnable.on.click();
        assert.equal(store.get(NOTIF_PROMPT_DONE), undefined, 'closing the system prompt retired the offer for good');
        assert.equal(enables, 0, 'an unanswered permission must not try to subscribe');
        assert.equal(els.ariaAnnouncer.textContent, '', 'nothing was turned on, and nothing failed');
    });

    // An iPhone silently refuses a request made outside the tap, and Chrome shows it as a quiet icon.
    test('the system is asked inside the tap itself, before anything is waited for', async () => {
        await start();
        const done = els.notifPromptEnable.on.click();
        assert.equal(asked, 1, 'the permission request waited for something, and the tap no longer counted');
        await done;
    });

    test('granted and switched on: the strip stays gone, and the announcer says they are on', async () => {
        await tapEnable();
        assert.equal(els.notifPrompt.style.display, 'none');
        assert.equal(els.notifPromptFailed.hidden, true);
        assert.equal(els.ariaAnnouncer.textContent, 'Notifications are on.', 'the strip left the screen and nothing was said');
    });

    test('an answer that is neither on nor failed says nothing', async () => {
        enableResult = 'off-default';
        await tapEnable();
        assert.equal(els.ariaAnnouncer.textContent, '');
    });

    test('a Calendar re-locked while the system asked is not shown the strip again', async () => {
        enableResult = 'off-lapsed';
        let access = 'named';
        await start(() => access);
        permissionAnswer = 'granted';
        const done = els.notifPromptEnable.on.click();
        access = 'none';                          // the lock card is up now
        await done;
        await settle();
        assert.equal(els.notifPrompt.style.display, 'none', 'the strip would sit above the lock card');
    });

    test('the failure line names where to try later, as one unbreakable route — and so does every route the Calendar tells', () => {
        // shared.css `.nav-path`: without it the wrap can land between ☰ and →, leaving a line that starts "→ Settings".
        assert.match(HTML, /<span class="top-prompt-text" id="notifPromptFailed" hidden>/,
            'the failure line is in the markup, hidden until it is needed');
        // A route written with ordinary spaces needs .nav-path; one held by &nbsp; (the notices') is unbreakable already.
        assert.match(FAILED_LINE, /☰ then ⚙️ Settings/);
        // (The sign has a spoken name, so its route starts at the span that gives it one.)
        const routes = [...HTML.matchAll(/(?:<span role="img" aria-label="Menu">)?☰(?:<\/span>)?(?: →| then)/g)].map(m => m.index ?? 0);
        assert.ok(routes.length >= 2, 'the strip\'s two routes, at least');
        for (const at of routes) {
            assert.match(HTML.slice(Math.max(0, at - 40), at), /class="nav-path">$/,
                `a route told without .nav-path: …${HTML.slice(at - 30, at + 25)}…`);
        }
    });
});

// Owner decision.
describe('the strip follows the rest of the page', () => {
    test('turned on by the drawer\'s bell in the same visit: the strip goes', async () => {
        await start();
        assert.equal(els.notifPrompt.style.display, 'flex', 'premise: the strip is shown');
        notifChanged('off-default');
        assert.equal(els.notifPrompt.style.display, 'flex', 'an off answer elsewhere leaves the offer standing');
        notifChanged('on');
        assert.equal(els.notifPrompt.style.display, 'none');
    });
});
