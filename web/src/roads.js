// Graphe routier + plus courts chemins (Dijkstra). Simple et deterministe :
// le routage definitif viendra du module de Nessrine, celui-ci sert de base unique.

class MinHeap {
  constructor() { this.a = []; }
  get size() { return this.a.length; }
  push(k, v) {
    const a = this.a; a.push([k, v]);
    let i = a.length - 1;
    while (i > 0) { const p = (i - 1) >> 1; if (a[p][0] <= a[i][0]) break; [a[p], a[i]] = [a[i], a[p]]; i = p; }
  }
  pop() {
    const a = this.a, top = a[0], last = a.pop();
    if (a.length) {
      a[0] = last; let i = 0;
      for (;;) {
        const l = 2 * i + 1, r = l + 1; let m = i;
        if (l < a.length && a[l][0] < a[m][0]) m = l;
        if (r < a.length && a[r][0] < a[m][0]) m = r;
        if (m === i) break; [a[m], a[i]] = [a[i], a[m]]; i = m;
      }
    }
    return top;
  }
}

export function buildGraph(roads, geo) {
  const nodes = roads.nodes.map(([lon, lat, elev]) => {
    const [x, y] = geo.lonLatToXY(lon, lat);
    return { lon, lat, elev, x, y };
  });
  const adj = nodes.map(() => []);
  for (const [a, b, cls] of roads.edges) {
    const len = Math.hypot(nodes[a].x - nodes[b].x, nodes[a].y - nodes[b].y);
    adj[a].push({ to: b, len, cls });
    adj[b].push({ to: a, len, cls });
  }
  return { nodes, adj };
}

export function nearestNode(graph, x, y) {
  let best = -1, bd = Infinity;
  graph.nodes.forEach((n, i) => {
    const d = (n.x - x) ** 2 + (n.y - y) ** 2;
    if (d < bd) { bd = d; best = i; }
  });
  return { node: best, dist: Math.sqrt(bd) };
}

/**
 * Dijkstra depuis `target` (reseau non oriente). speedFn(cls) -> m/s, 0 = interdit.
 * Retourne { time[s], prev[] } ; suivre `prev` depuis n'importe quel noeud mene a `target`.
 */
export function dijkstraTo(graph, target, speedFn) {
  const n = graph.nodes.length;
  const time = new Float64Array(n).fill(Infinity);
  const prev = new Int32Array(n).fill(-1);
  time[target] = 0;
  const pq = new MinHeap(); pq.push(0, target);
  while (pq.size) {
    const [d, u] = pq.pop();
    if (d > time[u]) continue;
    for (const e of graph.adj[u]) {
      const v = speedFn(e.cls);
      if (v <= 0) continue;
      const nd = d + e.len / v;
      if (nd < time[e.to]) { time[e.to] = nd; prev[e.to] = u; pq.push(nd, e.to); }
    }
  }
  return { time, prev };
}

export function pathFrom(prev, from) {
  const path = [from];
  while (prev[path[path.length - 1]] !== -1) path.push(prev[path[path.length - 1]]);
  return path;
}
