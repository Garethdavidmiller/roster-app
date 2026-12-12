// @ts-check
// @lane hygiene
// typed-since.js — has the person typed something NEW into a box while a write was out? Pure: a box is anything with a
// `value`. Settings' Work Email save and removal both ask it (an outside review, 12 Dec 2026, found each erasing a
// correction typed while its write was out); settings.spec.js drives both through the real page.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { watchTyping } from '../typed-since.js';

test('an untouched box: nothing typed, so the answer may redraw it', () => {
    const box = { value: 'g.miller' };
    const typedSince = watchTyping(box);
    assert.equal(typedSince(), false);
    assert.equal(typedSince(() => false), false, 'what counts as news cannot make an untouched box typed in');
});

test('a correction typed while the write was out is news, and is kept', () => {
    const box = { value: 'g.miller' };
    const typedSince = watchTyping(box);
    box.value = 'gareth.miller';
    assert.equal(typedSince(), true);
});

test('a change the caller calls "nothing new" is not kept — the same address retyped, or an emptied box', () => {
    const box = { value: 'g.miller' };
    const typedSince = watchTyping(box);
    box.value = 'G.MILLER';
    assert.equal(typedSince(now => now.toLowerCase() === 'g.miller'), false, 'the address just saved, in capitals');
    box.value = '   ';
    assert.equal(typedSince(now => now.trim() === ''), false, 'emptied after a removal');
    box.value = 'someone.else';
    assert.equal(typedSince(now => now.trim() === ''), true, 'a replacement typed during a removal is news');
});

test('the box is read when the write STARTS, not when the watcher is asked', () => {
    // A watcher that read the box only when asked would compare it with itself and never see typing.
    const box = { value: 'a' };
    const typedSince = watchTyping(box);
    box.value = 'b';
    assert.equal(typedSince(), true);
    box.value = 'a';
    assert.equal(typedSince(), false, 'typed back to what it held: nothing to keep');
});
