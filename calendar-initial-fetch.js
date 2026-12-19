// @ts-check
/**
 * calendar-initial-fetch.js — Initial 3-month Firestore fetch and sync-chip UI for index.html.
 *
 * Owns: initial 3-month override fetch, sync-chip state machine (loading timer, timeout,
 *   retry), visibilitychange re-render guard.
 * Does NOT own: override cache internals (calendar-overrides.js), render logic (calendar-renderer.js).
 * Edit here for: sync chip appearance, retry behaviour, initial fetch range.
 */

import { _initialFetchInProgress, setInitialFetchInProgress, addFetchedMonths, releaseFirstLoadMonths, releaseStaleMonths, oweRecheck, monthKey, fetchOverridesForRange, fetchOverridesForRangeFromCache, issueReadTicket, answerStillWanted, hasOverrideAccess } from './calendar-overrides.js';
import { isAccessFailure } from './claim-retry.js';
import { noteKnowledge, knowledgeOf, STALE_MONTH_MS } from './calendar-data-state.js';
import { getDisplayMonth, getDisplayYear } from './calendar-state.js';
import { formatISO } from './date-format.js';
/** @typedef {import('./calendar-overrides.js').ReadTicket} ReadTicket */

/**
 * The sync's own failure deadline — the point at which the chip says "Couldn't update".
 * Phase 2's auth wait is bounded by the SAME value, deliberately: once the sync is declared failed there is
 * no sense waiting for a session past it, and it makes the async IIFE ALWAYS settle, which the state machine
 * depends on. A never-settling `await authReady` ran neither `catch` nor `finally`, so
 * `_initialFetchInProgress` stayed true, the three months stayed claimed (no later navigation could re-fetch
 * them) and `.calendar-fetching` stayed on the grid — invisibly in first-run and Team View, which have no
 * `.calendar-header` for the retry chip.
 */
const SYNC_TIMEOUT_MS = 10000;

/**
 * How long a user-initiated RETRY waits for a session before reading anyway. Not a tuned number or a general
 * timeout: the retry chip exists only after the 10s failure timeout, so auth has had 10s+ already; this is
 * the "you tapped, here's a response" budget. The READ itself is never bounded here.
 */
const RETRY_AUTH_WAIT_MS = 2000;

/**
 * How long a user-initiated RETRY may say "Retrying…" before it hands the control back (owner, 10 Nov 2026) —
 * an unbounded read that never answered left the chip disabled on "Retrying…" with no way to ask again. The
 * first load's 10s, because a person is watching. The read is NOT cancelled: a late success still clears the chip.
 */
const RETRY_TIMEOUT_MS = SYNC_TIMEOUT_MS;

/** THE CHIP'S STATES, each written once (`.claude/rules/calendar.md` → "Sync chip state machine"): hidden
 *  (`null`) → UPDATING → removed on success, or FAILED, which stays until a retry works; a retry says
 *  RETRYING, then succeeds or fails again (STILL_FAILED, which says so to a screen reader). */
const CHIP = Object.freeze({
  UPDATING:     Object.freeze({ text: '↻ Updating shifts…', className: 'sync-chip', announce: 'Updating shifts', disabled: true }),
  RETRYING:     Object.freeze({ text: '↻ Retrying…', className: 'sync-chip', announce: 'Retrying', disabled: true }),
  FAILED:       Object.freeze({ text: '⚠ Couldn’t update — try again', className: 'sync-chip sync-chip-error',
                                announce: 'Couldn’t update shifts. Activate to retry.' }),
  STILL_FAILED: Object.freeze({ text: '⚠ Couldn’t update — try again', className: 'sync-chip sync-chip-error',
                                announce: 'Still couldn’t update shifts. Activate to retry.' }),
});


