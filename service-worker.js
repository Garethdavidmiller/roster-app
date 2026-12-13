// MYB Roster — Service Worker. The do-not-revert decisions, and why each: .claude/rules/pwa.md.
//   HTML + JS + CSS → served at once from this version's cache, never rewritten or re-fetched; freshness
//                     is the version bump → new SW → new cache (roster DATA is live from Firestore). A
//                     MISS is fetched from the network; for HTML, with a 2 s race against a cached copy.
//   Firebase SDK → cache-first, in its own SDK-versioned cache.   Icons, fonts, manifest → cache-first.
//   Anything under docs/ → left to the browser.
// install does ONLY skipWaiting(); activate claims every tab; the precache is a detached warm-up after.

const APP_VERSION = '29.17';
const CACHE_NAME  = `myb-roster-v${APP_VERSION}`;

// '/' on Firebase Hosting, '/roster-app/' on the Pages mirror: asset matching and notification
// icons and URLs resolve against it, so the app works under a sub-path.
const SCOPE_PATH = new URL(self.registration.scope).pathname;

// Memoised handle on this version's cache (one caches.open, not one per fetch event). Reset on
// failure so a transient error doesn't poison the SW for its whole lifetime.
/** @type {Promise<Cache>|null} */
let _cacheHandle = null;
function openCache() {
    if (!_cacheHandle) _cacheHandle = caches.open(CACHE_NAME).catch(err => { _cacheHandle = null; throw err; });
    return _cacheHandle;
}

// Strip the `redirected` flag before caching or serving to a navigation: Firebase 301s /index.html
// → /, and a redirected response served to a navigation (redirect mode 'manual') errors on Safari.
/** @param {Response} res */
function unredirect(res) {
    return res.redirected
        ? new Response(res.body, { status: res.status, statusText: res.statusText, headers: res.headers })
        : res;
}

// The fallback for an asset this version's cache misses and the network cannot give: the NEWEST
// older app cache, never `caches.match()`, which returns the OLDEST copy (pwa.md), so HTML and JS/CSS
// fall back to the same older release. Any error → null, which every caller degrades from.
/** Parse 'myb-roster-v16.85' → [16, 85]; newest-first comparator for App caches. @param {string} name */
function _appCacheVersion(name) {
    const parts = name.slice('myb-roster-v'.length).split('.');
    return [parseInt(parts[0], 10) || 0, parseInt(parts[1], 10) || 0];
}
/** @param {string} a @param {string} b */
function compareAppCacheDesc(a, b) {
    const [aMajor, aMinor] = _appCacheVersion(a);
    const [bMajor, bMinor] = _appCacheVersion(b);
    return (bMajor - aMajor) || (bMinor - aMinor);
}
/** @param {RequestInfo} request @param {CacheQueryOptions} [opts] @returns {Promise<Response|null>} */
async function matchNewestManagedCache(request, opts) {
    try {
        const names = (await caches.keys())
            // App caches are 'myb-roster-v<ver>'. The SDK cache is 'myb-roster-sdk-v<ver>' — its
            // 12th char is 's', not 'v', so startsWith('myb-roster-v') already excludes it. This
            // version's or an OLDER one's only: a NEWER release's cache (its worker installed in
            // another tab, this one not yet replaced) would put that release's file under this one's.
            .filter(name => name.startsWith('myb-roster-v')
                && (name === CACHE_NAME || isOlderVersion(name.slice('myb-roster-v'.length), APP_VERSION)))
            .sort(compareAppCacheDesc);
        for (const name of names) {
            const cache = await caches.open(name);
            const hit = await cache.match(request, opts);
            if (hit) return hit;
        }
    } catch (_e) { /* broken Cache Storage → null; caller degrades to network/Response.error */ }
    return null;
}

// The Firebase SDK's own cache (pwa.md): NOT the app cache, so an app bump never refetches it. The
// constant is WRITTEN from firebase-client.js's imports: move the SDK there, then npm run generate:copies.
const FIREBASE_SDK_VERSION = '13.4.0'; // GENERATED from firebase-client.js by npm run generate:copies
const SDK_CACHE_NAME = `myb-roster-sdk-v${FIREBASE_SDK_VERSION}`;
const SDK_URL_PREFIX = `https://www.gstatic.com/firebasejs/${FIREBASE_SDK_VERSION}/`;
const SDK_ASSETS = ['firebase-app.js', 'firebase-auth.js', 'firebase-firestore.js', 'firebase-storage.js']
    .map(f => SDK_URL_PREFIX + f);

