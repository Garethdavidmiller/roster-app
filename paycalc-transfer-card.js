// @ts-check
/**
 * paycalc-transfer-card.js — the "Move Your Pay Data" card on paycalc.html.
 *
 * NAMING: never a title starting "Back up": beside "Pay Rise Back Pay" the owner read it as BACK PAY data. "backup" as
 * a NOUN is fine. "Move Your Pay Data" (owner) names only one purpose; the durable one is the safety copy, so the HINT
 * must keep leading with "Keep a copy".
 *
 * Owns: the card's DOM, the file/clipboard plumbing, and the confirmations before a restore.
 * Does NOT own: the backup format or any import RULE — those are pure, in paycalc-transfer.js, so the
 * decision to overwrite someone's pay history is testable without a browser.
 *
 * ── THE RESTORE ORDER IS NOT ARBITRARY ──
 *
 * A restore is a **REPLACE, never a merge** — a half-merged pay history is worse than either version. Never "tidy":
 *
 * 1. **It WRITES FIRST, verifies by reading back, and only then removes the surplus.** `lsSet` SWALLOWS a storage
 *    error, so wipe-then-write on a device refusing writes would say "Restored" as the pay history vanished, and a
 *    `try/catch` around `lsSet` is dead code.
 * 2. **Surplus keys are `lsDel`'d, not blanked.** A `''` value is later parsed, and a key the backup lacks
 *    must genuinely disappear.
 * 3. **A read that fails is never "nothing there".** A backup missing anything is not offered, and names what could not
 *    be read; a restore that cannot read what it would replace writes nothing. "Nothing was changed" appears only where
 *    that is true.
 *
 * Every control is disabled when the member cannot be identified, **the paste pair included**: one paste could
 * otherwise delete two members' pay history on a shared device.
 */

import { lsGet, lsSet, lsDel, lsKeys, lsGetChecked, lsKeysChecked } from './ls.js';
import { onPagesMirror } from './notif.js';
import { isIOS } from './display-mode.js';
import { notePayCopySaved, payCopyBegun, payFiguresArrived } from './old-address.js';
import { pcPrefix, memberSlug } from './paycalc-migrations.js';
import { getLoggedMember } from './paycalc-settings.js';

