// Le paysage : relief et mer jusqu'a l'horizon. 1 = 1 km, x = est, z = -nord.
// Rendu seul : couleurs "peintes a la main" cuites par sommet (variation, roche, ombrage, plages).
import * as THREE from "three";

export const K = 0.001;           // m -> unites de scene
export const OPEN_SEA = 0x669fb6; // couleur du large

const hex = (h) => new THREE.Color(h);
const FUEL_COL = { 0: hex(0xbfb09a), 1: hex(0xd2c778), 2: hex(0x99aa62), 3: hex(0x779a52), 4: hex(0x5b845a) };
const SAND = hex(0xf2dfae), PEAK = hex(0xf7f6f4), LOW = hex(0xa9bd7c);
const ROCK = hex(0xb5a491), ROCK_DARK = hex(0x8f8174), CLAY = hex(0xefebe4), DRY = hex(0xc9b878);
const ACCENT = 0xf05a23;
const PAD = 40;   // cellules de mer ajoutees autour de l'emprise, pour que les hauts-fonds ne soient pas coupes

const smooth = (a, b, v) => { const t = Math.max(0, Math.min(1, (v - a) / (b - a))); return t * t * (3 - 2 * t); };
// hasard deterministe : la maquette est identique a chaque chargement
const hash = (x, y) => { const s = Math.sin(x * 127.1 + y * 311.7) * 43758.5453; return s - Math.floor(s); };
function valueNoise(x, y) {
  const x0 = Math.floor(x), y0 = Math.floor(y), fx = smooth(0, 1, x - x0), fy = smooth(0, 1, y - y0);
  const a = hash(x0, y0), b = hash(x0 + 1, y0), c = hash(x0, y0 + 1), d = hash(x0 + 1, y0 + 1);
  return a + (b - a) * fx + (c - a) * fy + (a - b - c + d) * fx * fy;
}

/** Distance (en cellules, 4-voisins) a la plus proche cellule source, plafonnee a `max`. */
function distanceField(nx, ny, isSource, max) {
  const n = nx * ny, dist = new Uint8Array(n).fill(max), queue = [];
  for (let i = 0; i < n; i++) if (isSource(i)) { dist[i] = 0; queue.push(i); }
  for (let q = 0; q < queue.length; q++) {
    const i = queue[q], d = dist[i] + 1, c = i % nx;
    if (d >= max) continue;
    for (const j of [c > 0 ? i - 1 : -1, c < nx - 1 ? i + 1 : -1, i - nx, i + nx])
      if (j >= 0 && j < n && dist[j] > d) { dist[j] = d; queue.push(j); }
  }
  return dist;
}

/** Moyenne glissante (image integrale) : sert a l'occlusion ambiante des vallees. */
function boxBlur(src, nx, ny, rad) {
  const W = nx + 1, sum = new Float64Array(W * (ny + 1)), out = new Float32Array(nx * ny);
  for (let r = 0; r < ny; r++) for (let c = 0, row = 0; c < nx; c++) {
    row += Math.max(0, src[r * nx + c]);
    sum[(r + 1) * W + c + 1] = sum[r * W + c + 1] + row;
  }
  for (let r = 0; r < ny; r++) for (let c = 0; c < nx; c++) {
    const r0 = Math.max(0, r - rad), r1 = Math.min(ny, r + rad + 1), c0 = Math.max(0, c - rad), c1 = Math.min(nx, c + rad + 1);
    out[r * nx + c] = (sum[r1 * W + c1] - sum[r0 * W + c1] - sum[r1 * W + c0] + sum[r0 * W + c0]) / ((r1 - r0) * (c1 - c0));
  }
  return out;
}

/** Hors du departement modelise : le plus grand massif compact de terre sans combustible. */
function blankArea(hm, fuel, nx, ny) {
  const n = nx * ny, bare = (i) => hm[i] > 0 && fuel[i] === 0;
  const edge = distanceField(nx, ny, (i) => hm[i] > 0 && fuel[i] !== 0, 4);
  const seen = new Uint8Array(n);
  let best = [];
  for (let s = 0; s < n; s++) {
    if (seen[s] || !bare(s) || edge[s] < 4) continue;
    const comp = [s]; seen[s] = 1;
    for (let q = 0; q < comp.length; q++) {
      const i = comp[q], c = i % nx;
      for (const j of [c > 0 ? i - 1 : -1, c < nx - 1 ? i + 1 : -1, i - nx, i + nx])
        if (j >= 0 && j < n && !seen[j] && bare(j) && edge[j] >= 4) { seen[j] = 1; comp.push(j); }
    }
    if (comp.length > best.length) best = comp;
  }
  const core = new Uint8Array(n);
  for (const i of best) core[i] = 1;
  const near = distanceField(nx, ny, (i) => core[i], 6), out = new Uint8Array(n);
  for (let i = 0; i < n; i++) out[i] = bare(i) && near[i] < 6 ? 1 : 0;
  return out;
}

