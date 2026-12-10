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
const { SATIN_CALENDAR_KEY, satinWanted } = await import('../satin-flag.js');
const SOURCE = readFileSync(new URL('../satin-early.js', import.meta.url), 'utf8');

/**
 * Run satin-early.js on a fake page. @returns {boolean} whether it put the class on <html>
 * @param {{ coarse: boolean, w: number, h: number, storage?: any }} device
 */
function runEarly({ coarse, w, h, storage = globalThis.localStorage }) {
    const classes = new Set();
    const win = {
        localStorage: storage,
        matchMedia: (/** @type {string} */ q) => ({ matches: q === '(pointer: coarse)' && coarse }),
        screen: { width: w, height: h },
    };
    const document = { documentElement: { classList: { add: (/** @type {string} */ c) => classes.add(c) } } };
    vm.runInNewContext(SOURCE, { window: win, document });
    return classes.has('satin-early');
}

test('satin-early.js gives satin-flag.js\'s answer on every device, switch on and off', () => {
    const devices = [
        { coarse: true, w: 390, h: 844 }, { coarse: true, w: 844, h: 390 }, { coarse: true, w: 320, h: 568 },
        { coarse: true, w: 600, h: 960 }, { coarse: true, w: 601, h: 960 }, { coarse: true, w: 744, h: 1133 },
        { coarse: false, w: 390, h: 844 }, { coarse: false, w: 1920, h: 1080 },
    ];
    for (const value of [null, '1', '0', 'true']) {
        store.clear();
        if (value !== null) store.set(SATIN_CALENDAR_KEY, value);
        for (const d of devices) {
            const flag = satinWanted();
            assert.equal(runEarly(d), flag, `switch ${value}, ${d.coarse ? 'touch' : 'mouse'} ${d.w}×${d.h}: satin-flag.js says ${flag}`);
        }
    }
    store.clear();
});

test('storage that throws (a private Safari tab) leaves today\'s splash, and no error', () => {
    const refusing = { getItem: () => { throw new Error('SecurityError'); } };
    assert.equal(runEarly({ coarse: true, w: 390, h: 844, storage: refusing }), false);
});

test('it reads the key satin-flag.js writes', () => {
    assert.match(SOURCE, new RegExp(`getItem\\('${SATIN_CALENDAR_KEY}'\\) === '1'`), 'the switch\'s key, exactly "1"');
});

// ── STARTING SATIN BEFORE THE PAGE'S OWN SCRIPT (owner, 10 Dec 2026: "Can we fix this?") ───────────────────────────
// A card page's tag names the page (`data-satin-wait="pay"`); on a Satin device satin-early.js then adds satin-boot.js,
// and asks for its whole module graph first, so Satin is not queued behind the page's own script (on a slow phone it
// waited 13–16 seconds; satin-boot.js says why).

const { BOOT_PAGES, bootPage } = await import('../satin-boot.js');

/**
 * Run satin-early.js on a fake page whose tag carries `wait`, and return what it added to <head>.
 * @param {string|null} wait  the tag's data-satin-wait, or null for a tag without one
 */
function runEarlyOnPage(wait) {
    /** @type {{ tag: string, attrs: Record<string, string> }[]} */
    const added = [];
    const make = (/** @type {string} */ tag) => {
        /** @type {Record<string, string>} */ const attrs = {};
        const node = { tag, attrs, setAttribute: (/** @type {string} */ k, /** @type {string} */ v) => { attrs[k] = v; } };
        return new Proxy(node, { set: (t, k, v) => { if (k in t) /** @type {any} */ (t)[k] = v; else attrs[String(k)] = v; return true; } });
    };
    const document = {
        documentElement: { classList: { add: () => {} } },
        currentScript: { hasAttribute: (/** @type {string} */ a) => a === 'data-satin-wait' && wait !== null },
        createElement: make,
        head: { appendChild: (/** @type {any} */ n) => { added.push({ tag: n.tag, attrs: n.attrs }); } },
    };
    vm.runInNewContext(SOURCE, { window: { localStorage: globalThis.localStorage }, document });
    return added;
}

