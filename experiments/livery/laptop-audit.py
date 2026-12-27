"""Read laptop-audit.spec.mjs's measures and print what each window shows first, what scrolls sideways, what the keyboard
meets, and which pop-ups do not fit the short laptop.
python3 -I experiments/livery/laptop-audit.py [before|after]"""
import json, os, sys
phase = sys.argv[1] if len(sys.argv) > 1 else 'before'
m = json.load(open(os.path.join(os.path.dirname(__file__), 'out', 'laptop', phase, 'metrics.json')))

print('PAGES — first screen (key: is the page\'s main thing on it, whole?) · content width · longest prose line · fixed share')
for k in sorted(x for x in m if x.startswith(('calendar ', 'team ', 'admin ', 'pay ', 'operations ', 'settings ', 'newlink ', 'selector ', 'guide ', 'signin ', 'frontdoor '))):
    v = m[k]; key = v.get('key') or {}
    flags = []
    if v['hScroll']: flags.append(f"SIDEWAYS {v['hScroll']}px")
    if key and not key.get('onFirstScreen'): flags.append('MAIN BELOW FOLD')
    if v['longestLineCh'] > 90: flags.append(f"LONG LINES {v['longestLineCh']}ch")
    if v['fixedShare'] > 25: flags.append(f"FIXED {v['fixedShare']}%")
    print(f"  {k:24} key {('whole' if key.get('wholeOnFirstScreen') else 'top '+str(key.get('top'))) if key else '-':10} content {v['content']['width'] or '-':>5} of {v['vw']:>4}  line {v['longestLineCh'] or 0:>3}ch  fixed {v['fixedShare'] or 0:>3}%  page {v['docH']:>5}  {' · '.join(flags)}")

print('\nSWEEP — sideways scroll by width')
widths = {}   # one entry per width AND page, 'sweep 599 calendar'
for k in (x for x in m if x.startswith('sweep ')):
    _, w, page = k.split(None, 2)
    widths.setdefault(int(w), {})[page] = m[k]['hScroll']
for w in sorted(widths):
    print(f"  {w:5} {({p: h for p, h in widths[w].items() if h}) or 'none'}")

print('\nTASKS')
for k in sorted(x for x in m if x.startswith('task ')): print(f"  {k}: {json.dumps(m[k])[:400]}")

print('\nPOP-UPS that do not fit, and how')
for k in sorted(x for x in m if x.startswith('popups ')):
    bad = {i: v for i, v in m[k].items() if not v['fits'] or v.get('titleVisible') is False}
    print(f"  {k}: {len(m[k])} opened, {len(bad)} not whole on screen")
    for i, v in bad.items(): print(f"     {i:44} top {v['top']:>4} bottom {v['bottom']:>4} (h {v['h']}) scrolls inside: {v['scrolls']} title seen: {v['titleVisible']}")

print('\nKEYBOARD — stops without a ring, stops off screen, and jumps back up the screen')
for k in sorted(x for x in m if x.startswith('keys ')):
    stops = [s for s in m[k] if s]
    noring = [s['el'] + ' ' + s['label'] for s in stops if not s['ring']]
    off = [s['el'] for s in stops if not s['inView']]
    jumps = [f"{a['label'] or a['el']} → {b['label'] or b['el']}" for a, b in zip(stops, stops[1:]) if b['y'] < a['y'] - 120]
    print(f"  {k}: {len(stops)} stops · no ring {len(noring)} {noring[:4]} · off screen {len(off)} · back up the screen {jumps[:4]}")
