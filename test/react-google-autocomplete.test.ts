import { createElement, createRef } from 'react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import ReactGoogleAutocomplete, {
  Autocomplete,
  usePlacesAutocompleteService,
  usePlacesWidget,
  type PlaceResult,
  type ReactGoogleAutocompleteInputProps,
} from '../src/react-google-autocomplete'
import { act, fake, installGoogle, removeGoogle, render, renderHook, resetFake, sleep, wait } from './helpers'

const errors = vi.spyOn(console, 'error')

let container: HTMLDivElement

beforeEach(() => {
  resetFake()
  installGoogle()
  errors.mockClear()
  container = document.createElement('div')
  document.body.appendChild(container)
})

afterEach(() => {
  expect(errors).not.toHaveBeenCalled()
  container.remove()
})

const mount = async (props: ReactGoogleAutocompleteInputProps = {}) => {
  const onPlaceSelected = vi.fn()
  const view = await render(createElement(ReactGoogleAutocomplete, { debounce: 0, onPlaceSelected, ...props }), container)
  const input = container.querySelector('input')!
  return { ...view, input, onPlaceSelected }
}

const list = () => document.querySelector<HTMLElement>('.pac-container')!
const items = () => Array.from(list().querySelectorAll<HTMLElement>('.pac-item'))

const type = async (input: HTMLInputElement, text: string) => {
  await act(() => {
    input.focus()
    input.value = text
    input.dispatchEvent(new Event('input', { bubbles: true }))
  })
  await wait(10)
}

/** Returns false if the widget called preventDefault */
const press = async (input: HTMLInputElement, key: string) => {
  let notPrevented = true
  await act(() => {
    notPrevented = input.dispatchEvent(new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true }))
  })
  return notPrevented
}

const pick = async (index: number) => {
  await act(() => items()[index].dispatchEvent(new MouseEvent('mousedown', { bubbles: true, cancelable: true })))
  await wait(10)
}