// GENERATED app files: npm run generate:copies writes every line down to the END marker, from each app page, its stylesheets and its imports (scripts/app-pages.mjs). Never edit them by hand.
const APP_FILES = [
    'index.html',
    'admin.html',
    'paycalc.html',
    'operations.html',
    'settings.html',
    'link-designer.html',
    'trains.html',
    'newlink.html',
    'links-selector.html',
    'admin-bulk.css',
    'admin-grid.css',
    'admin-layouts.css',
    'admin-leave.css',
    'admin-saved.css',
    'admin-staged.css',
    'admin.css',
    'index-layouts.css',
    'index-loading.css',
    'index-panels.css',
    'index-print.css',
    'index-satin.css',
    'index-team.css',
    'index-viewers.css',
    'index.css',
    'link-designer-satin.css',
    'link-designer.css',
    'links-selector-satin.css',
    'links-selector.css',
    'newlink-satin.css',
    'newlink.css',
    'operations-accounts.css',
    'operations-leave.css',
    'operations-reports.css',
    'operations-review.css',
    'operations-roster.css',
    'operations-satin.css',
    'operations.css',
    'paycalc-fields.css',
    'paycalc-hours.css',
    'paycalc-layouts.css',
    'paycalc-panels.css',
    'paycalc-result.css',
    'paycalc-satin.css',
    'paycalc.css',
    'settings-satin.css',
    'settings.css',
    'shared-base.css',
    'shared-cards.css',
    'shared-header.css',
    'shared-login.css',
    'shared-nav.css',
    'shared-overlays.css',
    'shared-satin.css',
    'shared.css',
    'trains-satin.css',
    'trains.css',
    'about-lightbox.js',
    'account-calls.js',
    'admin-al-banner.js',
    'admin-al-projection.js',
    'admin-al-spare-note.js',
    'admin-al-week-save.js',
    'admin-al-year.js',
    'admin-al.js',
    'admin-app.js',
    'admin-booked-periods.js',
    'admin-boot.js',
    'admin-bulk-apply.js',
    'admin-bulk-bar.js',
    'admin-confirm-bar.js',
    'admin-day-change.js',
    'admin-day-pills.js',
    'admin-deep-link.js',
    'admin-feedback.js',
    'admin-leave-year-save.js',
    'admin-leave-year.js',
    'admin-override-coverage.js',
    'admin-override-store.js',
    'admin-overrides.js',
    'admin-own-write.js',
    'admin-period-dates.js',
    'admin-period-delete.js',
    'admin-range-booking.js',
    'admin-rangepicker.js',
    'admin-save-receipt.js',
    'admin-saved-changes-render.js',
    'admin-saved-changes.js',
    'admin-shift-rules.js',
    'admin-shift-types.js',
    'admin-sick.js',
    'admin-time-inputs.js',
    'admin-tips.js',
    'admin-week-collect.js',
    'admin-week-editor.js',
    'admin-week-row-state.js',
    'admin-week-save-flow.js',
    'admin-week-swipe.js',
    'al-allowance-figures.js',
    'al-allowance-read.js',
    'al-allowance-state.js',
    'al-contract.js',
    'al-entitlement.js',
    'al-leave-compare.js',
    'al-leave-file.js',
    'al-leave-log.js',
    'al-leave-plan.js',
    'al-leave-save.js',
    'al-leave-words.js',
    'al-swapped-days.js',
    'analytics-client.js',
    'auth-identity.js',
    'auth-policy.js',
    'auth-state-core.js',
    'auth-state.js',
    'calendar-about.js',
    'calendar-access-core.js',
    'calendar-access-state.js',
    'calendar-access.js',
    'calendar-al-lightbox.js',
    'calendar-app.js',
    'calendar-data-state.js',
    'calendar-day-sheet.js',
    'calendar-doc-access.js',
    'calendar-doc-viewer.js',
    'calendar-drawer.js',
    'calendar-first-grant.js',
    'calendar-huddle-viewer.js',
    'calendar-initial-fetch.js',
    'calendar-keyboard.js',
    'calendar-legend.js',
    'calendar-lock-cards.js',
    'calendar-lock-slot.js',
    'calendar-member-messages.js',
    'calendar-member.js',
    'calendar-month-jump.js',
    'calendar-month-nav.js',
    'calendar-notices.js',
    'calendar-notif-prompt.js',
    'calendar-overrides.js',
    'calendar-own-copy.js',
    'calendar-redraw.js',
    'calendar-renderer.js',
    'calendar-snapshot.js',
    'calendar-state.js',
    'calendar-swipe-hint.js',
    'calendar-swipe.js',
    'calendar-team-chrome.js',
    'calendar-team-onwith.js',
    'calendar-team-view.js',
    'calendar-team-week.js',
    'calendar-tips.js',
    'card-collapse.js',
    'christmas-leave.js',
    'claim-retry.js',
    'client-errors.js',
    'clock-input.js',
    'date-format.js',
    'date-picker.js',
    'display-mode.js',
    'doc-dates.js',
    'doc-retention.js',
    'doc-upload.js',
    'document-url.js',
    'documents-client.js',
    'drawer-drag.js',
    'error-reporter.js',
    'feedback-line.js',
    'festive.js',
    'fetch-timeout.js',
    'firebase-client.js',
    'function-url.js',
    'glossary.js',
    'guide-index.js',
    'guide-search.js',
    'huddle-table-grid.js',
    'huddle.js',
    'install-prompt.js',
    'last-error.js',
    'leave-year.js',
    'link-designer-action-words.js',
    'link-designer-adjacency.js',
    'link-designer-analyse.js',
    'link-designer-analysis.js',
    'link-designer-app.js',
    'link-designer-boot.js',
    'link-designer-brush-bar.js',
    'link-designer-build-button.js',
    'link-designer-build-press.js',
    'link-designer-compare-analysis.js',
    'link-designer-compare.js',
    'link-designer-concurrency.js',
    'link-designer-default-targets.js',
    'link-designer-deletion.js',
    'link-designer-demand.js',
    'link-designer-design-doc.js',
    'link-designer-design-header.js',
    'link-designer-design-library.js',
    'link-designer-design-load.js',
    'link-designer-design-naming.js',
    'link-designer-design-store.js',
    'link-designer-design.js',
    'link-designer-fatigue.js',
    'link-designer-generate.js',
    'link-designer-generator-targets.js',
    'link-designer-grid-cells.js',
    'link-designer-grid-input.js',
    'link-designer-grid.js',
    'link-designer-import.js',
    'link-designer-limits.js',
    'link-designer-orientation.js',
    'link-designer-paused.js',
    'link-designer-print-masthead.js',
    'link-designer-print.js',
    'link-designer-proposals.js',
    'link-designer-queued-saves.js',
    'link-designer-save-row.js',
    'link-designer-seed.js',
    'link-designer-shortlist.js',
    'link-designer-target-hours.js',
    'link-designer-target-sets-store.js',
    'link-designer-target-sets.js',
    'link-designer-tips.js',
    'link-designer-today.js',
    'link-designer-window-editor.js',
    'link-designer-window.js',
    'link-designer-working-state.js',
    'links-selector-app.js',
    'links-selector-boot.js',
    'links-selector-core.js',
    'links-selector-render.js',
    'links-selector-tips.js',
    'login-core.js',
    'login-markup.js',
    'login-overlay.js',
    'ls.js',
    'mirror-gate.js',
    'mirror-move-words.js',
    'nav-bell.js',
    'nav-destinations.js',
    'nav-drawer-lightboxes.js',
    'nav-guide-fold.js',
    'nav-guide-search.js',
    'nav-latest-doc.js',
    'nav-panel-markup.js',
    'nav-panel.js',
    'nav-rail.js',
    'newlink-app.js',
    'newlink-boot.js',
    'newlink-config.js',
    'newlink-data.js',
    'newlink-render.js',
    'newlink-tips.js',
    'newsletter-recency.js',
    'notice-archive.js',
    'notice-photo-viewer.js',
    'notif-card-core.js',
    'notif-card.js',
    'notif.js',
    'operations-account-setup.js',
    'operations-accounts.js',
    'operations-al-save.js',
    'operations-al-sheet.js',
    'operations-app.js',
    'operations-attention.js',
    'operations-boot.js',
    'operations-doc-links.js',
    'operations-doc-uploads.js',
    'operations-errors.js',
    'operations-reports.js',
    'operations-reset.js',
    'operations-roster-upload.js',
    'operations-speed.js',
    'operations-status-chips.js',
    'operations-tips.js',
    'operations-usage.js',
    'other-day.js',
    'overflow-hint.js',
    'overlay-focus.js',
    'overlay-history.js',
    'overlay-panel-scroll.js',
    'overlay.js',
    'override-compare.js',
    'override-id.js',
    'override-utils.js',
    'own-password.js',
    'own-writes.js',
    'page-session.js',
    'page-start.js',
    'password-force.js',
    'pay-audience.js',
    'paycalc-app.js',
    'paycalc-backpay-accrual.js',
    'paycalc-backpay-state.js',
    'paycalc-backpay.js',
    'paycalc-boot.js',
    'paycalc-breakdown.js',
    'paycalc-calc.js',
    'paycalc-calculate.js',
    'paycalc-card-inputs.js',
    'paycalc-clear-confirm.js',
    'paycalc-disclosures.js',
    'paycalc-fill-year.js',
    'paycalc-form-data.js',
    'paycalc-format.js',
    'paycalc-grade-setting.js',
    'paycalc-grade.js',
    'paycalc-help.js',
    'paycalc-hpp-prior.js',
    'paycalc-hpp-reads.js',
    'paycalc-hpp-schedule.js',
    'paycalc-hpp.js',
    'paycalc-inputs.js',
    'paycalc-inventory.js',
    'paycalc-lightboxes.js',
    'paycalc-migrations.js',
    'paycalc-money-banner.js',
    'paycalc-payslip-header.js',
    'paycalc-pension.js',
    'paycalc-period-merge.js',
    'paycalc-periods.js',
    'paycalc-result-headline.js',
    'paycalc-role-card.js',
    'paycalc-roster-hint.js',
    'paycalc-roster-suggestions.js',
    'paycalc-save-line.js',
    'paycalc-settings.js',
    'paycalc-sticky-total.js',
    'paycalc-store.js',
    'paycalc-transfer-card.js',
    'paycalc-transfer.js',
    'paycalc-unread.js',
    'paycalc-year-card.js',
    'paycalc-year-summary.js',
    'paycalc-ytd-card.js',
    'pdf-viewer-core.js',
    'pdf-viewer.js',
    'perf-reporter.js',
    'perf-stats.js',
    'print-guard.js',
    'print-notice.js',
    'role-card.js',
    'roster-alignment.js',
    'roster-cell-rules.js',
    'roster-cycle-data.js',
    'roster-data.js',
    'roster-entry-control.js',
    'roster-import-save.js',
    'roster-member-data.js',
    'roster-review-rows.js',
    'roster-review-states.js',
    'roster-roles.js',
    'satin-boot-calendar.js',
    'satin-boot.js',
    'satin-common.js',
    'satin-dress-admin.js',
    'satin-dress-calendar.js',
    'satin-dress-cards.js',
    'satin-dress-link-designer.js',
    'satin-dress-links-selector.js',
    'satin-dress-newlink.js',
    'satin-dress-operations.js',
    'satin-dress-paycalc.js',
    'satin-dress-settings.js',
    'satin-dress-trains.js',
    'satin-early.js',
    'satin-flag.js',
    'select-sheet.js',
    'session.js',
    'settings-app.js',
    'settings-boot.js',
    'settings-install-card.js',
    'settings-password-card.js',
    'settings-status.js',
    'settings-tips.js',
    'sheet-drag.js',
    'shift-words.js',
    'silent-sign-in.js',
    'slow-save.js',
    'splash-watchdog.js',
    'status-text.js',
    'storage-keys.js',
    'storage-utils.js',
    'sw-register.js',
    'team-overlap.js',
    'text-scale.js',
    'timetable-notice-words.js',
    'tips-lightbox.js',
    'trains-app.js',
    'trains-boot.js',
    'trains-cards.js',
    'trains-change.js',
    'trains-data.js',
    'trains-grid-mirror.js',
    'trains-headlines.js',
    'trains-journey.js',
    'trains-next-card.js',
    'trains-next.js',
    'trains-question.js',
    'trains-render-journey.js',
    'trains-render.js',
    'trains-routes.js',
    'trains-station-search.js',
    'trains-stations.js',
    'trains-status.js',
    'trains-tips.js',
    'trains-verdict.js',
    'trains-weekdays.js',
    'two-tap.js',
    'typed-since.js',
    'unsaved-draft.js',
    'upload-commit.js',
    'usage-reporter.js',
    'usage-stats.js',
    'warm-connections.js',
    'write-gate.js',
];
// END GENERATED app files
// The same-origin app files served from this version's cache (matched SCOPE-RELATIVE). Each must ALSO
// be in a precache list (CORE_ASSETS / SUPPLEMENTARY_ASSETS), or it is never precached. The
// sw-asset-check test and deploy-mirror.yml parse this array by name.
const MANAGED_FILES = [
    'paycalc-guide.html',
    'fip-guide.html', 'staff-guide.html',
    'railcard-guide.html', 'rangers-guide.html',
    'guide-chips.js', 'guide-print.js', 'guide-back.js', 'fip-guide.js', 'legacy-redirect.js', 'guide-shell.css',
    'satin-dress-guides.js', 'guide-satin.css',
    'staff-guide.css', 'paycalc-guide.css', 'railcard-guide.css', 'rangers-guide.css', 'fip-guide.css', 'guide-doc.css',
    'purify.es.mjs',
    'moved.html', 'mirror-moved.css',
    ...APP_FILES,
];

