// @ts-check
/**
 * paycalc-grade-setting.js — the member's GRADE SETTING on this device, and the page's grade controls.
 *
 * Owns: the setting itself (`getGradeSetting` — 'roster', the default, or a grade the member chose from a
 * payslip on — cached, because calculate() reads it on every keystroke), the signed-in member
 * (`getLoggedMember`), a payslip's grade days for that member (`gradeDaysFor`, `getContr`), saving it from
 * the Grade box and its "from which payslip?" (`saveGradeSetting`), loading it — including the ONE conversion
 * of a grade saved before grades had dates (`loadGradeSetting`) — and what the page says about it: the grade
 * prompt, the roster's line under the Grade box and the one-time note.
 * Does NOT own: the rules (paycalc-grade.js, pure), the rates a grade is paid at, or the rest of Settings
 * (paycalc-settings.js, which imports this and re-exports what its callers read).
 *
 * One subject with one state, kept out of paycalc-settings.js (coordinator-ratchet.test.mjs holds its size).
 * It must never import paycalc-settings.js: that is the direction import-graph.test.mjs holds.
 */

import { GRADES } from './paycalc-calc.js';
import { currentPeriodNum, periodByNum, todaysPeriodNum, visiblePeriods, appendPayslipOptions, offerRecordedPayslip } from './paycalc-periods.js';
import { SK } from './paycalc-migrations.js';
import { getSession } from './session.js';
import { teamMembers, gradeForRole } from './roster-data.js';
import { roleOn, rolesInRange } from './roster-roles.js';
import {
  FROM_ROSTER, gradeDays, byDays, settingFromLegacy, rosterStretches, rosterGradeLine, gradeChangeNote,
  payslipPriced, unpricedPayslipLine,
} from './paycalc-grade.js';
import { lsGet, lsSet, lsDel, lsGetChecked } from './ls.js';
import { paySetVerified, payDelVerified } from './paycalc-store.js';
import { setStatus } from './status-text.js';
/** @typedef {import('./paycalc-periods.js').Period} Period */

// ── THE GRADE SETTING, AND A PAYSLIP'S GRADE DAYS ─────────────────────────────
// Which grade prices a payslip (paycalc-grade.js): 'roster' — the roster's dated grades, the default
// — or a grade the member chose, from a payslip on. Read on every keystroke (calculate, calcHPP), so
// it is cached until a save or a load changes it.
/** @type {import('./paycalc-grade.js').GradeSetting|null} */
let _gradeCache = null;
/**
 * The member's grade setting. A grade saved before grades had dates has no `from`, and READS as
 * covering every payslip — exactly what it did — until loadSettings migrates it (settingFromLegacy).
 * @returns {import('./paycalc-grade.js').GradeSetting}
 */
export function getGradeSetting() {
  if (_gradeCache) return _gradeCache;
  return readGradeSetting() ?? { grade: FROM_ROSTER, from: 0 };
}

/** A read of the setting that storage refused since the last load that read it: what that ask was
 *  answered with (the roster's grade) is not the member's setting. @type {boolean} */
let _gradeRefused = false;

/**
 * Has every read of the grade setting since the last load worked? False once storage refused one, until
 * `loadGradeSetting` reads it again: a payslip priced in between used the roster's grade for a setting
 * nobody read (paycalc.md invariant 1), so paycalc-settings.js → `settingsRead` answers false and the page
 * goes unread (paycalc-unread.js) until its Try again — a load.
 * @returns {boolean}
 */
export function gradeSettingRead() { return !_gradeRefused; }

/**
 * The setting as storage holds it, CACHED — or null, and nothing cached, when storage refused a read:
 * "could not read" is never the roster's default (paycalc-unread.js). `loadGradeSetting` refuses on it;
 * any later caller gets the roster's grade for that one ask, the refusal is remembered
 * (`gradeSettingRead`), and the next ask reads storage again.
 * @returns {import('./paycalc-grade.js').GradeSetting|null}
 */
