// @ts-check
/**
 * operations-al-sheet.js — the Annual Leave sheet card on operations.html: a leave file in, the app's own
 * records beside it, every difference on screen. Phases 1 and 2b of the annual leave uploader
 * (docs/DECISIONS.md → The annual leave uploader): it reads, compares and shows, and hands each person to the
 * Save (operations-al-save.js), which, for the people the admin confirms, adds the leave the app is missing,
 * removes leave the sheet lacks, writes leave over an absence or a shift answered "leave", and sets an
 * allowance that differs (al-leave-plan.js header).
 *
 * The file is made in a SESSION from the clerks' workbook (scripts/make-leave-file.mjs) and checked here by
 * the same module that made it (al-leave-file.js), so a file edited by hand is refused by its seal. Each day
 * is decided by the app's own leave rules (al-leave-compare.js) and said in words by al-leave-words.js; this
 * module only reads, wires and draws.
 *
 * ── ONE READ PER MEMBER, AND A CACHED READ IS NOT A READ ────────────────────────────────────────
 *
 * Each person's records are read whole (`where('memberName', '==', …)`) — the scope Admin settled on
 * (admin-override-coverage.js): a date window would miss next January's carried days and the worked Boxing
 * Days a year's allowance depends on — the day in lieu for working one is spent in that year or the next, a
 * chain back to the first Christmas the rules apply to (al-entitlement.js → `entitlementFor`,
 * christmas-leave.js → `boxingDayLieuDays`). And offline, Firestore does not fail: it answers from this
 * device's cache, which can be partial or empty. A comparison drawn on that would report leave "not in the
 * app" that is, so a read served from the cache stops the whole check (`refuseCachedRead`,
 * admin-override-store.js, is the same rule). A record this device saved but has not sent is read as its own
 * copy (`overrideFromSnapshot`).
 *
 * ── THE STORED ALLOWANCES ARE READ WITH THE RECORDS (owner decision) ─────────────────────────────
 *
 * The app's allowance for the sheet's year may be one stored from an earlier sheet (`alAllowances`,
 * al-contract.js), and the Boxing Day chain asks the years before it, so every year's figures up to the
 * sheet's are read first (`readAllowanceRows`) and held for the comparison (al-allowance-figures.js). The
 * rule is the records': a failed read, or one answered from this device's cache, stops the whole check,
 * because a comparison on the code's figures would offer to set an allowance already set.
 *
 * ── THE ANSWER ON SCREEN IS ALWAYS FOR THE INPUT ON SCREEN ──────────────────────────────────────
 *
 * Every new input — a file chosen, text typed or pasted, Clear — takes the old answer and status line off the
 * screen and starts a new `generation`; a file read or a check that began under an older one is dropped when
 * it settles, so no answer sits under a newer file's name and no slow read lands after a paste. The file
 * input is let go the moment its file is taken (the name and text are kept here), because an input still
 * holding a file fires no `change` when the SAME file is chosen again — so a corrected copy saved over the
 * old one, or the retry "could not be read" asks for, would do nothing.
 *
 * ── NOTHING IS KEPT ─────────────────────────────────────────────────────────────────────────────
 *
 * The file names colleagues against their leave. It is held in memory while the card shows it, and Clear
 * takes it off the screen; nothing is written to storage, and no error that could reach the Error Log carries
 * any of it — a refusal is returned and drawn, a failed read or check logs its code or error name alone,
 * never a message, which could quote the file.
 *
 * ── AN UPDATE WAITS WHILE IT IS ON SCREEN; UNSAVED ANSWERS ASK BEFORE THE PAGE IS LEFT ─────────
 *
 * `alSheetBusy()` is true while a check, a Save or an Undo runs, while an answer is on screen, and while
 * anything the Save would write is unsaved — on screen or waiting off it for the next check
 * (operations-al-save.js) — and Operations holds an update's reload on it (operations-app.js): forty people's
 * differences are a long read, and a reload half way through takes them away with no word. `alSheetUnsaved()`
 * is narrower — a tick, or an answer that writes ("Use a leave day", "Yes, leave", "Yes, remove it"), not yet
 * saved, or a Save or an Undo running — and it is what a notification tap, a drawer link, the header logo,
 * sign-out and closing the tab ask about (operations-app.js wires the question, once for the page): a check
 * saves nothing, so asking about one would be untrue. While a Save or an Undo runs every control is locked,
 * so no new input can start a check under it.
 *
 * A new input takes the answer off the screen, not the answers: Check again, a new copy and the paste box
 * each draw a new review, which takes the answers and ticks that still apply (operations-al-save.js). Only
 * Clear forgets them, and it asks first.
 */