// Precached by the warm-up, one file at a time in batches, so a 404 or a blip skips that one file
// (retried on the next wake) rather than aborting the warm-up.
const CORE_ASSETS = [
    "./manifest.json",
    ...APP_FILES.map(f => `./${f}`),
];

// The guides with their scripts and styles, and the vendored DOMPurify — warmed after the core files.
const SUPPLEMENTARY_ASSETS = [
    "./paycalc-guide.html",
    "./fip-guide.html",
    "./staff-guide.html",
    "./railcard-guide.html",
    "./rangers-guide.html",
    // The legacy URLs (two guides, since v27.10 the old address of the Link Designer, and since v28.16 the
    // archived Overtime page), cached so an old bookmark lands offline. WHAT is cached differs by origin: on
    // the Pages mirror, which serves no redirect rules, it is the ~3 KB stub itself; on Firebase Hosting the
    // fetch follows the 301, so it is the DESTINATION page, re-wrapped (unredirect) under the old address —
    // the right page, shown at the old URL. The Overtime one also stops an update falling back to the
    // previous release's cached page, whose modules no longer link against this release's.
    // Do NOT write a quoted string in a comment here: the ghost-entry check parses quoted paths.
    "./guide.html",
    "./fip.html",
    "./links.html",
    "./overtime.html",
    // What a computer at the Pages mirror is sent to instead of the app (mirror-gate.js, v28.81).
    "./moved.html",
    "./mirror-moved.css",
    "./legacy-redirect.js",
    "./guide-chips.js",
    "./guide-print.js",
    "./guide-back.js",
    "./fip-guide.js",
    "./satin-dress-guides.js",
    "./guide-shell.css",
    "./guide-satin.css",
    "./staff-guide.css",
    "./paycalc-guide.css",
    "./railcard-guide.css",
    "./rangers-guide.css",
    "./fip-guide.css",
    "./guide-doc.css",
    "./purify.es.mjs",
];

// ⚠ A changed font or icon must be RENAMED as well as bumped: they warm through the HTTP cache
// (max-age=1y immutable), so new bytes under the old name would refill the cache from a year-old copy.
const FONT_ASSETS = [
    "./fonts/inter-latin.woff2",
];

