#!/usr/bin/env python3
"""join-satin.py — join the Satin prototype into the served stylesheets the new design's test uses.

    python3 design/satin/join-satin.py        (from the repository root)

Writes, at the root, one Satin part per stylesheet that a Satin page loads (scripts/app-pages.mjs → STYLESHEET_PARTS),
so each page carries only the rules it can show:
  · shared-satin.css    (a part of shared.css: every app page) — the pop-ups, the menu, the sign-in screens and the
                        card pages' recipe (Admin, Settings, New CEA Link, Trains, Pay, Operations and the Link Designer);
  · index-satin.css     (a part of index.css: the Calendar and the Links Selector) — the month, Team Week View, the day
                        and leave sheets, On with you;
  · settings-satin.css  (a part of settings.css) — what only Settings has;
  · links-selector-satin.css (a part of links-selector.css) — what only the Links Selector has;
  · newlink-satin.css   (a part of newlink.css) — what only New CEA Link has;
  · trains-satin.css    (a part of trains.css) — what only Trains has;
  · paycalc-satin.css   (a part of paycalc.css) — what only the Pay Calculator has;
  · operations-satin.css (a part of operations.css) — what only Operations has;
  · link-designer-satin.css (a part of the Link Designer's sheet) — what only the Link Designer has, and its paper;
  · guide-satin.css     (beside guide-shell.css on the five guides, which load no app stylesheet).
The sources under design/satin/<served sheet>/ stay the source — their comments hold the reasoning — so a change to Satin
is made there and joined again; the served files are never edited by hand.

What the join does, beyond concatenating:
  · leaves the comments behind (the prototype keeps them) and wraps the design in `@media screen`, so a printout is
    today's, then appends the print block that hides what the Satin modules ADD to the page;
  · keeps only what the sheet's pages can show: a selector naming another page's class is dropped;
  · writes each `:is(a, b) x` list out as `a x, b x`, and each selector on one line, so the repository's CSS checks
    (which read a selector list by its commas) read what the browser reads;
  · drops the About panel's "You are here" badge colours: a page sheet may not colour a page badge (the badge reads the
    page's own tokens — page-identity-parity.test.mjs), so About keeps today's badge.
"""
import re
import sys
from pathlib import Path

SATIN = Path('design/satin')
# The join reads and writes RELATIVE to where it runs — satin-join-fresh.test.mjs runs it in a scratch folder so the
# served sheets are never touched — so run anywhere else it used to stop on a bare FileNotFoundError. It says why instead.
if not SATIN.is_dir():
    sys.exit('join-satin.py: run it from the repository root — design/satin/ is not under ' + str(Path.cwd()))
SHEET = re.compile(r'\.lb-sheet(?![\w-])')   # not .lb-sheet-grab: \b matches before a hyphen
COLOUR = re.compile(r'(?:^|[;\s])(?:background(?:-color)?|color|border(?:-color)?)\s*:')


class SourceError(ValueError):
    """A source the join cannot read: an unclosed `{` or `(`. It used to surface as a bare IndexError with no file named."""


class Sheet:
    """What one served sheet's join carries from rule to rule: the page classes it never reaches (`drop`), and the rules
    for a phone's bottom sheets, gathered for their own block at the end. Passed in, never kept between sheets — they were
    module-level lists, cleared by hand after each sheet."""
    def __init__(self, drop):
        self.drop = list(drop)
        self.phone_rules = []

    def drops(self, sel):
        """Does this selector name a page the sheet never reaches? A whole class, never a prefix of a longer one — a bare
        substring test would also drop `.satinpage-x` for `.satinpage`."""
        return any(re.search(re.escape(tok) + r'(?![\w-])', sel) for tok in self.drop)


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
        if i >= len(sel):
            raise SourceError(f'an unclosed ":is(" in the selector "{sel}"')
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
            if k >= n:
                raise SourceError(f'an unclosed "{{" after "{prelude[:80]}"')
            depth += {'{': 1, '}': -1}.get(t[k], 0)
            k += 1
        inner = t[j + 1:k - 1]
        if prelude.startswith('@font-face'):
            # A descriptor block, not a rule list: kept whole (design/satin/shared/emoji.css).
            items.append(('face', '@font-face', ' '.join(inner.split())))
        elif prelude.startswith('@'):
            items.append(('at', ' '.join(prelude.split()), tokens(inner)))
        else:
            items.append(('rule', ' '.join(prelude.split()), ' '.join(inner.split())))
        i = k
    return items


