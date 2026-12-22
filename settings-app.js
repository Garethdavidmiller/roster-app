// @ts-check
/**
 * settings-app.js — Coordinator for settings.html.
 *
 * Owns: the page's start-up (through page-start.js) and its cards, each reporting its state to settings-status.js. The `?`
 * panels' content is settings-tips.js, the Password card settings-password-card.js and the Install card
 * settings-install-card.js; the Work Email and Pay Calculator Data cards are wired here. The session is
 * shared with every page via the same AUTH_KEY, so a member signed in elsewhere arrives without the login
 * overlay.
 */

import { CONFIG, teamMembers } from './roster-data.js';
import { CONTACT_EMAIL_MAX, contactEmailProblem, workEmailLocalPart, workEmailFrom, emailMayBeAnyDomain } from './email-utils.js';
import { payCalculatorPrices, sentPayReminder } from './pay-audience.js';
import { formatDayMonthYear } from './date-format.js';
import { getStaffContact, saveStaffContact, deleteStaffContact, withClaimRetry } from './firebase-client.js';
import { initNavPanel } from './nav-panel.js';
import { initNotificationsCard } from './notif-card.js';
import { getSession, sessionReady, reconcileExpiredIdentity } from './session.js';
import { navGatesFor } from './auth-policy.js';
import { startPage } from './page-start.js';
import { initCardCollapse, confirmDialog } from './overlay.js';
import { refusePrintKey } from './print-notice.js';
import { summarise, shouldOpen } from './settings-status.js';
import { CARD_TIPS, cardTipsFor } from './settings-tips.js';
import { initPasswordCard, passwordSaving, passwordTyped } from './settings-password-card.js';
import { captureInstallOffer, initDeviceCard } from './settings-install-card.js';
import { setStatus, markFault } from './status-text.js';
import { isUnknownOutcome, writeFailureLine } from './claim-retry.js';
import { watchTyping } from './typed-since.js';
import { reportWork, workAtRisk } from './unsaved-work.js';
import { focusStillWith } from './two-tap.js';
import { signOutAndLeave, askBeforeSignOut } from './page-session.js';
import { withSlowSaveNotice, writesInFlight } from './slow-save.js';
import { inventoryOf, inventorySummary, keysWithFigures } from './paycalc-inventory.js';
import { selectBackupKeys } from './paycalc-transfer.js';
import { pcPrefix, setPaycalcNamespace } from './paycalc-migrations.js';
import { payslipsShownTo } from './paycalc-periods.js';
import { lsGet, lsKeys } from './ls.js';
import { initAboutLightbox, wireHeaderLogo } from './about-lightbox.js';
import { initTipsLightbox } from './tips-lightbox.js';
import { registerServiceWorker, reloadWhenNotBusy } from './sw-register.js';
import { markPageReady } from './perf-reporter.js';

/**
 * AUTH_AND_SESSIONS.md → "The page shell": the coordinator body is an exported init() invoked by
 * settings-boot.js (CSP `script-src 'self'` blocks inline module scripts). The page is driven in a browser
 * (e2e/settings.spec.js); its rules live in the Node-tested modules it calls (settings-status.js,
 * own-password.js, paycalc-inventory.js).
 */
