import { test } from "node:test";
import assert from "node:assert/strict";
import { SUPPRESSION, fireSize, stepSuppression } from "../src/suppression.js";

const NX = 101, NY = 101, MID = 50;
const world = (fuel = 2) => ({ meta: { cell_m: 200 }, fuel: new Array(NX * NY).fill(fuel) });
const BURN = [0, 20, 60, 90, 90];

/** Feu synthetique : les cellules les plus proches du centre brulent d'abord. */
function spreadOf(cellsAt0, cellsPerMin = 0, untilMin = 480) {
  const order = [];
  for (let r = 0; r < NY; r++) for (let c = 0; c < NX; c++) order.push([Math.max(Math.abs(r - MID), Math.abs(c - MID)), Math.hypot(r - MID, c - MID), r * NX + c]);
  order.sort((a, b) => a[0] - b[0] || a[1] - b[1] || a[2] - b[2]);
  const arrival = new Array(NX * NY).fill(-1);
  const total = Math.min(order.length, cellsAt0 + Math.floor(cellsPerMin * untilMin));
  for (let k = 0; k < total; k++) arrival[order[k][2]] = k < cellsAt0 ? 0 : Math.ceil((k - cellsAt0 + 1) / cellsPerMin);
  return { nx: NX, ny: NY, arrival, areas_ha: { 60: 999, 480: 999 }, fuel_burn_min: [...BURN] };
}

function run(spread, { nCCF = 3, wind = 8, posture = null, fuel = 2, horizonMin = 720, dt = 30 } = {}) {
  const inc = { t0: 0, params: { wind_kmh: wind }, spread }, w = world(fuel), events = {};
  for (let t = dt; t <= horizonMin * 60; t += dt) {
    const e = stepSuppression(inc, { nCCF, posture, t, dt, world: w });
    if (e) { assert.equal(events[e], undefined); events[e] = t / 60; }
    if (e === "extinguished") break;
  }
  return { inc, containMin: events.contained ?? null, outMin: events.extinguished ?? null };
}

test("fireSize : surface et perimetre", () => {
  const s = spreadOf(1, 1 / 10);
  const one = fireSize(s, 0), k = SUPPRESSION.perimeterSmoothing;
  assert.deepEqual(one, { areaHa: 4, perimeterM: 800 * k });
  assert.deepEqual(fireSize(s, 10), { areaHa: 8, perimeterM: 1200 * k });
  assert.deepEqual(fireSize(spreadOf(25), 0), { areaHa: 100, perimeterM: 4000 * k });
  assert.deepEqual(fireSize(s, -1), { areaHa: 0, perimeterM: 0 });
  assert.deepEqual(fireSize(null, 10), { areaHa: 0, perimeterM: 0 });
});

test("calibrage : petit feu eteint en 30 a 60 min avec 3 CCF par vent faible", () => {
  for (const cells of [1, 2]) {
    const { containMin, outMin } = run(spreadOf(cells));
    assert.ok(containMin < outMin, `${containMin} ${outMin}`);
    assert.ok(outMin >= 28 && outMin <= 60, `${cells * 4} ha : ${outMin} min`);
  }
});

test("calibrage : environ 100 ha demande plusieurs heures", () => {
  const { outMin } = run(spreadOf(25));
  assert.ok(outMin >= 180 && outMin <= 420, `${outMin}`);
});

test("calibrage : grand feu par vent fort non maitrise avec 3 CCF", () => {
  const { inc, containMin } = run(spreadOf(100, 1), { wind: 50 });
  assert.equal(containMin, null);
  assert.ok(inc.fight.progress > 0 && inc.fight.progress < 0.7);
  assert.ok(inc.fight.delayMin > 0 && inc.spread !== inc.forecast); // freine, pas arrete
});

