// Text, status line and the aircraft card.

const lang = navigator.language?.startsWith('de') ? 'de' : 'en';

const TEXT = {
  de: {
    subtitle: 'Hamburg Airport, klein und live',
    loading: 'Lade …',
    data: 'Daten',
    idea: 'Idee',
    disclaimer: 'Kein Angebot des Hamburg Airport. Nicht zur Navigation.',
    status: (s) => `${s.total} Flugzeuge, ${s.ground} am Boden · ${s.source}`,
    feedError: 'Live-Daten gerade nicht erreichbar',
    modelError: 'Modell konnte nicht geladen werden',
    altitude: 'Höhe',
    ground: 'am Boden',
    speed: 'Geschw.',
    vs: 'Steigrate',
    heading: 'Kurs',
    reg: 'Kennzeichen',
    type: 'Typ',
    squawk: 'Squawk',
    route: 'Route',
    operator: 'Halter',
    routeNote: 'Route laut adsbdb, kann veraltet sein.',
    unknown: 'Unbekannt',
  },
  en: {
    subtitle: 'Hamburg Airport, tiny and live',
    loading: 'Loading …',
    data: 'Data',
    idea: 'Idea',
    disclaimer: 'Not affiliated with Hamburg Airport. Not for navigation.',
    status: (s) => `${s.total} aircraft, ${s.ground} on ground · ${s.source}`,
    feedError: 'Live data unavailable right now',
    modelError: 'Could not load the model',
    altitude: 'Altitude',
    ground: 'on ground',
    speed: 'Speed',
    vs: 'Vertical',
    heading: 'Track',
    reg: 'Registration',
    type: 'Type',
    squawk: 'Squawk',
    route: 'Route',
    operator: 'Operator',
    routeNote: 'Route from adsbdb, may be outdated.',
    unknown: 'Unknown',
  },
};

export const t = TEXT[lang];

export function applyTranslations() {
  document.documentElement.lang = lang;
  for (const el of document.querySelectorAll('[data-i18n]')) {
    const v = t[el.dataset.i18n];
    if (typeof v === 'string') el.textContent = v;
  }
}

const statusEl = document.getElementById('status');
export function setStatus(s) {
  if (s.error) statusEl.textContent = t.feedError;
  else if (s.message) statusEl.textContent = s.message;
  else statusEl.textContent = t.status(s);
}

// adsbdb lookups (CORS-enabled), cached per session.
const lookups = new Map();
function lookup(path) {
  if (!lookups.has(path)) {
    lookups.set(
      path,
      fetch(`https://api.adsbdb.com/v0/${path}`)
        .then((r) => (r.ok ? r.json() : null))
        .then((j) => j?.response ?? null)
        .catch(() => null),
    );
  }
  return lookups.get(path);
}

const card = document.getElementById('card');
const els = {
  title: document.getElementById('card-title'),
  sub: document.getElementById('card-sub'),
  data: document.getElementById('card-data'),
  note: document.getElementById('card-note'),
};

let current = null;
let extra = {};

const fmt = (n, unit, digits = 0) => `${Number(n).toLocaleString(lang, { maximumFractionDigits: digits })} ${unit}`;

function render() {
  if (!current) return;
  const a = current.data;
  els.title.textContent = a.flight || a.reg || a.hex.toUpperCase();
  els.sub.textContent = [extra.airline, a.desc || a.type].filter(Boolean).join(' · ') || t.unknown;
  const rows = [
    [t.route, extra.route],
    [t.reg, a.reg],
    [t.type, a.type],
    [t.operator, extra.owner],
    [t.altitude, a.ground ? t.ground : a.alt != null ? fmt(a.alt, 'ft') : null],
    [t.speed, fmt(a.gs, 'kt')],
    [t.vs, a.ground || !a.rate ? null : fmt(a.rate, 'ft/min')],
    [t.heading, fmt(a.track, '°')],
    [t.squawk, a.squawk],
  ].filter(([, v]) => v);
  els.data.replaceChildren(
    ...rows.flatMap(([k, v]) => {
      const dt = document.createElement('dt');
      dt.textContent = k;
      const dd = document.createElement('dd');
      dd.textContent = v;
      return [dt, dd];
    }),
  );
  els.note.textContent = extra.route ? t.routeNote : '';
}

export function showCard(plane) {
  current?.setSelected(false);
  current = plane;
  extra = {};
  if (!plane) {
    card.hidden = true;
    return;
  }
  plane.setSelected(true);
  card.hidden = false;
  render();

  const a = plane.data;
  lookup(`aircraft/${a.hex}`).then((r) => {
    if (current !== plane || !r?.aircraft) return;
    extra.owner = r.aircraft.registered_owner;
    render();
  });
  if (a.flight) {
    lookup(`callsign/${encodeURIComponent(a.flight)}`).then((r) => {
      const fr = r?.flightroute;
      if (current !== plane || !fr) return;
      const ap = (x) => (x ? `${x.municipality || x.name} (${x.iata_code || x.icao_code})` : '?');
      extra.route = `${ap(fr.origin)} → ${ap(fr.destination)}`;
      extra.airline = fr.airline?.name;
      render();
    });
  }
}

export function refreshCard(planes) {
  if (!current) return;
  if (!planes.has(current.hex)) showCard(null);
  else render();
}

document.getElementById('card-close').addEventListener('click', () => showCard(null));
