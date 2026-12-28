// @ts-check
/**
 * overlay-focus.js — What a reader can reach while an overlay is open: the page behind it is put out of reach
 * (`holdPageBehind`), and the keyboard is kept in: the Tab trap (`trapFocus`), the guard for focus moves no key reports
 * (`_guardFocus`), and the paint-order helpers it shares with the dialogs.
 *
 * overlay.js re-exports `trapFocus` and `holdPageBehind`; only overlay.js imports the underscored helpers. No imports.
 * Its one piece of state is what is holding the page back. For the keyboard, which overlay is TOPMOST is the history
 * stack's answer (overlay-history.js), handed to `_guardFocus` as `isTop`.
 */

/**
 * What Tab can reach in `container` (enabled, rendered, in the Tab order): one list for the trap and the focus guard.
 * A NEGATIVE tabindex is left out whatever the tag, because the trap's two ends must be stops Tab can land on, or Tab
 * walks out past an end focus never reaches (the sign-in card's hidden username field, a picker's 1px select).
 * @param {Element} container
 */
function _tabStops(container) {
    return /** @type {HTMLElement[]} */ ([...container.querySelectorAll('button,a[href],input,select,textarea,[contenteditable],[tabindex]')]).filter(el =>
        !/** @type {any} */ (el).disabled && el.getAttribute('aria-disabled') !== 'true' && el.offsetParent !== null
        && !(Number.parseInt(el.getAttribute('tabindex') ?? '', 10) < 0));
}

/**
 * Keep Tab inside a lightbox: call from its keydown handler; a no-op for any other key.
 * @param {Element|null} container
 * @param {KeyboardEvent} e
 */
export function trapFocus(container, e) {
    if (e.key !== 'Tab' || !container) return;
    const els = _tabStops(container);
    if (!els.length) { e.preventDefault(); return; }
    const first = els[0], last = els[els.length - 1];
    const active = document.activeElement;
    // Focus on the dialog PANEL itself (the default open focus) is outside `els`, so Shift+Tab would walk PAST the
    // overlay into the page. Treat it as sitting just before the first element.
    if (active === container) { e.preventDefault(); (e.shiftKey ? last : first).focus(); return; }
    if (e.shiftKey && active === first) { e.preventDefault(); last.focus(); }
    else if (!e.shiftKey && active === last) { e.preventDefault(); first.focus(); }
}

// ── FOCUS THAT ARRIVES WITHOUT A KEY ── The ‹ › arrows over the iPhone keyboard step to the previous or next text
// field IN THE DOCUMENT with no key event, so typing walked out of a prompt into a field behind it (a screen reader's
// moves and a late `focus()` are the same shape). So an open overlay pulls focus that lands outside it back in: to the
// control last focused inside, else the first. TOPMOST ONLY and failing OPEN, as Escape: `isTop` orders the stack, and
// any other open `aria-modal` surface painting above stands the guard down. That is for surfaces OFF the stack (the
// sign-in card a lost session mounts over a dialog, the password-force card), where fighting would leave a member
// unable to type a password.

/** An element's layer as it paints: its computed z-index, `auto` as 0. @param {Element} el */
export const _zOf = (el) => parseInt(getComputedStyle(el).zIndex, 10) || 0;
/**
 * Does another open modal surface paint above `overlay`, by z-index and then document order? (A shut drawer is
 * aria-hidden; a shut lightbox has no boxes.)
 * @param {Element} overlay
 */
function _unstackedSurfaceAbove(overlay) {
    return Array.from(document.querySelectorAll('[aria-modal="true"]')).some(el => {
        if (el === overlay || el.contains(overlay) || overlay.contains(el)) return false;
        if (el.getAttribute('aria-hidden') === 'true' || !el.getClientRects().length) return false;
        return _zOf(el) > _zOf(overlay) || (_zOf(el) === _zOf(overlay) && !!(overlay.compareDocumentPosition(el) & 4));   // 4: FOLLOWING
    });
}
/** The highest layer on screen, on the history stack or off it; 0 when nothing is up. */
export function _highestOpenLayer() {
    let top = 0;
    for (const el of Array.from(document.querySelectorAll('.lb-overlay, [aria-modal="true"]'))) {
        if (el.getAttribute('aria-hidden') === 'true' || !el.getClientRects().length) continue;
        top = Math.max(top, _zOf(el));
    }
    return top;
}
/**
 * Pull focus landing outside `overlay` back in. Returns the detach.
 * @param {Element} overlay @param {Element} panel @param {() => boolean} isTop
 */
