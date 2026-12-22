// @ts-check
/**
 * link-designer-paused.js — the Link Designer while it is switched off for everyone (`CONFIG.LINK_DESIGNER_ENABLED`,
 * owner decision): the start-up's answer, and the one card the page shows instead of the workspace.
 *
 * Owns `PAUSED`, the answer everyone gets, and `renderPaused`. Does NOT own WHETHER the page is paused (auth-policy.js →
 * `linkDesignerEnabled`), or the one place that asks: link-designer-boot.js, before the workspace is imported, so
 * link-designer-app.js never has to. docs/LINK_DESIGNER_REFERENCE.md → Paused says how to bring it back.
 */

import { initNavPanel } from './nav-panel.js';
import { getSession, sessionReady, reconcileExpiredIdentity } from './session.js';
import { navGatesFor } from './auth-policy.js';
import { initAboutLightbox, wireHeaderLogo } from './about-lightbox.js';
import { signOutAndLeave } from './page-session.js';
import { markPageReady } from './perf-reporter.js';
import { LINKS_APP_LABEL } from './link-designer-orientation.js';
import { startPage } from './page-start.js';
import { registerServiceWorker } from './sw-register.js';

/** The start-up's answer while the Link Designer is switched off for everyone (`CONFIG.LINK_DESIGNER_ENABLED`): a
 *  refusal, signed in or not. @type {import('./auth-policy.js').AuthDecision} */
export const PAUSED = Object.freeze({ decision: 'forbidden', reason: 'The Link Designer is paused for everyone' });

/**
 * THE PAUSED PAGE'S WHOLE START-UP (link-designer-boot.js calls it while the switch is off, so the workspace is never
 * imported): what link-designer-app.js → `init` does before its gate — Satin, the service worker (so the page still
 * updates), an expired identity torn down — then the shared start-up, whose one answer is `PAUSED`. Nothing is held on
 * this page, so nothing makes an update wait. An in-place sign-in runs it again, decided afresh.
 */
export function startPaused() {
    import('./satin-dress-cards.js').then(m => m.startSatinPage('links')).catch(err => console.error('[satin] could not start:', err));
    registerServiceWorker();
    reconcileExpiredIdentity().catch(() => {});   // it logs its own failures
    startPage({ page: 'links', label: 'Link Designer', again: startPaused, decide: () => PAUSED, refuse: () => renderPaused() });
}

/**
 * The paused page: the drawer, so a visitor can leave, and one card saying the workspace is paused. Nothing is read:
 * every saved design stays as it was, for when the switch is turned back on.
 */
function renderPaused() {
    const member = getSession()?.name ?? null;
    // The drawer's logo opens About here too, as on every page: without it the paused page's logo did nothing.
    const about = initAboutLightbox({ appLabel: LINKS_APP_LABEL, getUserName: () => member });
    // About's "How the Link Designer works" row explains a workspace nobody can use while it is paused, and nothing here
    // wires it (link-designer-orientation.js does, on the live page): pressed, it did nothing. So it is not offered.
    const how = document.getElementById('linksHowBtn');
    if (how) how.hidden = true;
    initNavPanel({ authReady: sessionReady, currentPage: 'links', memberName: member, ...navGatesFor(member),
        // The footer (sign-out, the bell) is a member's only: signed out, none.
        onLogoClick: () => about?.open(), onSignOut: member ? () => signOutAndLeave({ to: './' }) : null });
    wireHeaderLogo(() => { window.location.href = './'; });
    const main = document.querySelector('main');
    if (main) {
        main.innerHTML = `
    <div class="sp-door-head sp-page-head"><span class="sp-ptile" aria-hidden="true" data-page="links">📐</span><h2 class="sp-door-title">Link Designer</h2><div class="sp-door-line">The design tool for new roster&nbsp;links.</div></div>
    <div class="card" id="linksPausedCard">
        <div class="card-body">
            <p><strong>The Link Designer is paused.</strong> The proposals for the new CEA link were drawn up here. Every saved design is kept, and nothing has been deleted.</p>
            <a href="./" class="role-card-back">← Back to calendar</a>
        </div>
    </div>`;
    }
    document.body.dataset.linksPaused = '';
    document.body.classList.add('auth-ready');
    markPageReady();
}
