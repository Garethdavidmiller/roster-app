// @ts-check
// @lane unit
/**
 * print-notice.test.mjs — the print key on a page that prints a note (print-notice.js). What it must never do: open a
 * print preview of a note on Admin, Settings or Operations; say anything the printed note does not; open twice for one
 * held key; or touch a page that has no note (and so prints itself).
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { isPrintKey, noticeWords, refusePrintKey } from '../print-notice.js';

/** A minimal document holding one page's note, from the page's own markup. @param {string} html */
function fakeDoc(html) {
    const block = html.match(/<section class="print-notice"[\s\S]*?<\/section>/)?.[0] ?? '';
    const text = (/** @type {string} */ cls) => {
        const m = block.match(new RegExp(`<[a-z]+ class="${cls}[^"]*"[^>]*>([\\s\\S]*?)</(?:p|span)>`));
        return m ? m[1].replace(/<[^>]+>/g, '') : null;
    };
    const el = (/** @type {string} */ cls) => {
        const t = text(cls);
        if (t === null) return null;
        const full = block.match(new RegExp(`class="(${cls}[^"]*)"`))?.[1] ?? cls;
        return { textContent: t, classList: { contains: (/** @type {string} */ c) => full.split(' ').includes(c) } };
    };
    const notice = block ? { querySelector: (/** @type {string} */ s) => el(s.slice(1)) } : null;
    return {
        documentElement: { dataset: /** @type {Record<string, string>} */ ({}) },
        querySelector: (/** @type {string} */ s) => (s === '.print-notice' ? notice : null),
    };
}
const page = (/** @type {string} */ f) => readFileSync(new URL(`../${f}`, import.meta.url), 'utf8');
/** A window that records its keydown listener. */
function fakeWin() {
    /** @type {((e: any) => void)[]} */ const keys = [];
    return { keys, assigned: /** @type {string[]} */ ([]),
        addEventListener: (/** @type {string} */ t, /** @type {any} */ fn) => { if (t === 'keydown') keys.push(fn); },
        location: { assign(/** @type {string} */ u) { this.parent.assigned.push(u); }, parent: /** @type {any} */ (null) } };
}
const press = (/** @type {any} */ win, /** @type {object} */ k) => {
    let prevented = false;
    for (const fn of win.keys) fn({ key: 'p', ctrlKey: false, metaKey: false, shiftKey: false, altKey: false, ...k, preventDefault: () => { prevented = true; } });
    return prevented;
};

test('the print key is Ctrl+P or ⌘P, upper or lower case, never with Shift or Alt', () => {
    assert.equal(isPrintKey({ key: 'p', ctrlKey: true, metaKey: false, shiftKey: false, altKey: false }), true);
    assert.equal(isPrintKey({ key: 'P', ctrlKey: false, metaKey: true, shiftKey: false, altKey: false }), true, 'Caps Lock on a Mac');
    assert.equal(isPrintKey({ key: 'p', ctrlKey: false, metaKey: false, shiftKey: false, altKey: false }), false, 'a typed p');
    assert.equal(isPrintKey({ key: 'p', ctrlKey: true, metaKey: false, shiftKey: true, altKey: false }), false, 'the system print dialog is the browser\'s');
    assert.equal(isPrintKey({ key: 'p', ctrlKey: true, metaKey: false, shiftKey: false, altKey: true }), false);
});

test('each of the three pages says, in the dialog, exactly what its printed note says', () => {
    for (const [file, name, calendar] of /** @type {const} */ ([['admin.html', 'Admin', true], ['settings.html', 'Settings', false], ['operations.html', 'Operations', false]])) {
        const said = noticeWords(/** @type {any} */ (fakeDoc(page(file))));
        assert.ok(said, `${file} carries a .print-notice`);
        assert.equal(said.title, `${name} doesn’t print`);
        assert.match(said.message, /^This is an interactive page\. [A-Z]/, `${file}: the note's own first words`);
        assert.equal(said.toCalendar, calendar, `${file}: only Admin offers the Calendar`);
        assert.ok(calendar ? /open the Calendar/.test(said.message) : /There is nothing here to print\.$/.test(said.message), file);
    }
});

test('the key opens the note once — never the preview — and Admin\'s "Open the Calendar" goes there', async () => {
    const win = fakeWin(); win.location.parent = win;
    /** @type {any[]} */ const asked = [];
    /** @type {(v?: unknown) => void} */ let answer = () => {};
    const doc = fakeDoc(page('admin.html'));
    refusePrintKey({ doc: /** @type {any} */ (doc), win: /** @type {any} */ (win),
        confirmDialog: (o) => { asked.push(o); return new Promise(r => { answer = r; }); } });
    assert.equal(press(win, { ctrlKey: true }), true, 'the preview is prevented');
    assert.equal(press(win, { metaKey: true }), true, 'a second press is prevented too…');
    assert.equal(asked.length, 1, '…and does not open a second dialog');
    assert.equal(asked[0].confirmLabel, 'Open the Calendar');
    asked[0].onConfirm();
    assert.deepEqual(win.assigned, ['./']);
    answer(true); await new Promise(r => setTimeout(r, 0));
    press(win, { ctrlKey: true });
    assert.equal(asked.length, 2, 'once closed, the key opens it again');
    assert.equal(press(win, { key: 'p' }), false, 'a typed p is left alone');
});

test('Settings and Operations answer with OK alone', () => {
    for (const file of ['settings.html', 'operations.html']) {
        const win = fakeWin();
        /** @type {any[]} */ const asked = [];
        refusePrintKey({ doc: /** @type {any} */ (fakeDoc(page(file))), win: /** @type {any} */ (win), confirmDialog: (o) => { asked.push(o); return Promise.resolve(true); } });
        press(win, { ctrlKey: true });
        assert.equal(asked[0].confirmLabel, 'OK', file);
        assert.equal(asked[0].cancelLabel, null, `${file}: a report, with one answer`);
    }
});

test('a page with no note prints itself, and a second call adds no second listener', () => {
    const none = fakeWin();
    refusePrintKey({ doc: /** @type {any} */ (fakeDoc('<main></main>')), win: /** @type {any} */ (none), confirmDialog: () => Promise.resolve(true) });
    assert.equal(none.keys.length, 0, 'nothing is listened for where nothing is refused');
    const win = fakeWin();
    const doc = fakeDoc(page('operations.html'));
    const deps = { doc: /** @type {any} */ (doc), win: /** @type {any} */ (win), confirmDialog: () => Promise.resolve(true) };
    refusePrintKey(deps); refusePrintKey(deps);
    assert.equal(win.keys.length, 1, 'Operations runs its start-up again after an in-place sign-in');
});
