# docs/archive — settled history, kept for the record

**Nothing in this folder is the authority for how the app behaves today.** The live document says what
is true now; this folder keeps what used to be written there: closed decisions told in full, incident
write-ups whose rule is already stated in a live place, finished plans and their readings, resolved
limitations, and the long "how we got here" narratives.

- **Not kept current.** A figure, file name or behaviour in here is as it was on the day it moved, and
  may have changed since. Nobody updates it; nothing tests it beyond the privacy guards.
- **Not stamped and not capped.** `sw-asset-check.test.mjs` stamps only the live documents it names, and
  `doc-size-ratchet.test.mjs` leaves this folder out on purpose: a record of the past only grows.
- **One file per live document it came from**, under the same name: `archive/DECISIONS.md` holds what
  left `docs/DECISIONS.md`. Where a live heading is cited from code, the live document keeps that heading
  with a one-line stub pointing here, so every quoted section pointer from code still lands on a live page
  (`doc-parity.test.mjs` checks that each one quotes words the named file still holds).
- **One exception from a test: `COORDINATOR_RATCHET.md`** — the argument for every raise and cut of a cap in
  `test/coordinator-ratchet.test.mjs` up to 18 Dec 2026, moved so the cap table reads as a table.
- **One exception, a folder: `legacy-design/`** — how to bring back the app's design before Satin (the
  guide `docs/SATIN_ONLY_PLAN.md` Part 1 asked for). It came from no live document; it is here because it
  describes code that has left, or is leaving, the tree, and is kept at the tag `legacy-design-final`.
- **When a rule here is still in force, the live place states it** — a module header, a rule file, a
  test, `CLAUDE.md` or a live document. If you find a rule that is only here, it has been lost: put it
  back in the live document that owns its subject, and leave the story here.

Older history is in git: `git log -p -- docs/<name>.md`, and the last texts of deleted documents are
named where they were deleted (for example `git show 28b217d0:docs/ROADMAP_HISTORY.md`).
