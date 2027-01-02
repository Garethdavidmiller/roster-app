// @ts-check
/**
 * paycalc-transfer.js — back up and restore the pay calculator's device-local data: the backup FORMAT, key
 * selection, the import validation ladder and re-keying. Storage, files and clipboard are
 * paycalc-transfer-card.js's; the key builders paycalc-migrations.js's.
 *
 * Pay data lives in per-ORIGIN localStorage, deliberately off the server (.claude/rules/paycalc.md → Example
 * payslips), so it does not follow a member to a new phone or address. Every function is PURE: the import decides
 * whether to overwrite a member's whole pay history.
 */

import { DEVICE_KEYS, memberSlug, PAY_DATA_GENERATION, keyOwnerSlug, parseSavedPeriod } from './paycalc-migrations.js';
import { inventoryOf, inventoryLines, keysWithFigures, damagedEntries, classifyPayKey, describePayKey, isAppsOwn, isRewritten, KEY_KINDS } from './paycalc-inventory.js';
import { teamMembers } from './roster-data.js';
import { formatISO } from './date-format.js';
import { periodByNum, payslipPeriodNum } from './paycalc-periods.js';
import { fdLong, listWords, plural } from './paycalc-format.js';

/** Identifies our own blobs, whatever the file's extension. */
export const BACKUP_FORMAT = 'myb-paycalc-backup';

/** The refusal for figures saved under a name this roster does not hold: there is nobody to sign in as, and a member
 *  renamed since needs the admin. */
const NOT_ON_ROSTER = "That backup was saved under a name this device doesn’t recognise, so it can’t be restored "
    + 'as yours. Nothing was changed. If it is yours from before a change of name, contact the admin.';

/** The ROSTER's name for a slug `keyOwnerSlug` has matched — never the file's words for it. It only says who to sign in
 *  as, so a slug two names share may give the first. @param {string|null} slug @returns {string} */
function _rosterName(slug) {
    return teamMembers.find(m => memberSlug(m.name) === slug)?.name ?? 'someone else';
}

/** How every backup's filename starts, as a member is told to look for it. */
export const FILE_STEM = 'myb-pay-backup';

/** Schema version. Bump when the blob's SHAPE changes; a newer blob is refused by an older app. */
export const BACKUP_VERSION = 1;

/** The only key shape a backup may hold: `pcPrefix()` + an alphanumeric/underscore tail. Anything else is refused. */
export const KEY_RE = /^myb_pc_[A-Za-z0-9_]+$/;

/**
 * A key from the FILE, as a refusal quotes it. Rendered by textContent, so it cannot inject, but it is unbounded, so
 * it is capped — long enough for any key the app writes.
 * @param {string} key @returns {string}
 */
const shownKey = (key) => (key.length > 60 ? `${key.slice(0, 60)}…` : key);

/**
 * The keys eligible for backup: everything under the member's namespace EXCEPT the device-level flags. A PREFIX SCAN,
 * not a list, deliberately: a list would silently drop any key type added later. The strictness is `validateBackup`'s.
 *
 * @param {string[]} allKeys every localStorage key (from `lsKeys()`)
 * @param {string} prefix the active namespace, i.e. `pcPrefix()`
 * @returns {string[]} sorted, so a backup of unchanged data is byte-identical between runs
 */
export function selectBackupKeys(allKeys, prefix) {
    return allKeys
        .filter(k => k.startsWith(prefix) && !DEVICE_KEYS.has(k) && KEY_RE.test(k))
        .sort();
}

/**
 * Read everything a backup will carry — or name what could not be read, and carry nothing. A BACKUP IS WHOLE OR IT IS
 * NOT MADE: a partial file would be kept as THE copy. CHECKED reads; a key that reads back ABSENT is simply left out.
 * @param {object} io
 * @param {() => { ok: boolean, keys: string[] }} io.listKeys  `lsKeysChecked`
 * @param {(k: string) => { ok: boolean, value: string|null }} io.read  `lsGetChecked`
 * @param {string} io.prefix  `pcPrefix()`
 * @returns {{ ok: true, entries: Record<string,string> }
 *          | { ok: false, reason: 'list-failed' }
 *          | { ok: false, reason: 'read-failed', unreadable: string[] }}
 */
