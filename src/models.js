// Petits modeles low-poly construits par code (aucun fichier 3D externe). Unite : 1 = 1 km.
import * as THREE from "three";
import { mergeGeometries } from "three/addons/utils/BufferGeometryUtils.js";

/** Colore une geometrie (couleurs par sommet) pour pouvoir fusionner plusieurs pieces. */
function part(geo, color, x = 0, y = 0, z = 0) {
  const g = geo.index ? geo.toNonIndexed() : geo;
  g.deleteAttribute("uv");
  g.translate(x, y, z);
  const c = new THREE.Color(color), n = g.getAttribute("position").count;
  const col = new Float32Array(n * 3);
  for (let i = 0; i < n; i++) col.set([c.r, c.g, c.b], i * 3);
  g.setAttribute("color", new THREE.BufferAttribute(col, 3));
  return g;
}
const merge = (parts) => { const g = mergeGeometries(parts); g.computeVertexNormals(); return g; };
const box = (w, h, d) => new THREE.BoxGeometry(w, h, d);
const cyl = (r1, r2, h, n) => new THREE.CylinderGeometry(r1, r2, h, n);

// Plantes : blanches, teintees ensuite par instance. Le tronc reste plus sombre.
// Chaque type a quelques variantes (`v`) ; peu de triangles car il y en a des dizaines de milliers.
const hash = (x, y, z, k) => { const s = Math.sin(x * 917.3 + y * 413.7 + z * 271.9 + k * 57.1) * 43758.5453; return s - Math.floor(s) - 0.5; };

/** Aspect "taille a la main" : sommets legerement deplaces (les sommets partages bougent ensemble). */
function carve(geo, amount, seed) {
  const p = geo.getAttribute("position");
  for (let i = 0; i < p.count; i++) {
    const x = p.getX(i), y = p.getY(i), z = p.getZ(i), k = 1 + hash(x, y, z, seed) * amount;
    p.setXYZ(i, x * k, y * k, z * k);
  }
  return geo;
}
/** Ombre peinte : le dessous de la piece est plus sombre que le dessus. */
function shade(g, low = 0.66, high = 1.08) {
  g.computeBoundingBox();
  const { min, max } = g.boundingBox, p = g.getAttribute("position"), col = g.getAttribute("color");
  for (let i = 0; i < p.count; i++) {
    const k = low + (high - low) * ((p.getY(i) - min.y) / (max.y - min.y || 1));
    col.setXYZ(i, col.getX(i) * k, col.getY(i) * k, col.getZ(i) * k);
  }
  return g;
}
const ico = (r, sx, sy, sz, seed) => carve(new THREE.IcosahedronGeometry(r, 0), 0.28, seed).scale(sx, sy, sz);
const octa = (r, sx, sy, sz, seed) => carve(new THREE.OctahedronGeometry(r, 0), 0.3, seed).scale(sx, sy, sz);
const blob = (geo, x, y, z) => shade(part(geo, 0xffffff, x, y, z));
const trunk = (h, r = 0.011) => part(new THREE.CylinderGeometry(r * 0.7, r, h, 3, 1, true), 0x8d6a50, 0, h / 2, 0);
const skirt = (r, h, n, y) => shade(part(new THREE.ConeGeometry(r, h, n, 1, true), 0xffffff, 0, y, 0), 0.7, 1.1);

export const conifer = (v = 0) => merge([
  // 0 : sapin a deux etages
  () => [trunk(0.07), skirt(0.062, 0.12, 7, 0.11), skirt(0.045, 0.11, 7, 0.175)],
  // 1 : fleche elancee a trois etages
  () => [trunk(0.06), skirt(0.047, 0.1, 6, 0.095), skirt(0.037, 0.095, 6, 0.15), skirt(0.025, 0.09, 6, 0.205)],
  // 2 : pin laricio, fut nu et houppier plat
  () => [trunk(0.16), blob(ico(0.062, 1.1, 0.5, 1, 3), 0, 0.17, 0), blob(octa(0.035, 1.1, 0.6, 1, 4), 0.025, 0.205, 0.008)],
][v]());

export const broadleaf = (v = 0) => merge([
  () => [trunk(0.08), blob(ico(0.07, 1, 0.92, 1, 1), 0, 0.12, 0)],
  () => [trunk(0.07), blob(ico(0.058, 1, 0.9, 1, 5), -0.018, 0.105, 0), blob(octa(0.047, 1.1, 1, 1.1, 6), 0.035, 0.135, 0.012)],
  () => [trunk(0.08), blob(ico(0.054, 1, 1.45, 1, 7), 0, 0.135, 0)],
][v]());

/** Maquis : buissons bas et ronds, sans tronc. */
export const shrub = (v = 0) => merge([
  () => [blob(ico(0.048, 1.1, 0.7, 1, 8), 0, 0.027, 0), blob(octa(0.032, 1, 0.85, 1, 9), 0.05, 0.02, 0.022)],
  () => [blob(octa(0.042, 1, 0.9, 1, 10), -0.024, 0.03, 0), blob(octa(0.033, 1, 0.9, 1, 11), 0.03, 0.024, 0.02),
    blob(octa(0.026, 1, 1, 1, 12), 0.008, 0.018, -0.036)],
][v]());