import { sessionReady, getSession } from './session.js';
import { teamMembers } from './roster-data.js';
import { londonDate, formatISO } from './date-format.js';
import { readMemberRecords, readUploadLogs, CACHED_READ } from './al-leave-save.js';
import { readAllowanceRows, ALLOWANCES_CACHED } from './al-allowance-read.js';
import { setAllowanceFigures, ALLOWANCE_YEARS } from './al-allowance-figures.js';
import { createReview, finishPendingLog, alSaveUnsaved, forgetReview, el } from './operations-al-save.js';
import { confirmDialog } from './overlay.js';
import { readLeaveFile, describeRefusal, leaveFileAgeDays, LEAVE_FILE_MAX_AGE_DAYS, LEAVE_FILE_MAX_BYTES } from './al-leave-file.js';
import { compareLeaveFile, leaveRecordability, NEEDS_A_LOOK } from './al-leave-compare.js';
import { dayLabel, sheetWords, appWords, figuresLine, personNotes, chipsFor, totalsEntries, ageWords, CARD_WORDS,
    checkedWords, overallWords, oldWords, unplacedWords, appOnlyWords, removalNote, ASKED_CHECK_ONLY,
    SWAP_CHECK_ONLY, NEWER_NOT_ASKED, moreDaysWords, notComparedWords,
    beyondHeadWords, SAVE_WORDS, allowanceSetWords } from './al-leave-words.js';

/** The years whose stored allowances a check of `year`'s sheet reads: every one up to it (header). @param {number} year */
export const sheetAllowanceYears = year => Array.from({ length: Math.max(0, Math.min(year, ALLOWANCE_YEARS.last) - ALLOWANCE_YEARS.first + 1) },
    (_, i) => ALLOWANCE_YEARS.first + i);

let _checking = false;
let _shown = false;

/**
 * True while a check, a Save or an Undo runs, an answer is on screen, or something the Save would write
 * is unsaved, off the screen included (header) — Operations holds an update's reload on it.
 */
export function alSheetBusy() {
    return _checking || _shown || alSaveUnsaved();
}

/** True while answers or confirmations are unsaved, or a Save or an Undo runs — what leaving the page asks about. */
export const alSheetUnsaved = alSaveUnsaved;

/** The members whose records a check reads: everyone on the sheet the app can record leave for. @param {import('./al-leave-file.js').LeaveFile} file */
const namesToRead = file => file.people.map(p => p.name).filter(n => leaveRecordability(teamMembers.find(m => m.name === n), file.year) === null);

/**
 * What the card says when a read failed: offline when only this device's cache answered. The log takes its code alone (header).
 * @param {string} what @param {unknown} err @param {string} cachedCode the code that read throws for a cached answer
 */
function readFailedLine(what, err, cachedCode) {
    const code = /** @type {{ code?: string }|null|undefined} */ (err)?.code;
    console.error(`[AL sheet] reading ${what} failed:`, code ?? 'unknown');
    return code === cachedCode ? CARD_WORDS.offline : CARD_WORDS.readFailed;
}

/** The upload logs, or null when they could not be read: they say whether this copy may be saved at all, so unread, the
 *  card is a check only. @param {number} year */
