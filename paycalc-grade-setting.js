// @ts-check
/**
 * paycalc-grade-setting.js — the member's GRADE SETTING on this device, and the page's grade controls.
 *
 * Owns: the setting ('roster', the default, or a grade the member chose from a payslip on), the signed-in member, a
 * payslip's grade days, saving and loading the setting (with the ONE conversion of a grade saved before grades had
 * dates), and what the page says about it: the grade prompt, the roster's line and the one-time note.
 * Does NOT own the rules (paycalc-grade.js, pure), the rates, or the rest of Settings (paycalc-settings.js, which
 * imports this: never import it here, import-graph.test.mjs holds that direction).
 */

import { GRADES, calcProRateFactor } from './paycalc-calc.js';
import { currentPeriodNum, periodByNum, todaysPeriodNum, visiblePeriods, appendPayslipOptions, offerRecordedPayslip } from './paycalc-periods.js';
import { SK } from './paycalc-migrations.js';
import { getSession } from './session.js';
import { teamMembers, gradeForRole } from './roster-data.js';
import { roleOn, rolesInRange } from './roster-roles.js';
import {
  FROM_ROSTER, gradeDays, byDays, settingFromLegacy, rosterStretches, rosterGradeLine, gradeChangeNote,
  payslipPriced, unpricedPayslipLine, chosenGrade, chooseAnotherGrade, gradeFromText, parseGradeFrom, earlierGradeLine,
} from './paycalc-grade.js';
import { lsGet, lsSet, lsDel, lsGetChecked } from './ls.js';
import { paySetVerified, payDelVerified } from './paycalc-store.js';
import { setStatus } from './status-text.js';
import { formatDayMonthYear, londonNow } from './date-format.js';
/** @typedef {import('./paycalc-periods.js').Period} Period */

// ── THE GRADE SETTING, AND A PAYSLIP'S GRADE DAYS ──
// Read on every keystroke, so it is cached until a save or a load changes it.
/** @type {import('./paycalc-grade.js').GradeSetting|null} */
let _gradeCache = null;
/**
 * The member's grade setting. A grade with no `from` READS as covering every payslip until a load migrates it
 * (settingFromLegacy).
 * @returns {import('./paycalc-grade.js').GradeSetting}
 */
export function getGradeSetting() {
  if (_gradeCache) return _gradeCache;
  return readGradeSetting() ?? { grade: FROM_ROSTER, from: 0 };
}

/** Storage refused a read of the setting since the last load, so the roster's grade was answered for a setting nobody
 *  read. @type {boolean} */
let _gradeRefused = false;

/**
 * Has every read of the grade setting since the last load worked? If not, a payslip was priced on the roster's grade
 * for a setting nobody read (invariant 1), so the page goes unread (paycalc-unread.js) until Try again loads it.
 * @returns {boolean}
 */
export function gradeSettingRead() { return !_gradeRefused; }

/**
 * The setting as storage holds it, CACHED, or null and nothing cached when storage refused a read: "could not read" is
 * never the roster's default. `loadGradeSetting` refuses on it; any other caller gets the roster's grade for that one
 * ask, the refusal is remembered, and the next ask reads again.
 * @returns {import('./paycalc-grade.js').GradeSetting|null}
 */
function readGradeSetting() {
  const gRead = lsGetChecked(SK.grade), fromRead = lsGetChecked(SK.gradeFrom);
  if (!gRead.ok || !fromRead.ok) { _gradeRefused = true; return null; }
  const g = gRead.value || '';
  _gradeCache = Object.hasOwn(GRADES, g)   // a stored "constructor" is no grade
    ? { grade: g, ...parseGradeFrom(fromRead.value) }
    : { grade: FROM_ROSTER, from: 0 };
  return _gradeCache;
}
/** Forget the cached setting. */
function invalidateGrade() { _gradeCache = null; }

