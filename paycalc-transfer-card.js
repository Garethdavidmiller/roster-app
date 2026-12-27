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
 * ── WHAT IT SHOWS FOLLOWS WHAT IS HERE ──
 * A phone with no figures is somebody bringing theirs in, so the card opens on Restore and the Save half is gone; with
 * figures, Save leads. Each phone reads its own words: an iPhone's two copies, and the button it sends with.
 *
 * ── A RESTORE CAN BE UNDONE, IN THIS TAB ── what was here is held before the question (paycalc-restore-note.js), and put
 * back by the same all-or-nothing replace.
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
    selectBackupKeys, buildBackup, validateBackup, rekeyEntries, backupFilename, restoredLine, restoreChanges, replaceQuestion, receiptLine, FILE_STEM,
    applyRestore as applyStorageRestore, collectBackupEntries, unreadableBackupLine,
} from './paycalc-transfer.js';
import { inventoryOf, inventoryLines, keysWithFigures } from './paycalc-inventory.js';
import { holdBefore, noteRestored, dropHeld, restoreNoteFor } from './paycalc-restore-note.js';
import { plural } from './paycalc-format.js';
import { asksReload, offerReload } from './status-text.js';

/** No backup is near this; a film chosen by mistake is, and reading one whole can take the page down. */
const MAX_BACKUP_BYTES = 5_000_000;

/** The backup as a text file: the same words, under a name a phone will share. @param {string} text @param {string} name */
const textFile = (text, name) => new File([text], name.replace(/\.json$/, '.txt'), { type: 'text/plain' });

/** @param {File} f */
const canSend = (f) => typeof navigator.share === 'function' && !!navigator.canShare?.({ files: [f] });

/**
 * The buttons and the words this device needs. WHICH BUTTON SENDS IT: an iPhone's Download already opens the share
 * sheet, so it is named for that. Android's download goes to a folder and stops there, so where the phone will share it,
 * Send leads: as TEXT, because Chromium shares .txt files and not .json ones. A computer keeps Download, and so does the
 * OLD ADDRESS: the new app is on the same phone, so the file only has to be saved, never sent.
 * @param {HTMLButtonElement|null} dlBtn @param {HTMLInputElement|null} fileInput
 * @param {(id: string, on: boolean) => void} show
 * @returns {{ ios: boolean, saveLabel: string }} `saveLabel`: what Download is called here, for the lines that name it
 */
