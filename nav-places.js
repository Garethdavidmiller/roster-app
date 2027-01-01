// @ts-check
/**
 * nav-places.js — WHERE THE MENU'S SEARCH CAN TAKE YOU, as data: every screen, card and pop-up a colleague may ask for,
 * by the app's own name for it, with the everyday words that also mean it.
 *
 * Data, and importing only the page list, so a test reads it as it is. `nav-search-match.js` matches it and
 * `nav-search.js` draws it. Loaded with the search, on the box's first focus, never at a page's start.
 *
 * ── RULES AN EDIT CAN BREAK ──
 * 1. **`title` is what the card itself says**, emoji included, or somebody lands on a card with another name
 *    (nav-places.test.mjs reads each page's own heading).
 * 2. **A place is offered only where its page is**: `placesFor` asks `visiblePills`, the one rule for who sees a page.
 *    There is no second list of who may go where.
 * 3. **`words` are the reader's words, not a description.** Each is matched whole (the last one typed by its start), so
 *    "ill" is a word here and "illness" another. Nothing in them is ever shown.
 */

import { NAV_PAGES, visiblePills } from './nav-destinations.js';

/**
 * @typedef {object} NavPlace
 * @property {string} page   the `NAV_PAGES` id it is on: its colour, its name and who may see it
 * @property {string} [card] the card's element id, which is also the link's fragment
 * @property {boolean} [pay]  only for somebody with the Pay Calculator (not an Other Staff login)
 * @property {boolean} [toInstall] only where the app can be installed from here (display-mode.js → `canInstall`)
 * @property {string} icon
 * @property {string} title
 * @property {string} [sub]  what the second line says, where the page's name would not explain the title
 * @property {string} words  what else a colleague may call it, space-separated
 */

/** What a colleague calls each PAGE. @type {Readonly<Record<string, string>>} */
export const PAGE_WORDS = Object.freeze({
    calendar:   'roster rota shift month today tomorrow yesterday week day working hours pattern spare rest christmas xmas boxing easter next last',
    admin:      'record leave absence change changes add edit',
    paycalc:    'pay wages wage salary money paid earn earnings much calculator home net gross payslip tax overtime ot estimate calculate paycalc',
    operations: 'ops upload uploads publish manage',
    newlink:    'new link balanced v6 proposal weeks cea video film preferred fatigue difference compare files download',
    selector:   'link line week starting choose preferred preview new v6 balanced year',
    settings:   'setup options preferences account details phone',
});

