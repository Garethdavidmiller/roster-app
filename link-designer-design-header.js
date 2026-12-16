// @ts-check
/**
 * link-designer-design-header.js — the design MASTHEAD on link-designer.html: which design is open, whose it
 * is, whether it is saved, and the one Save button (owner request) — the document-editor shape: name as
 * heading, the saver beside it, a coloured saved dot, one primary Save, everything else behind "More". (A row
 * of pills was "really not user friendly or obvious", owner.)
 *
 * FOUR RULES AN EDIT CAN SILENTLY BREAK:
 * 1. **The picker is a SHEET of buttons, not a `<select>`.** A select's popup is drawn by the OS: on Android
 *    a full-bleed Material list wrapping a long design name to three oversized lines (the desktop dropdown
 *    hides the fault). It is a `createLightbox` dialog of `<button>` rows, like the More sheet, emitting the
 *    SHARED `.picker-opt` classes of `select-sheet.js` — one dropdown in the app. `aria-current` plus a tick
 *    marks the open design; the aria-hidden face needs an `aria-label`. The sheet holds no value (it reports
 *    an id and closes), so a DECLINED switch cannot leave it naming a design nobody opened.
 * 2. **Grouped by designer, your own first, newest first within a group** — newest by `lastSaveTime`, the time each
 *    row SHOWS (16 Dec 2026: sorted on the server stamp alone, a row reading "Saved 10 Dec" sat above one reading
 *    "Saved 16 Dec" whose newer save had no stamp yet). `groupDesigns` is the one
 *    ordering. It groups by `updatedBy` — LAST SAVED BY, not creator (owner accepted the wobble rather than a
 *    `createdBy` field, a backend-first rules change) — so **the LABELS say so**: "Last saved by you" / "Last
 *    saved by S. Silva", never an ownership claim the grouping cannot support. No filter-by-designer step: a
 *    tap on every switch for nothing.
 * 3. **An unsaved design has no name until its FIRST SAVE**: "Untitled design", gold "Not saved yet", and
 *    "Save as…", which asks for the name then (pre-filled by `proposeNewDesignName`). `saveButtonLabel` owns
 *    the three labels; never write them at call sites.
 * 4. **The picker list is rebuilt only when its CONTENT changes**: `render` runs per dirty flip and per
 *    painted cell, and a rebuild would destroy the row under a finger. The signature is ids, names,
 *    saved-dates, the active id and — for an open PROPOSAL only — `dirty`. The click handler is DELEGATED, so
 *    a rebuild cannot orphan it.
 * Not owned: the decision to save, the conflict protocol, naming validation
 * (`link-designer-design-naming.js`), compare, the bin. Everything is injected, so it loads in Node
 * (`link-designer-design-header.test.mjs`).
 */

import { avatarInitials, avatarHue } from './roster-data.js';
import { formatDayMonth } from './date-format.js';
import { nameConflict } from './link-designer-design-naming.js';
import { timeMs, saveWhenWords } from './link-designer-design-doc.js';

/**
 * @typedef {{ id: string, name: string, updatedAt?: any, savedAt?: any, updatedBy?: string, ref?: string }} DesignEntry
 * @typedef {{ label: string, own: boolean, designs: DesignEntry[] }} DesignGroup
 */

/** Firestore Timestamp, Date, epoch ms or nothing → Date or null, through the one reader (`timeMs`). @param {any} v */
export function toDate(v) {
    const ms = timeMs(v);
    return ms === null ? null : new Date(ms);
}

/**
 * WHEN A DESIGN WAS LAST SAVED, for display — the newer of the server's stamp and this device's record of a save that
 * came back without one (`recordSave` in link-designer-design-doc.js writes `savedAt` and says why). A queued save or
 * failed read-back has no server stamp, and `updatedAt` alone left the pill on the PREVIOUS save's time beside a save
 * row stating the new one. Display only: the concurrency baseline stays `updatedAt`, which must never hold a local
 * clock value.
 * @param {{updatedAt?: any, savedAt?: any}|null|undefined} entry
 * @returns {Date|null}
 */
export function lastSaveTime(entry) {
    const server = toDate(entry?.updatedAt);
    const local  = toDate(entry?.savedAt);
    if (!server) return local;
    if (!local) return server;
    return local.getTime() > server.getTime() ? local : server;
}

/**
 * The group key for a design with no `updatedBy`: a control character, so it cannot collide with a real trimmed name —
 * written as an ESCAPE, never a literal. A literal NUL makes the file BINARY to git, so every later change would show
 * as no diff on a pull request — and a module nobody can review a diff of is where a silent change lives. Keep the
 * escape.
 */
