import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { makeGeo } from "../src/geo.js";
import { buildGraph } from "../src/roads.js";
import { Simulation } from "../src/sim.js";
import { MANEUVER, POSTURES, TacticalCommand, fireShape } from "../src/maneuvers.js";

const world = JSON.parse(readFileSync(new URL("../public/data/world.synthetic.json", import.meta.url)));
const geo = makeGeo(world.meta);
const graph = buildGraph(world.roads, geo);
const BURN = [0, 20, 60, 90, 90];

// point de depart : noeud routier d'une caserne entoure de vegetation
const origin = (() => {
  const veg = (n) => {
    const [r, c] = geo.xyToCell(n.x, n.y).map(Math.round);
    let k = 0;
    for (let i = -4; i <= 4; i++) for (let j = -4; j <= 4; j++) if (world.fuel[(r + i) * geo.nx + c + j] > 0) k++;
    return k;
  };
  return world.stations.map((s) => graph.nodes[s.node]).sort((a, b) => veg(b) - veg(a))[0];
})();

/** Prevision factice en ellipse allongee vers l'est (vent cap 90). Vitesses arbitraires. */
function ellipse(x, y, headMpm, areas) {
  const arrival = new Array(geo.nx * geo.ny).fill(-1);
  for (let i = 0; i < arrival.length; i++) {
    if (!world.fuel[i]) continue;
    const [cx, cy] = geo.cellToXY(Math.floor(i / geo.nx), i % geo.nx);
    const dx = cx - x, dy = cy - y;
    const m = Math.ceil(Math.hypot(dx / (dx > 0 ? headMpm : headMpm / 4), dy / (headMpm / 3)));
    if (m <= 480) arrival[i] = m;
  }
  const [r, c] = geo.xyToCell(x, y).map(Math.round);
  arrival[r * geo.nx + c] = 0;
  return { arrival, areas_ha: areas, fuel_burn_min: BURN };
}

const SMALL = { 30: 5, 60: 8, 120: 9 };   // reste "petit"
const BIG = { 30: 60, 60: 200, 120: 600 };

function scenario(wind, areas, { headMpm = 8, spread = true } = {}) {
  const sim = new Simulation(world, graph, geo, 3);
  const cmd = new TacticalCommand(world, geo, graph);
  const [lon, lat] = geo.xyToLonLat(origin.x, origin.y);
  const inc = sim.reportFire(lon, lat, { wind_kmh: wind, wind_dir_deg: 90 }, spread ? ellipse(origin.x, origin.y, headMpm, areas) : null);
  inc.posture = "repli"; // aucune extinction simulee : ces tests portent sur le placement
  cmd.step(sim, 0);
  return { sim, cmd, inc };
}
const run = (s, seconds, dt = 10, each) => {
  for (let k = 0; k < seconds / dt; k++) { s.sim.step(dt); s.cmd.step(s.sim, dt); each?.(); }
};
/** Fait arriver tous les engins sans laisser le feu evoluer longtemps. */
function arrive(s) {
  for (const u of s.sim.units) if (u.route) { u.status = "sur place"; u.x = s.inc.x; u.y = s.inc.y - 1200; u.route = null; }
}

test("postures : quatre identifiants avec regles", () => {
  assert.deepEqual(POSTURES.map((p) => p.id), ["directe", "flanc", "appui", "repli"]);
  assert.ok(POSTURES.every((p) => p.label && p.description && p.rules.length));
});

test("fireShape : sans prevision, petit cercle ; tete sous le vent, gauche au nord pour un vent vers l'est", () => {
  const s = fireShape({ x: 0, y: 0, t0: 0, params: { wind_dir_deg: 90 }, spread: null }, 600, geo, world);
  assert.equal(s.active, true);
  assert.equal(s.radiusM, MANEUVER.ignitionRadiusM);
  assert.ok(s.head.x > 0 && s.rear.x < 0 && s.left.y > 0 && s.right.y < 0);
});

test("fireShape : grossit vers la tete puis devient inactif quand tout est brule", () => {
  const { inc } = scenario(20, BIG);
  const a = fireShape(inc, 5 * 60, geo, world), b = fireShape(inc, 120 * 60, geo, world);
  assert.ok(a.active && b.active);
  assert.ok(b.radiusM > a.radiusM);
  assert.ok(b.head.x - inc.x > a.head.x - inc.x);
  assert.equal(fireShape(inc, 2000 * 60, geo, world).active, false);
});

test("auto : naissant -> directe, petit -> flanc, grand -> appui, sans prevision -> appui", () => {
  const s = scenario(10, SMALL);
  assert.equal(s.cmd.state(s.inc.id).posture, "directe");
  assert.match(s.cmd.state(s.inc.id).reason, /T01/);
  s.sim.step(3600); s.cmd.step(s.sim, 3600);
  assert.equal(s.cmd.state(s.inc.id).posture, "flanc");
  assert.match(s.cmd.state(s.inc.id).reason, /T04/);
  const big = scenario(20, BIG);
  run(big, 3600, 60);
  assert.equal(big.cmd.state(big.inc.id).posture, "appui");
  assert.match(big.cmd.state(big.inc.id).reason, /T14/);
  const none = scenario(10, null, { spread: false });
  assert.equal(none.cmd.state(none.inc.id).posture, "appui");
});

