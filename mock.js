// Sample data for ?mock mode: fake places scattered inside the visible map.
// No Places API calls are made in this mode.

const NAMES = ["Harbor", "Old Town", "Sunset", "Corner", "Plaza", "Garden", "Riverside",
  "Market", "Hilltop", "Lighthouse", "Station", "Central", "Beach", "Park", "Bridge"];

export async function mockSearch(query, bounds) {
  await new Promise((r) => setTimeout(r, 300)); // feel like a network call
  if (/^zzz/i.test(query)) return []; // type "zzz" to see the empty state
  if (/^error/i.test(query)) throw new Error("Mock failure"); // and "error" for the error state

  const seed = [...query].reduce((s, c) => s + c.charCodeAt(0), 0);
  const rand = mulberry32(seed);
  const label = query.replace(/\b\w/g, (c) => c.toUpperCase());

  return Array.from({ length: 20 }, (_, i) => ({
    id: `mock-${seed}-${i}`,
    displayName: `${NAMES[i % NAMES.length]} ${label}`,
    location: {
      lat: bounds.south + rand() * (bounds.north - bounds.south),
      lng: bounds.west + rand() * (bounds.east - bounds.west),
    },
    rating: i === 7 ? undefined : Math.round((3.5 + rand() * 1.5) * 10) / 10,
    userRatingCount: i === 7 ? undefined : Math.floor(rand() ** 2 * 20000),
    formattedAddress: `${Math.floor(rand() * 200) + 1} Sample Street`,
    googleMapsURI: "",
  }));
}

function mulberry32(a) {
  return () => {
    a |= 0; a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
