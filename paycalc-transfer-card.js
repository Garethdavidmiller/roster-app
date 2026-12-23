// @ts-check
/**
 * paycalc-transfer-card.js — the "Move Your Pay Data" card on paycalc.html.
 *
 * NAMING: never a title starting "Back up" — beside "Pay Rise Back Pay" the owner read it as BACK PAY data on
 * sight. "backup" as a NOUN on the buttons and in the filename is fine. "Move Your Pay Data" (owner) names
 * only one purpose; the durable one is the safety copy, so the HINT must keep leading with "Keep a copy" — do
 * not reword it to be about moving only.
 *
 * Owns: the card's DOM, the file/clipboard plumbing, and the confirmations before a restore.
 * Does NOT own: the backup format or any import RULE — those are pure, in paycalc-transfer.js, so the
 * decision to overwrite someone's pay history is testable without a browser.
 * Edit here for: the card's wording, buttons, or feedback states.
 *
 * ── THE RESTORE ORDER IS NOT ARBITRARY ──────────────────────────────────────────────────────────
 *
 * A restore is a **REPLACE, never a merge** — a half-merged pay history is worse than either version. Three
 * things are easy to "tidy" into a catastrophe:
 *
 * 1. **It WRITES FIRST, verifies by reading back, and only then removes the surplus.** `lsSet` SWALLOWS a
 *    storage error (deliberately, for iOS private mode), so wipe-then-write on a device that had stopped
 *    accepting writes would say "Restored" as the pay history vanished. A `try/catch` around `lsSet` is dead
 *    code — reading the values back is the only signal there is.
 *
 * 2. **Surplus keys are `lsDel`'d, not blanked.** A `''` value is later parsed, and a key the backup lacks
 *    must genuinely disappear or the "replace" is a merge wearing a replace's label.
 *
 * 3. **A read that fails is never "nothing there".** The backup is built, and the restore decides, only from
 *    CHECKED reads (`lsGetChecked` / `lsKeysChecked`): a backup missing anything is not offered, and names
 *    what could not be read; a restore that cannot read what it would replace writes nothing. "Nothing was
 *    changed" appears only where that is true.
 *
 * And every control is disabled when the member cannot be identified — **the paste pair included**, whose
 * omission once left one paste able to delete two members' pay history on a shared device.
 */

import { lsGet, lsSet, lsDel, lsKeys, lsGetChecked, lsKeysChecked } from './ls.js';
import { isIOS, onPagesMirror } from './notif.js';
import { notePayCopySaved } from './old-address.js';
import { pcPrefix, memberSlug } from './paycalc-migrations.js';
import { getLoggedMember } from './paycalc-settings.js';

/** The signed-in member's NAME — getLoggedMember returns the teamMembers object, or null. */
const memberName = () => getLoggedMember()?.name || '';

import { APP_VERSION } from './roster-data.js';
import { confirmDialog, openCardNamedByHash } from './overlay.js';
import {
    selectBackupKeys, buildBackup, validateBackup, rekeyEntries, backupFilename, restoredLine,
    applyRestore as applyStorageRestore, collectBackupEntries, unreadableBackupLine,
} from './paycalc-transfer.js';
import { inventoryOf, inventoryLines, keysWithFigures } from './paycalc-inventory.js';
import { plural } from './paycalc-format.js';

