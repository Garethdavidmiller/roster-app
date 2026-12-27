// @ts-check
/**
 * operations-app.js — coordinator for operations.html: what its access gate does with a non-admin (sends them to
 * admin.html), and the page's wiring — card order, the collapse toggles, the deep links and the Needs-attention
 * strip's feeds.
 *
 * Does NOT own: the gate, the in-place sign-in and the Firebase Auth re-establishment (page-start.js), or any card,
 * each of which is its own `operations-*.js` module (the Huddle's is huddle.js).
 */

import { auth, getLatestHuddle, getLatestCircular, getLatestNewsletter } from './firebase-client.js';
import { initErrorLog } from './operations-errors.js';
import { createAttentionStrip, reportLoginAccounts, withdrawLoginAccounts } from './operations-attention.js';
import { initUsageCard } from './operations-usage.js';
import { initPageSpeedCard } from './operations-speed.js';
import { retryIfFailed } from './operations-reports.js';
import { markPageReady } from './perf-reporter.js';
import { initRosterUpload, rosterUploadWork } from './operations-roster-upload.js';
import { functionUrl } from './function-url.js';
import { initHuddleUpload } from './huddle.js';
import { initDocumentUploadCards } from './operations-doc-uploads.js';
import { initDocLinksCard, docLinksRequestInFlight } from './operations-doc-links.js';
import { initAlSheetCard, alSheetBusy, alSheetUnsaved } from './operations-al-sheet.js';
import { initLineMoveCard, lineMoveBusy, lineMoveUnsaved } from './operations-line-move.js';
import { initAccountStatus, createResetRequests } from './operations-accounts.js';
import { initAuthSetup } from './operations-account-setup.js';
import { initDatePickers } from './date-picker.js';
import { initSelectSheets } from './select-sheet.js';
import { initNavPanel } from './nav-panel.js';
import { getSession, sessionReady, getFirebaseAuthError, restoreFirstAuthUser, reconcileExpiredIdentity } from './session.js';
import { signOutAndLeave, askBeforeSignOut, leaveAfterAsking, warnOnUnload, askBeforeLeavingByLink } from './page-session.js';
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
import { reportWork, workAtRisk, workHeld } from './unsaved-work.js';
import { goToCard } from './card-collapse.js';

// The cards whose modules own no page are reported here; the email editor reports itself (operations-accounts.js). A
// document upload does not go on without the page; a Document links run does, and only its report is lost.
/** A leave card's own Save or Undo on its way, or answers it has not sent. @param {boolean|'saving'} held */
const leaveCardWork = (held) => (held === 'saving' ? held : held ? 'editing' : null);
reportWork('the Annual Leave sheet', () => leaveCardWork(alSheetUnsaved()));
reportWork('booked leave on a new line', () => leaveCardWork(lineMoveUnsaved()));
reportWork('the roster upload', rosterUploadWork);
reportWork('a document upload', () => (docUploadInFlight() ? 'saving' : null));
reportWork('Document links', () => (docLinksRequestInFlight() ? 'server' : null));

// WOULD LEAVING THIS PAGE LOSE WORK? `workAtRisk` (unsaved-work.js): whatever a card REPORTS. Every way off the page
// asks it — sign-out, the logo, the drawer, the unload question, an update's reload. Never a hand-kept list: a card
// left off it loses its work unasked.
// SIGN-OUT DURING A SAVE asks page-session.js's own question about it; this is what would be lost AS WELL.
const lostBesideASave = () => workHeld().some(w => w.state === 'editing' || w.state === 'failed');

/**
 * The coordinator body, called by operations-boot.js (CSP blocks an inline module call), so a test can import this
 * module WITHOUT running it.
 */
