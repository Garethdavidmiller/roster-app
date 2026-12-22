// @ts-check
/**
 * role-card.js — THE APP'S ONE REFUSAL CARD, built for a page that draws it at run time: New CEA Link's and the Links
 * Selector's "not for you" (`showNotForYou` in each page's app module). Admin's and the Pay Calculator's are in their
 * HTML, in the same `.role-card` classes (shared-login.css): the sign-in card's panel, a masthead icon, the reason, a "What
 * it does" box and the way back. Two doors that look nothing alike read as two different apps, so the markup is here
 * once and each page passes only its words.
 *
 * Pure: a string of HTML, no DOM. Every word is escaped except `extra`, which the caller builds from its own literals.
 */

import { escapeHtml } from './html-utils.js';
/**
 * @param {{ icon: string, title: string, why: string, about: readonly string[], help?: string, extra?: string }} o
 *   icon — the masthead emoji · title, why — the reason · about — the page's "What it does" lines · help — a closing
 *   line, '' for none · extra — trusted HTML put just before the way back (a second link)
 * @returns {string} the card's inner HTML
 */
function roleCardHtml({ icon, title, why, about, help = '', extra = '' }) {
    return `<div class="role-card-icon" aria-hidden="true">${escapeHtml(icon)}</div>
        <h2 class="role-card-title">${escapeHtml(title)}</h2>
        <p class="role-card-why">${escapeHtml(why)}</p>
        <div class="login-about">
            <p class="field-eyebrow">What it does</p>
            ${about.map(line => `<p class="login-about-line">${escapeHtml(line)}</p>`).join('')}
        </div>
        ${help ? `<p class="login-help">${escapeHtml(help)}</p>` : ''}${extra}
        <a href="./" class="role-card-back">← Back to calendar</a>`;
}

/**
 * The card as an element, with its id (which the pages' tests find it by).
 * @param {string} id @param {Parameters<typeof roleCardHtml>[0]} words
 * @returns {HTMLDivElement}
 */
export function roleCard(id, words) {
    const card = document.createElement('div');
    card.className = 'role-card';
    card.id = id;
    card.innerHTML = roleCardHtml(words);
    return card;
}
