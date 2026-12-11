// Portage JavaScript de sim/firesim/spread.py + fuel.py (automate cellulaire probabiliste a 8 voisins),
// pour l'hebergement sans serveur Python. Memes equations et coefficients, tirages aleatoires differents.
// Toute modification du modele Python doit etre reportee ici.
import { rng } from "./sim.js";

export const FUEL_TABLES = {
  ros0: [0, 9.4, 4.0, 1.35, 4.0],      // m/min, valeurs NON VERIFIEES (fuel.py)
  burnMin: [0, 20, 60, 90, 90],
  moistExt: [0, 0.3, 0.3, 0.3, 0.28],
};
const K_WIND = 0.034, K_SLOPE = 3.5, MAX_FACTOR = 12, DT = 5;
const DIRS = [[-1, -1], [-1, 0], [-1, 1], [0, -1], [0, 1], [1, -1], [1, 0], [1, 1]];

export function simulateSpread(world, geo, { lon, lat, wind_kmh = 15, wind_dir_deg = 90, moisture = 0.08, horizon_min = 480, seed = 0 }) {
  const { nx, ny } = world.meta, cell = world.meta.cell_m;
  const [rf, cf] = geo.xyToCell(...geo.lonLatToXY(lon, lat));
  const r0 = Math.round(rf), c0 = Math.round(cf);
  if (!(r0 >= 0 && r0 < ny && c0 >= 0 && c0 < nx)) throw new Error("point hors de l'emprise");
  const { fuel, heightmap: h } = world, { ros0, burnMin, moistExt } = FUEL_TABLES;
  const wd = (wind_dir_deg * Math.PI) / 180, we = Math.sin(wd), wn = Math.cos(wd);
  const dirs = DIRS.map(([dr, dc]) => {
    const u = Math.hypot(dr, dc);
    return { dr, dc, dist: cell * u, wind: Math.exp(K_WIND * wind_kmh * ((we * dc - wn * dr) / u)) };
  });

  const arrival = new Float32Array(nx * ny).fill(-1);
  const rand = rng(seed);
  const start = r0 * nx + c0;
  arrival[start] = 0;
  let burning = burnMin[fuel[start]] > 0 ? [start] : [];   // un depart non combustible ne se propage pas
  const steps = Math.ceil(horizon_min / DT);
  const survive = new Map();   // cellule non brulee -> probabilite de ne pas s'enflammer ce pas-ci

  for (let step = 0; step < steps && burning.length; step++) {
    const t = step * DT;
    survive.clear();
    for (const i of burning) {
      const r = Math.floor(i / nx), c = i % nx;
      for (const { dr, dc, dist, wind } of dirs) {
        const rr = r + dr, cc = c + dc;
        if (rr < 0 || rr >= ny || cc < 0 || cc >= nx) continue;
        const j = rr * nx + cc, f = fuel[j];
        if (arrival[j] >= 0 || !(ros0[f] > 0)) continue;
        const damp = Math.min(1, Math.max(0, 1 - moisture / moistExt[f]));
        const factor = Math.min(MAX_FACTOR, wind * Math.exp((K_SLOPE * (h[j] - h[i])) / dist));
        const p = 1 - Math.exp((-ros0[f] * damp * factor * DT) / dist);
        survive.set(j, (survive.get(j) ?? 1) * (1 - p));
      }
    }
    // les cellules eteintes sortent du front 
    burning = burning.filter((i) => t + DT < arrival[i] + burnMin[fuel[i]]);
    for (const [j, s] of survive) {
      if (rand() < 1 - s) { arrival[j] = t + DT; burning.push(j); }
    }
  }

  const out = Array.from(arrival, (a) => (a < 0 ? -1 : Math.ceil(a)));
  const areas_ha = {};
  for (const t of [30, 60, 120, 240]) {
    if (t <= horizon_min) areas_ha[t] = Math.round((out.reduce((n, a) => n + (a >= 0 && a <= t), 0) * cell * cell) / 1000) / 10;
  }
  return {
    nx, ny, step_min: DT, ignition: [r0, c0], arrival: out, areas_ha, fuel_burn_min: [...burnMin],
    model_note: "Modèle de propagation non calibré (valeurs de combustible non vérifiées).",
  };
}
