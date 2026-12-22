// @ts-check
/**
 * newlink-app.js — coordinator for newlink.html: the guide to the new CEA link (from January 2027) for the colleagues who
 * will work it, with the other two shortlisted proposals as the record.
 *
 * Owns what its access gate shows a colleague it is not for (the gate and session wiring are page-start.js's), and
 * which view is on screen — the kind of colleague chosen in "What it means if you…" and the proposal whose weeks are
 * drawn. Every word of HTML is `newlink-render.js`; every figure the generated `newlink-data.js`
 * (docs/links-26/tooling/newlink-data.mjs) or the guide's own (`newlink-guide.js`, held to the same rotas); every decision — the design chosen, the start, the audience — `newlink-config.js`. The
 * proposals read offline once opened; the page still signs in (and reads the password status) and records usage, timing
 * and errors as every page does. Only the pack's files need a connection, opening in the app's PDF viewer
 * (pdf-viewer.js).
 *
 * ── WHY THE PAGE EXISTS ────────────────────────────────────────────────────────────────────────
 *
 * A slide deck shown once cannot answer "what does it mean for ME?" a week later. The page was built to compare three
 * proposals; the vote chose Balanced V6 (newlink-config.js → CHOSEN), so it is now the guide to that one: when it starts
 * and what it is, its 26 weeks, what changes from today — better, harder and the same — and then, for the way each
 * colleague works, today's figures beside the new link's. What sets the three apart, and the other two's weeks and files,
 * are kept whole in one folded card.
 *
 * ── WHO IT IS FOR ──────────────────────────────────────────────────────────────────────────────
 *
 * Every colleague on a normal CEA contract and the managers (owner decision), with the admin and the named previewers
 * (CONFIG.NEWLINK_PREVIEW) (auth-policy.js `newlink`, nav-destinations.js
 * `newlinkAudienceOnly`, both through `canOpenNewlink`). The sign-in is the ordinary front door,
 * not a protection — the proposals are public files — and the retired station PIN never read this page (owner decision:
 * signed-in only).
 *
 * ── AND WHO IT IS NOT FOR IS TOLD, NOT SENT AWAY ────────────────────────────────────────────────
 *
 * A link travels in group chats, so colleagues it is not for open it: a bilingual contract (keeps its own links —
 * owner decision), a CES, a Dispatcher. A silent jump to the Calendar tells them nothing, so the sign-in card says
 * what the page is and who it is for (`ABOUT`, as Admin, Pay and Trains do), and a signed-in colleague outside the
 * audience gets the page's chrome round one card saying the same, with the way back (`showNotForYou`, role-card.js).
 * Those are the only words not from newlink-render.js: they belong to the gate.
 */

import { SHARED_SCREEN } from './login-core.js';
import { teamMembers, isOtherStaff } from './roster-data.js';
import { formatISO } from './date-format.js';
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
import { PROPOSALS } from './link-designer-proposals.js';
import { COLUMNS, DIFFERS, DIFFER_RULE, PERSONAS as ALL_PERSONAS, NOTES, PACK } from './newlink-data.js';
import { CHANGES, TODAY_TIMES, guidePersonas, newShiftTimes } from './newlink-guide.js';
import { STARTS, TIMETABLE_STARTS, PACK_BASE, FOR_WHOM, chosenProposal, pageLine } from './newlink-config.js';
import { renderStatus, renderList, renderChanges, renderDiffers, renderWeeks, renderPersonas, renderPersonaChips,
    renderAllWeeks, renderWeeksKey, renderWeeksTabs, renderPack, designName, glanceFile, personaStatus, weeksStatus, weeksTitle,
    linkStarted, renderDays, renderSheetNote, FOR_ALL_THREE } from './newlink-render.js';

/**
 * The proposal chosen as the new link. IT LEADS (owner decision: "Winner leads"): every card but one is about it. The
 * other two stay, A to Z as they were, as the record of what was shortlisted.
 */
const WINNER = chosenProposal();
/** The other two that were shortlisted: the record, in its own folded card. */
const OTHERS = PROPOSALS.filter(p => p !== WINNER);
/** The six ways of working, today against the new link (newlink-guide.js). */
const PERSONAS = guidePersonas(ALL_PERSONAS, COLUMNS, designName(WINNER));
/** The figures' two columns. */
const GUIDE_COLUMNS = Object.freeze(['Today', designName(WINNER)]);

