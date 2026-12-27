// @lane hygiene
import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { isClockTime, formatClockInput, finaliseClockInput, shapeClockBox, settleClockBox, shapeClockBoxInPlace, noteClockBoxBefore, clockTextStatus, readClockBox } from '../clock-input.js';

// clock-input.test.mjs — the two rules of a TEXT clock box, moved here with the module at v24.61.
// Organised by cost: accepting nonsense is the expensive direction for `isClockTime` (a `29:00`
// reaches every duration helper downstream), and for `formatClockInput` it is shaping a value the
// guard will then refuse — which from a phone reads as a box that cannot be filled.

describe('formatClockInput — a numeric keypad has no colon, so the box supplies it (v24.61)', () => {
    it('four digits become HH:MM, and are what isClockTime then accepts', () => {
        assert.equal(formatClockInput('0730'), '07:30');
        assert.equal(formatClockInput('2355'), '23:55');
        assert.equal(isClockTime(formatClockInput('0730')), true);
    });
    it('the colon goes in after the hour as soon as there is one, and a typed colon is not doubled', () => {
        assert.equal(formatClockInput('0'), '0');
        assert.equal(formatClockInput('07'), '07');
        assert.equal(formatClockInput('073'), '07:3');
        assert.equal(formatClockInput('07:30'), '07:30');
        assert.equal(formatClockInput('7:30'), '07:30', 'a dropped leading zero is restored');
    });
    it('"630" is 06:30, never 63:0 — the week editor\'s own three-digit rule, applied as it is typed', () => {
        assert.equal(formatClockInput('630'), '06:30');
        assert.equal(formatClockInput('123'), '12:3', 'a three-digit entry that could still be a valid hour is left to finish');
        // The line between them is the 3: no hour begins 3 to 9, and 25 could still be the start of a mistyped four.
        assert.equal(formatClockInput('330'), '03:30');
        assert.equal(formatClockInput('259'), '25:9');
    });
    it('a four-digit run that is not a time is left for isClockTime to refuse — never reshaped into one (24-hour review)', () => {
        // The first cut padded any run whose first pair exceeded 23, so a typed "2400" (a midnight
        // finish, which the roster writes 00:00) became the VALID time 02:40 and saved.
        assert.equal(formatClockInput('2400'), '24:00');
        assert.equal(isClockTime(formatClockInput('2400')), false);
        assert.equal(formatClockInput('6300'), '63:00');
        assert.equal(isClockTime(formatClockInput('6300')), false);
        assert.equal(formatClockInput('06300'), '06:30', 'the trailing zero somebody types after a shaped 630 changes nothing');
    });
    it('anything beyond four digits, and anything that is not a digit, is dropped', () => {
        assert.equal(formatClockInput('07:30:00'), '07:30');
        assert.equal(formatClockInput('ab'), '');
        assert.equal(formatClockInput(''), '');
        assert.equal(formatClockInput(/** @type {any} */ (null)), '');
    });
});

