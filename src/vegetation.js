// Objets du paysage, instancies par tuiles : arbres selon la classe de combustible reelle (BD Foret),
// en bosquets et clairieres, ecartes des routes ; rochers en altitude. Les villages sont
// ILLUSTRATIFS (casernes et bords de route en zone non combustible), sans valeur cartographique.
import * as THREE from "three";
import { K } from "./terrain.js";
import { broadleaf, conifer, house, rock, shrub, tuft } from "./models.js";

const TILE = 64;  // cellules par tuile (permet d'ecarter les tuiles hors champ)
const KINDS = {
  tuft:      { make: tuft,      tints: [0xd9c76a, 0xe6d585, 0xc6b455] },
  shrub:     { make: shrub,     tints: [0x7f8f4a, 0x9b9a52, 0x667c43, 0xa89055] },
  broadleaf: { make: broadleaf, tints: [0x4f8438, 0x6c9a3e, 0x3d7036, 0x8da644] },
  conifer:   { make: conifer,   tints: [0x2a5c49, 0x1f4b3d, 0x386b4c] },
  rock:      { make: rock,      tints: [0xcbc4b8, 0xb4ada2, 0xded8ce] },
  house:     { make: house,     tints: [0xffffff, 0xf6e9d6, 0xfff6ea] },
};
const CHAR = new THREE.Color(0x2b2624), FLAME = new THREE.Color(0xff7a1c);

// demi-largeur degagee le long des routes (km), en plus du rayon du feuillage
const CLEAR = { route: 0.085, secondaire: 0.065, piste: 0.025 };
const BIN = 0.4;  // taille des cases de recherche (km)

// hasard deterministe par cellule : la maquette est identique a chaque chargement
const noise = (i, k) => { const s = Math.sin(i * 12.9898 + k * 78.233) * 43758.5453; return s - Math.floor(s); };
const smooth = (t) => t * t * (3 - 2 * t);
/** Bruit lisse (0..1) sur la grille ; `size` = largeur des taches en cellules. */
function patch(r, c, size, k) {
  const x = c / size, y = r / size, x0 = Math.floor(x), y0 = Math.floor(y), fx = smooth(x - x0), fy = smooth(y - y0);
  const v = (a, b) => noise(a * 157 + b * 311, k);
  return (v(x0, y0) * (1 - fx) + v(x0 + 1, y0) * fx) * (1 - fy) + (v(x0, y0 + 1) * (1 - fx) + v(x0 + 1, y0 + 1) * fx) * fy;
}

/** Grille de recherche : range des objets par case et parcourt les cases voisines d'un point (km). */
class Bins {
  constructor() { this.map = new Map(); }
  add(item, x0, y0, x1 = x0, y1 = y0) {
    for (let a = Math.floor(x0 / BIN); a <= Math.floor(x1 / BIN); a++) for (let b = Math.floor(y0 / BIN); b <= Math.floor(y1 / BIN); b++) {
      const key = a * 4096 + b;
      if (!this.map.has(key)) this.map.set(key, []);
      this.map.get(key).push(item);
    }
  }
  at(x, y) { return this.map.get(Math.floor(x / BIN) * 4096 + Math.floor(y / BIN)) ?? []; }
}

/** Distance (km) d'un point au segment [ax, ay, bx, by]. */
function segDist(x, y, [ax, ay, bx, by]) {
  const dx = bx - ax, dy = by - ay, l = dx * dx + dy * dy;
  const t = l ? Math.max(0, Math.min(1, ((x - ax) * dx + (y - ay) * dy) / l)) : 0;
  return Math.hypot(x - ax - dx * t, y - ay - dy * t);
}

export class Vegetation {
  constructor(world, geo, roadCells) {
    this.world = world; this.geo = geo;
    this.plants = new THREE.Group(); this.houses = new THREE.Group();
    this.byCell = new Map();   // cellule -> [instance, teinte]
    this.items = [];           // pour repositionner lors d'un changement de relief
    this.burnt = new Set();
    this.buckets = new Map();
    this.indexRoads();
    this.reserved = new Bins();   // disques sans arbres : casernes, points d'eau, maisons
    const km = (p) => geo.lonLatToXY(p.lon, p.lat).map((v) => v * K);
    for (const s of world.stations) this.reserve(...km(s), 0.5);
    for (const w of world.water) this.reserve(...km(w), 0.17);
    this.buildVillages(roadCells, world.stations.map(km));
    this.scatter();
    this.instantiate();
  }

