// @ts-check
/**
 * newlink-app.js — coordinator for newlink.html: the guide to the new CEA link (from January 2027), with the other
 * two shortlisted proposals as the record.
 *
 * Owns what its access gate shows a colleague it is not for (the gate and session wiring are page-start.js's), and
 * which view is on screen: the kind of colleague chosen in "What it means if you…" and the proposal whose weeks are
 * drawn. Every word of HTML is newlink-render.js's; every figure newlink-data.js's or newlink-guide.js's; every
 * decision newlink-config.js's.
 *
 * The proposals read offline once opened. Only the pack's files need a connection, opening in the app's PDF viewer.
 *
 * ── WHO IT IS FOR ──
 * Every colleague on a normal CEA contract and the managers (owner decision), with the admin and the named
 * previewers (CONFIG.NEWLINK_PREVIEW): `canOpenNewlink`, auth-policy.js. Signed-in only (owner decision), though
 * the sign-in is the ordinary front door, not a protection: the proposals are public files.
 *
 * ── WHO IT IS NOT FOR IS TOLD, NOT SENT AWAY ──
 * A link travels in group chats, so others open it: a bilingual contract (keeps its own links, owner decision), a
 * CES, a Dispatcher. So the sign-in card says what the page is and who it is for (`ABOUT`), and a signed-in
 * colleague outside the audience gets one card saying the same, with the way back (`showNotForYou`).
 */

import { SHARED_SCREEN } from './login-core.js';
import { teamMembers, isOtherStaff } from './roster-data.js';
import { formatISO } from './date-format.js';
import { lsGet, lsSet } from './ls.js';
import { roleCard } from './role-card.js';
import { initNavPanel } from './nav-panel.js';
import { sessionReady, reconcileExpiredIdentity } from './session.js';
import { signOutAndLeave, onReturnToPage } from './page-session.js';
import { startPage } from './page-start.js';
import { navGatesFor } from './auth-policy.js';
import { initCardCollapse } from './overlay.js';
import { initAboutLightbox, wireHeaderLogo } from './about-lightbox.js';
import { initTipsLightbox } from './tips-lightbox.js';
import { CARD_TIPS } from './newlink-tips.js';
import { registerServiceWorker } from './sw-register.js';
import { markPageReady, clearLoginStart } from './perf-reporter.js';
import { initPdfViewer } from './pdf-viewer.js';
import { isPlainClick } from './pdf-viewer-core.js';
import { PROPOSALS } from './newlink-proposals.js';
import { COLUMNS, DIFFERS, DIFFER_RULE, PERSONAS as ALL_PERSONAS, NOTES, PACK } from './newlink-data.js';
import { CHANGES, TODAY_TIMES, guidePersonas, newShiftTimes } from './newlink-guide.js';
import { STARTS, TIMETABLE_STARTS, PACK_BASE, FILM, FOR_WHOM, chosenProposal, pageLine, linkStarted } from './newlink-config.js';
import { renderStatus, renderList, renderChanges, renderDiffers, renderWeeks, renderPersonas, renderPersonaChips,
    renderAllWeeks, renderWeeksKey, renderWeeksTabs, renderPack, renderFilmParts, designName, glanceFile, personaStatus, weeksStatus, weeksTitle,
    renderDays, renderSheetNote, FOR_ALL_THREE } from './newlink-render.js';

/** The proposal chosen as the new link. IT LEADS (owner decision: "Winner leads"): every card but one is about it. */
const WINNER = chosenProposal();
/** The other two shortlisted: the record, in its own folded card. */
const OTHERS = PROPOSALS.filter(p => p !== WINNER);
/** The six ways of working, today against the new link (newlink-guide.js). */
const PERSONAS = guidePersonas(ALL_PERSONAS, COLUMNS, designName(WINNER));
/** The figures' two columns. */
const GUIDE_COLUMNS = Object.freeze(['Today', designName(WINNER)]);

/** The collapsible cards, by the id prefix their header, body and chevron share. */
const CARDS = ['nlWeeks', 'nlCommon', 'nlMeans', 'nlPack', 'nlDiffer', 'nlHow'];

/**
 * What the page is and who it is for, on the sign-in card (login-overlay.js → `about`) and on the refusal card, so
 * the two read as one door. It names nobody as deciding anything (newlink-config.js → WHO IS IN CHARGE).
 */