// ── A BOX IS FILLED ONE KEY AT A TIME (whole-app review, Oct 2026) ───────────────────────────────
// Every assertion above feeds a WHOLE string, and "2400" passed as a whole string while the box
// saved 02:40: after "240" the shaper read a dropped zero, the box held "02:40" — five characters,
// full — and the last 0 of a midnight finish was never typed. `type` fills a maxlength-5 box the
// way the input handler sees it, so the test meets the box as a person does.
describe('a box filled key by key, and settled only when it is left', () => {
    /** @param {string} keys */
    const type = (keys) => {
        let v = '';
        for (const k of keys) { if ((v + k).length <= 5) v = formatClockInput(v + k); }
        return v;
    };
    it('"2400" typed key by key is 24:00 and refused — never the valid 02:40 it used to fill itself with', () => {
        assert.equal(type('2400'), '24:00');
        assert.equal(isClockTime(type('2400')), false);
        assert.equal(isClockTime(finaliseClockInput(type('2400'))), false, 'leaving the box must not rescue it into a time nobody typed');
    });
    it('every first pair from 24 to 29 waits for its fourth key', () => {
        for (const keys of ['2400', '2530', '2615', '2959']) {
            assert.equal(type(keys), `${keys.slice(0, 2)}:${keys.slice(2)}`, keys);
            assert.equal(isClockTime(type(keys)), false, keys);
        }
    });
    it('three such digits LEFT in the box are a dropped zero — 240 is 02:40 once nothing more is coming', () => {
        assert.equal(type('240'), '24:0', 'still typing: it may yet be 2400');
        assert.equal(finaliseClockInput(type('240')), '02:40');
        assert.equal(finaliseClockInput(type('253')), '02:53');
    });
    it('a first digit of 3 to 9 begins no hour, so it is settled as it is typed', () => {
        assert.equal(type('630'), '06:30');
        assert.equal(type('0730'), '07:30');
        assert.equal(type('2355'), '23:55');
    });
    it('leaving a box changes nothing that is already a time, or already impossible, or unfinished', () => {
        for (const v of ['06:30', '23:55', '00:00', '24:00', '19:75', '19:9', '07', ''])
            assert.equal(finaliseClockInput(v), formatClockInput(v), v);
    });
    // …and ANY three digits left are a dropped zero when that reads as a time (owner, 24 Nov 2026): "130" stayed
    // "13:0" and was refused at Save, though it can only mean 01:30.
    it('three digits left in the box read as a dropped zero whenever that is a time — 130 is 01:30', () => {
        assert.equal(type('130'), '13:0', 'still typing: it may yet be 1300');
        assert.equal(finaliseClockInput(type('130')), '01:30');
        assert.equal(finaliseClockInput(type('123')), '01:23');
        assert.equal(finaliseClockInput(type('059')), '00:59');
        assert.equal(finaliseClockInput('1:30'), '01:30', 'a keyboard that types the colon');
        assert.equal(finaliseClockInput(type('199')), '19:9', 'no time either way: left as typed');
        // And never for what is LEFT of a time (`edited`), with or without its colon: 22:30 less its 0 is not 02:23.
        for (const [left, shown] of [['223', '22:3'], ['22:3', '22:3'], ['730', '73:0']]) assert.equal(finaliseClockInput(left, { edited: true }), shown, left);
        assert.equal(finaliseClockInput('223'), '02:23', 'CONTROL: the same digits typed fresh are a dropped zero');
    });
});

describe('isClockTime — the guard TEXT boxes need and `<input type="time">` gave for free', () => {
    // Three screens type times into text (clock-input.js's header names them). Each refused `type="time"`
    // on a measurement (12-hour rendering from the OS against 24-hour badges), and the price is that
    // nothing in the browser validates any more.
    // The expensive direction is ACCEPTING nonsense: `29:00` reaches every duration helper
    // downstream and is read as a real shift, silently.
    it('a real time is accepted at both ends of the day', () => {
        for (const v of ['00:00', '06:00', '13:30', '23:59']) assert.equal(isClockTime(v), true, v);
    });
    it('the shape of a time is not a time', () => {
        // Each of these matches /^\d{2}:\d{2}$/ and none of them is a clock time.
        for (const v of ['29:00', '99:99', '24:00', '25:61']) assert.equal(isClockTime(v), false, v);
    });
    it('24:00 is refused specifically, because midnight is written 00:00', () => {
        // `15:00-00:00` appears on the real Supervisor sheet; an overnight range is end < start.
        assert.equal(isClockTime('24:00'), false);
        assert.equal(isClockTime('00:00'), true);
    });
    it('anything that is not two-and-two is refused, including the half-typed', () => {
        for (const v of ['6:00', '06:0', '0600', '9am', '', ':30', '06:00 ', null, undefined])
            assert.equal(isClockTime(/** @type {any} */ (v)), false, String(v));
    });
});