/** @type {ReadonlyArray<NavPlace>} */
export const NAV_PLACES = Object.freeze(/** @type {NavPlace[]} */ ([
    { page: 'calendar', card: 'team', icon: '👥', title: 'Team View', sub: 'Who is working each day',
        words: 'who whos working colleague everyone else other staff duty shift today tomorrow cover week early late night' },
    { page: 'calendar', card: 'leave', icon: '🏖️', title: 'Annual Leave', sub: 'Taken, booked and left',
        words: 'al holiday holidays many much days left remaining balance allowance entitlement taken carry over unused' },

    { page: 'admin', card: 'change-shift', icon: '✏️', title: 'Change a Shift',
        words: 'swap swapped colleague mutual overtime rdw rest day working times start finish hours edit amend correct wrong training trg induction union meeting team other spare bank turn record extra sunday ot' },
    { page: 'admin', card: 'book-annual-leave', icon: '🏖️', title: 'Record Annual Leave',
        words: 'al book booking holiday holidays vacation time day days week off add request' },
    { page: 'admin', card: 'record-sick-days', icon: '🪑', title: 'Record Absence',
        words: 'sick sickness ill illness poorly unwell absent call phone ring fit note off day days child childcare bereavement funeral compassionate yesterday today' },
    { page: 'admin', card: 'overridesCard', icon: '📋', title: 'Saved Changes',
        words: 'delete remove cancel undo mistake wrong history list view recorded leave holiday absence sick sickness' },

    { page: 'paycalc', card: 'settingsCard', icon: '⚙️', title: 'Your Settings',
        words: 'pay tax code emergency grade pension student loan plan rate hourly contracted scotland opt out' },
    { page: 'paycalc', card: 'hoursCard', icon: '⏱️', title: 'Your Hours This Period',
        words: 'pay enter add overtime ot saturday sunday bank holiday rdw box boxing day extra' },
    { page: 'paycalc', card: 'payCheck', icon: '🧾', title: 'Check Your Payslip',
        words: 'pay slip wrong right compare match mistake error underpaid overpaid short missing' },
    { page: 'paycalc', card: 'payslipCard', icon: '📊', title: 'Year to Date Figures',
        words: 'pay ytd tax paid taxable total totals far refund rebate' },
    { page: 'paycalc', card: 'hppCard', icon: '🏖️', title: 'Holiday Pay Premium (HPP)',
        words: 'january bonus top lump paid' },
    { page: 'paycalc', card: 'backPayCard', icon: '📈', title: 'Pay Rise Back Pay',
        words: 'backpay backdated award increase arrears lump owed paid' },
    { page: 'paycalc', card: 'decimalConverterCard', icon: '🔢', title: 'Decimal Hours Converter',
        words: 'minutes convert conversion turn calculator' },
    { page: 'paycalc', card: 'payTransferCard', icon: '💾', title: 'Move Your Pay Data',
        words: 'backup back copy transfer save restore export import new phone figures' },

    { page: 'newlink', card: 'nlDifferCard', icon: '↔️', title: 'The other two proposals',
        words: 'new link level crossing middle ground vote' },
    { page: 'settings', card: 'contactCard', icon: '📧', title: 'Work Email',
        words: 'address chiltern contact mail e recovery' },
    { page: 'settings', card: 'passwordCard', icon: '🔑', title: 'Password',
        words: 'change set new reset login log sign signin surname security account' },
    { page: 'settings', card: 'notificationsCard', icon: '🔔', title: 'Notifications',
        words: 'alert push bell turn stop mute silence off reminder message phone buzz' },
    { page: 'settings', card: 'deviceCard', toInstall: true, icon: '📱', title: 'Install on this device',
        words: 'app home screen icon download add new phone tablet computer iphone android installed' },
    { page: 'settings', card: 'payDataCard', pay: true, icon: '💾', title: 'Pay Calculator Data',
        words: 'delete clear remove figures privacy wipe stored' },

    { page: 'operations', card: 'huddleUploadCard', icon: '📋', title: 'Daily Huddle', sub: 'Operations · upload', words: 'upload publish add send tomorrow' },
    { page: 'operations', card: 'circularUploadCard', icon: '📰', title: 'Weekly Retail Circular', sub: 'Operations · upload', words: 'upload publish add send' },
    { page: 'operations', card: 'newsletterUploadCard', icon: '🗞️', title: 'Marylebone Newsletter', sub: 'Operations · upload', words: 'upload publish add send' },
    { page: 'operations', card: 'docLinksCard', icon: '🔗', title: 'Document links', words: 'share shared rotate old expire' },
    { page: 'operations', card: 'rosterUploadCard', icon: '🗓️', title: 'Weekly Roster', words: 'upload import pdf rosters add send' },
    { page: 'operations', card: 'alSheetCard', icon: '🏖️', title: 'Annual Leave sheet', words: 'al upload import workbook spreadsheet excel clerks allowance' },
    { page: 'operations', card: 'lineMoveCard', icon: '🔁', title: 'Booked leave on a new line', words: 'al link move moved moves' },
    { page: 'operations', card: 'resetRequestsCard', icon: '🙋', title: 'Password Reset Requests', words: 'forgot forgotten locked help recovery code' },
    { page: 'operations', card: 'accountStatusCard', icon: '🔑', title: 'Account status', words: 'password email reset code recovery lost stolen login member staff' },
    { page: 'operations', card: 'authSetupCard', icon: '🔐', title: 'Staff Login Accounts', words: 'set new starter create setup leaver sign member' },
    { page: 'operations', card: 'errorLogCard', icon: '🐛', title: 'Error Log', words: 'error bug crash fault problem' },
    { page: 'operations', card: 'usageCard', icon: '📊', title: 'Usage', words: 'statistics stats opens visits popular numbers' },
    { page: 'operations', card: 'pageSpeedCard', icon: '⚡', title: 'App Speed', words: 'slow fast loading performance time' },
]).map(p => Object.freeze(p)));

/**
 * WHAT THE MENU ALREADY HAS, found by the menu's own row or button. The result is that control's words and presses it,
 * so nothing here opens anything by itself. A row the menu is not showing (last season's Newsletter) is not offered.
 * @type {ReadonlyArray<{ press: string, words: string }>}
 */
