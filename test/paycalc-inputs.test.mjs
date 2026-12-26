// @lane hygiene
// Tests for paycalc-inputs.js — the DOM-pure form-field readers + live decimal hint extracted
// from paycalc-app.js (v18.60, review item 10). No module mocks: the helpers read a global
// `document`, so we install a minimal fake DOM. Part of test:hygiene.
import { test, describe, mock } from 'node:test';
import assert from 'node:assert/strict';
import { numVal, pctVal, intVal, hhmmDec, hmPair, clampMins, _decHintEl, decPreview, wireIosTap, decimalHoursText, commitFocusedField,
    paintTaxCodeWarning, hoursTextToHM, hoursTextReads, paintHoursWarning, HOURS_UNREADABLE, minutesTextReads, MINUTES_UNREADABLE, tooManyHoursWords, setHtml } from '../paycalc-inputs.js';

// ── Minimal fake DOM ───────────────────────────────────────────────────────────
class FakeEl {
  constructor(tag = 'div') {
    this.tagName = tag;
    this.value = '';
    this.className = '';
    this.hidden = false;
    this.textContent = '';
    this._attrs = {};
    this.children = [];
    this.parentElement = null;
  }
  setAttribute(k, v) { this._attrs[k] = v; }
  appendChild(c) { c.parentElement = this; this.children.push(c); return c; }
  _hasClass(sel) { return ('.' + this.className) === sel || this.className.split(' ').map(c => '.' + c).includes(sel); }
  closest(sel) { let n = this; while (n) { if (n._hasClass(sel)) return n; n = n.parentElement; } return null; }
  querySelector(sel) { return this.children.find(c => c._hasClass(sel)) || null; }
}

/** Install a fresh fake document; `byId` maps id → FakeEl. Returns a createElement spy count via el.tagName. */
function installDom(byId = {}) {
  global.document = {
    getElementById: (id) => byId[id] ?? null,
    createElement: (tag) => new FakeEl(tag),
  };
  return byId;
}

function field(value) { const e = new FakeEl('input'); e.value = value; return e; }

// ── numVal ──────────────────────────────────────────────────────────────────────
test('numVal parses a plain number, and smart-hyphen / missing element cases', () => {
  installDom({ a: field('12.5'), neg: field('−5') /* minus sign */ });
  assert.equal(numVal('a'), 12.5);
  assert.equal(numVal('neg'), -5);          // parseSmartFloat normalises the unicode minus
  assert.equal(numVal('missing'), 0);       // absent element → '' → 0
});

// ── pctVal (the Pay rise % box) ──────────────────────────────────────────────────
// The box is a percentage, and a member types its unit as often as not. The money reader takes "3.6%"
// for no number at all — 0 — so without the strip a typed "3.6%" is a 0% rise, and back pay of £0.00
// worked from it. Nothing read this function: with the strip deleted the whole Node pay suite passed.
test('pctVal reads a percentage with or without its own % sign', () => {
  installDom({ bare: field('3.6'), unit: field('3.6%'), spaced: field('3.6% '), junk: field('abc%') });
  assert.equal(pctVal('bare'), 3.6);
  assert.equal(pctVal('unit'), 3.6, 'the box\'s own unit was read as junk');
  assert.equal(pctVal('spaced'), 3.6);
  assert.equal(pctVal('junk'), 0);
  assert.equal(pctVal('missing'), 0);
});

// ── intVal (floors at 0, integers only) ──────────────────────────────────────────
test('intVal floors negatives to 0 and truncates to an integer', () => {
  installDom({ h: field('8'), frac: field('7.9'), neg: field('-5'), junk: field('abc') });
  assert.equal(intVal('h'), 8);
  assert.equal(intVal('frac'), 7);   // parseInt truncates
  assert.equal(intVal('neg'), 0);    // Math.max(0, …) floor
  assert.equal(intVal('junk'), 0);
});

// ── hhmmDec (hours + minutes → decimal) ──────────────────────────────────────────
// A DECIMAL IN THE HOURS BOX, BEFORE BLUR (72-hour review). "7.5" is split into 7h 30m on blur,
// but every keystroke before that recalculates — and the read was parseInt, so the live estimate
// priced 7h, and an autosave while the field still held focus stored 7h. The read now mirrors the
// blur split exactly (the minutes box is REPLACED by the fraction, as the blur does), so what is
// priced, what is stored and what the member sees after blur are the same number.
test('hhmmDec / hmPair read a decimal hours value the way the blur split will', () => {
  installDom({ h: field('7.5'), m: field('') });
  assert.equal(hhmmDec('h', 'm'), 7.5, 'a typed 7.5 prices as 7.5 hours, not 7');
  assert.deepEqual(hmPair('h', 'm'), { h: 7, m: 30 });
  installDom({ h: field('7.5'), m: field('15') });
  assert.deepEqual(hmPair('h', 'm'), { h: 7, m: 30 }, 'the blur replaces the minutes — so does the read');
  installDom({ h: field('7.999'), m: field('') });
  assert.deepEqual(hmPair('h', 'm'), { h: 8, m: 0 }, 'a fraction that rounds to 60m carries');
  installDom({ h: field('-2.5'), m: field('') });
  assert.equal(hhmmDec('h', 'm'), 0, 'hours can never be negative');
  installDom({ h: field('8'), m: field('45') });
  assert.deepEqual(hmPair('h', 'm'), { h: 8, m: 45 }, 'no decimal → the two fields as typed');
});

