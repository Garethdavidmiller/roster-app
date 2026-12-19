// @lane hygiene
/**
 * trains-tips.test.mjs — what the Trains page's `?` panels (trains-tips.js) tell staff, held to what the page does: one
 * place for live running, named as the page names it; the "5.15" reading as the box really reads it; the Day row where
 * the panel says it is.
 * Run: node scripts/run-tests.mjs test/trains-tips.test.mjs
 *
 * The panels' shape and dates are tips-content.test.mjs's; where the Day row is drawn on a screen, e2e/trains.spec.js's.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { CARD_TIPS } from '../trains-tips.js';
import { parseQuestion } from '../trains-question.js';

const html = readFileSync(new URL('../trains.html', import.meta.url), 'utf8');
/** Every item of a panel, as one string. @param {string} key */
const panel = (key) => CARD_TIPS[key].sections.flatMap(s => s.items.map(i => i.html)).join('\n');
const ALL = Object.keys(CARD_TIPS).map(panel).join('\n');
/** The live link's own words on the page (#trNextLive), as it is named everywhere. */
const LIVE = 'Live departures on Realtime Trains';

test('every ? panel names live running one way, as the page names it: Next out\'s "Live departures on Realtime Trains"', () => {
    assert.match(html, new RegExp(`id="trNextLive"[^>]*>[^]*?${LIVE}`), 'premise: the page\'s link carries these words');
    // The overview and Last trains panels sent staff to "the live departure boards" in the About panel (owner, 15 Dec 2026).
    assert.doesNotMatch(ALL, /live departure boards|About panel/i);
    for (const key of ['next', 'overview', 'last']) assert.ok(panel(key).includes(`<strong>${LIVE}</strong>`), `${key}: names it`);
});

test('"5.15" is the next one to come, as the box reads it: 17:15 asked at 14:00, 05:15 tomorrow asked at 20:00', () => {
    assert.ok(panel('lookup').includes('asked at 14:00, <strong>5.15</strong> is 17:15; asked at 20:00, it is 05:15 tomorrow'));
    assert.equal(parseQuestion('aylesbury 5.15', new Date(2026, 11, 15, 14, 0)).time, '17:15');
    assert.equal(parseQuestion('aylesbury 5.15', new Date(2026, 11, 15, 20, 0)).time, '05:15');
});

test('the Day row is named, and is where the panel says: below the Find a train box', () => {
    assert.ok(panel('lookup').includes('another day chosen in the <strong>Day</strong> row below the box (<strong>Weekdays</strong>, <strong>Saturdays</strong> or <strong>Sundays</strong>)'));
    assert.match(html, /<span class="tr-seg-label"[^>]*>Day<\/span>/, 'the row is labelled Day on screen');
    const box = html.indexOf('id="trLookupInput"'), row = html.indexOf('aria-label="Day"');
    assert.ok(box > 0 && row > box, 'the Day row comes after the box in the page');
});
