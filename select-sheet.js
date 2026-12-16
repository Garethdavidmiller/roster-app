// @ts-check
/**
 * select-sheet.js — the app's designed replacement for a native `<select>` popup: the argument date-picker.js
 * made for `<input type="date">`, carried across (on Android the native popup is a full-bleed Material sheet
 * the app cannot style, and a ~50-name roster arrives as fifty oversized ungrouped rows).
 *
 * PROGRESSIVE ENHANCEMENT, NOT A REWRITE: the native `<select>` STAYS as the value holder; picking a row sets
 * `select.value` and dispatches `input` + `change` as a user's choice would, so every consumer works
 * untouched.
 *
 * THE OPTIONS ARE READ ON EVERY OPEN, never cached: many lists are built or rebuilt after boot, and a
 * snapshot would silently be the wrong names.
 *
 * ACCESSIBILITY: the select leaves the a11y tree (`aria-hidden`, `tabindex=-1`) and the trigger carries the
 * name (else two controls for one value). The sheet is a `createLightbox` dialog of plain `<button>` rows
 * (Tab, Escape, focus trap, Android Back from the canonical lifecycle); `aria-current` plus a tick marks the
 * chosen row, never colour alone. No `role="listbox"`.
 *
 * It does not restyle the closed control: the trigger takes the page's own field classes.
 *
 * TWO ENTRY POINTS, ONE SHEET: `enhanceSelect` (a real `<select>`) and `openOptionSheet` (the caller holds
 * the value — the Link Designer grid's cell editor), the second lifted out of the first, so there is one
 * dropdown in the app.
 *
 * A LONG SHEET EARNS A FILTER (rules at `SEARCH_FROM`).
 *
 * ON A PHONE THE SHEET RISES FROM THE BOTTOM EDGE (owner, 29 Nov 2026), via shared.css's `.lb-sheet`, with a
 * pointer-only drag handle in `.picker-top` that closes through the lightbox's own close (sheet-drag.js) — a
 * dismissal, nothing picked. Wider, a centred dialog.
 *
 * `createLightbox` is INJECTED (as link-designer-design-header.js does): `overlay.js` touches `window` at
 * import, and this must load in Node for its tests. The first caller's is remembered.
 */

import { wireSheetDrag } from './sheet-drag.js';

/** @type {((opts: any) => { open: () => void, close: () => (Promise<void>|void) })|null} */
let _createLightbox = null;

/** @typedef {{ value: string, label: string, meta: string, disabled: boolean }} SheetOption */
/** @typedef {{ label: string, options: SheetOption[] }} SheetGroup */

/**
 * Read a `<select>` into the grouped shape the sheet renders. Pure with respect to the
 * document — it only walks the element handed to it, so a fake DOM drives it in Node.
 *
 * `<optgroup>` becomes a titled group; ungrouped options become one untitled group, and
 * the two can coexist (the member selects put "—" separators and real names side by side).
 * An option's `data-meta` becomes its second line.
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
    // A `hidden` option is one the native list never shows — Admin's "— Select member —" is
    // `disabled hidden`, a value holder for "nothing chosen yet", not a row to offer. The sheet drew
    // it anyway, as a greyed row above the first grade heading. A merely
    // DISABLED option is still drawn: the calendar's first-run "— Choose your name —" relies on it.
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
 * The label the trigger should show: the selected option's text, or a placeholder when
 * the select is empty. Never the raw value — a value is an id, and this is a face.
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
 * The LONGEST option label — the trigger's sizing, so its width does not move with the value; the same text
 * `triggerLabel` reads. By CHARACTER COUNT, deliberately: exact measurement would need redoing on every font
 * load and rebuild, and one face at one size is close enough; the `max-width` cap catches the rest.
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
    // No options yet (they arrive after boot on half these controls) — the placeholder is what the
    // face is showing, so sizing to it is the honest answer rather than collapsing to nothing.
    return widest || placeholder;
}

/**
 * Build one option row. Mirrors the Link Designer picker's rows so the two read as one control.
 * `drawName`, where a caller gave one, then draws the row's name in its own way (Pay's ● as a gold dot): the words
 * stay the option's, so the search and a screen reader read what the native list would.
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
/** The one sheet every enhanced select on a page shares. Built on first use.
 *  @type {Sheet|null} */