// A desk keyboard can type a clock time into the hours box, and parseInt stopped at the colon: "7:30"
// was priced and saved as 7h while the box went on reading 7:30 (whole-app review, Nov 2026).
test('an hours box holding a clock time reads as hours and minutes — priced, previewed and split alike', () => {
  for (const [typed, want] of [['7:30', { h: 7, m: 30 }], [' 7:30 ', { h: 7, m: 30 }], ['7:5', { h: 7, m: 5 }],
                               [':30', { h: 0, m: 30 }], ['7:0', { h: 7, m: 0 }], ['7:75', { h: 7, m: 59 }]]) {
    assert.deepEqual(hoursTextToHM(typed), want, JSON.stringify(typed));
  }
  for (const typed of ['', '7', ':', 'abc', '.', ',', ' . ']) assert.equal(hoursTextToHM(typed), null, `${JSON.stringify(typed)} is not more than whole hours`);
  assert.deepEqual(hoursTextToHM('7.5'), { h: 7, m: 30 }, 'the decimal reading is the same reader');
  assert.deepEqual(hoursTextToHM('7,5'), { h: 7, m: 30 }, 'and the decimal comma');
  // A SEPARATOR WITH NOTHING AFTER IT IS WHOLE HOURS, AND THE MINUTES BOX STANDS (Pay review, 22 Dec 2026). Read as
  // "8h 0m" it replaced the minutes: 7h 30m with its hours retyped as "8." was priced, saved and split as 8h 00m.
  // Never 0h either: the shared parser holds a trailing comma as unfinished money (0).
  for (const typed of ['8.', '8,', '8:', '0.']) {
    installDom({ h: field(typed), m: field('30') });
    assert.deepEqual(hmPair('h', 'm'), { h: parseInt(typed, 10), m: 30 }, `${JSON.stringify(typed)} beside 30 minutes`);
    assert.equal(hoursTextToHM(typed), null, `${JSON.stringify(typed)}: the blur split must leave the minutes box alone`);
  }
  assert.equal(decimalHoursText('7,'), '7 hrs', 'and the Decimal Hours Converter still answers a trailing comma');
  installDom({ h: field('.'), m: field('30') });
  assert.deepEqual(hmPair('h', 'm'), { h: 0, m: 30 }, 'a separator alone in the hours box keeps the minutes box');
  installDom({ h: field('7:30'), m: field('15') });
  assert.deepEqual(hmPair('h', 'm'), { h: 7, m: 30 }, 'the minutes box is replaced, as the blur split will');
  assert.equal(hhmmDec('h', 'm'), 7.5);
  const hint = new FakeEl('div');
  const col = new FakeEl('div'); const wrap = new FakeEl('div'); wrap.className = 'hhmm-wrap';
  const h = field('7:30'); col.appendChild(wrap); wrap.appendChild(h); col.appendChild(hint); hint.className = 'hhmm-dec-hint';
  installDom({ h });
  decPreview('h');
  assert.equal(hint.textContent, '= 7h 30m', 'the live preview shows it before the split');
  assert.equal(hint.hidden, false);
});

// ── clampMins (rewrites only when out of range) ──────────────────────────────────
test('clampMins clamps an out-of-range minute to 59 and leaves valid/typed values alone', () => {
  const els = installDom({ over: field('75'), ok: field('30'), typed: field('05'), empty: field('') });
  clampMins('over');  assert.equal(els.over.value, '59');   // clamped
  clampMins('ok');    assert.equal(els.ok.value, '30');     // unchanged
  clampMins('typed'); assert.equal(els.typed.value, '05');  // valid → NOT rewritten (preserves "05")
  clampMins('empty'); assert.equal(els.empty.value, '');    // NaN → no rewrite
  clampMins('missing');                                     // absent → no throw
});

