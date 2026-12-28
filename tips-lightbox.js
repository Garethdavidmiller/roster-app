// @ts-check
/**
 * tips-lightbox.js — the per-card Tips panel (#tipsLightbox) of every page whose cards carry a `?` button. A page keeps
 * only its CARD_TIPS content; the lifecycle and button wiring live here, once, because copies drifted. How a tip is drawn
 * is tips-render.js's.
 *
 * Content shape (keyed by the data-card attribute on each .btn-card-tips):
 *   { title, icon?, guide?: { href, label }, sections: [{ heading?, adminOnly?, staffOnly?,
 *       items: [{ icon, html, kind?, adminOnly?, staffOnly? }] }] }
 * With no getIsAdmin the reader is treated as staff: adminOnly items are hidden and staffOnly items shown.
 *
 * THE HEAD IS THE CARD'S OWN: the emoji of the card the `?` stands on, read from its heading, on the page's tile, so the
 * panel is seen to belong to it. `icon` is for a `?` that stands on no card (Team View, the Links Selector).
 *
 * `guide` ENDS THE PANEL WITH THE WAY TO THE WHOLE STORY, a guide page of the app's own: a row that leads on, wearing the
 * panel's own tile. It is a link out of a lightbox, so it leaves through `followLinkOutOf` (overlay-history.js says why).
 *
 * THE GLOSSARY OPENS IN THE SAME PANEL. "Glossary" (glossary.js) is one more set of tips, keyed `GLOSSARY_KEY`: a panel
 * whose text uses one of its words ends with a "What these words mean" button that redraws THIS panel as the glossary,
 * so there is no second overlay to share an Escape and no second history entry. The drawer's Reference row opens it
 * through `openGlossary`. Focus goes to the ✕, because the button that had it is redrawn away; "Back to …" puts the
 * reader back at that button, where they were. ITS SEARCH BOX NEVER TAKES FOCUS BY ITSELF (owner): a keyboard over half
 * the words is not what somebody asked for.
 *
 * @module tips-lightbox
 */

import { createLightbox, followLinkOutOf } from './overlay.js';
import { GLOSSARY, GLOSSARY_GROUPS, GLOSSARY_TITLE, glossaryLabel, mentionsGlossaryTerm, findInGlossary } from './glossary.js';
import { tipsHtml } from './tips-render.js';
import { escapeHtml } from './html-utils.js';

/** The glossary's key among a page's tips. Not a `data-card` value any page uses. */
const GLOSSARY_KEY = 'glossary';

/** The page's name on its `.sp-ptile`, where that is not its own key (shared-cards.css). @type {Record<string, string>} */
const TILE_PAGE = { paycalc: 'pay', operations: 'ops' };

/** @param {import('./glossary.js').GlossaryEntry} g */
const wordAsTip = g => ({ icon: g.icon, kind: g.kind, html: `<strong>${escapeHtml(glossaryLabel(g))}:</strong> ${escapeHtml(g.line)}` });

/** The glossary's sections: every word under its heading, or, with something typed, the words it names and then those whose
 *  meaning mentions it. @param {string} [typed] */
function glossarySections(typed = '') {
    if (!typed.trim()) return GLOSSARY_GROUPS.map(heading => ({ heading, items: GLOSSARY.filter(g => g.group === heading).map(wordAsTip) }));
    const { named, mentioned } = findInGlossary(typed);
    return [{ items: named.map(wordAsTip) }, { heading: named.length ? 'Also mentioned in' : 'Mentioned in', items: mentioned.map(wordAsTip) }];
}

/** A row that leads on, at a panel's foot. @param {string} tag its element and attributes @param {string} tile @param {string} words
 *  @param {string} [page] the page it opens, whose colour its tile wears (`.sp-ptile`) */
const onward = (tag, tile, words, page) => `<${tag} class="tips-lb-onward"><span class="tips-lb-icon${page ? ` sp-ptile" data-page="${page}` : ''}" aria-hidden="true">${tile}</span><span>${words}</span><span class="tips-lb-go" aria-hidden="true">›</span></${tag.split(' ')[0]}>`;