/**
 * The grades a payslip's days were worked under, for the member this page is for. With nobody the roster holds, the page
 * has already refused before anything is priced, and one it was built for is held (`holdPageMember`), so CEA stands in
 * only for test harnesses and the instant before that paints.
 * @param {Period|null|undefined} p
 * @returns {import('./paycalc-grade.js').GradePart[]}
 */
export function gradeDaysFor(p) {
  if (!p) return [];
  const parts = gradeDays(getLoggedMember(), p, getGradeSetting());
  return parts.length ? parts : [{ grade: 'cea', days: 28 }];
}

/**
 * Can the signed-in member's payslip be priced, every one of its days under a grade with rates? A member is admitted by
 * the role AT THE TIME, so one that cannot may be on screen: its figures are refused, never priced as CEA.
 * @param {Period|null|undefined} p @returns {boolean}
 */
export function isPeriodPriced(p) { return !!p && payslipPriced(gradeDaysFor(p)); }

/**
 * What an unpriceable payslip says in place of its figure, naming the nearest one the member can see that CAN be
 * priced: the latest before it, else the first after. '' for a payslip that can be priced.
 * @param {Period|null|undefined} p @returns {string}
 */
export function unpricedLineFor(p) {
  const m = getLoggedMember();
  if (!p || !m || isPeriodPriced(p)) return '';
  const priced = /** @type {any[]} */ (visiblePeriods().filter(/** @param {Period|null|undefined} x */ x => isPeriodPriced(x)));
  const near = [...priced].reverse().find(x => x.num < p.num) ?? priced.find(x => x.num > p.num);
  return unpricedPayslipLine({ stretches: rosterStretches(m, p.start, p.cutoff), start: p.start, cutoff: p.cutoff, nearest: near?.payday ?? null });
}

/**
 * Contracted hours for a payslip, by its grades' days. Without a payslip, a chosen grade's, else CEA's. An unpriceable
 * payslip still has hours to cap the Hours card's boxes by, though no figure is priced from them.
 * @param {Period|null|undefined} [p]
 * @returns {number}
 */
export function getContr(p) {
  if (!p) return GRADES[getGradeSetting().grade]?.contr ?? GRADES.cea.contr;
  return byDays(gradeDaysFor(p), g => GRADES[g]?.contr) ?? GRADES.cea.contr;
}

/**
 * Contracted hours for the period, pro-rated if the logged-in member started mid-period.
 * @param {Period|null|undefined} p
 * @returns {number}
 */
export function getEffectiveContr(p) {
  const base = getContr(p), factor = getProRateFactor(p);
  return factor === 1 ? base : Math.round(base * factor);
}

/** The fraction of the period the logged-in member was employed for. @param {Period|null|undefined} p */
export function getProRateFactor(p) {
  const member = p ? getLoggedMember() : null;
  return !p || member?.noProRate ? 1 : calcProRateFactor(member?.startDate, p.start, p.cutoff);
}

/** The member one pass is for, looked up once (`asSignedInMember`); null between passes.
 *  @type {{ member: import('./roster-data.js').TeamMember|null }|null} */
let _pass = null;

/**
 * Run one synchronous pass over the page with the signed-in member looked up ONCE. Pricing asks who is signed in for
 * every payslip of every year, several times over: hundreds of storage reads on each key pressed. Nothing can sign in or
 * out part-way through a synchronous pass, so one answer is the right answer; never hold it over an await.
 * @template T @param {() => T} run @returns {T}
 */
export function asSignedInMember(run) {
  if (_pass) return run();
  _pass = { member: getLoggedMember() };
  try { return run(); } finally { _pass = null; }
}

/** Whose figures are on this page. @type {import('./roster-data.js').TeamMember|null} */
let _held = null;
/**
 * Hold the member this page was built for, once its storage is keyed to them (`setPaycalcNamespace`). A session that runs
 * out with the page open, or one refused read of it, then answers nobody: priced on that, a CES or a joiner was shown, and
 * SAVED, a full-time CEA's pay. Another person signing in reloads the page (page-session.js).
 * @param {import('./roster-data.js').TeamMember|null} member
 */