// ── _decHintEl (lazy hint element under the hrs:mins pair) ────────────────────────
test('_decHintEl finds/creates the hint only when asked, and returns null on missing markup', () => {
  const wrap = new FakeEl('div'); wrap.className = 'hhmm-wrap';
  const col = new FakeEl('div'); col.appendChild(wrap);   // wrap.parentElement = col
  const h = field('7.5'); wrap.appendChild(h);            // h.closest('.hhmm-wrap') = wrap
  installDom({ h });

  assert.equal(_decHintEl('h', false), null);             // make=false and none exists → null
  const created = _decHintEl('h', true);                  // make=true → creates + appends to col
  assert.ok(created);
  assert.equal(created.className, 'hhmm-dec-hint');
  assert.equal(col.children.includes(created), true);
  assert.equal(_decHintEl('h', false), created);          // second call finds the same one

  installDom({ lone: field('7.5') });                     // no .hhmm-wrap ancestor
  assert.equal(_decHintEl('lone', true), null);
});

// ── decPreview (live "= 7h 30m" while typing a decimal) ──────────────────────────
test('decPreview writes the hh/mm hint for a decimal and hides it for a whole number', () => {
  const wrap = new FakeEl('div'); wrap.className = 'hhmm-wrap';
  const col = new FakeEl('div'); col.appendChild(wrap);
  const h = field('7.5'); wrap.appendChild(h);
  installDom({ h });

  decPreview('h');
  const hint = col.querySelector('.hhmm-dec-hint');
  assert.ok(hint);
  assert.equal(hint.textContent, '= 7h 30m');
  assert.equal(hint.hidden, false);

  h.value = '8';           // no decimal point → hint hidden
  decPreview('h');
  assert.equal(hint.hidden, true);
});

// A DECIMAL COMMA (whole-app review, Oct 2026). A phone set to a decimal-comma region offers "," on
// the decimal keypad, and "7,5" priced 7h — the preview and the blur split looked for "." only.
test('a decimal COMMA in an hours box is read as the point, by the read and by the preview', () => {
  installDom({ h: field('7,5'), m: field('') });
  assert.deepEqual(hmPair('h', 'm'), { h: 7, m: 30 });
  assert.equal(hhmmDec('h', 'm'), 7.5);
  const wrap = new FakeEl('div'); wrap.className = 'hhmm-wrap';
  const col = new FakeEl('div'); col.appendChild(wrap);
  const h = field('7,5'); wrap.appendChild(h);
  installDom({ h });
  decPreview('h');
  assert.equal(col.querySelector('.hhmm-dec-hint')?.textContent, '= 7h 30m');
});

// ── decimalHoursText (the Decimal Hours Converter card) ──────────────────────────
// The iPhone audit (7 Nov 2026): the converter was the one figure box still reading with a bare
// parseFloat, so "7,5" from a decimal-comma keypad answered "7 hrs" — half an hour short, on the card
// whose whole job is the conversion. Its blank and unreadable answers are pinned too, because the
// comma-aware parser that floors to 0 would have turned both into "0 mins".
describe('decimalHoursText — the converter card reads what the member typed', () => {
  test('the three shapes of the answer, singular and plural', () => {
    assert.equal(decimalHoursText('8'), '8 hrs');
    assert.equal(decimalHoursText('1'), '1 hr');
    assert.equal(decimalHoursText('0.5'), '30 mins');
    assert.equal(decimalHoursText('1.0167'), '1 hr 1 min');
    assert.equal(decimalHoursText('7.999'), '8 hrs', 'a fraction that rounds to 60 minutes carries');
  });
  test('nothing usable answers "–", never a made-up "0 mins"', () => {
    assert.equal(decimalHoursText(''), '–');
    assert.equal(decimalHoursText('   '), '–');
    assert.equal(decimalHoursText('abc'), '–');
    assert.equal(decimalHoursText('-2'), '–', 'hours are never negative');
    assert.equal(decimalHoursText('0'), '0 mins', 'a typed zero is still an answer');
  });
  test('a clock time is already hours and minutes, and a half-read number answers nothing', () => {
    // The parser stops at the first character it cannot use: "7:30" answered "7 hrs" and "1e3"
    // answered "1000 hrs" (whole-app check, 10 Nov 2026).
    assert.equal(decimalHoursText('7:30'), '7 hrs 30 mins');
    assert.equal(decimalHoursText(':45'), '45 mins');
    assert.equal(decimalHoursText('7:05'), '7 hrs 5 mins');
    assert.equal(decimalHoursText('7:75'), '–', 'no clock reads 75 minutes');
    assert.equal(decimalHoursText('1e3'), '–', 'not "1000 hrs"');
    assert.equal(decimalHoursText('7.5h'), '–');
    assert.equal(decimalHoursText('.5'), '30 mins', 'a leading point is still a number');
    assert.equal(decimalHoursText(' 7.5 '), '7 hrs 30 mins', 'spaces around it are not');
  });
});

