// @lane hygiene
/**
 * trains-routes.test.mjs — which route a train runs, and which routes call at a station.
 * Run with: node scripts/run-tests.mjs test/trains-routes.test.mjs   (no mocks; part of test:hygiene)
 *
 * The new design draws each route in its own colour (trains.css → THE ROUTES), so a wrong route is a
 * train drawn in another line's colour beside the words of its own: the Amersham train in the Birmingham blue. The rules
 * are pinned on the trains whose route is obvious from the printed timetable, and the station lists on the stations
 * whose lines are known (Banbury one, Aylesbury two, High Wycombe the main line).
 */

import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import { ROUTES, trainRoute, stationRoutes, routeTag, routesAt, routeTagsHtml } from '../trains-routes.js';
import { STATION_ORDER } from '../trains-data.js';

describe('trainRoute — a train\'s route from its far end and its route code', () => {
    test('the far ends of each line', () => {
        assert.equal(trainRoute('BMO'), 'bham', 'Birmingham Moor Street');
        assert.equal(trainRoute('BSW'), 'bham', 'Birmingham Snow Hill');
        assert.equal(trainRoute('BAN'), 'bham', 'Banbury is on the Birmingham line');
        assert.equal(trainRoute('OXF'), 'oxford');
        assert.equal(trainRoute('BIT'), 'oxford', 'Bicester Village starts the Oxford stretch');
        assert.equal(trainRoute('AMR'), 'ayla', 'Amersham is on the Amersham line');
        // The Birmingham line starts at Bicester North: the two Kings Sutton trains are Birmingham-line trains, never Oxford's.
        assert.equal(trainRoute('BCS'), 'bham', 'Bicester North starts the Birmingham stretch');
        assert.equal(trainRoute('KGS'), 'bham', 'Kings Sutton is on the Birmingham line');
        assert.equal(trainRoute('OXF'), 'oxford', 'and Oxford, just before it in the order, is not');
    });
    // The three places the order is cut at must be in the books, in order, or a cut is -1 and every train is drawn on the
    // wrong line ("via Amersham" for all of them if Harrow-on-the-Hill went): the generator's order is checked here.
    test('the stretches of the printed order start where the routes say: Bicester Village, Bicester North, Harrow-on-the-Hill', () => {
        const [oxford, bham, amersham] = ['BIT', 'BCS', 'HOH'].map(c => STATION_ORDER.indexOf(c));
        assert.ok(oxford > 0 && oxford < bham && bham < amersham, `${oxford} < ${bham} < ${amersham}`);
        assert.deepEqual(STATION_ORDER.slice(oxford, bham), ['BIT', 'ISP', 'OXP', 'OXF'], 'Oxford\'s stretch');
        assert.equal(STATION_ORDER[amersham - 1], 'SBJ', 'the Birmingham stretch ends at Stourbridge Junction');
        assert.equal(STATION_ORDER[STATION_ORDER.length - 1], 'AVP', 'the Amersham line runs to the end of the order');
    });
    test('the stopping trains: a far end on the main line short of Oxford and Birmingham', () => {
        for (const end of ['HWY', 'WRU', 'GER', 'PRR']) assert.equal(trainRoute(end), 'local', end);
    });
    test('Aylesbury trains are told apart by their route code, whatever their far end', () => {
        assert.equal(trainRoute('AYS', 'H'), 'aylh');
        assert.equal(trainRoute('AYS', 'A'), 'ayla');
        assert.equal(trainRoute('AVP', 'A'), 'ayla');
        // AVP's place in the order is the Amersham line's; a via-High-Wycombe code still decides.
        assert.equal(trainRoute('AVP', 'H'), 'aylh', 'a code beats the far end\'s place in the order');
    });
    test('Aylesbury Vale Parkway with no code runs on along the Amersham line', () => {
        assert.equal(trainRoute('AVP'), 'ayla');
    });
    test('an unknown station is a stopping train, never a long-distance line', () => {
        assert.equal(trainRoute('ZZZ'), 'local');
    });
});

describe('stationRoutes — the routes whose trains call at a station', () => {
    const calls = (/** @type {readonly string[]} */ r) => r[4] ? r[4].split(' ') : [];
    const rows = [
        ['10:02', 'BMO', '', '', 'HWY BAN'],
        ['10:06', 'OXF', '', '', 'HWY BIT'],
        ['10:27', 'AYS', 'A', '', 'AMR'],
    ];
    test('in ROUTES order, from the trains that call there or end there', () => {
        assert.deepEqual(stationRoutes(rows, 'HWY', calls), ['bham', 'oxford']);
        assert.deepEqual(stationRoutes(rows, 'AYS', calls), ['ayla'], 'its far end counts');
        assert.deepEqual(stationRoutes(rows, 'GER', calls), [], 'no train calls');
    });
});

describe('routesAt and the tags — from the real timetables', () => {
    test('Banbury is one line, Aylesbury two, High Wycombe the main line', () => {
        assert.deepEqual(routesAt('BAN'), ['bham']);
        assert.deepEqual(routesAt('AYS'), ['aylh', 'ayla']);
        assert.ok(routesAt('HWY').length > 2, `High Wycombe: ${routesAt('HWY')}`);
        assert.deepEqual(routesAt('AMR'), ['ayla']);
        assert.ok(routesAt('OXF').includes('oxford'));
    });
    test('every tag says its route in words: colour is never the only sign', () => {
        for (const r of ROUTES) assert.ok(routeTag(r.key).length > 3, r.key);
        assert.match(routeTagsHtml('BAN'), /data-route="bham">Birmingham line</);
        assert.match(routeTagsHtml('AYS'), /data-route="aylh">via High Wycombe<.*data-route="ayla">via Amersham</);
    });
    test('three routes or more read as one "Main line" tag, never a row of colours', () => {
        const html = routeTagsHtml('HWY');
        assert.equal((html.match(/tr-route-tag"/g) ?? []).length, 1);
        assert.match(html, /data-route="main">Main line</);
    });
    test('a station no train calls at has no tags', () => {
        assert.equal(routeTagsHtml('ZZZ'), '');
    });
    test('every route key has a colour in the stylesheet', async () => {
        const { readFileSync } = await import('node:fs');
        const css = readFileSync(new URL('../trains.css', import.meta.url), 'utf8');
        for (const r of ROUTES) assert.match(css, new RegExp(`--route-${r.key}:`), r.key);
        for (const r of ROUTES) assert.match(css, new RegExp(`\\[data-route="${r.key}"\\]`), `${r.key} sets --r`);
    });
});