export function terrainColors(geoBuf, hm, fuel, mode) {
  const col = geoBuf.getAttribute("color"), c = new THREE.Color();
  const { nx, ny, cell } = geoBuf.userData;
  const bake = (geoBuf.userData.bake ||= {
    blank: blankArea(hm, fuel, nx, ny),
    sea: distanceField(nx, ny, (i) => hm[i] <= 0, 8),
    mean: boxBlur(hm, nx, ny, 5),
  });
  const alt = (r, k) => Math.max(0, hm[Math.max(0, Math.min(ny - 1, r)) * nx + Math.max(0, Math.min(nx - 1, k))]);
  for (let i = 0; i < hm.length; i++) {
    const h = hm[i], r = Math.floor(i / nx), k = i % nx;
    const gx = (alt(r, k + 1) - alt(r, k - 1)) / (2 * cell), gz = (alt(r + 1, k) - alt(r - 1, k)) / (2 * cell);
    const slope = Math.hypot(gx, gz);
    // ombrage cuit : soleil au nord-ouest, comme la lumiere principale de la scene
    const ex = gx * 2.2, ez = gz * 2.2, lit = (0.6 * ex + 0.74 + 0.27 * ez) / Math.hypot(ex, 1, ez);
    const ao = Math.max(-1, Math.min(1, (h - bake.mean[i]) / 130));
    const shade = 1 + 0.2 * Math.max(-1, Math.min(0.55, lit - 0.74)) + (ao < 0 ? 0.22 : 0.1) * ao;
    if (h <= 0) { col.setXYZ(i, SAND.r, SAND.g, SAND.b); continue; }
    if (bake.blank[i]) {
      c.copy(CLAY).multiplyScalar(Math.min(1.08, 0.2 + 0.8 * shade + 0.015 * hash(k, r)));
      col.setXYZ(i, c.r, c.g, c.b);
      continue;
    }
    const patch = valueNoise(k / 9, r / 9);
    if (mode === "fuel") {
      c.copy(FUEL_COL[fuel[i]] ?? FUEL_COL[0]);
      c.lerp(DRY, 0.45 * smooth(0.55, 0.9, patch) * (fuel[i] === 4 ? 0.3 : 1));
    } else c.copy(LOW).lerp(PEAK, Math.min(1, h / 2000));
    c.lerp(hash(k, r) > 0.5 ? ROCK : ROCK_DARK, smooth(0.4, 0.8, slope) * (fuel[i] === 0 ? 0.95 : 0.6));
    c.lerp(PEAK, smooth(1450, 2000, h + (patch - 0.5) * 300));
    // plages : liseré de sable la ou la cote est basse (les falaises restent rocheuses)
    const beach = (1 - smooth(1, 4, bake.sea[i])) * (1 - smooth(15, 45, h));
    c.lerp(SAND, Math.max(beach, 1 - smooth(3, 9, h)));
    c.multiplyScalar(shade * (0.92 + 0.16 * hash(k + 17, r + 5)) * (0.94 + 0.12 * valueNoise(k / 3, r / 3)));
    col.setXYZ(i, c.r, c.g, c.b);
  }
  col.needsUpdate = true;
}