def keep_selector(sel, body, sheet):
    if sheet.drops(sel):
        return None
    if '.lightbox-badge' in sel and COLOUR.search(body):
        return None
    return sel


def render(items, sheet, ind='    '):
    out = []
    for it in items:
        if it[0] == 'face':
            out.append(f'{ind}@font-face {{ {it[2]} }}')
            continue
        if it[0] == 'at':
            inner = render(it[2], sheet, ind + '    ')
            if inner:
                out.append(f'{ind}{it[1]} {{\n{inner}\n{ind}}}')
            continue
        _, sel, body = it
        body = body.strip()
        if not body:
            continue
        sels = []
        for s in split_top(sel):
            for e in expand_is(s):
                k = keep_selector(e, body, sheet)
                if k and k not in sels:
                    sels.append(k)
        # A bottom sheet is a phone's (shared-overlays.css: `@media screen and (max-width: 600px)`), and every query
        # that styles one asks the same question (sheet-drag.test.mjs), so a selector naming `.lb-sheet` goes there.
        phone = [x for x in sels if SHEET.search(x)]
        rest = [x for x in sels if not SHEET.search(x)]
        if rest:
            out.append(f'{ind}{", ".join(rest)} {{ {body} }}')
        if phone:
            sheet.phone_rules.append(f'{", ".join(phone)} {{ {body} }}')
    return '\n'.join(out)


HEAD = '''/*
 * {name} — THE NEW DESIGN (Satin), {what}. ON BY DEFAULT for everyone since v28.77; a device turns it off in
 * Settings → New Satin Design (satin-flag.js: off only where the switch's key reads '0').
 *
 * Every rule is scoped to a body class a Satin module adds (satin-dress-calendar.js on the Calendar, satin-dress-cards.js on the card
 * pages and the Links Selector, satin-dress-guides.js on the guides), so on a device that turned Satin off these rules match
 * nothing. They are parts of the page's own stylesheet so the offline cache holds them and they apply with the page's
 * first paint, not a moment after it.
 *
 * GENERATED — never edit by hand. design/satin/join-satin.py joins the prototype that was photographed and
 * measured there (each section names its file, whose comments keep the reasoning; SATIN_DESIGN_LANGUAGE.md is the
 * design), keeping only what this sheet's pages can show. A change to Satin is made there and joined again.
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
    body.satinpage .sf-corner,
    body.satinpage .calendar-header #prevMonth,
    body.satinpage .calendar-header #nextMonth,
    body.satinpage .sp-sub > .control-group,
    body.satinsel .sp-page-head { display: none !important; }
}
'''
# The card pages' head (satin-common.js → dressPageHead) is added to <main>, so a printout drew it unstyled above the page's
# own printed heading (the Satin check, 11 Dec 2026). Paper keeps today's print.
SHARED_PRINT = '''
@media print {
    body.satinadmin .sp-page-head { display: none !important; }
}
'''


# SATIN ON PAPER (owner, 11 Dec 2026): four sheets carry the Satin printout, appended raw after the screen block.
PAPER = ('\n * …except its paper: the print block at the end is Satin on paper (design/satin/<sheet>/print.css; '
         'SATIN_DESIGN_LANGUAGE.md §6.12),\n * every rule scoped to a Satin body class, so a device on today\'s design prints today\'s sheet.')



def paper(part):
    """This page's own paper. The masthead every Satin printout opens with is joined once, into shared-satin.css."""
    return '\n' + (SATIN / f'{part}.css').read_text()


