// @ts-check
/**
 * settings-app.js — Coordinator for settings.html.
 *
 * Owns: the page's start-up (through page-start.js) and its cards, each reporting its state to settings-status.js.
 * The `?` panels' content is settings-tips.js, the Password card settings-password-card.js and the Install card
 * settings-install-card.js; the Work Email and Pay Calculator Data cards are wired here.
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
import { watch } from './page-shell.js';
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
 * An exported init() invoked by settings-boot.js, because CSP `script-src 'self'` blocks inline module scripts
 * (AUTH_AND_SESSIONS.md → "The page shell"). The page's rules live in the Node-tested modules it calls.
 */
export function init() {
    watch(yourDataUnderAccount);   // where Your data stands follows the cards' states (below)

    // NOW, before the sign-in wait: Chromium fires `beforeinstallprompt` once, early.
    const installOffer = captureInstallOffer();

    // ── IS THIS ACCOUNT AND THIS DEVICE SET UP? ──
    // Each card reports its own state as its data lands; this paints the chip, opens the card if it needs looking at,
    // and repaints the line at the top. The RULES are in settings-status.js: nothing here decides that an unreported
    // card is fine.
    //
    // `_cardHandles` lets a card be opened AFTER it was wired: three of the four states arrive long after the page
    // has drawn.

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
     * @param {string} id one of settings-status.js's card ids.
     * @param {import('./settings-status.js').CardState} state
     * @param {string} [chip] the chip text. Omitted leaves the chip untouched, for a card still reading.
     * @param {string} [tone] the chip's colour, when it must not follow `state` — only `'plain'` today, for the
     *   notifications "Off" a member chose: `ok` to the summary, but no green.
     */
    function reportSetting(id, state, chip, tone = state) {
        _states[id] = state;
        if (chip !== undefined) {
            const el = document.getElementById(_CHIP_IDS[id]);
            // `setStatus`, or a screen reader announces the tick as a word.
            if (el) {
                setStatus(el, chip);
                // The colour is set only here, with the words, so the two cannot disagree. shared-overlays.css (THE
                // STATUS STRIP) colours `ok` and `action`/`blocked`; every other tone stays neutral.
                el.dataset.tone = tone;
            }
        }
        // Opening is one-way: a card must not shut under a member who may be typing in it because a later report
        // improved.
        if (shouldOpen(state)) _cardHandles[id]?.setOpen(true);
        _paintSummary();
    }

    let _summaryShown = '';
    function _paintSummary() {
        const box   = document.getElementById('settingsSummary');
        const line  = document.getElementById('settingsSummaryLine');
        const items = document.getElementById('settingsSummaryItems');
        if (!box || !line || !items) return;
        const s = summarise(_states);
        // ONLY WHEN IT CHANGES: the line is a live region, so a rewrite is re-announced, and rebuilding the to-do
        // links would take the reader's focus.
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

    // Tear down a privileged Firebase identity whose local session has expired, so a deep link to this page can't
    // keep an old credential live. Stands down if a login supersedes it.
    reconcileExpiredIdentity().catch(() => {});   // it handles and logs its own failures; this only catches an unexpected one

    // `let`: after an in-place sign-in (AUTH_AND_SESSIONS.md → "In-place sign-in") initAuthorised() re-reads both.
    let currentSession   = getSession();
    let currentUser      = currentSession?.name ?? null;

    // Assigned by initIconLightbox; read only when the drawer logo is tapped.
    /** @type {any} */
    let openAboutLightbox = null;

    // NOT wired at module scope for a signed-out visitor: initAuthorised() wires it, so the drawer renders ONCE, with
    // the signed-in identity (a module-scope call double-renders with two identities). A signed-out visitor is not
    // stranded: the sign-in overlay carries its own "← Back to calendar" (login-overlay.js). Only ever wired for a
    // signed-in member, so Sign out is always there.
    function wireNavPanel() {
        initNavPanel({
        // The drawer's document read waits for the session (AUTH_AND_SESSIONS.md → "The two-phase load (E1)").
        authReady: sessionReady,
            currentPage: 'settings',
            memberName:  currentUser,
            ...navGatesFor(currentUser),   // the pill gates (auth-policy.js); all false signed out
            onLogoClick: () => openAboutLightbox?.(),
            onSignOut:   () => signOutAndLeave({ to: './' }),
            // A SAVE ON ITS WAY IS ASKED ABOUT FIRST: `writesInFlight` counts the email's write and the password's
            // change, and `passwordSaving()` covers the password's re-authentication, before anything is written. It
            // asks "without saving?" only until the change is sent: after that "still saving" is the whole truth. A
            // work email typed and not saved is asked about too (owner): `workAtRisk`. A half-typed password is not:
            // there is nothing in it to keep.
            beforeSignOut: askBeforeSignOut(() => (passwordSaving() || workAtRisk()) && writesInFlight() === 0),
        });
    }

    // Wired BEFORE the sign-in decision, so nothing a card does can stop them. Holds a release's reload, and a
    // notification tap, while a save is on its way (as above) or something typed is not saved, a half-typed password
    // included.
    const _busy = () => writesInFlight() > 0 || passwordSaving() || passwordTyped() || workAtRisk();
    registerServiceWorker({ beforeReload: () => reloadWhenNotBusy(_busy), isBusy: _busy });
    // The ? buttons are static markup, signed in or not. The Notifications panel's admin-only kinds are asked at each
    // open, by the gate that lists them on the card.
    initTipsLightbox(CARD_TIPS, { getIsAdmin: () => !!currentUser && navGatesFor(currentUser).isAdmin });

    // The start-up every card-opening page shares (page-start.js says why each step): the Back guard, the policy
    // decided from the LOCAL session — any named user, Other Staff admitted — and the in-place sign-in. Before
    // initAuthorised runs it re-establishes the Firebase session, runs the forced set-password step with the session
    // as its barrier, and starts the error reporter and the usage and latency counts. Ctrl+P / ⌘P says what the
    // printed note says, rather than previewing it (print-notice.js).
    refusePrintKey({ confirmDialog });
    startPage({ page: 'settings', label: 'Settings', run: initAuthorised,
        // Not reachable while the policy admits every named member: a refusal added later fails closed.
        refuse: () => window.location.replace('./') });

    /** The signed-in init body: on an already-signed-in load, or after an in-place sign-in. Runs once per page life. */
    function initAuthorised() {
        // On the in-place path the module loaded signed out, so re-read the just-saved session.
        currentSession  = getSession();
        currentUser     = currentSession?.name ?? null;
        // An Other Staff login's Work Email panel says any domain will do (settings-tips.js).
        if (emailMayBeAnyDomain(currentUser)) initTipsLightbox(cardTipsFor({ anyDomainEmail: true }), { getIsAdmin: () => !!currentUser && navGatesFor(currentUser).isAdmin });
        // The drawer holds Sign out, so it comes BEFORE the cards, whatever a card does.
        wireNavPanel();
        initApp();
        // Usable from here: the cards are wired. The sign-in timing ends here too (perf-reporter.js).
        markPageReady();
    }

    function initApp() {
        // EACH CARD IS WIRED ON ITS OWN: one that threw would stop every card after it, and leave the summary, which
        // waits for all of them, on "Checking…" for good. A card that cannot be set up says so on its own chip.

        wireCard('work-email', initContactCard);

        wireCard('password', () => initPasswordCard({ member: currentUser, reportSetting, cardHandles: _cardHandles }));

        // It names the pay reminder only to those it is SENT to (`sentPayReminder`, the server's rule) and the
        // admin-only kinds to the admin.
        wireCard('notifications', () => {
            _cardHandles['notifications'] = initNotificationsCard({
                onState: (state, chip, tone) => reportSetting('notifications', state, chip, tone),
                payReminders: sentPayReminder(teamMembers.find(m => m.name === currentUser) ?? null),
                adminNotices: !!currentUser && navGatesFor(currentUser).isAdmin,
                sessionReady,
            });
        });
        // Read BEFORE the Install card, whose first step on an iPhone copies the figures across when this device
        // holds some; this card's inventory is the one count of them.
        let holdsPayFigures = false;
        wireCard('pay-data', () => {
            const me = teamMembers.find(m => m.name === currentUser) ?? null, shown = payCalculatorPrices(me, { periods: payslipsShownTo(me) });
            document.getElementById('payDataCard')?.toggleAttribute('hidden', !shown);   // the Pay page's own rule; its label follows (shared-cards.css, `.group-label:has(+ .card[hidden])`)
            if (!shown) return reportSetting('pay-data', 'n/a');
            _cardHandles['pay-data'] = initCardCollapse('payDataToggleHeader', 'payDataBody', 'payDataChevron');
            holdsPayFigures = initPayDataCard();
        });

        // An offer or, on an iPhone in a browser, the prerequisite for notifications: the one case that is a to-do,
        // and opens itself. Either way it reports at once.
        wireCard('install', () => {
            _cardHandles['install'] = initCardCollapse('deviceToggleHeader', 'deviceBody', 'deviceChevron');
            initDeviceCard((state, chip) => reportSetting('install', state, chip), installOffer, holdsPayFigures);
        });

        wireCard(null, initIconLightbox);
    }

    /**
     * Wire one card, so a throw in it costs that card alone.
     * @param {string|null} id the card's settings-status.js id, told `error`; null for the About panel, which has no
     *   state to report
     * @param {() => void} wire
     */
    function wireCard(id, wire) {
        try {
            wire();
            // A card can report DURING its wiring, before its handle is stored to be opened.
            if (id && _states[id] && shouldOpen(_states[id])) _cardHandles[id]?.setOpen(true);
        } catch (err) {
            console.error(`[settings] the ${id ?? 'About'} card could not be set up:`, err);
            if (id) reportSetting(id, 'error', 'Couldn’t check');
        }
    }

    // ── Pay Calculator Data — what this device is actually holding ──
    // "Saved in this browser only" is a warning about nothing until it says how much. `paycalc-inventory.js` answers
    // it here as it does for the backup card, so the two cannot disagree.
    //
    // It reports `n/a`: there is no wrong amount of pay data, so this card can never be a to-do or delay "all set".
    /** @returns {boolean} whether this browser holds ANY of this member's pay calculator figures */
    function initPayDataCard() {
        const line = document.getElementById('payDataInventory');
        try {
            // The keys are namespaced per member, and Settings never opens the pay calculator, where the namespace is
            // normally set. `lsKeys` returns an empty list on iOS's private-mode SecurityError.
            setPaycalcNamespace(currentUser || undefined);
            // `selectBackupKeys` is the ONE selector: this member's prefix, minus the device-level flags, which would
            // be counted as pay data. EVERY kind it holds counts: pension history, settings or back pay alone would
            // otherwise read "None saved" and hide the Install card's copy-your-figures step from a member with
            // figures to lose.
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

    // ── Work Email card ──
    function initContactCard() {
        const emailInput = /** @type {HTMLInputElement} */ (document.getElementById('workEmailInput'));
        const saveBtn    = /** @type {HTMLButtonElement} */ (document.getElementById('workEmailSaveBtn'));
        const removeBtn  = /** @type {HTMLButtonElement|null} */ (document.getElementById('workEmailRemoveBtn'));
        const feedback   = /** @type {HTMLElement} */ (document.getElementById('contactFeedback'));
        // REPORT BEFORE BAILING. `unknown` outranks every other state, so a card that never reports holds the whole
        // summary on "Checking your settings…", hiding a genuine to-do on a DIFFERENT card. Nothing was learnt:
        // `error`, not `n/a`.
        if (!emailInput || !saveBtn) { reportSetting('work-email', 'error', 'Couldn’t check'); return; }

        _cardHandles['work-email'] = initCardCollapse('contactToggleHeader', 'contactBody', 'contactChevron');

        // AN OTHER STAFF LOGIN TYPES THE WHOLE ADDRESS, on any domain (owner decision): they need not have a Chiltern
        // mailbox. For them the field is a plain email box, and the save asks only that it is an address. Everyone
        // else is held to Chiltern's, as the staffContact rule holds them (emailMayBeAnyDomain, email-utils.js).
        const anyDomain = emailMayBeAnyDomain(currentUser);
        /** What the field shows of a saved address. @param {string} v */
        const shown = v => (anyDomain ? v : workEmailLocalPart(v));
        /** The address to save from what is typed. @param {string} v */
        const full  = v => (anyDomain ? v.trim() : workEmailFrom(v));

        // The domain, beside the field rather than appended in silence on blur. Removed, not hidden, for an address
        // on any domain, so the field is the row's last child and takes back its own right corners.
        const domainEl = document.getElementById('workEmailDomain');
        if (domainEl && anyDomain) domainEl.remove();
        else if (domainEl) domainEl.textContent = '@' + CONFIG.WORK_EMAIL_DOMAIN;
        if (anyDomain) emailInput.placeholder = 'name@yourcompany.co.uk';

        // Guard against a slow Firestore load overwriting typed text. Both events: Chrome on Android can fire
        // 'change' but not 'input' when autofilling.
        let userHasTyped = false;
        let userSaved    = false;   // a completed save outranks the slow initial load
        const markUserTyped = () => { userHasTyped = true; };
        emailInput.addEventListener('input',  markUserTyped);
        emailInput.addEventListener('change', markUserTyped);
        // The field owns the LOCAL PART only. Autofill and a pasted address arrive complete, so strip our own domain
        // back off. 'change' as well as 'blur' because autofill fires change.
        const stripDomain = () => { emailInput.value = shown(emailInput.value); };
        emailInput.addEventListener('change', stripDomain);
        emailInput.addEventListener('blur', () => {
            stripDomain();
        });
        // "✓ SAVED" ANSWERS THE ADDRESS IT WAS SAID ABOUT: typing a different one clears it.
        let savedEmail = '';   // the full address the card last saw saved; '' when none is
        /** An empty box counts when nothing is saved. */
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

        // Before saving, the subtitle says WHY to save an address; after, WHICH address is saved, which a collapsed
        // card has to answer.
        const hintEl = document.getElementById('contactHint');
        const WHY_HINT = anyDomain ? 'Save your work email for account recovery' : 'Save your Chiltern work email for account recovery';
        if (hintEl && anyDomain) hintEl.textContent = WHY_HINT;   // the markup's words name Chiltern's domain

        // Takes the FULL address explicitly: the field holds only the local part, so reading it back would put a
        // half-address on the collapsed card.
        function showSavedState(/** @type {string|null} */ dateStr, /** @type {string} */ fullEmail) {
            userSaved = true;
            setFeedback(dateStr ? `✓ Saved — last updated ${dateStr}` : '✓ Saved', 'ok');
            markSaved(fullEmail);
        }

        /**
         * An address IS saved: the card offers to remove it, its subtitle names it, and the summary counts it done.
         * @param {string} fullEmail
         */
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

        setFeedback('Checking for a saved email…', '');
        // Through the claim retry: a token minted before this member's `name` claim existed is refused until it
        // refreshes, which would say "Couldn’t check" for a saved email.
        sessionReady.then(() => withClaimRetry(() => getStaffContact(/** @type {string} */ (currentUser)))).then(data => {
            // A save can beat this slow initial load, whose stale result must not wipe "✓ Saved" or re-hide the
            // Remove button.
            if (userSaved) return;
            if (data?.workEmail && !userHasTyped) {
                emailInput.value = shown(data.workEmail);
                showSavedState(formatDate(data.updatedAt), data.workEmail);
            } else if (data?.workEmail && userHasTyped) {
                // Typing began before the load finished: keep it, and give no "✓ Saved", which would answer a Save
                // they have not pressed. But an address IS saved, so the card says which and offers Remove.
                setFeedback('', '');
                markSaved(data.workEmail);
            } else {
                clearSavedState();
            }
        }).catch(err => {
            console.warn('[staffContact] Load failed:', err);
            // As above: a save made while this read was out is newer than its failure.
            if (userSaved) return;
            setFeedback('Couldn’t check your saved email — check your connection.', 'err');
            // NOT 'action': nothing was learnt, so it is neither a to-do nor done. `error` opens the card and holds
            // back "all set".
            reportSetting('work-email', 'error', 'Couldn’t check');
        });

        emailInput.addEventListener('keydown', e => {   // not the Enter that accepts an input method's suggestion, which would save half-typed text
            if (e.key === 'Enter' && !e.isComposing) { e.preventDefault(); saveBtn.click(); }
        });

        saveBtn.addEventListener('click', async () => {
            let saveUnknown = false;   // the save's outcome is not known: the button stays off (below)
            const pressedFromKeys = document.activeElement === saveBtn;
            const email = full(emailInput.value);
            setFeedback('', '');

            // ONE DECISION, worded here (contactEmailProblem, email-utils.js): Operations asks it too, and it is the
            // rule's.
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
            // A CORRECTION TYPED WHILE THE SAVE IS OUT IS KEPT, never overwritten by the saved address under "✓
            // Saved", and the card says it is not saved yet.
            const typedSince = watchTyping(emailInput);   // the same address retyped is nothing new (typed-since.js)
            try {
                await sessionReady;
                // Offline, a Firestore write settles only when the server answers, and "Saving…" alone reads as a
                // freeze.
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
                // A write whose outcome is unknown keeps the control off until reload (AUTH_AND_SESSIONS 22): pressed
                // again, it could only be refused.
                saveBtn.disabled    = saveUnknown;
                saveBtn.textContent = 'Save email';
                // Disabling it dropped the focus; back to it, unless the member has moved on.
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

    // ── About panel ──
    // Shared: about-lightbox.js.
    function initIconLightbox() {
        const about = initAboutLightbox({
            appLabel: 'Marylebone Roster — Settings',
            getUserName: () => currentUser,
        });
        if (about) openAboutLightbox = about.open;

        wireHeaderLogo();   // the header logo goes back to the calendar
        // The coming-soon lightbox is owned entirely by nav-panel.js. Do not re-wire it here: a duplicate handler
        // leaves the nav panel's state flags out of sync.
    }
}

/**
 * YOUR DATA STANDS UNDER YOUR ACCOUNT (owner decision): it balances the two equal columns on a computer
 * (settings.css), and on a phone puts the member's own things before this phone's.
 *
 * …UNLESS YOUR ACCOUNT HAS OPENED ITSELF. Work Email and Password open by themselves when they need the member
 * (settings-status.js → `shouldOpen`), and the left column then runs far longer than the right. While either chip's
 * tone says so, Your data stays at the foot of the right column, where the markup puts it.
 *
 * Never moved while focus is inside it, so a control is not moved under the reader. Run on every change to the page
 * (page-shell.js → watch), and NOT UNTIL BOTH TONES HAVE ARRIVED, or the section jumps there and back when a card
 * opens itself.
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
