# The real-phone release checklist — iPhone and Android

*Not version-stamped; not a runtime asset. One page since 23 Dec 2026, from one for each platform. The decisions behind it:
`git show 28b217d0:docs/ROADMAP_HISTORY.md` → "A real-iPhone release checklist", and DECISIONS.md → "The 11 November 2026 external
review: what was taken up, and what was not".*

**Every line here is something no test in this repo can run.** That is the entry condition: if Playwright, axe or a baseline
could answer it, it belongs in CI and not on this page. The browser lanes run Safari's and Chrome's *engines* at a phone's size,
and `npm run test:signed-in` runs signed in against the real rules. That is worth having and is not a phone: it has no home screen
or install prompt, no standalone window, no system Back, no software keyboard, no notch, no notification shade, no Samsung
Internet, no AirPrint and no system text size. Everything below lives in that gap.

**The two are served equally** (CLAUDE.md → "Mobile is primary"), and the lists do not line up section for section: on Android a
tab has system Back and notifications (`notif.js` asks for the install on iOS only), and an installed app can print. The work phone
is Android with the install not yet permitted on it, so Android A is the whole app there today, and Android B is where it is heading.

**It is not a matrix.** Four set-ups each, carrying the checks only it can do. A line with no tick is a line not done: this file is
only worth keeping if an unrun check looks different from a passed one.

## Before you start

- [ ] Do it on the **live site**, in a **fresh private tab**, at `https://myb-roster.web.app` (the old github.io address shows only
      "We've moved"). CLAUDE.md's "Deployment health check" says why: an installed app launches from its own cache **even when the
      live site is completely broken**, so "my phone works" is never evidence.
- [ ] Confirm the deployed version matches `main` (About panel → Version). Checking last week's build tells you about last week.

---

## iPhone

| # | Device | Why this one |
|---|---|---|
| **A** | An older **notch** iPhone (X–14), Safari tab | safe areas and the smallest viewport still in service |
| **B** | A **current** iPhone, Safari tab | the engine staff will actually meet next year |
| **C** | Either, **installed to the Home Screen** | standalone chrome, Web Push, no system Back — none of which exist in a tab |
| **D** | Either, **Settings → Display → Larger Text** at a high setting | the axis the responsive suite approximates and cannot feel |

### iPhone A · Older notch iPhone — safe areas and the small viewport

- [ ] **Nothing sits under the notch or the home indicator.** Calendar header, nav drawer footer,
      the bars fixed at the foot (the Calendar's buttons, Pay's `#stickyTotal`), and
      any open lightbox's close button.
- [ ] **Rotate to landscape and back.** The Team View grid is the one that changes layout on
      orientation; the Calendar month grid is the one whose columns are fractional at these widths.
- [ ] **The last week of the Calendar month is reachable** at this viewport height — a general
      reachability check on a phone.
- [ ] **A day panel opens and closes** from a tap, and the ✕ is reachable without stretching.
- [ ] **Landscape, the tall panels:** the day panel on a busy day and the annual-leave panel for a
      member with Christmas leave keep their ✕ and their bottom row on screen, and scroll.

### iPhone B · Current iPhone — the engine staff meet next

- [ ] **Every page loads past the splash**: Calendar, Admin, Pay Calculator, Settings, Operations,
      New link (a normal CEA contract, a manager, the admin, or a name in `CONFIG.NEWLINK_PREVIEW`), the Links
      Selector. A stuck splash is the exact failure the hourly currency
      check answers "yes" to, so it has to be looked at.
- [ ] **A deep link works from a cold tab** — `/admin.html`, `/paycalc.html` — not just the root.
- [ ] **No PIN anywhere** (retired 23 Nov 2026): a fresh tab's Calendar shows only the sign-in card,
      with no way to enter a code; `#staff-pin` on the address does nothing.
- [ ] **Sign in as a member**, then confirm the roster shows *that member's* shifts. After picking the
      name, the keyboard comes up on the password field without a second tap.
- [ ] **Follow the install wording literally** in Safari's default layout (on iOS 26 and later,
      Share is behind •••), then again from a link opened in Outlook, Teams or WhatsApp — both
      routes say what to do.
- [ ] **The keyboard and search:** in the drawer, type "fip coupon " (with the space) in *Search the
      guides*; on the sign-in card, type four letters of a surname in the name picker's search.
      Results stay visible above the keyboard and nothing is autocorrected. In both the keyboard's
      Search key puts the keyboard away.