describe('google-places-autocomplete-hook/react-google-autocomplete', () => {
  it('renders an input with the props it was given', async () => {
    const ref = createRef<HTMLInputElement>()
    const { input, unmount } = await mount({ placeholder: 'City', defaultValue: 'Pu', className: 'field', ref } as never)
    expect(input.placeholder).toBe('City')
    expect(input.value).toBe('Pu')
    expect(input.className).toBe('field')
    expect(input.getAttribute('autocomplete')).toBe('new-password')
    expect(input.getAttribute('role')).toBe('combobox')
    expect(ref.current).toBe(input)
    expect(list().style.display).toBe('none')
    await unmount()
    expect(document.querySelector('.pac-container')).toBeNull()
  })

  it('shows suggestions in a .pac-container under the input', async () => {
    const { input, unmount } = await mount()
    await type(input, 'pu')
    expect(fake.requests).toEqual([{ input: 'pu', includedPrimaryTypes: ['(cities)'], sessionToken: expect.anything() }])
    expect(list().style.display).toBe('')
    expect(input.getAttribute('aria-expanded')).toBe('true')
    expect(items()).toHaveLength(2)
    expect(items()[0].innerHTML).toBe(
      '<span class="pac-icon pac-icon-marker"></span><span class="pac-item-query"><span class="pac-matched">Pu</span>ne</span><span>Maharashtra, India</span>',
    )
    // hidden on blur, back on focus
    await act(() => input.blur())
    expect(list().style.display).toBe('none')
    await act(() => input.focus())
    expect(list().style.display).toBe('')
    await unmount()
  })

  it("shows the Google Maps attribution on its own class, clear of Google's .pac-logo styles", async () => {
    const { input, unmount } = await mount()
    await type(input, 'pu')
    expect(list().className).toBe('pac-container google-places-autocomplete-hook-attribution')
    const css = document.querySelector('style[data-google-places-autocomplete-hook]')!.textContent!
    expect(css).toContain('.google-places-autocomplete-hook-attribution:after{content:"Google Maps"')
    expect(css).not.toContain('pac-logo')
    await unmount()
  })

  it('calls onPlaceSelected with a legacy PlaceResult of the default fields', async () => {
    const { input, onPlaceSelected, unmount } = await mount()
    await type(input, 'pu')
    await pick(0)
    expect(input.value).toBe('Pune, Maharashtra, India')
    expect(list().style.display).toBe('none')
    expect(fake.fetchFieldsCalls).toEqual([
      { id: 'pune', fields: ['addressComponents', 'location', 'id', 'formattedAddress'], fromPrediction: true },
    ])
    expect(onPlaceSelected).toHaveBeenCalledTimes(1)
    const [place, element, autocomplete] = onPlaceSelected.mock.calls[0] as [PlaceResult, HTMLInputElement, Autocomplete]
    expect(place).toEqual({
      address_components: [
        { long_name: '411001', short_name: '411001', types: ['postal_code'] },
        { long_name: 'Pune', short_name: 'Pune', types: ['locality', 'political'] },
      ],
      geometry: { location: expect.anything() },
      place_id: 'pune',
      formatted_address: 'Address of pune',
    })
    expect((place.geometry!.location as { lat(): number }).lat()).toBe(18.5)
    expect(element).toBe(input)
    expect(autocomplete).toBeInstanceOf(Autocomplete)
    expect(autocomplete.getPlace()).toBe(place)
    await unmount()
  })

  it('keeps one session until a place is picked', async () => {
    const { input, unmount } = await mount()
    await type(input, 'p')
    await type(input, 'pu')
    await pick(1)
    await type(input, 'pun')
    const [a, b, c] = fake.requests.map((r) => r.sessionToken)
    expect(a).toBe(b)
    expect(c).not.toBe(a)
    expect(fake.fetchFieldsCalls[0]).toMatchObject({ id: 'puri', fromPrediction: true })
    await unmount()
  })

  it('works from the keyboard like Google’s widget', async () => {
    const { input, onPlaceSelected, unmount } = await mount()
    await type(input, 'pu')
    expect(await press(input, 'ArrowDown')).toBe(false)
    expect(input.value).toBe('Pune, Maharashtra, India')
    expect(items()[0].classList.contains('pac-item-selected')).toBe(true)
    expect(input.getAttribute('aria-activedescendant')).toBe(items()[0].id)
    await press(input, 'ArrowUp')
    expect(input.value).toBe('pu')
    await press(input, 'ArrowUp')
    expect(input.value).toBe('Puri, Odisha, India')
    await press(input, 'Escape')
    expect(input.value).toBe('pu')
    expect(list().style.display).toBe('none')

    await type(input, 'pu')
    await press(input, 'ArrowDown')
    expect(await press(input, 'Enter')).toBe(false)
    await wait(10)
    expect(onPlaceSelected).toHaveBeenCalledTimes(1)
    expect(onPlaceSelected.mock.calls[0][0]).toMatchObject({ place_id: 'pune' })
    await unmount()
  })

  it('reports Enter on text not from the list as a place with only a name', async () => {
    const { input, onPlaceSelected, unmount } = await mount({ debounce: 1000 })
    await type(input, 'Somewhere')
    expect(await press(input, 'Enter')).toBe(true)
    expect(onPlaceSelected).toHaveBeenCalledWith({ name: 'Somewhere' }, input, expect.any(Autocomplete))
    await wait(10)
    expect(fake.requests).toEqual([])
    await unmount()
  })

  it('converts the legacy options', async () => {
    const bounds = { north: 19, south: 18, east: 74, west: 73 }
    const { input, onPlaceSelected, unmount } = await mount({
      language: 'hi',
      options: {
        types: ['address'],
        componentRestrictions: { country: ['in'] },
        bounds,
        strictBounds: true,
        fields: ['name', 'geometry'],
      },
    })
    await type(input, 'pu')
    expect(fake.requests[0]).toEqual({
      input: 'pu',
      language: 'hi',
      includedPrimaryTypes: ['street_address', 'premise', 'subpremise', 'route'],
      includedRegionCodes: ['in'],
      locationRestriction: bounds,
      sessionToken: expect.anything(),
    })
    await pick(0)
    expect(fake.fetchFieldsCalls[0].fields).toEqual(['displayName', 'location', 'viewport'])
    expect(onPlaceSelected.mock.calls[0][0]).toEqual({
      name: 'Name of pune',
      geometry: { location: expect.anything(), viewport: { south: 1 } },
    })
    await unmount()
  })

  it('uses the latest options and onPlaceSelected', async () => {
    const { input, rerender, unmount } = await mount()
    const second = vi.fn()
    await rerender(
      createElement(ReactGoogleAutocomplete, {
        debounce: 0,
        onPlaceSelected: second,
        options: { componentRestrictions: { country: 'np' } },
      }),
    )
    await type(input, 'pu')
    expect(fake.requests[0]).toMatchObject({ includedRegionCodes: ['np'], includedPrimaryTypes: ['(cities)'] })
    await pick(0)
    expect(second).toHaveBeenCalledTimes(1)
    await unmount()
  })

  it('reports a failed request and clears the list', async () => {
    fake.fail = () => true
    const { input, unmount } = await mount()
    await type(input, 'pu')
    expect(errors).toHaveBeenCalledTimes(1)
    errors.mockClear()
    expect(items()).toHaveLength(0)
    await unmount()
  })

  it('loads the Maps script for an apiKey, then searches once it is there', async () => {
    removeGoogle()
    const { input, unmount } = await mount({ apiKey: 'KEY', language: 'fr', libraries: ['places', 'geometry'] })
    const script = document.querySelector<HTMLScriptElement>('script[src^="https://maps.googleapis.com/maps/api/js"]')!
    const url = new URL(script.src)
    const params = ['key', 'libraries', 'language', 'loading'].map((name) => url.searchParams.get(name))
    expect(params).toEqual(['KEY', 'places,geometry', 'fr', 'async'])
    await type(input, 'pu')
    expect(fake.requests).toEqual([])
    installGoogle()
    await wait(100)
    expect(fake.requests).toHaveLength(1)
    expect(items()).toHaveLength(2)
    await unmount()
    // a second widget doesn't add the script again
    removeGoogle()
    const second = await mount({ apiKey: 'KEY' })
    expect(document.querySelectorAll('script[src^="https://maps.googleapis.com"]')).toHaveLength(1)
    await second.unmount()
    script.remove()
  })

  it('usePlacesWidget attaches to any input', async () => {
    const onPlaceSelected = vi.fn()
    let widget: ReturnType<typeof usePlacesWidget<HTMLInputElement>> | undefined
    function Field() {
      widget = usePlacesWidget<HTMLInputElement>({ onPlaceSelected, debounce: 0, options: { types: ['geocode'] } })
      return createElement('input', { ref: widget.ref })
    }
    const { unmount } = await render(createElement(Field), container)
    const input = container.querySelector('input')!
    expect(widget!.ref.current).toBe(input)
    expect(widget!.autocompleteRef.current).toBeInstanceOf(Autocomplete)
    await type(input, 'pu')
    expect(fake.requests[0]).toEqual({ input: 'pu', sessionToken: expect.anything() })
    await pick(0)
    expect(onPlaceSelected).toHaveBeenCalledTimes(1)
    await unmount()
    expect(widget!.autocompleteRef.current).toBeNull()
  })

  it('survives StrictMode', async () => {
    const { StrictMode } = await import('react')
    const { unmount } = await render(createElement(StrictMode, null, createElement(ReactGoogleAutocomplete, { debounce: 0 })), container)
    expect(document.querySelectorAll('.pac-container')).toHaveLength(1)
    await type(container.querySelector('input')!, 'pu')
    expect(items()).toHaveLength(2)
    await unmount()
    expect(document.querySelectorAll('.pac-container')).toHaveLength(0)
  })
})