// ── wireIosTap (v21.66) ──────────────────────────────────────────────────────────────────────────
// Organised by the two ways this wiring can be wrong, both of which shipped or nearly shipped:
// the tap NOT firing (the original iOS defect — click cancelled by the keyboard dismissal, so
// "Replace with calendar values" silently did nothing), and firing when it MUST NOT — twice for
// one tap (touchend + the synthesised click), or on a scroll flick that happens to end on a
// full-width destructive button. A suite asserting only "the action runs" would pass on exactly
// the unguarded touchend implementation these guards exist to prevent.
describe('wireIosTap — guarded touch/click wiring', () => {
    /** Minimal event-capable element. */
    function fakeEl() {
        const listeners = {};
        return {
            addEventListener: (type, fn) => { (listeners[type] ??= []).push(fn); },
            fire: (type, e) => (listeners[type] ?? []).forEach(fn => fn(e)),
        };
    }
    const touch = (x, y) => ({ clientX: x, clientY: y });
    const touchEv = (...touches) => ({ touches, preventDefault: mock.fn() });

    test('a mouse click fires the action exactly once, with the event', () => {
        const el = fakeEl();
        const calls = [];
        wireIosTap(/** @type {any} */ (el), e => calls.push(e));
        const ev = { type: 'click' };
        el.fire('click', ev);
        assert.equal(calls.length, 1);
        assert.equal(calls[0], ev);
    });

    test('a clean tap fires ONCE from touchend, suppresses the synthesised click, and swallows one anyway sent', () => {
        const el = fakeEl();
        let calls = 0;
        wireIosTap(/** @type {any} */ (el), () => { calls++; });
        el.fire('touchstart', touchEv(touch(10, 10)));
        const end = touchEv();
        el.fire('touchend', end);
        assert.equal(calls, 1, 'touchend runs the action — the path iOS cannot cancel');
        assert.equal(end.preventDefault.mock.callCount(), 1, 'the synthesised click is suppressed at source');
        el.fire('click', {});   // a browser that synthesises one anyway
        assert.equal(calls, 1, 'the synthesised click must not run the action a second time');
        el.fire('click', {});   // a LATER real click (new gesture) must still work
        assert.equal(calls, 2);
    });

    for (const [title, to, want] of [
        ['a scroll flick that ends on the element does NOT fire — destructive buttons are wide', touch(10, 60), 0],   // 40px — a scroll, not a tap
        ['finger jitter within the slop still counts as a tap', touch(14, 95), 1],   // 5px — nobody's finger is a stylus
    ]) {
        test(title, () => {
            const el = fakeEl();
            let calls = 0;
            wireIosTap(/** @type {any} */ (el), () => { calls++; });
            el.fire('touchstart', touchEv(touch(10, 100)));
            el.fire('touchmove', touchEv(to));
            el.fire('touchend', touchEv());
            assert.equal(calls, want);
        });
    }

    // THE BRANCH THE IMPLEMENTATION WAS WRITTEN FOR, AND THE ONE NOTHING TESTED (v21.78, external
    // review). `preventDefault()` exists precisely because the synthesised click often never
    // arrives — and the old duplicate guard was a boolean that only that click could clear. When it
    // did not arrive the flag stayed set for ever, and the next genuine activation (a mouse click,
    // or Enter on a hybrid device) was swallowed once, silently. Every existing case above fires
    // the synthetic click, so they all passed on the defect.
    test('a touch with NO synthetic click does not swallow the next genuine click', () => {
        mock.timers.enable({ apis: ['Date'] });
        try {
            const el = fakeEl();
            let calls = 0;
            wireIosTap(/** @type {any} */ (el), () => { calls++; });
            el.fire('touchstart', touchEv(touch(10, 10)));
            el.fire('touchend', touchEv());
            assert.equal(calls, 1);
            // No click follows — iOS cancelled it, which is the whole reason this helper exists.
            mock.timers.tick(5000);
            el.fire('click', {});
            assert.equal(calls, 2, 'a later real click must always work');
        } finally { mock.timers.reset(); }
    });

    test('the echo of a tap is still suppressed when it does arrive', () => {
        mock.timers.enable({ apis: ['Date'] });
        try {
            const el = fakeEl();
            let calls = 0;
            wireIosTap(/** @type {any} */ (el), () => { calls++; });
            el.fire('touchstart', touchEv(touch(10, 10)));
            el.fire('touchend', touchEv());
            mock.timers.tick(120);          // a synthesised click trails its touch closely
            el.fire('click', {});
            assert.equal(calls, 1, 'one tap is one action');
        } finally { mock.timers.reset(); }
    });

    // A THIRD way to be wrong, found in the v21.77 regression check: firing when the control is
    // DISABLED. The browser suppresses `click` on a disabled button, which is why every other
    // control on the page can trust `disabled` — it does not suppress touch events, so the
    // touchend route added for iOS walked straight past it. The result would have been a
    // greyed-out button that works on a phone and not on a desktop.
    test('a disabled control does not act — on either path', () => {
        const el = fakeEl();
        let calls = 0;
        wireIosTap(/** @type {any} */ (el), () => { calls++; });
        el.disabled = true;
        el.fire('touchstart', touchEv(touch(10, 10)));
        el.fire('touchend', touchEv());
        assert.equal(calls, 0, 'touchend must respect disabled, since the browser will not');
        el.fire('click', {});
        assert.equal(calls, 0);
        // Checked at EVENT time, not wiring time: consumers toggle `disabled` while the page runs.
        el.disabled = false;
        el.fire('touchstart', touchEv(touch(10, 10)));
        el.fire('touchend', touchEv());
        assert.equal(calls, 1, 're-enabling must restore the control without re-wiring it');
    });

    test('aria-disabled is honoured too — not every inert control is a <button>', () => {
        const el = fakeEl();
        el.getAttribute = (/** @type {string} */ n) => (n === 'aria-disabled' ? 'true' : null);
        let calls = 0;
        wireIosTap(/** @type {any} */ (el), () => { calls++; });
        el.fire('touchstart', touchEv(touch(10, 10)));
        el.fire('touchend', touchEv());
        el.fire('click', {});
        assert.equal(calls, 0);
    });

    test('a multi-finger gesture is never a tap', () => {
        const el = fakeEl();
        let calls = 0;
        wireIosTap(/** @type {any} */ (el), () => { calls++; });
        el.fire('touchstart', touchEv(touch(10, 10), touch(50, 50)));
        el.fire('touchend', touchEv());
        assert.equal(calls, 0);
    });

    // releaseFocus (the iPhone audit, 7 Nov 2026). The preventDefault() that stops the duplicate
    // click also cancels the tap's move of focus, so on the touch path the field being typed in kept
    // it — and the prior-year Holiday Pay Premium, which commits only on `change`, committed AFTER the
    // arrow had moved the page to another tax year. The ORDER is the property: blur, then act.
    test('releaseFocus: the touch path lets go of the field BEFORE it acts', () => {
        const order = [];
        global.document = /** @type {any} */ ({ activeElement: { tagName: 'INPUT', blur: () => order.push('blur') } });
        const el = fakeEl();
        wireIosTap(/** @type {any} */ (el), () => order.push('action'), { releaseFocus: true });
        el.fire('touchstart', touchEv(touch(10, 10)));
        el.fire('touchend', touchEv());
        assert.deepEqual(order, ['blur', 'action'], 'a field that commits on leaving must commit where it was typed');
    });

    test('without it, the field keeps the focus — the ± sign button, whose box is still being typed in', () => {
        let blurred = 0;
        global.document = /** @type {any} */ ({ activeElement: { tagName: 'INPUT', blur: () => { blurred++; } } });
        const el = fakeEl();
        let calls = 0;
        wireIosTap(/** @type {any} */ (el), () => { calls++; });
        el.fire('touchstart', touchEv(touch(10, 10)));
        el.fire('touchend', touchEv());
        assert.equal(calls, 1);
        assert.equal(blurred, 0);
    });
});

