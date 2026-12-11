// Patrouilles de pompiers (HYPOTHESE) : postes de guet sur la route, boucles de ronde et trajets d'approche.
// Module pur. Les constantes du modele sont passees par coverage.js.
// Garantie : une patrouille reste a <= leashSec de conduite de son poste, et une cellule ne compte que si elle
// est a <= thresholdSec - leashSec du poste : elle est donc a <= thresholdSec de TOUT point de la boucle.

const BLOCK = 6;          // un poste candidat par bloc de 6x6 cellules
const ROAD_STEP = 200;    // m, discretisation d'une route nouvelle (comme coverage.js)
const SECTORS = 3;        // directions visees par une boucle
const REUSE_PENALTY = 4;  // une boucle evite de repasser sur la meme arete quand un autre chemin existe

export class Heap {
  constructor() { this.k = []; this.v = []; }
  get size() { return this.k.length; }
  push(key, val) {
    const { k, v } = this;
    let i = k.length;
    while (i > 0) {
      const p = (i - 1) >> 1;
      if (k[p] <= key) break;
      k[i] = k[p]; v[i] = v[p]; i = p;
    }
    k[i] = key; v[i] = val;
  }
  pop() { // retourne la valeur de plus petite cle ; this.key = sa cle
    const { k, v } = this;
    const top = v[0], topKey = k[0], lk = k.pop(), lv = v.pop(), n = k.length;
    this.key = topKey;
    if (n) {
      let i = 0;
      for (;;) {
        let c = 2 * i + 1;
        if (c >= n) break;
        if (c + 1 < n && k[c + 1] < k[c]) c++;
        if (k[c] >= lk) break;
        k[i] = k[c]; v[i] = v[c]; i = c;
      }
      k[i] = lk; v[i] = lv;
    }
    return top;
  }
}

/**
 * Reseau routier augmente des routes nouvelles (chaines de points tous les 200 m au plus).
 * `extra` : pour chaque point d'une route nouvelle, les cellules qu'il dessert (meme regle que le calcul des routes).
 */
function augment(model, roads, { speed, offMs, thresholdSec }) {
  const base = model.nodeX.length;
  const x = Array.from(model.nodeX), y = Array.from(model.nodeY);
  const added = new Map(), extra = new Map();
  const link = (u, v, sec) => {
    for (const [a, b] of [[u, v], [v, u]]) {
      if (!added.has(a)) added.set(a, []);
      added.get(a).push([b, sec]);
    }
  };
  const serve = (u) => {
    if (extra.has(u)) return;
    const cells = [], offs = [];
    model._eachCellIn(x[u], y[u], thresholdSec * offMs, (c, d) => {
      if (d <= model.reach[c]) { cells.push(c); offs.push(d / offMs); }
    });
    extra.set(u, { cells, offs });
  };
  for (const r of roads) {
    const len = Math.hypot(r.bx - r.ax, r.by - r.ay), n = Math.ceil(len / ROAD_STEP);
    let prev = r.a;
    serve(prev);
    for (let i = 1; i <= n; i++) {
      let id = i === n ? r.b : -1;
      if (id < 0) {
        id = x.length;
        x.push(r.ax + ((r.bx - r.ax) * i) / n); y.push(r.ay + ((r.by - r.ay) * i) / n);
      }
      link(prev, id, len / n / speed);
      serve(id);
      prev = id;
    }
  }

  const n = x.length, start = new Int32Array(n + 1);
  for (let u = 0; u < n; u++) {
    const old = u < base ? model.start[u + 1] - model.start[u] : 0;
    start[u + 1] = start[u] + old + (added.get(u)?.length ?? 0);
  }
  const to = new Int32Array(start[n]), w = new Float64Array(start[n]);
  for (let u = 0; u < n; u++) {
    let q = start[u];
    if (u < base) for (let p = model.start[u]; p < model.start[u + 1]; p++) { to[q] = model.to[p]; w[q++] = model.w[p]; }
    for (const [v, sec] of added.get(u) ?? []) { to[q] = v; w[q++] = sec; }
  }
  return { n, base, x, y, start, to, w, extra };
}

