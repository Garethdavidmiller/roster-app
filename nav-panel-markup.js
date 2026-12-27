// @ts-check
/**
 * nav-panel-markup.js — The drawer's HTML: the overlay, the panel (its head, the pills, Travel, Latest,
 * Reference and the footer) and its two lightboxes, built once per `initNavPanel` and appended to document.body.
 *
 * WHAT it draws is DATA (nav-destinations.js, filtered by `visiblePills`), and the drawer's SHAPE (four zones, one pill
 * per row, Reference expanded, `aria-expanded` the fold's only state) is argued in nav-panel.js's header.
 *
 * What lives in THIS file:
 *   · the member's name and initials go in by `textContent`, never into the template (XSS);
 *   · every id the wiring looks up is written here: one renamed here is a control nav-panel.js, nav-bell.js or
 *     nav-guide-fold.js silently stops wiring;
 *   · no comment goes inside the template: it is a string, so every page would download it and add it to the drawer;
 *   · "Latest", not "Today" (a weekly circular and a monthly newsletter) nor "Information" (every row is);
 *   · Reference folds TWO siblings, the search zone and the guide list, so its `aria-controls` names both;
 *   · its count is worked out, never typed, and shows only while folded (shared-nav.css): closed, "Reference ▾" alone
 *     reads as a section that failed to draw. The + 2 are the glossary and App Notices.
 */

import { notifSupported } from './notif.js';
import { APP_VERSION, avatarInitials, avatarHue } from './roster-data.js';
import { newsletterInMenu } from './newsletter-recency.js';
import { docDateLabel } from './doc-dates.js';
import { NAV_PAGES, NAV_INFORMATION, NAV_GUIDES, visiblePills } from './nav-destinations.js';

/**
 * A row's words: its name, and the quiet line under it.
 * @param {string} title @param {string} sub @param {string} [attrs] more attributes for the line
 */
const words = (title, sub, attrs = '') => `<span class="nav-link-text"><span class="nav-link-title">${title}</span><span class="nav-link-sub"${attrs}>${sub}</span></span>`;

/**
 * A document row's name with the latest issue's date under it (doc-dates.js), so a member can tell whether it is the
 * one they have read. Refreshed each time the drawer opens; an unknown date leaves it empty, and `:empty` hides it.
 * @param {string} label @param {'huddle'|'circular'|'newsletter'} kind
 */
function docRowLabel(label, kind) {
    return words(label, docDateLabel(kind), ` data-doc-date="${kind}"`);
}

/** Build and inject the overlay + drawer HTML into document.body.
 * @param {string} currentPage
 * @param {string|null|undefined} memberName
 * @param {(() => void)|null|undefined} onSignOut
 * @param {import('./nav-destinations.js').NavGates} gates  the pill gates, as `visiblePills` reads them
 */