// ── commitFocusedField (the iPhone audit, 7 Nov 2026) ─────────────────────────────────────────────
describe('commitFocusedField — let go of the field in hand, and only a field', () => {
    for (const tagName of ['INPUT', 'TEXTAREA', 'SELECT']) {
        test(`a focused ${tagName} is blurred, so what it commits on leaving commits now`, () => {
            let blurred = 0;
            global.document = /** @type {any} */ ({ activeElement: { tagName, blur: () => { blurred++; } } });
            commitFocusedField();
            assert.equal(blurred, 1);
        });
    }
    test('a focused button or bar keeps its focus — there is nothing in it to commit', () => {
        let blurred = 0;
        for (const tagName of ['BUTTON', 'DIV', 'BODY']) {
            global.document = /** @type {any} */ ({ activeElement: { tagName, blur: () => { blurred++; } } });
            commitFocusedField();
        }
        assert.equal(blurred, 0);
    });
    test('nothing focused is not an error', () => {
        global.document = /** @type {any} */ ({ activeElement: null });
        assert.doesNotThrow(() => commitFocusedField());
    });
});

// ── paintTaxCodeWarning (whole-app review, Nov 2026) ──────────────────────────────────────────────
// A code computeTax does not recognise is priced on the standard 1257L allowance; until this, only the
// "Check against your payslip" line said so. The box now says it too — and not while it is being
// typed in, when every code is briefly unrecognised ("1257" on the way to "1257L").
describe('paintTaxCodeWarning — an unrecognised tax code said under the box it was typed in', () => {
    /** A node with just enough of the DOM for the painter and setStatus. */
    class Node {
        constructor(tag = 'div') {
            this.tagName = tag.toUpperCase(); this.children = []; this.parentElement = null; this._attrs = {};
            this.id = ''; this.className = ''; this._text = ''; this.ownerDocument = global.document;
            const cls = new Set();
            this.classList = { toggle: (c, on) => { if (on) cls.add(c); else cls.delete(c); }, contains: c => cls.has(c) };
        }
        get textContent() { return this._text + this.children.map(c => c.textContent).join(''); }
        set textContent(v) { this._text = String(v); this.children = []; }
        setAttribute(k, v) { this._attrs[k] = String(v); }
        removeAttribute(k) { delete this._attrs[k]; }
        getAttribute(k) { return this._attrs[k] ?? null; }
        appendChild(c) { c.parentElement = this; this.children.push(c); return c; }
        append(c) { this.appendChild(c); }
        closest(sel) { let n = this; while (n) { if (sel === '.field' && n.className === 'field') return n; n = n.parentElement; } return null; }
    }
    /** The Settings field: a `.field` holding the box. @param {boolean} focused */
    function settingsField(focused) {
        const nodes = /** @type {Record<string, any>} */ ({});
        global.document = /** @type {any} */ ({
            getElementById: (/** @type {string} */ id) => nodes[id] ?? null,
            createElement: (/** @type {string} */ t) => { const n = new Node(t); n.ownerDocument = global.document; return n; },
            createTextNode: (/** @type {string} */ s) => ({ textContent: s }),
        });
        const wrap = new Node('div'); wrap.className = 'field';
        const input = new Node('input'); input.id = 'taxCode'; wrap.appendChild(input);
        nodes.taxCode = input;
        const realAppend = wrap.appendChild.bind(wrap);
        wrap.appendChild = (/** @type {any} */ c) => { if (c.id) nodes[c.id] = c; return realAppend(c); };
        /** @type {any} */ (global.document).activeElement = focused ? input : null;
        return { wrap, input, warn: () => nodes.taxCodeWarn ?? null };
    }

    test('an unrecognised code, the box left: the warning is built, shown, and names the box', () => {
        const f = settingsField(false);
        paintTaxCodeWarning({ code: 'OT', recognised: false });
        const w = f.warn();
        assert.ok(w, 'the warning is built on first need');
        assert.equal(w.parentElement, f.wrap, 'under the box, in its field');
        assert.equal(w.classList.contains('show'), true);
        assert.match(w.textContent, /doesn’t recognise this tax code/);
        assert.match(w.textContent, /standard 1257L allowance/);
        assert.match(w.textContent, /zero, not the letter O/, 'the commonest slip is named');
        assert.equal(w.children[0].getAttribute('aria-hidden'), 'true', 'the ⚠ is kept out of the announcement');
        assert.equal(f.input.getAttribute('aria-describedby'), 'taxCodeWarn', 'a screen reader hears it on the box');
        assert.equal(f.input.getAttribute('aria-invalid'), 'true', 'the box itself is marked, which draws its red edge');
        assert.equal(w.classList.contains('is-fault'), true, 'the line is the error’s ink, not a caution’s');
    });

    test('held back while the box has focus — every code is briefly unrecognised as it is typed', () => {
        const f = settingsField(true);
        paintTaxCodeWarning({ code: '1257', recognised: false });
        assert.equal(f.warn(), null, 'nothing is built while typing');
        /** @type {any} */ (global.document).activeElement = null;   // the box is left
        paintTaxCodeWarning({ code: '1257', recognised: false });
        assert.equal(f.warn()?.classList.contains('show'), true);
        assert.match(f.warn().textContent, /ends in a letter/, 'a code of numbers alone is told what is missing');
        /** @type {any} */ (global.document).activeElement = f.input;   // back in the box to fix it
        paintTaxCodeWarning({ code: '1257', recognised: false });
        assert.equal(f.warn().classList.contains('show'), false);
        assert.equal(f.warn().textContent, '');
    });

    test('a recognised code shows nothing, and clears a warning already there', () => {
        const f = settingsField(false);
        paintTaxCodeWarning({ code: '1257L', recognised: true });
        assert.equal(f.warn(), null, 'nothing to say, nothing built');
        paintTaxCodeWarning({ code: 'OT', recognised: false });
        paintTaxCodeWarning({ code: '0T', recognised: true });
        assert.equal(f.warn().classList.contains('show'), false);
        assert.equal(f.warn().textContent, '');
    });

    test('no Tax Code box on the page is not an error', () => {
        global.document = /** @type {any} */ ({ getElementById: () => null, activeElement: null });
        assert.doesNotThrow(() => paintTaxCodeWarning({ code: 'OT', recognised: false }));
    });
});

