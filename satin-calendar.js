// @ts-check
/**
 * satin-calendar.js — THE SATIN CALENDAR, for the admin's test of the new design (owner, 7 Dec 2026). Loaded by
 * calendar-app.js ONLY when satin-flag.js says the admin has the switch on, on this device, and it is a phone; nobody
 * else's Calendar imports it, so everyone else's page is exactly as before.
 *
 * Owns: the body classes that switch Satin's rules on (index-satin.css, index-satin-overlays.css — parts of index.css,
 * inert until then) and the handful of moves the design makes to the page's own elements (the design itself:
 * experiments/livery/SATIN_DESIGN_LANGUAGE.md).
 *
 * THE RULE THAT KEEPS IT SAFE: it MOVES and ANNOTATES the Calendar's real elements, never replaces or re-implements
 * them. The five buttons that go to the bar, the month arrows and the name picker are the same elements with the same
 * handlers, ids and labels, so every key, swipe and test that finds them by id still does. It adds words nobody
 * reads aloud (each addition is `aria-hidden`), and it writes no data.
 *
 * THE MONTH IS REDRAWN ON EVERY CHANGE (calendar-app.js → renderCalendar empties `#calendarDisplay`), and a swipe
 * builds the months either side. So a MutationObserver re-dresses whatever the Calendar draws, once per frame:
 *   · every month panel gets Satin's heading — the arrows either side of the month, the name and the weeks beneath —
 *     and its cells the Satin layout (the word on one line, the times beneath, the emoji in the corner);
 *   · only the panel ON SCREEN gets the real arrows and the real name picker; a panel waiting either side of a swipe
 *     gets inert copies, so it slides in looking right;
 *   · putting the real arrows back runs `updateNavButtonState` again: the Calendar sets their first/last-month state
 *     in the same step that redraws the month, while they are, for that moment, out of the page;
 *   · a control that had the keyboard's focus when the month was redrawn has it given back.
 */
import { updateNavButtonState } from './calendar-month-nav.js';

const BODY_CLASSES = ['satinpage', 'spbar', 'spsub', 'satinteam', 'satinday', 'satinal', 'satinnav', 'satinonwith'];
/** The five buttons the bar holds, Today first (owner: "could just be a pin like now"). */
const BAR_IDS = ['todayBtn', 'teamViewBtn', 'alBtn', 'adminBtn', 'payBtn'];

/** @type {HTMLElement|null} */ let realPrev = null;
/** @type {HTMLElement|null} */ let realNext = null;
/** @type {HTMLElement|null} */ let realName = null;
/** @type {Element|null} */ let lastFocus = null;
let scheduled = false;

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
    dressMasthead();
    buildBar();
    document.addEventListener('focusin', e => { lastFocus = /** @type {Element} */ (e.target); });
    dressAll();
    new MutationObserver(schedule).observe(document.body, { childList: true, subtree: true, characterData: true });
}

/** Coalesce a burst of changes into one pass, before the next paint. */
function schedule() {
    if (scheduled) return;
    scheduled = true;
    requestAnimationFrame(() => { scheduled = false; dressAll(); });
}

/** Every pass is idempotent: each step looks for its own mark and leaves a dressed thing alone. */
function dressAll() {
    try {
        dressMonths();
        dressCells();
        dressTeamArrows();
        dressDaySheet();
        dressLeaveSheet();
        dressMenu();
        dressOnWith();
        dressNotices();
        dressPickers();
        dressViewers();
        dressLockCard();
    } catch (err) {
        console.error('[satin] dress failed:', err);
    }
}

/** @param {string} tag @param {string} cls @param {string} [text] */
function el(tag, cls, text) {
    const e = document.createElement(tag);
    e.className = cls;
    if (text !== undefined) e.textContent = text;
    return e;
}

/** @param {HTMLElement} e */
function hide(e) { e.setAttribute('aria-hidden', 'true'); return e; }