const GLOSSARY_TIPS = Object.freeze({ title: GLOSSARY_TITLE, icon: '📖', sections: glossarySections() });

/**
 * The ONE panel built on this page's `#tipsLightbox`: a second `createLightbox` on the same overlay would close twice
 * on one ✕, unlocking the scroll twice and taking a second history entry off. A later `initTipsLightbox` hands its
 * content to this.
 * @type {{ lb: HTMLElement, set: (tips: object, getIsAdmin: Function|undefined) => void, open: (key: string) => void }|null}
 */
let built = null;

/**
 * Open the page's `?` panel as the glossary. A page that has not built its panel yet (Pay's refusal card) has it built
 * here, with no cards; the page's own later call fills them in. False only on a page with no `#tipsLightbox`.
 * @returns {boolean}
 */
export function openGlossary() {
    if (!built && !initTipsLightbox({}, { trigger: null })) return false;
    built?.open(GLOSSARY_KEY);
    return true;
}

/**
 * Wire up the page's #tipsLightbox and every `?` button that opens it. A no-op if the page has no #tipsLightbox.
 *
 * @param {object} cardTips - Tips content keyed by data-card value
 * @param {object} [opts]
 * @param {Function} [opts.getIsAdmin] - Is the current user an admin? Read at open time, as login may complete after
 *   init.
 * @param {{ selector: string, key: string }|null} [opts.trigger] - Which buttons open the panel, and the `data-*` name
 *   holding each one's content key. `null` wires nothing: the Calendar's `?` is redrawn with Team View, so it calls
 *   `open`.
 * @returns {{ open: (key: string) => void }|null} the panel's opener, or null with no #tipsLightbox
 */
