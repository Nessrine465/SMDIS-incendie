// Flotte de drones d'observation (sans rendu). La flotte, ses performances et ses regles d'emploi
// sont des HYPOTHESES non sourcees. Les drones observent : ils n'agissent pas sur le feu.
import { fireShape, isActiveIncident } from "./maneuvers.js";
import { rng } from "./sim.js";

export const DRONE = {
  count: 4,            // hypothèse
  speedKmh: 90,        // hypothèse
  enduranceMin: 90,    // hypothèse : autonomie en vol
  rechargeMin: 30,     // hypothèse : de vide a plein
  altitudeM: 400,      // hypothèse
  viewRadiusM: 900,    // hypothèse : portee d'observation autour du drone
};

const V = DRONE.speedKmh / 3.6;             // m/s
const ENDURANCE_S = DRONE.enduranceMin * 60;
const RECHARGE_S = DRONE.rechargeMin * 60;
// Regles d'emploi : toutes des hypothèses.
const RESERVE_S = 300;          // marge de batterie a l'atterrissage
const RELIEF_MARGIN_S = 240;    // recouvrement vise entre releve et drone releve
const MIN_FIRST_S = 120;        // temps utile minimal pour un premier envoi
const MIN_RELIEF_S = 1200;      // temps utile minimal vise pour une releve
const TOPUP_BELOW = 0.7;        // feu suivi : un drone libre sous ce niveau va se recharger
const RELEASE_AFTER_S = 900;    // feu sans cellule active : abandon apres ce delai
const SUBSTEP_S = 5;
const TRAIL_PERIOD_S = 30;
const TRAIL_MAX = 120;

const dist = (a, b) => Math.hypot(a.x - b.x, a.y - b.y);
const orbitRadius = (shape) => Math.max(400, shape.radiusM + 250);
const onFire = (d) => d.status === "vers le feu" || d.status === "observation";

export class DroneFleet {
  constructor(world, geo, seed = 1) {
    this.world = world; this.geo = geo; this.seed = seed;
    this.bases = world.stations.map((s) => {
      const [x, y] = geo.lonLatToXY(s.lon, s.lat);
      return { name: s.name, x, y };
    });
    this.homes = this.spreadBases(DRONE.count);
    this.sectors = this.buildSectors();
    this.reset();
  }

  /** Casernes de depart les plus eloignees les unes des autres (choix glouton). */
  spreadBases(n) {
    const mid = {
      x: this.bases.reduce((s, b) => s + b.x, 0) / this.bases.length,
      y: this.bases.reduce((s, b) => s + b.y, 0) / this.bases.length,
    };
    const out = [this.bases.reduce((p, b) => (dist(b, mid) > dist(p, mid) ? b : p))];
    while (out.length < n) {
      const gap = (b) => Math.min(...out.map((o) => dist(o, b)));
      out.push(this.bases.reduce((p, b) => (gap(b) > gap(p) ? b : p)));
    }
    return out;
  }

  /** Secteurs de patrouille : cellules vegetalisees rattachees a la base de depart la plus proche. */
  buildSectors() {
    const { nx, ny } = this.geo;
    const sectors = this.homes.map(() => []);
    for (let r = 2; r < ny; r += 4) {
      for (let c = 2; c < nx; c += 4) {
        if (!(this.world.fuel[r * nx + c] > 0)) continue;
        const [x, y] = this.geo.cellToXY(r, c);
        let best = 0;
        for (let i = 1; i < this.homes.length; i++) {
          if (dist(this.homes[i], { x, y }) < dist(this.homes[best], { x, y })) best = i;
        }
        sectors[best].push({ x, y });
      }
    }
    return sectors.map((s, i) => (s.length ? s : [this.homes[i]]));
  }

  reset() {
    this.t = 0;
    this.fires = new Map();   // incidentId -> {shape, key, inactiveSince, released, seen, visual, noDroneLogged}
    this.drones = this.homes.map((base, i) => ({
      id: `DR-${i + 1}`, status: "patrouille", x: base.x, y: base.y, heading: 0,
      battery: 1 - 0.15 * i,   // hypothèse : charges decalees pour ne pas rentrer tous ensemble
      incidentId: null, base, trail: [],
      sector: i, rand: rng(this.seed * 1009 + i), waypoint: null, trailAt: 0,
    }));
  }

  visualOn(incidentId) {
    return this.drones.some((d) => d.incidentId === incidentId && d.status === "observation");
  }