// ── AN EDIT IS NOT A NEW TIME TYPED SHORT (external review of v26.79) ───────────────────────────────
// An admin opened 22:30, deleted the last 0 and left the box: "22:3", the digits 223, which the
// dropped-zero reading settled as 02:23 — a valid time, so it saved. These drive the rules beneath the
// pages' wiring: `shapeClockBox` on every input event, `settleClockBox` when the box is left (a page calls
// them through `shapeClockBoxInPlace` and `readClockBox`).
describe('a box remembers whether its digits are what is left of a time', () => {
    /** A box as the page has it, holding `value`, and a key pressed into it. */
    const box = (value = '') => ({ value });
    /** @param {{ value: string }} b @param {string} digit */
    const key = (b, digit) => { b.value += digit; b.value = shapeClockBox(b, { inputType: 'insertText' }); };
    /** Backspace at the end of the box (a colon left trailing goes with it, as on a phone). @param {{ value: string }} b */
    const backspace = b => { b.value = b.value.slice(0, -1).replace(/:$/, ''); b.value = shapeClockBox(b, { inputType: 'deleteContentBackward' }); };

    it('22:30 with its last digit deleted stays unfinished when left — never 02:23', () => {
        const b = box('22:30');   // drawn by the page from a stored time; never typed in
        backspace(b);
        assert.equal(b.value, '22:3');
        assert.equal(settleClockBox(b), '22:3');
        assert.equal(isClockTime(settleClockBox(b)), false, 'refused at Save like any unfinished time');
    });

    it('what is left keeps EVERY digit, a 9 included: 19:59 with its last digit deleted stays 19:5', () => {
        // The reader of "the box as it was left" took digits by range, and no test left a 9 in one (test audit, 22 Dec
        // 2026): with the range one short, 19:5 was left as "1:5" — two different digits, and no longer the member's.
        const b = box('19:59');
        backspace(b);
        assert.equal(b.value, '19:5');
        assert.equal(settleClockBox(b), '19:5');
        const all = box('09:08'); backspace(all);
        assert.equal(settleClockBox(all), '09:0', 'and a 0, at the other end of the range');
    });

    it('the same when the time was typed in this visit, then edited', () => {
        const b = box();
        for (const d of '2235') key(b, d);
        assert.equal(b.value, '22:35');
        backspace(b);
        assert.equal(settleClockBox(b), '22:3');
        backspace(b);
        key(b, '5');
        assert.equal(settleClockBox(b), '22:5', 'two digits deleted and one typed is still what is left of 22:35');
    });

    it('deleting the first digit of 16:30 does not make it 06:30 as it is typed', () => {
        const b = box('16:30');
        b.value = '6:30';
        b.value = shapeClockBox(b, { inputType: 'deleteContentBackward' });
        assert.equal(b.value, '6:30', 'the box keeps what is there, colon and all');
        assert.equal(settleClockBox(b), '6:30');
        assert.equal(isClockTime(settleClockBox(b)), false, 'refused at Save, never guessed as 06:30');
    });

    // The three gaps the 24-hour review found (25 Nov 2026), each the module header's rule of that number.
    it('rule 1: an edit keeps the colon where it was, so the digit typed next lands where it is typed', () => {
        const b = box();
        for (const d of '2230') key(b, d);
        b.value = '2:30';                          // the first 2 deleted, the caret left before the remaining 2
        b.value = shapeClockBox(b, { inputType: 'deleteContentBackward' });
        assert.equal(b.value, '2:30', 'not re-split as 23:0, which threw the caret to the end');
        b.value = '12:30';                         // the 1 typed where the 2 was
        b.value = shapeClockBox(b, { inputType: 'insertText', data: '1' });
        assert.equal(b.value, '12:30');
        assert.equal(settleClockBox(b), '12:30');
    });

    it('rule 2: typing over part of a time is an edit too — never 02:24', () => {
        for (const start of [() => { const b = box(); for (const d of '2230') key(b, d); return b; }, () => box('22:30')]) {
            const b = start();
            b.value = '22:4';                      // the 30 selected, a 4 typed over it
            b.value = shapeClockBox(b, { inputType: 'insertText', data: '4' });
            assert.equal(b.value, '22:4');
            assert.equal(settleClockBox(b), '22:4', 'what is left of 22:30, refused at Save');
        }
    });

    it('rule 2: replacing the WHOLE time is a new one, with its shortcut', () => {
        const b = box('22:30');
        b.value = '630';                           // all of it selected, 630 pasted over it
        b.value = shapeClockBox(b, { inputType: 'insertFromPaste', data: '630' });
        assert.equal(b.value, '06:30');
        assert.equal(settleClockBox(b), '06:30');
    });

    it('rule 4: an edit finished as a time ends, so a time pasted in later keeps its shortcut', () => {
        const b = box();
        for (const d of '2235') key(b, d);
        backspace(b);
        key(b, '5');
        assert.equal(b.value, '22:35');
        b.value = '130';
        b.value = shapeClockBox(b, { inputType: 'insertFromPaste', data: '130' });
        assert.equal(settleClockBox(b), '01:30');
    });

    it('a new time typed short still takes its zero: 130 is 01:30 and 630 is 06:30', () => {
        const a = box();
        for (const d of '130') key(a, d);
        assert.equal(a.value, '13:0', 'still typing: it may yet be 1300');
        assert.equal(settleClockBox(a), '01:30');
        const c = box();
        for (const d of '630') key(c, d);
        assert.equal(c.value, '06:30');
    });

    it('emptying the box starts a new time, so the shortcut comes back', () => {
        const b = box('22:30');
        while (b.value) backspace(b);
        for (const d of '130') key(b, d);
        assert.equal(settleClockBox(b), '01:30');
        // Select-all and type is the same: the first key leaves one digit.
        const s = box('22:30');
        s.value = '1'; s.value = shapeClockBox(s, { inputType: 'insertText' });
        key(s, '3'); key(s, '0');
        assert.equal(settleClockBox(s), '01:30');
        // …even after an edit in the same visit: one digit left is a new start, whatever came before.
        const e = box('22:30');
        backspace(e);
        e.value = '1'; e.value = shapeClockBox(e, { inputType: 'insertText' });
        key(e, '3'); key(e, '0');
        assert.equal(settleClockBox(e), '01:30');
    });

    it('a slip while typing a new time is not an edit: 1, 3, 5, delete, 0 is 01:30', () => {
        const b = box();
        for (const d of '135') key(b, d);
        backspace(b);
        key(b, '0');
        assert.equal(settleClockBox(b), '01:30');
    });

    it('a box the page has set since it was last typed in is read the safe way', () => {
        const b = box();
        for (const d of '13') key(b, d);
        b.value = '22:3';   // not by a key: the page put it there
        assert.equal(settleClockBox(b), '22:3');
    });

    it('a box never typed in keeps what it holds', () => {
        assert.equal(settleClockBox(box('07:00')), '07:00');
        assert.equal(settleClockBox(box('')), '');
    });

    // RULE 5'S OTHER HALF — "digits that could not follow from memory plus the keys typed" (test audit, 22 Dec 2026).
    // It is what stands when a change arrives with no `beforeinput` reported (rule 7 answers first where one is, which
    // is every box in the app today, so the browser property spec never reaches it). Every key in this file came with
    // no `data`, which the rule gives the benefit of the doubt, so its comparison of the digits was run by nothing:
    // turned round, 4 typed over the 30 of a page-written 22:30 settled as 02:24, a valid time, with this file and
    // e2e/clock-box-properties.spec.js green.
    it('rule 5: digits that cannot have followed from what the box last showed are the page\'s writing — 4 over the 30 of a page-written 22:30 is never 02:24', () => {
        const b = box();
        for (const d of '13') key(b, d);   // the box's memory: 13
        b.value = '22:4';                  // the page wrote 22:30 over it, and the member typed 4 over the 30
        b.value = shapeClockBox(b, { inputType: 'insertText', data: '4' });
        assert.equal(b.value, '22:4', 'kept as it was left');
        assert.equal(settleClockBox(b), '22:4', 'and left unfinished, for Save to refuse');
        // …where the same key into a box whose digits DO follow from its memory is a new time being typed: 1, 3, then 0.
        const typing = box();
        for (const d of '13') key(typing, d);
        typing.value += '0';
        typing.value = shapeClockBox(typing, { inputType: 'insertText', data: '0' });
        assert.equal(settleClockBox(typing), '01:30', 'a new time typed short still takes its zero');
    });
});

