// @ts-check
/**
 * calendar-al-lightbox.js — Annual Leave lightbox and day-detail lightbox for index.html.
 *
 * Owns: AL stats fetch + display, day-detail content hydration.
 * Does NOT own: override cache (calendar-overrides.js), member selection (calendar-member.js), period
 * arithmetic (paycalc-periods.js).
 * Edit here for: AL entitlement display and its breakdown line, day-detail content.
 *
 * The day panel is the only place a touch user reads what a day IS. Every badge, glyph and marker on it comes
 * from an authority elsewhere — `shiftBadgeParts` (roster-data.js), `dayMarkers` and `weekContext`
 * (calendar-renderer.js) — so it can never colour or name a day differently from the grid it was opened from.
 * The layout reasoning sits beside each zone in index.html and index.css, and the geometry is pinned by the
 * `day detail:` block of e2e/calendar-*.spec.js, because no behavioural assertion can see one box overlapping another.
 */

import { createLightbox, followLinkOutOf, whenHistorySettled } from './overlay.js';
import { onCalendarAccess, hasCalendarAccess } from './calendar-access-state.js';
import { getAccessType } from './calendar-access.js';
import { personalActionsAllowed } from './calendar-access-core.js';
import { getSession } from './session.js';
import { shiftBadgeParts } from './roster-data.js';
import { formatISO, parseISODate } from './date-format.js';
import { getCurrentMember, isFirstRun } from './calendar-member.js';
import { getDisplayYear } from './calendar-state.js';
import { db, collection, query, where, getDocs, COLLECTIONS } from './firebase-client.js';
import { paydayForCutoff, CONFIG } from './roster-data.js';
import { countedAlDates, alPosition, entitlementNote, balanceFace, boxingDayLieuYear, boxingDayLieuIn } from './al-entitlement.js';
import { christmasLeaveDates, christmasLeaveLine, christmasDueLine, boxingDayForAllowance, CHRISTMAS_LEAVE_FROM_YEAR } from './christmas-leave.js';
import { carryLine } from './leave-year.js';
import { onWithOffered } from './calendar-team-onwith.js';
import { readLeaveBalance, saveLeaveBalance, sweepRetiredLeaveKeys } from './calendar-snapshot.js';
import { readAllowances, allowanceState, allowanceHeld, allowanceSheetLine, onAllowanceSettled, scopeKey } from './al-allowance-state.js';
import { wireSheetDrag } from './sheet-drag.js';
import { liftDayAboveSheet, daySheetKind } from './calendar-day-sheet.js';
/** @typedef {import('./roster-data.js').TeamMember} TeamMember */

/**
 * Initialise the Annual Leave lightbox and the day-detail lightbox.
 * Returns handles that the coordinator needs to pass to other modules.
 *
 * @param {{ navigateToPaycalc?: (paydayIso: string) => void, isTeamView?: () => boolean,
 *           openWhoIsOn?: (who: { name: string, iso: string }) => void }} [deps]
 *   navigateToPaycalc — wired to the day-detail "Pay estimate" button on pay-marked days.
 *   openWhoIsOn — wired to "Who’s on with me" on a day worked with times, today or later: Team Week View
 *   on that date's week, with the colleagues whose duties overlap the member's shift (calendar-team-view.js).
 *   isTeamView — whether Team Week View is on screen, where the name picker is not (the leave panel's
 *   first-run hint says where to choose a name).
 * @returns {{ openDayDetail: (cell: HTMLElement) => void, closeALLightbox: () => void }}
 */
