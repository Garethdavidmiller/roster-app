"""Read out/states*/<state>.fonts.json (states.spec.mjs with FONTS=1) against §5 of SATIN_DESIGN_LANGUAGE.md.

python3 -I experiments/livery/type-audit.py [out/states]   — prints each kind of finding, worst first.
"""
import json, sys, glob, os, re
from collections import defaultdict
d = sys.argv[1] if len(sys.argv) > 1 else os.path.join(os.path.dirname(__file__), 'out', 'states')
SCALE = {11, 12, 13, 14, 15, 16, 18, 20}
CODES = re.compile(r'^(RD|AL|RDW|OFF|SICK|SPARE|TRG|IND|ASSESS|TEAM|UNION|MEET|MYB|CEA|CES|PDF|YTD|HPP|NI|P\d+|[A-Z]{1,3}\d*|\d.*)$')
rows, gaps = [], []
for f in sorted(glob.glob(os.path.join(d, '*.fonts.json'))):
    st = os.path.basename(f)[:-len('.fonts.json')]
    j = json.load(open(f))
    rows += [dict(r, state=st) for r in j['text']]
    gaps += [dict(g, state=st) for g in j['gaps']]
def show(title, items, key=lambda r: (r['el'], r['size'], r['weight'], r['case'])):
    seen = {}
    for r in items:
        seen.setdefault(key(r), []).append(r)
    print(f'\n== {title}: {len(seen)}')
    for k, rs in sorted(seen.items(), key=lambda kv: -len(kv[1]))[:60]:
        r = rs[0]
        print(f"  {r['size']:>4}/{r['weight']} {r['case'][:5]:5} {r['el'][:46]:46} in {r['in'][:26]:26} ×{len(rs):<3} {r['state'][:22]:22} “{r['text'][:34]}”")
show('off the scale (not 11–20 or a figure ≥24)', [r for r in rows if r['size'] not in SCALE and r['size'] < 24])
show('weights other than 400/600/700', [r for r in rows if r['weight'] not in (400, 600, 700)])
show('capitals (text-transform, or written in capitals) — codes excluded', [r for r in rows if (r['case'] == 'uppercase' or r['caps']) and not CODES.match(r['text'].strip())])
show('not Inter', [r for r in rows if 'Inter' not in r['face']], key=lambda r: (r['el'], r['face']))
show('bigger than its section\'s title (not a figure)', [r for r in rows if r['title'] and r['size'] > r['title'] and not re.match(r'^[£\d]', r['text'])])
# The same element drawn at different sizes on different pages/states.
by = defaultdict(set)
for r in rows: by[re.sub(r'#\w+', '', r['el'])].add((r['size'], r['weight']))
print('\n== one element, several sizes')
for k, v in sorted(by.items()):
    if len(v) > 1 and len(k) > 3: print(f'  {k[:50]:50} {sorted(v)}')
print('\n== 15px and over, row words (not titles/figures)')
show('', [r for r in rows if 15 <= r['size'] < 24 and not re.search(r'h1|h2|h3|title|sp-w|stat-val|fig|total|amount', r['el'])])
print('\n== heading → first words, per page (px)')
pg = defaultdict(list)
for g in gaps: pg[g['state'].split('-')[0]].append(g)
for p, gs in sorted(pg.items()):
    vals = defaultdict(list)
    for g in gs: vals[g['gap']].append(f"{g['card']}→{g['first']}")
    print(f'  {p:10} ' + '  '.join(f'{k}px×{len(v)}' for k, v in sorted(vals.items())))
print('\n== every gap, split: inside the head + below it')
common = max(set(g['gap'] for g in gaps), key=[g['gap'] for g in gaps].count)
print('  common:', common)
seen = set()
for g in gaps:
    k = (g['card'], g['gap'])
    if k not in seen:
        seen.add(k); print(f"  {g['gap']:>4}px (head {g.get('inHead')} + {g.get('below')}) {g['state'][:22]:22} {g['card'][:34]:34} {g['last'][:30]:30} → {g['first'][:40]}")
