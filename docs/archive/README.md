# docs/archive — kept only where a live document needs it

**Nothing in this folder is the authority for how the app behaves today.** The live document says what
is true now. A finished story, a closed limitation or a superseded decision is **deleted**, not moved
here: git keeps every text, so a copy here is a second home that nobody keeps true (19 Dec 2026, when
the whole-document snapshots of DECISIONS, KNOWN_LIMITATIONS, OPERATIONS_REFERENCE, RECOVERY_RUNBOOK,
DATA_MODEL and MAINTENANCE_CALENDAR were deleted; their last text is `git show 7823f9953:docs/archive/<name>.md`).

A file stays here only while something live still reads it:

- **`OVERTIME_AVAILABILITY.md`** — the archived Overtime page's design and the way back; cited by
  `firestore.rules`, `overtime.html` and the deletion in `MAINTENANCE_CALENDAR.md`.
- **`LINK_DESIGNER_REFERENCE.md`** — the paused Link Designer's full reference; `.claude/rules/link-designer.md`
  sends an editor to it, and `docs/LINK_DESIGNER_REFERENCE.md` says how it comes back.
- **`LATENCY.md`** — the readings and the decision rule behind `docs/LATENCY.md`, which still has one reading to take.
- **`COORDINATOR_RATCHET.md`** — the argument for every raise and cut of a cap in
  `test/coordinator-ratchet.test.mjs` up to 18 Dec 2026, cited by that test.
- **`legacy-design/`** — how to bring back the design before Satin (`docs/SATIN_ONLY_PLAN.md` Part 1),
  kept at the tag `legacy-design-final`.

**Not kept current, not stamped, not capped** (`doc-size-ratchet.test.mjs` leaves this folder out). When
the live reader of a file here goes, delete the file. If you find a rule that is only here, it has been
lost: put it back in the live document that owns its subject.

Older history: `git log -p -- docs/<name>.md`, and the last texts of deleted documents are named where
they were deleted (for example `git show 28b217d0:docs/ROADMAP_HISTORY.md`).