export const tuft = () => merge([[0.015, 0.058, 0, 0], [0.012, 0.042, 0.038, 0.018], [0.012, 0.048, -0.03, 0.032]]
  .map(([r, h, x, z]) => shade(part(new THREE.ConeGeometry(r, h, 3, 1, true), 0xffffff, x, h / 2, z), 0.75, 1.1)));

/** Toit a deux pans (prisme), faitage selon x. */
function gable(w, h, d, color, y) {
  const x = w / 2, z = d / 2, A = [-x, 0, z], B = [x, 0, z], C = [x, 0, -z], D = [-x, 0, -z], E = [-x, h, 0], F = [x, h, 0];
  const g = new THREE.BufferGeometry();
  g.setAttribute("position", new THREE.Float32BufferAttribute([A, B, F, A, F, E, C, D, E, C, E, F, B, C, F, D, A, E].flat(), 3));
  g.computeVertexNormals();
  return part(g, color, 0, y, 0);
}
/** Maisons de village (0 : petite, 1 : a etage) et clocher (2). Le socle descend sous le sol (pentes). */
export const house = (v = 0) => merge([
  () => [part(box(0.095, 0.1, 0.072), 0xfbf3e4, 0, 0.012, 0), gable(0.108, 0.04, 0.088, 0xbe6446, 0.062),
    part(box(0.016, 0.03, 0.016), 0xe8dccb, 0.025, 0.095, 0.01), part(box(0.02, 0.032, 0.004), 0x6a5648, -0.012, 0.016, 0.037)],
  () => [part(box(0.13, 0.13, 0.072), 0xf1dfc4, 0, 0.027, 0), gable(0.142, 0.038, 0.088, 0xa9553d, 0.092),
    ...[-0.038, 0, 0.038].map((x) => part(box(0.018, 0.022, 0.004), 0x56707c, x, 0.058, 0.037))],
  () => [part(box(0.14, 0.12, 0.085), 0xfffaf0, 0.025, 0.022, 0), gable(0.15, 0.045, 0.1, 0xbe6446, 0.082).translate(0.025, 0, 0),
    part(box(0.056, 0.3, 0.056), 0xfffaf0, -0.07, 0.11, 0),
    part(new THREE.ConeGeometry(0.048, 0.11, 4).rotateY(Math.PI / 4), 0x7a3b2e, -0.07, 0.315, 0)],
][v]());

export const rock = (v = 0) => merge([
  () => [shade(part(ico(0.07, 1, 0.65, 0.85, 13), 0xffffff, 0, 0.022, 0), 0.75, 1.1)],
  () => [shade(part(ico(0.055, 0.9, 1.05, 0.8, 14), 0xffffff, 0, 0.032, 0), 0.75, 1.1),
    shade(part(octa(0.04, 1.2, 0.7, 1, 15), 0xffffff, 0.058, 0.014, 0.02), 0.75, 1.1)],
][v]());

export const waterTank = () => merge([
  part(cyl(0.11, 0.11, 0.1, 10), 0xe9edf0, 0, 0.05, 0),
  part(cyl(0.085, 0.085, 0.02, 10), 0x2f8fd0, 0, 0.11, 0),
]);

const solid = new THREE.MeshLambertMaterial({ vertexColors: true });
function mesh(geo) { const m = new THREE.Mesh(geo, solid); m.castShadow = m.receiveShadow = true; return m; }

/** Caserne : batiment blanc a toit orange, trois portes et un mat. */
export function stationModel() {
  const parts = [
    part(box(0.72, 0.04, 0.54), 0xd9d5cd, 0, 0.02, 0),
    part(box(0.5, 0.2, 0.32), 0xfdfcfa, -0.06, 0.14, -0.04),
    part(box(0.54, 0.05, 0.36), 0xf05a23, -0.06, 0.265, -0.04),
    part(box(0.14, 0.36, 0.14), 0xfdfcfa, 0.25, 0.22, -0.1),
    part(box(0.17, 0.045, 0.17), 0xf05a23, 0.25, 0.42, -0.1),
  ];
  for (let i = 0; i < 3; i++) parts.push(part(box(0.11, 0.12, 0.01), 0x2a2e33, -0.22 + i * 0.16, 0.1, 0.123));
  return mesh(merge(parts));
}

/** Vehicule : cabine, citerne, six roues. L'avant pointe vers +x. */
export function truckModel(color) {
  const parts = [
    part(box(0.46, 0.04, 0.17), 0x2a2e33, 0, 0.085, 0),
    part(box(0.15, 0.15, 0.19), color, 0.15, 0.18, 0),
    part(box(0.012, 0.06, 0.16), 0x9fd0e8, 0.228, 0.21, 0),
    part(box(0.27, 0.12, 0.19), color, -0.09, 0.165, 0),
    part(box(0.27, 0.025, 0.12), 0xf4f2ee, -0.09, 0.237, 0),
    part(box(0.05, 0.03, 0.1), 0x3d8fe0, 0.15, 0.27, 0),
  ];
  for (const x of [0.15, -0.07, -0.18]) for (const z of [-0.1, 0.1]) {
    const w = cyl(0.045, 0.045, 0.035, 8); w.rotateX(Math.PI / 2);
    parts.push(part(w, 0x1c1f23, x, 0.047, z));
  }
  return mesh(merge(parts));
}
