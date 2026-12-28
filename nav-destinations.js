// @ts-check
/**
 * nav-destinations.js — WHERE the drawer can take you, as data: the page pills, the Latest documents, the Travel sites,
 * the Reference guides, the App Notices section colours, and the one rule for which pills a person sees.
 *
 * Data, and importing nothing, so the tests IMPORT the lists rather than parse source text. nav-panel.js renders these.
 *
 * ── THE PILL GATES ──
 * A pill a member may not open is FILTERED, not refused, and hiding one is never the boundary: each page guards itself
 * and the server refuses the rest. `PILL_GATES` names each flag a `NAV_PAGES` entry can carry and the gate it reads;
 * `visiblePills` is the one place the filter runs. The gates come from `navGatesFor` (`auth-policy.js`), and
 * `nav-gates.test.mjs` holds pill and page policy to the same answer for every member, in both directions.
 */

/**
 * Page destinations. The current page is NOT omitted — it renders as an inert `aria-current` pill, so the row is the
 * same shape on every page and the drawer doubles as a map.
 * colorClass is the page's own colour (css-tokens.md → "A page is one colour and one emoji"); `label` is its emoji and
 * name, which its header and About badges repeat.
 * `name` — the full name where the pill's is short ("Pay"); the Operations reports and a guide's back arrow read it
 * (`pageName`).
 * `otherStaffHidden` — not drawn for an "Other Staff" login (owner decision), who is shown the Calendar and Settings;
 * auth-policy.js refuses the same pages. Its gate, `isNotOtherStaff`, is the one `initNavPanel` defaults to TRUE, so a
 * signed-out page, which passes no gates, keeps Admin and Pay.
 * @type {ReadonlyArray<{ id: string, label: string, name?: string, url: string, colorClass: string, adminOnly?: boolean, newlinkAudienceOnly?: boolean, selectorAudienceOnly?: boolean, otherStaffHidden?: boolean }>}
 */
export const NAV_PAGES = Object.freeze([
    { id: 'calendar',   label: '📅 Calendar',   url: './',      colorClass: 'nav-panel-pill--calendar'   },
    { id: 'admin',      label: '📝 Admin',       url: './admin.html',      colorClass: 'nav-panel-pill--admin',      otherStaffHidden: true },
    { id: 'paycalc',    label: '💷 Pay',         name: 'Pay Calculator', url: './paycalc.html',    colorClass: 'nav-panel-pill--pay',        otherStaffHidden: true },
    { id: 'operations', label: '🔧 Operations',   url: './operations.html', colorClass: 'nav-panel-pill--operations', adminOnly: true },
    // The guide to the new link. The gate and auth-policy.js's role move together (nav-gates.test.mjs).
    { id: 'newlink',    label: '🔁 New CEA Link', url: './newlink.html',    colorClass: 'nav-panel-pill--newlink',    newlinkAudienceOnly: true },
    // The new link as a calendar (owner decision), for the New link page's audience.
    { id: 'selector',   label: '🗓️ Links Selector', url: './links-selector.html', colorClass: 'nav-panel-pill--selector', selectorAudienceOnly: true },
    // SETTINGS IS A PAGE, SO IT IS A PILL (nav-panel.js's header has why). Last, so work pages come first.
    { id: 'settings',   label: '⚙️ Settings',      url: './settings.html',   colorClass: 'nav-panel-pill--settings'   },
].map(p => Object.freeze(p)));

/**
 * A page's name — its `name`, or its pill's words without the emoji.
 * @param {{ label: string, name?: string }} page
 * @returns {string}
 */
export function pageName(page) {
    return page.name ?? page.label.slice(page.label.indexOf(' ') + 1);
}

/**
 * The Latest section — flat, always open: the live workplace documents, in menu order. The Huddle's row is a link
 * to its viewer; the other two are buttons that open the latest issue. The Newsletter's row is drawn `hidden`
 * unless its latest issue is under six weeks old (newsletter-recency.js, owner decision).
 * `body` is what the drawer's info panel, and the Calendar's viewer, say when there is no document. THE ONE LIST of the
 * documents: the viewer, the Usage counts and the open times take a document's name, emoji and words from here by `id`.
 * @typedef {{ id: 'huddle'|'circular'|'newsletter', icon: string, label: string, url?: string, body: string }} NavDocument
 */
