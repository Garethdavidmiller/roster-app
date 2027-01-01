// @ts-check
/**
 * calendar-al-lightbox.js — Annual Leave lightbox and day-detail lightbox for index.html: the leave figures' read and
 * display, and what the day panel says. Does NOT own: override cache (calendar-overrides.js), member selection
 * (calendar-member.js), period arithmetic (paycalc-periods.js).
 *
 * The day panel is the only place a touch user reads what a day IS. Every badge, glyph and marker comes from an
 * authority elsewhere — `shiftBadgeParts` (roster-data.js), `dayMarkers` and `weekContext` (calendar-renderer.js) — so
 * it can never colour or name a day differently from the grid. The geometry is pinned by the `day detail:` block of
 * e2e/calendar-*.spec.js, because no behavioural assertion can see one box overlapping another.
 */

import { createLightbox, followLinkOutOf, whenHistorySettled } from './overlay.js';
import { onCalendarAccess, hasCalendarAccess } from './calendar-access-state.js';
import { getAccessType } from './calendar-access.js';
import { personalActionsAllowed } from './calendar-access-core.js';
import { getSession } from './session.js';
import { formatISO, parseISODate, DAY_NAMES, MONTH_NAMES, londonNow } from './date-format.js';
import { getCurrentMember, isFirstRun } from './calendar-member.js';
import { getDisplayYear } from './calendar-state.js';
import { SAVED_COPY_WORDS } from './calendar-data-state.js';
import { db, collection, query, where, getDocs, COLLECTIONS } from './firebase-client.js';
import { shiftBadgeParts, linkableDate, CONFIG } from './roster-data.js';
import { paydayForCutoff, getPaydaysAndCutoffs } from './special-days.js';
import { isBeforeMemberStart } from './override-utils.js';
import { countedAlDates, alPosition, entitlementNote, balanceFace, boxingDayLieuYear, boxingDayLieuIn } from './al-entitlement.js';
import { christmasLeaveDates, christmasLeaveLine, christmasDueLine, boxingDayWorkedLine, boxingDayForAllowance, CHRISTMAS_LEAVE_FROM_YEAR } from './christmas-leave.js';
import { carryLine } from './leave-year.js';
import { onWithOffered } from './calendar-team-onwith.js';
import { readLeaveBalance, saveLeaveBalance, sweepRetiredLeaveKeys } from './calendar-snapshot.js';
import { readAllowances, allowanceState, allowanceHeld, allowanceSheetLine, onAllowanceSettled, scopeKey } from './al-allowance-state.js';
import { wireSheetDrag } from './sheet-drag.js';
import { liftDayAboveSheet, daySheetKind, sayToday, refocusDay } from './calendar-day-sheet.js';
/** @typedef {import('./roster-data.js').TeamMember} TeamMember */

/** Write a line, or take it off the panel when there is nothing to say. @param {HTMLElement|null} el @param {string|null|undefined} text */
function line(el, text) {
  if (!el) return;
  el.textContent = text || '';
  el.hidden = !text;
}

/** A four-figure year from a cell, or ''. @param {string|undefined} v */
const asYear = v => /^\d{4}$/.test(v || '') ? /** @type {string} */ (v) : '';

/**
 * CHRISTMAS LEAVE (owner decision) — why a Christmas day reads as leave that costs nothing, or why a worked Boxing Day
 * adds a day. The renderer decides which (christmas-leave.js has the rules); the wording is neutral because the panel
 * also shows a colleague's calendar.
 * @param {DOMStringMap} d
 */
function christmasDayLine(d) {
  const day = d.detailChristmas;
  if (day) return christmasDueLine(day);
  // Leave RECORDED on a Christmas day is not the pattern's, so it is not "due at work", only free.
  const kept = d.detailChristmasRecorded;
  if (kept) return `Annual leave recorded on ${kept} doesn’t come off the allowance.`;
  const worked = asYear(d.detailBoxingYear);
  return worked ? boxingDayWorkedLine(worked) : '';
}

/** The payday after `iso`, looked up, never counted: a bank holiday can move one. @param {string} iso */
function paydayAfter(iso) {
  const year = Number(iso.slice(0, 4));
  return [year, year + 1].flatMap(y => getPaydaysAndCutoffs(y).paydays.map(formatISO)).find(p => p > iso) ?? '';
}

/** "Paid Fri 18 December". @param {string} iso */
function paidOn(iso) {
  if (!iso) return '';
  const d = parseISODate(iso);
  return `Paid ${DAY_NAMES[d.getDay()]} ${d.getDate()} ${MONTH_NAMES[d.getMonth()]}`;
}

/**
 * A change in ONE sentence, for a screen reader: the block's parts are fragments of one fact. The new value is said
 * WITH its time (`detailNowSaid`), because the change may be only the time.
 * TEXT, NOT A LABEL: the block's <div> has no role an aria-label can name, so a screen reader may ignore one. The parts
 * are aria-hidden in index.html; this visually hidden line is what is read.
 * @param {DOMStringMap} d
 */
function changeSaid(d) {
  if (!d.detailNowShift) return `Would have been: ${d.detailWouldBeSaid}`;
  const now = d.detailNowSaid || d.detailShift || '';
  const said = d.detailFromChristmas === '1' ? `Changed from Christmas leave to ${now}` : `Base roster ${d.detailBase}, changed to ${now}`;
  return said.trim() + (d.detailBy ? `. ${d.detailBy}` : '');
}

/** One day marker: its icon and its name. @param {{icon?:string,label?:string}} m */
function _markerChip(m) {
  const chip = document.createElement('span');
  chip.className = 'ddm-chip';
  const ic = document.createElement('span');
  ic.className = 'ddm-icon';
  ic.setAttribute('aria-hidden', 'true');
  ic.textContent = m.icon || '';
  const tx = document.createElement('span');
  tx.textContent = m.label || '';
  chip.append(ic, tx);
  return chip;
}