  indexRoads() {
    const { nodes, edges } = this.world.roads;
    const xy = nodes.map(([lon, lat]) => this.geo.lonLatToXY(lon, lat).map((v) => v * K));
    this.roads = new Bins();
    const pad = CLEAR.route + 0.12;
    for (const [a, b, cls] of edges) {
      const s = [...xy[a], ...xy[b]], seg = { s, clear: CLEAR[cls] ?? CLEAR.piste };
      this.roads.add(seg, Math.min(s[0], s[2]) - pad, Math.min(s[1], s[3]) - pad, Math.max(s[0], s[2]) + pad, Math.max(s[1], s[3]) + pad);
    }
  }
  /** Vrai si le point est a moins de `margin` km du bord d'un couloir routier. */
  onRoad(x, y, margin) { return this.roads.at(x, y).some((g) => segDist(x, y, g.s) < g.clear + margin); }
  reserve(x, y, r) { this.reserved.add([x, y, r], x - r, y - r, x + r, y + r); }
  isReserved(x, y) { return this.reserved.at(x, y).some(([a, b, r]) => Math.hypot(x - a, y - b) < r); }

  cellAt(x, y) {  // km -> indice de cellule, ou -1 hors carte / en mer
    const [r, c] = this.geo.xyToCell(x / K, y / K).map(Math.round);
    if (r < 1 || c < 1 || r >= this.geo.ny - 1 || c >= this.geo.nx - 1) return -1;
    const i = r * this.geo.nx + c;
    return this.world.heightmap[i] > 3 ? i : -1;
  }

  add(kind, variant, i, x, y, s, a, tint, sy = 1) {
    const r = Math.floor(i / this.geo.nx), c = i % this.geo.nx, size = kind === "house" ? TILE * 2 : TILE;
    const key = `${kind}:${variant}:${Math.floor(r / size)}:${Math.floor(c / size)}`;
    if (!this.buckets.has(key)) this.buckets.set(key, { kind, variant, list: [] });
    this.buckets.get(key).list.push({ i, x, z: -y, s, sy, a, tint });
  }

  // ---- villages : maisons alignees sur les routes autour de quelques centres --------
  buildVillages(roadCells, stations) {
    const { nx } = this.geo, { heightmap: hm, fuel } = this.world;
    const urban = [...roadCells].filter((i) => fuel[i] === 0 && hm[i] > 3 && hm[i] < 900);
    const isUrban = new Set(urban);
    const density = (i) => {
      let n = 0;
      for (let dr = -3; dr <= 3; dr++) for (let dc = -3; dc <= 3; dc++) if (isUrban.has(i + dr * nx + dc)) n++;
      return n;
    };
    const centres = [];
    const free = (x, y) => centres.every((v) => Math.hypot(v.x - x, v.y - y) > 2.6);
    // d'abord les communes des casernes, puis les zones baties les plus denses
    for (const [x, y] of stations) if (free(x, y)) centres.push({ x, y, count: 22 });
    for (const [i, d] of urban.map((i) => [i, density(i)]).sort((a, b) => b[1] - a[1] || a[0] - b[0])) {
      if (d < 7) break;
      const [x, y] = this.geo.cellToXY(Math.floor(i / nx), i % nx).map((v) => v * K);
      if (free(x, y)) centres.push({ x, y, count: Math.min(40, 6 + d) });
    }
    this.homes = new Bins();
    centres.forEach((v, n) => this.buildVillage(v, n));
  }