export function initTipsLightbox(cardTips, { getIsAdmin, trigger = { selector: '.btn-card-tips', key: 'card' } } = {}) {
    const lb       = document.getElementById('tipsLightbox');
    if (lb && built?.lb === lb) {
        built.set(cardTips, getIsAdmin);
        wireTriggers(trigger, built.open);
        return { open: built.open };
    }
    const content  = document.getElementById('tipsLightboxContent');
    const closeBtn = document.getElementById('tipsLightboxClose');
    const titleEl  = document.getElementById('tipsLbTitle');
    const bodyEl   = document.getElementById('tipsLbBody');
    if (!lb || !titleEl || !bodyEl) return null;

    const lightbox = createLightbox({ overlay: lb, content: content ?? undefined, closeBtn: closeBtn ?? undefined });
    // Headings, this and each section's: a screen reader goes by them through the glossary's forty lines.
    titleEl.setAttribute('role', 'heading');
    titleEl.setAttribute('aria-level', '2');

    const tile = document.createElement('span'), back = document.createElement('button'), search = document.createElement('div'), said = document.createElement('p');
    tile.className = 'sp-ptile';
    tile.setAttribute('aria-hidden', 'true');
    back.type = 'button';
    back.className = 'tips-lb-back';
    search.className = 'picker-search';
    search.innerHTML = '<input type="search" class="picker-search-input" placeholder="Search…" aria-label="Search the glossary" autocomplete="off" autocorrect="off" autocapitalize="none" spellcheck="false" enterkeyhint="search">';
    said.setAttribute('role', 'status');
    const box = /** @type {HTMLInputElement} */ (search.firstElementChild);
    /** Where "Back to …" goes: the card's panel the glossary was opened from, and how far down it the reader was.
     *  @type {{ key: string, title: string, at: number }|null} */
    let from = null;
    let shown = '';

    /** @param {string} key */
    const cardEmoji = key => document.querySelector(`.btn-card-tips[data-card="${key}"]`)?.closest('.card-header')?.querySelector('h2 [aria-hidden="true"]')?.textContent;

    /** Draw one key's panel, from its top. @param {string} key */
    function draw(key) {
        const glossary = key === GLOSSARY_KEY;
        const tips = glossary ? GLOSSARY_TIPS : /** @type {Record<string, any>} */ (cardTips)[key];
        if (!tips) return false;
        shown = key;
        /** @type {HTMLElement} */ (lb).setAttribute('aria-label', tips.title);
        /** @type {HTMLElement} */ (titleEl).textContent = tips.title;
        tile.textContent = tips.icon ?? cardEmoji(key) ?? '';
        const page = document.body.dataset.appPage ?? '';
        tile.dataset.page = glossary ? 'doc' : TILE_PAGE[page] ?? page;
        for (const el of [tile, back, search, said]) el.remove();
        if (tile.textContent) titleEl?.before(tile);
        if (glossary) {
            if (from) { back.textContent = `‹ Back to ${from.title}`; titleEl?.after(back); }
            box.value = said.textContent = '';
            titleEl?.parentElement?.append(search, said);
        }
        content?.classList.toggle('tips-lb--glossary', glossary);
        const html = tipsHtml(tips.sections, !!getIsAdmin?.());
        /** @type {HTMLElement} */ (bodyEl).innerHTML = html
            + (tips.guide ? onward(`a href="${escapeHtml(tips.guide.href)}"`, tile.textContent ?? '', escapeHtml(tips.guide.label), tile.dataset.page) : '')
            + (!glossary && mentionsGlossaryTerm(html) ? onward('button type="button" data-glossary', '📖', 'What these words mean') : '');
        return true;
    }

    /** @param {string} key @param {typeof from} [cameFrom] */
    function openTips(key, cameFrom = null) {
        from = cameFrom;
        if (!draw(key)) return;
        // EVERY CARD'S PANEL OPENS AT ITS TOP: one sheet serves every `?` on a page. AFTER open(): a closed overlay is
        // `display: none`, where a scroll write is lost.
        lightbox.open();
        if (content) content.scrollTop = 0;
    }

    bodyEl.addEventListener('click', e => {
        if (followLinkOutOf(lightbox, e)) return;
        if (!/** @type {Element} */ (e.target).closest?.('[data-glossary]')) return;
        openTips(GLOSSARY_KEY, { key: shown, title: titleEl.textContent ?? '', at: content?.scrollTop ?? 0 });
        /** @type {HTMLElement|null} */ (closeBtn)?.focus();
    });
    back.addEventListener('click', () => {
        const was = from;
        if (!was) return;
        openTips(was.key);
        if (content) content.scrollTop = was.at;
        /** @type {HTMLElement|null} */ (bodyEl.querySelector('[data-glossary]'))?.focus({ preventScroll: true });
    });
    box.addEventListener('input', () => {
        const typed = box.value.trim(), sections = glossarySections(typed), found = sections.reduce((n, s) => n + s.items.length, 0);
        bodyEl.innerHTML = tipsHtml(sections, false);
        // Nothing found is said on screen; how many were found, to a screen reader alone, whose user cannot see the list shorten.
        said.className = typed && !found ? 'tips-lb-none' : 'visually-hidden';
        said.textContent = !typed ? '' : found ? `${found} ${found === 1 ? 'word' : 'words'} found` : `No match for “${typed}”. Try another word.`;
        if (content) content.scrollTop = 0;
    });
    // Escape empties the box before it closes the panel, as the menu's search does.
    box.addEventListener('keydown', e => {
        if (e.key !== 'Escape' || !box.value) return;
        e.stopPropagation();
        box.value = '';
        box.dispatchEvent(new Event('input'));
    });
    built = { lb, open: openTips, set: (tips, isAdmin) => { cardTips = tips; getIsAdmin = isAdmin; } };

    wireTriggers(trigger, openTips);
    return { open: openTips };
}

/**
 * Wire every card's ? button to the panel, once each. stopPropagation keeps the press from collapsing the card.
 * @param {{ selector: string, key: string }|null} trigger @param {(key: string) => void} open
 */
function wireTriggers(trigger, open) {
    if (!trigger) return;
    document.querySelectorAll(trigger.selector).forEach(btn => {
        const b = /** @type {HTMLElement} */ (btn);
        if (b.dataset.tipsWired) return;
        b.dataset.tipsWired = '1';
        b.addEventListener('click', e => {
            e.stopPropagation();
            open(/** @type {string} */ (b.dataset[trigger.key]));
        });
    });
}
