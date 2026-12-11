// Couverture avant / apres : acces en <= 20 min depuis une caserne, et vue depuis une vigie ou une caserne.
// Module pur (ni DOM ni three). Memes definitions que sim/firesim/coverage.py.
// Routes nouvelles, patrouilles et drones sont des HYPOTHESES de modele, pas une recommandation operationnelle.
// La visibilite est une simple distance : le masquage par le relief n'est PAS calcule.
import RULES from "./dispatch_rules.json" with { type: "json" };
import { Heap, planPatrols } from "./patrols.js";

export const COVERAGE = {
  thresholdMin: 20, vigieClearKm: 20.6, vigieHazeKm: 13.4, // Rego & Catry 2006
  caserneViewKm: 3 /* hypothese : vue directe autour d'une caserne, non sourcee */,
  droneRadiusKm: 5 /* hypothese */, newRoadClass: "secondaire" /* hypothese */,
  maxRoadKm: 4, maxGradePct: 12 /* hypothese */,
  leashMin: 3 /* hypothese : ronde a <= 3 min de conduite du poste */,
};

const S = RULES.ccf_speed_kmh;
const MS = { route: S.route / 3.6, secondaire: (S.secondaire_factor * S.route) / 3.6, piste: S.piste / 3.6 };
const OFF_MS = 5 / 3.6; // jambe hors route a pied
const KNN = 6;
const T = COVERAGE.thresholdMin * 60;
const BIN = 500;                        // m, index spatial des noeuds
const STEP = 200;                       // m, pas d'echantillonnage d'une route nouvelle
const MAX_SEG_GRADE = 2 * COVERAGE.maxGradePct; // troncon "beaucoup plus raide"

// Aucune donnee d'occupation du sol : on ecarte au moins les deux aeroports (position approximative).
const NO_BUILD = [{ lon: 8.8029, lat: 41.9236, radiusM: 1500 }, { lon: 9.0973, lat: 41.5006, radiusM: 1500 }];

const tick = () => new Promise((resolve) => setTimeout(resolve, 0));

export class CoverageModel {
  constructor(world, geo, graph) {
    if (!world?.fuel || !world.heightmap || !graph?.nodes?.length) throw new Error("CoverageModel : monde ou graphe invalide");
    this.world = world; this.geo = geo; this.graph = graph;
    const { nx, ny, cell } = geo;
    this.cellKm2 = (cell / 1000) ** 2;

    // population : cellules combustibles du departement
    const idx = [];
    this.cellK = new Int32Array(nx * ny).fill(-1);
    for (let i = 0; i < nx * ny; i++) {
      if (world.fuel[i] > 0 && (!world.mask || world.mask[i] > 0)) { this.cellK[i] = idx.length; idx.push(i); }
    }
    this.cellIdx = Int32Array.from(idx);
    this.nCells = idx.length;

    this._buildCsr();
    this._buildBins();
    this._linkCells();
    this.nodeT = this._stationTimes();
    this.cellOk = this._cellAccess(this.nodeT);
  }

  _buildCsr() {
    const { adj } = this.graph, n = adj.length;
    const start = new Int32Array(n + 1);
    for (let i = 0; i < n; i++) start[i + 1] = start[i] + adj[i].length;
    const to = new Int32Array(start[n]), w = new Float64Array(start[n]);
    for (let i = 0, p = 0; i < n; i++) for (const e of adj[i]) {
      const v = MS[e.cls] || 0;
      to[p] = e.to; w[p++] = v > 0 ? Math.max(e.len / v, 1e-3) : Infinity;
    }
    this.start = start; this.to = to; this.w = w;
    this.nodeX = Float64Array.from(this.graph.nodes, (p) => p.x);
    this.nodeY = Float64Array.from(this.graph.nodes, (p) => p.y);
  }

  _buildBins() {
    const { nodeX: X, nodeY: Y } = this;
    let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
    for (let i = 0; i < X.length; i++) {
      x0 = Math.min(x0, X[i]); x1 = Math.max(x1, X[i]); y0 = Math.min(y0, Y[i]); y1 = Math.max(y1, Y[i]);
    }
    const w = Math.floor((x1 - x0) / BIN) + 1, h = Math.floor((y1 - y0) / BIN) + 1;
    const bins = Array.from({ length: w * h }, () => []);
    for (let i = 0; i < X.length; i++) bins[Math.floor((Y[i] - y0) / BIN) * w + Math.floor((X[i] - x0) / BIN)].push(i);
    this.bins = { x0, y0, w, h, list: bins };
  }

