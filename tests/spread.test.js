import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { makeGeo } from "../src/geo.js";
import { simulateSpread } from "../src/spread.js";

const world = JSON.parse(readFileSync(new URL("../public/data/world.json", import.meta.url)));
const geo = makeGeo(world.meta);
const at = { lon: 8.825, lat: 41.631, wind_kmh: 20, wind_dir_deg: 90, moisture: 0.08, horizon_min: 480, seed: 3 };
const cells = (s) => s.arrival.filter((a) => a >= 0).length;

test("propagation : reproductible, et le vent agrandit le feu", () => {
  assert.deepEqual(simulateSpread(world, geo, at).arrival, simulateSpread(world, geo, at).arrival);
  assert.ok(cells(simulateSpread(world, geo, { ...at, wind_kmh: 45 })) > cells(simulateSpread(world, geo, { ...at, wind_kmh: 0 })));
});

test("propagation : un depart non combustible reste sur sa cellule", () => {
  assert.equal(cells(simulateSpread(world, geo, { ...at, lon: 8.75, lat: 42.05 })), 1);
});