const NO_DESIGNER = '\u0000';

/**
 * Group designs for the picker: the current user's own first, then other designers alphabetically, newest save first
 * within each group (a name tie-break keeps the order stable). A design with no `updatedBy` is grouped under "Last
 * saver not recorded", never dropped — a document the picker cannot show is one nobody can open.
 * @param {DesignEntry[]} designs
 * @param {string} currentUser
 * @returns {DesignGroup[]}
 */
export function groupDesigns(designs, currentUser) {
    /** @type {Map<string, DesignEntry[]>} */
    const by = new Map();
    for (const d of designs || []) {
        if (!d) continue;
        const key = (d.updatedBy || '').trim() || NO_DESIGNER;
        if (!by.has(key)) by.set(key, []);
        /** @type {DesignEntry[]} */ (by.get(key)).push(d);
    }
    const me = (currentUser || '').trim();
    const keys = [...by.keys()].sort((a, b) => {
        if (a === me) return -1;
        if (b === me) return 1;
        if (a === NO_DESIGNER) return 1;
        if (b === NO_DESIGNER) return -1;
        return a.localeCompare(b, 'en', { sensitivity: 'base' });
    });
    return keys.map(key => ({
        label: key === me ? 'Last saved by you'
             : key === NO_DESIGNER ? 'Last saver not recorded'
             : `Last saved by ${key}`,
        own: key === me,
        designs: /** @type {DesignEntry[]} */ (by.get(key)).slice().sort((x, y) => {
            const tx = lastSaveTime(x)?.getTime() ?? 0;
            const ty = lastSaveTime(y)?.getTime() ?? 0;
            if (ty !== tx) return ty - tx;
            return String(x.name || '').localeCompare(String(y.name || ''), 'en', { sensitivity: 'base' });
        }),
    }));
}

/**
 * The Save button's label. Three states, one place.
 * @param {{ saved: boolean, dirty: boolean, proposal?: boolean }} s  `saved` = the design has a Firestore
 *   document; `proposal` = the open design is a built-in proposal's working copy (link-designer-proposals.js).
 */
export function saveButtonLabel({ saved, dirty, proposal = false }) {
    if (proposal) return 'Save a copy…';
    if (!saved) return 'Save as…';
    return dirty ? 'Save' : 'Saved';
}

/** A save's date for a picker row — the day and month, the year too in another year; today is a date like any other
 *  here, because the row has no room for a time. @param {Date} when @param {Date} now */
function shortDate(when, now) {
    return saveWhenWords(when, now).date;
}

/**
 * The status pill's words and tone: `long` the desktop sentence, `short` the phone one (room for a dot and two words).
 * `queued`: the open design's last write is only in THIS BROWSER's queue (offline, or unanswered), so nobody else has
 * it — neither success nor failure, with the pill's neutral tone. "Saved", or "Saved today at 14:20" off this device's
 * clock, would say a colleague can already see it.
 * @param {{ saved: boolean, dirty: boolean, saving?: boolean, updatedAt?: any, now?: Date, proposal?: boolean, queued?: boolean }} s
 * @returns {{ tone: 'saved'|'dirty'|'new'|'saving'|'proposal'|'queued', long: string, short: string }}
 */
export function statusCopy({ saved, dirty, saving = false, updatedAt = null, now = new Date(), proposal = false, queued = false }) {
    if (saving) return { tone: 'saving', long: 'Saving…', short: 'Saving…' };
    // A built-in proposal, untouched (v24.47): it is not "not saved" — there is nothing of yours to
    // lose. Once edited it is an unsaved working copy, and says so like any other. Not "Read-only"
    // (Nov 2026): an untouched proposal is editable, and its edits save as a copy.
    if (proposal) return dirty ? { tone: 'dirty', long: 'Unsaved changes — save a copy to keep them', short: 'Unsaved' }
                               : { tone: 'proposal', long: 'Built in — edits save as a copy', short: 'Built in' };
    if (!saved)  return { tone: 'new', long: 'Not saved yet', short: 'Not saved' };
    if (dirty)   return { tone: 'dirty', long: 'Unsaved changes', short: 'Unsaved' };
    if (queued)  return { tone: 'queued', long: 'Saved in this browser', short: 'Saved here' };
    const when = toDate(updatedAt);
    if (!when) return { tone: 'saved', long: 'Saved', short: 'Saved' };
    // The save row's reading (`saveWhenWords`, link-designer-design-doc.js), so the pill and the row beside it agree.
    const { today, time, date } = saveWhenWords(when, now);
    if (today) return { tone: 'saved', long: `Saved today at ${time}`, short: `Saved ${time}` };
    return { tone: 'saved', long: `Saved ${date} at ${time}`, short: `Saved ${date}` };
}

