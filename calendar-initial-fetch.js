// @ts-check
/**
 * calendar-initial-fetch.js — Initial 3-month Firestore fetch and sync-chip UI for index.html.
 *
 * Owns: initial 3-month override fetch, sync-chip state machine (loading timer, timeout, retry), and the re-check of
 *   stale months while the page is in view.
 * Does NOT own: override cache internals (calendar-overrides.js), render logic (calendar-renderer.js).
 */

import { _initialFetchInProgress, setInitialFetchInProgress, addFetchedMonths, releaseFirstLoadMonths, releaseStaleMonths, oweRecheck, fetchOverridesForRange, fetchOverridesForRangeFromCache, issueReadTicket, answerStillWanted, hasOverrideAccess } from './calendar-overrides.js';
import { isAccessFailure } from './claim-retry.js';
import { monthKey, noteKnowledge, knowledgeOf, STALE_MONTH_MS } from './calendar-data-state.js';
import { getDisplayMonth, getDisplayYear } from './calendar-state.js';
import { formatISO, londonNow } from './date-format.js';
/** @typedef {import('./calendar-overrides.js').ReadTicket} ReadTicket */

/**
 * The sync's own failure deadline — the point at which the chip says "Couldn't update". Phase 2's wait for auth ends by
 * it too, so a session that never settles is read without, and fails into the retry. The READS themselves are never
 * bounded: a hung one keeps its three months until it settles, a retry lands or access changes.
 */
const SYNC_TIMEOUT_MS = 10000;

/**
 * How long a user-initiated RETRY waits for a session before reading anyway: the "you tapped, here's a response"
 * budget, since auth has already had the 10s before the chip appeared. The READ itself is never bounded here.
 */
const RETRY_AUTH_WAIT_MS = 2000;

/**
 * How long a RETRY may say "Retrying…" before it hands the control back (owner decision), or a read that never answers
 * leaves the chip disabled for good. The read is NOT cancelled: a late success still clears the chip.
 */
const RETRY_TIMEOUT_MS = SYNC_TIMEOUT_MS;

/** THE CHIP'S STATES (`.claude/rules/calendar.md` → "Sync chip state machine"): hidden (`null`) → UPDATING → removed on
 *  success, or FAILED, which stays until a retry works; a retry says RETRYING, then succeeds or is STILL_FAILED.
 *  @typedef {{text: string, className: string, announce: string, disabled?: boolean}} ChipState */
const CHIP = Object.freeze({
  UPDATING:     Object.freeze({ text: '↻ Updating shifts…', className: 'sync-chip', announce: 'Updating shifts', disabled: true }),
  RETRYING:     Object.freeze({ text: '↻ Retrying…', className: 'sync-chip', announce: 'Retrying', disabled: true }),
  FAILED:       Object.freeze({ text: '⚠ Couldn’t update — try again', className: 'sync-chip sync-chip-error',
                                announce: 'Couldn’t update shifts. Select to try again.' }),
  STILL_FAILED: Object.freeze({ text: '⚠ Couldn’t update — try again', className: 'sync-chip sync-chip-error',
                                announce: 'Still couldn’t update shifts. Select to try again.' }),
});


/**
 * Kick off the initial 3-month Firestore fetch and wire the sync chip + visibility handler.
 *
 * TWO-PHASE (AUTH_AND_SESSIONS.md → "The two-phase load (E1)"). Phase 1 paints from the local Firestore cache without
 * waiting for a session, though Firestore still holds it until Firebase Auth has initialised (CALENDAR_DATA.md 10).
 * Phase 2 awaits `authReady`, then runs the authoritative server read. In that order, so a sign-in round trip never
 * stands in front of data the device already holds. This runs only once access is granted.
 * @param {{ isTeamViewMode: () => boolean, draw: () => void,
 *           refetchTeamView?: () => void, repaint?: () => void, authReady?: Promise<any>,
 *           onAccessLost?: (() => void)|null }} deps
 *   authReady — resolves once a usable session exists. Phase 2 waits on it; phase 1 deliberately does NOT.
 *   onAccessLost — called when a read is refused because Calendar ACCESS has gone, not because the network is poor: in
 *   the generic retry state that is a loop the member cannot win. It re-opens the sign-in card, which they CAN act on.
 *   draw — draw what is on screen again from the cache, the month or Team View's week: the page's scheduler asks which.
 *   Team View needs it too: its own week fetch finds this load's answer already there and does not draw.
 *   refetchTeamView — re-renders the shown week AND re-reads its months, once stale months are released.
 *   repaint — the page's BACKGROUND repaint, for a return to the page, the ten-minute re-check and a back/forward
 *   restore. Not `draw`, which also times the ready metric.
 */
