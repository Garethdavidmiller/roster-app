// @ts-check
// @lane unit
/**
 * mirror-gate.test.mjs — who the GitHub Pages mirror sends to `moved.html`, where that page's button goes, and the one
 * way through (Pay Calculator figures saved at the mirror). mirror-gate.js is a CLASSIC script, so the whole file is
 * run as the browser runs it, against a fake page, and what it did to the address is read back.
 *
 * The browser end — a real computer landing on the real page — is e2e/mirror-gate.spec.js.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';
import { DEVICE_KEYS } from '../paycalc-migrations.js';
import { MAIN_ADDRESS } from '../mirror-move-words.js';
import { OLD_PAY_SAVED } from '../storage-keys.js';

const SOURCE = readFileSync(new URL('../mirror-gate.js', import.meta.url), 'utf8');
const MIRROR = 'garethdavidmiller.github.io';
const MOVED = readFileSync(new URL('../moved.html', import.meta.url), 'utf8');
/** moved.html's phone-step variants, as the script finds them: each element carrying data-device or data-in. */
const VARIANTS = [...MOVED.matchAll(/<(?:strong|span)\b([^>]*\bdata-(?:device|in)="[^"]*"[^>]*)>([^<]*)</g)].map(([, attrs, text]) => ({
    device: /data-device="(\w+)"/.exec(attrs)?.[1] ?? null, where: /data-in="(\w+)"/.exec(attrs)?.[1] ?? null,
    hidden: /\bhidden\b/.test(attrs), text }));

/**
 * Run mirror-gate.js on a fake page. The gate reads no clock (its date test went at v29.75), so no case pins one.
 * `iosStandalone` is iOS's own `navigator.standalone`; `loading` runs it as a page's <head> does, before the body
 * exists, so moved.html is filled only on DOMContentLoaded.
 * @param {{ host?: string, path: string, search?: string, hash?: string, coarse?: boolean, standalone?: boolean,
 *           iosStandalone?: boolean, keys?: string[], paySaved?: boolean|string, storageThrows?: boolean, noMatchMedia?: boolean, loading?: boolean,
 *           ua?: string, touchPoints?: number }} o
 * @returns {{ replaced: string | null, go: string | null, payShown: boolean, deskShown: boolean, phoneShown: boolean, onceShown: boolean,
 *             pay: { first: boolean, ask: boolean, done: boolean },
 *             variants: string[], parsed: () => void }}
 */
function run({ host = MIRROR, path, search = '', hash = '', coarse = false, standalone = false, iosStandalone, keys = [],
    paySaved = false, storageThrows = false, noMatchMedia = false, loading = false, ua, touchPoints }) {
    /** @type {string | null} */ let replaced = null;
    /** @type {string | null} */ let go = null;
    const pay = { hidden: true };
    const desk = { hidden: false };   // the markup's default: the computer's steps
    const phone = { hidden: true };
    const ask = { hidden: false }, done = { hidden: true }, once = { hidden: true };
    const body = { className: 'mirror-moved-page' };
    const variants = VARIANTS.map(v => ({ ...v, getAttribute: (/** @type {string} */ a) => a === 'data-device' ? v.device : v.where }));
    const location = { hostname: host, pathname: path, search, hash, replace: (/** @type {string} */ u) => { replaced = u; } };
    const storage = storageThrows
        ? { get length() { throw new Error('SecurityError'); }, key: () => { throw new Error('SecurityError'); } }
        : { length: keys.length, key: (/** @type {number} */ i) => keys[i] ?? null,
            getItem: (/** @type {string} */ k) => (paySaved && k === OLD_PAY_SAVED ? (paySaved === true ? '1' : paySaved) : null) };
    const win = {
        location, navigator: { ...(iosStandalone === undefined ? {} : { standalone: iosStandalone }), ...(ua ? { userAgent: ua } : {}),
            ...(touchPoints === undefined ? {} : { maxTouchPoints: touchPoints }) },
        localStorage: storage,
        matchMedia: noMatchMedia ? undefined : (/** @type {string} */ q) => ({
            matches: (q === '(pointer: coarse)' && coarse) || (q === '(display-mode: standalone)' && standalone) }),
    };
    /** @type {(() => void)[]} */ const onParsed = [];
    const document = {
        readyState: loading ? 'loading' : 'complete',
        addEventListener: (/** @type {string} */ type, /** @type {() => void} */ fn) => { if (type === 'DOMContentLoaded') onParsed.push(fn); },
        getElementById: (/** @type {string} */ id) => id === 'mmGo' ? { setAttribute: (/** @type {string} */ a, /** @type {string} */ v) => { if (a === 'href') go = v; } }
            : id === 'mmPay' ? pay : id === 'mmDesk' ? desk : id === 'mmPhone' ? phone
            : id === 'mmPayAsk' ? ask : id === 'mmPayDone' ? done : id === 'mmOnce' ? once : null,
        body,
        querySelectorAll: () => variants,
    };
    vm.runInNewContext(SOURCE, { window: win, document, URLSearchParams });
    return { replaced, get go() { return go; }, get payShown() { return !pay.hidden; }, get deskShown() { return !desk.hidden; },
        get phoneShown() { return !phone.hidden; }, get onceShown() { return !once.hidden; },
        get pay() { return { first: / mm-pay-first$/.test(body.className), ask: !ask.hidden, done: !done.hidden }; },
        get variants() { return variants.filter(v => !v.hidden).map(v => v.text); },
        parsed: () => onParsed.forEach(fn => fn()) };
}