/**
 * Who the badge names and what the line under the name says.
 * @param {{ saved: boolean, updatedBy?: string|null, currentUser: string }} s
 * @returns {{ name: string, role: string }}
 */
export function whoCopy({ saved, updatedBy, currentUser }) {
    if (!saved || !updatedBy) return { name: currentUser, role: 'Will be saved by you' };
    return { name: updatedBy, role: updatedBy === currentUser ? 'Last saved by you' : 'Last saved by' };
}

/**
 * The name pre-filled into the first-save prompt: `"G. Miller · 8 Sep"`, then `"… 2"`, `"… 3"` if taken — who and when,
 * what a colleague scanning the list wants to know about an unnamed design.
 * @param {string} currentUser
 * @param {Array<{id?: string, name?: string}>} existing
 * @param {Date} [now]
 */
export function proposeNewDesignName(currentUser, existing = [], now = new Date()) {
    const base = `${(currentUser || 'Design').trim()} · ${formatDayMonth(now)}`;
    if (!nameConflict(base, existing)) return base;
    for (let n = 2; n < 1000; n++) {
        const candidate = `${base} ${n}`;
        if (!nameConflict(candidate, existing)) return candidate;
    }
    return base;
}

/**
 * @typedef {object} HeaderEls
 * @property {HTMLElement|null} pickList        the picker sheet's row container
 * @property {HTMLElement|null} pickerSub       the "N saved designs" line in its head
 * @property {HTMLButtonElement|null} pickerButton the masthead face that opens it
 * @property {HTMLElement|null} faceName
 * @property {HTMLElement|null} eyebrow
 * @property {HTMLElement|null} count
 * @property {HTMLElement|null} masthead
 * @property {HTMLElement|null} avatar
 * @property {HTMLElement|null} whoName
 * @property {HTMLElement|null} whoRole
 * @property {HTMLElement|null} status
 * @property {HTMLElement|null} statusLong
 * @property {HTMLElement|null} statusShort
 * @property {HTMLButtonElement[]} saveButtons   both Save buttons — masthead and sticky row
 * @property {HTMLButtonElement[]} renameButtons the pencil — these get a click listener AND the
 *   disabled state. A row already wired through `sheetActions` must NOT be listed here or it
 *   would fire twice; it goes in `renameMenuButton`/`deleteButton` for the disabled state alone.
 * @property {HTMLButtonElement|null} [renameMenuButton] the ··· sheet's Rename row — disable only
 * @property {HTMLButtonElement|null} deleteButton
 * @property {HTMLElement|null} sheetAvatar
 * @property {HTMLElement|null} sheetName
 * @property {HTMLElement|null} sheetSub
 */

/**
 * @typedef {object} HeaderState
 * @property {DesignEntry[]} designs
 * @property {string|null} activeId
 * @property {{ name?: string }|null} design   the working copy, or null when nothing is open
 * @property {boolean} dirty
 * @property {boolean} [saving]
 * @property {string} currentUser
 * @property {Date} [now]
 * @property {DesignEntry[]} [proposals]  built-in proposals (link-designer-proposals.js), listed in their own group
 * @property {string|null} [proposalId]   the proposal whose working copy is open, while it has not been saved
 * @property {boolean} [queued]  the open design's last write is only in this browser's queue (`statusCopy`)
 * @property {boolean} [pickerLocked]  the designs' read is LOADING or has FAILED: the picker face stays shut whatever
 *   else is true (`LOAD_FAILED_NO_MAKE`). It is part of the state, not a caller's afterthought, because `render` runs
 *   after every edit and once re-enabled the face the coordinator had shut — a proposal then opened over the failed
 *   card and took its Try again with it.
 */

/**
 * One row of the picker sheet: a plain `<button>`, so no listbox ARIA — `aria-current` marks where you are and the tick
 * shows it without relying on colour. The SHARED `.picker-opt` classes (shared.css), as `select-sheet.js` emits: one
 * dropdown in the app.
 * @param {{ id?: string, name: string, meta: string, current: boolean }} row
 */
