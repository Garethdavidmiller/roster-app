// @ts-check
/**
 * trains-app.js — coordinator for trains.html: what changes at Marylebone on 13 December 2026.
 *
 * Owns: what its access gate waits for before the sign-in (the gate is page-start.js's), and which view is on screen — the
 * day, the question and the chosen station. Every judgement about the timetables is `trains-change.js`,
 * `trains-stations.js` (with `trains-weekdays.js`, `trains-verdict.js`) and `trains-headlines.js`; HTML is
 * `trains-render.js`, painted by `trains-cards.js`; the timetables are the generated `trains-data.js`. Nothing here reads
 * the network: once opened, the page works offline.
 *
 * ── WHO IT IS FOR ──────────────────────────────────────────────────────────────────────────────
 * Every signed-in member (owner, 20 Oct 2026). The sign-in is the app's ordinary front door, not a boundary: the timetable
 * is public and `trains-data.js` is served to anyone. Narrowing it again is one line in `auth-policy.js` and one flag in
 * `nav-panel.js`, which page-contract-parity moves together.
 *
 * ── TEACH THE CHANGE, NOT THE TIMETABLE ────────────────────────────────────────────────────────
 * Read in the weeks BEFORE the change by staff who will be asked about it — "how do I get to Gerrards Cross?", not "what is
 * the 10:10's terminus?" — so the page is organised by the STATION a customer is going to, answers in a sentence before it
 * shows a table, and keeps the basic hour as one picture, the thing worth memorising (owner brief, 7 Oct 2026).
 *
 * ── OPEN ON THE ANSWERS ────────────────────────────────────────────────────────────────────────
 * On a phone the answers must not sit under the overview's prose: the overview opens collapsed from the second visit
 * (`OVERVIEW_SEEN_KEY`; the Christmas caveat, `#trFestive`, sits outside a fold — Next out's since 13 Dec 2026 — so a
 * folded card still shows it), the station picker folds away once a station is chosen (`pickerOpen`), and a grid column tap
 * shows one train's stops alone (`gridCol`).
 *
 * ── NEXT OUT, THEN THE TIMETABLE (owner, 13 Dec 2026) ───────────────────────────────────────────
 * The first card is "Next out of Marylebone" (trains-next-card.js): the next six trains from the timetable running today,
 * redrawn each minute, labelled as timetabled times, with live running handed to Realtime Trains. It carries the Christmas
 * caveat above its fold. From the change the page opens as the timetable — on Stations, the overview folded on every visit
 * — with What changed one tab away (`settled`; until 13 Dec 2026 that waited for the end of the festive changes).
 *
 * ── FIND A TRAIN COMES FIRST (owner, Nov 2026) ─────────────────────────────────────────────────
 * At the gateline the lookup comes first after Next out: "Find a train" is OPEN, above the tabs, on every view and width —
 * one box for "Aylesbury, after 17:15" (the first train there and the next two) or a time alone (trains-cards.js →
 * `renderLookup`). It follows the day tabs and the clock (a station with no time is "the next train", redrawn as the minute
 * turns — `lookupFollowsClock`); an "Or did you mean" chip puts that station in the box (`chooseJourneyStation`), and a
 * "Leave by or arrive by?" chip that reading of the question (`askJourney`). Its chevron puts the cursor in the box.
 *
 * A DAY TAB PRESSED HOLDS FOR ITS RAILWAY DAY (owner, 15 Dec 2026; `dayChosenOn`): at the next 03:00 the page is on today's
 * kind again. Kept for good, one press of Saturdays on a station PC left every later day's answers on Saturdays.
 *
 * ── ON AND AFTER THE CHANGE ─────────────────────────────────────────────────────────────────────
 * The page does not stop at 13 December. `timetablePhase` (trains-change.js) decides from the clock what the first column
 * is called ("Now", then "Until 12 Dec"), which timetable "the 17:15" means in the lookup, and when both have ended — read
 * fresh on every render, so a page left open over the change turns with it. A page left open IN VIEW turns too (a station
 * computer's tab is never hidden): once a minute, and before a key in either box redraws one card, the page asks whether
 * the railway day, or at midnight the calendar date, has turned (`turnIfNewDay`).
 *
 * What comes after the preview: docs/ROADMAP.md → "Trains page — what comes after the preview".
 */