/**
 * Kick off the initial 3-month Firestore fetch and wire the sync chip + visibility handler.
 *
 * TWO-PHASE (AUTH_AND_SESSIONS.md → "The two-phase load (E1)"). Phase 1 paints from the local Firestore cache
 * without waiting for a session — no network read, no sign-in — though Firestore still holds it until
 * Firebase Auth has initialised, which on a returning device is after the stored user's `accounts:lookup`
 * round trip (CALENDAR_DATA.md 10). Phase 2 awaits `authReady`, then runs the authoritative server read.
 * Ordered so that requiring a session for reads can never put a sign-in round trip in front of data the
 * device already holds — which would break offline-first on the app's primary surface. This runs only once
 * access is granted, so both phases are permitted whenever they run.
 * @param {{ isTeamViewMode: () => boolean, renderCalendar: () => void, renderTeamView?: () => void,
 *           refetchTeamView?: () => void, repaint?: () => void, authReady?: Promise<any>,
 *           onAccessLost?: (() => void)|null }} deps
 *   authReady — resolves once a usable Firebase Auth session exists (the calendar passes
 *   `calendarAccessReady`). Defaults to already-resolved, so callers and tests that don't care are
 *   unaffected. Phase 2 waits on it; phase 1 deliberately does NOT.
 *   onAccessLost — called when a read is refused because Calendar ACCESS has gone, rather
 *   than because the network is poor. The distinction is the whole reason it exists: a lapsed
 *   session produces `permission-denied`, and left in the generic retry state that is a loop
 *   the member cannot win — tap, denied, tap, denied — from which they reasonably conclude the app
 *   is broken. Handing it to the access layer re-opens the sign-in card instead, which they CAN act
 *   on. Optional, so tests and any future caller without an access layer behave exactly as before.
 *   renderTeamView — re-renders the Team Week View grid from the (now-populated) cache
 *   WITHOUT re-fetching. Without it, a user in team view when this fetch resolved
 *   was stranded on a base-roster grid: this success path rendered nothing in team view,
 *   and the team view's own week fetch then reconciled against the cache this fetch had
 *   ALREADY populated → "no change" → it skipped its re-render too. Both notifiers stood
 *   down. Deterministic on boot-into-team-view (restored mode), because Firestore's
 *   IndexedDB persistence makes this 3-month read reliably beat the week query — which is
 *   why a refresh never recovered.
 *   refetchTeamView — re-renders the shown week AND re-reads its months, for the page coming back
 *   into view after stale months were released. Defaults to `renderTeamView` for callers without one.
 *   repaint — the page's BACKGROUND repaint for what this module does after the first load: a return to the
 *   page, the ten-minute re-check, a back/forward restore (`refreshIfStale`). Not `renderCalendar`, which the
 *   page wires to its FIRST-LOAD repaint (the one that also times the ready metric), so every later return
 *   was logged as a first load. Defaults to the first load's own callbacks for callers without one.
 */
