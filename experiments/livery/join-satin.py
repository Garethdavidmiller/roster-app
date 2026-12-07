#!/usr/bin/env python3
"""join-satin.py — join the Calendar's Satin prototype into the two served stylesheets the admin's test uses.

    python3 experiments/livery/join-satin.py        (from the repository root)

Writes index-satin.css and index-satin-overlays.css at the root (parts of index.css: scripts/app-pages.mjs). The
prototype files under experiments/livery/ stay the source — their comments hold the reasoning — so a change to Satin is
made there and joined again; the served files are never edited by hand.

What the join does, beyond concatenating:
  · leaves the comments behind (the prototype keeps them) and wraps the design in `@media screen`, so a printout is
    today's, then appends the print block that hides what satin-calendar.js ADDS to the page;
  · keeps only what the CALENDAR can show. The pop-ups file also dresses Admin, Settings, the Links Selector, the guides
    and the signed-out sign-in screens (body.satinadmin and friends), none of which the Calendar loads; a selector
    naming one of those is dropped, and `body:is(.satinpage, .satinadmin)` becomes `body.satinpage`;
  · writes each `:is(a, b) x` list out as `a x, b x`, and each selector on one line, so the repository's CSS checks
    (which read a selector list by its commas) read what the browser reads;
  · drops the About panel's "You are here" badge colours: a page sheet may not colour a page badge (the badge reads the
    page's own tokens — page-identity-parity.test.mjs), so in the test About keeps today's badge.
"""
import re
from pathlib import Path

LIVERY = Path('experiments/livery')
CALENDAR_ONLY_DROP = ['.satinadmin', '.satinsettings', '.satinsel', '.satinguide', '.auth-ready', '#bootPlaceholder',
                      '#sp-x', '.sp-door-line', '.sp-docdate']
SHEET = re.compile(r'\.lb-sheet\b')
SHEET_RULES = []
COLOUR = re.compile(r'(?:^|[;\s])(?:background(?:-color)?|color|border(?:-color)?)\s*:')


def strip_comments(t):
    return re.sub(r'/\*.*?\*/', '', t, flags=re.S)


def split_top(s, sep=','):
    """Split on `sep` outside parentheses."""
    out, depth, cur = [], 0, ''
    for ch in s:
        if ch == '(':
            depth += 1
        elif ch == ')':
            depth -= 1
        if ch == sep and depth == 0:
            out.append(cur)
            cur = ''
        else:
            cur += ch
    out.append(cur)
    return [p.strip() for p in out if p.strip()]


def expand_is(sel):
    """`a :is(b, c) d` → [`a b d`, `a c d`] for every :is( ) at the selector's top level — never one inside :not( ),
    :has( ) or another :is( ), where the alternatives do not distribute."""
    m, depth = None, 0
    for i, ch in enumerate(sel):
        if ch == '(':
            depth += 1
        elif ch == ')':
            depth -= 1
        elif depth == 0 and sel.startswith(':is(', i):
            m = re.compile(r':is\(').match(sel, i)
            break
    if not m:
        return [sel]
    start = m.end()
    depth, i = 1, start
    while depth:
        depth += {'(': 1, ')': -1}.get(sel[i], 0)
        i += 1
    inner = sel[start:i - 1]
    pre, post = sel[:m.start()], sel[i:]
    # `body:is(...)`, `x:is(...)`: an :is() glued to a compound expands in place.
    out = []
    for alt in split_top(inner):
        out.extend(expand_is(pre + alt + post))
    return out


def tokens(t):
    """Top-level CSS items: ('rule', selector, body) or ('at', prelude, [children])."""
    items, i, n = [], 0, len(t)
    while i < n:
        j = t.find('{', i)
        if j < 0:
            break
        prelude = t[i:j].strip()
        depth, k = 1, j + 1
        while depth:
            depth += {'{': 1, '}': -1}.get(t[k], 0)
            k += 1
        inner = t[j + 1:k - 1]
        if prelude.startswith('@'):
            items.append(('at', ' '.join(prelude.split()), tokens(inner)))
        else:
            items.append(('rule', ' '.join(prelude.split()), ' '.join(inner.split())))
        i = k
    return items


def keep_selector(sel, body):
    sel = sel.replace('body:is(.satinpage, .satinadmin)', 'body.satinpage')
    if any(tok in sel for tok in CALENDAR_ONLY_DROP):
        return None
    if '.lightbox-badge' in sel and COLOUR.search(body):
        return None
    return sel


