// @ts-check
/**
 * state-styles.spec.js — the look of states no other test puts on a page.
 *
 * The two layers of styling were merged on 24 Dec 2026 by dropping every rule no recorded screen had been seen to use, and
 * these states had never been recorded: each lost its colour or its shape, and the whole suite passed. So each is drawn
 * here from its own markup, on the page that shows it, against what the design gives it. A state that only appears for some people
 * or on some days belongs in this table when it is built.
 */
import { test, expect } from './fixtures.js';

/** @type {[number, number]} */ const PHONE = [412, 915];
/** A strip above a sheet, with the key under it hidden, as while a month is still being checked. */
const STRIP = (/** @type {string} */ sheet) => `<div class="container"><div class="top-prompt">Turn on notifications?</div>
    <div id="calendarDisplay"><div class="${sheet}">x</div></div><div id="calendarLegend" hidden></div><div id="swipeHint" hidden></div></div>`;

/** `want`: a declaration, computed on an empty box beside it, so a token is compared by its value.
 *  @type {{ what: string, url: string, html: string, at: string, want: string, size?: [number, number] }[]} */
const STATES = [
    { what: 'Account status: a member with a password of their own is a green pill', url: '/operations.html', at: '.acct-pw',
        html: '<span class="acct-pw">✓ Own</span>', want: 'background-color: color-mix(in oklab, var(--green) 10%, white); color: var(--success-text)' },
    { what: 'Pay, days from the calendar: Boxing Day wears the Rest Day Working tint', url: '/paycalc.html', at: '.roster-day-chip',
        html: '<div class="roster-day-row"><span class="roster-day-chip roster-day-chip--box">Boxing Day</span></div>', want: 'background-color: color-mix(in oklab, var(--rdw) 10%, white); color: var(--rdw-text)' },
    { what: 'Team View: an absent colleague has the absence tile', url: '/', at: 'td',
        html: '<table class="team-table"><tbody><tr><td class="tv-cell tv-sick">🪑</td></tr></tbody></table>', want: 'background-color: color-mix(in oklab, var(--absence) 16%, white); color: var(--absence-text)' },
    { what: 'week picker: the week under the pointer is a band', url: '/admin.html', at: '.dp-hoverweek',
        html: '<div class="dp-grid dp-week"><button class="dp-day dp-hoverweek">9</button></div>', want: 'background-color: var(--sp-dp-band); border-top-left-radius: 0' },
    { what: 'the sign-in card: Try again waits as any act does, not faded', url: '/', at: '.login-lead',
        html: '<div id="loginCard"><button class="login-lead">Try again</button><a class="login-back login-back--busy">Back to calendar</a></div>',
        want: 'opacity: 1; background-color: color-mix(in oklab, var(--primary-blue) 8%, white); color: var(--text-mid)' },
    { what: 'the Christmas card: scrolled, its ✕ sits on a disc', url: '/', at: '.lb-close',
        html: '<div class="lb-content notice-lb-content notice-lb-content--season notice-lb-content--christmas is-scrolled"><button class="lb-close lb-close--pinned">✕</button></div>',
        want: 'background-color: var(--christmas-ground); border-top-left-radius: 50%' },
    { what: 'Record Annual Leave: the day under the pointer is a disc on the 1st too', url: '/admin.html', at: '.rp-preview-end',
        html: '<div class="rp-grid"><button class="rp-day rp-preview-end">1</button></div>',
        want: 'background-image: radial-gradient(circle closest-side, color-mix(in oklch, var(--page-accent) 30%, white) 95%, transparent 100%)' },
    { what: 'Saved Changes: a kind of change with no colour of its own is still a card', url: '/admin.html', at: '.override-card',
        html: '<div class="override-card" data-type="">x</div>', want: 'background-color: white' },
    { what: 'New CEA Link: a night has the night colour', url: '/newlink.html', at: '.nl-d--night',
        html: '<span class="nl-d nl-d--night">22:00</span>', want: 'background-color: color-mix(in oklab, var(--night) 16%, white)' },
    // The look over every screen of 24 Dec 2026.
    { what: 'Calendar: a strip above the month joins its sheet on a phone', url: '/', size: PHONE, at: '.calendar-container', html: STRIP('calendar-container'),
        want: 'border-top-left-radius: 0; border-top-style: solid; border-bottom-left-radius: var(--radius-panel)' },
    { what: 'Calendar: on a computer, where no strip shows, the month keeps its corners', url: '/', at: '.calendar-container', html: STRIP('calendar-container'),
        want: 'border-top-left-radius: var(--radius-panel); border-top-style: none' },
    { what: 'Team View: a strip above it joins its sheet on a phone', url: '/', size: PHONE, at: '.team-view-container', html: STRIP('team-view-container'),
        want: 'border-top-left-radius: 0; border-top-style: solid; border-bottom-left-radius: var(--radius-panel)' },
    { what: 'New CEA Link: a refusal is the only card, with no sheet behind it', url: '/newlink.html', at: 'main',
        html: '<main class="app"><div class="role-card">x</div></main>', want: 'background-color: transparent; box-shadow: none; display: block' },
    { what: 'Pay: a deduction with a long note keeps its figure on the first line', url: '/paycalc.html', at: '.sum-ded',
        html: '<div class="sum-row sum-ded"><span class="lbl">Income Tax</span><span class="val">£1</span></div>', want: 'align-items: baseline' },
    // Measured, on one line's height: beside a longer label it takes the row below. Only a label wider than the whole card takes a second line (larger-text.spec.js).
    { what: 'a question’s buttons never break their words', url: '/admin.html', size: PHONE, at: '.dialog-btn-confirm',
        html: '<div class="lb-content dialog-lb-content"><div class="dialog-actions"><button class="dialog-btn">Stay here and save them</button><button class="dialog-btn dialog-btn-confirm">Leave without saving</button></div></div>', want: 'min-width: fit-content; height: 44px' },
    { what: 'a red button that is busy is grey, like any other', url: '/operations.html', at: 'button',
        html: '<button class="btn-action btn-secondary btn-destroys" disabled>Disabling…</button>', want: 'background-color: color-mix(in oklab, var(--primary-blue) 8%, white); color: var(--text-mid)' },
    { what: 'Record Annual Leave: today is a disc on a wide screen, not an oval', url: '/admin.html', size: [820, 1180], at: '.rp-today',
        html: '<div class="rp-grid"><button class="rp-day rp-today">24</button></div>',
        want: 'background-image: radial-gradient(circle closest-side, var(--primary-blue) 62%, transparent 66%)' },
    { what: 'Operations: the spinner follows the words it belongs to', url: '/operations.html', at: 'p',
        html: '<section class="huddle-feedback huddle-feedback--working"><p>Reading…</p></section>', want: 'display: inline' },
    { what: 'App Speed: the record three quarters full is said in amber, not in a note’s grey', url: '/operations.html', at: 'p',
        html: '<p class="usage-note speed-note--warn">The record is 80% full.</p>', want: 'color: var(--warning-amber); font-weight: 600' },
    { what: 'Pay, days from the calendar: Bank Holiday Overtime is the bank holiday teal, as its badge and row are', url: '/paycalc.html', at: '.roster-day-chip',
        html: '<div class="roster-day-row"><span class="roster-day-chip roster-day-chip--bhOt">Bank Holiday Overtime</span></div>', want: 'background-color: color-mix(in oklab, var(--al) 10%, white); color: var(--al-text)' },
    { what: 'Calendar: the strip’s ✕ is a circle', url: '/', size: PHONE, at: '.top-prompt-dismiss',
        html: '<div class="top-prompt"><button class="top-prompt-dismiss">✕</button></div>', want: 'width: 36px; height: 36px; border-top-left-radius: 50%' },
    { what: 'Admin: a kind of Other day a Sunday cannot take is struck through, not faded', url: '/admin.html', at: '.other-flavour-btn',
        html: '<button class="other-flavour-btn" disabled>Training</button>', want: 'opacity: 1; text-decoration-line: line-through; outline-style: dashed; color: var(--text-light); background-color: transparent' },
    { what: 'the roster review: a kind the day cannot take is struck through, as Admin’s is', url: '/operations.html', at: '.roster-entry-pill',
        html: '<button class="roster-entry-pill" data-entry-type="annual_leave" disabled>AL</button>', want: 'opacity: 1; text-decoration-line: line-through; outline-style: dashed; color: var(--text-light); background-color: transparent' },
    { what: 'the roster review: a skipped day’s tag loses the colour of what it will not do', url: '/operations.html', at: '.roster-act',
        html: '<div class="roster-change-row roster-change-diff is-skipped"><span class="roster-act act-update">Update</span></div>', want: 'background-color: white; color: var(--text-mid)' },
    { what: 'Pay: a pay award not on a payslip yet is the orange warning, not a yellow banner', url: '/paycalc.html', at: '.payslip-note',
        html: '<div id="resultRateNotice" class="payslip-note">The award is not on payslips yet.</div>', want: 'background-color: color-mix(in oklab, var(--orange) 10%, white); color: var(--text-dark); border-top-style: none; padding-left: 12px' },
    { what: 'Settings: a save’s answer is the app’s one receipt', url: '/settings.html', at: '.contact-feedback',
        html: '<div class="contact-feedback ok">Saved.</div>', want: 'background-color: var(--green-light); color: var(--success-text); padding-left: 14px' },
    { what: 'Saved Changes: a delete’s answer is the app’s one receipt', url: '/admin.html', at: '.list-feedback',
        html: '<div class="list-feedback error">Not deleted.</div>', want: 'background-color: var(--error-bg); color: var(--error-text); padding-left: 14px; border-top-style: none; border-top-left-radius: 10px' },
    { what: 'Staff Guide: a heading first in its column on a phone has its hairline too', url: '/staff-guide.html', size: PHONE, at: 'h2',
        html: '<div class="cols"><div></div><div><h2>x</h2></div></div>', want: 'border-top-width: 1px; border-top-style: solid' },
];