export function holdPageMember(member) { _held = member; }

/** The teamMembers entry for the signed-in member, or for the one the page was built for once nobody can be read; null for neither. */
export function getLoggedMember() {
  if (_pass) return _pass.member;
  const name = getSession()?.name;
  return name ? teamMembers.find(m => m.name === name) || null : _held;
}

// ── A ROSTER GRADE THAT DIFFERS FROM A CHOSEN ONE IS ASKED ABOUT, NEVER APPLIED (owner decision) ──
// A grade the member CHOSE outranks the roster: applying the roster's silently would overwrite a deliberate setting
// (somebody acting up, or a roster row not yet corrected). The page ASKS, once, and remembers a "Keep" against the
// grade it declined, so the question returns only if the roster later names a different one.
const GRADE_NAMES = /** @type {Record<string, string>} */ ({
  cea: 'Customer Experience Ambassador',
  ces: 'Customer Experience Supervisor',
});

/**
 * The roster's grade to offer, or null when there is nothing to ask: no chosen grade, a role with no confirmed rates,
 * the two agree, or the member already kept their own over THIS roster grade. PURE.
 *
 * `role` may be the LIST of roster grades over the payslip on screen: a member promoted part-way through holds both,
 * and a saved grade that is EITHER is not contradicted. A payslip spanning two grades offers neither, since one grade
 * cannot price it.
 * @param {string|null|undefined} stored - the grade the member chose, if it covers the payslip on screen
 * @param {string|null|undefined|Array<string|null|undefined>} role - the member's roster role, or roles
 * @param {string|null|undefined} kept - the roster grade the member last declined, if any
 * @returns {string|null}
 */
export function gradeToOffer(stored, role, kept) {
  if (!stored || !GRADES[stored]) return null;
  const grades = [...new Set((Array.isArray(role) ? role : [role]).map(r => gradeForRole(r)))];
  if (grades.includes(/** @type {any} */ (stored))) return null;
  if (grades.length !== 1) return null;
  const rosterGrade = grades[0];
  if (!rosterGrade || !GRADES[rosterGrade]) return null;
  if (kept === rosterGrade) return null;
  return rosterGrade;
}

/**
 * The payslip the grade question is about: the one on screen, or before the selector is built the one being earned
 * today. A question ALREADY ASKED stays about the payslip it was asked of, or its buttons would find nothing to ask
 * after the member turned to another.
 * @param {HTMLElement} box  #gradePrompt @returns {number}
 */
function askedPayslip(box) {
  return (!box.hidden && Number(box.dataset.asked)) || currentPeriodNum() || todaysPeriodNum();
}

/**
 * The member's roster grades over the payslip the question is about, from the dated `roleHistory`.
 * @param {number} num @returns {Array<string|undefined>|undefined}
 */
function rosterRolesOnScreen(num) {
  const m = getLoggedMember();
  if (!m) return undefined;
  const p = periodByNum(num);
  return p ? rolesInRange(m, p.start, p.cutoff).map(r => r.role) : [roleOn(m, londonNow())];
}

/**
 * The grade the member CHOSE, when it covers the payslip the question is about, else null.
 * @param {number} num @returns {string|null}
 */
function chosenGradeOnScreen(num) { return chosenGrade(getGradeSetting(), num); }

/**
 * Paint the grade prompt. `mayShow` is true only on load: a member who changes the Grade box has just answered the
 * question, so a save may HIDE the prompt but never raise it. An answered prompt keeps its confirmation until reload.
 * @param {boolean} [mayShow]
 */
