// Same API as react-google-autocomplete 2.x, running on the Places API (New).
// Switch by changing the import to "google-places-autocomplete-hook/react-google-autocomplete".
import { createElement, forwardRef, useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react'
import type { InputHTMLAttributes, MutableRefObject, Ref } from 'react'
import {
  AutocompletePrediction,
  PlaceResult,
  RequestOptions,
  basicFields,
  toAutocompletePrediction,
  toAutocompleteRequest,
  toPlaceFields,
  toPlaceResult,
} from './legacy'
import { PlacePrediction, Session, StringRange, Suggestion, createSession, isLoaded, loadPlaces, toSuggestion } from './places'

export type { AddressComponent, AutocompletePrediction, MatchedSubstring, PlaceResult, RequestOptions } from './legacy'

const GOOGLE_MAPS_SCRIPT_BASE_URL = 'https://maps.googleapis.com/maps/api/js'
const prefix = 'google-places-autocomplete-hook'

// ---- loading the Maps JavaScript API ----

export interface ScriptOptions {
  apiKey?: string
  libraries?: string | string[]
  googleMapsScriptBaseUrl?: string
  language?: string
}

let scriptAdded = false
let waiting: Promise<void> | undefined

/** Resolves once the Maps JavaScript API has loaded, however it was loaded */
const whenLoaded = (): Promise<void> => {
  if (isLoaded()) return Promise.resolve()
  return (waiting ??= new Promise((resolve) => {
    const poll = setInterval(() => {
      if (!isLoaded()) return
      clearInterval(poll)
      waiting = undefined
      resolve()
    }, 50)
  }))
}

/** Adds the Maps script when an apiKey is given and the page doesn't load it already */
const loadScript = ({ apiKey, libraries = 'places', googleMapsScriptBaseUrl = GOOGLE_MAPS_SCRIPT_BASE_URL, language }: ScriptOptions) => {
  if (typeof document === 'undefined' || !apiKey || scriptAdded || isLoaded()) return
  if (Array.from(document.scripts).some((s) => s.src.startsWith(googleMapsScriptBaseUrl))) return
  const url = new URL(googleMapsScriptBaseUrl)
  url.searchParams.set('key', apiKey)
  url.searchParams.set('libraries', ([] as string[]).concat(libraries).join(','))
  if (language) url.searchParams.set('language', language)
  url.searchParams.set('loading', 'async')
  const script = document.createElement('script')
  script.src = url.toString()
  script.async = true
  document.head.appendChild(script)
  scriptAdded = true
}

// ---- the widget ----

// Google's widget brought its own styles for these class names; these are close to them, and come first in <head>
// so the page's own .pac-* rules still win
const marker =
  "url(\"data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 24 24'%3E%3Cpath fill='%23999' d='M12 2a7 7 0 0 0-7 7c0 5.25 7 13 7 13s7-7.75 7-13a7 7 0 0 0-7-7zm0 9.5a2.5 2.5 0 1 1 0-5 2.5 2.5 0 0 1 0 5z'/%3E%3C/svg%3E\")"
const styles = `.pac-container{background:#fff;position:absolute;z-index:1000;border-top:1px solid #d9d9d9;border-radius:2px;box-shadow:0 2px 6px rgba(0,0,0,.3);box-sizing:border-box;font-family:Arial,sans-serif;overflow:hidden}
.${prefix}-attribution:after{content:"Google Maps";display:block;padding:2px 6px;text-align:right;font-size:11px;color:#5e5e5e}
.pac-item{cursor:default;padding:0 4px;line-height:30px;text-align:left;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;border-top:1px solid #e6e6e6;font-size:11px;color:#515151}
.pac-item:first-child{border-top:0}
.pac-item:hover{background:#fafafa}
.pac-item-selected,.pac-item-selected:hover{background:#ebf2fe}
.pac-item-query{font-size:13px;padding-right:3px;color:#000}
.pac-matched{font-weight:700}
.pac-icon{display:inline-block;width:15px;height:20px;margin:6px 7px 0 0;vertical-align:top;background:no-repeat center/15px}
.pac-icon-marker{background-image:${marker}}`

const injectStyles = () => {
  if (document.querySelector(`style[data-${prefix}]`)) return
  const style = document.createElement('style')
  style.setAttribute(`data-${prefix}`, '')
  style.textContent = styles
  document.head.insertBefore(style, document.head.firstChild)
}

const span = (className: string, text = '') => {
  const el = document.createElement('span')
  if (className) el.className = className
  el.textContent = text
  return el
}

// the main text, with the parts that match the input in .pac-matched
const query = (text: string, matches: StringRange[]) => {
  const el = span('pac-item-query')
  let at = 0
  for (const { startOffset, endOffset } of [...matches].sort((a, b) => a.startOffset - b.startOffset)) {
    if (startOffset < at) continue
    if (startOffset > at) el.append(text.slice(at, startOffset))
    el.append(span('pac-matched', text.slice(startOffset, endOffset)))
    at = endOffset
  }
  if (at < text.length) el.append(text.slice(at))
  return el
}

/** google.maps.places.AutocompleteOptions, plus Places API (New) request options which are passed on */
export interface AutocompleteOptions extends RequestOptions {
  fields?: string[]
}

export interface WidgetSettings {
  /** Milliseconds to wait after typing before fetching. Default 200 */
  debounce?: number
  /** Language for suggestions and details */
  language?: string
}

/** The fields react-google-autocomplete asked for by default; all in the cheapest Place Details tier */
export const defaultWidgetFields: readonly string[] = Object.freeze([
  'address_components',
  'geometry.location',
  'place_id',
  'formatted_address',
])

let widgets = 0

/**
 * Stands in for google.maps.places.Autocomplete: it attaches to an input, shows suggestions from the Places API (New)
 * in a .pac-container list under it, and fires "place_changed" when one is chosen.
 */
export class Autocomplete {
  private options: AutocompleteOptions
  private readonly container: HTMLDivElement
  private readonly id = `${prefix}-${++widgets}`
  private readonly listeners = new Set<() => void>()
  private readonly cleanup: (() => void)[] = []
  private suggestions: Suggestion[] = []
  private highlighted = -1
  private typed = ''
  private chosen: string | undefined
  private session: Session = createSession()
  private latest = 0
  private selection = 0
  private timer: ReturnType<typeof setTimeout> | undefined
  private place: PlaceResult | undefined
  private destroyed = false

  constructor(
    private readonly input: HTMLInputElement,
    options: AutocompleteOptions = {},
    private readonly settings: WidgetSettings = {},
  ) {
    this.options = { ...options }
    injectStyles()
    const container = (this.container = document.createElement('div'))
    // not .pac-logo: when the page also loads Google's own Places styles, they put Google's logo image there
    container.className = `pac-container ${prefix}-attribution`
    container.id = this.id
    container.setAttribute('role', 'listbox')
    container.style.display = 'none'
    document.body.appendChild(container)

    input.setAttribute('role', 'combobox')
    input.setAttribute('aria-autocomplete', 'list')
    input.setAttribute('aria-expanded', 'false')
    input.setAttribute('aria-controls', this.id)
    if (!input.hasAttribute('autocomplete')) input.setAttribute('autocomplete', 'off')

    this.on(input, 'input', this.onInput)
    this.on(input, 'keydown', this.onKeyDown as EventListener)
    this.on(input, 'focus', this.onFocus)
    this.on(input, 'blur', this.onBlur)
    // mousedown, not click, and without taking the focus from the input
    this.on(container, 'mousedown', (e) => {
      e.preventDefault()
      const item = (e.target as Element).closest?.('.pac-item') as HTMLElement | null
      if (item) this.select(Number(item.dataset.index))
    })
    this.on(window, 'resize', this.position)
    this.on(window, 'scroll', this.position, true)
  }

  getPlace(): PlaceResult | undefined {
    return this.place
  }
  getFields(): string[] | undefined {
    return this.options.fields
  }
  getBounds(): unknown {
    return this.options.bounds
  }
  setBounds(bounds: unknown) {
    this.options = { ...this.options, bounds }
  }
  setComponentRestrictions(componentRestrictions: AutocompleteOptions['componentRestrictions']) {
    this.options = { ...this.options, componentRestrictions }
  }
  setFields(fields: string[] | undefined) {
    this.options = { ...this.options, fields }
  }
  setTypes(types: string[] | undefined) {
    this.options = { ...this.options, types }
  }
  setOptions(options: AutocompleteOptions | null | undefined) {
    this.options = { ...this.options, ...options }
  }

  /** Only "place_changed" is fired */
  addListener(event: string, handler: () => void): { remove(): void } {
    if (event !== 'place_changed') return { remove() {} }
    this.listeners.add(handler)
    return { remove: () => this.listeners.delete(handler) }
  }
  unbindAll() {
    this.listeners.clear()
  }

  /** Removes the list and the input's listeners */
  destroy() {
    this.destroyed = true
    clearTimeout(this.timer)
    this.cleanup.forEach((off) => off())
    this.listeners.clear()
    this.container.remove()
    this.input.setAttribute('aria-expanded', 'false')
  }

  private on(target: EventTarget, type: string, handler: EventListener, capture = false) {
    target.addEventListener(type, handler, capture)
    this.cleanup.push(() => target.removeEventListener(type, handler, capture))
  }

  private emit(place: PlaceResult) {
    this.place = place
    this.listeners.forEach((listener) => listener())
  }

  private onInput = () => {
    this.typed = this.input.value
    this.highlighted = -1
    clearTimeout(this.timer)
    if (!this.typed.trim()) return this.clear()
    this.timer = setTimeout(() => this.fetch(this.typed), this.settings.debounce ?? 200)
  }

  private onFocus = () => {
    // the value changed while the input was away, e.g. reset by the app
    if (this.input.value !== this.typed) this.suggestions = []
    this.render()
  }

  private onBlur = () => {
    this.highlighted = -1
    this.render()
  }

  private onKeyDown = (e: KeyboardEvent) => {
    const count = this.suggestions.length
    if ((e.key === 'ArrowDown' || e.key === 'ArrowUp') && count) {
      e.preventDefault()
      // -1 is the text as typed; the input shows the highlighted suggestion, as in Google's widget
      const step = e.key === 'ArrowDown' ? 1 : -1
      this.highlighted = ((this.highlighted + 1 + step + count + 1) % (count + 1)) - 1
      this.input.value = this.highlighted < 0 ? this.typed : this.suggestions[this.highlighted].text
      this.render()
    } else if (e.key === 'Enter') {
      if (this.highlighted >= 0) {
        e.preventDefault()
        this.select(this.highlighted)
      } else if (this.input.value.trim() && this.input.value !== this.chosen) {
        // Google's widget reports text that wasn't picked from the list as a place with only a name
        this.clear()
        this.chosen = this.input.value
        this.selection++
        this.emit({ name: this.input.value })
      }
    } else if (e.key === 'Tab' && this.highlighted >= 0) {
      this.select(this.highlighted)
    } else if (e.key === 'Escape' && count) {
      this.input.value = this.typed
      this.clear()
    }
  }

  private clear() {
    this.latest++
    clearTimeout(this.timer)
    this.suggestions = []
    this.highlighted = -1
    this.render()
  }

  private async fetch(input: string) {
    const id = ++this.latest
    const session = this.session
    try {
      await whenLoaded()
      const library = await loadPlaces()
      const { fields: _fields, ...options } = this.options
      const language = this.settings.language
      const { suggestions } = await library.AutocompleteSuggestion.fetchAutocompleteSuggestions({
        ...toAutocompleteRequest({ ...(language ? { language } : {}), ...options }),
        input,
        sessionToken: session.token(library),
      })
      if (id !== this.latest || this.destroyed) return
      this.suggestions = suggestions.flatMap((s) => (s.placePrediction ? [toSuggestion(s.placePrediction)] : []))
      this.highlighted = -1
      this.render()
    } catch (error) {
      if (id !== this.latest || this.destroyed) return
      console.error(`${prefix}: autocomplete request failed`, error)
      this.clear()
    }
  }

  private async select(index: number) {
    const suggestion = this.suggestions[index]
    if (!suggestion) return
    this.input.value = this.typed = this.chosen = suggestion.text
    this.clear()
    // the prediction carries its session's token, so fetching its place ends that session; the next search gets a new one
    this.session = createSession()
    const id = ++this.selection
    const fields = this.options.fields ?? defaultWidgetFields
    let place: PlaceResult
    try {
      const found = suggestion.prediction.toPlace()
      await found.fetchFields({ fields: toPlaceFields(fields) })
      place = toPlaceResult(found, fields)
    } catch (error) {
      console.error(`${prefix}: place details request failed`, error)
      place = { name: suggestion.text }
    }
    if (id === this.selection && !this.destroyed) this.emit(place)
  }

  private render() {
    const { container, input } = this
    container.textContent = ''
    this.suggestions.forEach((s, i) => {
      const item = document.createElement('div')
      item.className = i === this.highlighted ? 'pac-item pac-item-selected' : 'pac-item'
      item.id = `${this.id}-${i}`
      item.dataset.index = String(i)
      item.setAttribute('role', 'option')
      item.setAttribute('aria-selected', String(i === this.highlighted))
      item.append(span('pac-icon pac-icon-marker'), query(s.mainText, s.mainTextMatches), span('', s.secondaryText))
      container.append(item)
    })
    const open = this.suggestions.length > 0 && document.activeElement === input
    container.style.display = open ? '' : 'none'
    input.setAttribute('aria-expanded', String(open))
    if (this.highlighted >= 0) input.setAttribute('aria-activedescendant', `${this.id}-${this.highlighted}`)
    else input.removeAttribute('aria-activedescendant')
    if (open) this.position()
  }

  private position = () => {
    if (this.container.style.display === 'none') return
    const rect = this.input.getBoundingClientRect()
    Object.assign(this.container.style, {
      left: `${rect.left + window.scrollX}px`,
      top: `${rect.bottom + window.scrollY}px`,
      width: `${rect.width}px`,
    })
  }
}

// ---- usePlacesWidget and the component ----

export interface ReactGoogleAutocompleteProps {
  /** Called with the chosen place (only the requested fields), the input, and the Autocomplete */
  onPlaceSelected?: (place: PlaceResult, input: HTMLInputElement, autocomplete: Autocomplete) => void
  /** Loads the Maps JavaScript API with this key, unless the page already loads it */
  apiKey?: string
  libraries?: string | string[]
  /** The input's autocomplete attribute. Default "new-password", which keeps browser autofill out of the way */
  inputAutocompleteValue?: string
  /** Default types: ["(cities)"]. Default fields: address_components, geometry.location, place_id, formatted_address */
  options?: AutocompleteOptions
  googleMapsScriptBaseUrl?: string
  language?: string
  /** Milliseconds to wait after typing before fetching. Default 200 */
  debounce?: number
}

export interface UsePlacesWidgetProps extends ReactGoogleAutocompleteProps {
  /** Also given the input element */
  ref?: Ref<HTMLInputElement>
}

const defaultTypes = ['(cities)']

const widgetOptions = (options: AutocompleteOptions = {}): AutocompleteOptions => ({
  ...options,
  types: options.types ?? defaultTypes,
  fields: options.fields ?? [...defaultWidgetFields],
})

const assignRef = (ref: Ref<HTMLInputElement> | undefined, value: HTMLInputElement | null) => {
  if (typeof ref === 'function') ref(value)
  else if (ref) (ref as MutableRefObject<HTMLInputElement | null>).current = value
}

// useLayoutEffect warns during server rendering on React 17 and 18, where no effect runs anyway
const useIsomorphicLayoutEffect = typeof window === 'undefined' ? useEffect : useLayoutEffect

export function usePlacesWidget<T = HTMLInputElement>(props: UsePlacesWidgetProps) {
  const inputRef = useRef<T>(null)
  const autocompleteRef = useRef<Autocomplete | null>(null)
  const latest = useRef(props)

  useIsomorphicLayoutEffect(() => {
    latest.current = props
    autocompleteRef.current?.setOptions(widgetOptions(props.options))
  })

  useEffect(() => {
    const input = inputRef.current
    if (!(input instanceof HTMLInputElement)) {
      console.error(`${prefix}: the ref must be on an input element`)
      return
    }
    const { ref, apiKey, libraries, googleMapsScriptBaseUrl, language, debounce, options } = latest.current
    assignRef(ref, input)
    loadScript({ apiKey, libraries, googleMapsScriptBaseUrl, language })
    const autocomplete = new Autocomplete(input, widgetOptions(options), { language, debounce })
    autocompleteRef.current = autocomplete
    const listener = autocomplete.addListener('place_changed', () =>
      latest.current.onPlaceSelected?.(autocomplete.getPlace()!, input, autocomplete),
    )
    return () => {
      listener.remove()
      autocomplete.destroy()
      if (autocompleteRef.current === autocomplete) autocompleteRef.current = null
      assignRef(ref, null)
    }
  }, [])

  const { inputAutocompleteValue = 'new-password' } = props
  useEffect(() => {
    const input = inputRef.current
    if (input instanceof HTMLInputElement) input.setAttribute('autocomplete', inputAutocompleteValue)
  }, [inputAutocompleteValue])

  return { ref: inputRef, autocompleteRef }
}

export interface ReactGoogleAutocompleteInputProps
  extends ReactGoogleAutocompleteProps, Omit<InputHTMLAttributes<HTMLInputElement>, keyof ReactGoogleAutocompleteProps> {
  refProp?: Ref<HTMLInputElement>
}

const ReactGoogleAutocomplete = forwardRef<HTMLInputElement, ReactGoogleAutocompleteInputProps>(
  function ReactGoogleAutocomplete(props, forwardedRef) {
    const {
      onPlaceSelected,
      apiKey,
      libraries,
      inputAutocompleteValue,
      options,
      googleMapsScriptBaseUrl,
      language,
      debounce,
      refProp,
      ...rest
    } = props
    const { ref } = usePlacesWidget({
      ref: forwardedRef ?? refProp,
      onPlaceSelected,
      apiKey,
      libraries,
      inputAutocompleteValue,
      options,
      googleMapsScriptBaseUrl,
      language,
      debounce,
    })
    return createElement('input', { ...rest, ref })
  },
)

export default ReactGoogleAutocomplete

// ---- usePlacesAutocompleteService ----

export interface PlacesAutocompleteServiceConfig extends ScriptOptions {
  /** Milliseconds to wait before fetching. Default 300 */
  debounce?: number
  /** Sent with every request */
  options?: RequestOptions
  /** Ignored: requests always carry a session token, which ends when getDetails fetches one of the suggestions */
  sessionToken?: boolean
}

export type PredictionRequest = RequestOptions & { input: string }
export type ServiceStatus = 'OK' | 'ZERO_RESULTS' | 'UNKNOWN_ERROR'

export interface DetailsRequest {
  placeId: string
  /** Default: place_id, formatted_address, geometry, address_components */
  fields?: string[]
  language?: string
  /** Ignored: a suggestion from the hook brings its own session */
  sessionToken?: unknown
}

/** The parts of google.maps.places.AutocompleteService this package provides */
export interface AutocompleteServiceLike {
  getPlacePredictions(
    request: PredictionRequest,
    callback?: (predictions: AutocompletePrediction[] | null, status: ServiceStatus) => void,
  ): Promise<{ predictions: AutocompletePrediction[] }>
  /** Place suggestions; the Places API (New) in the Maps JavaScript API has no separate query predictions */
  getQueryPredictions(
    request: PredictionRequest,
    callback?: (predictions: AutocompletePrediction[] | null, status: ServiceStatus) => void,
  ): Promise<{ predictions: AutocompletePrediction[] }>
}

/** The part of google.maps.places.PlacesService this package provides */
export interface PlacesServiceLike {
  getDetails(request: DetailsRequest, callback: (result: PlaceResult | null, status: ServiceStatus) => void): void
}

interface ServiceSettings {
  options: RequestOptions
  language?: string
}

const createServices = () => {
  let config: ServiceSettings = { options: {} }
  const settings = () => config
  let session = createSession()
  // suggestions of the current session, so getDetails ends it through the prediction that carries its token
  const shown = new Map<string, PlacePrediction>()
  const endSession = () => {
    session = createSession()
    shown.clear()
  }

  const predict = async ({ input, ...request }: PredictionRequest): Promise<AutocompletePrediction[]> => {
    if (!input) return []
    await whenLoaded()
    const library = await loadPlaces()
    const { options, language } = settings()
    const current = session
    const { suggestions } = await library.AutocompleteSuggestion.fetchAutocompleteSuggestions({
      ...toAutocompleteRequest({ ...(language ? { language } : {}), ...options, ...request }),
      input,
      sessionToken: current.token(library),
    })
    const found = suggestions.flatMap((s) => (s.placePrediction ? [toSuggestion(s.placePrediction)] : []))
    if (current === session) for (const s of found) shown.set(s.placeId, s.prediction)
    return found.map(toAutocompletePrediction)
  }

  const withCallback =
    (run: (request: PredictionRequest) => Promise<AutocompletePrediction[]>) =>
    async (request: PredictionRequest, callback?: (predictions: AutocompletePrediction[] | null, status: ServiceStatus) => void) => {
      try {
        const predictions = await run(request)
        callback?.(predictions.length ? predictions : null, predictions.length ? 'OK' : 'ZERO_RESULTS')
        return { predictions }
      } catch (error) {
        callback?.(null, 'UNKNOWN_ERROR')
        throw error
      }
    }

  const autocompleteService: AutocompleteServiceLike = {
    getPlacePredictions: withCallback(predict),
    getQueryPredictions: withCallback(predict),
  }

  const placesService: PlacesServiceLike = {
    getDetails({ placeId, fields = basicFields, language }, callback) {
      const prediction = shown.get(placeId)
      // the place is made now, before the session moves on, so it keeps that session's token
      const fromPrediction = prediction?.toPlace()
      if (prediction) endSession()
      const run = async () => {
        let place = fromPrediction
        if (!place) {
          await whenLoaded()
          const { Place } = await loadPlaces()
          const requestedLanguage = language ?? settings().language
          place = new Place({ id: placeId, ...(requestedLanguage ? { requestedLanguage } : {}) })
        }
        await place.fetchFields({ fields: toPlaceFields(fields) })
        return toPlaceResult(place, fields)
      }
      run().then(
        (result) => callback(result, 'OK'),
        () => callback(null, 'UNKNOWN_ERROR'),
      )
    },
  }

  const configure = (next: ServiceSettings) => {
    config = next
  }

  return { predict, autocompleteService, placesService, endSession, configure }
}

const usePredictions = (predict: (request: PredictionRequest) => Promise<AutocompletePrediction[]>, debounce: number) => {
  const [predictions, setPredictions] = useState<AutocompletePrediction[]>([])
  const [loading, setLoading] = useState(false)
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined)
  const latest = useRef(0)
  const mounted = useRef(false)

  useEffect(() => {
    mounted.current = true
    return () => {
      mounted.current = false
      clearTimeout(timer.current)
    }
  }, [])

  const get = useCallback(
    (request: PredictionRequest) => {
      clearTimeout(timer.current)
      const id = ++latest.current
      if (!request.input) {
        setPredictions([])
        setLoading(false)
        return
      }
      setLoading(true)
      const done = (result: AutocompletePrediction[]) => {
        if (id !== latest.current || !mounted.current) return
        setPredictions(result)
        setLoading(false)
      }
      timer.current = setTimeout(() => predict(request).then(done, () => done([])), debounce)
    },
    [predict, debounce],
  )

  return [predictions, loading, get] as const
}

export function usePlacesAutocompleteService({
  apiKey,
  libraries,
  googleMapsScriptBaseUrl,
  debounce = 300,
  options = {},
  language,
}: PlacesAutocompleteServiceConfig = {}) {
  const [services] = useState(createServices)
  useIsomorphicLayoutEffect(() => {
    services.configure({ options, language })
  })
  const script = useRef({ apiKey, libraries, googleMapsScriptBaseUrl, language })
  useEffect(() => loadScript(script.current), [])

  const [placePredictions, isPlacePredictionsLoading, getPlacePredictions] = usePredictions(services.predict, debounce)
  const [queryPredictions, isQueryPredictionsLoading, getQueryPredictions] = usePredictions(services.predict, debounce)

  return {
    placesService: services.placesService,
    placesAutocompleteService: services.autocompleteService,
    /** Always undefined: the session token is kept inside the hook */
    autocompleteSessionToken: undefined as unknown,
    placePredictions,
    isPlacePredictionsLoading,
    getPlacePredictions,
    queryPredictions,
    isQueryPredictionsLoading,
    getQueryPredictions,
    /** Ends the current session; the next request starts a new one */
    refreshSessionToken: services.endSession,
  }
}