def build(parts, out, what, drop=(), extra='', tail='', hidden=()):
    """Join the sources `parts` into the served sheet `out` (one row of SHEETS, below)."""
    sheet = Sheet(drop)
    blocks = []
    for p in parts:
        # `:not(#sp-x)` is a SPECIFICITY BOOST in a source — an id that matches nothing, so the prototype's `:is()` rule
        # outranks its neighbour. The served sheet expands `:is()` and needs no boost, so the join takes it out; it used to
        # DROP every rule carrying it, which silently lost two shared rules (the Satin check, 11 Dec 2026).
        src = SATIN / f'{p}.css'
        try:
            items = tokens(strip_comments(src.read_text()).replace(':not(#sp-x)', ''))
            body = render(items, sheet, '    ')
        except SourceError as e:
            sys.exit(f'join-satin.py: {src}: {e}')
        if body:
            blocks.append(f'    /* ── design/satin/{p}.css ── */\n{body}')
    if hidden:
        # `hidden` still hides: a Satin rule that gives one of these a display would show it while the code believes it
        # hidden, so each takes its [hidden] companion, one step more specific than the rule it answers.
        blocks.append('    /* ── `hidden` still hides ── */\n    ' + ', '.join(f'{h}[hidden]' for h in hidden) + ' { display: none; }')
    if sheet.phone_rules:
        blocks.append('}\n@media screen and (max-width: 600px) {\n    /* ── the bottom sheets, a phone\'s ── */\n'
                      + '\n'.join('    ' + r for r in sheet.phone_rules))
    text = HEAD.format(name=out, what=what, extra=extra) + '@media screen {\n' + '\n'.join(blocks) + '\n}\n' + tail
    Path(out).write_text(text)
    n = len(text.splitlines())
    print(f'{out}: {n} lines')
    # A served sheet over its cap fails stylesheet-ratchet.test.mjs; say so here, where the growth is made, and warn
    # while there is still room (shared-satin.css stood at 976 of 1000 on 11 Dec 2026). To stderr: the freshness test
    # reads stdout's "<sheet>: <n> lines" lines.
    cap = CAPS.get(out)
    if cap and n > cap:
        print(f'  ✗ {out} is {n} lines, over its {cap}-line cap (test/stylesheet-ratchet.test.mjs)', file=sys.stderr)
    elif cap and n > cap - 40:
        print(f'  ! {out} is {n} lines, {cap - n} under its {cap}-line cap', file=sys.stderr)


# The served sheets' line caps, read from the ratchet that holds them, so the join can warn before the test fails.
_RATCHET = Path('test/stylesheet-ratchet.test.mjs')
CAPS = {m[0]: int(m[1]) for m in re.findall(r"'([\w-]+-satin\.css)':\s*(\d+)", _RATCHET.read_text())} if _RATCHET.is_file() else {}