// ── RULE 7: WHAT THE BOX HELD IS ASKED (the review of rules 5 and 6, 25 Nov 2026) ─────────────────
// A box modelled as a browser keeps it: a value, a selection, and `beforeinput` reported before every change.
describe('rule 7 — the box reports what it held, with its selection, before each change', () => {
    const box = (value = '') => {
        const b = { _v: value, from: value.length, to: value.length,
            get value() { return this._v; }, set value(x) { if (x !== this._v) { this._v = x; this.from = this.to = x.length; } },
            get selectionStart() { return this.from; }, get selectionEnd() { return this.to; },
            setSelectionRange(a, z) { this.from = a; this.to = z; } };
        return b;
    };
    /** Replace the selection with `text` (cut to five characters, as maxlength does), as a browser would. */
    const put = (b, text, inputType = 'insertText') => {
        noteClockBoxBefore(b);
        const room = 5 - (b.value.length - (b.to - b.from));
        const t = text.slice(0, Math.max(0, room));
        b._v = b.value.slice(0, b.from) + t + b.value.slice(b.to); b.from = b.to = b.from + t.length;
        shapeClockBoxInPlace(b, { inputType, data: text });
    };
    const del = (b, forward = false) => {
        noteClockBoxBefore(b);
        let { from, to } = b; if (from === to) { if (forward) to++; else from--; }
        b._v = b.value.slice(0, from) + b.value.slice(to); b.from = b.to = from;
        shapeClockBoxInPlace(b, { inputType: forward ? 'deleteContentForward' : 'deleteContentBackward', data: null });
    };
    const typeIn = (b, keys) => { for (const k of keys) put(b, k); };

    it('a page-written time that begins with the digits typed is still a time: 10 typed, 10:20 written, 5 over the 20 → never 01:05', () => {
        const b = box(); typeIn(b, '10');
        b.value = '10:20';                       // the page writes it back
        b.setSelectionRange(3, 5); put(b, '5');
        assert.equal(b.value, '10:5');
        assert.equal(settleClockBox(b), '10:5', 'what is left of 10:20, refused at Save');
    });

    it('a paste, a composition or an autofill over part of a time is an edit, like a key', () => {
        for (const kind of ['insertFromPaste', 'insertCompositionText', 'insertReplacementText']) {
            const b = box('22:30'); b.setSelectionRange(3, 5); put(b, '4', kind);
            assert.equal(settleClockBox(b), '22:4', `${kind} over the 30 of 22:30 invented a time`);
        }
    });

    it('a paste cut short by the five characters is judged by what it replaced, not by its text', () => {
        const b = box('23:45'); b.setSelectionRange(0, 2); put(b, '1:30', 'insertFromPaste');
        assert.equal(b.value, '1:45', 'only "1:" landed; the edit keeps the box as left, one colon');
        assert.equal(settleClockBox(b), '1:45', 'the 45 survived, so this is an edit of 23:45 — left as it is, never 01:45');
    });

    it('ONE digit of the old time left beside what was typed is still an edit: 50 over all but the first 2 of 22:30 → 25:0, never 02:50', () => {
        const b = box('22:30'); b.setSelectionRange(1, 5); typeIn(b, '50');
        assert.equal(b.value, '25:0');
        assert.equal(settleClockBox(b), '25:0', 'what is left of 22:30, refused at Save');
    });

    it('replacing the whole time is a new one, and keeps its shortcut', () => {
        const b = box('22:30'); b.setSelectionRange(0, 5); put(b, '630', 'insertFromPaste');
        assert.equal(b.value, '06:30');
        const c = box('22:30'); c.setSelectionRange(0, 5); typeIn(c, '130');
        assert.equal(settleClockBox(c), '01:30');
    });

    it('an UNFINISHED edit of a time is still that edit: 13:05, Backspace, a 4 over the 0 → 13:4, never 01:34', () => {
        // What the box held before the 4 was "13:0" — three digits, so no longer a time. Only the box's memory that it
        // was an edit of one keeps the 4 from being read as a new short time (rule 7's "or an unfinished edit of one"),
        // and only the browser's property test held that line (test audit, 22 Dec 2026).
        const b = box(); typeIn(b, '1305');
        assert.equal(b.value, '13:05');
        del(b);
        assert.equal(b.value, '13:0');
        b.setSelectionRange(3, 4); put(b, '4');
        assert.equal(b.value, '13:4');
        assert.equal(settleClockBox(b), '13:4');
    });

    it('Delete steps over the colon it took, so the next Delete takes a digit', () => {
        const b = box('22:30'); b.setSelectionRange(2, 2);
        del(b, true);
        assert.equal(b.value, '22:30', 'the colon is put straight back');
        assert.equal(b.selectionStart, 3, 'the caret steps over it');
        del(b, true);
        assert.equal(b.value, '22:0');
    });

    it('the caret stays with its digits (rule 6): the colon of 22:30 deleted, then Backspace, then 1 → 21:30', () => {
        const b = box('22:30'); b.setSelectionRange(3, 3);
        del(b);                       // the colon: "2230", put back as 22:30 with the caret before it
        assert.equal(b.selectionStart, 2);
        del(b);                       // the second 2
        put(b, '1');
        assert.equal(b.value, '21:30');
    });

    it('…and with the zero the box supplies: a 3 typed into the middle of 60 leaves the caret after the 3 of 06:30', () => {
        const b = box(); typeIn(b, '60');
        b.setSelectionRange(1, 1); put(b, '3');
        assert.equal(b.value, '06:30');
        assert.equal(b.selectionStart, 4, 'between the 3 just typed and the 0 after it');
    });
});