  step(sim, dtSim) {
    if (sim.t < this.t) this.reset();          // simulation remise a zero
    if (sim.running === false || !(dtSim > 0)) return;
    const n = Math.ceil(dtSim / SUBSTEP_S), h = dtSim / n;
    for (let k = 1; k <= n; k++) {
      this.t = sim.t - dtSim + k * h;
      this.updateFires(sim);
      this.assign(sim);
      for (const d of this.drones) this.advance(sim, d, h);
      this.checkVisual(sim);
    }
    this.t = sim.t;
  }

  updateFires(sim) {
    const known = sim.incidents.filter(isActiveIncident);   // ni non detectes ni eteints
    const ids = new Set(known.map((i) => i.id));
    for (const id of this.fires.keys()) {
      if (!ids.has(id)) { this.fires.delete(id); this.freeDrones(id); }
    }
    for (const inc of known) {
      if (inc.t0 > this.t) continue;
      let f = this.fires.get(inc.id);
      if (!f) {
        f = { shape: null, key: null, inactiveSince: null, released: false, seen: false, visual: false, noDroneLogged: false };
        this.fires.set(inc.id, f);
      }
      const key = Math.floor((this.t - inc.t0) / 60);   // le modele donne des arrivees en minutes
      if (key !== f.key) { f.key = key; f.shape = fireShape(inc, this.t, this.geo, this.world); }
      if (f.shape.active) { f.inactiveSince = null; f.released = false; continue; }
      f.inactiveSince ??= this.t;
      if (!f.released && this.t - f.inactiveSince >= RELEASE_AFTER_S) {
        f.released = true; f.visual = false;
        this.freeDrones(inc.id);
        sim.log("drone", `Feu n°${inc.id} : plus de cellule active dans le modèle, surveillance par drone levée.`, { incidentId: inc.id });
      }
    }
  }

  freeDrones(incidentId) {
    for (const d of this.drones) {
      if (d.incidentId !== incidentId) continue;
      d.incidentId = null; d.status = "patrouille"; d.waypoint = null;
    }
  }

  nearestBase(p) {
    let best = this.bases[0];
    for (const b of this.bases) if (dist(b, p) < dist(best, p)) best = b;
    return best;
  }

  /** Temps d'observation possible (s) si le drone d va (ou est) sur le feu et garde de quoi rentrer. */
  stationTime(d, shape) {
    const c = shape.center, r = orbitRadius(shape);
    const transit = Math.max(0, dist(d, c) - r) / V;
    const back = (dist(c, this.nearestBase(c)) + r) / V;
    return { transit, left: d.battery * ENDURANCE_S - transit - back - RESERVE_S };
  }

  bestCandidate(shape, minLeft) {
    let best = null;
    for (const d of this.drones) {
      if (onFire(d)) continue;
      const s = this.stationTime(d, shape);
      if (s.left < minLeft) continue;
      if (!best || s.transit < best.transit) best = { d, ...s };
    }
    return best;
  }

  /** D'abord un drone par feu non couvert, ensuite les releves. */
  assign(sim) {
    const watched = [...this.fires].filter(([, f]) => !f.released && f.shape.active);
    const covered = new Set(this.drones.filter(onFire).map((d) => d.incidentId));
    for (const [id, f] of watched) {
      if (covered.has(id)) continue;
      const c = this.bestCandidate(f.shape, MIN_FIRST_S);
      if (c) this.send(sim, c, id, f, false);
      else if (!f.noDroneLogged) {
        f.noDroneLogged = true;
        sim.log("drone", `Feu n°${id} : aucun drone disponible pour l'instant, pas de visuel aérien.`, { incidentId: id });
      }
    }
    for (const [id, f] of watched) {
      const mine = this.drones.filter((d) => onFire(d) && d.incidentId === id);
      if (!mine.length) continue;
      const left = Math.max(...mine.map((d) => this.stationTime(d, f.shape).left));
      // feu tres eloigne des casernes : on se contente de 80 % de ce que permet un drone plein
      const centre = f.shape.center;
      const full = ENDURANCE_S - (2 * dist(centre, this.nearestBase(centre))) / V - RESERVE_S;
      const c = this.bestCandidate(f.shape, Math.max(MIN_FIRST_S, Math.min(MIN_RELIEF_S, 0.8 * full)));
      if (c && left <= c.transit + RELIEF_MARGIN_S) this.send(sim, c, id, f, true);
    }
  }

