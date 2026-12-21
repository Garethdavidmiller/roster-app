// @lane hygiene
/**
 * calendar-doc-access.test.mjs — the DOCUMENT gate's own half: its subscribers.
 * Run: node scripts/run-tests.mjs test/calendar-doc-access.test.mjs   (part of `npm run test:hygiene`)
 *
 * OPEN WHEN IT SHOULD BE SHUT is the expensive direction and it is silent: a Huddle the local cache
 * still holds paints for whoever picked up the phone, and no rule on the server can see the read.
 * SHUT WHEN IT SHOULD BE OPEN costs a tap: a "sign in to read this" message over a document the
 * reader is entitled to.
 *
 * THE GATE KEEPS NO ANSWER AND HAS NO WRITE. It reads calendar-access-state.js, so its ANSWER — shut as
 * loaded (sampled at import, through `hasDocumentAccess` and the frozen `documentAccess` handle alike), opened
 * only by a literal `true`, told once per CHANGE and not again for a grant over an open Calendar — is pinned in
 * calendar-access-state.test.mjs, beside the roster gate, so the two are asked the same questions at once.
 * What is left here is the subscriber list the gate keeps of its own.
 */
import { describe, test, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { hasDocumentAccess, onDocumentAccess, documentAccess, _clearDocumentSubscribersForTests }
    from '../calendar-doc-access.js';
import { setCalendarAccess } from '../calendar-access-state.js';

// The subscribers go FIRST, so none hears the shut that follows.
beforeEach(() => { _clearDocumentSubscribersForTests(); setCalendarAccess(false); });

describe('the document gate\'s subscribers', () => {
    test('the test seam drops the subscribers and shuts NOTHING — this gate has no write of its own', () => {
        // The seam used to shut the state as well. A gate that can write is a second name for
        // locking the whole Calendar, so the write went and the tests shut the state themselves.
        let told = 0;
        onDocumentAccess(() => { told++; });
        setCalendarAccess(true);
        _clearDocumentSubscribersForTests();
        assert.equal(hasDocumentAccess(), true, 'the seam shut the state — the document gate must not be able to');
        setCalendarAccess(false);
        assert.equal(told, 1, 'a dropped subscriber still heard the shut');
    });

    test('a throwing subscriber does not stop the next one hearing that access is GONE', () => {
        const heard = [];
        const orig = console.error; console.error = () => {};
        try {
            onDocumentAccess(() => { throw new Error('boom'); });
            onDocumentAccess(open => heard.push(open));
            setCalendarAccess(true);
            setCalendarAccess(false);
        } finally { console.error = orig; }
        assert.deepEqual(heard, [true, false], 'the viewer behind the broken subscriber must still lock');
    });

    test('unsubscribing works, and the shared handle reads the same state', () => {
        let calls = 0;
        const off = onDocumentAccess(() => { calls++; });
        off();
        setCalendarAccess(true);
        assert.equal(calls, 0);
        assert.equal(documentAccess.has(), true);
    });
});