function renderGradePrompt(mayShow = false) {
  const box = document.getElementById('gradePrompt');
  if (!box?.dataset || box.dataset.answered) return;
  const num = askedPayslip(box);
  const offer = gradeToOffer(chosenGradeOnScreen(num), rosterRolesOnScreen(num), lsGet(SK.gradeKept));
  if (!offer) { box.hidden = true; return; }
  if (!mayShow && box.hidden) return;
  const current = /** @type {string} */ (chosenGradeOnScreen(num));
  const text = document.getElementById('gradePromptText');
  const use = document.getElementById('gradePromptUse');
  const keep = document.getElementById('gradePromptKeep');
  if (!text || !use || !keep) return;
  text.textContent = `The roster lists you as ${offer.toUpperCase()} (${GRADE_NAMES[offer]}), `
    + `but this calculator is using ${current.toUpperCase()} rates.`;
  use.textContent = `Use ${offer.toUpperCase()} rates`;
  keep.textContent = `Keep ${current.toUpperCase()}`;
  if (!box.dataset.wired) {
    box.dataset.wired = '1';
    use.addEventListener('click', () => answerGradePrompt(box, 'use'));
    keep.addEventListener('click', () => answerGradePrompt(box, 'keep'));
  }
  box.dataset.asked = String(num);
  box.hidden = false;
}

/** Did the last `saveGradeSetting` keep the grade? Set false before a save is asked for, so one that never ran reads as
 *  not kept. */
let _gradeKept = false;
/** The setting the save now running must write WHOLE, its dates included: what a "Use" chose, or what to put back when
 *  one was not kept. Null for a grade picked in the box. */
let _exact = /** @type {import('./paycalc-grade.js').GradeSetting|null} */ (null);

/** "the 18 December 2026 payslip". @param {number} num @returns {string} */
export function payslipWords(num) {
  const p = periodByNum(num);
  return p ? `the ${formatDayMonthYear(p.payday)} payslip` : 'an earlier payslip';
}

/**
 * What "Use" chooses: the roster, whose dated grades then price every payslip. But somebody back from acting up has payslips
 * BEFORE this one at a grade the roster knows nothing of, and it re-priced them (review, 27 Dec 2026): there it is a second
 * choice, from this payslip. Not for a choice covering every payslip they can see, nor across a change the roster has dated.
 * @param {import('./paycalc-grade.js').GradeSetting} setting @param {number} num @param {string} offer
 * @returns {import('./paycalc-grade.js').GradeSetting}
 */
function settingForUse(setting, num, offer) {
  const roster = { grade: FROM_ROSTER, from: 0 }, m = getLoggedMember();
  const start = Math.min(...[...(setting.before ?? []), setting].map(c => c.from)), since = periodByNum(start), now = periodByNum(num);
  if (!m || !since || !now || start <= (visiblePeriods()[0]?.num ?? 0) || start >= num) return roster;
  const grades = new Set(rolesInRange(m, since.start, now.cutoff).map(r => gradeForRole(r.role)));
  return grades.size > 1 ? roster : chooseAnotherGrade(setting, offer, num);
}

/**
 * The member's answer. "Use" sets the Grade box and ANNOUNCES the change, so the page's own handler re-prices
 * everything a grade touches. "Keep" remembers the roster grade it declined. Either way one line says what happened and
 * takes focus: the button just pressed is gone.
 *
 * NEVER "✓" OVER A SAVE THAT DID NOT LAND: the box would say "From the roster" over the stored grade the page goes on
 * pricing at. So the box is put back (announced, so everything is priced back), the question stays open, and it says
 * what the Settings card said.
 *
 * THE PUT-BACK RESTORES THE WHOLE SETTING, the grade AND the payslip it starts from. A "Use" can be half kept, and a
 * put-back taken for a first choice would re-date the member's grade from the payslip on screen (invariant 17). So the
 * setting is captured before anything is dispatched and written back exactly (`_exact`).
 * @param {HTMLElement} box @param {'use'|'keep'} answer
 */
