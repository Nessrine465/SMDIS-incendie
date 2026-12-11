// Manoeuvres : forme du feu, posture tactique par incident et placement des engins arrives (pur, sans DOM).
// Le placement n'agit pas directement sur le feu : l'extinction est calculee par suppression.js
// (nombre de CCF sur place et posture). Les feux non detectes ou eteints sont ignores ici.
// La tete du feu est prise sous le vent (la pente n'est pas prise en compte). Toutes les distances,
// vitesses et delais ci-dessous sont des HYPOTHESES non sourcees.
import { areaAt, sizeClass, windClass } from "./tactics.js";

export const MANEUVER = {
  assumed: true,
  note: "Distances, vitesse de placement et délais : hypothèses non sourcées.",
  postSpeedKmh: 15,     // hypothese : vitesse de placement autour du feu
  ignitionRadiusM: 150, // hypothese : cercle autour du depart sans prevision
  standoffM: 150,       // hypothese : recul par rapport a la lisiere
  spacingM: 150,        // hypothese : espacement entre engins
  safeHeadM: 600,       // hypothese : distance minimale devant la tete par vent fort (T06)
  leadMin: 30,          // hypothese : anticipation de la ligne d'appui
  maxLineM: 3000,       // hypothese : eloignement maximal de la ligne devant la tete
  backM: 500,           // hypothese : retrait du commandement derriere l'arriere du feu
  retreatM: 900,        // hypothese : point de repli derriere l'arriere du feu
  snapM: 400,           // hypothese : rayon de recherche d'une route ou piste pour la ligne d'appui
};
const SUBSTEP_S = 30, MOVE_M = 40, ARRIVED_M = 5;

export const POSTURES = [
  { id: "directe", label: "Attaque directe", description: "Engins au contact : tête, flancs et arrière. Feu naissant ou petit, jamais par vent fort.", rules: ["T01", "T05"] },
  { id: "flanc", label: "Attaque de flanc", description: "Engins sur les flancs, en remontant vers la tête.", rules: ["T04", "T02", "T06"] },
  { id: "appui", label: "Tenir une ligne d'appui", description: "Engins en travers de l'axe du vent, à distance devant la tête, en attente du feu.", rules: ["T14", "T06"] },
  { id: "repli", label: "Repli", description: "Engins regroupés en arrière du feu, au vent.", rules: ["T03", "T16"] },
];
const LABEL = Object.fromEntries(POSTURES.map((p) => [p.id, p.label]));

/** Feu connu de l'operateur et pas encore eteint (un objet sans `detectedAt` compte comme detecte). */
export const isActiveIncident = (inc) => inc.detectedAt !== null && inc.status !== "éteint";

// ---- forme du feu ----------------------------------------------------------
const cache = new WeakMap(); // arrival[] -> { cells triees, shapes par minute }
const windAxis = (inc) => {
  const a = ((inc.params?.wind_dir_deg ?? 0) * Math.PI) / 180; // direction VERS laquelle souffle le vent
  return [Math.sin(a), Math.cos(a)];
};

function circleShape(inc, active) {
  const [ux, uy] = windAxis(inc), r = MANEUVER.ignitionRadiusM, { x, y } = inc;
  return {
    active, center: { x, y }, radiusM: r,
    head: { x: x + ux * r, y: y + uy * r }, rear: { x: x - ux * r, y: y - uy * r },
    left: { x: x - uy * r, y: y + ux * r }, right: { x: x + uy * r, y: y - ux * r },
  };
}
const copyShape = (s) => ({ active: s.active, radiusM: s.radiusM, center: { ...s.center }, head: { ...s.head }, rear: { ...s.rear }, left: { ...s.left }, right: { ...s.right } });

