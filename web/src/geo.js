// Conversions lon/lat <-> metres locaux <-> grille. Miroir de sim/firesim/geo.py :
// les deux doivent rester identiques. Grille : ligne 0 = nord, colonne 0 = ouest.
const R = 6371008.8;
const rad = (d) => (d * Math.PI) / 180;
const deg = (r) => (r * 180) / Math.PI;

export function makeGeo(meta) {
  const [lonMin, latMin, lonMax, latMax] = meta.bbox;
  const { nx, ny, cell_m: cell } = meta;
  const lon0 = (lonMin + lonMax) / 2;
  const lat0 = (latMin + latMax) / 2;
  const kx = R * Math.cos(rad(lat0));
  return {
    nx, ny, cell, lon0, lat0,
    lonLatToXY: (lon, lat) => [rad(lon - lon0) * kx, rad(lat - lat0) * R], // est, nord (m)
    xyToLonLat: (x, y) => [lon0 + deg(x / kx), lat0 + deg(y / R)],
    xyToCell: (x, y) => [ny / 2 - y / cell - 0.5, nx / 2 + x / cell - 0.5],
    cellToXY: (r, c) => [(c + 0.5 - nx / 2) * cell, (ny / 2 - r - 0.5) * cell],
  };
}

export function haversine(lon1, lat1, lon2, lat2) {
  const dLat = rad(lat2 - lat1), dLon = rad(lon2 - lon1);
  const a = Math.sin(dLat / 2) ** 2 + Math.cos(rad(lat1)) * Math.cos(rad(lat2)) * Math.sin(dLon / 2) ** 2;
  return 2 * R * Math.asin(Math.sqrt(a));
}
