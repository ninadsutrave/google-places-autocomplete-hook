---
'google-places-autocomplete-hook': patch
---

`/react-google-autocomplete`: the "Google Maps" line under the suggestion list now uses its own class instead of `.pac-logo`. On pages that also load Google's own Places styles, those put Google's logo image on `.pac-logo` and the two overlapped.