/** Forme du front actif a l'instant t (s). Sans prevision : petit cercle autour du depart. */
export function fireShape(incident, t, geo, world) {
  const arr = incident.spread?.arrival;
  if (!arr) return circleShape(incident, true);
  let c = cache.get(arr);
  if (!c) {
    const cells = [];
    for (let i = 0; i < arr.length; i++) if (arr[i] >= 0) cells.push(i);
    cells.sort((a, b) => arr[a] - arr[b]);
    cache.set(arr, (c = { cells, shapes: new Map() }));
  }
  const min = Math.floor(Math.max(0, (t - incident.t0) / 60)); // arrival est en minutes entieres
  const key = `${min}|${incident.x}|${incident.y}|${incident.params?.wind_dir_deg}`;
  const hit = c.shapes.get(key);
  if (hit) return copyShape(hit);

  const burn = incident.spread.fuel_burn_min, burning = [], reached = [];
  for (const i of c.cells) {
    if (arr[i] > min) break;
    reached.push(i);
    if (min - arr[i] < (burn?.[world.fuel[i]] ?? 0)) burning.push(i);
  }
  const list = burning.length ? burning : reached;
  let shape;
  if (!list.length) shape = circleShape(incident, false);
  else {
    const pts = list.map((i) => geo.cellToXY(Math.floor(i / geo.nx), i % geo.nx));
    const cx = pts.reduce((s, p) => s + p[0], 0) / pts.length, cy = pts.reduce((s, p) => s + p[1], 0) / pts.length;
    const [ux, uy] = windAxis(incident), half = geo.cell / 2;
    let hi = 0, lo = 0, lf = 0, rt = 0, rad = 0;
    for (const [x, y] of pts) {
      const s = (x - cx) * ux + (y - cy) * uy, l = -(x - cx) * uy + (y - cy) * ux;
      hi = Math.max(hi, s); lo = Math.min(lo, s); lf = Math.max(lf, l); rt = Math.min(rt, l);
      rad = Math.max(rad, Math.hypot(x - cx, y - cy));
    }
    const at = (s, l) => ({ x: cx + ux * s - uy * l, y: cy + uy * s + ux * l });
    shape = { active: burning.length > 0, center: { x: cx, y: cy }, radiusM: rad + half, head: at(hi + half, 0), rear: at(lo - half, 0), left: at(0, lf + half), right: at(0, rt - half) };
  }
  if (c.shapes.size >= 256) c.shapes.clear();
  c.shapes.set(key, shape);
  return copyShape(shape);
}

// ---- reperes ---------------------------------------------------------------
/** Repere du vent centre sur le depart : s = le long du vent, l = vers la gauche. */
function frame(inc, shape) {
  const [ux, uy] = windAxis(inc);
  const sl = (p) => [(p.x - inc.x) * ux + (p.y - inc.y) * uy, -(p.x - inc.x) * uy + (p.y - inc.y) * ux];
  const xy = (s, l) => ({ x: inc.x + ux * s - uy * l, y: inc.y + uy * s + ux * l });
  const head = sl(shape.head)[0], rear = sl(shape.rear)[0], left = sl(shape.left)[1], right = sl(shape.right)[1];
  return { sl, xy, head, rear, left, right, mid: (left + right) / 2 };
}

export class TacticalCommand {
  constructor(world, geo, graph) { this.world = world; this.geo = geo; this.graph = graph; this.reset(); }

  reset() { this.sim = null; this.records = new Map(); }

  cellIndex(x, y) {
    const [rf, cf] = this.geo.xyToCell(x, y);
    const r = Math.round(rf), c = Math.round(cf);
    return r < 0 || c < 0 || r >= this.geo.ny || c >= this.geo.nx ? -1 : r * this.geo.nx + c;
  }

  burningAt(x, y, t) {
    const i = this.cellIndex(x, y);
    return this.sim.incidents.filter(isActiveIncident).some((inc) => {
      const arr = inc.spread?.arrival;
      if (!arr) return Math.hypot(x - inc.x, y - inc.y) <= MANEUVER.ignitionRadiusM;
      if (i < 0 || arr[i] < 0) return false;
      const age = (t - inc.t0) / 60 - arr[i];
      return age >= 0 && age < (inc.spread.fuel_burn_min?.[this.world.fuel[i]] ?? 0);
    });
  }

  water(x, y) {
    const i = this.cellIndex(x, y);
    return i < 0 || (this.world.fuel[i] === 0 && this.world.heightmap[i] <= 0);
  }

