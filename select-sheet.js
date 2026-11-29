// @ts-check
/**
 * select-sheet.js — the app's designed replacement for a native `<select>` popup.
 *
 * WHY THIS EXISTS, and why it is not a new idea: `date-picker.js` already made this
 * exact argument about `<input type="date">` — "the internal glyph/popup are drawn by
 * the browser and can't be themed — the one off-brand spot in an app that custom-styles
 * every other field." Every word of that is true of `<select>` too, and the decision
 * simply never got carried across. It cost nothing on a desktop, where a select's popup
 * is a tidy grouped list; it costs the whole design on Android, where the popup is a
 * full-bleed Material radio sheet with its own type scale, and a ~50-name roster then
 * arrives as fifty oversized rows with no grouping the app can influence.
 *
 * PROGRESSIVE ENHANCEMENT, NOT A REWRITE — the same contract date-picker.js keeps:
 *   The native `<select>` STAYS IN THE DOM as the value holder. Every consumer keeps
 *   working untouched: code that reads `.value`, rebuilds `.options`, or listens for
 *   `change` is unaffected, because picking a row sets `select.value` and dispatches
 *   `input` + `change` exactly as a user's own choice would. That is what makes this
 *   safe to apply to controls as load-bearing as "whose roster am I reading".
 *
 * THE OPTIONS ARE READ ON EVERY OPEN, never cached. Half these selects are populated by
 * JavaScript after boot (the member lists from `teamMembers`, the period list from the
 * pay grid) and several are rebuilt when something else changes. A snapshot taken at
 * enhancement time would be a list of the wrong names, and it would be wrong silently.
 *
 * ACCESSIBILITY: the select is removed from the a11y tree (`aria-hidden`, `tabindex=-1`)
 * and the trigger button carries the name — otherwise a screen reader would find two
 * controls for one value, one of them unreachable. The sheet is a `createLightbox`
 * dialog of plain `<button>` rows, so Tab, Escape, the focus trap and Android Back all
 * come from the canonical lifecycle; `aria-current` plus a tick marks the chosen row, so
 * it never rests on colour alone. No `role="listbox"` machinery is needed or wanted.
 *
 * WHAT IT DELIBERATELY DOES NOT DO: it does not restyle the closed control. The trigger
 * takes the classes the page already gives its fields, so each page keeps its own field
 * design and this module owns only the popup — the part that was never ours before.
 *
 * TWO ENTRY POINTS, ONE SHEET (v23.38): `enhanceSelect` for a control backed by a real
 * `<select>`, `openOptionSheet` for a caller that holds the value itself — the Link Designer grid's
 * cell editor, whose control is a grid cell. The second is the first's own popup, lifted out
 * rather than copied, so there is still exactly one dropdown in this app.
 *
 * A LONG SHEET EARNS A FILTER (v23.68). From 16 options the sheet grows a search box; below that
 * it does not, because a four-item list is better without one. The rules, the threshold and the
 * reasons — including why it is deliberately not `guide-search.js`, and why it never takes focus —
 * are in the block above `SEARCH_FROM`, beside the code.
 *
 * ON A PHONE THE SHEET RISES FROM THE BOTTOM EDGE (owner, 29 Nov 2026: "Do the pickers too"), shaped and
 * slid by shared.css's `.lb-sheet` as the Calendar's day panel is, under a pointer-only handle whose drag
 * closes it through the lightbox's own close (sheet-drag.js) — a dismissal, so nothing is picked. The handle
 * sits in `.picker-top`, so it stays with the title and the ✕ while a long list scrolls. Wider, the
 * centred dialog it always was.
 *
 * `createLightbox` is INJECTED rather than imported, for the reason link-designer-design-header.js
 * injects it: `overlay.js` touches `window` at import, and a module that cannot load in Node
 * cannot have its readers unit-tested. The first caller to supply it wins and it is remembered,
 * so the second and third enhanced select on a page need not repeat themselves.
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
 * @param {any} select
 * @returns {SheetGroup[]}
 */