export function collectBackupEntries({ listKeys, read, prefix }) {
    const listed = listKeys();
    if (!listed.ok) return { ok: false, reason: 'list-failed' };
    /** @type {Record<string,string>} */
    const entries = {};
    /** @type {string[]} */
    const unreadable = [];
    for (const k of selectBackupKeys(listed.keys, prefix)) {
        const r = read(k);
        if (!r.ok) unreadable.push(k);
        else if (r.value !== null) entries[k] = r.value;
    }
    return unreadable.length ? { ok: false, reason: 'read-failed', unreadable } : { ok: true, entries };
}

/**
 * One saved entry as a member would recognise it: a payslip by its PAYDAY first — "the payslip paid 3 July 2026
 * (P16)" — else, and for a payslip the grid does not hold, as the damage notice names it (`describePayKey`).
 * @param {string} key a full key under `prefix` @param {string} prefix @returns {string}
 */
function nameOfEntry(key, prefix) {
    const tail = key.slice(prefix.length);
    const c = classifyPayKey(tail);
    const p = c.period !== null ? periodByNum(c.period) : undefined;
    if (!p) return describePayKey(tail);
    const payslip = `the payslip paid ${fdLong(p.payday)} (P${payslipPeriodNum(p)})`;
    return c.kind === 'snapshot' ? `the figures filled from your calendar for ${payslip}` : payslip;
}

/**
 * The line for a backup that could not be made: what could not be read, and the button to select again.
 * @param {{ reason: 'list-failed' } | { reason: 'read-failed', unreadable: string[] }} failure
 *   `collectBackupEntries`'s refusal
 * @param {string} prefix `pcPrefix()`
 * @param {string} button the label of the button that was selected
 * @param {string} nothing what did not happen: "Nothing was saved." / "Nothing was copied."
 * @returns {string}
 */
export function unreadableBackupLine(failure, prefix, button, nothing) {
    const retry = `${nothing} Select ${button} to try again.`;
    if (failure.reason === 'list-failed') {
        return "This device wouldn’t list the pay data saved on it, so a backup made now could be missing "
            + `some of it. ${retry}`;
    }
    const names = failure.unreadable.map(k => nameOfEntry(k, prefix));
    const shown = names.slice(0, 4);
    const more = names.length - shown.length;
    const list = more > 0 ? `${shown.join(', ')} and ${more} more`
        : listWords(shown);
    return `${list.charAt(0).toUpperCase()}${list.slice(1)} couldn’t be read on this device, so a backup made now `
        + `would be missing ${names.length === 1 ? 'it' : 'them'}. ${retry}`;
}

/**
 * Summarise keys as payslips and tax years. The RETURN SHAPE stays flat: it is written into every blob as `counts`,
 * read by future versions.
 * @param {string[]} keys
 * @param {string} prefix
 */
export function summarise(keys, prefix) {
    const inv = inventoryOf(keys, prefix);
    return { periods: inv.periods, taxYears: inv.taxYears.length, keys: inv.keys };
}

/**
 * Build the backup blob. Values are RAW STRINGS, never re-parsed: a backup must survive a schema change it predates, so
 * interpretation stays in the app that reads it.
 *
 * @param {{ entries: Record<string,string>, member: string, slug: string,
 *           appVersion: string, exportedAt: string, prefix: string }} o
 */
