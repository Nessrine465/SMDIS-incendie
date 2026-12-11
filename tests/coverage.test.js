import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { makeGeo } from "../src/geo.js";
import { buildGraph } from "../src/roads.js";
import { CoverageModel, COVERAGE } from "../src/coverage.js";

const world = JSON.parse(readFileSync(new URL("../public/data/world.json", import.meta.url)));
const geo = makeGeo(world.meta);
const graph = buildGraph(world.roads, geo);
const t0 = performance.now();
const model = new CoverageModel(world, geo, graph);
const tInit = performance.now() - t0;

const progress = [];
const t1 = performance.now();
const plan = await model.plan({ nRoads: 8, nPatrols: 0, nDrones: 8, droneRadiusKm: 5, onProgress: (p) => progress.push(p) });
const tPlan = performance.now() - t1;

const population = (i) => world.fuel[i] > 0 && world.mask[i] > 0;
const monotone = (before, after) => before.cells.every((v, i) => (v & after.cells[i]) === v);

test("reference : meme population et meme part <= 20 min que sim/firesim/coverage.py", (t) => {
  const base = model.baseline();
  t.diagnostic(`init ${tInit.toFixed(0)} ms ; acces ${base.pctAccess.toFixed(3)} % ; vue ${base.pctView.toFixed(2)} % ; les deux ${base.pctBoth.toFixed(2)} % ; ${base.areaKm2.toFixed(1)} km2`);
  assert.ok(Math.abs(base.pctAccess - 51.06) < 0.05, `acces ${base.pctAccess}`);
  assert.ok(Math.abs(base.areaKm2 - 3739.6) < 0.1);
  for (let i = 0; i < base.cells.length; i++) {
    if (population(i)) assert.ok(base.cells[i] >= 4 && base.cells[i] <= 7);
    else assert.equal(base.cells[i], 0);
  }
});

test("visibilite : la brume reduit la vue sans changer l'acces", () => {
  const clear = model.baseline({ haze: false, stationKm: 0 }), haze = model.baseline({ haze: true, stationKm: 0 });
  assert.ok(haze.pctView < clear.pctView);
  assert.equal(haze.pctAccess, clear.pctAccess);
  const [tx, ty] = geo.lonLatToXY(world.towers[0].lon, world.towers[0].lat);
  clear.cells.forEach((v, i) => {
    if (!v) return;
    const [x, y] = geo.cellToXY(Math.floor(i / geo.nx), i % geo.nx);
    assert.equal(Boolean(v & 2), Math.hypot(x - tx, y - ty) <= COVERAGE.vigieClearKm * 1000);
  });
});

test("plan : ne reduit jamais la couverture et donne des gains coherents", (t) => {
  const { before, after, roads, drones } = plan;
  t.diagnostic(`plan ${tPlan.toFixed(0)} ms ; acces ${before.pctAccess.toFixed(2)} -> ${after.pctAccess.toFixed(2)} ; vue ${before.pctView.toFixed(2)} -> ${after.pctView.toFixed(2)} ; les deux ${before.pctBoth.toFixed(2)} -> ${after.pctBoth.toFixed(2)}`);
  for (const r of roads) t.diagnostic(`route ${r.lengthKm.toFixed(2)} km, +${r.gainKm2.toFixed(2)} km2, pente ${r.meanGradePct.toFixed(1)} %`);
  t.diagnostic(`drones +${drones.map((d) => d.gainKm2.toFixed(1)).join(", ")} km2`);
  assert.equal(roads.length, 8);
  assert.equal(drones.length, 8);
  assert.ok(monotone(before, after));
  assert.ok(after.pctAccess > before.pctAccess && after.pctView > before.pctView && after.pctBoth >= before.pctBoth);
  const sum = (list) => list.reduce((s, r) => s + r.gainKm2, 0);
  assert.ok(Math.abs(sum(roads) - ((after.pctAccess - before.pctAccess) / 100) * after.areaKm2) < 1e-6);
  assert.ok(Math.abs(sum(drones) - ((after.pctView - before.pctView) / 100) * after.areaKm2) < 1e-6);
  assert.ok(tPlan < 8000, `trop lent : ${tPlan} ms`);
  assert.equal(progress.at(-1), 1);
  assert.ok(progress.every((p, i) => p >= 0 && p <= 1 && (i === 0 || p >= progress[i - 1])));
});

test("plan : le calcul de reference n'est pas modifie par un plan", () => {
  assert.deepEqual(model.baseline().cells, plan.before.cells);
});

