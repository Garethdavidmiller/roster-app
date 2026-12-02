// @ts-check
/**
 * overtime-app.js — coordinator for overtime.html: the access gate, session/login wiring, the tab surfaces
 * and the member's own forms. The reviewer's side is overtime-review-controller.js; every RULE is the
 * server's (functions/overtime-core.js), every WORD overtime-format.js's, the network overtime-data.js's.
 *
 * BETA ACCESS IS A CLIENT COURTESY, NOT THE BOUNDARY: the gate decides what to RENDER; Firestore gives
 * members nothing and every endpoint re-checks the claim. A typed URL gets a short "not available" panel
 * because that is kinder than a blank page.
 */

import { CONFIG, escapeHtml as esc } from './roster-data.js';   // esc: every innerHTML value goes through it
import { initNavPanel, resetNavPanel } from './nav-panel.js';
import { getSession, sessionReady, reconcileExpiredIdentity } from './session.js';
import { isOvertimeReviewer, navGatesFor, overtimeEnabled } from './auth-policy.js';
import { startPage } from './page-start.js';
import { initCardCollapse, confirmDialog } from './overlay.js';
import { askBeforeSignOut, askBeforeLeavingByDrawer, signOutAndLeave, warnOnUnload, leaveAfterAsking, DISCARD_QUESTION } from './page-session.js';
import { initAboutLightbox, wireHeaderLogo } from './about-lightbox.js';
import { initTipsLightbox } from './tips-lightbox.js';
import { registerServiceWorker, reloadWhenNotBusy } from './sw-register.js';
import { recordPageLatency, markPageReady, clearLoginStart } from './perf-reporter.js';
import * as OTD from './overtime-data.js';
import { weekLabel, weekSpan } from './overtime-format.js';
import { deadlineLabel } from './overtime-phase.js';
import { shouldResyncClock } from './overtime-clock.js';
import { CARD_TIPS } from './overtime-tips.js';
import { renderWeekForm } from './overtime-form.js';
import { createReviewController } from './overtime-review-controller.js';

/**
 * How recently the reviewer's week must have been fetched for a visibility return to skip the re-read. A minute: ten
 * seconds in another app costs nothing, and a phone out of a pocket mid-morning reads fresh.
 */
const DETAIL_REFRESH_DEBOUNCE_MS = 60_000;

/** The start-up's answer while Overtime is switched off for everyone (`CONFIG.OVERTIME_ENABLED`): a refusal, signed in or
 *  not, told apart from the beta's by identity. @type {import('./auth-policy.js').AuthDecision} */
/** @typedef {import('./overtime-data.js').MyWindow} MyWindow */
/** @typedef {import('./overtime-data.js').OvertimePhase} OvertimePhase */
/** @typedef {import('./overtime-form.js').WeekForm} WeekForm */

const PAUSED = Object.freeze({ decision: 'forbidden', reason: 'Overtime is paused for everyone' });