function pickRow({ id, name, meta, current }) {
    const b = document.createElement('button');
    b.type = 'button';
    b.className = current ? 'picker-opt is-current' : 'picker-opt';
    if (id) b.dataset.id = id;
    if (current) b.setAttribute('aria-current', 'true');
    if (!id) b.disabled = true;          // the open-but-unsaved row has no id to select by
    const text = document.createElement('span');
    text.className = 'picker-opt-text';
    const n = document.createElement('span');
    n.className = 'picker-opt-name';
    n.textContent = (name || '').trim() || 'Untitled design';
    const m = document.createElement('small');
    m.textContent = meta;
    text.append(n, m);
    const tick = document.createElement('span');
    tick.className = 'picker-opt-tick';
    tick.setAttribute('aria-hidden', 'true');
    tick.textContent = current ? '✓' : '';
    b.append(text, tick);
    return b;
}

/**
 * Wire the masthead once and return its renderer; a missing injected element is skipped. BOTH sheets: every
 * action closes its sheet and runs once the close has LANDED (`closeThen`, as `#linksHowBtn`) — acting in the
 * same tick races history.back() against the dialog's pushState. Without a sheet the action runs at once.
 * @typedef {{ overlay: HTMLElement|null, content: HTMLElement|null, closeBtn?: HTMLElement|null,
 *             initialFocus?: HTMLElement|null,
 *             create: (opts: any) => { open: () => void, close: () => void } }} SheetCfg
 *
 * @param {HeaderEls} els
 * @param {{ onSelect: (id: string) => void, onRename: () => void }} handlers
 * @param {{ moreButton?: HTMLElement|null, sheet?: SheetCfg, picker?: SheetCfg,
 *           sheetActions?: Array<[HTMLElement|null, () => void]> }} [extra]
 */
