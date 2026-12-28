// @ts-check
/**
 * admin-undo.js — UNDO: put back what this page's LAST save or delete changed.
 *
 * Owns: what a landed write would take to put back (`undoPlan`), the one checked commit that does it, the two buttons
 * that offer it and what is said afterwards.
 * Does NOT own: the writes it undoes (each writer hands over what it wrote and what was there), the check itself
 * (`commitChecked`, admin-override-store.js) or the week on screen (admin-own-write.js).
 *
 * ── ONLY THE LAST CHANGE ──
 * Every write that lands takes the offer down (`landWrite` → `withdraw`) before it makes its own. An older one would
 * put days back on top of what was decided since: leave deleted, other days booked with it, then the first leave back,
 * and the year is over its allowance with nobody asked.
 *
 * ── NEVER OVER SOMEBODY ELSE'S CHANGE ──
 * Each day must still be exactly as this page's write left it, read in the same transaction. The page's own copy
 * carries no writer's name, so this one adds it (`changedBy`): a colleague who has since saved the SAME shift has still
 * made it theirs. It needs a connection, and is never held on the device.
 *
 * ── WHOLE OR NOT OFFERED ──
 * A record the server would refuse from this person (a roster PDF's entry, for anybody but the admin; a retired type)
 * could only be put back as something else, so there is no Undo at all rather than one that restores most of it.
 *
 * ── WHAT IT KEEPS THAT A PERSON CANNOT ──
 * `replacedType` and `leaveYear` go back with the day: that it was a swapped-in working day, or leave from last year's
 * allowance. Set again by hand, the day looks the same and is charged differently. The leave sheet's mark (`uploadId`)
 * does not: `buildOverrideWrite` says why.
 *
 * Tests: admin-undo.test.mjs, e2e/admin-undo.spec.js.
 */

import { db, doc, serverTimestamp, COLLECTIONS } from './firebase-client.js';
import { commitChecked, landWrite, DELETE_REFUSED } from './admin-override-store.js';
import { buildOverrideWrite, buildOverrideCacheRecord, isRosterImport, shouldReplaceOverride, winnersByDate, LEGACY_OVERRIDE_TYPES } from './override-utils.js';
import { CLOCK_RANGE, parseOtherValue } from './other-day.js';
import { manualOverrideId } from './override-id.js';
import { unconfirmedWriteLine, failureAdvice } from './claim-retry.js';
import { dayShown } from './christmas-leave.js';
import { parseISODate } from './date-format.js';
import { shownValue } from './admin-day-change.js';
import { dayWords, changeWords } from './admin-save-receipt.js';
import { formatDisplay, namedDays, receiptListNode } from './admin-period-dates.js';
import { withClearedDays } from './admin-own-write.js';
import { holdFeedback, fadeFeedback } from './feedback-line.js';
import { setStatus, offerReload, asksReload } from './status-text.js';
import { scrollMotion } from './card-collapse.js';

/** @typedef {{ written?: any[], before?: (memberName: string, date: string) => any, removed?: Iterable<any> }} Landed  one landed write, as
 *    its writer hands it over. `written`: the records it wrote; `before`: what the page held for one of those days; `removed`: the
 *    records it deleted, any older copies of the same day among them */
/** @typedef {{ memberName: string, date: string, was: any, now: any }} UndoDay  `was`: the record to put back, null for none;
 *    `now`: what this page wrote there, null where it deleted */
/** @typedef {{ days: UndoDay[] }} UndoPlan */

/** One commit's worth, with room for the documents it reads. */
const MOST_DAYS = 400;
/** AN UNDO IS DEAF FOR ITS FIRST SECOND: it appears where the thumb has just pressed Save, and the second tap of a double
 *  tap undid the save it had made (measured on a 360px phone). Nobody has read it by then. */
const SETTLE_MS = 1000;
const TIMED = new RegExp(`^${CLOCK_RANGE}$`);

/** Would the server take this record back from this person (header)? @param {Record<string, any>} rec @param {boolean} mayImport */
function mayPutBack(rec, mayImport) {
    if (LEGACY_OVERRIDE_TYPES.includes(rec.type) || (isRosterImport(rec) && !mayImport)) return false;
    if (rec.type === 'shift' || rec.type === 'rdw') return TIMED.test(rec.value);
    return rec.type !== 'other' || !!parseOtherValue(rec.value);
}

/**
 * What it takes to put back one landed write, or null when it cannot all be put back.
 * @param {Landed} landed @param {boolean} [mayImport] may this person write a roster PDF's entry?
 * @returns {UndoPlan|null}
 */