  buildVillage({ x, y, count }, n) {
    // segments voisins du centre, du plus proche au plus lointain
    const segs = new Set();
    for (let dx = -2; dx <= 2; dx++) for (let dy = -2; dy <= 2; dy++) for (const g of this.roads.at(x + dx * BIN, y + dy * BIN)) segs.add(g);
    const slots = [];
    for (const { s: [ax, ay, bx, by], clear } of segs) {
      const len = Math.hypot(bx - ax, by - ay);
      if (!len) continue;
      const ux = (bx - ax) / len, uy = (by - ay) / len;
      for (let t = 0.05; t < len; t += 0.13) for (const side of [-1, 1]) for (const row of [0, 1]) {
        const off = side * (clear + 0.055 + row * 0.125);
        const px = ax + ux * t - uy * off, py = ay + uy * t + ux * off;
        slots.push({ px, py, a: Math.atan2(uy, ux) + (side > 0 ? Math.PI : 0), d: Math.hypot(px - x, py - y) + row * 0.15 });
      }
    }
    slots.sort((a, b) => a.d - b.d || a.px - b.px);
    let placed = 0;
    for (const { px, py, a, d } of slots) {
      if (placed >= count || d > 1.1) break;
      const i = this.cellAt(px, py);
      if (i < 0 || this.onRoad(px, py, -0.015)) continue;
      if (this.homes.at(px, py).some(([hx, hy]) => Math.hypot(px - hx, py - hy) < 0.125)) continue;
      // casernes et points d'eau restent degages
      if (this.reserved.at(px, py).some(([sx, sy, r]) => r > 0.16 && Math.hypot(px - sx, py - sy) < r * 0.75)) continue;
      const k = n * 97 + placed, variant = placed === 2 ? 2 : noise(k, 31) < 0.3 ? 1 : 0;
      const tint = new THREE.Color(KINDS.house.tints[Math.floor(noise(k, 32) * 3)]);
      this.add("house", variant, i, px, py, 0.88 + noise(k, 33) * 0.28, a + (noise(k, 34) - 0.5) * 0.2, tint);
      this.homes.add([px, py], px - 0.13, py - 0.13, px + 0.13, py + 0.13);
      this.reserve(px, py, 0.16);  // jardin degage autour de chaque maison
      placed++;
    }
  }

  // ---- vegetation et rochers, cellule par cellule ------------------------------------
  scatter() {
    const { nx, ny } = this.geo, { heightmap: hm, fuel } = this.world;
    for (let r = 1; r < ny - 1; r++) for (let c = 1; c < nx - 1; c++) {
      const i = r * nx + c, h = hm[i], f = fuel[i];
      if (h <= 3) continue;
      // d : densite locale. Taches de ~1 km et ~4 km -> bosquets, clairieres et massifs.
      const d = patch(r, c, 4, 41) * 0.6 + patch(r, c, 17, 42) * 0.4;
      const dice = noise(i, 1);
      if (f === 1) {
        this.plant("tuft", i, r, c, 2 + (dice < 0.5 ? 1 : 0), 1.15);
      } else if (f === 2) {
        const n = d < 0.34 ? 0 : d < 0.56 ? 1 : dice < 0.55 ? 2 : 1;
        if (n) this.plant("shrub", i, r, c, n, 0.8 + d * 0.5);
        else if (dice < 0.5) this.plant("tuft", i, r, c, 1, 0.9);
      } else if (f === 3 || f === 4) {
        const kind = f === 3 ? "broadleaf" : "conifer";
        let n = d < 0.41 ? 0 : d < 0.49 ? (dice < 0.4 ? 1 : 0) : d < 0.6 ? 1 : d < 0.69 ? (dice < 0.5 ? 2 : 1) : 2;
        if (f === 4 && n && dice > 0.6) n++;
        if (n) this.plant(kind, i, r, c, n, 0.66 + (d - 0.41) * 1.5);
        else if (dice < 0.22) this.plant("shrub", i, r, c, 1, 0.75);
      } else if (h > 550 && dice < (patch(r, c, 6, 43) - 0.35) * 0.9) {
        this.plant("rock", i, r, c, 1 + (noise(i, 2) < 0.3 ? 1 : 0), 0.7 + noise(i, 3) * 1.1);
      }
    }
  }