async function readLogsOrNull(year) {
    try { return await readUploadLogs(year); } catch (err) {
        console.error('[AL sheet] the record of earlier Saves was not read:', /** @type {{ code?: string }|null|undefined} */ (err)?.code ?? 'unknown');
        return null;
    }
}

/**
 * Wire the card. Every element is looked up by id; a page without the card is left alone.
 * @param {{ fileReader?: (f: File) => Promise<string>, today?: () => string }} [opts]
 *        seams for the browser tests: how a picked file is read, and what today is
 */
export function initAlSheetCard(opts = {}) {
    const fileInput = /** @type {HTMLInputElement|null} */ (document.getElementById('alSheetFileInput'));
    const fileName = document.getElementById('alSheetFileName');
    const paste = /** @type {HTMLTextAreaElement|null} */ (document.getElementById('alSheetPaste'));
    const checkBtn = /** @type {HTMLButtonElement|null} */ (document.getElementById('alSheetCheckBtn'));
    const feedback = document.getElementById('alSheetFeedback');
    const result = document.getElementById('alSheetResult');
    const clearBtn = /** @type {HTMLButtonElement|null} */ (document.getElementById('alSheetClearBtn'));
    if (!fileInput || !fileName || !paste || !checkBtn || !feedback || !result || !clearBtn) return;
    const readFile = opts.fileReader ?? (f => f.text());
    // London's day, as the roster's: else a device on another zone's clock near midnight is a day out for
    // the file's age limit and the roster-week check.
    const today = opts.today ?? (() => formatISO(londonDate(Date.now())));
    /** @type {string|null} */ let fileText = null;
    /** Bumped by every new input; a read or check from an older one is dropped (header). */
    let generation = 0;
    /** Every control is locked while a Save or an Undo runs (header). */
    let locked = false;
    // The receipt after a Save is focused, so a reader at the foot of a long list is taken to it.
    feedback.tabIndex = -1;

    const sync = () => { checkBtn.disabled = _checking || locked || !(fileText ?? paste.value.trim()); };
    /** @param {string[]} lines @param {'ok'|'err'|'working'} tone */
    const say = (lines, tone) => {
        feedback.replaceChildren(...lines.map(l => el('p', '', l)));
        feedback.className = `huddle-feedback huddle-feedback--${tone}`;
    };
    const clearResult = () => {
        result.replaceChildren();
        result.hidden = true;
        clearBtn.hidden = true;
        _shown = false;
    };
    /** A new input: the old answer and status go, and anything still in flight is stale. */
    const fresh = () => { generation++; clearResult(); say([], 'ok'); };
    const dropFile = () => {
        fileText = null;
        fileInput.value = '';
        fileName.textContent = '';
        fileName.classList.remove('visible');
    };
    // Unsaved answers ask before the page is left — a phone never shows the browser's own question — through
    // `alSheetUnsaved`, which operations-app.js asks ONCE for the whole page, with the roster upload's own: wired
    // here as well, a drawer link would open two dialogs.

    // The most recent of the two ways in wins: picking a file empties the paste box, and typing
    // in the paste box lets go of the file, so the Check button never reads one while showing the other.
    fileInput.addEventListener('change', async () => {
        const f = fileInput.files?.[0];
        fresh();
        const mine = generation;
        dropFile();
        if (!f) { sync(); return; }
        paste.value = '';
        fileName.textContent = f.name;
        fileName.classList.add('visible');
        // Refused before it is read: a large file chosen by mistake is never loaded into memory.
        if (f.size > LEAVE_FILE_MAX_BYTES) { say([describeRefusal({ code: 'too-large' })], 'err'); sync(); return; }
        sync();
        /** @type {string|null} */ let text = null;
        try { text = await readFile(f); } catch { if (mine === generation) say([CARD_WORDS.unreadable], 'err'); }
        if (mine !== generation) return;   // a newer input arrived while this file was read
        fileText = text;
        sync();
    });
    paste.addEventListener('input', () => {
        fresh();
        // Typing lets go of a chosen file — one still being read included, whose read is now stale.
        if (paste.value.trim()) dropFile();
        sync();
    });

    clearBtn.addEventListener('click', async () => {
        if (alSaveUnsaved() && !(await confirmDialog({ title: SAVE_WORDS.clearTitle, message: SAVE_WORDS.clearAsk,
            confirmLabel: 'Clear', cancelLabel: 'Keep the check', danger: true }))) return;
        forgetReview();
        fresh();
        dropFile();
        paste.value = '';
        sync();
        // Clear hides itself, so focus would fall to the page: hand it to the file control, where the
        // next check starts.
        fileInput.focus();
    });

    /** Put a check's answer on screen. `told` is the Save's or Undo's receipt, in place of the check's own line; `finished`, what
     *  this check did about an earlier Save not yet recorded.
     *  @param {Omit<Parameters<typeof createReview>[0], 'me'|'hooks'>} answer @param {string[]|null} told @param {'ok'|'err'} tone @param {string|null|undefined} finished */
    const show = (answer, told, tone, finished) => {
        const { file, comparison, todayStr } = answer;
        clearResult();
        render(result, file, comparison, todayStr, createReview({ ...answer, me: getSession()?.name ?? null, hooks }));
        result.hidden = false;
        clearBtn.hidden = false;
        _shown = true;
        say([...(told ?? [checkedWords(comparison.totals.people)]), ...(finished ? [finished] : [])], told ? tone : 'ok');
    };

    /**
     * Check a file against the app and draw the answer. After a Save or an Undo it runs again with the
     * receipt to show, and with the records the Save has just read, when it has; the answers come across
     * either way, from the review's memory (operations-al-save.js).
     */
    const check = async (/** @type {string} */ text, /** @type {{ receipt?: string[]|null, tone?: 'ok'|'err', records?: Map<string, any[]>|null }} */ { receipt = null, tone = 'ok', records: given = null } = {}) => {
        const mine = generation;
        const stale = () => mine !== generation;
        const fail = (/** @type {string} */ line) => { if (!stale()) { clearResult(); say([...(receipt ?? []), line], 'err'); } };
        _checking = true;
        sync();
        if (!receipt) { clearResult(); say([CARD_WORDS.checking], 'working'); }
        try {
            const read = await readLeaveFile(text);
            if (stale()) return;
            if (!read.ok) { clearResult(); say(read.refusals.map(describeRefusal), 'err'); return; }
            const file = read.file;
            await sessionReady;
            const names = namesToRead(file);
            /** @type {Map<string, any[]>} */ let records;
            try {
                records = given ?? await readMemberRecords(names);
            } catch (err) { fail(readFailedLine('the app’s records', err, CACHED_READ)); return; }
            if (stale()) return;
            // The allowances stored from earlier sheets, read as the records are (header).
            const years = sheetAllowanceYears(file.year);
            /** @type {any[]} */ let allowanceRows = [];
            try {
                if (years.length) allowanceRows = await readAllowanceRows({ years });
            } catch (err) { fail(readFailedLine('the stored allowances', err, ALLOWANCES_CACHED)); return; }
            if (stale()) return;
            setAllowanceFigures(allowanceRows, { years });
            let logs = await readLogsOrNull(file.year);
            if (stale()) return;
            const todayStr = today();
            const comparison = compareLeaveFile({ file, members: teamMembers, recordsByName: records, todayStr });
            // An earlier Save not yet recorded is finished by the NEXT check — not by the one straight
            // after the Save, whose receipt has just said what the record did.
            const finished = logs && !receipt ? await finishPendingLog({ file, comparison, records, allowanceRows }) : null;
            if (finished) logs = await readLogsOrNull(file.year);
            if (stale()) return;
            // Recorded, but with the record of Saves unread the Undo cannot be drawn: the receipt does not
            // promise one it cannot show.
            const told = receipt && !logs ? receipt.map(l => (l === SAVE_WORDS.recorded ? SAVE_WORDS.recordedUndoLater : l)) : receipt;
            show({ file, comparison, records, logs, todayStr }, told, tone, finished);
        } catch (err) {
            // A fault, not a refusal — nothing above is meant to throw. It must not leave "Checking…" on
            // screen for good, and its message is not logged: it could quote the file (header).
            console.error('[AL sheet] the check failed:', /** @type {{ name?: string }|null|undefined} */ (err)?.name ?? 'unknown');
            // After a Save the receipt above says what was saved, so "Nothing was saved" would contradict it.
            fail(receipt ? SAVE_WORDS.recheckFailed : CARD_WORDS.failed);
        } finally {
            _checking = false;
            sync();
        }
    };

    /** @type {import('./operations-al-save.js').CardHooks} */
    const hooks = {
        say,
        lock(on) {
            locked = on;
            fileInput.disabled = on; paste.disabled = on; clearBtn.disabled = on;
            result.inert = on;
            sync();
        },
        async recheck({ receipt, tone, records = null }) {
            const text = fileText ?? paste.value;
            if (!text.trim()) { say(receipt, tone); return; }
            await check(text, { receipt, tone, records });
            feedback.focus();
        },
        // London's day now: the Save asks the copy's age again when it is pressed (operations-al-save.js → `runSave`).
        today,
    };

    checkBtn.addEventListener('click', () => {
        if (_checking || locked) return;
        const text = fileText ?? paste.value;
        if (!text.trim()) return;
        void check(text);
    });
    sync();
}

