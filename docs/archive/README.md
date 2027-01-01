# docs/archive — where the deleted documents are

**This folder keeps no documents.** The live document says what is true now. A finished plan, a closed limitation, a
superseded decision or a spent experiment is **deleted**: git keeps every text, so a copy here is a second home that
nobody keeps true. If you find a rule that is only in a text below, it has been lost: put it back in the live document
that owns its subject.

Read one with `git show <commit>:<path>`. **A session's copy is shallow**, so that can say “not a valid object”; fetch the older
history first, which takes seconds: `git fetch --unshallow --filter=blob:none origin main`.

| Deleted | Commit | Path |
|---|---|---|
| **Overtime Availability** — the archived page's design, and how to bring it back (some helpers it names have since gone, so it is more than a revert: its deadlines' London clock, `londonTimestamp`, is in `functions/london-clock.js` at v31.05) | `01ec1a5be2` | `docs/archive/OVERTIME_AVAILABILITY.md` |
| **The design before Satin** — how to bring it back (the code is at the tag `legacy-design-final`, the pictures in the GitHub Release of that name). Kept at the owner's word (10 Dec 2026): never move that tag, or delete that Release or the branch `archive/legacy-design` | `01ec1a5be2` | `docs/archive/legacy-design/README.md` |
| **Satin's history** — the prototypes' reasons and the owner's words, 5–10 December 2026 | `01ec1a5be2` | `experiments/livery/README.md` |
| **Four finished experiments** — the offline cache against the rules, the shared viewer's persistence, splitting Auth from Firestore, reading the roster's grid | `01ec1a5be2` | `experiments/firestore-offline-proof/` · `viewer-persistence-proof/` · `auth-firestore-split-proof/` · `roster-pdf-geometry/` |
| **Snapshots** of DECISIONS, KNOWN_LIMITATIONS, OPERATIONS_REFERENCE, RECOVERY_RUNBOOK, DATA_MODEL, MAINTENANCE_CALENDAR | `7823f9953` | `docs/archive/<name>.md` |
| **Coordinator caps' history** | `efaaad32e` | `docs/archive/COORDINATOR_RATCHET.md` |
| **Start-up readings** | `e2a33b139` | `docs/archive/LATENCY.md` |
| **Roadmap history** | `28b217d0` | `docs/ROADMAP_HISTORY.md` |
| **Finished plans** — the new CEA link (December 2026) and the annual leave uploader | `16386f9b` | `docs/LINKS_DEC2026_PLAN.md` · `docs/AL_UPLOADER_PLAN.md` |
| **The old link designs** — the new CEA link's 26-line proposals, their sheets and presentations, the rules, the maths and the scripts that built them (37 MB), and the bilingual link's 6-line draft. Archived at the owner's word (28 Dec 2026). The live copies, and all new design work, are in the `Linksdesigner` repository (`links/cea-26/`, `links/bilingual-6/`; this folder as it was, `record/links-26/`). What the app still needs stayed: the eight PDFs and the film staff can open (`newlink-pack/`), the three rotas (`newlink-proposals.js`) and the figures the vote was decided on (`test-fixtures/newlink-vote.json`) | `923ab7927` | `docs/links-26/` · `docs/links-bilingual/` |
| **Finished plan** — moving the Link Designer out | `986bbe36d` | `docs/LINK_DESIGNER_MOVE_PLAN.md` |
| **Finished plan** — making Satin the only design | `9cb51ba7c` | `docs/SATIN_ONLY_PLAN.md` |

Older history: `git log -p -- docs/<name>.md`.