describe('usePlacesAutocompleteService', () => {
  it('returns debounced legacy predictions', async () => {
    const { result, unmount } = await renderHook(() =>
      usePlacesAutocompleteService({ debounce: 20, options: { componentRestrictions: { country: 'in' } } }),
    )
    await act(() => result.current.getPlacePredictions({ input: 'p' }))
    await act(() => result.current.getPlacePredictions({ input: 'pu' }))
    expect(result.current.isPlacePredictionsLoading).toBe(true)
    await wait(40)
    expect(fake.requests).toEqual([{ input: 'pu', includedRegionCodes: ['in'], sessionToken: expect.anything() }])
    expect(result.current.isPlacePredictionsLoading).toBe(false)
    expect(result.current.placePredictions.map((p) => p.description)).toEqual(['Pune, Maharashtra, India', 'Puri, Odisha, India'])
    expect(result.current.placePredictions[0].structured_formatting.main_text).toBe('Pune')
    await act(() => result.current.getQueryPredictions({ input: 'pu' }))
    await wait(40)
    expect(result.current.queryPredictions).toHaveLength(2)
    await act(() => result.current.getPlacePredictions({ input: '' }))
    expect(result.current.placePredictions).toEqual([])
    await unmount()
  })

  it('getDetails ends the session through the prediction', async () => {
    const { result, unmount } = await renderHook(() => usePlacesAutocompleteService({ debounce: 0 }))
    await act(() => result.current.getPlacePredictions({ input: 'pu' }))
    await wait(10)
    const callback = vi.fn()
    await act(() => result.current.placesService.getDetails({ placeId: 'pune', fields: ['formatted_address', 'geometry'] }, callback))
    await wait(10)
    expect(fake.fetchFieldsCalls).toEqual([{ id: 'pune', fields: ['formattedAddress', 'location', 'viewport'], fromPrediction: true }])
    expect(callback).toHaveBeenCalledWith(
      { formatted_address: 'Address of pune', geometry: { location: expect.anything(), viewport: { south: 1 } } },
      'OK',
    )
    await act(() => result.current.getPlacePredictions({ input: 'pun' }))
    await wait(10)
    expect(fake.requests[1].sessionToken).not.toBe(fake.requests[0].sessionToken)
    // a place that wasn't suggested is looked up on its own
    await act(() => result.current.placesService.getDetails({ placeId: 'elsewhere' }, callback))
    await wait(10)
    expect(fake.fetchFieldsCalls[1]).toEqual({
      id: 'elsewhere',
      fields: ['id', 'formattedAddress', 'location', 'addressComponents', 'viewport'],
      fromPrediction: false,
    })
    fake.failDetails = true
    await act(() => result.current.placesService.getDetails({ placeId: 'pune' }, callback))
    await wait(10)
    expect(callback).toHaveBeenLastCalledWith(null, 'UNKNOWN_ERROR')
    await unmount()
  })

  it('placesAutocompleteService takes a callback or returns a promise', async () => {
    const { result, unmount } = await renderHook(() => usePlacesAutocompleteService())
    const callback = vi.fn()
    let response: { predictions: unknown[] } | undefined
    await act(async () => {
      response = await result.current.placesAutocompleteService.getPlacePredictions(
        { input: 'pu', componentRestrictions: { country: 'in' } },
        callback,
      )
      await result.current.placesAutocompleteService.getPlacePredictions({ input: 'nothing' }, callback)
    })
    expect(response!.predictions).toHaveLength(2)
    expect(fake.requests[0]).toMatchObject({ includedRegionCodes: ['in'] })
    expect(callback.mock.calls[0][1]).toBe('OK')
    expect(callback.mock.calls[1]).toEqual([null, 'ZERO_RESULTS'])
    await unmount()
  })

  it('refreshSessionToken starts a new session', async () => {
    const { result, unmount } = await renderHook(() => usePlacesAutocompleteService({ debounce: 0 }))
    await act(() => result.current.getPlacePredictions({ input: 'pu' }))
    await wait(10)
    await act(() => result.current.refreshSessionToken())
    await act(() => result.current.getPlacePredictions({ input: 'pun' }))
    await wait(10)
    expect(fake.requests[1].sessionToken).not.toBe(fake.requests[0].sessionToken)
    await sleep(0)
    await unmount()
  })
})
