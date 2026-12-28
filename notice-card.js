// @ts-check
/**
 * notice-card.js — ONE CARD FOR EVERY ONE-TIME NOTICE: its words come from the notice's row, its markup from here.
 *
 * Owns: what a row may say (`Notice`, below) and the card it becomes, with the ids everything else finds it by:
 *   `<id>Lb` the overlay, `<id>Content`, `<id>Close`, `<id>Go`.
 * Does NOT own: when a notice opens and what answers it (notice-engine.js), who it is for (each page's own module), or
 *   how it looks (`.notice-*`, shared-overlays.css and shared-cards.css; the occasions' own looks, index-panels.css).
 *
 * BUILT WHEN IT OPENS, not with the page, which would carry every card for the one a day anybody meets.
 * THE WORDS ARE HTML, written in this repository and nowhere else: a row may use <strong>, <em>, `&nbsp;` and a link.
 * Never put anything in a row that came from a person or a server.
 * Pure but for `mountNoticeCard`, so a test reads a card without a page (`noticeCardHtml`).
 */
import { noticeDateInFull } from './notice-archive.js';

/**
 * A photo above the words, whole on a tap (notice-photo-viewer.js). `focus` is the part the card's band keeps. `credit`:
 * the place and year, who took it, the page it is from, and its licence unless it is public domain.
 * @typedef {{ src: string, width: number, height: number, focus: string, alt: string,
 *   credit: { place: string, by: string, from: string, licence?: string } }} NoticePhoto
 */
/**
 * ONE NOTICE: what it says and when it is offered. The page's module says who `theirs` means.
 * @typedef {object} Notice
 * @property {string} id  the card's ids start with it
 * @property {{ id: string, section: string, date: string, title: string, body: string, until?: string }} record  what App
 *   Notices keeps for 180 days: words that stay TRUE after the run. `date` ("D Mon YYYY") is the posting day on the
 *   card.
 * @property {string} doneKey   the flag any answer sets. A REVISED notice needs a new one, or nobody who closed it sees
 *   it
 * @property {Date} starts      not offered before this, and not flagged
 * @property {string} lastDay   "D Mon YYYY": offered through the whole of it, then flagged unseen
 * @property {{ doneKey: string, starts: Date, lastDay: string, date: string }} [again]  a second run, set ahead: its own flag,
 *   first and last day, and posting day (`runsOf`)
 * @property {string} badge     the section's emoji, on its tile
 * @property {string} tile      the tile's colour (`.sp-ptile[data-page]`, shared-cards.css)
 * @property {string[]} words   its paragraphs, HTML
 * @property {string} [section] the section's word, where App Notices files it under another
 * @property {string} [title]   the title as HTML, where its line breaks need a hand
 * @property {string} [series]  "1 of 12", after the date
 * @property {'christmas'|'newyear'|'valentine'} [look]  an occasion card's own look (owner decision)
 * @property {string} [greeting] an occasion card's last line
 * @property {NoticePhoto} [photo]
 * @property {{ label: string, href?: string }} [go]  its one act: a link with `href` (out of the app: a new tab), else a button
 * @property {string} [theirs]  the question that says whose it is; without one, every member's
 * @property {string} [alsoAnswers] another notice's done key: its link answers that one too, and that one answered, this is not offered
 */

/**
 * A row's runs, a row each: its first, then the second its `again` sets ahead, the same notice on its own dates and flag.
 * @param {Notice} n @returns {Notice[]}
 */
export function runsOf(n) {
    if (!n.again) return [n];
    const { date, ...dates } = n.again;
    return [n, { ...n, ...dates, record: { ...n.record, date } }];
}

/** The occasion cards' small ornament under the masthead: a star, a clock at midnight, a heart. */
const ORNAMENTS = {
    christmas: '<svg viewBox="0 0 16 16" width="12" height="12" fill="currentColor"><path d="M8 0 9.6 6.4 16 8 9.6 9.6 8 16 6.4 9.6 0 8 6.4 6.4Z"/></svg>',
    newyear:   '<svg viewBox="0 0 16 16" width="14" height="14" fill="none" stroke="currentColor" stroke-width="1.3" stroke-linecap="round"><circle cx="8" cy="8" r="6.6"/><path d="M8 8V3.4"/><circle cx="8" cy="8" r="0.9" fill="currentColor" stroke="none"/></svg>',
    valentine: '<svg viewBox="0 0 16 16" width="14" height="14" fill="none" stroke="currentColor" stroke-width="1.3" stroke-linejoin="round"><path d="M8 13.8C3.6 10.7 1.4 8.3 1.4 5.6A3.4 3.4 0 0 1 8 4.3a3.4 3.4 0 0 1 6.6 1.3c0 2.7-2.2 5.1-6.6 8.2Z"/></svg>',
};
/** The mark in a photo's corner: it opens larger. */
const EXPAND = '<svg viewBox="0 0 16 16" width="14" height="14" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M9.5 2.5h4v4M13.5 2.5 9 7M6.5 13.5h-4v-4M2.5 13.5 7 9"/></svg>';

