// Coeur de la simulation (sans rendu) : horloge, evenements, unites, GPS simule, alerte.
// Le journal d'evenements est genere par ce qui arrive vraiment dans la simulation.
import { dijkstraTo, nearestNode, pathFrom } from "./roads.js";
import { EQUIPMENT, ccfUnits, speedMps } from "./equipment.js";
import { buildContext, matchRules } from "./tactics.js";
import { stepSuppression } from "./suppression.js";

export const TURNOUT_S = 300;       // delai de depart apres alerte : hypothese, non verifiee
export const PATROL_TURNOUT_S = 60;       // delai de depart d'un CCF deja en patrouille : hypothese
export const REINFORCE_AFTER_S = 15 * 60; // feu non maitrise : un renfort toutes les 15 min apres la premiere arrivee (hypothese)
export const REINFORCE_CCF = 3;           // CCF par demande de renfort (hypothese)
export const REINFORCE_MAX = 6;           // nombre maximal de demandes de renfort par feu (hypothese)
export const GPS_PERIOD_S = 5;      // un point GPS toutes les 5 s simulees
export const GPS_SIGMA_M = 6;       // bruit GPS simule (ecart type, metres)
export const START_CLOCK_S = 14 * 3600;  // l'horloge de simulation demarre a 14:00