function readGradeSetting() {
  const gRead = lsGetChecked(SK.grade), fromRead = lsGetChecked(SK.gradeFrom);
  if (!gRead.ok || !fromRead.ok) { _gradeRefused = true; return null; }
  const g = gRead.value || '';
  const from = parseInt(fromRead.value ?? '', 10);
  _gradeCache = GRADES[g]
    ? { grade: g, from: Number.isFinite(from) ? from : 0 }
    : { grade: FROM_ROSTER, from: 0 };
  return _gradeCache;
}
/** Forget the cached setting, so the next read sees what was just stored. */
function invalidateGrade() { _gradeCache = null; }

/**
 * The grades a payslip's days were worked under, for the signed-in member (paycalc-grade.js →
 * gradeDays). With nobody the roster holds there is nothing to ask — the page refuses before anything
 * is priced (paycalc-app.js) — so CEA stands in, as it always has, for the test harnesses and the
 * instant before the refusal paints.
 * @param {Period|null|undefined} p
 * @returns {import('./paycalc-grade.js').GradePart[]}
 */
export function gradeDaysFor(p) {
  if (!p) return [];
  const parts = gradeDays(getLoggedMember(), p, getGradeSetting());
  return parts.length ? parts : [{ grade: 'cea', days: 28 }];
}

/**
 * Can the signed-in member's payslip be priced — every one of its days under a grade with rates? A
 * member is admitted by the role AT THE TIME (pay-audience.js), so a payslip worked under a role with
 * no rates can be on screen; every figure it would feed is refused, never priced as CEA.
 * @param {Period|null|undefined} p @returns {boolean}
 */
export function isPeriodPriced(p) { return !!p && payslipPriced(gradeDaysFor(p)); }

/**
 * What the payslip on screen says in place of its figure when it cannot be priced (paycalc-grade.js →
 * unpricedPayslipLine), naming the nearest payslip the member can see that CAN be — the latest before
 * it, else the first after. '' for a payslip that can be priced.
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
 * Contracted hours for a payslip, by its grades' days — 140 for both grades today, so a payslip that
 * spans a promotion is 140 too. Without a payslip, the hours of a chosen grade, else CEA's — and a
 * payslip that cannot be priced (isPeriodPriced) still has hours to cap the Hours card's boxes by,
 * though no figure is priced from them.
 * @param {Period|null|undefined} [p]
 * @returns {number}
 */
export function getContr(p) {
  if (!p) return GRADES[getGradeSetting().grade]?.contr ?? GRADES.cea.contr;
  return byDays(gradeDaysFor(p), g => GRADES[g]?.contr) ?? GRADES.cea.contr;
}

/** Return the teamMembers entry for the logged-in session user, or null. */
export function getLoggedMember() {
  const sess = getSession();
  if (!sess?.name) return null;
  return teamMembers.find(m => m.name === sess.name) || null;
}

// ── A ROSTER GRADE THAT DIFFERS FROM A CHOSEN ONE IS ASKED ABOUT, NEVER APPLIED ───────────────────
// (owner decision). A grade the member CHOSE outranks the roster, and applying the roster's grade
// silently would overwrite a deliberate setting — somebody acting up, or a roster row not yet corrected. The
// roster decides by default, so only a grade chosen by hand can disagree with it; the page then ASKS, once,
// in one line at the top — and remembers a "Keep" against the grade it declined, so the question comes back
// only if the roster later names a different grade.
const GRADE_NAMES = /** @type {Record<string, string>} */ ({
  cea: 'Customer Experience Ambassador',
  ces: 'Customer Experience Supervisor',
});

/**
 * The roster's grade to offer, or null when there is nothing to ask. PURE.
 * Nothing is asked without a chosen grade (the roster is deciding, so it cannot disagree with
 * itself), when the role has no confirmed rates (the page refuses instead), when the two agree, or
 * when the member already chose to keep their own grade over THIS roster grade.
 *
 * `role` may be the LIST of roster grades over the payslip on screen (`rolesInRange`), because a
 * grade has a date (`roleHistory`, read by roster-roles.js): a member promoted part-way through a payslip
 * holds both grades in it, and a saved grade that is EITHER of them is not contradicted — a promotion
 * released days early must not ask "switch?" about payslips worked before it. A payslip spanning two
 * grades offers neither, since one grade cannot price it.
 * @param {string|null|undefined} stored - the grade the member chose, if it covers the payslip on screen
 * @param {string|null|undefined|Array<string|null|undefined>} role - the member's roster role ('CEA',
 *   'CES', …), or the roles the roster gives over the payslip on screen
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
 * The payslip the grade question is about: the one on screen (or, before the payslip selector is built —
 * loadSettings runs first — the one being earned today). A question ALREADY ASKED stays about the payslip it was
 * asked of: read against a payslip the member turned to since, its buttons found nothing to ask and did nothing, and
 * any Settings save there took the unanswered question down.
 * @param {HTMLElement} box  #gradePrompt @returns {number}
 */
