import { defineConfig } from 'vite';
import { fetchAircraft } from './server/aircraft.js';

// Serves /api/aircraft during `vite dev` / `vite preview`, mirroring the
// Cloudflare Pages Function, with a 2 s in-memory cache.
function aircraftApi() {
  let cached = null;
  let cachedAt = 0;
  let pending = null;

  const handler = async (req, res, next) => {
    if (!req.url.startsWith('/api/aircraft')) return next();
    try {
      if (!cached || Date.now() - cachedAt > 2000) {
        pending ??= fetchAircraft().finally(() => (pending = null));
        cached = JSON.stringify(await pending);
        cachedAt = Date.now();
      }
      res.setHeader('content-type', 'application/json');
      res.end(cached);
    } catch (err) {
      res.statusCode = 502;
      res.setHeader('content-type', 'application/json');
      res.end(JSON.stringify({ error: err.message }));
    }
  };

  return {
    name: 'aircraft-api',
    configureServer(server) {
      server.middlewares.use(handler);
    },
    configurePreviewServer(server) {
      server.middlewares.use(handler);
    },
  };
}

export default defineConfig({
  plugins: [aircraftApi()],
});
