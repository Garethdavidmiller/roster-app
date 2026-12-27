// @ts-check
/**
 * file-drop.js — a file DRAGGED onto an upload card is chosen, as if by its button; dropped anywhere else it does nothing.
 * And the chosen file's name, as every upload card writes it (`nameChosenFile`).
 *
 * WITHOUT THIS THE BROWSER OPENS THE FILE IN PLACE OF THE PAGE, and what was typed there is gone: so every app page starts
 * it (page-shell.js). The file goes INTO the card's own `<input type="file">` and `change` is told, so its type, its size
 * and an upload under way are judged where they always are, and nothing is sent until the button is pressed. A picker the
 * page keeps hidden (Pay's Restore) is not offered: that one asks its question first.
 */

/**
 * Name the chosen file in its card, or put the name away. A long name breaks after its own `_` or `-` (a `<wbr>`, which a
 * copy or a screen reader never meets), so a phone no longer parts "revised.p" from "df".
 * @param {HTMLElement} line the card's `.huddle-filename` @param {string|null} name
 */
export function nameChosenFile(line, name) {
    line.textContent = '';
    for (const part of (name ?? '').split(/(?<=[_-])/)) line.append(part, document.createElement('wbr'));
    line.classList.toggle('visible', !!name);
}

/** Does the drag carry a file? Words dragged into a box are the browser's own. @param {DragEvent} e */
const carriesFile = e => !!e.dataTransfer && Array.from(e.dataTransfer.types).includes('Files');

/** The card under the pointer and its picker, if it can take a file now. @param {DragEvent} e */
function cardUnder(e) {
    const card = /** @type {Element|null} */ (e.target)?.closest?.('.card');
    const input = /** @type {HTMLInputElement|null|undefined} */ (card?.querySelector('input[type="file"]:not([hidden]):not(:disabled)'));
    return card && input ? { card, input } : null;
}

/** Start answering drags. Once per page. @param {Document} [doc] */
export function acceptFileDrops(doc = document) {
    /** @type {Element|null} */ let lit = null;
    /** @type {ReturnType<typeof setTimeout>|undefined} */ let left;
    const light = (/** @type {Element|null} */ card) => {
        if (card !== lit) { lit?.classList.remove('is-drop-target'); card?.classList.add('is-drop-target'); lit = card; }
    };
    doc.addEventListener('dragover', e => {
        if (!carriesFile(e)) return;
        e.preventDefault();
        const at = cardUnder(e);
        /** @type {DataTransfer} */ (e.dataTransfer).dropEffect = at ? 'copy' : 'none';
        light(at?.card ?? null);
        // Said every moment the file is over the page; silence means it has left, which some browsers say no other way.
        clearTimeout(left);
        left = setTimeout(() => light(null), 600);
    });
    doc.addEventListener('drop', e => {
        if (!carriesFile(e)) return;
        e.preventDefault();
        clearTimeout(left);
        light(null);
        const at = cardUnder(e), file = e.dataTransfer?.files[0];
        if (!at || !file) return;
        if (at.card.classList.contains('is-folded')) /** @type {HTMLElement|null} */ (at.card.querySelector('.card-header-toggle'))?.click();
        const one = new DataTransfer();   // the cards take one file each
        one.items.add(file);
        at.input.files = one.files;
        at.input.dispatchEvent(new Event('change', { bubbles: true }));
    });
}