  _eachNodeNear(x, y, radius, fn) {
    const { x0, y0, w, h, list } = this.bins;
    const c0 = Math.max(0, Math.floor((x - radius - x0) / BIN)), c1 = Math.min(w - 1, Math.floor((x + radius - x0) / BIN));
    const r0 = Math.max(0, Math.floor((y - radius - y0) / BIN)), r1 = Math.min(h - 1, Math.floor((y + radius - y0) / BIN));
    for (let r = r0; r <= r1; r++) for (let c = c0; c <= c1; c++) {
      for (const i of list[r * w + c]) {
        const d = Math.hypot(this.nodeX[i] - x, this.nodeY[i] - y);
        if (d <= radius) fn(i, d);
      }
    }
  }

  /** 6 noeuds les plus proches de chaque cellule, et index inverse noeud -> cellules. */
  _linkCells() {
    const { nCells, nodeX: X, nodeY: Y, geo } = this;
    const k = Math.min(KNN, X.length);
    const near = new Int32Array(nCells * k), off = new Float64Array(nCells * k);
    const reach = new Float64Array(nCells); // distance au 6e noeud (m)
    const { x0, y0, w, h, list } = this.bins;
    const bd = new Float64Array(k), bi = new Int32Array(k);
    for (let c = 0; c < nCells; c++) {
      const i = this.cellIdx[c];
      const [x, y] = geo.cellToXY(Math.floor(i / geo.nx), i % geo.nx);
      const bx = Math.floor((x - x0) / BIN), by = Math.floor((y - y0) / BIN);
      bd.fill(Infinity);
      for (let ring = 0; ; ring++) {
        for (let r = by - ring; r <= by + ring; r++) {
          if (r < 0 || r >= h) continue;
          const step = r === by - ring || r === by + ring ? 1 : 2 * ring;
          for (let q = bx - ring; q <= bx + ring; q += step || 1) {
            if (q < 0 || q >= w) continue;
            for (const nd of list[r * w + q]) {
              const d = (X[nd] - x) ** 2 + (Y[nd] - y) ** 2;
              if (d >= bd[k - 1]) continue;
              let j = k - 1;
              while (j > 0 && bd[j - 1] > d) { bd[j] = bd[j - 1]; bi[j] = bi[j - 1]; j--; }
              bd[j] = d; bi[j] = nd;
            }
          }
        }
        // tout noeud hors des anneaux visites est a plus de ring * BIN
        if (bd[k - 1] <= (ring * BIN) ** 2 || ring > w + h) break;
      }
      for (let j = 0; j < k; j++) { near[c * k + j] = bi[j]; off[c * k + j] = Math.sqrt(bd[j]) / OFF_MS; }
      reach[c] = Math.sqrt(bd[k - 1]);
    }
    this.k = k; this.near = near; this.off = off; this.reach = reach;

    const start = new Int32Array(X.length + 1);
    for (let p = 0; p < near.length; p++) start[near[p] + 1]++;
    for (let i = 0; i < X.length; i++) start[i + 1] += start[i];
    const fill = start.slice(), cells = new Int32Array(near.length), offs = new Float64Array(near.length);
    for (let p = 0; p < near.length; p++) {
      const q = fill[near[p]]++;
      cells[q] = Math.floor(p / k); offs[q] = off[p];
    }
    this.inv = { start, cells, offs };
  }

  _stationTimes() {
    const time = new Float64Array(this.nodeX.length).fill(Infinity), heap = new Heap();
    for (const s of this.world.stations) { time[s.node] = 0; heap.push(0, s.node); }
    while (heap.size) {
      const u = heap.pop(), d = heap.key;
      if (d > time[u]) continue;
      for (let p = this.start[u]; p < this.start[u + 1]; p++) {
        const v = this.to[p], nd = d + this.w[p];
        if (nd < time[v]) { time[v] = nd; heap.push(nd, v); }
      }
    }
    return time;
  }

  _cellAccess(nodeT) {
    const { nCells, k, near, off } = this, ok = new Uint8Array(nCells);
    for (let c = 0; c < nCells; c++) {
      for (let p = c * k; p < (c + 1) * k; p++) if (nodeT[near[p]] + off[p] <= T) { ok[c] = 1; break; }
    }
    return ok;
  }

