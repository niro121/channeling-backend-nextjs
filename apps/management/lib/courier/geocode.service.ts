import 'server-only';

export type GeocodeHit = {
  lat: number;
  lng: number;
  displayName: string;
};

type GoogleGeocodeResponse = {
  status: string;
  error_message?: string;
  results?: Array<{
    formatted_address?: string;
    geometry?: { location?: { lat?: number; lng?: number } };
  }>;
};

/**
 * Forward-geocode via Google Geocoding API (GOOGLE_MAPS_API_KEY).
 * Biased to Sri Lanka. Call from a server action only — never expose the key to the client.
 */
export async function geocodeAddress(address: string): Promise<GeocodeHit | null> {
  const q = address.trim();
  if (q.length < 3) return null;

  const apiKey = process.env.GOOGLE_MAPS_API_KEY?.trim();
  if (!apiKey) {
    throw new Error('GOOGLE_MAPS_API_KEY is not set in the management app env.');
  }

  const url = new URL('https://maps.googleapis.com/maps/api/geocode/json');
  url.searchParams.set('address', q);
  url.searchParams.set('key', apiKey);
  url.searchParams.set('region', 'lk');
  url.searchParams.set('components', 'country:LK');

  const res = await fetch(url.toString(), {
    headers: { Accept: 'application/json' },
    next: { revalidate: 0 }
  });

  if (!res.ok) {
    throw new Error('Geocoding service is unavailable. Try again in a moment.');
  }

  const data = (await res.json()) as GoogleGeocodeResponse;

  if (data.status === 'ZERO_RESULTS') return null;

  if (data.status === 'REQUEST_DENIED' || data.status === 'INVALID_REQUEST') {
    throw new Error(
      data.error_message?.trim() ||
        'Google Geocoding rejected the request. Check GOOGLE_MAPS_API_KEY and that Geocoding API is enabled.'
    );
  }

  if (data.status === 'OVER_QUERY_LIMIT' || data.status === 'UNKNOWN_ERROR') {
    throw new Error(
      data.error_message?.trim() || 'Geocoding is temporarily unavailable. Try again shortly.'
    );
  }

  if (data.status !== 'OK' || !data.results?.length) {
    throw new Error(
      data.error_message?.trim() || `Geocoding failed (${data.status || 'unknown'}).`
    );
  }

  const first = data.results[0];
  const lat = first.geometry?.location?.lat;
  const lng = first.geometry?.location?.lng;
  if (typeof lat !== 'number' || typeof lng !== 'number' || !Number.isFinite(lat) || !Number.isFinite(lng)) {
    return null;
  }

  return {
    lat,
    lng,
    displayName: first.formatted_address?.trim() || q
  };
}
