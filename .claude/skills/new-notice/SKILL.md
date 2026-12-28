---
name: new-notice
description: Full guide for adding a one-time notice lightbox to any app page. Invoke this skill when the user asks to add a notice, alert, or announcement lightbox.
---

# One-time notices

**A notice is one row.** Its words, dates, audience and link go in the row; the card, the dates, the flag, App Notices, Back
and Escape are shared code. **`npm run notices` lists every notice, live, still to come or over.**

| File | What it holds |
|---|---|
| `calendar-notice-list.js` | the Calendar's notices, in the order they queue |
| `admin-notice.js` · `paycalc-notice.js` | those pages' one notice each, and when the page lets it open |
| `notice-card.js` | what a row may say (`Notice`, its typedef) and the card it becomes |
| `notice-engine.js` | when a notice is due, what answers it, what it files |
| `calendar-notices.js` | the Calendar's queue, whose each notice is (`THEIRS`), and what two of them do (`ACTS`) |

## Add one to the Calendar

1. **Write the row** in `calendar-notice-list.js`, where it belongs in the queue, with a comment saying what its words rest on
   (the owner's decision, a fact's sources) and its clean-up line above it:
   ```javascript
   // ── what it is for (owner, 4 Feb 2027).
   // @removeAfter 2027-08-03 the … notice (thing-2027, posted 4 Feb 2027), 180 days on — /new-notice's retire checklist
   {
       id: 'thingNotice', badge: '📅', tile: 'calendar',
       doneKey: 'myb_notice_thing_2027_done', starts: new Date(2027, 1, 4), lastDay: '4 Mar 2027',
       words: ['The news, in a sentence or two.', 'What to do about it, and where: ☰&nbsp;then 📝&nbsp;Admin.'],
       go: { label: 'Open Admin&nbsp;&rarr;', href: './admin.html' },          // optional: one act, never a second
       record: { id: 'thing-2027', section: 'Calendar', date: '4 Feb 2027', title: 'A short title', body: 'What stays true afterwards.' },
   },
   ```
2. **Its flag** joins `e2e/notice-flags.js`, or it opens over every browser test.
3. **A fact somebody could get wrong by rewording it** gets a row in `SAYS` (`test/notice-words.test.mjs`): what it must go on
   saying, and what its sources do not carry.
4. **`npm run notice:photos`, and send the owner its picture before merging.** Then bump the version.

Everything else is asked of every row by the tests: its dates and clean-up line, calm words, links that exist, a menu route named
as the drawer names it, App Notices words that will not go stale, and that it opens, waits, ends and is answered as it should.

**Another page:** a `Notice` row in a module of its own, opened by `openNoticeIfClear(noticeCard(ROW))` where `noticeIsDue(ROW)`.
Copy `admin-notice.js`. It gives way to anything the page must ask first (the set-password step, a link into a card).

## Choices a row can make

- **Whose it is.** Every notice is for signed-in members. For fewer, `theirs` names a question in `THEIRS`: **the page's OWN
  question** (`canOpenNewlink`), never a list of the notice's own, or it sends people to a page that refuses them. A refusal
  leaves the device unflagged, for whoever signs in there next.
- **When it comes.** One notice opens per visit: the first in the list that is due and this reader's. So its place in the list is
  its place in the queue.
- **Its button.** `go` with an `href` is a link. Without one it is a button, and what it does is an entry in `ACTS`. A link in
  the words answers the notice too. `alsoAnswers`: its link answers another page's notice, and that one answered, this is not asked.
- **Words that depend on the device** come from `row()`, asked as the card opens (`install-notice.js`).
- **A section with no colour** in App Notices needs an entry in `SECTION_MODS` (nav-destinations.js) and one in shared-cards.css.
- **A photo**: a small WebP in `images/notices/`, its section in `CREDITS.md`, and its line in `IMAGE_ASSETS` (service-worker.js).
- **"Read in full" in App Notices**: its record id joins `READ_AGAIN_IDS` (notice-archive.js). Only a notice whose words stay
  true and which asks nothing of the reader.

## Rules

- **One answer.** The ✕, the backdrop, Escape, its link or its button: any of them, and it does not come back. No "Not now"
  (owner): it did what the ✕ does.
- **A revised or repeated notice needs a NEW `doneKey`**, in the same release, even on its first day (owner, 23 Dec 2026).
  Whoever closed the old one never meets the new one otherwise, and re-dating reaches nobody: past its end every device was
  flagged unseen. A repeat is also a new `record.date`; the same record id then replaces the old one in App Notices.
  **A repeat set ahead goes in the same row, as `again`** (its flag, first day, last day and posting day; the history series has one
  each): the row turns to it on that day, so reading the notice again before then cannot answer it. Its flag joins
  `e2e/notice-flags.js` too, and the clean-up line counts from the repeat.
- **`lastDay` is offered through the whole of it.** After that nobody sees it, a first visit included.
- **App Notices keeps the record for 180 days**, longer than most runs: "runs from 13 December", never "starts on Sunday". Words
  that did go out of date are corrected through `REVISED_RECORDS`. `until` takes one off early.
- **It must fit the smallest phone without scrolling.** The card stops at 86% of the screen (92% with a photo). Two short paragraphs and a button
  of about 25 characters fit 360x740 and 375x667; measure `scrollHeight` against `clientHeight`, not a picture.
- **`&nbsp;` holds a date together, and an emoji with its name** (`13&nbsp;March`, `🏖️&nbsp;Holiday Pay Premium`; `\u00a0` in the record).
- **The Pay page's welcome never holds a notice back** (owner, 19 Dec 2026): it returns every tax year, so waiting on it starves
  members who never save.

## Is it a notice at all?

- **What a first-time user needs is not a notice**: from its last day, every newcomer is shown nothing. Put it where it can be
  opened again (a row in the About panel, the ? panel).
- **A seasonal prompt has the same fault**: key it to the member's own data instead.
- **When what it asks for becomes a control on the same screen, retire it early.** It is then arguing with the app.
- **An occasion** (Christmas, the New Year, Valentine's Day) may wear its own card (`look`; owner, 10 Dec 2026). A new one adds its
  ornament in `notice-card.js`, its three colours (shared.css, with their contrast) under its modifier in index-panels.css, and its
  case to `e2e/satin-pages.spec.js` → "the occasion cards". Every rule that sets these cards apart asks for `--season`, which the
  card adds. **Its words are the owner's standard**: one large, true idea that shows staff what they already do in a new light,
  then a wish for the reader. A story keeps its people's names.

## Retire one, when `npm test` says so (or early, because it stopped being true)

`npm run expiries` lists what is due.

1. Delete its row and its comment.
2. Its flag out of `e2e/notice-flags.js`, its row out of `SAYS`, and its id out of `READ_AGAIN_IDS`.
3. A photo it alone used: the file, its `CREDITS.md` section and its `IMAGE_ASSETS` line.
4. A `theirs` or `ACTS` entry nothing uses now; an occasion's look (its ornament, its modifier, its colours, its row in the
   occasion cards' test).
5. Bump the version. App Notices keeps its own copy on each device, so nothing leaves the drawer.
