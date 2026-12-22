// @ts-check
/**
 * status-text.js — the leading GLYPH on a transient status message, and who hears it.
 *
 * ── THE PROBLEM ─────────────────────────────────────────────────────────────────────────────────
 *
 * About fifty transient status lines lead with a glyph — `✓ Settings saved`, `⚠ No working days in that
 * range`, `↻ Updating shifts…` — and most land in an `aria-live` region. `⚠️` and `✅` are emoji, announced by
 * name in every screen reader; `✓`, `✗` and `↻` are announced or not depending on punctuation verbosity. So
 * the same message reads differently on different machines, prefixed with a word that is not part of the
 * sentence. The glyph is decoration: the text beside it says what happened. axe cannot see this
 * (`aria-hidden` on a decorative glyph is a judgement about MEANING), which is why it has its own helper
 * (A11Y_BASELINE.md).
 *
 * ── WHY THE GLYPH IS SPLIT OFF RATHER THAN PASSED SEPARATELY ────────────────────────────────────
 *
 * `setStatus(el, '✓ Saved')` is a one-token change at each call site; a separate glyph argument would make
 * every caller that composes its message take it apart first, and a migration whose cost scales with the
 * sites gets half-done — the sites left behind look identical in the source. So the glyph vocabulary is
 * CLOSED (`STATUS_GLYPHS`), and a string that does not start with one passes through untouched: `setStatus`
 * is safe for any status line, which makes "always use setStatus" a rule somebody can follow without
 * checking.
 *
 * ── WHAT IT DELIBERATELY DOES NOT CHANGE ────────────────────────────────────────────────────────
 *
 * `el.textContent` still reads back exactly the string passed in (a text node inside a child span is still
 * text content) — know that before "simplifying" this to `innerHTML`. Rendering is byte-identical, so the
 * visual baselines cannot confirm this works: `status-text.test.mjs` tests the helper, and
 * `status-glyph-parity.test.mjs` holds the call sites to it.
 *
 * BUTTONS ARE OUT OF SCOPE. `✓ Resolve` on a button is a stable LABEL: the glyph is part of its accessible
 * name (what `getByRole(name:)` matches), and a button is announced once on focus, not mid-reading.
 *
 * ── AND WHEN A LINE IS HEARD AT ALL: `speakAfterMount` ──────────────────────────────
 *
 * A live region announces what CHANGES while it is in the accessibility tree, and the tree catches up between
 * tasks, never inside one. So a region put on the page and filled in the same task — the line after the
 * mount, a microtask, a settled promise — is CREATED with its words, and nobody hears it. It lives here
 * because this module is already loaded wherever a status line is written, and has no imports.
 */

/**
 * The closed set of leading status glyphs, ordered longest-first.
 *
 * `⚠️` is U+26A0 plus the variation selector U+FE0F, so it STARTS WITH the bare `⚠`. Matching the short form
 * first would leave the selector at the head of the announced string — invisible in an editor and a diff,
 * read out by some screen readers.
 *
 * Today the `rest.startsWith(' ')` guard below also catches that (an orphaned selector is not a space), so a
 * mutation reversing the order changes no behaviour. It is still an invariant, pinned by
 * `status-text.test.mjs`, because the space guard is a rule about SENTENCES and could be relaxed later by
 * someone who has no idea it is holding this up.
 * @type {string[]}
 */
export const STATUS_GLYPHS = ['⚠️', 'ℹ️', '✅', '⚠', 'ℹ', '✓', '✗', '↻', '⎘', '⏳'];

/**
 * Split a leading status glyph off a message.
 *
 * @param {string} text
 * @returns {{ glyph: string, rest: string }} `glyph` is '' when the string does not lead with one,
 *          in which case `rest` is the input unchanged.
 */
export function splitStatusGlyph(text) {
    const s = typeof text === 'string' ? text : String(text ?? '');
    for (const g of STATUS_GLYPHS) {
        if (!s.startsWith(g)) continue;
        // Only a glyph followed by a SPACE is decoration in front of a sentence. A glyph alone, or one
        // running straight into a word, carries meaning on its own and is left alone.
        const rest = s.slice(g.length);
        if (!rest.startsWith(' ')) continue;
        return { glyph: g, rest: rest.slice(1) };
    }
    return { glyph: '', rest: s };
}

/**
 * Set a transient status message on an element, with any leading glyph hidden from screen readers.
 *
 * @param {Element|null|undefined} el
 * @param {string} text
 * @returns {void}
 */
export function setStatus(el, text) {
    if (!el) return;
    const { glyph, rest } = splitStatusGlyph(text);
    if (!glyph) { el.textContent = typeof text === 'string' ? text : String(text ?? ''); return; }
    // Built as nodes rather than an innerHTML template: `rest` routinely carries a member name, a file name
    // or an error message, and this module must not become the one place a status line can inject markup.
    el.textContent = '';
    const span = el.ownerDocument.createElement('span');
    span.setAttribute('aria-hidden', 'true');
    span.textContent = glyph;
    el.appendChild(span);
    el.appendChild(el.ownerDocument.createTextNode(' ' + rest));
}

/**
 * Write into a live region put on the page in THIS task — once the browser has drawn it empty.
 *
 * The write waits for the next frame, where the accessibility tree is brought up to date, and then a task
 * (see the header) — as the month announcer (`announceMonthChange`, calendar-app.js) does. It is skipped when
 * the region has left the page by then: whatever replaced it says its own words. Without
 * `requestAnimationFrame` (a Node test), a task alone. The timing is pinned by status-text.test.mjs; each
 * caller's moment by session.test.mjs, calendar-access.test.mjs and e2e/calendar-access.spec.js, where
 * `recordFirstFrameText` reads what a region said at its first frame.
 * @param {Element|null|undefined} region  the live region, or the box inside it that is written
 * @param {() => void} write
 */
export function speakAfterMount(region, write) {
    if (!region) return;
    const later = () => setTimeout(() => { if (region.isConnected !== false) write(); }, 0);
    if (typeof requestAnimationFrame === 'function') requestAnimationFrame(later);
    else later();
}

/**
 * WHICH BOX A REFUSAL IS ABOUT (accessibility audit, 22 Dec 2026; WCAG 3.3.1). A message is spoken once, as it arrives;
 * a reader who moves away and comes back to the box heard only its label. So the box at fault says so itself —
 * `aria-invalid`, and the message read with it — and every other box of the form is cleared of it, so one that has been
 * put right never still says it is wrong. Its own help line (`aria-describedby` in the markup) is kept, after the message.
 * @param {Array<Element|null|undefined>} boxes  every box of the form @param {string} messageId  the message's id
 * @param {Element|null} [at]  the box at fault; none clears them all
 */
export function markFault(boxes, messageId, at = null) {
    for (const box of boxes) {
        if (!box) continue;
        const help = (box.getAttribute('aria-describedby') ?? '').split(/\s+/).filter(id => id && id !== messageId);
        if (box === at) { box.setAttribute('aria-invalid', 'true'); help.unshift(messageId); }
        else box.removeAttribute('aria-invalid');
        if (help.length) box.setAttribute('aria-describedby', help.join(' ')); else box.removeAttribute('aria-describedby');
    }
}