export const NAV_INFORMATION = Object.freeze(/** @type {NavDocument[]} */ ([
    // A link to the Calendar's viewer, which reads a Huddle the app converted; a FILE Huddle (a PDF) opens in one tap
    // (nav-panel.js → `huddleOpensAsFile`).
    { id: 'huddle',     icon: '📋', label: 'Daily Huddle',           url: './#huddle', body: 'No Daily Huddle has been uploaded yet — each day’s usually arrives the evening before.' },
    // Each document by its whole name, as the in-app viewer says it.
    { id: 'circular',   icon: '📰', label: 'Weekly Retail Circular', body: 'No Weekly Retail Circular has been uploaded yet — a new one usually arrives on a Friday.' },
    { id: 'newsletter', icon: '🗞️', label: 'Marylebone Newsletter',  body: 'No Marylebone Newsletter has been uploaded yet.' },
]).map(l => Object.freeze(l)));

/**
 * Travel — six websites that show the railway, and the Tube, as they are running NOW (owner). They replaced the Trains
 * page (DECISIONS.md → "The Trains page retired"): they see engineering work, cancellations and today's platforms. Each
 * opens in a NEW TAB, so the member comes back to the app with Done or Back.
 *
 * Disruptions is NATIONAL RAIL's list, not Chiltern's: Chiltern's lists its own trains alone, and a passenger at
 * Marylebone asks about every operator's (owner: use Chiltern's only if it covered the others). In order: what is wrong
 * today, then planning, then the trial.
 *
 * Labels are in TITLE CASE, like every other title in the drawer (owner); `sub` says what the site answers. `openId` is
 * the anonymous open counter, the same contract as a guide's (below). The ids keep their `train-` prefix: a counted
 * month's keys never change. Every `url` is https.
 * @type {ReadonlyArray<{ icon: string, label: string, sub: string, url: string, openId: string }>}
 */
export const NAV_TRAVEL_SITES = Object.freeze([
    { icon: '🚉', label: 'Marylebone Board', sub: 'What passengers see, live',  url: 'https://www.nationalrail.co.uk/live-trains/departures/myb/',             openId: 'train-board'   },
    { icon: '🔎', label: 'Realtime Trains',  sub: 'Platforms, delays and why',  url: 'https://www.realtimetrains.co.uk/search/simple/gb-nr:MYB',              openId: 'train-rtt'     },
    { icon: '🚧', label: 'Disruptions',      sub: 'Delays and works, all lines',      url: 'https://www.nationalrail.co.uk/disruptions/',                       openId: 'train-disruptions' },
    { icon: '🚇', label: 'TfL Line Status',  sub: 'Is each Tube line running?', url: 'https://tfl.gov.uk/tube-dlr-overground/status/',                        openId: 'train-tfl'     },
    { icon: '🧭', label: 'Journey Planner',  sub: 'Any route, any day',         url: 'https://www.nationalrail.co.uk/journey-planner/',                       openId: 'train-planner' },
    // On trial (owner): a hobbyist site, last in the list so it is the easy one to drop.
    { icon: '📡', label: 'Signal Map',       sub: 'Trains on their way in',     url: 'https://www.opentraintimes.com/maps/signalling/me_1#T_MARYLBN',         openId: 'train-signals' },
].map(l => Object.freeze(l)));