/**
 * Draw the comparison, and the Save's controls where the review puts them (operations-al-save.js).
 * Text only — every name, date and word goes in through `textContent`.
 * @param {HTMLElement} root @param {import('./al-leave-file.js').LeaveFile} file
 * @param {ReturnType<typeof compareLeaveFile>} c @param {string} todayStr
 * @param {ReturnType<typeof createReview>} review
 */
function render(root, file, c, todayStr, review) {
    const age = ageWords({ saved: file.source.clerksLastSaved, ageDays: leaveFileAgeDays(file, todayStr), maxAge: LEAVE_FILE_MAX_AGE_DAYS });
    const summary = el('div', 'al-sheet-summary');
    summary.append(el('p', 'al-sheet-age', age.line));
    // A copy the Save refuses for its age says so once, in the refusal's own words, which name the age.
    const ageRefused = review.refusal === 'too-old' || review.refusal === 'age-unknown';
    if (age.unknown && !ageRefused) summary.append(el('p', 'al-sheet-warn note-box note-box--amber', CARD_WORDS.ageUnknown));
    else if (age.old && !ageRefused) summary.append(el('p', 'al-sheet-warn note-box note-box--amber', oldWords(LEAVE_FILE_MAX_AGE_DAYS)));
    if (file.source.lastSavedByClerk === false) {
        summary.append(el('p', 'al-sheet-warn note-box note-box--amber', CARD_WORDS.notByClerk));
    }
    review.summary(summary);
    summary.append(el('p', 'al-sheet-overall', overallWords(c.totals.needsALook, c.totals.people)));
    const lines = totalsEntries(c.totals, c.people.filter(p => p.allowanceDiffers).length);
    if (lines.length) {
        const ul = el('ul', 'al-sheet-totals');
        for (const l of lines) ul.append(el('li', `al-sheet-total--${l.key}`, l.text));
        summary.append(ul);
    }
    root.append(summary);

    const needing = c.people.filter(p => p.needsALook);
    const agreeing = c.people.filter(p => !p.needsALook);
    if (needing.length) {
        root.append(el('h3', 'al-sheet-heading', CARD_WORDS.needsALook));
        const list = el('div', 'al-sheet-people');
        for (const p of needing) list.append(personBlock(p, file, review));
        root.append(list);
        const bar = review.bar();
        if (bar) root.append(bar);
    }
    // The people who agree sit in ONE closed fold that says how many. They are the reassurance, not the work:
    // open, forty folds of agreement would push who was not compared and who is missing a screen-height below
    // the people who need a look.
    if (agreeing.length) {
        const group = el('details', 'al-sheet-group');
        const head = el('summary', 'al-sheet-group-head');
        head.append(el('h3', 'al-sheet-heading', CARD_WORDS.agree), el('span', 'al-sheet-count', String(agreeing.length)));
        const list = el('div', 'al-sheet-people');
        for (const p of agreeing) list.append(personBlock(p, file, null));
        group.append(head, list);
        root.append(group);
    }
    const notChecked = [...c.notChecked, ...c.notInFile];
    if (notChecked.length) {
        root.append(el('h3', 'al-sheet-heading', CARD_WORDS.notCompared));
        const ul = el('ul', 'al-sheet-list');
        for (const n of notChecked) ul.append(el('li', '', notComparedWords(n)));
        root.append(ul);
    }
    if (c.absent.length) {
        root.append(el('h3', 'al-sheet-heading', CARD_WORDS.absent));
        // Each name one piece: else "A." / "Surname" break across lines at 320px.
        const names = el('p', 'al-sheet-names');
        // The comma between two names is its own element, read and never drawn (the shared `.visually-hidden`): each
        // name is a chip, and the commas keep a screen reader's pauses. Never a font-size of 0 on the list: it would
        // hide any plain words added to the list later without a sound.
        c.absent.forEach((/** @type {string} */ n, /** @type {number} */ i) => names.append(...(i ? [el('span', 'al-sheet-sep visually-hidden', ', ')] : []), el('span', 'al-sheet-whole', n)));
        root.append(names);
    }
    if (file.unplacedSundayTags > 0) {
        root.append(el('p', 'al-sheet-note', unplacedWords(file.unplacedSundayTags)));
    }
    root.append(el('p', 'al-sheet-note', review.note()));
}

