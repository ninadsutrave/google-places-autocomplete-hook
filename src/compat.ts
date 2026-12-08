// Same API as use-places-autocomplete 4.x, running on the Places API (New).
// Switch by changing the import to "google-places-autocomplete-hook/compat".
import { useEffect, useMemo, useState } from 'react'
import {
  AddressComponent,
  AutocompletePrediction,
  LatLngLike,
  PlaceResult,
  RequestOptions,
  basicFields,
  toAutocompletePrediction,
  toAutocompleteRequest,
  toPlaceFields,
  toPlaceResult,
} from './legacy'
import { LatLngLiteral, Place, PlacePrediction, Suggestion as PlaceSuggestion, loadLibrary, loadPlaces } from './places'
import { usePlaces } from './usePlaces'

export { toAutocompletePrediction, toAutocompleteRequest }
export type { AddressComponent, AutocompletePrediction, PlaceResult }
export type { MatchedSubstring, RequestOptions } from './legacy'

export interface HookArgs {
  requestOptions?: RequestOptions
  debounce?: number
  defaultValue?: string
  initOnMount?: boolean
  /** Name of a global callback (as in the script's &callback=) that initialises the hook */
  callbackName?: string
  /** Ignored: the Places API (New) bills a session as one request, so there is nothing to cache */
  cache?: number | false
  cacheKey?: string
  /** Ignored: the hook uses window.google.maps */
  googleMaps?: unknown
}

/** The legacy PlacesServiceStatus values, or '' before the first request. This package only produces the first four. */
export type Status = '' | 'OK' | 'ZERO_RESULTS' | 'UNKNOWN_ERROR' | 'INVALID_REQUEST' | 'NOT_FOUND' | 'OVER_QUERY_LIMIT' | 'REQUEST_DENIED'

/** One item of suggestions.data, under the name use-places-autocomplete used */
export type Suggestion = AutocompletePrediction

export interface Suggestions {
  readonly loading: boolean
  readonly status: Status
  data: Suggestion[]
}

export type SetValue = (value: string, shouldFetchData?: boolean) => void
export type ClearSuggestions = () => void
export type ClearCache = (key?: string) => void
export type Init = () => void

export interface HookReturn {
  ready: boolean
  value: string
  suggestions: Suggestions
  setValue: SetValue
  clearSuggestions: ClearSuggestions
  clearCache: ClearCache
  init: Init
}

// Suggestions on screen, so getDetails(placeId) can fetch through the prediction (which carries its session token)
// instead of starting a separate lookup. Each hook keeps the entries of its latest non-empty list, kept after the list
// is cleared since the usual pattern is clearSuggestions() then getDetails(); they go when a new search shows results
// or the hook unmounts. An entry is used once, and getPlace only ends the session the suggestion came from.
interface Shown {
  owner: symbol
  suggestion: PlaceSuggestion
  getPlace: (s: PlaceSuggestion, fields: string[]) => Promise<Place>
}
const recent = new Map<string, Shown[]>()

const forget = (owner: symbol) => {
  for (const [id, list] of recent) {
    const kept = list.filter((s) => s.owner !== owner)
    if (kept.length) recent.set(id, kept)
    else recent.delete(id)
  }
}

const remember = (shown: Shown) => {
  const id = shown.suggestion.placeId
  recent.set(id, [...(recent.get(id) ?? []), shown])
}

/** The newest entry for a place, removed from the list */
const takeShown = (id: string): Shown | undefined => {
  const list = recent.get(id)
  if (!list?.length) return undefined
  const shown = list.pop()!
  if (list.length) recent.set(id, list)
  else recent.delete(id)
  return shown
}