export function undoPlan({ written = [], before = () => null, removed = [] }, mayImport = false) {
    /** @type {UndoDay[]} */
    const days = written.map(now => {
        const was = before(now.memberName, now.date) ?? null;
        // A roster PDF's entry was never deleted: it stands under the change, and shows again when that goes.
        return { memberName: now.memberName, date: now.date, was: was && !isRosterImport(was) ? was : null, now };
    });
    /** @type {Map<string, any>} */ const gone = new Map();
    for (const r of removed) {
        if (!r?.date || !r.memberName) return null;   // deleted, and nobody can say which day it was
        const key = `${r.memberName}|${r.date}|${isRosterImport(r)}`;
        if (shouldReplaceOverride(gone.get(key), r)) gone.set(key, r);   // an older copy, never on screen, stays gone
    }
    for (const was of gone.values()) days.push({ memberName: was.memberName, date: was.date, was, now: null });
    if (!days.length || days.length > MOST_DAYS || days.some(d => d.was && !mayPutBack(d.was, mayImport))) return null;
    return { days: days.sort((a, b) => a.date.localeCompare(b.date)) };
}

/** "G. Miller", or '' when the days are more than one person's. @param {UndoPlan} plan */
const whoOf = (plan) => { const n = new Set(plan.days.map(d => d.memberName)); return n.size === 1 ? [...n][0] : ''; };

/**
 * What an Undo says it did: the one day and what it shows again, or how many days, each in a list.
 * @param {UndoPlan} plan @param {(d: UndoDay) => string} was what the day showed just before @param {(d: UndoDay) => string} now
 * @returns {{ said: string, lines: string[] }}
 */
export function undoneWords(plan, was, now) {
    const who = whoOf(plan), forWho = who ? ` for ${who}` : '';
    if (plan.days.length === 1) {
        const [d] = plan.days;
        return { said: `✓ Undone: ${formatDisplay(d.date)} shows ${dayWords(now(d)).replace('–', '\u2060–\u2060')} again${forWho}`, lines: [] };   // a time never breaks over two lines
    }
    return { said: `✓ Undone: ${plan.days.length} days put back${forWho}`,
        lines: plan.days.map(d => `${who ? '' : `${d.memberName}, `}${formatDisplay(d.date)} — ${was(d) === now(d) ? dayWords(now(d)) : changeWords(was(d), now(d))}`.replace(/→ /g, '→\u00a0')) };
}

const changedLine = (/** @type {string[]} */ dates) => asksReload(`${dates.length ? namedDays(dates) : 'One of those days'} ${dates.length === 1 || !dates.length ? 'has' : 'have'} been changed since, so nothing was undone. Reload the page to see the latest.`);

/** Why an Undo did not happen, and whether pressing it again could help. @param {unknown} err @returns {{ line: string, again: boolean }} */
export function undoFailure(err) {
    const { line, code } = /** @type {{ line?: string, code?: string }} */ (err ?? {});
    if (typeof line === 'string') return { line: `⚠ ${line}`, again: code !== DELETE_REFUSED };
    if (code === 'unavailable') return { line: '⚠ You appear to be offline — reconnect and try again.', again: true };   // never “nothing was undone”: a lost answer may have landed, and a second press then finds it done
    const unsure = unconfirmedWriteLine(err, 'this undo', 'Saved Changes');
    return unsure ? { line: `⚠ ${unsure}`, again: false } : { line: `⚠ Couldn’t undo — ${failureAdvice(err)}`, again: true };
}

/**
 * The page's one Undo.
 * @param {{ doc: Document, members: any[], getOverrides: () => any[], by: () => string,
 *           send: (write: () => Promise<any>) => Promise<any>, afterWrite: () => void, syncWeek: (rows: any[]) => string[],
 *           mayImport: () => boolean, toast: (msg: string, act?: HTMLElement|null) => void }} deps
 *   `send`: alone, with the claim retry and the slow-save line; `afterWrite`: redraws everything the records feed;
 *   `toast`: the message at the foot of the page, with a button in it
 * @returns {{ offer: (line: HTMLElement|null, landed: Landed|undefined, said: string) => void, withdraw: () => void }}
 */
