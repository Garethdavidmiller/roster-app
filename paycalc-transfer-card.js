// @ts-check
/**
 * paycalc-transfer-card.js — the "Move Your Pay Data" card on paycalc.html.
 *
 * NAMING: deliberately NOT "Back up your pay data" (v19.18). That title sat two cards below
 * "Pay Rise Back Pay" in the same column and scanned as BACK PAY data — the owner read it as the
 * back-pay card on sight. "Back pay" is established vocabulary in this app, so a card title must
 * not start with "Back up". The word "backup" is still fine as a NOUN on the buttons and in the
 * filename, where nothing collides.
 *
 * Shortened again to "Move Your Pay Data" at v19.19 (owner): the interim "Save or Move Your Pay
 * Data" was the only title in the sidebar that ran long against its four siblings. The card does
 * serve two purposes and "Move" names only one — the durable purpose is the safety copy, not the
 * one-off migration — so the HINT carries it and must keep leading with "Keep a copy". Do not
 * reword that hint to be about moving only.
 *
 * Owns: the card's DOM, the file/clipboard plumbing, and the confirmations before a restore.
 * Does NOT own: the backup format or any import RULE — those are pure, in paycalc-transfer.js,
 *   so the decision to overwrite someone's pay history is testable without a browser.
 * Edit here for: the card's wording, buttons, or feedback states.
 *
 * ── THE RESTORE ORDER IS NOT ARBITRARY (moved here from CLAUDE.md's file tree, v20.11) ─────────
 *
 * A restore is a **REPLACE, never a merge** — a half-merged pay history is worse than either
 * version. Two things about how it does that are easy to "tidy" into a catastrophe:
 *
 * 1. **It WRITES FIRST, verifies by reading back, and only then removes the surplus.** The obvious
 *    wipe-then-write order is catastrophic here because `lsSet` SWALLOWS a storage error (ls.js
 *    does that deliberately, for iOS private mode). On a device that had stopped accepting writes,
 *    the wipe would succeed, the write would silently do nothing, and the member would be told
 *    "Restored" as their pay history vanished. A `try/catch` around `lsSet` is dead code — reading
 *    the values back is the only signal there is.
 *
 * 2. **Surplus keys are `lsDel`'d, not blanked.** A key set to `''` leaves a value the app would
 *    later try to parse, and a key the backup lacks must genuinely disappear or the "replace" is a
 *    merge wearing a replace's label.
 *
 * 3. **A read that fails is never "nothing there"** (Nov 2026). The backup is built, and the restore
 *    decides, only from CHECKED reads (`lsGetChecked` / `lsKeysChecked`): a backup missing anything
 *    is not offered, and names what could not be read; a restore that cannot read what it would
 *    replace writes nothing. "Nothing was changed" appears only where that is true.
 *
 * And every control is disabled when the member cannot be identified — **the paste pair included**,
 * whose omission once left one paste able to delete two members' pay history on a shared device.
 */