// ── ONE ANSWER WHEN A BOX IS LEFT (external review of v26.87) ────────────────────────────────────
// Each screen judged the settled text its own way, and the Link Designer window took an unfinished "6:30" as 06:30.
describe('readClockBox — a time to take, an empty box, or a refusal with its reason', () => {
    it('clockTextStatus reads each kind of settled text', () => {
        for (const [text, status] of /** @type {[string, string][]} */ ([
            ['06:30', 'time'], ['23:59', 'time'], ['', 'empty'], ['  ', 'empty'],
            ['6:30', 'unfinished'], ['22:3', 'unfinished'], [':30', 'unfinished'], ['223', 'unfinished'], ['22:', 'unfinished'],
            ['25:00', 'not-a-time'], ['06:60', 'not-a-time'], ['9am', 'not-a-time'], ['06:300', 'not-a-time'],
            // Four digits are a whole time's worth: never an edit still in progress, colon or none.
            ['0630', 'not-a-time'], ['9999', 'not-a-time'],
        ])) assert.equal(clockTextStatus(text), status, JSON.stringify(text));
    });

    it('Delete at the front of a held 16:30 is unfinished — shown as left, nothing to take', () => {
        const box = { value: '16:30', selectionStart: 0, selectionEnd: 1, setSelectionRange() {} };
        noteClockBoxBefore(box);
        box.value = '6:30';
        shapeClockBoxInPlace(box, { inputType: 'deleteContentForward', data: null });
        assert.deepEqual(readClockBox(box), { status: 'unfinished', value: '', shown: '6:30' });
    });

    it('a new short time typed afresh is settled whole and taken', () => {
        const box = { value: '630' };
        assert.deepEqual(readClockBox(box), { status: 'time', value: '06:30', shown: '06:30' });
    });

    it('an emptied box is empty, and a time that is no time is refused as one', () => {
        assert.deepEqual(readClockBox({ value: '' }), { status: 'empty', value: '', shown: '' });
        assert.equal(readClockBox({ value: '2500' }).status, 'not-a-time');
    });
});