export function createUndo({ doc: page, members, getOverrides, by, send, afterWrite, syncWeek, mayImport, toast }) {
    /** What is on offer now. @type {{ line: HTMLElement, plan: UndoPlan, said: string, buttons: HTMLButtonElement[] }|null} */
    let offered = null;

    const idleClass = (/** @type {HTMLElement} */ line) => (line.classList.contains('list-feedback') ? 'list-feedback' : 'feedback');

    /** @param {string} memberName @param {string} date */
    const shows = (memberName, date) => {
        const member = members.find(m => m.name === memberName);
        return member ? shownValue(dayShown(member, parseISODate(date), winnersByDate(getOverrides(), memberName).get(date) ?? null)) : '';
    };

    const inSight = (/** @type {HTMLElement} */ el) => { const r = el.getBoundingClientRect?.(), h = page.defaultView?.innerHeight ?? 0; return !!r && r.top >= 0 && r.bottom <= h; };

    /** Take the offer down. A line that was only waiting for it fades as it would have. */
    function withdraw() {
        const was = offered;
        offered = null;
        if (!was) return;
        was.buttons.forEach(b => b.remove());
        was.line.classList.remove('has-undo');
        if (!was.line.querySelector('.save-receipt')) fadeFeedback(was.line, idleClass(was.line), 6000);
    }

    /** @param {UndoPlan} plan @param {string} className */
    function button(plan, className) {
        const b = page.createElement('button');
        b.type = 'button';
        b.className = className;
        b.textContent = 'Undo';
        b.setAttribute('aria-label', plan.days.length === 1 ? 'Undo this change' : `Undo these ${plan.days.length} changes`);
        const from = performance.now();
        b.addEventListener('click', () => { if (performance.now() - from >= SETTLE_MS) press(b); });
        return b;
    }

    /** @param {HTMLElement|null} line the line that has just said what was saved @param {Landed|undefined} landed
     *  @param {string} said its headline, for the foot of the page */
    function offer(line, landed, said) {
        withdraw();
        const plan = landed ? undoPlan(landed, mayImport()) : null;
        if (!line || !plan) return;
        holdFeedback(line);   // a button never fades from under a finger
        const words = page.createElement('div');
        words.append(...[...line.childNodes].filter(n => !(/** @type {Element} */ (n).classList?.contains('save-receipt'))));
        const inLine = button(plan, 'btn-action btn-secondary btn-small');
        line.prepend(words, inLine);
        line.classList.add('has-undo');
        offered = { line, plan, said, buttons: [inLine] };
        if (inSight(line)) return;
        // Saved from the bar at the foot, the line is below the screen: the same button beside the passing message, for a
        // thumb. A keyboard or a screen reader has the line's, which does not pass.
        const atFoot = button(plan, 'toast-act');
        atFoot.tabIndex = -1;
        atFoot.setAttribute('aria-hidden', 'true');
        offered.buttons.push(atFoot);
        toast(said, atFoot);
    }

    /** @param {HTMLElement} line @param {'success'|'error'} kind @param {string} text @param {string[]} [lines] */
    function say(line, kind, text, lines = []) {
        holdFeedback(line);
        line.className = `${idleClass(line)} ${kind}`;
        setStatus(line, text);
        offerReload(line);
        if (!lines.length) return;
        const fold = page.createElement('details'), summary = page.createElement('summary');
        fold.className = 'save-receipt fold';
        summary.textContent = 'What changed, day by day';
        fold.append(summary, receiptListNode(page, lines));
        line.append(fold);
    }

    /** @param {UndoPlan} plan */
    async function putBack(plan) {
        const name = by(), on = new Map(plan.days.map(d => [`${d.memberName}|${d.date}`, d]));
        const own = (/** @type {UndoDay['now']} */ now) => now && { ...now, changedBy: name };
        const removed = plan.days.filter(d => !d.was).map(d => own(d.now));
        /** @type {any[]} */ let docs = [];
        await send(() => commitChecked((w) => {
            docs = [];   // the check and a re-run each call this again
            removed.forEach(r => w.delete(doc(db, COLLECTIONS.overrides, r.id)));
            for (const { was, memberName, date } of plan.days) {
                if (!was) continue;
                const id = isRosterImport(was) ? was.id : manualOverrideId(memberName, date);
                const fields = { memberName, date, type: was.type, value: was.value, source: was.source ?? 'manual', changedBy: name,
                    replacedType: was.replacedType ?? null, leaveYear: was.leaveYear ?? null };
                w.set(doc(db, COLLECTIONS.overrides, id), buildOverrideWrite(fields, serverTimestamp()));
                docs.push(buildOverrideCacheRecord(id, fields, new Date()));
            }
        }, { shownFor: (m, d) => own(on.get(`${m}|${d}`)?.now), removed, line: changedLine, holdOffline: false }));
        return { docs, gone: removed };
    }

    /** @param {HTMLButtonElement} pressed */
    async function press(pressed) {
        const now = offered;
        if (!now || pressed.disabled) return;
        const { line, plan, said, buttons } = now;
        const hadFocus = page.activeElement === pressed;
        buttons.forEach(b => { b.disabled = true; b.textContent = 'Undoing…'; });
        try {
            const before = new Map(plan.days.map(d => [d, shows(d.memberName, d.date)]));
            const { docs, gone } = await putBack(plan);
            /** @type {string[]} */ const cleared = [];
            const drawn = landWrite(docs, gone.map(r => r.id), () => { cleared.push(...syncWeek([...docs, ...gone])); afterWrite(); });
            const done = undoneWords(plan, d => before.get(d) ?? '', d => shows(d.memberName, d.date));
            const text = withClearedDays(done.said, [...new Set(cleared)].sort());
            say(line, 'success', text, done.lines);
            if (!done.lines.length && !cleared.length) fadeFeedback(line, idleClass(line), 7000);
            toast(done.said);
            await drawn;
        } catch (err) {
            console.error('[Admin] Undo failed:', err);
            const { line: why, again } = undoFailure(err);
            withdraw();
            say(line, 'error', why);
            toast('');
            if (again) {   // the days are as they were left, so the same Undo still stands
                const b = button(plan, 'btn-action btn-secondary btn-small'), words = page.createElement('div');
                words.append(...line.childNodes);
                line.append(words, b);
                line.classList.add('has-undo');
                offered = { line, plan, said, buttons: [b] };
            }
            line.scrollIntoView?.({ block: 'nearest', behavior: scrollMotion() });
        }
        if (hadFocus) (line.querySelector('button') ?? line).focus({ preventScroll: true });
    }

    return { offer, withdraw };
}