/**
 * One person: their figures and chips on the summary row, their days inside — and, for a person who
 * needs a look, the review's question on each day it asks about and their confirmation at the foot.
 * @param {import('./al-leave-compare.js').PersonComparison} p @param {import('./al-leave-file.js').LeaveFile} file
 * @param {ReturnType<typeof createReview>|null} review
 */
function personBlock(p, file, review) {
    const year = file.year;
    const block = el('details', 'al-sheet-person');
    const summary = el('summary', 'al-sheet-person-head');
    const top = el('span', 'al-sheet-person-top');
    top.append(el('span', 'al-sheet-name', p.name), el('span', 'al-sheet-grade', p.grade));
    summary.append(top, el('span', 'al-sheet-figures', figuresLine(p)));
    const chips = chipsFor(p.counts, p.allowanceDiffers);
    if (chips.length) {
        const row = el('span', 'al-sheet-chips');
        for (const ch of chips) row.append(el('span', `al-sheet-chip al-sheet-chip--${ch.key}`, ch.text));
        summary.append(row);
    }
    block.append(summary);

    const body = el('div', 'al-sheet-person-body');
    for (const note of personNotes(p, year)) body.append(el('p', 'al-sheet-explain', note));
    // An allowance the Save can set from the sheet, or why it won't (al-leave-compare.js → `allowanceSet`).
    if (p.allowanceSet) body.append(el('p', 'al-sheet-explain al-sheet-allowance', allowanceSetWords(p.allowanceSet, { checkOnly: !review || !!review.refusal })));
    const differing = p.days.filter(d => NEEDS_A_LOOK.includes(d.state));
    const rest = p.days.filter(d => !NEEDS_A_LOOK.includes(d.state));
    if (differing.length) body.append(dayList(differing, year, review ? (d, li) => review.day(p, d, li) : null,
        review ? d => review.asks(p, d.date) : null));
    if (p.appOnly.length) {
        body.append(el('p', 'al-sheet-subhead', CARD_WORDS.appOnlyHead));
        // A card that cannot be saved is a check only (its note says so), so no line here may promise a Save,
        // and leave over a swapped or changed day is not asked about there: no answer could be saved (`removalNote`).
        const checkOnly = !!review?.refusal;
        body.append(extraList(p.appOnly.map(a => [a.date, appOnlyWords(a.chargedTo), removalNote(a, { checkOnly }), a.removal]), 'app-only',
            review ? (date, li) => review.appOnlyDay(p, date, li) : null));
    }
    if (p.beyond.length) {
        body.append(el('p', 'al-sheet-subhead', beyondHeadWords(year)));
        body.append(extraList(p.beyond.map(d => [d, CARD_WORDS.beyondDay]), 'beyond'));
    }
    if (rest.length) {
        const more = el('details', 'al-sheet-more');
        more.append(el('summary', '', moreDaysWords(rest.length)));
        more.append(dayList(rest, year));
        body.append(more);
    }
    // A person whose only days are column E's undated ones has days on the sheet: the note above says so.
    if (!p.days.length && !p.appOnly.length && !p.beyond.length && !((p.sheet?.undated ?? 0) > 0)) body.append(el('p', 'al-sheet-explain', CARD_WORDS.noDays));
    review?.person(p, body);
    block.append(body);
    return block;
}

