// Conversions between the legacy Places API shapes and the Places API (New), shared by the compat entries.
import { AddressComponent as PlaceAddressComponent, AutocompleteRequest, LatLngLiteral, Place, StringRange, Suggestion } from './places'

export type LatLngLike = LatLngLiteral | { lat(): number; lng(): number }

/** Legacy request options (use-places-autocomplete's requestOptions, AutocompleteOptions), converted to an AutocompleteRequest */
export interface RequestOptions {
  componentRestrictions?: { country: string | string[] } | null
  types?: string[]
  language?: string
  region?: string
  location?: LatLngLike
  radius?: number
  bounds?: unknown
  /** With bounds, only places inside them are suggested */
  strictBounds?: boolean
  locationBias?: unknown
  locationRestriction?: unknown
  origin?: unknown
  offset?: number
  /** Ignored: sessions are handled for you */
  sessionToken?: unknown
  /** Places API (New) names, passed on as they are */
  includedPrimaryTypes?: string[]
  includedRegionCodes?: string[]
  inputOffset?: number
  /** Ignored, as the legacy API ignored keys it didn't know */
  [option: string]: unknown
}

export interface MatchedSubstring {
  offset: number
  length: number
}

/** Same shape as the legacy google.maps.places.AutocompletePrediction */
export interface AutocompletePrediction {
  description: string
  place_id: string
  types: string[]
  matched_substrings: MatchedSubstring[]
  structured_formatting: {
    main_text: string
    main_text_matched_substrings: MatchedSubstring[]
    secondary_text: string
  }
  terms: { offset: number; value: string }[]
  distance_meters?: number
}

// the legacy "address" type is the street-level types; "geocode" and "establishment" have no equivalent, so no filter applies
const addressTypes = ['street_address', 'premise', 'subpremise', 'route']

const primaryTypes = (types: string[]) => {
  if (types.some((t) => t === 'geocode' || t === 'establishment')) return undefined
  return [...new Set(types.flatMap((t) => (t === 'address' ? addressTypes : [t])))].slice(0, 5)
}

// the legacy API ignored keys it didn't know; AutocompleteSuggestion throws on them, so only these are passed on
const passedThrough = [
  'language',
  'region',
  'locationBias',
  'locationRestriction',
  'origin',
  'includedPrimaryTypes',
  'includedRegionCodes',
  'inputOffset',
] as const

export const toAutocompleteRequest = (options: RequestOptions = {}): AutocompleteRequest => {
  const { componentRestrictions, types, location, radius, bounds, strictBounds, offset } = options
  const request: AutocompleteRequest = {}
  for (const key of passedThrough) if (options[key] !== undefined) (request as Record<string, unknown>)[key] = options[key]
  if (componentRestrictions?.country) request.includedRegionCodes = ([] as string[]).concat(componentRestrictions.country)
  if (types?.length) {
    const primary = primaryTypes(types)
    if (primary) request.includedPrimaryTypes = primary
  }
  if (bounds && strictBounds && !request.locationRestriction) request.locationRestriction = bounds
  else if (!request.locationBias && location && radius != null) request.locationBias = { center: location, radius }
  else if (!request.locationBias && bounds) request.locationBias = bounds
  if (offset != null) request.inputOffset = offset
  return request
}

const toSubstrings = (ranges: StringRange[]): MatchedSubstring[] =>
  ranges.map((r) => ({ offset: r.startOffset, length: r.endOffset - r.startOffset }))

// the legacy API split the description on ", " into terms
const toTerms = (description: string) => {
  let offset = 0
  return description.split(', ').map((value) => {
    const term = { offset, value }
    offset += value.length + 2
    return term
  })
}

export const toAutocompletePrediction = (s: Suggestion): AutocompletePrediction => ({
  description: s.text,
  place_id: s.placeId,
  types: s.types,
  matched_substrings: toSubstrings(s.matches),
  structured_formatting: {
    main_text: s.mainText,
    main_text_matched_substrings: toSubstrings(s.mainTextMatches),
    secondary_text: s.secondaryText,
  },
  terms: toTerms(s.text),
  ...(s.distanceMeters != null ? { distance_meters: s.distanceMeters } : {}),
})

