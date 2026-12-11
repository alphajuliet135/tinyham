// Cloudflare Pages Function: GET /api/aircraft
// Caches the upstream response for 2 s so all visitors share one feed request.
import { fetchAircraft } from '../../server/aircraft.js';

export async function onRequestGet(ctx) {
  const cache = caches.default;
  const key = new Request(new URL('/api/aircraft', ctx.request.url));
  const hit = await cache.match(key);
  if (hit) return hit;

  try {
    const data = await fetchAircraft();
    const res = new Response(JSON.stringify(data), {
      headers: { 'content-type': 'application/json', 'cache-control': 'public, max-age=2' },
    });
    ctx.waitUntil(cache.put(key, res.clone()));
    return res;
  } catch (err) {
    return new Response(JSON.stringify({ error: err.message }), {
      status: 502,
      headers: { 'content-type': 'application/json' },
    });
  }
}