export function initCalendarLightboxes({ navigateToPaycalc, isTeamView, openWhoIsOn } = {}) {
  // ── ANNUAL LEAVE LIGHTBOX ───────────────────────────────────────────────────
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

  const prevYearBtn = /** @type {HTMLButtonElement|null} */ (document.getElementById('alLbPrevYear'));
  const nextYearBtn = /** @type {HTMLButtonElement|null} */ (document.getElementById('alLbNextYear'));
  const viewLink    = /** @type {HTMLAnchorElement|null} */ (document.getElementById('alLbViewLink'));

  // THE PANEL'S OWN YEAR (owner: "as we are nearing the end of the year I would like to be able to tap right
  // and see 2027's"). It OPENS on the year the calendar shows, and ‹ › move it without moving the calendar —
  // paging the month grid a whole year to ask about leave would lose the reader's place. Bounded by the
  // calendar's own CONFIG years.
  // IN TEAM VIEW TOO, IT OPENS ON THE MONTH GRID'S YEAR (panels audit O2, owner 16 Dec 2026: kept), not the year of the
  // week on screen: a week can straddle two years, so Team View has no one year to give, and ‹ › move it anyway.
  let alYear = getDisplayYear();

  /** The earliest year ‹ steps back to: the calendar's own first year, or the member's start year if
   *  later — a year before they joined has no allowance (al-contract.js), so a joiner's ‹ landed on a
   *  page of dashes one tap back. @param {TeamMember|null|undefined} member */
  const firstLeaveYear = (member) => Math.max(CONFIG.MIN_YEAR,
    member?.startDate instanceof Date ? member.startDate.getFullYear() : CONFIG.MIN_YEAR);

  const alPanel = /** @type {HTMLElement|null} */ (document.getElementById('alLightboxContent'));
  const alLb = createLightbox({
    overlay:  /** @type {HTMLElement} */ (lb),
    content:  /** @type {HTMLElement} */ (alPanel),
    closeBtn: /** @type {HTMLElement} */ (document.getElementById('alLightboxClose')),
    onOpen:   () => { alYear = getDisplayYear(); loadALStats(); },
  });
  // On a phone this panel is a bottom sheet too (owner, 29 Nov 2026), with the day panel's handle and drag,
  // closing through the lightbox's own close (sheet-drag.js). No lift: it is opened from a button, not a day.
  wireSheetDrag({ handle: document.getElementById('alLightboxGrab'), panel: alPanel, close: alLb.close });
  // ITS TWO LINKS LEAVE THROUGH `followLinkOutOf` (overlay.js), as a notice's link does. "Record leave" and
  // "Leave dates" are plain links to Admin; followed from inside the open panel, Admin stacked on the panel's
  // own history entry, so one Back came back to that entry and the next did nothing. The link REPLACES the
  // panel's entry, so Back from Admin lands on the Calendar. A new tab and a modified click are left to the
  // browser. e2e/calendar-day-detail.spec.js → "one Back".
  document.getElementById('alLightboxContent')?.addEventListener('click', (e) => { followLinkOutOf(alLb, e); });

  /** @param {number} step */
  function stepALYear(step) {
    const next = alYear + step;
    if (next < firstLeaveYear(isFirstRun() ? null : getCurrentMember()) || next > CONFIG.MAX_YEAR) return;
    alYear = next;
    loadALStats();
  }
  prevYearBtn?.addEventListener('click', () => stepALYear(-1));
  nextYearBtn?.addEventListener('click', () => stepALYear(1));

  // Last-known-good stats memo, per member+year. A one-shot getDocs is SERVER-first (the persistent cache is
  // only its offline fallback), so every open sat on '…' for a full round trip; drawing the last good result
  // at once, then refreshing it from the member-narrowed query, is the app's stale-while-revalidate pattern.
  // LABELLED AS A SAVED COPY until that refresh lands (CALENDAR_DATA.md 18): leave recorded since is not in
  // it. ONLY THE READER'S OWN, AND IT GOES WITH THEM: kept in the member's own stored roster
  // (calendar-snapshot.js), so written only for the member signed in, on their own panel, and deleted at
  // every sign-out and lost grant — a shared phone must not keep every balance anybody opened on it.
  sweepRetiredLeaveKeys();

  const statsEl  = document.querySelector('.al-lb-stats');
  const remLblEl = document.getElementById('alLbLblRemaining');

  // The markup's own words are the could-not-load answer, kept to put back after another line. A
  // status, so a check failing while the panel is open is spoken (the month grid's label is one too).
  const LOAD_FAILED = alErrorEl?.textContent ?? '';
  alErrorEl?.setAttribute('role', 'status');
  /** The line under the figures, for when they are not a confirmed balance — or there are none.
   *  @param {string|null} text */
  function noteLine(text) {
    if (!alErrorEl) return;
    alErrorEl.textContent = text ?? '';
    alErrorEl.hidden = !text;
  }

  /** Why a year has no allowance, in one line, for the em-dash state. @param {TeamMember|null|undefined} member @param {number} year */
  function noAllowanceLine(member, year) {
    if (member?.startDate instanceof Date && year < member.startDate.getFullYear()) {
      return `No allowance for ${year}: that is before their start date.`;   // "their": the panel may show a colleague
    }
    return `No allowance on record for ${year}: the app keeps leave figures only for Customer Experience Ambassadors (CEA), Customer Experience Supervisors (CES) and Dispatchers.`;
  }

  /** Every not-a-figure state — '…' while loading, '—' with nothing to show. Muted:
   *  in the figures' teal they read as four real values.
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

  /** Paint the four figures + breakdown. One renderer for the memo and fresh paths so they
   *  can never drift. @param {{ taken:number, booked:number, entitlement:number, breakdown:string|null, carry?:string|null, christmas?:string|null }} s */
  function renderALStats(s) {
    const remaining = s.entitlement - s.taken - s.booked;
    statsEl?.classList.remove('is-pending');
    entEl.textContent    = String(s.entitlement);
    takenEl.textContent  = String(s.taken);
    bookedEl.textContent = String(s.booked);
    // OVER, NOT MINUS (the rule is `balanceFace`, al-entitlement.js, which Admin shares). Past the
    // entitlement the cell says how far over, in the same red, and its label says so — the group is labelled
    // by it, so a screen reader hears "Over, 16" too.
    const face = balanceFace(remaining);
    remEl.textContent    = face.figure;
    if (remLblEl) remLblEl.textContent = face.label;
    remEl.className      = 'al-lb-val' + (face.tone === 'none' ? ' empty' : face.tone === 'low' ? ' low' : '');
    // A footnote under the figures since 22 Nov 2026, not a caption inside the Entitlement cell, so it
    // names the figure it explains: "Allowance 33: includes 1 day in lieu for working Boxing Day 2026".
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
   * May this device keep a leave balance for `name`: is it the READER'S OWN, signed in by name, on
   * their own panel? Asked as the panel opens (may the saved copy be shown?) and asked AGAIN as the
   * read lands (may the new one be saved?) — the save below says why the first answer is not reused.
   * @param {string|undefined} name
   */
  const keepsBalanceFor = (name) => getAccessType() === 'named'
    && personalActionsAllowed({ accessType: 'named', sessionName: getSession()?.name, shownMember: name });

  // Generation token: a slow load for member A resolving after the user switched to member B (and
  // reopened) must not overwrite B's figures with A's. Each call takes the next gen; a stale one bails.
  let _alLoadGen = 0;
  /** What the open panel drew without a checked allowance: whose, for which year, the records it was drawn from,
   *  the saved copy it may stand in from, the CLERKS' figure it named (`sheet` — never with a Boxing Day day in lieu,
   *  below) and whether that figure is the saved copy's, the clerks' as last checked (`lastChecked`). ALWAYS THE NEWEST
   *  LOAD'S: every load empties it before anything else, and only a load still the newest fills it, so it carries no
   *  generation of its own (a check of one could never fail — panels audit G3).
   *  @type {{ scope: { name: string }, member: TeamMember, year: number, overrides: any[], memo: any,
   *  memoShown: boolean, sheet: number, lastChecked: boolean }|null} */
  let _drawnUnchecked = null;

  /** The line under the figures for a balance drawn without a checked allowance — one expression for the draw and
   *  the late answer (panels audit D1), so the two cannot name different figures. It names the CLERKS' figure, which
   *  never holds a Boxing Day day in lieu: Admin's banner says the same of the same state (admin-al-banner.js,
   *  `boxingDayLieuIn`). @param {NonNullable<typeof _drawnUnchecked>} drawn @param {import('./al-allowance-state.js').AllowanceState} known */
  const sheetLineFor = (drawn, known) => allowanceSheetLine({ state: drawn.lastChecked && known !== 'checking' ? 'stale' : known,
    held: drawn.lastChecked || allowanceHeld(drawn.scope), entitlement: drawn.sheet });

  /** The footnote while a saved copy's clerks' figure stands in (panels audit B3): the sheet's figure AS LAST CHECKED —
   *  the plain "from the clerks' leave sheet" claims it NOW (al-allowance-state.js) — and each Boxing Day day in lieu
   *  THIS read finds, in `entitlementNote`'s words (al-entitlement.test.mjs pins them there; the panel's suite pins
   *  that these match). The saved copy's own footnote described the day in lieu as it stood when it was saved.
   *  @param {TeamMember} member @param {number} year @param {any[]} overrides @returns {string} */
  function lastCheckedNote(member, year, overrides) {
    const parts = ['From the clerks’ leave sheet when last checked'];
    for (const by of [boxingDayForAllowance(year), year]) {
      if (boxingDayLieuYear(member, by, overrides) !== year) continue;
      parts.push(`includes 1 day in lieu for working Boxing Day ${by}${by === year ? ', taken on leave after it that December' : ''}`);
    }
    return parts.join('; ');
  }

  // ANY read of that member's figures settling says how it ended — this open's, or an earlier open's still out
  // (al-allowance-state.js keeps both): landed, the panel is drawn again as a confirmed balance — FROM THE RECORDS IT
  // ALREADY DREW (panels audit B4). It used to run the whole load again, which painted the OLDER saved copy over
  // records it had just drawn and read them a second time; a second read that failed left the panel on that older
  // copy. Failed, its line says so, naming a figure an earlier read landed as last checked.
  onAllowanceSettled((key) => {
    const drawn = _drawnUnchecked;
    if (!drawn || scopeKey(drawn.scope) !== key || !lb?.classList.contains('open')) return;
    const known = allowanceState(drawn.scope);
    if (known === 'loaded') { _drawnUnchecked = null; drawBalance({ ...drawn, figuresKnown: known }); return; }
    noteLine(sheetLineFor(drawn, known));
  });

  async function loadALStats() {
    const myGen   = ++_alLoadGen;
    _drawnUnchecked = null;
    // A FIRST RUN IS NOBODY'S LEAVE: the selector falls back to a default member nobody
    // picked, which the grid, the print header and the usage counter already refuse to show as anyone's.
    const firstRun = isFirstRun();
    const member  = firstRun ? null : getCurrentMember();
    const year    = alYear;
    const yearStr = String(year);

    // WHOSE LEAVE THIS IS (owner: "the AL screen doesn't tell me whose AL I'm looking at"). The panel shows
    // the member the Calendar has chosen — a colleague's as readily as the reader's own — and four bare
    // figures read as the reader's. So it names them on every open, from the same `member` the figures are
    // counted for, and the dialog's name carries it too: onOpen runs this before the panel is shown or
    // focused, so a screen reader announces whose balance it is on arrival.
    const whoName = member?.name ?? '';
    if (whoEl) { whoEl.textContent = whoName; whoEl.hidden = !whoName; }
    lb?.setAttribute('aria-label', whoName ? `Annual Leave balance, ${whoName}` : 'Annual Leave balance');

    yearEl.textContent = yearStr;
    // aria-disabled, never `disabled`: a disabled button drops the keyboard focus it holds to <body>,
    // inside a modal, the moment ‹ reaches the first year. stepALYear is the no-op, as #prevMonth's is.
    prevYearBtn?.setAttribute('aria-disabled', String(year <= firstLeaveYear(member)));
    nextYearBtn?.setAttribute('aria-disabled', String(year >= CONFIG.MAX_YEAR));
    // "Leave dates" opens Admin's list ON THIS YEAR. Admin's list is the signed-in member's
    // own, so — like the day panel's "Leave dates" — it is offered only when the panel is showing
    // that member (`personalActionsAllowed`); on a colleague's calendar it would change subject.
    const ownPanel = personalActionsAllowed({
      accessType: getAccessType(), sessionName: getSession()?.name, shownMember: member?.name,
    });
    if (viewLink) {
      viewLink.href = `admin.html?alYear=${yearStr}#alBookedBox`;
      viewLink.hidden = !ownPanel;
    }
    // A saved balance is the READER'S OWN or none: signed in by name, on their own panel.
    const keepsBalance = keepsBalanceFor(member?.name);
    noteLine(null);

    // In Team View the name picker is not on screen (index.css hides it there), so the hint says where
    // it is: back in the month view. "📅 Month" is that view's button, word for word.
    // A signed-in login on a first run has no roster row of its own (Other Staff, a hidden manager —
    // `isFirstRun`), so its name is not in the list and it has no leave here: it is asked for A name, and
    // told whose leave that shows, never sent looking for "your name" (5 Dec 2026). Signed out, a new
    // visitor is still asked for their own, as the first-run prompt asks (calendar-member-messages.js).
    if (!member) {
      paintPlaceholder('—');
      if (firstRun) {
        const noRowOfItsOwn = !!getSession()?.name;
        noteLine(isTeamView?.()
          ? (noRowOfItsOwn ? 'Go back to 📅 Month and choose a name to see that person’s leave.'
                           : 'Go back to 📅 Month and choose your name to see your leave.')
          : (noRowOfItsOwn ? 'Choose a name first to see that person’s leave.'
                           : 'Choose your name first to see your leave.'));
      }
      return;
    }

    // NO ACCESS, NO READ (CALENDAR_DATA.md 3; panels audit O3, owner 16 Dec 2026). Every other override read asks
    // the one access state before it goes out; this one went out whatever it said, held in only by the lock card
    // hiding the button and by the server's rules. So it asks too, and draws the dashes — no saved copy either, which
    // is part of the stored copy access guards (invariant 17). A grant landing while the panel is up loads it (the
    // access listener at the foot of this function's module).
    if (!hasCalendarAccess()) { paintPlaceholder('—'); return; }

    // Instant paint from the last successful load (if any) while the refresh runs, labelled as the
    // saved copy it is; else the '…' placeholders as before. A malformed memo falls through to placeholders.
    /** @type {any} */
    let memo = null;
    if (keepsBalance) memo = readLeaveBalance(/** @type {TeamMember} */ (member).name, year);
    const memoShown = !!(memo && Number.isFinite(memo.taken) && Number.isFinite(memo.booked) && Number.isFinite(memo.entitlement));
    if (memoShown) {
      renderALStats(memo);
      noteLine('Saved copy — checking for changes…');
    } else {
      paintPlaceholder('…');   // also resets a prior load's low/empty colour (v16.22)
    }

    /** @type {ReturnType<typeof setTimeout>|undefined} */
    let _alTimer;

    // THE ALLOWANCE FROM THE CLERKS' SHEET (owner, 30 Nov 2026; al-contract.js): the member's stored figures,
    // read beside their records and never holding the panel up for long. Failed, slow or offline, the code's
    // figures are drawn (al-allowance-read.js) but NOT as a confirmed balance: the line under the figures
    // says the sheet could not be checked, and nothing is saved, so the saved copy keeps the clerks' figure
    // it had. A late answer redraws: landed, as a confirmed balance; failed, saying so.
    // Every year of theirs at once: the Boxing Day chain asks the years before this one (al-entitlement.js →
    // `boxingDayLieuYear`). What is known of them — loaded, checking, stale (an earlier open's figure this
    // one could not refresh) or unchecked — and the words for each are al-allowance-state.js's, the account
    // Admin's banner keeps too.
    const scope = { name: member.name };
    const figures = readAllowances(scope);

    try {
      /** @type {any[]} */
      const memberOverrides = [];
      const snap = await Promise.race([
        // Narrowed to THIS member: a date-range-only query downloaded the whole year of overrides for EVERY
        // member on each open (the main slow-load cause). Its (memberName ASC, date ASC) composite index is
        // declared in firestore.indexes.json and deployed by deploy-rules.yml.
        // …TO THE END OF NEXT JANUARY: a day there may come out of THIS year's allowance (leave-year.js), and
        // a panel that never read it would show this year a day too generous.
        // …AND FROM THE FIRST CHRISTMAS THE RULES APPLY TO. A worked Boxing Day's day in lieu is in this
        // year's allowance unless the leave of the December it was earned in needed it, which turns on the
        // day carried in from the Boxing Day before, and so back to the first (boxingDayLieuYear,
        // al-entitlement.js); from last year's Boxing Day alone, a day spent that December would still be
        // counted here. Its Boxing Day week before is read too, for a Spare week over New Year
        // (countedAlDates).
        getDocs(query(
          collection(db, COLLECTIONS.overrides),
          where('memberName', '==', /** @type {TeamMember} */ (member).name),
          where('date', '>=', `${Math.min(boxingDayForAllowance(year), CHRISTMAS_LEAVE_FROM_YEAR - 1)}-12-26`),
          where('date', '<=', `${year + 1}-01-31`)
        )),
        new Promise((_, reject) => { _alTimer = setTimeout(() => reject(new Error('AL load timeout')), 15_000); }),
      ]);
      if (myGen !== _alLoadGen) return;   // a newer load started while this was in flight — discard
      // A CACHE-SERVED ANSWER IS NOT A BALANCE. Offline, Firestore answers from whatever the device holds —
      // perhaps a few of the year's records — and counting those OVERSTATES the leave left, then saves it as
      // last-known-good. The rule the Calendar's month fetch and Admin's store reads follow: refuse it, so
      // the catch keeps the memo on screen or shows "couldn't load".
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
      if (myGen !== _alLoadGen) return;   // a newer load superseded this one — don't clobber its result
      // Memo already on screen → keep the last-good figures, no partial or blank clobber, but SAY they were
      // not checked, in the month grid's words (CALENDAR_DATA.md 18): a balance is read to plan leave. No
      // memo → the visible error state.
      if (memoShown) {
        console.warn('[AL lightbox] Refresh failed — keeping last-good stats:', e);
        noteLine('Saved copy — couldn’t check for changes');
        return;
      }
      console.error('[AL lightbox] Failed:', e);
      paintPlaceholder('—');
      noteLine(LOAD_FAILED);
    } finally {
      // Stop the 15s timeout once the race has settled (success / error / timeout) — on the fast
      // path getDocs wins in ~1s but the timer kept running to 15s, accumulating one per open.
      clearTimeout(_alTimer);
    }
  }

  /**
   * Draw a year's balance from the member's records — for a load that has just read them, and again for a late
   * answer about the clerks' figures (`onAllowanceSettled`, above), which redraws from the SAME records rather than
   * reading them again. Synchronous: whoever calls it has checked the load is still the newest.
   * @param {{ scope: { name: string }, member: TeamMember, year: number, overrides: any[], memo: any, memoShown: boolean,
   *   figuresKnown: import('./al-allowance-state.js').AllowanceState }} args
   */
  function drawBalance({ scope, member, year, overrides, memo, memoShown, figuresKnown }) {
    const yearStr = String(year);
    const todayStr = formatISO(new Date());
    // WHICH DAYS COUNT, AND TOWARDS WHICH YEAR, IS ONE QUESTION WITH ONE ANSWER — `countedAlDates`
    // (al-entitlement.js), which the Admin banner and the booking cap read. A loop of the panel's own
    // counted a day towards the year its DATE starts with, so a January day moved back to last year's
    // allowance counted in both years.
    // AND WHERE THE MEMBER STANDS IS ONE ANSWER TOO — `alPosition`, the Admin banner's: which days are
    // taken and which booked, and the entitlement beside them. One copy is one place for the two screens to disagree.
    const { taken, booked, entitlement } = alPosition({ overrides, member, year, todayStr });
    const counted = countedAlDates({ overrides, member, year });
    // ACROSS NEW YEAR, BOTH WAYS. In: days dated next January that count towards this year. Out: this
    // January's days counted towards LAST year. The read starts on last year's Boxing Day, so leave in the
    // last days of December is last year's own and left out: only this year's dates are carried out.
    const carriedIn  = [...counted].filter(d => d.startsWith(`${year + 1}-`)).length;
    const carriedOut = [...countedAlDates({ overrides, member, year: year - 1 })]
      .filter(d => d.startsWith(`${yearStr}-`)).length;
    const carry = carryLine({ year, carriedIn, carriedOut });
    // NO ENTITLEMENT ON RECORD → the em-dash state, as for "no member": `renderALStats` would otherwise do
    // `null - taken - booked` and paint a NEGATIVE remaining as confidently as a real one (null coerces to
    // 0, so it succeeds quietly).
    // …AND IT SAYS WHY: four dashes and no words read as a fault. Such a year is reachable — the panel
    // opens on the calendar's year, which can be before a joiner started, and a change of grade can step
    // into a year with no leave figures.
    if (entitlement === null) { paintPlaceholder('—'); noteLine(noAllowanceLine(member, year)); return; }
    // CHRISTMAS LEAVE (v25.37, owner 5 Nov 2026) — shown on the calendar and listed here, because
    // the figures above leave it out: it is never counted (al-entitlement.js).
    const christmas = christmasLeaveLine(christmasLeaveDates({ member, year, overrides }));
    // THE CLERKS' FIGURE NEVER HOLDS A BOXING DAY DAY IN LIEU (panels audit B1/B2, owner 16 Dec 2026, as Admin's O2):
    // the sheet's figure is the contract's, and the day in lieu is the app's own, added on top from the records.
    // So the figure a line names "when last checked", and the figure a saved copy keeps, is `entitlement` LESS the
    // day in lieu (`boxingDayLieuIn`), and the day in lieu beside it is always THIS read's — a day earned since a
    // copy was saved is in the allowance, and one corrected away since is not.
    const lieu = boxingDayLieuIn(member, year, overrides);
    // THE CODE'S FIGURE IS NOT A CONFIRMED BALANCE (header above): unchecked, it is said, and not saved.
    if (figuresKnown !== 'loaded') {
      // …AND IT IS NOT DRAWN OVER THE CLERKS' FIGURE THE SAVED COPY HOLDS. A visit that has HELD figures ('stale',
      // or 'checking' again after an earlier landing) is already drawing the clerks' figure it read, later than any
      // saved copy. Otherwise the saved copy was saved only from a confirmed balance, so its clerks' figure
      // (`sheetFigure`) is theirs as last checked, and the code's own would replace it with a figure they may have
      // overruled. So the records are this read's, the clerks' figure the saved copy's, and the line says it is
      // the allowance when last checked. A copy saved before `sheetFigure` was kept holds only its WHOLE
      // allowance, the day in lieu folded in as it stood then: it never stands in — never a saved copy's whole
      // allowance in place of a day earned since — and the code's figure is drawn, said to be unchecked, until
      // the next confirmed read saves a copy that keeps it.
      const saved = memoShown && Number.isFinite(memo.sheetFigure) ? Number(memo.sheetFigure) : null;
      const lastChecked = !allowanceHeld(scope) && saved !== null && saved !== entitlement - lieu;
      const sheet = lastChecked ? /** @type {number} */ (saved) : entitlement - lieu;
      // WHAT THE ENTITLEMENT IS MADE OF — the Admin banner's own line (`entitlementNote`), so the two cannot
      // describe one number differently. It takes the base from the member, so a joining year reads
      // "(pro-rated)", and a Boxing Day in lieu is named as one rather than folded into "BH lieu" (in 2026
      // Boxing Day is no bank holiday at all). A held figure this open could not refresh is the sheet's as
      // last checked, not its figure now (al-entitlement.js) — and so is a saved copy's standing in.
      const breakdown = lastChecked ? lastCheckedNote(member, year, overrides)
        : entitlementNote({ member, year, overrides, sheetLastChecked: true });
      renderALStats({ taken, booked, entitlement: sheet + lieu, breakdown, carry, christmas });
      _drawnUnchecked = { scope, member, year, overrides, memo, memoShown, sheet, lastChecked };
      noteLine(sheetLineFor(_drawnUnchecked, figuresKnown));
      return;
    }
    const breakdown = entitlementNote({ member, year, overrides, sheetLastChecked: false });
    const fresh = { taken, booked, entitlement, breakdown, carry, christmas, sheetFigure: entitlement - lieu };
    renderALStats(fresh);
    noteLine(null);   // confirmed: no longer a saved copy
    // Persist the last-known-good memo so the NEXT open paints instantly (best-effort) — ASKED AGAIN NOW,
    // never answered from when the read began: the read can outlive what made this the reader's own (access
    // lost, a sign-out or expiry in another tab, another member signed in). Each of those deletes this
    // device's copy (CALENDAR_DATA.md 17), and a save decided earlier wrote it back after the deletion.
    if (keepsBalanceFor(member.name)) saveLeaveBalance(member.name, year, fresh);
  }

  document.getElementById('alBtn')?.addEventListener('click', () => alLb.open());

  // ── DAY DETAIL LIGHTBOX (a click or tap on a calendar cell) ────────────────
  // The shift time, what it was changed from, and the day markers, opened on every pointer type
  // (calendar-renderer.js's click handler says why); the hover tooltip only previews it, and touch has no hover.
  const dayLb    = document.getElementById('dayDetailLightbox');
  const dateEl   = /** @type {HTMLElement} */ (document.getElementById('dayDetailDate'));
  const weekEl   = /** @type {HTMLElement} */ (document.getElementById('dayDetailWeek'));
  const dayWhoEl = document.getElementById('dayDetailWho');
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
  const teamBtn  = /** @type {HTMLButtonElement|null} */ (document.getElementById('dayDetailTeamBtn'));
  const teamLabel = document.getElementById('dayDetailTeamLabel');

  /**
   * One of the day panel's routes to a list on Admin — "Leave dates" or "Absence dates". THE YEAR OF THE DAY TAPPED,
   * as the leave panel's own link already carries: without it, a day tapped in next January opened this year's list.
   * @param {HTMLAnchorElement|null} btn @param {boolean} offered @param {string|undefined} year
   * @param {string} param  the query Admin pins the list's year from @param {string} box  the list's id on Admin
   */
  function recordedDatesLink(btn, offered, year, param, box) {
    if (!btn) return;
    btn.hidden = !offered;
    btn.href = /^\d{4}$/.test(year || '') ? `admin.html?${param}=${year}#${box}` : `admin.html#${box}`;
  }

  /**
   * One shift badge, built as elements. Same class, emoji and word as every other badge in the app.
   * @param {string} shift @param {Partial<TeamMember>|null} [who]  the member's `permanentShift`, as the cell honours it
   * @returns {HTMLElement}
   */
  function _badge(shift, who) {
    const { cls, emoji, word, timed } = shiftBadgeParts(shift, who);
    // A TIMED shift shows its time, not its kind: both sides of a time tweak classify the same way (06:20 and
    // 06:30 are both "Early"), so the kind alone drew `☀️ EARLY → ☀️ EARLY` on probably the commonest change
    // there is. The kind is still in the colour and the emoji, and the change block's spoken sentence says it
    // in words — the badges are not read (index.html says why).
    const body = timed ? shift : word;
    const el = document.createElement('span');
    // `ddc-badge` and NOT `shift-badge`: index.css owns `.shift-badge` for CALENDAR CELLS and retunes it at
    // six breakpoints (down to 7px type and `min-width: 80%`), which rendered a full-width block here with
    // the emoji above the word. The COLOUR classes are colour-only (shared.css), so the panel takes those and
    // brings its own pill.
    el.className = `ddc-badge ${cls}`;
    const ic = document.createElement('span');
    ic.setAttribute('aria-hidden', 'true');
    ic.textContent = emoji;
    const tx = document.createElement('span');
    tx.textContent = body;
    el.append(ic, tx);
    return el;
  }


  // THE DAY CELL THAT HAD FOCUS when the panel opened, given it back on close. A read landing while the panel
  // is open rebuilds the grid behind it, and a detached cell cannot take focus (it fell to <body>, where ← →
  // change month), so the same day in the new grid takes it, or the grid's own entry cell.
  /** @type {HTMLElement|null} */
  let _focusedCell = null;
  /** The day the panel is about, ringed on the grid while a phone sheet is up (index.css, `.dd-open-day`). @type {any} */
  let _openCell = null;
  /** Re-rings the open day when a read redraws the grid behind the sheet (the ring was on the old cell). @type {MutationObserver|null} */
  let _ringWatch = null;
  function keepRingOnRebuiltDay() {
    _ringWatch?.disconnect();
    const grid = document.getElementById('calendarDisplay');
    if (!grid || typeof MutationObserver !== 'function') return;
    _ringWatch = new MutationObserver(() => {
      if (!_openCell || _openCell.isConnected) return;
      const day = _openCell.dataset?.detailDay;
      const next = [...grid.querySelectorAll('.calendar-day:not(.other-month)')]
        .find(c => /** @type {HTMLElement} */ (c).dataset.detailDay === day);
      if (!next) return;
      _openCell = next;
      next.classList.add('dd-open-day');
    });
    _ringWatch.observe(grid, { childList: true, subtree: true });
  }
  function refocusRebuiltDay() {
    _ringWatch?.disconnect();
    _ringWatch = null;
    _openCell?.classList?.remove('dd-open-day');
    _openCell = null;
    const was = _focusedCell;
    _focusedCell = null;
    if (!was || was.isConnected) return;   // still in the page: the lightbox's own return does it
    const cells = /** @type {HTMLElement[]} */ ([...document.querySelectorAll('#calendarDisplay .calendar-day:not(.other-month)')]);
    const cell = cells.find(c => c.dataset.detailDay === was.dataset.detailDay) ?? cells.find(c => c.tabIndex === 0);
    if (!cell) return;
    for (const c of cells) c.tabIndex = c === cell ? 0 : -1;
    cell.focus({ preventScroll: true });
  }

  const dayPanel = /** @type {HTMLElement|null} */ (document.getElementById('dayDetailContent'));
  const detailLb = dayLb ? createLightbox({
    overlay:  /** @type {HTMLElement} */ (dayLb),
    content:  /** @type {HTMLElement} */ (dayPanel),
    closeBtn: /** @type {HTMLElement} */ (document.getElementById('dayDetailClose')),
    onClose:  refocusRebuiltDay,
  }) : null;
  // On a phone the panel is a bottom sheet (owner, 29 Nov 2026): its handle closes it by a press or a drag
  // down, always through the lightbox's own close (sheet-drag.js says why).
  if (detailLb) wireSheetDrag({ handle: document.getElementById('dayDetailGrab'), panel: dayPanel, close: detailLb.close });
  // "Leave dates" leaves through `followLinkOutOf`, for the leave panel's reason (above).
  if (detailLb) document.getElementById('dayDetailContent')?.addEventListener('click', (e) => { followLinkOutOf(detailLb, e); });

  /** @param {any} cell */
  function openDayDetail(cell) {
    if (!detailLb) return;
    _focusedCell = document.activeElement === cell ? cell : null;
    const d = cell.dataset;
    dateEl.textContent  = d.detailDay   || '';
    // The roster week for THIS date, or nothing. Which members have one is `weekContext`'s call in
    // the renderer, so the panel never has to know which rosters rotate.
    if (weekEl) {
      weekEl.textContent = d.detailWeek || '';
      weekEl.hidden = !d.detailWeek;
    }
    // WHOSE DAY IT IS — the leave panel's rule (above) on this panel. The Calendar shows a colleague's days
    // as readily as the reader's, and on a phone the glass blurs the picker that says whose, so the panel
    // names them under the date, and the dialog's name carries it — set before the open below, so a screen
    // reader hears whose day as focus moves in. From the cell (the member its grid was drawn for), as every fact here is.
    const whose = d.detailWho || '';
    if (dayWhoEl) { dayWhoEl.textContent = whose; dayWhoEl.hidden = !whose; }
    dayLb?.setAttribute('aria-label', whose ? `Day details, ${whose}` : 'Day details');
    // The words and the TIME are separate spans so a 320px wrap breaks between them, never inside the value
    // (`splitShiftLine`, calendar-renderer.js), which writes both on every day. (Its fall-back for a dataset from an
    // older renderer, "a page held open across a deploy", is gone — panels audit D6: a release's modules are served
    // together from one version-named cache, so a renderer and this panel are never of two releases.)
    wordsEl.textContent = d.detailShiftWords || '';
    if (timeEl) {
      timeEl.textContent = d.detailShiftTime || '';
      timeEl.hidden = !d.detailShiftTime;
    }
    // THE DAY'S OWN KIND GLYPH — the same emoji as the cell tapped, from the one badge authority, so the
    // colour and glyph read as properties of the shift, not only of a change.
    // A January leave day moved back to last year's allowance says so (leave-year.js); the renderer writes
    // the year only for such a day, and anything else here is ignored.
    // What a Spare, Rest Day Working or Other day means — the renderer's sentence (`shiftExplanation`).
    if (kindNoteEl) {
      kindNoteEl.textContent = d.detailKindNote || '';
      kindNoteEl.hidden = !d.detailKindNote;
    }
    if (leaveYrEl) {
      const from = /^\d{4}$/.test(d.detailLeaveYear || '') ? d.detailLeaveYear : '';
      leaveYrEl.textContent = from ? `From the ${from} allowance` : '';
      leaveYrEl.hidden = !from;
    }
    // CHRISTMAS LEAVE (owner, 5 Nov 2026) — why a Christmas day reads as leave that costs nothing, or why a
    // worked Boxing Day adds a day. The renderer decides which (christmas-leave.js has the rules); the
    // wording is neutral because this panel also shows a colleague's calendar.
    if (xmasEl) {
      const name = (/** @type {string|undefined} */ n) => n === '25' ? 'Christmas Day' : n === '26' ? 'Boxing Day' : '';
      const day  = name(d.detailChristmas);
      // Leave RECORDED on a Christmas day: not counted either, and not the
      // pattern's — so it is not "due at work", only free.
      const kept = name(d.detailChristmasRecorded);
      const lieu = /^\d{4}$/.test(d.detailBoxingLieu || '') ? d.detailBoxingLieu : '';
      const boxingYear = /^\d{4}$/.test(d.detailBoxingYear || '') ? d.detailBoxingYear : '';
      // The day can be taken from 27 December (owner, 25 Nov 2026): leave after it that December which the
      // year's allowance cannot cover uses it, and otherwise it is in the next year's (boxingDayLieuYear,
      // al-entitlement.js). Every grade alike, a Dispatcher included (owner, 29 Nov 2026).
      const lieuLine = !lieu ? ''
        : !boxingYear || lieu === boxingYear ? `Boxing Day worked when due at work: one extra day of annual leave, in place of this one, is added to the ${lieu} allowance.`
        : `Boxing Day worked when due at work: one extra day of annual leave, in place of this one, can be taken from 27 December. If leave later in December ${boxingYear} runs past that year’s allowance, it covers that; otherwise it is added to the ${lieu} allowance.`;
      xmasEl.textContent = day ? christmasDueLine(day)
        : kept ? `${kept}: annual leave recorded here does not come off the allowance.`
        : lieuLine;
      xmasEl.hidden = !(day || kept || lieu);
    }
    // A member whose worked turns all wear ONE kind (`permanentShift`): the cell's badge says that kind
    // whatever the time (calendar-renderer.js), so the glyph and the pair below say it too — naming the
    // time's kind opened a ☀️ panel from a 🌙 Late cell.
    const who = d.detailPermanentShift ? { permanentShift: d.detailPermanentShift } : undefined;
    const kindEmoji = d.detailShiftValue ? shiftBadgeParts(d.detailShiftValue, who).emoji : '';
    if (glyphEl) {
      glyphEl.textContent = kindEmoji;
      glyphEl.hidden = !kindEmoji;
    }
    // THE CHANGE, AS THE TWO BADGES THE MEMBER ALREADY READS IN THE GRID. Present only when an override
    // actually changed the day, so its absence is not a claim that nothing changed — the renderer found the
    // two values equal.
    // Built as real elements with `textContent`, never `innerHTML`: stashing `getShiftBadge`'s markup in the
    // dataset and writing it in is how a `data-` attribute becomes an injection surface. The parts come from
    // the function that builds every badge, so a shift cannot be one colour in the cell and another here.
    if (changeEl && pairEl) {
      const from = d.detailBaseShift, to = d.detailNowShift;
      if (from && to) {
        // THE ARROW TRAVELS WITH THE BADGE IT POINTS AT. The pair wraps at 320px, and with three loose flex
        // children the wrap fell after the arrow ("08:00-16:30 →" / "07:00-16:00", a sentence that lost its
        // end). Grouped, line two reads "→ 07:00-16:00"; identical when it does not wrap.
        const to_ = document.createElement('span');
        to_.className = 'ddc-to';
        to_.append(
          Object.assign(document.createElement('span'),
            { className: 'ddc-arrow', textContent: '→', ariaHidden: 'true' }),
          _badge(to, who),
        );
        pairEl.replaceChildren(_badge(from, who), to_);
        // ONE sentence for a screen reader. The badges are decorative here — read individually they would be
        // "Spare, right arrow, Early", three fragments of one fact. The headline above states the shift in full.
        if (byEl) {
          if (d.detailBy) { byEl.textContent = d.detailBy; byEl.hidden = false; }
          else              byEl.hidden = true;
        }
        // The provenance joins the SENTENCE, so a screen reader gets one fact, not two fragments. It is the
        // BASE ROSTER on the left, not the previous value, so the sentence leads with what that badge is —
        // and on 25 or 26 December, where a record changed a day of Christmas leave, the left badge IS that
        // leave, and caption and sentence say so (the renderer decides).
        // The new value is said WITH its time (`detailNowSaid`): the headline leaves it out for a member
        // whose turns all wear one kind, and the change may be only the time.
        // TEXT, NOT A LABEL: an aria-label on the block's <div> has no role a label can name, so a screen
        // reader may ignore it and read the fragments. The parts are aria-hidden in index.html; this visually
        // hidden line is what is read.
        const fromChristmas = d.detailFromChristmas === '1';
        if (fromEl) fromEl.textContent = fromChristmas ? 'Changed from Christmas leave' : FROM_BASE;
        if (saidEl) {
          const now = d.detailNowSaid || d.detailShift || '';
          saidEl.textContent = (fromChristmas ? `Changed from Christmas leave to ${now}` : `Base roster ${d.detailBase}, changed to ${now}`).trim()
            + (d.detailBy ? `. ${d.detailBy}` : '');
        }
        changeEl.hidden = false;
      } else {
        changeEl.hidden = true;
        if (saidEl) saidEl.textContent = '';
      }
    }
    // "As rostered" — the change block's other state, ONLY where the renderer saw a server read settle for
    // the month. Its ABSENCE is not the opposite claim: on a last-known-good month neither line renders, the
    // honest state (calendar-data-state.js). The renderer writes it only where it wrote no change, so the two never
    // meet (its guard for an older renderer's dataset went with D6, above).
    if (asRostEl) asRostEl.hidden = !d.detailAsRostered;
    // THE DAY MARKERS, AS THE CALENDAR'S OWN ICONS. `detailMarkers` is the structured form of the list the
    // tooltip's sentence comes from, so the two cannot name different days. The parse is guarded and falls
    // back to the sentence: a chip row is a nicety, the FACT is not.
    let markers;
    try { markers = d.detailMarkers ? JSON.parse(d.detailMarkers) : []; } catch { markers = []; }
    if (markers.length) {
      extrasEl.replaceChildren(...markers.map(/** @param {{icon?:string,label?:string}} m */ (m) => {
        const chip = document.createElement('span');
        chip.className = 'ddm-chip';
        if (m.label === 'Today') chip.classList.add('sp-now');   // gold, as today is everywhere (index-loading.css)
        const ic = document.createElement('span');
        ic.className = 'ddm-icon';
        ic.setAttribute('aria-hidden', 'true');
        ic.textContent = m.icon || '';
        const tx = document.createElement('span');
        tx.textContent = m.label || '';
        chip.append(ic, tx);
        return chip;
      }));
      extrasEl.hidden = false;
    } else if (d.detailExtras) {
      extrasEl.textContent = d.detailExtras;
      extrasEl.hidden = false;
    } else {
      extrasEl.hidden = true;
    }
    // ALL THREE ACTIONS ARE ADDRESSED TO A PERSON, AND THE PANEL MUST NOT OFFER THEM TO SOMEBODY ELSE (owner
    // report). "Leave dates" and "Absence dates" open Admin's record of YOUR days and "Pay estimate" YOUR
    // calculator, so on a colleague's calendar each silently changes subject. The rule is `personalActionsAllowed`
    // (calendar-access-core.js, pure, with the argument). Asked per open, never cached: the member selector
    // changes under a page never reloaded, and access can be re-granted or lost mid-session.
    const personal = personalActionsAllowed({
        accessType:  getAccessType(),
        sessionName: getSession()?.name,
        shownMember: getCurrentMember()?.name,
    });
    // ANNUAL LEAVE: offer the list of what else is booked. Keyed on the EFFECTIVE value, the field the
    // panel's kind glyph comes from, so it appears for exactly the days that show 🏖️. A real link with a
    // href, not a scripted navigation: a member may want it in a new tab, and the destination is a page, not an action.
    recordedDatesLink(leaveBtn, personal && d.detailShiftValue === 'AL', d.detailYear, 'alYear', 'alBookedBox');
    // ABSENCE: the same route to Admin's Recorded Absence dates (owner, 19 Dec 2026), on the same two rules — the
    // reader's own calendar only, and the EFFECTIVE value, so a display-suppressed absence on a rest day (which
    // shows 🏠) offers nothing. `?absenceYear=`, not `sickYear`: the address bar is staff-facing copy.
    recordedDatesLink(absenceBtn, personal && d.detailShiftValue === 'SICK', d.detailYear, 'absenceYear', 'sickBookedBox');
    // Pay-marked day (payday or cut-off): an explicit route to the calculator, so a tap on such a day never
    // teleports to paycalc (touch has no hover). A cut-off day resolves to its own payday.
    const cutoffPayday = d.cutoffIso ? paydayForCutoff(d.cutoffIso) : null;
    const payTarget = d.paydayIso || cutoffPayday;
    // WHAT A PAY CUT-OFF IS. The key and the chip name it, and nothing on the Calendar
    // said what one is, so the day that carries it says so: name, then one plain sentence, with the
    // payday it feeds. The words are neutral — the panel shows a colleague's day too.
    if (cutoffEl) {
      const when = cutoffPayday
        ? parseISODate(cutoffPayday).toLocaleDateString('en-GB', { weekday: 'long', day: 'numeric', month: 'long' })
        : 'the coming payday';
      cutoffEl.textContent = d.cutoffIso
        ? `Pay cut-off: shifts up to and including this day are paid on ${when}. Shifts after it are paid on the payday after that.`
        : '';
      cutoffEl.hidden = !d.cutoffIso;
    }
    if (payBtn) {
      if (personal && payTarget && navigateToPaycalc) {
        payBtn.hidden = false;
        // THE JUMP WAITS FOR THE CLOSE'S BACK. `close()` takes the panel's history entry off with a
        // `history.back()` the browser answers LATER; a navigation started before it raced it, leaving an
        // entry nothing answers or the jump undone. `whenHistorySettled` runs it once the Back has landed, so
        // the calculator stacks on the Calendar and one Back returns there.
        payBtn.onclick = () => { detailLb.close(); whenHistorySettled(() => navigateToPaycalc(payTarget)); };
      } else {
        payBtn.hidden = true;
        payBtn.onclick = null;
      }
    }
    // WHO'S ON WITH ME (owner, 27 Nov 2026) — a day worked WITH times, the renderer's call
    // (`detailWorkedTimes`), on a Calendar the reader is admitted to: Team View is everybody's who is, so
    // this is not a personal action. From today to the Saturday ending the week three weeks on, and Boxing
    // Day (owner, 28 Nov 2026): the card's own rule, `onWithOffered`, asked here too so no button opens
    // nothing. It waits for the close's Back like the pay jump: pushed before the panel's `history.back()`
    // had landed, Team View's entry was the one that Back took.
    if (teamBtn) {
      const name = d.detailWho || '';
      if (openWhoIsOn && d.detailWorkedTimes && d.detailIso && onWithOffered(d.detailIso, new Date()) && name && getAccessType() === 'named') {
        teamBtn.hidden = false;
        if (teamLabel) teamLabel.textContent = name === getSession()?.name ? 'Who’s on with me' : `Who’s on with ${name}`;
        const iso = d.detailIso;
        teamBtn.onclick = () => { detailLb.close(); whenHistorySettled(() => openWhoIsOn({ name, iso })); };
      } else {
        teamBtn.hidden = true;
        teamBtn.onclick = null;
      }
    }
    // On a phone the tapped day stays in view above the sheet (calendar-day-sheet.js), measured before the open.
    liftDayAboveSheet(cell, /** @type {HTMLElement} */ (dayLb), dayPanel);
    _openCell?.classList?.remove('dd-open-day');
    _openCell = cell;
    cell.classList?.add('dd-open-day');
    keepRingOnRebuiltDay();
    // THE SHEET WEARS THE DAY IT OPENED FROM (index-loading.css): its kind's tint (`daySheetKind`, from the cell's own
    // class), today's gold, and a change's mark.
    if (dayPanel) {
      dayPanel.dataset.kind = daySheetKind(cell, wordsEl.textContent ?? '');
      for (const [mark, on] of /** @type {[string, boolean][]} */ ([['data-today', !!cell.classList?.contains('today')], ['data-changed', !!changeEl && !changeEl.hidden]])) {
        if (on) dayPanel.setAttribute(mark, ''); else dayPanel.removeAttribute(mark);
      }
    }
    detailLb.open();
  }

  // ACCESS LOST WITH A PANEL OPEN. Both panels show what only access may
  // show, and the lock card went up UNDERNEATH an open one. They close the moment the state is shut.
  // …AND A GRANT LANDING WITH THE LEAVE PANEL UP (it was opened before the Calendar opened, so it drew dashes and read
  // nothing: `loadALStats`) loads it, rather than leaving the dashes for the reader to close and reopen.
  onCalendarAccess(({ open, changed }) => {
    if (!open) { alLb.close(); detailLb?.close(); return; }
    if (changed && lb?.classList.contains('open')) loadALStats();
  });

  return { openDayDetail, closeALLightbox: alLb.close };
}