export function buildTerrainGeometry(geo, hm) {
  const { nx, ny, cell } = geo, n = nx * ny;
  const pos = new Float32Array(n * 3), uv = new Float32Array(n * 2), idx = [];
  for (let r = 0; r < ny; r++) for (let c = 0; c < nx; c++) {
    const i = r * nx + c, [x, y] = geo.cellToXY(r, c);
    pos.set([x * K, 0, -y * K], i * 3);
    uv.set([(c + 0.5) / nx, (r + 0.5) / ny], i * 2);
    if (r < ny - 1 && c < nx - 1) {
      // les triangles entierement en mer sont omis : le plan d'eau prend leur place
      for (const [a, b, d] of [[i, i + nx, i + 1], [i + 1, i + nx, i + nx + 1]]) if (hm[a] > 0 || hm[b] > 0 || hm[d] > 0) idx.push(a, b, d);
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute("position", new THREE.BufferAttribute(pos, 3));
  g.setAttribute("uv", new THREE.BufferAttribute(uv, 2));
  g.setAttribute("color", new THREE.BufferAttribute(new Float32Array(n * 3), 3));
  g.setIndex(idx);
  g.userData = { nx, ny, cell };
  return g;
}

export function applyHeights(g, hm, exag) {
  const p = g.getAttribute("position");
  for (let i = 0; i < hm.length; i++) p.setY(i, hm[i] > 0 ? hm[i] * K * exag : -0.08);
  p.needsUpdate = true;
  g.computeVertexNormals();
  g.computeBoundingSphere();
}

/**
 * Decor hors emprise (Haute-Corse) : relief reel, en argile claire car non modelise.
 * `ctx` : grille du monde prolongee vers le nord et l'est ; les cellules de l'emprise viennent de world.json.
 */
export function buildContext(geo, ctx, exag) {
  const { cell } = geo, { nx, ny, north, hm } = ctx;
  const mean = boxBlur(hm, nx, ny, 5);
  const inWorld = (i) => Math.floor(i / nx) >= north && i % nx < geo.nx;
  const alt = (r, c) => Math.max(0, hm[Math.max(0, Math.min(ny - 1, r)) * nx + Math.max(0, Math.min(nx - 1, c))]);
  const index = new Int32Array(nx * ny).fill(-1), pos = [], col = [], idx = [], c = new THREE.Color();
  const vertex = (i) => {
    if (index[i] >= 0) return index[i];
    const r = Math.floor(i / nx), k = i % nx, h = hm[i], [x, y] = geo.cellToXY(r - north, k);
    const gx = (alt(r, k + 1) - alt(r, k - 1)) / (2 * cell), gz = (alt(r + 1, k) - alt(r - 1, k)) / (2 * cell);
    const ex = gx * 2.2, ez = gz * 2.2, lit = (0.6 * ex + 0.74 + 0.27 * ez) / Math.hypot(ex, 1, ez);
    const ao = Math.max(-1, Math.min(1, (h - mean[i]) / 130));
    const shade = 1 + 0.2 * Math.max(-1, Math.min(0.55, lit - 0.74)) + (ao < 0 ? 0.22 : 0.1) * ao;
    if (h <= 0) c.copy(SAND); else c.copy(CLAY).multiplyScalar(Math.min(1.08, 0.2 + 0.8 * shade + 0.015 * hash(k, r - north)));
    col.push(c.r, c.g, c.b);
    pos.push(x * K, h > 0 ? h * K * exag : -0.08, -y * K);
    return (index[i] = pos.length / 3 - 1);
  };
  for (let r = 0; r < ny - 1; r++) for (let k = 0; k < nx - 1; k++) {
    const i = r * nx + k;
    for (const tri of [[i, i + nx, i + 1], [i + 1, i + nx, i + nx + 1]])
      if (tri.some((v) => hm[v] > 0) && !tri.every(inWorld)) idx.push(...tri.map(vertex));
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute("color", new THREE.Float32BufferAttribute(col, 3));
  g.setIndex(idx);
  g.computeVertexNormals();
  const mesh = new THREE.Mesh(g, new THREE.MeshLambertMaterial({ vertexColors: true }));
  mesh.receiveShadow = true;
  return mesh;
}

/** Texture de l'eau : ecume, haut-fond turquoise puis paliers de profondeur. */
function waterTexture(dist, nx, ny) {
  const stops = [[0, 0xf4fbf6], [2, 0xf4fbf6], [3, 0xa9e0d6], [7, 0x93d1d0], [8, 0x84c3ca], [16, 0x79b6c4], [18, 0x6da8bc], [30, 0x669fb6]];
  const data = new Uint8Array(nx * ny * 4), a = new THREE.Color(), b = new THREE.Color();
  for (let i = 0; i < nx * ny; i++) {
    const r = Math.floor(i / nx), c = i % nx;
    const d = Math.max(0, dist[i] + (dist[i] > 2 ? (valueNoise(c / 6, r / 6) - 0.5) * 3 : 0));
    let s = 1;
    while (s < stops.length - 1 && stops[s][0] < d) s++;
    const [d0, c0] = stops[s - 1], [d1, c1] = stops[s];
    a.setHex(c0).lerp(b.setHex(c1), Math.max(0, Math.min(1, (d - d0) / (d1 - d0))));
    a.multiplyScalar(1 + 0.05 * (valueNoise(c / 14, r / 22) - 0.5) * (1 - smooth(14, 28, d))).convertLinearToSRGB();
    data.set([a.r, a.g, a.b, 1].map((v) => Math.min(255, v * 255)), i * 4);
  }
  const tex = new THREE.DataTexture(data, nx, ny, THREE.RGBAFormat);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.magFilter = tex.minFilter = THREE.LinearFilter;
  tex.needsUpdate = true;
  return tex;
}

/** Vaguelettes et petits voiliers poses sur l'eau, animes sans shader. */
function seaLife(geo, dist) {
  const { nx, ny } = geo, group = new THREE.Group(), waves = [], boats = [];
  for (let r = 12; r < ny - 12; r += 17) for (let c = 12; c < nx - 12; c += 17) {
    const rr = r + Math.floor((hash(r, c) - 0.5) * 14), cc = c + Math.floor((hash(c, r) - 0.5) * 14), d = dist[rr * nx + cc];
    if (d < 7) continue;
    const [x, y] = geo.cellToXY(rr, cc), spot = { x: x * K, z: -y * K, p: hash(rr, cc) * 6.28 };
    if (d < 20 && hash(rr + 3, cc) > 0.9 && boats.length < 9) boats.push(spot); else waves.push(spot);
  }
  const chevron = new THREE.BufferGeometry();
  chevron.setAttribute("position", new THREE.Float32BufferAttribute([
    -0.5, 0, 0.08, 0, 0, -0.1, 0, 0, 0.02, 0, 0, -0.1, 0.5, 0, 0.08, 0, 0, 0.02,
  ], 3));
  const ripples = new THREE.InstancedMesh(chevron, new THREE.MeshBasicMaterial({ color: 0xeaf6f6, transparent: true, opacity: 0.65, depthWrite: false, side: THREE.DoubleSide }), waves.length);
  ripples.frustumCulled = false;
  const lambert = (color) => new THREE.MeshLambertMaterial({ color, flatShading: true, side: THREE.DoubleSide });
  const hullGeo = new THREE.CylinderGeometry(0.2, 0.09, 0.16, 4).scale(2.2, 1, 0.9).translate(0, 0.08, 0);
  const sailGeo = new THREE.ConeGeometry(0.26, 0.8, 3).scale(1, 1, 0.18).translate(0, 0.58, 0);
  const hullMat = lambert(0xfbf7ee), sails = [lambert(0xffffff), lambert(ACCENT)];
  const fleet = boats.map((b, i) => {
    const boat = new THREE.Group();
    boat.add(new THREE.Mesh(hullGeo, hullMat), new THREE.Mesh(sailGeo, sails[i % 3 === 0 ? 1 : 0]));
    boat.position.set(b.x, 0, b.z); boat.rotation.y = b.p; boat.scale.setScalar(1.15);
    group.add(boat);
    return boat;
  });
  const o = new THREE.Object3D();
  const tick = () => {
    const t = performance.now() / 1000;
    waves.forEach((w, i) => {
      const s = Math.max(0, Math.sin(t * 0.7 + w.p));
      o.position.set(w.x + 0.25 * Math.sin(t * 0.35 + w.p), 0.012, w.z); o.scale.set(0.35 + s * 0.8, 1, 0.5 + s * 0.6);
      o.updateMatrix(); ripples.setMatrixAt(i, o.matrix);
    });
    ripples.instanceMatrix.needsUpdate = true;
    fleet.forEach((boat, i) => { boat.rotation.z = 0.07 * Math.sin(t * 1.4 + i); boat.position.y = 0.02 * Math.sin(t * 1.8 + i * 2); });
  };
  tick();
  group.add(ripples);
  return { group, tick };
}

/** La mer : hauts-fonds pres des cotes, puis le large jusqu'a l'horizon. `ctx` : voir buildContext. */
export function buildSea(geo, ctx) {
  const { cell } = geo, { nx, ny, north, east, hm } = ctx;
  const pw = nx + 2 * PAD, ph = ny + 2 * PAD;
  const dist = distanceField(pw, ph, (i) => {
    const r = Math.floor(i / pw) - PAD, c = (i % pw) - PAD;
    return r >= 0 && c >= 0 && r < ny && c < nx && hm[r * nx + c] > 0;
  }, 31);
  const g = new THREE.Group();
  const open = new THREE.Mesh(new THREE.PlaneGeometry(3000, 3000), new THREE.MeshStandardMaterial({ color: OPEN_SEA, roughness: 0.5, metalness: 0 }));
  open.rotation.x = -Math.PI / 2; open.position.y = -0.03;
  const near = new THREE.Mesh(new THREE.PlaneGeometry(pw * cell * K, ph * cell * K), new THREE.MeshStandardMaterial({ map: waterTexture(dist, pw, ph), roughness: 0.5, metalness: 0 }));
  near.rotation.x = -Math.PI / 2; near.receiveShadow = true;
  near.position.set((east * cell * K) / 2, -0.01, (-north * cell * K) / 2);
  // la ligne 0 de la grille est au nord (z negatif) : on retourne la texture
  near.material.map.repeat.set(1, -1); near.material.map.offset.set(0, 1);
  const inner = new Uint8Array(nx * ny);
  for (let r = 0; r < ny; r++) inner.set(dist.subarray((r + PAD) * pw + PAD, (r + PAD) * pw + PAD + nx), r * nx);
  const life = seaLife({ nx, ny, cellToXY: (r, c) => geo.cellToXY(r - north, c) }, inner);
  near.onBeforeRender = life.tick;
  g.add(open, near, life.group);
  return g;
}
