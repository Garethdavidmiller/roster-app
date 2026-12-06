// @ts-check
// @lane hygiene
/**
 * admin-saved-changes-render.test.mjs — the Saved Changes list's words and markup (admin-saved-changes-render.js):
 * every name escaped, a control's name in words, and the three states that are not "no changes".
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { savedChangeCardHtml, unreadListHtml, emptyListHtml, listCountText, monthLabel } from '../admin-saved-changes-render.js';

const inWords = (/** @type {string} */ iso) => `day ${iso}`;

test('a card escapes every field it shows, and names its controls with the date in words', () => {
    const html = savedChangeCardHtml({ id: 'a"b', date: '2026-12-04', type: 'annual_leave', memberName: 'X <i>Y</i>' }, inWords);
    assert.doesNotMatch(html, /<i>/, 'the name is escaped');
    assert.match(html, /data-id="a&quot;b"/);
    assert.match(html, /aria-label="Delete X &lt;i&gt;Y&lt;\/i&gt; day 2026-12-04"/);
    assert.match(html, /class="btn-edit" data-member="X &lt;i&gt;Y&lt;\/i&gt;" data-date="2026-12-04"/);
    assert.doesNotMatch(html, /source-pill/);
    assert.match(savedChangeCardHtml({ id: '1', date: '2026-12-04', type: 'shift', memberName: 'X', source: 'roster_import' }, inWords), /PDF upload/);
});

test('not read is never "no changes": loading, or could not load with a Try again', () => {
    assert.match(unreadListHtml(false, false), /Loading saved changes/);
    assert.doesNotMatch(unreadListHtml(false, false), /No recorded changes/);
    assert.match(unreadListHtml(true, false), /Couldn’t load saved changes/);
    assert.match(unreadListHtml(true, true), /offline/);
    assert.match(unreadListHtml(true, false), /data-retry-member/);
});

test('nothing listed says why: a month filter is not "nothing saved"', () => {
    assert.match(emptyListHtml('A <b>', false), /No recorded changes yet for A &lt;b&gt;/);
    assert.match(emptyListHtml('', true), /No changes in the selected month\. Choose “All months”/);
});

test('the count says when it is all staff and when a capped read hides older changes', () => {
    assert.equal(listCountText(1, false, 0), '1 saved change');
    assert.equal(listCountText(3, true, 0), '3 saved changes (all staff)');
    assert.equal(listCountText(500, true, 500), "500 saved changes (all staff) — showing the 500 most recent; older changes aren’t listed");
    assert.equal(monthLabel('2026-12'), 'December 2026');
});