/** The collapsible cards, by the id prefix their header, body and chevron share. */
const CARDS = ['nlWeeks', 'nlCommon', 'nlMeans', 'nlPack', 'nlDiffer', 'nlHow'];

/**
 * What the page is and who it is for — on the sign-in card (login-overlay.js → `about`) and on the card a colleague
 * outside the audience sees, so the two "not for you" answers read as one door (the Pay Calculator's arrangement). The first line follows the vote
 * (newlink-config.js → pageLine), so the second says "the page" rather than "they", which would have nothing to point
 * back to. The audience is auth-policy.js `newlinkAudience`; the bilingual exclusion an owner decision (newlink-config.js →
 * AUDIENCE). It names nobody as deciding anything (newlink-config.js → WHO IS IN
 * CHARGE).
 */
const ABOUT = Object.freeze({ lines: Object.freeze([pageLine(), ...FOR_WHOM]) });

/** Coordinator body, invoked by newlink-boot.js. Exported so a test can import without running. */
export function init() {
    // THE NEW DESIGN IS THIS PAGE'S OWN (docs/SATIN_ONLY_PLAN.md 2.3): its markup carries the body classes and the head,
    // newlink.css its rules, and the way to the Links Selector leads with that page's tile as drawn (newlink-render.js).
    // What every page shares is still started by satin-dress-cards.js until the shared layer moves (step 10); where
    // satin-boot.js (which satin-early.js adds) has already started it, this call does nothing.
    // The head's line follows the vote (newlink-config.js → pageLine): the markup holds today's, and this writes it from
    // the page's own words, so a page served another choice (a test's) says so too. Its last two words held together.
    const line = document.querySelector('main > .sp-page-head .sp-door-line');
    if (line) line.textContent = ABOUT.lines[0].replace(/ (\S+)$/, '\u00a0$1');
    import('./satin-dress-cards.js').then(m => m.startSatinPage('newlink')).catch(err => console.error('[satin] could not start:', err));

    registerServiceWorker();   // BEFORE the sign-in gate, as Operations/Trains: a signed-out view must still take an update
    // Tear down a lingering privileged Firebase identity whose local session has expired.
    reconcileExpiredIdentity().catch(() => {});   // it handles and logs its own failures; this only keeps an unexpected one from going unhandled

    // The shared start-up (page-start.js), decided from the LOCAL session as Operations does — the auth store is often
    // still initialising, and a role-gated page must not treat "pending" as "allowed". A colleague it is not for gets
    // the chrome round a card saying so, never a silent jump: the pill is not offered to them, but a shared link still
    // brings them here, so the refusal keeps the session (a real view, signed in, guarded, counted). The lost-session
    // card carries this page's `about` and the shared-screen line every sign-in card carries.
    startPage({ page: 'newlink', label: 'New CEA Link', about: { ...ABOUT, footnote: SHARED_SCREEN }, refusalKeepsSession: true,
        run: (member) => start(member, true),
        refuse: (_decision, { member }) => start(/** @type {string} */ (member), false) });
}

/**
 * The page, for a signed-in member: the guide if the policy admits them, and otherwise who the page is for.
 * @param {string} member @param {boolean} admitted
 */
