// @ts-check
/**
 * tips-lightbox.js — the per-card Tips panel (#tipsLightbox) of every page whose cards carry a `?` button. A page keeps
 * only its CARD_TIPS content; the lifecycle, renderer and button wiring live here, once, because copies drifted.
 *
 * Content shape (keyed by the data-card attribute on each .btn-card-tips):
 *   { title, sections: [{ heading?, adminOnly?, staffOnly?,
 *       items: [{ icon, html, adminOnly?, staffOnly? }] }] }
 * With no getIsAdmin the reader is treated as staff: adminOnly items are hidden and staffOnly items shown.
 *
 * THE GLOSSARY OPENS IN THE SAME PANEL. "Glossary" (glossary.js) is one more set of tips, keyed `GLOSSARY_KEY`: a panel
 * whose text uses one of its words ends with a "What these words mean" button that redraws THIS panel as the glossary,
 * so there is no second overlay to share an Escape and no second history entry. The drawer's Reference row opens it
 * through `openGlossary`. Focus goes to the ✕, because the button that had it is redrawn away.
 *
 * @module tips-lightbox
 */

import { escapeHtml } from './html-utils.js';
import { createLightbox } from './overlay.js';
import { GLOSSARY, GLOSSARY_GROUPS, GLOSSARY_TITLE, glossaryLabel, mentionsGlossaryTerm } from './glossary.js';

/** The glossary's key among a page's tips. Not a `data-card` value any page uses. */
const GLOSSARY_KEY = 'glossary';

/** The glossary in the tips shape. */
const GLOSSARY_TIPS = Object.freeze({
    title: GLOSSARY_TITLE,
    // Each word as "RD — Rest day", then its line.
    sections: GLOSSARY_GROUPS.map(heading => ({ heading, items: GLOSSARY.filter(g => g.group === heading)
        .map(g => ({ icon: g.icon, html: `<strong>${escapeHtml(glossaryLabel(g))}</strong>: ${escapeHtml(g.line)}` })) })),
});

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

    /**
     * @param {any} tips
     * @param {boolean} isAdmin
     */
    function render(tips, isAdmin) {
        let html = '';
        for (const section of tips.sections) {
            if (section.adminOnly && !isAdmin) continue;
            if (section.staffOnly &&  isAdmin) continue;
            if (section.heading) html += `<div class="tips-lb-section" role="heading" aria-level="3">${escapeHtml(section.heading)}</div>`;
            for (const item of section.items) {
                if (item.adminOnly && !isAdmin) continue;
                if (item.staffOnly &&  isAdmin) continue;
                html += `<div class="tips-lb-item"><span class="tips-lb-icon" aria-hidden="true">${item.icon}</span><span>${item.html}</span></div>`;
            }
        }
        if (tips !== GLOSSARY_TIPS && mentionsGlossaryTerm(html)) {
            html += '<button type="button" class="tips-lb-glossary" data-glossary><span aria-hidden="true">📖</span><span class="tips-lb-glossary-words">What these words mean</span></button>';
        }
        return html;
    }

    /** @param {any} key */
    function openTips(key) {
        const tips = key === GLOSSARY_KEY ? GLOSSARY_TIPS : /** @type {Record<string, any>} */ (cardTips)[key];
        if (!tips) return;
        /** @type {HTMLElement} */ (lb).setAttribute('aria-label', tips.title);
        /** @type {HTMLElement} */ (titleEl).textContent = tips.title;
        /** @type {HTMLElement} */ (bodyEl).innerHTML = render(tips, !!getIsAdmin?.());
        // EVERY CARD'S PANEL OPENS AT ITS TOP: one sheet serves every `?` on a page. AFTER open(): a closed overlay is
        // `display: none`, where a scroll write is lost.
        lightbox.open();
        if (content) content.scrollTop = 0;
    }

    bodyEl.addEventListener('click', e => {
        if (!/** @type {Element} */ (e.target).closest?.('[data-glossary]')) return;
        openTips(GLOSSARY_KEY);
        /** @type {HTMLElement|null} */ (closeBtn)?.focus();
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
