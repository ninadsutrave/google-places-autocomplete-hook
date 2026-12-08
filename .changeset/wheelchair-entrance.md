---
'google-places-autocomplete-hook': patch
---

`wheelchair_accessible_entrance` now has a value: it reads `hasWheelchairAccessibleEntrance` from the place's `accessibilityOptions` (it read a property that doesn't exist, so it was always empty). Affects `/compat` and `/react-google-autocomplete`.