  /** Zone devant la tete interdite par vent fort (T06). */
  headZone(x, y, t) {
    return this.sim.incidents.filter(isActiveIncident).some((inc) => {
      if (windClass(inc.params.wind_kmh) !== "fort") return false;
      const shape = fireShape(inc, t, this.geo, this.world);
      if (!shape.active) return false;
      const f = frame(inc, shape), [s, l] = f.sl({ x, y });
      return s > f.head && s - f.head < MANEUVER.safeHeadM && l > f.right && l < f.left;
    });
  }

  // ---- doctrine ------------------------------------------------------------
  context(inc, t) {
    return { vent: windClass(inc.params.wind_kmh), taille: sizeClass(areaAt(inc.spread, (t - inc.t0) / 60)) };
  }

  allowed({ vent, taille }) {
    const direct = (vent === "faible" || vent === "modere") && (taille === "naissant" || taille === "petit");
    return { directe: direct, flanc: true, appui: true, repli: true };
  }

  auto({ vent, taille }) {
    const v = vent === "modere" ? "modéré" : vent ?? "inconnu";
    const ctx = `Vent ${v}, taille ${taille ?? "inconnue (pas de prévision)"}`;
    const tail = " Seuils : hypothèses ; enjeux et accès non évalués.";
    const out = (id, why) => ({ id, reason: `${ctx} : ${why}${tail}` });
    if (taille === "naissant" && vent === "fort") return out("flanc", "feu naissant, attaque par l'arrière et les flancs, jamais devant la tête (T02, T06).");
    if (taille === "naissant" && vent) return out("directe", "attaque immédiate (T01).");
    if ((taille === "petit" || taille === "moyen") && (vent === "faible" || vent === "modere")) return out("flanc", "attaque de flanc (T04).");
    if (vent === "fort") return out("appui", "pas d'attaque de front, attente sur une zone d'appui (T06, T14).");
    if (taille === "grand" && vent === "modere") return out("appui", "ligne d'appui statique (T14).");
    return out("appui", "cas non couvert par une règle, ligne d'appui par prudence (hypothèse inspirée de T14).");
  }

  record(inc) {
    let rec = this.records.get(inc.id);
    if (!rec || rec.inc !== inc) this.records.set(inc.id, (rec = { inc, chosen: "auto", order: [], line: null, plan: null, logged: null }));
    return rec;
  }

  setPosture(incidentId, postureId) {
    const inc = this.sim?.incidents.find((i) => i.id === incidentId);
    if (!inc || !isActiveIncident(inc) || (postureId !== "auto" && !LABEL[postureId])) return false;
    if (postureId !== "auto" && !this.allowed(this.context(inc, this.sim.t))[postureId]) return false;
    const rec = this.record(inc);
    if (rec.chosen === postureId) return true;
    rec.chosen = postureId; rec.line = null;
    this.plan(rec, this.sim.t);
    this.sim.log("tactic", `Feu n°${inc.id} : posture ${postureId === "auto" ? `automatique (${LABEL[rec.plan.posture]})` : `ordonnée : ${LABEL[postureId]}`}.`, { incidentId: inc.id });
    rec.logged = rec.plan.posture;
    return true;
  }

  // ---- plan ------------------------------------------------------------------
  onSite(rec) {
    const here = this.sim.units.filter((u) => u.status === "sur place" && u.incidentId === rec.inc.id);
    rec.order = rec.order.filter((id) => here.some((u) => u.id === id));
    for (const u of here) if (!rec.order.includes(u.id)) rec.order.push(u.id);
    return rec.order.map((id) => here.find((u) => u.id === id));
  }

  plan(rec, t) {
    const inc = rec.inc, ctx = this.context(inc, t), allowed = this.allowed(ctx), units = this.onSite(rec);
    if (rec.chosen !== "auto" && !allowed[rec.chosen]) {
      this.sim.log("tactic", `Feu n°${inc.id} : ${LABEL[rec.chosen]} n'est plus autorisée (le feu ou le vent ne le permet pas), retour en automatique.`, { incidentId: inc.id });
      rec.chosen = "auto";
    }
    const auto = this.auto(ctx);
    const posture = rec.chosen === "auto" ? auto.id : rec.chosen;
    const reason = rec.chosen === "auto" ? auto.reason
      : `Posture choisie par l'opérateur : ${LABEL[posture]} (${POSTURES.find((p) => p.id === posture).rules.join(", ")}). Avis automatique : ${auto.reason}`;
    const shape = fireShape(inc, t, this.geo, this.world);
    const plan = { posture, chosen: rec.chosen, reason, allowed, shape, posts: [], lines: [] };
    rec.plan = plan;
    if (!shape.active) {
      plan.reason = "Plus de cellule en feu dans le modèle : surveillance des lisières (T27, T28).";
      plan.posts = units.map((u) => ({ unitId: u.id, x: u.x, y: u.y, role: "Surveillance des lisières" }));
      return plan;
    }
    this.layout(rec, t, plan, units);
    return plan;
  }

