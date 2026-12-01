> **ARCHIVE — settled history, not kept current.** This is sections of `docs/RECOVERY_RUNBOOK.md` whose work is done, moved on 1 Dec 2026. It is never the authority for how
> the app behaves today: the live document is. See `docs/archive/README.md`.

# RECOVERY_RUNBOOK.md — archived sections

## The staff PIN (retired)

**Retired 23 Nov 2026 (owner).** The Calendar and Trains open only to somebody signed in by name; the
shared PIN opens nothing in the app. It comes out in three releases — client, server, cleanup —
recorded in DECISIONS.md → "The staff PIN retired". All three have shipped: the owner's manual steps
after the server release (the `calendar-viewer` account deleted, `CALENDAR_VIEWER_PIN` destroyed,
`viewerAttempts` purged — 26 Nov 2026) and then the cleanup release (27 Nov 2026), which removed the
last transition code. KEEP the token-creator grant. What staff are told, and how somebody without a
login gets one: OPERATIONS_REFERENCE.md → "The staff PIN (retired)".

**The server release has shipped: the PIN opens nothing, at the endpoint or anywhere else.**
`unlockCalendarViewer` is deleted (the Functions deploy runs `--force`, which deletes a function the
source no longer exports), and the rules and `getDocumentUrl` grant the `calendarViewer` claim nothing.
Between the client and the server release the PIN still worked at the endpoint, which is why the
second release did not wait long.

**The server release tightened a read rule**, so it shipped AFTER the client release had soaked,
never in the same push — the order below. An app that has not updated yet still shows the PIN box;
since the server release its unlock fails with the card's generic "couldn't unlock" line, and the next
load of the new app offers the sign-in card. If members lose the roster after the rules deploy, that
is playbook F: revert the rules push. Nobody needs the PIN back to recover — a member's own password
never went near it. **Do not restore the function to "fix" anything**: re-adding the export would
bring a shared code back for whoever finds the URL, and the rules would still grant its token nothing.