/** Dijkstra borne, a tampons reutilisables : run() retourne les noeuds fixes, par temps croissant. */
function searcher(net) {
  const time = new Float64Array(net.n), prev = new Int32Array(net.n), stamp = new Int32Array(net.n);
  let gen = 0;
  const run = (source, limit, cost = null) => {
    gen++;
    const heap = new Heap(), order = [];
    time[source] = 0; prev[source] = -1; stamp[source] = gen;
    heap.push(0, source);
    while (heap.size) {
      const u = heap.pop(), d = heap.key;
      if (d > time[u]) continue;
      order.push(u);
      for (let p = net.start[u]; p < net.start[u + 1]; p++) {
        const v = net.to[p], nd = d + (cost ? cost(u, v, net.w[p]) : net.w[p]);
        if (nd <= limit && (stamp[v] !== gen || nd < time[v])) {
          stamp[v] = gen; time[v] = nd; prev[v] = u;
          heap.push(nd, v);
        }
      }
    }
    return order;
  };
  return { run, time, prev, has: (u) => stamp[u] === gen };
}

/** Temps et predecesseurs depuis l'ensemble des casernes (trajets d'approche). */
function fromStations(net, stations) {
  const time = new Float64Array(net.n).fill(Infinity), prev = new Int32Array(net.n).fill(-1);
  const heap = new Heap(), station = new Map();
  for (const s of stations) { station.set(s.node, s); time[s.node] = 0; heap.push(0, s.node); }
  while (heap.size) {
    const u = heap.pop(), d = heap.key;
    if (d > time[u]) continue;
    for (let p = net.start[u]; p < net.start[u + 1]; p++) {
      const v = net.to[p], nd = d + net.w[p];
      if (nd < time[v]) { time[v] = nd; prev[v] = u; heap.push(nd, v); }
    }
  }
  return { time, prev, station };
}

/** Un noeud routier du departement par bloc de cellules : le plus proche du centre du bloc. */
function candidates(model, net, reachable, leashSec) {
  const { nx, ny, cell } = model.geo, mask = model.world.mask, best = new Map();
  for (let u = 0; u < net.n; u++) {
    const r = Math.floor(ny / 2 - net.y[u] / cell), c = Math.floor(nx / 2 + net.x[u] / cell);
    if (r < 0 || r >= ny || c < 0 || c >= nx || (mask && !(mask[r * nx + c] > 0)) || !(reachable[u] < Infinity)) continue;
    // sans voisin a portee de laisse, aucune ronde n'est possible
    let canMove = false;
    for (let p = net.start[u]; p < net.start[u + 1] && !canMove; p++) canMove = net.w[p] <= leashSec;
    if (!canMove) continue;
    const br = Math.floor(r / BLOCK), bc = Math.floor(c / BLOCK), key = br * nx + bc;
    const d = (r + 0.5 - (br + 0.5) * BLOCK) ** 2 + (c + 0.5 - (bc + 0.5) * BLOCK) ** 2;
    if (!best.has(key) || d < best.get(key)[0]) best.set(key, [d, u]);
  }
  return Array.from(best.values(), (v) => v[1]);
}

/** Cellules encore non couvertes atteignables depuis `post` en <= budget secondes. */
function coverFrom(model, net, search, post, budget, ok, seen, mark) {
  const out = [], { start, cells, offs } = model.inv;
  const hit = (c) => { if (!ok[c] && seen[c] !== mark) { seen[c] = mark; out.push(c); } };
  for (const u of search.run(post, budget)) {
    const t = search.time[u];
    if (u < net.base) for (let p = start[u]; p < start[u + 1]; p++) if (t + offs[p] <= budget) hit(cells[p]);
    const e = net.extra.get(u);
    if (e) for (let i = 0; i < e.cells.length; i++) if (t + e.offs[i] <= budget) hit(e.cells[i]);
  }
  return Int32Array.from(out);
}

/**
 * Ronde fermee depuis le poste vers jusqu'a 3 directions. Chaque arete empruntee a tous ses points
 * a <= leashSec de conduite du poste.
 */
