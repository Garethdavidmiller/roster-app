// @ts-check
// @lane hygiene
/**
 * nav-search-match.test.mjs — what a colleague types, and where the menu's search takes them. The table is the point: everyday
 * phrases, a third of them written after the word lists were, each held to the ONE screen that must come first. A word added
 * to one place can quietly move another place's phrase, and nothing else would say so.
 * The places are the real ones (nav-places.js), the guides the real index, the glossary the real glossary.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { GUIDE_INDEX } from '../guide-index.js';
import { GLOSSARY } from '../glossary.js';
import { NAV_GUIDES } from '../nav-destinations.js';
import { placesFor, inOrder, MENU_ROWS, MENU_BUTTONS } from '../nav-places.js';
import { stem } from '../glossary.js';
import { searchApp, readQuery, matchPlaces, matchGlossary, slipsApart, searchStatusText } from '../nav-search-match.js';

const EVERYBODY = { isAdmin: false, canOpenNewlink: true, canOpenSelector: true, isNotOtherStaff: true };
const ROW_TITLES = { huddle: 'Daily Huddle', circular: 'Weekly Retail Circular', newsletter: 'Marylebone Newsletter', travel: 'Live Trains & Tube', glossary: 'Glossary', notices: 'App Notices' };
/** The menu's own rows as nav-search.js reads them off the page. */
const rows = [
    ...MENU_ROWS.map(r => { const guide = /guide-\w+/.exec(r.press)?.[0], id = guide ?? r.press.split('--')[1]; return { id, title: guide ? NAV_GUIDES.find(g => g.openId === guide)?.label ?? '' : ROW_TITLES[id], words: r.words, card: null }; }),
    ...MENU_BUTTONS.map(b => ({ id: b.press, title: b.title, words: b.words, card: null })),
];
const TODAY = new Date(2026, 11, 28);
/** @param {string} query */
const ask = (query, gates = EVERYBODY, paid = true) => searchApp({ query, places: inOrder(placesFor(gates, 'calendar'), rows), index: GUIDE_INDEX, glossary: GLOSSARY, today: TODAY, paid });
/** @param {any} p */
const where = p => p && (p.id ?? p.href.replace(/^\.\//, '').replace('.html', '')) || (p ? 'calendar' : 'nothing');

// Where each must lead FIRST. Leave has two screens and both are right: what is left is the Calendar's, booking it is Admin's.
for (const [to, phrases] of /** @type {[string, string][]} */ ([
    ['#leave', 'leave | annual leave | al | how many days leave do i have left | holidays left | leave remaining | anual leave | carry leave over | unused leave | who is on leave | 2027 leave'],
    ['#team', 'team | who is working today | whos on with me | who is on tomorrow | whos on late'],
    ['calendar', 'calendar | my roster | rota | xmas | what shift am i on tomorrow | calender | next week | boxing day'],
    ['admin#book-annual-leave', 'book leave | book holiday | day off | record my leave | how do i book time off'],
    ['admin#record-sick-days', 'sick | im ill | off sick | call in sick | ring in sick | phone in sick | sick note | fit note | absence | i was off sick yesterday | my child is ill'],
    ['admin#change-shift', 'swap shift | change my shift | overtime | rdw | mutual | swap with a colleague | training day | i swapped with someone | wrong shift showing | finish time changed | overtme | ot | record overtime | record training | extra shift | work sunday'],
    ['admin#overridesCard', 'delete a change | saved changes | undo | cancel my holiday | delete sickness'],
    ['settings#passwordCard', 'password | change my password | how do i change my password | reset password | whats my password | pasword'],
    ['settings#notificationsCard', 'notifications | turn on alerts | stop notifications | phone not buzzing | notifcations'],
    ['settings#contactCard', 'my email | email address'],
    ['settings#deviceCard', 'install | put app on home screen'],
    ['settings', 'settings'],
    ['paycalc', 'pay | wages | salary | take home pay | how much will i get paid | gross pay | paycalc | when is overtime paid'],
    ['paycalc#payCheck', 'payslip | check my payslip | why is my pay wrong | my payslip is short'],
    ['paycalc#settingsCard', 'tax code | student loan | plan 2 | emergency tax'],
    ['paycalc#hoursCard', 'boxing day pay | bank holiday pay | sunday pay'],
    ['paycalc#hppCard', 'holiday pay | hpp | when is hpp paid'],
    ['paycalc#backPayCard', 'back pay | pay rise | when is back pay paid'],
    ['paycalc#decimalConverterCard', 'minutes to decimal'],
    ['newlink', 'new link | balanced v6 | fatigue | my preferred week'],
    ['links-selector', 'links selector'],
    ['huddle', 'huddle | todays huddle | tomorrows huddle | daily brief | huddel'],
    ['circular', 'circular | weekly circular'],
    ['newsletter', 'newsletter'],
    ['travel', 'trains | train times | next train to aylesbury | delays | any delays today | tube | jubilee line | is the bakerloo running | departures | arrivals | departure board | plan a journey'],
    ['glossary', 'glossary'],
    ['notices', 'old notices'],
    ['guide-staff', 'user guide | new starter'],
    ['#navSignOutBtn', 'sign out | log out | log me out'],
    ['#navPanelBrand', 'bug | report a problem | app not working | not working | which version'],
])) {
    test(`"${phrases.split(' | ')[0]}" and the like lead to ${to}`, () => {
        for (const q of phrases.split(' | ')) assert.equal(where(ask(q).places[0]), to, `"${q}"`);
    });
}

test('a question only the guides answer still finds its card', () => {
    for (const [q, page] of [['16-25', 'railcard'], ['senior railcard', 'railcard'], ['gold card', 'railcard'], ['oyster', ''], ['eurostar', 'fip'], ['travel to spain', 'fip'], ['italy', 'fip'], ['can i use a rover before 9', 'rangers'], ['pension', 'paycalc']]) {
        const { guides } = ask(q);
        assert.ok(guides.length, `"${q}" finds nothing in the guides`);
        if (page) assert.ok(guides[0].page.startsWith(page), `"${q}" leads with ${guides[0].page}#${guides[0].id}`);
    }
});

test('a railway word is answered, and the screens still follow', () => {
    for (const [q, title] of [['rdw', 'RDW'], ['what does rdw mean', 'RDW'], ['what is a spare', 'Spare'], ['whats cea stand for', 'CEA'], ['what does hpp mean', 'HPP'], ['rest day working meaning', 'RDW']]) assert.ok(ask(q).answer?.title.startsWith(title), `"${q}" was answered with ${ask(q).answer?.title}`);
    assert.ok(ask('rdw').places.length, 'an answer swallowed the screen it is recorded on');
    // Only for the whole word: "spares" is one, "spare time" and "rd" are not.
    assert.equal(ask('spare time').answer, null);
    assert.equal(matchGlossary(GLOSSARY, ['spares'], false)?.term, 'Spare');
});

test('payday and the cut-off are worked out, in words, for somebody the app can price', () => {
    for (const q of ['when is payday', 'next pay day', 'when do i get paid', 'payday', 'pay date', 'pay dates 2027']) assert.match(ask(q).answer?.title ?? '', /payday/i, `"${q}"`);
    assert.match(ask('pay cut off').answer?.title ?? '', /cut-off/i);
    assert.match(`${ask('when is payday').answer?.title} ${ask('when is payday').answer?.line}`, /Friday 15 January 2027|Friday \d+ January 2027/);
    assert.equal(ask('when is payday', { ...EVERYBODY, isNotOtherStaff: false }, false).answer, null, 'an Other Staff login is not paid by these dates');
    // Only "when am I paid" is payday: another thing's day is not answered with it (check, 28 Dec 2026).
    for (const q of ['when am i next paid', 'when will we get paid']) assert.match(ask(q).answer?.title ?? '', /payday/i, `"${q}"`);
    for (const q of ['when is hpp paid', 'when is back pay paid', 'when is overtime paid']) assert.equal(ask(q).answer, null, `"${q}" was answered with payday`);
});

test('a misspelling is looked for as the word it is near, and SAID to be', () => {
    assert.equal(ask('calender').said, 'calendar');
    assert.equal(ask('calendar').said, '', 'a word spelt right was said to have been corrected');
    assert.deepEqual([slipsApart('huddel', 'huddle') <= 2, slipsApart('leave', 'leave')], [true, 0]);
    // A short word is never "corrected": "tax" is not "taxi", and "al" is not "all".
    assert.equal(ask('xyz').said, '');
    // …and nothing is corrected into a little word: "theme" is not "them".
    assert.deepEqual([ask('theme').said, ask('theme').guides.length], ['', 0]);
    // Four letters with one WRONG are another word (28 Dec 2026: "dark mode" showed results for "code", "bike" for the Bakerloo)…
    for (const q of ['dark mode', 'bike', 'font']) assert.deepEqual([ask(q).said, ask(q).places.length, ask(q).guides.length], ['', 0, 0], `"${q}"`);
    // …while two swapped, or one missed, is still a slip.
    for (const [q, meant] of [['swpa', 'swap'], ['taem', 'team'], ['shft', 'shift']]) assert.equal(ask(q).said, meant);
});

test('a word the app has with another ending is found: "printing" is "print", and it says so', () => {
    for (const [q, as] of [['printing', 'print'], ['claiming', 'claim']]) { assert.equal(ask(q).said, as); assert.ok(ask(q).guides.length, `"${q}" finds nothing`); }
});

test('words known apart but never together: the nearest is offered, and said to be the nearest', () => {
    const found = ask('book off work tomorrow please');
    assert.equal(found.said, '…');
    assert.ok(found.places.length > 0 && found.places.length <= 3, `${found.places.length} "nearest" places`);
});

test('one word the app knows is never a dead end because of the word beside it, and it says which was looked for', () => {
    for (const [q, said, to] of [['version number', 'version', '#navPanelBrand'], ['roster is wrong', 'wrong', 'admin#change-shift'], ['delay repay', 'delay', 'travel'], ['week 15', 'week', 'calendar']]) assert.deepEqual([ask(q).said, where(ask(q).places[0])], [said, to], `"${q}"`);
    // Not a word only a guide's small print has: "meals" is a ferry's.
    assert.deepEqual([ask('meal break').said, ask('meal break').guides.length], ['', 0]);
});

test('nothing at all is nothing at all: no answer, no place, no guide, and nothing said', () => {
    const { answer, places, guides, said, active } = ask('zzzqxv');
    assert.deepEqual({ answer, places, guides, said, active }, { answer: null, places: [], guides: [], said: '', active: true });
    for (const q of ['', '   ', 'a']) assert.equal(ask(q).active, false, `"${q}" opened the results`);
});

test('the little words are not asked for, unless they are all there is', () => {
    assert.deepEqual(readQuery('How do I change my password?').words, ['change', 'password']);
    assert.deepEqual(readQuery('log me out').words, ['signout']);
    assert.deepEqual(readQuery('when do i get paid').words, ['payday']);
    assert.deepEqual([readQuery('can').words, readQuery('can').onlyFiller], [['can'], true]);
});

test('a question only half typed brings up nothing it is not about', () => {
    for (const q of ['how do i', 'how do i ', 'when am i', 'what are the', 'how do i get']) assert.deepEqual([ask(q).active, ask(q).places.length, ask(q).guides.length], [false, 0, 0], `"${q}"`);
    assert.equal(where(ask('can').places[0]), 'admin#overridesCard', 'the start of "cancel"');
    for (const [q, heading] of [['what do i', 'What do I need?'], ['what is', 'What is a Railcard?'], ['what you get', 'What you get']]) {
        const { active, places, guides } = ask(q);
        assert.deepEqual([active, places.length], [true, 0], `"${q}"`);
        assert.ok(guides.some(g => g.title === heading), `"${q}" does not find the heading "${heading}"`);
        assert.ok(guides.every(g => /^(what|how) /i.test(g.title)), `"${q}" brought up ${guides.map(g => g.title).join(' · ')}`);
    }
});

test('one word in its several endings is one word — and "training" is not a train', () => {
    for (const [a, b] of [['swapped', 'swap'], ['swaps', 'swap'], ['changed', 'change'], ['delays', 'delay'], ['cancelling', 'cancel'], ['holidays', 'holiday']]) assert.equal(stem(a), stem(b), `${a} / ${b}`);
    assert.notEqual(stem('training'), stem('train'));
    assert.equal(stem('pass'), 'pass');
});

test('a place by its name beats one by an everyday word; a card beats its own page; a tie keeps the menu\'s order', () => {
    const at = (/** @type {any[]} */ places, /** @type {string[]} */ words) => matchPlaces(places, words).map(p => p.title);
    assert.deepEqual(at([{ title: 'Pay', words: 'leave' }, { title: 'Leave', words: '' }], ['leave']), ['Leave', 'Pay']);
    const page = { title: 'Admin', words: 'record', card: null, colorClass: 'a' }, card = { title: 'Record Leave', words: '', card: 'x', colorClass: 'a' };
    assert.deepEqual(at([page, card], ['record']), ['Record Leave']);
    assert.deepEqual(at([{ title: 'One', words: 'same' }, { title: 'Two', words: 'same' }], ['same']), ['One', 'Two']);
    // The word being typed is matched by its start only while nothing has it whole.
    assert.deepEqual(at([{ title: 'Alerts', words: '' }, { title: 'Leave', words: 'al' }], ['al']), ['Leave']);
    assert.deepEqual(at([{ title: 'Alerts', words: '' }, { title: 'Leave', words: '' }], ['al']), ['Alerts']);
});

// THE COUNT IS THE WHOLE COUNT (guides check, 16 Dec 2026). The menu draws a few rows, and once said "8 matches" for any
// query with more — read out through the live region as the whole answer.
test('what the search says to a screen reader counts every match, drawn or not', () => {
    const said = (/** @type {boolean} */ answered, /** @type {number} */ places, /** @type {number} */ guides) => searchStatusText({ answered, places, guides });
    assert.equal(said(false, 1, 1), '1 place to go, 1 match in the guides');
    assert.equal(said(true, 2, 23), '1 answer, 2 places to go, 23 matches in the guides');
    assert.deepEqual([said(false, 0, 3), said(false, 4, 0)], ['3 matches in the guides', '4 places to go'], 'nought of something was read out');
});

test('an admin\'s own cards do not stand before the page everybody else is sent to', () => {
    const admin = { ...EVERYBODY, isAdmin: true };
    for (const [q, to] of [['balanced v6', 'newlink'], ['leave', '#leave'], ['weekly circular', 'circular'], ['huddle', 'huddle'], ['my roster', 'calendar'], ['book leave', 'admin#book-annual-leave']]) assert.equal(where(ask(q, admin).places[0]), to, `"${q}"`);
    assert.equal(where(ask('upload roster', admin).places[0]), 'operations#rosterUploadCard');
});

test('one word over in a longer question is an answer, not "nothing matches all of that"', () => {
    for (const q of ['change my shift to a late', 'how do i change my tax code']) assert.equal(ask(q).said, '', `"${q}"`);
    assert.equal(ask('swimming railcard bicycle').said, '…', 'premise: a question mostly about something else is only the nearest');
});

test('a question answered in full is not padded out with places that answer half of it', () => {
    assert.deepEqual(ask('change a shift').places.map(where), ['admin#change-shift']);
    assert.ok(ask('shift').places.length > 1, 'premise: more than one place is about a shift');
});

// "lieu" is in a guide's small print, so the guide came back and the answer did not (UX audit, 29 Dec 2026). Only the word the
// app writes for it: "code" and "date" are parts of a name, and asking for one is not asking for a tax code.
test('a day in lieu is answered however it is said, and half a name is not taken for the whole', () => {
    for (const q of ['lieu', 'lieu ', 'in lieu', 'day in lieu', 'days in lieu', 'lieu days', 'what is lieu']) assert.equal(ask(q).answer?.title, 'Lieu day', q);
    assert.ok(ask('lieu').guides.length, 'the guide that mentions it still follows');
    for (const q of ['code', 'date', 'back', 'number', 'student', 'cover', 'annual leave', 'rest day']) assert.equal(ask(q).answer, null, q);
});

test('every word of a glossary entry\'s name leads somewhere: "bilingual" is in no screen and no guide', () => {
    for (const q of ['bilingual', 'bilingu', 'bilingual contract']) assert.match(ask(q).answer?.title ?? '', /^Bilingual contract/, q);
    assert.equal(ask('bilingual ').said, '', 'it was found, not guessed at');
    const lost = GLOSSARY.flatMap(e => e.term.split(/[\s,()/-]+/)).filter(w => w.length > 1).filter(w => { const r = ask(w); return !r.answer && !r.places.length && !r.guides.length; });
    assert.deepEqual(lost, []);
});
