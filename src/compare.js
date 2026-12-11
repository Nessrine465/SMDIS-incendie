// Meme feu rejoue sans affichage : « aujourd'hui » contre « avec notre solution » (couverture + patrouilles).
// Module pur. Les resultats dependent entierement des hypotheses de detection, de lutte et de propagation.
import { Simulation } from "./sim.js";
import { TacticalCommand } from "./maneuvers.js";
import { detectionFor } from "./detection.js";
import { fireSize } from "./suppression.js";

const DT_S = 30; // pas de simulation

// la simulation ne doit jamais toucher a la prevision de l'appelant
const copySpread = (s) => s && { ...s, arrival: s.arrival.slice(), fuel_burn_min: s.fuel_burn_min?.slice() };

function run({ world, geo, graph, lon, lat, params, spread, cells, patrols, horizonMin, posture }) {
  let chosen = posture;   // strategie choisie par l'operateur, abandonnee des qu'elle n'est plus permise
  const sim = new Simulation(world, graph, geo, 1);
  const command = new TacticalCommand(world, geo, graph);
  if (patrols?.length) sim.setPatrols(patrols);
  const detection = detectionFor(spread, cells, world);
  const inc = sim.reportFire(lon, lat, { ...params }, copySpread(spread), detection);
  const engaged = new Set();
  let arriveMin = null, containMin = null, outMin = null, seen = 0;
  const minutes = (t) => (t - inc.t0) / 60;
  while (outMin == null && minutes(sim.t) < horizonMin) {
    sim.step(DT_S);
    for (; seen < sim.events.length; seen++) {
      const e = sim.events[seen];
      if (e.incidentId !== inc.id) continue;
      if (e.kind === "arrive") {
        const u = sim.units.find((q) => q.id === e.unitId);
        if (arriveMin == null && u?.type === "CCF") arriveMin = minutes(e.t);
      } else if (e.kind === "contained") containMin ??= minutes(e.t);
      else if (e.kind === "out") { outMin ??= minutes(e.t); containMin ??= outMin; }
    }
    for (const id of inc.units) engaged.add(id);
    // posture automatique de TacticalCommand (celle de command.state() sans choix de l'operateur),
    // sans le placement des engins, trop couteux ici et sans effet sur le feu
    if (containMin == null && inc.detectedAt != null) {
      const ctx = command.context(inc, sim.t);
      if (chosen && !command.allowed(ctx)[chosen]) chosen = null;
      inc.posture = chosen ?? command.auto(ctx).id;
    }
  }
  return {
    detectMin: inc.detectedAt == null ? detection.afterS / 60 : minutes(inc.detectedAt),
    by: detection.by, arriveMin, containMin, outMin,
    areaHa: inc.spread ? fireSize(inc.spread, Math.min(minutes(sim.t), horizonMin), geo.cell).areaHa : 0,
    nUnits: engaged.size,
  };
}

/**
 * before = CoverageModel.baseline() ; plan = CoverageModel.plan(). Temps en minutes depuis le depart du feu,
 * null = pas atteint avant horizonMin. Retourne { sans, avec }.
 */
export function compareScenarios({ world, geo, graph, lon, lat, params, spread, before, plan, horizonMin = 720, posture = null }) {
  const base = { world, geo, graph, lon, lat, params, spread, horizonMin, posture };
  return {
    sans: run({ ...base, cells: before.cells, patrols: [] }),
    avec: run({ ...base, cells: plan.after.cells, patrols: plan.patrols }),
  };
}
