## Summary

<!-- One or two sentences on what this changes and why. -->

## Test plan

<!-- What did you test, and how? -->

---

## Cloud-backed feature checklist

*Tick each item or mark N/A. Skip the whole block for documentation-only PRs.*

### Firestore / Storage
- [ ] New collection documented in `docs/DATA_MODEL.md` (fields, access rules, auto-prune if applicable)
- [ ] A new or changed field: the writer's keys checked against the rule's `hasOnly()` (`npm run test:rules` / `firebase-client.test.mjs`; by hand only where CLAUDE.md → Change impact says so), and the rules that accept it shipped in a push BEFORE the client that writes it (CLAUDE.md → Workflows)
- [ ] Security rules added/updated in `firestore.rules` and `storage.rules`
- [ ] Helper functions for new collection exported from `firebase-client.js`, and `npm run generate:copies` run so `FILE_INDEX.md` lists them

### Service worker
- [ ] New JS modules: `npm run generate:copies` run — it writes the worker's `APP_FILES` and every page's modulepreloads (`generated-copies.test.mjs` fails if not)
- [ ] Runtime version updated with `npm run bump next` (2 runtime locations); `sw-asset-check.test.mjs` parity passes

### Error handling
- [ ] No new silent `catch(() => {})` — use `catch(e => console.warn(...))` for fire-and-forget paths
- [ ] `initErrorReporter()` called on any new page module — never bare: only once the page holds an identity the rules accept, a signed-in member (CLAUDE.md → `initErrorReporter()` call pattern)

### Tests
- [ ] `npm test` passes
- [ ] New logic has a unit test, or the gap is noted in `KNOWN_LIMITATIONS.md`

### Screens
- [ ] The colour plan: each thing the screen repeats, what it means, its colour and where the app already draws it — and how often it is used and when, which decides where it goes (SATIN_DESIGN_LANGUAGE.md §0)

### Words staff read
- [ ] A plain-English pass: `npm run wording:lost` read, and every railway word and fact it lists put back or named in the summary as dropped on purpose (CLAUDE.md → Staff-facing wording conventions)

### Documentation
- [ ] A new module is listed in `docs/FILE_INDEX.md` (`npm run generate:copies`; generated-copies.test.mjs and the pre-commit hook enforce it); a decision that binds one area is recorded in that area's `.claude/rules/` file, and only one that binds several areas in `CLAUDE.md` (it is size-capped)
- [ ] `npm run generate:copies` run if any module's exports changed (generated-copies.test.mjs fails a stale export line)
- [ ] `OPERATIONS_REFERENCE.md` updated if a new admin workflow was added
- [ ] Every stamped doc current to the latest 0.10 milestone (`sw-asset-check.test.mjs` lists them)

### Deployment
- [ ] `firebase.json` CSP / cache rules checked if new asset types were added
- [ ] Live URL verified in a private browser window (not the installed PWA)