const ABOUT = Object.freeze({ lines: Object.freeze([pageLine(), ...FOR_WHOM]) });

/** Called by newlink-boot.js. Exported so a test can import without running. */
export function init() {
    // From the page's own words, so a page served another choice (a test's) says so too; the markup holds the first
    // paint. The last two words are held together.
    const line = document.querySelector('main > .sp-page-head .sp-door-line');
    if (line) line.textContent = ABOUT.lines[0].replace(/ (\S+)$/, '\u00a0$1');
    registerServiceWorker();   // BEFORE the sign-in gate: a signed-out view must still take an update
    // Tear down a lingering privileged Firebase identity whose local session has expired. It logs its own failures.
    reconcileExpiredIdentity().catch(() => {});

    // Decided from the LOCAL session: the auth store is often still initialising, and a role-gated page must not
    // treat "pending" as "allowed". A shared link brings colleagues it is not for, so the refusal keeps the
    // session: a real view, signed in, guarded, counted.
    startPage({ page: 'newlink', label: 'New CEA Link', about: { ...ABOUT, footnote: SHARED_SCREEN }, refusalKeepsSession: true,
        run: (member) => start(member, true),
        refuse: (_decision, { member }) => start(/** @type {string} */ (member), false) });
}

/**
 * The page for a signed-in member: the guide if admitted, otherwise who the page is for.
 * @param {string} member @param {boolean} admitted
 */
function start(member, admitted) {
    // Offered only to a reader the Links Selector admits.
    calendarLinks = navGatesFor(member).canOpenSelector;
    /** @type {(() => void)|null} */
    let openAboutLightbox = null;
    initNavPanel({
        authReady: sessionReady,
        currentPage: 'newlink',
        memberName: member,
        ...navGatesFor(member),   // spread here, as page-contract-parity reads it
        onLogoClick: () => openAboutLightbox?.(),
        onSignOut: () => signOutAndLeave({ to: './' }),
    });
    // `initAboutLightbox` returns `{ open, close }`: passing the object whole would make the drawer's logo throw.
    openAboutLightbox = initAboutLightbox({ appLabel: 'Marylebone Roster — New CEA Link', getUserName: () => member })?.open ?? null;
    wireHeaderLogo();
    // The cards' ? panels, and the drawer's "Glossary", which a refused visitor has too.
    initTipsLightbox(CARD_TIPS);
    if (!admitted) {
        showNotForYou(member);
        markPageReady();
        // No guide follows, so nothing will read the sign-in timer: drop it, or the next page opened within two
        // minutes would count this visit as its sign-in time.
        clearLoginStart();
        return;
    }
    // The titles first, then the cards: a card's open/close control takes its spoken name from its title as it is
    // wired (card-collapse.js).
    renderStatic();
    const cards = Object.fromEntries(CARDS.map(id => [id, initCardCollapse(`${id}ToggleHeader`, `${id}Body`, `${id}Chevron`)]));
    wireChoices(cards);
    wirePack(wireFilm());
    markPageReady();
    // The status speaks of TODAY, and iOS keeps an installed app resident for days, so it is drawn again whenever
    // the page comes back…
    onReturnToPage(0, drawStatus);
    // …and on a page LEFT OPEN past midnight: one second past, so the date has turned; re-aimed each night.
    const armMidnight = () => {
        const n = new Date();
        const next = new Date(n.getFullYear(), n.getMonth(), n.getDate() + 1, 0, 0, 1);
        setTimeout(() => { drawStatus(); armMidnight(); }, Math.max(1000, next.getTime() - n.getTime()));
    };
    armMidnight();
}

/**
 * The page for a signed-in colleague it is not for: one card in place of the guide, in the sign-in card's words
 * (`ABOUT`), and the way back to their roster.
 * @param {string} member the signed-in name
 */