export function _guardFocus(overlay, panel, isTop) {
    if (typeof overlay.contains !== 'function') return () => {};
    /** @type {any} */ let last = null;
    const onFocusIn = (/** @type {any} */ e) => {
        const t = e.target;
        if (t?.nodeType !== 1) return;                       // the window or the document regaining focus
        if (overlay.contains(t)) { last = t; return; }
        if (!isTop() || _unstackedSurfaceAbove(overlay)) return;
        const kept = last?.isConnected && overlay.contains(last) && !last.disabled;
        /** @type {any} */ (kept ? last : _tabStops(panel)[0] ?? (panel.hasAttribute?.('tabindex') ? panel : null))?.focus?.({ preventScroll: true });
    };
    document.addEventListener('focusin', onFocusIn, true);
    return () => document.removeEventListener('focusin', onFocusIn, true);
}

// ── THE PAGE BEHIND IS OUT OF REACH ── A Tab trap holds a keyboard, not a screen reader: a swipe on VoiceOver or
// TalkBack walked out of a dialog into the page under it, `aria-modal` or not. So while a modal surface is open, what is
// beside it is `inert`: nothing there can be read, focused or pressed. IT MUST NEVER OUTLAST THE SURFACE, or the page is
// dead: every close lets go BEFORE it hands focus back (an inert control refuses focus), and a surface that left without
// letting go (removed, or hidden) is let go of on the next press or key (`letGoOfTheGone`).

/** @typedef {{ surface: HTMLElement, companions: Element[] }} Modal */
/** The modal surfaces open now, in the order they opened. @type {Modal[]} */
let _modals = [];
/** What THIS module made inert; an element another module holds is left to it. @type {HTMLElement[]} */
let _heldBack = [];
let _watching = false;

/** On screen, and not hidden from a screen reader? @param {Element} el */
const _showing = (el) => el.isConnected && el.getAttribute('aria-hidden') !== 'true' && el.getClientRects().length > 0;
/** Does `b` paint above `a`: by layer, then by document order (4: FOLLOWING)? @param {Element} a @param {Element} b */
const _paintsAbove = (a, b) => _zOf(b) > _zOf(a) || (_zOf(b) === _zOf(a) && !!(a.compareDocumentPosition(b) & 4));

/** Must this stay reachable beside an open surface: a line that only announces, or a modal nobody registered (the splash's)?
 *  @param {Element} el */
const _spared = (el) => (el.matches('[aria-live],[role="status"],[role="alert"]') && !el.querySelector('a,button,input'))
    || (el.matches('[aria-modal="true"]') && !_modals.some(m => m.surface === el) && _showing(el));

/** Hold back everything beside the topmost open surface, and nothing else. Worked out afresh each time. */
function _settleBehind() {
    for (const el of _heldBack) el.inert = false;
    _heldBack = [];
    const open = _modals.filter(m => _showing(m.surface));
    if (!open.length) return;
    const top = open.reduce((a, b) => (_paintsAbove(a.surface, b.surface) ? b : a));
    for (let node = /** @type {HTMLElement} */ (top.surface); node !== document.body && node.parentElement; node = node.parentElement) {
        for (const el of /** @type {HTMLElement[]} */ (Array.from(node.parentElement.children))) {
            if (el === node || el.inert || top.companions.includes(el) || _spared(el)) continue;
            el.inert = true;
            _heldBack.push(el);
        }
    }
}

/** Let go for a surface that went without saying so. */
export function letGoOfTheGone() {
    if (_modals.every(m => _showing(m.surface))) return;
    _modals = _modals.filter(m => _showing(m.surface));
    _settleBehind();
}

/**
 * Put the page behind an open modal surface out of reach. Call once it is on screen.
 * @param {Element} surface the dialog: a `.lb-overlay`, the drawer, the sign-in card
 * @param {...Element} companions what belongs to it but stands beside it (the drawer's backdrop, which is tapped to close)
 * @returns {() => void} lets the page back; safe to call twice. CALL IT BEFORE FOCUS GOES BACK
 */
export function holdPageBehind(surface, ...companions) {
    if (!surface.isConnected) return () => {};
    if (!_watching) {
        _watching = true;
        for (const kind of ['pointerdown', 'keydown']) document.addEventListener(kind, letGoOfTheGone, true);
        window.addEventListener('pageshow', letGoOfTheGone);
    }
    /** @type {Modal} */ const mine = { surface: /** @type {HTMLElement} */ (surface), companions };
    _modals.push(mine);
    _settleBehind();
    return () => {
        if (!_modals.includes(mine)) return;
        _modals = _modals.filter(m => m !== mine);
        _settleBehind();
    };
}
