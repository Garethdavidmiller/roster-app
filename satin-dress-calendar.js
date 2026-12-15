// @ts-check
/**
 * satin-dress-calendar.js — THE SATIN CALENDAR (owner, 7 Dec 2026; on by default since 10 Dec 2026). Loaded by calendar-app.js
 * unless satin-flag.js says this device has turned the design off; a device that has turned it off never imports it,
 * so its page is today's, exactly.
 *
 * Owns: the body classes that switch Satin's rules on (index-satin.css, a part of index.css, and the end of shared-cards.css for
 * the menu and the pop-ups — inert until then) and the moves the design makes to the Calendar's own elements (the
 * menu, pop-ups and sign-in cards are satin-common.js's; the design itself: design/satin/SATIN_DESIGN_LANGUAGE.md).
 *
 * THE RULE THAT KEEPS IT SAFE: it MOVES and ANNOTATES the Calendar's real elements, never replaces or re-implements
 * them. The five buttons that go to the bar, the month arrows and the name picker are the same elements with the same
 * handlers, ids and labels, so every key, swipe and test that finds them by id still does. It adds words nobody
 * reads aloud (each addition is `aria-hidden`), and it writes no data.
 *
 * THE MONTH IS REDRAWN ON EVERY CHANGE (calendar-app.js → renderCalendar empties `#calendarDisplay`), and a swipe
 * builds the months either side. So a MutationObserver re-dresses whatever the Calendar draws, before it is painted
 * (satin-common.js → watch):
 *   · every month panel gets Satin's heading — the arrows either side of the month, the name and the weeks beneath —
 *     and its cells the Satin layout (the word on one line, the times beneath, the emoji in the corner);
 *   · only the panel ON SCREEN gets the real arrows and the real name picker; a panel waiting either side of a swipe
 *     gets inert copies, so it slides in looking right;
 *   · putting the real arrows back runs `updateNavButtonState` again: the Calendar sets their first/last-month state
 *     in the same step that redraws the month, while they are, for that moment, out of the page;
 *   · a control that had the keyboard's focus when the month was redrawn has it given back.
 *
 * ── IT IMPORTS NOTHING OF THE CALENDAR'S AT START (the speed audit, 10 Dec 2026) ─────────────────────────────
 *
 * satin-boot-calendar.js starts this before calendar-app.js has run, so the month is drawn into a page already dressed.
 * That only works if this module can RUN before the Calendar's own: a static import of calendar-month-nav.js brought
 * roster-data.js and the Calendar's state with it, and the dress could not start until the Calendar's largest
 * modules had loaded — on a phone it dressed the month at 1.5s, after the page had drawn it at 1.3s, and the month
 * and its header jumped (a layout shift of 0.48 on every return visit). `updateNavButtonState` is wanted only after
 * the arrows are moved, by which time the Calendar has loaded it, so it is asked for then.
 */
import { el, hide, watch, dressShared, dressMonthPanels, dressCells, railWhenWide, daySheetKind, startPrintMast } from './satin-common.js';

const BODY_CLASSES = ['satinpage', 'spbar', 'spsub', 'satinteam', 'satinday', 'satinal', 'satinnav', 'satinonwith'];
/** The five buttons the bar holds, Today first (owner: "could just be a pin like now"). */
const BAR_IDS = ['todayBtn', 'teamViewBtn', 'alBtn', 'adminBtn', 'payBtn'];

/** @type {HTMLElement|null} */ let realPrev = null;
/** @type {HTMLElement|null} */ let realNext = null;
/** @type {HTMLElement|null} */ let realName = null;
/** The last element that had the keyboard's focus. @type {{ el: Element|null }} */ const lastFocus = { el: null };

/**
 * Switch the Calendar to Satin. Safe to call more than once; only the first does anything.
 */
export function startSatinCalendar() {
    if (document.body.classList.contains('satinpage')) return;
    realPrev = document.getElementById('prevMonth');
    realNext = document.getElementById('nextMonth');
    realName = document.querySelector('#navRow .control-group--stacked');
    if (realPrev) realPrev.textContent = '‹';
    if (realNext) realNext.textContent = '›';
    document.body.classList.add(...BODY_CLASSES);
    document.body.dataset.satinPage = 'calendar';
    dressMasthead();
    buildBar();
    railWhenWide();
    startPrintMast();
    document.addEventListener('focusin', e => { lastFocus.el = /** @type {Element} */ (e.target); });
    watch(dressAll);
}

/** Every pass is idempotent: each step looks for its own mark and leaves a dressed thing alone. */
function dressAll() {
    dressMonths();
    dressTeamArrows();
    dressDaySheet();
    dressLeaveSheet();
    dressOnWith();
    dressShared();
}