test('its copies are the originals: the main address, the device-only Pay keys, and the note that a copy was made', () => {
    // Run, not read: the fake page answers `getItem` for the key old-address.js writes and for no other.
    const moved = (/** @type {object} */ o) => run({ path: '/roster-app/moved.html', ...o });
    assert.equal(moved({}).go, `${MAIN_ADDRESS.href}?from=old`, 'mirror-move-words.js → MAIN_ADDRESS');
    assert.equal(moved({ keys: ['myb_pc_x'], paySaved: true }).pay.done, true, 'storage-keys.js → OLD_PAY_SAVED');
    assert.equal(moved({ keys: ['myb_pc_x'] }).payShown, true, 'premise: a Pay figure is noticed');
    for (const key of DEVICE_KEYS) assert.equal(moved({ keys: [key] }).payShown, false, `${key} is the device's own flag, not a Pay figure`);
    // …and no other: a figure's own key among them would be left behind unsaid.
    const listed = [...SOURCE.matchAll(/'(myb_pc_\w+)'/g)].map(m => m[1]).sort();
    assert.deepEqual(listed, [...DEVICE_KEYS].sort(), 'paycalc-migrations.js → DEVICE_KEYS, every key and no other');
});

// The owner's date was 31 December 2026 (26 Dec 2026), and the address answers until the owner turns Pages off. From 1 January both pages went on saying it
// "closes on Thursday 31 December", and to save pay figures "by" a day that had gone: so neither names a day.
test('the old address is said to be closing, the same way on both pages, and by no day', () => {
    const read = (/** @type {string} */ f) => readFileSync(new URL(`../${f}`, import.meta.url), 'utf8').replace(/<!--[\s\S]*?-->/g, '').replace(/^\s*(?:\*|\/\/).*$/gm, '').replaceAll('&nbsp;', ' ').replace(/<[^>]*>/g, '');
    for (const f of ['moved.html', 'install-notice.js']) {
        assert.match(read(f), /is closing(?::| and|,) (?:it )?could stop working any day/, f);
        assert.doesNotMatch(read(f), /\b\d{1,2} (?:December|January|February)\b/, `${f} names a day`);
    }
    assert.match(readFileSync(new URL('../docs/MAINTENANCE_CALENDAR.md', import.meta.url), 'utf8'), /\*\*Turn GitHub Pages off\*\*/);
});

test('a computer at the mirror is sent to moved.html, carrying the page, its query and its hash', () => {
    assert.equal(run({ path: '/roster-app/' }).replaced, './moved.html?p=');
    assert.equal(run({ path: '/roster-app/index.html' }).replaced, './moved.html?p=');
    assert.equal(run({ path: '/roster-app/settings.html' }).replaced, './moved.html?p=settings.html');
    assert.equal(run({ path: '/roster-app/paycalc.html', search: '?payday=2026-12-11', hash: '#x' }).replaced,
        './moved.html?p=paycalc.html&q=payday%3D2026-12-11&h=x');
    assert.equal(run({ path: '/roster-app/fip-guide.html' }).replaced, './moved.html?p=fip-guide.html');
});