export function init() {
    // THE NEW DESIGN IS THIS PAGE'S OWN (docs/SATIN_ONLY_PLAN.md 2.1): its markup carries the body classes, the head and
    // each section's datum on its hint, and settings.css its rules. What every card page shares is started by
    // satin-dress-cards.js; where satin-early.js has already started it, this call does nothing. Your data's place is
    // this page's own rule (yourDataUnderAccount, below).
    Promise.all([import('./satin-dress-cards.js'), import('./satin-common.js')])
        .then(([cards, common]) => { cards.startSatinPage('settings'); common.watch(yourDataUnderAccount); })
        .catch(err => console.error('[satin] could not start:', err));

    // Listen for the browser's install offer NOW, before the sign-in wait: Chromium fires
    // `beforeinstallprompt` once, early, and the Device card is wired only after sign-in.
    const installOffer = captureInstallOffer();

    // ── IS THIS ACCOUNT AND THIS DEVICE SET UP? ──────────────────────────
    //
    // Each card reports its own state as its data lands; this paints the chip, opens the card if it needs
    // looking at, and repaints the line at the top. The RULES are in settings-status.js and nothing here
    // duplicates them — in particular, nothing here decides that an unreported card is fine.
    //
    // `_cardHandles` holds the collapse handles so a card can be opened AFTER it was wired: three of the four
    // states arrive long after the page has drawn.

    /** @type {Record<string, import('./settings-status.js').CardState>} */
    const _states = {};
    /** @type {Record<string, { setOpen(open: boolean): void }>} */
    const _cardHandles = {};
    /** Chip element id per card. @type {Record<string, string>} */
    const _CHIP_IDS = {
        'work-email':    'contactStatusChip',
        'password':      'passwordStatusChip',
        'notifications': 'notifStatusChip',
        'pay-data':      'payDataStatusChip',
        'install':       'deviceStatusChip',
    };

    /**
     * A card tells the page what it found.
     *
     * @param {string} id one of settings-status.js's card ids.
     * @param {import('./settings-status.js').CardState} state
     * @param {string} [chip] the chip text. Omitted leaves the chip untouched, which is what a
     *   card wants while it is still reading — an empty chip renders as nothing (`:empty`).
     * @param {string} [tone] the chip's colour, when it must not follow `state` — only `'plain'`
     *   today, for the notifications "Off" a member chose: `ok` to the summary, but no green.
     */
    function reportSetting(id, state, chip, tone = state) {
        _states[id] = state;
        if (chip !== undefined) {
            const el = document.getElementById(_CHIP_IDS[id]);
            // Through `setStatus`, not `.textContent`: a chip reading "✓ Saved" in a header a
            // screen reader walks would otherwise announce the tick as a word (status-text.js).
            if (el) {
                setStatus(el, chip);
                // The chip's colour is the state that wrote its words, set here and only here so the two
                // cannot disagree: a report without a chip leaves both alone. shared-overlays.css (THE STATUS STRIP)
                // colours `ok` and `action`/`blocked`; every other tone — `'plain'` included — stays neutral.
                el.dataset.tone = tone;
            }
        }
        // Opening is one-way. A card the member has been shown must not shut under them because a
        // later report improved — they may be typing in it.
        if (shouldOpen(state)) _cardHandles[id]?.setOpen(true);
        _paintSummary();
    }

    /** What the summary last showed, so a report that changes nothing in it repaints nothing. */
    let _summaryShown = '';
    function _paintSummary() {
        const box   = document.getElementById('settingsSummary');
        const line  = document.getElementById('settingsSummaryLine');
        const items = document.getElementById('settingsSummaryItems');
        if (!box || !line || !items) return;
        const s = summarise(_states);
        // ONLY WHEN IT CHANGES: the line is a live region, so a rewrite on every report is re-announced for each card
        // that answers, and rebuilds the to-do links under the reader's focus.
        const shownNow = JSON.stringify([s.tone, s.headline, s.items, s.cards, s.ids]);
        if (shownNow === _summaryShown) return;
        _summaryShown = shownNow;
        box.hidden = false;
        box.setAttribute('data-tone', s.tone);
        setStatus(line, s.headline);
        items.textContent = '';
        s.items.forEach((t, i) => {   // each to-do is a link to the card that fixes it
            const a = items.appendChild(document.createElement('li')).appendChild(document.createElement('a'));
            a.href = `#${s.cards[i]}`; a.textContent = t;
            a.onclick = () => _cardHandles[s.ids[i]]?.setOpen(true);   // open first, so the jump lands on it open
        });
    }

    // Tear down a lingering privileged Firebase identity whose local app session has expired, so a
    // direct deep-link to this page can't keep an old credential live.
    // Fire-and-forget, login-safe: no-op on a valid session, stands down if a login supersedes it.
    reconcileExpiredIdentity().catch(() => {});   // it handles and logs its own failures; this only keeps an unexpected one from going unhandled

    // ── Check session ─────────────────────────────────────────────────────────────
    // `let`: after an in-place sign-in (AUTH_AND_SESSIONS.md → "In-place sign-in") these are refreshed inside
    // initAuthorised() from the just-saved session — the module loaded while signed out.
    let currentSession   = getSession();
    let currentUser      = currentSession?.name ?? null;

    // Assigned by initIconLightbox (runs inside initApp when signed in); the closure
    // below only reads it when the drawer logo is tapped.
    /** @type {any} */
    let openAboutLightbox = null;

    // Nav panel. NOT wired at module scope for a signed-out visitor — initAuthorised() wires it, so the
    // drawer renders ONCE, with the signed-in identity (a module-scope call double-renders with two
    // identities). A signed-out visitor is not stranded: the full-screen login
    // overlay carries its own "← Back to calendar" (login-overlay.js). Only ever wired for a signed-in
    // member, so Sign out is always there.
    function wireNavPanel() {
        initNavPanel({
        // Drawer Circular/Newsletter read waits for the session (AUTH_AND_SESSIONS.md → "The two-phase load (E1)").
        authReady: sessionReady,
            currentPage: 'settings',
            memberName:  currentUser,
            ...navGatesFor(currentUser),   // the pill gates (auth-policy.js); all false signed out
            onLogoClick: () => openAboutLightbox?.(),
            onSignOut:   () => signOutAndLeave({ to: './' }),
            // A SAVE ON ITS WAY IS ASKED ABOUT FIRST: the email's write and the password's change are counted
            // by `writesInFlight`, and the password's re-authentication — before anything is written — by
            // `passwordSaving()`, which asks "without saving?" only until the change is sent: after that
            // "still saving" is the whole truth.
            beforeSignOut: askBeforeSignOut(() => passwordSaving() && writesInFlight() === 0),
        });
    }

    // ── Wired BEFORE the sign-in decision, as Operations does, so nothing a card does can stop them ──────
    // Hold a release's reload, and a notification tap, while a save is on its way: the email's writes and the password's
    // change are counted by `writesInFlight` (slow-save, claim-retry.js), the re-authentication before them by
    // `passwordSaving()` (settings-password-card.js). And while something typed is not saved: a release arriving then
    // reloaded the page under a half-typed password. Behaviour-tested in e2e/settings.spec.js.
    const _busy = () => writesInFlight() > 0 || passwordSaving() || passwordTyped() || workAtRisk();
    registerServiceWorker({ beforeReload: () => reloadWhenNotBusy(_busy), isBusy: _busy });
    // The ? buttons are static markup, signed in or not. The Notifications panel's admin-only kinds are asked
    // at each open, by the same gate that lists them on the card (below).
    initTipsLightbox(CARD_TIPS, { getIsAdmin: () => !!currentUser && navGatesFor(currentUser).isAdmin });

    // The start-up every card-opening page shares (page-start.js): the Back guard, the policy (auth-policy.js) decided
    // from the LOCAL session — any named user, Other Staff admitted — and the in-place sign-in. Before initAuthorised
    // runs it re-establishes the Firebase session (`sessionReady`), runs the forced set-password step with the session as
    // its barrier, and starts the error reporter and the usage and latency counts (page-start.js says why each).
    // Ctrl+P / ⌘P says what the printed note says, rather than previewing it (print-notice.js).
    refusePrintKey({ confirmDialog });
    startPage({ page: 'settings', label: 'Settings', run: initAuthorised,
        // Not reachable while the policy admits every named member: a refusal added later fails closed,
        // back to the roster, rather than open.
        refuse: () => window.location.replace('./') });

    /**
     * The authorised (signed-in) init body: on an already-signed-in load, or from the login overlay's
     * onSuccess on the in-place path. Runs exactly once per page life either way.
     */
    function initAuthorised() {
        // Refresh identity — on the in-place path the module loaded signed-out, so re-read the just-saved
        // session (saveSession ran before onSuccess). Identical no-op re-read on a normal signed-in load.
        currentSession  = getSession();
        currentUser     = currentSession?.name ?? null;
        // The ? panels for THIS reader: an Other Staff login's Work Email panel says any domain will do (settings-tips.js).
        if (emailMayBeAnyDomain(currentUser)) initTipsLightbox(cardTipsFor({ anyDomainEmail: true }), { getIsAdmin: () => !!currentUser && navGatesFor(currentUser).isAdmin });
        // The drawer, ONCE, with the signed-in identity, and BEFORE the cards: each card is wired in its own try
        // (wireCard), but the drawer is what holds Sign out, so it comes first whatever a card does.
        wireNavPanel();
        initApp();
        // Usable from here: the cards are wired — on the sign-in path, AFTER the sign-in, which is where the
        // sign-in timing ends (perf-reporter.js). A load that asked somebody to type records no "usable"; its
        // sign-in is the figure.
        markPageReady();
    }

    // ── Main app init (runs when authenticated) ───────────────────────────────────
    function initApp() {
        // EACH CARD IS WIRED ON ITS OWN: one card that threw would stop every card after it, and the summary — which
        // waits for all of them — would say "Checking…" for good. A card that cannot be set up says so on its own chip.

        // Work Email card
        wireCard('work-email', initContactCard);

        // Password card (AUTH_AND_SESSIONS.md → "Chosen passwords" — chosen password + migration status; settings-password-card.js)
        wireCard('password', () => initPasswordCard({ member: currentUser, reportSetting, cardHandles: _cardHandles }));

        // Notifications card. It reports its own state (notif-card-core.js's words are the authority); it names the pay
        // reminder only to those it is SENT to (`sentPayReminder`, the server's rule) and the admin-only kinds to the admin.
        wireCard('notifications', () => {
            _cardHandles['notifications'] = initNotificationsCard({
                onState: (state, chip, tone) => reportSetting('notifications', state, chip, tone),
                payReminders: sentPayReminder(teamMembers.find(m => m.name === currentUser) ?? null),
                adminNotices: !!currentUser && navGatesFor(currentUser).isAdmin,
                sessionReady,
            });
        });
        // Pay Calculator Data — a pointer card, so collapse and the inventory are all it has. Read
        // BEFORE the Install card: on an iPhone its first step copies the figures across
        // when this device holds some, and this card's inventory is the one count of them.
        let holdsPayFigures = false;
        wireCard('pay-data', () => {
            const me = teamMembers.find(m => m.name === currentUser) ?? null, shown = payCalculatorPrices(me, { periods: payslipsShownTo(me) });
            document.getElementById('payDataCard')?.toggleAttribute('hidden', !shown);   // the Pay page's own rule; its label follows (shared-cards.css, `.group-label:has(+ .card[hidden])`)
            if (!shown) return reportSetting('pay-data', 'n/a');
            _cardHandles['pay-data'] = initCardCollapse('payDataToggleHeader', 'payDataBody', 'payDataChevron');
            holdsPayFigures = initPayDataCard();
        });

        // Install. It is either an offer or, on an iPhone in a browser, the prerequisite for
        // notifications — the one case that is a to-do, and the one case it opens itself. Either way
        // it reports at once, with its chip, so the chip and the summary are one report.
        wireCard('install', () => {
            _cardHandles['install'] = initCardCollapse('deviceToggleHeader', 'deviceBody', 'deviceChevron');
            initDeviceCard((state, chip) => reportSetting('install', state, chip), installOffer, holdsPayFigures);
        });

        // Icon lightbox
        wireCard(null, initIconLightbox);
    }

    /**
     * Wire one card, so a throw in it costs that card alone (see initApp).
     * @param {string|null} id the card's settings-status.js id, told `error`; null for the About panel,
     *   which has no state to report
     * @param {() => void} wire
     */
    function wireCard(id, wire) {
        try {
            wire();
            // A card can report DURING its wiring, before its handle is stored to be opened (Notifications, its markup missing).
            if (id && _states[id] && shouldOpen(_states[id])) _cardHandles[id]?.setOpen(true);
        } catch (err) {
            console.error(`[settings] the ${id ?? 'About'} card could not be set up:`, err);
            if (id) reportSetting(id, 'error', 'Couldn’t check');
        }
    }

    // ── Pay Calculator Data — what this device is actually holding ────────────────
    //
    // "Saved in this browser only" is a warning about nothing until it says how much. `paycalc-inventory.js`
    // already answers this for the backup card, so it answers here too — the summary, the itemised list and
    // the damage preflight cannot disagree.
    //
    // It reports `n/a`: there is no wrong amount of pay data, so this card can never be a to-do or delay "all
    // set". The chip is information, not a verdict.
    /** @returns {boolean} whether this browser holds ANY of this member's pay calculator figures — what the line says */
    function initPayDataCard() {
        const line = document.getElementById('payDataInventory');
        try {
            // The keys are namespaced per member, so the namespace must be set before they can be found —
            // Settings never opens the pay calculator, where that normally happens. `lsKeys` is the iOS-safe
            // enumerator (ls.js); a private-mode SecurityError returns an empty list.
            setPaycalcNamespace(currentUser || undefined);
            // `selectBackupKeys` is the ONE selector — this member's prefix, minus the device-level flags.
            // Unfiltered keys would be sliced by the prefix length and classified 'unknown', so a phone with
            // no pay data would report a pile of it.
            // EVERY kind it holds, not payslips and tax years alone: pension history, settings or back pay
            // alone would otherwise read "None saved" and hide the Install card's copy-your-figures step from
            // a member with figures to lose. `inventorySummary` words it.
            const sum = inventorySummary(inventoryOf(keysWithFigures(selectBackupKeys(lsKeys(), pcPrefix()), pcPrefix(), lsGet), pcPrefix()));
            if (line) line.textContent = sum.any
                ? `${sum.line} — saved in this browser on this device`
                : 'No pay calculator history saved in this browser yet';
            reportSetting('pay-data', 'n/a', sum.chip);
            return sum.any;
        } catch (err) {
            console.warn('[payData] Inventory failed:', err);
            if (line) line.textContent = '';
            reportSetting('pay-data', 'n/a');
            return false;
        }
    }

    // ── Work Email card ───────────────────────────────────────────────────────────
    function initContactCard() {
        const emailInput = /** @type {HTMLInputElement} */ (document.getElementById('workEmailInput'));
        const saveBtn    = /** @type {HTMLButtonElement} */ (document.getElementById('workEmailSaveBtn'));
        const removeBtn  = /** @type {HTMLButtonElement|null} */ (document.getElementById('workEmailRemoveBtn'));
        const feedback   = /** @type {HTMLElement} */ (document.getElementById('contactFeedback'));
        // REPORT BEFORE BAILING. `unknown` outranks every other state, so a card that never reports holds the
        // whole summary on "Checking your settings…" for the life of the page, hiding a genuine to-do on a
        // DIFFERENT card. The markup is missing, so nothing was learnt: `error`, not `n/a`.
        if (!emailInput || !saveBtn) { reportSetting('work-email', 'error', 'Couldn’t check'); return; }

        _cardHandles['work-email'] = initCardCollapse('contactToggleHeader', 'contactBody', 'contactChevron');

        // AN OTHER STAFF LOGIN TYPES THE WHOLE ADDRESS, on any domain (owner decision): they need not have a
        // Chiltern mailbox. For them the field is a plain email box — no domain beside it, nothing stripped or
        // completed — and the save asks only that it is an address. Everyone else is held to Chiltern's, as the
        // staffContact rule holds them (emailMayBeAnyDomain, email-utils.js).
        const anyDomain = emailMayBeAnyDomain(currentUser);
        /** What the field shows of a saved address. @param {string} v */
        const shown = v => (anyDomain ? v : workEmailLocalPart(v));
        /** The address to save from what is typed. @param {string} v */
        const full  = v => (anyDomain ? v.trim() : workEmailFrom(v));

        // The domain, beside the field rather than appended in silence on blur. Removed, not hidden, for an
        // address on any domain, so the field is the row's last child and takes back its own right corners.
        const domainEl = document.getElementById('workEmailDomain');
        if (domainEl && anyDomain) domainEl.remove();
        else if (domainEl) domainEl.textContent = '@' + CONFIG.WORK_EMAIL_DOMAIN;
        if (anyDomain) emailInput.placeholder = 'name@yourcompany.co.uk';

        // Guard against a slow Firestore load overwriting text the user has already typed.
        // Listen to both 'input' and 'change' — some browsers (Chrome on Android) fire
        // 'change' but not 'input' when autofilling a field.
        let userHasTyped = false;
        let userSaved    = false;   // a completed save outranks the slow initial load
        const markUserTyped = () => { userHasTyped = true; };
        emailInput.addEventListener('input',  markUserTyped);
        emailInput.addEventListener('change', markUserTyped);
        // The field owns the LOCAL PART only — the domain sits beside it. Autofill and a
        // pasted address both arrive complete, so strip our own domain back off rather than
        // rendering it twice. 'change' as well as 'blur' because autofill fires change.
        const stripDomain = () => { emailInput.value = shown(emailInput.value); };
        emailInput.addEventListener('change', stripDomain);
        emailInput.addEventListener('blur', () => {
            stripDomain();
        });
        // "✓ SAVED" ANSWERS THE ADDRESS IT WAS SAID ABOUT: typing a different one clears it, else the new address
        // reads as saved before Save is pressed.
        let savedEmail = '';   // the full address the card last saw saved; '' when none is
        /** Whether the box now holds what is saved — an empty box when nothing is. */
        const boxIsSaved = () => (emailInput.value.trim() ? full(emailInput.value) : '').toLowerCase() === savedEmail.toLowerCase();
        // Only what the MEMBER typed: the box is also filled from what is saved, and emptied by a removal.
        reportWork('your work email', () => (userHasTyped && !boxIsSaved() ? 'editing' : null));
        emailInput.addEventListener('input', () => {
            if (feedback.classList.contains('ok') && !boxIsSaved()) setFeedback('', '');
            // …and "not saved yet" is untrue once the box is typed back to the saved address.
            else if (feedback.classList.contains('pending') && boxIsSaved()) setFeedback('', '');
        });

        function setFeedback(/** @type {string} */ msg, /** @type {string} */ state, /** @type {HTMLElement|null} */ at = null) {
            setStatus(feedback, msg);   // a leading ✓ is decoration, not a word to announce (status-text.js)
            feedback.className   = `contact-feedback${state ? ' ' + state : ''}`;
            markFault([emailInput], 'contactFeedback', at);   // the box says it is at fault too
        }
        function formatDate(/** @type {any} */ ts) {
            try {
                const d = ts?.toDate?.();
                if (!d || isNaN(d.getTime())) return null;
                return formatDayMonthYear(d);
            } catch { return null; }
        }

        // The subtitle earns its line twice over: before saving it says WHY to save an address,
        // after saving it says WHICH address is saved — which is the question a collapsed card
        // has to answer without being opened.
        const hintEl = document.getElementById('contactHint');
        const WHY_HINT = anyDomain ? 'Save your work email for account recovery' : 'Save your Chiltern work email for account recovery';
        if (hintEl && anyDomain) hintEl.textContent = WHY_HINT;   // the markup's words name Chiltern's domain

        // The hint takes the FULL address explicitly: the field holds only the local part now,
        // so reading it back would put a half-address on the collapsed card — which is the one
        // place that has to answer "which address is saved?" without being opened.
        function showSavedState(/** @type {string|null} */ dateStr, /** @type {string} */ fullEmail) {
            userSaved = true;
            setFeedback(dateStr ? `✓ Saved — last updated ${dateStr}` : '✓ Saved', 'ok');
            markSaved(fullEmail);
        }

        /** An address IS saved: the card offers to remove it, its subtitle names it, and the summary counts it done.
         *  @param {string} fullEmail */
        function markSaved(fullEmail) {
            savedEmail = fullEmail || '';
            if (removeBtn) removeBtn.hidden = false;
            if (hintEl && fullEmail) hintEl.textContent = fullEmail;
            reportSetting('work-email', 'ok', '✓ Saved');
        }

        function clearSavedState() {
            savedEmail = '';
            setFeedback('', '');
            if (removeBtn) removeBtn.hidden = true;
            if (hintEl) hintEl.textContent = WHY_HINT;
            reportSetting('work-email', 'action', 'Not saved');
        }

        // Load existing email; show a loading message while waiting.
        setFeedback('Checking for a saved email…', '');
        // Through the claim retry, as Operations reads the same collection: a token minted before this
        // member's `name` claim existed is refused until it refreshes, else "Couldn’t check" for a saved email.
        sessionReady.then(() => withClaimRetry(() => getStaffContact(/** @type {string} */ (currentUser)))).then(data => {
            // A fast type-and-save can beat this slow initial load: once the user has SAVED, the load's
            // stale result must not wipe the "✓ Saved" feedback or re-hide the Remove button — bail
            // entirely (the saved state on screen is newer than this read).
            if (userSaved) return;
            if (data?.workEmail && !userHasTyped) {
                emailInput.value = shown(data.workEmail);
                showSavedState(formatDate(data.updatedAt), data.workEmail);
            } else if (data?.workEmail && userHasTyped) {
                // User started typing before the load finished — keep their input, and clear the loading
                // message without a "✓ Saved" that would answer a Save they have not pressed. But an address
                // IS saved, so the card says which and offers Remove.
                setFeedback('', '');
                markSaved(data.workEmail);
            } else {
                clearSavedState();
            }
        }).catch(err => {
            console.warn('[staffContact] Load failed:', err);
            // The `.then`'s rule holds here too: a save made while this read was out is newer than its
            // failure, so "✓ Saved" and its chip stay.
            if (userSaved) return;
            setFeedback('Couldn’t check your saved email — check your connection.', 'err');
            // NOT 'action': nothing was learnt, so the summary must not count it as a to-do and
            // must not count it as done either. `error` opens the card and holds back "all set".
            reportSetting('work-email', 'error', 'Couldn’t check');
        });

        emailInput.addEventListener('keydown', e => {   // not the Enter that accepts an input method's suggestion, which saved half-typed text
            if (e.key === 'Enter' && !e.isComposing) { e.preventDefault(); saveBtn.click(); }
        });

        saveBtn.addEventListener('click', async () => {
            let saveUnknown = false;   // the save's outcome is not known: the button stays off (below)
            const pressedFromKeys = document.activeElement === saveBtn;
            const email = full(emailInput.value);
            setFeedback('', '');

            // ONE DECISION, worded here (contactEmailProblem, email-utils.js): Operations asks it too, and it is the rule's.
            const problem = contactEmailProblem(email, currentUser);
            if (problem) {
                setFeedback({ 'empty': 'Please enter your work email address.',
                    'too-long': `That address is too long. An email address can be up to ${CONTACT_EMAIL_MAX} characters.`,
                    'invalid': 'That doesn’t look like a valid email address.',
                    'not-chiltern': `Please use your Chiltern work email (ending @${CONFIG.WORK_EMAIL_DOMAIN}).` }[problem], 'err', emailInput);
                emailInput.focus(); return;
            }

            saveBtn.disabled    = true;
            saveBtn.textContent = 'Saving…';
            // A CORRECTION TYPED WHILE THE SAVE IS OUT IS KEPT, never overwritten by the saved address under "✓ Saved":
            // anything typed since stays, and the card says it is not saved yet.
            const typedSince = watchTyping(emailInput);   // the same address retyped is nothing new (typed-since.js)
            try {
                await sessionReady;
                // withSlowSaveNotice: offline, a Firestore write settles only when the server answers,
                // and "Saving…" alone reads as a freeze.
                await withSlowSaveNotice(saveStaffContact(currentUser, email));
                const today = formatDayMonthYear(new Date());
                const kept = typedSince(now => full(now).toLowerCase() === email.toLowerCase());
                if (!kept) emailInput.value = shown(email);
                showSavedState(today, email);
                if (kept) setFeedback(`Saved ${email}. The change you made since is not saved yet — select Save email to save it.`, 'pending');
            } catch (err) {
                console.warn('[staffContact] Save failed:', err);
                // The app never verifies an email, so the check is the member's: is it SAVED.
                saveUnknown = isUnknownOutcome(err);
                setFeedback(writeFailureLine(err, { failed: 'Couldn’t save', what: 'the save', whereToCheck: 'that your email is saved' }), 'err');
            } finally {
                // A write whose outcome is unknown keeps the control off until reload, as Operations does
                // (AUTH_AND_SESSIONS 22): pressed again, it could only be refused.
                saveBtn.disabled    = saveUnknown;
                saveBtn.textContent = 'Save email';
                // Disabled while it worked, it let go of the keyboard; back to it, unless the member has moved on.
                if (pressedFromKeys && focusStillWith(saveBtn)) saveBtn.focus();
            }
        });

        if (removeBtn) {
            removeBtn.addEventListener('click', async () => {
                let removeUnknown = false;
                const pressedFromKeys = document.activeElement === removeBtn;
                if (!await confirmDialog({ title: 'Remove your work email?', message: 'Only you and the admin can see it. You can save it again at any time.',
                    confirmLabel: 'Remove', danger: true })) return;
                removeBtn.disabled = true;
                const typedSince = watchTyping(emailInput);   // a replacement typed meanwhile is kept; an emptied box is nothing new
                try {
                    await sessionReady;
                    await withSlowSaveNotice(deleteStaffContact(currentUser));
                    const kept = typedSince(now => now.trim() === '');
                    if (!kept) emailInput.value = '';
                    clearSavedState();
                    if (kept) setFeedback('Your saved email is removed. The address you typed since is not saved yet — select Save email to save it.', 'pending');
                } catch (err) {
                    console.warn('[staffContact] Remove failed:', err);
                    removeUnknown = isUnknownOutcome(err);
                    setFeedback(writeFailureLine(err, { failed: 'Couldn’t remove', what: 'the removal', whereToCheck: 'it is gone' }), 'err');
                } finally {
                    removeBtn.disabled = removeUnknown;
                    if (pressedFromKeys && focusStillWith(removeBtn)) (removeBtn.offsetParent ? removeBtn : emailInput).focus();   // a removal hides its own button
                }
            });
        }
    }

    // ── Icon lightbox ─────────────────────────────────────────────────────────────
    // About panel (version, update status, bug link) is the shared about-lightbox.js.
    function initIconLightbox() {
        const about = initAboutLightbox({
            appLabel: 'Marylebone Roster — Settings',
            getUserName: () => currentUser,
        });
        if (about) openAboutLightbox = about.open;

        wireHeaderLogo();   // the header logo goes back to the calendar (about-lightbox.js)
        // The coming-soon lightbox is owned entirely by nav-panel.js (open/close, Escape,
        // Android Back, focus trap). Do not re-wire it here — a duplicate handler leaves the
        // nav-panel state flags out of sync.
    }
}

