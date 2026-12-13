// @ts-check
// @lane unit
/**
 * satin-early.test.mjs — the classic script that puts `satin-early` on <html> before the launch splash paints
 * (satin-early.js), held to satin-flag.js's own answer.
 *
 * satin-early.js asks satinWanted()'s question in its own words, because a classic script cannot import. If the two
 * ever disagree, a phone shows a Satin splash and then today's Calendar, or today's splash and then Satin — the seam
 * the script exists to remove. So the WHOLE file is run, as the browser runs it, against a fake page for every
 * combination of the inputs, and what it did to <html> is compared with satin-flag.js's answer for the same device.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';

/** @type {Map<string, string>} */
const store = new Map();
globalThis.localStorage = /** @type {any} */ ({
    getItem: (/** @type {string} */ k) => store.get(k) ?? null,
    setItem: (/** @type {string} */ k, /** @type {string} */ v) => { store.set(k, String(v)); },
    removeItem: (/** @type {string} */ k) => { store.delete(k); },
});
const { satinWanted } = await import('../satin-flag.js');
const SOURCE = readFileSync(new URL('../satin-early.js', import.meta.url), 'utf8');
const g = /** @type {any} */ (globalThis);

/**
 * Run satin-early.js on a fake page. @returns {boolean} whether it put the class on <html>
 * @param {{ coarse: boolean, w: number, h: number, legacy?: unknown }} device `legacy`: the test seam's value, if set
 */
function runEarly({ coarse, w, h, legacy }) {
    const classes = new Set();
    /** @type {Record<string, unknown>} */
    const win = {
        localStorage: globalThis.localStorage,
        matchMedia: (/** @type {string} */ q) => ({ matches: q === '(pointer: coarse)' && coarse }),
        screen: { width: w, height: h },
    };
    if (legacy !== undefined) win.__E2E_LEGACY_DESIGN = legacy;
    const document = { documentElement: { classList: { add: (/** @type {string} */ c) => classes.add(c) } } };
    vm.runInNewContext(SOURCE, { window: win, document });
    return classes.has('satin-early');
}

test('satin-early.js gives satin-flag.js\'s answer on every device, whatever the old key holds and whatever the seam says', () => {
    const devices = [
        { coarse: true, w: 390, h: 844 }, { coarse: true, w: 844, h: 390 }, { coarse: true, w: 320, h: 568 },
        { coarse: true, w: 600, h: 960 }, { coarse: true, w: 744, h: 1133 },
        { coarse: false, w: 390, h: 844 }, { coarse: false, w: 1920, h: 1080 },
    ];
    for (const value of [null, '1', '0', 'true']) {
        for (const legacy of [undefined, true, false, 'true']) {
            store.clear();
            if (value !== null) store.set('myb_satin_calendar', value);
            if (legacy === undefined) delete g.__E2E_LEGACY_DESIGN; else g.__E2E_LEGACY_DESIGN = legacy;
            for (const d of devices) {
                const flag = satinWanted();
                assert.equal(runEarly({ ...d, legacy }), flag, `key ${value}, seam ${legacy}, ${d.coarse ? 'touch' : 'mouse'} ${d.w}×${d.h}: satin-flag.js says ${flag}`);
            }
        }
    }
    delete g.__E2E_LEGACY_DESIGN;
    store.clear();
});

test('a real device — no seam — wears Satin, even one whose old switch was off; only the seam, exactly true, does not', () => {
    store.set('myb_satin_calendar', '0');
    assert.equal(runEarly({ coarse: true, w: 390, h: 844 }), true, 'the key a device that turned it off left behind is not read');
    assert.equal(runEarly({ coarse: true, w: 390, h: 844, legacy: true }), false, 'the browser suite\'s seam');
    store.clear();
});

test('it reads no storage at all, so a private Safari tab cannot throw here', () => {
    assert.doesNotMatch(SOURCE, /localStorage/, 'satin-early.js does not touch storage');
    assert.match(SOURCE, /Reflect.get\(window, '__E2E_LEGACY_DESIGN'\) !== true/, 'the seam, exactly as satin-flag.js reads it');
});