export function buildBackup({ entries, member, slug, appVersion, exportedAt, prefix }) {
    return {
        format: BACKUP_FORMAT,
        version: BACKUP_VERSION,
        // The DATA's shape, apart from the FILE's (`version`) — see PAY_DATA_GENERATION.
        dataGeneration: PAY_DATA_GENERATION,
        appVersion,
        member,
        slug,               // the SOURCE namespace segment — makes re-keying unambiguous (see rekeyEntries)
        exportedAt,
        counts: summarise(Object.keys(entries), prefix),
        data: entries,
    };
}

// THE QUESTIONS `validateBackup` asks of a file, each answering with the member's words for a refusal, or null.

/** Is this a backup file this version can read? @param {ReturnType<typeof buildBackup>} blob the parsed file, as it claims to be @returns {string|null} */
function fileRefusal(blob) {
    if (!blob || typeof blob !== 'object' || Array.isArray(blob)) return "That doesn’t look like a backup file.";
    if (blob.format !== BACKUP_FORMAT) return 'That file is not a pay calculator backup.';
    // Every version this app has written is a whole number from 1. Anything else is a damaged file, and telling its
    // owner to update their phone would send them the wrong way.
    if (!Number.isInteger(blob.version) || blob.version < 1) return 'That backup is damaged (its version record). Nothing was changed.';
    if (blob.version > BACKUP_VERSION) return 'That backup was made by a newer version of the app. Update this device first.';
    // A FILE shape we understand can still hold values from a later paycalc: refuse rather than misread them. Absent
    // means "no later than us"; a PRESENT one that is not a whole number cannot be compared ("9" slips past `>`).
    if (blob.dataGeneration != null && !Number.isInteger(blob.dataGeneration)) return 'That backup is damaged (its data record). Nothing was changed.';
    if (blob.dataGeneration > PAY_DATA_GENERATION) return 'That backup holds pay figures from a newer version of the app. Update this device first.';
    if (!blob.data || typeof blob.data !== 'object' || Array.isArray(blob.data)) return 'That backup has no pay data in it.';
    return null;
}

/**
 * THE TRUST BOUNDARY: restoring a file must never be a way to write arbitrary localStorage. Only our own key shape,
 * never a device flag, and only string values.
 * @param {Record<string, unknown>} data @returns {string|null}
 */
function contentsRefusal(data) {
    const keys = Object.keys(data);
    if (!keys.length) return 'That backup is empty — there is nothing to restore.';
    const badKey = keys.find(k => !KEY_RE.test(k) || DEVICE_KEYS.has(k));
    if (badKey !== undefined) return `That backup contains something that isn’t pay data (${shownKey(badKey) || 'a line with no name'}). Nothing was changed.`;
    const badValue = keys.find(k => typeof data[k] !== 'string');
    return badValue ? `That backup is damaged (${shownKey(badValue)}). Nothing was changed.` : null;
}

/**
 * Whose is it? A different member is refused outright: staff share devices, and pay history is the most sensitive thing
 * this app holds. The rare legitimate case signs in as that person.
 * @param {string} srcSlug the slug the file claims, '' when it records none @param {string[]} keys @param {string} currentSlug
 * @returns {string|null}
 */
function ownerRefusal(srcSlug, keys, currentSlug) {
    if (srcSlug) return srcSlug === currentSlug ? null : belongsTo(srcSlug);
    // Legacy data from before per-member namespacing has no owner recorded, and is allowed — UNLESS ITS KEYS NAME AN
    // OWNER. With `slug` stripped, another member's backup would read as legacy, and the REPLACE would delete the
    // importer's own history for keys nothing reads. `keyOwnerSlug` is the ownership prompt's own test.
    const owned = keys.find(k => keyOwnerSlug(k) !== null);
    if (!owned) return null;
    const ownerSlug = keyOwnerSlug(owned);
    // It names a FORMER member's slug too, in any case, so a name the roster does not hold is refused here as well.
    return ownerSlug === currentSlug ? inconsistent(owned) : belongsTo(ownerSlug);
}

