// Written against react-google-autocomplete's API; only the import changed.
// The component loads the Maps script itself from the apiKey prop.
import { StrictMode, useState } from 'react'
import { createRoot } from 'react-dom/client'
import Autocomplete, { usePlacesAutocompleteService } from 'google-places-autocomplete-hook/react-google-autocomplete'

const apiKey = import.meta.env.VITE_GOOGLE_MAPS_KEY

function Widget() {
  const [place, setPlace] = useState(null)
  return (
    <section>
      <label htmlFor="city">City (component)</label>
      <Autocomplete
        id="city"
        apiKey={apiKey}
        onPlaceSelected={(p) => setPlace(p)}
        options={{ componentRestrictions: { country: 'in' } }}
        style={{ display: 'block', width: '100%', boxSizing: 'border-box', padding: 8, marginTop: 4 }}
      />
      {place && (
        <p id="widget-result">
          {place.formatted_address} ({place.geometry?.location?.lat()}, {place.geometry?.location?.lng()})
        </p>
      )}
    </section>
  )
}

function Service() {
  const { placesService, placePredictions, getPlacePredictions, isPlacePredictionsLoading } = usePlacesAutocompleteService({ apiKey })
  const [details, setDetails] = useState(null)
  return (
    <section style={{ marginTop: 32 }}>
      <label htmlFor="address">Address (usePlacesAutocompleteService)</label>
      <input
        id="address"
        onChange={(e) => getPlacePredictions({ input: e.target.value })}
        style={{ display: 'block', width: '100%', boxSizing: 'border-box', padding: 8, marginTop: 4 }}
      />
      {isPlacePredictionsLoading && <small>Loading…</small>}
      <ul id="service-list" style={{ listStyle: 'none', margin: 0, padding: 0 }}>
        {placePredictions.map((p) => (
          <li key={p.place_id}>
            <button
              type="button"
              onClick={() => placesService.getDetails({ placeId: p.place_id }, (result, status) => setDetails({ status, result }))}
              style={{ all: 'unset', cursor: 'pointer', padding: 4 }}
            >
              {p.description}
            </button>
          </li>
        ))}
      </ul>
      {details && (
        <p id="service-result">
          {details.status}: {details.result?.formatted_address}
        </p>
      )}
    </section>
  )
}

createRoot(document.getElementById('root')).render(
  <StrictMode>
    <main style={{ maxWidth: 480, margin: '48px auto', fontFamily: 'system-ui, sans-serif' }}>
      <Widget />
      <Service />
    </main>
  </StrictMode>,
)