function fitToPhone(dlBtn, fileInput, show) {
    const ios = isIOS(), old = onPagesMirror();
    const sends = ios ? canSend(new File(['{}'], `${FILE_STEM}.json`, { type: 'application/json' }))
        : !old && window.matchMedia('(pointer: coarse)').matches && canSend(textFile('{}', `${FILE_STEM}.json`));
    if (ios && sends && dlBtn) dlBtn.textContent = 'Send or save a copy';
    if (!ios && sends) {
        show('ptShare', true);
        dlBtn?.classList.replace('btn-primary', 'btn-secondary');
    }
    const saveLabel = dlBtn?.textContent ?? 'Download backup';
    const say = (/** @type {string} */ id, /** @type {string} */ words) => { const el = document.getElementById(id); if (el) el.textContent = words; };
    if (sends) {
        say('ptStepSave', ios ? saveLabel : 'Send a copy');
        say('ptStepHow', 'send it to yourself, by email for example');
    }
    if (old) {
        say('ptStepsTitle', 'Moving to the new app');
        say('ptStepHow', ios ? 'choose Save to Files' : 'keep the file');
        say('ptStepWhere', 'In the new app');
    }
    show('ptIphone', ios);
    // An iPhone goes straight to Files with the list; Android greys out a file whose kind a messaging app has changed,
    // the right one included, so there anything may be chosen and `validateBackup` decides.
    if (!ios) fileInput?.removeAttribute('accept');
    return { ios, saveLabel };
}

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
    const shareBtn  = /** @type {HTMLButtonElement|null} */ (document.getElementById('ptShare'));
    const undoBtn   = /** @type {HTMLButtonElement|null} */ (document.getElementById('ptUndo'));
    const pasteBtn  = /** @type {HTMLButtonElement|null} */ (document.getElementById('ptPasteGo'));
    const pasteText = /** @type {HTMLTextAreaElement|null} */ (document.getElementById('ptPaste'));
    /** Every control that acts on pay data — the PASTE pair too, or the destructive path stays live for an
     *  unidentifiable member. */
    const allControls = [shareBtn, dlBtn, copyBtn, restoreBtn, pasteBtn, pasteText];
    /** @param {string} id @param {boolean} on */
    const show = (id, on) => document.getElementById(id)?.toggleAttribute('hidden', !on);

    /** Write a feedback line. Each half of the card has its own, beside its buttons, so it is never off-screen.
     *  @param {HTMLElement|null} el @param {string} msg @param {'ok'|'warn'|''} [tone] */
    function write(el, msg, tone = '') {
        if (!el) return;
        el.textContent = msg;
        el.className = 'pt-status' + (tone ? ` pt-status--${tone}` : '');
        offerReload(el);
    }
    /** Feedback for the RESTORE half. @param {string} msg @param {'ok'|'warn'|''} [tone] */
    const status = (msg, tone = '') => write(statusEl, msg, tone);
    /** Feedback for the SAVE half. @param {string} msg @param {'ok'|'warn'|''} [tone] */
    const saveStatus = (msg, tone = '') => write(saveEl, msg, tone);

    /** Current member's keys, or [] when signed out (the namespace would be wrong). */
    function ownKeys() {
        return selectBackupKeys(lsKeys(), pcPrefix());
    }

    /** This member's pay data, sorted by key, so two of these compare as text and a change in another tab shows. NULL
     *  when any value could not be read: a refused read is not an absent payslip.
     *  @param {string[]} keys @returns {Record<string, string>|null} */
    function snapshotOf(keys) {
        /** @type {Record<string, string>} */
        const held = {};
        for (const k of [...keys].sort()) {
            const r = lsGetChecked(k);
            if (!r.ok) return null;
            if (r.value !== null) held[k] = r.value;
        }
        return held;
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
        const keys = ownKeys();
        // NOTHING ANYBODY ENTERED: the app's own marks are not figures (`restoreChanges`), and offering to save them put
        // two buttons and a list above the one thing a new phone is here for.
        const all = Object.fromEntries(keys.map(k => [k, lsGet(k) ?? '']));
        const holds = !restoreChanges(all, {}, pcPrefix()).empty;
        show('ptSavePart', holds);
        show('ptRestoreWhy', holds);
        show('ptRestoreNew', !holds);
        document.getElementById('ptRestoreTitle')?.classList.toggle('first', !holds);
        restoreBtn?.classList.toggle('btn-primary', !holds);
        restoreBtn?.classList.toggle('btn-secondary', holds);
        if (!holds) { paintInventory([]); return; }
        // ITEMISE, don't total: a payslip count hides the pension timeline, back pay and Year to Date figures. "On this
        // device", not "Saved on this device", which under SAVE A COPY reads as "already backed up".
        summaryEl.textContent = 'On this device:';
        paintInventory(inventoryLines(inventoryOf(keysWithFigures(keys, pcPrefix(), k => all[k]), pcPrefix())));
    }

    /**
     * Serialise the current member's data — WHOLE, or not at all (`collectBackupEntries`). `null` when there is nothing
     * to save; `{ unreadable }` the line to show instead of a file.
     * @param {string} button the tapped button's label @param {string} nothing what did not happen
     * @returns {{text: string, name: string}|{unreadable: string}|null}
     */
    function makeBackup(button, nothing) {
        const member = memberName();
        // A copy naming nobody can never be restored, by anybody.
        if (!member) return { unreadable: `The app can’t tell whose pay data this is. ${nothing} Sign in again, then select ${button}.` };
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

    const { ios, saveLabel } = fitToPhone(dlBtn, fileInput, show);

    shareBtn?.addEventListener('click', () => {
        const b = makeBackup('Send a copy', 'Nothing was sent.');   // in the tap, as Download's
        if (!b) { saveStatus('There is nothing to save yet.', 'warn'); return; }
        if ('unreadable' in b) { saveStatus(b.unreadable, 'warn'); return; }
        navigator.share({ files: [textFile(b.text, b.name)] }).then(
            () => { notePayCopySaved(onPagesMirror());
                saveStatus('Handed to the app you chose. Check it has arrived before you clear this phone.', 'ok'); },
            (err) => saveStatus(err?.name === 'AbortError' ? 'Not sent — you closed the list of apps.'
                : 'Couldn’t open the list of apps. Use Download backup instead.', 'warn'));
    });

    dlBtn?.addEventListener('click', () => {
        // BUILT SYNCHRONOUSLY, IN THE TAP: an await before navigator.share() would spend the user gesture.
        const b = makeBackup(saveLabel, 'Nothing was saved.');
        if (!b) { saveStatus('There is nothing to save yet.', 'warn'); return; }
        if ('unreadable' in b) { saveStatus(b.unreadable, 'warn'); return; }
        // ON AN IPHONE, THE SHARE SHEET, NOT A DOWNLOAD: a blob download in the Home Screen app may open a preview,
        // while the share sheet offers Save to Files, and its promise says how it ended (not WHICH destination was
        // chosen).
        const file = new File([b.text], b.name, { type: 'application/json' });
        if (ios && canSend(file)) {
            navigator.share({ files: [file] }).then(
                () => { notePayCopySaved(onPagesMirror()); saveStatus(`Done. If you chose Save to Files, look for ${b.name} in the Files app.`, 'ok'); },
                (err) => saveStatus(err?.name === 'AbortError'
                    ? `Not saved — the share sheet was closed. Select ${saveLabel} again and choose Save to Files, or an app to send it with.`
                    : `Couldn’t open the share sheet. Try ${saveLabel} again, or use Copy as text.`, 'warn'));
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
        saveStatus(`Downloading ${b.name}. If you’re asked, choose Download — it goes to your Downloads.`);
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
            saveStatus('Copied. On the phone, Home Screen app or web address you are moving to, look under “Restore a backup”, '
                 + 'select “Copied it as text instead?” and paste it there. Then copy something else — this is your pay data in readable text, and some devices keep what you copy.', 'ok');
        } catch {
            saveStatus(`Couldn’t copy — use ${saveLabel} instead.`, 'warn');
        }
    });

    restoreBtn?.addEventListener('click', () => fileInput?.click());

    fileInput?.addEventListener('change', async () => {
        const file = fileInput.files && fileInput.files[0];
        fileInput.value = '';                   // so re-picking the same file fires again
        if (!file) return;
        if (file.size > MAX_BACKUP_BYTES) { status(`That file is too big to be a pay backup. Look for one whose name starts ${FILE_STEM}.`, 'warn'); return; }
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
        // Re-keyed from the slug the ladder CHECKED, never re-read from the blob.
        const entries = rekeyEntries(res.blob.data, res.srcSlug, memberSlug(member));
        const changes = restoreChanges(shown, entries, pcPrefix());
        if (changes.same) { payFiguresArrived(); status('That copy matches what is already here, so nothing needed to change.', 'ok'); return; }

        // Held before the question, so the undo it offers is one the browser has kept.
        dropHeld();
        const undoable = !changes.empty && holdBefore(shown);
        if (!changes.empty) {
            const ok = await confirmDialog({
                title: 'Replace your pay data?',
                message: replaceQuestion({ changes, exportedAt: res.blob.exportedAt, inventory: res.inventory, damagedNote, undoable }),
                confirmLabel: 'Replace my pay data',
                cancelLabel: 'Cancel',   // the words name it
                danger: true,
            });
            if (!ok) { dropHeld(); status('Nothing was changed.'); return; }
        } else if (damagedNote) {
            // Nothing to lose, but the damage still has to be said.
            const ok = await confirmDialog({
                title: 'Some of this backup is damaged',
                message: `${damagedNote.trimStart()}\n\nThe copy holds:\n${inventoryLines(res.inventory).map(l => `• ${l}`).join('\n')}`,
                confirmLabel: 'Restore anyway',
            });
            if (!ok) { status('Nothing was changed.'); return; }
        }

        const nowKeys = ownKeysChecked();
        const now = nowKeys && snapshotOf(nowKeys);
        if (!now) { dropHeld(); status(UNREAD_BEFORE_RESTORE, 'warn'); return; }
        if (JSON.stringify(now) !== JSON.stringify(shown)) {
            dropHeld();
            status('Your pay data on this device changed while that question was open, so nothing was changed. '
                 + 'Here is what it holds now.', 'warn');
            return applyRestore(text);
        }

        const failed = replaceAll(existing, entries, 'restore the same backup again');
        if (failed) { dropHeld(); status(failed, 'warn'); return; }
        payFiguresArrived();
        status(restoredLine(res.inventory), 'ok');
        noteRestored(memberSlug(member), receiptLine(res.inventory, res.blob.exportedAt));
        reloadOntoReceipt();
    }

    /**
     * The REPLACE, for a restore and its undo alike. Over the UNION of both sides, so a rollback also undoes a key the
     * new data CREATED. PAST THE WRITE GATE (paycalc-store.js; named in paycalc-store-parity.test.mjs): checked data the
     * member chose, never a figure off the screen.
     * @param {string[]} existing @param {Record<string, string>} entries @param {string} again how to try once more
     * @returns {string} what went wrong, EACH RESULT ITS OWN WORDS, or '' when it is in. "Nothing was changed" only
     *   where a read-back proved it
     */
    function replaceAll(existing, entries, again) {
        const outcome = applyStorageRestore({ read: lsGetChecked, set: lsSet, del: lsDel, existing, entries });
        if (outcome.ok) return '';
        if (outcome.reason === 'unreadable') return UNREAD_BEFORE_RESTORE;
        // The old data would not go: a MERGE, not the replace the member agreed to, so never reported as success.
        if (outcome.reason === 'surplus-remains') {
            return asksReload('The figures were written, but some of the pay data that was here couldn’t be removed, so both are now '
                + `present. Reload the page and ${again}; if it still fails, contact the admin.`);
        }
        // 'part-restored' — and anything else a read-back did not prove restored.
        if (!outcome.restored) {
            return "This device’s storage stopped part-way and couldn’t put everything back, so some of your pay data "
                + 'here may now be new and some from before. Keep your backup file. Free up some space on this device, then '
                + `${again}. If that fails too, contact the admin.`;
        }
        return "This device’s storage refused the change, so nothing was changed. Free up some space on this device, then "
            + `${again}.`;
    }

    /** Every card reads its figures at load, so the page reloads, back onto this card, where the receipt is. */
    function reloadOntoReceipt() {
        // The old figures are still on screen: a key pressed now would save every old setting over the restored ones.
        const main = document.querySelector('main');
        if (main) main.inert = true;
        history.replaceState(history.state, '', '#payTransferCard');
        setTimeout(() => window.location.reload(), 800);
    }

    // THE RECEIPT, and the way back. Undo needs a fresh question: anything typed since the restore goes with it.
    const note = restoreNoteFor(memberSlug(memberName()));
    if (note) {
        show('ptReceipt', true);
        write(document.getElementById('ptReceiptLine'), note.line, 'ok');
        show('ptUndo', !!note.before);
    }
    undoBtn?.addEventListener('click', async () => {
        const before = note?.before;
        if (!before) return;
        const ok = await confirmDialog({
            title: 'Put back what was here?',
            message: 'Your pay data goes back to how it was before you restored the copy. Anything you have entered since then goes.',
            confirmLabel: 'Put it back', cancelLabel: 'Cancel', danger: true,
        });
        if (!ok) return;
        const line = document.getElementById('ptReceiptLine');
        const existing = ownKeysChecked();
        const failed = existing ? replaceAll(existing, before, 'select Undo again') : UNREAD_BEFORE_RESTORE;
        if (failed) { write(line, failed, 'warn'); return; }
        write(line, 'Your earlier figures are back. Reloading…', 'ok');
        undoBtn.disabled = true;
        noteRestored(memberSlug(memberName()), 'Your earlier figures are back.');
        reloadOntoReceipt();
    });

    // Paste path: same ladder.
    pasteBtn?.addEventListener('click', async () => {
        const t = pasteText?.value.trim();
        if (!t) { status('Paste a backup into the box first.', 'warn'); return; }
        await applyRestore(t);
    });

    refreshSummary();

    // THE LIST SAYS WHAT IS HERE NOW: read again each time the card opens, by whatever route, and while it is open
    // once entries elsewhere on the page pause. It reads every figure, so never once a keystroke.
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
    let settled = 0;
    /** @param {Event} e */
    const afterEntryElsewhere = (e) => {
        if (!isOpen() || (e.target instanceof Node && card.contains(e.target))) return;
        clearTimeout(settled);
        settled = window.setTimeout(refreshSummary, 400);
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