- [ ] **The keyboard's ‹ › arrows** inside an open dialog (the picker's search over the sign-in card) keep focus inside the dialog. The DRAWER is not guarded yet — its own
      trap catches Tab only — so note what the arrows do from its search box rather than failing it.
- [ ] **Pay Calculator, no zoom:** Unusual deductions → *Any other payslip adjustment* — tapping the
      box does not zoom the page.
- [ ] **Pay Calculator, keypad up:** focus the Rest Day Working hours (portrait and landscape). The
      take-home £ stays visible, the box is clear of the blue bar, and the bar and peer ± act on the
      FIRST tap.
- [ ] **Pay Calculator, Move Your Pay Data:** *Send or save a copy* (Android: *Send a copy*) opens the share sheet, and
      *Restore from a file* can choose it.
- [ ] **Save straight from a time box:** Change a Shift, type a row's times, and tap Save with the keyboard still up. The first
      tap saves. (Emulation may need two: KNOWN_LIMITATIONS → "Admin's Save may miss the first tap".)
- [ ] **Leave, from a warning over the drawer:** change a row → ☰ → Calendar → **Leave**. The Calendar opens. (An older WebKit crashed
      on this; no phone checked.)
- [ ] **Unsaved Admin edits:** stage a change, then About → *Calendar* — it asks first. Stage
      one again, swipe back from the left edge and return — the page offers to restore it.
- [ ] **Sign out, then swipe back.** Signed in, open Admin, go to the Calendar from the drawer and
      sign out there. Swipe back from the left edge: Admin asks who you are, with nobody's week
      behind the card. Safari may bring a page back exactly as it was left, and no browser the tests
      drive will (README → `npm run test:signed-in`), so this is the only place that restore is seen.
- [ ] **Press and hold the header logo:** no image menu appears.

### iPhone C · Installed to the Home Screen — the things a tab cannot have

Install via Share → Add to Home Screen. **Reinstall if the manifest changed this release**:
`name`, `short_name`, `start_url` and the shortcuts only reach an existing install on reinstall.

- [ ] **Not an iPhone check: the launch splash that draws `name` in the device's own font.** That is
      Chrome's splash on Android before 12 (`.claude/rules/pwa.md` → `manifest.json` `name` — keep it short and
      ASCII) — Android B checks it.
- [ ] **There is no system Back.** So every overlay must close on its own ✕ or backdrop: the day
      panel, the About panel, the nav drawer, a one-time notice, the Huddle viewer. Open two at
      once and confirm closing the top one leaves the one beneath.
- [ ] **The Travel sheet's links** (Marylebone Board, Realtime Trains, Disruptions, TfL Line Status, Journey
      Planner, Signal Map) each open in a Safari sheet over the app, and Done returns to the page as it was.
- [ ] **Notifications.** Enable from Settings → Notifications (Web Push exists **only** in an
      installed PWA on iOS). Then send one — the Huddle is the easiest — and check on the LOCK
      SCREEN: the emoji leads the title, and the tap lands on the right surface rather than the app
      root. (The monochrome badge is drawn by Android's status bar, not iOS — Android A
      checks it.)
- [ ] **Tap a notification while the app is already open**, and while it is backgrounded. Both
      should reach the same place.
- [ ] **A guide's ⤓ PDF button explains, and offers "Open in Safari"** — an installed iOS app cannot
      print (`print-guard.js`), so the button must say so rather than do nothing.
- [ ] **In a Safari tab (A or B), AirPrint a guide from the guide's own ⤓ PDF button** (not Share →
      Print — Safari fires **no `beforeprint`** for AirPrint, so only the button's click prepares the
      page). The sheet must carry the country/section bodies, not a list of headings. Then print one
      country with its `⤓ Print <country>` button and confirm you get one sheet naming that country.
- [ ] **Turn the network off and launch it.** It must open to the cached roster, not an error.
      Then back on, and confirm it updates within an open or two.