// Every screen that shapes a box must report `beforeinput` (or rule 7 falls back to guessing) and read the
// box with readClockBox (each screen once judged the settled text its own way).
describe('every screen reports what the box held and asks readClockBox, and none judges a settled box for itself', () => {
    it('no module but clock-input.js calls settleClockBox, and every one that shapes a box notes beforeinput and reads it with readClockBox', async () => {
        const { readFileSync, readdirSync } = await import('node:fs');
        const root = new URL('../', import.meta.url);
        const files = readdirSync(root).filter(f => f.endsWith('.js') && f !== 'clock-input.js');
        const read = (/** @type {string} */ f) => readFileSync(new URL(f, root), 'utf8');
        /** What `src` calls a function of clock-input.js: its own name, or the one it is imported under; '' when it takes none.
         *  @param {string} src @param {string} name */
        const calledHere = (src, name) => {
            const taken = [...src.matchAll(/import\s*\{([^}]*)\}\s*from\s*['"]\.\/clock-input\.js['"]/g)].map(m => m[1]).join(',');
            const m = new RegExp(`\\b${name}\\b(?:\\s+as\\s+([\\w$]+))?`).exec(taken);
            return m ? m[1] ?? name : '';
        };
        const settles = files.filter(f => /\bsettleClockBox\s*\(/.test(read(f)) || calledHere(read(f), 'settleClockBox'));
        assert.deepEqual(settles, [], 'these read a settled box their own way — ask readClockBox instead');
        const shapers = files.filter(f => calledHere(read(f), 'shapeClockBoxInPlace'));
        assert.ok(shapers.length >= 2, `only ${shapers.length} screens found — this test is reading nothing`);
        for (const f of shapers) {
            const src = read(f), note = calledHere(src, 'noteClockBoxBefore'), ask = calledHere(src, 'readClockBox');
            assert.ok(note && new RegExp(`addEventListener\\(\\s*['"]beforeinput['"][\\s\\S]{0,200}\\b${note}\\s*\\(`).test(src), `${f} shapes a clock box but never reports beforeinput`);
            assert.ok(ask && new RegExp(`\\b${ask}\\s*\\(`).test(src), `${f} shapes a clock box but never reads it with readClockBox`);
        }
    });
});