# ── THE SHEETS: one row each — the sources joined, the served file, what it is for, the page classes it never reaches
# (`drop`), what its header adds (`extra`), what follows the screen block (`tail`), and what must stay hidden (`hidden`).
CARD_PAGES = ['.satinadmin', '.satinsettings', '.satinnewlink', '.satintrains', '.satinpay', '.satinops', '.satinlinks']
SHEETS = [
    dict(parts=['shared/overlays', 'shared/nav', 'shared/cards', 'admin/screen', 'shared/desk', 'shared/emoji'], out='shared-satin.css',
         what='on every app page: the pop-ups (notices, About, pickers, the document viewers), the menu, the sign-in screens, and '
              'the card pages\' recipe (Admin, Settings, New CEA Link, Trains, Pay, Operations and the Link Designer)',
         drop=['.satinguide', '.sp-docdate'], extra=PAPER,
         tail=SHARED_PRINT + paper('shared/print-masthead') + paper('shared/print-notice'),
         hidden=['body.satinnav .nav-panel-bell', 'body.satinadmin .al-banner', 'body.satinadmin .al-banner .stat-breakdown',
                 'body.satinadmin .al-banner-warning-msg', 'body.satinpage .dialog-btn', 'body.satinadmin .dialog-btn', 'body.satinpage .notice-cta', 'body.satinadmin .notice-cta',
                 'body.satinpage .notice-actions', 'body.satinadmin .notice-actions',
                 'body.satinpage #iconLightboxContent > .lightbox-bug-link', 'body.satinadmin #iconLightboxContent > .lightbox-bug-link',
                 'body.satinpage .pwf-escape', 'body.satinadmin .pwf-escape']),
    dict(parts=['index/calendar', 'index/team', 'index/day', 'index/leave', 'index/onwith'], out='index-satin.css',
         what='on the Calendar and the Links Selector: the month, Team Week View, the day and leave sheets, On with you',
         drop=CARD_PAGES + ['.satinguide', '.satinsel'],
         extra=' The print block at the end hides what satin-dress-calendar.js and satin-dress-cards.js ADDED to the page —\n'
               ' * the bar, the words drawn in each day, the inert copies of the arrows — and the moved arrows and name, as the\n'
               " * Calendar's own print rules hide them where they normally sit." + PAPER,
         tail=PRINT + paper('index/print')),
    dict(parts=['settings/screen'], out='settings-satin.css', what='on Settings: what only Settings has',
         drop=['.satinguide', '.satinsel', '.satinops', '.satinlinks'],
         hidden=['body.satinsettings .btn-contact-remove', 'body.satinsettings .install-steps',
                 'body.satinsettings #notifKinds .notif-kind']),
    dict(parts=['newlink/screen'], out='newlink-satin.css', what='on New CEA Link: what only New CEA Link has',
         extra=PAPER, tail=paper('newlink/print'),
         drop=['.satinguide', '.satinsel', '.satinpage', '.satinsettings', '.satinops', '.satinlinks']),
    dict(parts=['trains/screen'], out='trains-satin.css', what='on Trains: what only Trains has',
         extra=PAPER, tail=paper('trains/print'),
         drop=['.satinguide', '.satinsel', '.satinpage', '.satinsettings', '.satinnewlink', '.satinops', '.satinlinks']),
    dict(parts=['paycalc/screen'], out='paycalc-satin.css', what='on the Pay Calculator: what only Pay has',
         extra=PAPER, tail=paper('paycalc/print'),
         drop=['.satinguide', '.satinsel', '.satinpage', '.satinsettings', '.satinnewlink', '.satintrains', '.satinops', '.satinlinks']),
    dict(parts=['operations/screen'], out='operations-satin.css', what='on Operations: what only Operations has',
         drop=['.satinguide', '.satinsel', '.satinpage', '.satinsettings', '.satinnewlink', '.satintrains', '.satinpay', '.satinlinks']),
    dict(parts=['link-designer/screen'], out='link-designer-satin.css', what='on the Link Designer: what only the Link Designer has',
         drop=['.satinguide', '.satinsel', '.satinpage', '.satinsettings', '.satinnewlink', '.satintrains', '.satinpay', '.satinops'],
         extra=' The print block at the end is the Link Designer\'s printed sheet in Satin (design/satin/link-designer/print.css): the one\n'
               ' * sheet whose PAPER moves forward with the screen (owner, 9 Dec 2026).',
         tail=(SATIN / 'link-designer/print.css').read_text()),
    dict(parts=['links-selector/screen'], out='links-selector-satin.css', what='on the Links Selector: what only the Selector has',
         drop=CARD_PAGES + ['.satinguide'], hidden=['body.satinsel .selector-link-note'],
         extra=PAPER, tail=paper('links-selector/print')),
    dict(parts=['guide/screen', 'shared/emoji'], out='guide-satin.css', what='on the five guides: their palette re-pointed and the shell as the app\'s',
         extra=PAPER, tail=(SATIN / 'guide/print.css').read_text(),
         drop=CARD_PAGES + ['.satinsel', '.satinpage']),
]
for spec in SHEETS:
    build(**spec)