/**
 * Another member's backup, in words. An owner this roster does not hold has nobody to sign in as, so it says that
 * instead. Still refused: whose figures these are is exactly what cannot be told.
 *
 * NAMED FROM THE ROSTER, NEVER FROM THE FILE: `member` is free text, and quoting it would let a made-up backup put any
 * words it liked in the app's own voice.
 * @param {string|null} slug
 */
const belongsTo = (slug) => keyOwnerSlug(`myb_pc_${slug}_`) === null ? NOT_ON_ROSTER
    : `That backup belongs to ${_rosterName(slug)}. Sign in as them to restore it.`;

/** @param {string} key */
const inconsistent = (key) => `That backup is inconsistent (${shownKey(key)}). Nothing was changed.`;

/**
 * The import validation ladder: nothing is written until this returns ok. Returns a RESULT, so the card words each
 * refusal for the member.
 * @param {string} text the pasted or uploaded file contents
 * @param {{ currentSlug: string }} ctx the namespace of the member doing the importing
 * @returns {{ ok: false, error: string }
 *          | { ok: true, blob: any, unnamespaced: boolean, srcSlug: string,
 *              counts: {periods:number,taxYears:number,keys:number},
 *              inventory: ReturnType<typeof inventoryOf>,
 *              damaged: {key:string,tail:string,label:string}[] }}
 */
export function validateBackup(text, { currentSlug }) {
    const refuse = (/** @type {string} */ error) => /** @type {const} */ ({ ok: false, error });
    // FAIL CLOSED ON IDENTITY, before anything else: with no importing identity (a session name no longer on the
    // roster) the namespace is the bare `myb_pc_`, which spans EVERY member on a shared device, so a restore would
    // delete other people's pay history.
    if (!currentSlug) return refuse("This device can’t tell whose pay data this is, so nothing was changed. Sign in again, or contact the admin.");
    /** @type {any} */ let blob;
    try {
        blob = JSON.parse(String(text));
    } catch {
        // OURS, AND CUT SHORT: a long message is split or has its quotes changed on the way, and "not a backup file" sends
        // somebody holding the right one to look for another.
        return refuse(String(text).includes(BACKUP_FORMAT)
            ? 'That is a pay backup, but it arrived cut short or altered. Make the copy again and send it as a file — pasted text can lose its end.'
            : `That doesn’t look like a backup file — it couldn’t be read. Look for one whose name starts ${FILE_STEM}.`);
    }
    const unreadable = fileRefusal(blob) ?? contentsRefusal(blob.data);
    if (unreadable) return refuse(unreadable);

    // A slug that is PRESENT but not a string names nothing the keys sit under, and must not pass as absent (legacy).
    if (blob.slug != null && typeof blob.slug !== 'string') return refuse('That backup is damaged (its owner record). Nothing was changed.');
    /** @type {string} */
    const srcSlug = blob.slug ?? '';
    const keys = Object.keys(blob.data);
    const notTheirs = ownerRefusal(srcSlug, keys, currentSlug);
    if (notTheirs) return refuse(notTheirs);

    // Every key must actually sit under the slug the blob claims, or re-keying would mangle it.
    const srcPrefix = `myb_pc_${srcSlug ? srcSlug + '_' : ''}`;
    const stray = keys.find(k => !k.startsWith(srcPrefix));
    if (stray) return refuse(inconsistent(stray));

    // SEMANTIC PREFLIGHT: do the entries meant to be JSON parse? It NAMES rather than refuses (damagedEntries): a
    // corrupt period restored is visible and recoverable; a refused restore leaves the member with nothing.
    return {
        // The slug every rule above CHECKED: the caller re-keys from this, never from `blob.slug`.
        ok: true, blob, srcSlug,
        // No owner recorded: allowed, but the caller must confirm, as we cannot tell whose figures these are.
        unnamespaced: !srcSlug,
        counts: summarise(keys, srcPrefix),
        inventory: inventoryOf(keysWithFigures(keys, srcPrefix, k => blob.data[k]), srcPrefix),
        // Named as the member knows it — a payslip by its payday, never the internal number.
        damaged: damagedEntries(blob.data, srcPrefix).map(d => ({ ...d, label: nameOfEntry(d.key, srcPrefix) })),
    };
}

