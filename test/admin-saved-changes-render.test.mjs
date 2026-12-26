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
    assert.match(savedChangeCardHtml({ id: '1', date: '2026-12-04', type: 'shift', memberName: 'X', source: 'roster_import' }, inWords), /source-pill">Weekly roster</);
});

// Loading, and could not load with a Try again, are driven through the page's render in admin-saved-changes.test.mjs
// (block 9); what only the helper is asked here is how each failure is worded.
test('not read is never "no changes": a read no server answered says it is offline, and Try again says what to read', () => {
    assert.match(unreadListHtml('offline'), /offline/);
    assert.doesNotMatch(unreadListHtml('error'), /offline/);
    assert.match(unreadListHtml('error'), /data-retry="member"/);
    assert.match(unreadListHtml('error', true), /data-retry="everyone"/);
});

test('nothing listed says so, and names the member asked about', () => {
    assert.match(emptyListHtml('A <b>'), /No recorded changes yet for A &lt;b&gt;/);
    assert.match(emptyListHtml(''), /No recorded changes yet\. Leave, absences and shift changes show here/);
});

test('the count says when it is all staff and when a capped read hides older changes', () => {
    assert.equal(listCountText(1, false, 0), '1 saved change');
    assert.equal(listCountText(3, true, 0), '3 saved changes (all staff)');
    assert.equal(listCountText(500, true, 500), "500 saved changes (all staff) — showing the 500 most recent; older changes aren’t listed");
    assert.equal(monthLabel('2026-12'), 'December 2026');
});
