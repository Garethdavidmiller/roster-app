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

/** `want`: a declaration, computed on an empty box beside it, so a token is compared by its value.
 *  @type {{ what: string, url: string, html: string, at: string, want: string }[]} */
const STATES = [
    { what: 'Account status: a member with a password of their own is a green pill', url: '/operations.html', at: '.acct-pw',
        html: '<span class="acct-pw">✓ Own</span>', want: 'background-color: color-mix(in oklab, var(--green) 10%, white); color: var(--success-text)' },
    { what: 'Pay, days from the calendar: Boxing Day wears the Rest Day Working tint', url: '/paycalc.html', at: '.roster-day-chip',
        html: '<div class="roster-day-row"><span class="roster-day-chip roster-day-chip--box">Boxing Day</span></div>', want: 'background-color: color-mix(in oklab, var(--rdw) 10%, white); color: var(--rdw-text)' },
    { what: 'Team View: an absent colleague has the absence tile', url: '/', at: 'td',
        html: '<table class="team-table"><tbody><tr><td class="tv-cell tv-sick">🪑</td></tr></tbody></table>', want: 'background-color: color-mix(in oklab, var(--absence) 16%, white); color: var(--absence-text)' },
    { what: 'week picker: the week under the pointer is a band', url: '/admin.html', at: '.dp-hoverweek',
        html: '<div class="dp-grid dp-week"><button class="dp-day dp-hoverweek">9</button></div>', want: 'background-color: var(--sp-dp-band); border-top-left-radius: 0' },
    { what: 'the Christmas card: scrolled, its ✕ sits on a disc', url: '/', at: '.lb-close',
        html: '<div class="lb-content notice-lb-content notice-lb-content--christmas is-scrolled"><button class="lb-close lb-close--pinned">✕</button></div>',
        want: 'background-color: var(--want-disc); border-top-left-radius: 50%' },
    { what: 'Record Annual Leave: the day under the pointer is a disc on the 1st too', url: '/admin.html', at: '.rp-preview-end',
        html: '<div class="rp-grid"><button class="rp-day rp-preview-end">1</button></div>',
        want: 'background-image: radial-gradient(circle closest-side, color-mix(in oklch, var(--page-accent) 30%, white) 95%, transparent 100%)' },
    { what: 'Saved Changes: a kind of change with no colour of its own is still a card', url: '/admin.html', at: '.override-card',
        html: '<div class="override-card" data-type="">x</div>', want: 'background-color: white' },
    { what: 'New CEA Link: a night has the night colour', url: '/newlink.html', at: '.nl-d--night',
        html: '<span class="nl-d nl-d--night">22:00</span>', want: 'background-color: color-mix(in oklab, var(--night) 16%, white)' },
];

for (const { what, url, html, at, want } of STATES) test(what, async ({ page }, info) => {
    test.skip(info.project.name !== 'chromium', 'one engine is enough: it asks which rule wins');
    await page.goto(url);
    const { is, should } = await page.evaluate(({ html, at, want }) => {
        const host = document.createElement('div');
        host.innerHTML = html;
        document.body.append(host);
        const el = /** @type {HTMLElement} */ (host.querySelector(at));
        // The same place in the tree, so a token set on an ancestor means the same thing to both.
        const probe = document.createElement('div');
        probe.style.setProperty('--want-disc', getComputedStyle(el).getPropertyValue('--lb-close-disc') || 'white');
        probe.style.cssText += want;
        (el.parentElement?.closest('div') ?? host).append(probe);
        const props = want.split(/;\s*/).map(d => d.split(':')[0].trim());
        const read = (/** @type {Element} */ e) => Object.fromEntries(props.map(p => [p, getComputedStyle(e).getPropertyValue(p)]));
        return { is: read(el), should: read(probe) };
    }, { html, at, want });
    expect(Object.values(should).some(v => !/^(none|rgba\(0, 0, 0, 0\)|0px)$/.test(v)), 'the wanted look must be a look').toBe(true);
    expect(is).toEqual(should);
});