/** Kept on one line: a name or a licence. @param {string} s */
const whole = s => s.replace(/ /g, '\u00a0').replace(/-/g, '\u2011');
/** Safe inside a quoted attribute. @param {string} s */
const attr = s => s.replace(/&/g, '&amp;').replace(/"/g, '&quot;');
/** Does this address leave the app? Those open in a new tab. @param {string} href */
const leaves = href => /^https?:/.test(href);
/** @param {string} href @param {string} words @param {string} [more] */
const link = (href, words, more = '') => `<a href="${attr(href)}"${more}${leaves(href) ? ' target="_blank" rel="noopener"' : ''}>${words}</a>`;
/** "CC BY-SA 2.0" → its deed's address. @param {string} licence */
const deed = licence => {
    const [, kind, version] = licence.split(' ');
    return `https://creativecommons.org/licenses/${kind.toLowerCase()}/${version}/`;
};

/** @param {NoticePhoto} p */
function photoHtml({ src, width, height, focus, alt, credit }) {
    const by = [link(credit.from, whole(credit.by))];
    if (credit.licence) by.push(credit.licence.startsWith('CC ') ? link(deed(credit.licence), whole(credit.licence)) : whole(credit.licence));
    return `<figure class="notice-photo"><button type="button" class="notice-photo-open"><span class="visually-hidden">Show the whole photo: </span>`
        + `<img src="./images/notices/${src}" width="${width}" height="${height}" loading="lazy" decoding="async" style="--photo-focus: ${focus}" alt="${attr(alt)}">`
        + `<span class="notice-photo-expand" aria-hidden="true">${EXPAND}</span></button>`
        + `<figcaption class="notice-photo-credit">${credit.place} · ${by.join(', ')}</figcaption></figure>`;
}

/**
 * The masthead: the section's tile, the title, and the section and posting day. An occasion card has its own.
 * @param {Notice} n
 */
function headHtml(n) {
    const section = n.section ?? n.record.section, posted = noticeDateInFull(n.record.date);
    const title = `<div class="lightbox-app-name">${n.title ?? n.record.title}</div>`;
    if (n.look) {
        return `<div class="notice-head"><div class="notice-badge notice-badge--${n.tile}">${n.badge} ${section}</div>${title}`
            + `<div class="notice-date">Posted ${posted}</div></div><div class="notice-ornament" aria-hidden="true">${ORNAMENTS[n.look]}</div>`;
    }
    return `<div class="notice-head"><span class="sp-ptile" aria-hidden="true" data-page="${n.tile}">${n.badge}</span>${title}`
        + `<div class="notice-date"><span class="notice-section">${section}${n.series ? ` <span class="notice-series">· ${whole(n.series)}</span>` : ''}</span> Posted <span class="notice-day">${posted}</span></div></div>`;
}

/** The card's HTML: everything inside its overlay. @param {Notice} n @returns {string} */
export function noticeCardHtml(n) {
    const { go, id } = n;
    const act = !go ? '' : `<div class="notice-actions">${go.href ? link(go.href, go.label, ` id="${id}Go" class="notice-cta"`)
        : `<button id="${id}Go" class="notice-cta" type="button">${go.label}</button>`}</div>`;
    const look = n.look ? ` notice-lb-content--season notice-lb-content--${n.look}` : n.photo ? ' notice-lb-content--photo' : '';
    return `<div id="${id}Content" class="lb-content notice-lb-content${look}">`
        + `<button id="${id}Close" class="lb-close" type="button" aria-label="Close">✕</button>${headHtml(n)}`
        + `<div class="notice-main">${n.photo ? photoHtml(n.photo) : ''}${n.words.map(w => (/^<(?:div|ol)/.test(w) ? w : `<p class="notice-body">${w}</p>`)).join('')}`
        + `${n.greeting ? `<p class="notice-greeting">${n.greeting}</p>` : ''}</div>${act}</div>`;
}

/** Put the card in the page, closed, in place of one already there. @param {Notice} n @returns {HTMLElement} its
 *  overlay */
export function mountNoticeCard(n) {
    document.getElementById(`${n.id}Lb`)?.remove();
    const overlay = document.createElement('div');
    overlay.id = `${n.id}Lb`;
    overlay.className = 'lb-overlay';
    for (const [k, v] of Object.entries({ role: 'dialog', 'aria-label': n.record.title, 'aria-modal': 'true' })) overlay.setAttribute(k, v);
    overlay.innerHTML = noticeCardHtml(n);
    // BEFORE the page's own pop-ups, not after them: they share one layer, so the later in the page is drawn on top, and a
    // Circular opened from its notification while a notice is up must be drawn over the notice.
    const first = document.querySelector('body > .lb-overlay');
    if (first) first.before(overlay); else document.body.append(overlay);
    return overlay;
}