/** Wire the card. Safe no-op when the page has no transfer card. */
export function initTransferCard() {
    const card = document.getElementById('payTransferCard');
    if (!card) return;

    const summaryEl = document.getElementById('ptSummary');
    const invEl     = document.getElementById('ptInventory');
    const statusEl  = document.getElementById('ptStatus');
    const saveEl    = document.getElementById('ptSaveStatus');
    const dlBtn     = /** @type {HTMLButtonElement|null} */ (document.getElementById('ptDownload'));
    const copyBtn   = /** @type {HTMLButtonElement|null} */ (document.getElementById('ptCopy'));
    const gotBtn    = /** @type {HTMLButtonElement|null} */ (document.getElementById('ptGotFile'));
    const restoreBtn= /** @type {HTMLButtonElement|null} */ (document.getElementById('ptRestore'));
    const fileInput = /** @type {HTMLInputElement|null} */ (document.getElementById('ptFile'));
    const pasteBtn  = /** @type {HTMLButtonElement|null} */ (document.getElementById('ptPasteGo'));
    const pasteText = /** @type {HTMLTextAreaElement|null} */ (document.getElementById('ptPaste'));
    /** Every control that acts on pay data. The PASTE pair belongs here too — leaving it out
     *  leaves the destructive path live for an unidentifiable member. */
    const allControls = [dlBtn, copyBtn, restoreBtn, pasteBtn, pasteText];

    /** Write one of the two feedback lines. Each half of the card has its own, because a
     *  confirmation that renders off the bottom of the screen is not a confirmation.
     *  @param {HTMLElement|null} el @param {string} msg @param {'ok'|'warn'|''} [tone] */
    function write(el, msg, tone = '') {
        if (!el) return;
        el.textContent = msg;
        el.className = 'pt-status' + (tone ? ` pt-status--${tone}` : '');
    }
    /** Feedback for the RESTORE half (the card's foot). @param {string} msg @param {'ok'|'warn'|''} [tone] */
    const status = (msg, tone = '') => write(statusEl, msg, tone);
    /** Feedback for the SAVE half, beside its own buttons. @param {string} msg @param {'ok'|'warn'|''} [tone] */
    const saveStatus = (msg, tone = '') => write(saveEl, msg, tone);

    /** Current member's keys, or [] when signed out (the namespace would be wrong). */
    function ownKeys() {
        return selectBackupKeys(lsKeys(), pcPrefix());
    }

    /** Every key and value of this member's pay data, as one string to compare: a payslip saved, changed or
     *  removed in another tab changes it. NULL when any value could not be read — a refused read is not
     *  an absent payslip, and a restore must not start over data it could not see.
     *  @param {string[]} keys @returns {string|null} */
    function snapshotOf(keys) {
        /** @type {[string, string|null][]} */
        const pairs = [];
        for (const k of [...keys].sort()) {
            const r = lsGetChecked(k);
            if (!r.ok) return null;
            pairs.push([k, r.value]);
        }
        return JSON.stringify(pairs);
    }

    /** This member's keys by a CHECKED enumeration, or null when storage would not list them.
     *  @returns {string[]|null} */
    function ownKeysChecked() {
        const listed = lsKeysChecked();
        return listed.ok ? selectBackupKeys(listed.keys, pcPrefix()) : null;
    }

    /** The line for a restore stopped because what is on this device could not be read — shown only
     *  on paths that have written nothing, so "nothing was changed" is true wherever it appears. */
    const UNREAD_BEFORE_RESTORE = "This device couldn’t read the pay data already saved on it, so nothing was "
        + 'changed. Your backup is still fine — try the restore again.';

    /** Render an inventory as the card's detail list. @param {string[]} lines */
    function paintInventory(lines) {
        if (!invEl) return;
        invEl.textContent = '';
        invEl.hidden = !lines.length;
        for (const line of lines) {
            const li = document.createElement('li');
            li.textContent = line;
            invEl.appendChild(li);
        }
    }

    function refreshSummary() {
        const member = memberName();
        if (!summaryEl) return;
        if (!member) {
            // THE SECOND LOCK, not the live path: paycalc-app.js's `startPage` refuses a session name the roster
            // does not hold (a leaver, a rename) before this card exists, so no page load reaches here today.
            // Kept because, were it reached, `pcPrefix()` would be the bare
            // `myb_pc_` and every control here would act across EVERY member on the device. It says what is
            // wrong rather than "sign in".
            summaryEl.textContent = "This device can’t tell whose pay data is saved here, so saving and "
                + 'restoring are turned off. Contact the admin.';
            paintInventory([]);
            allControls.forEach(b => { if (b) b.disabled = true; });
            return;
        }
        allControls.forEach(b => { if (b) b.disabled = false; });
        const keys = ownKeys();
        if (!keys.length) {
            summaryEl.textContent = 'Nothing saved on this device yet.';
            paintInventory([]);
            if (dlBtn) dlBtn.disabled = true;
            if (copyBtn) copyBtn.disabled = true;
            return;
        }
        // ITEMISE, don't total: one "N payslips across M tax years, plus your settings" line hid the pension
        // timeline, back pay, Year to Date totals and the payslip comparison from a member checking what they
        // are about to carry. "On this device", not "Saved on this device" — under a SAVE A COPY heading the
        // past tense reads as "already backed up".
        summaryEl.textContent = 'On this device:';
        paintInventory(inventoryLines(inventoryOf(keysWithFigures(keys, pcPrefix(), lsGet), pcPrefix())));
    }

    /**
     * Serialise the current member's data — WHOLE, or not at all: built only from a checked list of the keys
     * and a checked read of every value (`collectBackupEntries`), so a refused read is never skipped as if
     * absent. `null` when there is nothing to save; `{ unreadable }` the line to show instead of a file,
     * naming what failed.
     * @param {string} button the tapped button's label @param {string} nothing what did not happen
     * @returns {{text: string, name: string}|{unreadable: string}|null}
     */
    function makeBackup(button, nothing) {
        const member = memberName();
        const got = collectBackupEntries({ listKeys: lsKeysChecked, read: lsGetChecked, prefix: pcPrefix() });
        if (!got.ok) return { unreadable: unreadableBackupLine(got, pcPrefix(), button, nothing) };
        const entries = got.entries;
        if (!Object.keys(entries).length) return null;
        // One instant, two forms: the blob records it exactly, and the filename takes the day it is HERE
        // (named from the UTC form, a copy saved after midnight in summer carried the day before).
        const now = new Date();
        const blob = buildBackup({
            entries, member, slug: memberSlug(member),
            appVersion: APP_VERSION, exportedAt: now.toISOString(), prefix: pcPrefix(),
        });
        return { text: JSON.stringify(blob, null, 2), name: backupFilename(member, now) };
    }

    dlBtn?.addEventListener('click', () => {
        // BUILT SYNCHRONOUSLY, IN THE TAP: the iPhone branch below needs the tap's user gesture, and
        // an await before navigator.share() would spend it.
        const b = makeBackup('Download backup', 'Nothing was saved.');
        if (!b) { saveStatus('There is nothing to save yet.', 'warn'); return; }
        if ('unreadable' in b) { saveStatus(b.unreadable, 'warn'); return; }
        // ON AN IPHONE, THE SHARE SHEET — NOT A DOWNLOAD. A blob download there asks "Download?" or, in the
        // Home Screen app, may open a preview; the share sheet offers Save to Files in both, and its promise
        // says how it ended — so the line under the button reports that, and only that (not WHICH destination
        // was chosen). iPhone only (isIOS, notif.js) and feature-detected: Android keeps its download.
        const file = new File([b.text], b.name, { type: 'application/json' });
        if (isIOS() && typeof navigator.share === 'function' && navigator.canShare?.({ files: [file] })) {
            navigator.share({ files: [file] }).then(
                () => { notePayCopySaved(onPagesMirror()); saveStatus(`Done. If you chose Save to Files, look for ${b.name} in the Files app — `
                    + 'treat that file like a payslip.', 'ok'); },
                (err) => saveStatus(err?.name === 'AbortError'
                    ? 'Not saved — the share sheet was closed. Tap Download backup again and choose Save to Files.'
                    : "Couldn’t open the share sheet. Try Download backup again, or use Copy as text.", 'warn'));
            return;
        }
        const url = URL.createObjectURL(new Blob([b.text], { type: 'application/json' }));
        const a = document.createElement('a');
        a.href = url;
        a.download = b.name;
        document.body.appendChild(a);
        a.click();
        a.remove();
        // A MINUTE, NOT TEN SECONDS: a phone that asks "Download?" needs the file still there when the member
        // answers, and revoking sooner can cancel the download.
        setTimeout(() => URL.revokeObjectURL(url), 60_000);
        // WHAT TO EXPECT, NOT A RESULT THIS PAGE CANNOT SEE: a download's outcome never comes back to the
        // page, so the line is NEUTRAL, never a green "Saved as …". The filename stays (the paragraph above
        // the button cannot know it), with a one-clause reminder of how to treat it.
        // At the old address the member says so, and only that ends the reminder (old-address.js).
        notePayCopySaved(onPagesMirror(), 'started');
        if (gotBtn) gotBtn.hidden = !onPagesMirror();
        saveStatus(`Downloading ${b.name}. If you’re asked, choose Download — it goes to your Downloads. `
            + 'Treat that file like a payslip.');
    });

    gotBtn?.addEventListener('click', () => {
        notePayCopySaved(onPagesMirror());
        gotBtn.hidden = true;
        saveStatus('Good. Now open the new app and restore it there: Pay page, 💾 Move Your Pay Data.', 'ok');
        saveEl?.focus();
    });

    copyBtn?.addEventListener('click', async () => {
        const b = makeBackup('Copy as text', 'Nothing was copied.');
        if (!b) { saveStatus('There is nothing to save yet.', 'warn'); return; }
        if ('unreadable' in b) { saveStatus(b.unreadable, 'warn'); return; }
        try {
            await navigator.clipboard.writeText(b.text);
            notePayCopySaved(onPagesMirror());
            // The clipboard deserves the SHARPER warning of the two: clipboard history and
            // cross-device sync (Windows, Android, iCloud) can retain it well after the paste, on
            // machines the member never thought about.
            saveStatus('Copied. Paste it under “Restore a backup” on the phone, Home Screen app or web address you are moving '
                 + 'to, then copy something else — this is your pay data in readable text and some devices keep clipboard history.', 'ok');
        } catch {
            saveStatus("Couldn’t copy — use Download backup instead.", 'warn');
        }
    });

    restoreBtn?.addEventListener('click', () => fileInput?.click());

    fileInput?.addEventListener('change', async () => {
        const file = fileInput.files && fileInput.files[0];
        fileInput.value = '';                   // so re-picking the same file fires again
        if (!file) return;
        /** @type {string} */
        let text;
        try { text = await file.text(); }
        catch { status("Couldn’t read that file.", 'warn'); return; }
        await applyRestore(text);
    });

    /** The confirmation ladder, then the write. @param {string} text */
    async function applyRestore(text) {
        const member = memberName();
        // Belt-and-braces alongside the disabled controls above: validateBackup fails closed on an
        // empty slug too, so this path is refused twice over rather than once.
        const res = validateBackup(text, { currentSlug: memberSlug(member) });
        if (!res.ok) { status(res.error, 'warn'); return; }

        if (res.unnamespaced) {
            const ok = await confirmDialog({
                title: 'Whose backup is this?',
                message: 'This backup was made before the app recorded who saved it. Restore it as your pay data?',
                confirmLabel: 'Restore as mine',
            });
            if (!ok) { status('Nothing was changed.'); return; }
        }

        // SAY WHAT IS DAMAGED BEFORE THEY AGREE, and let them agree anyway: the preflight parses only the
        // entries meant to be JSON, and refusing the whole file hands nothing to a member whose only copy it
        // is (see damagedEntries).
        const damagedNote = res.damaged.length
            ? `\n\n${plural(res.damaged.length, 'saved figure')} in this backup ${res.damaged.length === 1 ? 'is' : 'are'} `
              + `damaged and will not open after restoring: ${res.damaged.map(d => d.label).slice(0, 4).join(', ')}`
              + `${res.damaged.length > 4 ? ', and more' : ''}. Everything else will restore normally.`
            : '';

        // Replace, never merge. NAME BOTH SIDES: what is being destroyed is the half the member is actually
        // deciding about, and a payslip count describes neither side (pension history, back pay and Year to
        // Date totals are in no count). A CHECKED list and a CHECKED read of every value, before anything is
        // asked: a refused read taken for "nothing there" would leave a restore free to replace, or roll back
        // by deleting, a payslip it never saw.
        const existing = ownKeysChecked();
        if (!existing) { status(UNREAD_BEFORE_RESTORE, 'warn'); return; }
        // WHAT THE QUESTION DESCRIBES, to hold the write to. Another tab can save a payslip while the dialog
        // waits, and replacing over the list taken HERE would leave it beside the backup — a merge reported
        // as success. So the pay data is read again just before writing, and if it has changed nothing is
        // written and the question is asked again with what is here now. Never deleted unseen, never merged
        // in silence.
        const shown = snapshotOf(existing);
        if (shown === null) { status(UNREAD_BEFORE_RESTORE, 'warn'); return; }
        const arriving = inventoryLines(res.inventory).map(l => `• ${l}`).join('\n');
        if (existing.length) {
            const here = inventoryLines(inventoryOf(keysWithFigures(existing, pcPrefix(), lsGet), pcPrefix())).map(l => `• ${l}`).join('\n');
            const ok = await confirmDialog({
                title: 'Replace your pay data?',
                // THE DECISION LEADS, THE DETAIL FOLLOWS. The dialog is capped at 86vh and scrolls
                // (shared.css), and the consequence and the damage warning placed below the inventories sat
                // below the fold on a 640px phone. Detail may be scrolled to; a consequence may not. It says
                // it cannot be undone, and where the way out is ("Download backup", two buttons up); the
                // Cancel is named in the words, so its label is passed rather than left to a default.
                message: 'Restoring replaces what is here and can’t be undone — anything on this device that is '
                       + 'not in the backup will be lost. To keep a copy first, choose Cancel and use Download backup.'
                       + `${damagedNote}\n\n`
                       + `The backup holds:\n${arriving}\n\nThis device currently holds:\n${here}`,
                confirmLabel: 'Replace my pay data',
                cancelLabel: 'Cancel',
                danger: true,
            });
            if (!ok) { status('Nothing was changed.'); return; }
        } else if (damagedNote) {
            // Nothing to lose, but the damage still has to be said before it is written.
            const ok = await confirmDialog({
                title: 'Some of this backup is damaged',
                message: `${damagedNote.trimStart()}\n\nThe backup holds:\n${arriving}`,
                confirmLabel: 'Restore anyway',
            });
            if (!ok) { status('Nothing was changed.'); return; }
        }

        const nowKeys = ownKeysChecked();
        const now = nowKeys && snapshotOf(nowKeys);
        if (now === null) { status(UNREAD_BEFORE_RESTORE, 'warn'); return; }
        if (now !== shown) {
            status('Your pay data on this device changed while that question was open, so nothing was changed. '
                 + 'Here is what it holds now.', 'warn');
            return applyRestore(text);
        }

        // The whole ladder is `applyRestore` in paycalc-transfer.js, over the UNION of both sides so a
        // rollback also undoes a key the backup CREATED, and tested against a storage that fails on demand.
        // Re-keyed from the slug the ladder CHECKED, not re-read from the blob.
        const entries = rekeyEntries(res.blob.data, res.srcSlug, memberSlug(member));
        // PAST THE WRITE GATE (paycalc-store.js), named in paycalc-store-parity.test.mjs: a REPLACE from a
        // checked file the member chose, over keys it read itself — never a figure off the screen.
        const outcome = applyStorageRestore({ read: lsGetChecked, set: lsSet, del: lsDel, existing, entries });

        if (!outcome.ok) {
            // EACH RESULT ITS OWN WORDS, and "nothing was changed" only where a read-back proved it.
            if (outcome.reason === 'unreadable') { status(UNREAD_BEFORE_RESTORE, 'warn'); return; }
            if (outcome.reason === 'surplus-remains') {
                // The new data landed but the old data would not go. That is a MERGE, not the
                // replace the member agreed to, so it must not be reported as success.
                status('Your backup was written, but some of the old pay data on this device could not be '
                     + 'removed, so both are now present. Reload this page and restore the same backup again; if it still '
                     + 'fails, contact the admin.', 'warn');
                return;
            }
            // 'part-restored' — and anything else a read-back did not prove restored.
            if (!outcome.restored) {
                status("This device’s storage stopped the restore part-way and could not put everything back, so "
                     + 'some of your pay data here may now be from the backup and some from before. Keep your backup '
                     + 'file and restore from the same file again. If that fails too, free up some space on the '
                     + 'phone and try once more, and if it still fails, contact the admin.', 'warn');
                return;
            }
            status("This device’s storage refused the restore, so nothing was changed. Free up some space on the "
                 + 'phone and try again — your backup is still fine.', 'warn');
            return;
        }

        status(restoredLine(res.inventory), 'ok');
        setTimeout(() => window.location.reload(), 800);
    }

    // Paste path — same ladder, different source.
    pasteBtn?.addEventListener('click', async () => {
        const t = pasteText?.value.trim();
        if (!t) { status('Paste a backup into the box first.', 'warn'); return; }
        await applyRestore(t);
    });

    refreshSummary();

    // THE LIST SAYS WHAT IS HERE NOW, NOT WHAT WAS HERE AT LOAD: it is read again each time the card opens,
    // by whatever route — a tap, the keyboard, a link — and while it is open, after any entry elsewhere on
    // the page, once that entry's own handler has saved it. (makeBackup reads storage at the tap, so the file
    // was always right.)
    const bodyEl = document.getElementById('payTransferBody');
    const isOpen = () => !!bodyEl?.classList.contains('open');
    if (bodyEl && typeof MutationObserver === 'function') {
        let wasOpen = isOpen();
        new MutationObserver(() => {
            const open = isOpen();
            if (open && !wasOpen) refreshSummary();
            wasOpen = open;
        }).observe(bodyEl, { attributes: true, attributeFilter: ['class'] });
    }
    /** @param {Event} e */
    const afterEntryElsewhere = (e) => {
        if (!isOpen() || (e.target instanceof Node && card.contains(e.target))) return;
        setTimeout(refreshSummary, 0);
    };
    document.addEventListener('input', afterEntryElsewhere);
    document.addEventListener('change', afterEntryElsewhere);

    // Settings points here with `#payTransferCard`. The card is collapsed by default, so a bare
    // fragment jump would land the member on a closed header; the shared helper opens it and keeps
    // it in view while the page finishes growing (overlay.js, which says why that is the hard part).
    openCardNamedByHash('payTransferCard', 'payTransferBody', 'payTransferToggle');

    // AN IN-PAGE LINK HERE OPENS THE CARD TOO (the setup banner's "Used the Pay Calculator before?" line),
    // through the deep link's open-and-keep-in-view above, never a scroll of its own: the banner is first on
    // the page, so a quick tap lands while the cards above are still arriving, and a single scroll stopped
    // ~975px short at 390×844 (measured). The address takes the same fragment a link from Settings gives it
    // (replaceState: no Back step, no hashchange). Any such link, wherever it sits, needs no wiring of its
    // own.
    document.addEventListener('click', (e) => {
        const link = /** @type {Element|null} */ (e.target instanceof Element ? e.target : null)?.closest('a[href="#payTransferCard"]');
        if (!link) return;
        e.preventDefault();
        history.replaceState(history.state, '', '#payTransferCard');
        openCardNamedByHash('payTransferCard', 'payTransferBody', 'payTransferToggle');
    });
}