export function createDesignHeader(els, handlers, extra = {}) {
    let pickSignature = '';

    for (const b of els.renameButtons || []) b?.addEventListener('click', () => handlers.onRename());

    // `create` is the coordinator's createLightbox, INJECTED: overlay.js touches `window` at import,
    // and this module has to load in Node for its copy rules to be tested.
    const build = (/** @type {any} */ cfg) => cfg?.overlay && cfg.content && cfg.create
        ? cfg.create({ overlay: cfg.overlay, content: cfg.content, closeBtn: cfg.closeBtn ?? undefined, initialFocus: cfg.initialFocus ?? undefined })
        : null;
    const sheet  = build(extra.sheet);
    const picker = build(extra.picker);

    /**
     * ONE ACTION PER OPENING. A sheet stays tappable through its fade, and a second `close()` returns the same landing
     * promise, so a double tap on Delete stacked two confirms and binned the design twice. The first action spends the
     * opening and `openSheet` re-arms it — select-sheet.js's "one tap, one pick".
     */
    const spent = new WeakSet();
    const openSheet = (/** @type {any} */ lb) => { if (!lb) return; spent.delete(lb); lb.open(); };
    /**
     * Close `lb`, then run `fn` once the close has LANDED (the fade finished and its `history.back()` echo arrived,
     * which `createLightbox`'s `close()` resolves on). A fixed delay made no promise about the echo, and a dialog
     * opened before the echo pops itself (select-sheet.js has the account). `fn` gets no argument.
     */
    const closeThen = (/** @type {any} */ lb, /** @type {() => void} */ fn) => {
        if (!lb) { fn(); return; }   // nothing to fade, so nothing to wait out
        if (spent.has(lb)) return;
        spent.add(lb);
        Promise.resolve(lb.close()).then(() => fn())
            .catch((/** @type {unknown} */ err) => console.error('[Link Designer] A sheet action failed:', err));
    };

    extra.moreButton?.addEventListener('click', () => openSheet(sheet));
    /** Close the ··· More sheet, then run `fn`. Exposed for a row wired elsewhere (the bin). */
    const viaSheet = (/** @type {() => void} */ fn) => closeThen(sheet, fn);
    for (const [el, run] of extra.sheetActions || []) el?.addEventListener('click', () => viaSheet(run));

    // NOTE the button comes from `els`, not `extra`: `render` has to disable it, so it belongs with
    // the other rendered handles. Reading it from `extra` here is what shipped first, and the face
    // then had no listener at all while every unit test still passed.
    els.pickerButton?.addEventListener('click', () => openSheet(picker));
    // ONE delegated handler on the list, so a rebuild never leaves listeners behind or drops them.
    els.pickList?.addEventListener('click', (/** @type {any} */ ev) => {
        const row = ev.target?.closest?.('.picker-opt[data-id]');
        const id  = row?.dataset?.id;
        if (id) closeThen(picker, () => handlers.onSelect(id));
    });

    /** @param {HeaderState} state */
    function render(state) {
        const { designs, activeId, design, dirty, currentUser, saving = false, now = new Date(),
                proposals = [], proposalId = null, queued = false, pickerLocked = false } = state;
        const saved = !!activeId;
        const open  = !!design;
        const isProposal = !saved && open && !!proposalId;
        const entry = saved ? designs.find(d => d.id === activeId) : null;
        const groups = groupDesigns(designs, currentUser);

        // ── the picker list (rebuilt only on a content change — rule 4) ──
        if (els.pickList) {
            const sig = JSON.stringify([saved, activeId, open, proposalId, isProposal && dirty, proposals.map(d => d.id), groups.map(g => [g.label, g.designs.map(d => [d.id, d.name, lastSaveTime(d)?.getTime() ?? 0])])]);
            if (sig !== pickSignature) {
                pickSignature = sig;
                els.pickList.textContent = '';
                // The open-but-unsaved design has no id to select BY, so its row states where you
                // are and is inert — leaving it out would show the picker with nothing current.
                if (!saved && open && !isProposal) {
                    els.pickList.appendChild(pickRow({ name: 'Untitled design', meta: 'Not saved yet', current: true }));
                }
                // THE SHORTLIST FIRST (v24.47): the designs everything is measured against,
                // built in and read-only. A group of their own, so they cannot be mistaken for
                // somebody's saved work — "Last saved by" would be a claim about nobody.
                if (proposals.length) {
                    const wrap = document.createElement('div');
                    wrap.className = 'picker-group picker-group--proposals';
                    wrap.setAttribute('role', 'group');
                    wrap.setAttribute('aria-label', 'Shortlisted proposals');
                    const h = document.createElement('div');
                    h.className = 'picker-group-label';
                    h.setAttribute('aria-hidden', 'true');
                    h.textContent = 'Shortlisted proposals';
                    wrap.appendChild(h);
                    for (const d of proposals) {
                        wrap.appendChild(pickRow({ id: d.id, name: d.name,
                            meta: isProposal && d.id === proposalId && dirty ? 'Open · edited, not saved'
                                : d.ref ? `${d.ref} · built in` : 'Built in',
                            current: isProposal && d.id === proposalId }));
                    }
                    els.pickList.appendChild(wrap);
                }
                for (const g of groups) {
                    const wrap = document.createElement('div');
                    wrap.className = 'picker-group';
                    wrap.setAttribute('role', 'group');
                    wrap.setAttribute('aria-label', g.label);
                    const h = document.createElement('div');
                    h.className = 'picker-group-label';
                    h.setAttribute('aria-hidden', 'true');
                    h.textContent = g.label;
                    wrap.appendChild(h);
                    for (const d of g.designs) {
                        const when = lastSaveTime(d);
                        wrap.appendChild(pickRow({
                            id: d.id,
                            name: d.name,
                            // Every row here HAS a document; with no time yet (a queued create, a failed
                            // read-back) it says what the pill says, never "Not saved yet".
                            meta: when ? `Saved ${shortDate(when, now)}` : 'Saved',
                            current: saved && d.id === activeId,
                        }));
                    }
                    els.pickList.appendChild(wrap);
                }
                if (!open && designs.length === 0) {
                    const empty = document.createElement('p');
                    empty.className = 'picker-empty';
                    empty.textContent = 'No designs saved yet.';
                    els.pickList.appendChild(empty);
                }
            }
        }
        // With the shortlist above them, "0 saved designs" over rows you can open reads as wrong. And while the designs'
        // read is LOADING or has FAILED (`pickerLocked`), there is no count to state: "0 saved" above "Couldn't load your
        // designs" read as the empty list a failure is not (link-designer.md → Empty and failed states; 16 Dec 2026).
        const savedCount = pickerLocked ? '' : designs.length === 1 ? '1 saved design' : `${designs.length} saved designs`;
        if (els.pickerSub) els.pickerSub.textContent = [proposals.length ? `${proposals.length} shortlisted` : '', savedCount]
            .filter(Boolean).join(' · ');
        if (els.pickerButton) els.pickerButton.disabled = pickerLocked || (designs.length === 0 && !open && !proposals.length);

        // ── the face ──
        const name = open ? (design?.name || '').trim() || 'Untitled design' : 'No design open';
        const eyebrow = !open ? 'Designs' : saved ? 'Editing' : isProposal ? (dirty ? 'Copy of a proposal' : 'Shortlisted proposal') : 'New design';
        const count = pickerLocked ? '' : `${designs.length} saved`;
        if (els.faceName) els.faceName.textContent = name;
        if (els.eyebrow)  els.eyebrow.textContent = eyebrow;
        // HIDDEN, not just emptied: the count's `·` separator is drawn by its own ::before.
        if (els.count)    { els.count.textContent = count; els.count.hidden = !count; }
        // The face's spans are aria-hidden (a styled title, not a label), so the button needs a name saying WHICH
        // design is open. The face's own words in its order, then the action (WCAG 2.5.3 Label in Name): a voice user
        // says what they see. Below 760px only the name shows, from 760px the eyebrow and count too; this name holds
        // both.
        els.pickerButton?.setAttribute('aria-label', `${[eyebrow, count, name].filter(Boolean).join(', ')} — choose a different design`);
        els.masthead?.classList.toggle('is-unnamed', open && !saved && !isProposal);
        els.masthead?.classList.toggle('is-proposal', isProposal);
        els.masthead?.classList.toggle('is-empty', !open);

        // ── who + status ──
        // A proposal has no author for initials ("S" for "Shortlist" read as a person), so it gets a mark, and its ref
        // (code · fingerprint) is the line under it — what matches the grid on screen to the printed sheet.
        const who = isProposal
            ? { name: 'Shortlisted', role: proposals.find(d => d.id === proposalId)?.ref || 'Built-in proposal' }
            : whoCopy({ saved, updatedBy: entry?.updatedBy, currentUser });
        for (const a of [els.avatar, els.sheetAvatar]) {
            if (!a) continue;
            a.textContent = isProposal ? '★' : avatarInitials(who.name);
            a.style.background = isProposal ? 'var(--primary-blue)' : avatarHue(who.name);
        }
        if (els.whoName) els.whoName.textContent = who.name;
        if (els.whoRole) els.whoRole.textContent = who.role;
        const st = statusCopy({ saved, dirty, saving, updatedAt: lastSaveTime(entry), now, proposal: isProposal, queued });
        if (els.status) {
            els.status.className = `dm-status dm-status--${st.tone}`;
            els.status.hidden = !open;
        }
        if (els.statusLong)  els.statusLong.textContent  = st.long;
        if (els.statusShort) els.statusShort.textContent = st.short;

        // ── the sheet's header ──
        if (els.sheetName) els.sheetName.textContent = name;
        if (els.sheetSub) {
            // The LAST SAVE, read with dirty/saving off — the pill's own words ("Unsaved changes",
            // "Saving…") describe the working copy and read as nonsense after "Saved by".
            const lastSave = statusCopy({ saved, dirty: false, saving: false, updatedAt: lastSaveTime(entry), now, queued });
            // "today at 14:20" and "in this browser" read on after the name; a DATE needs its "on", or the line read
            // "Saved by G. Miller 3 Dec at 14:20" (5 Dec 2026). The pill keeps its shorter "Saved 3 Dec at 14:20".
            const lastWhen = lastSave.long.replace(/^Saved\s*/, '');
            els.sheetSub.textContent = !open ? 'Start a new design, import one, or restore one from Recently deleted.'
                : isProposal ? 'A shortlisted proposal, built in. Change anything — saving makes your own copy.'
                : !saved ? 'Not saved yet. Save it to give it a name.'
                : `Saved by ${who.name} ${/^\d/.test(lastWhen) ? `on ${lastWhen}` : lastWhen}`.trim();
        }

        // ── the buttons ──
        const label = saveButtonLabel({ saved, dirty, proposal: isProposal });
        for (const b of els.saveButtons || []) {
            if (!b) continue;
            if (!saving) { b.textContent = label; b.disabled = !open || !(dirty || !saved); }
            b.classList.toggle('is-new', open && !saved);
        }
        // Rename needs a saved design, and it is offered TWICE — the pencil and the sheet's row.
        // Both are disabled from the one condition: a control that is live in one place and
        // greyed in another reads as a bug in whichever the reader found first (v23.33).
        for (const b of els.renameButtons || []) if (b) b.disabled = !saved;
        if (els.renameMenuButton) els.renameMenuButton.disabled = !saved;
        // Delete needs a saved design, and nothing else: the last one may go too (links-app-23).
        if (els.deleteButton) els.deleteButton.disabled = !saved;
    }

    return { render, viaSheet };
}