/** Coordinator body, invoked by overtime-boot.js. Exported so a test can import without running. */
export function init() {
    // Tear down a lingering privileged Firebase identity whose local session has expired, so a
    // direct deep-link cannot keep an old credential live. Fire-and-forget, login-safe.
    reconcileExpiredIdentity().catch(() => {});   // it handles and logs its own failures; this only keeps an unexpected one from going unhandled

    let currentSession = getSession();
    let currentUser    = currentSession?.name ?? null;

    /** @type {(() => void)|null} */
    let openAboutLightbox = null;

    /** Which surfaces this identity has. Both true only for a rostered Master Admin. */
    let canReview = false;
    let canSubmit = false;
    /** Whether the member's own load FAILED, as distinct from returning nothing. */
    let mineFailed = false;

    /** The member's windows as last fetched — what the deadline resync compares against. */
    /** @type {MyWindow[]} */
    let myWindows = [];
    /** One resync in flight at a time; a second visibilitychange mid-read must not stack. */
    let resyncing = false;
    /** The form currently on screen — the `{ isDirty, setPhase }` handle it returned. @type {WeekForm|null} */
    let currentForm = null;
    /** Which week that form is for, so a resync knows whether a moved window is the visible one. */
    /** @type {string|null} */
    let currentFormWeek = null;
    /** The landing layout's list painter, so a resync can repaint the rows without the form. @type {(() => void)|null} */
    let repaintLists = null;
    /** A form is about to be replaced: drop every handle to it FIRST (overtime-ui-15) — kept through the
     *  next form's roster read, `confirmDiscard` asked about answers the member had already left. */
    function releaseForm() { currentForm = null; currentFormWeek = null; repaintLists = null; }
    /** …and the new one is adopted only if nothing replaced it while its roster was read: an older
     *  read landing last must not make a detached form the one every guard asks. @returns {boolean} */
    function adopt(/** @type {HTMLElement} */ holder, /** @type {HTMLElement} */ host, /** @type {WeekForm} */ form,
        /** @type {string} */ week, /** @type {(() => void)|null} */ lists = null) {
        if (holder.parentNode !== host) return false;
        currentForm = form; currentFormWeek = week; repaintLists = lists;
        return true;
    }
    // The service worker, BEFORE the access gate below: the sign-in and "not open to you" branches return early, and a
    // signed-out view must still take an update, as Operations and Link Designer do. A release must not take a
    // half-answered form, or a submit on its way, with it — `currentForm` is null until the form exists.
    const _busy = () => !!currentForm?.isDirty() || !!currentForm?.isSubmitting();
    registerServiceWorker({ beforeReload: () => reloadWhenNotBusy(_busy), isBusy: _busy });

    /**
     * The reviewer's workspace — horizon, week selection, detail, creation preview, confirm bar, and the state that
     * must agree about which week is on screen. One page holding BOTH surfaces (see overtime.html) is no reason for one
     * coordinator to hold both: nothing in the reviewer's world is reachable from the member's. The page's DOM helpers
     * are passed in, not duplicated.
     */
    const review = createReviewController({
        el, esc, renderLoading, renderError,
        detailRefreshDebounceMs: DETAIL_REFRESH_DEBOUNCE_MS,
    });

    // ── Nav + chrome, always, so an unauthorised visitor can leave ──────────────────────────────

    function wireNavPanel() {
        initNavPanel({
            // The drawer's Circular/Newsletter read waits for the session
            // (AUTH_AND_SESSIONS.md → "The two-phase load (E1)"): reading one requires a claim, and this page wires
            // the drawer even for a signed-out visitor (so they can leave), so a read without `authReady` was refused
            // without any race.
            authReady: sessionReady,
            // No session, no document: a visitor signed out (the drawer is wired for them too) reads none.
            canReadDocuments: () => !!currentUser,
            currentPage: 'overtime',
            memberName: currentUser,
            ...navGatesFor(currentUser),   // the pill gates (auth-policy.js); all false signed out
            // An unsaved availability form is asked about BEFORE anything is released (page-session.js).
            beforeSignOut: currentUser ? askBeforeSignOut(() => !!currentForm?.isDirty()) : null,
            onSignOut: currentUser ? () => signOutAndLeave() : null,
            onLogoClick: () => openAboutLightbox?.(),
        });
    }

    // ── Access gate — the start-up every card-opening page shares (page-start.js) ─────────────────────

    // DECIDE FROM THE LOCAL SESSION, not `getAuthSnapshot()`: the store is often still `initialising` → `pending`, and
    // pending-as-allow showed an ordinary member a form they could not submit. The local session is synchronous, and
    // `auth-policy` is client UX, not a boundary. PAUSED (owner, Nov 2026; OVERTIME_AVAILABILITY.md → Paused) is
    // decided FIRST, for everyone: a refusal, nothing queried, no sign-in (the endpoints are undeployed).
    // `sessionReady` stays settled `false`, as other modules await it.
    startPage({ page: 'overtime', label: 'Overtime',
        decide: (_session, byPolicy) => (overtimeEnabled() ? byPolicy() : PAUSED),
        // Signed out: the drawer first (so an unauthorised visitor can leave), then the card. After the sign-in the
        // start-up decides again for whoever signed in, and the drawer is rebuilt for them (`inPlace`, below).
        beforeCard: wireNavPanel,
        // The sign-in that covers the page is hidden in print, so what the lost account read goes
        // first — or Ctrl+P printed the availability sheet from behind it (overtime-ui-4).
        beforeSignInAgain: () => review.standDown({ clear: true }),
        // Timed here, after the load — see `start` (THE `ready` MILESTONE IS LATE ON THIS PAGE).
        recordLatency: false,
        refuse: (decision, { member, inPlace }) => {
            if (decision === PAUSED) { document.body.dataset.otPaused = ''; wireNavPanel(); wireChrome(); renderUnavailable(true); return; }
            // A named member without reviewer rights during the restricted beta. Say so briefly and
            // leave the drawer working; do not query anything, and do not imply they did wrong.
            currentSession = getSession();
            currentUser = member;
            if (inPlace) {
                resetNavPanel();   // the drawer wired signed out, rebuilt for whoever signed in
                // No page follows, so nothing will read the sign-in timer: drop it, or the next
                // page opened within two minutes would count this visit as its sign-in time.
                clearLoginStart();
            }
            wireNavPanel(); wireChrome();
            renderUnavailable();
        },
        run: (member, { inPlace }) => {
            currentSession = getSession();
            currentUser = member;
            if (inPlace) resetNavPanel();   // the drawer, rebuilt for whoever signed in (start() wires it)
            start();
        } });

    // ── Start ───────────────────────────────────────────────────────────────────────────────────

    function start() {
        wireNavPanel();
        // WHOSE form this is. The name lived only in the drawer footer, so on a shared device a colleague's
        // availability could be amended under their still-signed-in session with nothing on screen to catch it. The
        // surface is ADMIN'S OWN locked member bar (owner request), the "Staff member" field locked to the one name it
        // can hold, so both pages answer "who am I acting as?" alike. A real <select>, disabled: there is nobody else
        // to pick. Filled here because start() runs once, after any in-place sign-in, so the name is final.
        const idBar = el('otMineIdentity');
        const idSel = /** @type {HTMLSelectElement|null} */ (el('otIdentityMember'));
        if (idBar && idSel && currentUser) {
            idSel.innerHTML = `<option>${esc(currentUser)}</option>`;
            idBar.hidden = false;
        }
        wireChrome();
        initTipsLightbox(CARD_TIPS, { getIsAdmin: () => !!currentUser && CONFIG.ADMIN_NAMES.includes(currentUser) });
        // Per card, with its own ids — the shared helper takes them explicitly. A bare call is
        // silently a no-op, which would leave every chevron on the page inert.
        initCardCollapse('otMineToggleHeader',    'otMineBody',    'otMineChevron');
        initCardCollapse('otHorizonToggleHeader', 'otHorizonBody', 'otHorizonChevron');
        initCardCollapse('otWeekToggleHeader',    'otWeekBody',    'otWeekChevron');

        canReview = isOvertimeReviewer(currentUser);
        wireTabs();
        // The page opens on the member's form, so that is the print state until told otherwise. Never left unset: the
        // print rules would fall through to whichever branch was written last, printing a page of blank capsules to
        // take to a desk.
        document.body.dataset.otView = 'mine';

        // The Firebase session was ESTABLISHED, and `sessionReady` fulfilled, by the start-up before this ran
        // (page-start.js): the promise is created pending in session.js and resolved only by whoever owns the page's
        // start — awaited without that, the page sits on "Loading…" for ever with no error. The same step asks an
        // unconfirmed OWN session, or one revoked LATER, to sign in again, runs the forced set-password step, and
        // starts the error reporter and usage count, behind `sessionReady`, ahead of the load below.

        // ── THE `ready` MILESTONE IS LATE ON THIS PAGE, AND THAT IS THE POINT ───────────────────
        //
        // The content needs TWO round trips before it is usable (`getMyOvertimeState`, then the roster behind the
        // form), so `domReady` and `fcp` would call a row of "Loading…" placeholders ready — the mis-measurement
        // `markPageReady` exists for. `recordPageLatency` runs AFTER the load, in a `finally`: a failed load still took
        // time, and dropping it would bias the figures towards loads that went well.
        sessionReady.then(() => loadEverything()).then(() => {
            // Not marked when the member's own surface FAILED. An error is not a usable page, and
            // an absent `ready` is rendered as "—" by the card, which is honest — where a number
            // would be a measurement of something nobody could use.
            if (!mineFailed) markPageReady();
        }).catch((err) => {
            renderError(document.getElementById('otMineContent'));
            // Both loaders answer their own network failures, so this is a fault in the page: it must
            // reach the console and the Error Log, not only a "Couldn't load" card (overtime-ui-17).
            globalThis.reportError?.(err);
        }).finally(() => {
            recordPageLatency('overtime', currentUser);
        });

        review.wireConfirmBar();
        wireDeadlineResync();

        // ── Leaving a half-filled form asks first ──
        //
        // `confirmDiscard` guards every navigation THIS PAGE performs — another week, the list, a rebuilding resync.
        // The logo LEAVES the page, so it asks page-session's question (`leaveAfterAsking`), which also stands the
        // browser's warning aside. The drawer's and About's links ask in the page too (`askBeforeLeavingByDrawer`): a
        // phone never shows the browser's warning. A submit makes `isDirty()` false, disarming both. NOT a localStorage
        // draft (see `confirmDiscard`): somebody's availability outliving them on a shared station PC is worse than
        // this loss — so a mobile OS killing the PWA outright remains uncatchable.
        const formDirty = () => !!currentForm?.isDirty();
        warnOnUnload(formDirty);
        askBeforeLeavingByDrawer(formDirty);

        // ── The reviewer's week, and the horizon above it, must not go quietly stale ───
        //
        // The workspace is a snapshot that states its age ("Availability as at…") without improving it. The realistic
        // shape is a pocketed phone or backgrounded tab, so the trigger is the page BECOMING VISIBLE, debounced so a
        // glance elsewhere does not buy a read; the Refresh button covers a reviewer who never left. Not a Firestore
        // listener yet: if beta use shows the page held open through arriving submissions, listen to the heads then —
        // the checklist carries it.
        document.addEventListener('visibilitychange', () => {
            if (document.hidden || !canReview) return;
            review.refreshIfStale();
        });
    }

    /**
     * Keep the page honest across a deadline it sat open through (a phone pocketed at 11:50 still said "open" at
     * 12:05). The trigger is the page BECOMING VISIBLE near or past a deadline (`shouldResyncClock`), never a
     * battery-burning timer. IT RE-RENDERS ONLY WHEN A PHASE CHANGED, AND ONLY IF IT MUST: a reload would WIPE a
     * half-filled form. It re-reads state (refreshing the clock offset) and compares phases: `FINAL_OPEN → CLOSED`
     * rebuilds; `INITIAL_OPEN → FINAL_OPEN` is absorbed by the form (`setPhase` repaints the head) — rebuilding there
     * once lost five days' answers.
     */
    function wireDeadlineResync() {
        document.addEventListener('visibilitychange', async () => {
            if (document.hidden || resyncing || !myWindows.length) return;
            const deadlines = myWindows.flatMap(
                (/** @type {MyWindow} */ w) => [w.initialDeadlineAt, w.finalDeadlineAt]).filter(Boolean);
            if (!shouldResyncClock(OTD.correctedNow(), deadlines, OTD.myStateReadAt())) return;
            resyncing = true;
            try {
                const r = await OTD.getMyOvertimeState();
                if (!r.ok) return;
                const phases = new Map((r.data.windows || []).map(
                    (/** @type {MyWindow} */ w) => [w.weekEnding, w.phase]));
                const moved = myWindows.filter(
                    (/** @type {MyWindow} */ w) => phases.get(w.weekEnding)
                        && phases.get(w.weekEnding) !== w.phase);
                if (!moved.length) return;
                // Record every move on the window objects — the week LIST rows read `phase` too, and
                // leaving them stale would be the same lie in a quieter place.
                for (const w of moved) w.phase = /** @type {OvertimePhase} */ (phases.get(w.weekEnding));   // `moved` holds only weeks `phases` names
                // Only the form on screen can absorb a change in place; if it refused (closing), rebuild. When only
                // ANOTHER week moved (they share Tuesday 12:00s), a rebuild would wipe this form, so it is skipped when
                // there are answers to lose. A form KEPT either way has the rows beneath repainted, or a just-closed
                // week goes on saying "you can still change it".
                const onScreen = currentForm && currentFormWeek
                    && moved.some((/** @type {MyWindow} */ w) => w.weekEnding === currentFormWeek);
                const kept = onScreen ? /** @type {WeekForm} */ (currentForm).setPhase(/** @type {OvertimePhase} */ (phases.get(/** @type {string} */ (currentFormWeek))))
                    : !!currentForm && currentForm.isDirty();
                if (kept) { repaintLists?.(); return; }
                await loadMine();
            } finally {
                resyncing = false;
            }
        });
    }

    /**
     * Ask before throwing away unsubmitted answers: every form-showing action REPLACES the card body, and only the
     * handle `renderWeekForm` returns can see its answers. NOT persisted: a localStorage draft of somebody's
     * availability would survive sign-out on a shared PC and could disagree with the server, while the loss prevented
     * happens seconds later on the same page. Only the line is this page's ("submitted" is this form's word); title and
     * buttons are page-session's, so one act has one wording.
     * @returns {Promise<boolean>} true when it is safe to proceed
     */
    async function confirmDiscard() {
        if (!currentForm?.isDirty()) return true;
        // A move WITHIN the page — another week, Back to the list — so the in-page question (review, 22 Nov 2026).
        return confirmDialog({ ...DISCARD_QUESTION,
            message: 'You have answers on this form that have not been submitted. They will be lost if you move on now.' });
    }

    async function loadEverything() {
        await Promise.all([loadMine(), canReview ? review.loadHorizon() : Promise.resolve()]);
        // The tab strip appears once there are two surfaces worth moving between: both exist, OR
        // the member's own side FAILED and its error is worth being able to return to. Drawing it
        // from the CONFIG guess would flash a tab at a reviewer who turns out to have no form.
        setTabStrip(canReview && (canSubmit || mineFailed));
        // Switch a reviewer to the workspace only when their own side genuinely has nothing — never when it FAILED
        // (hiding the error reads as being ignored). THE TAB STRIP ABOVE MAKES THAT SAFE: shown on a failed member load
        // too, or a reviewer whose own load failed had one "Couldn't load" card and NO ROUTE to the horizon, painted
        // into a hidden panel.
        if (canReview && !canSubmit && !mineFailed) showPanel('all');
    }

    // ── My availability ─────────────────────────────────────────────────────────────────────────

    async function loadMine() {
        const host = el('otMineContent');
        if (!host) return;
        renderLoading(host, 'Loading your forms…');
        mineFailed = false;
        // The form on screen is about to be replaced whatever happens below, so the handle to it
        // must go now. A stale one would let a later resync call `setPhase` on a detached node —
        // and, worse, let `confirmDiscard` warn about unsaved answers that are no longer anywhere.
        releaseForm();
        const r = await OTD.getMyOvertimeState();
        if (!r.ok) { mineFailed = true; renderError(host); return; }

        const windows = r.data.windows || [];
        myWindows = windows;
        canSubmit = windows.length > 0;

        if (!windows.length) {
            // A SUCCESSFUL response with nothing open. Deliberately different copy from the error
            // state below: an empty screen used for both is the commonest way a page lies about
            // itself, and this is the state most members will meet most weeks.
            host.innerHTML = `
                <div class="ot-state">
                    <span class="ot-state-icon" aria-hidden="true">📭</span>
                    No overtime availability forms are open for you right now.
                </div>`;
            return;
        }

        await renderMine(host, windows);
    }

    /**
     * The member lands IN a form, never on a list: automatic creation keeps several windows open, so a list made every
     * visit a tap-through. A form is rendered directly, other open weeks beneath, closed weeks below as history.
     * SOONEST-CLOSING AMONG THOSE STILL TO DO ("what do I need to do?"). Fallbacks: all submitted → the soonest-closing
     * form (still amendable); nothing open → the newest closed week, read-only. Neither is a dead end.
     * @param {HTMLElement} host @param {MyWindow[]} windows
     */
    async function renderMine(host, windows) {
        releaseForm();
        const { open, closed } = byPhase(windows);
        // With nothing open, the newest CLOSED week is still what they came to look at (read-only).
        const lead = open.find((/** @type {MyWindow} */ w) => !w.submission)
            || open[0] || closed[closed.length - 1];
        if (!lead) return;

        const holder = document.createElement('div');
        host.innerHTML = '';
        host.appendChild(holder);
        // Re-render the LISTS after a save, not the form: the row for a week just submitted has to
        // stop saying "Not submitted yet", and the outstanding-count nudge below has to recount.
        // Re-rendering the form as well would throw away the confirmation the member is reading.
        const form = await renderWeekForm(holder, lead, String(currentUser), { onSaved: () => paintLists() });
        if (adopt(holder, host, form, lead.weekEnding, paintLists)) paintLists();

        // The phases are read AGAIN at every paint — a resync moves `phase` on these same objects
        // (overtime-ui-9) — and a form that has left the page paints nothing: its save can land
        // after the member opened another week (overtime-ui-15).
        function paintLists() {
            if (holder.parentNode !== host) return;
            while (holder.nextSibling) host.removeChild(holder.nextSibling);
            const now = byPhase(windows);
            appendWeekList(host, now.open.filter((/** @type {MyWindow} */ w) => w !== lead), 'Other open weeks', windows);
            appendWeekList(host, now.closed.filter((/** @type {MyWindow} */ w) => w !== lead), 'Previous forms', windows);
            appendOutstandingNudge(host, now.open, lead);
        }
    }

    /** The member's weeks by phase, the open ones soonest-closing first. @param {MyWindow[]} windows */
    function byPhase(windows) {
        const open = windows.filter((/** @type {MyWindow} */ w) => w.phase !== 'CLOSED')
            .sort((/** @type {MyWindow} */ a, /** @type {MyWindow} */ b) => a.finalDeadlineAt - b.finalDeadlineAt);
        return { open, closed: windows.filter((/** @type {MyWindow} */ w) => w.phase === 'CLOSED') };
    }

    /**
     * "1 other form still needs a response" — the one nudge this page makes. Under the lists, not in the form's
     * feedback line: it is about the OTHER weeks and must survive the member reading their confirmation. A count and
     * nothing more — no exclamation, no countdown, and nothing at all when every open form is answered.
     * @param {HTMLElement} host @param {MyWindow[]} open @param {MyWindow} lead
     */
    function appendOutstandingNudge(host, open, lead) {
        const waiting = open.filter((/** @type {MyWindow} */ w) => w !== lead && !w.submission);
        if (!waiting.length || !lead.submission) return;
        const note = document.createElement('div');
        note.className = 'ot-outstanding';
        note.setAttribute('role', 'status');
        note.textContent = waiting.length === 1
            ? '1 other form still needs a response.'
            : `${waiting.length} other forms still need a response.`;
        host.appendChild(note);
    }

    /**
     * A labelled list of OTHER weeks, under the form. An empty list renders nothing — a heading over no rows looks like
     * a failed load.
     * @param {HTMLElement} host @param {MyWindow[]} rows @param {string} title @param {MyWindow[]} all
     */
    function appendWeekList(host, rows, title, all) {
        if (!rows.length) return;
        const wrap = document.createElement('div');
        wrap.className = 'ot-history';
        wrap.innerHTML = `<div class="ot-history-title">${esc(title)}</div>
            <div class="ot-week-list">${rows.map(renderMyWeekRow).join('')}</div>`;
        host.appendChild(wrap);
        // These rows carry the same View/Open button the list did, so need the same wiring, or they are dead buttons.
        // WIRE THE NEW WRAPPER, NOT THE WHOLE HOST: this runs twice (open weeks, closed weeks), and searching `host`
        // gave the first list's buttons a second listener — one tap opened the week twice (two roster reads, two
        // renders, one landing in a detached node). Invisible, one non-idempotent line from a real bug.
        wireWeekButtons(wrap, host, all);
    }

    /**
     * Give every `data-openweek` button in `scope` its handler — one place, because the rows come from two call sites
     * and a button wired in only one is dead.
     * @param {HTMLElement} scope the container just rendered — never an ancestor holding earlier rows
     * @param {HTMLElement} cardHost the card body the opened form replaces (`scope` is inside it)
     * @param {MyWindow[]} windows
     */
    function wireWeekButtons(scope, cardHost, windows) {
        scope.querySelectorAll('[data-openweek]').forEach(btn =>
            btn.addEventListener('click', async () => {
                const week = String(btn.getAttribute('data-openweek'));
                const w = windows.find((/** @type {MyWindow} */ x) => x.weekEnding === week);
                if (!w) return;
                // Opening another week DESTROYS the form on screen. Ask first if it holds work.
                if (!await confirmDiscard()) return;
                releaseForm();
                const holder = document.createElement('div');
                cardHost.innerHTML = '';
                cardHost.appendChild(holder);
                const form = await renderWeekForm(holder, w, String(currentUser), { onSaved: () => {} });
                if (!adopt(holder, cardHost, form, w.weekEnding)) return;
                // A way BACK to the list. Opening a week replaces the whole card, so without this
                // the member is stranded on one form with no route to the others.
                if (windows.length > 1) appendBackToList(cardHost, windows);
            }));
    }

    /** @param {HTMLElement} host @param {MyWindow[]} windows */
    function appendBackToList(host, windows) {
        const back = document.createElement('button');
        back.type = 'button';
        back.className = 'ot-row-btn ot-back-to-list';
        back.textContent = '← Back to my current form';
        // Back to the layout they LANDED on — the soonest-closing unanswered form with the other
        // weeks beneath it. Returning to a bare index would reintroduce the very step
        // this arrangement removes, one tap further in.
        back.addEventListener('click', async () => {
            if (await confirmDiscard()) renderMine(host, windows);
        });
        host.appendChild(back);
    }

    /** One of the member's own weeks, as a row in a list. */
    /** @param {MyWindow} w */
    function renderMyWeekRow(w) {
        const submitted = !!w.submission;
        const tone = submitted ? 'ok' : (w.phase === 'CLOSED' ? 'bad' : 'warn');
        // Four states, one voice — what YOU did, then what that means now. The old set mixed a
        // passive record-keeping register ("Final availability recorded", "no form was submitted")
        // into a list otherwise written to the member.
        const state = submitted
            ? (w.phase === 'CLOSED' ? 'Submitted — now final' : 'Submitted — you can still change it')
            : (w.phase === 'CLOSED' ? 'Nothing was submitted' : 'Not submitted yet');
        return `
            <div class="ot-week-row ot-week-row--${tone}">
                <div class="ot-week-main">
                    <div class="ot-week-title">${esc(weekLabel(w.weekEnding))}</div>
                    <div class="ot-week-meta">
                        ${esc(weekSpan(w.weekStart, w.weekEnding))}<br>
                        ${w.phase === 'CLOSED'
                            ? `Closed ${esc(deadlineLabel(w.finalDeadlineAt))}`
                            : `Closes ${esc(deadlineLabel(w.finalDeadlineAt))}`}
                    </div>
                    <span class="ot-week-state ot-week-state--${tone}">${esc(state)}</span>
                </div>
                <div class="ot-week-actions">
                    <button type="button" class="ot-row-btn${w.phase === 'CLOSED' ? '' : ' ot-row-btn--primary'}"
                            data-openweek="${esc(w.weekEnding)}">${w.phase === 'CLOSED' ? 'View' : 'Open'}</button>
                </div>
            </div>`;
    }

    // ── Tabs ────────────────────────────────────────────────────────────────────────────────────

    function wireTabs() {
        el('otTabMine')?.addEventListener('click', () => showPanel('mine'));
        el('otTabAll')?.addEventListener('click', () => showPanel('all'));
        // Left/right arrows move between tabs, which is what a tablist is expected to do; without
        // it the roving tabindex below strands a keyboard user on whichever tab loaded selected.
        for (const id of ['otTabMine', 'otTabAll']) {
            el(id)?.addEventListener('keydown', (/** @type {KeyboardEvent} */ e) => {
                if (e.key !== 'ArrowLeft' && e.key !== 'ArrowRight') return;
                e.preventDefault();
                showPanel(id === 'otTabMine' ? 'all' : 'mine', true);
            });
        }
    }

    /**
     * @param {'mine'|'all'} which @param {boolean} [focus]
     *
     * Also stamps `data-ot-view` on `<body>`, which is what the PRINT rules key off. Only the
     * reviewer's workspace is a document — a member's form is a set of controls, and printing it
     * would produce a page of empty capsules. CSS alone cannot tell which panel is showing (both
     * exist in the document and `hidden` is toggled on a mid-tree element), so the one thing the
     * stylesheet needs to know is put where a stylesheet can read it.
     */
    function showPanel(which, focus = false) {
        const mine = which === 'mine';
        toggleTab('otTabMine', mine, focus);
        toggleTab('otTabAll', !mine, focus);
        const minePanel = el('otMinePanel');
        const allPanel  = el('otAllPanel');
        if (minePanel) minePanel.hidden = !mine;
        if (allPanel)  allPanel.hidden = mine;
        document.body.dataset.otView = which;
        // Its confirm bar is fixed to the foot, over the member's Submit bar (css-overtime-guides lead).
        if (mine) review.standDown();
    }

    /** @param {string} id @param {boolean} selected @param {boolean} [focus] */
    function toggleTab(id, selected, focus) {
        const t = el(id);
        if (!t) return;
        t.setAttribute('aria-selected', String(selected));
        t.setAttribute('tabindex', selected ? '0' : '-1');
        if (selected && focus) t.focus();
    }

    /** The strip, and with it the panels' tab roles: a panel is a tabpanel and a Tab stop only while a strip names it — without
     *  one, the form's panel was an empty Tab stop titled by a hidden tab (desktop audit, Nov 2026). @param {boolean} shown */
    function setTabStrip(shown) {
        const tabs = el('otTabs');
        if (tabs) tabs.hidden = !shown;
        for (const [id, tab] of [['otMinePanel', 'otTabMine'], ['otAllPanel', 'otTabAll']]) {
            const panel = el(id);
            if (panel && shown) { panel.setAttribute('role', 'tabpanel'); panel.setAttribute('aria-labelledby', tab); panel.tabIndex = 0; }
            else if (panel) for (const a of ['role', 'aria-labelledby', 'tabindex']) panel.removeAttribute(a);
        }
    }

    // ── Shared render helpers ───────────────────────────────────────────────────────────────────

    /** @param {HTMLElement|null} host @param {string} message */
    function renderLoading(host, message) {
        if (host) host.innerHTML = `<div class="ot-state">${esc(message)}</div>`;
    }

    /**
     * @param {HTMLElement|null} host
     * @param {() => any} [retry] what "Try again" should do. Defaults to a full reload, which is
     *   right for the two top-level cards and WRONG for the week detail — reloading everything
     *   there leaves the failed week exactly as it was, so the button appears to do nothing.
     */
    function renderError(host, retry) {
        if (!host) return;
        host.innerHTML = `
            <div class="ot-state ot-state--error" role="alert">
                <span class="ot-state-icon" aria-hidden="true">⚠️</span>
                Couldn't load overtime availability.
                <div class="ot-state-actions">
                    <button type="button" class="ot-row-btn ot-retry">Try again</button>
                </div>
            </div>`;
        // A CLASS, not an id: both cards can fail on the same load, and two elements sharing an id
        // is invalid markup that also breaks every id-based lookup — including this one's.
        host.querySelector('.ot-retry')?.addEventListener('click', () => (retry || loadEverything)());
    }

    /** The page's own chrome — About on the drawer logo, the header logo home. Both paths, once (`??=`, Nov 2026). */
    // The logo is an exit, so it asks about unsubmitted answers as the page's others do (48-hour review).
    function wireChrome() { openAboutLightbox ??= initAboutLightbox({ appLabel: 'Marylebone Roster — Overtime', getUserName: () => currentUser })?.open ?? null; wireHeaderLogo(() => leaveAfterAsking(() => !!currentForm?.isDirty(), () => { window.location.href = './'; })); }
    /** @param {boolean} [paused] switched off for everyone (owner, Nov 2026), rather than not open to this member */
    function renderUnavailable(paused = false) {
        const mine = el('otMineContent');
        const allPanel = el('otAllPanel');
        const title = el('otMineTitle');   // paused, it names the feature, not a form that is not there (desktop audit, Nov 2026)
        setTabStrip(false);
        if (allPanel) allPanel.hidden = true;
        if (paused && title) title.innerHTML = '<span aria-hidden="true">⏱️</span> Overtime availability';
        // Either way there is no form, so nothing that describes one stays: the hint, both caveats, and
        // the ? and chevron only start() wires (overtime-ui-14; the paused CSS rule covered that path only).
        document.querySelectorAll('#otMineCard .hint, #otMineCard .card-header-actions, .ot-explainer, .ot-privacy')
            .forEach((n) => n.classList.add('hidden'));
        if (mine) {
            mine.innerHTML = `
                <div class="ot-state">
                    <span class="ot-state-icon" aria-hidden="true">${paused ? '⏸️' : '🔒'}</span>
                    ${paused ? "Overtime availability, where you told the roster team when you could work overtime, isn’t in use at the moment. If it comes back, your manager will let you know."
                        : "Overtime availability isn’t open to everyone yet. Your manager will let you know when it is."}
                    <a href="./" class="role-card-back">← Back to calendar</a>
                </div>`;
        }
    }

    /**
     * A `function` declaration, NOT `const el = id => …`: `start()` is called from the access gate near the top of
     * `init()`, before the bottom of the body runs, and a `const` arrow is in the temporal dead zone until its line —
     * every call threw, and the page silently did nothing. Function declarations hoist.
     * @param {string} id
     */
    function el(id) { return document.getElementById(id); }

}
