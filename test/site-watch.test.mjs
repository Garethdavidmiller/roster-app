// @ts-check
// @lane functions
/**
 * site-watch.test.mjs — the half-hourly look at the app's website (functions/site-watch.js), EXECUTED: this repo's own
 * pages as the site, a fake Firestore and Auth, a recording push, and the real schedule in documents.js.
 * By what a wrong answer COSTS: an outage nobody is told about; a phone rung for a blip, or every half hour.
 */
import { describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { withInventedOnRoster } from '../test-fixtures/invented-members.mjs';

const ROOT = new URL('../', import.meta.url);
const require = createRequire(ROOT);
const fnDir = new URL('./functions/', ROOT).pathname;
const resolve = (/** @type {string} */ id) => require.resolve(id, { paths: [fnDir] });
const watchPath = require.resolve('./functions/site-watch.js');
/** The server roster, with a second admin on it whoever the real list holds: they are the one who must NOT be told. */
const ROSTER = withInventedOnRoster(require('./functions/roster-members.json'), { admin: ['C. Exampleton'] });
const { nameToEmail } = require('./functions/auth-identity.js');

const SITE = 'https://myb-roster.web.app';
const MASTER = `uid:${ROSTER.roles.master[0]}`;
const MINUTE = 60_000, HOUR = 60 * MINUTE;
const T0 = Date.UTC(2026, 11, 26, 14, 30);   // Saturday 14:30 in London
const NOW = { __serverTimestamp: true };

/** What the site answers, by path: a real page or script of this repo, or whatever a test puts there. */
const file = (/** @type {string} */ path) => new Response(readFileSync(new URL(`.${path.replace(/\/$/, '/index.html')}`, ROOT)),
    { headers: { 'content-type': path.endsWith('.js') ? 'text/javascript; charset=utf-8' : 'text/html; charset=utf-8' } });

/** @param {{ accepted?: number, edit?: (name: string, user: any) => any }} [o] */
function world({ accepted = 1, edit = (_n, u) => u } = {}) {
    const w = {
        now: T0, accepted, throws: false,
        /** @type {Record<string, any>|null} */ record: null,
        /** @type {{ payload: any, uids: string[] }[]} */ sends: [],
        /** @type {string[]} */ asked: [],
        /** @type {number[]} */ pauses: [],
        /** What a path answers in place of the file, on the first look or the second. @type {(path: string, look: number) => any} */ broken: () => undefined,
    };
    const stamp = (/** @type {any} */ data) => Object.fromEntries(Object.entries(data).map(([k, v]) => {
        const at = w.now;
        return [k, v === NOW ? { toMillis: () => at } : v];
    }));
    const ref = {
        get: async () => ({ data: () => w.record ?? undefined }),
        set: async (/** @type {any} */ d) => { w.record = stamp(d); },
        update: async (/** @type {any} */ d) => { assert.ok(w.record, 'updated a record that is not there'); Object.assign(w.record, stamp(d)); },
        delete: async () => { w.record = null; },
    };
    const stub = (/** @type {string} */ p, /** @type {any} */ exports) => { require.cache[p] = /** @type {any} */ ({ id: p, filename: p, loaded: true, exports }); };
    stub(resolve('firebase-admin/firestore'), { FieldValue: { serverTimestamp: () => NOW }, getFirestore: () => ({
        collection: (/** @type {string} */ c) => ({ doc: (/** @type {string} */ d) => { assert.equal(`${c}/${d}`, 'errorLogNotice/siteWatch'); return ref; } }) }) });
    stub(resolve('firebase-admin/auth'), { getAuth: () => ({ getUserByEmail: async (/** @type {string} */ email) => {
        const name = [...new Set([...ROSTER.activeMembers, ...ROSTER.roles.admin])].find(n => nameToEmail(n).toLowerCase() === email.toLowerCase());
        return edit(name, { uid: `uid:${name}`, disabled: false, customClaims: { admin: ROSTER.roles.admin.includes(name), member: name } });
    } }) });
    stub(resolve('firebase-admin/storage'), { getStorage: () => ({ bucket: () => ({}) }) });
    stub(require.resolve('./functions/push.js'), {
        setupWebPush: () => { if (w.throws) throw new Error('no key'); },
        fanOutPush: async () => { throw new Error('the notice was BROADCAST'); },
        sendTargetedPush: async (/** @type {any} */ payload, /** @type {string[]} */ uids) => { w.sends.push({ payload, uids }); return w.accepted; },
    });
    const get = async (/** @type {any} */ url, /** @type {any} */ init) => {
        assert.ok(String(url).startsWith(`${SITE}/`) && init.signal instanceof AbortSignal, 'asked our own site, with a time limit');
        const path = String(url).slice(SITE.length);
        w.asked.push(path);
        const answer = w.broken(path, w.pauses.length + 1);
        if (answer instanceof Error) throw answer;
        return answer ?? file(path);
    };
    delete require.cache[watchPath];
    const { checkSite } = require('./functions/site-watch.js');
    const check = async (/** @type {number} */ after = 0) => {
        w.now += after; w.pauses = [];
        return (await checkSite({ vapidPrivate: { value: () => 'k' }, vapidPublic: 'p', STAFF_SITE_URL: SITE, roster: ROSTER,
            now: () => w.now, get, pause: async (/** @type {number} */ ms) => { w.pauses.push(ms); } })).outcome;
    };
    return Object.assign(w, { check, get });
}
const down = () => new Response('Not Found', { status: 404, headers: { 'content-type': 'text/html' } });
const titles = (/** @type {ReturnType<typeof world>} */ w) => w.sends.map(s => s.payload.title);
const STOPPED = '🔧 App website — not loading', BACK = '🔧 App website — loading again';

describe('a site that loads', () => {
    test('is asked for once, tells nobody and writes nothing — with this repo\'s own pages as the site', async () => {
        const w = world();
        assert.equal(await w.check(), 'loading');
        assert.deepEqual([w.sends, w.record, w.pauses], [[], null, []]);
        const scripts = w.asked.filter(p => p.endsWith('.js'));
        assert.deepEqual(w.asked.filter(p => !p.endsWith('.js')), ['/', '/admin.html', '/paycalc.html']);
        assert.ok(scripts.includes('/calendar-app.js') && scripts.length >= 4, `each page's own scripts: ${scripts}`);
        assert.equal(new Set(scripts).size, scripts.length, 'a script two pages share is asked for once');
    });
    test('a blip mended half a minute later rings no phone', async () => {
        const w = world();
        w.broken = (path, look) => (look === 1 && path === '/admin.html' ? down() : undefined);
        assert.equal(await w.check(), 'loading');
        assert.deepEqual([w.sends, w.record, w.pauses], [[], null, [30_000]]);
    });
});

describe('every way a page stops loading is found', () => {
    const html = (/** @type {string} */ body) => new Response(body, { headers: { 'content-type': 'text/html' } });
    for (const [what, path, answer] of /** @type {[string, string, () => any][]} */ ([
        ['a page that is not there', '/paycalc.html', down],
        ['a server fault, its page whole', '/', () => new Response(file('/').body, { status: 503, headers: { 'content-type': 'text/html' } })],
        ['no answer in time', '/', () => new DOMException('The operation was aborted due to timeout', 'TimeoutError')],
        ['no connection', '/admin.html', () => new TypeError('fetch failed')],
        ['some other page, answered 200', '/', () => html('<h1>Site not found</h1><script type="module" src="./calendar-app.js"></script>')],
        ['an app page that starts no script', '/', () => html('<button id="navMenuBtn">')],
        ['a script that is not there', '/calendar-app.js', down],
        ['a page sent in place of a script', '/calendar-app.js', () => html('<h1>hello</h1>')],
        ['an empty script', '/calendar-app.js', () => new Response('', { headers: { 'content-type': 'text/javascript' } })],
    ])) test(what, async () => {
        const w = world();
        w.broken = (p) => (p === path ? answer() : undefined);
        assert.equal(await w.check(), 'told');
        assert.deepEqual(titles(w), [STOPPED]);
    });
});

describe('who is told, and what', () => {
    test('the master admin\'s devices alone, with no page or file named on the lock screen', async () => {
        const w = world();
        w.broken = down;
        await w.check();
        assert.equal(ROSTER.roles.admin.length > 1, true, 'premise: there is another admin, who is not told');
        assert.deepEqual(w.sends[0].uids, [MASTER]);
        assert.deepEqual(w.sends[0].payload, { title: STOPPED, tag: 'site-watch', url: `${SITE}/`,
            body: 'Pages not loading since Sat 14:30. Tap to open your phone’s saved copy.' });
        w.broken = () => undefined;
        assert.equal(await w.check(90 * MINUTE), 'back');
        assert.deepEqual(w.sends[1], { uids: [MASTER], payload: { title: BACK, tag: 'site-watch', url: `${SITE}/`,
            body: 'Pages did not load from Sat 14:30 to Sat 16:00. Tap to open the app.' } });
    });
    test('the times are London\'s in summer too, and midnight is 00', () => {
        world();
        const { siteWatchWords } = require('./functions/site-watch.js');
        assert.equal(siteWatchWords(Date.UTC(2027, 6, 3, 20, 30), Date.UTC(2027, 6, 3, 23, 5)).body,
            'Pages did not load from Sat 21:30 to Sun 00:05. Tap to open the app.');
    });
    test('a disabled master account is told nothing, and nothing is sent in its place', async () => {
        const w = world({ edit: (_n, u) => ({ ...u, disabled: true }) });
        w.broken = down;
        assert.equal(await w.check(), 'unreached');
        assert.equal(w.sends.length, 0);
    });
});

describe('how often', () => {
    test('once when it stops, again each six hours, and once when it is back', async () => {
        const w = world();
        w.broken = down;
        const outcomes = [];
        for (let i = 0; i <= 25; i++) outcomes.push(await w.check(i === 0 ? 0 : 30 * MINUTE));
        assert.deepEqual(outcomes.flatMap((o, i) => (o === 'told' ? [i / 2] : [])), [0, 6, 12], 'hours after it stopped');
        assert.equal(new Set(w.sends.map(s => s.payload.body)).size, 1, 'the time it stopped is the first one, every time');
        w.broken = () => undefined;
        assert.equal(await w.check(HOUR), 'back');
        assert.equal(await w.check(HOUR), 'loading');
        assert.deepEqual(titles(w), [STOPPED, STOPPED, STOPPED, BACK]);
    });
    test('a notice that reached no device is tried at the next check, and "loading again" waits for one that did', async () => {
        const w = world({ accepted: 0 });
        w.broken = down;
        assert.deepEqual([await w.check(), await w.check(30 * MINUTE)], ['unreached', 'unreached']);
        w.broken = () => undefined;
        assert.equal(await w.check(30 * MINUTE), 'back');
        assert.deepEqual(titles(w), [STOPPED, STOPPED], 'nobody knew, so nobody is told it is back');
        assert.equal(w.record, null, 'and the next outage starts afresh');
    });
});

describe('"loading again" that reached no device', () => {
    const backUnheard = async () => {   // told it stopped at 14:30; back, and unheard, at 16:00
        const w = world();
        w.broken = down;
        assert.equal(await w.check(), 'told');
        w.broken = () => undefined;
        w.accepted = 0;
        assert.equal(await w.check(90 * MINUTE), 'back unreached');
        return w;
    };
    test('is tried again at the next check, naming when it came back and not when it was tried', async () => {
        const w = await backUnheard();
        assert.equal(await w.check(30 * MINUTE), 'back unreached');
        w.accepted = 1;
        assert.equal(await w.check(30 * MINUTE), 'back');
        assert.deepEqual(titles(w), [STOPPED, BACK, BACK, BACK]);
        for (const s of w.sends.slice(1)) assert.equal(s.payload.body, 'Pages did not load from Sat 14:30 to Sat 16:00. Tap to open the app.');
        assert.deepEqual([w.record, await w.check(30 * MINUTE), w.sends.length], [null, 'loading', 4], 'heard once, it is not said again');
    });
    test('is tried for six hours, then left unsaid', async () => {
        const w = await backUnheard();
        const outcomes = [];
        for (let i = 1; i <= 12; i++) outcomes.push(await w.check(30 * MINUTE));
        assert.deepEqual(outcomes, [...Array(11).fill('back unreached'), 'back']);
        assert.equal(w.record, null);
        w.accepted = 1;
        assert.equal(await w.check(30 * MINUTE), 'loading');
        assert.equal(w.sends.length, 1 + 12, 'the notice that it stopped, and the twelve tries before the sixth hour');
    });
    test('gives way to a new outage, told at once under its own time', async () => {
        const w = await backUnheard();
        w.broken = down;
        w.accepted = 1;
        assert.equal(await w.check(30 * MINUTE), 'told');
        assert.equal(w.sends.at(-1)?.payload.body, 'Pages not loading since Sat 16:30. Tap to open your phone’s saved copy.');
        w.broken = () => undefined;
        assert.equal(await w.check(HOUR), 'back');
        assert.equal(w.sends.at(-1)?.payload.body, 'Pages did not load from Sat 16:30 to Sat 17:30. Tap to open the app.');
    });
    test('a send that throws leaves the site marked as back, never as down', async () => {
        const w = world();
        w.broken = down;
        await w.check();
        w.broken = () => undefined;
        w.throws = true;
        await assert.rejects(w.check(90 * MINUTE), /no key/);
        w.throws = false;
        assert.equal(await w.check(30 * MINUTE), 'back');
        assert.equal(w.sends.at(-1)?.payload.body, 'Pages did not load from Sat 14:30 to Sat 16:00. Tap to open the app.');
    });
});

test('the schedule in documents.js runs this check on the address it is given, with the real clock and connection', async (t) => {
    const w = world();
    w.broken = (path) => (path === '/' ? down() : undefined);
    t.mock.method(globalThis, 'fetch', w.get);
    t.mock.timers.enable({ apis: ['Date'], now: T0 });
    // The real check, with the half minute between its looks taken out: documents.js reads it as it loads.
    const site = require('./functions/site-watch.js');
    const { checkSite } = site;
    site.checkSite = (/** @type {any} */ o) => checkSite({ ...o, pause: async () => {} });
    const docsPath = require.resolve('./functions/documents.js');
    delete require.cache[docsPath];
    const eps = require('./functions/documents.js').buildDocumentEndpoints({
        HUDDLE_SECRET: { value: () => 'h' }, VAPID_PRIVATE_KEY: { value: () => 'k' }, VAPID_PUBLIC_KEY: 'p', STAFF_SITE_URL: SITE,
        readRawBody: async () => '', nowInLondon: () => ({}), MAX_FILE_BYTES: 1, MAX_HUDDLE_HTML_CHARS: 1,
        ADMIN_FUNCTION_ORIGINS: [SITE], rosterMembers: ROSTER });
    await eps.watchSite.run(/** @type {any} */ ({}));
    assert.deepEqual(titles(w), [STOPPED]);
});
