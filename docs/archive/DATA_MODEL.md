> **ARCHIVE — settled history, not kept current.** This is entries of `docs/DATA_MODEL.md` for collections that no longer exist. It is never the authority for how
> the app behaves today: the live document is. See `docs/archive/README.md`.

# DATA_MODEL.md — archived entries

*`viewerAttempts` was purged by the owner on 26 Nov 2026, so its entry left the live schema.*

**viewerAttempts** (the RETIRED staff PIN's throttle — leftover data, awaiting the owner's purge)

Its only writer, `unlockCalendarViewer`, was deleted in the PIN's server release, and so was its rules
block: no rule matches the collection, so every client is refused it, the admin included. What is left
in it — throttle rows keyed by a hashed source, never a member or a raw address, and one
`_lockout-record` of times and counts — is purged by hand (OPERATIONS_REFERENCE.md → "The staff PIN
(retired)", step 3); **delete this entry then.**
