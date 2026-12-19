# Link Designer — reference

**The Link Designer is PAUSED, so its full reference is parked in `archive/LINK_DESIGNER_REFERENCE.md`**
(moved 1 Dec 2026, every heading unchanged): how each part works, the measurements behind its rules and
the layout notes. It is not kept current while the page is switched off. **What an editor must not break
is live and loads with the code:** the ten invariants and the owner's decisions in
`.claude/rules/link-designer.md`, and each rule's reason in the module header beside the code.

**When the Link Designer is switched back on, bring the reference back here** (`git mv` it from the archive,
keeping this file's Paused section, which is the current one) and check each section you rely on against the
code before believing it.

## Paused (owner, 27 Nov 2026)

The Link Designer has done its job for now: the shortlist is drawn and the New link page shows it. So it is paused, the
way Overtime was before it was archived (`docs/archive/OVERTIME_AVAILABILITY.md` → Paused), and not deleted: a feature taken out of an app moving this fast
rarely goes back in cleanly, and left in with its tests running, every change to what it shares has to keep it working.

**The switch is `CONFIG.LINK_DESIGNER_ENABLED` in `roster-data.js`, now `false`.** With it off:

| Where | What happens |
|---|---|
| Every menu | No 📐 Link Designer pill, for anyone, the admin included: `navGatesFor` (`auth-policy.js`) gives `isLinksDesigner` only while `linkDesignerEnabled()` is true |
| `link-designer.html` | A calm "paused" note, to everyone, signed in or out, with the drawer so a visitor can leave. No sign-in is offered and nothing is read. `links.html` redirects there, so an old bookmark lands on the same note |
| Devices | The workspace is not downloaded. `link-designer-boot.js` decides first and, paused, loads only the card (`startPaused`); the workspace's modules are reached only by a dynamic import the service worker's warm-up does not follow while the switch is off (`pausedBy` in `scripts/app-pages.mjs`; `pausedModules` in `scripts/generate-copies.mjs`) |
| Data | Untouched. Every saved design, target set and bin entry stays in Firestore; the rules still admit a designer, so nothing is lost while it waits |
| Tests | All of them still run. The suite switches it back ON in the shared `roster-data.js` route (`e2e/fixtures.js`); the signed-in lane, which serves the real file, uses the `__E2E.linkDesignerEnabled` seam. The workspace's specs (`link-designer*.spec.js`) run only nightly, in the `-paused` projects (`paused-nightly.yml`). The paused page — what staff reach — runs on every pull request and Hosting deploy: `e2e/paused-link-designer.spec.js` (`pauseLinkDesigner`) and `test/link-designer-paused.test.mjs`, through the page's boot module. `nav-gates.test.mjs` checks the menu against the page rules with the switch both ways |

**To bring it back:** set `LINK_DESIGNER_ENABLED: true` in `roster-data.js`, run `npm run generate:copies` (it puts the
workspace back in the warm-up and the page's preloads; `generated-copies.test.mjs` fails until it is run), bump and
release. The page has no Cloud Functions, so there is no server copy to regenerate.


## In the archive

Every other section, under its own heading in `archive/LINK_DESIGNER_REFERENCE.md`: The module set ·
Access control · Deletion — a permanent bin · The page (the orientation panel, Every way of losing unsaved
work asks first, phone use) · Design and save model (Firestore model, the masthead, Compare mode, Paint
mode, The staffed operating window, the coverage heat map, The sticky summary bar, Empty and failed states)
· Design checks (The first half, Hard limits vs advisory factors, Fatigue factors — ORR good practice, p3,
Hours a week) · The generator (Minimum rest, Saved staffing setups, Line order — the
objectives, Generator layout) · Line numbering — the full rotation · Concurrency and load
safety · Print · Sticky headers.
