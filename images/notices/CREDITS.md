# Photos in the app's notices — sources and licences

Each photo here is shown inside a one-time notice (`calendar-notices.js`, `index.html`). The CSP allows images
from the app's own origin only, so a notice's photo is kept here rather than linked.

## balcombe-street.webp

- **What:** Balcombe Street, Marylebone, London (looking along the street), taken 8 September 2007.
- **Author:** Oxyman
- **Source:** <https://commons.wikimedia.org/wiki/File:Balcombe_Street_-_geograph.org.uk_-_549626.jpg>,
  from Geograph Britain and Ireland, <https://www.geograph.org.uk/photo/549626> (the same 640 × 480 original,
  fetched from Geograph on 2 December 2026).
- **Licence:** Creative Commons Attribution-ShareAlike 2.0 Generic (CC BY-SA 2.0),
  <https://creativecommons.org/licenses/by-sa/2.0/>
- **Changes:** cropped to a 640 × 128 strip across the middle of the street, metadata removed, and re-encoded as
  WebP (quality 80). This adaptation is shared under the same licence, CC BY-SA 2.0.
- **Credited in the app:** the notice's caption, "Balcombe Street today. Photo: Oxyman, CC BY-SA 2.0", links the
  author's name to the source and the licence name to the licence.

A new version of a photo goes under a NEW file name: the service worker keeps an unprecached image by its address,
so new bytes under an old name could be served the old picture from an older cache.