  layout(rec, t, plan, units) {
    const M = MANEUVER, inc = rec.inc, { posture, shape } = plan;
    const f = frame(inc, shape), strong = windClass(inc.params.wind_kmh) === "fort";
    const fighters = units.filter((u) => u.type === "CCF"), others = units.filter((u) => u.type !== "CCF");
    const used = new Set();
    const ok = (p) => {
      if (this.water(p.x, p.y) || this.burningAt(p.x, p.y, t) || this.headZone(p.x, p.y, t)) return false;
      const s = f.sl(p)[0];
      return !strong || s <= f.head || (posture === "appui" && s - f.head >= M.safeHeadM);
    };
    // poste non sur : on s'eloigne du feu ; a defaut on gagne la cellule sure la plus proche
    const place = (u, p, role) => {
      const dx = p.x - shape.center.x, dy = p.y - shape.center.y, d = Math.hypot(dx, dy) || 1;
      let q = p, k = 0;
      while (!ok(q) && k < 40) { k++; q = { x: p.x + (dx / d) * k * 60, y: p.y + (dy / d) * k * 60 }; }
      if (!ok(q)) {
        const safe = this.blocked(u.x, u.y, t) ? this.escape(u, t) : null;
        q = safe ?? { x: u.x, y: u.y };
        role = safe ? "Mise en sécurité (aucun poste sûr)" : "Attente (aucun poste sûr trouvé)";
      }
      plan.posts.push({ unitId: u.id, x: q.x, y: q.y, role });
    };
    const behind = (k, n, dist) => f.xy(f.rear - dist, f.mid + (k - (n - 1) / 2) * M.spacingM);

    if (posture === "repli") {
      units.forEach((u, k) => place(u, behind(k, units.length, M.retreatM), "Repli"));
      plan.lines.push({ kind: "repli", points: [f.xy(f.rear, f.mid), f.xy(f.rear - M.retreatM, f.mid)] });
      return;
    }
    others.forEach((u, k) => place(u, behind(k, others.length, M.backM), u.type === "VLHR" ? "Commandement (en retrait)" : "Soutien (en retrait)"));

    if (posture === "appui") {
      const half = (Math.max(fighters.length, 3) * M.spacingM) / 2;
      // la ligne reste fixe ; elle n'est reportee que si la tete s'en approche trop
      if (rec.line == null || rec.line - f.head < M.safeHeadM) {
        const later = frame(inc, fireShape(inc, t + M.leadMin * 60, this.geo, this.world)).head;
        const moved = rec.line != null;
        rec.line = f.head + Math.min(M.maxLineM, Math.max(M.safeHeadM + M.standoffM, later - f.head + M.safeHeadM));
        if (moved && units.length) this.sim.log("tactic", `Feu n°${inc.id} : la tête approche, ligne d'appui reportée plus loin sous le vent (T06).`, { incidentId: inc.id });
      }
      fighters.forEach((u, k) => {
        const p = f.xy(rec.line, f.mid + (k - (fighters.length - 1) / 2) * M.spacingM);
        let best = null, bd = M.snapM;
        this.graph?.nodes.forEach((n, i) => {
          const d = Math.hypot(n.x - p.x, n.y - p.y);
          if (d <= bd && !used.has(i) && f.sl(n)[0] - f.head >= M.safeHeadM && ok(n)) { best = i; bd = d; }
        });
        if (best == null) return place(u, p, `Ligne d'appui n°${k + 1} (hors route)`);
        used.add(best);
        place(u, { x: this.graph.nodes[best].x, y: this.graph.nodes[best].y }, `Ligne d'appui n°${k + 1} (sur route ou piste)`);
      });
      plan.lines.push({ kind: "appui", points: [f.xy(rec.line, f.mid - half), f.xy(rec.line, f.mid + half)] });
      return;
    }

    // directe / flanc
    const side = (left) => (left ? f.left + M.standoffM : f.right - M.standoffM);
    const front = strong ? f.head - M.standoffM : f.head;
    const slots = [];
    if (posture === "directe") slots.push([f.head + M.standoffM, f.mid, "Tête du feu"]);
    if (posture === "flanc" && strong && this.context(inc, t).taille === "naissant") slots.push([f.rear - M.standoffM, f.mid, "Arrière du feu"]);
    for (let k = 0; slots.length < fighters.length; k++) {
      const left = k % 2 === 0, row = Math.floor(k / 2);
      if (posture === "directe" && k === 2) { slots.push([f.rear - M.standoffM, f.mid, "Arrière du feu"]); }
      slots.push([front - row * M.spacingM, side(left), left ? "Flanc gauche" : "Flanc droit"]);
    }
    fighters.forEach((u, k) => place(u, f.xy(slots[k][0], slots[k][1]), slots[k][2]));
    for (const left of [true, false]) plan.lines.push({ kind: "flanc", points: [f.xy(f.rear, side(left)), f.xy(front, side(left))] });
  }

