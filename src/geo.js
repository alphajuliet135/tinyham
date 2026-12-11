// Local metric projection centred on the HAM aerodrome reference point.
// Scene axes: +x = east, +y = up, -z = north. Units: metres.

export const REF = { lat: 53.6304, lon: 9.9882 };
export const FIELD_ELEVATION_FT = 53;

const M_PER_DEG_LAT = 110574;
const M_PER_DEG_LON = 111320 * Math.cos((REF.lat * Math.PI) / 180);

export function project(lat, lon) {
  return [(lon - REF.lon) * M_PER_DEG_LON, -(lat - REF.lat) * M_PER_DEG_LAT];
}

export const FT = 0.3048;
export const KT = 0.514444;