/**
 * Reference — the collapsible submenu of static guides. Adding a guide = one entry here, with an `openId`, and that id
 * in the `firestore.rules` analytics allowlist and in `OPEN_META` (operations-reports.js);
 * firestore-contract-parity.test.mjs checks all three.
 *
 * `openId` is the anonymous open-counter id, stamped on the link as `data-open-id`. Never infer it from the href: a
 * filename is not a stable key (`'./paycalc-guide.html'.includes('guide.html')` filed Pay guide opens under the Staff
 * Guide).
 *
 * EVERY GUIDE CARRIES ONE LINE SAYING WHAT IT ANSWERS (`sub`), in the reader's words: a bare title names a subject you
 * must ALREADY KNOW to pick, and search cannot rescue it (CLAUDE.md → "Plain English that TEACHES"). ONE LINE as drawn:
 * about 30 characters, or a guide takes two on a computer, where the menu's text is larger, and the list loses its last
 * rows. The guide's own head says the same words (guide-door-parity.test.mjs).
 * @type {ReadonlyArray<{ icon: string, label: string, sub: string, url: string, openId: string }>}
 */
export const NAV_GUIDES = Object.freeze([
    // Never "booking" leave: the app records leave already agreed; it books nothing.
    { icon: '📘', label: 'Staff & Admin Guide',  sub: 'The app, leave and absence', url: './staff-guide.html',    openId: 'guide-staff'    },
    { icon: '💷', label: 'Pay Calculator Guide', sub: 'Take-home pay and payslips', url: './paycalc-guide.html',  openId: 'guide-paycalc'  },
    { icon: '🎫', label: 'Railcard Guide',       sub: 'The discount each card gives', url: './railcard-guide.html', openId: 'guide-railcard' },
    { icon: '🗺️', label: 'Rangers & Rovers Guide', sub: 'Area tickets at the gateline', url: './rangers-guide.html',  openId: 'guide-rangers'  },
    { icon: '🇪🇺', label: 'FIP Travel Guide',     sub: 'Free or cheaper rail in Europe', url: './fip-guide.html',      openId: 'guide-fip'      },
].map(g => Object.freeze(g)));

/**
 * One entry per section a notice can archive under, or its App Notices chip falls back to grey; `notice-words.test.mjs`
 * holds each to an entry here and a `.notices-item-section--<mod>` colour in shared-cards.css. Sections of removed
 * pages stay, because a device keeps the notices it archived from them. `History` has no page: the station's own history (📜).
 * @type {Readonly<Record<string, string>>}
 */
export const SECTION_MODS = Object.freeze({ Pay: 'pay', 'Link Designer': 'links', Links: 'links', Settings: 'settings', Operations: 'ops', Admin: 'admin', Calendar: 'calendar', Trains: 'trains', 'New CEA Link': 'newlink', 'New link': 'newlink', 'Links Selector': 'selector', History: 'history' });

/**
 * Each flag a `NAV_PAGES` entry may carry, and the gate that must be true for the pill to be drawn. A new gate is one
 * entry here and one in `navGatesFor`.
 * @type {Readonly<Record<'adminOnly'|'newlinkAudienceOnly'|'selectorAudienceOnly'|'otherStaffHidden', 'isAdmin'|'canOpenNewlink'|'canOpenSelector'|'isNotOtherStaff'>>}
 */
export const PILL_GATES = Object.freeze({
    adminOnly:            'isAdmin',
    newlinkAudienceOnly:  'canOpenNewlink',
    selectorAudienceOnly: 'canOpenSelector',
    otherStaffHidden:     'isNotOtherStaff',
});

/** @typedef {{ isAdmin?: boolean, canOpenNewlink?: boolean, canOpenSelector?: boolean, isNotOtherStaff?: boolean }} NavGates */

/**
 * The pills a person sees, in menu order, each marked `current` when it is the page they are on. No gate = false. PURE.
 * @template {{ id: string }} P
 * @param {ReadonlyArray<P>} pages
 * @param {NavGates} gates
 * @param {string} [currentPage]
 * @returns {Array<P & { current: boolean }>}
 */
export function visiblePills(pages, gates, currentPage) {
    const g = /** @type {Record<string, boolean|undefined>} */ (gates || {});
    return pages
        .filter(p => Object.entries(PILL_GATES).every(([flag, gate]) => !(/** @type {any} */ (p))[flag] || !!g[gate]))
        .map(p => ({ ...p, current: p.id === currentPage }));
}
