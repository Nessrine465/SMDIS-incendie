import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { makeGeo, haversine } from "../src/geo.js";
import { buildGraph, dijkstraTo, pathFrom, nearestNode } from "../src/roads.js";
import { Simulation, TURNOUT_S, GPS_SIGMA_M } from "../src/sim.js";

const world = JSON.parse(readFileSync(new URL("../public/data/world.synthetic.json", import.meta.url)));
const geo = makeGeo(world.meta);
const graph = buildGraph(world.roads, geo);

test("geo : aller-retour lon/lat <-> m et cellule", () => {
  const [lon, lat] = [8.97, 41.9];
  const [x, y] = geo.lonLatToXY(lon, lat);
  const [lon2, lat2] = geo.xyToLonLat(x, y);
  assert.ok(Math.abs(lon - lon2) < 1e-9 && Math.abs(lat - lat2) < 1e-9);
  const [r, c] = geo.xyToCell(...geo.cellToXY(40, 70));
  assert.ok(Math.abs(r - 40) < 1e-9 && Math.abs(c - 70) < 1e-9);
  // distance metrique coherente avec haversine (< 0.5 %)
  const [x2, y2] = geo.lonLatToXY(9.05, 41.95);
  const d1 = Math.hypot(x2 - x, y2 - y), d2 = haversine(lon, lat, 9.05, 41.95);
  assert.ok(Math.abs(d1 - d2) / d2 < 0.005);
});

test("geo : meme convention de grille que Python (centre de la grille)", () => {
  const [x, y] = geo.cellToXY(world.meta.ny / 2 - 0.5, world.meta.nx / 2 - 0.5);
  assert.ok(Math.abs(x) < 1e-6 && Math.abs(y) < 1e-6);
});

test("routage : Dijkstra donne un chemin qui mene a la cible, temps croissant", () => {
  const target = world.stations[0].node;
  const { time, prev } = dijkstraTo(graph, target, () => 10);
  const far = world.stations[3].node;
  const path = pathFrom(prev, far);
  assert.equal(path[0], far);
  assert.equal(path.at(-1), target);
  assert.ok(Number.isFinite(time[far]));
  for (let i = 1; i < path.length; i++) assert.ok(time[path[i]] < time[path[i - 1]]);
});

test("routage : interdire les pistes change le chemin ou le rend plus long", () => {
  const target = world.stations[0].node;
  const all = dijkstraTo(graph, target, () => 10);
  const noPiste = dijkstraTo(graph, target, (c) => (c === "piste" ? 0 : 10));
  const n = world.stations[2].node;
  assert.ok(noPiste.time[n] >= all.time[n]);
});

function fakeSpread() { return { areas_ha: { 30: 5, 60: 20, 120: 80 } }; }

test("alerte : un feu declenche des moyens, des evenements et un depart apres le delai", () => {
  const sim = new Simulation(world, graph, geo, 1);
  const st = world.stations[3];
  const [lon, lat] = geo.xyToLonLat(...(() => { const n = graph.nodes[st.node]; return [n.x + 400, n.y + 400]; })());
  const inc = sim.reportFire(lon, lat, { wind_kmh: 20, wind_dir_deg: 90 }, fakeSpread());
  assert.ok(inc.units.length >= 3);                      // 2 CCF + 1 VLHR au minimum
  assert.ok(sim.events.some((e) => e.kind === "alert"));
  assert.ok(sim.units.filter((u) => u.status === "alerté").length === inc.units.length);
  sim.step(TURNOUT_S + 1);
  assert.ok(sim.units.some((u) => u.status === "en route"));
  assert.ok(sim.events.some((e) => e.kind === "depart"));
});

test("alerte : les moyens les plus rapides sont choisis (ETA minimale)", () => {
  const sim = new Simulation(world, graph, geo, 1);
  const n = graph.nodes[world.stations[3].node];
  const [lon, lat] = geo.xyToLonLat(n.x, n.y);
  const inc = sim.reportFire(lon, lat, { wind_kmh: 0, wind_dir_deg: 0 }, fakeSpread());
  const first = sim.units.find((u) => u.id === inc.units[0]);
  assert.equal(first.stationId, world.stations[3].id);    // feu sur la caserne 4 : elle part en premier
});

test("alerte : un feu majeur envoie plus de moyens qu'un petit feu", () => {
  const mk = (a60) => {
    const sim = new Simulation(world, graph, geo, 1);
    const n = graph.nodes[world.stations[1].node];
    const [lon, lat] = geo.xyToLonLat(n.x, n.y);
    return sim.reportFire(lon, lat, { wind_kmh: 0, wind_dir_deg: 0 }, { areas_ha: { 60: a60 } }).units.length;
  };
  assert.ok(mk(400) > mk(10));
});

test("unites : arrivent exactement au bout du trajet, GPS bruite autour de la position vraie", () => {
  const sim = new Simulation(world, graph, geo, 5);
  const n = graph.nodes[world.stations[4].node];
  const [lon, lat] = geo.xyToLonLat(n.x, n.y);
  const inc = sim.reportFire(lon, lat, { wind_kmh: 10, wind_dir_deg: 0 }, fakeSpread());
  let maxErr = 0;
  for (let i = 0; i < 3 * 3600 / 5; i++) {
    sim.step(5);
    for (const u of sim.units) if (u.status === "en route") {
      const [gx, gy] = geo.lonLatToXY(u.gps.lon, u.gps.lat);
      maxErr = Math.max(maxErr, Math.hypot(gx - u.x, gy - u.y));
    }
  }
  assert.ok(sim.units.filter((u) => inc.units.includes(u.id)).every((u) => u.status === "sur place"));
  assert.ok(maxErr < GPS_SIGMA_M * 6, `erreur GPS ${maxErr}`);
  assert.ok(sim.events.filter((e) => e.kind === "arrive").length === inc.units.length);
});

test("simulation : pause, remise a zero, determinisme", () => {
  const a = new Simulation(world, graph, geo, 9), b = new Simulation(world, graph, geo, 9);
  const n = graph.nodes[world.stations[0].node];
  const [lon, lat] = geo.xyToLonLat(n.x, n.y);
  for (const s of [a, b]) { s.reportFire(lon, lat, { wind_kmh: 5, wind_dir_deg: 0 }, fakeSpread()); s.step(1000); }
  assert.deepEqual(a.units.map((u) => [u.x, u.y, u.gps.lon]), b.units.map((u) => [u.x, u.y, u.gps.lon]));
  a.running = false; const t = a.t; a.step(100); assert.equal(a.t, t);
  a.reset(); assert.equal(a.events.length, 0); assert.equal(a.t, 0);
  assert.ok(nearestNode(graph, 0, 0).node >= 0);
});

test("dispatch_rules partage : vitesses CCF et paliers inchanges", async () => {
  const { ccfUnits, speedMps } = await import("../src/equipment.js");
  assert.deepEqual([0, 99.9, 100, 299, 300].map(ccfUnits), [2, 2, 4, 4, 6]);
  assert.equal(Math.round(speedMps("CCF", "route") * 3.6), 55);
  assert.equal(Math.round(speedMps("CCF", "secondaire") * 3.6), 44);
  assert.equal(Math.round(speedMps("CCF", "piste") * 3.6), 20);
});