// Its standalone read is display-mode.js's (a classic script cannot import it): the media query, then iOS's own flag,
// which only `true` sets. Asked of a device with no coarse pointer, where it alone decides between the two lists.
test('its standalone read is display-mode.js\'s: the media query, then iOS\'s own flag', () => {
    const shown = (/** @type {object} */ o) => { const r = run({ path: '/roster-app/moved.html', ...o }); return [r.deskShown, r.phoneShown]; };
    assert.deepEqual(shown({ standalone: true }), [false, true], 'the media query');
    assert.deepEqual(shown({ iosStandalone: true }), [false, true], 'iOS\'s flag, where the media query says no');
    assert.deepEqual(shown({ iosStandalone: false }), [true, false], 'a Safari tab on a Mac');
    assert.deepEqual(shown({ iosStandalone: /** @type {any} */ ('true') }), [true, false], 'only `true` itself is the flag');
});

test('in a page\'s head, before the body is parsed, moved.html is filled once the page is', () => {
    const r = run({ path: '/roster-app/moved.html', search: '?p=settings.html', keys: ['myb_pc_x'], coarse: true, loading: true });
    assert.deepEqual([r.go, r.payShown, r.deskShown], [null, false, true], 'nothing to fill yet: the markup\'s defaults stand');
    r.parsed();
    assert.deepEqual([r.go, r.payShown, r.deskShown, r.phoneShown], ['https://myb-roster.web.app/settings.html?from=old-pay', true, false, true]);
});

test('every device at the mirror is sent to moved.html, whatever its clock reads — never the main address', () => {
    assert.equal(run({ path: '/roster-app/settings.html', coarse: true }).replaced, './moved.html?p=settings.html', 'a phone or tablet');
    assert.equal(run({ path: '/roster-app/', standalone: true, coarse: true }).replaced, './moved.html?p=', 'the home-screen app');
    assert.equal(run({ path: '/roster-app/index.html', standalone: true }).replaced, './moved.html?p=', 'the installed app on a computer');
    assert.equal(run({ path: '/roster-app/settings.html', noMatchMedia: true }).replaced, './moved.html?p=settings.html', 'pointer unknown');
    assert.equal(run({ path: '/roster-app/settings.html' }).replaced, './moved.html?p=settings.html', 'a computer');
    assert.equal(run({ host: 'myb-roster.web.app', path: '/settings.html', coarse: true }).replaced, null, 'the main address');
    assert.equal(run({ host: 'localhost', path: '/settings.html', coarse: true }).replaced, null);
    assert.equal(run({ host: 'github.io.example.com', path: '/settings.html' }).replaced, null, 'the mirror is a host ENDING in github.io');
    // A device whose clock is wrong (before the closing) is sent too: the gate asks the address, never the date.
    assert.doesNotMatch(SOURCE.replace(/\/\*[\s\S]*?\*\/|\/\/.*$/gm, ''), /\bDate\b/, 'mirror-gate.js reads no clock');
});

test('a phone holding Pay figures still has the one way through, and moved.html offers it', () => {
    const figures = ['myb_pc_hours_2026-12-11'];
    assert.equal(run({ path: '/roster-app/paycalc.html', search: '?keep=pay', keys: figures, coarse: true }).replaced, null);
    assert.equal(run({ path: '/roster-app/paycalc.html', search: '?keep=pay', keys: figures, standalone: true, coarse: true }).replaced, null, 'the installed app');
    assert.notEqual(run({ path: '/roster-app/paycalc.html', search: '?keep=pay', coarse: true }).replaced, null, 'not without figures');
    const moved = run({ path: '/roster-app/moved.html', search: '?p=paycalc.html', keys: figures, coarse: true });
    assert.equal(moved.replaced, null, 'a phone stays on moved.html');
    assert.equal(moved.payShown, true);
    assert.equal(moved.go, 'https://myb-roster.web.app/paycalc.html?from=old-pay');
});