  /** Cellules vues : portee des vigies, plus un rayon autour de chaque caserne. */
  _view(haze, stationKm) {
    const seen = this._towerView(haze);
    if (stationKm > 0) for (const s of this.world.stations) {
      const [x, y] = this.geo.lonLatToXY(s.lon, s.lat);
      this._eachCellIn(x, y, stationKm * 1000, (c) => { seen[c] = 1; });
    }
    return seen;
  }

  _towerView(haze) {
    const range = 1000 * (haze ? COVERAGE.vigieHazeKm : COVERAGE.vigieClearKm);
    const seen = new Uint8Array(this.nCells);
    for (const t of this.world.towers || []) {
      const [x, y] = this.geo.lonLatToXY(t.lon, t.lat);
      this._eachCellIn(x, y, range, (c) => { seen[c] = 1; });
    }
    return seen;
  }

  /** Cellules de la population dont le centre est a moins de `radius` m de (x, y). */
  _eachCellIn(x, y, radius, fn) {
    const { nx, ny, cell } = this.geo;
    const rc = ny / 2 - y / cell - 0.5, cc = nx / 2 + x / cell - 0.5, rad = radius / cell;
    for (let r = Math.max(0, Math.ceil(rc - rad)); r <= Math.min(ny - 1, Math.floor(rc + rad)); r++) {
      const half = Math.sqrt(Math.max(0, rad * rad - (r - rc) ** 2));
      for (let q = Math.max(0, Math.ceil(cc - half)); q <= Math.min(nx - 1, Math.floor(cc + half)); q++) {
        const k = this.cellK[r * nx + q];
        if (k >= 0) fn(k, Math.hypot(q - cc, r - rc) * cell);
      }
    }
  }

  _result(access, seen) {
    const cells = new Uint8Array(this.geo.nx * this.geo.ny);
    let a = 0, v = 0, b = 0;
    for (let c = 0; c < this.nCells; c++) {
      cells[this.cellIdx[c]] = 4 | (access[c] ? 1 : 0) | (seen[c] ? 2 : 0);
      a += access[c]; v += seen[c]; b += access[c] & seen[c];
    }
    const pct = (n) => (this.nCells ? (100 * n) / this.nCells : 0);
    return { cells, pctAccess: pct(a), pctView: pct(v), pctBoth: pct(b), areaKm2: this.nCells * this.cellKm2 };
  }

  baseline({ haze = false, stationKm = COVERAGE.caserneViewKm } = {}) {
    return this._result(this.cellOk, this._view(haze, stationKm));
  }

  // ---------------------------------------------------------------- routes nouvelles

  _height(x, y) {
    const { nx, ny, cell } = this.geo, hm = this.world.heightmap;
    const r = Math.max(0, Math.min(ny - 1, ny / 2 - y / cell - 0.5)), c = Math.max(0, Math.min(nx - 1, nx / 2 + x / cell - 0.5));
    const r0 = Math.floor(r), c0 = Math.floor(c), r1 = Math.min(ny - 1, r0 + 1), c1 = Math.min(nx - 1, c0 + 1);
    const fr = r - r0, fc = c - c0, h = (i, j) => Math.max(0, hm[i * nx + j]);
    return (h(r0, c0) * (1 - fc) + h(r0, c1) * fc) * (1 - fr) + (h(r1, c0) * (1 - fc) + h(r1, c1) * fc) * fr;
  }

  _onLand(x, y) {
    const { nx, ny, cell } = this.geo;
    const r = Math.round(ny / 2 - y / cell - 0.5), c = Math.round(nx / 2 + x / cell - 0.5);
    if (r < 0 || r >= ny || c < 0 || c >= nx) return false;
    return this.world.heightmap[r * nx + c] > 0 && (!this.world.mask || this.world.mask[r * nx + c] > 0);
  }

  /** Longueur et pente d'un trace droit ; null s'il viole une contrainte. */
  _checkLink(ax, ay, bx, by) {
    const len = Math.hypot(bx - ax, by - ay);
    if (len < STEP || len > COVERAGE.maxRoadKm * 1000) return null;
    const fine = Math.ceil(len / 50);
    const zones = NO_BUILD.map((z) => [...this.geo.lonLatToXY(z.lon, z.lat), z.radiusM]);
    for (let i = 0; i <= fine; i++) {
      const x = ax + ((bx - ax) * i) / fine, y = ay + ((by - ay) * i) / fine;
      if (!this._onLand(x, y) || zones.some(([zx, zy, r]) => Math.hypot(x - zx, y - zy) < r)) return null;
    }
    const n = Math.ceil(len / STEP), seg = len / n;
    let climb = 0, prev = this._height(ax, ay);
    for (let i = 1; i <= n; i++) {
      const h = this._height(ax + ((bx - ax) * i) / n, ay + ((by - ay) * i) / n), dh = Math.abs(h - prev);
      if ((100 * dh) / seg > MAX_SEG_GRADE) return null;
      climb += dh; prev = h;
    }
    const meanGradePct = (100 * climb) / len;
    return meanGradePct <= COVERAGE.maxGradePct ? { len, meanGradePct } : null;
  }

