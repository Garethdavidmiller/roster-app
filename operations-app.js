// @ts-check
/**
 * operations-app.js — Coordinator for operations.html.
 *
 * Owns: what its access gate does with a non-admin (admin.html — the gate, the in-place sign-in and
 *   the Firebase Auth re-establishment are page-start.js's), and the page's wiring: card order, the
 *   collapse toggles, the deep links and the Needs-attention strip's feeds.
 * Does NOT own: Huddle upload logic (huddle.js), roster PDF pipeline
 *   (operations-roster-upload.js), staff auth setup (operations-account-setup.js), the three reporting cards
 *   (operations-errors.js, -usage.js, -speed.js), the Needs-attention strip (operations-attention.js), the
 *   Account status and reset-request cards (operations-accounts.js) or what Reset asks and says (operations-reset.js).
 * Edit here for: page-level session handling, card order, nav wiring.
 */

import { auth, getLatestHuddle, getLatestCircular, getLatestNewsletter, db, collection, getDocs, COLLECTIONS } from './firebase-client.js';
import { initErrorLog } from './operations-errors.js';
import { createAttentionStrip, reportLoginAccounts, withdrawLoginAccounts } from './operations-attention.js';
import { initUsageCard } from './operations-usage.js';
import { initPageSpeedCard } from './operations-speed.js';
import { markPageReady } from './perf-reporter.js';
import { initRosterUpload, rosterUploadWork } from './operations-roster-upload.js';
import { functionUrl } from './function-url.js';
import { initHuddleUpload } from './huddle.js';
import { initDocumentUploadCards } from './operations-doc-uploads.js';
import { initDocLinksCard, docLinksRequestInFlight } from './operations-doc-links.js';
import { initLinkDesignsCard } from './operations-link-designs.js';
import { initAlSheetCard, alSheetBusy, alSheetUnsaved } from './operations-al-sheet.js';
import { initLineMoveCard, lineMoveBusy, lineMoveUnsaved } from './operations-line-move.js';
import { initAccountStatus, createResetRequests } from './operations-accounts.js';
import { initAuthSetup } from './operations-account-setup.js';
import { initDatePickers } from './date-picker.js';
import { initSelectSheets } from './select-sheet.js';
import { initNavPanel } from './nav-panel.js';
import { getSession, sessionReady, getFirebaseAuthError, reconcileExpiredIdentity } from './session.js';
import { signOutAndLeave, askBeforeSignOut, leaveAfterAsking, warnOnUnload, askBeforeLeavingByDrawer } from './page-session.js';
import { startPage } from './page-start.js';
import { navGatesFor } from './auth-policy.js';
import { initCardCollapse, confirmDialog, createLightbox, registerPopInterceptor, suppressNextPop, whenHistorySettled } from './overlay.js';
import { refusePrintKey } from './print-notice.js';
import { initAboutLightbox, wireHeaderLogo } from './about-lightbox.js';
import { initTipsLightbox } from './tips-lightbox.js';
import { CARD_TIPS } from './operations-tips.js';
import { registerServiceWorker, reloadWhenNotBusy } from './sw-register.js';
import { writesInFlight } from './slow-save.js';
import { docUploadInFlight } from './doc-upload.js';
import { initStatusChips } from './operations-status-chips.js';
import { reportWork, workAtRisk } from './unsaved-work.js';

// Three cards whose modules own no page are reported for them here; the email editor reports itself (operations-accounts.js).
reportWork('the Annual Leave sheet', () => (alSheetUnsaved() ? 'editing' : null));
reportWork('booked leave on a new line', () => (lineMoveUnsaved() ? 'editing' : null));
reportWork('the roster upload', rosterUploadWork);

// WOULD LEAVING THIS PAGE LOSE WORK? `workAtRisk` (unsaved-work.js): whatever a card REPORTS — the leave sheet's answers,
// roster work at risk, a work email typed, saving, refused or unconfirmed. Every way off the page asks it — sign-out, the
// logo, the drawer, the unload question, an update's reload. Never a hand-kept list: a card left off it loses its work
// to the drawer's Calendar link unasked.