  send(sim, { d, transit }, id, f, relief) {
    d.incidentId = id; d.status = "vers le feu"; d.waypoint = null; f.noDroneLogged = false;
    sim.log("drone", `${d.id} ${relief ? "part en relève" : "envoyé"} sur le feu n°${id} (arrivée estimée ${Math.max(1, Math.round(transit / 60))} min).`, { incidentId: id, droneId: d.id });
  }

  /** Vole en ligne droite vers p pendant h secondes ; renvoie true si p est atteint. */
  flyTo(d, p, h) {
    const dx = p.x - d.x, dy = p.y - d.y, len = Math.hypot(dx, dy), go = V * h;
    if (len > 1e-6) d.heading = Math.atan2(dy, dx);
    if (len <= go) { d.x = p.x; d.y = p.y; return true; }
    d.x += (dx / len) * go; d.y += (dy / len) * go;
    return false;
  }

  goHome(sim, d, base, why) {
    if (why && d.incidentId != null) {
      sim.log("drone", `${d.id} quitte le feu n°${d.incidentId} : ${why} (${base.name}).`, { incidentId: d.incidentId, droneId: d.id });
    }
    d.base = base; d.status = "retour"; d.incidentId = null; d.waypoint = null;
  }

  advance(sim, d, h) {
    if (d.status === "recharge") {
      d.battery = Math.min(1, d.battery + h / RECHARGE_S);
      if (d.battery >= 1) d.status = "patrouille";
      return;
    }
    d.battery = Math.max(0, d.battery - h / ENDURANCE_S);

    if (d.status !== "retour") {
      const near = this.nearestBase(d);
      if (d.battery * ENDURANCE_S <= dist(d, near) / V + RESERVE_S) this.goHome(sim, d, near, "batterie faible, retour pour recharge");
      else if (d.status === "patrouille" && d.battery < TOPUP_BELOW) {
        // feu suivi : se recharger au plus pres pour etre pret a relever
        const f = [...this.fires.values()].find((q) => !q.released && q.shape.active);
        if (f) {
          const atFire = this.nearestBase(f.shape.center);
          this.goHome(sim, d, d.battery * ENDURANCE_S > dist(d, atFire) / V + RESERVE_S ? atFire : near);
        }
      }
    }

    if (d.status === "retour") {
      if (this.flyTo(d, d.base, h)) d.status = "recharge";
    } else if (onFire(d)) {
      this.orbit(d, this.fires.get(d.incidentId).shape, h);
    } else {
      this.patrol(d, h);
    }

    if (this.t - d.trailAt >= TRAIL_PERIOD_S) {
      d.trailAt = this.t;
      d.trail.push([d.x, d.y]);
      if (d.trail.length > TRAIL_MAX) d.trail.shift();
    }
  }

  orbit(d, shape, h) {
    const c = shape.center, r = orbitRadius(shape);
    if (dist(d, c) > r + V * h) {
      this.flyTo(d, c, Math.min(h, (dist(d, c) - r) / V));
    } else {
      const a = Math.atan2(d.y - c.y, d.x - c.x) + Math.min(0.5, (V * h) / r);
      this.flyTo(d, { x: c.x + r * Math.cos(a), y: c.y + r * Math.sin(a) }, h);
    }
    d.status = dist(d, c) <= shape.radiusM + DRONE.viewRadiusM ? "observation" : "vers le feu";
  }

  patrol(d, h) {
    if (!d.waypoint) {
      const cells = this.sectors[d.sector];
      const pick = () => cells[Math.floor(d.rand() * cells.length)];
      let p = pick();
      for (let i = 0; i < 8 && dist(d, p) > 12000; i++) {   // hypothèse : etapes plutot courtes
        const q = pick();
        if (dist(d, q) < dist(d, p)) p = q;
      }
      d.waypoint = p;
    }
    if (this.flyTo(d, d.waypoint, h)) d.waypoint = null;
  }

  checkVisual(sim) {
    for (const [id, f] of this.fires) {
      if (f.released) continue;
      const v = this.visualOn(id);
      if (v === f.visual) continue;
      f.visual = v;
      const text = v
        ? `Feu n°${id} : visuel drone ${f.seen ? "rétabli" : "établi"}.`
        : `Feu n°${id} : visuel drone interrompu.`;
      f.seen ||= v;
      sim.log("drone", text, { incidentId: id });
    }
  }
}