/** The masthead: the app's name in two weights, the place in full white and the tool a step back. */
function dressMasthead() {
    const h1 = document.querySelector('.header h1');
    if (!h1 || h1.querySelector('.sp-brand')) return;
    const icon = h1.querySelector('img');
    const brand = el('span', 'sp-brand');
    brand.innerHTML = '<span class="sp-name"><span class="sp-w1">Marylebone</span> <span class="sp-w2">Roster</span></span>';
    h1.replaceChildren(...(icon ? [icon] : []), brand);
}

/** The bar along the foot: the Calendar's own five buttons, moved with their handlers. */
function buildBar() {
    const bar = el('nav', 'sp-bar');
    bar.setAttribute('aria-label', 'Calendar actions');
    for (const id of BAR_IDS) {
        const b = document.getElementById(id);
        if (b) bar.append(b);
    }
    document.body.append(bar);
}

/** Each month panel's heading in Satin's shape, the real arrows and name in the panel on screen, and its cells. */
function dressMonths() {
    dressMonthPanels({ prev: realPrev, next: realNext, name: realName, lastFocus,
        afterMove: () => { import('./calendar-month-nav.js').then(m => m.updateNavButtonState()).catch(err => console.error('[satin] the month arrows\' state:', err)); } });
    dressCells(document.getElementById('calendarDisplay'));
    // The stored copy a returning member sees first (#calendarSnapshot): its cells too (dressMonthPanels says why).
    const copy = document.getElementById('calendarSnapshot');
    dressCells(copy);
    nameTheCopy(copy);
}

/**
 * The stored copy's name, written into its inert copy of the name picker. The copy is drawn before the picker has its
 * names, so the picker's copy read "Choose your name" over the member's own month; the month's days carry whose it is.
 * @param {HTMLElement|null} copy `#calendarSnapshot`
 */
function nameTheCopy(copy) {
    const who = copy?.querySelector('.calendar-day[data-detail-who]')?.getAttribute('data-detail-who');
    if (!copy || !who) return;
    for (const face of copy.querySelectorAll('.sp-ghost[data-slot="name"] :is(.fieldpick-face, .fieldpick-sizer)')) {
        if (face.textContent !== who) face.textContent = who;
    }
}

/** Team Week View's arrows: the month's ‹ ›. */
function dressTeamArrows() {
    for (const [id, ch] of [['tvPrevWeek', '‹'], ['tvNextWeek', '›']]) {
        const b = document.getElementById(id);
        if (b && b.textContent !== ch) b.textContent = ch;
    }
}

/** The day sheet: the tapped day's kind (`daySheetKind`), today and a change marked; each action its tile. */
function dressDaySheet() {
    const sheet = document.getElementById('dayDetailContent');
    if (!sheet) return;
    const open = document.querySelector('.calendar-day.dd-open-day');
    const kind = daySheetKind(open, document.getElementById('dayDetailShiftWords')?.textContent ?? '');
    if (sheet.dataset.kind !== kind) sheet.dataset.kind = kind;
    sheet.toggleAttribute('data-today', !!open?.classList.contains('today'));
    const change = document.getElementById('dayDetailChange');
    sheet.toggleAttribute('data-changed', !!change && !change.hidden);
    for (const chip of document.querySelectorAll('#dayDetailExtras .ddm-chip')) {
        if (/Today/.test(chip.textContent ?? '') && !chip.classList.contains('sp-now')) chip.classList.add('sp-now');
    }
    for (const [id, e] of [['dayDetailPayBtn', '💷'], ['dayDetailLeaveBtn', '🏖️']]) {
        const btn = document.getElementById(id);
        if (btn && !btn.querySelector('.sp-tile')) btn.prepend(hide(el('span', 'sp-tile', e)));
    }
}

/** The leave sheet: each action led by its page's tile. */
function dressLeaveSheet() {
    for (const a of document.querySelectorAll('#alLightboxContent .al-lb-link')) {
        if (a.querySelector('.sp-tile')) continue;
        const admin = /Record/.test(a.textContent ?? '');
        if (admin) a.classList.add('sp-admin');
        a.prepend(hide(el('span', 'sp-tile', admin ? '📝' : '🏖️')));
    }
}

/**
 * "Who's on with me": each role's count beside it — the colleagues CONFIRMED on with you, the list the role's heading
 * names (`aria-labelledby`). A colleague whose times are not recorded is listed under "Also working, times not
 * recorded" and is not counted (the Satin check, 11 Dec 2026): counted, "CEA 2" stood over "No confirmed overlap".
 */
function dressOnWith() {
    for (const g of document.querySelectorAll('.tv-onwith-group')) {
        const r = /** @type {HTMLElement|null} */ (g.querySelector('.tv-onwith-role'));
        if (!r) continue;
        const n = String(g.querySelectorAll('.tv-onwith-list[aria-labelledby] > .tv-onwith-row').length);
        if (n === '0') { if ('count' in r.dataset) delete r.dataset.count; }
        else if (r.dataset.count !== n) r.dataset.count = n;
    }
}