def render(items, ind='    '):
    out = []
    for it in items:
        if it[0] == 'at':
            inner = render(it[2], ind + '    ')
            if inner:
                out.append(f'{ind}{it[1]} {{\n{inner}\n{ind}}}')
            continue
        _, sel, body = it
        body = body.replace('background-image: var(--sp-search, none);', '').strip()
        if not body:
            continue
        sels = []
        for s in split_top(sel.replace('body:is(.satinpage, .satinadmin)', 'body.satinpage')):
            for e in expand_is(s):
                k = keep_selector(e, body)
                if k and k not in sels:
                    sels.append(k)
        # A bottom sheet is a phone's (shared-overlays.css: `@media screen and (max-width: 600px)`), and every query
        # that styles one asks the same question (sheet-drag.test.mjs), so a selector naming `.lb-sheet` goes there.
        phone = [x for x in sels if SHEET.search(x)]
        rest = [x for x in sels if not SHEET.search(x)]
        if rest:
            out.append(f'{ind}{", ".join(rest)} {{ {body} }}')
        if phone:
            SHEET_RULES.append(f'{", ".join(phone)} {{ {body} }}')
    return '\n'.join(out)


HEAD = '''/*
 * {name} — THE SATIN CALENDAR, part {n} of 2: {what}. The admin's test of the new design (owner, 7 Dec 2026).
 *
 * Every rule is scoped to a body class satin-calendar.js adds (body.satinpage and its siblings), and that module is
 * loaded only for the admin, on a device whose Settings switch is on (satin-flag.js). For everybody else these rules
 * match nothing. They are parts of index.css (scripts/app-pages.mjs → STYLESHEET_PARTS) so the offline cache holds them
 * and they apply with the page's first paint, not a moment after it.
 *
 * GENERATED — never edit by hand. experiments/livery/join-satin.py joins the prototype that was photographed and
 * measured there (each section names its file, whose comments keep the reasoning; SATIN_DESIGN_LANGUAGE.md is the
 * design), keeping only what the Calendar can show. A change to Satin is made there and joined again.
 *
 * SCREEN ONLY: a printout stays today's.{extra}
 */
'''
PRINT = '''
@media print {
    body.satinpage .sp-bar,
    body.satinpage .sp-ghost,
    body.satinpage .sp-dot,
    body.satinpage .sf-body,
    body.satinpage .sf-glyph,
    body.satinpage .sf-mark,
    body.satinpage .calendar-header #prevMonth,
    body.satinpage .calendar-header #nextMonth,
    body.satinpage .sp-sub > .control-group { display: none !important; }
}
'''


def build(parts, out, n, what, extra='', tail='', hidden=()):
    blocks = []
    for p in parts:
        items = tokens(strip_comments((LIVERY / f'livery-{p}-satin.css').read_text()))
        body = render(items, '    ')
        if body:
            blocks.append(f'    /* ── experiments/livery/livery-{p}-satin.css ── */\n{body}')
    if hidden:
        # `hidden` still hides: a Satin rule that gives one of these a display would show it while the code believes it
        # hidden, so each takes its [hidden] companion, one step more specific than the rule it answers.
        blocks.append('    /* ── `hidden` still hides ── */\n    ' + ', '.join(f'{h}[hidden]' for h in hidden) + ' { display: none; }')
    if SHEET_RULES:
        blocks.append('}\n@media screen and (max-width: 600px) {\n    /* ── the bottom sheets, a phone\'s ── */\n'
                      + '\n'.join('    ' + r for r in SHEET_RULES))
        SHEET_RULES.clear()
    text = HEAD.format(name=out, n=n, what=what, extra=extra) + '@media screen {\n' + '\n'.join(blocks) + '\n}\n' + tail
    Path(out).write_text(text)
    print(f'{out}: {len(text.splitlines())} lines')


build(['page', 'team', 'day', 'al', 'nav', 'onwith'], 'index-satin.css', 1,
      'the month, Team Week View, the day and leave sheets, the menu', hidden=['body.satinnav .nav-panel-bell'])
build(['overlays'], 'index-satin-overlays.css', 2, 'the pop-ups (notices, About, pickers, the document viewers)',
      extra=' The print block at the end hides what satin-calendar.js ADDED to the page —\n'
            ' * the bar, the words drawn in each day, the inert copies of the arrows — and the moved arrows and name, as the\n'
            " * Calendar's own print rules hide them where they normally sit.",
      tail=PRINT, hidden=['body.satinpage .notice-cta', 'body.satinpage .notice-actions',
                          'body.satinpage #iconLightboxContent > .lightbox-bug-link', 'body.satinpage .pwf-escape'])