  _candidate(a, bx, by, bNode) {
    const ax = this.nodeX[a], ay = this.nodeY[a], link = this._checkLink(ax, ay, bx, by);
    if (!link) return null;
    return { a, b: bNode, ax, ay, bx, by, len: link.len, meanGradePct: link.meanGradePct, sec: link.len / MS[COVERAGE.newRoadClass], gain: 0, ver: 0, used: false };
  }

  /** Antennes : d'un noeud desservi vers une maille de 800 m encore non couverte. */
  _spurs(st, out) {
    const { geo } = this, maxLen = COVERAGE.maxRoadKm * 1000, speed = MS[COVERAGE.newRoadClass];
    for (let r = 1; r < geo.ny; r += 4) for (let q = 1; q < geo.nx; q += 4) {
      const c = this.cellK[r * geo.nx + q];
      if (c < 0 || st.ok[c]) continue;
      const [x, y] = geo.cellToXY(r, q);
      const anchors = [];
      this._eachNodeNear(x, y, maxLen, (i, d) => {
        const t = st.time[i] + d / speed;
        if (d >= STEP && t < T) anchors.push([t, i]);
      });
      anchors.sort((p, s) => p[0] - s[0]);
      const kept = [];
      for (let j = 0; j < anchors.length && j < 40 && kept.length < 2; j++) {
        const a = anchors[j][1];
        if (kept.some((p) => Math.hypot(this.nodeX[p] - this.nodeX[a], this.nodeY[p] - this.nodeY[a]) < 600)) continue;
        const cand = this._candidate(a, x, y, -1);
        if (cand) { out.push(cand); kept.push(a); }
      }
    }
  }

  /** Raccourcis : entre noeuds voisins dont les temps d'acces different beaucoup. */
  _shortcuts(st, out) {
    const speed = MS[COVERAGE.newRoadClass], reps = [];
    const repAt = this.bins.list.map((l) => (l.length ? l[0] : -1));
    const isRep = new Uint8Array(this.nodeX.length);
    for (const i of repAt) if (i >= 0) { isRep[i] = 1; reps.push(i); }
    for (const a of reps) {
      if (!(st.time[a] < T)) continue;
      const found = [];
      this._eachNodeNear(this.nodeX[a], this.nodeY[a], 2500, (b, d) => {
        if (!isRep[b] || d < STEP) return;
        const saved = Math.min(st.time[b], 2 * T) - (st.time[a] + d / speed);
        if (saved > 120 && st.time[a] + d / speed < T) found.push([-saved, b]);
      });
      found.sort((p, s) => p[0] - s[0]);
      for (let j = 0, kept = 0; j < found.length && j < 8 && kept < 2; j++) {
        const b = found[j][1], cand = this._candidate(a, this.nodeX[b], this.nodeY[b], b);
        if (cand) { out.push(cand); kept++; }
      }
    }
  }

  /** Dijkstra a decroissance seule depuis les extremites d'un raccourci, borne a T. */
  _relax(st, road, changed) {
    const { work } = st, heap = new Heap(), gen = ++work.nodeGen;
    const now = (n) => (work.nodeStamp[n] === gen ? work.nodeT[n] : st.time[n]);
    const lower = (n, t) => {
      if (t > T || t >= now(n) - 1e-9) return;
      if (work.nodeStamp[n] !== gen) { work.nodeStamp[n] = gen; changed.push(n); }
      work.nodeT[n] = t; heap.push(t, n);
    };
    const ta = st.time[road.a], tb = st.time[road.b];
    lower(road.b, ta + road.sec);
    lower(road.a, tb + road.sec);
    while (heap.size) {
      const u = heap.pop(), d = heap.key;
      if (d > now(u)) continue;
      for (let p = this.start[u]; p < this.start[u + 1]; p++) lower(this.to[p], d + this.w[p]);
      for (const e of st.extra.get(u) || []) lower(e.to, d + e.sec);
    }
    return now;
  }

