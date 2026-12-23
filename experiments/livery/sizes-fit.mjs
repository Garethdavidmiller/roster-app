// What a size does to a screen, in numbers: runs IN the page (page.evaluate), so it closes over nothing.
/** @param {'touch'|'mouse'} input */
export function fit(input) {
    const vw = innerWidth, vh = innerHeight, root = /** @type {HTMLElement} */ (document.scrollingElement);
    /** @type {string[]} */ const faults = [];
    const name = (/** @type {Element} */ e) => `${e.tagName.toLowerCase()}${e.id ? '#' + e.id : ''}${[...e.classList].slice(0, 2).map(c => '.' + c).join('')}`;
    const shown = (/** @type {Element} */ e) => e.checkVisibility({ opacityProperty: true, visibilityProperty: true });
    const text = (/** @type {Element} */ e) => (e.textContent ?? '').replace(/\s+/g, ' ').trim().slice(0, 44);
    const add = (/** @type {string} */ k, /** @type {string} */ d) => { const s = `${k}: ${d}`; if (!faults.includes(s) && faults.length < 60) faults.push(s); };
    const overlay = [...document.querySelectorAll('.lb-overlay.visible, .lb-overlay.open')].filter(shown).at(-1);
    const scope = overlay ?? document.body;
    if (root.scrollWidth > vw + 1) add('page-sideways', `${root.scrollWidth - vw}px past the window`);
    const scrolls = (/** @type {CSSStyleDeclaration} */ cs, /** @type {'overflowX'|'overflowY'} */ k) => /auto|scroll/.test(cs[k]);
    // 1. words cut by a box that hides them (an ellipsis counts), or past the window with nothing to scroll
    const walk = document.createTreeWalker(scope, NodeFilter.SHOW_TEXT);
    for (let n = walk.nextNode(); n; n = walk.nextNode()) {
        const e = n.parentElement; if (!e || !(n.textContent ?? '').trim() || !shown(e) || e.closest('.sr-only, .visually-hidden, option, svg, script, style, .fieldpick, .app-header-brand')) continue;   // the masthead's brand is clipped away beside the rail, for a screen reader
        const r = document.createRange(); r.selectNodeContents(n); const t = r.getBoundingClientRect(); if (t.width < 2 || t.height < 2) continue;
        for (let a = /** @type {Element|null} */ (e); a && a !== document.documentElement; a = a.parentElement) {
            const cs = getComputedStyle(a), b = a.getBoundingClientRect();
            if (scrolls(cs, 'overflowX') || scrolls(cs, 'overflowY')) break;
            if (b.width < 3 || b.height < 3) break;   // a clipped-away label for a screen reader
            if (/hidden|clip/.test(cs.overflowX) && (t.right > b.right + 1.5 || t.left < b.left - 1.5)) { add('cut-words', `${name(a)} “${text(e)}” by ${Math.round(Math.max(t.right - b.right, b.left - t.left))}px`); break; }
            if (/hidden|clip/.test(cs.overflowY) && t.bottom > b.bottom + 2 && t.top < b.bottom) { add('cut-below', `${name(a)} “${text(e)}” by ${Math.round(t.bottom - b.bottom)}px`); break; }
            if (cs.position === 'fixed') break;
        }
    }
    // 2. a control: past the window, too small for a finger, its words broken over lines, or buried
    const inScroller = (/** @type {Element} */ e) => { for (let a = e.parentElement; a && a !== document.body; a = a.parentElement) { const c = getComputedStyle(a); if (scrolls(c, 'overflowX') && a.scrollWidth > a.clientWidth + 1) return true; } return false; };
    for (const e of scope.querySelectorAll('button, a[href], input:not([type=hidden]), select, textarea, [role=button], [tabindex="0"]')) {
        if (!shown(e) || e.closest('[inert]')) continue;
        const r = e.getBoundingClientRect(); if (r.width < 2 || r.height < 2) continue;
        if ((r.right > vw + 1 || r.left < -1) && !inScroller(e) && !e.closest('.nav-panel')) add('control-off-side', `${name(e)} “${text(e)}” ${Math.round(r.left)}–${Math.round(r.right)}`);
        if (e.matches('button, .btn-action, [role=button]') && !e.closest('.sp-bar') && !e.matches('.calendar-day, .picker-opt, .nav-panel-link, .card-header-toggle') && (e.textContent ?? '').trim().length < 30) {
            const rg = document.createRange(); rg.selectNodeContents(e); const lines = new Set([...rg.getClientRects()].filter(q => q.width > 4 && q.height > 8).map(q => Math.round(q.bottom / 6)));
            if (lines.size > 2) add('button-wraps', `${name(e)} “${text(e)}” ${lines.size} lines`);
        }
        if (r.top >= 0 && r.bottom <= vh && r.left >= 0 && r.right <= vw) {
            const x = r.left + r.width / 2, y = r.top + r.height / 2;
            // scrolled out of its own list (the rail's, a sheet's): reachable, so not buried
            let out = false; for (let a = e.parentElement; a && a !== document.body; a = a.parentElement) { const c = getComputedStyle(a), q = a.getBoundingClientRect(); if ((scrolls(c, 'overflowY') || scrolls(c, 'overflowX')) && (y > q.bottom || y < q.top || x > q.right || x < q.left)) { out = true; break; } }
            if (out) continue;
            const at = document.elementFromPoint(x, y);
            if (at && at !== e && !e.contains(at) && !at.contains(e) && !(at.closest('label')?.contains(e)) && !e.closest('label')?.contains(at)) {
                const bar = at.closest('*'); add('buried', `${name(e)} “${text(e)}” under ${bar ? name(bar) : '?'}`);
            }
            if (input === 'touch' && at && (at === e || e.contains(at))) {
                const hit = (/** @type {number} */ dx, /** @type {number} */ dy) => { const q = document.elementFromPoint(x + dx, y + dy); return !!q && (q === e || e.contains(q) || !!e.closest('label')?.contains(q)); };
                if (e.matches('button, [role=button], select') && !(hit(0, -17) && hit(0, 17) && hit(-17, 0) && hit(17, 0))) add('small-target', `${name(e)} “${text(e)}” ${Math.round(r.width)}×${Math.round(r.height)}`);
            }
        }
    }
    // 3. width that does no work: prose too long to read, a pair of words flung apart, a control stretched
    for (const p of scope.querySelectorAll('p, li, .hint, .card-explainer')) {
        if (!shown(p) || (p.textContent ?? '').trim().length < 90 || p.querySelector('p, li')) continue;
        const ch = Math.round(p.getBoundingClientRect().width / (parseFloat(getComputedStyle(p).fontSize) * 0.5));
        if (ch > 92) add('long-line', `${name(p)} ~${ch} characters “${text(p)}”`);
    }
    for (const e of scope.querySelectorAll('div, li, dl, p, tr, summary')) {
        const cs = getComputedStyle(e); if (cs.display !== 'flex' || !/between/.test(cs.justifyContent) || e.childElementCount !== 2 || !shown(e)) continue;
        const [a, b] = [...e.children]; const ra = document.createRange(), rb = document.createRange(); ra.selectNodeContents(a); rb.selectNodeContents(b);
        const gap = rb.getBoundingClientRect().left - ra.getBoundingClientRect().right; if (gap > 380 && text(a) && text(b)) add('flung-apart', `${name(e)} “${text(a)}” … “${text(b)}” ${Math.round(gap)}px`);
    }
    for (const e of scope.querySelectorAll('button.btn-action, button.btn-primary, input:not([type=checkbox]):not([type=radio]):not([type=hidden]), select, textarea')) {
        const w = e.getBoundingClientRect().width; if (shown(e) && w > 620) add('stretched', `${name(e)} “${text(e) || /** @type {HTMLInputElement} */ (e).placeholder || ''}” ${Math.round(w)}px`);
    }
    // 4. what is fixed or stuck, and how much of a short window it takes
    let fixedH = 0; /** @type {string[]} */ const bars = [];
    if (!overlay) for (const e of document.querySelectorAll('body *')) {
        const p = getComputedStyle(e).position; if (p !== 'fixed' && p !== 'sticky') continue; if (!shown(e)) continue;
        const r = e.getBoundingClientRect(); if (r.height < 24 || r.width < vw * 0.3 || r.top >= vh || r.bottom <= 0 || r.height > vh * 0.9 || bars.some(b => b.startsWith(name(e) + ' '))) continue;
        bars.push(`${name(e)} ${Math.round(r.height)}@${Math.round(r.top)}`); fixedH += r.height;
    }
    // 5. a pop-up: does it fit, and are its acts reachable?
    let pop = null;
    if (overlay) {
        const c = overlay.querySelector('.lb-content') ?? overlay.firstElementChild; const r = c?.getBoundingClientRect();
        if (c && r) {
            pop = { w: Math.round(r.width), h: Math.round(r.height), top: Math.round(r.top), bottom: Math.round(r.bottom) };
            if (r.top < -1 || r.bottom > vh + 1) add('pop-up-off-screen', `${name(c)} ${Math.round(r.top)}–${Math.round(r.bottom)} of ${vh}`);
            for (const b of c.querySelectorAll('button, a[href]')) { const q = b.getBoundingClientRect(); if (!shown(b) || (q.bottom <= vh + 1 && q.top >= -1)) continue; let ok = false; for (let a = b.parentElement; a && a !== overlay.parentElement; a = a.parentElement) if (scrolls(getComputedStyle(a), 'overflowY') && a.scrollHeight > a.clientHeight + 1) ok = true; if (!ok) add('act-unreachable', `${name(b)} “${text(b)}” at ${Math.round(q.top)}`); }
        }
    }
    return { rail: document.body.classList.contains('sp-rail'), docH: root.scrollHeight, bars, fixedShare: Math.round(100 * fixedH / vh), pop, faults };
}