/**
 * Initialise the Annual Leave lightbox and the day-detail lightbox. The two share nothing but the loss of access.
 * @param {{ navigateToPaycalc?: (paydayIso: string) => void, isTeamView?: () => boolean,
 *           openWhoIsOn?: (who: { name: string, iso: string }) => void, openPeriod?: (paydayIso: string) => void, warmPeriod?: () => void }} [deps]
 *   navigateToPaycalc — the "Pay estimate" button on pay-marked days.
 *   openPeriod — "Your period in numbers", on the same days: that payslip's hours and days (calendar-period-sheet.js);
 *   warmPeriod fetches its file as the panel offers it, so the tap does not wait.
 *   openWhoIsOn — "Who’s on with me", on a day worked with times: Team Week View on that date's week, with the
 *   colleagues whose duties overlap the member's shift (calendar-team-view.js).
 *   isTeamView — whether Team Week View is on screen, where the name picker is not (`chooseNameLine`).
 * @returns {{ openDayDetail: (cell: HTMLElement) => void, closeALLightbox: () => void }}
 */
export function initCalendarLightboxes({ navigateToPaycalc, isTeamView, openWhoIsOn, openPeriod, warmPeriod } = {}) {
  const leave = initLeavePanel(isTeamView);
  const day = initDayPanel({ navigateToPaycalc, openWhoIsOn, openPeriod, warmPeriod });
  // ACCESS LOST WITH A PANEL OPEN: both panels show what only access may show, and the lock card goes up UNDERNEATH
  // them, so they close the moment the state is shut. A GRANT LANDING WITH THE LEAVE PANEL UP loads it, in place of its
  // dashes.
  onCalendarAccess(({ open, changed }) => {
    if (!open) { leave.close(); day.close(); return; }
    if (changed) leave.reloadIfOpen();
  });
  return { openDayDetail: day.open, closeALLightbox: leave.close };
}

/**
 * THE ANNUAL LEAVE PANEL (`#alLightbox`), opened by the bar's 🏖️ AL.
 * @param {(() => boolean)|undefined} isTeamView
 * @returns {{ close: () => void, reloadIfOpen: () => void }}
 */
