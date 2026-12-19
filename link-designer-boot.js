// @ts-check
/**
 * link-designer-boot.js — the bootstrap for link-designer.html (AUTH_AND_SESSIONS.md → "The page shell").
 *
 * CSP `script-src 'self'` blocks inline module scripts, so the page loads this tiny module instead of calling init()
 * inline. The call stays OUT of link-designer-app.js so the access gate can return early from init() rather than
 * throw, and an in-place sign-in can call init() again.
 *
 * ONE DECISION, AND ONLY THIS ONE: is the Link Designer paused (`linkDesignerEnabled`, CONFIG.LINK_DESIGNER_ENABLED)?
 * Paused, the page is one card (link-designer-paused.js → `startPaused`), and the workspace is never imported: it is
 * reached only by the dynamic import below, which the service worker's warm-up does not follow while the switch is off
 * (scripts/generate-copies.mjs → `appModules`, `pausedModules`), so no device downloads a workspace nobody can open
 * (an outside audit of v29.65, 17 Dec 2026, when it was 44 modules and about 940 KB). Turning the switch on is a regenerate
 * (`npm run generate:copies`), which puts the workspace back in the warm-up.
 */
import { linkDesignerEnabled } from './auth-policy.js';
import { startPaused } from './link-designer-paused.js';
import { reloadIfRestoredForSomeoneElse } from './page-session.js';

// THE BACK GUARD FIRST, here and not only in the start-up both branches run (page-start.js step 1): the live branch
// reaches its start-up through a dynamic import, which lands after the page's load event, and a Back-restore in that
// gap would show the last member's page unasked. Installed once, whoever calls it first (v29.69; the test is
// e2e/auth.spec.js → "Back to links after a sign-out reloads the page").
reloadIfRestoredForSomeoneElse();

if (linkDesignerEnabled()) import('./link-designer-app.js').then(m => m.init(), err => console.error('[link-designer] could not load:', err));
else startPaused();