export default function usePlacesAutocomplete({
  requestOptions,
  debounce = 200,
  defaultValue = '',
  initOnMount = true,
  callbackName,
}: HookArgs = {}): HookReturn {
  const places = usePlaces({ request: toAutocompleteRequest(requestOptions), debounce, defaultValue, initOnMount })
  const { suggestions, getPlace, init } = places
  const [owner] = useState(() => Symbol('usePlacesAutocomplete'))

  useEffect(() => {
    if (!suggestions.length) return
    forget(owner)
    for (const suggestion of suggestions) remember({ owner, suggestion, getPlace })
  }, [owner, suggestions, getPlace])

  useEffect(() => () => forget(owner), [owner])

  useEffect(() => {
    if (!callbackName) return
    const w = window as unknown as Record<string, unknown>
    w[callbackName] = init
    return () => {
      if (w[callbackName] === init) delete w[callbackName]
    }
  }, [callbackName, init])

  const status: Status = { idle: '', ok: 'OK', 'zero-results': 'ZERO_RESULTS', error: 'UNKNOWN_ERROR' }[places.status] as Status
  const data = useMemo(() => suggestions.map(toAutocompletePrediction), [suggestions])

  return {
    ready: places.ready,
    value: places.value,
    suggestions: { loading: places.loading, status, data },
    setValue: places.setValue,
    clearSuggestions: places.clearSuggestions,
    clearCache: () => {},
    init,
  }
}

export type LatLng = LatLngLiteral
/** @deprecated The 1.x name; use `LatLng` */
export type LatLon = LatLng
export type ZipCode = string | undefined

/** A google.maps.GeocoderResult, as far as this package types it */
export interface GeocodeResult {
  formatted_address: string
  place_id: string
  geometry: { location: LatLngLike; location_type?: string; viewport?: unknown; bounds?: unknown }
  address_components: AddressComponent[]
  types: string[]
  partial_match?: boolean
  plus_code?: { global_code: string; compound_code?: string }
  [field: string]: unknown
}
export type GeoArgs = Record<string, unknown>
export type GeoReturn = Promise<GeocodeResult[]>

export interface GetDetailsArgs {
  placeId: string
  fields?: string[]
  language?: string
  region?: string
  /** Ignored: a suggestion from the hook brings its own session */
  sessionToken?: unknown
}
export type DetailsResult = Promise<PlaceResult>

export const getDetails = async ({ placeId, fields = basicFields, language }: GetDetailsArgs): DetailsResult => {
  const newFields = toPlaceFields(fields)
  // a place the hook suggested is fetched through its prediction, which ends the session it came from;
  // its language is the one the hook requested with
  const shown = takeShown(placeId)
  let place: Place
  if (shown) {
    place = await shown.getPlace(shown.suggestion, newFields)
  } else {
    const { Place } = await loadPlaces()
    place = new Place({ id: placeId, ...(language ? { requestedLanguage: language } : {}) })
    await place.fetchFields({ fields: newFields })
  }
  return toPlaceResult(place, fields)
}

/** Geocoder lookup (the Geocoding API is not legacy, so this is a thin wrapper) */
export const getGeocode = async (request: GeoArgs): GeoReturn => {
  const { Geocoder } = await loadLibrary<{ Geocoder: new () => { geocode(r: unknown): Promise<{ results: GeocodeResult[] }> } }>(
    'geocoding',
  )
  const { results } = await new Geocoder().geocode(request)
  return results
}

const value = (v: number | (() => number)) => (typeof v === 'function' ? v() : v)

export const getLatLng = (result: { geometry?: { location?: LatLngLike } }): LatLngLiteral => {
  const location = result.geometry?.location as { lat: number | (() => number); lng: number | (() => number) } | undefined
  if (!location) throw new Error('google-places-autocomplete-hook: the result has no geometry; request the "geometry" field')
  return { lat: value(location.lat), lng: value(location.lng) }
}

export const getZipCode = (result: { address_components?: AddressComponent[] }, useShortName = false): ZipCode => {
  const component = result.address_components?.find((c) => c.types.includes('postal_code'))
  return component && (useShortName ? component.short_name : component.long_name)
}

export type { PlacePrediction }