// legacy PlaceResult field -> Places API (New) Place field
const fieldNames: Record<string, string> = {
  place_id: 'id',
  name: 'displayName',
  formatted_address: 'formattedAddress',
  adr_address: 'adrFormatAddress',
  vicinity: 'shortFormattedAddress',
  geometry: 'location',
  'geometry.location': 'location',
  'geometry.viewport': 'viewport',
  address_components: 'addressComponents',
  types: 'types',
  url: 'googleMapsURI',
  website: 'websiteURI',
  international_phone_number: 'internationalPhoneNumber',
  formatted_phone_number: 'nationalPhoneNumber',
  rating: 'rating',
  user_ratings_total: 'userRatingCount',
  utc_offset: 'utcOffsetMinutes',
  utc_offset_minutes: 'utcOffsetMinutes',
  business_status: 'businessStatus',
  price_level: 'priceLevel',
  opening_hours: 'regularOpeningHours',
  secondary_opening_hours: 'regularSecondaryOpeningHours',
  photo: 'photos',
  photos: 'photos',
  review: 'reviews',
  reviews: 'reviews',
  plus_code: 'plusCode',
  icon: 'svgIconMaskURI',
  icon_mask_base_uri: 'svgIconMaskURI',
  icon_background_color: 'iconBackgroundColor',
  editorial_summary: 'editorialSummary',
  wheelchair_accessible_entrance: 'accessibilityOptions',
}

// what the legacy "ALL" field stands for
const allFields = [
  'place_id',
  'name',
  'formatted_address',
  'adr_address',
  'vicinity',
  'geometry',
  'address_components',
  'types',
  'url',
  'website',
  'international_phone_number',
  'formatted_phone_number',
  'rating',
  'user_ratings_total',
  'utc_offset_minutes',
  'business_status',
  'price_level',
  'opening_hours',
  'photos',
  'reviews',
  'plus_code',
  'icon_mask_base_uri',
  'icon_background_color',
  'editorial_summary',
  'wheelchair_accessible_entrance',
]

/** Legacy field names, with "ALL" spelled out */
export const legacyFields = (fields: readonly string[]): string[] => (fields.includes('ALL') ? allFields : [...fields])

/** The Place fields to fetch for these legacy fields */
export const toPlaceFields = (fields: readonly string[]): string[] => {
  const names = [...new Set(legacyFields(fields).map((f) => fieldNames[f] ?? f))]
  if (legacyFields(fields).includes('geometry') && !names.includes('viewport')) names.push('viewport')
  return names
}

// legacy getDetails returned every field (and billed for all of them); default to fields in the cheapest tier
export const basicFields = ['place_id', 'formatted_address', 'geometry', 'address_components']

export interface AddressComponent {
  long_name: string
  short_name: string
  types: string[]
}

/** The legacy PlaceResult fields this package can fill in */
export interface PlaceResult {
  place_id?: string
  name?: string
  formatted_address?: string
  geometry?: { location?: LatLngLike; viewport?: unknown }
  address_components?: AddressComponent[]
  types?: string[]
  url?: string
  website?: string
  international_phone_number?: string
  formatted_phone_number?: string
  rating?: number
  user_ratings_total?: number
  utc_offset_minutes?: number
  business_status?: string
  [field: string]: unknown
}

export const toPlaceResult = (place: Place, fields: readonly string[]): PlaceResult => {
  const result: PlaceResult = {}
  for (const field of legacyFields(fields)) {
    const name = fieldNames[field] ?? field
    const value = place[name]
    if (value === undefined) continue
    if (field === 'geometry') result.geometry = { location: value as LatLngLike, ...(place.viewport ? { viewport: place.viewport } : {}) }
    else if (field === 'geometry.location') result.geometry = { ...result.geometry, location: value as LatLngLike }
    else if (field === 'geometry.viewport') result.geometry = { ...result.geometry, viewport: value }
    else if (field === 'address_components')
      result.address_components = (value as PlaceAddressComponent[]).map((c) => ({
        long_name: c.longText ?? '',
        short_name: c.shortText ?? '',
        types: c.types,
      }))
    else if (field === 'wheelchair_accessible_entrance')
      result.wheelchair_accessible_entrance =
        (value as { hasWheelchairAccessibleEntrance?: boolean | null } | null)?.hasWheelchairAccessibleEntrance ?? undefined
    else result[field] = value
  }
  return result
}