export function initInitialFetch({ isTeamViewMode, draw, refetchTeamView = draw, repaint = draw,
  authReady = Promise.resolve(), onAccessLost = null }) {
  const now  = londonNow();
  const prev = new Date(now.getFullYear(), now.getMonth() - 1, 1);
  const next = new Date(now.getFullYear(), now.getMonth() + 1, 1);

  // Whether the first load is still out: kept here for `renderChipState` as well as in calendar-overrides.js, so every
  // change goes through `setLoadOut`.
  let _loadOut = false;
  const _initialMonthKeys = [
    monthKey(prev.getFullYear(), prev.getMonth()),
    monthKey(now.getFullYear(),  now.getMonth()),
    monthKey(next.getFullYear(), next.getMonth()),
  ];
  /** @param {boolean} v */
  function setLoadOut(v) { _loadOut = v; setInitialFetchInProgress(v, _initialMonthKeys); }

  // Held and claimed before awaiting, so a render while the query is in flight starts no second read of these months.
  setLoadOut(true);
  addFetchedMonths(_initialMonthKeys);

  /** The months of the window the server has not yet answered — what a failure releases, records and owes. A month
   *  already current is left alone: releasing it costs a second read and a false "couldn't check". */
  const unanswered = () => _initialMonthKeys.filter(k => knowledgeOf(k) !== 'authoritative');

  /** @type {HTMLButtonElement|null} */ let syncChip = null;
  let syncResolved = false;
  // Not `syncResolved` ("settled", success OR failure): true ONLY when a fetch POPULATED the cache, so a failed retry
  // after a SUCCEEDED original leaves the months claimed.
  let _dataLoaded = false;
  const calGrid = document.getElementById('calendarDisplay');

  // A visually-hidden role="status" region of its own: the chip is a <button>, and aria-live on a focusable control is
  // announced unreliably. ON THE PAGE, EMPTY, FROM THE START, AND OUTSIDE THE GRID: every draw replaces the month, and a
  // region filled in the task it arrives in is never heard (status-text.js → `speakAfterMount`).
  const syncStatus = document.createElement('div');
  syncStatus.className = 'visually-hidden';
  syncStatus.setAttribute('role', 'status');
  document.body?.appendChild(syncStatus);
  /** @type {ReturnType<typeof setTimeout>|undefined} */ let _hush;
  /** Say it, then take it away: nobody sees the line, and left behind it would be read later as news. @param {string} msg */
  function announceSync(msg) {
    clearTimeout(_hush);
    syncStatus.textContent = msg;
    _hush = setTimeout(() => { syncStatus.textContent = ''; }, 3000);
    /** @type {any} */ (_hush).unref?.();   // in Node it would hold the process open
  }

  // ── WHOSE OUTCOME IS IT? ──
  // The first load is a series of ATTEMPTS: the boot's read, then each retry. Each takes a read ticket as it begins
  // (calendar-overrides.js → THE READ TICKET), and whatever later acts on its outcome asks `standing` first:
  //   'overtaken'  — a newer attempt has begun, and the chip is ITS now: touch nothing, or the original's late failure
  //                  shows an error over a retry's loaded data.
  //   'superseded' — the access this attempt began under has gone. The months belong to whoever holds the Calendar now:
  //                  take the chip away and report nothing. An earlier grant's refusal must never re-lock a newer one.
  //   'current'    — the outcome is the first load's to report.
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

  // Shown after 800 ms. NEUTRAL, not "your": the chip also stands over a colleague's calendar. Through setChipState
  // like every state, or a header rebuild takes it away for good, and with it the only label on a cached grid.
  const loadingTimer = setTimeout(() => {
    if (!syncResolved) setChipState(CHIP.UPDATING);
    if (calGrid) calGrid.classList.add('calendar-fetching');
  }, 800);

  /** @returns {HTMLButtonElement|null} the chip in `.calendar-header`, which every render REBUILDS: existing, re-created,
   *  or null when there is no header */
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

  // ── The failed-sync state, held OUTSIDE the chip DOM ──
  // FIRST RUN and TEAM VIEW have no `.calendar-header`, so a failure kept only as a chip would be lost there. The state
  // lives here and the DOM is a VIEW of it: record first, render if we can, else render when a header appears.
  /** @type {ChipState|null} */ let _chipState = null;
  /** The state already spoken: a chip put back after a redraw is not news. @type {ChipState|null} */
  let _spoken = null;
  /** @type {any} */
  let _headerWatcher = null;

  /** Record the chip state and render it if a header exists; otherwise wait for one. */
  function setChipState(/** @type {ChipState|null} */ state) {
    _chipState = state;
    if (!state) { _spoken = null; stopWatchingForHeader(); return; }
    renderChipState();
  }

  function renderChipState() {
    if (!_chipState) return;
    // A FAILURE THE SERVER HAS SINCE ANSWERED: once the month on screen is confirmed, "Couldn't update" is false above
    // it. Each month's own read is the recovery from here.
    // ONLY ONCE THE FIRST LOAD HAS ENDED: while it holds its months their panels draw no Try again and no read of them
    // starts, so the chip is their ONE retry (.claude/rules/calendar.md → sync chip). It is not drawn over a month it
    // does not hold, which reads for itself, but it is kept for its own.
    const shown = monthKey(getDisplayYear(), getDisplayMonth());
    const failed = _chipState.className.includes('sync-chip-error');
    if (failed && !_loadOut && knowledgeOf(shown) === 'authoritative') { dismissSyncError(); return; }
    // Watch either way: with no header, for one to appear; WITH one, for the next re-render to destroy the chip (every
    // swipe and month change rebuilds the header).
    watchForHeader();
    if (failed && _loadOut && !_initialMonthKeys.includes(shown)) { syncChip?.remove(); return; }
    const chip = ensureChipAttached();
    if (!chip) return;
    syncChip = chip;
    chip.textContent = _chipState.text;
    chip.className   = _chipState.className;
    chip.disabled    = !!_chipState.disabled;
    chip.onclick     = doRetry;   // assignment is idempotent — never accumulates handlers
    // Spoken as it is SEEN: a month panel that speaks for itself hides the chip (index-loading.css).
    if (_spoken !== _chipState && chip.getClientRects?.().length !== 0) { _spoken = _chipState; announceSync(_chipState.announce); }
  }

  // A MutationObserver, not a hook on `draw`: most renders (a swipe, a new name) do not pass through this module. It
  // exists only while a chip is owed.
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

  // Assigned inside renderChipState(), which the type checker cannot see: at the `finally` below it narrows to `never`.
  /** @returns {HTMLButtonElement|null} */
  function currentChip() { return syncChip; }

  /** Take the chip away: the RECORDED state too, or the next header would bring it back. */
  function clearChip() {
    setChipState(null);
    if (syncChip) { syncChip.remove(); syncChip = null; }
  }

  // THE FIRST LOAD STANDS DOWN (`standing` → 'superseded'): nothing is recorded, no claim released, and the chip goes.
  // The months are HANDED to whoever holds the Calendar now: the month grid does not read them while this load holds
  // them, so the flag comes down first, then the grid is drawn again. A Calendar still locked must not be made to read.
  function standDown() {
    clearChip();
    clearTimeout(loadingTimer);   // or one could speak for a load that has stood down
    clearTimeout(timeoutTimer);
    clearTimeout(_retryLimit);
    setLoadOut(false);
    if (calGrid) calGrid.classList.remove('calendar-fetching');
    if (hasOverrideAccess()) (isTeamViewMode() ? refetchTeamView : draw)();
  }

  /** The running retry's time limit, for `standDown` to clear. @type {ReturnType<typeof setTimeout>|undefined} */
  let _retryLimit;

  // The sync's failure deadline.
  const timeoutTimer = setTimeout(() => {
    if (syncResolved) return;
    const s = standing(_bootAttempt);
    if (s === 'overtaken') return;
    if (s === 'superseded') { standDown(); return; }
    setChipState(CHIP.FAILED);
    // A withheld grid must stop saying "Checking this month" beside a retry chip. `noteKnowledge` is monotonic, so a
    // late success overrules this, and a month phase 1 painted stays `cached`.
    noteKnowledge(_initialMonthKeys, 'error');
    draw();
    if (calGrid) calGrid.classList.remove('calendar-fetching');
  }, SYNC_TIMEOUT_MS);

  /**
   * Record a failed retry against the months it did not get, and draw again WHERE THAT CHANGES WHAT A MONTH IS KNOWN TO
   * BE. Usually it does not, but a month re-granted or reached while the retry held it can still say "Checking this
   * month", a wait with no end. Drawn BEFORE the chip is set, so the chip, and its focus, land in the header the draw
   * built.
   * @param {string[]} failed
   */
  function noteRetryFailed(failed) {
    const news = failed.some(k => knowledgeOf(k) !== 'error');
    noteKnowledge(failed, 'error');
    oweRecheck(failed);
    if (news) draw();
  }

  async function doRetry() {
    if (!syncChip) return;
    const attempt = issueReadTicket();
    _latestAttempt = attempt;   // overtakes every earlier attempt (`standing`)
    // Through setChipState, or a re-render mid-retry would repaint the error state still recorded underneath.
    setChipState(CHIP.RETRYING);

    // A TIME LIMIT ON "Retrying…" (owner decision). Not if a load has landed or a later retry overtook it.
    const retryLimit = _retryLimit = setTimeout(() => {
      if (_dataLoaded) return;
      const s = standing(attempt);
      if (s === 'overtaken') return;
      if (s === 'superseded') { standDown(); return; }
      reportFailed();
    }, RETRY_TIMEOUT_MS);

    // ONCE A RETRY: on a dead signal the read fails just after the limit has said so, and a second report would take the
    // keyboard out of whatever the member has opened since, or bring back a chip a panel's Try again took away.
    let reported = false;
    function reportFailed() {
      if (reported) return;
      reported = true;
      const failed = unanswered();
      releaseFirstLoadMonths(failed);   // or a failed retry re-strands them for the session
      noteRetryFailed(failed);   // a month still drawn as the saved copy is asked for again on return
      setChipState(CHIP.STILL_FAILED);
      // Only a RETRY moves focus, and only from nowhere: the member may have moved on. No other repaint after it, which
      // would rebuild `.calendar-header` and throw the focus away.
      const chip = currentChip();
      const focused = document.activeElement;
      if (chip && chip.isConnected && (!focused || focused === document.body || focused === chip)) chip.focus();
    }

    addFetchedMonths(_initialMonthKeys);

    const startStr = formatISO(new Date(prev.getFullYear(), prev.getMonth(), 1));
    const endStr   = formatISO(new Date(next.getFullYear(), next.getMonth() + 1, 0));

    try {
      // Wait a short moment for a session, then read regardless: an auth promise still pending here may never settle,
      // and would strand the chip on "Retrying…". A read without an identity fails RETRYABLY into the error chip.
      /** @type {ReturnType<typeof setTimeout>|undefined} */ let authWait;
      try {
        await Promise.race([authReady, new Promise(r => { authWait = setTimeout(r, RETRY_AUTH_WAIT_MS); })]);
      } finally {
        clearTimeout(authWait);
      }
      await fetchOverridesForRange(startStr, endStr);
      noteKnowledge(_initialMonthKeys, 'authoritative');
      syncResolved = true;
      _dataLoaded  = true;
      setLoadOut(false);
      clearChip();
      announceSync('Shifts updated');   // because the member asked: the first load's own success is silent
      draw();
    } catch (err) {
      console.error('[Firestore] Retry failed:', err);
      const s = standing(attempt, err);
      // Bail if a later retry overtook this one OR a fetch has LOADED the cache: a failed retry must not un-mark months
      // a success claimed. NOT `syncResolved`, which is also true after a failure and would strand the chip on
      // "Retrying…".
      if (s === 'overtaken' || _dataLoaded) return;
      // It says nothing about the access held now: it must not release that grant's claims, mark its months failed, or
      // leave a retry chip.
      if (s === 'superseded') { standDown(); return; }
      // Access gone, not network: a "try again" beside the sign-in card would be a second recovery that cannot work.
      if (onAccessLost && isAccessFailure(err)) {
        releaseFirstLoadMonths(unanswered());
        clearChip();
        onAccessLost();
        return;
      }
      reportFailed();
    } finally {
      clearTimeout(retryLimit);
    }
  }

  // Resolves the moment PHASE 1 has settled (true if the local cache painted), so the boot can give the cache a brief
  // chance to win the first paint. Never rejects.
  /** @type {(v: boolean) => void} */
  let _resolveCacheSettled = () => {};
  const cacheSettled = /** @type {Promise<boolean>} */ (new Promise(r => { _resolveCacheSettled = r; }));

  (async () => {
    try {
      const startStr = formatISO(new Date(prev.getFullYear(), prev.getMonth(), 1));
      const endStr   = formatISO(new Date(next.getFullYear(), next.getMonth() + 1, 0));

      // ── Phase 1: paint from the local cache (no network, no session) ──
      // NOT gated on authReady: that is the point of the split. It never touches syncResolved/_dataLoaded, which mean
      // "the authoritative read settled", so the chip still says "Updating…" while phase 2 runs. NO `.catch()` chained
      // here: the IIFE's own catch handles a throw, and an extra microtask tick is observable (the suite flushes a
      // fixed number of them).
      const _cachedMonths = /** @type {string[]} */ ([]);
      const _painted = await fetchOverridesForRangeFromCache(startStr, endStr, _cachedMonths);
      // Drawn as `cached`, never current. An EMPTY cache stays `unknown`: "nothing cached" and "no overrides" are
      // indistinguishable here. PER MONTH: one month with cached rows must not mark all three.
      if (_painted) noteKnowledge(_cachedMonths, 'cached');
      // AFTER the knowledge is recorded, never before: a boot awaiting this signal renders from `knowledgeOf`, and
      // would say "Checking this month…" over data already in the cache.
      _resolveCacheSettled(!!_painted);
      if (_painted && standing(_bootAttempt) === 'current') draw();

      // ── Phase 2: the authoritative server read, once a session exists ──
      // BOUNDED (SYNC_TIMEOUT_MS says why). Past the deadline we read anyway; without access it fails into the catch
      // below.
      /** @type {ReturnType<typeof setTimeout>|undefined} */ let authWait;
      try {
        await Promise.race([authReady, new Promise(r => { authWait = setTimeout(r, SYNC_TIMEOUT_MS); })]);
      } finally {
        clearTimeout(authWait);
      }
      // NOT FOR A GRANT THAT HAS GONE: phase 2's reads take their tickets as they are issued, so read now they would
      // count as the NEW grant's, a second read of months it is reading itself.
      if (standing(_bootAttempt) === 'superseded') { syncResolved = true; standDown(); return; }
      // TODAY'S MONTH FIRST, the months either side after it. A device with nothing cached withholds the grid until a
      // read lands, and the whole team's three months is the largest read the Calendar makes; so the month usually on
      // screen is read alone and drawn as it lands. The RETRY reads the window whole: it is rare, and already being
      // watched.
      await fetchOverridesForRange(formatISO(new Date(now.getFullYear(), now.getMonth(), 1)),
        formatISO(new Date(now.getFullYear(), now.getMonth() + 1, 0)));
      noteKnowledge([_initialMonthKeys[1]], 'authoritative');
      draw();
      // EACH NEIGHBOUR ON ITS OWN, recorded and drawn as it lands (the month on screen, or Team View's week, can be
      // one), so one's failure cannot throw away the other's answer. A NETWORK failure waits for the other neighbour,
      // so the catch below runs once, with no read still out, and releases only the unanswered months. A REFUSAL, or an
      // answer that outlived its grant, is acted on at once: waiting on a hung neighbour would leave the member at a
      // retry chip that cannot work. The last to land draws nothing itself: the path below draws next, unless a retry
      // has overtaken this load, whose catch draws nothing.
      let neighboursOut = 2;
      /** @type {unknown[]} */ const failures = [];
      await Promise.all([[_initialMonthKeys[0], prev], [_initialMonthKeys[2], next]].map(async ([key, first]) => {
        try {
          const d = /** @type {Date} */ (first);
          await fetchOverridesForRange(formatISO(new Date(d.getFullYear(), d.getMonth(), 1)),
            formatISO(new Date(d.getFullYear(), d.getMonth() + 1, 0)));
          noteKnowledge([/** @type {string} */ (key)], 'authoritative');
          if (neighboursOut > 1 || standing(_bootAttempt) === 'overtaken') draw();
        } catch (err) {
          if (isAccessFailure(err) || standing(_bootAttempt, err) === 'superseded') throw err;
          failures.push(err);
        } finally { neighboursOut--; }
      }));
      if (failures.length) throw failures[0];
      noteKnowledge(_initialMonthKeys, 'authoritative');
      syncResolved = true;
      _dataLoaded  = true;
      setLoadOut(false);   // before the success render, whose panels then carry their own Try again
      draw();

      clearChip();
    } catch (err) {
      // A boot waiting on the first-paint signal must never be held by an early error. Resolving twice is a no-op.
      _resolveCacheSettled(false);
      const s = standing(_bootAttempt, err);
      if (s === 'overtaken') return;
      syncResolved = true;
      if (s === 'superseded') { standDown(); return; }
      console.error('[Firestore] Initial override fetch failed', err);
      // Release the pre-claimed months the server has not answered, or they stay marked fetched for the session; in
      // team view and first run, which have no retry chip, there would be no recovery at all.
      const failed = unanswered();
      releaseFirstLoadMonths(failed);
      // Access gone, not network (see the retry path). Nothing is recorded against the months: a refusal says nothing
      // about them, and the next grant would draw the `error` first.
      if (onAccessLost && isAccessFailure(err)) {
        clearChip();
        onAccessLost();
        return;
      }
      // `noteKnowledge` is monotonic, so where phase 1 DID paint this is a no-op and the cached grid stays up behind
      // the chip, and it is asked for again the next time the page comes into view.
      noteKnowledge(failed, 'error');
      oweRecheck(failed);
      setChipState(CHIP.FAILED);
      // BEFORE the failure render: the withheld grid's "Try again" is drawn only when THIS flag says a per-month fetch
      // is safe to start. Left to the `finally`, the panel has no action on it (e2e/calendar-*.spec.js pins it).
      setLoadOut(false);
      // A withheld grid moves from "Checking this month" to the failure panel. The month grid's render re-reads its
      // month once; the one-shot guard in calendar-overrides.js stops a fetch↔render loop. Team View's repaint reads
      // nothing.
      draw();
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

  // Coming back into view RE-READS what has gone stale: a month older than STALE_MONTH_MS is released and the re-render
  // fetches it again behind the grid on screen (releaseStaleMonths says why a failure cannot blank a good grid).
  // A BACK/FORWARD-CACHE RESTORE releases EVERY settled month, whatever its age (`pageshow`, below: not every engine
  // fires visibilitychange for it). It is almost always a return from Admin, where a shift may have just been changed,
  // and this page's in-memory copy cannot see that write. Team View RE-READS here rather than repainting:
  // `renderTeamView` is a cache repaint, so released months would never be asked for again (CALENDAR_DATA.md 18). The
  // month grid's render already re-reads what it is missing.
  // ONLY WHILE THE CALENDAR HOLDS ACCESS: a locked page would redraw the emptied grid behind the lock card.
  const refreshIfStale = (maxAgeMs = STALE_MONTH_MS) => {
    const due = hasOverrideAccess() && releaseStaleMonths(maxAgeMs).length > 0;
    if (due) (isTeamViewMode() ? refetchTeamView : repaint)();
    return due;
  };
  document.addEventListener('visibilitychange', () => {
    if (document.hidden) return;
    // Suspended mid-load (iOS): re-render from whatever is cached, so the calendar is not blank.
    if (!refreshIfStale() && _initialFetchInProgress && hasOverrideAccess()) repaint();
  });
  globalThis.addEventListener?.('pageshow', (/** @type {any} */ e) => { if (e.persisted) refreshIfStale(0); });   // globalThis: the Node suites have no window
  // …AND WHILE IT STAYS IN VIEW: a page never hidden (a station PC left on Team View) never comes BACK into view, and
  // would show each month as current for as long as it was open. unref(): in Node a live interval would hold the
  // process open.
  /** @type {any} */ (setInterval(() => { if (!document.hidden && hasOverrideAccess()) refreshIfStale(); }, STALE_MONTH_MS)).unref?.();

  // THE PANEL'S RETRY TAKES OVER FROM THE CHIP. The month panel's Try again re-reads without `doRetry`, so the chip's
  // claim is withdrawn, or the header watcher re-attaches "Couldn't update" above the grid just loaded. Not while the
  // first load is out: a panel with a Try again is then another month's, and the chip is the only retry its own have.
  function dismissSyncError() {
    if (_loadOut || !_chipState?.className.includes('sync-chip-error')) return;
    clearChip();
  }

  return { cacheSettled, dismissSyncError };
}