// The photos a page shows, from `images/`, so a notice opened for the first time offline still shows its picture (owner,
// 4 Dec 2026). Warmed like app code, not like an icon: `.webp` is not immutable in firebase.json, so the HTTP cache may be
// stale. A notice's photo goes when its notice does — the ghost-entry check fails on a listed file that has gone, and
// sw-asset-check.test.mjs on a page showing an `images/` file that is not listed.
const IMAGE_ASSETS = [
    "./images/notices/balcombe-street-full.webp",
    "./images/notices/great-central-1961.webp",
    "./images/notices/boston-place-2011.webp",
    "./images/notices/watkins-tower-1900.webp",
    "./images/notices/marylebone-1981.webp",
    "./images/notices/marylebone-1992.webp",
    "./images/notices/marylebone-2020.webp",
    "./images/notices/west-hampstead-2021.webp",
    "./images/notices/baker-street-2014.webp",
    "./images/notices/adrian-shooter-bust-2024.webp",
    "./images/notices/marylebone-platforms-5-6-2006.webp",
    "./images/notices/dickens-panel-2011.webp",
];

const ICON_ASSETS = [
    "./icon-v2-120.png",
    "./icon-v2-152.png",
    "./icon-v2-167.png",
    "./icon-v2-180.png",
    "./icon-v2-192.png",
    "./icon-v2-512.png",
    "./icon-v2-badge.png",
];

// ============================================
// INSTALL — activate immediately; precache happens AFTER activation (see below)
// ============================================
// ⚠ Do not precache here: a worker cannot leave 'installing' until install's waitUntil settles, so
// that held every update behind the whole app's re-fetches (pwa.md → Update lifecycle).
self.addEventListener("install", () => {
    console.log(`[SW ${APP_VERSION}] Installing (instant — precache deferred to post-activation)`);
    self.skipWaiting();
});

// Written ONLY when a warm-up cached EVERY asset; its absence on startup means retry. No page asks for it.
const PRECACHE_MARKER = './__precache-complete';

// The in-flight warm-up. The fetch handler holds it in event.waitUntil, because a detached promise has
// no lifetime guarantee: Chrome kills an idle SW ~30 s after the last event settles.
/** @type {Promise<void>|null} */
let _warmupInFlight = null;

/** Start (or join) the cache warm-up — DETACHED, never inside install's or activate's waitUntil
 *  (pwa.md). The marker, the startup re-check and the fetch handler's waitUntil make a killed or
 *  partial warm-up retry until complete. */
function startWarmup() {
    if (_warmupInFlight) return _warmupInFlight;
    _warmupInFlight = warmCacheAndSweepOld()
        .catch(err => console.warn(`[SW ${APP_VERSION}] cache warm-up failed (will retry on next SW start):`, err))
        .finally(() => { _warmupInFlight = null; });
    return _warmupInFlight;
}

/** Run precache fetches a few at a time, not all in parallel — the warm-up fires right after the
 *  post-update reload, and an unbounded burst starved the page's own critical path of the one
 *  mobile connection. Failures are recorded by the precache fn itself.
 *  @param {string[]} assets @param {(asset: string) => Promise<unknown>} precacheFn */
async function fetchInBatches(assets, precacheFn) {
    const BATCH = 8;
    for (let i = 0; i < assets.length; i += BATCH) {
        await Promise.allSettled(assets.slice(i, i + BATCH).map(precacheFn));
    }
}

/** May this response be CACHED under this path? A managed-device proxy can answer any URL with a 200
 *  login page; cached under a module path it poisons the version cache (SyntaxError → stuck splash).
 *  The extension is matched to its type family; a MISSING type is accepted, and an UNKNOWN extension
 *  only rejects html. It gates caching only, so a rejection costs a re-fetch, nothing more.
 *  @param {string} assetPath @param {Response} res */
function ctSafe(assetPath, res) {
    const ct = (res.headers.get('content-type') || '').toLowerCase();
    if (!ct) return true;   // missing type — trust a same-origin 200 (offline-first tolerance)
    const p = assetPath;
    const ends = (/** @type {string} */ s) => p.endsWith(s);
    if (ends('.html') || ends('/') || p === './') return ct.includes('text/html');
    if (ends('.mjs') || ends('.js'))               return ct.includes('javascript');
    if (ends('.css'))                              return ct.includes('text/css');
    if (ends('.json'))                             return ct.includes('json');   // application/json | manifest+json
    if (ends('.woff2'))                            return ct.includes('woff') || ct.includes('font');
    if (ends('.png'))                              return ct.includes('image/png');
    if (ends('.webp'))                             return ct.includes('image/webp');
    if (ends('.svg'))                              return ct.includes('svg') || ct.includes('xml');
    return !ct.includes('text/html');   // unknown extension — keep the original lenient reject-html rule
}

/** fetch, and hand the response to `store`, inside ONE hard timeout: one hung fetch (half-open TCP
 *  on flaky mobile) would stall its batch forever and pin the SW. The BODY is inside it too
 *  (fetch-timeout.js's rule), or a stalled body hangs `cache.put`. The abort rejects the put, and
 *  the per-asset .catch records a miss → normal retry-next-wake. */
async function fetchAndStore(/** @type {RequestInfo} */ req, /** @type {(res: Response) => any} */ store, ms = 30000) {
    if (typeof AbortController === 'undefined') return store(await fetch(req));
    const c = new AbortController();
    const t = setTimeout(() => c.abort(), ms);
    try { return await store(await fetch(new Request(req, { signal: c.signal }))); } finally { clearTimeout(t); }
}

async function warmCacheAndSweepOld() {
    const cache = await openCache();
    if (await cache.match(PRECACHE_MARKER)) return;   // already fully warmed + swept
    let allOk = true;
    // revalidate → cache:'no-cache' (app code, a 304 check); otherwise the HTTP cache, for the immutable
    // fonts and icons (FONT_ASSETS).
    const precache = (/** @type {string} */ asset, /** @type {boolean} */ revalidate) => (async () => {
        // The reloaded page fills this cache at the same moment: skip what is already there.
        if (await cache.match(asset)) return;
        await fetchAndStore(new Request(asset, revalidate ? { cache: 'no-cache' } : {}), res => {
            if (res.ok && ctSafe(asset, res)) return cache.put(asset, unredirect(res));
            allOk = false;   // non-ok OR wrong content-type (interstitial) — don't cache, don't sweep, retry next wake
            console.warn(`[SW ${APP_VERSION}] Asset cache skipped (${asset}): ${res.ok ? 'unexpected content-type' : `HTTP ${res.status}`}`);
        });
    })().catch(err => { allOk = false; console.warn(`[SW ${APP_VERSION}] Asset cache skipped (${asset}):`, err); });
    await fetchInBatches(CORE_ASSETS, a => precache(a, true));
    await fetchInBatches(SUPPLEMENTARY_ASSETS, a => precache(a, true));
    await fetchInBatches(IMAGE_ASSETS, a => precache(a, true));
    await fetchInBatches([...FONT_ASSETS, ...ICON_ASSETS], a => precache(a, false));
    // The SDK too, its failures tracked SEPARATELY (sdkOk) so the CDN can never hold the app sweep
    // hostage. Default cache mode: the URLs are immutable.
    let sdkOk = true;
    const sdkCache = await caches.open(SDK_CACHE_NAME);
    const precacheSdk = (/** @type {string} */ sdkUrl) => (async () => {
        if (await sdkCache.match(sdkUrl)) return;   // runtime route may have cached it already
        await fetchAndStore(sdkUrl, res => {
            if (res.ok && ctSafe(sdkUrl, res)) return sdkCache.put(sdkUrl, res);
            sdkOk = false;   // non-ok OR an HTML interstitial masquerading as the SDK module
            console.warn(`[SW ${APP_VERSION}] SDK cache skipped (${sdkUrl}): ${res.ok ? 'unexpected content-type' : `HTTP ${res.status}`}`);
        });
    })().catch(err => { sdkOk = false; console.warn(`[SW ${APP_VERSION}] SDK cache skipped (${sdkUrl}):`, err); });
    await fetchInBatches(SDK_ASSETS, precacheSdk);

    // Sweep each group once its REPLACEMENT is complete (old app caches are the fallback for an
    // incomplete one), the two decoupled. OLDER versions only: deleting every OTHER one let an old
    // worker's retried warm-up delete the NEWER cache — sw-internals.test.mjs has the sequence.
    const cacheNames = await caches.keys();
    await Promise.all(
        cacheNames
            .filter(name => (allOk && name.startsWith('myb-roster-v') && isOlderVersion(name.slice(12), APP_VERSION))
                         || (sdkOk && name.startsWith('myb-roster-sdk-v') && isOlderVersion(name.slice(16), FIREBASE_SDK_VERSION)))
            .map(name => {
                console.log(`[SW ${APP_VERSION}] Deleting old cache:`, name);
                return caches.delete(name);
            })
    );
    if (!allOk || !sdkOk) {
        // No marker, so the next start retries, fetching only the gaps.
        console.warn(`[SW ${APP_VERSION}] Warm-up incomplete (app ${allOk ? 'ok' : 'MISSES'}, sdk ${sdkOk ? 'ok' : 'MISSES'}) — will retry`);
        return;
    }
    await cache.put(PRECACHE_MARKER, new Response('1'));
    console.log(`[SW ${APP_VERSION}] Pre-cached (complete)`);
}

