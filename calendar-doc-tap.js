// @ts-check
/**
 * calendar-doc-tap.js — ONE TAP ON A DOCUMENT, from its link to the viewer that answers it: the Daily Huddle, the Weekly Retail Circular and
 * the Marylebone Newsletter alike.
 *
 * Owns: hearing the tap (a `#huddle`, `#circular` or `#newsletter` address, as a notification or the ☰ menu leaves it), what a tap is told while
 * the documents are shut, holding it until they open, carrying it across the sign-in's reload, and giving it up.
 * Does NOT own: what a viewer draws, reads or says once they are open (calendar-huddle-viewer.js, calendar-doc-viewer.js), the gate itself
 * (calendar-doc-access.js), or the words (doc-viewer-common.js).
 *
 * WHY ONE. Each viewer kept its own copy of this, and a fault put right in one stayed in the other: with no signal the Circular asked a
 * signed-in member to sign in while the Huddle said "Loading…" for ever, and the first repair reached only one of them (1 Jan 2027).
 *
 * ── THE RULES ──
 * 1. SHUT, A TAP READS NOTHING AND IS ANSWERED. Refused: "Sign in to read the …". Not answered yet: "Your roster hasn’t opened yet", never a sign-in
 *    (CALENDAR_DATA.md 11) nor a "Loading…" with no end; unless the reader has gone to the sign-in card themselves. NO ANSWER is never timed out.
 * 2. THE GRANT FINISHES IT, however long that took.
 * 3. CLOSED WHILE IT SAID "NOT YET", A TAP IS GIVEN UP: the grant must not open a document over what they went back to. CLOSED WHILE IT SAID
 *    "SIGN IN", IT IS KEPT: closing that message is how the sign-in form is reached.
 * 4. A LOCK over a document on screen, or on its way, holds it again, as a tap refused.
 * 5. A CARRIED TAP IS FOR THE SIGN-IN'S RELOAD ALONE (`finishSignIn`, calendar-access.js). `pagehide` cannot tell that reload from a manual one,
 *    but the next load can: after a sign-in it is granted. Refused, it is dropped without a word.
 * 6. A NEWER TAP REPLACES AN OLDER ONE in the same viewer. A tap is not a Back press, and leaves no entry behind it (`consumeHashEntry`).
 */

import { registerPopInterceptor } from './overlay.js';
import { lockCardId } from './calendar-lock-slot.js';
import { takeCarriedTap, carryTapAcrossUnload, consumeHashEntry } from './doc-viewer-common.js';
import { startDocTiming, NO_DOC_TIMING } from './perf-reporter.js';
import { getSession } from './session.js';

/** @typedef {import('./perf-reporter.js').DocTiming} DocTiming */
/** @typedef {{ has: () => boolean, onChange: (fn: (open: boolean) => void) => (() => void) }} DocAccess */
/**
 * @typedef {{ counted: boolean, onPage: boolean, timing: DocTiming }} TapOpen
 *   counted — its open has been counted already, before a lock or a reload; onPage — made on the page as it stands, so it is owed an answer on screen
 *   now; timing — its App Speed timing, settled by the viewer (perf-reporter.js → `startDocTiming`)
 */
/**
 * @typedef {object} TapViewer
 * @property {(doc: string, tap: TapOpen) => void} open  the documents are open: read it and show it
 * @property {(doc: string, why: 'locked'|'waiting') => void} say  put up the message, over whatever the viewer shows
 * @property {() => ({ doc: string, counted: boolean, up: boolean }|null)} showing  the document on screen or on its way, read or asked for under
 *   access; `up` — is the viewer on screen?
 * @property {() => void} [shut]  a lock: stop what is running and drop what was read. Called before `say`
 * @property {() => void} [opened]  the grant: start what runs while the documents are open. Called after `open`
 */

/**
 * Follow the taps on `docs`, for one viewer. Call once; the tap the page loaded on, or the last load carried here, is taken at once.
 * @param {object} o
 * @param {string[]} o.docs  the documents this viewer opens: each one's address, without its #
 * @param {string} o.heldKey  the viewer's own sessionStorage key for a carried tap
 * @param {DocAccess} o.docAccess  THE DOCUMENT GATE (calendar-doc-access.js, CALENDAR_DATA.md 15)
 * @param {Promise<any>} o.accessDecided  settles at the Calendar's first ANSWER on access, a grant or a refusal; no answer never settles it
 * @param {boolean} [o.quietFromLoad]  a tap that opened the app says nothing until there is an answer: the page opening behind it is
 *   the wait, and the no-connection card is the message
 * @param {TapViewer} o.viewer
 * @returns {{ closed: () => void, again: (doc: string, counted?: boolean) => void }} `closed` — the reader closed the viewer; `again` — its Try again, a
 *   tap like any other but for a count already made
 */