function showNotForYou(member) {
    // The reason fits the reader: an Other Staff login has no contract to speak of.
    const row = teamMembers.find(m => m.name === member);
    const other = !!row && isOtherStaff(row);
    // The page's head stays, although the card hides it: the sheet's top padding is set by whether the head is
    // there.
    const main = el('newlinkMain');
    const head = main?.querySelector(':scope > .sp-page-head');
    main?.replaceChildren(...(head ? [head] : []), roleCard('nlNotForYou', {
        icon: '🔁',
        title: other ? 'The new link is for the CEA roster' : 'The new link doesn’t apply to your contract',
        why: other
            ? 'It is the new rota for colleagues on a normal CEA contract. An Other Staff login has no roster line, so there is nothing here for it.'
            : 'It is the new rota for colleagues on a normal CEA contract, and yours keeps its own link.',
        about: ABOUT.lines,
        help: other ? 'The Calendar and Settings work as normal.' : 'Your own roster carries on as it is.',
    }));
}

/**
 * Everything that does not depend on a choice. NO PREVIEW BANNER (owner decision): previewers see exactly what
 * colleagues will.
 */
function renderStatic() {
    drawStatus();
    // From the one setting; newlink.html's copy is the first paint.
    setText('nlStatusTitle', `The new link: ${designName(WINNER)}`);
    setHTML('nlCommonList', renderChanges(CHANGES, newShiftTimes(WINNER, TODAY_TIMES)));
    setHTML('nlDifferList', renderDiffers({ differs: DIFFERS, rule: DIFFER_RULE, glance: glanceFile(PACK), base: PACK_BASE }));
    setText('nlWeeksTitle', weeksTitle([WINNER]));
    setHTML('nlDaysBar', renderDays());
    setHTML('nlSheetNote', renderSheetNote());
    // The new link's own files, and the rules; the other two's go with the record.
    const own = designName(WINNER);
    setHTML('nlPackList', renderPack(PACK.filter(f => f.design === own || (!f.design && f !== glanceFile(PACK))), PACK_BASE,
        FILM.design === own ? FILM : null));
    setHTML('nlOtherPack', renderPack(PACK.filter(f => f.design && f.design !== own), PACK_BASE));
    // The note on green marks explains three-way figures this page does not draw.
    setHTML('nlHowList', renderList(NOTES.filter(n => !n.startsWith('Bold green'))));
}

/**
 * The pack's files open in the app's PDF viewer on this page (pdf-viewer-core.js says why). One listener per list,
 * so a redraw keeps working. A modified click is left alone: the link is real, and the browser gives a tab.
 * @param {() => void} hush quiets the film, which would otherwise talk on behind the file
 */
function wirePack(hush) {
    const viewer = initPdfViewer();
    if (!viewer) return;
    for (const list of ['nlDifferList', 'nlPackList', 'nlOtherPack'].map(id => document.getElementById(id))) {
        list?.addEventListener('click', (e) => {
            if (!isPlainClick(e)) return;
            const link = /** @type {HTMLAnchorElement|null} */ (/** @type {Element} */ (e.target).closest('a.nl-file'));
            const file = link && PACK.find(f => f.path === link.dataset.file);
            if (!link || !file) return;
            e.preventDefault();
            hush();
            viewer.open({ url: link.href, title: file.label, kicker: file.design ?? FOR_ALL_THREE, pages: file.pages });
        });
    }
}

/** Whether this device shows the film's captions: 'on', 'off', or nothing until somebody chooses. */
const CAPTIONS_KEY = 'myb_newlink_captions';

/**
 * The film at the top of the page. Nothing is fetched until it is asked for (it is 13 MB); from then on the player is the
 * browser's own, so a phone's full screen, captions and headphones work as they do everywhere.
 * @returns {() => void} pauses it
 */
