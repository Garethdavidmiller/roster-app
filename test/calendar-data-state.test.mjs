// @lane hygiene
// calendar-data-state.test.mjs — the Calendar's override-knowledge model.
//
// Organised around the two failure directions rather than around the functions, because a
// per-function suite would pass on exactly the code that produced the v20.32 bug:
//
//   showing too much  — a base roster presented as current when nobody has read the overrides.
//                       This is the shipped defect. A member on annual leave sees the shift they
//                       are not working, drawn in the app's own style with nothing to suggest
//                       anything is outstanding.
//
//   showing too little — a grid hidden behind a wait state that never clears, on a device holding
//                       perfectly good cached data. This is the failure a hasty fix produces, and
//                       it is why `cached` exists as its own state rather than being lumped in
//                       with `unknown`.
//
// Pure module: no DOM, no Firebase, no mocks. Part of test:hygiene.

import { test, describe, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { noteKnowledge, noteCheckFailed, forget, knowledgeOf, worstKnowledge, decideDisplay, showsRoster, withheldWords }
    from '../calendar-data-state.js';

const JAN = '2026-0', FEB = '2026-1', MAR = '2026-2';

beforeEach(() => forget());

describe('the four states map to four different answers — and unknown is not clear', () => {
    test('each state has its own outcome — none is a synonym for another', () => {
        // `unknown` → `loading` is the shipped bug, asserted directly: the old code treated "no cached override
        // document" as "no override exists" and drew the base roster. `cached` → `stale`, never `loading`, is the
        // over-correction guard: a device with cached data and no network must not be reduced to a spinner. And
        // only `authoritative` may be presented as current (`render`).
        assert.equal(decideDisplay('authoritative'), 'render');
        assert.equal(decideDisplay('cached'), 'stale');
        assert.equal(decideDisplay('error'), 'unavailable');
        assert.equal(decideDisplay('unknown'), 'loading');
        // Four distinct outcomes. Collapsing any pair loses something a person needs: the staleness
        // label, or the retry, or the distinction between "wait" and "this failed".
        assert.equal(new Set(['authoritative', 'cached', 'error', 'unknown'].map(decideDisplay)).size, 4);
    });
});

describe('knowledge is monotonic, because these fetches race', () => {
    test('a late cached result cannot walk an authoritative month backwards', () => {
        // The boot fetch, a navigation fetch and a manual retry can all be outstanding at once and
        // settle in any order. A late `cached` landing after `authoritative` must not re-hide a
        // grid the user is already reading.
        noteKnowledge(JAN, 'authoritative');
        noteKnowledge(JAN, 'cached');
        assert.equal(knowledgeOf(JAN), 'authoritative');
    });

    test('a late error cannot demote a month that has since succeeded', () => {
        noteKnowledge(JAN, 'authoritative');
        noteKnowledge(JAN, 'error');
        assert.equal(knowledgeOf(JAN), 'authoritative',
            'a stale failure must not unseat a newer success — the retry already won');
    });

    test('but knowledge does improve: unknown → cached → authoritative all take', () => {
        assert.equal(knowledgeOf(JAN), 'unknown');
        noteKnowledge(JAN, 'cached');        assert.equal(knowledgeOf(JAN), 'cached');
        noteKnowledge(JAN, 'authoritative'); assert.equal(knowledgeOf(JAN), 'authoritative');
    });

    test('a failed read cannot take away a saved copy already on screen', () => {
        // Holding real data beats holding none: the labelled copy stays, and the failure panel never replaces it.
        noteKnowledge(JAN, 'cached');
        noteKnowledge(JAN, 'error');
        assert.equal(knowledgeOf(JAN), 'cached');
        assert.equal(decideDisplay(knowledgeOf(JAN)), 'stale');
    });

    test('error outranks unknown, so a failed month keeps its retry', () => {
        // Both mean "not current", but only one is actionable. If a later no-op could downgrade a
        // failed month to `unknown`, its Retry would silently become a wait state.
        noteKnowledge(JAN, 'error');
        noteKnowledge(JAN, 'unknown');
        assert.equal(knowledgeOf(JAN), 'error');
        assert.equal(decideDisplay(knowledgeOf(JAN)), 'unavailable');
    });

    test('forget is a legitimate downgrade, and it is explicit', () => {
        // Used when access is lost: continuing to show a roster the session may no longer read is
        // worse than showing nothing. (One of two since 10 Nov 2026 — `noteCheckFailed` is below.)
        noteKnowledge(JAN, 'authoritative');
        forget(JAN);
        assert.equal(knowledgeOf(JAN), 'unknown');
    });

    test('forget with no argument clears everything', () => {
        noteKnowledge([JAN, FEB, MAR], 'authoritative');
        forget();
        assert.equal(worstKnowledge([JAN, FEB, MAR]), 'unknown');
    });
});

// ── THE NEWEST CHECK FAILED (10 Nov 2026, external review F1) ────────────────────────────────────
// A month read in the morning and re-checked in the afternoon with no signal stayed `authoritative`:
// the failure could not be recorded, so the grid went on being drawn as current. `noteCheckFailed`
// is the narrow downgrade for that — and narrow is the point, in both directions.
describe('a newer check that fails takes "current" away, and nothing else', () => {
    test('authoritative becomes cached: the grid stays, labelled, and is no longer "current"', () => {
        noteKnowledge(JAN, 'authoritative');
        noteCheckFailed(JAN);
        assert.equal(knowledgeOf(JAN), 'cached');
        assert.equal(decideDisplay(knowledgeOf(JAN)), 'stale', 'the labelled saved copy, never the failure panel');
        assert.equal(showsRoster(decideDisplay(knowledgeOf(JAN))), true, 'a failed re-check must not blank a good grid');
    });

    test('it moves ONLY an authoritative month — a failed check is not evidence that data exists', () => {
        // Turning `unknown` or `error` into `cached` would draw the bare base roster under a label
        // that says somebody once checked it: the original defect, with a caption.
        noteCheckFailed(JAN);
        assert.equal(knowledgeOf(JAN), 'unknown');
        noteKnowledge(FEB, 'error');
        noteCheckFailed(FEB);
        assert.equal(knowledgeOf(FEB), 'error', 'a failed month keeps its Retry');
        noteKnowledge(MAR, 'cached');
        noteCheckFailed(MAR);
        assert.equal(knowledgeOf(MAR), 'cached');
    });

    test('the next check that succeeds makes the month current again', () => {
        noteKnowledge(JAN, 'authoritative');
        noteCheckFailed(JAN);
        noteKnowledge(JAN, 'authoritative');
        assert.equal(knowledgeOf(JAN), 'authoritative');
    });

    test('it takes one key or many, like noteKnowledge — and leaves the months it was not given', () => {
        noteKnowledge([JAN, FEB, MAR], 'authoritative');
        noteCheckFailed([JAN, FEB]);
        assert.deepEqual([JAN, FEB, MAR].map(knowledgeOf), ['cached', 'cached', 'authoritative']);
    });

    test('a week with one un-confirmed month is no longer current as a whole', () => {
        noteKnowledge([JAN, FEB], 'authoritative');
        noteCheckFailed(FEB);
        assert.equal(decideDisplay(worstKnowledge([JAN, FEB])), 'stale');
    });
});

describe('a view is only as trustworthy as its least-known month', () => {
    test('a week straddling a known and an unknown month is not known', () => {
        // Team View's actual shape. Returning the BEST knowledge — or the first month's — would let
        // a half-known week render as settled, which is the same defect one surface over.
        noteKnowledge(JAN, 'authoritative');
        assert.equal(worstKnowledge([JAN, FEB]), 'unknown');
        assert.equal(decideDisplay(worstKnowledge([JAN, FEB])), 'loading');
    });

    test('all-authoritative months render; one error spoils the range', () => {
        noteKnowledge([JAN, FEB], 'authoritative');
        assert.equal(worstKnowledge([JAN, FEB]), 'authoritative');
        noteKnowledge(FEB, 'error');
        // FEB was already authoritative, so the monotonic rule protects it — the range stays good.
        assert.equal(worstKnowledge([JAN, FEB]), 'authoritative');
        // A month that has NEVER succeeded does spoil it, over a saved copy too.
        noteKnowledge(MAR, 'error');
        assert.equal(worstKnowledge([JAN, FEB, MAR]), 'error');
        forget(FEB); noteKnowledge(FEB, 'cached');
        assert.equal(worstKnowledge([FEB, MAR]), 'error');
    });

    test('a cached month drags an authoritative range down to stale, not to loading', () => {
        noteKnowledge(JAN, 'authoritative');
        noteKnowledge(FEB, 'cached');
        assert.equal(worstKnowledge([JAN, FEB]), 'cached');
        assert.equal(decideDisplay(worstKnowledge([JAN, FEB])), 'stale');
    });

    test('an empty range is unknown, not vacuously authoritative', () => {
        // `[].reduce` with an optimistic seed is the classic way this goes wrong: no months would
        // report as fully known, and a bug that produced an empty range would render confidently.
        assert.equal(worstKnowledge([]), 'unknown');
    });
});

// ── showsRoster: what the page-ready metric is allowed to call "usable" ────────────────────────
// Same two directions as the rest of this file, and the same asymmetry. Saying YES too readily is
// the shipped defect: `markPageReady` fired on the first render regardless, so the App Speed card
// timed the moment the Calendar finished deciding it had nothing to show — and did so most often
// on the SLOWEST loads, where the data had not arrived, which biases the figure in the flattering
// direction and leaves it unreadable in either. Saying NO too readily is the hasty fix: it would
// drop every offline and every cached load out of the sample, i.e. exactly the devices whose speed
// anyone would want to know about.

describe('showsRoster — is an actual roster on screen?', () => {
    // A settled read and a CACHED grid are a roster — the cached one is the most likely to be "tidied" away on the
    // reasoning that stale is not ready, but it is labelled last-known, not withheld, and an offline device sees
    // nothing else all day. A withheld grid and a failed read (a retry is not a shift) are not.
    test('the four knowledge states map through decideDisplay to withheld / roster / roster / withheld', () => {
        // Pins the two functions together rather than testing this one in isolation. A fifth
        // display state added to decideDisplay and not considered here would fall through to
        // `false` and silently stop recording readiness for whatever case it represents — an
        // absence, which is the hardest kind of gap to notice in telemetry.
        const answers = ['unknown', 'cached', 'authoritative', 'error'].map(k => {
            forget();
            noteKnowledge(JAN, /** @type {any} */ (k));
            return showsRoster(decideDisplay(knowledgeOf(JAN)));
        });
        assert.deepEqual(answers, [false, true, true, false]);
    });
});

// Team View's was a line of grey italics (the Calendar's audit, 25 Dec 2026).
test('withheldWords — the month\'s and the week\'s are one card: a wait, or what could not be loaded and why that withholds it', () => {
    for (const what of /** @type {const} */ (['month', 'week'])) {
        assert.match(withheldWords('loading', what), new RegExp(`<h2>Checking this ${what}</h2>`));
        assert.match(withheldWords('unavailable', what), new RegExp(`Couldn’t check this ${what}.*so this ${what} isn’t shown`));
    }
});