for (const { what, url, html, at, want, size } of STATES) test(what, async ({ page }, info) => {
    test.skip(info.project.name !== 'chromium', 'one engine is enough: it asks which rule wins');
    if (size) await page.setViewportSize({ width: size[0], height: size[1] });
    await page.goto(url);
    const { is, should } = await page.evaluate(({ html, at, want }) => {
        const host = document.createElement('div');
        host.innerHTML = html;
        document.body.append(host);
        const el = /** @type {HTMLElement} */ (host.querySelector(at));
        // The same place in the tree, so a token set on an ancestor means the same thing to both.
        const probe = document.createElement('div');
        probe.style.cssText = want;
        (el.parentElement?.closest('div') ?? host).append(probe);
        const props = want.split(/;\s*/).map(d => d.split(':')[0].trim());
        const read = (/** @type {Element} */ e) => Object.fromEntries(props.map(p => [p, getComputedStyle(e).getPropertyValue(p)]));
        return { is: read(el), should: read(probe) };
    }, { html, at, want });
    expect(Object.values(should).some(v => !/^(none|rgba\(0, 0, 0, 0\)|0px)$/.test(v)), 'the wanted look must be a look').toBe(true);
    expect(is).toEqual(should);
});

// NEVER THE COLOUR ALONE: good news on Operations was a green box and nothing else, where every other page's leads with ✓.
test('Operations: an answer says what it is by its mark, in one paragraph or several', async ({ page }, info) => {
    test.skip(info.project.name !== 'chromium', 'one engine is enough: it asks which rule wins');
    await page.goto('/operations.html');
    const marks = await page.evaluate(() => {
        /** @type {Record<string, string[]>} */ const out = {};
        for (const tone of ['ok', 'err', 'warn', 'note', 'working']) for (const html of ['Said.', '<p>Said.</p><p>More.</p>', '']) {
            const box = document.createElement('div');
            box.className = `huddle-feedback huddle-feedback--${tone}`;
            box.innerHTML = html;
            document.body.append(box);
            const drawn = [box, ...box.children].map(e => /[✓⚠]/u.exec(getComputedStyle(e, '::before').content)?.[0] ?? '').join('');
            (out[tone] ??= []).push(drawn);
        }
        return out;
    });
    expect(marks, 'one mark each, on the first line only, and none on an empty box').toEqual({ ok: ['✓', '✓', ''], err: ['⚠', '⚠', ''], warn: ['⚠', '⚠', ''], note: ['', '', ''], working: ['', '', ''] });
});