test('moved.html shows a computer the bookmark steps, and a phone, a tablet or the installed app the phone steps', () => {
    const deskSees = run({ path: '/roster-app/moved.html' });
    assert.deepEqual([deskSees.deskShown, deskSees.phoneShown], [true, false], 'a computer');
    for (const [what, o] of /** @type {const} */ ([['a phone', { coarse: true }], ['the installed app', { standalone: true, coarse: true }],
        ['the installed app on a computer', { standalone: true }], ['pointer unknown', { noMatchMedia: true }]])) {
        const r = run({ path: '/roster-app/moved.html', ...o });
        assert.equal(r.replaced, null, `${what}: stays`);
        assert.deepEqual([r.deskShown, r.phoneShown], [false, true], what);
    }
    // The markup's own default, for the page before any script runs: the computer's list shown, the phone's hidden.
    const html = readFileSync(new URL('../moved.html', import.meta.url), 'utf8');
    assert.match(html, /<div class="mm-how" id="mmDesk">\s*<h2 class="mm-steps-head">Then update your bookmark<\/h2>/);
    assert.match(html, /<div class="mm-how" id="mmPhone" hidden>\s*<h2 class="mm-steps-head">Then set it up on your phone<\/h2>/);
    const phoneList = html.slice(html.indexOf('id="mmPhone"'), html.indexOf('</div>', html.indexOf('id="mmPhone"')));
    assert.deepEqual([...phoneList.matchAll(/<strong class="mm-step-title">([^<]+)<\/strong>/g)].map(m => m[1]),
        ['Tap “Open the new address”', 'Open it and sign in', 'Turn notifications on', 'Delete the old app'],
        'the steps every phone shares (the second is in VARIANTS, below)');
    assert.doesNotMatch(html, /nothing changes yet|on a computer\./, 'nothing that is false from Friday');
});

test('the one way through: the Pay page asked for with keep=pay, by a browser holding figures here', () => {
    const figures = ['myb_pc_hours_2026-12-11'];
    assert.equal(run({ path: '/roster-app/paycalc.html', search: '?keep=pay', keys: figures }).replaced, null);
    assert.equal(run({ path: '/roster-app/paycalc.html', search: '?a=1&keep=pay', keys: figures }).replaced, null);
    // Not without figures, not on another page, not with a look-alike parameter.
    assert.notEqual(run({ path: '/roster-app/paycalc.html', search: '?keep=pay' }).replaced, null);
    assert.notEqual(run({ path: '/roster-app/paycalc.html', search: '?keep=pay', keys: [...DEVICE_KEYS] }).replaced, null,
        'the device\'s own flags are not figures');
    // …and nor is anything else the app keeps here: only the Pay Calculator's own keys are figures to move.
    assert.notEqual(run({ path: '/roster-app/paycalc.html', search: '?keep=pay', keys: ['myb_notif_prompt_done', 'satin', ''] }).replaced, null,
        'a browser holding no Pay key was let through to the closed address');
    assert.notEqual(run({ path: '/roster-app/settings.html', search: '?keep=pay', keys: figures }).replaced, null);
    assert.notEqual(run({ path: '/roster-app/paycalc.html', search: '?keep=payx', keys: figures }).replaced, null);
    assert.notEqual(run({ path: '/roster-app/paycalc.html', search: '?keep=pay', storageThrows: true }).replaced, null,
        'storage that cannot be read holds nothing to move');
});