/** Dotted numeric versions ('25.06', '12.19.0'): is `a` older than `b`? Unparseable → false (keep it). @param {string} a @param {string} b */
function isOlderVersion(a, b) { const x = a.split('.').map(Number), y = b.split('.').map(Number); if ([...x, ...y].some(Number.isNaN)) return false; for (let i = 0; i < Math.max(x.length, y.length); i++) { const d = (x[i] || 0) - (y[i] || 0); if (d) return d < 0; } return false; }

// Runs on every wake, so a warm-up killed mid-run resumes. One cache.match when complete.
(async () => {
    try {
        const cache = await openCache();
        if (!(await cache.match(PRECACHE_MARKER))) startWarmup();
    } catch (_e) { /* best-effort */ }
})();

// ============================================
// ACTIVATE — claim all open tabs IMMEDIATELY; cache warm-up runs detached
// ============================================
// waitUntil holds ONLY the claim: fetch events queue until it settles, so a precache here would hang
// the reloaded page's every request.
self.addEventListener("activate", event => {
    console.log(`[SW ${APP_VERSION}] Activating — claiming clients`);
    event.waitUntil(Promise.all([
        self.clients.claim(),
        // Navigation Preload OFF, actively — the setting outlives the worker that set it (pwa.md).
        self.registration.navigationPreload
            ? self.registration.navigationPreload.disable().catch(() => {})
            : null,
    ]));
    startWarmup();
});