function askedPayslip(box) {
  return (!box.hidden && Number(box.dataset.asked)) || currentPeriodNum() || todaysPeriodNum();
}

/**
 * The roster grades the question compares against: the member's grades over the payslip the question is
 * about (`askedPayslip`), from the dated `roleHistory`. Without a member there is nothing to compare.
 * @param {number} num @returns {Array<string|undefined>|undefined}
 */
function rosterRolesOnScreen(num) {
  const m = getLoggedMember();
  if (!m) return undefined;
  const p = periodByNum(num);
  return p ? rolesInRange(m, p.start, p.cutoff).map(r => r.role) : [roleOn(m, new Date())];
}

/**
 * The grade the member CHOSE, when it covers the payslip the question is about (`askedPayslip`) — else null.
 * With the roster deciding there is nothing to ask: its own grades cannot disagree with it.
 * @param {number} num @returns {string|null}
 */
function chosenGradeOnScreen(num) {
  const s = getGradeSetting();
  if (s.grade === FROM_ROSTER || !GRADES[s.grade]) return null;
  return num >= (s.from || 0) ? s.grade : null;
}

/**
 * Paint the grade prompt (#gradePrompt). `mayShow` is true only on load: a member who changes the
 * Grade box during a visit has just answered the question themselves, so a save may HIDE the prompt
 * (the two now agree) but never raise it. An answered prompt keeps its confirmation until reload.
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

/** Did the last `saveGradeSetting` keep the grade? Set false before a save is asked for, so a save that
 *  never ran (refused before it reached the grade) reads as not kept. */
let _gradeKept = false;
/** The setting a "Use" that was not kept puts back, while that put-back's save runs — else null.
 *  `saveGradeSetting` writes ITS date, never one derived from the screen (see answerGradePrompt). */
let _restoring = /** @type {import('./paycalc-grade.js').GradeSetting|null} */ (null);

/**
 * The member's answer. "Use" sets the Grade box and ANNOUNCES the change, so the page's own change handler
 * re-prices everything a grade touches (rate, pension default, back pay) — the same path a hand-picked grade
 * takes. "Keep" remembers the roster grade it declined. Either way the question gives way to one line saying
 * what happened, which takes focus: the button just pressed is gone.
 *
 * NEVER "✓" OVER A SAVE THAT DID NOT LAND. A refused save (the write gate while a read has failed, or a
 * device that would not keep it) would leave the Grade box saying "From the roster" over the stored grade the
 * page goes on pricing at. So a save that did not keep the grade puts the box back (announced, so everything
 * re-priced is priced back), leaves the question open, and says what the Settings card said.
 *
 * THE PUT-BACK RESTORES THE WHOLE SETTING — the grade AND the payslip it starts from. A "Use" can be half
 * kept ("roster" stored, the date's delete not verified); a put-back that took the grade for a first choice
 * would rebuild "from which payslip?" from the payslip on screen and re-date the member's hand-picked grade
 * (paycalc.md invariant 17). So the setting is captured before anything is dispatched, and the put-back's
 * save writes exactly it (`_restoring`).
 * @param {HTMLElement} box @param {'use'|'keep'} answer
 */