function wireFilm() {
    const box = el('nlFilm'), video = /** @type {HTMLVideoElement|null} */ (el('nlFilmVideo')), play = el('nlFilmPlay'), failed = el('nlFilmFailed');
    if (!box || !video || !play || !failed) return () => {};
    box.hidden = FILM.design !== designName(WINNER);
    const showing = (/** @type {boolean} */ on) => { video.controls = on; play.hidden = on; };
    setHTML('nlFilmParts', renderFilmParts(FILM.parts));
    const stops = /** @type {HTMLButtonElement[]} */ ([...box.querySelectorAll('.nl-stop')]);
    /** Where a film still arriving is to start. */
    let from = 0;
    // CAPTIONS ARE THE READER'S CHOICE (owner, 24 Dec 2026): off until ticked, then kept on this device. With no choice made
    // the browser decides, so a phone set to show captions everywhere still does. Asked for again once the film arrives:
    // Safari leaves a track added after the page has loaded switched off.
    const tick = /** @type {HTMLInputElement|null} */ (el('nlFilmCaptions')), track = video.textTracks[0];
    let chosen = lsGet(CAPTIONS_KEY);
    const captions = () => { if (track && chosen) track.mode = chosen === 'on' ? 'showing' : 'disabled'; };
    if (tick) {
        tick.checked = chosen === 'on';
        tick.addEventListener('change', () => { chosen = tick.checked ? 'on' : 'off'; lsSet(CAPTIONS_KEY, chosen); captions(); });
        // Switched in the player's own menu, or by the phone: the box says what is showing.
        video.textTracks.addEventListener('change', () => { if (video.readyState) tick.checked = track.mode === 'showing'; });
    }
    const watch = (/** @type {number} */ at) => {
        failed.hidden = true;
        if (video.hasAttribute('src')) { from = at; if (video.readyState) video.currentTime = at; video.play().catch(() => {}); return; }
        from = at;
        /** @type {HTMLTrackElement} */ (video.querySelector('track')).src = `./newlink-pack/${FILM.captions}`;
        video.src = `./newlink-pack/${FILM.file}`;
        captions();
        showing(true);
        video.focus();   // the button it was on has gone
        video.play().catch(() => {});   // a refusal leaves the browser's own play control; a film that cannot load is `error`, below
    };
    play.addEventListener('click', () => watch(0));
    for (const s of stops) s.addEventListener('click', () => watch(Number(s.dataset.at)));
    video.addEventListener('loadedmetadata', () => { captions(); if (from) video.currentTime = from; });
    // The line fills as the film goes: every stop reached, and the one being watched named to a screen reader.
    const fill = () => {
        const now = video.hasAttribute('src') ? stops.filter(s => Number(s.dataset.at) <= video.currentTime + 0.05).length - 1 : -1;
        stops.forEach((s, i) => { s.classList.toggle('is-reached', i <= now); if (i === now) s.setAttribute('aria-current', 'true'); else s.removeAttribute('aria-current'); });
    };
    for (const ev of ['timeupdate', 'seeked', 'emptied']) video.addEventListener(ev, fill);
    // Back to the picture and its button, so pressing again tries again.
    video.addEventListener('error', () => {
        if (!video.hasAttribute('src')) return;
        video.removeAttribute('src');
        video.load();
        showing(false);
        failed.hidden = false;
        play.focus();
    });
    return () => video.pause();
}

/** Whether this reader is offered the Links Selector (set by `start`, read by every redraw). */
let calendarLinks = false;

/**
 * The address word the Links Selector sends a proposal's sheet code in (links-selector-app.js → NEWLINK_WEEKS;
 * links-selector-core.test.mjs holds the two equal).
 */
const WEEKS_PARAM = 'weeks';

/** The day the status card was last drawn for. @type {string} */
let statusDay = '';
/** Whether the new link had started when the weeks were last worded. @type {boolean} */
let weeksStarted = false;
/**
 * Draws the weeks again (set by `wireChoices`), so the day turning can re-word their flags.
 * @type {(() => void)|null}
 */
let redrawWeeks = null;

/** The status card, for today, redrawn only when the day has moved. */
function drawStatus() {
    const today = formatISO(new Date());
    if (today === statusDay) return;
    statusDay = today;
    setHTML('nlStatus', renderStatus({ chosen: WINNER, starts: STARTS, timetable: TIMETABLE_STARTS, today }));
    // The weeks say "not on your roster yet" only while it is true. Redrawn only when that turns, so a return on
    // another day leaves the weeks, and a focused tab, as they were.
    const started = linkStarted(STARTS, today);
    if (started !== weeksStarted) { weeksStarted = started; redrawWeeks?.(); }
}

/**
 * The two choices on the page, a kind of colleague and a proposal's weeks, and what each redraws.
 * @param {Record<string, { setOpen: (open: boolean) => void }>} cards the collapsible cards, by id prefix
 */