export function readGroups(select) {
    const groups = /** @type {SheetGroup[]} */ ([]);
    let loose = /** @type {SheetGroup|null} */ (null);
    const opt = (/** @type {any} */ o) => ({
        value: String(o.value ?? ''),
        label: String(o.textContent ?? '').trim(),
        meta: String(o.dataset?.meta ?? ''),
        disabled: !!o.disabled,
    });
    // A `hidden` option is one the native list never shows — Admin's "— Select member —" is
    // `disabled hidden`, a value holder for "nothing chosen yet", not a row to offer. The sheet drew
    // it anyway, as a greyed row above the first grade heading (polish pass, Sep 2026). A merely
    // DISABLED option is still drawn: the calendar's first-run "— Choose your name —" relies on it.
    const shown = (/** @type {any} */ o) => !o.hidden;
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
 * @param {any} select
 * @param {string} [placeholder]
 * @returns {string}
 */
export function triggerLabel(select, placeholder = 'Choose…') {
    const list = select?.options ? Array.from(select.options) : [];
    const chosen = /** @type {any} */ (list[select.selectedIndex]);
    const text = String(chosen?.textContent ?? '').trim();
    return text || placeholder;
}

/**
 * The LONGEST label the select could show — what the trigger is sized to, so its width does not
 * move when the value does. Reads the same option text `triggerLabel` does, from the same list,
 * so the two can never disagree about what a row says.
 *
 * Longest by CHARACTER COUNT, which is an approximation and a deliberate one: the exact answer is
 * a text measurement per option in the trigger's own font, and it would have to be redone on every
 * font load, text-scale change and rebuild. The names, periods and grades these selects hold are
 * one typeface at one size, where character count and rendered width agree closely enough that the
 * control stops moving — which is the whole ask. The `max-width` cap catches any case where it
 * does not, exactly as it did for the native select.
 * @param {any} select
 * @param {string} [placeholder]
 * @returns {string}
 */
export function widestOptionLabel(select, placeholder = 'Choose…') {
    const list = select?.options ? Array.from(select.options) : [];
    let widest = '';
    for (const o of list) {
        const text = String(/** @type {any} */ (o)?.textContent ?? '').trim();
        if (text.length > widest.length) widest = text;
    }
    // No options yet (they arrive after boot on half these controls) — the placeholder is what the
    // face is showing, so sizing to it is the honest answer rather than collapsing to nothing.
    return widest || placeholder;
}

/** Build one option row. Mirrors the Link Designer picker's rows so the two read as one control. */
function optionRow(/** @type {SheetOption} */ o, /** @type {boolean} */ current) {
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
/* ── FILTERING A LONG SHEET ──────────────────────────────────────────────────────────────────────
   A four-row sheet is better without a search box; a ~50-name roster is materially worse without
   one (external review, v23.68). So the box appears from `SEARCH_FROM` rows and not before, and
   the threshold counts the OPTIONS, not the groups — a reader scrolling past fifty names does not
   care that they were in three optgroups.

   **It never takes focus, on any platform.** The review asked for no autofocus on mobile — a
   keyboard covering the list the sheet just opened is worse than the scroll it saves — and the
   same answer is taken for desktop rather than branching on pointer type, because this app's own
   rule is that `hover`/`pointer` queries are unreliable on Android (CLAUDE.md) and a sheet that
   sometimes grabs focus is harder to trust than one that never does. The list is browsable the
   instant it opens, which is what it was before; the box is one tap away for anyone who wants it.

   Once it IS tapped, the keyboard is the problem (iPhone audit, 7 Nov 2026): a sheet with a box
   opens at the top of the screen rather than centred, so a shrinking list cannot slide the box and
   its matches down under the keyboard, and the keyboard's Search key puts the keyboard away. Both
   are beside the code, in `openOptionSheet` and `ensureSheet`.

   NOT `guide-search.js`. That module is a real search engine — tokenised, AND across terms, title
   weighted over body, results ranked — because it answers a question across five documents. This
   is a FILTER over a list already on screen: a substring, in order, with nothing ranked and
   nothing dropped for relevance. Reusing the tokeniser would make "S. Sil" stop matching
   "S. Silva" (a prefix on the LAST token only) and would reorder a roster somebody reads
   alphabetically. Different question, deliberately different rule. */
const SEARCH_FROM = 16;

/** Lower-case and strip diacritics, so "B. Toth" is found by typing "toth" and by "tóth". */
const fold = (/** @type {string} */ s) =>
    String(s || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().trim();

/** Does a sheet of this many options get a search box? @param {number} count */
export function shouldOfferSearch(count) { return count >= SEARCH_FROM; }

/**
 * What the search box is CALLED to a screen reader.
 *
 * A sheet title is an instruction — "Choose a staff member" — and a search box is a thing, so
 * `Search ${title}` welded the two into "Search choose a staff member" (v23.68, external review).
 * It passed every accessibility rule and still read like a machine, which is the class of defect
 * no automated check will ever raise: the name is PRESENT, it is just not English.
 *
 * So the leading instruction verb is dropped and the noun kept — "Search staff member" — which is
 * what a person would say. A title that is already a noun ("Tax year") is left alone; the rule only
 * fires on a recognised opener, because inventing a name is worse than repeating one.
 *
 * AND ONLY A NOUN IS WELDED ON (whole-app check, Nov 2026). The titles the app really passes are
 * mostly QUESTIONS, and "Search whose roster are you reading?" is the same defect again; the Link Designer
 * cell editor's "Line 3 · Mon" is no better. A title that is not plain words has no noun to keep, so
 * its box is called "Search" — and a caller that can say what the list holds passes `searchLabel`
 * ("Search pay periods") to `enhanceSelect`, `openOptionSheet` or an `initSelectSheets` spec.
 *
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
 * Filter the grouped shape, dropping groups that keep nothing. A group heading over no rows reads
 * as a section that failed to draw — the same rule the Overtime manager states about its empty
 * sections, arrived at from the other side: there, an empty section is MEANINGFUL and must render;
 * here it means only "nothing in this group matched what you typed" and carries nothing.
 * No match is an EMPTY list, never the unfiltered one: falling back to everything reads as a broken
 * search and lets a reader pick the wrong person from a list they believe is filtered.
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
    // THE KEYBOARD'S SEARCH KEY PUTS THE KEYBOARD AWAY (iPhone audit, 7 Nov 2026). The list filters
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
 * `focusOnPick` (iPhone audit, 7 Nov 2026) names the field the member types into NEXT, for a
 * caller whose `change` handler would otherwise focus it — see `openOptionSheet`, which is where
 * the timing that makes it necessary lives.
 * @param {HTMLSelectElement|null} select
 * @param {{ title?: string, placeholder?: string, triggerClass?: string, searchLabel?: string,
 *           focusOnPick?: (value: string) => (HTMLElement|null|undefined),
 *           createLightbox?: (opts: any) => { open: () => void, close: () => (Promise<void>|void) } }} [opts]
 */
export function enhanceSelect(select, opts = {}) {
    if (opts.createLightbox) _createLightbox = opts.createLightbox;
    if (!select || select.dataset.sheetEnhanced) return () => {};

    // ── A HIDDEN SELECT IS A VALUE HOLDER, NOT A CONTROL ───────────────────────────────────────
    //
    // Enhancing one used to CREATE a visible control where the page had deliberately removed it:
    // the trigger is a new element and inherits nothing from the select but its classes, so
    // `hidden` did not carry. Admin's `#alMember` and `#sickMember` are exactly that — retired
    // dropdowns kept only so the save path has something to read, with the member set once from
    // the top bar — and from v23.33 each card grew a second member picker that LOOKED like the
    // page's own field and pointed nowhere. Picking a name in it moved `alMember.value`, which is
    // what the save writes to, while the top bar, "Recording for", the AL banner, the week grid and
    // Saved Changes all stayed on the previous member: the card would have recorded leave against
    // one person under another person's name and entitlement figures. Reported by the owner,
    // 14 Sep 2026.
    //
    // Refusing outright would be the wrong guard — a page may legitimately hide a real field and
    // reveal it later — so the trigger simply mirrors the state it is standing in for, here and on
    // every later change. A hidden select shows a hidden trigger; reveal the select and the control
    // appears. `select-sheet-parity.test.mjs` separately refuses a hidden select in an
    // `initSelectSheets` list, because a control nobody can see is not one worth building.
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
    // THE SIZER — why the trigger is not allowed to size itself to the name it is showing.
    //
    // A `<select>` takes its intrinsic width from its WIDEST option, so the control is the same
    // width whoever is selected. A button sizes to its own text, so from v23.33 the Calendar's
    // name picker changed width as you switched member and the whole control row re-centred
    // around it — the arrows moving in and out under your thumb. That was recorded in index.css
    // as "the change not a regression"; the owner's call is that consistency is the point
    // (9 Sep 2026), and they are right: a control that resizes when its VALUE changes is not the
    // control this replaced.
    //
    // So the button carries a hidden copy of the widest option and is laid out as a grid with
    // both children in the same cell — its intrinsic width is then the max of the two, which is
    // the widest option, which is what a `<select>` does. No percentage anywhere: index.css's
    // own comment is the record of a percentage width against a shrink-to-fit parent being the
    // cyclic case Chromium resolves as `none`, throwing the `max-width` cap away. The cap still
    // applies here, and the face still ellipsises under it.
    const sizer = document.createElement('span');
    sizer.className = 'fieldpick-sizer';
    sizer.setAttribute('aria-hidden', 'true');
    btn.append(face, sizer);

    const paint = () => {
        const label = triggerLabel(select, opts.placeholder);
        face.textContent = label;
        // Re-measured on every paint, not once: half these selects are populated after boot and
        // several are rebuilt, so a width taken at enhancement time would be the width of a list
        // that no longer exists.
        sizer.textContent = widestOptionLabel(select, opts.placeholder);
        btn.setAttribute('aria-label', `${title}. ${label}`);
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
    // AND on `input`, which is the OTHER half of what a user's own pick fires — and the only
    // signal a PROGRAMMATIC selection can give us. `option.selected = true` and `selectedIndex = n`
    // change what the select holds while mutating NO attribute (`selected` is not reflected to the
    // content attribute) and firing NO event, so neither the listener above nor the observer below
    // can see them. That is not a hypothetical shape: two pages set their selects through a helper
    // built on it — `_setSelectPeriod` (paycalc-periods.js) and `_setSelectValue` (admin-app.js) —
    // because there a value the select does not offer leaves it as it was, where `.value` would
    // empty it. (They were written believing iOS Safari ignores `.value` with `<optgroup>`s. WebKit
    // does not: measured 10 Nov 2026, desktop and iPhone emulation, `.value` selects an option inside
    // an optgroup exactly as Chromium does — and `onPick` below has always relied on it.) Those
    // helpers say so by dispatching `input`; this is the ear for it.
    // WHAT IT LOOKS LIKE WHEN THIS IS MISSING (v23.42, moved here from CLAUDE.md's row when that
    // row hit its length cap): the trigger keeps the label of the PREVIOUS value while the select
    // holds the new one. The pay-period picker named the wrong TAX YEAR, and the AL and Absence
    // pickers named the wrong PERSON — three controls stating something false, with nothing
    // thrown and nothing to see in any test.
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
            // THE FACE MOVES ON THE TAP (v23.61). The value below waits for the sheet's close to land,
            // so with nothing here the trigger kept the old name for the whole fade and the pick
            // read as laggy. The face is shown the chosen row's own label the instant it is tapped;
            // `paint()` then repaints from the select on `input`, so if a consumer normalises the
            // value (the roster upload snaps a date) the face ends on what the select actually holds.
            onPreview: value => {
                const chosen = /** @type {any} */ (Array.from(select.options).find(o => /** @type {any} */ (o).value === value));
                if (chosen) face.textContent = String(chosen.textContent ?? '').trim();
            },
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
 * Open the shared sheet over an arbitrary set of options and report the pick.
 *
 * Exported (v23.38) for the caller that has NO persistent `<select>` to enhance — the Link Designer
 * grid's cell editor, where the control is a grid cell and the old dropdown was created,
 * focused and destroyed per edit. `enhanceSelect` is the case where a select exists and holds
 * the value; this is the case where the caller holds it. Both draw the same sheet, which is the
 * point: one popup implementation, so the app's dropdown cannot become two that resemble each
 * other. Same split as `date-picker.js`'s `initDatePickers` / `openDatePicker`.
 *
 * `onPick` fires once the sheet's close has LANDED — the fade finished and the popstate echo of
 * its `history.back()` arrived — for the reason every sheet action in this app waits: a dialog
 * opened from the callback before that echo would race the traversal and pop itself (the Link Designer
 * grid editor opens `promptDialog` from exactly this callback). Until v23.61 that wait was a fixed
 * 320 ms timer, 120 ms past a 200 ms fade and no guarantee of the echo at all; it is now
 * `createLightbox`'s own `close()` promise, so under reduced motion it is a frame rather than a
 * third of a second. `onPreview` fires SYNCHRONOUSLY on the tap for the caller that wants to
 * repaint its control while the sheet fades. Neither is called when the sheet is dismissed — a
 * cancel is not a pick.
 *
 * `focusOnPick` returns the field to type into next, and it is focused INSIDE THE TAP (iPhone
 * audit, 7 Nov 2026). iOS raises its keyboard only for a focus made synchronously inside the user's
 * gesture, and `onPick` — where a caller's `change` handler would focus that field — runs after the
 * close has landed, long after the gesture: the sign-in card focused its password box there, and
 * an iPhone got a caret and no keyboard. It runs AFTER `close()` has begun, because the close hands
 * focus back to the control that opened the sheet, synchronously, and a focus made before it would
 * be undone. A callback that throws costs the focus, never the pick.
 * @param {{ title: string, groups: SheetGroup[], current?: string, subtitle?: string,
 *           searchPlaceholder?: string, searchLabel?: string,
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
                const row = wrap.appendChild(optionRow(o, o.value === opts.current));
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
    // A SHEET WITH A SEARCH BOX OPENS AT THE TOP, AND STAYS THERE (iPhone audit, 7 Nov 2026). Centred,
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
 * THE CHOSEN ROW IS IN VIEW WHEN THE SHEET OPENS (desktop audit, 7 Nov 2026) — as a native `<select>`
 * opens on its selected option. The pay-period sheet opened at April 2025 with the payslip on screen
 * ~17 rows down and out of sight, so the one row the member had come to move from was the one they
 * could not see. It is centred in the panel; a short list, or a current row near the top, stays put
 * (the browser clamps the scroll), and a sheet with nothing chosen opens at the top — the sheet is
 * SHARED, and must not open where the last list was left.
 *
 * Offsets, not `scrollIntoView`: only the panel should move, never the page behind it, and offsets
 * are layout values, so the open's scale-in transform cannot skew them. Called after `open()`,
 * which is what gives the panel a box to measure.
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
 * @param {Array<{ id: string, title: string, placeholder?: string, searchLabel?: string }>} specs
 * @param {{ createLightbox?: (opts: any) => { open: () => void, close: () => (Promise<void>|void) } }} [opts]
 */
export function initSelectSheets(specs, opts = {}) {
    if (opts.createLightbox) _createLightbox = opts.createLightbox;
    /** @type {Record<string, () => void>} */
    const refreshers = {};
    for (const spec of specs) {
        const el = /** @type {HTMLSelectElement|null} */ (document.getElementById(spec.id));
        refreshers[spec.id] = enhanceSelect(el, { title: spec.title, placeholder: spec.placeholder, searchLabel: spec.searchLabel });
    }
    return refreshers;
}