import { SHARED_SCREEN } from './login-core.js';
import { CONFIG } from './roster-data.js';
import { lsGet, lsSet } from './ls.js';
import { initNavPanel } from './nav-panel.js';
import { getSession, sessionReady, reconcileExpiredIdentity, ACCESS_DECISION_BUDGET_MS } from './session.js';
import { signOutAndLeave } from './page-session.js';
import { startPage } from './page-start.js';
import { navGatesFor } from './auth-policy.js';
import { initCardCollapse } from './overlay.js';
import { openCard } from './card-collapse.js';
import { initAboutLightbox, wireHeaderLogo } from './about-lightbox.js';
import { initTipsLightbox } from './tips-lightbox.js';
import { registerServiceWorker } from './sw-register.js';
import { markPageReady } from './perf-reporter.js';
import { STATIONS } from './trains-data.js';
import { CARD_TIPS, tipsOn } from './trains-tips.js';
import { railwayToday, londonNow } from './trains-change.js';
import { renderNext } from './trains-next-card.js';
import { changesTitle, signInAbout, HEADLINES_SHOWN } from './trains-render.js';
import { DEC_STOPS_KNOWN, LAST_STATION_KEY, phase, renderOverview, renderChanges, renderPattern, renderStationPicks, renderLast,
    renderStationCard, renderLookup, renderJump, lookupFollowsClock, chooseJourneyStation, askJourney, focusAnswer, setText, el } from './trains-cards.js';
import { dayKindOf } from './trains-journey.js';
import { syncGridMirror } from './trains-grid-mirror.js';
import { announce, statusLine, matchesLine } from './trains-status.js';

/** @typedef {import('./trains-cards.js').Day} Day */
/** @typedef {import('./trains-cards.js').Dir} Dir */
/** @typedef {import('./trains-cards.js').View} View */
/** @typedef {import('./trains-cards.js').PageState} PageState */

/** Set once the overview card has been on screen on this device: it opens collapsed from then on. */
const OVERVIEW_SEEN_KEY = 'myb_trains_overview_seen';
/** Today's kind of day, as the day tabs name it — the RAILWAY day, which runs to 03:00. @returns {Day} */
const todayDay = () => dayKindOf(railwayToday());
/** The railway day a day tab was pressed on (`toDateString`), '' for none: it holds for that day only (the header). */
let dayChosenOn = '';
/** The railway day and the phase the page last drew (`render`) — how a page left open notices either turn. */
const drawn = { day: '', phase: '' };
/** Next out's own state — "Show more" pressed. */
const nextState = { more: false };
/** The day drawn for: the railway day (which timetable runs) AND the calendar date (the countdown's words), or
 *  a page left open over midnight says "Starts tomorrow" until 03:00 on the day itself. */
const dayDrawn = () => `${railwayToday().toDateString()} · ${londonNow().toDateString()}`;
/** The overview's collapse, opened by `render` when the page turns to both timetables having ended. */
let overviewCard = { setOpen(/** @type {boolean} */ _open) {} };