/**
 * Re-key a validated blob's entries into the importing member's namespace. The source prefix must be known, not
 * guessed: `myb_pc_ytd_pay_2026_27` cannot be split into slug and tail by inspection.
 *
 * @param {Record<string,string>} entries
 * @param {string} fromSlug '' for legacy unnamespaced data
 * @param {string} toSlug
 * @returns {Record<string,string>}
 */
export function rekeyEntries(entries, fromSlug, toSlug) {
    const from = `myb_pc_${fromSlug ? fromSlug + '_' : ''}`;
    const to   = `myb_pc_${toSlug ? toSlug + '_' : ''}`;
    /** @type {Record<string,string>} */
    const out = {};
    for (const [k, v] of Object.entries(entries)) {
        out[to + k.slice(from.length)] = v;
    }
    return out;
}

/** Two copies of one saved payslip that say the same: a field only one version of the app writes says nothing while it is false or null. Never 0: a pension of
 *  £0.00 is a figure, and none saved is the usual one. @param {string|undefined} a @param {string|undefined} b */
function samePayslip(a, b) {
    const [x, y] = [a, b].map(raw => parseSavedPeriod(raw).data), says = (/** @type {unknown} */ v) => JSON.stringify(v === false ? null : v ?? null);
    return !!x && !!y && Object.keys({ ...x, ...y }).every(f => says(x[f]) === says(y[f]));
}

/**
 * What replacing `here` with `arriving` would do, as a member would say it: what they would LOSE, and what would CHANGE
 * to the copy's. Two inventories side by side made them find the missing payslip themselves.
 * ONE ANSWER A NAME: several entries read as "Your settings", so it is lost only when the copy holds nothing of it —
 * never "the copy doesn’t have it" over a copy that does, nor "changes to" over a payslip the copy has empty.
 * @param {Record<string,string>} here @param {Record<string,string>} arriving both under `prefix`
 * @param {string} prefix `pcPrefix()`
 * @returns {{ same: boolean, empty: boolean, lost: string[], changed: string[] }} `same`: every entry already matches,
 *   but for what the page writes again by itself: the copy just restored, chosen twice, must not cost the way back from it;
 *   `empty`: nothing here that anybody entered. Payslips newest first, then the rest in the card's own order
 */
export function restoreChanges(here, arriving, prefix) {
    const tailOf = (/** @type {string} */ k) => k.slice(prefix.length);
    // The payslip a year's figures came from says nothing once they are cleared: no loss.
    const idle = (/** @type {Record<string,string>} */ data, /** @type {string} */ tail) => {
        const year = /^ytd_src_(.+)$/.exec(tail)?.[1];
        return !!year && !['pay', 'tax'].some(t => data[`${prefix}ytd_${t}_${year}`]?.trim());
    };
    const entered = (/** @type {Record<string,string>} */ data) =>
        keysWithFigures(Object.keys(data), prefix, k => data[k]).filter(k => !isAppsOwn(tailOf(k), data[k]) && !idle(data, tailOf(k)));
    const rank = (/** @type {string} */ k) => (KEY_KINDS.findIndex(kind => kind.id === classifyPayKey(tailOf(k)).kind) + 1) || Infinity;
    const periodOf = (/** @type {string} */ k) => classifyPayKey(tailOf(k)).period ?? 0;
    const nameOf = (/** @type {string} */ k) => { const n = nameOfEntry(k, prefix).replace(/^the /, ''); return n.charAt(0).toUpperCase() + n.slice(1); };
    const alike = (/** @type {string} */ k) => here[k] === arriving[k] || (classifyPayKey(tailOf(k)).kind === 'payslip' && samePayslip(here[k], arriving[k]));
    const mine = entered(here), theirs = new Set(entered(arriving).map(nameOf));
    const differ = [...new Set(mine.filter(k => !alike(k))
        .sort((a, b) => rank(a) - rank(b) || periodOf(b) - periodOf(a)).map(nameOf))];
    const all = new Set([...Object.keys(here), ...Object.keys(arriving)]);
    return {
        same: [...all].every(k => alike(k) || isRewritten(tailOf(k))),
        empty: !mine.length,
        lost: differ.filter(n => !theirs.has(n)),
        changed: differ.filter(n => theirs.has(n)),
    };
}

