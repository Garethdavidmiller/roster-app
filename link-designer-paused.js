// @ts-check
/**
 * link-designer-paused.js — the Link Designer while it is switched off for everyone (`CONFIG.LINK_DESIGNER_ENABLED`,
 * owner, 27 Nov 2026): the start-up's answer, and the one card the page shows instead of the workspace (out of
 * link-designer-app.js on 1 Dec 2026).
 *
 * Owns: `PAUSED`, the refusal told apart from a non-designer's by IDENTITY, and `renderPaused` — the drawer, so a
 *   visitor can leave, About from the logo, and the "paused" card. Nothing is read: every saved design stays as it
 *   was, for when the switch is turned back on.
 * Does NOT own: WHETHER the page is paused (auth-policy.js → `linkDesignerEnabled`), or the decision that asks it
 *   first, before the designer policy (link-designer-app.js → `startPage`'s `decide`).
 * Edit here for: what the paused page shows. docs/LINK_DESIGNER_REFERENCE.md → Paused says how to bring it back.
 */

import { initNavPanel } from './nav-panel.js';
import { getSession, sessionReady } from './session.js';
import { navGatesFor } from './auth-policy.js';
import { initAboutLightbox, wireHeaderLogo } from './about-lightbox.js';
import { signOutAndLeave } from './page-session.js';
import { markPageReady } from './perf-reporter.js';

/** The start-up's answer while the Link Designer is switched off for everyone (`CONFIG.LINK_DESIGNER_ENABLED`). A
 *  refusal, signed in or not, told apart from a non-designer's by identity. @type {import('./auth-policy.js').AuthDecision} */
export const PAUSED = Object.freeze({ decision: 'forbidden', reason: 'The Link Designer is paused for everyone' });

/**
 * The paused page: the drawer, so a visitor can leave, and one card saying the workspace is paused. Nothing is read:
 * every saved design stays as it was, for when the switch is turned back on.
 */
export function renderPaused() {
    const member = getSession()?.name ?? null;
    // The drawer's logo opens About here too, as on every page: without it the paused page's logo did nothing.
    const about = initAboutLightbox({ appLabel: 'Marylebone Roster — Link Designer', getUserName: () => member });
    initNavPanel({ authReady: sessionReady, currentPage: 'links', memberName: member, ...navGatesFor(member),
        onLogoClick: () => about?.open(), onSignOut: () => signOutAndLeave({ to: './' }) });
    wireHeaderLogo(() => { window.location.href = './'; });
    const main = document.querySelector('main');
    if (main) {
        main.innerHTML = `
    <div class="card" id="linksPausedCard">
        <div class="card-header"><h2><span aria-hidden="true">⏸️</span> The Link Designer is paused</h2></div>
        <div class="card-body">
            <p>The Link Designer, where the proposals for the new CEA link were drawn up, isn’t in use at the moment. Every saved design is kept, and nothing has been deleted.</p>
            <a href="./" class="role-card-back">← Back to calendar</a>
        </div>
    </div>`;
    }
    document.body.dataset.linksPaused = '';
    document.body.classList.add('auth-ready');
    markPageReady();
}