function answerGradePrompt(box, answer) {
  const num = askedPayslip(box);
  const chosen = chosenGradeOnScreen(num);
  const offer = gradeToOffer(chosen, rosterRolesOnScreen(num), lsGet(SK.gradeKept));
  const done = document.getElementById('gradePromptDone');
  if (!offer || !done) { box.hidden = true; return; }
  box.dataset.answered = '1';   // first: the save repaints the prompt, which an answer stops
  let earlier = '';
  if (answer === 'use') {
    const sel = /** @type {HTMLSelectElement|null} */ (document.getElementById('gradeSelect'));
    if (sel) {
      const before = sel.value;
      const prior = { ...getGradeSetting() };   // read BEFORE the first save moves it
      const use = settingForUse(prior, num, offer);
      _gradeKept = false;
      sel.value = use.grade;
      _exact = use;
      try { sel.dispatchEvent(new Event('change', { bubbles: true })); } finally { _exact = null; }
      if (use.grade !== FROM_ROSTER) earlier = `, from ${payslipWords(num)}. The ones before it keep the grade you chose: if that was wrong too, choose “From the roster” in Your Settings`;
      if (!_gradeKept) {
        // Read the refusal BEFORE restoring: a restore that saves clears the Settings card's line.
        const refused = document.getElementById('settingsSaveFeedback')?.textContent?.trim()
          || '⚠ Not saved — your grade was not changed. Try again.';
        delete box.dataset.answered;
        sel.value = before;
        _exact = prior.grade === before ? prior : null;
        try { sel.dispatchEvent(new Event('change', { bubbles: true })); } finally { _exact = null; }
        setStatus(done, refused);
        done.hidden = false;
        return;
      }
    }
    setStatus(done, `✓ Now using ${offer.toUpperCase()} rates${earlier}.`);
  } else {
    lsSet(SK.gradeKept, offer);
    setStatus(done, `✓ Keeping ${String(chosen).toUpperCase()} rates. You can change your grade in Your Settings.`);
  }
  for (const id of ['gradePromptText', 'gradePromptActions']) {
    const el = document.getElementById(id);
    if (el) el.hidden = true;
  }
  done.hidden = false;
  done.focus();
}

// ── WHAT THE ROSTER SAYS, IN WORDS, and once that a change of grade needs nothing doing ──
/**
 * The roster's grades over every payslip the member can see, as dated stretches. [] with nobody signed in, or before
 * the payslip list exists.
 * @returns {import('./paycalc-grade.js').RosterStretch[]}
 */
function rosterStretchesOnScreen() {
  const m = getLoggedMember();
  const vis = visiblePeriods();
  if (!m || !vis.length) return [];
  return rosterStretches(m, vis[0].start, vis[vis.length - 1].cutoff);
}

/** The line under the Grade box: what "From the roster" means for THIS member, with its dates. */
function renderGradeRosterLine() {
  const el = document.getElementById('gradeRosterLine');
  if (!el) return;
  const text = rosterGradeLine(rosterStretchesOnScreen());
  el.textContent = text;
  el.hidden = !text;
}

/**
 * The one-time note for a member whose roster grade changes within the payslips they can see: nothing needs doing, as
 * each payslip is priced at the grade held on its days. Only while the roster decides, and only for a member the page
 * prices. "OK" remembers the change on this device and gives way to a line that takes focus: the button is gone.
 * `mayShow` false is a re-read part-way through a visit, which may take the note down, never put it up.
 * @param {boolean} [mayShow]
 */
