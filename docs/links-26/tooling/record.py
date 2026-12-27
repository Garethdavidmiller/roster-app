# record.mjs's stop, for the scripts that drew the pack's presentations: each imports this when it is RUN, never when another
# script reads it as a library, and importing it stops the run before anything is read or written. record.mjs says why.
import os, sys

sys.exit(f'{os.path.basename(sys.argv[0])}: the pack is the record of the vote (Balanced V6, 8 Dec 2026) and is not redrawn. New sheets '
         'and presentations are made in the Linksdesigner repository — see docs/links-26/README.md, "Rebuilding the pack".')