// ── STARTING SATIN BEFORE THE PAGE'S OWN SCRIPT (owner, 10 Dec 2026: "Can we fix this?") ───────────────────────────
// A card page's tag names the page (`data-satin-wait="pay"`); on a Satin device satin-early.js then adds satin-boot.js,
// and asks for its whole module graph first, so Satin is not queued behind the page's own script (on a slow phone it
// waited 13–16 seconds; satin-boot.js says why).

const { BOOT_PAGES, bootPage } = await import('../satin-boot.js');

/**
 * Run satin-early.js on a fake page whose tag carries `wait` (a card page) or `boot` (the Calendar), and return what it
 * added to <head> and the classes it put on <html>.
 * @param {string|null} wait  the tag's data-satin-wait, or null for a tag without one
 * @param {string|null} [boot] the tag's data-satin-boot
 * @param {boolean} [legacy] the browser suite's seam asking for the previous design
 */
function runEarlyOnPage(wait, boot = null, legacy = false) {
    /** @type {{ tag: string, attrs: Record<string, string> }[]} */
    const added = [];
    const make = (/** @type {string} */ tag) => {
        /** @type {Record<string, string>} */ const attrs = {};
        const node = { tag, attrs, setAttribute: (/** @type {string} */ k, /** @type {string} */ v) => { attrs[k] = v; } };
        return new Proxy(node, { set: (t, k, v) => { if (k in t) /** @type {any} */ (t)[k] = v; else attrs[String(k)] = v; return true; } });
    };
    const classes = new Set();
    const document = {
        documentElement: { classList: { add: (/** @type {string} */ c) => classes.add(c) } },
        currentScript: { getAttribute: (/** @type {string} */ a) => (a === 'data-satin-wait' ? wait : a === 'data-satin-boot' ? boot : null) },
        createElement: make,
        head: { appendChild: (/** @type {any} */ n) => { added.push({ tag: n.tag, attrs: n.attrs }); } },
    };
    vm.runInNewContext(SOURCE, { window: { localStorage: globalThis.localStorage, ...(legacy ? { __E2E_LEGACY_DESIGN: true } : {}) }, document });
    return Object.assign(added, { classes });
}

/** A module's STATIC import graph, by file name, walked from the source — what loading it fetches before it runs (a
 *  later `import('./…')`, Admin's Tips words, is fetched when it is needed, not at start). @param {string} entry */
