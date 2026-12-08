# google-places-autocomplete-hook

## 0.2.2

### Patch Changes

- 0d32623: `/react-google-autocomplete`: the "Google Maps" line under the suggestion list now uses its own class instead of `.pac-logo`. On pages that also load Google's own Places styles, those put Google's logo image on `.pac-logo` and the two overlapped.

## 0.2.1

### Patch Changes

- 3050c17: `wheelchair_accessible_entrance` now has a value: it reads `hasWheelchairAccessibleEntrance` from the place's `accessibilityOptions` (it read a property that doesn't exist, so it was always empty). Affects `/compat` and `/react-google-autocomplete`.

## 0.2.0

### Minor Changes

- da9863d: New `google-places-autocomplete-hook/react-google-autocomplete` entry: the component, `usePlacesWidget` and `usePlacesAutocompleteService` from react-google-autocomplete, running on the Places API (New). Change the import and keep your code; the suggestion list uses Google's `.pac-*` class names, so existing styles still apply. `/compat`'s `getDetails` now also accepts `geometry.location`, `geometry.viewport`, `vicinity` and `ALL` in `fields`.

## 0.1.10

### Patch Changes

- a61e688: Add npm keywords so the package shows up in more searches.

## 0.1.9

### Patch Changes

- 2186f6d: `/compat` no longer sends `requestOptions` keys that Places API (New) rejects, such as a stray `debounce`. The legacy API ignored them; the new one threw and showed no suggestions.

## 0.1.8

### Patch Changes

- 1ff40dc: README: the license line now names the copyright holder.

## 0.1.7

### Patch Changes

- 00d00f3: Link the new demo page, where you can try the hook with your own key, from the README and as the npm homepage.

## 0.1.6

### Patch Changes

- 0cc5811: README: step-by-step Google Cloud setup (both APIs the hook needs, key restrictions, loaders) and a troubleshooting table.

## 0.1.5

### Patch Changes

- 94219bc: README: name the legacy API errors people search for.

## 0.1.4

### Patch Changes

- 0130cdb: README: remove the live demo link; the example runs with your own key instead.

## 0.1.3

### Patch Changes

- efb369b: README: attribute the October 2026 legacy API change to Google's notice, and link the live demo.

## 0.1.2

### Patch Changes

- aedbb5b: `/compat` exports the `LatLon` type from use-places-autocomplete 1.x, and the README lists what changes when coming from 1.x.

## 0.1.1

### Patch Changes

- c7bf031: Add maintainer details to the README and package metadata.

## 0.1.0

- First release: `usePlaces` for Places API (New) autocomplete with session tokens, and `google-places-autocomplete-hook/compat`, a drop-in replacement for use-places-autocomplete.