test("plus de CCF et moins de vent accelerent ; repli et aucun engin ne font rien", () => {
  const base = run(spreadOf(2)).outMin;
  assert.ok(run(spreadOf(2), { nCCF: 6 }).outMin < base);
  assert.ok(run(spreadOf(2), { wind: 40 }).outMin > base);
  assert.ok(run(spreadOf(2), { fuel: 1 }).outMin < base);
  for (const o of [{ posture: "repli" }, { nCCF: 0 }]) {
    const r = run(spreadOf(2), o);
    assert.equal(r.containMin, null);
    assert.equal(r.inc.fight.builtM, 0);
  }
});

test("maitrise puis extinction : copies, prevision conservee, original intact", () => {
  const original = spreadOf(1, 1 / 20), before = original.arrival.slice();
  const inc = { t0: 600, params: { wind_kmh: 5 }, spread: original }, w = world();
  let t = 600, e = null;
  while (e !== "contained") e = stepSuppression(inc, { nCCF: 4, t: (t += 30), dt: 30, world: w });
  const min = (t - inc.t0) / 60;
  assert.equal(inc.fight.containedAt, t);
  assert.equal(inc.fight.progress, 1);
  assert.equal(inc.forecast, original);
  assert.ok(inc.spread.arrival.every((a) => a <= min));
  assert.deepEqual(fireSize(inc.spread, 480), fireSize(original, min));
  assert.ok(inc.spread.areas_ha[480] <= fireSize(original, min).areaHa);
  const contained = inc.spread.arrival;
  while (e !== "extinguished") e = stepSuppression(inc, { nCCF: 4, t: (t += 30), dt: 30, world: w });
  assert.equal(inc.fight.extinguishedAt, t);
  assert.equal(inc.fight.mopUpS, 0);
  assert.notEqual(inc.spread.arrival, contained);
  assert.ok(inc.spread.fuel_burn_min.every((v) => v === 0));
  assert.deepEqual(original.fuel_burn_min, BURN);
  assert.deepEqual(original.arrival, before);
  assert.equal(stepSuppression(inc, { nCCF: 4, t: t + 30, dt: 30, world: w }), null);
});

test("sans prevision : le feu reste maitrisable", () => {
  const { inc, outMin } = run(null);
  assert.ok(outMin > 0 && outMin <= 60);
  assert.equal(inc.spread, null);
});

test("effet progressif : une ligne partielle ralentit le feu, sans modifier la prevision", () => {
  const original = spreadOf(10, 1), before = original.arrival.slice(), areas = { ...original.areas_ha };
  const inc = { t0: 0, params: { wind_kmh: 30 }, spread: original }, w = world();
  let last = 0;
  for (let t = 30; t <= 3600; t += 30) {
    stepSuppression(inc, { nCCF: 3, t, dt: 30, world: w });
    const now = fireSize(inc.spread, t / 60).areaHa;
    assert.ok(now >= last, "la surface brulee ne recule jamais");
    last = now;
  }
  assert.equal(inc.fight.containedAt, null);
  assert.ok(inc.fight.progress > 0 && inc.fight.delayMin > 0);
  assert.equal(inc.forecast, original);
  assert.ok(last < fireSize(original, 60).areaHa, `${last}`);
  assert.deepEqual(original.arrival, before);
  assert.deepEqual(original.areas_ha, areas);
});

test("arrivee precoce : feu tenu petit ; arrivee tardive : bien plus grand ; vent fort : il s'echappe", () => {
  const w = world(), play = (fromMin, wind = 10) => {
    const inc = { t0: 0, params: { wind_kmh: wind }, spread: spreadOf(1, 0.5) };
    for (let t = fromMin * 60 + 30; t <= 480 * 60 && !inc.fight?.containedAt; t += 30) stepSuppression(inc, { nCCF: 6, t, dt: 30, world: w });
    return { inc, ha: fireSize(inc.spread, 480).areaHa };
  };
  const early = play(10), late = play(180), windy = play(60, 60);
  assert.ok(early.inc.fight.containedAt !== null && early.ha <= 100, `${early.ha}`);
  assert.ok(late.ha > 3 * early.ha, `${late.ha}`);
  assert.equal(windy.inc.fight.containedAt, null);
});