/** "saved on 3 October 2026", or '' for a copy whose date cannot be read. @param {unknown} exportedAt */
function savedOn(exportedAt) {
    const d = new Date(typeof exportedAt === 'string' ? exportedAt : NaN);
    return Number.isNaN(d.getTime()) ? '' : `saved on ${fdLong(d)}`;
}

/** Up to five as bullets, then how many more. @param {string[]} items */
const bullets = (items) => [...items.slice(0, 5), ...(items.length > 5 ? [`and ${items.length - 5} more`] : [])].map(i => `• ${i}`).join('\n');

/**
 * The words of "Replace your pay data?". THE DECISION LEADS, THE DETAIL FOLLOWS: the dialog scrolls, so what would be
 * lost, and any damage, must not sit below the fold.
 * @param {{ changes: ReturnType<typeof restoreChanges>, exportedAt: unknown, inventory: ReturnType<typeof inventoryOf>,
 *           damagedNote: string, undoable: boolean }} o @returns {string}
 */
export function replaceQuestion({ changes, exportedAt, inventory, damagedNote, undoable }) {
    const { lost, changed } = changes, when = savedOn(exportedAt), held = inventoryLines(inventory);
    return [
        `This copy${when ? ` was ${when}. It` : ''} replaces what is on this device${undoable
            ? ', and you can undo it until you close the app.'
            : ', and that can’t be undone. To keep a copy first, choose Cancel and save one.'}`,
        lost.length ? `You would lose, because the copy doesn’t have ${lost.length === 1 ? 'it' : 'them'}:\n${bullets(lost)}` : '',
        damagedNote.trim(),
        changed.length ? `These would change to what the copy says:\n${bullets(changed)}` : '',
        lost.length || changed.length ? '' : 'Nothing you have entered here would be lost.',
        held.length ? `The copy holds:\n${held.map(l => `• ${l}`).join('\n')}` : 'The copy holds no figures.',
    ].filter(Boolean).join('\n\n');
}

/**
 * The line the page shows once it has reloaded, where "Restored" was gone in under a second.
 * @param {{ periods: number }} inventory @param {unknown} exportedAt @returns {string}
 */
export function receiptLine(inventory, exportedAt) {
    const n = inventory?.periods ?? 0, when = savedOn(exportedAt);
    return (n > 0 ? `Your figures are here: ${plural(n, 'payslip')}${when && `, from the copy ${when}`}. `
        : `Your copy${when && `, ${when},`} is restored. `)
        + 'You can delete that file or message now.';
}

/**
 * The line a restore ends on. A backup can hold no payslips, and "Restored 0 payslips" reads as a restore that did
 * nothing, so that one says what it was.
 * @param {{ periods: number }} inventory  `validateBackup`'s @returns {string}
 */
export function restoredLine(inventory) {
    const n = inventory?.periods ?? 0;
    return n > 0 ? `Restored ${plural(n, 'payslip')}. Reloading…` : 'Restored your backup — it held no payslips. Reloading…';
}

/**
 * The backup's filename, dated by the device's own CALENDAR, not the UTC instant (a day out just after midnight in
 * summer). A string is read as its first ten characters.
 * @param {string} member @param {Date|string} when
 */
export function backupFilename(member, when) {
    const day = when instanceof Date ? formatISO(when) : String(when).slice(0, 10);
    return `${FILE_STEM}-${memberSlug(member) || 'device'}-${day}.json`;
}