  plant(kind, i, r, c, count, size) {
    const def = KINDS[kind], cell = this.geo.cell * K;
    const [cx, cy] = this.geo.cellToXY(r, c).map((v) => v * K);
    // la teinte suit de grandes taches (~2 km), avec une legere variation d'un sujet a l'autre
    const tone = patch(r, c, 11, 44 + def.tints.length);
    const base = Math.min(def.tints.length - 1, Math.max(0, Math.floor((tone - 0.5) * 2.2 * def.tints.length + def.tints.length / 2)));
    const variants = kind === "broadleaf" || kind === "conifer" ? 3 : kind === "tuft" ? 1 : 2;
    const radius = kind === "tuft" ? 0.02 : 0.05;
    for (let k = 0; k < count; k++) {
      const s = Math.max(0.55, Math.min(1.45, size + (noise(i, 13 + k) - 0.5) * 0.4));
      let x, y, ok = false;
      for (let t = 0; t < 3 && !ok; t++) {
        // les sujets d'une meme cellule se repartissent autour d'elle sans en sortir
        const angle = noise(i, 5) * 7 + (k * 2 * Math.PI) / count + t * 2.2;
        const rad = count > 1 || t ? 0.2 + noise(i, 9 + k + t) * 0.24 : noise(i, 9) * 0.42;
        x = cx + Math.cos(angle) * rad * cell;
        y = cy + Math.sin(angle) * rad * cell;
        ok = !this.onRoad(x, y, radius * s) && !this.isReserved(x, y);
      }
      if (!ok) continue;
      const tint = new THREE.Color(def.tints[base]).multiplyScalar(0.88 + noise(i, 21 + k) * 0.26);
      // essence dominante par bosquet, avec quelques intrus
      const v = Math.floor((noise(i, 25 + k) < 0.65 ? patch(r, c, 7, 51) * 0.999 : noise(i, 29 + k)) * variants);
      this.add(kind, v, i, x, y, s, noise(i, 17 + k) * Math.PI * 2, tint, 0.85 + noise(i, 33 + k) * 0.35);
    }
  }

  instantiate() {
    const geos = {}, mat = new THREE.MeshLambertMaterial({ vertexColors: true, flatShading: true });
    for (const { kind, variant, list } of this.buckets.values()) {
      const g = (geos[kind + variant] ||= KINDS[kind].make(variant));
      const mesh = new THREE.InstancedMesh(g, mat, list.length);
      mesh.castShadow = kind !== "tuft"; mesh.receiveShadow = true;
      list.forEach((o, n) => {
        const it = { mesh, n, i: o.i, x: o.x, z: o.z, s: o.s, sy: o.sy, a: o.a };
        mesh.setColorAt(n, o.tint);
        this.items.push(it);
        if (kind !== "house" && kind !== "rock") {
          if (!this.byCell.has(o.i)) this.byCell.set(o.i, []);
          this.byCell.get(o.i).push([it, o.tint]);
        }
      });
      (kind === "house" ? this.houses : this.plants).add(mesh);
    }
    this.buckets = this.roads = this.reserved = this.homes = null;  // ne servent qu'a la construction
  }

  place(heightAt, exag) {
    this.heightAt = heightAt; this.exag = exag;
    for (const it of this.items) this.setMatrix(it, this.burnt.has(it.i) ? 0.65 : 1);
    for (const grp of [this.plants, this.houses]) for (const m of grp.children) { m.instanceMatrix.needsUpdate = true; m.computeBoundingSphere(); }
  }

  setMatrix(it, shrink) {
    const m = (this.tmp ||= new THREE.Object3D());
    m.position.set(it.x, this.heightAt(it.x / K, -it.z / K) * K * this.exag - 0.008, it.z);
    m.rotation.set(0, it.a, 0);
    m.scale.set(it.s, it.s * it.sy, it.s).multiplyScalar(shrink);
    m.updateMatrix();
    it.mesh.setMatrixAt(it.n, m.matrix);
  }

  /** state : "burning" | "burnt" | null (retour a l'etat initial). */
  setCell(i, state) {
    const list = this.byCell.get(i);
    if (!list) return;
    if (state === "burnt") this.burnt.add(i); else this.burnt.delete(i);
    for (const [it, tint] of list) {
      it.mesh.setColorAt(it.n, state === "burning" ? FLAME : state === "burnt" ? CHAR : tint);
      this.setMatrix(it, state === "burnt" ? 0.65 : 1);
      it.mesh.instanceColor.needsUpdate = true; it.mesh.instanceMatrix.needsUpdate = true;
    }
  }
}