function initLeavePanel(isTeamView) {
  const lb          = document.getElementById('alLightbox');
  const takenEl     = /** @type {HTMLElement} */ (document.getElementById('alLbTaken'));
  const bookedEl    = /** @type {HTMLElement} */ (document.getElementById('alLbBooked'));
  const remEl       = /** @type {HTMLElement} */ (document.getElementById('alLbRemaining'));
  const entEl       = /** @type {HTMLElement} */ (document.getElementById('alLbEntitlement'));
  const yearEl      = /** @type {HTMLElement} */ (document.getElementById('alLbYear'));
  const whoEl       = document.getElementById('alLbWho');
  const breakdownEl = document.getElementById('alLbBreakdown');
  const carryEl     = document.getElementById('alLbCarry');
  const xmasLineEl  = document.getElementById('alLbChristmas');
  const alErrorEl   = document.getElementById('alLbError');
  const alRetryEl   = document.getElementById('alLbRetry');

  const prevYearBtn = /** @type {HTMLButtonElement|null} */ (document.getElementById('alLbPrevYear'));
  const nextYearBtn = /** @type {HTMLButtonElement|null} */ (document.getElementById('alLbNextYear'));
  const viewLink    = /** @type {HTMLAnchorElement|null} */ (document.getElementById('alLbViewLink'));

  // THE PANEL'S OWN YEAR (owner decision: the next year's leave is wanted before the year ends). It OPENS on the year
  // the month grid shows, in Team View too (owner decision: a week can straddle two years), and ‹ › move it without
  // moving the calendar, which would lose the reader's place. Bounded by the calendar's own CONFIG years.
  let alYear = getDisplayYear();

  /** The earliest year ‹ steps back to: the calendar's first year, or the member's start year if later, because a year
   *  before they joined has no allowance and draws only dashes. @param {TeamMember|null|undefined} member */
  const firstLeaveYear = (member) => Math.max(CONFIG.MIN_YEAR,
    member?.startDate instanceof Date ? member.startDate.getFullYear() : CONFIG.MIN_YEAR);

  const alPanel = /** @type {HTMLElement|null} */ (document.getElementById('alLightboxContent'));
  const alLb = createLightbox({
    overlay:  /** @type {HTMLElement} */ (lb),
    content:  /** @type {HTMLElement} */ (alPanel),
    closeBtn: /** @type {HTMLElement} */ (document.getElementById('alLightboxClose')),
    onOpen:   () => { alYear = getDisplayYear(); loadALStats(); },
  });
  // On a phone this is a bottom sheet too (owner decision), closing through the lightbox's own close. No lift: it is
  // opened from a button, not a day.
  wireSheetDrag({ handle: document.getElementById('alLightboxGrab'), panel: alPanel, close: alLb.close });
  // ITS TWO LINKS LEAVE THROUGH `followLinkOutOf` (overlay.js): the link REPLACES the panel's history entry, so Back
  // from Admin lands on the Calendar. Followed plainly, Admin stacks on that entry and one Back does nothing.
  document.getElementById('alLightboxContent')?.addEventListener('click', (e) => { followLinkOutOf(alLb, e); });

  /** Each arrow has its own end: opened years before a joiner's first, › still walks on. @param {number} step */
  function stepALYear(step) {
    const next = alYear + step;
    if (step < 0 ? next < firstLeaveYear(isFirstRun() ? null : getCurrentMember()) : next > CONFIG.MAX_YEAR) return;
    alYear = next;
    loadALStats();
  }
  prevYearBtn?.addEventListener('click', () => stepALYear(-1));
  nextYearBtn?.addEventListener('click', () => stepALYear(1));
  // The press hides the button, so the panel holds focus meanwhile, and a second failure hands it back.
  alRetryEl?.addEventListener('click', async () => {
    alPanel?.focus({ preventScroll: true });
    await loadALStats();
    if (!alRetryEl.hidden && document.activeElement === alPanel) alRetryEl.focus();
  });

  // Last-known-good stats memo, per member+year. getDocs is SERVER-first, so without it every open sits on '…' for a
  // full round trip: draw the last good result at once, then refresh (stale-while-revalidate).
  // LABELLED AS A SAVED COPY until that refresh lands (CALENDAR_DATA.md 18). ONLY THE READER'S OWN, AND IT GOES WITH
  // THEM: written only for the signed-in member on their own panel, and deleted at every sign-out and lost grant
  // (calendar-snapshot.js), because a shared phone must not keep every balance anybody opened on it.
  sweepRetiredLeaveKeys();

  const statsEl  = document.querySelector('.al-lb-stats');
  const remLblEl = document.getElementById('alLbLblRemaining');

  // The markup's own words are the could-not-load answer, kept to put back after another line. A status, so a check
  // failing while the panel is open is spoken.
  const LOAD_FAILED = alErrorEl?.textContent ?? '';
  alErrorEl?.setAttribute('role', 'status');
  /** The line under the figures, for when they are not a confirmed balance — or there are none. ITS COLOUR IS WHAT IT
   *  SAYS (Satin §3): red for figures that would not load, orange for a check that failed, and plain grey for the rest,
   *  "checking for changes…" included. Only the first has nothing on screen to read, so only it offers Try again.
   *  @param {string|null} text @param {'plain'|'check'|'error'} [tone] what happened, told by the caller, never read
   *  back out of the words */
  function noteLine(text, tone = 'plain') {
    if (alRetryEl) alRetryEl.hidden = tone !== 'error';
    if (!alErrorEl) return;
    alErrorEl.textContent = text ?? '';
    alErrorEl.dataset.tone = tone;
    alErrorEl.hidden = !text;
  }

  /** Why a year has no allowance, in one line, for the em-dash state. @param {TeamMember|null|undefined} member @param {number} year */
  function noAllowanceLine(member, year) {
    if (member?.startDate instanceof Date && year < member.startDate.getFullYear()) {
      return `No allowance for ${year}: that is before their start date.`;   // "their": the panel may show a colleague
    }
    return `No allowance on record for ${year}: the app keeps leave figures only for Customer Experience Ambassadors (CEA), Customer Experience Supervisors (CES) and Dispatchers.`;
  }

  /** Every not-a-figure state: '…' while loading, '—' with nothing to show. Muted, or they read as four real values.
   *  @param {string} ch */
  function paintPlaceholder(ch) {
    takenEl.textContent = bookedEl.textContent = remEl.textContent = entEl.textContent = ch;
    remEl.className = 'al-lb-val';
    if (remLblEl) remLblEl.textContent = 'Remaining';
    statsEl?.classList.add('is-pending');
    if (breakdownEl) breakdownEl.hidden = true;
    if (carryEl) carryEl.hidden = true;
    if (xmasLineEl) xmasLineEl.hidden = true;
  }

  /** Paint the four figures + breakdown. One renderer for the memo and fresh paths.
   *  @param {{ taken:number, booked:number, entitlement:number, breakdown:string|null, carry?:string|null,
   *  christmas?:string|null }} s */
  function renderALStats(s) {
    const remaining = s.entitlement - s.taken - s.booked;
    statsEl?.classList.remove('is-pending');
    entEl.textContent    = String(s.entitlement);
    takenEl.textContent  = String(s.taken);
    bookedEl.textContent = String(s.booked);
    // OVER, NOT MINUS (`balanceFace`, al-entitlement.js): past the entitlement the cell says how far over, and its
    // label says so too, for a screen reader.
    const face = balanceFace(remaining);
    remEl.textContent    = face.figure;
    if (remLblEl) remLblEl.textContent = face.label;
    remEl.className      = 'al-lb-val' + (face.tone === 'none' ? ' empty' : face.tone === 'low' ? ' low' : '');
    // A footnote under the figures that names the figure it explains.
    if (breakdownEl) {
      const note = s.breakdown ?? '';
      breakdownEl.textContent = note ? `Allowance ${s.entitlement}: ${note.charAt(0).toLowerCase()}${note.slice(1)}` : '';
      breakdownEl.hidden = s.breakdown == null;
    }
    if (carryEl) {
      carryEl.textContent = s.carry ?? '';
      carryEl.hidden = !s.carry;
    }
    if (xmasLineEl) {
      xmasLineEl.textContent = s.christmas ?? '';
      xmasLineEl.hidden = !s.christmas;
    }
  }

  /**
   * May this device keep a leave balance for `name`: is it the READER'S OWN, signed in by name, on their own panel?
   * Asked as the panel opens (may the saved copy be shown?) and AGAIN as the read lands (`drawBalance` says why).
   * @param {string|undefined} name
   */
  const keepsBalanceFor = (name) => getAccessType() === 'named'
    && personalActionsAllowed({ accessType: 'named', sessionName: getSession()?.name, shownMember: name });

  // Generation token: a slow load for member A must not overwrite member B's figures. A stale load bails.
  let _alLoadGen = 0;
  /** What the open panel drew without a checked allowance. `sheet` is the CLERKS' figure it named, never with a Boxing
   *  Day day in lieu; `lastChecked` says that figure is the saved copy's. ALWAYS THE NEWEST LOAD'S: every load empties
   *  it first, and only the newest fills it, so it needs no generation of its own.
   *  @type {{ scope: { name: string }, member: TeamMember, year: number, overrides: any[], memo: any,
   *  memoShown: boolean, sheet: number, lastChecked: boolean }|null} */
  let _drawnUnchecked = null;

  /** Write the line under the figures for a balance drawn without a checked allowance: one expression for the draw and
   *  the late answer, so they cannot name different figures. It names the CLERKS' figure, without a day in lieu, as
   *  Admin's banner does (`boxingDayLieuIn`), and is orange only once the check has failed, as that banner's is.
   *  @param {NonNullable<typeof _drawnUnchecked>} drawn
   *  @param {import('./al-allowance-state.js').AllowanceState} known */
  const noteSheet = (drawn, known) => noteLine(allowanceSheetLine({ state: drawn.lastChecked && known !== 'checking' ? 'stale' : known,
    held: drawn.lastChecked || allowanceHeld(drawn.scope), entitlement: drawn.sheet }), known === 'checking' ? 'plain' : 'check');

  /** The footnote while a saved copy's clerks' figure stands in: the figure AS LAST CHECKED (the plain "from the
   *  clerks' leave sheet" claims it NOW), and each Boxing Day day in lieu THIS read finds, in `entitlementNote`'s
   *  words. Not the saved copy's own footnote, which describes the day in lieu as it stood then.
   *  @param {TeamMember} member @param {number} year @param {any[]} overrides @returns {string} */
  function lastCheckedNote(member, year, overrides) {
    const parts = ['From the clerks’ leave sheet when last checked'];
    for (const by of [boxingDayForAllowance(year), year]) {
      if (boxingDayLieuYear(member, by, overrides) !== year) continue;
      parts.push(`includes 1 day in lieu for working Boxing Day ${by}${by === year ? ', taken on leave after it that December' : ''}`);
    }
    return parts.join('; ');
  }

  // ANY read of that member's figures settling, this open's or an earlier open's still out, says how it ended. Landed:
  // the panel is drawn again as a confirmed balance FROM THE RECORDS IT ALREADY DREW, never by a whole new load, which
  // would paint the OLDER saved copy over them. Failed: its line says so.
  onAllowanceSettled((key) => {
    const drawn = _drawnUnchecked;
    if (!drawn || scopeKey(drawn.scope) !== key || !lb?.classList.contains('open')) return;
    const known = allowanceState(drawn.scope);
    if (known === 'loaded') { _drawnUnchecked = null; drawBalance({ ...drawn, figuresKnown: known }); return; }
    noteSheet(drawn, known);
  });

  /**
   * In Team View the name picker is not on screen, so the hint says where it is; "📅 Month" is that view's button, word
   * for word. A signed-in login on a first run has no roster row (Other Staff, a hidden manager — `isFirstRun`), so it
   * is asked for A name, never sent looking for "your name". Signed out, a visitor is asked for their own.
   */
  function chooseNameLine() {
    const [aName, thatLeave] = getSession()?.name ? ['a name', 'that person’s leave'] : ['your name', 'your leave'];
    return isTeamView?.()
      ? `Go back to 📅 Month and choose ${aName} to see ${thatLeave}.`
      : `Choose ${aName} first to see ${thatLeave}.`;
  }

  /** Whose leave and which year, with the year's two arrows and the link to Admin's list. @param {TeamMember|null|undefined} member @param {number} year */
  function drawHeading(member, year) {
    const yearStr = String(year);
    // WHOSE LEAVE THIS IS (owner: the panel must say so). It shows the member the Calendar has chosen, a colleague's as
    // readily as the reader's own, and four bare figures read as the reader's. The dialog's name carries it too, set
    // before the panel is focused, so a screen reader announces it on arrival.
    const whoName = member?.name ?? '';
    line(whoEl, whoName);
    lb?.setAttribute('aria-label', whoName ? `Annual Leave balance, ${whoName}` : 'Annual Leave balance');

    yearEl.textContent = yearStr;
    // aria-disabled, never `disabled`: a disabled button drops the keyboard focus it holds to <body>, inside a modal.
    // stepALYear is the no-op.
    prevYearBtn?.setAttribute('aria-disabled', String(year <= firstLeaveYear(member)));
    nextYearBtn?.setAttribute('aria-disabled', String(year >= CONFIG.MAX_YEAR));
    // "Leave dates" opens Admin's list ON THIS YEAR. That list is the signed-in member's own, so it is offered only
    // when the panel is showing that member.
    const ownPanel = personalActionsAllowed({
      accessType: getAccessType(), sessionName: getSession()?.name, shownMember: member?.name,
    });
    if (viewLink) {
      viewLink.href = `admin.html?alYear=${yearStr}#alBookedBox`;
      viewLink.hidden = !ownPanel;
    }
  }

  /**
   * Narrowed to THIS member: a date-only query downloads the whole year for EVERY member. Its (memberName ASC, date
   * ASC) composite index is declared in firestore.indexes.json.
   * …TO THE END OF NEXT JANUARY: a day there may come out of THIS year's allowance (leave-year.js), and unread it would
   * show this year a day too generous.
   * …AND FROM THE FIRST CHRISTMAS THE RULES APPLY TO: whether a worked Boxing Day's day in lieu falls in this year
   * turns on the day carried in from the Boxing Day before, and so back to the first (`boxingDayLieuYear`). The week
   * before that Boxing Day is read too, for a Spare week over New Year (countedAlDates).
   * @param {string} name @param {number} year
   */
  function readLeaveRecords(name, year) {
    return getDocs(query(
      collection(db, COLLECTIONS.overrides),
      where('memberName', '==', name),
      where('date', '>=', `${Math.min(boxingDayForAllowance(year), CHRISTMAS_LEAVE_FROM_YEAR - 1)}-12-26`),
      where('date', '<=', `${year + 1}-01-31`)
    ));
  }

  async function loadALStats() {
    const myGen   = ++_alLoadGen;
    _drawnUnchecked = null;
    // A FIRST RUN IS NOBODY'S LEAVE: the selector falls back to a default member nobody picked.
    const firstRun = isFirstRun();
    const member  = firstRun ? null : getCurrentMember();
    const year    = alYear;

    drawHeading(member, year);
    const keepsBalance = keepsBalanceFor(member?.name);
    noteLine(null);

    if (!member) {
      paintPlaceholder('—');
      if (firstRun) noteLine(chooseNameLine());
      return;
    }

    // NO ACCESS, NO READ (CALENDAR_DATA.md 3; owner decision): the hidden button and the server's rules are not enough.
    // No saved copy either (invariant 17). A grant landing while the panel is up loads it (the access listener below).
    if (!hasCalendarAccess()) { paintPlaceholder('—'); return; }

    // Instant paint from the last successful load, labelled as the saved copy it is; a malformed memo is ignored.
    /** @type {any} */
    let memo = null;
    if (keepsBalance) memo = readLeaveBalance(/** @type {TeamMember} */ (member).name, year);
    const memoShown = !!(memo && Number.isFinite(memo.taken) && Number.isFinite(memo.booked) && Number.isFinite(memo.entitlement));
    if (memoShown) {
      renderALStats(memo);
      noteLine('Saved copy — checking for changes…');
    } else {
      paintPlaceholder('…');   // also resets a prior load's low/empty colour
    }

    /** @type {ReturnType<typeof setTimeout>|undefined} */
    let _alTimer;

    // THE ALLOWANCE FROM THE CLERKS' SHEET (owner decision; al-contract.js), read beside their records and never
    // holding the panel up for long. Failed, slow or offline, the code's figures are drawn but NOT as a confirmed
    // balance: the line says the sheet could not be checked, and nothing is saved, so the saved copy keeps the clerks'
    // figure it had. A late answer redraws (`onAllowanceSettled`). Every year at once, because the Boxing Day chain
    // asks earlier years. The states and their words are al-allowance-state.js's.
    const scope = { name: member.name };
    const figures = readAllowances(scope);

    try {
      /** @type {any[]} */
      const memberOverrides = [];
      const snap = await Promise.race([
        readLeaveRecords(/** @type {TeamMember} */ (member).name, year),
        new Promise((_, reject) => { _alTimer = setTimeout(() => reject(new Error('AL load timeout')), 15_000); }),
      ]);
      if (myGen !== _alLoadGen) return;   // superseded
      // A CACHE-SERVED ANSWER IS NOT A BALANCE. Offline, Firestore answers from whatever the device holds, and counting
      // a few of the year's records OVERSTATES the leave left, then saves it as last-known-good. Refuse it: the catch
      // keeps the memo on screen or shows "couldn't load".
      if (/** @type {{ metadata?: { fromCache?: boolean } }} */ (snap).metadata?.fromCache) throw new Error('AL load served from the offline cache');
      await figures;
      const figuresKnown = allowanceState(scope);
      if (myGen !== _alLoadGen) return;
      snap.forEach(/** @param {import('firebase/firestore').QueryDocumentSnapshot} d */ d => {
        const data = d.data();
        if (data.memberName !== /** @type {TeamMember} */ (member).name) return;
        memberOverrides.push(data);
      });
      drawBalance({ scope, member, year, overrides: memberOverrides, memo, memoShown, figuresKnown });
    } catch (e) {
      if (myGen !== _alLoadGen) return;   // superseded
      // Memo on screen → keep it, but SAY it was not checked (CALENDAR_DATA.md 18): a balance is read to plan leave.
      if (memoShown) {
        console.warn('[AL lightbox] Refresh failed — keeping last-good stats:', e);
        noteLine(SAVED_COPY_WORDS, 'check');
        return;
      }
      console.error('[AL lightbox] Failed:', e);
      paintPlaceholder('—');
      noteLine(LOAD_FAILED, 'error');
    } finally {
      clearTimeout(_alTimer);
    }
  }

  /**
   * Draw a year's balance from the member's records — for a load that has just read them, and again for a late answer
   * about the clerks' figures (`onAllowanceSettled`). Synchronous: the caller has checked the load is still the newest.
   * @param {{ scope: { name: string }, member: TeamMember, year: number, overrides: any[], memo: any, memoShown: boolean,
   *   figuresKnown: import('./al-allowance-state.js').AllowanceState }} args
   */
  function drawBalance({ scope, member, year, overrides, memo, memoShown, figuresKnown }) {
    const yearStr = String(year);
    const todayStr = formatISO(londonNow());
    // WHICH DAYS COUNT, AND TOWARDS WHICH YEAR (`countedAlDates`), and WHERE THE MEMBER STANDS (`alPosition`), are each
    // one answer shared with the Admin banner and the booking cap. Never a loop of the panel's own: it would count a
    // January day moved back to last year's allowance in both years.
    const { taken, booked, entitlement } = alPosition({ overrides, member, year, todayStr });
    const counted = countedAlDates({ overrides, member, year });
    // ACROSS NEW YEAR, BOTH WAYS. In: next January's days that count towards this year. Out: this January's days
    // counted towards LAST year. The read starts in an earlier December, so only this year's dates are carried out.
    const carriedIn  = [...counted].filter(d => d.startsWith(`${year + 1}-`)).length;
    const carriedOut = [...countedAlDates({ overrides, member, year: year - 1 })]
      .filter(d => d.startsWith(`${yearStr}-`)).length;
    const carry = carryLine({ year, carriedIn, carriedOut });
    // NO ENTITLEMENT ON RECORD → the em-dash state: `null - taken - booked` coerces to a confident NEGATIVE remaining.
    // It says why, because the year is reachable (before a joiner started, or a grade with no leave figures).
    if (entitlement === null) { paintPlaceholder('—'); noteLine(noAllowanceLine(member, year)); return; }
    // CHRISTMAS LEAVE (owner decision) is listed here because the figures above never count it.
    const christmas = christmasLeaveLine(christmasLeaveDates({ member, year, overrides }));
    // THE CLERKS' FIGURE NEVER HOLDS A BOXING DAY DAY IN LIEU (owner decision): the sheet's figure is the contract's,
    // and the app adds the day in lieu on top from the records. So the figure a line names, and the one a saved copy
    // keeps, is `entitlement` LESS the day in lieu, and the day in lieu beside it is always THIS read's.
    const lieu = boxingDayLieuIn(member, year, overrides);
    // THE CODE'S FIGURE IS NOT A CONFIRMED BALANCE: unchecked, it is said, and not saved.
    if (figuresKnown !== 'loaded') {
      // …AND IT IS NOT DRAWN OVER THE CLERKS' FIGURE THE SAVED COPY HOLDS. That copy was saved only from a confirmed
      // balance, so its `sheetFigure` is theirs as last checked, and the code's own may have been overruled. (A visit
      // that has HELD figures is already drawing a later one.) A copy without `sheetFigure` holds only its WHOLE
      // allowance, the day in lieu folded in, so it never stands in: it would hide a day earned since.
      const saved = memoShown && Number.isFinite(memo.sheetFigure) ? Number(memo.sheetFigure) : null;
      const lastChecked = !allowanceHeld(scope) && saved !== null && saved !== entitlement - lieu;
      const sheet = lastChecked ? /** @type {number} */ (saved) : entitlement - lieu;
      // WHAT THE ENTITLEMENT IS MADE OF — the Admin banner's own line (`entitlementNote`), so the two cannot describe
      // one number differently. A held figure this open could not refresh is the sheet's as last checked, not now.
      const breakdown = lastChecked ? lastCheckedNote(member, year, overrides)
        : entitlementNote({ member, year, overrides, sheetLastChecked: true });
      renderALStats({ taken, booked, entitlement: sheet + lieu, breakdown, carry, christmas });
      _drawnUnchecked = { scope, member, year, overrides, memo, memoShown, sheet, lastChecked };
      noteSheet(_drawnUnchecked, figuresKnown);
      return;
    }
    const breakdown = entitlementNote({ member, year, overrides, sheetLastChecked: false });
    const fresh = { taken, booked, entitlement, breakdown, carry, christmas, sheetFigure: entitlement - lieu };
    renderALStats(fresh);
    noteLine(null);   // confirmed: no longer a saved copy
    // Save for the NEXT open's instant paint — ASKED AGAIN NOW, never answered from when the read began: access may be
    // lost, or another member signed in, while the read was out. Each of those deletes this device's copy
    // (CALENDAR_DATA.md 17), and a save decided earlier would write it back.
    if (keepsBalanceFor(member.name)) saveLeaveBalance(member.name, year, fresh);
  }

  document.getElementById('alBtn')?.addEventListener('click', () => alLb.open());

  return { close: alLb.close, reloadIfOpen: () => { if (lb?.classList.contains('open')) loadALStats(); } };
}