function renderGradeNote(mayShow = true) {
  const box = document.getElementById('gradeNote');
  if (!box?.dataset || box.dataset.answered) return;
  const m = getLoggedMember();
  const note = (m && gradeForRole(m.role) && getGradeSetting().grade === FROM_ROSTER)
    ? gradeChangeNote(rosterStretchesOnScreen(), londonNow())
    : null;
  if (!note || lsGet(SK.gradeNote) === note.key) { box.hidden = true; return; }
  if (!mayShow && box.hidden) return;
  const text = document.getElementById('gradeNoteText');
  const ok = document.getElementById('gradeNoteOk');
  const done = document.getElementById('gradeNoteDone');
  if (!text || !ok || !done) return;
  text.textContent = note.text;
  box.dataset.key = note.key;
  if (!box.dataset.wired) {
    box.dataset.wired = '1';
    ok.addEventListener('click', () => {
      lsSet(SK.gradeNote, box.dataset.key || '');
      box.dataset.answered = '1';
      setStatus(done, '✓ Your grade’s dates are in Your Settings, under Grade.');
      for (const id of ['gradeNoteText', 'gradeNoteActions']) {
        const el = document.getElementById(id);
        if (el) el.hidden = true;
      }
      done.hidden = false;
      done.focus();
    });
  }
  box.hidden = false;
}

/**
 * Build and set the "from which payslip?" control, shown only while a grade is chosen by hand. It names the payslip ON
 * RECORD, offered ahead of the list when it is before the first the member can see, so the next save KEEPS it: never
 * clamped to the first on the list, which would re-date the grade (owner decision). A grade with no date yet names the
 * first on the list. Otherwise it names the payslip on screen, or before the selector exists the one being earned
 * today; a page LOAD builds it that way, so a first choice rebuilds it (`saveGradeSetting`).
 * @param {import('./paycalc-grade.js').GradeSetting} setting @param {number} [start]  where a first choice starts
 */
function buildGradeFromSelect(setting, start) {
  const sel = /** @type {HTMLSelectElement|null} */ (document.getElementById('gradeFrom'));
  if (!sel) return;
  const vis = visiblePeriods();
  sel.innerHTML = '';
  appendPayslipOptions(sel, vis);
  const chosen = setting.grade !== FROM_ROSTER && !!GRADES[setting.grade];
  const recorded = chosen ? (setting.from || vis[0]?.num || null) : null;
  offerRecordedPayslip(sel, recorded);
  sel.value = String(recorded ?? (start || currentPeriodNum() || todaysPeriodNum()));
  gradeFromShown();
  renderEarlierGrades(setting);
}

/** Under it, what decides the payslips before it (`earlierGradeLine`). @param {import('./paycalc-grade.js').GradeSetting} setting */
function renderEarlierGrades(setting) {
  const el = document.getElementById('gradeFromEarlier');
  if (!el) return;
  el.textContent = earlierGradeLine(setting, payslipWords);
}

/** The "from which payslip?" field shows only while the Grade box holds a grade chosen by hand. */
function gradeFromShown() {
  const v = /** @type {HTMLSelectElement|null} */ (document.getElementById('gradeSelect'))?.value;
  document.getElementById('gradeFromField')?.classList?.toggle('hidden', !(v && GRADES[v]));
}

/** The payslip "from which payslip?" names, or 0 for none. */
function pickedFrom() {
  const el = /** @type {HTMLSelectElement|null} */ (document.getElementById('gradeFrom'));
  return el && el.selectedIndex !== -1 ? Number(el.value) : 0;
}

// ── SAVING AND LOADING THE SETTING ──
/** A grade picked over one chosen before (`chooseAnotherGrade`), both halves or neither: its date alone would re-price
 *  the old grade's payslips. @param {import('./paycalc-grade.js').GradeSetting} stored @param {string} grade @param {number} from */
function saveAnotherGrade(stored, grade, from) {
  const next = chooseAnotherGrade(stored, grade, from);
  const ok = paySetVerified(SK.gradeFrom, gradeFromText(next)) && paySetVerified(SK.grade, grade);
  if (ok) buildGradeFromSelect(next); else paySetVerified(SK.gradeFrom, gradeFromText(stored));
  return ok;
}

/** A grade the device did not keep, and the payslip it was picked on. It stays in the box, so the next edit saves it again,
 *  perhaps on another payslip, and that one would have become its start. @type {{ grade: string, num: number }|null} */
