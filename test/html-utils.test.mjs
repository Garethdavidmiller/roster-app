// @lane hygiene
/**
 * html-utils.test.mjs — `escapeHtml` (html-utils.js). Moved out of roster-data.test.mjs (whole-app
 * review, Dec 2026) so a module's tests are found under its name.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { escapeHtml } from '../html-utils.js';

test('escapeHtml: every input, one row each', () => {
    for (const [input, expected, title] of /** @type {[any, string, string][]} */ ([
        [null, '', 'null returns empty string'],
        [undefined, '', 'undefined returns empty string'],
        ['Hello world', 'Hello world', 'plain string with no special chars is unchanged'],
        ['<b>bold</b>', '&lt;b&gt;bold&lt;/b&gt;', 'escapes < and >'],
        ['fish & chips', 'fish &amp; chips', 'escapes &'],
        ['"quoted"', '&quot;quoted&quot;', 'escapes double-quotes'],
        ['<a href="x">&</a>', '&lt;a href=&quot;x&quot;&gt;&amp;&lt;/a&gt;', 'escapes all four special chars together'],
        [42, '42', 'number is coerced to string'],
    ])) assert.equal(escapeHtml(input), expected, title);
});

test('escapeHtml: escapes a single quote, once (mutation audit, Dec 2026)', () => {
    // The fifth escape had no test. It is what keeps a name like O'Brien from closing a SINGLE-quoted
    // attribute — the defence-in-depth its comment names — and & is escaped first, so it is not escaped twice.
    assert.equal(escapeHtml("O'Brien"), 'O&#39;Brien');
    assert.equal(escapeHtml("x' onmouseover='alert(1)"), 'x&#39; onmouseover=&#39;alert(1)');
    assert.equal(escapeHtml('&#39;'), '&amp;#39;', 'text that already looks escaped is escaped as text');
});