// ── AN HOURS BOX THAT CANNOT BE READ PRICES NOTHING, AND SAYS SO (owner's call O2 on the shell audit, 16 Dec 2026) ──
// "7 30", "7h30" and "1e3" fell to parseInt: priced and stored as 7, 7 and 1 hours while the box showed the text,
// with no preview and no split — what was priced and what was seen disagreed. Now: no hours from it (its minutes
// box still reads), never a truncation, and a ⚠ under the row until it reads.
describe('an hours box whose text cannot be read', () => {
    test('hoursTextReads: blank, whole, decimal, clock — and the shapes each passes through as it is typed', () => {
        for (const ok of ['', '  ', '7', '07', '7.5', '7,5', '.5', ',5', '7.', '.', '7:30', '7:', ':30', ':', '7:5', '140'])
            assert.equal(hoursTextReads(ok), true, JSON.stringify(ok));
        for (const bad of ['7 30', '7h30', '7h', '1e3', '-5', '−5', '+5', '7.5.3', '7:300', '7:3:0', 'abc', '7.5h', '£7'])
            assert.equal(hoursTextReads(bad), false, JSON.stringify(bad));
    });
    test('it prices NO hours — never parseInt\'s truncation — and its minutes box still reads', () => {
        for (const raw of ['7 30', '7h30', '1e3', '-5', '7.5.3']) {
            installDom({ h: field(raw), m: field('15') });
            assert.deepEqual(hmPair('h', 'm'), { h: 0, m: 15 }, `${JSON.stringify(raw)} was priced as hours`);
            assert.equal(hhmmDec('h', 'm'), 0.25);
        }
    });
    test('a minutes box is held to the same: "3O" is no minutes, never 3, and its hours still read', () => {
        for (const ok of ['', ' ', '0', '5', '05', '59']) assert.equal(minutesTextReads(ok), true, JSON.stringify(ok));
        for (const bad of ['3O', 'O5', '-5', '1.', '1e']) {
            assert.equal(minutesTextReads(bad), false, JSON.stringify(bad));
            installDom({ h: field('7'), m: field(bad) });
            assert.deepEqual(hmPair('h', 'm'), { h: 7, m: 0 }, `${JSON.stringify(bad)} was priced as minutes`);
        }
    });
    test('…and is never split on leaving, nor previewed', () => {
        assert.equal(hoursTextToHM('7.5.3'), null, '"7.5.3" was read as 7h 30m');
        assert.equal(hoursTextToHM('7 30'), null);
        const wrap = new FakeEl('div'); wrap.className = 'hhmm-wrap';
        const col = new FakeEl('div'); col.appendChild(wrap);
        const h = field('7.5'); wrap.appendChild(h);
        installDom({ h });
        decPreview('h');
        const hint = col.querySelector('.hhmm-dec-hint');
        assert.equal(hint.hidden, false, 'premise: "7.5" is previewed');
        h.value = '7.5.3';
        decPreview('h');
        assert.equal(hint.hidden, true, '"7.5.3" was previewed as a time it does not read as');
    });
    /** An hours row: `.hours-row` > `.h-info` + the column with the box, as paycalc.html draws it. */
    class Node {
        constructor(tag = 'div') {
            this.tagName = tag.toUpperCase(); this.children = []; this.parentElement = null; this._attrs = {};
            this.id = ''; this.className = ''; this._text = ''; this.value = ''; this.ownerDocument = global.document;
            const cls = new Set();
            this.classList = { toggle: (c, on) => { if (on) cls.add(c); else cls.delete(c); }, contains: c => cls.has(c) };
            this.writes = 0;
        }
        get textContent() { return this._text + this.children.map(c => c.textContent).join(''); }
        set textContent(v) { this._text = String(v); this.children = []; this.writes++; }
        setAttribute(k, v) { this._attrs[k] = String(v); }
        removeAttribute(k) { delete this._attrs[k]; }
        getAttribute(k) { return this._attrs[k] ?? null; }
        appendChild(c) { c.parentElement = this; this.children.push(c); if (c.id) rowNodes[c.id] = c; return c; }
        append(c) { this.appendChild(c); }
        closest(sel) { let n = this; while (n) { if (n.className === sel.slice(1)) return n; n = n.parentElement; } return null; }
        querySelector(sel) { return this.children.find(c => c.className === sel.slice(1)) ?? null; }
    }
    /** @type {Record<string, any>} */ let rowNodes = {};
    function hoursRow(/** @type {string} */ value, /** @type {string|null} */ describedBy = null, id = 'satH') {
        rowNodes = {};
        global.document = /** @type {any} */ ({
            getElementById: (/** @type {string} */ id) => rowNodes[id] ?? null,
            createElement: (/** @type {string} */ t) => { const n = new Node(t); n.ownerDocument = global.document; return n; },
            createTextNode: (/** @type {string} */ x) => ({ textContent: x }),
        });
        const row = new Node(); row.className = 'hours-row';
        const info = new Node(); info.className = 'h-info'; row.appendChild(info);
        const col = new Node(); row.appendChild(col);
        const input = new Node('input'); input.id = id; input.value = value; col.appendChild(input);
        if (describedBy) input.setAttribute('aria-describedby', describedBy);
        return { info, input, warn: () => rowNodes[`${id}Unreadable`] ?? null };
    }
    test('paintHoursWarning: built under the row, shown, spoken without its ⚠, and named by the box', () => {
        const r = hoursRow('7h30', 'satWarn');
        paintHoursWarning('satH');
        const w = r.warn();
        assert.ok(w, 'built on first need');
        assert.equal(w.parentElement, r.info, 'in the row\'s text, under the box');
        assert.equal(w.className, 'val-warn', 'the Tax Code box\'s style');
        assert.equal(w.getAttribute('role'), 'status');
        assert.equal(w.classList.contains('show'), true);
        assert.equal(w.textContent, HOURS_UNREADABLE);
        assert.equal(HOURS_UNREADABLE, '⚠ Hours need a number like 7, 7.5 or 7:30');
        assert.equal(w.children[0].getAttribute('aria-hidden'), 'true');
        assert.equal(r.input.getAttribute('aria-describedby'), 'satWarn satHUnreadable', 'the cap warning the box already names is kept');
        assert.equal(r.input.getAttribute('aria-invalid'), 'true', 'the box itself is marked, which draws its red edge');
    });
    test('setHtml: the same markup leaves what is there alone; another, or a change made since, is written', () => {
        let writes = 0, html = '';
        const el = /** @type {any} */ ({ get innerHTML() { return html; }, set innerHTML(v) { html = v.replace("'", '"'); writes++; } });
        setHtml(el, "<b x='1'>"); setHtml(el, "<b x='1'>");
        assert.equal(writes, 1, 'judged on what was given, not on how the browser writes it back');
        setHtml(el, '<i>'); assert.deepEqual([writes, html], [2, '<i>']);
        html = '<i disabled>';   // a button locked where it stands
        setHtml(el, '<i>'); assert.deepEqual([writes, html], [3, '<i>']);
    });
    // A phone's number pad has no colon: "730" for half past seven was 730 hours, £13,744, and "Entries saved" (audit, 26 Dec 2026).
    test('more hours than four weeks can hold is said, as a caution: the figure stands', () => {
        assert.equal(tooManyHoursWords('730', 730), '⚠ That’s 730 hours in four weeks. For 7 hrs 30 mins, use both boxes.');
        assert.equal(tooManyHoursWords('100', 100), '⚠ That’s 100 hours in four weeks. For 1 hr, type 1.');
        for (const [text, hours] of /** @type {[string, number][]} */ ([['999', 999], ['999999', 999999], ['2530', 2530], ['010', 100]])) assert.match(tooManyHoursWords(text, hours), /weeks\. Check it\.$/, text);
        assert.equal(tooManyHoursWords('99', 99.99), '');
        const r = hoursRow('730', null, 'rdwH');
        paintHoursWarning('rdwH');
        assert.equal(r.warn().textContent, tooManyHoursWords('730', 730));
        assert.deepEqual([r.warn().classList.contains('show'), r.warn().classList.contains('is-fault'), r.input.getAttribute('aria-invalid')], [true, false, null], 'the figure is used, so the box is not at fault');
        r.input.value = '7300';
        paintHoursWarning('rdwH');
        assert.match(r.warn().textContent, /7,300 hours in four weeks\. Check it\./, 'said again as the figure moves');
        r.input.value = '7h';
        paintHoursWarning('rdwH');
        assert.deepEqual([r.warn().textContent, r.input.getAttribute('aria-invalid')], [HOURS_UNREADABLE, 'true']);
        r.input.value = '7';
        paintHoursWarning('rdwH');
        assert.deepEqual([r.warn().classList.contains('show'), r.warn().textContent], [false, '']);
        const sat = hoursRow('730');
        paintHoursWarning('satH');
        assert.equal(sat.warn(), null, 'Saturday has its own cap, and its own words');
    });
    test('the minutes box says it in the minutes’ own words', () => {
        const r = hoursRow('3O');
        paintHoursWarning('satH', minutesTextReads, MINUTES_UNREADABLE);
        assert.equal(r.warn().textContent, '⚠ Minutes need a whole number, 0 to 59');
    });
    test('it goes once the box reads, and is written only on a change — a screen reader hears it once', () => {
        const r = hoursRow('7h30');
        paintHoursWarning('satH');
        const writes = r.warn().writes;
        paintHoursWarning('satH');                    // the next keystroke, still unreadable
        assert.equal(r.warn().writes, writes, 'the line was written again with nothing changed');
        r.input.value = '7:30';
        paintHoursWarning('satH');
        assert.equal(r.warn().classList.contains('show'), false);
        assert.equal(r.warn().textContent, '');
        assert.ok(!r.input.getAttribute('aria-invalid'), 'the box is still marked at fault once it reads');
    });
    test('a box that reads builds nothing', () => {
        const r = hoursRow('7.5');
        paintHoursWarning('satH');
        assert.equal(r.warn(), null);
    });
});