let _notKept = null;
/** Where a grade picked in the box starts. @param {string} grade @param {number} pNum  the payslip on screen */
const startFor = (grade, pNum) => (_notKept?.grade === grade && _notKept.num) || pNum || todaysPeriodNum();
/** Remember how a save of the grade ended. @param {boolean} ok @param {string} grade @param {number} start */
function noteGradeSave(ok, grade, start) {
  _gradeKept = ok;   // the grade alone, not the settings saved beside it
  _notKept = ok || _exact || !GRADES[grade] ? null : { grade, num: start };
}

/** The grade's two boxes as this tab last painted or saved them, and what was stored then (paycalc-settings.js → `_last`, and why): a tab that had
 *  missed another's promotion put the old grade back when a loan was ticked, and re-priced every payslip since. @type {{ shown: string, stored: string }|null} */
let _seen = null;
export function _forgetGradeForTest() { _seen = null; }
const _gradeBoxes = () => ['gradeSelect', 'gradeFrom'].map(id => /** @type {HTMLSelectElement|null} */ (document.getElementById(id))?.value ?? '').join('|');
/** The grade and its date as stored, or null where either could not be read. */
const _gradeStored = () => { const reads = [SK.grade, SK.gradeFrom].map(k => lsGetChecked(k)); return reads.every(r => r.ok) ? reads.map(r => r.value ?? '').join('|') : null; };
/** A grade picked here and not kept may have been kept by half, the grade or its date, so the next save writes whatever the boxes say. @param {boolean} [ok] */
const noteGradeSeen = (ok = true) => {
  const shown = _gradeBoxes(), stored = ok ? _gradeStored() : null;
  if (stored !== null) _seen = { shown, stored };
  else if (ok || _seen?.shown !== shown) _seen = null;
};
/** Has another tab saved a grade since this one last read or saved it? */
export const gradeChangedElsewhere = () => { const now = _seen && _gradeStored(); return now !== null && now !== _seen?.stored; };
/** …and nobody has touched the boxes here: theirs stands. */
const gradeIsTheirs = () => gradeChangedElsewhere() && _seen?.shown === _gradeBoxes();

/**
 * Save the setting from the Grade box and its "from which payslip?". Called FIRST by saveSettings, because every helper
 * after it that prices a payslip must read the NEW setting. A chosen grade covers every payslip from the one #gradeFrom
 * names; a select with NOTHING chosen states nothing, so it never overwrites the record.
 *
 * A GRADE STARTS FROM THE PAYSLIP ON SCREEN WHEN IT IS CHOSEN, the first or a later one (owner, 27 Dec 2026): a second
 * took the first's date, and re-priced payslips worked before the change. Until a first choice #gradeFrom is hidden and
 * holds the payslip being earned TODAY, so it is rebuilt first, or an older payslip on screen would stay at the old
 * grade's rates.
 *
 * …WHICH NEEDS THE STORED GRADE READ: a refused read taken for "the roster" would store a new date over an
 * already-dated grade. So a grade picked while the stored one cannot be read is not saved at all (false).
 * @param {number} pNum  the payslip on screen (0 before the selector exists)
 * @returns {boolean} false when a write did not read back: the Settings card says it was not saved
 */