function start(member, admitted) {
    // The ways to the Links Selector, only for a reader it admits (auth-policy.js → canOpenSelector): this page's audience.
    calendarLinks = navGatesFor(member).canOpenSelector;
    /** @type {(() => void)|null} */
    let openAboutLightbox = null;
    initNavPanel({
        authReady: sessionReady,
        currentPage: 'newlink',
        memberName: member,
        ...navGatesFor(member),   // the pill gates (auth-policy.js), as on every page — spread here, as page-contract-parity reads it
        onLogoClick: () => openAboutLightbox?.(),
        onSignOut: () => signOutAndLeave({ to: './' }),
    });
    // initAboutLightbox returns `{ open, close }`, not a function: taking the object whole makes the drawer's logo throw
    // instead of opening About.
    openAboutLightbox = initAboutLightbox({ appLabel: 'Marylebone Roster — New CEA Link', getUserName: () => member })?.open ?? null;
    wireHeaderLogo();   // the header logo goes back to the calendar (about-lightbox.js — the one wiring)
    // The cards' ? panels, and the panel the drawer's "Glossary" opens — for a refused visitor too, whose
    // drawer has the row. A ? on a card hidden from them is never pressed.
    initTipsLightbox(CARD_TIPS);
    if (!admitted) {
        showNotForYou(member);
        markPageReady();
        // No guide follows, so nothing will read the sign-in timer: drop it, or the next page opened within two minutes
        // would count this visit as its sign-in time (as Pay's refusal does).
        clearLoginStart();
        // Counted as the Pay Calculator counts its refusal — by the start-up's session step; not timed, as nothing loads.
        return;
    }
    // The titles first, then the cards: a card's open/close control takes its spoken name from its title as it is wired
    // (card-collapse.js), so wired first it said "Toggle The weeks" beside "The 26 weeks".
    renderStatic();
    const cards = Object.fromEntries(CARDS.map(id => [id, initCardCollapse(`${id}ToggleHeader`, `${id}Body`, `${id}Chevron`)]));
    wireChoices(cards);
    wirePack();
    markPageReady();
    // The status speaks of TODAY — which dates have come — and an installed app is not reloaded when it is reopened:
    // iOS keeps it resident for days. So it is drawn again whenever the page comes back…
    onReturnToPage(0, drawStatus);
    // …and on a page LEFT OPEN past midnight (a station computer), as the Links Selector's month is
    // (links-selector-app.js → armMidnight): one second past it, so the date has turned; re-aimed each night, and the
    // return above covers a timer a backgrounded tab held back. `drawStatus` does nothing on the same day.
    const armMidnight = () => {
        const n = new Date();
        const next = new Date(n.getFullYear(), n.getMonth(), n.getDate() + 1, 0, 0, 1);
        setTimeout(() => { drawStatus(); armMidnight(); }, Math.max(1000, next.getTime() - n.getTime()));
    };
    armMidnight();
    // The error reporter, the usage and latency counts and the forced set-password step are the start-up's.
}

/**
 * The page for a signed-in colleague it is not for: one card in place of the guide — what the page is and who it is
 * for, in the sign-in card's box and words (`ABOUT`), and the way back to their roster. Header, drawer and Sign out are
 * wired by `start`.
 * @param {string} member  the signed-in name
 */
