import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { makeGeo } from "../src/geo.js";
import { buildGraph } from "../src/roads.js";
import { Simulation, TURNOUT_S, PATROL_TURNOUT_S, REINFORCE_AFTER_S, REINFORCE_MAX } from "../src/sim.js";
import { TacticalCommand } from "../src/maneuvers.js";
import { DroneFleet } from "../src/drones.js";

const world = JSON.parse(readFileSync(new URL("../public/data/world.synthetic.json", import.meta.url)));
const geo = makeGeo(world.meta);
const graph = buildGraph(world.roads, geo);
const node = graph.nodes[world.stations[3].node];
const [lon, lat] = geo.xyToLonLat(node.x, node.y);
const WIND = { wind_kmh: 5, wind_dir_deg: 90 };
const NEVER = { afterS: 1e9, by: "appel du public" };

/** Prevision factice : carre de (2k+1) cellules autour du depart, atteint a raison d'un anneau toutes les `pace` min. */
function square(k, pace = 1) {
  const arrival = new Array(geo.nx * geo.ny).fill(-1);
  const [r, c] = geo.xyToCell(node.x, node.y).map(Math.round);
  for (let i = -k; i <= k; i++) for (let j = -k; j <= k; j++) arrival[(r + i) * geo.nx + c + j] = Math.max(Math.abs(i), Math.abs(j)) * pace;
  return { nx: geo.nx, ny: geo.ny, step_min: 1, arrival, areas_ha: { 30: 4, 60: 4, 120: 4 }, fuel_burn_min: [600, 600, 600, 600, 600] };
}
const run = (sim, seconds, dt = 10, each) => { for (let k = 0; k < seconds / dt; k++) { sim.step(dt); each?.(); } };
const kinds = (sim, kind) => sim.events.filter((e) => e.kind === kind);
const far = () => {
  const n = graph.nodes[world.stations[0].node];
  return { post: { x: n.x, y: n.y }, station: { name: world.stations[0].name }, loop: [] };
};

test("detection : aucun moyen ni prevision avant la detection, puis alerte", () => {
  const sim = new Simulation(world, graph, geo, 1);
  const inc = sim.reportFire(lon, lat, WIND, square(0), { afterS: 600, by: "zone en vue" });
  assert.equal(inc.status, "non détecté");
  assert.equal(inc.detectedAt, null);
  run(sim, 590);
  assert.equal(inc.units.length, 0);
  assert.equal(kinds(sim, "spread").length + kinds(sim, "alert").length + kinds(sim, "detect").length, 0);
  sim.step(10);
  assert.equal(inc.detectedAt, 600);
  assert.equal(kinds(sim, "detect")[0].incidentId, inc.id);
  assert.equal(kinds(sim, "spread").length, 1);
  assert.equal(inc.status, "moyens engagés");
  assert.ok(sim.units.filter((u) => inc.units.includes(u.id)).every((u) => u.departAt === 600 + TURNOUT_S));
});

test("detection : un signalement immediat est detecte a t0", () => {
  const sim = new Simulation(world, graph, geo, 1);
  sim.step(100);
  const inc = sim.reportFire(lon, lat, WIND, null);
  assert.equal(inc.detectedAt, inc.t0);
  assert.ok(inc.units.length);
});

test("detection : drones et manoeuvres ignorent un feu non detecte", () => {
  const sim = new Simulation(world, graph, geo, 1);
  const cmd = new TacticalCommand(world, geo, graph), fleet = new DroneFleet(world, geo, 1);
  const inc = sim.reportFire(lon, lat, WIND, square(2), NEVER);
  run(sim, 600, 10, () => { cmd.step(sim, 10); fleet.step(sim, 10); });
  assert.equal(cmd.state(inc.id), null);
  assert.equal(cmd.setPosture(inc.id, "flanc"), false);
  assert.ok(fleet.drones.every((d) => d.incidentId === null));
  assert.equal(kinds(sim, "drone").length + kinds(sim, "tactic").length, 0);
});

test("patrouilles : ajoutees, choisies a l'heure d'arrivee, retirees, effacees par reset", () => {
  const sim = new Simulation(world, graph, geo, 1);
  const n = sim.units.length;
  sim.setPatrols([{ post: { x: node.x, y: node.y }, station: { name: "A" } }, far()]);
  assert.deepEqual(sim.units.slice(n).map((u) => [u.id, u.type, u.status]), [["P1", "CCF", "patrouille"], ["P2", "CCF", "patrouille"]]);
  const inc = sim.reportFire(lon, lat, WIND, square(0));
  assert.ok(inc.units.includes("P1"));
  assert.equal(sim.units.find((u) => u.id === "P1").departAt, PATROL_TURNOUT_S);
  sim.setPatrols([]);
  assert.ok(sim.units.some((u) => u.id === "P1"), "engagee : conservee");
  assert.ok(!sim.units.some((u) => u.id === "P2") || inc.units.includes("P2"));
  sim.reset();
  assert.equal(sim.units.length, n);
});

test("lutte : un petit feu est maitrise puis eteint, les moyens sont liberes", () => {
  const sim = new Simulation(world, graph, geo, 1);
  const cmd = new TacticalCommand(world, geo, graph), fleet = new DroneFleet(world, geo, 1);
  sim.setPatrols([{ post: { x: node.x, y: node.y }, station: { name: "A" } }]);
  const spread = square(0);
  const inc = sim.reportFire(lon, lat, WIND, spread);
  run(sim, 8 * 3600, 30, () => { cmd.step(sim, 30); inc.posture = cmd.state(inc.id)?.posture; fleet.step(sim, 30); });
  assert.equal(inc.status, "éteint");
  assert.equal(kinds(sim, "contained").length, 1);
  assert.equal(kinds(sim, "out").length, 1);
  assert.ok(sim.units.every((u) => u.incidentId === null && !u.route));
  assert.equal(sim.units.find((u) => u.id === "P1").status, "patrouille");
  assert.equal(cmd.state(inc.id), null);
  assert.ok(fleet.drones.every((d) => d.incidentId === null));
  assert.equal(spread.fuel_burn_min[1], 600, "prevision d'origine intacte");
});

test("lutte : renforts a intervalle fixe, plafonnes, tant que le feu n'est pas maitrise", () => {
  const sim = new Simulation(world, graph, geo, 1);
  const inc = sim.reportFire(lon, lat, { wind_kmh: 60, wind_dir_deg: 90 }, square(30));
  const initial = inc.units.length;
  inc.posture = "repli";   // aucune ligne construite
  run(sim, 6 * 3600, 30);
  assert.equal(inc.reinforcements, REINFORCE_MAX);
  assert.ok(inc.units.length > initial);
  const asks = sim.events.filter((e) => /demande de renfort/.test(e.text));
  assert.equal(asks.length, REINFORCE_MAX);
  asks.forEach((a, k) => {
    const due = inc.firstArrivalAt + REINFORCE_AFTER_S * (k + 1);
    assert.ok(a.t >= due && a.t < due + 30, `renfort ${k + 1}`);
  });
});
