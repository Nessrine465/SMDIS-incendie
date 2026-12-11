import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { makeGeo } from "../src/geo.js";
import { buildGraph } from "../src/roads.js";
import { CoverageModel } from "../src/coverage.js";
import { DETECTION, detectionFor } from "../src/detection.js";
import { compareScenarios } from "../src/compare.js";

const tiny = { meta: { nx: 4, ny: 1 } };
const spread = (arrival) => ({ arrival });

test("detection : sans prevision, signalement immediat", () => {
  assert.deepEqual(detectionFor(null, new Uint8Array(4), tiny), { afterS: 0, by: "signalement" });
});

test("detection : premiere cellule en feu couverte + delai d'alerte", () => {
  const arr = spread([0, 10, 30, -1]);
  const d = DETECTION.alertDelayMin;
  assert.deepEqual(detectionFor(arr, [4, 5, 6, 7], tiny), { afterS: (10 + d) * 60, by: "zone accessible ≤ 20 min" });
  assert.deepEqual(detectionFor(arr, [6, 5, 4, 4], tiny), { afterS: d * 60, by: "zone en vue" });
  // une cellule couverte mais jamais atteinte ne compte pas
  assert.equal(detectionFor(arr, [4, 4, 4, 7], tiny).by, "appel du public");
});

test("detection : appel du public au plus tard", () => {
  const late = DETECTION.publicCallMin * 60;
  assert.deepEqual(detectionFor(spread([0, 500, -1, -1]), [4, 6, 0, 0], tiny), { afterS: late, by: "appel du public" });
  assert.equal(detectionFor(spread([0, DETECTION.publicCallMin - 1, -1, -1]), [4, 6, 0, 0], tiny).afterS, late);
  assert.throws(() => detectionFor(spread([0]), [4], tiny));
});

// ---- comparaison sur le monde reel, avec un feu synthetique (pas besoin du serveur) ----
const world = JSON.parse(readFileSync(new URL("../public/data/world.json", import.meta.url)));
const geo = makeGeo(world.meta);
const graph = buildGraph(world.roads, geo);
const model = new CoverageModel(world, geo, graph);
const before = model.baseline();
const plan = await model.plan();

/** Feu circulaire : front a `mPerMin` autour de la cellule d'allumage. */
function disc(i0, mPerMin = 3) {
  const { nx, ny } = geo, r0 = Math.floor(i0 / nx), c0 = i0 % nx;
  const arrival = new Array(nx * ny).fill(-1);
  for (let r = 0; r < ny; r++) for (let c = 0; c < nx; c++) {
    const min = Math.ceil((Math.hypot(r - r0, c - c0) * geo.cell) / mPerMin);
    if (min <= 480 && world.fuel[r * nx + c] > 0) arrival[r * nx + c] = min;
  }
  return { nx, ny, step_min: 5, arrival, areas_ha: { 30: 3, 60: 10, 120: 40, 240: 160 }, fuel_burn_min: [0, 60, 90, 120, 120, 120, 120, 120] };
}

/** Cellule non couverte aujourd'hui mais couverte avec le plan. */
function gained() {
  for (let i = 0; i < before.cells.length; i++) if (before.cells[i] === 4 && plan.after.cells[i] > 4) return i;
  throw new Error("aucune cellule gagnee");
}

test("comparaison : decouverte plus tot, resultats complets, prevision intacte, < 1,5 s", (t) => {
  const i = gained();
  const [x, y] = geo.cellToXY(Math.floor(i / geo.nx), i % geo.nx);
  const [lon, lat] = geo.xyToLonLat(x, y);
  const s = disc(i), copy = JSON.stringify(s);
  const t0 = performance.now();
  const out = compareScenarios({ world, geo, graph, lon, lat, params: { wind_kmh: 10, wind_dir_deg: 90, moisture: 0.08 }, spread: s, before, plan });
  const ms = performance.now() - t0;
  t.diagnostic(`${ms.toFixed(0)} ms ; ${JSON.stringify(out)}`);
  assert.equal(JSON.stringify(s), copy, "spread modifie");
  assert.ok(out.avec.detectMin < out.sans.detectMin);
  for (const r of [out.sans, out.avec]) {
    assert.deepEqual(Object.keys(r).sort(), ["arriveMin", "areaHa", "by", "containMin", "detectMin", "nUnits", "outMin"].sort());
    assert.ok(r.areaHa > 0 && r.nUnits > 0);
    assert.ok(r.arriveMin == null || r.arriveMin >= r.detectMin);
    assert.ok(r.containMin == null || r.containMin >= r.arriveMin);
    assert.ok(r.outMin == null || r.outMin >= r.containMin);
  }
  assert.ok(ms < 1500, `${ms} ms`);
});
