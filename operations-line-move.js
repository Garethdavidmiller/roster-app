// @ts-check
/**
 * operations-line-move.js — the "Booked leave on a new line" card on Operations: for everybody moving to a new line,
 * what the move does to the leave they have booked, and one button each that puts it right. WHAT is right is
 * al-line-move.js's, the save and its Undo al-line-move-save.js's, the words al-line-move-words.js's.
 *
 * ── SHOWN ONLY WHEN SOMEBODY IS MOVING ──
 * The card stays `hidden` until the roster holds a move ahead, or one of the last four weeks (`lineMovesToCheck`).
 * Somebody with one of each has a row for each, named by its start day.
 *
 * ── ONE PERSON AT A TIME (owner) ──
 * No "save all". Each button says what it will do, in days; what was worked out is on screen above it; and after it
 * only that person is read again.
 *
 * ── NOTHING IS CHOSEN FOR THE ADMIN ──
 * Leave recorded over a swapped or changed shift may still stand on the new line, and nothing stored can say
 * (al-line-move.js → `marked`). It stays leave unless the admin ticks it.
 *
 * ── A DAY CAN BE LEFT AS IT IS (owner) ──
 * A day to add starts ticked, because a holiday stays whole; one unticked, or a marked day left unticked, is saved as
 * "left", so everybody can be finished and nobody is asked twice. The button says how many it leaves. An unsaved
 * answer outlives a refused save, "Check again" and a failed read, for as long as its day is still asked about; and an
 * Undo brings the question back with the answer they gave, still unticked.
 *
 * ── AN ANSWER THE SERVER DID NOT GIVE IS NEVER "NOTHING TO DO" ──
 * A failed read shows no list at all, the clerks' stored allowances included: they cap what last year may pay for and
 * are the "days left" shown. After a save or an Undo whose outcome is unknown the person is read again, and
 * the list says what is there, not what was sent.
 *
 * The list borrows the Annual Leave sheet's look (`al-sheet-*`, operations-leave.css).
 */
import { sessionReady, getSession } from './session.js';
import { teamMembers } from './roster-data.js';
import { londonDate, formatISO } from './date-format.js';
import { tsToMillis } from './override-utils.js';
import { lineMoveFor, lineMovesToCheck } from './al-line-move.js';
import { dayLabel } from './al-leave-words.js';
import { readMoveRecords, saveMove, undoMove } from './al-line-move-save.js';
import { readMemberRecords, preloadSaveStore, CACHED_READ } from './al-leave-save.js';
import { requireAllowanceFigures, ALLOWANCES_CACHED } from './al-allowance-read.js';
import { MOVE_WORDS as W, KIND_WORDS, tileDates, movingWords, headline, holidayWords, allowanceWords, movePills, saveWords, savedWords, keptWords,
    undoAsk, undoneWords, changedWords, clerksList, rowWords } from './al-line-move-words.js';
import { el } from './operations-al-save.js';
import { confirmDialog } from './overlay.js';
import { goToAnswer } from './card-collapse.js';
import { unconfirmedWriteLine } from './claim-retry.js';

/** @typedef {import('./roster-data.js').TeamMember} TeamMember */
/** @typedef {import('./al-line-move-save.js').MoveRecord} MoveRecord */
/** @typedef {{ member: TeamMember, change: any, from: string, until: string|null, records: any[], ticked: Set<string>, skipped: Set<string> }} Mover
 *   `ticked`: marked days to give back; `skipped`: days to add that are to be left */

/** The days a tile lists together, and the leave sheet's look each borrows. */
const KINDS = /** @type {const} */ ([{ of: 'add', key: 'to-leave' }, { of: 'back', key: 'to-rest' }, { of: 'costs', key: 'mention' }, { of: 'held', key: 'rest-day' }, { of: 'beside', key: 'mention' }, { of: 'left', key: 'mention' }]);

let _working = false;
let _sending = false;   // a save or an Undo; a check only reads
let _shown = false;
let _ticks = false;
/** What holds an update's reload. */
export const lineMoveBusy = () => _working || _shown || _ticks;
/** What leaving the page asks about: never a check, which saves nothing. @returns {boolean|'saving'} */
export const lineMoveUnsaved = () => (_sending ? 'saving' : _ticks);

