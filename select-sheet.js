// @ts-check
/**
 * select-sheet.js — the app's designed replacement for a native `<select>` popup, as date-picker.js is for
 * `<input type="date">`: on Android the native popup is a full-bleed Material sheet the app cannot style.
 *
 * PROGRESSIVE ENHANCEMENT, NOT A REWRITE: the native `<select>` STAYS as the value holder; picking a row sets
 * `select.value` and dispatches `input` + `change` as a user's choice would, so every consumer works untouched.
 * THE OPTIONS ARE READ ON EVERY OPEN, never cached: many lists are built or rebuilt after boot, and a snapshot would
 * silently be the wrong names.
 *
 * ACCESSIBILITY: the select leaves the a11y tree (`aria-hidden`, `tabindex=-1`) and the trigger carries the name, else
 * there are two controls for one value. The sheet is a `createLightbox` dialog of plain `<button>` rows; `aria-current`
 * plus a tick marks the chosen row, never colour alone. No `role="listbox"`.
 *
 * TWO ENTRY POINTS, ONE SHEET: `enhanceSelect` (a real `<select>`, whose trigger takes the page's own field classes)
 * and `openOptionSheet` (the caller holds the value). On a phone it rises from the bottom edge (owner decision), via
 * shared-overlays.css's `.lb-sheet`, with a pointer-only drag handle that closes through the lightbox's own close
 * (sheet-drag.js): nothing is picked. Wider, a dialog.
 *
 * `createLightbox` is INJECTED: `overlay.js` touches `window` at import, and this must load in Node for its tests. The
 * latest one handed in builds the sheet, on its first opening.
 */

import { wireSheetDrag } from './sheet-drag.js';

/** @type {((opts: any) => { open: () => void, close: () => (Promise<void>|void) })|null} */
let _createLightbox = null;

/** @typedef {{ value: string, label: string, meta: string, disabled: boolean }} SheetOption */
/** @typedef {{ label: string, options: SheetOption[] }} SheetGroup */

/**
 * Read a `<select>` into the grouped shape the sheet renders. It only walks the element handed to it, so a fake DOM
 * drives it in Node.
 * `<optgroup>` becomes a titled group; ungrouped options become an untitled one, and the two can sit side by side. An
 * option's `data-meta` becomes its second line.
 * @param {HTMLSelectElement} select
 * @returns {SheetGroup[]}
 */
export function readGroups(select) {
    const groups = /** @type {SheetGroup[]} */ ([]);
    let loose = /** @type {SheetGroup|null} */ (null);
    const opt = (/** @type {HTMLOptionElement} */ o) => ({
        value: String(o.value ?? ''),
        label: String(o.textContent ?? '').trim(),
        meta: String(o.dataset?.meta ?? ''),
        disabled: !!o.disabled,
    });
    // A `hidden` option is one the native list never shows (Admin’s “Choose a name”). A merely DISABLED one is
    // still drawn: the Calendar’s first-run placeholder relies on it.
    const shown = (/** @type {HTMLElement} */ o) => !o.hidden;
    for (const child of Array.from(select.children || [])) {
        const el = /** @type {any} */ (child);
        const tag = String(el.tagName || '').toUpperCase();
        if (tag === 'OPTGROUP') {
            loose = null;
            groups.push({ label: String(el.label ?? ''), options: Array.from(el.children || []).filter(shown).map(opt) });
        } else if (tag === 'OPTION') {
            if (!shown(el)) continue;
            if (!loose) { loose = { label: '', options: [] }; groups.push(loose); }
            loose.options.push(opt(el));
        }
    }
    return groups.filter(g => g.options.length > 0);
}

/**
 * How many of the THINGS a list holds. "No — still deducted" and "Choose a payslip" have no value: they are not payslips.
 * @param {SheetGroup[]} groups @returns {number}
 */
export function countChoices(groups) {
    return groups.reduce((n, g) => n + g.options.filter(o => o.value !== '').length, 0);
}

/**
 * The label the trigger shows: the selected option's text, or a placeholder when the select is empty. Never the raw
 * value, which is an id.
 * @param {HTMLSelectElement} select
 * @param {string} [placeholder]
 * @returns {string}
 */