  /** Cellules nouvellement atteintes depuis les points du trace (extremites aux temps donnes). */
  _alongRoad(st, road, ta, tb, hit) {
    const n = Math.ceil(road.len / STEP);
    for (let i = 0; i <= n; i++) {
      const s = i / n, t = Math.min(ta + s * road.sec, tb + (1 - s) * road.sec);
      if (!(t < T)) continue;
      // un point de route ne dessert une cellule que s'il entrerait dans ses 6 plus proches
      this._eachCellIn(road.ax + (road.bx - road.ax) * s, road.ay + (road.by - road.ay) * s, (T - t) * OFF_MS, (c, d) => {
        if (!st.ok[c] && d <= this.reach[c]) hit(c);
      });
    }
  }

  _gain(st, road) {
    const { work } = st, gen = ++work.cellGen;
    let gain = 0;
    const hit = (c) => { if (work.cellStamp[c] !== gen) { work.cellStamp[c] = gen; gain++; } };
    let ta = st.time[road.a], tb = Infinity;
    if (road.b >= 0) {
      const changed = [], now = this._relax(st, road, changed), { start, cells, offs } = this.inv;
      for (const u of changed) {
        const t = now(u);
        for (let p = start[u]; p < start[u + 1]; p++) if (!st.ok[cells[p]] && t + offs[p] <= T) hit(cells[p]);
      }
      ta = now(road.a); tb = now(road.b);
    }
    this._alongRoad(st, road, ta, tb, hit);
    return gain;
  }

  /** Ajoute la route a l'etat ; retourne les noeuds dont le temps a baisse. */
  _apply(st, road) {
    const changed = [];
    if (road.b >= 0) {
      const now = this._relax(st, road, changed), { start, cells, offs } = this.inv;
      for (const u of changed) {
        const t = (st.time[u] = now(u));
        for (let p = start[u]; p < start[u + 1]; p++) if (t + offs[p] <= T) st.ok[cells[p]] = 1;
      }
      for (const [u, v] of [[road.a, road.b], [road.b, road.a]]) {
        if (!st.extra.has(u)) st.extra.set(u, []);
        st.extra.get(u).push({ to: v, sec: road.sec });
      }
    }
    st.roads.push(road);
    // les routes deja posees profitent aussi des temps abaisses
    for (const r of st.roads) {
      this._alongRoad(st, r, st.time[r.a], r.b >= 0 ? st.time[r.b] : Infinity, (c) => { st.ok[c] = 1; });
    }
    return changed;
  }

  async _planRoads(nRoads, report) {
    const st = {
      time: this.nodeT.slice(), ok: this.cellOk.slice(), extra: new Map(), roads: [],
      work: {
        nodeT: new Float64Array(this.nodeX.length), nodeStamp: new Int32Array(this.nodeX.length), nodeGen: 0,
        cellStamp: new Int32Array(this.nCells), cellGen: 0,
      },
    };
    const chosen = [];
    if (nRoads < 1) return { st, chosen };
    const cands = [];
    this._spurs(st, cands);
    await report(0.15);
    this._shortcuts(st, cands);
    await report(0.25);

    const heap = new Heap();
    const score = (i, round) => {
      const c = cands[i];
      c.gain = this._gain(st, c); c.ver = round;
      if (c.gain > 0) heap.push(-c.gain, { i, gain: c.gain, round });
    };
    for (let i = 0; i < cands.length; i++) {
      score(i, 0);
      if (i % 100 === 0) await report(0.25 + (0.55 * i) / cands.length);
    }
    // glouton paresseux : on ne reevalue que la tete du tas
    for (let round = 0, evals = 0; chosen.length < nRoads && heap.size;) {
      const e = heap.pop(), c = cands[e.i];
      if (c.used || e.round !== c.ver || e.gain !== c.gain) continue;
      if (c.ver !== round) {
        score(e.i, round);
        if (++evals % 50 === 0) await report(0.8 + (0.15 * chosen.length) / nRoads);
        continue;
      }
      c.used = true;
      const before = st.ok.reduce((s, v) => s + v, 0);
      const changed = new Set(this._apply(st, c));
      const gained = st.ok.reduce((s, v) => s + v, 0) - before;
      chosen.push({
        a: { x: c.ax, y: c.ay }, b: { x: c.bx, y: c.by },
        lengthKm: c.len / 1000, gainKm2: gained * this.cellKm2, meanGradePct: c.meanGradePct,
      });
      round++;
      // un raccourci peut rendre d'autres traces plus utiles : on les reevalue
      if (changed.size) cands.forEach((o, i) => { if (!o.used && (changed.has(o.a) || changed.has(o.b))) score(i, round); });
      await report(0.8 + (0.15 * chosen.length) / nRoads);
    }
    return { st, chosen };
  }