function wireChoices(cards) {
    /** @type {string|null} */ let persona = null;
    // ARRIVING FROM THE LINKS SELECTOR (`?weeks=` and a sheet code): that proposal's weeks, shown and scrolled to.
    // An unknown code is ignored.
    const asked = PROPOSALS.find(p => p.code === new URLSearchParams(location.search).get(WEEKS_PARAM)) ?? null;
    let design = (asked && asked !== WINNER ? asked : OTHERS[0]).id;

    const drawPersonas = () => {
        setHTML('nlPersonaChips', renderPersonaChips(PERSONAS, persona));
        setHTML('nlPersonaPanel', renderPersonas(PERSONAS, GUIDE_COLUMNS, persona));
    };
    const drawWeeks = () => {
        setHTML('nlWeeksKey', renderWeeksKey([WINNER], { started: weeksStarted }));
        setHTML('nlWeeksPanel', `<div class="nl-weeks-one is-chosen" data-weeks="${WINNER.id}" tabindex="-1">${renderWeeks(WINNER, { calendar: calendarLinks, winner: WINNER.id, started: weeksStarted, halves: true })}</div>`);
        setHTML('nlWeeksTabs', renderWeeksTabs(OTHERS, design));
        setHTML('nlOtherWeeks', renderAllWeeks(OTHERS, design, { winner: WINNER.id }));
    };
    redrawWeeks = drawWeeks;
    drawPersonas();
    drawWeeks();
    followStuckTabs();
    followDays();

    // Delegated, and the pressed chip keeps focus across the redraw. What changed is said in ONE line, never by
    // making the panel live, which would read a whole table aloud on every press.
    el('nlPersonaChips')?.addEventListener('click', (e) => {
        const b = /** @type {HTMLElement|null} */ (/** @type {HTMLElement} */ (e.target).closest('[data-persona]'));
        if (!b) return;
        const id = /** @type {string} */ (b.dataset.persona);
        persona = persona === id ? null : id;   // pressing the chosen one again goes back to the six short answers
        drawPersonas();
        /** @type {HTMLElement|null} */ (el('nlPersonaChips')?.querySelector(`[data-persona="${id}"]`) ?? null)?.focus();
        setText('nlPersonaStatus', personaStatus(PERSONAS, persona));
    });
    // Focus returns to the tile that was chosen, above the six answers asked for.
    el('nlPersonaPanel')?.addEventListener('click', (e) => {
        if (!(/** @type {HTMLElement} */ (e.target).closest('[data-persona-reset]'))) return;
        const was = persona;
        persona = null;
        drawPersonas();
        /** @type {HTMLElement|null} */ (el('nlPersonaChips')?.querySelector(`[data-persona="${was}"]`) ?? null)?.focus();
        setText('nlPersonaStatus', personaStatus(PERSONAS, null));
    });
    /** Show one proposal's weeks, and say so in one line. @param {string} id */
    const showWeeks = (id) => {
        design = id;
        drawWeeks();
        const p = PROPOSALS.find(x => x.id === design);
        if (p) setText('nlWeeksStatus', weeksStatus(p));
    };
    /** The shown proposal's tab, or its weeks on a wide screen, where the two stand side by side with no tabs. */
    const focusChosenWeeks = () => {
        const tab = /** @type {HTMLElement|null} */ (el('nlWeeksTabs')?.querySelector(`[data-design="${design}"]`) ?? null);
        const target = tab && tab.getClientRects().length ? tab : /** @type {HTMLElement|null} */ (el('nlOtherWeeks')?.querySelector('.nl-weeks-one.is-chosen') ?? null);
        target?.focus({ preventScroll: true });
    };
    el('nlWeeksTabs')?.addEventListener('click', (e) => {
        const b = /** @type {HTMLElement|null} */ (/** @type {HTMLElement} */ (e.target).closest('[data-design]'));
        if (!b || b.dataset.design === design) return;
        showWeeks(/** @type {string} */ (b.dataset.design));
        focusChosenWeeks();   // the tabs are redrawn: onto the new copy
    });
    if (asked) {
        // The new link's own weeks are near the top; the other two's are in the record, which opens.
        const own = asked === WINNER;
        cards[own ? 'nlWeeks' : 'nlDiffer']?.setOpen(true);
        setText('nlWeeksStatus', weeksStatus(asked));
        // After the first paint, so the scroll lands where the cards above have finished drawing; at once, because
        // a page that glides by itself on arrival reads as something going wrong.
        requestAnimationFrame(() => {
            el(own ? 'nlWeeksCard' : 'nlTheirWeeks')?.scrollIntoView({ block: 'start' });
            if (own) /** @type {HTMLElement|null} */ (el('nlWeeksPanel')?.querySelector('.nl-weeks-one') ?? null)?.focus({ preventScroll: true });
            else focusChosenWeeks();
        });
    }
}

