// @ts-check
/**
 * link-designer-generator-targets.js — the NUMBERS the generator will run against, where they came from, and what is
 * allowed to replace them.
 *
 * It answers one question the card keeps asking — *are these numbers the default, today's roster, this design's own
 * memory, or a colleague's saved setup, and have they been changed since?* Four states with no dirty flag between them,
 * because the table is written to localStorage on every keystroke and so is always "saved".
 *
 * THE FOUR RULES THAT ARE EASY TO UNDO, each the fix to a reported defect:
 *
 * 1. **`genOriginTable` is a DEEP copy, taken on every load.** The table is edited in place, so an aliased snapshot
 *    compares equal to itself for ever and every destructive button goes silent. Whether the table still IS a setup is
 *    asked of the setup as the picker holds it NOW: one its owner has since overwritten no longer matches a table
 *    nobody here touched.
 *
 * 2. **An ordinary edit drops the set NAME and keeps its ID.** `setName` defaults to `''` because every keystroke
 *    reaches `saveGenTargets` without one — else the note goes on claiming the numbers are still that designer's set.
 *    `setId` defaults to the setup the table came from: clearing it made the SECOND keystroke after Use setup read as
 *    though no setup had been loaded.
 *
 * 3. **`loadGenTargets` accepts TWO stored shapes and stamps its own.** Demanding only the newer `spareLines` would
 *    silently discard every older table in favour of a plausible default. The version stamp retires an old default
 *    without touching anything a designer edited.
 *
 * 4. **`activeDesignId` arrives as a GETTER; the identity does not.** The design id is reassigned after this panel is
 *    built (new design, load, delete), so a captured copy keys every design's targets to `'unsaved'` and they silently
 *    share one table — a mutation proves it. `currentUser`/`isAdmin` are fixed before the access gate lets `init()`
 *    run, so they are VALUES.
 *
 * The RULES it renders live elsewhere: `link-designer-target-sets.js` (what a set is, who may overwrite one),
 * `link-designer-target-sets-store.js` (the Firestore half and its conflict window), `link-designer-target-hours.js`
 * (the verdict), `link-designer-default-targets.js` and `link-designer-seed.js` (the two reset tables). This module
 * owns only which is on screen, and what happens when one replaces another.
 *
 * The **Build the link** press is `link-designer-build-button.js` (the coordinator's `applyBuilt` writes the patterns,
 * or opens them as a new unsaved design, marks the design dirty and redraws); it reads the table through `getTable()`.
 */

import { enhanceSelect } from './select-sheet.js';
import { APP_VERSION } from './roster-data.js';
import { escapeHtml } from './html-utils.js';
import { db, doc, addDoc, collection, getDocs, serverTimestamp, runTransaction, COLLECTIONS, writeWithClaimRetry } from './firebase-client.js';
import { withSlowSaveNotice } from './slow-save.js';
import { confirmDialog, promptDialog, createLightbox } from './overlay.js';
import { lsGet, lsSet } from './ls.js';
import { ROTATING_LINES, normaliseCustomShift, DAY_CLASS_NAME } from './link-designer-design.js';
import { buildRosterTargets } from './link-designer-seed.js';
import { buildDefaultTargets, sameTargetTable, isSupersededMemory } from './link-designer-default-targets.js';
import { assessTargetHours, targetHoursLines, targetProvenanceNote } from './link-designer-target-hours.js';
import { targetSetPayload, describeSetState, describeSetList, MAX_SET_NAME, SPARE_WEEKS_CAP, targetSetProblem, isSetupShiftTime } from './link-designer-target-sets.js';
import { unconfirmedWriteLine } from './claim-retry.js';
import { createTargetSetStore } from './link-designer-target-sets-store.js';
import { isOfflineFailure } from './link-designer-design-store.js';
import { checkName } from './link-designer-design-naming.js';

/** What a Custom… prompt ASKS — one sentence for both prompts, the grid's (link-designer-app.js) and this table's. */
export const CUSTOM_SHIFT_PROMPT = 'Type the shift as start–finish in 24-hour time, for example 06:00-14:00. It must start between 04:00 and 20:59 and finish the same day.';

/**
 * What a Custom… prompt says when `normaliseCustomShift` refuses what was typed (this table's and the grid's). It names
 * all three of the rule's conditions rather than work out which failed, which would copy its arithmetic.
 * @param {string} raw  what was typed, shown back as typed
 */
export function customShiftRefusal(raw) {
    return `“${String(raw ?? '').trim()}” wasn’t used — write a shift as its start and finish in 24-hour time, like 06:00-14:00. `
        + 'It has to start between 04:00 and 20:59 and finish later the same day.';
}

/**
 * Build the generator's target-table panel and wire it to the card. `getActiveDesignId` is a function because the id
 * MOVES (rule 4); `currentUser` and `isAdmin` are values because they do not.
 * @param {{
 *   getActiveDesignId: () => string|null|undefined,
 *   currentUser: string|null,
 *   isAdmin: boolean,
 *   sessionReady: Promise<any>,
 *   buildShiftOptions: (currentVal: string, includeRdSpare?: boolean) => string,
 *   defaultSlotTime: string,
 * }} deps
 */
