import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { makeGeo } from "../src/geo.js";
import { buildGraph } from "../src/roads.js";
import { CoverageModel, COVERAGE } from "../src/coverage.js";

const world = JSON.parse(readFileSync(new URL("../public/data/world.json", import.meta.url)));
const geo = makeGeo(world.meta);
const graph = buildGraph(world.roads, geo);
const model = new CoverageModel(world, geo, graph);

const progress = [];
const t0 = performance.now();
const plan = await model.plan({ onProgress: (p) => progress.push(p) });
const tPlan = performance.now() - t0;

const T = COVERAGE.thresholdMin * 60, LEASH = COVERAGE.leashMin * 60;
const OFF = 5 / 3.6, NEW = 0.8 * 55 / 3.6;
const SPEED = { route: 55 / 3.6, secondaire: 44 / 3.6, piste: 20 / 3.6 };

// Reseau augmente reconstruit independamment du module : routes nouvelles en chaines de 200 m au plus.
const key = (p) => `${p.x.toFixed(3)},${p.y.toFixed(3)}`;
const nodes = graph.nodes.map((n) => ({ x: n.x, y: n.y }));
const adj = graph.adj.map((l) => l.map((e) => ({ to: e.to, s: e.len / SPEED[e.cls] })));
const ids = new Map(nodes.map((n, i) => [key(n), i]));
const onNewRoad = new Set();
for (const r of plan.roads) {
  const len = r.lengthKm * 1000, n = Math.ceil(len / 200);
  let prev = ids.get(key(r.a));
  onNewRoad.add(prev);
  for (let i = 1; i <= n; i++) {
    const p = i === n ? r.b : { x: r.a.x + ((r.b.x - r.a.x) * i) / n, y: r.a.y + ((r.b.y - r.a.y) * i) / n };
    let id = ids.get(key(p));
    if (id === undefined) { id = nodes.push({ x: p.x, y: p.y }) - 1; adj.push([]); ids.set(key(p), id); }
    adj[prev].push({ to: id, s: len / n / NEW });
    adj[id].push({ to: prev, s: len / n / NEW });
    onNewRoad.add(id);
    prev = id;
  }
}

/** Dijkstra simple (file a correction d'etiquettes), borne a `limit` secondes. */
function times(sources, limit) {
  const time = new Map(sources.map((s) => [s, 0])), queue = [...sources];
  for (let q = 0; q < queue.length; q++) {
    const u = queue[q];
    for (const e of adj[u]) {
      const t = time.get(u) + e.s;
      if (t <= limit && t < (time.get(e.to) ?? Infinity) - 1e-9) { time.set(e.to, t); queue.push(e.to); }
    }
  }
  return time;
}

/** Cellules desservies en <= budget par les noeuds `time` (6 plus proches, ou point de route nouvelle). */
function cellsWithin(time, budget) {
  const out = new Set(), { start, cells, offs } = model.inv;
  for (const [u, t] of time) {
    if (u < graph.nodes.length) for (let p = start[u]; p < start[u + 1]; p++) if (t + offs[p] <= budget + 1e-9) out.add(cells[p]);
    if (onNewRoad.has(u)) model._eachCellIn(nodes[u].x, nodes[u].y, (budget - t) * OFF, (c, d) => { if (d <= model.reach[c]) out.add(c); });
  }
  return out;
}

const id = (p) => { const i = ids.get(key(p)); assert.ok(i !== undefined, "point hors du reseau"); return i; };
const edgeSec = (u, v) => {
  const found = adj[u].filter((e) => e.to === v).map((e) => e.s);
  assert.ok(found.length, "deux points consecutifs sans arete");
  return Math.min(...found);
};
const same = (a, b) => a.x === b.x && a.y === b.y;
const accessSet = (cells) => new Set(Array.from(model.cellIdx.keys()).filter((c) => cells[model.cellIdx[c]] & 1));

test("patrouilles : 10 par defaut, etapes d'acces et gains coherents", (t) => {
  const { before, after, roads, patrols, drones, accessSteps } = plan;
  t.diagnostic(`plan ${tPlan.toFixed(0)} ms ; acces ${accessSteps.base.toFixed(2)} -> routes ${accessSteps.roads.toFixed(2)} -> patrouilles ${accessSteps.patrols.toFixed(2)}`);
  patrols.forEach((p, i) => t.diagnostic(`P${i + 1} ${p.station.name} ${p.driveMin.toFixed(1)} min, boucle ${p.loopKm.toFixed(1)} km, +${p.gainKm2.toFixed(1)} km2`));
  assert.equal(roads.length, 8);
  assert.equal(patrols.length, 10);
  assert.equal(drones.length, 8);
  assert.equal(accessSteps.base, before.pctAccess);
  assert.equal(accessSteps.patrols, after.pctAccess);
  assert.ok(accessSteps.base < accessSteps.roads && accessSteps.roads < accessSteps.patrols);
  const sum = patrols.reduce((s, p) => s + p.gainKm2, 0);
  assert.ok(Math.abs(sum - ((accessSteps.patrols - accessSteps.roads) / 100) * after.areaKm2) < 1e-6);
  assert.ok(patrols.every((p, i) => p.gainKm2 > 0 && (i === 0 || p.gainKm2 <= patrols[i - 1].gainKm2 + 1e-9)));
  assert.ok(tPlan < 12000, `trop lent : ${tPlan} ms`);
  assert.equal(progress.at(-1), 1);
  assert.ok(progress.every((p, i) => p >= 0 && p <= 1 && (i === 0 || p >= progress[i - 1])));
});