import { lsSet, lsDel, lsKeys, lsGetChecked, lsKeysChecked } from './ls.js';
import { isIOS } from './notif.js';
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
import { inventoryOf, inventoryLines } from './paycalc-inventory.js';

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
    const restoreBtn= /** @type {HTMLButtonElement|null} */ (document.getElementById('ptRestore'));
    const fileInput = /** @type {HTMLInputElement|null} */ (document.getElementById('ptFile'));
    const pasteBtn  = /** @type {HTMLButtonElement|null} */ (document.getElementById('ptPasteGo'));
    const pasteText = /** @type {HTMLTextAreaElement|null} */ (document.getElementById('ptPaste'));
    /** Every control that acts on pay data. The PASTE pair belongs here too — leaving it out is
     *  what left the destructive path live for an unidentifiable member (v19.17). */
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

    /** "1 payslip" / "2 payslips" — the restore messages state a count the member reads back to us.
     *  @param {number} n @param {string} word */
    const plural = (n, word) => `${n} ${word}${n === 1 ? '' : 's'}`;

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
    const UNREAD_BEFORE_RESTORE = "This device couldn't read the pay data already saved on it, so nothing was "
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
            // The page's own session guard means somebody IS signed in — so this is the narrower
            // case of a session name that is no longer on the roster (a leaver, a rename). The
            // per-member namespace never activates for such a session, so `pcPrefix()` is the bare
            // `myb_pc_` and every control here would operate across EVERY member on the device.
            // Say what is actually wrong rather than "sign in", which they already have.
            summaryEl.textContent = "This device can't tell whose pay data is saved here, so saving and "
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
        // ITEMISE, don't total (v22.14, external review). The old single line — "N payslips across
        // M tax years, plus your settings" — was the whole answer this card gave to "what am I
        // about to carry to my new phone?", and "your settings" silently stood for the pension
        // timeline, the back-pay figures, the Year-to-Date totals and the payslip comparison. A
        // member checking whether their old tax year is in there could not tell, and the count
        // itself was under-reading years (see summarise in paycalc-transfer.js).
        // "On this device", not "Saved on this device" — under a SAVE A COPY heading the past
        // tense reads as "already backed up", which is the opposite of what the list means.
        summaryEl.textContent = 'On this device:';
        paintInventory(inventoryLines(inventoryOf(keys, pcPrefix())));
    }

    /**
     * Serialise the current member's data — WHOLE, or not at all. Built only from a checked list of the
     * keys and a checked read of every value (`collectBackupEntries`): a refused read used to be skipped
     * as if absent, so a file missing a payslip downloaded under the ordinary message. `null` when there
     * is nothing to save; `{ unreadable }` the line to show instead of a file, naming what failed.
     * @param {string} button the tapped button's label @param {string} nothing what did not happen
     * @returns {{text: string, name: string}|{unreadable: string}|null}
     */
    function makeBackup(button, nothing) {
        const member = memberName();
        const got = collectBackupEntries({ listKeys: lsKeysChecked, read: lsGetChecked, prefix: pcPrefix() });
        if (!got.ok) return { unreadable: unreadableBackupLine(got, pcPrefix(), button, nothing) };
        const entries = got.entries;
        if (!Object.keys(entries).length) return null;
        // One instant, two forms: the blob records it exactly, and the filename takes the day it is
        // HERE — named from the UTC form, a copy saved after midnight in summer carried the day
        // before (paycalc-2-21).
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
        // ON AN IPHONE, THE SHARE SHEET — NOT A DOWNLOAD (the iPhone audit, 7 Nov 2026). A blob
        // download there asks "Download?" or, in the Home Screen app, may open a preview instead,
        // and this card used to say "Saved as …" the instant the tap landed, before iOS had saved
        // anything. The share sheet offers Save to Files in a Safari tab and in the installed app
        // alike, and its promise SAYS how it ended — so the line under the button reports that,
        // and only that: a completed sheet does not tell us WHICH destination was chosen.
        // iPhone only (isIOS, notif.js) and feature-detected: Android keeps its download.
        const file = new File([b.text], b.name, { type: 'application/json' });
        if (isIOS() && typeof navigator.share === 'function' && navigator.canShare?.({ files: [file] })) {
            navigator.share({ files: [file] }).then(
                () => saveStatus(`Done. If you chose Save to Files, look for ${b.name} in the Files app — `
                    + 'treat that file like a payslip.', 'ok'),
                (err) => saveStatus(err?.name === 'AbortError'
                    ? 'Not saved — the share sheet was closed. Tap Download backup again and choose Save to Files.'
                    : "Couldn't open the share sheet. Try Download backup again, or use Copy as text.", 'warn'));
            return;
        }
        const url = URL.createObjectURL(new Blob([b.text], { type: 'application/json' }));
        const a = document.createElement('a');
        a.href = url;
        a.download = b.name;
        document.body.appendChild(a);
        a.click();
        a.remove();
        // A MINUTE, NOT TEN SECONDS. A phone that asks "Download?" needs the file still there when
        // the member answers, and revoking any sooner can cancel the download (some Android builds
        // did it at once). A 60-second-old blob URL costs nothing.
        setTimeout(() => URL.revokeObjectURL(url), 60_000);
        // WHAT TO EXPECT, NOT A RESULT THIS PAGE CANNOT SEE (the iPhone audit). A download's outcome
        // never comes back to the page, so "Saved as …" was a claim about something that had not
        // happened yet and might not — and it is NEUTRAL, not the green of a confirmation. The
        // filename stays, because the paragraph above the button cannot know it, with the one-clause
        // reminder of how to treat it (the full warning is that paragraph's, ~100px away).
        saveStatus(`Downloading ${b.name}. If you're asked, choose Download — it goes to your Downloads. `
            + 'Treat that file like a payslip.');
    });

    copyBtn?.addEventListener('click', async () => {
        const b = makeBackup('Copy as text', 'Nothing was copied.');
        if (!b) { saveStatus('There is nothing to save yet.', 'warn'); return; }
        if ('unreadable' in b) { saveStatus(b.unreadable, 'warn'); return; }
        try {
            await navigator.clipboard.writeText(b.text);
            // The clipboard deserves the SHARPER warning of the two: clipboard history and
            // cross-device sync (Windows, Android, iCloud) can retain it well after the paste, on
            // machines the member never thought about.
            saveStatus('Copied. Paste it into the Restore box on the new web address, then copy something '
                 + 'else — this is your pay data in readable text and some devices keep clipboard history.', 'ok');
        } catch {
            saveStatus("Couldn't copy — use Download backup instead.", 'warn');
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
        catch { status("Couldn't read that file.", 'warn'); return; }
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

        // SAY WHAT IS DAMAGED BEFORE THEY AGREE, and let them agree anyway (v22.14, external
        // review). The preflight parses only the entries that are supposed to be JSON; anything it
        // cannot read will restore faithfully and then fail to open. Refusing the whole file was
        // the reviewer's suggestion and is the wrong call here — see damagedEntries — because a
        // backup is routinely the only copy left, so refusing hands the member nothing at all.
        const damagedNote = res.damaged.length
            ? `\n\n${plural(res.damaged.length, 'saved figure')} in this backup ${res.damaged.length === 1 ? 'is' : 'are'} `
              + `damaged and will not open after restoring (${res.damaged.map(d => d.label).slice(0, 4).join(', ')}`
              + `${res.damaged.length > 4 ? ', and more' : ''}). Everything else will restore normally.`
            : '';

        // Replace, never merge — a half-merged pay history is worse than either version.
        //
        // NAME BOTH SIDES. Until v22.14 this dialog stated one number about the incoming file
        // ("the 12 payslips in the backup will take over") and NOTHING about what was being
        // destroyed, which is the half the member is actually deciding about — and the payslip
        // count alone described neither side, since a namespace also holds pension history,
        // back-pay figures and Year-to-Date totals that no payslip count mentions.
        // A CHECKED list and a CHECKED read of every value, before anything is asked: a refused read
        // taken for "nothing there" left a restore free to replace, or roll back by deleting, a payslip
        // it never saw.
        const existing = ownKeysChecked();
        if (!existing) { status(UNREAD_BEFORE_RESTORE, 'warn'); return; }
        // WHAT THE QUESTION DESCRIBES, to hold the write to (external review of v26.55). The dialog waits on the
        // member, and another tab can save a payslip meanwhile: the replace then wrote the backup over the list
        // taken HERE, left the new payslip beside it — a merge — and reported success. So the pay data is read
        // again just before writing, and if it has changed nothing is written and the question is asked again
        // with what is here now. Never deleted unseen, never merged in silence.
        const shown = snapshotOf(existing);
        if (shown === null) { status(UNREAD_BEFORE_RESTORE, 'warn'); return; }
        const arriving = inventoryLines(res.inventory).map(l => `• ${l}`).join('\n');
        if (existing.length) {
            const here = inventoryLines(inventoryOf(existing, pcPrefix())).map(l => `• ${l}`).join('\n');
            const ok = await confirmDialog({
                title: 'Replace your pay data?',
                // THE DECISION LEADS, THE DETAIL FOLLOWS. The message can genuinely outgrow the
                // dialog — it is capped at 86vh and scrolls (shared.css) — and the first draft
                // put the two sentences that matter, the consequence and the damage warning,
                // BELOW the two inventories and therefore below the fold on a 640px phone. A
                // member could reach Replace without ever seeing them. Detail may be scrolled
                // to; a consequence may not.
                // IT SAYS IT CANNOT BE UNDONE, AND WHERE THE WAY OUT IS (review R5-10, Nov 2026): a replace
                // is final, and the card this dialog opens from has "Download backup" two buttons up. The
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

        // The whole ladder is `applyRestore` in paycalc-transfer.js (v19.84). It used to be inline
        // here and snapshotted only the keys that ALREADY EXISTED, so a rollback could not undo a
        // key the backup had CREATED — leaving a half-merged pay history while telling the member
        // nothing had changed. The rules now work over the UNION of both sides and are tested
        // against a storage that fails on demand, which a browser will not do to order.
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
                     + 'removed, so both are now present. Free up some space and restore again.', 'warn');
                return;
            }
            // 'part-restored' — and anything else a read-back did not prove restored.
            if (!outcome.restored) {
                status("This device's storage stopped the restore part-way and could not put everything back, so "
                     + 'some of your pay data here may now be from the backup and some from before. Keep your backup '
                     + 'file and restore from the same file again. If that fails too, free up some space on the '
                     + 'phone and try once more, and if it still fails, contact the admin.', 'warn');
                return;
            }
            status("This device's storage refused the restore, so nothing was changed. Free up some space on the "
                 + 'phone and try again — your backup is still fine.', 'warn');
            return;
        }

        status(restoredLine(res.counts), 'ok');
        setTimeout(() => window.location.reload(), 800);
    }

    // Paste path — same ladder, different source.
    pasteBtn?.addEventListener('click', async () => {
        const t = pasteText?.value.trim();
        if (!t) { status('Paste a backup into the box first.', 'warn'); return; }
        await applyRestore(t);
    });

    refreshSummary();

    // THE LIST SAYS WHAT IS HERE NOW, NOT WHAT WAS HERE AT LOAD (paycalc-2-11). It was painted once,
    // as the page opened, so a member who entered payslips and then opened the card to save a copy
    // read a list without them — on the one card whose list answers "what am I about to carry?" (the
    // file itself was always right: makeBackup reads storage at the tap). So it is read again each
    // time the card opens, by whatever route — a tap, the keyboard, a link — and while it is open,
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

    // Settings points here with `#payTransferCard`. The card is collapsed by default, so a bare
    // fragment jump would land the member on a closed header; the shared helper opens it and keeps
    // it in view while the page finishes growing (overlay.js, which says why that is the hard part).
    openCardNamedByHash('payTransferCard', 'payTransferBody', 'payTransferToggle');

    // AN IN-PAGE LINK HERE OPENS THE CARD TOO (the iPhone audit, 7 Nov 2026). The setup banner's
    // "Used the Pay Calculator before?" line sends an empty calculator here, and the same bare jump
    // would land on the closed header. It goes through the deep link's own open-and-keep-in-view
    // above, not a scroll of its own: the banner is the first thing on the page, so a quick tap lands
    // while the cards above this one are still arriving, and a single scroll then stops short of a
    // card the growth has moved — measured, ~975px short at 390×844. The address takes the same
    // fragment a link from Settings gives it (replaceState: no Back step, no hashchange). Any such
    // link, wherever it sits, so a second one needs no wiring of its own.
    document.addEventListener('click', (e) => {
        const link = /** @type {Element|null} */ (e.target instanceof Element ? e.target : null)?.closest('a[href="#payTransferCard"]');
        if (!link) return;
        e.preventDefault();
        history.replaceState(history.state, '', '#payTransferCard');
        openCardNamedByHash('payTransferCard', 'payTransferBody', 'payTransferToggle');
    });
}