export function followDocTaps({ docs, heldKey, docAccess, accessDecided, quietFromLoad = false, viewer }) {
    /**
     * The tap waiting for the documents to open. `said` is the message it was answered with, if any.
     * @type {{ doc: string, fromLoad: boolean, counted: boolean, carried: boolean, said: 'locked'|'waiting'|null, timing: DocTiming|null }|null}
     */
    let _held = null;
    /** The timing of the tap the viewer has. */
    let _timing = NO_DOC_TIMING;
    let _decided = false;

    const _hashDoc = () => { const doc = window.location.hash.slice(1); return docs.includes(doc) ? doc : null; };
    const _startTiming = (/** @type {string} */ doc, /** @type {boolean} */ fromLoad) => startDocTiming(doc, getSession()?.name ?? null, { fromLoad });

    /** @param {string} doc @param {{ fromLoad?: boolean, counted?: boolean, onPage?: boolean, timing?: DocTiming|null }} [o] */
    function _open(doc, { fromLoad = false, counted = false, onPage = false, timing = null } = {}) {
        _held = null;
        _timing = timing ?? _startTiming(doc, fromLoad);
        viewer.open(doc, { counted, onPage, timing: _timing });
    }
    /** @param {NonNullable<typeof _held>} held @param {'locked'|'waiting'} why */
    function _say(held, why) {
        held.timing?.cancel(); held.timing = null;   // a sign-in, or no signal, is not the document being slow
        held.said = why;
        viewer.say(held.doc, why);
    }
    /** A tap, made on the page or the one that opened it. @param {string} doc @param {boolean} fromLoad @param {boolean} [counted] */
    function _tap(doc, fromLoad, counted = false) {
        _timing.cancel(); _held?.timing?.cancel();
        if (docAccess.has()) { _open(doc, { fromLoad, counted, onPage: !fromLoad }); return; }
        _held = { doc, fromLoad, counted, carried: false, said: null, timing: null };
        if (_decided || lockCardId() === 'calendarLock') _say(_held, 'locked');
        else if (fromLoad && quietFromLoad) _held.timing = _startTiming(doc, true);
        else _say(_held, 'waiting');
    }

    docAccess.onChange((open) => {
        if (open) {
            const held = _held;
            if (held) _open(held.doc, held);
            viewer.opened?.();
            return;
        }
        const on = viewer.showing();
        viewer.shut?.();
        if (!on) return;
        _timing.cancel();
        _held = { doc: on.doc, fromLoad: false, counted: on.counted, carried: false, said: null, timing: null };
        if (on.up) _say(_held, 'locked');
    });

    // A TAP THE LOCK HELD SURVIVES A RELOAD: a sign-in on a Calendar granted before reloads the page (`finishSignIn`), and the address was consumed at
    // the tap. So it is written down as the page unloads, and taken back below.
    carryTapAcrossUnload(heldKey, () => (_held ? `${_held.doc}${_held.counted ? ':counted' : ''}` : null));

    // A hash navigation fires `popstate` before `hashchange`, and overlay.js reads every popstate as Android Back, so a tap would close whatever was
    // open. Claimed here, it closes nothing.
    registerPopInterceptor(() => _hashDoc() !== null);
    window.addEventListener('hashchange', () => {
        const doc = _hashDoc();
        if (doc) consumeHashEntry(() => _tap(doc, false));
    });

    let record = takeCarriedTap(heldKey) ?? '';
    // @removeAfter 2027-02-02 this line — how the Huddle's viewer wrote one until v31.91: the sign-in's reload can be the one that brings this version
    if (record === '1' || record === '0') record = record === '1' ? 'huddle' : 'huddle:counted';
    const [carried, counted] = record.split(':');
    const cold = _hashDoc();
    if (cold) {
        // The page's own entry: rewritten in place, so a manual reload or Back never opens the viewer again.
        history.replaceState(null, '', window.location.pathname + window.location.search);
        _tap(cold, true);
    } else if (docs.includes(carried)) {
        if (docAccess.has()) _open(carried, { counted: !!counted });
        else _held = { doc: carried, fromLoad: false, counted: !!counted, carried: true, said: null, timing: null };
    }

    Promise.resolve(accessDecided).catch(() => {}).then(() => {
        _decided = true;
        if (!_held) return;   // nothing waiting, or the grant has it
        if (_held.carried) { _held = null; return; }
        if (_held.said !== 'locked') _say(_held, 'locked');
    });

    return { again: (doc, counted) => _tap(doc, false, counted), closed: () => { _timing.closed(); if (_held?.said === 'waiting') _held = null; } };
}