/**
 * Apply a restore as an all-or-nothing REPLACE over a storage that cannot do transactions.
 * ORDER IS LOAD-BEARING: WRITE first, verify, then delete the surplus — wipe-then-write leaves a member wiped and told
 * "Restored" when writes are being swallowed.
 * THE UNIT OF WORK IS THE UNION of what is there and what is arriving: rolling back a key the backup CREATED means
 * DELETING it, or "nothing was changed" is false.
 * A DELETE THAT FAILS IS ALSO A FAILED REPLACE: a surplus key is gone only when a working read finds nothing.
 * A READ THAT FAILS IS NOT AN ABSENT KEY — every read is CHECKED:
 *   · Before the first write, every original is read; one failed read stops with nothing written ('unreadable').
 *   · A write is verified only by a read that worked and matches.
 *   · A rollback is VERIFIED key by key: `restored: true` only if all read back; else 'part-restored'.
 * Storage is injected so every failure path is testable (paycalc-transfer.test.mjs).
 * @param {object} io
 * @param {(k: string) => { ok: boolean, value: string|null }} io.read - a CHECKED read (`lsGetChecked`)
 * @param {(k: string, v: string) => void} io.set
 * @param {(k: string) => void} io.del
 * @param {string[]} io.existing - every pay key currently on the device
 * @param {Record<string,string>} io.entries - the keys/values to end up with
 * @returns {{ ok: true, restored: false }
 *          | { ok: false, reason: 'unreadable', restored: true, unreadable: string[] }
 *          | { ok: false, reason: 'write-failed', restored: true }
 *          | { ok: false, reason: 'part-restored', restored: false, unverified: string[] }
 *          | { ok: false, reason: 'surplus-remains', restored: false }}
 *   `restored` is meaningful only when `ok` is false: true means the device was read back as exactly what it held
 *   before — the only case the card may call "nothing was changed".
 */
export function applyRestore({ read, set, del, existing, entries }) {
    // Everything this operation could touch, from either side.
    const touched = [...new Set([...existing, ...Object.keys(entries)])];

    // A value we could not read is a value we could not put back, so the restore does not start.
    /** @type {Map<string, string|null>} */
    const before = new Map();
    /** @type {string[]} */
    const unreadable = [];
    for (const k of touched) {
        const r = read(k);
        if (r.ok) before.set(k, r.value);
        else unreadable.push(k);
    }
    if (unreadable.length) return { ok: false, reason: 'unreadable', restored: true, unreadable };

    /** Does `k` read back, by a read that WORKED, as `want` (null = confirmed absent)?
     *  @param {string} k @param {string|null} want */
    const holds = (k, want) => { const r = read(k); return r.ok && r.value === want; };

    for (const [k, v] of Object.entries(entries)) set(k, v);

    if (Object.entries(entries).some(([k, v]) => !holds(k, v))) {
        // Roll the WHOLE union back: rewrite what had a value, remove what was confirmed absent…
        for (const [k, v] of before) {
            if (v === null) del(k);
            else set(k, v);
        }
        // …and believe it only when every key reads back as it was.
        const unverified = [...before].filter(([k, v]) => !holds(k, v)).map(([k]) => k);
        return unverified.length
            ? { ok: false, reason: 'part-restored', restored: false, unverified }
            : { ok: false, reason: 'write-failed', restored: true };
    }

    // Only now remove what the backup lacks. An own-property check: `in` walks the prototype chain, so a key named
    // `constructor` would survive.
    const surplus = [...existing].filter(k => !Object.prototype.hasOwnProperty.call(entries, k));
    for (const k of surplus) del(k);

    // …and verify it: a swallowed delete, or a read that could not say, is not a successful replace.
    if (surplus.some(k => !holds(k, null))) {
        return { ok: false, reason: 'surplus-remains', restored: false };
    }

    return { ok: true, restored: false };
}