test("vent fort : directe refusee, y compris sur feu naissant", () => {
  const s = scenario(45, SMALL);
  const st = s.cmd.state(s.inc.id);
  assert.equal(st.posture, "flanc");
  assert.equal(st.allowed.directe, false);
  assert.equal(s.cmd.setPosture(s.inc.id, "directe"), false);
  assert.equal(s.cmd.setPosture(s.inc.id, "n'importe"), false);
  assert.equal(s.cmd.setPosture(99, "appui"), false);
  assert.equal(s.cmd.state(99), null);
});

test("vent fort : aucun poste devant la tete hors ligne d'appui a distance (T06)", () => {
  for (const areas of [SMALL, BIG]) {
    for (const posture of ["auto", "flanc", "appui", "repli"]) {
      const s = scenario(45, areas);
      assert.equal(s.cmd.setPosture(s.inc.id, posture), true);
      arrive(s);
      run(s, 2400, 60, () => {
        const st = s.cmd.state(s.inc.id);
        if (!st.shape.active) return;
        for (const p of st.posts) {
          const ahead = p.x - st.shape.head.x; // vent vers l'est
          if (p.role.startsWith("Attente")) continue;
          if (st.posture === "appui" && p.role.startsWith("Ligne")) assert.ok(ahead >= MANEUVER.safeHeadM - 1, `appui trop pres ${ahead}`);
          else assert.ok(ahead <= 1, `${posture}/${p.role} devant la tete de ${ahead} m`);
        }
      });
      assert.ok(s.cmd.state(s.inc.id).posts.length >= 3);
    }
  }
});

test("deplacement : progressif, jamais d'une zone sure vers une cellule en feu", () => {
  for (const [wind, posture] of [[10, "auto"], [20, "appui"], [45, "auto"], [20, "repli"]]) {
    const s = scenario(wind, BIG);
    s.cmd.setPosture(s.inc.id, posture);
    s.inc.posture = "repli";   // sans extinction : ce test ne porte que sur le deplacement
    arrive(s);
    const ids = [...s.inc.units];
    const unit = (id) => s.sim.units.find((u) => u.id === id);
    let prev = ids.map((id) => ({ ...unit(id) }));
    let travelled = 0;
    run(s, 3600, 5, () => {
      ids.forEach((id, i) => {
        const u = unit(id), p = prev[i], d = Math.hypot(u.x - p.x, u.y - p.y);
        assert.ok(d <= (MANEUVER.postSpeedKmh / 3.6) * 5 + 1e-6, `saut de ${d} m`);
        travelled += d;
        const cellOf = (q) => s.cmd.cellIndex(q.x, q.y);
        const wasSafe = !s.cmd.burningAt(p.x, p.y, s.sim.t) && !s.cmd.burningAt(p.x, p.y, s.sim.t - 5);
        if (wasSafe && cellOf(u) !== cellOf(p)) assert.ok(!s.cmd.burningAt(u.x, u.y, s.sim.t), `${id} entre dans le feu`);
      });
      prev = ids.map((id) => ({ ...unit(id) }));
    });
    assert.ok(travelled > 500);
  }
});

test("engins : roles en francais, VLHR en retrait, instruction et journal", () => {
  const s = scenario(10, SMALL);
  arrive(s);
  s.sim.step(3600); s.cmd.step(s.sim, 3600);
  const st = s.cmd.state(s.inc.id);
  assert.equal(st.posts.length, s.inc.units.length);
  assert.ok(st.posts.some((p) => p.role === "Flanc gauche"));
  assert.ok(st.posts.some((p) => p.role === "Flanc droit"));
  assert.ok(st.posts.some((p) => p.role.startsWith("Commandement")));
  assert.ok(st.lines.every((l) => l.kind === "flanc" && l.points.length === 2));
  const u = s.sim.units.find((q) => q.id === st.posts[0].unitId);
  assert.match(u.instruction, /sans effet sur le feu/);
  assert.ok(s.sim.events.some((e) => e.kind === "tactic"));
  for (const p of st.posts) assert.ok(!s.cmd.burningAt(p.x, p.y, s.sim.t));
});

test("tres grand pas de temps : l'engin arrive en cours de pas et atteint son poste sans valeurs invalides", () => {
  const s = scenario(10, SMALL);
  s.sim.step(7200); s.cmd.step(s.sim, 7200);
  const st = s.cmd.state(s.inc.id);
  assert.ok(st.posts.length > 0);
  for (const u of s.sim.units) assert.ok(Number.isFinite(u.x) && Number.isFinite(u.y));
});

test("posture manuelle devenue interdite : retour en auto ; reset ; pause sans mouvement", () => {
  const s = scenario(10, BIG);
  assert.equal(s.cmd.setPosture(s.inc.id, "directe"), true);
  arrive(s);
  s.sim.step(3600); s.cmd.step(s.sim, 3600);
  assert.equal(s.cmd.state(s.inc.id).chosen, "auto");
  s.sim.running = false;
  const before = s.sim.units.map((u) => [u.x, u.y]);
  s.cmd.setPosture(s.inc.id, "repli");
  s.cmd.step(s.sim, 600);
  assert.deepEqual(s.sim.units.map((u) => [u.x, u.y]), before);
  assert.equal(s.cmd.state(s.inc.id).posture, "repli");
  s.cmd.reset();
  assert.equal(s.cmd.state(s.inc.id), null);
});