test('moved.html points its button at the same page at the main address, and shows the Pay box only to a browser with figures', () => {
    const plain = run({ path: '/roster-app/moved.html', search: '?p=settings.html' });
    assert.equal(plain.replaced, null);
    assert.equal(plain.go, 'https://myb-roster.web.app/settings.html?from=old');
    assert.equal(plain.payShown, false);
    assert.equal(plain.pay.first, false);
    const pay = run({ path: '/roster-app/moved.html', search: '?p=paycalc.html&q=payday%3D2026-12-11&h=x', keys: ['myb_pc_x'] });
    assert.equal(pay.go, 'https://myb-roster.web.app/paycalc.html?payday=2026-12-11&from=old-pay#x');
    assert.equal(pay.payShown, true);
    assert.deepEqual(pay.pay, { first: true, ask: true, done: false }, 'figures only here: saving them is the main button');
    assert.equal(run({ path: '/roster-app/moved.html' }).go, 'https://myb-roster.web.app/?from=old');
    // A guide bookmarked after the menu opened it already says `from`: both go on, and guide-back.js reads each.
    assert.equal(run({ path: '/roster-app/moved.html', search: '?p=railcard-guide.html&q=from%3Dadmin.html' }).go,
        'https://myb-roster.web.app/railcard-guide.html?from=admin.html&from=old');
    // A copy made there: it says where to restore it, the way on is the main button again, and the app is not told.
    const saved = run({ path: '/roster-app/moved.html', keys: ['myb_pc_x'], paySaved: true });
    assert.equal(saved.go, 'https://myb-roster.web.app/?from=old');
    assert.equal(saved.payShown, true);
    assert.deepEqual(saved.pay, { first: false, ask: false, done: true });
    // A download only started: asked whether there is a copy, and the app goes on reminding (old-address.js).
    const begun = run({ path: '/roster-app/moved.html', keys: ['myb_pc_x'], paySaved: 'started' });
    assert.equal(begun.go, 'https://myb-roster.web.app/?from=old-pay');
    assert.deepEqual(begun.pay, { first: false, ask: false, done: true });
    // “This page isn’t the app” is a phone's: a computer has a bookmark to change instead.
    assert.equal(run({ path: '/roster-app/moved.html', coarse: true }).onceShown, true);
    assert.equal(run({ path: '/roster-app/moved.html' }).onceShown, false);
});

