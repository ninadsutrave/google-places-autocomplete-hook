---
'google-places-autocomplete-hook': minor
---

New `google-places-autocomplete-hook/react-google-autocomplete` entry: the component, `usePlacesWidget` and `usePlacesAutocompleteService` from react-google-autocomplete, running on the Places API (New). Change the import and keep your code; the suggestion list uses Google's `.pac-*` class names, so existing styles still apply. `/compat`'s `getDetails` now also accepts `geometry.location`, `geometry.viewport`, `vicinity` and `ALL` in `fields`.
