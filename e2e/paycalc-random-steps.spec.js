// @ts-check
// @lane e2e
/**
 * paycalc-random-steps.spec.js — Pay's hours through steps nobody chose: typed, emptied, filled, cleared, saved for something
 * else, a day changed on the calendar, the calendar out of reach, the other payslip (one with a bank holiday) looked at, the
 * page loaded again. Every named test drives one story; the faults that got through were two stories meeting (v31.84, 1 Jan 2027: a day that moved on the calendar was paid twice once
 * anything else had been saved, about £148 too much).
 *
 * FIVE RULES, asked after every step:
 *  1. A row the member typed is theirs, a 0 included, whatever the calendar says since. Every other row is what the calendar says NOW; with the
 *     calendar out of reach, what was saved, else the usual roster.
 *  2. What a save keeps is what is on screen.
 *  3. The same entries are the same take-home, however they were come to: a payslip opened again pays what it did.
 *  4. Gold is the calendar's figure, and never the member's.
 *  5. Only paycalc-hours-rows.js reads or writes an hours box: each box is made to say who did.
 *
 * THE WALK KEEPS ITS OWN SMALL RECORD of whose each row is (`mine`), and asks the page's own calendar engine for the rest. It
 * runs inside the page, so a hundred steps take seconds. A failure names its walk and its last steps: `WALK=7` runs that one
 * alone, and `WALKS=40` runs more than a pull request needs.
 */
import { test, expect } from './fixtures.js';
import { collectFatalErrors, seedSession, seedMember } from './helpers.js';

const WALKS = process.env.WALK ? [Number(process.env.WALK)] : Array.from({ length: Number(process.env.WALKS ?? 3) }, (_, i) => i + 1);
/** Loads of the page in a walk, and steps between them. */
const LOADS = 5, STEPS = 24;

/**
 * One load's steps, run in the page.
 * @param {{ walk: number, load: number, steps: number, state: any }} a
 * @returns {Promise<{ state: any, trail: string[], wrong: string }>}
 */