/**
 * @param {import('./al-leave-compare.js').DayComparison[]} days @param {number} year
 * @param {((d: any, li: HTMLElement) => void)|null} [onDay] what the review adds to a day's row
 * @param {((d: any) => 'asked'|'check-only'|null)|null} [asks] whether the review puts the day's question
 *   (`review.asks`): its words end with the question only where it is asked, and a check only says why it is not
 */
function dayList(days, year, onDay = null, asks = null) {
    const ul = el('ul', 'al-sheet-days');
    for (const d of days) {
        const li = el('li', `al-sheet-day al-sheet-day--${d.state}`);
        const asked = asks?.(d) ?? null;
        li.append(el('span', 'al-sheet-date', dayLabel(d.date)),
            el('span', 'al-sheet-sheet', sheetWords(d.foundIn, d.kind)),
            el('span', 'al-sheet-app', appWords(d, year, asked === 'asked')));
        if (asked === 'check-only') {
            li.append(el('span', 'al-sheet-removal al-sheet-removal--stays', d.shiftQuestion || d.absenceQuestion ? ASKED_CHECK_ONLY : SWAP_CHECK_ONLY));
        }
        // A shift or an absence recorded after the clerks' copy: not asked, and the row says why (al-leave-compare.js).
        if (d.newerRecord) li.append(el('span', 'al-sheet-removal al-sheet-removal--stays', NEWER_NOT_ASKED));
        onDay?.(d, li);
        ul.append(li);
    }
    return ul;
}

/**
 * Days the sheet does not have, each with what the app says of it, and — for leave the app has — whether
 * a Save removes it (`removalNote`). The verdict rides as a data attribute so a test can read it.
 * @param {Array<[string, string, string?, string?]>} rows date, words, the Save's note, the verdict
 * @param {string} kind
 * @param {((date: string, li: HTMLElement) => void)|null} [onDay] what the review adds to a day's row: its question
 */
function extraList(rows, kind, onDay = null) {
    const ul = el('ul', 'al-sheet-days');
    for (const [date, words, note = '', verdict = ''] of rows) {
        const li = el('li', `al-sheet-day al-sheet-day--${kind}`);
        li.append(el('span', 'al-sheet-date', dayLabel(date)), el('span', 'al-sheet-app', words));
        if (note) li.append(el('span', `al-sheet-removal al-sheet-removal--${verdict === 'remove' ? 'goes' : 'stays'}`, note));
        if (verdict) li.dataset.removal = verdict;
        onDay?.(date, li);
        ul.append(li);
    }
    return ul;
}
