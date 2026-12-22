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
        // Test audit, 22 Dec 2026. Every row above holds ONE ampersand, so `&` escaped only where it first appears
        // passed: the second was left raw, and `&lt;` typed after it was shown as "<". And only null and undefined
        // are nothing: a count of 0 read as nothing drew an empty cell.
        ['Q&A & <i>&lt;</i>', 'Q&amp;A &amp; &lt;i&gt;&amp;lt;&lt;/i&gt;', 'escapes every &, not only the first'],
        [0, '0', 'zero is a value, not nothing'],
        [false, 'false', 'so is false'],
    ])) assert.equal(escapeHtml(input), expected, title);
});

test('escapeHtml: what it returns cannot close the attribute or the element it is put in', () => {
    // The attribute context: a name, a file name or a note is written into `title="…"`, `data-x='…'` and between tags.
    // Whatever the text, the result holds none of the five characters raw, so neither quote style can be closed
    // and no tag can be opened.
    const hostile = `"><img src=x onerror=alert(1)> ' onfocus='x' & </td><script>`;
    const out = escapeHtml(hostile);
    assert.doesNotMatch(out, /[<>"']/);
    assert.doesNotMatch(out, /&(?!(?:amp|lt|gt|quot|#39);)/, 'every & left in the result opens one of the five entities');
    assert.equal(out, '&quot;&gt;&lt;img src=x onerror=alert(1)&gt; &#39; onfocus=&#39;x&#39; &amp; &lt;/td&gt;&lt;script&gt;');
});

test('escapeHtml: escapes a single quote, once (mutation audit, Dec 2026)', () => {
    // The fifth escape had no test. It is what keeps a name like O'Brien from closing a SINGLE-quoted
    // attribute — the defence-in-depth its comment names — and & is escaped first, so it is not escaped twice.
    assert.equal(escapeHtml("O'Brien"), 'O&#39;Brien');
    assert.equal(escapeHtml("x' onmouseover='alert(1)"), 'x&#39; onmouseover=&#39;alert(1)');
    assert.equal(escapeHtml('&#39;'), '&amp;#39;', 'text that already looks escaped is escaped as text');
});