function graphOf(entry) {
    const seen = new Set();
    const walk = (/** @type {string} */ file) => {
        const src = readFileSync(new URL(`../${file}`, import.meta.url), 'utf8');
        for (const [, dep] of src.matchAll(/^import\s[^;]*?from\s+'\.\/([^']+)'/gm)) if (!seen.has(dep)) { seen.add(dep); walk(dep); }
    };
    walk(entry);
    return seen;
}
/** The modules a page preloads in its own head. @param {string} html */
const preloadedBy = (html) => new Set([...readFileSync(new URL(`../${html}`, import.meta.url), 'utf8').matchAll(/rel="modulepreload" href="\.\/([^"]+)"/g)].map(m => m[1]));
/** What a page's starter loads: the starter itself is not preloaded (it is the script added), the switch it reads,
 *  and the one dress the page needs — satin-boot.js imports satin-dress-cards.js, satin-boot-calendar.js satin-dress-calendar.js.
 *  @param {'calendar'|'card'} kind */
const bootGraph = (kind) => {
    const dress = kind === 'calendar' ? 'satin-dress-calendar.js' : 'satin-dress-cards.js';
    return new Set(['satin-flag.js', ...graphOf('satin-flag.js'), dress, ...graphOf(dress)]);
};

test('on a Satin device a page that names itself asks for its own starter and its dress, at high priority; otherwise nothing', () => {
    assert.equal(runEarlyOnPage('pay', null, true).length, 0, 'the suite\'s previous design fetches none of it');
    assert.equal(runEarlyOnPage(null, 'calendar', true).length, 0, 'nor on the Calendar');
    store.set('myb_satin_calendar', '0');   // a device that turned the old switch off: Satin, and its starter, all the same
    assert.ok(runEarlyOnPage('pay').length > 0, 'the old key is not read');
    store.clear();
    assert.equal(runEarlyOnPage(null).length, 0, 'a tag that names no page starts nothing');
    for (const [wait, boot, kind, html] of /** @type {const} */ ([['pay', null, 'card', 'paycalc.html'], ['trains', null, 'card', 'trains.html'], [null, 'calendar', 'calendar', 'index.html']])) {
        const added = runEarlyOnPage(wait, boot);
        assert.equal(added.classes.has('satin-wait'), wait !== null, `${html}: only a card page waits behind the sheet; the Calendar has its splash`);
        const script = added.at(-1);
        assert.equal(script?.tag, 'script');
        assert.equal(script?.attrs.type, 'module');
        assert.equal(script?.attrs.src, kind === 'calendar' ? './satin-boot-calendar.js' : './satin-boot.js', `${html}: its own starter, never the other page's dress`);
        assert.equal(script?.attrs.fetchpriority, 'high');
        const pre = added.slice(0, -1);
        for (const p of pre) {
            assert.equal(p.tag, 'link');
            assert.equal(p.attrs.rel, 'modulepreload');
            assert.equal(p.attrs.fetchpriority, 'high', `${p.attrs.href} asked for first`);
        }
        const asked = new Set(pre.map(p => p.attrs.href.replace('./', '')));
        const need = bootGraph(kind), own = preloadedBy(html);
        for (const f of asked) assert.ok(need.has(f), `${html}: ${f} is preloaded but its starter never loads it there`);
        for (const f of need) assert.ok(asked.has(f) || own.has(f), `${html}: its starter loads ${f}, which nobody asks for first — it is fetched last`);
    }
    store.clear();
});

test('bootPage reads the page from the tag, and only a page Satin dresses', () => {
    const doc = (/** @type {string|null} */ v) => /** @type {any} */ ({ querySelector: () => (v === null ? null : { getAttribute: (/** @type {string} */ a) => (a === 'data-satin-wait' ? v : null) }) });
    for (const p of BOOT_PAGES) assert.equal(bootPage(doc(p)), p);
    assert.equal(bootPage(doc('')), null, 'a bare data-satin-wait names nothing');
    assert.equal(bootPage(doc(null)), null);
    assert.equal(bootPage(doc('anything')), null);
    assert.ok(!(/** @type {readonly string[]} */ (BOOT_PAGES)).includes('calendar'), 'the Calendar has its own starter');
});

// EACH STARTER IMPORTS ITS DRESS, NEVER `import()`s IT (the speed audit, 10 Dec 2026). Made an `import()` for one
// unmerged release, the dress waited for the page's own script: Pay's first content came at 1.64s instead of 0.94s, and
// the Calendar's splash outlasted the member's instant copy of their month, which was then never seen. Each starter's
// header has the measurements.
test('each starter imports its own dress statically, never with import(), and never the other page\'s', () => {
    /** The code alone: each starter's header names the other way, to say why not. @param {string} f */
    const code = (f) => readFileSync(new URL(`../${f}`, import.meta.url), 'utf8').replace(/\/\*[\s\S]*?\*\//g, '').replace(/^\s*\/\/.*$/gm, '');
    const card = code('satin-boot.js');
    assert.match(card, /^import \{ startSatinPage \} from '\.\/satin-dress-cards\.js';$/m, 'the card pages\' dress is part of the starter\'s own graph');
    assert.doesNotMatch(card, /import\(/, 'and never fetched with import(), which waits for the page\'s own script');
    assert.doesNotMatch(card, /satin-dress-calendar/, 'nor does it load the Calendar\'s dress');
    const cal = code('satin-boot-calendar.js');
    assert.match(cal, /^import \{ startSatinCalendar \} from '\.\/satin-dress-calendar\.js';$/m, 'the Calendar\'s dress is part of its starter\'s own graph');
    assert.doesNotMatch(cal, /import\(/, 'and never fetched with import(), which hid the instant copy behind the splash');
    assert.doesNotMatch(cal, /satin-dress-(?!calendar)/, 'nor does it load the card pages\' dress');
});

// The page and the name its own app module starts Satin with: one page, one name, or the early start dresses it as
// another page (and the app's own call, finding the guard set, never corrects it).
const WAITING_PAGES = /** @type {const} */ ([['admin.html', 'admin-app.js'], ['settings.html', 'settings-app.js'],
    ['links-selector.html', 'links-selector-app.js'], ['newlink.html', 'newlink-app.js'], ['trains.html', 'trains-app.js'],
    ['paycalc.html', 'paycalc-app.js'], ['operations.html', 'operations-app.js'], ['link-designer.html', 'link-designer-app.js']]);

test('every waiting page names the page its own app module starts Satin as, and the Calendar names itself', () => {
    const cal = readFileSync(new URL('../index.html', import.meta.url), 'utf8');
    assert.match(cal, /<script src="\.\/satin-early\.js" data-satin-boot="calendar"><\/script>/, 'the Calendar starts its dress early, without waiting');
    assert.match(readFileSync(new URL('../calendar-app.js', import.meta.url), 'utf8'), /startSatinCalendar\(\)/, 'and its app module still starts it too, the fallback');
    for (const [html, app] of WAITING_PAGES) {
        const name = readFileSync(new URL(`../${html}`, import.meta.url), 'utf8').match(/<script src="\.\/satin-early\.js" data-satin-wait="([^"]*)"><\/script>/)?.[1];
        const started = readFileSync(new URL(`../${app}`, import.meta.url), 'utf8').match(/startSatinPage\('([^']+)'\)/)?.[1];
        assert.ok(name, `${html} names its page on satin-early.js's tag`);
        assert.equal(name, started, `${html} names "${name}"; ${app} starts Satin as "${started}"`);
    }
});

// FIRST IN THE HEAD (measured, 10 Dec 2026). A classic script holds back the page's first paint until it has arrived,
// and the browser fetches in the order it reads: placed after Pay's 121 module preloads, Pay and the Calendar painted
// at 16 seconds on a slow phone instead of 6 — for everybody, Satin or not. Only the CSP <meta> may come before it,
// because a policy applies only to what follows it.
test('satin-early.js comes before every stylesheet, preload and script on each page that loads it', async () => {
    // The five guides too (the second Satin sweep, 11 Dec 2026): each holds its contents back until satin-dress-guides.js dresses
    // it, which only works if <html> has `satin-early` before the first paint.
    const { GUIDE_PAGES } = await import('../scripts/app-pages.mjs');
    for (const html of ['index.html', ...WAITING_PAGES.map(([h]) => h), ...GUIDE_PAGES.map(g => g.file)]) {
        const src = readFileSync(new URL(`../${html}`, import.meta.url), 'utf8');
        const at = src.indexOf('<script src="./satin-early.js"');
        assert.ok(at > 0, `${html} loads satin-early.js`);
        const csp = src.indexOf('http-equiv="Content-Security-Policy"');
        assert.ok(csp > 0 && csp < at, `${html}: after the CSP <meta>, which governs only what follows it`);
        const first = src.slice(0, at).search(/<link\b|<script\b/);
        assert.equal(first, -1, `${html}: "${src.slice(first, first + 60)}" comes before satin-early.js and delays the first paint`);
    }
});

// ── THE ONE NAME TWO MODULES SHARE WITHOUT IMPORTING EACH OTHER (10 Dec 2026) ──────────────────────────────────────
// perf-reporter.js → markPageDrawn dispatches an event on `document` the first time a page is drawn, and Satin's dress
// (satin-common.js → watch) listens for it to dress once at that moment, before the paint. Satin reads the NAME rather
// than importing perf-reporter.js, because that module imports firebase-client.js and Satin starts before it arrives.
// A name changed on one side only is silent: on a slow phone Pay's payslip title showed once in today's words and the
// page under it moved 24px (CI, 10 Dec 2026).
const drawnEvent = (/** @type {string} */ file) => {
    const m = readFileSync(new URL(`../${file}`, import.meta.url), 'utf8').match(/export const PAGE_DRAWN_EVENT = '([^']+)';/);
    assert.ok(m, `${file} no longer declares PAGE_DRAWN_EVENT as one quoted string — update this test`);
    return m[1];
};

test('the event markPageDrawn dispatches is the one Satin\'s dress listens for', () => {
    assert.equal(drawnEvent('satin-common.js'), drawnEvent('perf-reporter.js'));
});

test('Satin\'s dress does not import perf-reporter.js, which would hold it behind the Firebase download', () => {
    assert.doesNotMatch(readFileSync(new URL('../satin-common.js', import.meta.url), 'utf8'), /from '\.\/perf-reporter\.js'/);
});

// A PAGE BEING LEFT IS NOT DRESSED (the live check, 11 Dec 2026). On a computer at the Pages mirror, mirror-gate.js
// sends the page to moved.html straight after satin-early.js has added the starter; the abandoned document still
// reports a change of state, with no body, and dressing it threw a console error on every visit.
const { startWhenParsed } = await import('../satin-flag.js');
/** A fake document: what startWhenParsed reads, and the listener it leaves. @param {string} readyState @param {object|null} body */
function fakeDoc(readyState, body) {
    /** @type {(() => void)[]} */
    const listeners = [];
    return { readyState, body, listeners, addEventListener: (/** @type {string} */ type, /** @type {() => void} */ fn) => { if (type === 'readystatechange') listeners.push(fn); } };
}

test('a starter runs once the page is parsed, and never on a page being left before it had a body', (t) => {
    const errors = t.mock.method(console, 'error', () => {});
    let runs = 0;
    const start = () => { runs++; };

    const leaving = fakeDoc('loading', null);
    startWhenParsed(/** @type {any} */ (leaving), start);
    assert.equal(runs, 0, 'nothing runs while the page is still loading');
    assert.equal(leaving.listeners.length, 1, 'it waits for the document to change state');
    leaving.listeners[0]();
    assert.equal(runs, 0, 'a page left before it had a body is not dressed');

    const staying = fakeDoc('loading', {});
    startWhenParsed(/** @type {any} */ (staying), start);
    staying.listeners[0]();
    assert.equal(runs, 1, 'a parsed page with a body is dressed');

    startWhenParsed(/** @type {any} */ (fakeDoc('interactive', {})), start);
    assert.equal(runs, 2, 'a page already parsed is dressed at once');

    startWhenParsed(/** @type {any} */ (fakeDoc('complete', {})), () => { throw new Error('boom'); });
    assert.equal(errors.mock.callCount(), 1, 'a starter that throws is reported, not thrown on');
});

test('both starters start through startWhenParsed', () => {
    for (const f of ['satin-boot.js', 'satin-boot-calendar.js']) {
        const src = readFileSync(new URL(`../${f}`, import.meta.url), 'utf8');
        assert.match(src, /startWhenParsed\?\.\(document, /, `${f} starts through startWhenParsed`);
        assert.doesNotMatch(src, /readystatechange/, `${f} keeps no readiness logic of its own`);
    }
});

// SATIN-FLAG.JS WHOLE, NEVER BY NAME (three iPhones, 11 Dec 2026): the starter is added late, so it can come from a newer
// version than the satin-flag.js already loaded. Proved by LINKING each starter against a satin-flag.js from before
// startWhenParsed existed — a named import fails to link exactly as it did on the phones, and this test with it.
test('each starter links against an older satin-flag.js that lacks a helper, and does nothing rather than throw', async () => {
    const { mkdtempSync, writeFileSync, copyFileSync, rmSync } = await import('node:fs');
    const { tmpdir } = await import('node:os');
    const { join } = await import('node:path');
    const { pathToFileURL } = await import('node:url');
    for (const [starter, dress, exported] of [['satin-boot-calendar.js', 'satin-dress-calendar.js', 'startSatinCalendar'], ['satin-boot.js', 'satin-dress-cards.js', 'startSatinPage']]) {
        const dir = mkdtempSync(join(tmpdir(), 'satin-old-'));
        try {
            copyFileSync(new URL(`../${starter}`, import.meta.url), join(dir, starter));
            // satin-flag.js as it was at v28.81: satinWanted, no startWhenParsed.
            writeFileSync(join(dir, 'satin-flag.js'), 'export function satinWanted() { return true; }\n');
            writeFileSync(join(dir, dress), `export function ${exported}() {}\n`);
            await assert.doesNotReject(import(pathToFileURL(join(dir, starter)).href),
                `${starter} must still load beside a satin-flag.js without startWhenParsed`);
        } finally { rmSync(dir, { recursive: true, force: true }); }
    }
});
