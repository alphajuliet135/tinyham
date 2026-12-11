// Fetches live ADS-B traffic around HAM from public feeds and normalises it.
// Runs on Cloudflare Pages Functions and in the Vite dev server (Node).
// The feeds send no CORS headers, so browsers must go through this proxy.

const LAT = 53.6304;
const LON = 9.9882;
const RADIUS_NM = 14;

const FEEDS = [
  { name: 'adsb.lol', url: `https://api.adsb.lol/v2/lat/${LAT}/lon/${LON}/dist/${RADIUS_NM}` },
  { name: 'adsb.fi', url: `https://opendata.adsb.fi/api/v2/lat/${LAT}/lon/${LON}/dist/${RADIUS_NM}` },
];

function normalise(a) {
  const ground = a.alt_baro === 'ground';
  let flight = (a.flight || '').trim();
  if (/^@+$/.test(flight)) flight = '';
  return {
    hex: a.hex,
    flight,
    reg: a.r || '',
    type: a.t || '',
    desc: a.desc || '',
    cat: a.category || '',
    lat: a.lat,
    lon: a.lon,
    ground,
    alt: ground ? 0 : typeof a.alt_baro === 'number' ? a.alt_baro : a.alt_geom ?? null,
    gs: a.gs ?? 0,
    track: a.track ?? a.true_heading ?? a.mag_heading ?? 0,
    rate: a.baro_rate ?? a.geom_rate ?? 0,
    squawk: a.squawk || '',
    seen: a.seen_pos ?? a.seen ?? 0,
  };
}

export async function fetchAircraft() {
  const errors = [];
  for (const feed of FEEDS) {
    try {
      const res = await fetch(feed.url, {
        headers: { 'user-agent': 'tinyham/0.1 (non-commercial airport model)' },
        signal: AbortSignal.timeout(5000),
      });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const json = await res.json();
      const list = json.ac || json.aircraft || [];
      return {
        now: Date.now() / 1000,
        source: feed.name,
        aircraft: list.filter((a) => a.lat != null && a.lon != null).map(normalise),
      };
    } catch (err) {
      errors.push(`${feed.name}: ${err.message}`);
    }
  }
  throw new Error(`All feeds failed (${errors.join('; ')})`);
}