/** Coordinator body, invoked by trains-boot.js. Exported so a test can import without running. */
export function init() {
    // SATIN IS THIS PAGE'S OWN (docs/SATIN_ONLY_PLAN.md 2.4): its markup carries the body classes and the head, trains.css its
    // rules; what every page shares is started by satin-dress-cards.js (a second start, after satin-early.js, does nothing).
    import('./satin-dress-cards.js').then(m => m.startSatinPage('trains')).catch(err => console.error('[satin] could not start:', err));

    registerServiceWorker();   // BEFORE the sign-in gate: a signed-out view must still take an update
    // Tear down a lingering Firebase identity whose local session has expired (or a retired staff PIN's session).
    const teardown = reconcileExpiredIdentity().catch(() => {});   // it handles and logs its own failures; this only keeps an unexpected one from going unhandled

    // The shared start-up (page-start.js), decided from the LOCAL session: the auth store is often still
    // initialising here, and a role-gated page must not treat "pending" as "allowed".
    const p = phase();
    startPage({ page: 'trains', label: 'Trains', about: { ...signInAbout(p.started && p.phase !== 'ended'), footnote: SHARED_SCREEN },
        // No member: the sign-in, after the teardown — for no longer than `ACCESS_DECISION_BUDGET_MS`: it awaits
        // `authReady`, which never settles on a wedged auth store, and the card must still go up.
        beforeCard: () => Promise.race([
            teardown,
            new Promise(resolve => setTimeout(resolve, ACCESS_DECISION_BUDGET_MS)),
        ]).then(() => { document.body.classList.add('auth-ready'); }),
        // Unreachable while the policy admits every member: kept so a role added back fails closed — to the roster, quietly.
        refuse: () => window.location.replace('./'),
        run: start });
}

/**
 * The page, for a member — run by the start-up once their session is re-established and guarded.
 * @param {string} member
 */
function start(member) {
    document.body.classList.add('auth-ready');   // the cards show; the boot placeholder goes (trains.html)
    const isAdmin = CONFIG.ADMIN_NAMES.includes(member);
    /** @type {any} */ let openAboutLightbox = null;
    initNavPanel({
        authReady: sessionReady,
        // The drawer's documents as the Calendar gates them: the member's own session.
        canReadDocuments: () => getSession()?.name === member,
        currentPage: 'trains',
        memberName: member,
        ...navGatesFor(member),   // the pill gates (auth-policy.js)
        onLogoClick: () => openAboutLightbox?.(),
        onSignOut: () => signOutAndLeave({ to: './' }),
    });
    openAboutLightbox = initAboutLightbox({ appLabel: 'Marylebone Roster — Trains', getUserName: () => member })?.open ?? null;
    wireHeaderLogo();

    // Each ? panel is read as it opens, for that railway day (`tipsOn`): its title turns at the change, ended weeks' lines go.
    initTipsLightbox(Object.defineProperties({}, Object.fromEntries(Object.keys(CARD_TIPS).map(key =>
        [key, { enumerable: true, get: () => tipsOn(railwayToday())[key] }]))), { getIsAdmin: () => isAdmin });
    const cards = Object.fromEntries(['trNext', 'trOverview', 'trChanges', 'trLookup', 'trStations', 'trPattern', 'trLast'].map(id => [id,
        // Opening the lookup puts the cursor in the box (`setOpen` runs this too, only with `false` here), never scrolling:
        // from the page head (`openCard`) it jumped the page ahead of the smooth scroll asked for there (audit, 15 Dec 2026).
        initCardCollapse(`${id}ToggleHeader`, `${id}Body`, `${id}Chevron`, id === 'trLookup' ? (/** @type {boolean} */ open) => { if (open) el('trLookupInput')?.focus({ preventScroll: true }); } : undefined)]));
    // OPEN ON THE ANSWERS (the header): collapsed from the second visit — but opened by `render` once both timetables have
    // ended, its one message. From the change, folded on every visit: the page is the timetable, what changed a tap away.
    overviewCard = cards.trOverview;
    const p0 = phase();
    if (lsGet(OVERVIEW_SEEN_KEY) || p0.started) cards.trOverview.setOpen(false);
    lsSet(OVERVIEW_SEEN_KEY, '1');
    // Find a train opens OPEN at every width (the header). Last trains starts folded: its header says it exists.
    cards.trLast.setOpen(false);
    // Find a train, from the page head: opened (unfolded), the cursor in its box; smooth unless less motion is asked for.
    el('trFindJump')?.addEventListener('click', (e) => {
        e.preventDefault();
        openCard('trLookupCard', 'trLookupBody', 'trLookupToggleHeader',
            { smooth: !window.matchMedia('(prefers-reduced-motion: reduce)').matches, focusId: 'trLookupInput' });
    });

    // Open on today's kind of day; from the change, on STATIONS — the one this device asked about last, if any — as "what
    // is changing" has become "the timetable" (owner, 13 Dec 2026: brought forward from the festive changes' end).
    const settled = p0.started && p0.phase !== 'ended';
    const remembered = lsGet(LAST_STATION_KEY);
    const opensOn = settled && remembered && STATIONS[remembered] ? remembered : null;
    /** @type {PageState} */
    const state = { day: todayDay(), view: settled ? 'stations' : 'changes', station: opensOn, sdir: 'dep',
        grid: DEC_STOPS_KNOWN ? 'dec' : 'now', allHeads: false, allTrains: false, showTrains: false, pickerOpen: !opensOn, gridCol: null };
    // The grid opens on TODAY until December's stops exist: end stations alone read as a broken page (owner, 7 Oct 2026) —
    // kept for a book published without its stops (trains-cards.js → `DEC_STOPS_KNOWN`); every book shipped has them.

    wire(state);
    render(state);
    markPageReady();
    // A tab left open overnight comes back on TODAY's kind of day unless somebody chose one that railway day (`render`).
    document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible') render(state); });
    // …one never hidden, each minute ON the minute: a turned day redraws the whole page, else Next out (reading #trFestive,
    // kept by that draw) then the lookup. ONE tick: as two, that order hung on which was set first (audit, 15 Dec 2026).
    onEachMinute(() => {
        if (document.visibilityState !== 'visible' || turnIfNewDay(state)) return;
        renderNext(londonNow(), nextState);
        if (lookupFollowsClock()) renderLookup(state);
    });
    el('trNext')?.addEventListener('click', (e) => {
        if (!/** @type {HTMLElement} */ (e.target).closest('#trNextMore')) return;
        nextState.more = !nextState.more;
        renderNext(londonNow(), nextState);
    });
    // The error reporter, the usage and latency counts and the forced set-password step are the start-up's.
}