// ============================================
// FETCH — HTML/JS/CSS from this version's cache (fetched on a miss only), cache-first for SDK + stable assets
// ============================================
self.addEventListener("fetch", event => {
    // Keep an in-flight warm-up alive (_warmupInFlight). waitUntil throws if the event settled.
    if (_warmupInFlight) { try { event.waitUntil(_warmupInFlight); } catch (_e) { /* settled */ } }
    // Only handle same-origin GET requests — plus the pinned Firebase SDK modules.
    if (event.request.method !== "GET") return;
    const url = new URL(event.request.url);

    // The SDK: cache-first, a miss cached. During an SDK bump an old page's old URLs fail this prefix
    // check and pass through, fine for the seconds until the reload.
    if (url.href.startsWith(SDK_URL_PREFIX)) {
        event.respondWith(
            caches.open(SDK_CACHE_NAME).then(cache =>
                cache.match(event.request).then(cached => cached
                    || fetch(event.request).then(response => {
                        // ctSafe: never cache an HTML interstitial masquerading as an SDK module.
                        if (response && response.status === 200 && ctSafe(url.pathname, response)) {
                            const clone = response.clone();
                            cache.put(event.request, clone).catch(() => {});
                        }
                        return response;
                    })
                )
            // Terminal backstop: on a fully-broken Cache Storage the fallback lookup can ITSELF reject
            // (→ failed SDK import → app won't boot), and the fetch above may never have run. So catch
            // the lookup and end with a real network attempt, mirroring the doc branch.
            ).catch(() => caches.match(event.request).catch(() => null))
             .then(r => r || fetch(event.request).catch(() => Response.error()))
        );
        return;
    }
    // …and docs/ (the New link pack, read by pdf-viewer.js) is a document: to the network, never kept for a release.
    if (url.origin !== self.location.origin || url.pathname.startsWith(`${SCOPE_PATH}docs/`)) return;

    const path = url.pathname;
    const isDoc          = path === '/' || path.endsWith('/') || path.endsWith('.html');
    // Scope-relative so JS/CSS match under a sub-path (/roster-app/) too, not just root.
    const relPath        = path.startsWith(SCOPE_PATH) ? path.slice(SCOPE_PATH.length) : path.replace(/^\//, '');
    const isManagedAsset = MANAGED_FILES.includes(relPath);

    if (isDoc) {
        // A miss is network-first: 'no-cache' (a 304 when unchanged), stored, and a cached copy if the
        // network fails or passes 2 s. AbortController is feature-detected (it throws in an iOS < 15.1 SW).
        const controller = typeof AbortController !== 'undefined' ? new AbortController() : null;
        const freshReq   = new Request(event.request.url, {
            method:  event.request.method,
            headers: event.request.headers,
            mode:    event.request.mode === 'navigate' ? 'same-origin' : event.request.mode,
            cache:   'no-cache',
            ...(controller ? { signal: controller.signal } : {}),
        });
        // Shared fallback: serve cached app on network failure OR a broken-site response (4xx/5xx).
        // Only applies to document (navigation) requests — JS/CSS get Response.error() on failure.
        // A NAVIGATION, not just a page path (the outer `isDoc`): a page fetched by a script gets no offline page.
        const isNavigation = event.request.destination === 'document';
        const PAGE_FALLBACKS = [
            ['paycalc',    './paycalc.html',    'Pay Calculator hasn’t been saved on this device yet, so it needs a connection to open. Connect to Wi-Fi or mobile data, then tap Try again.'],
            ['operations', './operations.html', 'Operations hasn’t been saved on this device yet, so it needs a connection to open. Connect to Wi-Fi or mobile data, then tap Try again.'],
            ['settings',   './settings.html',   'Settings hasn’t been saved on this device yet, so it needs a connection to open. Connect to Wi-Fi or mobile data, then tap Try again.'],
            ['link-designer', './link-designer.html', 'The Link Designer hasn’t been saved on this device yet, so it needs a connection to open. Connect to Wi-Fi or mobile data, then tap Try again.'],
            ['trains',     './trains.html',     'Trains hasn’t been saved on this device yet, so it needs a connection to open. Connect to Wi-Fi or mobile data, then tap Try again.'],
            ['newlink',    './newlink.html',    'New CEA Link hasn’t been saved on this device yet, so it needs a connection to open. Connect to Wi-Fi or mobile data, then tap Try again.'],
            ['links-selector', './links-selector.html', 'The Links Selector hasn’t been saved on this device yet, so it needs a connection to open. Connect to Wi-Fi or mobile data, then tap Try again.'],
            ['admin',      './admin.html',       'Admin hasn’t been saved on this device yet, so it needs a connection to open. Connect to Wi-Fi or mobile data, then tap Try again.'],
            // The guides fall back to THEMSELVES (Nov 2026, owner): through the default, a guide the warm-up
            // had not reached was answered with the Calendar at the race. A stub falls back to its page.
            ['staff-guide',    './staff-guide.html',    'The Staff &amp; Admin Guide hasn’t been saved on this device yet, so it needs a connection to open. Connect to Wi-Fi or mobile data, then tap Try again.'],
            ['paycalc-guide',  './paycalc-guide.html',  'The Pay Calculator Guide hasn’t been saved on this device yet, so it needs a connection to open. Connect to Wi-Fi or mobile data, then tap Try again.'],
            ['railcard-guide', './railcard-guide.html', 'The Railcard Guide hasn’t been saved on this device yet, so it needs a connection to open. Connect to Wi-Fi or mobile data, then tap Try again.'],
            ['rangers-guide',  './rangers-guide.html',  'The Rangers &amp; Rovers Guide hasn’t been saved on this device yet, so it needs a connection to open. Connect to Wi-Fi or mobile data, then tap Try again.'],
            ['fip-guide',      './fip-guide.html',      'The FIP Travel Guide hasn’t been saved on this device yet, so it needs a connection to open. Connect to Wi-Fi or mobile data, then tap Try again.'],
            ['guide',          './staff-guide.html',    'The Staff &amp; Admin Guide hasn’t been saved on this device yet, so it needs a connection to open. Connect to Wi-Fi or mobile data, then tap Try again.'],
            ['fip',            './fip-guide.html',      'The FIP Travel Guide hasn’t been saved on this device yet, so it needs a connection to open. Connect to Wi-Fi or mobile data, then tap Try again.'],
            ['links',          './link-designer.html',  'The Link Designer hasn’t been saved on this device yet, so it needs a connection to open. Connect to Wi-Fi or mobile data, then tap Try again.'],
            ['moved',          './moved.html',          'This page hasn’t been saved on this device yet, so it needs a connection to open. Connect to Wi-Fi or mobile data, then tap Try again.'],
            ['overtime',       './index.html',          'The Calendar hasn’t been saved on this device yet, so it needs a connection to open. Connect to Wi-Fi or mobile data, then tap Try again.'],
        ];
        // Match the page by its exact path segment, not a substring — path.includes('admin') would mis-route
        // a future '/admin-report.html' to the wrong fallback (the class of the historical /admin-app.js MIME bug).
        const match      = isNavigation && PAGE_FALLBACKS.find(([seg]) => path.endsWith(`/${seg}.html`));
        const fallback   = match ? match[1] : (isNavigation ? './index.html' : null);
        const offlineMsg = match ? match[2] : 'The Calendar hasn’t been saved on this device yet, so it needs a connection to open. Connect to Wi-Fi or mobile data, then tap Try again.';
        // This version's cache first, then the newest older one (never caches.match — pwa.md); iOS can
        // evict ALL Cache Storage, so a synthesised page is the floor. ignoreSearch: navigations are
        // stored under the bare path. Every lookup is caught, so broken storage still reaches the floor.
        /** The best cached copy for this navigation, or null when there is NONE. */
        const findCachedFallback = () => openCache().then(c => c.match(event.request, { ignoreSearch: true })).catch(() => null)
            .then(r => r || matchNewestManagedCache(event.request, { ignoreSearch: true }))
            .then(r => r || (fallback ? openCache().then(c => c.match(fallback)).then(fr => fr || matchNewestManagedCache(fallback)).catch(() => null) : null))
            .then(r => r || null);
        /** The synthesised last resort, with a "Try again" that RELOADS: an installed app has
         *  no address bar, and a reload keeps the fragment a notification tap carried (#huddle), which
         *  a link built from the request could not — the fragment never reaches a service worker. The
         *  inline handler is allowed because a synthesised response carries no CSP. */
        const offlinePage = () => {
            if (!isNavigation) return Response.error();
            return new Response(
                `<!DOCTYPE html><html lang="en-GB"><head><meta charset="UTF-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>Offline — Marylebone Roster</title></head><body style="font-family:sans-serif;padding:20px"><h1>Offline</h1><p>${offlineMsg}</p><p><button type="button" onclick="location.reload()" style="font:inherit;padding:8px 14px">Try again</button></p></body></html>`,
                { headers: { 'Content-Type': 'text/html', 'Cache-Control': 'no-store' }, status: 200 }
            );
        };
        event.respondWith((async () => {
            // ── A HELD PAGE IS SERVED AT ONCE, AND NOTHING IS FETCHED (pwa.md). EXACT-page match only:
            // '/' also tries './index.html'; never map one page to another here (that is the OFFLINE
            // fallback). Broken storage DEGRADES to the network: a rejected navigation shows the
            // browser's own error page, and the splash never loads.
            const cache = await openCache().catch(() => null);
            const cachedDoc = cache
                ? (await cache.match(event.request, { ignoreSearch: true }).catch(() => null)
                    || (relPath === '' ? await cache.match('./index.html').catch(() => null) : null))
                : null;
            if (cachedDoc) return cachedDoc;
            // ── A MISS (first visit, evicted storage, a page the warm-up has not reached) ──
            let networkSettled = false;
            let viaPreload = false;   // a preload answer may be the browser's HTTP cache — see below
            const networkPromise = (event.preloadResponse
                // The preload promise RESOLVES undefined when preload is off (→ our own fetch) but
                // REJECTS when the preload request errors — so it needs a reject handler too, or an
                // ONLINE user would get the offline page. Two-arg .then (not trailing .catch) so a
                // genuine offline fetch rejection still propagates instead of re-fetching.
                ? event.preloadResponse.then(pre => (pre ? ((viaPreload = true), pre) : fetch(freshReq)), () => fetch(freshReq))
                : Promise.resolve().then(() => fetch(freshReq))
            ).then(response => {
                networkSettled = true;
                // Only cache a genuine HTML document: a 200 that is NOT html (a host interstitial, a
                // JSON error page) would be served for the life of the version cache. A MISSING
                // content-type still caches (offline-first tolerance); only a clearly-non-html one is skipped.
                const ct = response ? (response.headers.get('content-type') || '') : '';
                // NEVER A PRELOAD ANSWER (preload is off, but one may arrive): it may be last release's page
                // from the HTTP cache. Serve it; STORE a NEW Request (the race aborts freshReq). Stored under
                // the bare path (query stripped) — findCachedFallback matches ignoreSearch.
                if (response && response.status === 200 && (!ct || ct.includes('text/html'))) {
                    const store = viaPreload
                        ? fetch(new Request(event.request.url, { headers: event.request.headers, mode: 'same-origin', cache: 'no-cache' })).then(r => (r && r.status === 200 && /text\/html|^$/.test(r.headers.get('content-type') || '') ? r : null)).catch(() => null)
                        : Promise.resolve(response.clone());
                    event.waitUntil(store.then(r => r && openCache().then(c => c.put(url.origin + url.pathname, unredirect(r))))
                        .catch(err => console.warn(`[SW ${APP_VERSION}] cache.put failed (quota?):`, err)));
                }
                return response;
            }, err => { networkSettled = true; throw err; });
            // Keep the SW alive so a late network result on a MISS still reaches the cache for the
            // next open (a preload response cannot be aborted anyway, so consuming it is free).
            try { event.waitUntil(networkPromise.catch(() => null)); } catch (_e) { /* settled */ }

            // The 2 s race only when there is something to fall back to: with nothing cached it would
            // serve "Offline" to an ONLINE member on a slow connection, so it waits for the network.
            const fallbackDoc = await findCachedFallback();
            if (!fallbackDoc) {
                let response;
                try { response = await networkPromise; }
                catch (_err) { return offlinePage(); }
                return finishNetworkDoc(response);
            }

            // The abort is GUARDED on networkSettled: firing it after the response resolved would
            // kill the body mid-stream (a response arriving at ~1999ms destroyed by the 2000ms abort).
            const timeout = new Promise(resolve => setTimeout(() => {
                if (!networkSettled && controller) controller.abort();
                resolve('timeout');
            }, 2000));

            let response;
            try {
                const winner = await Promise.race([networkPromise, timeout]);
                if (winner === 'timeout') { console.log(`[SW ${APP_VERSION}] Offline/timeout — serving from cache:`, path); return fallbackDoc; }
                response = winner;
            } catch (_err) {
                console.log(`[SW ${APP_VERSION}] Offline/timeout — serving from cache:`, path);
                return fallbackDoc;
            }
            return finishNetworkDoc(response);
        })().catch(() => fetch(event.request).catch(() => Response.error())));
        // Ultimate backstop: if ANYTHING in the doc branch rejects, degrade to a plain network
        // fetch, then a network-error response — never a rejected navigation.

        /** What a network answer for a document becomes. Shared by the two cache-miss paths above. @param {Response} response */
        function finishNetworkDoc(response) {
            if (response && response.status === 200) return unredirect(response);
            // A redirect under redirect-mode 'manual' surfaces as 'opaqueredirect' (status 0). Pass it
            // straight through so the BROWSER follows it: treated as a broken-site response, every
            // installed-PWA launch (start_url ./index.html → Firebase 301 → /) took the cache fallback.
            if (response && response.type === 'opaqueredirect') return response;
            // A 4xx/5xx for a navigation: the cached app if there is one (a tap still opens the app when
            // the site is down), otherwise the SERVER'S answer, not "Offline" on a device that is online.
            if (event.request.destination === 'document' && response && !response.ok) {
                console.log(`[SW ${APP_VERSION}] Navigation got ${response.status} — falling back to cache:`, path);
                return findCachedFallback().then(r => r || response);
            }
            return response;
        }
    } else if (isManagedAsset) {
        // JS/CSS: respond from this version's cache when the file is there, and fetch nothing; on a
        // cold cache, wait for the network (the note below says why a held file is never refreshed).
        event.respondWith((async () => {
            const cache   = await openCache();
            const cached  = await cache.match(event.request);
            // A CACHED FILE IS SERVED AND LEFT ALONE — no background refresh (pwa.md: it put two
            // releases in one cache). A miss is fetched `no-cache` and stored, through `new Request(url,
            // …)`, not opts on the existing Request (pwa.md → SW new Request(url) fetch pattern).
            let network = null;
            if (!cached) {
                network = fetch(new Request(event.request.url, {
                    cache:       'no-cache',
                    credentials: event.request.credentials,
                    mode:        event.request.mode === 'navigate' ? 'same-origin' : event.request.mode,
                }))
                    .then(response => {
                        // ctSafe: never cache a proxy interstitial under a JS/CSS path.
                        if (response && response.status === 200 && ctSafe(relPath, response)) {
                            cache.put(event.request, response.clone())
                                .catch(err => console.warn(`[SW ${APP_VERSION}] cache.put failed (quota?):`, err));
                        }
                        return response;
                    })
                    .catch(() => null);
            }
            if (cached) return cached;
            // Cold current-version cache: prefer a GOOD (2xx) network response; on a 4xx/5xx (a
            // transient 502 mid-deploy) fall back to the NEWEST older cached copy
            // (matchNewestManagedCache) — a bad response to a <script type=module> would stick the splash.
            const net = await network;
            return (net && net.ok ? net : null) || (await matchNewestManagedCache(event.request)) || Response.error();
        })().catch(() => caches.match(event.request).catch(() => null)
            .then(r => r || fetch(event.request).catch(() => Response.error()))));
        // A rejected respondWith for a <script type=module> breaks the module graph and sticks the
        // splash, so a broken Cache Storage must degrade: the backstop's own lookup is caught, and it
        // ends with a real network attempt (an online device with wedged storage still gets its modules).
    } else {
        // Cache-first: icons/fonts/manifest from THIS version's cache, then the newest older one — never a bare
        // caches.match(), the OLDEST release's copy (manifest.json is precached in each); a miss is fetched `no-cache`.
        event.respondWith(
            openCache().then(cache => cache.match(event.request)).then(hit => hit || matchNewestManagedCache(event.request))
                .then(cached => cached || fetch(new Request(event.request.url, { cache: 'no-cache', credentials: event.request.credentials,
                    mode: event.request.mode === 'navigate' ? 'same-origin' : event.request.mode })).then(response => {
                        // ctSafe: never cache a proxy interstitial under an icon/font/manifest path.
                        if (response && response.status === 200 && ctSafe(url.pathname, response)) {
                            const clone = response.clone();
                            // Best-effort: an unguarded put would reject (quota / broken storage) unhandled.
                            openCache().then(cache => cache.put(event.request, clone)).catch(() => {});
                        }
                        return response;
                    }))
                // As the other branches: on broken storage or an offline miss, degrade (the lookup
                // guarded, then a network attempt) — never a rejected respondWith.
                .catch(() => caches.match(event.request).catch(() => null)
                    .then(r => r || fetch(event.request).catch(() => Response.error())))
        );
    }
});

// ============================================
// MESSAGE — SKIP_WAITING
// ============================================
// Sent by the app if it detects a waiting SW: covers the rare case where install's skipWaiting() did not
// auto-activate (multiple tabs, older Chrome).
self.addEventListener("message", event => {
    if (event.data && event.data.type === "SKIP_WAITING") {
        console.log(`[SW ${APP_VERSION}] SKIP_WAITING received — activating`);
        self.skipWaiting();
    }
    // No REVALIDATION_COUNT reply any more: an older page that still asks gets none and records nothing.
});

// ============================================
// PUSH — incoming notifications (every notifying feature)
// ============================================
// Payload { title, body, url, tag } from buildPushPayload. tag is one per feature (the table in
// .claude/rules/notifications.md), or 'update' for a push with no readable data; a repeat of a tag
// replaces the earlier notification rather than stacking.
self.addEventListener("push", event => {
    // Neutral defensive fallback for a data-less / unparseable push — we can't know the feature, so
    // do NOT assume a Huddle (it would collide with real Huddle notifications). Well-formed payloads
    // come from buildPushPayload (functions/push-notices.js) and Object.assign over these defaults.
    /** @type {{ title: string, body: string, url?: string, tag?: string }} */
    let data = { title: "Marylebone Roster", body: "Open the app for the latest update." };
    try { if (event.data) Object.assign(data, event.data.json()); } catch (_) {}

    const url = data.url || "./";
    // Prefer explicit tag from payload; infer from the URL for legacy payloads; else a neutral tag
    // (NOT 'huddle') so an unidentified push never replaces/mislabels a real Huddle notification.
    const tag = data.tag || (url.includes('paycalc') ? 'pay-reminder' : 'update');

    event.waitUntil(
        self.registration.showNotification(data.title, {
            body:    data.body,
            // Without 'icon' iOS shows a globe. Against the scope, not the origin: on the Pages
            // mirror the bare origin is a different, empty site. registration.scope ends in '/'.
            icon:    `${self.registration.scope}icon-v2-192.png`,
            // Monochrome white-on-transparent silhouette — Android masks the badge to one colour in
            // the status bar, so the full-colour icon-192 produced a muddy blob (notifications.md).
            badge:   `${self.registration.scope}icon-v2-badge.png`,
            tag,
            renotify: true,           // still vibrates/sounds even if replacing
            data:     { url },
        })
    );
});

// A tap brings the payload's page to the front. iOS-safe order: focus the window FIRST, then navigate
// (navigate() on an unfocused window is dropped on iOS). includeUncontrolled is omitted: on iOS it can
// return stale clients that accept navigate() and never render. A tap lands within scope, never the
// bare origin (on the Pages mirror, a different, empty site).
const APP_SCOPE = self.registration.scope;
// Pages a push payload may open, RELATIVE to APP_SCOPE ('' = the root): only the page, query and hash
// are taken and RE-BASED onto this install's scope, never the payload's origin or path.
// Listing a page is not an access grant: it only decides which in-scope page a payload may open,
// and each page runs its own gate (operations.html, the admin's reset-request queue, is only ever
// SENT to the admin's own devices). It matches notifications.md → "Deep link" entry for entry
// (sw-asset-check.test.mjs).
const SAFE_NOTIFICATION_PAGES = ['', 'paycalc.html', 'operations.html', 'settings.html', 'trains.html', 'newlink.html'];

self.addEventListener("notificationclick", event => {
    event.notification.close();
    const rawUrl = (event.notification.data && event.notification.data.url) || APP_SCOPE;
    let targetUrl = APP_SCOPE;   // safe default: the app root within scope (never the bare origin → 404)
    try {
        const parsed = new URL(rawUrl, APP_SCOPE);
        const page   = parsed.pathname.split('/').pop() || '';   // 'paycalc.html' | '' (app root)
        if (SAFE_NOTIFICATION_PAGES.includes(page)) {
            // Re-base onto THIS scope, e.g. …/roster-app/#huddle or …/roster-app/paycalc.html?payday=…
            targetUrl = APP_SCOPE + page + parsed.search + parsed.hash;
        }
    } catch (_) { /* keep the APP_SCOPE default */ }
    event.waitUntil(
        clients.matchAll({ type: 'window' }).then(list => {
            // Find any open window belonging to this app
            const win = list.find(c => c.url.startsWith(APP_SCOPE));
            if (win) {
                // focus() rejects on a stale iOS handle, and resolves null on a battery-frozen
                // Android window: either way, open a window instead.
                return win.focus().then(focusedClient => {
                    if (!focusedClient) return clients.openWindow(targetUrl);
                    // Ask before navigating: a busy page is left alone and asked (sw-register.js).
                    return askIfBusy(focusedClient, targetUrl).then(busy => {
                        if (busy) { focusedClient.postMessage({ type: 'myb-open-later', url: targetUrl }); return undefined; }
                        return navigateOrOpen(focusedClient);
                    });
                }).catch(() => clients.openWindow(targetUrl));
            }
            return clients.openWindow(targetUrl);
        })
    );

    /** @param {WindowClient} focusedClient */
    function navigateOrOpen(focusedClient) {
        // ALWAYS navigate, never compare focusedClient.url first: Client.url is the CREATION url and
        // misses the huddle viewer's hash-strip, so a repeat #huddle tap compared equal and did nothing.
        // A hash-only navigate is same-document, and the viewer strips its hash, so hashchange re-fires.
        if ('navigate' in focusedClient) {
            return focusedClient.navigate(targetUrl)
                .catch(() => clients.openWindow(targetUrl));
        }
        return clients.openWindow(targetUrl);   // navigate() unsupported: a fresh window, not a dead tap
    }
});

/** Is a window holding unsaved work or a save in flight? Unanswered in 500 ms → false. @param {Client} client @param {string} targetUrl */
function askIfBusy(client, targetUrl) {
    return new Promise(resolve => {
        try {
            const channel = new MessageChannel();
            const done = (/** @type {boolean} */ v) => { channel.port1.close(); resolve(v); };
            channel.port1.onmessage = (e) => done(!!(e.data && e.data.busy));
            client.postMessage({ type: 'myb-busy?', url: targetUrl }, [channel.port2]);   // where the tap goes (sw-register.js)
            setTimeout(() => done(false), 500);   // a settled promise ignores the later call
        } catch (_) { resolve(false); }
    });
}

// THE SUBSCRIPTION ROTATED UNDER US: re-subscribe with the key the OLD one
// carried — this file holds no copy of the VAPID key — or take the ready-made `newSubscription`.
// notif.js re-saves the server record at once when the live endpoint differs from the one it last
// saved. Full account: .claude/rules/notifications.md → "When the push service rotates a subscription".
self.addEventListener("pushsubscriptionchange", event => {
    const oldSub = event.oldSubscription;
    const key = oldSub && oldSub.options && oldSub.options.applicationServerKey;
    const renewed = event.newSubscription
        ? Promise.resolve(event.newSubscription)
        : (key ? self.registration.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: key })
               : Promise.resolve(null));
    event.waitUntil(renewed.catch(err => console.warn(`[SW ${APP_VERSION}] push re-subscribe failed:`, err && err.message)));
});