export function initInitialFetch({ isTeamViewMode, renderCalendar, renderTeamView = () => {}, refetchTeamView = renderTeamView,
  repaint = () => { if (isTeamViewMode()) renderTeamView(); else renderCalendar(); },
  authReady = Promise.resolve(), onAccessLost = null }) {
  const now  = new Date();
  const prev = new Date(now.getFullYear(), now.getMonth() - 1, 1);
  const next = new Date(now.getFullYear(), now.getMonth() + 1, 1);

  // WHETHER THE FIRST LOAD IS STILL OUT, kept here as well as in calendar-overrides.js (which the rest of the
  // page reads) because the chip's rule asks it (`renderChipState`), and every change goes through `setLoadOut`.
  let _loadOut = false;
  /** @param {boolean} v */
  function setLoadOut(v) { _loadOut = v; setInitialFetchInProgress(v); }

  // Mark all three months as fetched before awaiting, so ensureOverridesCached() issues no redundant
  // per-month fetch if renderCalendar() fires while the query is in flight.
  setLoadOut(true);
  const _initialMonthKeys = [
    monthKey(prev.getFullYear(), prev.getMonth()),
    monthKey(now.getFullYear(),  now.getMonth()),
    monthKey(next.getFullYear(), next.getMonth()),
  ];
  addFetchedMonths(_initialMonthKeys);

  /** The months of the window the server has not yet answered — what a failure releases, records and owes.
   *  A month already current is left alone: handing it back cost a second read of the largest read the
   *  Calendar makes, and on a poor signal a "couldn't check" seconds after it landed (data audit D3). */
  const unanswered = () => _initialMonthKeys.filter(k => knowledgeOf(k) !== 'authoritative');

  /** @type {HTMLButtonElement|null} */ let syncChip = null;
  /** @type {any} */
  let syncStatus = null;
  let syncResolved = false;
  // Distinct from syncResolved ("settled", true on success AND failure): true ONLY when a fetch POPULATED the
  // cache. The retry catch uses it so a failed retry after a SUCCEEDED original does not clear fetchedMonths,
  // without breaking the offline path (original failed → retry failed), where syncResolved is also true.
  let _dataLoaded = false;
  const calGrid = document.getElementById('calendarDisplay');

  // Spoken sync state, in its own visually-hidden role="status" region: the chip is a <button> (the retry
  // control), and aria-live on a focusable control is announced unreliably.
  /** @param {string} msg */
  function announceSync(msg) {
    const header = document.querySelector('.calendar-header');
    if (!header) return;
    if (!syncStatus || !(/** @type {Node} */ (syncStatus)).isConnected) {
      syncStatus = document.createElement('div');
      syncStatus.className = 'sr-only';
      syncStatus.setAttribute('role', 'status');
      syncStatus.setAttribute('aria-live', 'polite');
      header.appendChild(syncStatus);
    }
    syncStatus.textContent = msg;
  }

  // ── WHOSE OUTCOME IS IT? One answer for everything the first load does ─────────────
  // The first load is a series of ATTEMPTS: the boot's read, then each retry the chip starts. Each takes a
  // read ticket as it begins (calendar-overrides.js → THE READ TICKET), and whatever later acts on its
  // outcome (its failure, a time limit, the cache's early paint) asks `standing` first; the read inside takes
  // its own ticket, which decides the cache writes. Three answers, handled differently on purpose:
  //   'overtaken'  — a newer attempt has begun. The chip is ITS now: touch nothing (else a retry's
  //                  success then the original's late failure re-showed the error over loaded data).
  //   'superseded' — the access this attempt began under has gone (`answerStillWanted`). The months
  //                  belong to whoever holds the Calendar now: take the chip away and report nothing.
  //                  A refusal from an earlier grant must never re-lock a newer one.
  //   'current'    — the outcome is the first load's to report.
  // Whether the first load has already SUCCEEDED is a different question, `_dataLoaded`, asked where a retry
  // could follow a success.
  const _bootAttempt = issueReadTicket();
  /** @type {ReadTicket} */ let _latestAttempt = _bootAttempt;

  /**
   * @param {ReadTicket} attempt
   * @param {unknown} [err]  the attempt's failure, when it failed
   * @returns {'overtaken'|'superseded'|'current'}
   */
  function standing(attempt, err) {
    if (attempt !== _latestAttempt) return 'overtaken';
    return answerStillWanted(attempt, err) ? 'current' : 'superseded';
  }

  // Show "↻ Updating shifts…" after 800 ms if Firestore hasn't answered — NEUTRAL, not "your": the chip also
  // stands over a colleague's calendar. Through setChipState like every state: a hand-built chip was the one
  // a header rebuild could take away for good, and with it the only label on a cached grid (the renderer
  // withholds its own while this check runs).
  const loadingTimer = setTimeout(() => {
    if (!syncResolved) setChipState(CHIP.UPDATING);
    if (calGrid) calGrid.classList.add('calendar-fetching');
  }, 800);

  // Re-attach the chip if a re-render detached it. It lives inside .calendar-header, which
  // renderCalendar()/swipe REBUILD, and an error/retry state written onto a detached node announces "activate
  // to retry" while sighted users have nothing to tap.
  /** @returns {HTMLButtonElement|null} the attached chip (existing, re-created, or null when no header) */
  function ensureChipAttached() {
    if (syncChip && syncChip.isConnected) return syncChip;
    const header = document.querySelector('.calendar-header');
    if (!header) return null;
    const chip = document.createElement('button');
    chip.type = 'button';
    chip.className = 'sync-chip';
    header.appendChild(chip);
    return chip;
  }

  // ── The failed-sync state, held OUTSIDE the chip DOM ───────────────────────────────
  // "The sync failed and can be retried" must not be ONLY the existence of an error chip: FIRST RUN and TEAM
  // VIEW have no `.calendar-header`, and there the failure was dropped — nothing recorded that a retry was
  // owed, and the user was never told or given anything to press. So the state lives here and the DOM is a
  // VIEW of it: record first, render if we can, else watch for a header and render then. Picking a name, or
  // leaving Team View, then brings the retry chip.
  /** @type {{text: string, className: string, announce: string, disabled?: boolean}|null} */
  let _chipState = null;
  /** @type {any} */
  let _headerWatcher = null;

  /** Record the chip state and render it if a header exists; otherwise wait for one. */
  function setChipState(/** @type {{text: string, className: string, announce: string, disabled?: boolean}|null} */ state) {
    _chipState = state;
    if (!state) { stopWatchingForHeader(); return; }
    renderChipState();
  }

  function renderChipState() {
    if (!_chipState) return;
    // A FAILURE THE SERVER HAS SINCE ANSWERED (cal-data-5, 10 Nov 2026). The chip sits above the month on
    // screen, and once that month is confirmed — its own read after the failure render, or a visit once the
    // signal is back — "Couldn't update" is false there, yet the watcher below put it back after every
    // render. Withdrawn as the month panel's Try again withdraws it: each month's own read is the recovery
    // from here (the window's months were released, so a visit reads).
    // ONLY ONCE THE FIRST LOAD HAS ENDED (data audit D1, 16 Dec 2026). Past the deadline with a neighbour's
    // read still out, today's month is current while the first load still holds its months: no failure
    // panel draws a Try again, no month read starts and nothing is released, so the chip is the ONE retry
    // (.claude/rules/calendar.md → sync chip: "kept beside a failed panel that has no Try again").
    if (_chipState.className.includes('sync-chip-error') && !_loadOut
        && knowledgeOf(monthKey(getDisplayYear(), getDisplayMonth())) === 'authoritative') { dismissSyncError(); return; }
    const chip = ensureChipAttached();
    // Keep watching whether or not we could render: with no header, for one to appear; WITH one, for the next
    // re-render to destroy the chip — the common case, since `buildCalendarContainer` rebuilds
    // `.calendar-header` on every swipe and month change, and the first swipe after a failed sync took the
    // retry away for good. Stop only when the state is cleared.
    watchForHeader();
    if (!chip) return;
    syncChip = chip;
    chip.textContent = _chipState.text;
    chip.className   = _chipState.className;
    chip.disabled    = !!_chipState.disabled;
    chip.onclick     = doRetry;   // assignment is idempotent — never accumulates handlers
    announceSync(_chipState.announce);
  }

  // Watch for a `.calendar-header` appearing — a MutationObserver, not a hook on the injected renderCalendar:
  // the header is rebuilt on EVERY calendar render, and most (swipe, month navigation, member change,
  // first-run name selection) do not pass through this module's callbacks. It exists only while a chip is
  // owed, keeps watching once the chip is up (a rebuild can take it away), and disconnects when the state is cleared.
  function watchForHeader() {
    if (_headerWatcher || typeof MutationObserver !== 'function' || !document.body) return;
    _headerWatcher = new MutationObserver(() => {
      if (!_chipState) { stopWatchingForHeader(); return; }
      if (syncChip && syncChip.isConnected) return;   // still on screen — nothing owed
      if (document.querySelector('.calendar-header')) renderChipState();
    });
    _headerWatcher.observe(document.body, { childList: true, subtree: true });
  }

  function stopWatchingForHeader() {
    if (!_headerWatcher) return;
    _headerWatcher.disconnect();
    _headerWatcher = null;
  }

  // `syncChip` is assigned inside renderChipState(), which the type checker's control-flow analysis cannot
  // see, so at the `finally` below it narrows wrongly to `never`. An accessor with a declared return type
  // restores the real type — preferred over a cast, which would ASSERT non-null and hide the case the guard handles.
  /** @returns {HTMLButtonElement|null} */
  function currentChip() { return syncChip; }

  /** Take the chip away: the RECORDED state as well as the node, or a header appearing later would
   *  faithfully re-render a state that no longer applies. */
  function clearChip() {
    setChipState(null);
    if (syncChip) { syncChip.remove(); syncChip = null; }
  }

  // THE FIRST LOAD STANDS DOWN (`standing` → 'superseded'). The access it began under has gone, so its
  // outcome is nobody's news: nothing is recorded, no claim released, and the chip goes. The months are
  // HANDED to whoever holds the Calendar now: that grant's own repaint ran while this load was out, and the
  // month grid does not read while the first load is in progress, so a re-unlocked Calendar sat on "Checking
  // this month" until somebody navigated. So the flag comes down first, then the grid is drawn again. A
  // Calendar still locked has nothing to draw and must not be made to read. ONE action for the load's
  // failure, its retry's failure and both time limits (10 Nov 2026).
  function standDown() {
    clearChip();
    // Every timer of the load goes with it, so a later edit cannot have one re-show "Updating…" or
    // "Retrying…" for a load that has stood down (data audit T8).
    clearTimeout(loadingTimer);
    clearTimeout(timeoutTimer);
    clearTimeout(_retryLimit);
    setLoadOut(false);
    if (calGrid) calGrid.classList.remove('calendar-fetching');
    if (hasOverrideAccess()) { if (isTeamViewMode()) refetchTeamView(); else renderCalendar(); }
  }

  /** The running retry's time limit, held here so `standDown` can clear it. @type {ReturnType<typeof setTimeout>|undefined} */
  let _retryLimit;

  // If Firestore takes more than 10 s, show an error state with a retry link.
  const timeoutTimer = setTimeout(() => {
    if (syncResolved) return;
    // Not if the access this load began under has gone: "Couldn't update" and a failed month, recorded
    // against a Calendar locked since, were the first things the next grant drew (`standing`).
    const s = standing(_bootAttempt);
    if (s === 'overtaken') return;
    if (s === 'superseded') { standDown(); return; }
    setChipState(CHIP.FAILED);
    // Say the same thing in both places: the sync DECLARES failure here, so a withheld grid must stop saying
    // "Checking this month" beside a retry chip. `noteKnowledge` is monotonic, so a late success overrules
    // this; on a device phase 1 painted the month is already `cached` and this is a no-op, rightly — there IS
    // something to show.
    noteKnowledge(_initialMonthKeys, 'error');
    if (isTeamViewMode()) renderTeamView(); else renderCalendar();
    if (calGrid) calGrid.classList.remove('calendar-fetching');
  }, SYNC_TIMEOUT_MS);

  /**
   * Record a failed retry against the months it did not get, and draw again WHERE THAT CHANGES WHAT A MONTH
   * IS KNOWN TO BE. Usually it does not — the failure before the chip recorded `error` and drew — but a
   * month drawn since can still say "Checking this month": one re-granted (a grant forgets what was known)
   * or reached while the retry held it. Undrawn, that wait had no end (found by calendar-sequences.test.mjs,
   * 16 Dec 2026). Drawn BEFORE the chip is set, so the chip — and the focus a retry gives it — lands in the
   * header the draw built.
   * @param {string[]} failed
   */
  function noteRetryFailed(failed) {
    const news = failed.some(k => knowledgeOf(k) !== 'error');
    noteKnowledge(failed, 'error');
    oweRecheck(failed);
    if (news) { if (isTeamViewMode()) renderTeamView(); else renderCalendar(); }
  }

  async function doRetry() {
    if (!syncChip) return;
    const attempt = issueReadTicket();
    _latestAttempt = attempt;   // overtakes every earlier attempt (`standing`)
    // Through setChipState, NOT a direct write: _chipState must stay the single source, or a re-render
    // mid-retry would repaint the error state still recorded underneath while the sync was still running.
    setChipState(CHIP.RETRYING);

    // A TIME LIMIT ON "Retrying…" (owner, 10 Nov 2026). Past it the retry is reported failed and the control
    // comes back as a failed read leaves it: the months released and owed a re-check, and "Couldn't update —
    // try again" to press. Not if a load has landed or a later retry overtook it (those own the chip); if the
    // access it began under has gone, it stands down (`standDown`) rather than leave "Retrying…" for a grant
    // nothing is retrying for. Focus returns to the chip only if nothing else has it: ten seconds on, the
    // member may have moved on.
    const retryLimit = _retryLimit = setTimeout(() => {
      if (_dataLoaded) return;
      const s = standing(attempt);
      if (s === 'overtaken') return;
      if (s === 'superseded') { standDown(); return; }
      const failed = unanswered();
      releaseFirstLoadMonths(failed);
      noteRetryFailed(failed);
      setChipState(CHIP.STILL_FAILED);
      const chip = currentChip();
      const focused = document.activeElement;
      if (chip && chip.isConnected && (!focused || focused === document.body || focused === chip)) chip.focus();
    }, RETRY_TIMEOUT_MS);

    addFetchedMonths(_initialMonthKeys);

    const startStr = formatISO(new Date(prev.getFullYear(), prev.getMonth(), 1));
    const endStr   = formatISO(new Date(next.getFullYear(), next.getMonth() + 1, 0));

    try {
      // A retry is user-initiated with a visible "Retrying…" state, so waiting is expected — but not
      // UNBOUNDED: this chip appears only after the 10s timeout, so an auth promise still pending here has
      // hung for 10s+ and may never settle, and a plain `await authReady` would strand the chip disabled on
      // "Retrying…" — worse than the failure it was recovering from.
      // So: a short moment, then read regardless. Override reads require an identity, so a read without one
      // fails RETRYABLY into the error chip, the recoverable outcome. (Phase 1 never waits at all; a bounded
      // wait is right here because a user is watching.)
      /** @type {ReturnType<typeof setTimeout>|undefined} */ let authWait;
      try {
        await Promise.race([authReady, new Promise(r => { authWait = setTimeout(r, RETRY_AUTH_WAIT_MS); })]);
      } finally {
        clearTimeout(authWait);   // settled — see the phase-2 wait below
      }
      await fetchOverridesForRange(startStr, endStr);
      noteKnowledge(_initialMonthKeys, 'authoritative');
      syncResolved = true;
      _dataLoaded  = true;
      // Release the in-progress flag before rendering, as the original success path does: the render's
      // ensureOverridesCached must be able to top up an out-of-window display month. Reachable while the
      // ORIGINAL fetch is still hung (its finally hasn't run).
      setLoadOut(false);
      clearChip();
      // A user-initiated retry succeeded — confirm it to screen readers, then clear.
      // (The initial silent fetch below stays silent so it isn't announced on every load.)
      announceSync('Shifts updated');
      setTimeout(() => announceSync(''), 3000);
      if (isTeamViewMode()) renderTeamView(); else renderCalendar();
    } catch (err) {
      console.error('[Firestore] Retry failed:', err);
      const s = standing(attempt, err);
      // Bail if a later retry overtook this one OR a fetch has meanwhile LOADED the cache (`_dataLoaded`,
      // success only): a failed retry after a succeeded original must not un-mark the three months and force
      // a re-query. syncResolved here would wrongly bail on the offline path (original failed → retry failed)
      // and strand the chip on "Retrying…".
      if (s === 'overtaken' || _dataLoaded) return;
      // Begun under access that has gone (`READ_SUPERSEDED`, or a shut Calendar): it says nothing about the
      // access held now, and must not release that grant's month claims, mark its months failed, or leave a
      // retry chip on a calendar that is working or locked. The grant holding the Calendar now reads those months itself.
      if (s === 'superseded') { standDown(); return; }
      // Mirror the initial fetch's failure path: release the re-claimed months so a later render or
      // navigation can re-fetch them, or a failed retry re-strands all three for the session. Only those
      // the server has not answered, as there (`unanswered`).
      const failed = unanswered();
      releaseFirstLoadMonths(failed);
      // Access gone, not network: hand it to the access layer and take the chip away — a "try again" beside
      // the unlock card would be a second recovery, only one of which can work.
      if (onAccessLost && isAccessFailure(err)) {
        clearChip();
        onAccessLost();
        return;
      }
      noteRetryFailed(failed);   // a month still drawn as the saved copy is asked for again on return (cal-data-4)
      setChipState(CHIP.STILL_FAILED);
      // Only a RETRY moves focus: the user pressed something, so the result belongs under their
      // cursor. The initial fetch's failure is unsolicited and must not steal focus.
      if (syncChip && syncChip.isConnected) syncChip.focus();
      // No other repaint here: the failure before this chip recorded `error` and drew, so a render that
      // changes nothing would only rebuild `.calendar-header` and throw away the focus just set
      // (`noteRetryFailed` draws where something did change).
    } finally {
      clearTimeout(retryLimit);   // settled either way: the read has answered, so the limit has nothing to say
    }
  }

  // Resolves the moment PHASE 1 has settled — true if the local cache painted, false if it had nothing (or
  // threw) — so the boot can give the cache a brief, bounded chance to win the first paint. Never rejects: a
  // timing signal, not a result.
  /** @type {(v: boolean) => void} */
  let _resolveCacheSettled = () => {};
  const cacheSettled = /** @type {Promise<boolean>} */ (new Promise(r => { _resolveCacheSettled = r; }));

  (async () => {
    try {
      const startStr = formatISO(new Date(prev.getFullYear(), prev.getMonth(), 1));
      const endStr   = formatISO(new Date(next.getFullYear(), next.getMonth() + 1, 0));

      // ── Phase 1: paint from the local cache (no network, no session) ───────────────────────
      // NOT gated on authReady — the point of the split — though the SDK still queues it behind Auth's own
      // initialisation (the JSDoc above). It never touches syncResolved/_dataLoaded, which mean "the
      // authoritative read settled": the chip still says "Updating…" while phase 2 runs. A cache miss returns
      // false and paints nothing.
      // NO `.catch()` chained here: it would add a microtask tick to the phase-1 chain, and a throw is
      // already handled by the IIFE's own catch, which settles the signal too. Tick parity is observable —
      // the suite flushes a fixed number of microtasks, and an extra link fails four unrelated tests.
      const _cachedMonths = /** @type {string[]} */ ([]);
      const _painted = await fetchOverridesForRangeFromCache(startStr, endStr, _cachedMonths);
      // The device holds a previously-known state for this window, so the grid may be drawn — as `cached`,
      // never current. An EMPTY cache stays `unknown`: "nothing cached" and "no overrides" are
      // indistinguishable here, and that conflation is the bug this model exists to stop. PER MONTH: one
      // month with cached rows must not mark all three.
      if (_painted) noteKnowledge(_cachedMonths, 'cached');
      // Settle AFTER the knowledge is recorded, never before: a boot awaiting this signal renders from
      // `knowledgeOf`, and signalling first would leave the order to microtask scheduling — moving either
      // line could make the first paint say "Checking this month…" over data already in the cache.
      _resolveCacheSettled(!!_painted);
      // Skip the paint if this load's outcome is no longer its own to show: a retry has overtaken it,
      // or the access it began under has gone (`standing`, as the catch below asks).
      if (_painted && standing(_bootAttempt) === 'current') {
        if (isTeamViewMode()) renderTeamView(); else renderCalendar();
      }

      // ── Phase 2: the authoritative server read, once a session exists ─────────────────────
      // BOUNDED by the sync's own failure deadline: waiting for a session is the point, waiting FOREVER is
      // not — the IIFE could never settle and the fetch state leaked permanently (SYNC_TIMEOUT_MS). Past the
      // deadline we read anyway; reads need Calendar access, so one without it fails into the catch below,
      // the recoverable path.
      /** @type {ReturnType<typeof setTimeout>|undefined} */ let authWait;
      try {
        await Promise.race([authReady, new Promise(r => { authWait = setTimeout(r, SYNC_TIMEOUT_MS); })]);
      } finally {
        // The race is settled; its losing timer must not run on for the full 10s once a session has
        // answered (test audit, 7 Nov 2026 — it held the suite open ten seconds a run).
        clearTimeout(authWait);
      }
      // NOT FOR A GRANT THAT HAS GONE. Phase 1 and the wait above can outlive the access this load began
      // under; phase 2's reads take their tickets as they are issued, so read now they would count as the
      // NEW grant's — a second read of months that grant is reading itself (found by
      // calendar-sequences.test.mjs, 16 Dec 2026). Stand down and hand the months over, as the catch does.
      if (standing(_bootAttempt) === 'superseded') { syncResolved = true; standDown(); return; }
      // TODAY'S MONTH FIRST, the months either side after it (the sign-in audit, 11 Dec 2026). A device with
      // nothing cached withholds the grid until a read lands — every first open on a device, and any open
      // whose cached months were never read whole (a sign-out does NOT clear the cache: DECISIONS.md → "The
      // Calendar's offline cache survives a sign-out") — and the whole team's three months is the largest
      // read the Calendar makes. The month on screen at boot is usually today's, so it is read alone and
      // drawn the moment it lands; its neighbours follow in parallel. The RETRY reads the window whole: it
      // is rare, and a member is already watching it.
      await fetchOverridesForRange(formatISO(new Date(now.getFullYear(), now.getMonth(), 1)),
        formatISO(new Date(now.getFullYear(), now.getMonth() + 1, 0)));
      noteKnowledge([_initialMonthKeys[1]], 'authoritative');
      if (isTeamViewMode()) renderTeamView(); else renderCalendar();
      // EACH NEIGHBOUR ON ITS OWN (data audit D2, 16 Dec 2026). Recorded as it lands, and drawn — the month
      // on screen can be a neighbour (the kept month, calendar-state.js), and Team View's week can span one —
      // so one neighbour's failure cannot throw away the other's answer, which the cache already holds:
      // `Promise.all` recorded both only once both had succeeded. A failure on the NETWORK waits for the
      // other neighbour, so the catch below runs once, with no read of the window still out, and releases
      // only the months the server has not answered (`unanswered`). A REFUSAL, or an answer that outlived
      // its grant, is acted on at once: only the access layer can recover from the one, and the other is
      // nobody's news — waiting on a hung neighbour would leave the member at a retry chip that cannot work
      // (found by calendar-sequences.test.mjs). The last to land draws nothing itself: the success or failure
      // path below draws next — unless a retry has overtaken this load, whose catch draws nothing.
      let neighboursOut = 2;
      /** @type {unknown[]} */ const failures = [];
      await Promise.all([[_initialMonthKeys[0], prev], [_initialMonthKeys[2], next]].map(async ([key, first]) => {
        try {
          const d = /** @type {Date} */ (first);
          await fetchOverridesForRange(formatISO(new Date(d.getFullYear(), d.getMonth(), 1)),
            formatISO(new Date(d.getFullYear(), d.getMonth() + 1, 0)));
          noteKnowledge([/** @type {string} */ (key)], 'authoritative');
          if (neighboursOut > 1 || standing(_bootAttempt) === 'overtaken') { if (isTeamViewMode()) renderTeamView(); else renderCalendar(); }
        } catch (err) {
          if (isAccessFailure(err) || standing(_bootAttempt, err) === 'superseded') throw err;   // at once
          failures.push(err);
        } finally { neighboursOut--; }
      }));
      if (failures.length) throw failures[0];
      noteKnowledge(_initialMonthKeys, 'authoritative');
      syncResolved = true;
      _dataLoaded  = true;
      // Release the in-progress flag BEFORE the success render: this fetch starts before the first
      // renderCalendar, so if the persisted display month sits OUTSIDE the 3-month window, this render's
      // ensureOverridesCached must top it up — waiting for the finally would leave the month override-less.
      setLoadOut(false);
      if (isTeamViewMode()) renderTeamView(); else renderCalendar();

      clearChip();   // the recorded state too: a stale error must not be re-rendered later
      announceSync('');
    } catch (err) {
      // Settle the first-paint signal on ANY failure path too — a boot waiting on it must never be
      // held by an error thrown before phase 1 got to answer. Resolving twice is a no-op.
      _resolveCacheSettled(false);
      const s = standing(_bootAttempt, err);
      // A retry has begun since: it owns the chip, and may already have loaded — don't clobber it.
      if (s === 'overtaken') return;
      syncResolved = true;
      // From an earlier grant, an answer that outlived its grant, or a failure after access went:
      // stand down and hand the months over (v24.57; `READ_SUPERSEDED` and a shut Calendar, 10 Nov 2026).
      if (s === 'superseded') { standDown(); return; }
      console.error('[Firestore] Initial override fetch failed', err);
      // Release the pre-claimed months the server has not answered (`unanswered`) so ensureOverridesCached()
      // can re-fetch them later. Without this they stay marked fetched for the session, and the retry chip
      // exists only inside `.calendar-header`, absent in team-view and first-run — no recovery path at all.
      // No read of the window is still out here (the neighbours are waited for together), so nothing
      // released can be read twice.
      const failed = unanswered();
      releaseFirstLoadMonths(failed);
      // Access gone, not network — see the retry path above for why these must not share a state. Nothing is
      // recorded against the months first (cal-data-6): a refusal says nothing about them, and an `error`
      // left across the lock was the first thing the next grant drew.
      if (onAccessLost && isAccessFailure(err)) {
        clearChip();
        onAccessLost();
        return;
      }
      // A device with no cache withholds the grid. `noteKnowledge` is monotonic, so where phase 1 DID paint
      // this is a no-op and the cached grid stays up behind the retry chip — and it is asked for again the
      // next time the page comes into view (cal-data-4; Team View included, whose failure repaint below reads nothing).
      noteKnowledge(failed, 'error');
      oweRecheck(failed);
      // A renderCalendar() between the fetch start and the catch (e.g. from visibilitychange) rebuilds the
      // header, detaching the chip — setChipState re-creates it. With NO header (first run, Team View) the
      // state is recorded and rendered when one appears, never dropped.
      setChipState(CHIP.FAILED);
      // Release the in-progress flag BEFORE the failure render, as on the success path: the withheld grid's
      // "Try again" is drawn only when a per-month fetch is safe to start, decided by THIS flag at render
      // time, and leaving it to the `finally` painted the failure panel with no action on it. Caught by
      // e2e/calendar-*.spec.js, not by a unit test — the flag, the render and the button live in three modules.
      setLoadOut(false);
      // Repaint so a withheld grid moves from "Checking this month" to the failure panel.
      // The months were released just above, so the month grid's render re-reads the month on screen
      // once — the one-shot guard in calendar-overrides.js stops that becoming a fetch↔render loop.
      // Team View's repaint reads nothing; its saved-copy months are owed the re-check above instead.
      if (isTeamViewMode()) renderTeamView(); else renderCalendar();
    } finally {
      setLoadOut(false);
      clearTimeout(loadingTimer);
      clearTimeout(timeoutTimer);
      const _chip = currentChip();
      if (_chip && syncResolved && !_chip.className.includes('sync-chip-error')) {
        _chip.remove();
      }
      if (calGrid) calGrid.classList.remove('calendar-fetching');
    }
  })();

  // If the tab is suspended on iOS during the initial fetch and restored, re-render from whatever is cached
  // so the calendar is not blank.
  // And once settled, coming back into view RE-READS what has gone stale: a month older than STALE_MONTH_MS
  // is released and the re-render fetches it again behind the grid on screen. releaseStaleMonths says why a
  // failed re-read cannot blank a good grid.
  // A BACK/FORWARD-CACHE RESTORE releases EVERY settled month, whatever its age (it fires no
  // visibilitychange on every engine, so it is listened for below). It is almost always a return from
  // another page of this app — Admin, where a shift may have just been changed — and this page's in-memory
  // copy cannot see a write made there. Released only past ten minutes, a shift changed at 09:02 and Back at
  // 09:03 drew the old shift, called "As rostered", until 09:10. In-flight months and the initial fetch's
  // keep releaseStaleMonths's protection. (STALE_MONTH_MS is calendar-data-state.js's.)
  // Team View RE-READS here rather than repainting: `renderTeamView` is a cache repaint, so released months
  // were never asked for again and invariant 18 held for the month grid only. The month grid's own render
  // already re-reads what it is missing.
  // ONLY WHILE THE CALENDAR HOLDS ACCESS, for all three callers: a locked page has nothing to draw, and a return
  // to view or a Back restore redrew the emptied grid behind the lock card (4 Dec 2026).
  const refreshIfStale = (maxAgeMs = STALE_MONTH_MS) => {
    if (!hasOverrideAccess()) return;
    if (releaseStaleMonths(maxAgeMs).length) { if (isTeamViewMode()) refetchTeamView(); else repaint(); }
  };
  document.addEventListener('visibilitychange', () => {
    if (document.hidden) return;
    // Only while the Calendar holds access: a lock that landed mid-load draws nothing behind its card
    // as the ten-minute check below and the late answer above ask.
    if (_initialFetchInProgress) { if (hasOverrideAccess()) repaint(); return; }
    refreshIfStale();
  });
  globalThis.addEventListener?.('pageshow', (/** @type {any} */ e) => { if (e.persisted) refreshIfStale(0); });   // globalThis: the Node suites have no window
  // …AND WHILE IT STAYS IN VIEW (cal-data-8, 10 Nov 2026). A page never hidden — a window beside Admin, a
  // station PC left on Team View — never came BACK into view, so it showed each month as first read, as
  // current, for as long as it was open: the shared-PC case the release exists for. The same check every
  // STALE_MONTH_MS while visible and holding access. unref(): in Node (the suites) a live interval would hold
  // the process open; a browser returns a number.
  /** @type {any} */ (setInterval(() => { if (!document.hidden && hasOverrideAccess()) refreshIfStale(); }, STALE_MONTH_MS)).unref?.();

  // THE PANEL'S RETRY TAKES OVER FROM THE CHIP. The month panel's Try again re-reads the month without
  // `doRetry`, so a recorded failure outlived a retry that worked, and the header watcher re-attached
  // "Couldn't update" above the grid just loaded. From that press the panel is the recovery path (a failed
  // re-read repaints it; the other two months were released, so navigating re-reads them), so the chip's
  // claim is withdrawn.
  function dismissSyncError() {
    if (!_chipState?.className.includes('sync-chip-error')) return;
    clearChip();
  }

  return { cacheSettled, dismissSyncError };
}