/** Every move to be checked, by person. @param {string} todayStr @returns {Mover[]} */
function movers(todayStr) {
    return teamMembers.filter(m => !m.hidden).flatMap(member => lineMovesToCheck(member, todayStr)
        .map(({ change, until }) => ({ member, change, until, from: formatISO(change.from), records: [], ticked: new Set(), skipped: new Set() })))
        .sort((a, b) => a.member.name.localeCompare(b.member.name) || a.from.localeCompare(b.from));
}
/** @param {Mover[]} list @returns {string[]} */
const namesOf = list => [...new Set(list.map(p => p.member.name))];

/** Wire the card (header). */
export function initLineMoveCard() {
    const byId = (/** @type {string} */ id) => document.getElementById(id);
    const card = byId('lineMoveCard'), who = byId('lineMoveWho');
    if (!card || !who) return;
    const feedback = /** @type {HTMLElement} */ (byId('lineMoveFeedback')), result = /** @type {HTMLElement} */ (byId('lineMoveResult'));
    const checkBtn = /** @type {HTMLButtonElement} */ (byId('lineMoveCheckBtn'));
    const today = () => formatISO(londonDate(Date.now()));
    /** @type {Mover[]} */ let people = movers(today());
    if (!people.length) return;
    card.hidden = false;
    who.textContent = movingWords(people.map(p => ({ name: p.member.name, from: p.from })));
    /** @type {MoveRecord[]} */ let kept = [];

    /** @param {string[]} lines @param {'ok'|'err'|'working'} tone */
    const say = (lines, tone) => {
        feedback.replaceChildren(...lines.map(l => el('p', '', l)));
        feedback.className = `huddle-feedback huddle-feedback--${tone}`;
    };
    /** @param {boolean} on */
    const lock = on => { _working = on; checkBtn.disabled = on; result.inert = on; };
    /** What the saved records are read from. */
    const since = () => people.map(p => p.from).sort()[0] ?? today();
    const standing = (/** @type {Mover} */ p) => kept.filter(r => r.memberName === p.member.name && r.moveFrom === p.from && !('undoneAt' in r));
    const moveOf = (/** @type {Mover} */ p) => {
        const days = (/** @type {'removed'|'added'|'left'} */ of) => new Set(standing(p).flatMap(r => (r[of] ?? []).map(k => k.split('|')[1])));
        const done = { gaveBack: days('removed'), added: days('added'), left: days('left') };
        const read = (/** @type {Set<string>} */ keep) => lineMoveFor({ member: p.member, change: p.change, until: p.until, records: p.records, todayStr: today(), keep, skip: p.skipped, ...done });
        const marked = read(new Set()).marked;
        return read(new Set(marked.filter(d => !p.ticked.has(d))));
    };
    /**
     * Is there anything for the admin to answer? A marked day was answered by a confirmation from before "left" was
     * recorded.
     * @param {Mover} p @param {import('./al-line-move.js').LineMove} m
     */
    const toAnswer = (p, m) => m.add.length > 0 || m.back.length > 0 || m.leaving.some(d => !m.marked.includes(d))
        || (m.marked.length > 0 && !standing(p).some(r => !Array.isArray(r.left)));

    /**
     * The answers to days still asked THAT question STAY, and the rest go: after a save that did not land, an untick
     * that vanished would book, on the next press, a day the person means to work.
     * @param {Mover} p
     */
    const keepAnswers = p => {
        const m = moveOf(p), toAdd = [...m.add.map(a => a.date), ...m.leaving].filter(d => !m.marked.includes(d));
        for (const d of [...p.ticked]) if (!m.marked.includes(d)) p.ticked.delete(d);
        for (const d of [...p.skipped]) if (!toAdd.includes(d)) p.skipped.delete(d);
    };

    /**
     * What the server holds now for these people: their leave, the moves saved, and the allowances (header).
     * @param {string[]} names @returns {Promise<Map<string, any[]>>}
     */
    const readAgain = async names => {
        const [rows, records] = await Promise.all([readMemberRecords(names), readMoveRecords(since()), requireAllowanceFigures()]);
        kept = records;
        return rows;
    };

    async function check() {
        lock(true);
        say([W.checking], 'working');
        try {
            await sessionReady;
            // THE ADMIN'S ANSWERS COME TOO, and through a failed read: a day unticked must not come back ticked and
            // be booked by the next Save.
            const before = new Map(people.map(({ member, from, ticked, skipped }) => [`${member.name}|${from}`, { ticked, skipped }]));
            people = movers(today()).map(p => ({ ...p, ...before.get(`${p.member.name}|${p.from}`) }));
            const rows = await readAgain(namesOf(people));
            for (const p of people) { p.records = rows.get(p.member.name) ?? []; keepAnswers(p); }
            void preloadSaveStore();
            say([], 'ok');
            draw();
        } catch (err) {
            const code = /** @type {{ code?: string }|null|undefined} */ (err)?.code;
            console.error('[leave move] the check failed:', code ?? 'unknown');
            result.replaceChildren();
            result.hidden = true;
            _shown = false;
            delete card?.dataset.found;
            say([code === CACHED_READ || code === ALLOWANCES_CACHED ? W.offline : W.readFailed], 'err');
        } finally { lock(false); }
    }

    /**
     * One save or Undo: locked, sent, then the person read again and the list drawn from what is there (header).
     * @param {string} name @param {string} doing @param {(me: string) => Promise<{ lines: string[], ok: boolean }>} run
     */
    async function act(name, doing, run) {
        const me = getSession()?.name;
        if (_working) return;
        if (!me) { say([W.noName], 'err'); return; }
        lock(true);
        _sending = true;
        say([doing], 'working');
        /** @type {{ lines: string[], ok: boolean }} */ let said = { lines: [W.readFailed], ok: false };
        try {
            said = await run(me);
            const rows = await readAgain([name]);
            for (const p of people.filter(x => x.member.name === name)) { p.records = rows.get(name) ?? []; keepAnswers(p); }
            draw();
        } catch (err) {
            console.error('[leave move] not read again:', /** @type {{ code?: string, name?: string }|null|undefined} */ (err)?.code ?? 'unknown');
            said = { lines: [...said.lines, W.recheckFailed], ok: false };
        } finally { _sending = false; lock(false); }
        say(said.lines, said.ok ? 'ok' : 'err');
        goToAnswer(feedback);
    }

    /** @param {import('./al-line-move-save.js').Sent} sent @param {string} name @param {string} what */
    const notSent = (sent, name, what) => (sent.why === 'changed' ? changedWords(name, sent.dates) : unconfirmedWriteLine(sent.err, what, 'the list below')
        ?? (sent.why === 'offline' ? W.saveOffline : sent.why === 'unsure' ? W.unsure : `${what === 'this Undo' ? 'Not undone' : `Nothing was saved for ${name}`}. Check your connection and try again.`));

    /** @param {Mover} p */
    const save = p => act(p.member.name, W.saving, async me => {
        const move = moveOf(p);
        const sent = await saveMove({ move, records: p.records, changedBy: me });
        return { ok: sent.ok, lines: [sent.ok ? savedWords(p.member.name, { added: move.add.map(a => a.date), removed: move.back, left: move.leaving }) : notSent(sent, p.member.name, 'this save')] };
    });
    /** @param {MoveRecord} r */
    const undo = async r => {
        if (!(await confirmDialog({ title: W.undoTitle, message: undoAsk(r), confirmLabel: W.undo, danger: true }))) return;
        await act(r.memberName, W.undoing, async me => {
            const read = await readMemberRecords([r.memberName]).catch((/** @type {{ code?: string }|null|undefined} */ err) => {
                console.error('[leave move] not read before the undo:', err?.code ?? 'unknown');
                return null;
            });
            if (!read) return { ok: false, lines: [W.undoUnread] };   // nothing was sent, and it says so
            const rows = read.get(r.memberName) ?? [];
            const out = await undoMove({ record: r, records: rows, undoneBy: me });
            // Asked again, a day left is still one they meant to work (header); `keepAnswers` drops any not asked about.
            if (out.ok) for (const k of r.left ?? []) people.find(p => p.member.name === r.memberName && p.from === r.moveFrom)?.skipped.add(k.split('|')[1]);
            return { ok: out.ok, lines: out.ok ? undoneWords(out, r.memberName, r.left?.length ?? 0) : [notSent(out, r.memberName, 'this Undo')] };
        });
    };

    /** @param {string} dates @param {string} key @param {string} words @param {Node[]} [more] */
    const tile = (dates, key, words, more = []) => {
        const li = el('li', `al-sheet-day al-sheet-day--${key}`);
        li.append(el('span', 'al-sheet-date', dates), el('span', 'al-sheet-app', words), ...more);
        return li;
    };

    /** @param {Mover} p @returns {HTMLElement} */
    function person(p) {
        const block = el('details', 'al-sheet-person fold'), head = el('summary', 'al-sheet-person-head'), body = el('div', 'al-sheet-person-body');
        const top = el('span', 'al-sheet-person-top'), figures = el('span', 'al-sheet-figures'), pills = el('span', 'al-sheet-chips');
        top.append(el('span', 'al-sheet-name', rowWords(p.member.name, people.filter(x => x.member === p.member).length > 1 ? p.from : null)));
        head.append(top, figures, pills);
        block.append(head, body);
        const move = moveOf(p), saved = standing(p);
        const button = /** @type {HTMLButtonElement} */ (el('button', 'huddle-upload-btn line-move-save'));
        button.type = 'button';
        button.addEventListener('click', () => { void save(p); });
        // The figures and the button follow the ticks; the pills say what the move did, which a tick does not change.
        const sync = () => {
            const now = moveOf(p);
            figures.textContent = allowanceWords(now);
            button.textContent = saveWords(now);
            button.setAttribute('aria-label', `${button.textContent} for ${p.member.name}`);
            button.disabled = !now.add.length && !now.back.length && !now.leaving.length;
            _ticks = people.some(x => x.ticked.size > 0 || x.skipped.size > 0);
        };
        const chips = movePills(move);
        pills.hidden = !chips.length;
        for (const c of chips) pills.append(el('span', `al-sheet-chip al-sheet-chip--${c.key}`, c.text));
        for (const h of move.holidays) {
            // One tile for the days of one kind; a marked day has its own, because it has its own tick.
            const tiles = [...KINDS.map(k => ({ ...k, dates: h[k.of].filter(d => !h.marked.includes(d)) })).filter(k => k.dates.length),
                ...h.marked.map(d => ({ of: /** @type {const} */ ('marked'), key: 'rest-day', dates: [d] }))].sort((a, b) => a.dates[0].localeCompare(b.dates[0]));
            // A single booked day needs no heading over its own date.
            const alone = h.start === h.end && tiles.length === 1 && tiles[0].dates[0] === h.start;
            if (!alone) body.append(el('p', 'al-sheet-subhead', holidayWords(h)));
            const ul = el('ul', 'al-sheet-days');
            for (const t of tiles) {
                const dates = tileDates(t.dates, alone);
                ul.append(t.of === 'marked' ? tile(dates, t.key, W.marked, [answers([tick(p.ticked, t.dates[0], W.giveBack, `${W.giveBack}: ${dayLabel(t.dates[0])}`, true, sync)])])
                    : tile(dates, t.key, KIND_WORDS[t.of](t.dates.length), t.of === 'add' ? [answers(t.dates.map(d => tick(p.skipped, d, `${W.addDay} ${tileDates([d], alone)}`, '', false, sync)))] : []));
            }
            body.append(ul);
        }
        for (const r of saved) {
            const row = el('div', 'al-sheet-last'), b = /** @type {HTMLButtonElement} */ (el('button', 'btn-action btn-secondary btn-small line-move-undo', W.undo));
            b.type = 'button';
            b.setAttribute('aria-label', `${W.undo} for ${p.member.name}`);
            b.addEventListener('click', () => { void undo(r); });
            const at = tsToMillis(r.savedAt);
            row.append(el('p', '', keptWords(r, at > 0 ? londonDate(at) : null)), b);
            body.append(row);
        }
        if (toAnswer(p, move) || move.marked.length) body.append(button);   // a day that can still be ticked can be saved
        sync();
        if (body.childElementCount) return block;   // else a row of words, never a fold that opens onto nothing
        const row = el('div', 'al-sheet-person'), said = el('div', 'al-sheet-person-head al-sheet-person-head--plain');
        said.append(...head.childNodes);
        row.append(said);
        return row;
    }

    /** @param {Node[]} boxes */
    const answers = boxes => { const wrap = el('span', 'al-sheet-answer'); wrap.append(...boxes); return wrap; };

    /**
     * One day's own answer (header).
     * @param {Set<string>} set the days answered against the default @param {string} d
     * @param {string} text @param {string} name its accessible name, where the text does not say the day
     * @param {boolean} inSet is a day in `set` a ticked one? @param {() => void} changed
     */
    function tick(set, d, text, name, inSet, changed) {
        const label = el('label'), box = /** @type {HTMLInputElement} */ (el('input'));
        box.type = 'checkbox';
        box.checked = set.has(d) === inSet;
        box.addEventListener('change', () => { if (box.checked === inSet) set.add(d); else set.delete(d); changed(); });
        if (name) box.setAttribute('aria-label', name);
        label.append(box, document.createTextNode(text));
        return label;
    }

    /** @param {string} title @param {Mover[]} list @param {boolean} [open] */
    function group(title, list, open = false) {
        const g = /** @type {HTMLDetailsElement} */ (el('details', 'al-sheet-group fold')), head = el('summary', 'al-sheet-group-head'), inside = el('div', 'al-sheet-people');
        head.append(el('h4', 'al-sheet-heading', title), el('span', 'al-sheet-count', String(list.length)));
        inside.append(...list.map(person));
        g.open = open;
        g.append(head, inside);
        return g;
    }

    /** The days to tell the clerks about, with a button that copies them. @param {string} text */
    function clerks(text) {
        const box = el('div', 'line-move-clerks'), list = el('p', 'line-move-list', text);
        const copy = /** @type {HTMLButtonElement} */ (el('button', 'roster-cancel-btn', W.copy));
        copy.type = 'button';
        copy.addEventListener('click', async () => {
            // `navigator.clipboard` can be missing outright, which throws before any promise does.
            try { await navigator.clipboard.writeText(text); copy.textContent = W.copied; } catch { copy.textContent = W.copyFailed; }
        });
        box.append(el('h4', 'al-sheet-heading', W.clerks), el('p', 'al-sheet-explain', W.clerksHow), list, copy);
        return box;
    }

    function draw() {
        const look = /** @type {Mover[]} */ ([]), done = /** @type {Mover[]} */ ([]);
        const mention = /** @type {Mover[]} */ ([]), settled = /** @type {Mover[]} */ ([]);
        _ticks = false;   // each person drawn below says whether theirs stand
        for (const p of people) {
            const m = moveOf(p), saved = standing(p).length > 0;
            if (toAnswer(p, m)) look.push(p);
            else (saved ? done : m.beside.length || m.held.length || m.costs.length ? mention : settled).push(p);
        }
        /** @type {Node[]} */ const parts = [el('p', 'al-sheet-overall', headline(namesOf(look).length, namesOf(people).length))];
        if (look.length) {
            const list = el('div', 'al-sheet-people');
            list.append(...look.map(person));
            parts.push(list);
        }
        // Open: a day this card only points out is one the admin has to be shown (owner).
        if (mention.length) parts.push(group(W.mention, mention, true));
        if (done.length) parts.push(group(W.done, done));
        if (settled.length) parts.push(group(W.settled, settled));
        const text = clerksList(kept.filter(r => people.some(p => standing(p).includes(r))));
        if (text) parts.push(clerks(text));
        result.replaceChildren(...parts);
        result.hidden = false;
        // The heading's tile says it too (operations-reports.css): orange while somebody is waiting, green when
        // nobody is.
        if (card) card.dataset.found = look.length ? 'todo' : 'done';
        _shown = true;
        checkBtn.textContent = W.again;
        checkBtn.className = 'roster-cancel-btn';
    }

    checkBtn.addEventListener('click', () => { if (!_working) void check(); });
}
