import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { makeGeo } from "../src/geo.js";
import { buildGraph } from "../src/roads.js";
import { Simulation } from "../src/sim.js";
import { DroneFleet, DRONE } from "../src/drones.js";

const world = JSON.parse(readFileSync(new URL("../public/data/world.synthetic.json", import.meta.url)));
const geo = makeGeo(world.meta);
const graph = buildGraph(world.roads, geo);
const { nx, ny } = geo;
const STATUSES = ["patrouille", "vers le feu", "observation", "retour", "recharge"];
const BURN_MIN = [0, 20, 60, 90, 90];

/** Cellule vegetalisee la plus proche de (r0, c0). */
function vegetated(r0, c0) {
  let best = null, bd = Infinity;
  for (let r = 0; r < ny; r++) for (let c = 0; c < nx; c++) {
    const d = Math.hypot(r - r0, c - c0);
    if (world.fuel[r * nx + c] > 0 && d < bd) { bd = d; best = [r, c]; }
  }
  return best;
}

/** Feu synthetique : disque qui grandit d'une cellule toutes les `minPerCell` minutes. */
function report(sim, [r0, c0], minPerCell = 40) {
  const arrival = new Array(nx * ny).fill(-1);
  for (let r = 0; r < ny; r++) for (let c = 0; c < nx; c++) {
    if (!(world.fuel[r * nx + c] > 0)) continue;
    const d = Math.hypot(r - r0, c - c0);
    if (minPerCell > 0 ? d <= 20 : d === 0) arrival[r * nx + c] = Math.round(d * minPerCell);
  }
  const [lon, lat] = geo.xyToLonLat(...geo.cellToXY(r0, c0));
  const inc = sim.reportFire(lon, lat, { wind_kmh: 10, wind_dir_deg: 90 },
    { arrival, areas_ha: { 30: 5, 60: 10, 120: 30 }, fuel_burn_min: BURN_MIN });
  inc.posture = "repli"; // aucune extinction : ces tests portent sur les drones
  return inc;
}

function setup(seed = 3) {
  return { sim: new Simulation(world, graph, geo, 1), fleet: new DroneFleet(world, geo, seed) };
}
function run({ sim, fleet }, seconds, dt = 10, each = () => {}) {
  for (let t = 0; t < seconds; t += dt) { sim.step(dt); fleet.step(sim, dt); each(); }
}
const snapshot = (fleet) => fleet.drones.map((d) => [d.id, d.status, d.x, d.y, d.battery, d.incidentId]);

function checkState(fleet) {
  for (const d of fleet.drones) {
    assert.ok(STATUSES.includes(d.status), d.status);
    assert.ok(Number.isFinite(d.x) && Number.isFinite(d.y) && Number.isFinite(d.heading));
    assert.ok(d.battery > 0 && d.battery <= 1, `${d.id} batterie ${d.battery} (${d.status})`);
    assert.ok(d.trail.length <= 120);
  }
}

test("flotte : bases distinctes, patrouille continue avec recharges sur 8 h", () => {
  const ctx = setup();
  const { fleet } = ctx;
  assert.equal(fleet.drones.length, DRONE.count);
  assert.equal(new Set(fleet.drones.map((d) => d.base.name)).size, DRONE.count);
  const flown = fleet.drones.map(() => 0), recharged = new Set();
  let prev = fleet.drones.map((d) => [d.x, d.y]), minAirborne = Infinity;
  run(ctx, 8 * 3600, 10, () => {
    checkState(fleet);
    fleet.drones.forEach((d, i) => {
      const step = Math.hypot(d.x - prev[i][0], d.y - prev[i][1]);
      assert.ok(step <= (DRONE.speedKmh / 3.6) * 10 + 1e-6, "vitesse depassee");
      flown[i] += step;
      if (d.status === "recharge") recharged.add(d.id);
    });
    prev = fleet.drones.map((d) => [d.x, d.y]);
    minAirborne = Math.min(minAirborne, fleet.drones.filter((d) => d.status !== "recharge").length);
  });
  assert.equal(recharged.size, DRONE.count);
  assert.ok(flown.every((m) => m > 300e3), `distances ${flown}`);
  assert.ok(minAirborne >= 1, "plus aucun drone en vol");
});