export const MENU_ROWS = Object.freeze([
    { press: '.nav-panel-link--huddle',     words: 'todays today brief briefing duties tomorrow news' },
    { press: '.nav-panel-link--circular',   words: 'news offers promotions' },
    { press: '.nav-panel-link--newsletter', words: 'news letter' },
    { press: '.nav-panel-link--travel',     words: 'train times timetable departures departure arrivals arrival route routes plan next now today delay delayed cancelled cancellation disruption engineering works board platform national rail realtime map journey planner running down closed underground tfl line status met bakerloo central circle district hammersmith jubilee metropolitan northern piccadilly victoria waterloo elizabeth overground dlr' },
    { press: '.nav-panel-link--glossary',   words: 'word meaning mean means jargon abbreviation dictionary explain' },
    { press: '.nav-panel-link--notices',    words: 'old past message news announcement history missed' },
    { press: '[data-open-id="guide-staff"]',    words: 'help manual instructions user beginner new starter' },
    { press: '[data-open-id="guide-paycalc"]',  words: 'help' },
    { press: '[data-open-id="guide-railcard"]', words: 'discount rail card' },
    { press: '[data-open-id="guide-rangers"]',  words: 'ranger rover ticket day rail card' },
    { press: '[data-open-id="guide-fip"]',      words: 'europe european abroad free coupon staff travel' },
]);

/** The two buttons of the menu that are not rows: its head and its foot.
 *  @type {ReadonlyArray<{ press: string, icon: string, title: string, sub: string, words: string }>} */
export const MENU_BUTTONS = Object.freeze([
    { press: '#navPanelBrand', icon: 'ℹ️', title: 'About this app', sub: 'Report a bug, or update', words: 'report version update bug problem fault broken working stuck frozen slow contact admin support feedback help crash error' },
    { press: '#navSignOutBtn', icon: '🔒', title: 'Sign out', sub: 'Of this phone or computer', words: 'signout switch user' },
]);

/**
 * One thing the search can lead to. A page or a card has an address; one of the menu's own rows is `row`, drawn again; one
 * of its two buttons is `press`.
 * @typedef {{ title: string, words: string, card?: string|null, icon?: string, sub?: string, href?: string, colorClass?: string,
 *   current?: boolean, here?: boolean, last?: boolean, row?: HTMLElement, press?: string }} Findable
 */

/**
 * The pages and places this reader may go to, each with its page's name, colour and address.
 * @param {import('./nav-destinations.js').NavGates} gates  the ones the menu's own pills were drawn with
 * @param {string} currentPage
 * @param {{ canInstall?: boolean }} [device]
 * @returns {Array<{ icon: string, title: string, sub: string, words: string, href: string, colorClass: string, card: string|null, current: boolean, here: boolean, last?: boolean }>}
 *   `current`: it is the page being looked at; `here`: it is a card on that page; `last`: a card of
 *   the admin's own page, which stands after what everybody has
 */
export function placesFor(gates, currentPage, { canInstall = true } = {}) {
    return visiblePills(NAV_PAGES, gates, currentPage).flatMap(p => {
        const at = p.label.indexOf(' ');
        const name = p.label.slice(at + 1);
        const base = { colorClass: p.colorClass };
        return [
            { ...base, icon: p.label.slice(0, at), title: name, sub: p.name && p.name !== name ? p.name : '', words: PAGE_WORDS[p.id] ?? '', href: p.url, card: null, current: p.current, here: false },
            ...NAV_PLACES.filter(x => x.page === p.id && !(x.pay && gates.isNotOtherStaff === false) && !(x.toInstall && !canInstall)).map(x => ({
                ...base, icon: x.icon, title: x.title, sub: x.sub ?? (p.name ?? name), words: x.words,
                href: `${p.url}#${x.card}`, card: x.card ?? null, current: false, here: p.current, last: !!p.adminOnly,
            })),
        ];
    });
}

/**
 * Everything, in the order two equal matches are shown in: a page before what is on the menu's shelves, as in the menu, and
 * the admin's own cards last of all: for an admin too, "weekly circular" is the circular, not the card that publishes it.
 * @template {Findable} P, R
 * @param {ReadonlyArray<P>} places @param {ReadonlyArray<R>} own the menu's own rows and buttons
 * @returns {Array<P|R>}
 */
export function inOrder(places, own) {
    return [...places.filter(p => !p.last), ...own, ...places.filter(p => p.last)];
}