function showNotForYou(member) {
    // The app's one refusal card (role-card.js). The reason fits the reader: an Other Staff login has no contract to speak
    // of, and Admin refuses it too.
    const row = teamMembers.find(m => m.name === member);
    const other = !!row && isOtherStaff(row);
    // The page's head stays (the card hides it, the end of shared-cards.css): the sheet's top padding is set by whether
    // the head is there, so without it the card draws 4px lower.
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
 * Everything that does not depend on a choice: the status, the lists, the pack, the notes. NO PREVIEW BANNER (owner
 * decision): previewers see exactly what colleagues will;
 * who it reaches is newlink-config.js → AUDIENCE, held to the roster by its test.
 */
function renderStatic() {
    drawStatus();
    // The design's name from the one setting (newlink-config.js → CHOSEN); newlink.html's copy is the first paint.
    setText('nlStatusTitle', `The new link: ${designName(WINNER)}`);
    setHTML('nlCommonList', renderChanges(CHANGES, newShiftTimes(WINNER, TODAY_TIMES)));
    setHTML('nlDifferList', renderDiffers({ differs: DIFFERS, rule: DIFFER_RULE, glance: glanceFile(PACK), base: PACK_BASE }));
    setText('nlWeeksTitle', weeksTitle([WINNER]));
    setHTML('nlWeeksKey', renderWeeksKey([WINNER]));
    setHTML('nlDaysBar', renderDays());
    setHTML('nlSheetNote', renderSheetNote());
    // The new link's own files, and the rules; the other two's with the record. The one-page comparison is offered there too.
    const own = designName(WINNER);
    setHTML('nlPackList', renderPack(PACK.filter(f => f.design === own || (!f.design && f !== glanceFile(PACK))), PACK_BASE));
    setHTML('nlOtherPack', renderPack(PACK.filter(f => f.design && f.design !== own), PACK_BASE));
    // The note on green marks explains the three-way figures, which this page no longer draws.
    setHTML('nlHowList', renderList(NOTES.filter(n => !n.startsWith('Bold green'))));
}

/**
 * The pack's files open in the app's PDF viewer on this page (pdf-viewer.js; why: pdf-viewer-core.js's header), from
 * the guide's list and the record's (the comparison, and the other two's own). One listener per list, so a redraw keeps
 * working. A modified click is left alone: the link is still real, and the browser gives a tab.
 */
function wirePack() {
    const viewer = initPdfViewer();
    if (!viewer) return;
    for (const list of ['nlDifferList', 'nlPackList', 'nlOtherPack'].map(id => document.getElementById(id))) {
        list?.addEventListener('click', (e) => {
            if (!isPlainClick(e)) return;
            const link = /** @type {HTMLAnchorElement|null} */ (/** @type {Element} */ (e.target).closest('a.nl-file'));
            const file = link && PACK.find(f => f.path === link.dataset.file);
            if (!link || !file) return;
            e.preventDefault();
            viewer.open({ url: link.href, title: file.label, kicker: file.design ?? FOR_ALL_THREE, pages: file.pages });
        });
    }
}

/** Whether this reader is offered the ways to the Links Selector (set by `start`, read by every redraw). */
let calendarLinks = false;

/** The address word the Links Selector sends a proposal's sheet code in (links-selector-app.js → NEWLINK_WEEKS; the two
 *  are held to one word by links-selector-core.test.mjs). */
const WEEKS_PARAM = 'weeks';

/** The day the status card was last drawn for. @type {string} */
let statusDay = '';
/** Whether the new link had started when the weeks were last worded (`linkStarted`). @type {boolean} */
let weeksStarted = false;
/** Draws the weeks again — set by `wireChoices`, so the day turning can re-word their flags. @type {(() => void)|null} */
let redrawWeeks = null;

/**
 * The status card, for today — redrawn only when the day has moved.
 */
function drawStatus() {
    const today = formatISO(new Date());
    if (today === statusDay) return;
    statusDay = today;
    setHTML('nlStatus', renderStatus({ chosen: WINNER, starts: STARTS, timetable: TIMETABLE_STARTS, today }));
    // THE WEEKS SAY "NOT YOUR ROSTER YET" ONLY WHILE IT IS TRUE: from the month after the start (as the card's "started"),
    // the new link's flag stops saying it. Redrawn only when that turns, so a return on another day
    // leaves the weeks, and a focused tab, as they were.
    const started = linkStarted(STARTS, today);
    if (started !== weeksStarted) { weeksStarted = started; redrawWeeks?.(); }
}

/**
 * The two choices on the page — a kind of colleague, and a proposal's weeks — and what each redraws.
 * @param {Record<string, { setOpen: (open: boolean) => void }>} cards  the collapsible cards, by id prefix
 */
function wireChoices(cards) {
    /** @type {string|null} */ let persona = null;
    // ARRIVING FROM THE LINKS SELECTOR (`?weeks=` and a proposal's sheet code, links-selector-app.js): that proposal's weeks,
    // shown and scrolled to. A code that names no proposal is ignored — the page opens as it always does.
    const asked = PROPOSALS.find(p => p.code === new URLSearchParams(location.search).get(WEEKS_PARAM)) ?? null;
    let design = (asked && asked !== WINNER ? asked : OTHERS[0]).id;

    const drawPersonas = () => {
        setHTML('nlPersonaChips', renderPersonaChips(PERSONAS, persona));
        setHTML('nlPersonaPanel', renderPersonas(PERSONAS, GUIDE_COLUMNS, persona));
    };
    const drawWeeks = () => {
        setHTML('nlWeeksPanel', `<div class="nl-weeks-one is-chosen" data-weeks="${WINNER.id}" tabindex="-1">${renderWeeks(WINNER, { calendar: calendarLinks, winner: WINNER.id, started: weeksStarted, halves: true })}</div>`);
        setHTML('nlWeeksTabs', renderWeeksTabs(OTHERS, design));
        setHTML('nlOtherWeeks', renderAllWeeks(OTHERS, design, { winner: WINNER.id }));
    };
    redrawWeeks = drawWeeks;
    drawPersonas();
    drawWeeks();
    followStuckTabs();
    followDays();

    // Delegated, and the pressed chip keeps focus across the redraw (put back on the rebuilt copy, not dropped to
    // <body>). What changed is said in ONE line (a polite live region) — never by making the panel live, which would
    // read a whole table aloud on every press.
    el('nlPersonaChips')?.addEventListener('click', (e) => {
        const b = /** @type {HTMLElement|null} */ (/** @type {HTMLElement} */ (e.target).closest('[data-persona]'));
        if (!b) return;
        const id = /** @type {string} */ (b.dataset.persona);
        persona = persona === id ? null : id;   // pressing the chosen one again goes back to the six short answers
        drawPersonas();
        /** @type {HTMLElement|null} */ (el('nlPersonaChips')?.querySelector(`[data-persona="${id}"]`) ?? null)?.focus();
        setText('nlPersonaStatus', personaStatus(PERSONAS, persona));
    });
    // "Back to the six short answers", at the foot of a chosen answer: focus returns to the tile that was chosen, so the
    // reader lands on the tiles, above the six answers they asked for.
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
    /** The shown proposal's tab — or, on a wide screen, where the two stand side by side with no tabs, its weeks. */
    const focusChosenWeeks = () => {
        const tab = /** @type {HTMLElement|null} */ (el('nlWeeksTabs')?.querySelector(`[data-design="${design}"]`) ?? null);
        const target = tab && tab.getClientRects().length ? tab : /** @type {HTMLElement|null} */ (el('nlOtherWeeks')?.querySelector('.nl-weeks-one.is-chosen') ?? null);
        target?.focus({ preventScroll: true });
    };
    el('nlWeeksTabs')?.addEventListener('click', (e) => {
        const b = /** @type {HTMLElement|null} */ (/** @type {HTMLElement} */ (e.target).closest('[data-design]'));
        if (!b || b.dataset.design === design) return;
        showWeeks(/** @type {string} */ (b.dataset.design));
        focusChosenWeeks();   // the tabs are redrawn: back onto the new copy of the one pressed
    });
    if (asked) {
        // The new link's own weeks are in the open card near the top; one of the other two's are in the record, which opens.
        const own = asked === WINNER;
        cards[own ? 'nlWeeks' : 'nlDiffer']?.setOpen(true);
        setText('nlWeeksStatus', weeksStatus(asked));
        // After the first paint, so the scroll lands where the cards above have finished drawing; at once, not smoothly — a
        // page that glides down by itself on arrival reads as something going wrong.
        requestAnimationFrame(() => {
            el(own ? 'nlWeeksCard' : 'nlTheirWeeks')?.scrollIntoView({ block: 'start' });
            if (own) /** @type {HTMLElement|null} */ (el('nlWeeksPanel')?.querySelector('.nl-weeks-one') ?? null)?.focus({ preventScroll: true });
            else focusChosenWeeks();
        });
    }
}

/**
 * The days of the week under the stuck tabs (newlink-render.js → renderWeeksTabs). Once the grid's own headings scroll
 * under the tabs the row shows, each day laid over its column as the browser drew it — so it lines up at any text size
 * and follows a sideways-scrolled grid. Read on a frame from scroll and resize; nothing stores a position, so a redraw
 * cannot leave it stale.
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
    // the grid's own sideways scroll (large text): a scroll event does not bubble, so it is caught on the way down
    el('nlOtherWeeks')?.addEventListener('scroll', queue, { passive: true, capture: true });
    el('nlWeeksTabs')?.addEventListener('click', queue);
}

/**
 * The days of the week, following the reader down the new link's 26 rows: a bar of no height that sticks at the top of
 * the card and shows its days once the grid's own headings have scrolled away, each over its column as the browser drew
 * it. Not where the two halves stand side by side (newlink.css hides it): there the headings stay in view.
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