export function init() {
    // Register the service worker UNCONDITIONALLY, before the access gate: a signed-out or non-admin visit returns
    // early below and would otherwise never update it. An update's reload waits, asked at the moment of reloading,
    // for what it would lose: reported work, and any WRITE on its way (`writesInFlight`, an UNKNOWN outcome included —
    // AUTH_AND_SESSIONS 22). An Annual Leave sheet or new-line check on screen also holds an UPDATE; a tap is the
    // reader's own choice.
    const _opsBusy = () => workAtRisk() || writesInFlight() > 0;
    registerServiceWorker({ beforeReload: () => reloadWhenNotBusy(() => _opsBusy() || alSheetBusy() || lineMoveBusy()), isBusy: _opsBusy });
    // A deep link must not keep an expired session's admin credential live. Fire-and-forget and login-safe.
    reconcileExpiredIdentity().catch(() => {});   // it logs its own failures

    // The start-up every card-opening page shares (page-start.js). The admin-only policy is decided from the LOCAL
    // session; after the in-place sign-in this init() runs again and is decided afresh. `sessionReady` is what the
    // cards await. Signed in as anybody else: Admin (access control, not a login divert). Ctrl+P / ⌘P says what the
    // printed note says (print-notice.js; idempotent, as init runs again).
    refusePrintKey({ confirmDialog });
    if (!startPage({ page: 'operations', label: 'Operations', again: init,
        refuse: () => window.location.replace('./admin.html') })) return;

    const currentSession = getSession();
    const currentUser    = currentSession?.name ?? null;


    document.body.classList.add('auth-ready');
    // The content is on screen from this line (`.container` is hidden until `auth-ready`).
    markPageReady();

    // Assigned by the About IIFE further down, before any drawer-logo tap can read it.
    /** @type {any} */
    let openAboutLightbox = null;

    initNavPanel({
        // The drawer's document reads wait for the session (AUTH_AND_SESSIONS.md → "The two-phase load (E1)").
        authReady: sessionReady,
        currentPage: 'operations',
        memberName:  currentUser,
        ...navGatesFor(currentUser),   // the pill gates (auth-policy.js)
        onLogoClick: () => openAboutLightbox?.(),
        onSignOut:   () => signOutAndLeave({ to: './' }),
        beforeSignOut: askBeforeSignOut(() => (writesInFlight() > 0 ? lostBesideASave() : workAtRisk())),
    });
    // The other ways off the page: the tab, and a drawer or About link (a phone never shows the browser's own question).
    warnOnUnload(workAtRisk);
    askBeforeLeavingByLink(workAtRisk);

    // Each folded section's state on its row.
    const chips = initStatusChips({ ready: sessionReady,
        fetchLatest: { huddle: getLatestHuddle, circular: getLatestCircular, newsletter: getLatestNewsletter } });
    initHuddleUpload({ currentUser, afterUpload: () => chips.uploaded('huddle'), askToConfirm: confirmDialog });
    initDocumentUploadCards({ currentUser, afterUpload: kind => chips.uploaded(kind) });
    initDocLinksCard({ whoIsHere: async () => { await sessionReady; return auth.currentUser ?? restoreFirstAuthUser(); }, askToConfirm: confirmDialog });
    initAlSheetCard();
    initLineMoveCard();

    initRosterUpload({
        currentUser,
        parseUrl:   functionUrl('parseRosterPDF'),
        getIdToken: async () => { await sessionReady; return auth.currentUser?.getIdToken(); },
    });

    // AFTER the card inits above, which set each field's default value that the trigger label reads. Every Operations
    // date shares its line with a file button, so all four take the short month (owner decision — date-picker.js →
    // `shortLabel`).
    initDatePickers(['huddleDate', 'circularDate', 'newsletterDate', 'rosterWeekEnding'], { shortMonth: true });

    // The roster-type select is disabled during a parse, which fires no event — hence select-sheet's observer.
    initSelectSheets([{ id: 'rosterType', title: 'Roster type', subtitle: 'Which grade’s roster is this PDF?' }], { createLightbox });

    // ── Collapsible card headers ──
    initCardCollapse('huddleToggleHeader',         'huddleBody',         'huddleChevron');
    initCardCollapse('circularUploadToggleHeader',    'circularUploadBody',    'circularUploadChevron');
    initCardCollapse('newsletterUploadToggleHeader', 'newsletterUploadBody', 'newsletterUploadChevron');
    initCardCollapse('docLinksToggleHeader',       'docLinksBody',       'docLinksChevron');
    initCardCollapse('rosterUploadToggleHeader',   'rosterUploadBody',   'rosterUploadChevron');
    initCardCollapse('alSheetToggleHeader',        'alSheetBody',        'alSheetChevron');
    initCardCollapse('lineMoveToggleHeader',       'lineMoveBody',       'lineMoveChevron');
    const authSetupCard = initCardCollapse('authSetupToggleHeader',   'authSetupBody',   'authSetupChevron');
    initCardCollapse('accountStatusToggleHeader', 'accountStatusBody', 'accountStatusChevron');
    // A card this page opens BY CODE keeps its handle: `setOpen` is the one place a card's open state is written.
    const resetRequestsCard = initCardCollapse('resetRequestsToggleHeader', 'resetRequestsBody', 'resetRequestsChevron');
    const errorLogCard = initCardCollapse('errorLogToggleHeader',   'errorLogBody',   'errorLogChevron');
    initCardCollapse('usageToggleHeader',   'usageBody',   'usageChevron');
    initCardCollapse('pageSpeedToggleHeader',   'pageSpeedBody',   'pageSpeedChevron');

    // Deep links (a push lands here, on a page of collapsed cards): open that card and scroll to it. The map is the
    // allowlist, so an arbitrary hash can never expand an unrelated card.
    /** @type {Record<string, [{ setOpen(open: boolean): void }, string]>} hash → [collapse handle, cardId] */
    const DEEP_LINK_CARDS = {
        '#reset-requests': [resetRequestsCard, 'resetRequestsCard'],
        '#error-log':      [errorLogCard,      'errorLogCard'],
        '#login-accounts': [authSetupCard,     'authSetupCard'],
    };
    /**
     * @param {string} [hash] defaults to location.hash — the strip passes its own, so a repeat tap still opens and
     *   scrolls.
     */
    function openDeepLinkedCard(hash) {
        const target = DEEP_LINK_CARDS[hash || location.hash];
        if (!target) return;
        const [card, cardId] = target;
        // Only ever OPENS: a repeat tap must not toggle the card.
        card.setOpen(true);
        goToCard(document.getElementById(cardId));
    }
    /**
     * Once its card is open the hash is STRIPPED, so a second tap on the same notification is a hash CHANGE again. A
     * tap while this page is open (`refresh`) also re-reads what the card shows, which was read before the push came.
     * (The Error Log re-reads itself: operations-errors.js.)
     * @param {string} hash @param {boolean} refresh
     */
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
        followDeepLink(hash, false);   // on load each card's own first read is the fresh one
    }
    // ── A TAP ON AN OPEN PAGE IS NOT A BACK PRESS, AND LEAVES NO DEAD ENTRY ──
    // A notification (or strip) tap on an open page is a hash navigation, and fires `popstate` before `hashchange`.
    // overlay.js reads every popstate as Android Back, so the tap would close whatever was open. So its popstate is
    // claimed here, and the history entry it pushed is taken back off (`consumeHashEntry`, doc-viewer-common.js,
    // argues it, and why the card waits for the Back to land).
    registerPopInterceptor(() => Object.hasOwn(DEEP_LINK_CARDS, location.hash));
    window.addEventListener('hashchange', (e) => {
        let hash = '';
        try { hash = new URL(e.newURL).hash; } catch { /* not a URL: not a deep link */ }
        // The hash the event CARRIED, and only while it is still the page's: of two hash changes in one task, the
        // earlier event must not take the later one's entry back.
        if (!Object.hasOwn(DEEP_LINK_CARDS, hash) || location.hash !== hash) return;
        try {
            history.back();
            suppressNextPop();   // the echo is ours, not a Back press
        } catch {
            history.replaceState(history.state, '', location.pathname + location.search);
        }
        whenHistorySettled(() => followDeepLink(hash, true));
    });
    // Back to a tab left open: the queue, the audit and the Error Log may be out of date, and each date chip is a
    // question about TODAY, which a page left open overnight answers with yesterday.
    document.addEventListener('visibilitychange', () => {
        if (document.visibilityState !== 'visible') return;
        // A REFRESH, not a re-open: the admin may have closed the card.
        initResetRequests({ autoOpen: false });
        authSetup.refresh();
        accountStatus.then(c => c.refresh());
        // Its reads are sequenced, so this cannot paint over a newer one (operations-errors.js, `_loadSeq`).
        void initErrorLog(errorLogOpts);
        chips.refresh().catch(() => {});   // each chip logs its own failed read
        // The rest are read once. One showing "Couldn't load" asks again, for the signal is often what came back.
        for (const id of ['accountStatusContent', 'usageContent', 'pageSpeedContent']) retryIfFailed(id);
    });

    // An index the cards feed; it runs no reads of its own (operations-attention.js).
    const attention = createAttentionStrip({
        container: document.getElementById('attentionStrip'),
        onJump: (hash) => openDeepLinkedCard(hash),
    });
    // ONE object for the Error Log's first read and its re-reads, so both feed the strip alike.
    /** @type {Parameters<typeof initErrorLog>[0]} */
    const errorLogOpts = { onAttention: (n, extra) => attention.report('errors', n, extra), onWithdraw: () => attention.withdraw('errors') };

    // AFTER the strip exists. The audit feeds the strip only when it ANSWERED (unreported is UNKNOWN, absent reads as
    // nothing to do), and a check that fails WITHDRAWS what an earlier one reported.
    const authSetup = initAuthSetup({
        onAttention: (counts) => { reportLoginAccounts(attention, counts); chips.accounts(counts); },
        onWithdraw: () => { withdrawLoginAccounts(attention); chips.accounts(null); },
        onRun: () => accountStatus.then(c => c.refresh()),   // a run can reset somebody: their row must not stay "Own"
    });

    // Its collapse is wired ONCE above, not in the card: a retry re-runs the card, and initCardCollapse has no
    // idempotency guard (an even number of retries → a dead toggle).
    const accountStatus = initAccountStatus({ onRequestAnswered: () => { initResetRequests({ autoOpen: false }); } });

    const initResetRequests = createResetRequests({ attention, card: resetRequestsCard });
    initResetRequests();

    // Everything here needs a valid admin token, and would otherwise fail with less to say.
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

    (function () {
        const about = initAboutLightbox({
            appLabel: 'Marylebone Roster — Operations',
            getUserName: () => currentUser,
        });
        if (about) openAboutLightbox = about.open;

        wireHeaderLogo(() => leaveAfterAsking(workAtRisk, () => { window.location.href = './'; }));   // asks first, as the drawer does
    })();

    initTipsLightbox(CARD_TIPS);

    initErrorLog(errorLogOpts);
    initUsageCard();
    initPageSpeedCard();

}