  // ---------------------------------------------------------------- drones (hypothese)

  /** Glouton exact sur une grille de points de guet tous les 400 m (sommes cumulees par ligne). */
  async _planDrones(seen, nDrones, radiusM, report) {
    const { nx, ny, cell } = this.geo, mask = this.world.mask;
    const rad = radiusM / cell, R = Math.floor(rad);
    const half = Array.from({ length: R + 1 }, (_, d) => Math.floor(Math.sqrt(rad * rad - d * d)));
    const pre = new Int32Array((nx + 1) * ny), drones = [];
    for (let n = 0; n < nDrones; n++) {
      for (let r = 0; r < ny; r++) for (let q = 0, sum = 0; q < nx; q++) {
        const c = this.cellK[r * nx + q];
        if (c >= 0 && !seen[c]) sum++;
        pre[r * (nx + 1) + q + 1] = sum;
      }
      let best = 0, br = -1, bq = -1;
      for (let r = 0; r < ny; r += 2) for (let q = 0; q < nx; q += 2) {
        if (mask && !(mask[r * nx + q] > 0)) continue;
        let g = 0;
        for (let d = -R; d <= R; d++) {
          const row = r + d;
          if (row < 0 || row >= ny) continue;
          const h = half[Math.abs(d)], base = row * (nx + 1);
          g += pre[base + Math.min(nx, q + h + 1)] - pre[base + Math.max(0, q - h)];
        }
        if (g > best) { best = g; br = r; bq = q; }
      }
      if (br < 0) break;
      const [x, y] = this.geo.cellToXY(br, bq);
      this._eachCellIn(x, y, radiusM + 1e-6, (c) => { seen[c] = 1; });
      drones.push({ x, y, radiusM, gainKm2: best * this.cellKm2 });
      await report(0.95 + (0.05 * (n + 1)) / nDrones);
    }
    return drones;
  }

  async plan({ nRoads = 8, nPatrols = 10, nDrones = 8, droneRadiusKm = COVERAGE.droneRadiusKm, haze = false, stationKm = COVERAGE.caserneViewKm, onProgress } = {}) {
    const count = (v) => (Number.isFinite(+v) ? Math.max(0, Math.min(100, Math.floor(+v))) : 0);
    const radiusKm = Number.isFinite(+droneRadiusKm) && +droneRadiusKm > 0 ? Math.min(50, +droneRadiusKm) : COVERAGE.droneRadiusKm;
    let last = 0, shown = 0;
    const report = async (p) => {
      shown = Math.max(shown, Math.min(1, p));
      if (performance.now() - last < 30 && shown < 1) return;
      onProgress?.(shown);
      await tick();
      last = performance.now();
    };
    await report(0);
    const seen = this._view(haze, stationKm);
    const before = this._result(this.cellOk, seen);
    const { st, chosen } = await this._planRoads(count(nRoads), (p) => report(0.7 * p));
    const roadsOnly = this._result(st.ok, seen);
    // routes, puis patrouilles sur le reseau augmente, puis drones (vue seulement)
    const params = { speed: MS[COVERAGE.newRoadClass], offMs: OFF_MS, thresholdSec: T, leashSec: COVERAGE.leashMin * 60 };
    const { patrols, ok } = await planPatrols(this, st, count(nPatrols), params, (p) => report(0.7 + 0.25 * p));
    const seenAfter = seen.slice();
    const drones = await this._planDrones(seenAfter, count(nDrones), radiusKm * 1000, report);
    const stations = this.world.stations.map((s) => {
      const [x, y] = this.geo.lonLatToXY(s.lon, s.lat);
      return { name: s.name, x, y };
    });
    for (const d of drones) { // point de lancement : la caserne la plus proche
      const dist = (s) => Math.hypot(s.x - d.x, s.y - d.y);
      d.station = { ...stations.reduce((a, b) => (dist(b) < dist(a) ? b : a)) };
    }
    const after = this._result(ok, seenAfter);
    const accessSteps = { base: before.pctAccess, roads: roadsOnly.pctAccess, patrols: after.pctAccess };
    await report(1);
    return { before, after, roads: chosen, patrols, drones, accessSteps };
  }
}