/**
 * The coordinator body, called by operations-boot.js (CSP `script-src 'self'` blocks an inline module
 * call), so a test can import this module WITHOUT running it. The login and forbidden paths return early.
 */
export function init() {
    // SATIN ONLY since 2.5 (docs/SATIN_ONLY_PLAN.md): the page's markup carries its head, classes and each section's datum
    // on its hint, and its stylesheet the rules. What every card page shares is still started by satin-dress-cards.js until
    // the shared layer moves (step 10); where satin-early.js has already started it, this call does nothing. `init` runs
    // again after an in-place sign-in: the start is once only.
    import('./satin-dress-cards.js').then(m => m.startSatinPage('ops')).catch(err => console.error('[satin] could not start:', err));

    // Register the service worker UNCONDITIONALLY, before the access gate: a signed-out or non-admin
    // visit returns early below and would otherwise never register or update it.
    // An update reload waits, asked at the moment of reloading, for what a reload loses: whatever a card reports
    // (`workAtRisk`), a document UPLOAD (`docUploadInFlight`), any WRITE on its way
    // (`writesInFlight`, an UNKNOWN outcome included — AUTH_AND_SESSIONS 22) and a Document links run, whose report is
    // its only record. An Annual Leave sheet or new-line check on screen also holds an UPDATE; a tap is the reader's own choice.
    const _opsBusy = () => workAtRisk() || docUploadInFlight() || writesInFlight() > 0 || docLinksRequestInFlight();
    registerServiceWorker({ beforeReload: () => reloadWhenNotBusy(() => _opsBusy() || alSheetBusy() || lineMoveBusy()), isBusy: _opsBusy });
    // Tear down a privileged Firebase identity whose local session has expired, so a deep link cannot
    // keep an old credential live. Fire-and-forget and login-safe.
    reconcileExpiredIdentity().catch(() => {});   // it handles and logs its own failures; this only keeps an unexpected one from going unhandled

    // The start-up every card-opening page shares (page-start.js): the Back guard, the Operations policy
    // (admin only) decided from the LOCAL session, the in-place sign-in — after which this init() runs
    // again and is decided afresh — and, for an admin, their own Firebase session re-established and
    // guarded, `sessionReady` fulfilled (operations-account-setup.js and huddle.js await it), the set-password step and
    // the error reporter. Signed in as anybody else: Admin (access control, not a login divert).
    // Ctrl+P / ⌘P says what the printed note says, rather than previewing it (print-notice.js; idempotent, as init runs again).
    refusePrintKey({ confirmDialog });
    if (!startPage({ page: 'operations', label: 'Operations', again: init,
        refuse: () => window.location.replace('./admin.html') })) return;

    // ============================================
    // SESSION — read from localStorage (shared with admin-app.js via session.js)
    // ============================================
    const currentSession = getSession();
    const currentUser    = currentSession?.name ?? null;

    // Each card's admin-gated read goes through `withClaimRetry` in that card's own module: just after "Set up
    // accounts" the token may not carry the `admin` claim yet, and one refresh picks it up.

    // ============================================
    // PAGE INIT
    // ============================================
    document.body.classList.add('auth-ready');
    // The page's content is on screen from this line (`.container` is hidden until `auth-ready`).
    markPageReady();

    // Assigned by the About-lightbox IIFE further down, before any drawer-logo tap can read it.
    /** @type {any} */
    let openAboutLightbox = null;

    initNavPanel({
        // Drawer Circular/Newsletter read waits for the session (AUTH_AND_SESSIONS.md → "The two-phase load (E1)").
        authReady: sessionReady,
        currentPage: 'operations',
        memberName:  currentUser,
        ...navGatesFor(currentUser),   // the pill gates (auth-policy.js); the page gate above already required the admin role
        onLogoClick: () => openAboutLightbox?.(),
        onSignOut:   () => signOutAndLeave({ to: './' }), beforeSignOut: askBeforeSignOut(workAtRisk),
    });
    // The other two ways off the page ask it too: a drawer or About-panel link (a phone never shows the browser's own question), and the tab.
    warnOnUnload(workAtRisk);
    askBeforeLeavingByDrawer(workAtRisk);

    // Each folded section's state on its row (operations-status-chips.js).
    const chips = initStatusChips({ ready: sessionReady,
        fetchLatest: { huddle: getLatestHuddle, circular: getLatestCircular, newsletter: getLatestNewsletter } });
    initHuddleUpload({ currentUser, afterUpload: () => chips.uploaded('huddle'), askToConfirm: confirmDialog });
    initDocumentUploadCards({ currentUser, afterUpload: kind => chips.uploaded(kind) });
    initDocLinksCard({ auth, askToConfirm: confirmDialog });
    initLinkDesignsCard({ fs: { db, collection, getDocs }, collections: COLLECTIONS });   // temporary (its header)
    initAlSheetCard();
    initLineMoveCard();

    initRosterUpload({
        currentUser,
        parseUrl:   functionUrl('parseRosterPDF'),
        getIdToken: async () => { await sessionReady; return auth.currentUser?.getIdToken(); },
    });

    // Brand-styled date pickers over the four upload date fields, AFTER the card inits above, which set each
    // field's default value (today / next Saturday) that the trigger label reads. Every Operations date
    // shares its line with a file button, so all four take the short month (owner decision —
    // date-picker.js → `shortLabel`).
    initDatePickers(['huddleDate', 'circularDate', 'newsletterDate', 'rosterWeekEnding'], { shortMonth: true });

    // ...and the app's own dropdown over the roster-type select. It is disabled during a parse (fires no
    // event — hence the observer).
    initSelectSheets([{ id: 'rosterType', title: 'Roster type' }], { createLightbox });

    // ============================================
    // COLLAPSIBLE CARD HEADERS
    // ============================================
    initCardCollapse('huddleToggleHeader',         'huddleBody',         'huddleChevron');
    initCardCollapse('circularUploadToggleHeader',    'circularUploadBody',    'circularUploadChevron');
    initCardCollapse('newsletterUploadToggleHeader', 'newsletterUploadBody', 'newsletterUploadChevron');
    initCardCollapse('docLinksToggleHeader',       'docLinksBody',       'docLinksChevron');
    initCardCollapse('linkDesignsToggleHeader',    'linkDesignsBody',    'linkDesignsChevron');
    initCardCollapse('rosterUploadToggleHeader',   'rosterUploadBody',   'rosterUploadChevron');
    initCardCollapse('alSheetToggleHeader',        'alSheetBody',        'alSheetChevron');
    initCardCollapse('lineMoveToggleHeader',       'lineMoveBody',       'lineMoveChevron');
    const authSetupCard = initCardCollapse('authSetupToggleHeader',   'authSetupBody',   'authSetupChevron');
    initCardCollapse('accountStatusToggleHeader', 'accountStatusBody', 'accountStatusChevron');
    // A card this page opens BY CODE keeps its handle: `setOpen` is the one place a card's open state
    // is written (card-collapse.js), and a hand-made second copy here could drift from what a tap does.
    const resetRequestsCard = initCardCollapse('resetRequestsToggleHeader', 'resetRequestsBody', 'resetRequestsChevron');
    const errorLogCard = initCardCollapse('errorLogToggleHeader',   'errorLogBody',   'errorLogChevron');
    initCardCollapse('usageToggleHeader',   'usageBody',   'usageChevron');
    initCardCollapse('pageSpeedToggleHeader',   'pageSpeedBody',   'pageSpeedChevron');

    // Deep links (a push lands here, on a page of collapsed cards): open that card and scroll to it. The
    // map is the allowlist, so an arbitrary hash can never expand an unrelated card. On load AND on
    // hashchange — a notification tap while the page is open fires only hashchange.
    /** @type {Record<string, [{ setOpen(open: boolean): void }, string]>} hash → [collapse handle, cardId] */
    const DEEP_LINK_CARDS = {
        '#reset-requests': [resetRequestsCard, 'resetRequestsCard'],
        '#error-log':      [errorLogCard,      'errorLogCard'],
        '#login-accounts': [authSetupCard,     'authSetupCard'],
    };
    /** @param {string} [hash] defaults to location.hash — the strip passes its own so a repeat
     *  tap (same hash, no hashchange) still opens and scrolls. */
    function openDeepLinkedCard(hash) {
        const target = DEEP_LINK_CARDS[hash || location.hash];
        if (!target) return;
        const [card, cardId] = target;
        // Only ever OPENS. Re-running on a repeat tap must not toggle a card the admin just closed.
        card.setOpen(true);
        document.getElementById(cardId)?.scrollIntoView({
            block: 'start',
            // Instant under prefers-reduced-motion.
            behavior: window.matchMedia?.('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth',
        });
    }
    /** A deep link has done its job once its card is open, so the hash is STRIPPED: a second tap on
     *  the same notification is then a hash CHANGE, where a repeat of an unchanged hash fired nothing.
     *  A tap while this page is open (`refresh`) also re-reads what the card shows, which was read
     *  before the push came: the reset queue here, and the account audit through `authSetup` below.
     *  (The Error Log re-reads itself, from the event's own hash: operations-errors.js.)
     *  @param {string} hash @param {boolean} refresh */
    function followDeepLink(hash, refresh) {
        openDeepLinkedCard(hash);
        if (!refresh) return;
        if (hash === '#reset-requests') initResetRequests();
        if (hash === '#login-accounts') authSetup.refresh();
    }
    // A COLD deep link: the hash is on the page's own history entry, so it is rewritten in place.
    if (DEEP_LINK_CARDS[location.hash]) {
        const hash = location.hash;
        history.replaceState(history.state, '', location.pathname + location.search);
        followDeepLink(hash, false);   // on load each card's own first read (below) is the fresh one
    }
    // ── A TAP ON AN OPEN PAGE IS NOT A BACK PRESS, AND LEAVES NO DEAD ENTRY ──
    // A notification tapped while Operations is open is a hash navigation of this page — as is a tap on the
    // strip's links — and that fires `popstate` before `hashchange`. overlay.js reads every popstate as
    // Android Back, so the tap would close whatever was open ("Reset password?" vanishing under the admin's
    // thumb). The tap's popstate is claimed here instead, and the history entry it pushed is taken back off
    // (rewritten, it stays behind as a Back press that does nothing). doc-viewer-common.js
    // `consumeHashEntry` has the argument, including why the card waits for the Back to land.
    registerPopInterceptor(() => Object.hasOwn(DEEP_LINK_CARDS, location.hash));
    window.addEventListener('hashchange', (e) => {
        let hash = '';
        try { hash = new URL(e.newURL).hash; } catch { /* not a URL: not a deep link */ }
        // The hash the event CARRIED, and only while it is still the page's: two hash changes in one
        // task each fire an event, and the earlier one must not take the later one's entry back.
        if (!Object.hasOwn(DEEP_LINK_CARDS, hash) || location.hash !== hash) return;
        try {
            history.back();
            suppressNextPop();   // the echo is ours, not a Back press
        } catch {
            history.replaceState(history.state, '', location.pathname + location.search);
        }
        whenHistorySettled(() => followDeepLink(hash, true));
    });
    // Back to a tab left open: the queue may have grown while it was hidden, the audit's answer — gaps and
    // leavers — may be out of date, new errors may have been logged, and each date chip is a question about
    // TODAY (operations-status-chips.js), which a page left open overnight answers with yesterday.
    document.addEventListener('visibilitychange', () => {
        if (document.visibilityState !== 'visible') return;
        // A REFRESH, not a re-open: the admin may have closed the card. The list and the chip still update.
        initResetRequests({ autoOpen: false });
        authSetup.refresh();
        accountStatus.then(c => c.refresh());
        // The Error Log quietly: its card stays as the admin left it, open or closed, and its reads are
        // sequenced, so this cannot paint over a newer one (operations-errors.js, `_loadSeq`).
        void initErrorLog(errorLogOpts);
        chips.refresh().catch(() => {});   // each chip logs its own failed read; this only stops an unhandled rejection
    });

    // The Needs-attention strip — an index the cards feed; it runs no reads of its own (operations-attention.js).
    const attention = createAttentionStrip({
        container: document.getElementById('attentionStrip'),
        onJump: (hash) => openDeepLinkedCard(hash),
    });
    // The Error Log's options, ONE object for its first read and the re-read on a return to the tab, so the two
    // feed the strip alike (operations-errors.js says why a re-entry without them broke the strip).
    /** @type {Parameters<typeof initErrorLog>[0]} */
    const errorLogOpts = { onAttention: (n, extra) => attention.report('errors', n, extra), onWithdraw: () => attention.withdraw('errors') };

    // Staff Login Accounts, AFTER the strip exists — not left to timing. The audit feeds the strip only
    // when it ANSWERED (unreported is UNKNOWN, absent reads as nothing to do), and a check that fails
    // after one that answered WITHDRAWS what that one reported.
    const authSetup = initAuthSetup({
        onAttention: (counts) => { reportLoginAccounts(attention, counts); chips.accounts(counts); },   // operations-attention.js
        onWithdraw: () => { withdrawLoginAccounts(attention); chips.accounts(null); },
        onRun: () => accountStatus.then(c => c.refresh()),   // a run can reset somebody: their row must not stay "Own"
    });

    // Account status (operations-accounts.js). Its collapse toggle is wired ONCE above, not in the card: its
    // retry re-runs the card, and initCardCollapse has no idempotency guard (an even number of retries → a dead toggle).
    const accountStatus = initAccountStatus();

    // The reset-request queue (operations-accounts.js): it reports to the strip, and opens its card when somebody waits.
    const initResetRequests = createResetRequests({ attention, card: resetRequestsCard });
    initResetRequests();

    // A banner when this admin's Firebase session could not be confirmed: the uploads, the reset and the
    // function reads all need a valid admin token, and each would otherwise fail with less to say.
    sessionReady.then(ok => {
        if (!ok || getFirebaseAuthError()) {
            const main   = document.querySelector('.container');
            if (!main) return;
            const banner = document.createElement('p');
            banner.className   = 'ops-auth-warning note-box note-box--error';
            banner.textContent = 'We couldn’t confirm your admin sign-in. Please sign out and back in before using these tools.';
            main.prepend(banner);
        }
    });

    // ============================================
    // ICON LIGHTBOX — About panel (shared about-lightbox.js)
    // ============================================
    (function () {
        const about = initAboutLightbox({
            appLabel: 'Marylebone Roster — Operations',
            getUserName: () => currentUser,
        });
        if (about) openAboutLightbox = about.open;

        wireHeaderLogo(() => leaveAfterAsking(workAtRisk, () => { window.location.href = './'; }));   // asks first, as the drawer does
    })();

    // ============================================
    // TIPS LIGHTBOX — ? button on each card
    // Lifecycle, renderer and button wiring live in tips-lightbox.js; the content is operations-tips.js.
    // ============================================
    initTipsLightbox(CARD_TIPS);

    // ============================================
    // ERROR LOG CARD
    // ============================================
    initErrorLog(errorLogOpts);
    initUsageCard();
    initPageSpeedCard();

    // The error reporter, the usage and latency counts and the forced set-password step are the start-up's
    // (page-start.js), behind `sessionReady`.
}