test("patrouilles : n'ajoutent que de l'acces, sans changer les routes ni la vue", async () => {
  const none = await model.plan({ nPatrols: 0 });
  assert.equal(none.patrols.length, 0);
  assert.deepEqual(none.roads, plan.roads);
  assert.equal(none.accessSteps.patrols, none.accessSteps.roads);
  assert.equal(none.accessSteps.roads, plan.accessSteps.roads);
  none.after.cells.forEach((v, i) => {
    assert.equal(v & 2, plan.after.cells[i] & 2);
    assert.equal(v & plan.after.cells[i], v);
  });
});

test("approche : plus court chemin routier de la caserne au poste", () => {
  const stations = times(world.stations.map((s) => s.node), Infinity);
  for (const p of plan.patrols) {
    assert.ok(same(p.approach[0], graph.nodes[world.stations.find((s) => s.name === p.station.name && same(graph.nodes[s.node], p.approach[0])).node]));
    assert.ok(same(p.approach.at(-1), p.post));
    let sec = 0;
    for (let i = 1; i < p.approach.length; i++) sec += edgeSec(id(p.approach[i - 1]), id(p.approach[i]));
    assert.ok(Math.abs(sec / 60 - p.driveMin) < 1e-6);
    assert.ok(Math.abs(stations.get(id(p.post)) / 60 - p.driveMin) < 1e-6);
  }
});

test("boucle : fermee, sur la route, et tout point a <= leashMin du poste", () => {
  for (const p of plan.patrols) {
    assert.equal(p.leashMin, COVERAGE.leashMin);
    assert.ok(p.loop.length > 2 && p.loopKm > 0);
    assert.ok(same(p.loop[0], p.post) && same(p.loop.at(-1), p.post));
    const time = times([id(p.post)], LEASH);
    for (let i = 1; i < p.loop.length; i++) {
      const u = id(p.loop[i - 1]), v = id(p.loop[i]);
      assert.ok(time.has(u) && time.has(v));
      assert.ok((time.get(u) + time.get(v) + edgeSec(u, v)) / 2 <= LEASH + 1e-6);
    }
  }
});

test("garantie : toute cellule comptee est a <= 20 min de n'importe quel point de la boucle", () => {
  const roadsOnly = cellsWithin(times(world.stations.map((s) => s.node), T), T);
  const covered = new Set([...accessSet(plan.before.cells), ...roadsOnly]);
  const finalAccess = accessSet(plan.after.cells);
  for (const p of plan.patrols) {
    const counted = [...cellsWithin(times([id(p.post)], T - LEASH), T - LEASH)].filter((c) => !covered.has(c));
    assert.ok(Math.abs(counted.length * model.cellKm2 - p.gainKm2) < 1e-6, `gain ${p.gainKm2} / ${counted.length * model.cellKm2}`);
    // depuis les points de la boucle (echantillon regulier, plus le plus eloigne du poste)
    const fromPost = times([id(p.post)], LEASH), loop = p.loop.map(id);
    const farthest = loop.reduce((a, b) => (fromPost.get(b) > fromPost.get(a) ? b : a));
    for (const u of new Set([...loop.filter((_, i) => i % 5 === 0), farthest])) {
      const reach = cellsWithin(times([u], T), T);
      for (const c of counted) assert.ok(reach.has(c), `cellule ${c} a plus de 20 min d'un point de la boucle`);
    }
    for (const c of counted) covered.add(c);
  }
  assert.deepEqual([...covered].sort((a, b) => a - b), [...finalAccess].sort((a, b) => a - b));
});

test("drones : lances depuis la caserne la plus proche", () => {
  for (const d of plan.drones) {
    const dist = (x, y) => Math.hypot(x - d.x, y - d.y);
    const best = Math.min(...world.stations.map((s) => dist(...geo.lonLatToXY(s.lon, s.lat))));
    assert.ok(Math.abs(dist(d.station.x, d.station.y) - best) < 1e-6);
    assert.ok(d.station.name);
  }
});

test("patrouilles : sans route nouvelle, plus de patrouilles ne couvre pas moins", async (t) => {
  const ten = await model.plan({ nRoads: 0, nDrones: 0 });
  const t1 = performance.now();
  const twenty = await model.plan({ nRoads: 0, nPatrols: 20, nDrones: 0 });
  t.diagnostic(`sans route : 10 -> ${ten.accessSteps.patrols.toFixed(2)} ; 20 -> ${twenty.accessSteps.patrols.toFixed(2)} (${(performance.now() - t1).toFixed(0)} ms)`);
  assert.ok(ten.accessSteps.patrols > ten.accessSteps.base);
  assert.ok(twenty.accessSteps.patrols > ten.accessSteps.patrols);
  assert.deepEqual(twenty.patrols.slice(0, 10).map((p) => p.post), ten.patrols.map((p) => p.post));
});
