// @ts-check
/**
 * settings-app.js — Coordinator for settings.html.
 *
 * Owns: the page's start-up (through page-start.js) and its cards, each reporting its state to settings-status.js.
 * The `?` panels' content is settings-tips.js; the Work Email, Password and Install cards are settings-email-card.js,
 * settings-password-card.js and settings-install-card.js; the Pay Calculator Data card is wired here.
 */

import { teamMembers, CONFIG } from './roster-data.js';
import { emailMayBeAnyDomain } from './email-utils.js';
import { payCalculatorPrices, sentPayReminder } from './pay-audience.js';
import { initNavPanel } from './nav-panel.js';
import { initNotificationsCard } from './notif-card.js';
import { getSession, sessionReady, reconcileExpiredIdentity } from './session.js';
import { navGatesFor } from './auth-policy.js';
import { startPage } from './page-start.js';
import { initCardCollapse, confirmDialog } from './overlay.js';
import { refusePrintKey } from './print-notice.js';
import { summarise, shouldOpen } from './settings-status.js';
import { CARD_TIPS, cardTipsFor } from './settings-tips.js';
import { initEmailCard } from './settings-email-card.js';
import { initPasswordCard, passwordSaving, passwordTyped } from './settings-password-card.js';
import { captureInstallOffer, initDeviceCard } from './settings-install-card.js';
import { setStatus } from './status-text.js';
import { workAtRisk, workHeld } from './unsaved-work.js';
import { signOutAndLeave, askBeforeSignOut } from './page-session.js';
import { watch } from './page-shell.js';
import { writesInFlight } from './slow-save.js';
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
            // asks "without saving?" only until the change is sent: after that "still saving" is the whole truth of
            // what was SENT. A work email typed and not sent is asked about too (owner), beside another save on its
            // way as well. A half-typed password is not: there is nothing in it to keep.
            beforeSignOut: askBeforeSignOut(() => (writesInFlight() > 0
                ? workHeld().some(w => w.state === 'editing') : passwordSaving() || workAtRisk())),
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

        wireCard('work-email', () => initEmailCard({ member: currentUser, reportSetting, cardHandles: _cardHandles }));

        wireCard('password', () => initPasswordCard({ member: currentUser, reportSetting, cardHandles: _cardHandles }));

        // It names the pay reminder only to those it is SENT to (`sentPayReminder`, the server's rule) and the
        // admin-only kinds to the admin.
        wireCard('notifications', () => {
            _cardHandles['notifications'] = initNotificationsCard({
                onState: (state, chip, tone) => reportSetting('notifications', state, chip, tone),
                payReminders: sentPayReminder(teamMembers.find(m => m.name === currentUser) ?? null),
                adminNotices: !!currentUser && navGatesFor(currentUser).isAdmin,
                errorLogNotices: currentUser === CONFIG.MASTER_ADMIN,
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