export function injectNavPanel(currentPage, memberName, onSignOut, gates) {
    // The current page is shown too, as an inert "you are here" pill, so the drawer doubles as a map.
    const pills = visiblePills(NAV_PAGES, gates, currentPage)
        .map(p => {
            const at = p.label.indexOf(' ');   // its emoji stands on a tile in the page's colour
            const inside = `<span class="sp-ico" aria-hidden="true">${p.label.slice(0, at)}</span><span>${p.label.slice(at + 1)}</span>`;
            return `<li>${p.current
                ? `<span class="nav-panel-pill ${p.colorClass} nav-panel-pill--current" aria-current="page">${inside}</span>`
                : `<a href="${p.url}" class="nav-panel-pill ${p.colorClass}">${inside}</a>`}</li>`;
        })
        .join('');

    const infoLinks = `
        <ul class="nav-panel-links" role="list" aria-labelledby="navLatestHeading">
            ${NAV_INFORMATION.map(({ id, icon, label, url, body }) => {
                const inside = `class="nav-panel-link nav-panel-link--${id}" data-info-title="${label}" data-info-icon="${icon}" data-info-body="${body}"><span aria-hidden="true">${icon}</span> ${docRowLabel(label, id)}`;
                return `<li${id === 'newsletter' && !newsletterInMenu() ? ' hidden' : ''}>${url ? `<a href="${url}" ${inside}</a>` : `<button type="button" ${inside}</button>`}</li>`;
            }).join('')}
        </ul>`;

    // Travel — ONE row (owner), which opens the Travel sheet (travel-sheet.js), the same as the Calendar bar's 🚆: a row
    // per website pushed Reference below the fold on a phone. It stays in the app, so it has no ↗. Its second line says
    // what the sites answer, not which they are (owner).
    const liveLinks = `<li><button type="button" class="nav-panel-link nav-panel-link--travel" data-opens-over="travel" aria-haspopup="dialog"><span aria-hidden="true">🚆</span>${words('Live Trains &amp; Tube', 'Departures, delays, routes')}</button></li>`;

    // Guides navigate in the SAME TAB; the click handler appends ?from=<this page> (guide-back.js).
    const guideLinks = NAV_GUIDES
        .map(g => `<li><a href="${g.url}" class="nav-panel-link nav-panel-link--guide" data-open-id="${g.openId}"><span aria-hidden="true">${g.icon}</span>${words(g.label, g.sub)}</a></li>`)
        .join('')
        // The glossary and App Notices join the guides: both are "look something up", never a document you open on a
        // shift. App Notices goes LAST — the rarest thing in the drawer.
        + `<li><button type="button" class="nav-panel-link nav-panel-link--glossary" data-opens-over="glossary"><span aria-hidden="true">📖</span>${words('Glossary', 'What RDW, AL and Spare mean')}</button></li>`
        // A line saying what it holds, as every row in Reference has: ONE line, at the drawer's 212px of words.
        + `<li><button type="button" class="nav-panel-link nav-panel-link--notices"><span aria-hidden="true">📣</span>${words('App Notices', 'Past messages from the app')}</button></li>`;

    // The bell only where the device supports Web Push: a COMPACT icon button next to Sign out (owner: never a labelled
    // full-width row); Settings' Notifications card is the canonical surface. Signed-in only: the rules DENY a
    // subscription write with nobody signed in, and a control that cannot succeed must not be offered.
    const bellHtml = (onSignOut && notifSupported()) ? `
                    <button class="nav-panel-bell" id="navNotifBell" type="button"
                            aria-label="Notifications — checking…"
                            data-notif-state="loading" data-info-title="Notifications blocked" data-info-icon="🔕">
                        <span id="navNotifIcon" aria-hidden="true">🔄</span>
                    </button>` : '';
    // The footer exists for a member only: name, bell and Sign out.
    const footerHtml = onSignOut ? `
        <div class="nav-panel-footer">
            <div class="nav-panel-footer-row">
                <div class="nav-panel-member-wrap">
                    <span class="nav-panel-avatar" id="navPanelAvatar" aria-hidden="true"></span>
                    <span class="nav-panel-member" id="navPanelMember"></span>
                </div>
                <div class="nav-panel-footer-actions">
                    ${bellHtml}
                    <button class="nav-panel-signout" id="navSignOutBtn">Sign out</button>
                </div>
            </div>
        </div>` : '';

    const html = `
        <div id="navPanelOverlay" class="nav-panel-overlay" aria-hidden="true"></div>
        <div id="navPanel" class="nav-panel" role="dialog" aria-modal="true"
             aria-label="Navigation menu" aria-hidden="true">
            <div class="nav-panel-head">
                <button type="button" class="nav-panel-brand" id="navPanelBrand"
                        aria-label="Marylebone Roster, Version ${APP_VERSION} — about this app">
                    <img src="./icon-v2-192.png" alt="" class="nav-panel-icon" loading="eager">
                    <span class="nav-panel-brand-text">
                        <span class="nav-panel-title">Marylebone Roster</span>
                        <span class="nav-panel-version">Version ${APP_VERSION}</span>
                    </span>
                </button>
                <button class="nav-panel-close" id="navPanelClose"
                        aria-label="Close navigation menu">✕</button>
            </div>
            <div class="nav-panel-body">
                <ul class="nav-panel-pills" role="list" aria-label="Pages">${pills}</ul>
                <div class="nav-panel-section">
                    <p class="nav-panel-section-heading" id="navLatestHeading">Latest</p>
                    ${infoLinks}
                </div>
                <div class="nav-panel-section" id="navTravelSites">
                    <p class="nav-panel-section-heading" id="navTravelHeading">Travel</p>
                    <ul class="nav-panel-links" role="list" aria-labelledby="navTravelHeading">${liveLinks}</ul>
                </div>
                <div class="nav-panel-section">
                    <button type="button" class="nav-panel-guides-toggle" id="navGuidesToggle"
                            aria-expanded="true" aria-controls="navGuideSearchZone navGuidesList">
                        <span class="nav-panel-guides-heading" id="navGuidesHeading">Reference</span>
                        <span class="nav-panel-guides-count" aria-hidden="true">${NAV_GUIDES.length + 2}</span>
                        <span class="disclosure-arrow" aria-hidden="true">▾</span>
                    </button>
                    <div id="navGuideSearchZone">
                        <div class="nav-gs-box"><input id="navGuideSearchInput" class="picker-search-input" type="search"
                               enterkeyhint="search" autocomplete="off" spellcheck="false" autocorrect="off" autocapitalize="none"
                               placeholder="Search the guides…" aria-label="Search all the guides"></div>
                        <div class="nav-gs-status" id="navGuideSearchStatus" role="status"></div>
                        <ul class="nav-panel-links nav-panel-guides-list" id="navGuideSearchResults" role="list" aria-label="Matches" hidden></ul>
                    </div>
                    <ul class="nav-panel-links nav-panel-guides-list" id="navGuidesList" role="list" aria-labelledby="navGuidesHeading">
                        ${guideLinks}
                    </ul>
                </div>
            </div>
            ${footerHtml}
        </div>
        <div id="navInfoLightbox" class="lb-overlay" role="dialog"
             aria-label="Menu" aria-describedby="navInfoBody" aria-modal="true">
            <div class="lb-content" id="navInfoContent">
                <button type="button" id="navInfoClose" class="lb-close" aria-label="Close">✕</button>
                <div class="nav-info-title"><span class="sp-ptile" id="navInfoIcon" aria-hidden="true">📰</span> <span id="navInfoTitle">Menu</span></div>
                <div class="nav-info-body" id="navInfoBody"></div>
            </div>
        </div>
        <div id="navNoticesLightbox" class="lb-overlay" role="dialog"
             aria-label="App Notices" aria-modal="true">
            <div class="lb-content" id="navNoticesContent">
                <button type="button" id="navNoticesClose" class="lb-close" aria-label="Close">✕</button>
                <div class="nav-info-title" role="heading" aria-level="2"><span class="sp-ptile" aria-hidden="true">📣</span> App Notices</div>
                <p class="nav-notices-intro" id="navNoticesIntro">The notices this app has shown on this phone or computer, newest first. Each stays for up to six&nbsp;months.</p>
                <div id="navNoticesList" class="nav-notices-list" tabindex="0" role="group" aria-label="Notices shown on this device"></div>
                <div id="navNoticesEmpty" class="nav-notices-empty" hidden>Nothing here yet. When the app shows you a notice on this phone or computer, it stays here for up to six&nbsp;months.</div>
            </div>
        </div>`;

    const tmp = document.createElement('div');
    tmp.innerHTML = html;
    while (tmp.firstChild) document.body.appendChild(tmp.firstChild);

    // textContent, never innerHTML, for user data (XSS).
    if (!memberName) {
        // Defensive (a footer is drawn only with Sign out): drop the avatar rather than leave an empty coloured circle.
        document.getElementById('navPanelAvatar')?.remove();
    }
    if (memberName) {
        const memberEl = document.getElementById('navPanelMember');
        if (memberEl) memberEl.textContent = memberName;

        const avatarEl = document.getElementById('navPanelAvatar');
        if (avatarEl) {
            avatarEl.textContent = avatarInitials(memberName);
            avatarEl.style.background = avatarHue(memberName);
        }
    }
}
