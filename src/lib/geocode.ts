/**
 * Turns a city name ("Toronto", "the Bay Area") into coordinates with OpenStreetMap's Nominatim
 * search. Its usage policy allows one request a second from an app that names itself and keeps its
 * results, so requests queue up here and every answer is kept for as long as the server runs. Only
 * the city name is sent, and only after it looks like a place name, never anything else.
 */

export interface Point {
  lat: number;
  lng: number;
}

const ENDPOINT = "https://nominatim.openstreetmap.org/search";
// Nominatim asks for a User-Agent that identifies the app, not a generic one
const USER_AGENT = "Cocoa website (https://github.com/hackclub/cocoa)";
const MIN_GAP_MS = 1100;
const TIMEOUT_MS = 10_000;
// A lookup that fails (network, timeout, a bad response) is retried no sooner than this
const RETRY_AFTER_MS = 10 * 60_000;
// After this many failures in a row, stop all lookups for a while rather than hammer a dead service
const CIRCUIT_FAILS = 5;
const CIRCUIT_PAUSE_MS = 10 * 60_000;

// Cocoa only runs in the US and Canada, which also keeps "London" and "Victoria" on this continent
const COUNTRY_CODES = "us,ca";
// Rough bounding box of the US and Canada; a match outside it is a wrong hit and is dropped
const inRange = (lat: number, lng: number) =>
  Number.isFinite(lat) && Number.isFinite(lng) && lat >= 18 && lat <= 84 && lng >= -172 && lng <= -52;

// A place name is up to 60 letters, spaces and ` . , ' - / ( ) & `, and never a digit. Anything
// else (an address, a phone number, an email, a URL) is treated as not findable, so it isn't sent
const VALID_PLACE = /^\p{L}[\p{L} .,'/()&-]{0,59}$/u;
const isValidPlace = (place: string) => VALID_PLACE.test(place);

// Definitive answers (a found point, or null for "no such place" / "not a place name"), kept for
// the life of the server. Transient failures live in `retryAfter` instead, so they're tried again.
const results = new Map<string, Point | null>();
const retryAfter = new Map<string, number>();
const pending = new Map<string, Promise<Point | null>>();
let nextSlot = 0;
let failsInARow = 0;
let circuitOpenUntil = 0;

export const placeKey = (place: string) => place.trim().replace(/\s+/g, " ").toLowerCase();

/**
 * The coordinates already known for a place, without asking Nominatim: a point, `null` when there
 * are none (unknown place, or a recent failure still in its wait), or `undefined` when it should
 * be looked up.
 */
export function cachedPoint(place: string): Point | null | undefined {
  const key = placeKey(place);
  if (results.has(key)) return results.get(key);
  const until = retryAfter.get(key);
  if (until !== undefined) return Date.now() < until ? null : undefined;
  return undefined;
}

export function geocode(place: string): Promise<Point | null> {
  const key = placeKey(place);
  if (results.has(key)) return Promise.resolve(results.get(key)!);
  const inProgress = pending.get(key);
  if (inProgress) return inProgress;

  // Never send something that isn't a place name; remember it so it isn't checked again
  if (!isValidPlace(place.trim())) {
    results.set(key, null);
    return Promise.resolve(null);
  }

  const lookup = (async (): Promise<Point | null> => {
    // While the service looks dead, don't even try; the place stays retryable for later
    if (Date.now() < circuitOpenUntil) {
      retryAfter.set(key, circuitOpenUntil);
      return null;
    }

    // Reserve the next free slot before waiting, so concurrent lookups queue up in order
    const wait = Math.max(0, nextSlot - Date.now());
    nextSlot = Date.now() + wait + MIN_GAP_MS;
    await new Promise((resolve) => setTimeout(resolve, wait));

    const query = new URLSearchParams({
      q: place.trim(),
      format: "jsonv2",
      limit: "1",
      countrycodes: COUNTRY_CODES,
    });
    try {
      const response = await fetch(`${ENDPOINT}?${query}`, {
        headers: { "User-Agent": USER_AGENT },
        signal: AbortSignal.timeout(TIMEOUT_MS),
      });
      if (!response.ok) throw new Error(`Nominatim search failed (${response.status})`);

      const [match] = (await response.json()) as { lat: string; lon: string }[];
      failsInARow = 0;
      const lat = match ? Number(match.lat) : NaN;
      const lng = match ? Number(match.lon) : NaN;
      // A valid "no match" and an out-of-area hit are both settled as "no pin here", for good
      const point = match && inRange(lat, lng) ? { lat, lng } : null;
      retryAfter.delete(key);
      results.set(key, point);
      return point;
    } catch (error) {
      // A failure isn't settled: wait, then let it be tried again (and trip the breaker if they pile up)
      if (++failsInARow >= CIRCUIT_FAILS) circuitOpenUntil = Date.now() + CIRCUIT_PAUSE_MS;
      retryAfter.set(key, Date.now() + RETRY_AFTER_MS);
      throw error;
    }
  })();

  pending.set(key, lookup);
  lookup.finally(() => pending.delete(key)).catch(() => {});
  return lookup;
}