// petit generateur pseudo-aleatoire reproductible (mulberry32)
export function rng(seed) {
  let a = seed >>> 0;
  return () => {
    a |= 0; a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
function gauss(r) {
  const u = Math.max(r(), 1e-12), v = r();
  return Math.sqrt(-2 * Math.log(u)) * Math.cos(2 * Math.PI * v);
}

/** Combustible (classe numerique du monde) et pente (%) a la cellule du point (x, y), ou null hors grille. */
export function groundAt(world, geo, x, y) {
  const [rf, cf] = geo.xyToCell(x, y);
  const r = Math.round(rf), c = Math.round(cf);
  if (r < 1 || c < 1 || r >= geo.ny - 1 || c >= geo.nx - 1) return null;
  const h = (rr, cc) => world.heightmap[rr * geo.nx + cc];
  const dzdx = (h(r, c + 1) - h(r, c - 1)) / (2 * geo.cell);
  const dzdy = (h(r - 1, c) - h(r + 1, c)) / (2 * geo.cell);
  return { fuel: world.fuel[r * geo.nx + c], slopePct: Math.hypot(dzdx, dzdy) * 100, altM: h(r, c) };
}

export function fmtClock(sec) {
  const s = Math.floor(sec) % 86400;
  const p = (n) => String(n).padStart(2, "0");
  return `${p(Math.floor(s / 3600))}:${p(Math.floor((s % 3600) / 60))}:${p(s % 60)}`;
}

export class Simulation {
  constructor(world, graph, geo, seed = 1) {
    this.world = world; this.graph = graph; this.geo = geo;
    this.rand = rng(seed);
    this.doctrine = null;       // regles tactiques chargees (tactics.js) ; null = non chargees
    this.reset();
  }

  setDoctrine(d) { this.doctrine = d; }

  /**
   * Regles de doctrine applicables a une unite sur place. Contexte reellement calcule :
   * vent (parametre du scenario), taille du feu (prevision du modele, non calibre), acces (dernier troncon).
   * enjeux et delai des renforts ne sont pas calcules : les regles qui en dependent sont non evaluables.
   */
  tacticsFor(u) {
    const inc = this.incidents.find((i) => i.id === u.incidentId);
    if (!inc || !this.doctrine?.rules?.length) return { context: null, applicable: [], unknown: 0, ground: inc?.ground ?? null };
    const last = u.route?.nodes?.length > 1 ? u.route.pts.at(-1).cls : null;
    const context = buildContext({ windKmh: inc.params.wind_kmh, spread: inc.spread, elapsedMin: (this.t - inc.t0) / 60, accessCls: last });
    return { context, ...matchRules(this.doctrine.rules, context), ground: inc.ground };
  }

  reset() {
    this.t = 0;                 // secondes simulees depuis le debut
    this.running = true;
    this.speed = 10;
    this.events = [];
    this.listeners = [];
    this.incidents = [];
    this.units = [];
    for (const st of this.world.stations) {
      st.units.forEach((type, k) => {
        const [x, y] = this.geo.lonLatToXY(st.lon, st.lat);
        this.units.push({
          id: `${st.id}-${type}${k + 1}`, type, stationId: st.id, stationName: st.name,
          status: "caserne", x, y, home: { x, y }, speedKmh: 0, incidentId: null, route: null,
          gps: { lon: st.lon, lat: st.lat, t: 0 }, trail: [],
          instruction: "Disponible à la caserne.",
        });
      });
    }
  }

  onEvent(cb) { this.listeners.push(cb); }
  log(kind, text, extra = {}) {
    const ev = { t: this.t, clock: fmtClock(START_CLOCK_S + this.t), kind, text, ...extra };
    this.events.push(ev);
    this.listeners.forEach((cb) => cb(ev));
    return ev;
  }

  /**
   * Enregistre un depart de feu. `spread` vient du modele (serveur) ; null si indisponible.
   * Sans `detection` : le feu est connu tout de suite (signalement). Avec { afterS, by } : il reste
   * « non détecté » (aucun moyen engage, aucune prevision annoncee) jusqu'a t0 + afterS, dans step().
   */
  reportFire(lon, lat, params, spread, detection) {
    const id = this.incidents.length + 1;
    const [x, y] = this.geo.lonLatToXY(lon, lat);
    const inc = {
      id, lon, lat, x, y, t0: this.t, params, spread, units: [], ground: groundAt(this.world, this.geo, x, y),
      status: detection ? "non détecté" : "signalé", detectedAt: detection ? null : this.t,
      detectAt: detection ? this.t + detection.afterS : this.t, detectedBy: detection?.by ?? "signalement",
      firstArrivalAt: null, reinforcements: 0,
    };
    this.incidents.push(inc);
    const where = `(${lat.toFixed(4)}, ${lon.toFixed(4)}) — vent ${params.wind_kmh} km/h, cap ${params.wind_dir_deg}°`;
    if (detection) {
      this.log("report", `Départ de feu n°${id} ${where}. Non détecté pour l'instant.`, { incidentId: id });
      return inc;
    }
    this.log("report", `Feu n°${id} signalé ${where}.`, { incidentId: id });
    this.announce(inc);
    this.dispatch(inc);
    return inc;
  }

  /** Prevision du modele, annoncee seulement une fois le feu connu de l'operateur. */
  announce(inc) {
    const id = inc.id;
    if (inc.spread) {
      const a = inc.spread.areas_ha;
      this.log("spread", `Prévision du modèle (non calibré) : ${a["30"] ?? "?"} ha à +30 min, ${a["60"] ?? "?"} ha à +1 h, ${a["120"] ?? "?"} ha à +2 h.`, { incidentId: id });
    } else {
      this.log("warn", "Serveur de propagation indisponible : pas de prévision, envoi des moyens par défaut.", { incidentId: id });
    }
  }

  detect(inc) {
    inc.detectedAt = inc.detectAt;
    inc.status = "signalé";
    this.log("detect", `Feu n°${inc.id} détecté après ${Math.round((inc.detectedAt - inc.t0) / 60)} min (${inc.detectedBy}).`, { incidentId: inc.id });
    this.announce(inc);
    this.dispatch(inc, inc.detectedAt);
  }

  /**
   * Un CCF par patrouille (items de CoverageModel.plan().patrols), poste au noeud routier le plus proche.
   * Remplace les patrouilles disponibles ; celles engagees sur un feu sont retirees a leur liberation.
   */
  setPatrols(patrols) {
    this.units = this.units.filter((u) => u.status !== "patrouille");
    for (const u of this.units) if (u.patrol) u.retired = true;
    patrols.forEach((p, k) => {
      const id = `P${k + 1}`;
      const busy = this.units.find((u) => u.id === id);
      if (busy) return;
      const { node } = nearestNode(this.graph, p.post.x, p.post.y);
      const { x, y } = this.graph.nodes[node];
      const [lon, lat] = this.geo.xyToLonLat(x, y);
      this.units.push({
        id, type: "CCF", patrol: true, node, stationId: id, stationName: `Patrouille ${id} (${p.station.name})`,
        status: "patrouille", x, y, home: { x, y }, speedKmh: 0, incidentId: null, route: null,
        gps: { lon, lat, t: this.t }, trail: [], instruction: "En patrouille, disponible.",
      });
    });
  }

  /** Nombre de moyens a envoyer : REGLE HEURISTIQUE provisoire (dispatch_rules.json, partagee avec sim/). */
  wantedUnits(inc) {
    // surface prevue 60 min apres MAINTENANT : un feu decouvert tard est deja plus grand
    let area = inc.spread?.areas_ha?.["60"] ?? 0;
    const horizon = (this.t - inc.t0) / 60 + 60;
    if (inc.spread?.arrival && horizon > 60) {
      const cells = inc.spread.arrival.reduce((n, a) => n + (a >= 0 && a <= horizon), 0);
      area = (cells * this.geo.cell ** 2) / 10000;
    }
    return { CCF: ccfUnits(area), VLHR: 1 };
  }

  dispatch(inc, at = this.t) {
    if (!this.engage(inc, this.wantedUnits(inc), at)) {
      this.log("warn", `Feu n°${inc.id} : aucun moyen disponible ou joignable.`, { incidentId: inc.id });
      return;
    }
    inc.status = "moyens engagés";
  }

  /** Engage les moyens disponibles qui arrivent le plus tot (delai de depart compris). Renvoie leur nombre. */
  engage(inc, want, at = this.t) {
    const { node: target, dist } = nearestNode(this.graph, inc.x, inc.y);
    inc.targetNode = target;
    inc.offRoadM = dist;
    const dj = {};
    for (const type of Object.keys(EQUIPMENT.types)) {
      dj[type] = dijkstraTo(this.graph, target, (cls) => speedMps(type, cls));
    }
    const stationNode = Object.fromEntries(this.world.stations.map((s) => [s.id, s.node]));
    const chosen = [];
    for (const [type, n] of Object.entries(want)) {
      const cands = this.units
        .filter((u) => u.type === type && (u.status === "caserne" || u.status === "patrouille"))
        .map((u) => {
          const node = u.patrol ? u.node : stationNode[u.stationId];
          const turnout = u.patrol ? PATROL_TURNOUT_S : TURNOUT_S;
          const eta = dj[type].time[node];
          return { u, type, node, turnout, eta };
        })
        .filter((c) => Number.isFinite(c.eta))
        .sort((p, q) => p.eta + p.turnout - (q.eta + q.turnout))
        .slice(0, n);
      chosen.push(...cands);
    }

    // regroupement par caserne (ou patrouille) pour le message d'alerte
    const byStation = new Map();
    for (const c of chosen) {
      const k = c.u.stationId;
      if (!byStation.has(k)) byStation.set(k, []);
      byStation.get(k).push(c);
    }
    for (const [sid, list] of byStation) {
      const name = list[0].u.stationName;
      const counts = {};
      list.forEach((c) => { counts[c.type] = (counts[c.type] || 0) + 1; });
      const txt = Object.entries(counts).map(([k, v]) => `${v}×${k}`).join(", ");
      const eta = Math.min(...list.map((c) => c.eta));
      this.log("alert", `ALERTE → ${name} : ${txt}. Trajet estimé ${Math.round(eta / 60)} min + départ ${list[0].turnout / 60} min.`, { incidentId: inc.id, stationId: sid });
    }
    for (const c of chosen) {
      this.assignRoute(c.u, inc, pathFrom(dj[c.type].prev, c.node), c.type, at, c.turnout);
    }
    return chosen.length;
  }

  assignRoute(u, inc, nodePath, type, at = this.t, turnout = TURNOUT_S) {
    const pts = [{ x: u.x, y: u.y, at: 0, cls: "route" }];
    let cum = 0;
    for (let i = 1; i < nodePath.length; i++) {
      const b = this.graph.nodes[nodePath[i]];
      const e = this.graph.adj[nodePath[i - 1]].find((q) => q.to === nodePath[i]);
      cum += e.len / speedMps(type, e.cls);
      pts.push({ x: b.x, y: b.y, at: cum, cls: e.cls });
    }
    // trajet nul (le point d'engagement est la caserne elle-meme) : segment de longueur 0
    if (pts.length === 1) pts.push({ x: u.x, y: u.y, at: 0, cls: "route" });
    u.route = { pts, total: cum, nodes: nodePath };
    u.departAt = at + turnout;
    u.incidentId = inc.id;
    u.status = "alerté";
    u.instruction = `Alerté pour le feu n°${inc.id}. Départ dans ${turnout / 60} min.`;
    inc.units.push(u.id);
  }

  step(dt) {
    if (!this.running || dt <= 0) return;
    const t0 = this.t;
    this.t += dt;
    for (const inc of this.incidents) if (inc.detectedAt === null && this.t >= inc.detectAt) this.detect(inc);
    for (const u of this.units) {
      if (!u.route) continue;
      if (u.status === "alerté" && this.t >= u.departAt) {
        u.status = "en route";
        u.instruction = "En route par l'itinéraire suggéré. Rendez-vous au point d'engagement le plus proche du feu.";
        this.log("depart", `${u.id} part de ${u.stationName} vers le feu n°${u.incidentId}.`, { unitId: u.id, incidentId: u.incidentId });
      }
      if (u.status === "en route") {
        const el = Math.min(this.t - u.departAt, u.route.total);
        this.moveTo(u, el);
        if (el >= u.route.total) {
          u.status = "sur place"; u.speedKmh = 0;
          const inc = this.incidents.find((i) => i.id === u.incidentId);
          if (inc && u.type === "CCF") inc.firstArrivalAt = Math.min(inc.firstArrivalAt ?? Infinity, u.departAt + u.route.total);
          u.instruction = `Sur place, feu n°${u.incidentId}. Attendre les ordres du COS. Les consignes de doctrine applicables, avec leur source et leur statut, s'affichent ci-dessous.`;
          this.log("arrive", `${u.id} arrivé au point d'engagement du feu n°${u.incidentId} (à ${Math.round(inc?.offRoadM ?? 0)} m du départ de feu).`, { unitId: u.id, incidentId: u.incidentId });
        }
      }
    }
    this.fight(dt);
    // points GPS simules : un par periode traversee, avec bruit
    const k0 = Math.floor(t0 / GPS_PERIOD_S), k1 = Math.floor(this.t / GPS_PERIOD_S);
    if (k1 > k0) {
      for (const u of this.units) {
        if (u.status !== "en route" && u.status !== "sur place") continue;
        const [lon, lat] = this.geo.xyToLonLat(u.x + gauss(this.rand) * GPS_SIGMA_M, u.y + gauss(this.rand) * GPS_SIGMA_M);
        u.gps = { lon, lat, t: this.t };
        u.trail.push([u.x, u.y]);
        if (u.trail.length > 400) u.trail.shift();
      }
    }
  }

  /** Lutte (suppression.js) pour les feux detectes ayant des CCF sur place, et demandes de renfort. */
  fight(dt) {
    for (const inc of this.incidents) {
      // sans grille d'arrivee, l'extinction n'est pas modelisee
      if (inc.detectedAt === null || inc.status === "éteint" || !inc.spread?.arrival) continue;
      const nCCF = this.units.filter((u) => u.type === "CCF" && u.status === "sur place" && u.incidentId === inc.id).length;
      if (!nCCF) continue;
      inc.firstArrivalAt ??= this.t;
      const span = Math.min(dt, this.t - inc.firstArrivalAt);
      const out = span > 0 ? stepSuppression(inc, { nCCF, posture: inc.posture ?? null, t: this.t, dt: span, world: this.world }) : null;
      if (out === "contained") {
        inc.status = "maîtrisé";
        this.log("contained", `Feu n°${inc.id} maîtrisé (modèle de lutte : hypothèses). Noyage en cours.`, { incidentId: inc.id });
      } else if (out === "extinguished") {
        inc.status = "éteint";
        this.log("out", `Feu n°${inc.id} éteint. Moyens de nouveau disponibles.`, { incidentId: inc.id });
        this.release(inc);
      } else if (inc.status !== "maîtrisé") this.reinforce(inc);
    }
  }

  reinforce(inc) {
    if (inc.reinforcements >= REINFORCE_MAX || this.t - inc.firstArrivalAt < REINFORCE_AFTER_S * (inc.reinforcements + 1)) return;
    inc.reinforcements++;
    const head = `Feu n°${inc.id} non maîtrisé ${Math.round((this.t - inc.firstArrivalAt) / 60)} min après la première arrivée`;
    this.log("alert", `${head} : demande de renfort (${REINFORCE_CCF}×CCF).`, { incidentId: inc.id });
    if (!this.engage(inc, { CCF: REINFORCE_CCF })) this.log("warn", `Feu n°${inc.id} : aucun renfort disponible ou joignable.`, { incidentId: inc.id });
  }

  /**
   * Feu eteint : les moyens redeviennent disponibles immediatement a leur caserne ou poste
   * (trajet retour non simule, simplification). inc.units garde la liste des moyens engages.
   */
  release(inc) {
    for (const u of this.units) {
      if (u.incidentId !== inc.id) continue;
      u.status = u.patrol ? "patrouille" : "caserne";
      u.x = u.home.x; u.y = u.home.y; u.speedKmh = 0; u.incidentId = null; u.route = null; u.trail = [];
      const [lon, lat] = this.geo.xyToLonLat(u.x, u.y);
      u.gps = { lon, lat, t: this.t };
      u.instruction = u.patrol ? "En patrouille, disponible." : "Disponible à la caserne.";
    }
    this.units = this.units.filter((u) => !(u.retired && u.status === "patrouille"));
  }

  moveTo(u, el) {
    const pts = u.route.pts;
    let i = 1;
    while (i < pts.length - 1 && pts[i].at < el) i++;
    const a = pts[i - 1], b = pts[i];
    const f = b.at > a.at ? Math.min(1, Math.max(0, (el - a.at) / (b.at - a.at))) : 1;
    u.x = a.x + (b.x - a.x) * f; u.y = a.y + (b.y - a.y) * f;
    const segLen = Math.hypot(b.x - a.x, b.y - a.y);
    u.speedKmh = b.at > a.at && el < u.route.total ? (segLen / (b.at - a.at)) * 3.6 : 0;
  }
}