function answerGradePrompt(box, answer) {
  const num = askedPayslip(box);
  const chosen = chosenGradeOnScreen(num);
  const offer = gradeToOffer(chosen, rosterRolesOnScreen(num), lsGet(SK.gradeKept));
  const done = document.getElementById('gradePromptDone');
  if (!offer || !done) { box.hidden = true; return; }
  box.dataset.answered = '1';   // first: the save repaints the prompt (`renderGradePrompt`), which an answer stops
  if (answer === 'use') {
    const sel = /** @type {HTMLSelectElement|null} */ (document.getElementById('gradeSelect'));
    // "Use" hands pricing back to the roster — its dated grades, not one grade on every payslip — so
    // the page's own change handler re-prices everything a grade touches, as for a hand-picked one.
    if (sel) {
      const before = sel.value;
      const prior = { ...getGradeSetting() };   // read BEFORE the first save moves it
      _gradeKept = false;
      sel.value = FROM_ROSTER;
      sel.dispatchEvent(new Event('change', { bubbles: true }));
      if (!_gradeKept) {
        // Read the refusal BEFORE restoring: a restore that saves clears the Settings card's line,
        // and the member would be told nothing at all about the "Use" that did not happen.
        const refused = document.getElementById('settingsSaveFeedback')?.textContent?.trim()
          || '⚠ Not saved — your grade was not changed. Try again.';
        delete box.dataset.answered;
        sel.value = before;
        _restoring = prior.grade === before ? prior : null;
        try { sel.dispatchEvent(new Event('change', { bubbles: true })); } finally { _restoring = null; }
        setStatus(done, refused);
        done.hidden = false;
        return;
      }
    }
    setStatus(done, `✓ Now using ${offer.toUpperCase()} rates.`);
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

// ── WHAT THE ROSTER SAYS, IN WORDS — and, once, that a change of grade needs nothing doing ─────────
/**
 * The roster's grades over every payslip the member can see, as dated stretches (paycalc-grade.js).
 * [] with nobody signed in, or before the payslip list exists.
 * @returns {import('./paycalc-grade.js').RosterStretch[]}
 */
function rosterStretchesOnScreen() {
  const m = getLoggedMember();
  const vis = visiblePeriods();
  if (!m || !vis.length) return [];
  return rosterStretches(m, vis[0].start, vis[vis.length - 1].cutoff);
}

/**
 * The line under the Grade box (#gradeRosterLine): what the roster says, with its dates — "The roster
 * lists you as CEA until 21 November 2026, then CES from 22 November 2026." It is what "From the roster" means
 * for THIS member, and the comparison a member choosing a grade by hand is making.
 */
function renderGradeRosterLine() {
  const el = document.getElementById('gradeRosterLine');
  if (!el) return;
  const text = rosterGradeLine(rosterStretchesOnScreen());
  el.textContent = text;
  el.hidden = !text;
}

/**
 * The one-time note (#gradeNote) for a member whose roster grade changes within the payslips they
 * can see: it says the change needs nothing doing, because each payslip is priced at the grade held
 * on its days. Only while the roster decides (a grade chosen by hand is the grade prompt's business)
 * and only for a member the page prices. Painted on load; "OK" remembers the change on this device
 * (SK.gradeNote) and gives way to a line saying where the dates live, which takes focus — the button
 * just pressed is gone, as with the grade prompt's answers. `mayShow` as the grade prompt's: a re-read part-way
 * through a visit (another tab changed a setting) may take the note down, never put it up.
 * @param {boolean} [mayShow]
 */
function renderGradeNote(mayShow = true) {
  const box = document.getElementById('gradeNote');
  if (!box?.dataset || box.dataset.answered) return;
  const m = getLoggedMember();
  const note = (m && gradeForRole(m.role) && getGradeSetting().grade === FROM_ROSTER)
    ? gradeChangeNote(rosterStretchesOnScreen(), new Date())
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
 * Build (and set) the "from which payslip?" control under the Grade box — the pension opt-out's
 * shape, because it is the same kind of question. Shown only while a grade is chosen by hand: the
 * roster needs no date, it has its own. Re-opening Settings shows the payslip ON RECORD — one before
 * the first the member can see included, offered ahead of the list as the opt-out's and the loan stop's
 * are (`offerRecordedPayslip`), so it is KEPT by the next save, one rule for every dated setting — never
 * clamped to the first payslip on the list, which the next settings save would re-date the grade to (owner
 * decision). A grade with no date yet (saved before grades had dates, until
 * `loadGradeSetting` converts it) names the first payslip on the list. Otherwise it names the payslip on screen, or before the
 * selector exists the one being earned today. That last is what a page LOAD builds it with, because
 * loadSettings runs before the payslip selector exists — so a grade chosen for the first time
 * rebuilds it at the moment of choosing (`saveGradeSetting`), when the payslip on screen is known.
 * @param {import('./paycalc-grade.js').GradeSetting} setting
 */
function buildGradeFromSelect(setting) {
  const sel = /** @type {HTMLSelectElement|null} */ (document.getElementById('gradeFrom'));
  if (!sel) return;
  const vis = visiblePeriods();
  sel.innerHTML = '';
  appendPayslipOptions(sel, vis);
  const chosen = setting.grade !== FROM_ROSTER && !!GRADES[setting.grade];
  const recorded = chosen ? (setting.from || vis[0]?.num || null) : null;
  offerRecordedPayslip(sel, recorded);
  sel.value = String(recorded ?? (currentPeriodNum() || todaysPeriodNum()));
  gradeFromShown();
}

/** The "from which payslip?" field shows only while the Grade box holds a grade chosen by hand. */
function gradeFromShown() {
  const v = /** @type {HTMLSelectElement|null} */ (document.getElementById('gradeSelect'))?.value;
  document.getElementById('gradeFromField')?.classList?.toggle('hidden', !(v && GRADES[v]));
}

// ── SAVING AND LOADING THE SETTING ────────────────────────────────────────────────────────────────
/**
 * Save the setting from the Grade box and its "from which payslip?" — called FIRST by saveSettings, because
 * every helper after it that prices a payslip (periodRate, getPensionDefault) must read the NEW setting.
 * 'roster' follows the roster's dated grades; a chosen grade covers every payslip from the one #gradeFrom
 * names, and a select with NOTHING chosen states nothing, so it never overwrites the record. A grade picked
 * by hand answers the grade prompt's question, so the prompt is hidden if the two now agree.
 *
 * A GRADE CHOSEN FOR THE FIRST TIME STARTS FROM THE PAYSLIP ON SCREEN, as the pension tick's date does. While
 * the box says "From the roster" its "from which payslip?" is hidden and holds what the page load built it
 * with — the payslip being earned TODAY — so saved as it stood, an older payslip on screen stayed at the old
 * grade's rates under a date naming another. So the move from the roster to a grade rebuilds it from the
 * payslip on screen first.
 *
 * …WHICH NEEDS THE STORED GRADE READ. A refused read answering "the roster" would take an already-chosen,
 * dated grade for a first choice and store a new date over theirs. A grade picked while the stored one cannot
 * be read is not saved at all (false — the Settings card says so), and the record is left as it is.
 * @param {number} pNum  the payslip on screen (0 before the selector exists)
 * @returns {boolean} false when a write did not read back — the Settings card says it was not saved
 */
export function saveGradeSetting(pNum) {
  const saved = /** @type {HTMLSelectElement} */ (document.getElementById('gradeSelect')).value;
  let ok = true;
  // A put-back (answerGradePrompt) restores the member's own date; only a FIRST choice starts on screen.
  const restore = _restoring?.grade === saved ? _restoring : null;
  // What is stored now, CHECKED wherever it decides the date: null only when storage refused it.
  const stored = restore || !GRADES[saved] ? null : (_gradeCache ?? readGradeSetting());
  if (GRADES[saved] && !restore && !stored) ok = false;   // not read: nothing written, never re-dated
  else if (saved === FROM_ROSTER || GRADES[saved]) {
    if (restore) buildGradeFromSelect(restore);
    else if (stored && stored.grade === FROM_ROSTER) buildGradeFromSelect(stored);
    ok = paySetVerified(SK.grade, saved) && ok;
    const fromEl = /** @type {HTMLSelectElement|null} */ (document.getElementById('gradeFrom'));
    if (saved === FROM_ROSTER) ok = payDelVerified(SK.gradeFrom) && ok;
    else if (restore) ok = paySetVerified(SK.gradeFrom, String(restore.from)) && ok;
    else if (fromEl && fromEl.selectedIndex !== -1 && fromEl.value) ok = paySetVerified(SK.gradeFrom, fromEl.value) && ok;
    else {   // CHECKED: a refused read is not "no date", and today's payslip is never written over the member's
      const fromRead = lsGetChecked(SK.gradeFrom);
      if (!fromRead.ok) ok = false;
      else if (fromRead.value == null) ok = paySetVerified(SK.gradeFrom, String(pNum || todaysPeriodNum())) && ok;
    }
  }
  _gradeKept = ok;   // what answerGradePrompt reads: the grade, not the other settings saved beside it
  invalidateGrade();
  gradeFromShown();
  renderGradePrompt();
  return ok;
}

/**
 * Load the setting and paint everything that shows it — called by loadSettings, which start-up runs BEFORE the
 * payslip selector is built (paycalc-app.js), so no payslip is on screen yet: read none here. A device that saved a grade before grades had dates is converted ONCE (settingFromLegacy): a grade
 * the roster itself gives them hands over to the roster, dates and all; a grade they kept over the roster's,
 * or one the roster never gives them, stays exactly as it was. Nothing saved is the roster's too — a first
 * visit never writes down whichever grade happened to be current, which would re-price a promoted member's
 * past.
 *
 * A grade the member CHOSE outranks the roster, so one the roster disagrees with is ASKED about here (owner
 * decision) — the only moment the prompt may appear. With the roster deciding, a change of grade on it is
 * SAID, once, instead: there is nothing to ask. `mayAsk: false` is a re-read part-way through a visit (another
 * tab changed a setting — paycalc-settings.js → `loadSettings`'s `again`), which may take either down but
 * never raises one under the member's finger.
 * @param {{ mayAsk?: boolean }} [o]
 * @returns {boolean} false when storage refused a read — nothing was converted or painted
 */
export function loadGradeSetting({ mayAsk = true } = {}) {
  // A load reads storage afresh: the cache is only ever a copy of what was last loaded or saved.
  invalidateGrade();
  // CHECKED reads (paycalc-unread.js): a refused read of the date took a dated grade for an undated one
  // and converted it — re-dating, or handing to the roster, the grade the member chose. Not read, nothing
  // converted or painted, and false: loadSettings withholds the estimate until Try again.
  const reads = [SK.grade, SK.gradeFrom, SK.gradeKept].map(k => lsGetChecked(k));
  if (!reads.every(r => r.ok)) return false;
  const [saved, savedFrom, kept] = reads.map(r => r.value);
  // NOTHING SAVED IS LEFT AS NOTHING: `getGradeSetting` already reads it as the roster's. Written down, a
  // first visit would store "roster" by opening the page, and the device would then hold "Your settings"
  // (paycalc-inventory.js) a backup restore warns about. Viewing writes nothing (paycalc.md invariant 11);
  // only a grade saved BEFORE grades had dates is converted, once.
  if (saved != null && saved !== FROM_ROSTER && savedFrom == null) {
    const member = getLoggedMember();
    const vis    = visiblePeriods();
    const first  = vis[0], last = vis[vis.length - 1];
    const rosterGrades = (member && first && last)
      ? rolesInRange(member, first.start, last.cutoff).map(r => gradeForRole(r.role))
      : [];
    const setting = settingFromLegacy({ saved, kept, rosterGrades, firstNum: first?.num ?? 0 });
    // Past the write gate (paycalc-store.js), as every conversion a load runs: decided only by the reads
    // above, never by the form, and Try again runs it while the page is still unread (paycalc-store-parity).
    lsSet(SK.grade, setting.grade);
    if (setting.grade === FROM_ROSTER) lsDel(SK.gradeFrom);
    else lsSet(SK.gradeFrom, String(setting.from));
    invalidateGrade();
  }
  const setting = readGradeSetting();
  if (!setting) return false;
  _gradeRefused = false;   // read afresh: the setting on screen is the member's again
  /** @type {HTMLSelectElement} */ (document.getElementById('gradeSelect')).value = setting.grade;
  buildGradeFromSelect(setting);
  renderGradeRosterLine();
  renderGradePrompt(mayAsk);
  renderGradeNote(mayAsk);
  return true;
}