/**
 * The days of the week under the stuck tabs: once the grid's own headings scroll under them the row shows, each day
 * laid over its column as the browser drew it, so it lines up at any text size and follows a sideways scroll. No
 * position is stored, so a redraw cannot leave it stale.
 */
function followStuckTabs() {
    let queued = false;
    const place = () => {
        queued = false;
        const tabs = el('nlWeeksTabs'), days = tabs?.querySelector('.nl-tabs-days');
        const grid = /** @type {HTMLTableElement|null} */ (el('nlOtherWeeks')?.querySelector('.nl-weeks-one.is-chosen .nl-weeks') ?? null);
        if (!tabs || !(days instanceof HTMLElement) || !grid || !tabs.getClientRects().length) { tabs?.classList.remove('is-stuck'); return; }
        const head = grid.tHead?.getBoundingClientRect(), body = grid.tBodies[0]?.getBoundingClientRect(), under = tabs.getBoundingClientRect().bottom;
        const stuck = !!head && !!body && head.bottom <= under && body.bottom > under + 24;
        tabs.classList.toggle('is-stuck', stuck);
        if (!stuck) return;
        const left = days.getBoundingClientRect().left;
        const ths = /** @type {HTMLElement[]} */ ([...(grid.tHead?.rows[0]?.cells ?? [])]).slice(1);
        days.querySelectorAll('span').forEach((s, i) => {
            const r = ths[i]?.getBoundingClientRect();
            if (r) Object.assign(/** @type {HTMLElement} */ (s).style, { left: `${r.left - left}px`, width: `${r.width}px` });
        });
    };
    const queue = () => { if (!queued) { queued = true; requestAnimationFrame(place); } };
    window.addEventListener('scroll', queue, { passive: true });
    window.addEventListener('resize', queue, { passive: true });
    // A scroll event does not bubble, so the grid's own sideways scroll is caught on the way down.
    el('nlOtherWeeks')?.addEventListener('scroll', queue, { passive: true, capture: true });
    el('nlWeeksTabs')?.addEventListener('click', queue);
}

/**
 * The same for the new link's 26 rows: a bar of no height that sticks at the top of the card. Not where the two
 * halves stand side by side (newlink.css hides it): there the headings stay in view.
 */
function followDays() {
    let queued = false;
    const place = () => {
        queued = false;
        const bar = el('nlDaysBar'), tables = [...(el('nlWeeksPanel')?.querySelectorAll('.nl-weeks') ?? [])];
        const head = /** @type {HTMLTableElement|undefined} */ (tables[0])?.tHead, last = tables[tables.length - 1];
        if (!bar || !head || !last || !bar.getClientRects().length) return;
        const top = bar.getBoundingClientRect();
        const on = head.getBoundingClientRect().bottom <= top.top + 4 && last.getBoundingClientRect().bottom > top.top + 60;
        bar.classList.toggle('is-stuck', on);
        if (!on) return;
        const ths = /** @type {HTMLElement[]} */ ([...(head.rows[0]?.cells ?? [])]).slice(1);
        const left = bar.querySelector('.nl-tabs-days')?.getBoundingClientRect().left ?? 0;
        bar.querySelectorAll('span').forEach((s, i) => { const r = ths[i]?.getBoundingClientRect(); if (r) Object.assign(/** @type {HTMLElement} */ (s).style, { left: `${r.left - left}px`, width: `${r.width}px` }); });
    };
    const queue = () => { if (!queued) { queued = true; requestAnimationFrame(place); } };
    window.addEventListener('scroll', queue, { passive: true });
    window.addEventListener('resize', queue, { passive: true });
    el('nlWeeksPanel')?.addEventListener('scroll', queue, { passive: true, capture: true });
}

/** @param {string} id */
const el = (id) => document.getElementById(id);
/** @param {string} id @param {string} html */
const setHTML = (id, html) => { const n = el(id); if (n) n.innerHTML = html; };
/** @param {string} id @param {string} text */
const setText = (id, text) => { const n = el(id); if (n) n.textContent = text; };
