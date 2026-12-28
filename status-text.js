// @ts-check
/**
 * status-text.js — the leading GLYPH on a transient status message, and who hears it.
 *
 * ── THE PROBLEM ──
 * Transient status lines lead with a glyph (`✓ Settings saved`, `⚠ No working days in that range`), and most land in an
 * `aria-live` region. `⚠️` and `✅` are announced by name in every screen reader; `✓`, `✗` and `↻` depend on punctuation
 * verbosity. The glyph is decoration: the text beside it says what happened. axe cannot see this, because `aria-hidden`
 * on a decorative glyph is a judgement about MEANING (A11Y_BASELINE.md).
 *
 * ── WHY THE GLYPH IS SPLIT OFF RATHER THAN PASSED SEPARATELY ──
 * A separate glyph argument would make every caller that composes its message take it apart first, and that migration
 * gets half-done. So the glyph vocabulary is CLOSED (`STATUS_GLYPHS`), and a string that does not start with one passes
 * through untouched: "always use setStatus" is a rule somebody can follow without checking.
 *
 * ── WHAT IT DELIBERATELY DOES NOT CHANGE ──
 * `el.textContent` still reads back exactly the string passed in; know that before "simplifying" this to `innerHTML`.
 * Rendering is byte-identical, so the visual baselines cannot confirm this works. Tests: status-text.test.mjs, and
 * `status-glyph-parity.test.mjs` for the call sites.
 *
 * BUTTONS ARE OUT OF SCOPE. `✓ Resolve` on a button is a stable LABEL: the glyph is part of its accessible name,
 * announced once on focus. The one thing taken out of a button's or a link's name is the ARROW that only points the way
 * ("Sign in →"), which is read out as "right arrow": `setArrowLabel`, and an `aria-hidden` span in markup.
 *
 * ── AND WHEN A LINE IS HEARD AT ALL: `speakAfterMount` ──
 * A live region announces what CHANGES while it is in the accessibility tree, and the tree catches up between tasks,
 * never inside one. So a region put on the page and filled in the same task (a microtask or a settled promise included)
 * is CREATED with its words, and nobody hears it. It lives here because this module is already loaded wherever a status
 * line is written.
 */

/**
 * The closed set of leading status glyphs, ordered longest-first.
 *
 * `⚠️` is `⚠` plus the invisible variation selector U+FE0F. Matching the short form first would leave the selector at
 * the head of the announced string, where some screen readers read it out. Today the `rest.startsWith(' ')` guard below
 * also catches that, but it is a rule about SENTENCES and could be relaxed, so the order is still an invariant.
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
        // Only a glyph followed by a SPACE is decoration. Alone, or running straight into a word, it carries meaning.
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
    // Nodes, never innerHTML: `rest` routinely carries a member name, a file name or an error message.
    el.textContent = '';
    const span = el.ownerDocument.createElement('span');
    span.setAttribute('aria-hidden', 'true');
    span.textContent = glyph;
    el.appendChild(span);
    el.appendChild(el.ownerDocument.createTextNode(' ' + rest));
}

/** Every message whose next step IS a reload, as each said of itself. @type {Set<string>} */
const _reloadLines = new Set();
/**
 * Say of a message, where it is written, that its next step is a reload, so `offerReload` gives it the button. One that
 * names a reload only as a last resort does not: the button would be its only one, and a reload throws away what is on
 * screen.
 * @param {string} line @returns {string} the same words
 */
export function asksReload(line) { _reloadLines.add(line); return line; }

/**
 * A message that tells the reader to reload (`asksReload`) carries the button that does it: an installed app has no
 * reload control of its own. Call it after the words, in the task that wrote them; any other message is left as it is.
 * @param {Element|null|undefined} el  the message's own box
 * @param {() => void} [reload]
 */
export function offerReload(el, reload = () => window.location.reload()) {
    const said = el?.textContent ?? '';
    if (!el || ![..._reloadLines].some(line => said.includes(line))) return;
    const btn = el.ownerDocument.createElement('button');
    btn.type = 'button';
    btn.className = 'btn-action btn-secondary card-retry-btn';
    btn.textContent = 'Reload the page';
    btn.addEventListener('click', () => reload());
    el.appendChild(btn);
}

/**
 * Write into a live region put on the page in THIS task, once the browser has drawn it empty: the next frame, where the
 * accessibility tree is brought up to date, then a task (see the header). Skipped when the region has left the page by
 * then: whatever replaced it says its own words. Without `requestAnimationFrame` (a Node test), a task alone.
 * @param {Element|null|undefined} region  the live region, or the box inside it that is written
 * @param {() => void} write
 */
export function speakAfterMount(region, write) {
    if (!region) return;
    const later = () => setTimeout(() => { if (region.isConnected !== false) write(); }, 0);
    if (typeof requestAnimationFrame === 'function') requestAnimationFrame(later);
    else later();
}

/** A list in a sentence: "a, b and c". @param {string[]} xs */
export const andList = xs => (xs.length < 2 ? xs.join('') : `${xs.slice(0, -1).join(', ')} and ${xs[xs.length - 1]}`);

/** ONE function, so a box marked again and again (a picker's button, where `input` never fires) holds one listener.
 *  @param {Event} e */
const unmark = e => { /** @type {Element} */ (e.currentTarget).removeAttribute('aria-invalid'); };

/**
 * WHICH BOX A REFUSAL IS ABOUT (WCAG 3.3.1). A message is spoken once, as it arrives, so a reader who comes back to the
 * box would hear only its label. So the box at fault says so itself, with `aria-invalid` (which shared-base.css draws as
 * the error's edge) and the message read with it, and every other box of the form is cleared. Its own help line
 * (`aria-describedby`) is kept, after the message.
 * @param {Array<Element|null|undefined>} boxes  every box of the form @param {string} messageId  the message's id
 * @param {Element|null} [at]  the box at fault; none clears them all
 */
export function markFault(boxes, messageId, at = null) {
    for (const box of boxes) {
        if (!box) continue;
        const help = (box.getAttribute('aria-describedby') ?? '').split(/\s+/).filter(id => id && id !== messageId);
        if (box === at) {
            box.setAttribute('aria-invalid', 'true');
            help.unshift(messageId);
            // The mark answers what was typed when it was made: a correction takes it off, and the next check decides.
            // `input` only: `change` also fires on leaving a box nobody has corrected.
            box.addEventListener?.('input', unmark, { once: true });
        }
        else box.removeAttribute('aria-invalid');
        if (help.length) box.setAttribute('aria-describedby', help.join(' ')); else box.removeAttribute('aria-describedby');
    }
}

/**
 * A control's words with the arrow that points on or back: "Sign in →" is drawn, "Sign in" is what it is called.
 * @param {Element} el @param {string} drawn the words as they are drawn, arrow and all
 */
export function setArrowLabel(el, drawn) {
    el.replaceChildren(...drawn.split(/([←→])/).filter(Boolean).map(part => {
        if (!/[←→]/.test(part)) return part;
        const arrow = el.ownerDocument.createElement('span');
        arrow.setAttribute('aria-hidden', 'true');
        arrow.textContent = part;
        return arrow;
    }));
}