  // ---- deplacement -------------------------------------------------------------
  blocked(x, y, t) { return this.water(x, y) || this.burningAt(x, y, t) || this.headZone(x, y, t); }

  /** Point de passage vers `goal` en contournant les cellules interdites (parcours en largeur sur la grille). */
  waypoint(u, goal, t) {
    const { nx, ny, cell } = this.geo;
    const clear = (p) => {
      const n = Math.ceil(Math.hypot(p.x - u.x, p.y - u.y) / (cell / 6));
      for (let k = 1; k <= n; k++) if (this.blocked(u.x + ((p.x - u.x) * k) / n, u.y + ((p.y - u.y) * k) / n, t)) return false;
      return true;
    };
    if (clear(goal)) return goal;
    const from = this.cellIndex(u.x, u.y), to = this.cellIndex(goal.x, goal.y);
    if (from < 0 || to < 0) return null;
    const rc = (i) => [Math.floor(i / nx), i % nx];
    const xy = (i) => { const [x, y] = this.geo.cellToXY(...rc(i)); return { x, y }; };
    const [r0, c0] = rc(from), [r1, c1] = rc(to), pad = 15;
    const rMin = Math.max(0, Math.min(r0, r1) - pad), rMax = Math.min(ny - 1, Math.max(r0, r1) + pad);
    const cMin = Math.max(0, Math.min(c0, c1) - pad), cMax = Math.min(nx - 1, Math.max(c0, c1) + pad);
    const free = new Map();
    const open = (r, c) => {
      if (r < rMin || r > rMax || c < cMin || c > cMax) return false;
      const i = r * nx + c;
      if (!free.has(i)) { const p = xy(i); free.set(i, i === to || !this.blocked(p.x, p.y, t)); }
      return free.get(i);
    };
    const prev = new Map([[from, from]]), queue = [from];
    for (let q = 0; q < queue.length && !prev.has(to); q++) {
      const [r, c] = rc(queue[q]);
      for (const [dr, dc] of [[-1, 0], [1, 0], [0, -1], [0, 1], [-1, -1], [-1, 1], [1, -1], [1, 1]]) {
        const i = (r + dr) * nx + c + dc;
        if (prev.has(i) || !open(r + dr, c + dc)) continue;
        if (dr && dc && (!open(r + dr, c) || !open(r, c + dc))) continue;
        prev.set(i, queue[q]); queue.push(i);
      }
    }
    if (!prev.has(to)) return null;
    let i = to;
    while (prev.get(i) !== from && i !== from) i = prev.get(i);
    const next = xy(i);
    return clear(next) ? next : xy(from);
  }

  /** Centre de la cellule sure la plus proche (engin rattrape par le feu). */
  escape(u, t) {
    for (let d = 100; d <= 12000; d += 100) {
      for (let k = 0; k < 16; k++) {
        const x = u.x + d * Math.cos((k * Math.PI) / 8), y = u.y + d * Math.sin((k * Math.PI) / 8);
        if (!this.blocked(x, y, t)) return { x, y };
      }
    }
    return null;
  }