- [ ] **What the Home Screen app does NOT bring from Safari** (KNOWN_LIMITATIONS → "iPhones keep two
      separate copies…"): enter a pay figure in a Safari tab, install, open the icon. It should open
      signed out with an empty Pay Calculator, as the install wording warned. Then move the figures —
      Safari: 💾 Move Your Pay Data → Copy as text; app: paste → Replace — and confirm they are back.
- [ ] **Add to Home Screen from `staff-guide.html`:** the icon is named like the app and opens the
      roster, not the guide.
- [ ] **A changed password and iCloud Keychain:** change it in Settings with *Use Strong Password*,
      sign out, sign in from the Keychain suggestion — it offers the NEW password under the member's
      name.
- [ ] **An update while the app is away:** let a release land with the app in the background, return
      after 30 seconds — no unexpected reload and no "couldn't finish loading".
- [ ] **Admin left open for a day:** return to it — the week shows what was booked elsewhere in the
      meantime.
- [ ] **Durable storage (Web Inspector):** after a Pay Calculator save, `await
      navigator.storage.persisted()` — record the answer for a tab and for the installed app.

### iPhone D · Larger Text — the axis a viewport cannot express

- [ ] **No field zooms on focus.** Any focusable input below 16px makes iOS zoom the page and it
      does not zoom back. Pay Calculator hours/minutes, the sign-in fields.
- [ ] **The software keyboard does not cover the field being typed into** — the same list.
- [ ] **Nothing is clipped or overlapping** on the Admin week grid's day rows and the Calendar day
      panel. These are the densest rows in the app.
- [ ] **The nav drawer's pills are still one per row** and the footer (name, bell, Sign out) still
      fits.

---

## Android

| # | Set-up | Why this one |
|---|---|---|
| **A** | An Android phone, **Chrome tab** | the work phone's only route today — and on Android a tab has system Back and notifications |
| **B** | The same phone, **installed from Chrome** | its own window, the icon's shortcuts, the launch splash, and a notification that must land in the app rather than a tab |
| **C** | A Samsung phone in **Samsung Internet** | the same engine in a different browser: its own dark mode and its own install route |
| **D** | Any of them, with the phone's **font size and display size at their largest** | the axis the responsive suite approximates and cannot feel |

### Android A · Chrome tab — what a work phone gets today

- [ ] **Every page loads past the splash**: Calendar, Admin, Pay Calculator, Settings, Operations,
      New link (a normal CEA contract, a manager, the admin, or a name in
      `CONFIG.NEWLINK_PREVIEW`), the Links Selector.
- [ ] **A deep link works from a cold tab** — `/admin.html`, `/paycalc.html` — not just the root.
- [ ] **No PIN anywhere** (retired 23 Nov 2026): a fresh tab's Calendar shows only the sign-in card,
      with no way to enter a code; `#staff-pin` on the address does nothing.
- [ ] **The Travel sheet's links** (Marylebone Board, Realtime Trains, Disruptions, TfL Line Status, Journey
      Planner, Signal Map) each open in a new tab, marked ↗, and the app's own tab stays where it was.
- [ ] **Sign in as a member** and confirm the roster shows *that member's* shifts. After picking the
      name, the password field sits above the keyboard, not behind it.
- [ ] **Thumbs, not a mouse:** swipe the Calendar month and the Admin week from the middle of the
      screen. Each turns the page once, and neither is taken for Android's own Back gesture. A swipe
      in from the screen EDGE is Back, and does what Back does.
- [ ] **System Back closes what is open, one thing at a time.** The drawer, the day panel, the About
      panel, the Huddle viewer and a one-time notice (if one appears) each close on Back, and the
      page stays. Then open one and close it with its ✕ instead: the next Back leaves the page at
      once, rather than needing a second press.
- [ ] **Notifications.** Enable them in Settings → Notifications, then send one (the Huddle is the
      easiest). In the status bar the small icon is a plain white shape, not a coloured square
      (`.claude/rules/notifications.md` → "Icon, badge, tag"); the emoji leads the title; the tap
      opens the Huddle itself, not the app's front page.
- [ ] **Tap a notification with the page open, in the background, and with Chrome closed.** All
      three reach the Huddle: open or in the background, the tap reuses the window; closed, it has to
      open a new one, which is a separate path in the service worker. If nothing arrives while Chrome
      is closed, look at the phone's battery setting for Chrome before calling it a defect — some
      makes stop a closed app receiving anything.
- [ ] **The install strip** on the Calendar appears for a member signed in by name, and its button
      opens Chrome's own install dialog.
- [ ] **Unsaved Admin edits:** stage a change, then About → *Calendar* — it asks first.
      Stage one again, press Back and return — the page offers to restore it.
