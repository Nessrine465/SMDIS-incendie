// Patrouilles de pompiers et drones HYPOTHETIQUES de la vue « apres » : trajets, boucles, orbites, mobiles animes.
// L'animation est purement visuelle : elle ne represente ni une vitesse ni un horaire.
import * as THREE from "three";
import { mergeGeometries } from "three/addons/utils/BufferGeometryUtils.js";
import { truckModel } from "./models.js";

const TRUCK_COLOR = 0xe5231b;
const LOOP_MIN_S = 9, LOOP_MS = 900;     // duree d'un tour : au moins 9 s, sinon ~900 m par seconde
const ORBIT_S = 11, ORBIT_SHARE = 0.55;  // orbite dessinee a 55 % du rayon de la zone
const DRONE_LIFT = 0.9;

/** Drone vu de loin : croix sombre, quatre rotors et corps orange. */
function droneGeometry() {
  const piece = (geo, color, x = 0, y = 0, z = 0) => {
    const g = geo.index ? geo.toNonIndexed() : geo;
    g.deleteAttribute("uv");
    g.translate(x, y, z);
    const c = new THREE.Color(color), n = g.getAttribute("position").count;
    g.setAttribute("color", new THREE.Float32BufferAttribute(Array.from({ length: n }, () => [c.r, c.g, c.b]).flat(), 3));
    return g;
  };
  const arm = (a) => piece(new THREE.BoxGeometry(0.52, 0.03, 0.045).rotateY(a), 0x16181b);
  const parts = [arm(Math.PI / 4), arm(-Math.PI / 4), piece(new THREE.BoxGeometry(0.2, 0.09, 0.14), 0xf05a23)];
  for (const x of [-0.18, 0.18]) for (const z of [-0.18, 0.18]) parts.push(piece(new THREE.CylinderGeometry(0.1, 0.1, 0.016, 10), 0xffffff, x, 0.03, z));
  const merged = mergeGeometries(parts);
  merged.computeVertexNormals();
  return merged;
}

/** Materiau propre a chaque mobile (liberable), dessine apres les traits. */
const bodyMaterial = () => new THREE.MeshLambertMaterial({ vertexColors: true, transparent: true, emissive: 0x333333 });

/** Position (metres) et cap a la distance `s` le long d'une ligne brisee. */
function along(path, s) {
  const { pts, cum } = path;
  let lo = 0, hi = pts.length - 1;
  while (hi - lo > 1) { const mid = (lo + hi) >> 1; if (cum[mid] <= s) lo = mid; else hi = mid; }
  const a = pts[lo], b = pts[hi], span = cum[hi] - cum[lo], k = span > 0 ? (s - cum[lo]) / span : 0;
  return { x: a.x + (b.x - a.x) * k, y: a.y + (b.y - a.y) * k, heading: Math.atan2(b.y - a.y, b.x - a.x) };
}

function measure(pts) {
  const cum = [0];
  for (let i = 1; i < pts.length; i++) cum.push(cum[i - 1] + Math.hypot(pts[i].x - pts[i - 1].x, pts[i].y - pts[i - 1].y));
  return { pts, cum, length: cum.at(-1) };
}

export class PatrolLayer {
  /** Ajoute tout au groupe fourni, qui se charge de la liberation. */
  constructor(view, group, { patrols = [], drones = [] }, palette, labels = false) {
    this.view = view;
    this.group = group;
    this.palette = palette;
    this.labels = labels;
    this.movers = [];
    patrols.forEach((p, i) => this.addPatrol(p, i));
    drones.forEach((d, i) => this.addDrone(d, i));
    this.update(performance.now());
  }

  /** Points (metres) poses sur le relief tous les ~200 m. */
  drape(pts, lift) {
    const out = [], step = this.view.geo.cell;
    pts.forEach((b, i) => {
      const a = pts[i - 1];
      const n = a ? Math.max(1, Math.ceil(Math.hypot(b.x - a.x, b.y - a.y) / step)) : 1;
      for (let j = 1; j <= n; j++) out.push(a ? this.view.toScene(a.x + ((b.x - a.x) * j) / n, a.y + ((b.y - a.y) * j) / n, lift)
        : this.view.toScene(b.x, b.y, lift));
    });
    return out;
  }

  line(pts, color, width, order, dash = 0) {
    const l = this.view.fatLine(pts, color, width, dash > 0);
    if (dash > 0) { l.material.dashSize = dash; l.material.gapSize = dash * 0.8; }
    l.renderOrder = order;
    this.group.add(l);
  }

  addPatrol(p, i) {
    if (p.approach?.length > 1) this.line(this.drape(p.approach, 0.16), this.palette.approach, 1.8, 3.1, 0.3);
    const loop = p.loop?.length > 1 ? p.loop : null;
    if (loop) {
      const pts = this.drape(loop, 0.17);
      this.line(pts, "#ffffff", 5.5, 3.2);
      this.line(pts, this.palette.patrol, 3, 3.3);
    }
    if (!p.post) return;
    if (this.labels) {
      const label = this.view.callout(`P${i + 1}`, "", "post patrol");
      label.position.copy(this.view.toScene(p.post.x, p.post.y, 0.3));
      this.group.add(label);
    }

    const mesh = truckModel(TRUCK_COLOR);
    mesh.material = bodyMaterial();
    mesh.castShadow = mesh.receiveShadow = false;
    const path = measure(loop ?? [p.post, p.post]);
    this.add(mesh, { path, period: Math.max(LOOP_MIN_S, path.length / LOOP_MS), phase: i * 0.37, lift: 0.2, min: 1.2, max: 10 });
  }

  addDrone(d, i) {
    const r = d.radiusM * ORBIT_SHARE;
    const orbit = Array.from({ length: 73 }, (_, k) => {
      const a = (k / 72) * Math.PI * 2;
      return { x: d.x + Math.cos(a) * r, y: d.y + Math.sin(a) * r };
    });
    this.line(orbit.map((q) => this.view.toScene(q.x, q.y, DRONE_LIFT)), this.palette.drone, 1.2, 3.4);
    if (d.station) {   // du depart au point de l'orbite le plus proche de la caserne
      const dx = d.station.x - d.x, dy = d.station.y - d.y, k = Math.min(1, r / (Math.hypot(dx, dy) || 1));
      const end = { x: d.x + dx * k, y: d.y + dy * k };
      const pts = this.drape([d.station, end], 0.2);
      pts[pts.length - 1] = this.view.toScene(end.x, end.y, DRONE_LIFT);
      this.line(pts, this.palette.drone, 1.4, 3, 0.5);
    }
    const mesh = new THREE.Mesh(droneGeometry(), bodyMaterial());
    this.add(mesh, { path: measure(orbit), period: ORBIT_S, phase: i * 0.29, lift: DRONE_LIFT, min: 1.4, max: 8 });
  }

  add(mesh, mover) {
    mesh.renderOrder = 6;
    this.group.add(mesh);
    this.movers.push({ mesh, ...mover });
  }

  update(nowMs) {
    const camera = this.view.camera.position;
    for (const m of this.movers) {
      const s = ((nowMs / 1000 / m.period + m.phase) % 1) * m.path.length;
      const { x, y, heading } = along(m.path, s);
      m.mesh.position.copy(this.view.toScene(x, y, m.lift));
      m.mesh.rotation.y = heading;
      // grossit avec le recul pour rester lisible en vue d'ensemble
      m.mesh.scale.setScalar(Math.min(m.max, Math.max(m.min, camera.distanceTo(m.mesh.position) * 0.022)));
    }
  }
}