let _sheet = null;
/*
 * ── FILTERING A LONG SHEET ── A search box from `SEARCH_FROM` OPTIONS (not groups): a four-row sheet is
 * better without one, a ~50-name roster worse.
 * **It never takes focus, on any platform**: a keyboard covering the list just opened is worse than the
 * scroll it saves, and branching on `hover`/`pointer` is unreliable on Android (CLAUDE.md). Once tapped, a
 * sheet with a box opens at the top (so matches never slide under the keyboard), and the keyboard's Search
 * key dismisses it — beside the code in `openOptionSheet` and `ensureSheet`.
 * NOT `guide-search.js`, a ranked tokenised search engine: this is a FILTER over a list on screen — a
 * substring, in order, nothing ranked or dropped ("S. Sil" must match "S. Silva", and a roster stays
 * alphabetical).
 */
const SEARCH_FROM = 16;

/** Lower-case and strip diacritics, so "B. Toth" is found by typing "toth" and by "tóth". */
const fold = (/** @type {string} */ s) =>
    String(s || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().trim();

/** Does a sheet of this many options get a search box? @param {number} count */
export function shouldOfferSearch(count) { return count >= SEARCH_FROM; }

/**
 * What the search box is CALLED to a screen reader. `Search ${title}` gave "Search choose a staff member" —
 * present, passing every rule, and not English. So a leading instruction verb is dropped ("Search staff
 * member"); a noun title is kept; and a title that is not plain words (mostly QUESTIONS, or "Line 3 · Mon")
 * gives just "Search" — a caller that can say what the list holds passes `searchLabel` ("Search pay
 * periods").
 * @param {string} title  the sheet's own heading
 * @returns {string}
 */
export function searchLabelFor(title) {
    const t = String(title || '').trim();
    // Only these openers, and only at the START — "Choose" inside a name is part of the name.
    const noun = t.replace(/^(choose|select|pick)\s+(a|an|the)\s+/i, '')
                  .replace(/^(choose|select|pick)\s+/i, '');
    return /^\p{L}[\p{L} '’-]*$/u.test(noun) ? `Search ${noun.toLowerCase()}` : 'Search';
}

/**
 * A row matches if the typed text appears in its label OR its second line. Both, because the
 * meta is where a grade or a date lives and "dispatcher" is a reasonable thing to type.
 * @param {SheetOption} option @param {string} query
 */
export function optionMatches(option, query) {
    const q = fold(query);
    if (!q) return true;
    return fold(option.label).includes(q) || fold(option.meta).includes(q);
}

/**
 * Filter the grouped shape, dropping groups that keep nothing: a heading over no rows reads as a section that
 * failed to draw, when here it means only "nothing here matched". No match is an EMPTY list, never the unfiltered one: falling back to everything
 * reads as a broken search and lets a reader pick the wrong person from a list they believe is filtered.
 * @param {SheetGroup[]} groups @param {string} query @returns {SheetGroup[]}
 */
export function filterGroups(groups, query) {
    if (!fold(query)) return groups;
    return (groups || [])
        .map(g => ({ ...g, options: (g.options || []).filter(o => optionMatches(o, query)) }))
        .filter(g => g.options.length > 0);
}

function ensureSheet() {
    if (_sheet) return _sheet;
    if (!_createLightbox) return null;   // no factory, no sheet — the trigger simply does nothing
    const overlay = document.createElement('div');
    overlay.className = 'lb-overlay picker-sheet-overlay lb-sheet';
    overlay.setAttribute('role', 'dialog');
    overlay.setAttribute('aria-modal', 'true');
    overlay.setAttribute('aria-label', 'Choose an option');
    const content = document.createElement('div');
    content.className = 'lb-content picker-sheet';
    // The panel can hold focus (the Search key below sends it here). `createLightbox` would add this
    // on the first open anyway; stated here so the key never depends on which open came first.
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
    head.append(title, sub);
    const search = document.createElement('div');
    search.className = 'picker-search';
    search.hidden = true;
    // `type="search"` for the iOS keyboard's Search key; the OS clear button it brings with it is
    // suppressed in shared.css, exactly as `.nav-gs-input` already does for the drawer's box.
    const input = document.createElement('input');
    input.type = 'search';
    input.className = 'picker-search-input';
    input.autocomplete = 'off';
    input.spellcheck = false;
    input.setAttribute('autocapitalize', 'none');
    input.setAttribute('autocorrect', 'off');
    // THE KEYBOARD'S SEARCH KEY PUTS THE KEYBOARD AWAY. The list filters
    // as you type, so there is nothing to submit — the key's only useful meaning is "done typing,
    // let me see the matches", and on an iPhone the keyboard is what is covering them. Focus goes to
    // the PANEL, not to nothing: the member stays inside the dialog, and Tab carries on from its top.
    // Not during IME composition, where Enter commits the characters rather than the search.
    input.addEventListener('keydown', (e) => {
        if (e.key !== 'Enter' || e.isComposing) return;
        e.preventDefault();
        input.blur();
        content.focus({ preventScroll: true });
    });
    search.appendChild(input);
    const list = document.createElement('div');
    list.className = 'picker-list';
    // The title, the ✕ and the box are ONE sticky block (shared.css → `.picker-top`): a sheet opened on
    // a row far down the list (`centreRow`) still says what it is for and how to close it.
    const top = document.createElement('div');
    top.className = 'picker-top';
    // The phone sheet's handle (header): for a pointer only, so out of the tab order and the accessibility tree.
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
    _sheet = { overlay, lb, title, sub, list, search, input, panel: content };
    return _sheet;
}

/**
 * Enhance one `<select>`. Returns a `refresh()` the caller can use when it has rebuilt
 * the options itself and wants the trigger's face brought back into step immediately
 * (the `change` listener already covers the ordinary case).
 * `focusOnPick` names the field the member types into NEXT, for a
 * caller whose `change` handler would otherwise focus it — see `openOptionSheet`, which is where
 * the timing that makes it necessary lives.
 * A CALLER'S OWN FACE (the Pay Calculator's payslip, since its move to Satin only, docs/SATIN_ONLY_PLAN.md 2.8): `face`
 * turns the chosen option's whole words into what the closed control SHOWS and what it is CALLED after its title —
 * "Paid 20 Nov 2026" and "Paid 20 Nov 2026, P36" for "● Paid 20 November 2026 · P36". Only the face: the list, the
 * search and the sizer keep the option's own words, so the control is as wide as it always was. `drawName` draws each
 * row's name in the sheet (openOptionSheet). Both are the caller's words, never this module's.
 * @param {HTMLSelectElement|null} select
 * @param {{ title?: string, placeholder?: string, triggerClass?: string, searchLabel?: string,
 *           face?: (label: string) => { shown: string, spoken: string },
 *           drawName?: (name: HTMLElement) => void,
 *           focusOnPick?: (value: string) => (HTMLElement|null|undefined),
 *           createLightbox?: (opts: any) => { open: () => void, close: () => (Promise<void>|void) } }} [opts]
 */
export function enhanceSelect(select, opts = {}) {
    if (opts.createLightbox) _createLightbox = opts.createLightbox;
    if (!select || select.dataset.sheetEnhanced) return () => {};

    // ── A HIDDEN SELECT IS A VALUE HOLDER, NOT A CONTROL ── The trigger inherits nothing but classes, so
    // `hidden` did not carry: Admin's retired `#alMember`/`#sickMember` each grew a visible picker that
    // changed the saved member while every other surface stayed on the old one — leave recorded against one
    // person under another's name (owner, 14 Sep 2026). Refusing outright is wrong (a page may hide a field
    // and reveal it later), so the trigger MIRRORS the select's hidden state, now and on every change.
    // `select-sheet-parity.test.mjs` refuses a hidden select in an `initSelectSheets` list.
    select.dataset.sheetEnhanced = '1';

    const title = opts.title || select.getAttribute('data-sheet-title') || 'Choose an option';
    const btn = document.createElement('button');
    btn.type = 'button';
    // The trigger inherits the page's OWN field classes, so each page keeps its field
    // design and this module owns only the popup.
    btn.className = `${select.className} fieldpick ${opts.triggerClass || ''}`.trim();
    btn.setAttribute('aria-haspopup', 'dialog');
    if (select.id) btn.id = `${select.id}Trigger`;
    // A `<label for>` names the control a tap on it reaches — and it still named the select, which is
    // now aria-hidden and out of reach: tapping "Grade" focused a control nobody can see, and iOS
    // opened its native wheel over the app's sheet. Point it at the trigger, which is the control.
    // (A WRAPPING label needs nothing — its first labelable descendant is the trigger, inserted first.)
    if (btn.id) {
        for (const label of Array.from(select.labels ?? [])) {
            if (/** @type {HTMLLabelElement} */ (label).htmlFor === select.id) /** @type {HTMLLabelElement} */ (label).htmlFor = btn.id;
        }
    }

    const face = document.createElement('span');
    face.className = 'fieldpick-face';
    // THE SIZER: a `<select>` is as wide as its WIDEST option whoever is selected; a button sizes to its
    // text, so the Calendar's name picker changed width per member and the control row re-centred under the
    // thumb (owner: consistency is the point). The button carries a hidden copy of the widest option in the
    // same grid cell, so its intrinsic width is the widest option. No percentage: a percentage against a
    // shrink-to-fit parent is the cyclic case Chromium resolves as `none`, dropping the `max-width` cap
    // (index.css). The face still ellipsises under the cap.
    const sizer = document.createElement('span');
    sizer.className = 'fieldpick-sizer';
    sizer.setAttribute('aria-hidden', 'true');
    btn.append(face, sizer);

    const paint = () => {
        const label = triggerLabel(select, opts.placeholder);
        const own = opts.face?.(label);
        face.textContent = own ? own.shown : label;
        // Re-measured on every paint, not once: half these selects are populated after boot and
        // several are rebuilt, so a width taken at enhancement time would be the width of a list
        // that no longer exists.
        sizer.textContent = widestOptionLabel(select, opts.placeholder);
        // A title that is a question ("Whose roster are you reading?") already ends its sentence: a ". " after it was read
        // as "?." (screen-reader pass, 16 Dec 2026). One without its own stop still takes the full stop that separates it.
        btn.setAttribute('aria-label', `${title}${/[.?!:]$/.test(title) ? ' ' : '. '}${own ? own.spoken : label}`);
        btn.disabled = select.disabled || select.options.length === 0;
        // The trigger stands in for the select, so it is present exactly when the select is.
        btn.hidden = select.hidden;
    };

    select.parentNode?.insertBefore(btn, select);
    // The select stays as the value holder, out of the layout and out of the a11y tree.
    select.classList.add('fieldpick-native');
    select.tabIndex = -1;
    select.setAttribute('aria-hidden', 'true');
    // A consumer may normalise the value it was given (the roster upload snaps a date, the
    // member select falls back to a default). Re-painting on `change` means the face shows
    // what the select ACTUALLY holds, never what we asked it to hold.
    select.addEventListener('change', paint);
    // AND on `input` — the only signal a PROGRAMMATIC selection gives: `option.selected = true` /
    // `selectedIndex = n` mutate no attribute and fire no event. `_setSelectPeriod` (paycalc-periods.js) and
    // `_setSelectValue` (admin-app.js) select that way (an unoffered value leaves the select as it was, where
    // `.value` would empty it) and dispatch `input`. (WebKit does honour `.value` inside optgroups — measured
    // 10 Nov 2026 — and `onPick` relies on it.)
    // MISSING, the trigger kept the PREVIOUS value's label: the pay-period picker named the wrong TAX YEAR
    // and the AL and Absence pickers the wrong PERSON, with nothing thrown and nothing any test saw.
    select.addEventListener('input', paint);
    // AND on any rebuild or disable, because those do NOT fire `change`. Half these selects are
    // repopulated after boot and several are disabled by an access change; without this the face
    // keeps a name that is no longer in the list, or offers a control the page has just switched
    // off — both silent, and both would be somebody else's bug to find. An observer rather than a
    // call at each site: the promise this module makes is that consumers do not change, and a
    // consumer that has to remember to call `refresh()` is a consumer that has changed.
    if (typeof MutationObserver === 'function') {
        new MutationObserver(paint).observe(select, { childList: true, attributes: true, attributeFilter: ['disabled', 'hidden'] });
    }
    paint();

    btn.addEventListener('click', () => {
        openOptionSheet({
            title,
            searchLabel: opts.searchLabel,
            groups: readGroups(select),
            current: select.value,
            // THE FACE MOVES ON THE TAP. The value below waits for the sheet's close to land,
            // so with nothing here the trigger kept the old name for the whole fade and the pick
            // read as laggy. The face is shown the chosen row's own label the instant it is tapped;
            // `paint()` then repaints from the select on `input`, so if a consumer normalises the
            // value (the roster upload snaps a date) the face ends on what the select actually holds.
            onPreview: value => {
                const chosen = /** @type {HTMLOptionElement|undefined} */ (Array.from(select.options).find(o => /** @type {HTMLOptionElement} */ (o).value === value));
                if (!chosen) return;
                const label = String(chosen.textContent ?? '').trim();
                face.textContent = opts.face ? opts.face(label).shown : label;
            },
            drawName: opts.drawName,
            focusOnPick: opts.focusOnPick,
            onPick: value => {
                if (select.value === value) return;   // re-picking the open one changes nothing
                select.value = value;
                select.dispatchEvent(new Event('input',  { bubbles: true }));
                select.dispatchEvent(new Event('change', { bubbles: true }));
            },
        });
    });

    return paint;
}

/**
 * Open the shared sheet over arbitrary options and report the pick — for a caller with NO persistent
 * `<select>` (the Link Designer cell editor). One popup implementation either way (as `initDatePickers` /
 * `openDatePicker`).
 * `onPick` fires once the close has LANDED (fade done, `history.back()`'s popstate echo arrived —
 * `createLightbox`'s `close()` promise): a dialog opened before the echo would race the traversal and pop
 * itself (the cell editor opens `promptDialog` here). `onPreview` fires SYNCHRONOUSLY on the tap. A dismissal
 * calls neither.
 * `focusOnPick` returns the field to type into next, focused INSIDE THE TAP (iPhone audit, 7 Nov 2026): iOS
 * raises its keyboard only for a focus inside the gesture, and `onPick` is long after it. It runs AFTER
 * `close()` begins, which synchronously returns focus to the opener. A throwing callback costs the focus,
 * never the pick.
 * `drawName` draws each row's name the caller's way (optionRow).
 * @param {{ title: string, groups: SheetGroup[], current?: string, subtitle?: string,
 *           searchPlaceholder?: string, searchLabel?: string, drawName?: (name: HTMLElement) => void,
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
    const count = groups.reduce((n, g) => n + g.options.length, 0);
    const searchable = shouldOfferSearch(count);

    /** The current row as last painted — what the sheet opens on. @type {any} */
    let currentRow = null;
    /** Paint the list for the current query. Runs on open and on every keystroke. */
    const paint = (/** @type {string} */ query) => {
        const shown = filterGroups(groups, query);
        const showing = shown.reduce((n, g) => n + g.options.length, 0);
        sheet.sub.textContent = query.trim()
            ? `${showing} of ${count}`
            : (opts.subtitle || (count === 1 ? '1 option' : `${count} options`));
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
        if (!showing) {
            const empty = document.createElement('p');
            empty.className = 'picker-empty';
            // The two empty states are DIFFERENT FACTS and must not share a sentence: one says the
            // control has nothing to offer, the other that your text matched none of what it has.
            // Collapsing them would tell a member searching a full roster that it is empty.
            empty.textContent = query.trim()
                ? `No match for \u201C${query.trim()}\u201D.`
                : 'Nothing to choose from yet.';
            sheet.list.appendChild(empty);
        }
    };

    sheet.search.hidden = !searchable;
    // A SHEET WITH A SEARCH BOX OPENS AT THE TOP, AND STAYS THERE. Centred,
    // every keystroke that shortened the list re-centred the panel, so the box and the matches slid
    // DOWN the screen — towards the keyboard, which on an iPhone does not resize the page and so
    // covers whatever is beneath it. shared.css → `.picker-sheet-overlay--search`.
    sheet.overlay.classList[searchable ? 'add' : 'remove']('picker-sheet-overlay--search');
    sheet.input.value = '';
    sheet.input.placeholder = opts.searchPlaceholder || 'Search\u2026';
    // A placeholder is not a label — it is the field's own content, and it disappears the moment
    // anything is typed. The name says WHAT is being filtered, because a screen-reader user meets
    // this control without the heading above it in view — the caller's words where it gave them.
    sheet.input.setAttribute('aria-label', opts.searchLabel || searchLabelFor(title));
    // Rebound on every open, and `oninput` rather than addEventListener so a sheet opened by a
    // different control can never still be filtered by the previous one's handler.
    sheet.input.oninput = searchable ? () => paint(sheet.input.value) : null;
    paint('');
    sheet.list.onclick = (/** @type {any} */ ev) => {
        const row = ev.target?.closest?.('.picker-opt[data-value]');
        if (!row || row.disabled) return;
        const value = row.dataset.value;
        // One tap, one pick. The list stays tappable through the fade, and a second close() hands
        // back the SAME landing promise — so each extra tap chained another onPick (two `change`s;
        // a double tap on "Custom…" stacked two promptDialogs). The next open rebinds this.
        sheet.list.onclick = null;
        opts.onPreview?.(value);
        // A factory whose close() returns nothing (the unit tests' fakes) resolves at once; the
        // real one resolves when the close has landed — see the JSDoc above.
        const landed = Promise.resolve(sheet.lb.close());
        // Still inside the tap, and after the close's own focus hand-back — the JSDoc says why both.
        try { opts.focusOnPick?.(value)?.focus(); }
        catch (e) { console.error('[select-sheet] focusOnPick threw:', e); }
        landed.then(() => opts.onPick(value));
    };
    sheet.lb.open();
    centreRow(sheet.panel, currentRow);
}

/**
 * THE CHOSEN ROW IS IN VIEW WHEN THE SHEET OPENS, as a native `<select>` opens on its selected option (the
 * pay-period sheet opened with the payslip's row ~17 rows down and out of sight). It is centred in the panel;
 * a short list, or a current row near the top, stays put (the browser clamps the scroll), and a sheet with
 * nothing chosen opens at the top — the sheet is SHARED, and must not open where the last list was left.
 * Offsets, not `scrollIntoView`: only the panel should move, never the page behind it, and offsets are layout
 * values the open's scale-in transform cannot skew. Called after `open()`, which gives the panel a box to measure.
 * @param {any} panel the sheet's scrolling panel  @param {any} row the current row, or null
 */
function centreRow(panel, row) {
    if (!panel) return;
    panel.scrollTop = 0;
    if (!row || typeof row.offsetTop !== 'number') return;
    // Summed up to the panel, which `.lb-content`'s `position: relative` makes the rows' offsetParent.
    let y = 0, el = row;
    while (el && el !== panel) { y += el.offsetTop; el = el.offsetParent; }
    if (el === panel) panel.scrollTop = y + row.offsetHeight / 2 - panel.clientHeight / 2;
}

/**
 * Enhance several selects by id. Missing ids are skipped — a page that does not carry
 * one of them is not an error, which is what lets one call site serve several pages.
 * Each id is looked up ONCE, so a select built later is skipped in silence: enhance that one
 * where it is built (Operations' `#acctGradeFilter` does). Returns each id's `refresh()`.
 * A spec's `face`, and the call's `drawName` (every sheet the call enhances), are enhanceSelect's.
 * @param {Array<{ id: string, title: string, placeholder?: string, searchLabel?: string,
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
        refreshers[spec.id] = enhanceSelect(el, { title: spec.title, placeholder: spec.placeholder, searchLabel: spec.searchLabel,
            face: spec.face, drawName: opts.drawName });
    }
    return refreshers;
}