  move(u, post, h, t) {
    let budget = (MANEUVER.postSpeedKmh / 3.6) * h, moved = 0, way = null;
    while (budget > 1e-6) {
      // un engin en danger se degage d'abord, meme s'il est deja « a son poste »
      const escaping = this.burningAt(u.x, u.y, t) || this.headZone(u.x, u.y, t);
      if (!escaping && Math.hypot(post.x - u.x, post.y - u.y) <= ARRIVED_M) break;
      if (!way || Math.hypot(way.x - u.x, way.y - u.y) <= ARRIVED_M) {
        way = escaping ? this.escape(u, t) : this.waypoint(u, post, t);
        if (!way || Math.hypot(way.x - u.x, way.y - u.y) <= 1e-6) break;
      }
      const d = Math.hypot(way.x - u.x, way.y - u.y), s = Math.min(budget, d, MOVE_M);
      const x = u.x + ((way.x - u.x) / d) * s, y = u.y + ((way.y - u.y) / d) * s;
      // jamais d'une zone sure vers une cellule en feu ; la sortie du feu reste permise
      if (this.burningAt(x, y, t) && !this.burningAt(u.x, u.y, t)) break;
      u.x = x; u.y = y; budget -= s; moved += s;
    }
    return moved;
  }

  step(sim, dtSim) {
    this.sim = sim;
    for (const [id, rec] of this.records) if (!sim.incidents.includes(rec.inc) || !isActiveIncident(rec.inc)) this.records.delete(id);
    for (const inc of sim.incidents.filter(isActiveIncident)) {
      const rec = this.record(inc);
      if (!sim.running || !(dtSim > 0)) { this.plan(rec, sim.t); continue; }
      const units = this.onSite(rec);
      // temps reellement passe sur place pendant ce pas (arrivee possible en cours de pas)
      const avail = units.map((u) => Math.max(0, Math.min(dtSim, u.route ? sim.t - (u.departAt + u.route.total) : dtSim)));
      const span = Math.max(0, ...avail), n = Math.max(1, Math.ceil(span / SUBSTEP_S)), h = span / n;
      const moved = units.map(() => 0);
      for (let k = 1; k <= n; k++) {
        const t = sim.t - span + k * h;
        const plan = this.plan(rec, t);
        units.forEach((u, i) => {
          const dt = Math.min(h, avail[i] - (span - k * h));
          const post = plan.posts.find((p) => p.unitId === u.id);
          if (post && dt > 0) moved[i] += this.move(u, post, dt, t);
        });
      }
      const plan = this.plan(rec, sim.t);
      units.forEach((u, i) => {
        const post = plan.posts.find((p) => p.unitId === u.id);
        if (!post) return;
        const going = Math.hypot(post.x - u.x, post.y - u.y) > ARRIVED_M;
        u.speedKmh = going && moved[i] > 0 ? MANEUVER.postSpeedKmh : 0;
        u.instruction = `Feu n°${inc.id}, ${LABEL[plan.posture]} : ${going ? "rejoindre le poste" : "tenir le poste"} « ${post.role} ». Placement simulé (hypothèse) : la position est sans effet sur le feu.`;
      });
      if (units.length && rec.logged !== plan.posture) {
        rec.logged = plan.posture;
        sim.log("tactic", `Feu n°${inc.id} : ${LABEL[plan.posture]}. ${plan.reason}`, { incidentId: inc.id });
      }
    }
  }

  state(incidentId) {
    const inc = this.sim?.incidents.find((i) => i.id === incidentId);
    if (!inc || !isActiveIncident(inc)) return null;
    const rec = this.record(inc);
    const p = rec.plan ?? this.plan(rec, this.sim.t);
    return {
      posture: p.posture, chosen: p.chosen, reason: p.reason, allowed: { ...p.allowed }, shape: copyShape(p.shape),
      posts: p.posts.map((q) => ({ ...q })), lines: p.lines.map((l) => ({ kind: l.kind, points: l.points.map((q) => ({ ...q })) })),
    };
  }
}
