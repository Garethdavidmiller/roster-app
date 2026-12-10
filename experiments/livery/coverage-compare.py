"""Lay every measured pop-up side by side (coverage.spec.mjs → metrics.json): the same role, the same measure.
python3 -I experiments/livery/coverage-compare.py [before|after] [phone|desk]"""
import json, sys, os
phase = sys.argv[1] if len(sys.argv) > 1 else 'before'; vp = sys.argv[2] if len(sys.argv) > 2 else 'phone'
m = json.load(open(os.path.join(os.path.dirname(__file__), 'out', 'coverage', phase, vp, 'metrics.json')))
print(f'{"item":22} {"surface":34} {"w":>4} {"pad":16} {"rad":5} {"title (size/weight/lh)":28} {"body":12} {"close w×h r/t":14} title l/t')
for k, v in sorted(m.items()):
    if not v.get('surface'): print(f'{k:22} (page state: {v["how"][:60]})'); continue
    t = v.get('title') or {}; b = v.get('body') or {}; c = v.get('close') or {}
    print(f'{k:22} {v["surface"][:34]:34} {v["w"]:>4} {v["pad"][:16]:16} {v["radius"]:5} {(t.get("size","-")+"/"+str(t.get("weight","-"))+"/"+t.get("lh","-")+" "+t.get("text","")[:10]):28} {b.get("size","-")+"/"+b.get("lh","-"):12} {str(c.get("w","-"))+"x"+str(c.get("h","-"))+" "+str(c.get("right","-"))+"/"+str(c.get("top","-")):14} {(v.get("inset") or {}).get("left","-")}/{(v.get("inset") or {}).get("top","-")}')
print('\nbuttons (text · height · size/weight · fill · corner)')
for k, v in sorted(m.items()):
    for bt in v.get('buttons') or []:
        print(f'  {k:22} {bt["text"][:26]:26} h{bt["h"]:<3} {bt["size"]}/{bt["weight"]} {bt["bg"][:34]:34} r{bt["radius"]}')