test("feu : le drone le plus proche part, observe et suit le feu", () => {
  const ctx = setup();
  const { sim, fleet } = ctx;
  run(ctx, 600);
  const inc = report(sim, vegetated(90, 90));
  const d0 = fleet.drones.map((d) => Math.hypot(d.x - inc.x, d.y - inc.y));
  run(ctx, 5, 5);
  const sent = fleet.drones.filter((d) => d.incidentId === inc.id);
  assert.equal(sent.length, 1);
  const nearest = fleet.drones[d0.indexOf(Math.min(...d0))];
  assert.equal(sent[0].id, nearest.id);
  assert.ok(sim.events.some((e) => e.kind === "drone" && e.droneId === sent[0].id));
  run(ctx, 40 * 60);
  assert.ok(fleet.visualOn(inc.id));
  assert.equal(fleet.visualOn(999), false);
});

for (const [name, cell] of [["central", [90, 90]], ["excentre", [30, 150]]]) {
  test(`releves : visuel maintenu pendant 8 h (feu ${name})`, () => {
    const ctx = setup();
    const { sim, fleet } = ctx;
    const inc = report(sim, vegetated(...cell));
    run(ctx, 40 * 60);
    assert.ok(fleet.visualOn(inc.id), "pas de visuel initial");
    let samples = 0, seen = 0;
    const observers = new Set();
    run(ctx, 8 * 3600, 10, () => {
      checkState(fleet);
      samples++;
      if (fleet.visualOn(inc.id)) seen++;
      fleet.drones.filter((d) => d.status === "observation").forEach((d) => observers.add(d.id));
    });
    assert.ok(seen / samples > 0.99, `couverture ${(seen / samples).toFixed(3)}`);
    assert.ok(observers.size >= 2, "aucune releve");
    assert.ok(sim.events.some((e) => e.kind === "drone" && e.text.includes("relève")));
  });
}

test("deux feux : chacun recoit un drone", () => {
  const ctx = setup();
  const a = report(ctx.sim, vegetated(60, 60));
  const b = report(ctx.sim, vegetated(130, 130));
  run(ctx, 45 * 60);
  assert.ok(ctx.fleet.visualOn(a.id) && ctx.fleet.visualOn(b.id));
});

test("feu eteint (modele) : surveillance levee, retour a la patrouille", () => {
  const ctx = setup();
  const inc = report(ctx.sim, vegetated(90, 90), 0);
  run(ctx, 5, 5);
  assert.ok(ctx.fleet.drones.some((d) => d.incidentId === inc.id));
  run(ctx, 4 * 3600);
  assert.ok(ctx.fleet.drones.every((d) => d.incidentId === null));
  assert.equal(ctx.fleet.visualOn(inc.id), false);
  assert.equal(ctx.sim.events.filter((e) => e.kind === "drone" && e.text.includes("levée")).length, 1);
});

test("grand pas de temps : sous-pas, memes garanties", () => {
  const ctx = setup();
  const inc = report(ctx.sim, vegetated(90, 90));
  run(ctx, 6 * 3600, 3600, () => checkState(ctx.fleet));
  assert.ok(ctx.fleet.visualOn(inc.id));
  const big = setup(), small = setup();
  for (const c of [big, small]) report(c.sim, vegetated(90, 90));
  run(big, 3600, 3600);
  run(small, 3600, 5);
  assert.deepEqual(snapshot(big.fleet), snapshot(small.fleet));
});

test("reset, pause et determinisme", () => {
  const a = setup(), b = setup(), c = setup(4);
  for (const x of [a, b, c]) { report(x.sim, vegetated(90, 90)); run(x, 2 * 3600); }
  assert.deepEqual(snapshot(a.fleet), snapshot(b.fleet));
  assert.notDeepEqual(snapshot(a.fleet), snapshot(c.fleet));

  const before = snapshot(a.fleet);
  a.sim.running = false;
  run(a, 600);
  assert.deepEqual(snapshot(a.fleet), before);

  const fresh = snapshot(setup().fleet);
  a.sim.reset(); a.fleet.reset();
  assert.deepEqual(snapshot(a.fleet), fresh);
  assert.equal(a.fleet.visualOn(1), false);
  report(a.sim, vegetated(90, 90)); run(a, 2 * 3600);
  assert.deepEqual(snapshot(a.fleet), before);

  b.sim.reset();            // sans fleet.reset() : l'horloge qui recule suffit
  b.sim.step(10); b.fleet.step(b.sim, 10);
  assert.ok(b.fleet.drones.every((d) => d.incidentId === null && d.status === "patrouille"));
});