async function walkOn({ walk, load, steps, state }) {
    const [periods, suggest, roster, format] = await Promise.all([import('./paycalc-periods.js'), import('./paycalc-roster-suggestions.js'), import('./roster-data.js'), import('./date-format.js')]);
    let n = (walk * 7919 + load * 104729) >>> 0 || 1;
    const rnd = () => { n ^= n << 13; n >>>= 0; n ^= n >>> 17; n ^= n << 5; n >>>= 0; return n / 2 ** 32; };
    /** @template T @param {T[]} a @returns {T} */ const pick = a => a[Math.floor(rnd() * a.length)];
    const CATS = ['sat', 'sun', 'bh', 'bhOt', 'ot', 'rdw'], ROSTERED = ['sat', 'sun', 'bh'];
    const box = (/** @type {string} */ id) => /** @type {HTMLInputElement} */ (document.getElementById(id));
    const select = /** @type {HTMLSelectElement} */ (document.getElementById('periodSelect')), me = roster.teamMembers.find((/** @type {any} */ m) => m.name === 'G. Miller');
    const num = () => Number(select.value), period = (/** @type {number} */ p) => /** @type {any} */ (periods.periodByNum(p));
    const tick = (ms = 0) => new Promise(r => setTimeout(r, ms));
    const hm = (/** @type {any} */ h, /** @type {any} */ m) => `${Number(h) || 0}:${Number(m) || 0}`;
    const shown = (/** @type {string} */ c) => hm(box(`${c}H`).value, box(`${c}M`).value), gold = (/** @type {string} */ c) => [`${c}H`, `${c}M`].some(id => box(id).value.trim() && box(id).classList.contains('roster-suggested'));
    const calendars = (/** @type {string} */ c) => { const s = suggest.getRosterSuggestion(period(num()), me) ?? {}; return hm(s[`${c}H`], s[`${c}M`]); };
    const setDocs = () => { /** @type {any} */ (window).__E2E.docs = state.docs; sessionStorage.setItem('walkDocs', JSON.stringify(state.docs)); };
    /** The calendar is out of reach for now. Waited for by name: a page's first reading, before its sign-in is back, says "Usual pattern only" for a moment. */ let offline = false;
    const opened = async () => { for (let i = 0; i < 400; i++) { if ((offline ? /Usual pattern only/ : /Includes recorded changes/).test(document.getElementById('rosterStateBadge')?.textContent ?? '')) { await tick(); await tick(); return; } await tick(10); } throw new Error('the calendar never answered'); };
    const type = (/** @type {string} */ id, /** @type {string} */ v) => { const b = box(id); b.focus(); b.value = v; b.dispatchEvent(new Event('input', { bubbles: true })); b.blur(); b.dispatchEvent(new Event('change', { bubbles: true })); };
    const BANK_HOLIDAY = '2026-05-25', holds = (/** @type {any} */ p, /** @type {string} */ day) => format.formatISO(p.start) <= day && day <= format.formatISO(p.cutoff);
    const payslips = state.payslips ??= [num(), periods.getPeriods().find((/** @type {any} */ p) => holds(p, BANK_HOLIDAY)).num];
    /** On screen: a row this payslip does not have cannot be typed in. */ const there = (/** @type {string} */ id) => !!document.getElementById(id)?.offsetParent;
    /** What in the app took hold of an hours box for itself (rule 5). The line under the box's own is the one that asked; this walk's has no file. @type {Set<string>} */ const reached = new Set();
    const real = /** @type {PropertyDescriptor} */ (Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value'));
    const asked = (/** @type {string} */ id) => { const line = String(new Error().stack).split('\n').filter(l => l && l !== 'Error')[2] ?? ''; if (/[\w-]+\.js/.test(line) && !line.includes('paycalc-hours-rows.js')) reached.add(`${id}, by ${line.trim()}`); };
    for (const id of [...CATS, 'box'].flatMap(c => [`${c}H`, `${c}M`])) Object.defineProperty(box(id), 'value', { configurable: true,
        get() { asked(id); return real.get?.call(this); }, set(v) { asked(id); real.set?.call(this, v); } });
    const mine = () => state.mine[num()] ??= {}, trail = /** @type {string[]} */ ([]);
    /** Rows emptied on this visit: left alone until the payslip is opened again, when the calendar may fill them. */ let empty = /** @type {Set<string>} */ (new Set());
    const go = async (/** @type {number} */ p) => { select.value = String(p); select.dispatchEvent(new Event('change', { bubbles: true })); empty = new Set(); await opened(); };
    /** A rest day or a Saturday of the payslip on screen, to record something on. */
    const days = () => { const p = period(num()), out = []; for (const d = new Date(p.start); d <= p.cutoff; d.setDate(d.getDate() + 1)) if (d.getDay() === 6 || ['RD', 'OFF'].includes(roster.getBaseShift(me, d))) out.push(format.formatISO(d)); return [...out.slice(1, 7), ...(holds(p, BANK_HOLIDAY) ? [BANK_HOLIDAY] : [])]; };

    /** @type {Record<string, () => Promise<boolean|void>|boolean|void>} `true`: it saved */
    const STEP = {
        async type() { const c = pick(CATS.filter(c => there(`${c}H`))), h = String(1 + Math.floor(rnd() * 6)), m = pick(['', '30', '15']); trail.push(`type ${c} ${h}:${m || 0}`); type(`${c}H`, h); type(`${c}M`, m); mine()[c] = hm(h, m); empty.delete(c); return true; },
        /** None worked: a figure like any other, and told apart from a row emptied only by what comes after. */
        async nought() { const c = pick(CATS.filter(c => there(`${c}H`))); const had = Number(box(`${c}H`).value) > 0; trail.push(`type ${c} 0${had ? ' over hours' : ''}`); type(`${c}H`, '0'); if (!had) type(`${c}M`, ''); mine()[c] = '0:0'; empty.delete(c); return true; },
        async empty() { const c = pick(CATS.filter(c => there(`${c}H`))), had = Number(box(`${c}H`).value) > 0; trail.push(`empty ${c}`); type(`${c}H`, ''); if (!had) type(`${c}M`, ''); delete mine()[c]; empty.add(c); return true; },
        async other() { trail.push('save a pension figure'); const b = box('pensionAmt'), was = b.value; type('pensionAmt', '99.99'); type('pensionAmt', was); return true; },
        /** The adjustment's box, folded away until somebody opens it. */
        async unfold() { trail.push('the adjustments opened'); if (!there('otherAdj')) document.getElementById('hoursShowMore')?.click(); await tick(50); },
        async adjust() { const v = pick(['10', '25.50', '']); trail.push(`adjustment ${v || 'none'}`); type('otherAdj', v); return true; },
        async one() {
            const b = /** @type {HTMLElement|undefined} */ (pick([...document.querySelectorAll('#rosterRows [data-cat]')].filter(el => /** @type {HTMLElement} */ (el).offsetParent)));
            if (!b || offline) return;
            const c = b.dataset.cat ?? ''; trail.push(`the calendar's ${c} row`); b.click(); await tick();
            delete mine()[c]; empty.delete(c); return true;
        },
        async none() { if (!there('noSpecialCheck')) return; trail.push('No special-rate hours'); box('noSpecialCheck').click(); for (const c of CATS) if (!mine()[c]) empty.add(c); return true; },   // shown only beside no hours: a typed 0 stays one
        async clear() {
            const b = /** @type {HTMLButtonElement} */ (document.getElementById('clearBtn')); if (b.disabled) return;
            trail.push('Clear, twice'); b.click(); await tick(1100); b.click(); await tick();
            state.mine[num()] = {}; empty = new Set(CATS);
            if (localStorage.getItem(`myb_pc_gmiller_p${num()}`) !== null) throw new Error('Clear left something saved');
        },
        async unreachable() {
            trail.push('the calendar out of reach, opened again'); /** @type {any} */ (window).__E2E.failGetDocs = true; offline = true; await go(num());
        },
        async fill() {
            const b = /** @type {HTMLButtonElement} */ (document.getElementById('fillFromRosterBtn'));
            if (b.disabled || !b.offsetParent || offline) return;
            trail.push(b.textContent ?? 'fill'); b.click(); await tick();
            for (const c of CATS) { if (calendars(c) !== '0:0' || (ROSTERED.includes(c) && mine()[c] !== '0:0')) { delete mine()[c]; if (calendars(c) !== '0:0') empty.delete(c); } }
            return true;
        },
        async calendar() {
            const date = pick(days()), at = state.docs.findIndex((/** @type {any} */ d) => d.date === date), to = pick(['none', 'rdw', 'rdw', 'shift', 'annual_leave']);
            if (at >= 0) state.docs.splice(at, 1);
            if (to !== 'none') state.docs.push({ id: `w${date}`, memberName: 'G. Miller', date, type: to, value: to === 'annual_leave' ? 'AL' : pick(['08:00-16:00', '06:00-15:30']), source: 'manual' });
            trail.push(`calendar ${date}: ${to}, and opened again`); setDocs(); await go(num());
        },
        /** Typed in, or emptied, before the calendar has answered: a slow signal, or a quick finger. */
        async hurry() {
            trail.push('opened again, and not waited for:'); select.dispatchEvent(new Event('change', { bubbles: true })); empty = new Set();
            await STEP[pick(['type', 'nought', 'empty'])](); await opened();   // saved before the calendar's figures came, which are then shown and not saved
        },
        /** Hours half typed: deleted, another app looked at perhaps, and then the next figure. Its minutes are still its own while the keyboard has not left
         *  the box, and after that what the row shows is what it holds: five faults in one day were minutes coming back beside another figure, or not. */
        async half() {
            const c = pick(CATS.filter(c => there(`${c}H`) && Number(box(`${c}H`).value) && Number(box(`${c}M`).value))); if (!c) return;
            const h = box(`${c}H`), m = box(`${c}M`), its = m.value, put = (/** @type {string} */ v) => { h.value = v; h.dispatchEvent(new Event('input', { bubbles: true })); };
            const look = rnd() < .7, then = pick(['', '', 'card', 'one', there('otherAdj') ? 'adjust' : 'card', 'type', 'away', 'fill', 'clear']);   // its box is folded away at first
            trail.push(`${c} half typed${look ? ', another app' : ''}${then ? ', then:' : ''}`); h.focus(); put(''); delete mine()[c]; empty.add(c);
            if (look) for (const hidden of [true, false]) { Object.defineProperty(document, 'hidden', { value: hidden, configurable: true }); document.dispatchEvent(new Event('visibilitychange')); }
            if (then) h.blur();
            if (then === 'card') { trail.push('a card opened and shut'); for (const _ of [1, 2]) { document.getElementById('settingsToggle')?.click(); await tick(600); } } else if (then) await STEP[then]();
            if (!there(`${c}H`)) return true;
            const shows = m.value, n = String(1 + Math.floor(rnd() * 9)); h.focus(); put(n); h.blur(); h.dispatchEvent(new Event('change', { bubbles: true })); trail.push(`…${n}`);
            mine()[c] = hm(n, look || then ? shows : its); empty.delete(c); return true;
        },
        /** Another window changes a setting: this payslip is read again, by nobody's asking, and every row stays whose it is. */
        async elsewhere() {
            const code = pick(['1257L', '1000L', '1100L']), was = box('taxCode').value, key = 'myb_pc_gmiller_code'; if (code === was || offline) return; trail.push(`another window's tax code, ${code}`);
            for (const c of [code, was]) { localStorage.setItem(key, c); window.dispatchEvent(new StorageEvent('storage', { key })); await opened(); if (box('taxCode').value !== c) throw new Error(`the tax code stayed ${box('taxCode').value}`); }
        },
        async away() { const from = num(); trail.push('the other payslip, and back'); await go(payslips.find((/** @type {number} */ p) => p !== from)); await go(from); },
        async switch() { trail.push('the other payslip'); await go(payslips.find((/** @type {number} */ p) => p !== num())); },
    };
    const wrongNow = (/** @type {boolean} */ saved) => {
        const p = num(), own = mine();
        const stored = JSON.parse(localStorage.getItem(`myb_pc_gmiller_p${p}`) ?? '{}');
        for (const c of CATS) {
            const was = hm(stored[`${c}H`], stored[`${c}M`]), want = own[c] ?? (empty.has(c) ? '0:0' : offline && was !== '0:0' ? was : calendars(c)), is = shown(c);
            if (is !== want) return `${c} shows ${is}, ${own[c] ? 'typed as' : empty.has(c) ? 'emptied to' : 'the calendar has'} ${want}`;
            if (gold(c) && own[c]) return `${c} ${is} was typed, and is marked as the calendar's`;
            if (is !== '0:0' && !gold(c) && !own[c]) return `${c} ${is} is the calendar's, and not marked so`;
        }
        if (saved) for (const c of CATS) if (hm(stored[`${c}H`], stored[`${c}M`]) !== shown(c)) return `${c} shows ${shown(c)}, and ${hm(stored[`${c}H`], stored[`${c}M`])} is saved`;
        if (reached.size) return `an hours box was taken hold of: ${[...reached].join('; ')}`;
        const entries = [p, ...CATS.map(shown), box('pensionAmt').value, document.getElementById('adjSignBtn')?.textContent, box('otherAdj').value].join(' '), net = document.getElementById('netDisplay')?.textContent ?? '';
        const before = state.pays[entries] ??= net;
        return before === net ? '' : `the same entries (${entries}) paid ${before}, and now ${net}`;
    };
    await opened();
    if (!state.docs) { state.docs = []; state.mine = {}; state.pays = {}; }
    trail.push('opened');
    let wrong = wrongNow(false);
    for (let i = 0; i < steps && !wrong; i++) {
        // Out of reach for a few steps, then back: the payslip opened again on the calendar's own answer.
        if (offline && rnd() < .4) { trail.push('the calendar back, opened again'); /** @type {any} */ (window).__E2E.failGetDocs = offline = false; await go(num()); }
        const saved = await STEP[pick(['type', 'type', 'type', 'nought', 'nought', 'empty', 'empty', 'other', 'other', 'other', 'adjust', 'fill', 'fill', 'one', 'calendar', 'calendar', 'calendar', 'calendar', 'hurry', 'hurry', 'away', 'switch', 'elsewhere', 'elsewhere', 'half', 'half', 'half', 'half', 'unfold', 'none', 'clear', 'unreachable'])]();
        wrong = wrongNow(!!saved);
    }
    return { state, trail, wrong };
}

for (const walk of WALKS) test(`paycalc: ${LOADS * STEPS} steps nobody chose, walk ${walk}: every row stays whose it is, and a payslip opened again pays the same`, async ({ page }) => {
    test.setTimeout(90_000);
    const errors = collectFatalErrors(page);
    await page.clock.install({ time: new Date('2026-07-15T09:00:00Z') });   // a clock that moves: Clear's second tap is a later one
    await seedSession(page);
    await seedMember(page);
    await page.addInitScript(() => { const w = /** @type {any} */ (window); w.__E2E = { ...(w.__E2E || {}), docs: JSON.parse(sessionStorage.getItem('walkDocs') ?? '[]') }; });
    await page.goto('/paycalc.html');
    let state = {};
    /** @type {string[]} */ const trail = [];
    for (let load = 0; load < LOADS; load++) {
        if (load) { await page.reload(); trail.push('— the page loaded again —'); }
        const leg = await page.evaluate(walkOn, { walk, load, steps: STEPS, state });
        state = leg.state; trail.push(...leg.trail);
        expect(leg.wrong, `walk ${walk}, after:\n  ${trail.slice(-12).join('\n  ')}\n`).toBe('');
    }
    expect(errors, `fatal errors: ${errors.join(', ')}`).toHaveLength(0);
});