/**
 * THE DAY PANEL (`#dayDetailLightbox`), opened on every pointer type: the hover tooltip only previews it, and touch
 * has no hover.
 * @param {{ navigateToPaycalc?: (paydayIso: string) => void, openWhoIsOn?: (who: { name: string, iso: string }) => void,
 *   openPeriod?: (paydayIso: string) => void, warmPeriod?: () => void }} deps
 * @returns {{ open: (cell: HTMLElement) => void, close: () => void }}
 */
function initDayPanel({ navigateToPaycalc, openWhoIsOn, openPeriod, warmPeriod }) {
  const dayLb    = document.getElementById('dayDetailLightbox');
  const dateEl   = /** @type {HTMLElement} */ (document.getElementById('dayDetailDate'));
  const weekEl   = /** @type {HTMLElement} */ (document.getElementById('dayDetailWeek'));
  const dayWhoEl = document.getElementById('dayDetailWho');
  const nowEl    = document.getElementById('dayDetailNow');
  const asRostEl = /** @type {HTMLElement} */ (document.getElementById('dayDetailAsRostered'));
  const glyphEl  = /** @type {HTMLElement} */ (document.getElementById('dayDetailShiftGlyph'));
  const wordsEl  = /** @type {HTMLElement} */ (document.getElementById('dayDetailShiftWords'));
  const timeEl   = /** @type {HTMLElement} */ (document.getElementById('dayDetailShiftTime'));
  const kindNoteEl = document.getElementById('dayDetailKindNote');
  const leaveYrEl = document.getElementById('dayDetailLeaveYear');
  const xmasEl    = document.getElementById('dayDetailChristmas');
  const cutoffEl  = document.getElementById('dayDetailCutoff');
  const changeEl = /** @type {HTMLElement} */ (document.getElementById('dayDetailChange'));
  const pairEl   = /** @type {HTMLElement} */ (document.getElementById('dayDetailChangePair'));
  const saidEl   = document.getElementById('dayDetailChangeSaid');
  const fromEl   = document.getElementById('dayDetailChangeFrom');
  // The caption's own words are the ordinary day's, kept to put back after a Christmas day.
  const FROM_BASE = fromEl?.textContent ?? '';
  const byEl     = /** @type {HTMLElement} */ (document.getElementById('dayDetailBy'));
  const extrasEl = /** @type {HTMLElement} */ (document.getElementById('dayDetailExtras'));
  const payBtn   = /** @type {HTMLButtonElement|null} */ (document.getElementById('dayDetailPayBtn'));
  const leaveBtn = /** @type {HTMLAnchorElement|null} */ (document.getElementById('dayDetailLeaveBtn'));
  const absenceBtn = /** @type {HTMLAnchorElement|null} */ (document.getElementById('dayDetailAbsenceBtn'));
  const periodBtn = /** @type {HTMLButtonElement|null} */ (document.getElementById('dayDetailPeriodBtn'));
  const teamBtn  = /** @type {HTMLButtonElement|null} */ (document.getElementById('dayDetailTeamBtn'));
  const teamLabel = document.getElementById('dayDetailTeamLabel');
  const editBtn  = /** @type {HTMLAnchorElement|null} */ (document.getElementById('dayDetailEditBtn'));

  /**
   * One of the day panel's routes to a list on Admin — "Leave dates" or "Absence dates" — on THE YEAR OF THE DAY
   * TAPPED, or a day in next January would open this year's list.
   * @param {HTMLAnchorElement|null} btn @param {boolean} offered @param {string|undefined} year
   * @param {string} param  the query Admin pins the list's year from @param {string} box  the list's id on Admin
   */
  function recordedDatesLink(btn, offered, year, param, box) {
    if (!btn) return;
    btn.hidden = !offered;
    btn.href = /^\d{4}$/.test(year || '') ? `admin.html?${param}=${year}#${box}` : `admin.html#${box}`;
  }

  /**
   * "Change this day": Admin with THIS day open to change (`?change=`, admin-deep-link.js). Any day of the reader's own
   * that Admin takes a change on, so not before their start date.
   * @param {boolean} personal @param {string|undefined} iso
   */
  function changeLink(personal, iso) {
    if (!editBtn) return;
    const member = getCurrentMember();
    editBtn.hidden = !(personal && iso && linkableDate(iso) && member && !isBeforeMemberStart(member, parseISODate(iso)));
    editBtn.href = editBtn.hidden ? 'admin.html' : `admin.html?change=${iso}`;
  }

  /** One shift badge, built as elements. @param {string} shift @returns {HTMLElement} */
  function _badge(shift) {
    const { cls, emoji, word, timed } = shiftBadgeParts(shift);
    // A TIMED shift shows its time, not its kind: a time tweak is often the same kind, and "Early" under an Early card
    // says nothing changed. The colour, the emoji and the spoken sentence still say the kind.
    const body = timed ? shift : word;
    const el = document.createElement('span');
    // `ddc-badge` and NOT `shift-badge`: that is a CALENDAR CELL's, sized for paper and hidden on screen (index.css),
    // which would take the pill away here. The COLOUR classes are colour-only (shared.css), so the panel takes those.
    el.className = `ddc-badge ${cls}`;
    const ic = document.createElement('span');
    ic.setAttribute('aria-hidden', 'true');
    ic.textContent = emoji;
    const tx = document.createElement('span');
    tx.textContent = body;
    el.append(ic, tx);
    return el;
  }

  // THE DAY CELL THAT HAD FOCUS when the panel opened, given it back on close (`refocusDay`).
  /** @type {HTMLElement|null} */
  let _focusedCell = null;
  /** The day the panel is about, ringed while a phone sheet is up (`.dd-open-day`). @type {HTMLElement|null} */
  let _openCell = null;
  /** Follows the open day when a read redraws the grid behind the sheet. @type {MutationObserver|null} */
  let _dayWatch = null;
  /**
   * A READ THAT LANDS BEHIND THE OPEN PANEL IS THE DAY'S NEWS: the new cell takes the ring, and the panel says what
   * that cell says. It kept the words it opened with, so a shift just changed still read as the old one, "✓ As rostered"
   * (audit, 27 Dec 2026).
   */
  function followRebuiltDay() {
    _dayWatch?.disconnect();
    const grid = document.getElementById('calendarDisplay');
    if (!grid || typeof MutationObserver !== 'function') return;
    _dayWatch = new MutationObserver(() => {
      if (!_openCell || _openCell.isConnected) return;
      const day = _openCell.dataset?.detailDay;
      const next = /** @type {HTMLElement[]} */ ([...grid.querySelectorAll('.calendar-day:not(.other-month)')])
        .find(c => c.dataset.detailDay === day);
      if (!next) return;
      _openCell = next;
      next.classList.add('dd-open-day');
      const held = /** @type {HTMLElement|null} */ (document.activeElement);
      sayTheDay(next);
      // A button the new answer takes away cannot keep the focus: it would fall out of the panel to the page.
      if (held?.closest('[hidden]') && dayPanel?.contains(held)) document.getElementById('dayDetailClose')?.focus({ preventScroll: true });
    });
    _dayWatch.observe(grid, { childList: true, subtree: true });
  }
  function refocusRebuiltDay() {
    _dayWatch?.disconnect();
    _dayWatch = null;
    _openCell?.classList?.remove('dd-open-day');
    _openCell = null;
    const was = _focusedCell;
    _focusedCell = null;
    refocusDay(was);
  }

  const dayPanel = /** @type {HTMLElement|null} */ (document.getElementById('dayDetailContent'));
  const detailLb = dayLb ? createLightbox({
    overlay:  /** @type {HTMLElement} */ (dayLb),
    content:  /** @type {HTMLElement} */ (dayPanel),
    closeBtn: /** @type {HTMLElement} */ (document.getElementById('dayDetailClose')),
    onClose:  refocusRebuiltDay,
  }) : null;
  // On a phone the panel is a bottom sheet (owner decision), closed always through the lightbox's own close.
  if (detailLb) wireSheetDrag({ handle: document.getElementById('dayDetailGrab'), panel: dayPanel, close: detailLb.close });
  // "Leave dates" leaves through `followLinkOutOf`, for the leave panel's reason (above).
  if (detailLb) document.getElementById('dayDetailContent')?.addEventListener('click', (e) => { followLinkOutOf(detailLb, e); });

  /** Open the panel on a day: every fact on it is read off the cell. @param {HTMLElement} cell */
  function openDayDetail(cell) {
    if (!detailLb) return;
    _focusedCell = document.activeElement === cell ? cell : null;
    sayTheDay(cell);
    // Measured before the open (calendar-day-sheet.js).
    liftDayAboveSheet(cell, /** @type {HTMLElement} */ (dayLb), dayPanel);
    _openCell?.classList?.remove('dd-open-day');
    _openCell = cell;
    cell.classList?.add('dd-open-day');
    followRebuiltDay();
    detailLb.open();
  }

  /** Everything the panel says of a day, read off its cell. @param {HTMLElement} cell */
  function sayTheDay(cell) {
    const d = cell.dataset;
    sayWhichDay(d);
    sayWhatItIs(d);
    drawChange(d);
    drawMarkers(d);
    // A cut-off day resolves to its own payday.
    const cutoffPayday = d.cutoffIso ? paydayForCutoff(d.cutoffIso) : null;
    sayCutoff(cutoffPayday);
    offerActions(d, d.paydayIso || cutoffPayday);
    dressSheet(cell);
  }

  /** Whose day, which day, and its roster week. @param {DOMStringMap} d */
  function sayWhichDay(d) {
    dateEl.textContent = (d.detailDay || '').replace(/(\d) /, '$1\u00a0');   // "16 / September" at larger text
    // The roster week for THIS date, or nothing: which members have one is the renderer's call (`weekContext`).
    line(weekEl, d.detailWeek);
    // WHOSE DAY IT IS: often a colleague's, and on a phone the glass blurs the picker that says whose. The dialog's
    // name carries it too, set before the open, so a screen reader hears it as focus moves in.
    const whose = d.detailWho || '';
    line(dayWhoEl, whose);
    dayLb?.setAttribute('aria-label', whose ? `Day details, ${whose}` : 'Day details');
  }

  /** The shift, and the sentences that explain it. @param {DOMStringMap} d */
  function sayWhatItIs(d) {
    // Separate spans, so a 320px wrap breaks between words and time, never inside the value (`splitShiftLine`,
    // shift-words.js). No fall-back for an older renderer's dataset: a release's modules are served together.
    wordsEl.textContent = d.detailShiftWords || '';
    line(timeEl, d.detailShiftTime);
    // What a Spare, Rest Day Working or Other day means — the renderer's sentence (`shiftExplanation`).
    line(kindNoteEl, d.detailKindNote);
    // A January leave day moved back to last year's allowance says so (leave-year.js).
    const from = asYear(d.detailLeaveYear);
    line(leaveYrEl, from && `From the ${from} allowance`);
    line(xmasEl, christmasDayLine(d));
    line(glyphEl, d.detailShiftValue ? shiftBadgeParts(d.detailShiftValue).emoji : '');
  }

  /**
   * THE CHANGE: the badge the grid would have drawn for what the roster gave, struck through (index-panels.css). What
   * the day is NOW is the card above it, with its "Changed" chip. Shown only when an override changed the day — or, on
   * Christmas leave, which nobody changed, as what the day "would have been": not struck, and with no chip. Real
   * elements with `textContent`, never `innerHTML`: markup stashed in a `data-` attribute is an injection surface.
   * @param {DOMStringMap} d
   */
  function drawChange(d) {
    const from = d.detailWouldBe ?? (d.detailNowShift && d.detailBaseShift);
    if (from) {
      pairEl.replaceChildren(_badge(from));
      line(byEl, d.detailBy);
      // The badge is the BASE ROSTER, not the previous value — or, on 25 or 26 December where a record changed a
      // day of Christmas leave, that leave — and the caption says which (the renderer decides).
      if (fromEl) fromEl.textContent = d.detailWouldBe ? 'Would have been' : d.detailFromChristmas === '1' ? 'Changed from Christmas leave' : FROM_BASE;
    }
    if (saidEl) saidEl.textContent = from ? changeSaid(d) : '';
    changeEl.hidden = !from;
    // "As rostered" shows ONLY where the renderer saw a server read settle for the month. Its ABSENCE is not the
    // opposite claim: on a last-known-good month neither line renders (calendar-data-state.js).
    if (asRostEl) asRostEl.hidden = !d.detailAsRostered;
  }

  /**
   * THE DAY MARKERS, AS THE CALENDAR'S OWN ICONS. `detailMarkers` is the structured form of the tooltip's sentence. A
   * failed parse falls back to the sentence: a chip row is a nicety, the FACT is not.
   * @param {DOMStringMap} d
   */
  function drawMarkers(d) {
    /** @type {{icon?:string,label?:string}[]} */ let markers;
    try { markers = d.detailMarkers ? JSON.parse(d.detailMarkers) : []; } catch { markers = []; }
    // The cut-off's own rows name it (`sayCutoff`), so it is not said twice.
    const chips = sayToday(nowEl, markers).filter(m => !(d.cutoffIso && m.label === 'Pay cut-off'));
    if (markers.length) extrasEl.replaceChildren(...chips.map(_markerChip));
    else extrasEl.textContent = d.detailExtras || '';
    extrasEl.hidden = markers.length ? !chips.length : !d.detailExtras;
  }

  /** Which payday the shifts on each side of a cut-off are paid on. @param {string|null} payday  the cut-off's own */
  function sayCutoff(payday) {
    if (cutoffEl) cutoffEl.hidden = !payday;
    if (!payday) return;
    line(document.getElementById('dayDetailCutoffPaid'), paidOn(payday));
    line(document.getElementById('dayDetailCutoffNext'), paidOn(paydayAfter(payday)));
  }

  /**
   * The panel's buttons, each only on a day and for a reader it is true for.
   * @param {DOMStringMap} d @param {string|null} payTarget  the payday a pay-marked day leads to
   */
  function offerActions(d, payTarget) {
    // FIVE ACTIONS ARE ADDRESSED TO A PERSON, AND THE PANEL MUST NOT OFFER THEM TO SOMEBODY ELSE (owner): each opens
    // YOUR records or calculator, so on a colleague's calendar it would silently change subject. Asked per open, never
    // cached: the selected member and the access can both change without a reload.
    const personal = personalActionsAllowed({
        accessType:  getAccessType(),
        sessionName: getSession()?.name,
        shownMember: getCurrentMember()?.name,
    });
    // ANNUAL LEAVE: keyed on the EFFECTIVE value, so it appears for exactly the days that show 🏖️. A real link, so it
    // can be opened in a new tab.
    recordedDatesLink(leaveBtn, personal && d.detailShiftValue === 'AL', d.detailYear, 'alYear', 'alBookedBox');
    // ABSENCE: the same route (owner decision), on the same two rules; the EFFECTIVE value again, so a suppressed
    // absence on a rest day offers nothing. `?absenceYear=`, not `sickYear`: the address bar is staff-facing copy.
    recordedDatesLink(absenceBtn, personal && d.detailShiftValue === 'SICK', d.detailYear, 'absenceYear', 'sickBookedBox');
    // Pay-marked day: an explicit route to the calculator, so a tap on such a day never teleports there.
    actionButton(payBtn, personal && payTarget && navigateToPaycalc ? () => navigateToPaycalc(payTarget) : null);
    // …and the hours and days on that payslip's dates (owner): the one way in to them (calendar-period-sheet.js).
    actionButton(periodBtn, personal && payTarget && openPeriod ? () => openPeriod(payTarget) : null);
    if (periodBtn && !periodBtn.hidden) warmPeriod?.();
    // WHO'S ON WITH ME (owner decision) — a day worked WITH times (`detailWorkedTimes`), for anybody admitted to the
    // Calendar: not a personal action. From today to the Saturday ending the week three weeks on, and Boxing Day (owner
    // decision): the card's own rule, `onWithOffered`, asked here so no button opens nothing.
    const name = d.detailWho, iso = d.detailIso;
    const onWith = openWhoIsOn && name && iso && d.detailWorkedTimes && onWithOffered(iso, londonNow()) && getAccessType() === 'named';
    actionButton(teamBtn, onWith ? () => openWhoIsOn({ name, iso }) : null);
    changeLink(personal, d.detailIso);
    if (onWith && teamLabel) teamLabel.textContent = name === getSession()?.name ? 'Who’s on with me' : `Who’s on with ${name}`;
  }

  /**
   * Offer a button that leaves the panel for somewhere else, or put it away. THE JUMP WAITS FOR THE CLOSE'S BACK:
   * `close()` takes the panel's history entry off with a `history.back()` the browser answers LATER, and a navigation
   * or Team View entry started before it would race it. `whenHistorySettled` runs the jump after, so one Back returns
   * to the Calendar.
   * @param {HTMLButtonElement|null} btn @param {(() => void)|null} go
   */
  function actionButton(btn, go) {
    if (!btn) return;
    btn.hidden = !go;
    btn.onclick = go && (() => { detailLb?.close(); whenHistorySettled(go); });
  }

  /** THE SHEET WEARS THE DAY IT OPENED FROM (index-panels.css): its kind's tint, today's gold, and a change's mark.
   *  @param {HTMLElement} cell */
  function dressSheet(cell) {
    if (!dayPanel) return;
    dayPanel.dataset.kind = daySheetKind(cell);
    dayPanel.toggleAttribute('data-today', !!cell.classList?.contains('today'));
    dayPanel.toggleAttribute('data-changed', !changeEl.hidden && !cell.dataset.detailWouldBe);
  }

  return { open: openDayDetail, close: () => { detailLb?.close(); } };
}