- [ ] **Sign out, then Back.** Signed in, open Admin, go to the Calendar from the drawer and sign
      out there. Press Back: Admin asks who you are, with nobody's week behind the card. A real
      browser may bring a page back exactly as it was left, and no browser the tests drive will
      (README → `npm run test:signed-in`), so this is the only place that restore is seen.

### Android B · Installed from Chrome — the things a tab cannot have

Install from the strip, or from Chrome's ⋮ menu → *Install app* (some versions: *Add to Home
screen* → *Install*) — never *Create shortcut*, which opens an ordinary tab and makes every check
below a tab check. **Reinstall if the manifest changed this release**: a change to `name`,
`short_name`, `start_url` or the shortcuts may not reach an existing install until it is reinstalled
(`.claude/rules/pwa.md`), and an old copy would fail checks the release passes.

- [ ] **The launch splash** (Android 11 and earlier only — newer phones show the icon alone): the
      name reads "Marylebone Roster" in the phone's own font, with no odd characters.
- [ ] **It opens in its own window**, with no address bar.
- [ ] **Press and hold the icon:** Calendar, Pay and Admin are offered (`manifest.json` →
      `shortcuts`), and each opens its own page in the app's window.
- [ ] **Back, with nothing open on the Calendar, leaves the app on the first press** — after a
      notification tap and the Huddle closed too. On the Calendar nothing adds a step to the history
      but an open panel, so needing a second press means a step was left behind.
- [ ] **A notification tap opens the app, not a Chrome tab** — with the app open, in the background
      and closed. Install from myb-roster.web.app: notifications are never turned on at the old address
      (`notif.js`), and a phone is the only place that shows a tap landing in the right window.
- [ ] **A guide's ⤓ PDF button opens Android's print dialog**, and *Save as PDF* carries the
      sections' text, not a list of headings. (`print-guard.js` stops only an installed iPhone,
      which cannot print; this is the check that an installed Android app can.)
- [ ] **Turn the network off and launch it.** It opens to the cached roster, not an error. Then back
      on, and confirm it updates within an open or two.
- [ ] **A release while the app is installed:** after a deploy, open it twice — About → Version shows
      the new number, with no "couldn't finish loading" and no reload in the middle of a task.

### Android C · Samsung Internet — the same engine, a different browser

- [ ] **Every page loads past the splash**, and sign-in works as in A.
- [ ] **Dark mode ON** in Samsung Internet's own settings (where it lives varies by version). Every
      page tells the browser it is light-only — `<meta name="color-scheme" content="only light">`,
      and the same in its CSS — which Chrome's own darkening honours. Confirm Samsung does: the
      shift badges, the day panel and the sign-in card keep their own colours. If Samsung repaints
      them anyway, write down which surfaces become hard to read — that is a finding, not a pass.
- [ ] **Install from Samsung Internet** (its menu → *Add page to* → *Home screen*, or the install
      icon in the address bar; the wording varies by version). It opens in its own window, and Back
      behaves as in A and B.

### Android D · Largest text — the axis a viewport cannot express

Settings → Display: font size and display size both at their largest (the names vary by make).

- [ ] **The keyboard does not cover the field being typed into**: the sign-in password, the Pay
      Calculator hours.
- [ ] **Nothing is clipped or overlapping** on the Admin week grid's day rows, the Calendar day panel
      and the Calendar month grid. These are the densest rows in the app.
- [ ] **The nav drawer's pills are still one per row**, and the footer (name, bell, Sign out) still
      fits.

---

## When something fails

Write down **the phone's make and model, its iOS or Android version, the browser, and whether it was a tab or the installed app**:
those are the whole reproduction, and a report missing any of them usually cannot be acted on. Then check whether the repo can be
made to see it next time: a width, a text size or a signed-in journey usually can (`e2e/responsive.spec.js`, the accessibility gate,
`npm run test:signed-in`), a standalone-window, tracking-prevention or notification failure usually cannot, and saying which is what
stops the same check being re-proposed as automatable.

Where it is a known platform constraint rather than a defect, it is probably already written down — **KNOWN_LIMITATIONS.md** for the
constraints, **CLAUDE.md → "Mobile is primary"** for the iOS hazards and the standing rule that *who runs what is an owner fact*, not
something to infer from one device.