/** The masthead: the app's name in two weights, the place in full white and the tool a step back. */
function dressMasthead() {
    const h1 = document.querySelector('.header h1');
    if (!h1 || h1.querySelector('.sp-brand')) return;
    const icon = h1.querySelector('img');
    const brand = el('span', 'sp-brand');
    brand.innerHTML = '<span class="sp-name"><span class="sp-w1">Marylebone</span><span class="sp-w2">Roster</span></span>';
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

/** A copy of a control for a month waiting beside the screen: looks the same, does nothing, is never focused.
 *  @param {HTMLElement} real @param {string} slot */
function ghost(real, slot) {
    const g = /** @type {HTMLElement} */ (real.cloneNode(true));
    g.removeAttribute('id');
    for (const d of g.querySelectorAll('[id]')) d.removeAttribute('id');
    g.classList.add('sp-ghost');
    g.dataset.slot = slot;
    g.setAttribute('aria-hidden', 'true');
    g.setAttribute('inert', '');
    return g;
}

/** Each month panel's heading in Satin's shape, and the real controls in the panel on screen. */
function dressMonths() {
    const display = document.getElementById('calendarDisplay');
    if (!display) return;
    for (const c of display.querySelectorAll(':scope > .calendar-container')) {
        const h = c.querySelector(':scope > .calendar-header');
        if (!h || h.querySelector(':scope > .sp-title')) continue;
        const title = el('div', 'sp-title');
        const month = h.querySelector(':scope > .month-year'), weeks = h.querySelector(':scope > .week-info');
        if (month) title.append(month);
        const sub = el('div', 'sp-sub');
        sub.append(el('span', 'sp-name-slot'), hide(el('span', 'sp-dot', '·')));
        if (weeks) sub.append(weeks);
        title.append(sub);
        h.prepend(realPrev ? ghost(realPrev, 'prev') : el('span', 'sp-ghost'), title);
        title.after(realNext ? ghost(realNext, 'next') : el('span', 'sp-ghost'));
        if (realName) sub.querySelector('.sp-name-slot')?.replaceWith(ghost(realName, 'name'));
    }
    const live = /** @type {HTMLElement|null} */ (display.querySelector(':scope > .calendar-container:not(.carousel-panel)'));
    if (!live) return;
    let moved = false;
    for (const [slot, real] of /** @type {[string, HTMLElement|null][]} */ ([['prev', realPrev], ['next', realNext], ['name', realName]])) {
        const g = live.querySelector(`.sp-ghost[data-slot="${slot}"]`);
        if (real && g && !live.contains(real)) {
            // The real control takes its copy's place. It left a panel the Calendar has just discarded, so nothing
            // on screen loses it.
            g.replaceWith(real);
            moved = true;
        }
    }
    if (moved) {
        updateNavButtonState();
        const want = lastFocus;
        if (want && want.isConnected && (!document.activeElement || document.activeElement === document.body)
            && (want === realPrev || want === realNext || realName?.contains(want))) {
            /** @type {HTMLElement} */ (want).focus({ preventScroll: true });
        }
    }
}

/** The cells: the date and the emoji at the top, the word on one line, the times even beneath. */
function dressCells() {
    for (const c of document.querySelectorAll('#calendarDisplay .calendar-day:not(.other-month)')) {
        if (c.querySelector(':scope > .sf-body')) continue;
        const b = c.querySelector('.shift-badge');
        if (!b) continue;
        const [glyph, word] = [...b.querySelectorAll('span')].map(s => s.textContent ?? '');
        const body = hide(el('div', 'sf-body'));
        const t = c.querySelector('.shift-time')?.textContent?.replace(/\s/g, '') ?? '';
        if (/^\d\d:\d\d-\d\d:\d\d$/.test(t)) {
            const [s, e] = t.split('-');
            body.append(el('span', 'sf-kind', word), el('span', 'sf-start', s), el('span', 'sf-end', e));
        } else {
            body.append(el('span', 'sf-word', word));
        }
        if (!c.classList.contains('rest-day') && glyph) c.append(hide(el('span', 'sf-glyph', glyph)));
        /** @type {{ icon?: string, label?: string }[]} */
        let found = [];
        try { found = JSON.parse(/** @type {HTMLElement} */ (c).dataset.detailMarkers || '[]'); } catch { /* no markers */ }
        const marks = found.filter(m => m.label !== 'Today').map(m => m.icon ?? '').join('');
        if (marks) c.querySelector('.day-number')?.append(hide(el('span', 'sf-mark', marks)));
        c.append(body);
    }
}

/** Team Week View's arrows: the month's ‹ ›. */
function dressTeamArrows() {
    for (const [id, ch] of [['tvPrevWeek', '‹'], ['tvNextWeek', '›']]) {
        const b = document.getElementById(id);
        if (b && b.textContent !== ch) b.textContent = ch;
    }
}

/** The day sheet: the day's kind from the sheet's own words, today and a change marked; each action its tile. */
function dressDaySheet() {
    const sheet = document.getElementById('dayDetailContent');
    if (!sheet) return;
    const w = document.getElementById('dayDetailShiftWords')?.textContent ?? '';
    const kind = /Rest Day Working|RDW/i.test(w) ? 'rdw' : /Early/i.test(w) ? 'early' : /Late/i.test(w) ? 'late'
        : /Night/i.test(w) ? 'night' : /Spare/i.test(w) ? 'spare' : /leave/i.test(w) ? 'al' : /Absent/i.test(w) ? 'sick'
        : /Rest/i.test(w) ? 'rest' : 'other';
    if (sheet.dataset.kind !== kind) sheet.dataset.kind = kind;
    const open = document.querySelector('.calendar-day.dd-open-day');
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

/** The menu: each page's emoji on its own tile. */
function dressMenu() {
    for (const p of document.querySelectorAll('.nav-panel-pill')) {
        if (p.querySelector('.sp-ico')) continue;
        const t = (p.textContent ?? '').trim();
        const i = t.indexOf(' ');
        if (i < 1) continue;
        p.replaceChildren(hide(el('span', 'sp-ico', t.slice(0, i))), el('span', '', t.slice(i + 1)));
    }
}

/** "Who's on with me": each role's count beside it. */
function dressOnWith() {
    for (const g of document.querySelectorAll('.tv-onwith-group')) {
        const r = /** @type {HTMLElement|null} */ (g.querySelector('.tv-onwith-role'));
        const n = String(g.querySelectorAll('.tv-onwith-row').length);
        if (r && n !== '0' && r.dataset.count !== n) r.dataset.count = n;
    }
}

/** A notice's section as a page tile beside its title, its word leading the date; About's name in two weights. */
function dressNotices() {
    for (const head of document.querySelectorAll('.notice-head')) {
        const badge = head.querySelector('.notice-badge');
        if (!badge || head.querySelector('.sp-ptile')) continue;
        const [emoji, ...words] = (badge.textContent ?? '').trim().split(/\s+/);
        const page = (badge.className.match(/notice-badge--(\w+)/) || [])[1] || 'general';
        const tile = hide(el('span', 'sp-ptile', emoji));
        tile.dataset.page = page;
        head.prepend(tile);
        const date = head.querySelector('.notice-date');
        if (date) date.textContent = `${words.join(' ')} · ${(date.textContent ?? '').trim()}`;
    }
    const name = document.querySelector('#iconLightboxContent > .lightbox-app-name');
    if (name && !name.querySelector('.sp-w1')) name.innerHTML = '<span class="sp-w1">Marylebone</span> <span class="sp-w2">Roster</span>';
}

/** A list's group label carries its count. */
function dressPickers() {
    for (const g of document.querySelectorAll('.picker-group')) {
        const l = /** @type {HTMLElement|null} */ (g.querySelector('.picker-group-label'));
        const n = String(g.querySelectorAll('.picker-opt').length);
        if (l && l.dataset.count !== n) l.dataset.count = n;
    }
}

/** The document viewers: the document's emoji as a tile beside its title. */
function dressViewers() {
    const tile = (/** @type {string} */ glyph) => { const t = hide(el('span', 'sp-ptile', glyph)); t.dataset.page = 'doc'; return t; };
    const head = document.getElementById('huddleViewerHeader'), title = document.getElementById('huddleViewerTitle');
    const em = title?.querySelector('[aria-hidden="true"]');
    if (head && title && em) {
        head.querySelector(':scope > .sp-ptile')?.remove();
        head.prepend(tile((em.textContent ?? '').trim()));
        em.remove();
        title.textContent = (title.textContent ?? '').trim();
    }
    const dt = document.getElementById('docViewerTitle');
    if (dt && (dt.textContent ?? '').trim() && !dt.querySelector('.sp-ptile')) {
        const e2 = dt.querySelector('[aria-hidden="true"]');
        const glyph = (e2?.textContent ?? '').trim() || '📄';
        e2?.remove();
        dt.replaceChildren(tile(glyph), el('span', '', (dt.textContent ?? '').trim()));
    }
}

/** "Sign in again", when the session has gone: the door head every sign-in card has in Satin. */
function dressLockCard() {
    const card = document.querySelector('.cal-lock-card');
    if (!card || card.querySelector('.sp-door-head')) return;
    const head = el('div', 'sp-door-head');
    const tile = hide(el('span', 'sp-ptile', '📅'));
    tile.dataset.page = 'calendar';
    head.append(tile, el('h2', 'sp-door-title', 'Sign in'));
    const sub = card.querySelector('.login-subtitle');
    if (sub) head.append(sub);
    card.prepend(head);
}