export function saveGradeSetting(pNum) {
  if (gradeIsTheirs()) return true;
  const saved = /** @type {HTMLSelectElement} */ (document.getElementById('gradeSelect')).value;
  let ok = true;
  const start = startFor(saved, pNum);
  // A "Use", or its put-back, brings its own dates; only a grade picked in the box starts on screen.
  const restore = _exact?.grade === saved ? _exact : null;
  // CHECKED wherever it decides the date: null only when storage refused it.
  const stored = restore || !GRADES[saved] ? null : (_gradeCache ?? readGradeSetting());
  const held = chosenGrade(stored, Infinity);
  if (GRADES[saved] && !restore && !stored) ok = false;   // never re-dated
  else if (stored && held && held !== saved) ok = saveAnotherGrade(stored, saved, start);
  else if (saved === FROM_ROSTER || GRADES[saved]) {
    if (restore) buildGradeFromSelect(restore);
    else if (stored && stored.grade === FROM_ROSTER) buildGradeFromSelect(stored, start);
    ok = paySetVerified(SK.grade, saved) && ok;
    const picked = pickedFrom();
    if (saved === FROM_ROSTER) ok = payDelVerified(SK.gradeFrom) && ok;
    else if (restore) ok = paySetVerified(SK.gradeFrom, gradeFromText(restore)) && ok;
    else if (picked) {
      const dated = { ...stored, grade: saved, from: picked };
      ok = paySetVerified(SK.gradeFrom, gradeFromText(dated)) && ok;
      renderEarlierGrades(dated);
    }
    else {   // CHECKED: a refused read is not "no date"
      const fromRead = lsGetChecked(SK.gradeFrom);
      if (!fromRead.ok) ok = false;
      else if (fromRead.value == null) ok = paySetVerified(SK.gradeFrom, String(start)) && ok;
    }
  }
  noteGradeSave(ok, saved, start);
  invalidateGrade();
  gradeFromShown();
  renderGradePrompt();
  noteGradeSeen(ok);
  return ok;
}

/**
 * Load the setting and paint everything that shows it. Start-up runs this BEFORE the payslip selector is built, so read
 * no payslip on screen here. A grade saved before grades had dates is converted ONCE (settingFromLegacy): one the
 * roster itself gives them hands over to the roster; one they kept over it, or it never gives them, stays as it was. A
 * first visit never writes down whichever grade happens to be current, which would re-price a promoted member's past.
 *
 * A CHOSEN grade the roster disagrees with is ASKED about here (owner decision), the only moment the prompt may appear.
 * `mayAsk: false` is a re-read part-way through a visit, which may take the prompt or note down but never raises one
 * under the member's finger.
 * @param {{ mayAsk?: boolean }} [o]
 * @returns {boolean} false when storage refused a read: nothing was converted or painted
 */
export function loadGradeSetting({ mayAsk = true } = {}) {
  invalidateGrade();
  _notKept = null;   // the box is painted from storage again
  // CHECKED: a refused read of the date would take a dated grade for an undated one and convert it, re-dating the
  // member's choice. False makes loadSettings withhold the estimate until Try again.
  const reads = [SK.grade, SK.gradeFrom, SK.gradeKept].map(k => lsGetChecked(k));
  if (!reads.every(r => r.ok)) return false;
  const [saved, savedFrom, kept] = reads.map(r => r.value);
  // NOTHING SAVED IS LEFT AS NOTHING: it already reads as the roster's, and written down, merely opening the page would
  // store "Your settings" that a backup restore then warns about (invariant 11).
  if (saved != null && saved !== FROM_ROSTER && savedFrom == null) {
    const member = getLoggedMember();
    const vis    = visiblePeriods();
    const first  = vis[0], last = vis[vis.length - 1];
    const rosterGrades = (member && first && last)
      ? rolesInRange(member, first.start, last.cutoff).map(r => gradeForRole(r.role))
      : [];
    const setting = settingFromLegacy({ saved, kept, rosterGrades, firstNum: first?.num ?? 0 });
    // Past the write gate, as every conversion a load runs: decided only by the reads above, never by the form, and Try
    // again runs it while the page is still unread (paycalc-store-parity).
    lsSet(SK.grade, setting.grade);
    if (setting.grade === FROM_ROSTER) lsDel(SK.gradeFrom);
    else lsSet(SK.gradeFrom, String(setting.from));
    invalidateGrade();
  }
  const setting = readGradeSetting();
  if (!setting) return false;
  _gradeRefused = false;
  /** @type {HTMLSelectElement} */ (document.getElementById('gradeSelect')).value = setting.grade;
  buildGradeFromSelect(setting);
  noteGradeSeen();
  renderGradeRosterLine();
  renderGradePrompt(mayAsk);
  renderGradeNote(mayAsk);
  return true;
}