/**
 * YOUR DATA STANDS UNDER YOUR ACCOUNT (owner decision). On a computer Settings is two equal columns (settings.css → the
 * new design's rules), and Your data under Your account balances them. On a phone the order becomes Your account, Your
 * data, This device: the member's own things, then this phone's.
 *
 * …UNLESS YOUR ACCOUNT HAS OPENED ITSELF. Work Email and Password open by themselves when they need the member
 * (settings-status.js → `shouldOpen`), and the left column then runs far longer than the right. While either chip says
 * so — its tone `action`, `blocked` or `error`, set by this module with its words — Your data stays at the foot of the
 * right column, where the markup puts it.
 *
 * Moved only when not already in place, and never while focus is inside it, so a control is not moved under the reader.
 * Run on every change to the page (satin-common.js → watch), and NOT UNTIL BOTH TONES HAVE ARRIVED, else the section
 * jumps under Your account and back when a card opens itself.
 */
const OPENS_ITSELF = ['action', 'blocked', 'error'];
function yourDataUnderAccount() {
    const main = document.querySelector('.col-main'), side = document.querySelector('.col-side');
    const label = document.getElementById('payDataLabel'), card = document.getElementById('payDataCard');
    if (!main || !side || !label || !card) return;
    const tones = ['contactStatusChip', 'passwordStatusChip'].map(id => document.getElementById(id)?.dataset.tone ?? '');
    if (tones.some(t => !t)) return;   // a card still checking: where it stands is not known yet
    const accountOpen = tones.some(t => OPENS_ITSELF.includes(t));
    const to = accountOpen ? side : main;
    if (label.parentElement === to && label.nextElementSibling === card && to.lastElementChild === card) return;
    if (card.contains(document.activeElement)) return;
    to.append(label, card);
}