/**
 * Run `fn` as each clock minute begins — never a 60 s `setInterval`, which counts from when the page opened and
 * showed a gone train for up to two minutes. Each wait is worked out afresh, so it cannot drift.
 * @param {() => void} fn
 */
function onEachMinute(fn) {
    const wait = () => 60_000 - (Date.now() % 60_000);
    const tick = () => { fn(); setTimeout(tick, wait()); };
    setTimeout(tick, wait());
}

// ── Renders ─────────────────────────────────────────────────────────────────────────────────────

/** The whole page, read afresh on every press, Back and return — the kind of day first, unless one was chosen on this
 *  railway day (the header) — so no part is left on yesterday's date while another has turned. @param {PageState} state */
function render(state) {
    if (dayChosenOn !== railwayToday().toDateString() && state.day !== todayDay()) { state.day = todayDay(); state.gridCol = null; }
    const p = phase();
    // Both timetables ending is the overview's one message, so the card opens for it: on the first draw,
    // which a return visit had folded, and on the draw that finds the page has turned to it while open.
    if (p.phase === 'ended' && drawn.phase !== 'ended') overviewCard.setOpen(true);
    // …and a page left open over the change folds it as the change arrives, as a fresh visit from that day does.
    if (p.started && drawn.phase === 'before') overviewCard.setOpen(false);
    drawn.day = dayDrawn();
    drawn.phase = p.phase;
    renderOverview(p);
    renderNext(londonNow(), nextState);
    // Find a train is on every view (trains.html), so it is drawn on every render, for the day chosen.
    renderLookup(state);
    for (const b of /** @type {HTMLButtonElement[]} */ ([...document.querySelectorAll('[data-day],[data-view],[data-sdir],[data-grid]')])) {
        const on = b.dataset.day ? b.dataset.day === state.day : b.dataset.view ? b.dataset.view === state.view
            : b.dataset.sdir ? b.dataset.sdir === state.sdir : b.dataset.grid === state.grid;
        b.setAttribute('aria-pressed', String(on));
    }
    for (const [view, id] of /** @type {[View, string][]} */ ([['changes', 'trViewChanges'], ['stations', 'trViewStations'], ['grid', 'trViewGrid']])) {
        const section = el(id);
        if (section) section.hidden = state.view !== view;
    }
    // The view's name follows the phase — and so do the names a screen reader hears: the section, its ? and chevron.
    const words = changesTitle(p.started);
    for (const id of ['trChangesTab', 'trChangesTitle']) setText(id, words);
    for (const [id, name] of [['trViewChanges', words], ['trChangesChevron', `Toggle ${words}`], ['trChangesTips', `Tips for ${words.toLowerCase()}`]]) el(id)?.setAttribute('aria-label', name);
    if (state.view === 'changes') renderChanges(state);
    else if (state.view === 'stations') {
        renderStationPicks(state);
        renderStationCard(state);
        renderLast(state);
    } else renderPattern(state);
    // AFTER the station card, which records the station it shows: drawn before it, the jump chips' "You looked at" named
    // the station before the one just chosen (Trains audit, 15 Dec 2026).
    renderJump(state, p);
    // The fixed copy of the grid's heads, rebuilt from the grid now — nothing on another view (trains-grid-mirror.js).
    syncGridMirror(state.view === 'grid' ? el('trPattern') : null);
    announce(statusLine(state));
}