/** satin-boot.js's static import graph, by file name, walked from the source. */
function bootGraph() {
    const seen = new Set();
    const walk = (/** @type {string} */ file) => {
        const src = readFileSync(new URL(`../${file}`, import.meta.url), 'utf8');
        for (const [, dep] of src.matchAll(/^import\s[^;]*?from\s+'\.\/([^']+)'/gm)) if (!seen.has(dep)) { seen.add(dep); walk(dep); }
    };
    walk('satin-boot.js');
    return seen;
}

test('on a Satin device a waiting page asks for satin-boot.js and its whole graph, at high priority; otherwise nothing', () => {
    store.clear();
    assert.deepEqual(runEarlyOnPage('pay'), [], 'switch off: a device on today\'s design fetches none of it');
    store.set(SATIN_CALENDAR_KEY, '1');
    assert.deepEqual(runEarlyOnPage(null), [], 'the Calendar\'s tag waits for nothing, and has its own start');
    const added = runEarlyOnPage('pay');
    const boot = added.at(-1);
    assert.equal(boot?.tag, 'script');
    assert.equal(boot?.attrs.type, 'module');
    assert.equal(boot?.attrs.src, './satin-boot.js');
    assert.equal(boot?.attrs.fetchpriority, 'high');
    const pre = added.slice(0, -1);
    for (const p of pre) {
        assert.equal(p.tag, 'link');
        assert.equal(p.attrs.rel, 'modulepreload');
        assert.equal(p.attrs.fetchpriority, 'high', `${p.attrs.href} asked for first`);
    }
    assert.deepEqual(new Set(pre.map(p => p.attrs.href.replace('./', ''))), bootGraph(),
        'satin-early.js preloads exactly satin-boot.js\'s import graph — a file added to it and not here is fetched last');
    store.clear();
});

test('bootPage reads the page from the tag, and only a page Satin dresses', () => {
    const doc = (/** @type {string|null} */ v) => /** @type {any} */ ({ querySelector: () => (v === null ? null : { getAttribute: () => v }) });
    for (const p of BOOT_PAGES) assert.equal(bootPage(doc(p)), p);
    assert.equal(bootPage(doc('')), null, 'a bare data-satin-wait names nothing');
    assert.equal(bootPage(doc('calendar')), null);
    assert.equal(bootPage(doc(null)), null);
});

// The page and the name its own app module starts Satin with: one page, one name, or the early start dresses it as
// another page (and the app's own call, finding the guard set, never corrects it).
const WAITING_PAGES = /** @type {const} */ ([['admin.html', 'admin-app.js'], ['settings.html', 'settings-app.js'],
    ['links-selector.html', 'links-selector-app.js'], ['newlink.html', 'newlink-app.js'], ['trains.html', 'trains-app.js'],
    ['paycalc.html', 'paycalc-app.js'], ['operations.html', 'operations-app.js'], ['link-designer.html', 'link-designer-app.js']]);

test('every waiting page names the page its own app module starts Satin as', () => {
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
test('satin-early.js comes before every stylesheet, preload and script on each page that loads it', () => {
    for (const html of ['index.html', ...WAITING_PAGES.map(([h]) => h)]) {
        const src = readFileSync(new URL(`../${html}`, import.meta.url), 'utf8');
        const at = src.indexOf('<script src="./satin-early.js"');
        assert.ok(at > 0, `${html} loads satin-early.js`);
        const csp = src.indexOf('http-equiv="Content-Security-Policy"');
        assert.ok(csp > 0 && csp < at, `${html}: after the CSP <meta>, which governs only what follows it`);
        const first = src.slice(0, at).search(/<link\b|<script\b/);
        assert.equal(first, -1, `${html}: "${src.slice(first, first + 60)}" comes before satin-early.js and delays the first paint`);
    }
});