function patrolLoop(net, search, back, post, leashSec) {
  const near = search.run(post, leashSec), fromPost = new Map(near.map((u) => [u, search.time[u]]));
  const dx = (u) => net.x[u] - net.x[post], dy = (u) => net.y[u] - net.y[post];
  const radius = (u) => Math.hypot(dx(u), dy(u));
  const angle = (u) => Math.atan2(dy(u), dx(u));
  const far = near.reduce((a, b) => (radius(b) > radius(a) ? b : a), post);
  const origin = angle(far) - Math.PI / SECTORS, turn = 2 * Math.PI;
  const rel = (u) => (((angle(u) - origin) % turn) + turn) % turn;
  const tips = new Array(SECTORS).fill(-1);
  for (const u of near) {
    if (u === post) continue;
    const s = Math.min(SECTORS - 1, Math.floor(rel(u) / (turn / SECTORS)));
    if (tips[s] < 0 || radius(u) > radius(tips[s])) tips[s] = u;
  }

  const used = new Set(), edge = (u, v) => (u < v ? `${u}:${v}` : `${v}:${u}`);
  const cost = (u, v, w) => {
    const a = fromPost.get(u), b = fromPost.get(v);
    if (b === undefined || (a + b + w) / 2 > leashSec + 1e-9) return Infinity;
    return used.has(edge(u, v)) ? w * REUSE_PENALTY : w;
  };
  const loop = [post];
  let at = post;
  for (const goal of [...tips.filter((u) => u >= 0), post]) {
    if (goal === at) continue;
    back.run(at, Number.MAX_VALUE, cost);
    if (!back.has(goal)) continue;
    const leg = [];
    for (let u = goal; u !== at; u = back.prev[u]) leg.push(u);
    leg.reverse();
    for (const u of leg) { used.add(edge(at, u)); loop.push(u); at = u; }
  }
  return loop;
}

/**
 * Glouton (paresseux) de couverture maximale, apres les routes nouvelles.
 * Retourne { patrols, ok } : `ok` = acces apres routes + patrouilles ; `ok` d'entree n'est pas modifie.
 */
export async function planPatrols(model, { ok: reached, roads }, nPatrols, params, report) {
  const ok = reached.slice(), patrols = [];
  if (nPatrols < 1) return { patrols, ok };
  const { thresholdSec, leashSec } = params, budget = thresholdSec - leashSec;
  const net = augment(model, roads, params);
  const search = searcher(net), back = searcher(net);
  const stations = fromStations(net, model.world.stations);

  const posts = candidates(model, net, stations.time, leashSec);
  const seen = new Int32Array(model.nCells), covers = [], heap = new Heap();
  for (let i = 0; i < posts.length; i++) {
    covers.push(coverFrom(model, net, search, posts[i], budget, ok, seen, i + 1));
    if (covers[i].length) heap.push(-covers[i].length, { i, round: 0 });
    if (i % 25 === 0) await report((0.9 * i) / posts.length);
  }

  const point = (u) => ({ x: net.x[u], y: net.y[u] });
  while (patrols.length < nPatrols && heap.size) {
    const { i, round } = heap.pop();
    if (round !== patrols.length) { // gain perime : les gains ne font que decroitre
      const gain = covers[i].reduce((s, c) => s + 1 - ok[c], 0);
      if (gain > 0) heap.push(-gain, { i, round: patrols.length });
      continue;
    }
    let gained = 0;
    for (const c of covers[i]) if (!ok[c]) { ok[c] = 1; gained++; }
    const post = posts[i], approach = [post];
    while (stations.prev[approach[approach.length - 1]] >= 0) approach.push(stations.prev[approach[approach.length - 1]]);
    approach.reverse();
    const station = stations.station.get(approach[0]);
    const [sx, sy] = model.geo.lonLatToXY(station.lon, station.lat);
    const loop = patrolLoop(net, search, back, post, leashSec).map(point);
    const loopKm = loop.reduce((s, p, j) => (j ? s + Math.hypot(p.x - loop[j - 1].x, p.y - loop[j - 1].y) : 0), 0) / 1000;
    patrols.push({
      post: point(post), station: { name: station.name, x: sx, y: sy }, driveMin: stations.time[post] / 60,
      approach: approach.map(point), loop, loopKm, leashMin: leashSec / 60, gainKm2: gained * model.cellKm2,
    });
    await report(0.9 + (0.1 * patrols.length) / nPatrols);
  }
  return { patrols, ok };
}