export function triggerLabel(select, placeholder = 'Choose…') {
    const list = select?.options ? Array.from(select.options) : [];
    const chosen = /** @type {HTMLOptionElement|undefined} */ (list[select.selectedIndex]);
    const text = String(chosen?.textContent ?? '').trim();
    return text || placeholder;
}

/**
 * The LONGEST option label: the trigger's sizing, so its width does not move with the value. By CHARACTER COUNT,
 * deliberately: exact measurement would need redoing on every font load and rebuild, and the `max-width` caps the rest.
 * @param {HTMLSelectElement} select
 * @param {string} [placeholder]
 * @returns {string}
 */
export function widestOptionLabel(select, placeholder = 'Choose…') {
    const list = select?.options ? Array.from(select.options) : [];
    let widest = '';
    for (const o of list) {
        const text = String(/** @type {HTMLOptionElement|undefined} */ (o)?.textContent ?? '').trim();
        if (text.length > widest.length) widest = text;
    }
    // No options yet (they arrive after boot on half these controls): size to the placeholder the face is showing.
    return widest || placeholder;
}

/**
 * Build one option row. `drawName` draws the row's name in the caller's way (Pay's ● as a gold dot); the words stay the
 * option's, so the search and a screen reader read what the native list would.
 * @param {SheetOption} o @param {boolean} current @param {((name: HTMLElement) => void)|undefined} [drawName]
 */
function optionRow(o, current, drawName) {
    const b = document.createElement('button');
    b.type = 'button';
    b.className = current ? 'picker-opt is-current' : 'picker-opt';
    b.dataset.value = o.value;
    if (current) b.setAttribute('aria-current', 'true');
    if (o.disabled) b.disabled = true;
    const text = document.createElement('span');
    text.className = 'picker-opt-text';
    const n = document.createElement('span');
    n.className = 'picker-opt-name';
    n.textContent = o.label;
    drawName?.(n);
    text.appendChild(n);
    if (o.meta) {
        const m = document.createElement('small');
        m.textContent = o.meta;
        text.appendChild(m);
    }
    const tick = document.createElement('span');
    tick.className = 'picker-opt-tick';
    tick.setAttribute('aria-hidden', 'true');
    tick.textContent = current ? '✓' : '';
    b.append(text, tick);
    return b;
}

/** @typedef {{ overlay: HTMLElement, lb: { open: () => void, close: () => (Promise<void>|void) }, title: HTMLElement, sub: HTMLElement, list: HTMLElement, search: HTMLElement, input: HTMLInputElement, panel: HTMLElement }} Sheet */
/** The one sheet every enhanced select on a page shares. Built on first use. @type {Sheet|null} */
let _sheet = null;
/*
 * ── FILTERING A LONG SHEET ── A search box from `SEARCH_FROM` OPTIONS (not groups): a four-row sheet is better without
 * one. **It never takes focus by itself, on any platform**: a phone's keyboard covering the list just opened is worse
 * than the scroll it saves. A letter TYPED goes to it (`walkRows`), which only a real keyboard can do.
 * NOT `guide-search.js`, a ranked search engine: this is a FILTER over a list on screen, a substring, in order ("S.
 * Sil" must match "S. Silva", and a roster stays alphabetical).
 */
const SEARCH_FROM = 16;