export function createTargetPanel(deps) {
    const { getActiveDesignId, currentUser, isAdmin, sessionReady,
            buildShiftOptions, defaultSlotTime } = deps;

    const TOTAL_POS = ROTATING_LINES;
    /** @type {Array<any>} */
    let genSlots = [];
    let genSpareLines = 0;      // whole LINES that are spare weeks — not a per-day count
    /** The refusal a Custom… time last wrote on the card's error line, so an accepted one clears only that. */
    let _customRefusal = '';

    /** What a row's count boxes and its ✕ are CALLED — the row's own time, so a changed time renames them. */
    const _countName = (/** @type {string} */ cls, /** @type {string} */ time) => `${DAY_CLASS_NAME[cls]} target for ${time}`;
    const _removeName = (/** @type {string} */ time) => `Remove ${time} row`;

    function renderGenTable() {
        const tbody = document.getElementById('genSlotRows');
        if (!tbody) return;
        // WHICH DAY'S BLOCK a row belongs to — the FIRST day class it staffs, not the whole set: a row shared by
        // weekday and Saturday would read as neither and fragment the runs. A shared row belongs to the first block it
        // appears in, which is also where it is listed.
        const _primary = (/** @type {any} */ sl) =>
            ['weekday', 'sat', 'sun'].find(c => (sl[c] ?? 0) > 0) ?? '';
        // A rule is drawn where a real block BEGINS — a run of at least two rows; a table of all-different rows would
        // otherwise rule every row, and one run takes none.
        //
        // The run ABOVE is deliberately not consulted: requiring both sides to be substantial suppressed the one rule
        // the default table needs, because the row above its Sunday block is a singleton (Saturday's fourth closer).
        // Where the next block starts is the reader's question.
        const _runs = genSlots.map(_primary);
        const _runLen = (/** @type {number} */ at) => {
            let a = at, b = at;
            while (a > 0 && _runs[a - 1] === _runs[at]) a--;
            while (b < _runs.length - 1 && _runs[b + 1] === _runs[at]) b++;
            return b - a + 1;
        };
        let prevSig = '';
        tbody.innerHTML = genSlots.map((slot, i) => {
            const sig = _primary(slot);
            const newBlock = i > 0 && sig !== prevSig && !!sig && !!prevSig && _runLen(i) >= 2;
            prevSig = sig;
            return `<tr data-slot="${i}"${newBlock ? ' class="gen-slot-newblock"' : ''}>` +
            `<td class="gen-td-time"><select class="gen-select gen-slot-time" data-slot="${i}" ` +
            `aria-label="Shift time for row ${i + 1}">${buildShiftOptions(slot.time)}</select></td>` +
            // `inputmode="numeric"` beside `type="number"`: on an iPhone a number box alone opens the
            // numbers-AND-punctuation keyboard; this is the digit pad. The type stays for min/max and value semantics.
            // link-designer.css → "NO NATIVE SPINNER".
            ['weekday', 'sat', 'sun'].map(cls =>
                `<td><input type="number" inputmode="numeric" class="gen-input gen-slot-count${
                    (/** @type {Record<string, any>} */ (slot))[cls] > 0 ? '' : ' is-zero'}" min="0" max="${TOTAL_POS}" ` +
                `value="${(/** @type {Record<string, any>} */ (slot))[cls]}" data-slot="${i}" data-class="${cls}" ` +
                `aria-label="${escapeHtml(_countName(cls, slot.time))}"></td>`
            ).join('') +
            `<td class="gen-td-remove"><button class="gen-remove-btn" data-slot="${i}" type="button" ` +
            `aria-label="${escapeHtml(_removeName(slot.time))}">✕</button></td>` +
            `</tr>`;
        }).join('');
        updateGenTotals();
    }

    function updateGenTotals() {
        // The spare LINES cannot carry a timed duty, so they are part of every day's total.
        const tot = /** @type {Record<string, any>} */ ({ weekday: genSpareLines, sat: genSpareLines, sun: genSpareLines });
        for (const s of genSlots) {
            tot.weekday += s.weekday; tot.sat += s.sat; tot.sun += s.sun;
        }
        for (const [cls, id] of [['weekday', 'genTotWeekday'], ['sat', 'genTotSat'], ['sun', 'genTotSun']]) {
            const el = document.getElementById(id);
            if (!el) continue;
            el.textContent = `${tot[cls]} / ${TOTAL_POS}`;
            el.classList.toggle('gen-total-over', tot[cls] > TOTAL_POS);
        }
        _updateGenHours();
        _updateMemoryNote();
        // The sets row says whether the table still matches its set, so it is refreshed by the funnel every edit passes
        // through — via a hook, because `refreshSetControls` lives inside initGenerator.
        _onTargetTableChanged();
        return tot;
    }

    /** Write the target-table verdict into the card. The RULE and the WORDS are
     *  `link-designer-target-hours.js`; this only puts them on screen. */
    function _updateGenHours() {
        const valEl = document.getElementById('genHoursValue');
        const noteEl = document.getElementById('genHoursNote');
        if (!valEl || !noteEl) return;
        const { value, tone, note } = targetHoursLines(
            assessTargetHours(genSlots, { spareLines: genSpareLines, totalLines: TOTAL_POS }));
        valEl.textContent = value;
        valEl.className = tone === 'none' ? '' : tone === 'ok' ? 'gen-hours-ok' : 'gen-hours-off';
        noteEl.textContent = note;
    }

    // ── Generator targets: remembered per design ──────────────────────────────────────
    // The INPUTS that produced a design are kept, or a designer who tuned the targets loses that work on reload and
    // cannot answer "what targets produced this design?". localStorage, not the design doc: its keys are pinned by a
    // `hasOnly` list in firestore.rules (a new field needs a rules deploy first), and these are one designer's working
    // notes, not shared truth.
    const GEN_KEY_PREFIX = 'myb_links_gen_';
    // One key per design AND per built-in proposal (the coordinator passes the proposal's id while one is open): every
    // proposal shared the `unsaved` key, so tuning one proposal's table changed the next one's, and a new design's.
    const _genTargetsKey = () => GEN_KEY_PREFIX + (getActiveDesignId() || 'unsaved');

    // Whether the table ON SCREEN came from this device's memory and is untouched this visit. Drives the provenance
    // note: a remembered table that differs from the current default otherwise looks exactly like "the new default is
    // wrong". Any edit or reset clears it.
    let genFromMemory = false;
    /** The saved set this table was last loaded from, if any — the note NAMES it. */
    let genFromSetName = '';
    /** The set id the table came from, so the sets row can say whether it still matches. */
    let genFromSetId = '';
    /**
     * The table AS IT ARRIVED — a deep copy taken on every load (a set, the default, the seed, this device's memory).
     * Everything destructive compares against it, so a mis-tap on Load cannot throw away an afternoon's tuning without
     * asking, and the sets row can tell "this IS Set A" from "this started as Set A and is now mine". The table has no
     * dirty flag of its own (it is always "saved").
     * @type {{slots: Array<any>, spareLines: number}|null}
     */
    let genOriginTable = null;
    /** Set by initGenerator so the module-scope table edits can refresh the sets row. */
    let _onTargetTableChanged = () => {};

    /** A frozen-enough copy for comparison — the table is edited in place, so this must not alias. */
    const _copyTable = () => ({
        slots: genSlots.map((/** @type {import('./link-designer-target-hours.js').TargetSlot} */ sl) => ({ ...sl })), spareLines: genSpareLines,
    });
    /**
     * The table is now the setup a save just wrote — AS SENT, not as it stands when the write lands. The table
     * stays editable while a save is out; copying it at the landing would mark an edit made meanwhile as saved, so
     * "changed since" goes quiet over numbers nobody had saved. Edited meanwhile, it keeps the
     * setup's id and drops its name, as any edit does (header rule 2).
     * AND OF THE DESIGN IT WAS SENT FROM: nothing holds the picker while a save is out, so the table on screen at the
     * landing can be ANOTHER design's. Stamping that one would give it a setup it never loaded, restamp its default as
     * `edited`, and make its row say "you have changed the table since loading it" — the
     * premise for pushing an unrelated design's numbers over a shared setup. So a landing on another key touches
     * nothing on screen; the sending design's stored table is stamped instead, and only if it is still what was sent.
     * @param {{ slots: any[], spareLines: any }} sent  `_copyTable()` taken just before the write
     * @param {string} key  `_genTargetsKey()` taken with `sent`
     * @param {string} name @param {string} id
     */
    const _savedAs = (sent, key, name, id) => {
        if (_genTargetsKey() !== key) {
            try {
                const v = JSON.parse(lsGet(key) || 'null');
                if (v && Array.isArray(v.slots) && sameTargetTable({ slots: v.slots, spareLines: v.spareLines }, sent)) {
                    lsSet(key, JSON.stringify({ ...v, source: 'edited', ver: APP_VERSION, setName: name, setId: id }));
                }
            } catch { /* quota / private mode, or an unreadable memory — the row is merely less informed */ }
            return;
        }
        const editedSince = !sameTargetTable({ slots: genSlots, spareLines: genSpareLines }, sent);
        saveGenTargets('edited', editedSince ? '' : name, id);
        genOriginTable = sent;
    };
    /** Has the table been changed since it was loaded? */
    const _tableChanged = () =>
        !!genOriginTable && !sameTargetTable({ slots: genSlots, spareLines: genSpareLines }, genOriginTable);

    function _updateMemoryNote() {
        const el = document.getElementById('genMemoryNote');
        if (!el) return;
        const note = targetProvenanceNote({
            fromMemory: genFromMemory,
            differsFromDefault: !sameTargetTable(
                { slots: genSlots, spareLines: genSpareLines }, buildDefaultTargets()),
            setName: genFromSetName,
        });
        el.hidden = !note;
        if (note) el.textContent = note;
    }

    /** Persist the current target table for the active design. Silent — losing it is a nuisance,
     *  never a failure worth interrupting a designer for. */
    function saveGenTargets(source = 'edited', setName = '', setId = genFromSetId) {
        genFromMemory = false;
        // Both defaults are load-bearing (header rule 2): an ordinary edit passes neither, so the NAME drops and the ID
        // stays. A caller that means "no longer from a setup" passes '' for both.
        genFromSetName = setName;
        genFromSetId   = setId;
        _updateMemoryNote();
        // STAMPED with who wrote it and under which app version: content comparison can only recognise the seed and the
        // CURRENT default, so an intermediate default would be kept for ever. A default written under a version no
        // longer current is retired. `source: 'edited'` is the safe default — anything undeclared is treated as
        // somebody's work and kept forever.
        try {
            lsSet(_genTargetsKey(), JSON.stringify({
                slots: genSlots, spareLines: genSpareLines, source, ver: APP_VERSION, setName, setId,
            }));
        } catch { /* quota / private mode — the default remains the fallback */ }
    }

    /**
     * Read back a stored target table, VALIDATED: localStorage can hold anything, and a malformed slot would reach
     * generatePatterns and produce a silently wrong link. Anything failing the shape check gives way to the default
     * table.
     */
    function loadGenTargets() {
        let raw;
        try { raw = lsGet(_genTargetsKey()); } catch { return null; }
        if (!raw) return null;
        try {
            const v = JSON.parse(raw);
            const int = (/** @type {any} */ n) => Number.isInteger(n) && n >= 0;
            const okCounts = (/** @type {any} */ o) => !!o && int(o.weekday) && int(o.sat) && int(o.sun);
            if (!v || !Array.isArray(v.slots)) return null;
            // TWO accepted shapes, and both must stay accepted: the old per-day `spare` object and the newer single
            // `spareLines` count. Rejecting either loses the designer's tuning silently, because the fallback is a
            // perfectly plausible default table. Reject only what is neither.
            const legacy = okCounts(v.spare);
            if (!int(v.spareLines) && !legacy) return null;
            // A time is held to what a setup may hold (`isSetupShiftTime`), not merely to being a string: a night or
            // wrapping time reads without complaint in the generator, and "no night time is offered anywhere".
            if (!v.slots.every((/** @type {any} */ sl) => sl && isSetupShiftTime(sl.time) && okCounts(sl))) return null;
            // A remembered table the app stored ON ITS OWN must not outlive a changed default. TWO routes, because they
            // catch different devices:
            //
            //   · STAMPED — written as the DEFAULT under a version that is no longer current: retired, whoever's device
            //   it is on. ONLY `default`: a `seed` table is one a designer chose ("copy staffing from today's roster"),
            //   and retiring it on every release threw that choice away.
            //   · CONTENT — for tables written before stamping: equal to the roster seed or to the current default.
            //
            // Neither can touch an edited table: an edit stamps `source: 'edited'`, and an unstamped edited table
            // matches neither comparison.
            const stamped = typeof v.source === 'string' && typeof v.ver === 'string';
            const staleDefault = stamped && v.source === 'default' && v.ver !== APP_VERSION;
            if (int(v.spareLines) && (staleDefault
                || (!stamped && isSupersededMemory({ slots: v.slots, spareLines: v.spareLines }, buildRosterTargets())))) {
                try { lsSet(_genTargetsKey(), ''); } catch { /* best-effort */ }
                return null;
            }
            return {
                slots: v.slots.map((/** @type {any} */ sl) => ({ time: sl.time, weekday: sl.weekday, sat: sl.sat, sun: sl.sun })),
                setName: typeof v.setName === 'string' ? v.setName : '',
                setId:   typeof v.setId === 'string' ? v.setId : '',
                spareLines: int(v.spareLines) ? v.spareLines : null,
                spare: legacy ? { weekday: v.spare.weekday, sat: v.spare.sat, sun: v.spare.sun } : null,
            };
        } catch { return null; }
    }

    /** Put a target table on screen (state + the cover-weeks box + the rows). */
    function applyGenTargets(/** @type {any} */ t) {
        genSlots = t.slots;
        genFromSetName = typeof t.setName === 'string' ? t.setName : '';
        genFromSetId   = typeof t.setId === 'string' ? t.setId : '';
        // A legacy per-day `spare` object: read the LARGEST of the three as the line count, so the migration never
        // loses capacity (reading only `weekday` shrinks a design whose Saturday carried more).
        genSpareLines = Number.isInteger(t.spareLines)
            ? t.spareLines
            : Math.max(0, ...Object.values(/** @type {any} */ (t.spare) || {}).map(Number).filter(Number.isFinite));
        const set = (/** @type {string} */ id, /** @type {number} */ n) => {
            const el = /** @type {HTMLInputElement|null} */ (document.getElementById(id));
            if (el) el.value = String(n);
        };
        set('genSpareLines', genSpareLines);
        // AFTER the spare-line migration above: an origin snapshot taken first would differ from the table on screen,
        // so every load would look like an unsaved change.
        genOriginTable = _copyTable();
        renderGenTable();
    }

    /**
     * Show the active design's remembered targets, or the DEFAULT table when it has none. The default is not the roster
     * seed: `link-designer-default-targets.js` pays the contract exactly, so Build the link works on arrival instead of
     * meeting a refusal before anything is typed; the seed is one button away and answers a different question.
     */
    function refreshGenTargetsForDesign() {
        if (!document.getElementById('genSlotRows')) return;
        const remembered = loadGenTargets();
        genFromMemory = !!remembered;
        applyGenTargets(remembered ?? buildDefaultTargets());
    }

    (function initTargets() {
        const tbody = document.getElementById('genSlotRows');
        if (!tbody) return;

        // Remembered targets for whatever design ends up active, else the default table. loadDesigns
        // calls refreshGenTargetsForDesign() again once it knows which design that is.
        {
            const remembered = loadGenTargets();
            genFromMemory = !!remembered;
            applyGenTargets(remembered ?? buildDefaultTargets());
        }

        tbody.addEventListener('input', e => {
            const input = /** @type {HTMLInputElement|null} */ (/** @type {Element} */ (e.target).closest('.gen-slot-count'));
            if (!input) return;
            const slot = genSlots[+(input.dataset.slot ?? '')];
            if (!slot) return;
            const n = Math.max(0, parseInt(input.value, 10) || 0);
            (/** @type {Record<string, any>} */ (slot))[input.dataset.class ?? ''] = n;
            // Live, so a cell typed to 0 recedes as you type. The BLOCK rules are NOT recomputed here: re-rendering
            // under a keystroke would take focus out of the cell.
            input.classList.toggle('is-zero', n === 0);
            updateGenTotals();
            saveGenTargets();
        });

        // THE BOX SHOWS WHAT THE TABLE HOLDS once typing is over — otherwise -3 or 2.7 stands over a table holding 0 or
        // 2. Written back on `change`, never `input`, which would fight the typing.
        tbody.addEventListener('change', e => {
            const input = /** @type {HTMLInputElement|null} */ (/** @type {Element} */ (e.target).closest('.gen-slot-count'));
            const slot = input && genSlots[+(input.dataset.slot ?? '')];
            if (input && slot) input.value = String((/** @type {Record<string, any>} */ (slot))[input.dataset.class ?? '']);
        });

        tbody.addEventListener('change', async e => {
            const select = /** @type {HTMLSelectElement|null} */ (/** @type {Element} */ (e.target).closest('.gen-slot-time'));
            if (!select) return;
            const slot = genSlots[+(select.dataset.slot ?? '')];
            if (!slot) return;
            if (select.value === '__custom__') {
                const raw = await promptDialog({ title: 'Custom shift', message: CUSTOM_SHIFT_PROMPT, defaultValue: slot.time, placeholder: '09:30-17:30', confirmLabel: 'Set' });
                const typed = normaliseCustomShift(raw);
                // A REFUSED time says why, as the grid's Custom… does — else a refusal cannot be told from Cancel. The
                // sentence is `customShiftRefusal`'s; it goes on the card's error line, and an accepted time clears it.
                // Cancel stays silent.
                const errEl = document.getElementById('genError');
                if (typed) {
                    slot.time = typed; saveGenTargets();
                    if (errEl && errEl.textContent === _customRefusal) errEl.textContent = '';
                } else if (raw !== null && raw.trim() && errEl) {
                    _customRefusal = customShiftRefusal(raw);
                    errEl.textContent = _customRefusal;
                }
                // The redraw replaces the select the prompt handed focus back to: its replacement takes it.
                const hadFocus = document.activeElement === select;
                renderGenTable();
                if (hadFocus) /** @type {HTMLElement|null} */ (tbody.querySelector(`.gen-slot-time[data-slot="${select.dataset.slot}"]`))?.focus();
                return;
            }
            slot.time = select.value;
            // The rest of the row is NAMED by its time and is not redrawn here (that would take focus out of the select).
            for (const box of tbody.querySelectorAll(`.gen-slot-count[data-slot="${select.dataset.slot}"]`)) {
                box.setAttribute('aria-label', _countName(/** @type {HTMLElement} */ (box).dataset.class ?? '', slot.time));
            }
            tbody.querySelector(`.gen-remove-btn[data-slot="${select.dataset.slot}"]`)?.setAttribute('aria-label', _removeName(slot.time));
            // The hours row is derived from the TIMES, so it is recomputed here too, not only when a count changes —
            // else changing a duty from 8h to 9h left the contracted-hours figure (the one number this card exists to
            // show) silently stale, and green while the generator would refuse.
            updateGenTotals();
            saveGenTargets();
        });

        tbody.addEventListener('click', e => {
            const btn = /** @type {HTMLElement|null} */ (/** @type {Element} */ (e.target).closest('.gen-remove-btn'));
            if (!btn) return;
            const at = +(btn.dataset.slot ?? ''), hadFocus = document.activeElement === btn;
            genSlots.splice(at, 1);
            renderGenTable();
            // The pressed ✕ went with its row: focus goes to the next row's, or past the last one to Add.
            if (hadFocus) /** @type {HTMLElement|null} */ (tbody.querySelector(`.gen-remove-btn[data-slot="${at}"]`) ?? document.getElementById('genAddSlotBtn'))?.focus();
            saveGenTargets();
        });

        document.getElementById('genSpareLines')?.addEventListener('input', e => {
            const _el = /** @type {HTMLInputElement} */ (e.target);   // capped at the field's max AND the rules'
            genSpareLines = Math.min(Math.max(0, parseInt(_el.value, 10) || 0), Number(_el.max) || SPARE_WEEKS_CAP, SPARE_WEEKS_CAP);
            updateGenTotals();
            saveGenTargets();
        });
        // …and the capped figure goes back in the box when the typing ends (see the count boxes).
        document.getElementById('genSpareLines')?.addEventListener('change', e => {
            /** @type {HTMLInputElement} */ (e.target).value = String(genSpareLines);
        });

        document.getElementById('genAddSlotBtn')?.addEventListener('click', () => {
            genSlots.push({ time: defaultSlotTime, weekday: 1, sat: 0, sun: 0 });
            renderGenTable();
            saveGenTargets();
        });

        // The two resets answer different questions: the default is DESIGNED against the December 2026 service, the
        // seed is a MEASUREMENT of what is worked today. Either is an explicit "forget my tuning", so both persist over
        // it.
        const _resetTargets = (/** @type {{slots: any[], spareLines: number}} */ t, source = 'edited', setName = '', setId = '') => {
            ({ slots: genSlots, spareLines: genSpareLines } = t);
            saveGenTargets(source, setName, setId);
            /** @type {HTMLInputElement} */ (document.getElementById('genSpareLines')).value = String(genSpareLines);
            genOriginTable = _copyTable();
            renderGenTable();
            const errEl = document.getElementById('genError');
            if (errEl) errEl.textContent = '';
        };
        /**
         * Ask before replacing a table somebody has CHANGED: all three buttons overwrite it outright, and a mis-tap on
         * Load would discard an afternoon of tuning with no trace. It asks ONLY when the table differs from what was
         * loaded, so open-and-Load stays one press — a guard that fires when nothing is at stake is one people learn to
         * dismiss.
         */
        const _confirmDiscard = async (/** @type {string} */ what) => {
            if (!_tableChanged()) return true;
            return confirmDialog({
                title: 'Replace these shift times?',
                message: `You have changed the table since loading it. ${what} will replace it, and the changes are not kept anywhere.`,
                confirmLabel: 'Replace',
            });
        };
        document.getElementById('genDefaultBtn')?.addEventListener('click', async () => {
            if (await _confirmDiscard('The starting table')) _resetTargets(buildDefaultTargets(), 'default');
        });
        document.getElementById('genSeedBtn')?.addEventListener('click', async () => {
            if (await _confirmDiscard("Today's roster")) _resetTargets(buildRosterTargets(), 'seed');
        });

        // ── Saved sets ──────────────────────────────────────────────────────────────────
        //
        // Named snapshots of the target table, SHARED between designers (Firestore): loading copies a set into this
        // design's working table; keeping a changed version means saving a NEW set. Overwriting belongs to the creator
        // or the admin — `canOverwriteTargetSet` only decides what Save OFFERS; `firestore.rules` refuses, so drift
        // mis-labels a button without exposing anyone's set.
        const SETS_COL = collection(db, COLLECTIONS.linkTargetSets);
        const setStore = createTargetSetStore({
            db, doc, getDocs, runTransaction, writeWithClaimRetry,
            setsCol: SETS_COL, collectionPath: COLLECTIONS.linkTargetSets,
        });
        /** @type {Array<any>} */
        let targetSets = [];
        // WHETHER WE HAVE THE LIST is its own question: `targetSets` says what is in it, this says whether to believe
        // it. `describeSetList` turns the pair into what the picker may claim — an empty array must not speak for a
        // failed read.
        /** @type {'loading'|'ready'|'error'} */
        let setsStatus = 'loading';
        /**
         * True while a setup write is on its way: a write settles only on the server's acknowledgement, so on a poor
         * connection a second press could start a second write (two setups of one name). Every button that writes or
         * replaces the table is held until it settles, and the row says what it is doing.
         */
        let setWriteInFlight = false;
        /** The browser's own word that there is no connection — the design store's test too. */
        const _offline = () => typeof navigator !== 'undefined' && navigator.onLine === false;
        const _offlineLine = (/** @type {string} */ doing) =>
            `You're offline — ${doing} needs a connection. Try again once you're connected.`;
        const _setSelect = /** @type {HTMLSelectElement|null} */ (document.getElementById('genSetSelect'));
        // The app's own sheet, not the OS dropdown. These are shared between designers and
        // carry a state line each, so the list is read rather than merely set.
        enhanceSelect(_setSelect, { title: 'Saved staffing setups', placeholder: 'Choose a setup', createLightbox });
        const _setHint = document.getElementById('genSetHint');
        const _selectedSet = () => targetSets.find(t => t.id === _setSelect?.value) ?? null;

        function renderSetPicker(select = '') {
            if (!_setSelect) return;
            const keep = select || _setSelect.value;
            const list = describeSetList(setsStatus, targetSets);
            _setSelect.innerHTML = list.placeholder
                ? `<option value="">${escapeHtml(list.placeholder)}</option>`
                : targetSets.map(t =>
                    `<option value="${escapeHtml(t.id)}">${escapeHtml(t.name)} — ${escapeHtml(t.createdBy)}</option>`).join('');
            if (keep && targetSets.some(t => t.id === keep)) _setSelect.value = keep;
            refreshSetControls();
        }

        function refreshSetControls() {
            const set = _selectedSet();
            const loadBtn = /** @type {HTMLButtonElement|null} */ (document.getElementById('genSetLoadBtn'));
            const saveBtn = /** @type {HTMLButtonElement|null} */ (document.getElementById('genSetSaveBtn'));
            const delBtn  = /** @type {HTMLButtonElement|null} */ (document.getElementById('genSetDeleteBtn'));
            // WHOSE it is and WHERE THE TABLE IS relative to it, answered together by the pure `describeSetState` (see
            // its header).
            //
            // WHERE THE TABLE IS takes three facts, and the sentence may claim only what they support: the table came
            // FROM this setup; it MATCHES the setup as the picker holds it NOW (not the load-time copy); it has been
            // CHANGED here since. From it, not matching and untouched here means the SETUP moved (or it was edited
            // before a reload): "Save changes" would push the old numbers over the new, while "Press Use setup" is
            // true.
            const fromIt = !!set && set.id === genFromSetId;
            const matches = fromIt && sameTargetTable({ slots: genSlots, spareLines: genSpareLines }, set);
            const isLoaded = fromIt && (matches || _tableChanged());
            const state = describeSetState(set, {
                userName: currentUser, isAdmin: isAdmin, isLoaded, changed: isLoaded && !matches,
            });
            // A list we do not have cannot be acted on: `usable` is false for both still-loading and failed — a control
            // armed against an unknown list is how a designer overwrites a set the picker never showed them.
            const list = describeSetList(setsStatus, targetSets);
            const held = setWriteInFlight;
            if (loadBtn) loadBtn.disabled = !set || !list.usable || held;
            if (saveBtn) saveBtn.disabled = !state.canWrite || !list.usable || held;
            if (delBtn) {
                delBtn.disabled = !state.canDelete || !list.usable || held;
                const label = set ? `Delete “${set.name}”` : 'Delete this staffing setup';
                delBtn.setAttribute('aria-label', label);   // the word alone does not say WHICH set
            }
            // Save as new is deliberately NOT gated on `usable`: it creates a document, needs
            // nothing from the list, and on a failed read it is the only way to keep this table.
            const saveAsBtn = /** @type {HTMLButtonElement|null} */ (document.getElementById('genSetSaveAsBtn'));
            if (saveAsBtn) saveAsBtn.disabled = held;
            const retry = document.getElementById('genSetRetryBtn');
            if (retry) retry.hidden = !list.canRetry;
            // A write on its way keeps its own line ("Saving …") until it settles.
            if (_setHint && !held) _setHint.textContent = list.hint ?? state.text;
        }

        /**
         * One setup write, with the buttons held while it is on its way (`setWriteInFlight`). The release comes BEFORE
         * the caller writes its outcome, so a failure line is not painted over by the row's ordinary state.
         * @template T
         * @param {string} saying - the row's line while it is on its way
         * @param {() => Promise<T>} write
         * @returns {Promise<{ok: true, value: T} | {ok: false, err: any}>}
         */
        async function _heldWrite(saying, write) {
            setWriteInFlight = true;
            refreshSetControls();
            if (_setHint) _setHint.textContent = saying;
            try {
                return { ok: true, value: await write() };
            } catch (err) {
                return { ok: false, err };
            } finally {
                setWriteInFlight = false;
                refreshSetControls();
            }
        }
        /** The line for a setup write that failed: unconfirmed, offline, or refused. */
        const _failLine = (/** @type {any} */ err, /** @type {string} */ what, /** @type {string} */ doing, /** @type {string} */ refused) =>
            unconfirmedWriteLine(err, what, 'the staffing setups')
            ?? (isOfflineFailure(err) ? _offlineLine(doing) : refused);
        // Every table edit re-asks the question, so "still matches Set A" becomes "you have changed
        // it" on the keystroke that changes it rather than on the next reload.
        _onTargetTableChanged = refreshSetControls;

        // `select` re-selects a set by id once the list is back — used after Save as new set, whose
        // document does not exist until the write lands.
        async function loadTargetSets(select = '') {
            try {
                // AWAIT THE SESSION FIRST: `initGenerator` runs before Firebase auth restores, so an unauthenticated
                // read was refused, swallowed, and the picker said "No staffing setups saved yet" — the sets apparently
                // gone. Same rule as `loadDesigns`.
                await sessionReady;
                const res = await setStore.list();
                setsStatus = res.status;
                // NOT `targetSets = []` on a failure — that made a failed read indistinguishable from an empty account
                // (`describeSetList`). The last good list is kept: stale, but truer than nothing.
                if (res.status === 'ready') targetSets = res.sets;
            } catch {
                setsStatus = 'error';
            }
            renderSetPicker(select);
        }

        _setSelect?.addEventListener('change', refreshSetControls);
        document.getElementById('genSetRetryBtn')?.addEventListener('click', () => {
            setsStatus = 'loading';
            renderSetPicker();
            loadTargetSets();
        });

        document.getElementById('genSetLoadBtn')?.addEventListener('click', async () => {
            const set = _selectedSet();
            if (!set || setWriteInFlight) return;   // a write on its way is about to name this table
            if (!await _confirmDiscard(`“${set.name}”`)) return;
            // Fresh copies — targetSets keeps its own snapshot, and the table edits in place.
            _resetTargets({ slots: set.slots.map((/** @type {import('./link-designer-target-hours.js').TargetSlot} */ sl) => ({ ...sl })), spareLines: set.spareLines },
                'edited', set.name, set.id);
            refreshSetControls();
        });

        // The write-if-unchanged transaction lives in `link-designer-target-sets-store.js`, where it can be tested in
        // Node; its rules and seam are in that header.

        // DELETE. `firestore.rules` allows the creator or the admin. The confirm names the set and is marked
        // destructive: unlike a design there is no bin behind a set.
        document.getElementById('genSetDeleteBtn')?.addEventListener('click', async () => {
            const set = _selectedSet();
            if (!set || setWriteInFlight || !describeSetState(set, { userName: currentUser, isAdmin: isAdmin }).canDelete) return;
            if (_offline()) { if (_setHint) _setHint.textContent = _offlineLine(`deleting “${set.name}”`); return; }
            const sure = await confirmDialog({
                title: 'Delete this staffing setup?',
                message: `“${set.name}” will be removed for every designer. The table above is not affected.`,
                confirmLabel: 'Delete',
                danger: true,
            });
            if (!sure) return;
            // AGAINST THE VERSION THEY WERE SHOWN: the picker's copy can be minutes old, and a bare `deleteDoc` would
            // destroy an update made in that gap, which the person confirming never saw. There is no bin behind a set.
            const r = await _heldWrite(`Deleting “${set.name}”…`, () => setStore.writeIfUnchanged(set, null));
            if (!r.ok) {
                if (_setHint) _setHint.textContent = _failLine(r.err, 'this delete', `deleting “${set.name}”`,
                    `Couldn't delete “${set.name}” — check you're signed in and try again.`);
                return;
            }
            if (!r.value) {
                // Refresh FIRST, then say why: `loadTargetSets` repaints the hint from the reloaded row, so a message
                // set before it is never seen and the refusal looks like a button that did nothing.
                await loadTargetSets(set.id);
                if (_setHint) _setHint.textContent = `“${set.name}” was changed by someone else just now — choose Use setup to see the new version before deleting it.`;
                return;
            }
            // The table stays as it is — deleting the SET does not take the times off screen — but it is no longer FROM
            // a set, so the row must stop naming one. Through saveGenTargets, not by clearing the two variables: the
            // name is also in this device's stored stamp, and clearing only memory left the note naming a deleted set
            // after a reload. Both passed empty (an ordinary edit keeps the id — header rule 2).
            if (genFromSetId === set.id) saveGenTargets('edited', '', '');
            await loadTargetSets();
        });

        document.getElementById('genSetSaveBtn')?.addEventListener('click', async () => {
            const set = _selectedSet();
            if (!set || setWriteInFlight || !describeSetState(set, { userName: currentUser, isAdmin: isAdmin }).canWrite) return;
            if (_offline()) { if (_setHint) _setHint.textContent = _offlineLine(`overwriting “${set.name}”`); return; }
            // A refusal known before the question is given before it, as offline is: asking "Overwrite?" and then
            // refusing for a reason the page already had wastes the yes.
            const _problem = targetSetProblem({ slots: genSlots, spareLines: genSpareLines });
            if (_problem) { if (_setHint) _setHint.textContent = _problem; return; }
            const sure = await confirmDialog({
                title: 'Overwrite this staffing setup?',
                message: `Replace “${set.name}” with the table above? Everyone who loads it will get this version.`,
                confirmLabel: 'Overwrite',
            });
            if (!sure) return;
            // `createdBy` passes through UNCHANGED — the rules refuse an update that moves it, so ownership survives
            // every overwrite including the admin's. The write lands only on the version the picker showed
            // (`writeIfUnchanged`, link-designer-target-sets-store.js).
            const sent = _copyTable(), sentKey = _genTargetsKey();   // the table and design as written (`_savedAs`)
            const _payload = targetSetPayload({ name: set.name, slots: sent.slots, spareLines: sent.spareLines },
                set.createdBy, currentUser ?? '', serverTimestamp());
            const r = await _heldWrite(`Saving “${set.name}”…`, () => setStore.writeIfUnchanged(set, _payload));
            if (!r.ok) {
                if (_setHint) _setHint.textContent = _failLine(r.err, 'this save', `overwriting “${set.name}”`,
                    `Couldn't save “${set.name}” — check you're signed in and try again.`);
                return;
            }
            if (!r.value) {
                // Refresh FIRST, then say why (as the delete handler). A setup its owner DELETED is refused here too,
                // and is not "changed": once a good read no longer holds it, say so and point at the way to keep the
                // table.
                await loadTargetSets(set.id);
                const gone = setsStatus === 'ready' && !targetSets.some(t => t.id === set.id);
                if (_setHint) _setHint.textContent = gone
                    ? `“${set.name}” was deleted by someone else just now — Save as new keeps the table above as a new setup.`
                    : `“${set.name}” was changed by someone else just now — choose Use setup to see it, then try again if you still want to overwrite it.`;
                return;
            }
            // The table IS this set again, so the row stops saying "changed since". Through saveGenTargets so the
            // attribution is STORED too (the delete handler's rule).
            _savedAs(sent, sentKey, set.name, set.id);
            await loadTargetSets();
        });

        document.getElementById('genSetSaveAsBtn')?.addEventListener('click', async () => {
            // Named, so the type narrows past the dialog and the payload cannot get a null author — a set written
            // without an owner could not be maintained by the person who made it.
            const author = currentUser;
            if (!author || setWriteInFlight) return;
            // OFFLINE IS ITS OWN ANSWER, before a name is asked for: `addDoc` settles only on the server's
            // acknowledgement, so a second press queued a second setup of the same name. A setup exists to be shared,
            // so it is not queued the way a design is; the table itself is already kept on this device.
            if (_offline()) {
                if (_setHint) _setHint.textContent = _offlineLine('saving a staffing setup') + ' The table above is kept on this device.';
                return;
            }
            // Before the name is asked for, as Save changes: refused after it, the typed name was thrown away.
            const _problem = targetSetProblem({ slots: genSlots, spareLines: genSpareLines });
            if (_problem) { if (_setHint) _setHint.textContent = _problem; return; }
            const name = await promptDialog({
                title: 'Save as a new staffing setup',
                message: 'Name these staffing numbers — for example, Winter cover. Every designer can see it; only you or the admin can change or delete it.',
                placeholder: 'Setup name',
                maxLength: MAX_SET_NAME,
            });
            if (!name?.trim() || setWriteInFlight) return;
            const setCheck = checkName(name, { existing: targetSets, noun: 'staffing setup' });
            if (!setCheck.ok) { if (_setHint) _setHint.textContent = setCheck.message || ''; return; }
            // withSlowSaveNotice: past SLOW_SAVE_MS the page says the setup is held and waiting (slow-save.js). The
            // buttons stay held: the create can still land, so freeing them invites a second setup of the same name
            // (owner decision).
            const sent = _copyTable(), sentKey = _genTargetsKey();   // as Save changes: as written, not as at the landing
            const r = await _heldWrite(`Saving “${name.trim()}”…`, () => withSlowSaveNotice(writeWithClaimRetry(() => addDoc(SETS_COL,
                targetSetPayload({ name, slots: sent.slots, spareLines: sent.spareLines },
                    author, author, serverTimestamp())))));
            if (!r.ok) {
                if (_setHint) _setHint.textContent = _failLine(r.err, 'the new setup', 'saving a staffing setup',
                    'Couldn\'t save the new staffing setup — check you\'re signed in and try again.');
                return;
            }
            // Select the set just created: the picker sorts by name, so otherwise the selection lands on whatever sorts
            // first — the save looks lost, and Save changes points at another designer's set.
            const ref = r.value;
            _savedAs(sent, sentKey, name.trim(), ref?.id ?? '');   // stored, as above
            await loadTargetSets(ref?.id ?? '');
        });

        loadTargetSets();    })();

    return {
        /** Show the active design's remembered targets, or the default table. */
        refreshForDesign: refreshGenTargetsForDesign,
        /**
         * The working copy has changed key — a FIRST save gave it an id, or a build on a proposal or saved design made
         * a new unsaved one. The table tuned under `fromId` (null: the `unsaved` key) comes with it, stamp and all — or
         * none, so another session's tuning under the new key is not shown in its place. The `unsaved` key is cleared
         * once moved; a proposal's or design's own stays theirs. Without this the saved design reopens on the default.
         *  @param {string|null} [fromId]
         */
        adopt(fromId = null) {
            const from = GEN_KEY_PREFIX + (fromId || 'unsaved'), to = GEN_KEY_PREFIX + (getActiveDesignId() || 'unsaved');
            if (from === to) return;
            try {
                lsSet(to, lsGet(from) ?? '');
                if (!fromId) lsSet(from, '');
            } catch { /* quota / private mode — the default remains the fallback */ }
        },
        /** The table the Build the link press runs against. LIVE, not a copy — the loop reads it once
         *  per press and must see what is on screen at that moment. */
        getTable: () => ({ slots: genSlots, spareLines: genSpareLines }),
        /** The hours/coverage totals, recomputed. The Build the link press asks before running so it can
         *  refuse a table that does not pay the contract. */
        totals: updateGenTotals,
    };
}