/** The signed-in member's NAME, or ''. */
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
    /** Every control that acts on pay data — the PASTE pair too, or the destructive path stays live for an
     *  unidentifiable member. */
    const allControls = [dlBtn, copyBtn, restoreBtn, pasteBtn, pasteText];

    /** Write a feedback line. Each half of the card has its own, beside its buttons, so it is never off-screen.
     *  @param {HTMLElement|null} el @param {string} msg @param {'ok'|'warn'|''} [tone] */
    function write(el, msg, tone = '') {
        if (!el) return;
        el.textContent = msg;
        el.className = 'pt-status' + (tone ? ` pt-status--${tone}` : '');
    }
    /** Feedback for the RESTORE half. @param {string} msg @param {'ok'|'warn'|''} [tone] */
    const status = (msg, tone = '') => write(statusEl, msg, tone);
    /** Feedback for the SAVE half. @param {string} msg @param {'ok'|'warn'|''} [tone] */
    const saveStatus = (msg, tone = '') => write(saveEl, msg, tone);

    /** Current member's keys, or [] when signed out (the namespace would be wrong). */
    function ownKeys() {
        return selectBackupKeys(lsKeys(), pcPrefix());
    }

    /** This member's pay data as one string to compare, so a change in another tab shows. NULL when any value could not
     *  be read: a refused read is not an absent payslip.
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

    /** Shown only on paths that have written nothing, so "nothing was changed" is true. */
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
            // THE SECOND LOCK, not the live path: paycalc-app.js refuses a session name the roster does not hold before
            // this card exists. Were it reached, `pcPrefix()` would be the bare `myb_pc_` and every control here would
            // act across EVERY member on the device.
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
        // ITEMISE, don't total: a payslip count hides the pension timeline, back pay and Year to Date figures. "On this
        // device", not "Saved on this device", which under SAVE A COPY reads as "already backed up".
        summaryEl.textContent = 'On this device:';
        paintInventory(inventoryLines(inventoryOf(keysWithFigures(keys, pcPrefix(), lsGet), pcPrefix())));
    }

    /**
     * Serialise the current member's data — WHOLE, or not at all (`collectBackupEntries`). `null` when there is nothing
     * to save; `{ unreadable }` the line to show instead of a file.
     * @param {string} button the tapped button's label @param {string} nothing what did not happen
     * @returns {{text: string, name: string}|{unreadable: string}|null}
     */
    function makeBackup(button, nothing) {
        const member = memberName();
        const got = collectBackupEntries({ listKeys: lsKeysChecked, read: lsGetChecked, prefix: pcPrefix() });
        if (!got.ok) return { unreadable: unreadableBackupLine(got, pcPrefix(), button, nothing) };
        const entries = got.entries;
        if (!Object.keys(entries).length) return null;
        // One instant, two forms: the blob records it exactly, the filename takes the day it is HERE.
        const now = new Date();
        const blob = buildBackup({
            entries, member, slug: memberSlug(member),
            appVersion: APP_VERSION, exportedAt: now.toISOString(), prefix: pcPrefix(),
        });
        return { text: JSON.stringify(blob, null, 2), name: backupFilename(member, now) };
    }

    dlBtn?.addEventListener('click', () => {
        // BUILT SYNCHRONOUSLY, IN THE TAP: an await before navigator.share() would spend the user gesture.
        const b = makeBackup('Download backup', 'Nothing was saved.');
        if (!b) { saveStatus('There is nothing to save yet.', 'warn'); return; }
        if ('unreadable' in b) { saveStatus(b.unreadable, 'warn'); return; }
        // ON AN IPHONE, THE SHARE SHEET, NOT A DOWNLOAD: a blob download in the Home Screen app may open a preview,
        // while the share sheet offers Save to Files, and its promise says how it ended (not WHICH destination was
        // chosen).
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
        // A MINUTE: a phone that asks "Download?" needs the file still there when the member answers.
        setTimeout(() => URL.revokeObjectURL(url), 60_000);
        // WHAT TO EXPECT, NOT A RESULT: a download's outcome never comes back to the page, so the line is NEUTRAL,
        // never a green "Saved as …". At the old address the member says so, and only that ends the reminder
        // (old-address.js).
        startedCopy();
        saveStatus(`Downloading ${b.name}. If you’re asked, choose Download — it goes to your Downloads. `
            + 'Treat that file like a payslip.');
    });

    /** At the old address, a copy is on its way and only the member can say it arrived: note it, and offer the button. */
    function startedCopy() {
        notePayCopySaved(onPagesMirror(), 'started');
        if (gotBtn) gotBtn.hidden = !onPagesMirror();
    }
    // Back at the old address after leaving, they can still say so, without making a second copy.
    if (gotBtn && payCopyBegun(onPagesMirror())) gotBtn.hidden = false;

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
            // NOT YET A COPY KEPT (owner, 24 Dec 2026): the next thing copied replaces it, so the reminder goes on until they say.
            startedCopy();
            // The clipboard gets the SHARPER warning: history and cross-device sync can keep it long after the paste.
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
        // validateBackup fails closed on an empty slug too, so this is refused twice over.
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

        // SAY WHAT IS DAMAGED BEFORE THEY AGREE, and let them agree anyway: refusing the whole file hands nothing to a
        // member whose only copy it is (see damagedEntries).
        const damagedNote = res.damaged.length
            ? `\n\n${plural(res.damaged.length, 'saved figure')} in this backup ${res.damaged.length === 1 ? 'is' : 'are'} `
              + `damaged and will not open after restoring: ${res.damaged.map(d => d.label).slice(0, 4).join(', ')}`
              + `${res.damaged.length > 4 ? ', and more' : ''}. Everything else will restore normally.`
            : '';

        // NAME BOTH SIDES: what is being destroyed is what the member is deciding about. CHECKED reads before anything
        // is asked: a refused read taken for "nothing there" would leave a restore free to replace a payslip it never
        // saw.
        const existing = ownKeysChecked();
        if (!existing) { status(UNREAD_BEFORE_RESTORE, 'warn'); return; }
        // WHAT THE QUESTION DESCRIBES, to hold the write to: another tab can save a payslip while the dialog waits. The
        // pay data is read again just before writing, and if it has changed nothing is written and the question is
        // asked again with what is here now.
        const shown = snapshotOf(existing);
        if (shown === null) { status(UNREAD_BEFORE_RESTORE, 'warn'); return; }
        const arriving = inventoryLines(res.inventory).map(l => `• ${l}`).join('\n');
        if (existing.length) {
            const here = inventoryLines(inventoryOf(keysWithFigures(existing, pcPrefix(), lsGet), pcPrefix())).map(l => `• ${l}`).join('\n');
            const ok = await confirmDialog({
                title: 'Replace your pay data?',
                // THE DECISION LEADS, THE DETAIL FOLLOWS: the dialog scrolls, and the consequence and the damage
                // warning must not sit below the fold. The words name Cancel, so its label is passed.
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
            // Nothing to lose, but the damage still has to be said.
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

        // Over the UNION of both sides, so a rollback also undoes a key the backup CREATED. Re-keyed from the slug the
        // ladder CHECKED, never re-read from the blob.
        const entries = rekeyEntries(res.blob.data, res.srcSlug, memberSlug(member));
        // PAST THE WRITE GATE (paycalc-store.js; named in paycalc-store-parity.test.mjs): a REPLACE from a checked file
        // the member chose, never a figure off the screen.
        const outcome = applyStorageRestore({ read: lsGetChecked, set: lsSet, del: lsDel, existing, entries });

        if (!outcome.ok) {
            // EACH RESULT ITS OWN WORDS, and "nothing was changed" only where a read-back proved it.
            if (outcome.reason === 'unreadable') { status(UNREAD_BEFORE_RESTORE, 'warn'); return; }
            if (outcome.reason === 'surplus-remains') {
                // The old data would not go: a MERGE, not the replace the member agreed to, so never reported as
                // success.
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

        payFiguresArrived();
        status(restoredLine(res.inventory), 'ok');
        setTimeout(() => window.location.reload(), 800);
    }

    // Paste path: same ladder.
    pasteBtn?.addEventListener('click', async () => {
        const t = pasteText?.value.trim();
        if (!t) { status('Paste a backup into the box first.', 'warn'); return; }
        await applyRestore(t);
    });

    refreshSummary();

    // THE LIST SAYS WHAT IS HERE NOW: read again each time the card opens, by whatever route, and while it is open
    // after any entry elsewhere on the page, once that entry's own handler has saved it.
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

    // Settings links here with `#payTransferCard`; a bare fragment jump would land on a closed header.
    openCardNamedByHash('payTransferCard', 'payTransferBody', 'payTransferToggle');

    // AN IN-PAGE LINK HERE OPENS THE CARD TOO, by the same open-and-keep-in-view, never a scroll of its own: cards
    // above may still be arriving, and a single scroll stops short. replaceState: no Back step, no hashchange.
    document.addEventListener('click', (e) => {
        const link = /** @type {Element|null} */ (e.target instanceof Element ? e.target : null)?.closest('a[href="#payTransferCard"]');
        if (!link) return;
        e.preventDefault();
        history.replaceState(history.state, '', '#payTransferCard');
        openCardNamedByHash('payTransferCard', 'payTransferBody', 'payTransferToggle');
    });
}