// The owner's report, 21 Dec 2026: the installed app on Android opened the new address in its own viewer, with no
// address bar, so it could not be added to the home screen. There the button opens the browser it came from.
test('the installed app on Android: the button opens the new address in its browser, with the page as its fallback', () => {
    const CHROME = 'Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Mobile Safari/537.36';
    const app = run({ path: '/roster-app/moved.html', search: '?p=settings.html&h=huddle', standalone: true, coarse: true, ua: CHROME });
    assert.equal(app.go, 'intent://myb-roster.web.app/settings.html?from=old#Intent;scheme=https;package=com.android.chrome;'
        + 'S.browser_fallback_url=' + encodeURIComponent('https://myb-roster.web.app/settings.html?from=old') + ';end');
    assert.ok(app.variants.some(t => /no address bar, open Safari or Chrome yourself/.test(t)), 'its step says what to do if the browser does not appear');
    const samsung = CHROME.replace('Chrome/131.0.0.0 Mobile', 'SamsungBrowser/27.0 Chrome/131.0.0.0 Mobile');
    assert.match(run({ path: '/roster-app/moved.html', standalone: true, coarse: true, ua: samsung }).go ?? '', /;package=com\.sec\.android\.app\.sbrowser;/);
    // Edge and Firefox install the app too, and each must be handed back to ITSELF: Chrome's name opens nothing
    // on a phone without Chrome but the fallback page, in the same viewer the button is there to leave.
    const edge = CHROME.replace('Mobile Safari/537.36', 'Mobile Safari/537.36 EdgA/131.0.0.0');
    assert.match(run({ path: '/roster-app/moved.html', standalone: true, coarse: true, ua: edge }).go ?? '', /;package=com\.microsoft\.emmx;/);
    const firefox = 'Mozilla/5.0 (Android 14; Mobile; rv:133.0) Gecko/133.0 Firefox/133.0';
    assert.match(run({ path: '/roster-app/moved.html', standalone: true, coarse: true, ua: firefox }).go ?? '', /;package=org\.mozilla\.firefox;/);
    // Only there: the same phone in a browser tab, and the installed app on an iPhone, keep the plain address.
    for (const [what, o] of /** @type {const} */ ([['Android in a browser tab', { coarse: true, ua: CHROME }],
        ['the iPhone app', { coarse: true, iosStandalone: true, ua: 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X)' }]])) {
        const r = run({ path: '/roster-app/moved.html', search: '?p=settings.html', ...o });
        assert.equal(r.go, 'https://myb-roster.web.app/settings.html?from=old', what);
        assert.equal(r.variants.some(t => /no address bar/.test(t)), what === 'the iPhone app', what);
    }
});

// "For dummies" (owner, 21 Dec 2026): one wording of each step, the phone's own.
test('moved.html shows each phone only its own steps, and where it cannot tell, both', () => {
    const at = (/** @type {object} */ o) => run({ path: '/roster-app/moved.html', coarse: true, ...o }).variants;
    const ANDROID = 'Mozilla/5.0 (Linux; Android 14) Chrome/131.0.0.0 Mobile Safari/537.36';
    const IPHONE = 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) Mobile/15E148 Safari/604.1';
    assert.deepEqual(at({ ua: ANDROID }), ['It opens in this browser. Stay there for step 2.', 'Tap ⋮, then Install and create shortcut', '⋮ is the browser’s menu, at the top right in Chrome (in Samsung Internet it is ≡, at the bottom). Another browser, or an older Chrome, says Add to Home screen. Then tap Install.']);
    assert.deepEqual(at({ ua: IPHONE }).slice(1, 2), ['Tap Share, then Add to Home Screen']);
    assert.deepEqual(at({ ua: 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) Safari/605.1.15' }).slice(1, 2), ['Add it to your home screen'],
        'a Mac with no touch is not an iPad');
    assert.deepEqual(at({}).slice(1, 2), ['Add it to your home screen'], 'no user agent: both phones named');
    // An iPad asks for the desktop site by default, so it SAYS it is a Mac; its touch screen is what tells them apart.
    assert.deepEqual(at({ ua: 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) Safari/605.1.15', touchPoints: 5 }).slice(1, 2),
        ['Tap Share, then Add to Home Screen'], 'an iPad was given the both-phones wording');
    // What the page shows with no script is a whole set too: the browser's first step and the both-phones second.
    assert.deepEqual(VARIANTS.filter(v => !v.hidden).map(v => `${v.device ?? ''}${v.where ?? ''}`), ['browser', 'other', 'other']);
});

test('only a plain file name is carried: nothing in the address steers the button off the main address', () => {
    for (const p of ['//evil.example/x.html', 'https://evil.example/', '../x.html', 'a/b.html', 'x.html?y', 'moved.html', 'index.html']) {
        const r = run({ path: '/roster-app/moved.html', search: '?p=' + encodeURIComponent(p) });
        assert.equal(r.go, 'https://myb-roster.web.app/?from=old', p);
    }
});

test('moved.html sends anyone it is not for back to the page they asked for, at the address they are on', () => {
    assert.equal(run({ host: 'myb-roster.web.app', path: '/moved.html', search: '?p=settings.html&h=x' }).replaced, './settings.html#x');
    assert.equal(run({ host: 'localhost', path: '/moved.html', search: '?p=paycalc.html&q=a%3D1', coarse: true }).replaced, './paycalc.html?a=1');
    assert.equal(run({ host: 'myb-roster.web.app', path: '/moved.html', standalone: true }).replaced, './', 'the installed app at the main address');
});

test('every page the app serves loads the gate in its head, before any stylesheet or module', async () => {
    const { APP_PAGES, GUIDE_PAGES, NOTICE_PAGES } = await import('../scripts/app-pages.mjs');
    assert.ok(APP_PAGES.length > 0 && GUIDE_PAGES.length > 0 && NOTICE_PAGES.length > 0, 'premise: each kind of page is listed');
    for (const { file } of [...APP_PAGES, ...GUIDE_PAGES, ...NOTICE_PAGES]) {
        const html = readFileSync(new URL('../' + file, import.meta.url), 'utf8');
        assert.ok(html.includes('</head>'), `${file}: premise — a head to read`);
        // Read without its HTML comments (test audit, 22 Dec 2026): a gate that had been commented out of a page
        // was still found, as text, and the page counted as gated.
        const head = html.slice(0, html.indexOf('</head>')).replace(/<!--[\s\S]*?-->/g, '');
        const at = head.indexOf('<script src="./mirror-gate.js"></script>');
        assert.ok(at > 0, `${file}: loads mirror-gate.js in its head`);
        const firstCss = head.indexOf('rel="stylesheet"');
        const firstModule = head.search(/<script type="module"|rel="modulepreload"/);
        assert.ok(firstCss === -1 || at < firstCss, `${file}: the gate comes before the first stylesheet`);
        assert.ok(firstModule === -1 || at < firstModule, `${file}: the gate comes before the first module`);
    }
});
