// @ts-check
/**
 * settings-app.js — Coordinator for settings.html.
 *
 * Owns: login/session check and the page's cards, each reporting its state to settings-status.js. The `?`
 * panels' content is settings-tips.js, the Password card settings-password-card.js and the Install card
 * settings-install-card.js; the Work Email and Pay Calculator Data cards are wired here. The session is
 * shared with every page via the same AUTH_KEY, so a member signed in elsewhere arrives without the login
 * overlay.
 */

import { CONFIG, CONTACT_EMAIL_MAX, contactEmailProblem, workEmailLocalPart, workEmailFrom, emailMayBeAnyDomain, teamMembers } from './roster-data.js';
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
import { initPasswordCard, passwordSaving } from './settings-password-card.js';
import { captureInstallOffer, initDeviceCard } from './settings-install-card.js';
import { setStatus } from './status-text.js';
import { unconfirmedWriteLine } from './claim-retry.js';
import { signOutAndLeave, askBeforeSignOut } from './page-session.js';
import { withSlowSaveNotice, writesInFlight } from './slow-save.js';
import { inventoryOf, inventorySummary } from './paycalc-inventory.js';
import { selectBackupKeys } from './paycalc-transfer.js';
import { pcPrefix, setPaycalcNamespace } from './paycalc-migrations.js';
import { payslipsShownTo } from './paycalc-periods.js';
import { lsKeys } from './ls.js';
import { satinAllowed, satinCalendarOn, setSatinCalendar, satinWanted } from './satin-flag.js';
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
    // THE NEW DESIGN ON TRIAL (Satin; satin-flag.js): on a device whose Settings switch is on, from the first paint, so
    // the sign-in screen wears it too. satin-dress-cards.js moves and annotates this page's own controls, never replaces one;
    // a Satin that fails to start leaves today's page as it is.
    if (satinWanted()) import('./satin-dress-cards.js').then(m => m.startSatinPage('settings')).catch(err => console.error('[satin] could not start:', err));

    // Listen for the browser's install offer NOW, before the sign-in wait (Sep 2026 review):
    // Chromium fires `beforeinstallprompt` once, early, and the Device card is wired only after
    // sign-in — so the event had come and gone before anything listened, and the row never showed.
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

    function _paintSummary() {
        const box   = document.getElementById('settingsSummary');
        const line  = document.getElementById('settingsSummaryLine');
        const items = document.getElementById('settingsSummaryItems');
        if (!box || !line || !items) return;
        const s = summarise(_states);
        box.hidden = false;
        box.setAttribute('data-tone', s.tone);
        setStatus(line, s.headline);
        items.textContent = '';
        s.items.forEach((t, i) => {   // each to-do is a link to the card that fixes it (desktop audit, 7 Nov 2026)
            const a = items.appendChild(document.createElement('li')).appendChild(document.createElement('a'));
            a.href = `#${s.cards[i]}`; a.textContent = t;
            a.onclick = () => _cardHandles[s.ids[i]]?.setOpen(true);   // open first, so the jump lands on it open
        });
    }

    // Tear down a lingering privileged Firebase identity whose local app session has expired, so a
    // direct deep-link to this page can't keep an old credential live (review item 7 / Finding #9).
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
    // drawer renders ONCE, with the signed-in identity (do not restore a module-scope call: it
    // double-rendered with two identities). A signed-out visitor is not stranded: the full-screen login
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

    // ── Wired BEFORE the sign-in decision, as Operations does ──────────────────────
    // initAuthorised() has no try/catch on the signed-in path, so a throw in any card's wiring would skip
    // these. Hold a release's reload, and a notification tap, while a save is on its way: the contact card's
    // writes are counted by slow-save; the password's change and its "own password" record by
    // `trackBackgroundWrite` (claim-retry.js), which `writesInFlight` reads; and the re-authentication before
    // them, which writes nothing, by `passwordSaving()` (settings-password-card.js). Behaviour-tested in
    // e2e/settings.spec.js.
    const _busy = () => writesInFlight() > 0 || passwordSaving();
    registerServiceWorker({ beforeReload: () => reloadWhenNotBusy(_busy), isBusy: _busy });
    // The ? buttons are static markup, signed in or not. The Notifications panel's admin-only kinds are asked
    // at each open, by the same gate that lists them on the card (below).
    initTipsLightbox(CARD_TIPS, { getIsAdmin: () => !!currentUser && navGatesFor(currentUser).isAdmin });

    // The start-up every card-opening page shares (page-start.js): the Back guard, the policy
    // (auth-policy.js; AUTH_AND_SESSIONS.md → Architecture, Layer 2) decided from the LOCAL session — "any
    // named user" (role null, Other Staff admitted), so 'login' iff there is no local session — and the
    // in-place sign-in, which runs initAuthorised() in place and reloads if it throws mid-wiring. Before
    // initAuthorised runs, the start-up re-establishes the member's own Firebase session, fulfils
    // `sessionReady`, guards it, runs the forced set-password step (AUTH_AND_SESSIONS.md → "The forced
    // password overlay") NOW with the session as its barrier — before any card can throw, so the sign-in's
    // one-shot marker is spent as the page opens — and starts the error reporter and the usage and latency
    // counts behind it.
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
        // The drawer, ONCE, with the signed-in identity, and BEFORE the cards: initApp() has no try/catch,
        // so a throw in any card's wiring must not leave a signed-in member without Sign out.
        wireNavPanel();
        initApp();
        // Usable from here: the cards are wired — on the sign-in path, AFTER the sign-in, which is where the
        // sign-in timing ends (perf-reporter.js). A load that asked somebody to type records no "usable"; its
        // sign-in is the figure.
        markPageReady();
    }

    // ── Main app init (runs when authenticated) ───────────────────────────────────
    function initApp() {
        // notif card collapse is wired by initNotificationsCard() below.

        // EACH CARD IS WIRED ON ITS OWN: one card that threw would stop every card after it, and the summary
        // — which waits for all of them — would say "Checking…" for good. A card that cannot be set up says
        // so on its own chip, and the summary reports a failed check instead of waiting for one that never
        // comes.

        // Work Email card
        wireCard('work-email', initContactCard);

        // Password card (AUTH_AND_SESSIONS.md → "Chosen passwords" — chosen password + migration status; settings-password-card.js)
        wireCard('password', () => initPasswordCard({ member: currentUser, reportSetting, cardHandles: _cardHandles }));

        // Notifications card. It reports its own state — notif-card-core.js's words are the authority, and a
        // second `peekNotifState` read here could disagree with the screen. It names the pay reminder only to
        // those it is SENT to — the server's own rule, `sentPayReminder`, which the Calendar's strip asks too
        // — and the two admin-only kinds to the admin, and re-registers this device once `sessionReady` is
        // true (notif-card.js).
        wireCard('notifications', () => {
        _cardHandles['notifications'] = initNotificationsCard({
            onState: (state, chip, tone) => reportSetting('notifications', state, chip, tone),
            payReminders: sentPayReminder(teamMembers.find(m => m.name === currentUser) ?? null),
            adminNotices: !!currentUser && navGatesFor(currentUser).isAdmin,
            sessionReady,
        });
        });
        // Pay Calculator Data — a pointer card, so collapse and the inventory are all it has. Read
        // BEFORE the Install card (Nov 2026): on an iPhone its first step copies the figures across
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

        // THE NEW DESIGN ON TRIAL (Satin, satin-flag.js): every signed-in member sees it, and it changes this device only.
        // It reports to no summary — it is a choice, never a to-do — so it takes no status id.
        wireCard(null, () => initSatinCard(currentUser));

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
        try { wire(); } catch (err) {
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
            const sum = inventorySummary(inventoryOf(selectBackupKeys(lsKeys(), pcPrefix()), pcPrefix()));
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

        // AN OTHER STAFF LOGIN TYPES THE WHOLE ADDRESS, on any domain (owner, 12 Dec 2026): they need not have a
        // Chiltern mailbox. For them the field is a plain email box — no domain beside it, nothing stripped or
        // completed — and the save asks only that it is an address. Everyone else is held to Chiltern's, as the
        // staffContact rule holds them (emailMayBeAnyDomain, roster-data.js).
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
        if (anyDomain) {
            emailInput.placeholder = 'name@yourcompany.co.uk';
            // The ? panel's first line says "Use your Chiltern work email": theirs says any domain will do.
            initTipsLightbox(cardTipsFor({ anyDomainEmail: true }), { getIsAdmin: () => !!currentUser && navGatesFor(currentUser).isAdmin });
        }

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
        // "✓ SAVED" ANSWERS THE ADDRESS IT WAS SAID ABOUT (settings review, Nov 2026). Typing a different one
        // left the tick beside it, reading as though the new address were saved before Save was pressed.
        let savedEmail = '';   // the full address the card last saw saved; '' when none is
        emailInput.addEventListener('input', () => {
            if (feedback.classList.contains('ok') && full(emailInput.value).toLowerCase() !== savedEmail.toLowerCase()) setFeedback('', '');
        });

        function setFeedback(/** @type {string} */ msg, /** @type {string} */ state) {
            setStatus(feedback, msg);   // a leading ✓ is decoration, not a word to announce (status-text.js)
            feedback.className   = `contact-feedback${state ? ' ' + state : ''}`;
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
        // Through the claim retry, as Operations reads the same collection (settings review, Nov 2026): a
        // token minted before this member's `name` claim existed is refused until it refreshes, which read
        // here as "Couldn’t check" for a member whose email is saved.
        sessionReady.then(() => withClaimRetry(() => getStaffContact(/** @type {string} */ (currentUser)))).then(data => {
            // A fast type-and-save can beat this slow initial load: once the user has SAVED, the load's
            // stale result must not wipe the "✓ Saved" feedback or re-hide the Remove button — bail
            // entirely (the saved state on screen is newer than this read) (v16.69 review fix).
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
            // failure, so "✓ Saved" and its chip stay (4 Dec 2026).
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
            const email = full(emailInput.value);
            setFeedback('', '');

            // ONE DECISION, worded here (contactEmailProblem, roster-data.js): Operations asks it too, and it is the rule's.
            const problem = contactEmailProblem(email, currentUser);
            if (problem) {
                setFeedback({ 'empty': 'Please enter your work email address.',
                    'too-long': `That address is too long. An email address can be up to ${CONTACT_EMAIL_MAX} characters.`,
                    'invalid': 'That doesn’t look like a valid email address.',
                    'not-chiltern': `Please use your Chiltern work email (ending @${CONFIG.WORK_EMAIL_DOMAIN}).` }[problem], 'err');
                emailInput.focus(); return;
            }

            saveBtn.disabled    = true;
            saveBtn.textContent = 'Saving…';
            // A CORRECTION TYPED WHILE THE SAVE IS OUT IS KEPT (an outside review, 12 Dec 2026): the answer used to put the
            // OLD address back in the box under "✓ Saved". Anything typed since stays, and the card says it is not saved yet.
            const typedAtSave = emailInput.value;
            try {
                await sessionReady;
                // withSlowSaveNotice: offline, a Firestore write settles only when the server answers,
                // and "Saving…" alone read as a freeze (Admin has said why since v24.21).
                await withSlowSaveNotice(saveStaffContact(currentUser, email));
                const today = formatDayMonthYear(new Date());
                const typedSince = emailInput.value !== typedAtSave && full(emailInput.value).toLowerCase() !== email.toLowerCase();
                if (!typedSince) emailInput.value = shown(email);
                showSavedState(today, email);
                if (typedSince) setFeedback(`Saved ${email}. The change you made since is not saved yet — select Save email to save it.`, 'pending');
            } catch (err) {
                console.warn('[staffContact] Save failed:', err);
                saveUnknown = !!unconfirmedWriteLine(err, 'the save', 'that your email is saved');
                setFeedback(
                    // The app never verifies an email, so the check is the member's: is it SAVED (settings review).
                    unconfirmedWriteLine(err, 'the save', 'that your email is saved') ? /** @type {string} */ (unconfirmedWriteLine(err, 'the save', 'that your email is saved'))
                    : (/** @type {{ code?: string }|null|undefined} */ (err))?.code === 'permission-denied'
                        ? 'Couldn’t save — please sign out and sign back in.'
                        : 'Couldn’t save — check your connection and try again.',
                    'err'
                );
            } finally {
                // A write whose outcome is unknown keeps the control off until reload, as Operations does
                // (AUTH_AND_SESSIONS 22): pressed again, it could only be refused.
                saveBtn.disabled    = saveUnknown;
                saveBtn.textContent = 'Save email';
            }
        });

        if (removeBtn) {
            removeBtn.addEventListener('click', async () => {
                let removeUnknown = false;
                if (!await confirmDialog({ title: 'Remove your work email?', message: 'Only you and the admin can see it. You can save it again at any time.',
                    confirmLabel: 'Remove', danger: true })) return;
                removeBtn.disabled = true;
                const typedAtRemove = emailInput.value;   // a replacement typed meanwhile is kept, as a save's is (review, 12 Dec 2026)
                try {
                    await sessionReady;
                    await withSlowSaveNotice(deleteStaffContact(currentUser));
                    const typedSince = emailInput.value !== typedAtRemove && emailInput.value.trim() !== '';
                    if (!typedSince) emailInput.value = '';
                    clearSavedState();
                    if (typedSince) setFeedback('Your saved email is removed. The address you typed since is not saved yet — select Save email to save it.', 'pending');
                } catch (err) {
                    console.warn('[staffContact] Remove failed:', err);
                    removeUnknown = !!unconfirmedWriteLine(err, 'the removal', 'it is gone');
                    setFeedback(
                        unconfirmedWriteLine(err, 'the removal', 'it is gone') ? /** @type {string} */ (unconfirmedWriteLine(err, 'the removal', 'it is gone'))
                        : (/** @type {{ code?: string }|null|undefined} */ (err))?.code === 'permission-denied'
                            ? 'Couldn’t remove — please sign out and sign back in.'
                            : 'Couldn’t remove — check your connection and try again.',
                        'err'
                    );
                } finally {
                    removeBtn.disabled = removeUnknown;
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
        // Android Back, focus trap). Do not re-wire it here — a duplicate handler used to
        // live in this function and left the nav-panel state flags out of sync.
    }
}

/**
 * The new design's card (Satin): shown to anybody signed in; its box is this device's switch (satin-flag.js). Every Satin
 * page reads the switch as it opens, so the note says so — a page already open, this one included, changes on its next load.
 * @param {string|null|undefined} name the signed-in name
 */
function initSatinCard(name) {
    const card = document.getElementById('satinCard');
    const box = /** @type {HTMLInputElement|null} */ (document.getElementById('satinToggle'));
    const note = document.getElementById('satinNote');
    const chip = document.getElementById('satinStatusChip');
    if (!card || !box) return;
    const allowed = satinAllowed(name);
    card.hidden = !allowed;
    if (!allowed) return;
    initCardCollapse('satinToggleHeader', 'satinBody', 'satinChevron');
    const show = (/** @type {boolean} */ on) => {
        box.checked = on;
        if (chip) { chip.textContent = on ? 'On' : 'Off'; chip.dataset.tone = on ? 'ok' : 'plain'; }
        if (note) note.textContent = on ? 'On for this device. Each page changes the next time it opens, this one included.'
            : 'Off on this device: the app uses the previous design. Each page changes the next time it opens.';
    };
    show(satinCalendarOn());
    // What was STORED, not what was ticked: a device that refuses storage keeps the default, the new design, and the
    // card says so.
    box.addEventListener('change', () => { setSatinCalendar(box.checked); show(satinCalendarOn()); });
}