test("routes : longueur, pente, terre ferme et depart sur le reseau existant", () => {
  const cellAt = (x, y) => {
    const [r, c] = geo.xyToCell(x, y);
    return Math.round(r) * geo.nx + Math.round(c);
  };
  for (const r of plan.roads) {
    const len = Math.hypot(r.b.x - r.a.x, r.b.y - r.a.y);
    assert.ok(Math.abs(len / 1000 - r.lengthKm) < 1e-9);
    assert.ok(r.lengthKm > 0 && r.lengthKm <= COVERAGE.maxRoadKm);
    assert.ok(r.meanGradePct >= 0 && r.meanGradePct <= COVERAGE.maxGradePct);
    assert.ok(r.gainKm2 > 0);
    assert.ok(graph.nodes.some((n) => n.x === r.a.x && n.y === r.a.y));
    for (let s = 0; s <= 1; s += 20 / len) {
      const i = cellAt(r.a.x + (r.b.x - r.a.x) * s, r.a.y + (r.b.y - r.a.y) * s);
      assert.ok(world.heightmap[i] > 0, "trace en mer");
    }
  }
});

test("routes : le gain incremental concorde avec un recalcul complet independant", () => {
  const speed = 0.8 * 55 / 3.6, off = 5 / 3.6, T = COVERAGE.thresholdMin * 60;
  // graphe augmente : chaque route nouvelle est une chaine de points tous les 200 m au plus
  const nodes = graph.nodes.map((n) => ({ x: n.x, y: n.y }));
  const adj = graph.adj.map((l) => l.map((e) => ({ to: e.to, s: e.len / ({ route: 55, secondaire: 44, piste: 20 }[e.cls] / 3.6) })));
  const nodeAt = (p) => graph.nodes.findIndex((n) => n.x === p.x && n.y === p.y);
  const added = [];
  const link = (u, v, s) => { adj[u].push({ to: v, s }); adj[v].push({ to: u, s }); };
  for (const r of plan.roads) {
    const len = r.lengthKm * 1000, n = Math.ceil(len / 200);
    let prev = nodeAt(r.a);
    added.push(prev);
    for (let i = 1; i <= n; i++) {
      let id = i === n ? nodeAt(r.b) : -1;
      if (id < 0) {
        id = nodes.length;
        nodes.push({ x: r.a.x + ((r.b.x - r.a.x) * i) / n, y: r.a.y + ((r.b.y - r.a.y) * i) / n });
        adj.push([]);
      }
      link(prev, id, len / n / speed);
      added.push(id);
      prev = id;
    }
  }
  const time = new Float64Array(nodes.length).fill(Infinity), queue = [];
  for (const s of world.stations) { time[s.node] = 0; queue.push(s.node); }
  for (let q = 0; q < queue.length; q++) {
    const u = queue[q];
    for (const e of adj[u]) if (time[u] + e.s < time[e.to] && time[u] + e.s <= T) { time[e.to] = time[u] + e.s; queue.push(e.to); }
  }
  plan.after.cells.forEach((v, i) => {
    if (!v) return;
    const [x, y] = geo.cellToXY(Math.floor(i / geo.nx), i % geo.nx);
    // noeuds existants abaisses par un raccourci : comptent via les 6 plus proches
    const c = model.cellK[i];
    let ok = Boolean(plan.before.cells[i] & 1);
    for (let p = c * model.k; !ok && p < (c + 1) * model.k; p++) ok = time[model.near[p]] + model.off[p] <= T;
    for (const id of added) {
      if (ok) break;
      const d = Math.hypot(nodes[id].x - x, nodes[id].y - y);
      // regle des 6 plus proches : le point doit etre au moins aussi proche que le 6e noeud existant
      ok = time[id] + d / off <= T && d <= model.reach[c];
    }
    assert.equal(Boolean(v & 1), ok, `cellule ${i}`);
  });
});

test("plan : zero route et zero drone ne change rien ; plus de moyens ne couvre pas moins", async () => {
  const none = await model.plan({ nRoads: 0, nPatrols: 0, nDrones: 0 });
  assert.deepEqual(none.after.cells, none.before.cells);
  assert.equal(none.roads.length + none.drones.length, 0);
  const t = performance.now();
  const big = await model.plan({ nRoads: 15, nPatrols: 0, nDrones: 20, droneRadiusKm: 5, haze: true });
  assert.ok(performance.now() - t < 10000);
  assert.ok(monotone(big.before, big.after));
  assert.ok(big.after.pctAccess >= plan.after.pctAccess);
  for (const r of big.roads) assert.ok(r.lengthKm <= COVERAGE.maxRoadKm && r.meanGradePct <= COVERAGE.maxGradePct);
});

test("visibilite : le rayon des casernes ajoute de la vue sans changer l'acces", () => {
  const sans = model.baseline({ stationKm: 0 }), avec = model.baseline({ stationKm: 3 });
  assert.ok(avec.pctView > sans.pctView);
  assert.equal(avec.pctAccess, sans.pctAccess);
});