/** Redraw the whole page if the railway day, or the calendar date, has turned since it was drawn (the header). @param {PageState} state @returns {boolean} whether it did */
function turnIfNewDay(state) {
    if (dayDrawn() === drawn.day) return false;
    render(state);
    return true;
}

// ── Wiring ──────────────────────────────────────────────────────────────────────────────────────

/**
 * One delegated click handler for every tab and every station button, and the two text inputs — each input redraws only
 * its own panel, the lookup once typing pauses (`SETTLE_MS`). A station opened from the list has a history entry NAMING it
 * and the view it was opened from (`from`); a popstate draws what its entry names, and a Back from it returns to `from`.
 * @param {PageState} state
 */
function wire(state) {
    let pushed = false;     // the history entry the page is on is a station's (Android Back returns to the view it came from)
    /** The view the station entry the page is on (or last left) was opened from — its `from`. @type {View} */
    let entryFrom = 'changes';
    // A reload on a station's own history entry opens that station, so Back returns to the view under it — drawn on
    // "What's changing", the first Back did nothing (the Trains page check, 2 Dec 2026).
    const reloaded = /** @type {{ trains?: unknown, crs?: unknown, from?: unknown }|null} */ (history.state);
    if (reloaded?.trains === 'station' && typeof reloaded.crs === 'string' && STATIONS[reloaded.crs]) {
        Object.assign(state, { view: 'stations', station: reloaded.crs, pickerOpen: false });
        pushed = true;
        entryFrom = reloaded.from === 'grid' ? 'grid' : 'changes';
    }
    el('trainsMain')?.addEventListener('click', (e) => {
        const b = /** @type {HTMLElement|null} */ (/** @type {HTMLElement} */ (e.target).closest(
            'button[data-day],button[data-view],button[data-sdir],button[data-grid],button[data-station],button[data-col],button[data-journey],button[data-ask],#trHeadsMore,#trAllTrains,#trGridAll,#trStationChange'));
        if (!b) return;
        const was = state.view, scope = b.parentElement?.closest('[id]')?.id ?? '';
        // A column index names a train of one day's grid, so another day or the other timetable lets it go.
        if (b.dataset.day) { state.day = /** @type {Day} */ (b.dataset.day); state.gridCol = null; dayChosenOn = railwayToday().toDateString(); }
        if (b.dataset.view) state.view = /** @type {View} */ (b.dataset.view);
        if (b.dataset.sdir) state.sdir = /** @type {Dir} */ (b.dataset.sdir);
        if (b.dataset.grid) { state.grid = /** @type {'now'|'dec'} */ (b.dataset.grid); state.gridCol = null; }
        if (b.dataset.col) { const i = Number(b.dataset.col); state.gridCol = state.gridCol === i ? null : i; }
        if (b.id === 'trGridAll') state.gridCol = null;
        if (b.dataset.journey) chooseJourneyStation(b.dataset.journey);   // "Or did you mean": that station, in the box
        if (b.dataset.ask) askJourney(b.dataset.ask);                     // "Leave by or arrive by?": that question, in the box
        if (b.id === 'trHeadsMore') state.allHeads = true;
        if (b.id === 'trAllTrains') state.allTrains = true;
        if (b.id === 'trStationChange') {
            // Back to finding a station, from the start: the last search would still filter the chips to the one on screen.
            state.pickerOpen = true;
            const box = /** @type {HTMLInputElement|null} */ (el('trStationInput'));
            if (box) box.value = '';
        }
        if (b.dataset.station) {
            // A change in the list opens its station — the next question is always "and what else?" —
            // going there, whichever way the card last faced.
            state.station = b.dataset.station;
            state.allTrains = false;
            state.pickerOpen = false;
            state.view = 'stations';
            // What a Back or Forward to it draws, and `from`, the view a Back from it returns to (a station is a
            // press away on every view, so Back cannot assume "What's changing").
            const from = was !== 'stations' ? was : entryFrom;
            const entry = { trains: 'station', crs: state.station, from };
            if (was !== 'stations') { state.sdir = 'dep'; history.pushState(entry, ''); pushed = true; } else if (pushed) history.replaceState(entry, '');
            entryFrom = from;
        }
        if (pushed && was === 'stations' && state.view !== 'stations') { pushed = false; history.back(); }
        render(state);
        if (b.dataset.station) {
            // The chip pressed has folded away with the picker, so focus goes to the station's name —
            // the answer to what was pressed — and the card comes into view when the list was on screen.
            if (was !== 'stations') el('trViewStations')?.scrollIntoView({ block: 'nearest' });
            el('trStationTitle')?.focus();
        } else if (b.dataset.journey || b.dataset.ask) {
            // The chip went with its answer; the box holds its station or question. On a touch screen, focus goes to the new
            // answer's first line — in the box, the keyboard rose over it; a keyboard's press (`detail` 0) or a mouse's keeps
            // the box (owner, 15 Dec 2026).
            const touch = /** @type {MouseEvent} */ (e).detail !== 0 && window.matchMedia('(pointer: coarse)').matches;
            if (!touch || !focusAnswer()) el('trLookupInput')?.focus();
        } else if (b.id === 'trStationChange') el('trStationInput')?.focus();   // the picker is back, its box cleared
        else refocus(b, scope);
    });
    window.addEventListener('popstate', (e) => {
        const entry = /** @type {any} */ (e.state);
        if (entry?.trains === 'station') {   // that station — unless already on screen, as under a lightbox's ✕
            pushed = true;
            // Back from it returns to the view on screen now, when that is not a station's: the entry's own `from` is where
            // it was first opened, and a Forward to it from the grid went Back to "What's changing" (6 Dec 2026). With a
            // station already on screen there is no such view, so the entry's `from` stands — only a view a station can be
            // opened from; anything else, the list.
            entryFrom = state.view !== 'stations' ? state.view : entry.from === 'grid' ? 'grid' : 'changes';
            const crs = typeof entry.crs === 'string' && STATIONS[entry.crs] ? entry.crs : state.station;
            if (state.view === 'stations' && state.station === crs) return;
            Object.assign(state, { view: 'stations', station: crs, pickerOpen: false, allTrains: state.station === crs && state.allTrains });
            render(state);
            return;
        }
        if (!pushed) return;   // any other entry is the view under a station's, once it was left — not a ✕ over another view
        pushed = false;
        state.view = entryFrom;
        const lost = document.activeElement === document.body || !!el('trViewStations')?.contains(document.activeElement);
        render(state);
        // Focus was in the station view, now hidden: it goes to the tab of the view come back to, or the next Tab left the
        // page from <body> (external review, 2 Dec 2026).
        if (lost) /** @type {HTMLElement|null} */ (document.querySelector(`.tr-tab[data-view="${state.view}"]`))?.focus();
    });
    // A key redraws its own card — unless the railway day has turned since the page was drawn, when the whole page turns
    // first and the answer is that day's. The lookup waits for typing to pause: "5.15pm" passes 05:15, which would be heard.
    const SETTLE_MS = 300;
    let settle = 0, counted = 0;
    // Enter answers the box as it stands, trimmed, at once: it never waits for an a.m. or p.m. (`submit`; external review,
    // v27.61 — "Banbury 5.15 " Entered left Aylesbury's answer up).
    const lookUp = (submit = false) => { clearTimeout(settle); if (!turnIfNewDay(state) || submit) renderLookup(state, { submit }); };
    el('trLookupInput')?.addEventListener('input', () => { clearTimeout(settle); settle = window.setTimeout(() => lookUp(), SETTLE_MS); });
    el('trLookupInput')?.addEventListener('keydown', (e) => { if (e.key === 'Enter' && !e.isComposing) lookUp(true); });   // Enter answers now
    el('trStationInput')?.addEventListener('input', () => {   // the chips at once; how many match is SAID once typing pauses
        if (!turnIfNewDay(state)) { renderStationPicks(state); if (!state.station) renderStationCard(state); }   // its line follows the matches
        clearTimeout(counted);
        counted = window.setTimeout(() => { const line = matchesLine(); if (line !== null) announce(line); }, SETTLE_MS);
    });
    // Enter takes the first match — with one station left, it is the one meant. An EMPTY box has no match (its chips are the busiest).
    el('trStationInput')?.addEventListener('keydown', (e) => {
        if (e.key === 'Enter' && !e.isComposing && /** @type {HTMLInputElement} */ (e.currentTarget).value.trim()) /** @type {HTMLElement|null} */ (el('trStationPicks')?.querySelector('button[data-station]') ?? null)?.click();
    });
    // "Train by train" keeps its state across a redraw (`showTrains`); `toggle` does not bubble, so it is caught on the
    // way down. Closed, it stops asking for every train (`allTrains`), which would open it again.
    el('trStation')?.addEventListener('toggle', (e) => {
        const d = /** @type {HTMLElement} */ (e.target);
        if (!(d instanceof HTMLDetailsElement) || !d.classList.contains('tr-route')) return;
        state.showTrains = d.open;
        if (!d.open) state.allTrains = false;
    }, true);
}

/**
 * Keyboard focus after a redraw replaced the button pressed (focus fell to <body>): its new copy takes it
 * back, and a button that went (Show more…) hands it to what it revealed. Looked for in the area it was
 * pressed in, as a station has a button in the hidden changes list as well as among the chips.
 * @param {HTMLElement} b
 * @param {string} scope  the id of the nearest identified ancestor it had
 */
function refocus(b, scope) {
    if (b.isConnected && document.activeElement === b) return;
    const sel = ['day', 'view', 'sdir', 'grid', 'station', 'col'].map(k => b.dataset[k] ? `[data-${k}="${b.dataset[k]}"]` : '').find(Boolean);
    const next = /** @type {HTMLElement|null} */ (sel ? el(scope)?.querySelector(sel) ?? null
        : b.id === 'trHeadsMore' ? document.querySelectorAll('#trChanges .tr-head')[HEADLINES_SHOWN] ?? null
        : b.id === 'trAllTrains' ? document.querySelector('#trStation .tr-route-sum')
        : b.id === 'trGridAll' ? document.querySelector('#trPattern .tr-grid-wrap') : null);
    next?.focus();
}