/** Lower-case and strip diacritics, so "tóth" and "toth" find each other. */
const fold = (/** @type {string} */ s) =>
    String(s || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().trim();

/** Does a sheet of this many options get a search box? @param {number} count */
export function shouldOfferSearch(count) { return count >= SEARCH_FROM; }

/**
 * What the search box is CALLED to a screen reader. A leading instruction verb is dropped ("Choose a staff member" →
 * "Search staff member"); a noun title is kept; and a title that is not plain words (mostly QUESTIONS)
 * gives just "Search". A caller that can say what the list holds passes `searchLabel` ("Search pay periods").
 * @param {string} title  the sheet's own heading
 * @returns {string}
 */
export function searchLabelFor(title) {
    const t = String(title || '').trim();
    // Only at the START: "Choose" inside a name is part of the name.
    const noun = t.replace(/^(choose|select|pick)\s+(a|an|the)\s+/i, '')
                  .replace(/^(choose|select|pick)\s+/i, '');
    return /^\p{L}[\p{L} '’-]*$/u.test(noun) ? `Search ${noun.toLowerCase()}` : 'Search';
}

/**
 * A row matches if the typed text appears in its label OR its second line, where a grade or a date lives.
 * @param {SheetOption} option @param {string} query
 */
export function optionMatches(option, query) {
    const q = fold(query);
    if (!q) return true;
    return fold(option.label).includes(q) || fold(option.meta).includes(q);
}

/**
 * Filter the grouped shape, dropping groups that keep nothing. No match is an EMPTY list, never the unfiltered one:
 * that lets a reader pick the wrong person from a list they believe is filtered.
 * @param {SheetGroup[]} groups @param {string} query @returns {SheetGroup[]}
 */
export function filterGroups(groups, query) {
    if (!fold(query)) return groups;
    return (groups || [])
        .map(g => ({ ...g, options: (g.options || []).filter(o => optionMatches(o, query)) }))
        .filter(g => g.options.length > 0);
}

/**
 * THE KEYS A LIST ANSWERS TO, as a native one does: ↑ ↓ from the chosen row, Home and End, and a letter: into the search
 * box where there is one, else to the next row that starts with it. Enter and Space are the row's own, a button's.
 * @param {KeyboardEvent} e @param {Sheet} sheet
 */
function walkRows(e, sheet) {
    if (e.ctrlKey || e.metaKey || e.altKey || e.isComposing) return;
    const rows = /** @type {HTMLButtonElement[]} */ (Array.from(sheet.list.querySelectorAll('.picker-opt:not(:disabled)')));
    const typing = document.activeElement === sheet.input;
    const on = rows.findIndex(r => r === document.activeElement);
    const from = on >= 0 || typing ? on : rows.findIndex(r => r.classList.contains('is-current'));
    /** @type {number} */ let to;
    if (e.key === 'ArrowDown') to = Math.min(from + 1, rows.length - 1);
    else if (e.key === 'ArrowUp' && !typing) to = Math.max(from - 1, 0);
    else if (e.key === 'Home' && !typing) to = 0;
    else if (e.key === 'End' && !typing) to = rows.length - 1;
    else if (e.key.length === 1 && e.key !== ' ' && !typing) {
        if (!sheet.search.hidden) { sheet.input.focus(); return; }   // the letter itself then lands in the box
        const starts = (/** @type {HTMLElement} */ r) => fold(r.textContent ?? '').startsWith(fold(e.key));
        const next = rows.findIndex((r, i) => i > from && starts(r));
        to = next >= 0 ? next : rows.findIndex(starts);
    } else return;
    e.preventDefault();
    rows[to]?.focus();
}

function ensureSheet() {
    if (_sheet) return _sheet;
    if (!_createLightbox) return null;   // no factory, no sheet
    const overlay = document.createElement('div');
    overlay.className = 'lb-overlay picker-sheet-overlay lb-sheet';
    overlay.setAttribute('role', 'dialog');
    overlay.setAttribute('aria-modal', 'true');
    overlay.setAttribute('aria-label', 'Choose an option');
    const content = document.createElement('div');
    content.className = 'lb-content picker-sheet';
    // The Search key below sends focus here, so this does not wait for `createLightbox` to add it on the first open.
    content.setAttribute('tabindex', '-1');
    const close = document.createElement('button');
    close.className = 'lb-close';
    close.type = 'button';
    close.setAttribute('aria-label', 'Close');
    close.textContent = '✕';
    const head = document.createElement('div');
    head.className = 'picker-head';
    const title = document.createElement('b');
    const sub = document.createElement('span');
    // The filter's only answer to somebody who cannot see the list shorten: "3 of 45".
    sub.setAttribute('role', 'status');
    head.append(title, sub);
    const search = document.createElement('div');
    search.className = 'picker-search';
    search.hidden = true;
    // `type="search"` for the iOS keyboard's Search key; shared-overlays.css suppresses the OS clear button it brings.
    const input = document.createElement('input');
    input.type = 'search';
    input.className = 'picker-search-input';
    input.autocomplete = 'off';
    input.spellcheck = false;
    input.setAttribute('autocapitalize', 'none');
    input.setAttribute('autocorrect', 'off');
    // THE KEYBOARD'S SEARCH KEY PUTS THE KEYBOARD AWAY. The list filters as you type, so the key can only mean "let me
    // see the matches", which an iPhone's keyboard is covering. Focus goes to the PANEL, so the member stays inside the
    // dialog. Not during IME composition, where Enter commits the characters.
    input.addEventListener('keydown', (e) => {
        if (e.key !== 'Enter' || e.isComposing) return;
        e.preventDefault();
        input.blur();
        content.focus({ preventScroll: true });
    });
    search.appendChild(input);
    const list = document.createElement('div');
    list.className = 'picker-list';
    // ONE sticky block (shared-overlays.css → `.picker-top`): a sheet opened on a row far down (`centreRow`) still says
    // what it is for and how to close it.
    const top = document.createElement('div');
    top.className = 'picker-top';
    // The phone sheet's handle: for a pointer only, so out of the tab order and the accessibility tree.
    const grab = document.createElement('button');
    grab.type = 'button';
    grab.className = 'lb-sheet-grab';
    grab.tabIndex = -1;
    grab.setAttribute('aria-hidden', 'true');
    top.append(grab, close, head, search);
    content.append(top, list);
    overlay.appendChild(content);
    document.body.appendChild(overlay);
    const lb = _createLightbox({ overlay, content, closeBtn: close });
    wireSheetDrag({ handle: grab, panel: content, close: () => lb.close() });
    const sheet = _sheet = { overlay, lb, title, sub, list, search, input, panel: content };
    content.addEventListener('keydown', e => walkRows(e, sheet));
    return sheet;
}

/**
 * Enhance one `<select>`. Returns a `refresh()` that repaints the trigger's face at once, for a caller that has just
 * rebuilt the options itself.
 * `focusOnPick` names the field the member types into NEXT (`openOptionSheet` says why).
 * A CALLER'S OWN FACE (the Pay Calculator's payslip): `face` turns the chosen option's words into what the closed
 * control SHOWS and what it is CALLED after its title. Only the face: the list, the search and the sizer keep the
 * option's own words, so the control's width does not change. `drawName` draws each row's name in the sheet.
 * `things` says what the list counts (`['person', 'people']`): "45 people", where "45 options" told nobody anything.
 * @param {HTMLSelectElement|null} select
 * @param {{ title?: string, subtitle?: string, things?: [string, string], placeholder?: string, searchLabel?: string,
 *           face?: (label: string) => { shown: string, spoken: string },
 *           drawName?: (name: HTMLElement) => void,
 *           focusOnPick?: (value: string) => (HTMLElement|null|undefined),
 *           createLightbox?: (opts: any) => { open: () => void, close: () => (Promise<void>|void) } }} [opts]
 */
export function enhanceSelect(select, opts = {}) {
    if (opts.createLightbox) _createLightbox = opts.createLightbox;
    if (!select || select.dataset.sheetEnhanced) return () => {};

    // ── A HIDDEN SELECT IS A VALUE HOLDER, NOT A CONTROL ── The trigger inherits nothing but classes, so a hidden
    // select once grew a visible picker that changed the saved member while every other surface stayed on the old one:
    // leave recorded against one person under another's name (owner decision). A page may hide a field and reveal it
    // later, so the trigger MIRRORS the select's hidden state, now and on every change. `select-sheet-parity.test.mjs`
    // refuses a hidden select in an `initSelectSheets` list.
    select.dataset.sheetEnhanced = '1';

    const title = opts.title || 'Choose an option';
    const btn = document.createElement('button');
    btn.type = 'button';
    // The page's OWN field classes: this module owns only the popup.
    btn.className = `${select.className} fieldpick`.trim();
    btn.setAttribute('aria-haspopup', 'dialog');
    if (select.id) btn.id = `${select.id}Trigger`;
    // A `<label for>` still named the select, now out of reach: tapping it focused a control nobody can see, and iOS
    // opened its native wheel over the sheet. Point it at the trigger. (A WRAPPING label finds it first.)
    if (btn.id) {
        for (const label of Array.from(select.labels ?? [])) {
            if (/** @type {HTMLLabelElement} */ (label).htmlFor === select.id) /** @type {HTMLLabelElement} */ (label).htmlFor = btn.id;
        }
    }

    const face = document.createElement('span');
    face.className = 'fieldpick-face';
    // THE SIZER: a `<select>` is as wide as its WIDEST option, but a button sizes to its text, so the control row
    // re-centred under the thumb with each member (owner: consistency is the point). So the button carries a hidden
    // copy of the widest option in the same grid cell. No percentage width: against a shrink-to-fit parent Chromium
    // resolves it as `none`, dropping the `max-width` cap (index.css). The face still ellipsises under the cap.
    const sizer = document.createElement('span');
    sizer.className = 'fieldpick-sizer';
    sizer.setAttribute('aria-hidden', 'true');
    btn.append(face, sizer);

    const paint = () => {
        const label = triggerLabel(select, opts.placeholder);
        const own = opts.face?.(label);
        face.textContent = own ? own.shown : label;
        // Re-measured on every paint: many of these lists are built or rebuilt after boot.
        sizer.textContent = widestOptionLabel(select, opts.placeholder);
        // A title that is a question already ends its sentence, and "?." is read out; any other takes a full stop.
        // Nothing chosen yet, and the placeholder says the title's own words: said once.
        const said = own ? own.spoken : label;
        btn.setAttribute('aria-label', said === title ? title : `${title}${/[.?!:]$/.test(title) ? ' ' : '. '}${said}`);
        btn.disabled = select.disabled || select.options.length === 0;
        // Present exactly when the select is.
        btn.hidden = select.hidden;
    };

    select.parentNode?.insertBefore(btn, select);
    // Out of the layout and out of the a11y tree.
    select.classList.add('fieldpick-native');
    select.tabIndex = -1;
    select.setAttribute('aria-hidden', 'true');
    // A consumer may normalise the value it was given, so the face shows what the select ACTUALLY holds.
    select.addEventListener('change', paint);
    // AND on `input`, the only signal a PROGRAMMATIC selection gives: `option.selected = true` / `selectedIndex = n`
    // mutate no attribute and fire no event, so `_setSelectPeriod` (paycalc-periods.js) and `_setSelectValue`
    // (admin-app.js) dispatch it. MISSING, the trigger keeps the PREVIOUS value's label: the wrong TAX YEAR or the
    // wrong PERSON, silently.
    select.addEventListener('input', paint);
    // AND on any rebuild, disable or hide, which fire no `change`: the face would keep a name no longer in the list, or
    // offer a control the page has switched off. An observer, so no consumer has to remember.
    if (typeof MutationObserver === 'function') {
        new MutationObserver(paint).observe(select, { childList: true, attributes: true, attributeFilter: ['disabled', 'hidden'] });
    }
    paint();

    // The closed box opens on ↓ or ↑, as a native one does.
    btn.addEventListener('keydown', e => { if (e.key === 'ArrowDown' || e.key === 'ArrowUp') { e.preventDefault(); btn.click(); } });
    btn.addEventListener('click', () => {
        openOptionSheet({
            title,
            subtitle: opts.subtitle,
            things: opts.things,
            searchLabel: opts.searchLabel,
            groups: readGroups(select),
            current: select.value,
            // THE FACE MOVES ON THE TAP. The value waits for the sheet's close to land, and a trigger left on the old
            // name for the whole fade reads as laggy. `paint()` then repaints from the select, in case a consumer
            // normalises the value.
            onPreview: value => {
                const chosen = /** @type {HTMLOptionElement|undefined} */ (Array.from(select.options).find(o => /** @type {HTMLOptionElement} */ (o).value === value));
                if (!chosen) return;
                const label = String(chosen.textContent ?? '').trim();
                face.textContent = opts.face ? opts.face(label).shown : label;
            },
            drawName: opts.drawName,
            focusOnPick: opts.focusOnPick,
            onPick: value => {
                // …nor one a rebuild took out from under the open sheet: setting it would leave the control empty.
                if (select.value === value || !Array.from(select.options).some(o => /** @type {HTMLOptionElement} */ (o).value === value)) return;
                select.value = value;
                select.dispatchEvent(new Event('input',  { bubbles: true }));
                select.dispatchEvent(new Event('change', { bubbles: true }));
            },
        });
    });

    return paint;
}

/**
 * Open the shared sheet over arbitrary options and report the pick, for a caller with NO persistent `<select>`.
 * `onPick` fires once the close has LANDED (`createLightbox`'s `close()` promise): a dialog opened before the history
 * echo would race the traversal and pop itself. `onPreview` fires SYNCHRONOUSLY on the tap. A dismissal calls neither.
 * `focusOnPick` returns the field to type into next, focused INSIDE THE TAP: iOS raises its keyboard only for a focus
 * inside the gesture, and `onPick` is long after it. It runs AFTER `close()` begins, which synchronously returns focus
 * to the opener. A throwing callback costs the focus, never the pick.
 * @param {{ title: string, groups: SheetGroup[], current?: string, subtitle?: string, things?: [string, string],
 *           searchLabel?: string, drawName?: (name: HTMLElement) => void,
 *           onPick: (value: string) => void, onPreview?: (value: string) => void,
 *           focusOnPick?: (value: string) => (HTMLElement|null|undefined),
 *           createLightbox?: (opts: any) => { open: () => void, close: () => (Promise<void>|void) } }} opts
 */
export function openOptionSheet(opts) {
    if (opts.createLightbox) _createLightbox = opts.createLightbox;
    const sheet = ensureSheet();
    if (!sheet) return;
    const title = opts.title || 'Choose an option';
    sheet.overlay.setAttribute('aria-label', title);
    sheet.title.textContent = title;
    const groups = opts.groups || [];
    const searchable = shouldOfferSearch(groups.reduce((n, g) => n + g.options.length, 0));
    const [one, many] = opts.things ?? ['option', 'options'];
    const count = countChoices(groups);
    const counted = `${count} ${count === 1 ? one : many}`;

    /** The current row as last painted. @type {any} */
    let currentRow = null;
    /** Paint the list for a query: on open and on every keystroke. */
    const paint = (/** @type {string} */ query) => {
        const shown = filterGroups(groups, query);
        sheet.sub.textContent = query.trim()
            ? `${countChoices(shown)} of ${counted}`
            : (opts.subtitle || counted);
        sheet.list.textContent = '';
        currentRow = null;
        for (const g of shown) {
            const wrap = document.createElement('div');
            wrap.className = 'picker-group';
            if (g.label) {
                wrap.setAttribute('role', 'group');
                wrap.setAttribute('aria-label', g.label);
                const h = document.createElement('div');
                h.className = 'picker-group-label';
                h.setAttribute('aria-hidden', 'true');
                h.textContent = g.label;
                wrap.appendChild(h);
            }
            for (const o of g.options) {
                const row = wrap.appendChild(optionRow(o, o.value === opts.current, opts.drawName));
                if (o.value === opts.current) currentRow = row;
            }
            sheet.list.appendChild(wrap);
        }
        if (!shown.some(g => g.options.length)) {
            const empty = document.createElement('p');
            empty.className = 'picker-empty';
            // DIFFERENT FACTS, so different sentences: a member searching a full roster must not be told it is empty.
            empty.textContent = query.trim()
                ? `No match for \u201C${query.trim()}\u201D.`
                : 'Nothing to choose from yet.';
            sheet.list.appendChild(empty);
        }
    };

    sheet.search.hidden = !searchable;
    // A SHEET WITH A SEARCH BOX OPENS AT THE TOP, AND STAYS THERE. Centred, every keystroke that shortened the list
    // slid the matches DOWN towards the keyboard, which on an iPhone covers whatever is beneath it
    // (`.picker-sheet-overlay--search`).
    sheet.overlay.classList[searchable ? 'add' : 'remove']('picker-sheet-overlay--search');
    sheet.input.value = '';
    sheet.input.placeholder = 'Search\u2026';
    // A placeholder is not a label: it disappears as soon as anything is typed. The name says WHAT is being filtered.
    sheet.input.setAttribute('aria-label', opts.searchLabel || searchLabelFor(title));
    // `oninput`, not addEventListener, so a sheet opened by another control never runs the last one's handler.
    sheet.input.oninput = searchable ? () => paint(sheet.input.value) : null;
    paint('');
    sheet.list.onclick = (/** @type {any} */ ev) => {
        const row = ev.target?.closest?.('.picker-opt[data-value]');
        if (!row || row.disabled) return;
        const value = row.dataset.value;
        // One tap, one pick. The list stays tappable through the fade, and each extra tap would chain another onPick.
        // The next open rebinds this.
        sheet.list.onclick = null;
        opts.onPreview?.(value);
        // A factory whose close() returns nothing (the unit tests' fakes) resolves at once.
        const landed = Promise.resolve(sheet.lb.close());
        // Still inside the tap, and after the close's own focus hand-back (the JSDoc says why both).
        try { opts.focusOnPick?.(value)?.focus(); }
        catch (e) { console.error('[select-sheet] focusOnPick threw:', e); }
        landed.then(() => opts.onPick(value));
    };
    sheet.lb.open();
    centreRow(sheet.panel, currentRow);
}

/**
 * THE CHOSEN ROW IS IN VIEW WHEN THE SHEET OPENS, as a native `<select>` opens on its selected option: centred in the
 * panel. With nothing chosen it opens at the top, because the sheet is SHARED and must not open where the last list was
 * left. Offsets, not `scrollIntoView`: only the panel should move, never the page behind it, and the open's scale-in
 * transform cannot skew them. Called after `open()`, which gives the panel a box to measure.
 * @param {any} panel the sheet's scrolling panel  @param {any} row the current row, or null
 */
function centreRow(panel, row) {
    if (!panel) return;
    panel.scrollTop = 0;
    if (!row || typeof row.offsetTop !== 'number') return;
    // Up to the panel, which `.lb-content`'s `position: relative` makes the rows' offsetParent.
    let y = 0, el = row;
    while (el && el !== panel) { y += el.offsetTop; el = el.offsetParent; }
    if (el !== panel) return;
    // Never under the heading that stays: at 200% zoom the panel is hardly two rows taller than it.
    const head = panel.querySelector?.('.picker-top')?.offsetHeight ?? 0;
    panel.scrollTop = Math.min(y + row.offsetHeight / 2 - panel.clientHeight / 2, y - head - 8);
}

/**
 * Enhance several selects by id. Missing ids are skipped, so one call site can serve several pages. Each id is looked
 * up ONCE: a select built later is skipped in silence, so enhance that one where it is built (Operations'
 * `#acctGradeFilter`). Returns each id's `refresh()`. `face` and `drawName` are enhanceSelect's.
 * @param {Array<{ id: string, title: string, subtitle?: string, things?: [string, string], placeholder?: string, searchLabel?: string,
 *                 face?: (label: string) => { shown: string, spoken: string } }>} specs
 * @param {{ createLightbox?: (opts: any) => { open: () => void, close: () => (Promise<void>|void) },
 *           drawName?: (name: HTMLElement) => void }} [opts]
 */
export function initSelectSheets(specs, opts = {}) {
    if (opts.createLightbox) _createLightbox = opts.createLightbox;
    /** @type {Record<string, () => void>} */
    const refreshers = {};
    for (const spec of specs) {
        const el = /** @type {HTMLSelectElement|null} */ (document.getElementById(spec.id));
        refreshers[spec.id] = enhanceSelect(el, { title: spec.title, subtitle: spec.subtitle, things: spec.things, placeholder: spec.placeholder, searchLabel: spec.searchLabel,
            face: spec.face, drawName: opts.drawName });
    }
    return refreshers;
}
