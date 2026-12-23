"""One contact sheet per state from sizes.spec.mjs's photographs, and faults.txt: every fault, with the sizes it shows at."""
import sys, json, pathlib, collections
from PIL import Image, ImageDraw
phase = sys.argv[1]; root = pathlib.Path(__file__).parent / 'out' / 'sizes' / phase; only = sys.argv[2:]
H = 420; out = root / 'sheets'; out.mkdir(exist_ok=True); lines = []
for d in sorted(p for p in root.iterdir() if p.is_dir() and p.name != 'sheets' and (not only or any(p.name.startswith(o) for o in only))):
    seen = collections.OrderedDict()
    for inp in ('touch', 'mouse'):
        f = d / f'{inp}.json'
        if not f.exists(): lines.append(f'## {d.name} {inp} — DID NOT OPEN'); continue
        j = json.loads(f.read_text())
        for e in j['errors']: seen.setdefault('js-error: ' + e, []).append(inp)
        for size, m in j['sizes'].items():
            if m['fixedShare'] > 34: seen.setdefault('bars-take-height', []).append(f"{size}={m['fixedShare']}%")
            for x in m['faults']: seen.setdefault(x, []).append(('t' if inp == 'touch' else '') + size)
    lines.append(f'## {d.name}'); lines += [f"  {k}  [{' '.join(v)}]" for k, v in seen.items()]
    ims = sorted(d.glob('*.png'), key=lambda p: (p.name.startswith('mouse'), int(p.stem.split('-')[1].split('x')[0]), int(p.stem.split('x')[1])))
    tiles = []
    for p in ims:
        im = Image.open(p).convert('RGB'); im = im.resize((round(im.width * H / im.height), H)); t = Image.new('RGB', (im.width + 8, H + 22), 'white'); t.paste(im, (0, 20)); ImageDraw.Draw(t).text((2, 4), p.stem, fill='black'); tiles.append(t)
    rows, row, w = [], [], 0
    for t in tiles:
        if w + t.width > 2300 and row: rows.append(row); row, w = [], 0
        row.append(t); w += t.width
    if row: rows.append(row)
    if rows:
        sheet = Image.new('RGB', (max(sum(t.width for t in r) for r in rows), len(rows) * (H + 26)), 'white')
        for y, r in enumerate(rows):
            x = 0
            for t in r: sheet.paste(t, (x, y * (H + 26))); x += t.width
        sheet.save(out / f'{d.name}.png')
(root / 'faults.txt').write_text('\n'.join(lines) + '\n'); print(len(lines), 'lines')
