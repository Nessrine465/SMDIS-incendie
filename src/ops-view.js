// Drones et dispositif tactique dans la maquette, plus le retour video d'un drone (rendu seul, aucun effet sur le modele).
// Les drones, leurs performances et les postes proposes sont des hypotheses (non sources).
import * as THREE from "three";
import { mergeGeometries } from "three/addons/utils/BufferGeometryUtils.js";
import { DRONE } from "./drones.js";
import { K } from "./terrain.js";

const ORANGE = 0xf05a23, DARK = 0x2a2e33, INK = 0x16181b;
const LINES = { appui: { color: ORANGE, width: 4, dashed: false }, flanc: { color: INK, width: 2.5, dashed: true }, repli: { color: 0x1d5a94, width: 2.5, dashed: true } };
const RING = 48, TRAIL = 121, LABEL_RANGE = 60;
const clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, v));

/** Piece coloree par sommet, pour fusionner le chassis en une seule geometrie. */
function part(geo, color, x = 0, y = 0, z = 0) {
  const g = geo.index ? geo.toNonIndexed() : geo;
  g.deleteAttribute("uv");
  g.translate(x, y, z);
  const c = new THREE.Color(color), col = new Float32Array(g.getAttribute("position").count * 3);
  for (let i = 0; i < col.length; i += 3) col.set([c.r, c.g, c.b], i);
  g.setAttribute("color", new THREE.BufferAttribute(col, 3));
  return g;
}
const merge = (parts) => { const g = mergeGeometries(parts); parts.forEach((p) => p.dispose()); g.computeVertexNormals(); return g; };
const box = (w, h, d) => new THREE.BoxGeometry(w, h, d);
const cyl = (r1, r2, h, n) => new THREE.CylinderGeometry(r1, r2, h, n);
const HUBS = [[0.17, 0.17], [-0.17, 0.17], [-0.17, -0.17], [0.17, -0.17]];

/** Quadricoptere low-poly, nez vers +x, envergure d'environ 0,5 unite avant mise a l'echelle. */
function droneBody() {
  const parts = [
    part(box(0.2, 0.07, 0.13), ORANGE),
    part(box(0.11, 0.035, 0.09), 0xfdfcfa, -0.015, 0.05, 0),
    part(box(0.05, 0.05, 0.07), DARK, 0.115, -0.04, 0),          // nacelle camera
    part(box(0.012, 0.028, 0.028), 0x9fd0e8, 0.145, -0.04, 0),
    part(box(0.48, 0.022, 0.03).rotateY(Math.PI / 4), DARK),
    part(box(0.48, 0.022, 0.03).rotateY(-Math.PI / 4), DARK),
  ];
  for (const [x, z] of HUBS) parts.push(part(cyl(0.024, 0.028, 0.05, 6), x > 0 ? ORANGE : DARK, x, 0.012, z));
  for (const z of [-0.07, 0.07]) parts.push(part(box(0.18, 0.012, 0.014), DARK, 0, -0.085, z), part(box(0.014, 0.06, 0.012), DARK, 0, -0.055, z));
  return merge(parts);
}

/** Repere de poste : socle hexagonal et pointe tournee vers le sol. */
function postPin() {
  return merge([
    part(cyl(0.13, 0.13, 0.025, 6), 0xfdfcfa, 0, 0.012, 0),
    part(new THREE.ConeGeometry(0.075, 0.22, 4).rotateX(Math.PI), ORANGE, 0, 0.14, 0),
    part(new THREE.OctahedronGeometry(0.065), ORANGE, 0, 0.3, 0),
  ]);
}

const flatMaterial = (color, opacity) => new THREE.MeshBasicMaterial({ color, transparent: true, opacity, depthTest: false, depthWrite: false, side: THREE.DoubleSide, toneMapped: false });

function buffer(count) {
  const g = new THREE.BufferGeometry();
  g.setAttribute("position", new THREE.BufferAttribute(new Float32Array(count * 3), 3).setUsage(THREE.DynamicDrawUsage));
  return g;
}

export class OpsView {
  constructor(view) {
    this.view = view;
    this.fleet = this.command = this.sim = null;
    this.drones = new Map(); this.posts = new Map(); this.lines = new Map(); this.states = new Map();
    this.droneGroup = new THREE.Group(); this.tacticGroup = new THREE.Group();
    view.scene.add(this.droneGroup, this.tacticGroup);
    view.registerLayer("drones", "Drones (hypothèse)", ORANGE, this.droneGroup);
    view.registerLayer("tactics", "Dispositif tactique", INK, this.tacticGroup);

    // geometries et materiaux communs : jamais liberes par drop()
    this.solid = new THREE.MeshLambertMaterial({ vertexColors: true, emissive: 0x2a2a2a });
    this.bladeMat = new THREE.MeshBasicMaterial({ color: INK, toneMapped: false });
    this.discMat = new THREE.MeshBasicMaterial({ color: INK, transparent: true, opacity: 0.13, depthWrite: false, side: THREE.DoubleSide, toneMapped: false });
    this.bodyGeo = droneBody(); this.pinGeo = postPin();
    this.bladeGeo = box(0.19, 0.006, 0.022);
    this.discGeo = new THREE.CircleGeometry(0.1, 14).rotateX(-Math.PI / 2);
    this.shared = new Set([this.solid, this.bladeMat, this.discMat, this.bodyGeo, this.pinGeo, this.bladeGeo, this.discGeo]);

    this.feedCamera = new THREE.PerspectiveCamera(52, 1.6, 0.02, 600);
    this.v = new THREE.Vector3(); this.clip = "";
  }

  /** Retire un objet et libere ce qui lui est propre. */
  drop(obj) {
    obj.traverse((c) => {
      if (c.isCSS2DObject) c.element.remove();
      if (c.geometry && !this.shared.has(c.geometry)) c.geometry.dispose();
      if (c.material && !this.shared.has(c.material)) c.material.dispose();
    });
    obj.removeFromParent();
  }

  label(title, sub, cls) {
    const obj = this.view.callout(title, sub, cls);
    obj.userData = { b: obj.element.querySelector("b"), s: obj.element.querySelector("small") };
    return obj;
  }
  setText(label, title, sub) {
    const { b, s } = label.userData;
    if (b.textContent !== title) b.textContent = title;
    if (s.textContent !== sub) s.textContent = sub;
  }

  // ---- drones ----------------------------------------------------------------
  makeDrone(d) {
    const root = new THREE.Group(), model = new THREE.Group();
    model.add(new THREE.Mesh(this.bodyGeo, this.solid));
    const rotors = HUBS.map(([x, z]) => {
      const rotor = new THREE.Group(); rotor.position.set(x, 0.045, z);
      rotor.add(new THREE.Mesh(this.bladeGeo, this.bladeMat), new THREE.Mesh(this.discGeo, this.discMat));
      model.add(rotor);
      return rotor;
    });
    const label = this.label(d.id, d.status, "post uav");
    label.position.set(0, 0.1, 0); model.add(label);

    // cercle d'observation : ruban pose sur le relief, mis a jour sur place
    const ringGeo = buffer((RING + 1) * 2), index = [];
    for (let i = 0; i < RING; i++) index.push(2 * i, 2 * i + 1, 2 * i + 2, 2 * i + 1, 2 * i + 3, 2 * i + 2);
    ringGeo.setIndex(index);
    const ring = new THREE.Mesh(ringGeo, flatMaterial(ORANGE, 0.8));
    const trail = new THREE.Line(buffer(TRAIL), new THREE.LineBasicMaterial({ color: ORANGE, transparent: true, opacity: 0.75, depthTest: false, toneMapped: false }));
    const drop = new THREE.Line(buffer(2), new THREE.LineBasicMaterial({ color: INK, transparent: true, opacity: 0.35, toneMapped: false }));
    for (const o of [ring, trail, drop]) { o.frustumCulled = false; o.renderOrder = 4; }
    root.add(model, ring, trail, drop);
    this.droneGroup.add(root);
    return { root, model, rotors, label, ring, trail, drop, spin: 0, ringKey: "" };
  }

  /** Hauteur d'affichage au-dessus du sol : au moins de quoi se detacher des flammes quand on prend du recul. */
  lift(d, scale) { return d.status === "recharge" ? 0.1 * scale : DRONE.altitudeM * K * this.view.exag + 0.2 * scale; }

  updateDrone(d, e, now) {
    const view = this.view, flying = d.status !== "recharge";
    const ground = view.toScene(d.x, d.y, 0);
    const scale = clamp(view.camera.position.distanceTo(ground) * 0.022, 0.7, 7);
    const lift = this.lift(d, scale), phase = d.id.charCodeAt(d.id.length - 1);   // vol stationnaire desynchronise
    e.model.position.set(ground.x, ground.y + lift + (flying ? 0.02 * scale * Math.sin(now / 380 + phase) : 0), ground.z);
    e.model.rotation.y = d.heading;                       // 0 = est, sens direct : identique a la scene
    e.model.scale.setScalar(scale);
    if (flying) e.spin = (now / 1000) * 38;
    e.rotors.forEach((r, i) => { r.rotation.y = (i % 2 ? -e.spin : e.spin) + i; });
    this.setText(e.label, d.id, `${d.status} · ${Math.round(d.battery * 100)} %`);

    e.ring.visible = e.drop.visible = flying;
    e.trail.visible = flying && d.trail.length > 0;
    if (!flying) return;

    const dp = e.drop.geometry.getAttribute("position");
    dp.setXYZ(0, ground.x, ground.y + 0.03, ground.z); dp.setXYZ(1, ground.x, e.model.position.y, ground.z);
    dp.needsUpdate = true;

    const watching = d.status === "observation";
    e.ring.material.color.setHex(watching ? ORANGE : INK);
    e.ring.material.opacity = watching ? 0.85 : 0.3;
    const width = 25 * clamp(scale, 1, 5);                // metres, plus large avec le recul
    const key = `${Math.round(d.x / 20)}:${Math.round(d.y / 20)}:${width.toFixed(0)}:${view.exag}`;
    if (key !== e.ringKey) {
      e.ringKey = key;
      const p = e.ring.geometry.getAttribute("position"), half = width / 2, R = DRONE.viewRadiusM;
      for (let i = 0; i <= RING; i++) {
        const a = (i / RING) * Math.PI * 2, cos = Math.cos(a), sin = Math.sin(a);
        [R - half, R + half].forEach((r, side) => {
          const q = view.toScene(d.x + cos * r, d.y + sin * r, 0.07);
          p.setXYZ(2 * i + side, q.x, q.y, q.z);
        });
      }
      p.needsUpdate = true;
    }

    const tp = e.trail.geometry.getAttribute("position"), pts = d.trail.slice(-(TRAIL - 1));
    pts.forEach(([x, y], i) => { const q = view.toScene(x, y, lift); tp.setXYZ(i, q.x, q.y, q.z); });
    tp.setXYZ(pts.length, e.model.position.x, e.model.position.y, e.model.position.z);
    tp.needsUpdate = true;
    e.trail.geometry.setDrawRange(0, pts.length + 1);
  }

  // ---- dispositif tactique ---------------------------------------------------
  /** Ligne tactique rechantillonnee pour epouser le relief ; reconstruite seulement si elle bouge. */
  updateLine(key, line) {
    const style = LINES[line.kind] ?? LINES.flanc;
    const sig = `${line.kind}|${this.view.exag}|${line.points.map((p) => `${Math.round(p.x / 10)},${Math.round(p.y / 10)}`).join(";")}`;
    const old = this.lines.get(key);
    if (old?.userData.sig === sig) return;
    if (old) { this.drop(old); this.lines.delete(key); }
    const pts = [], step = this.view.geo.cell;
    for (let i = 1; i < line.points.length; i++) {
      const a = line.points[i - 1], b = line.points[i], n = clamp(Math.ceil(Math.hypot(b.x - a.x, b.y - a.y) / step), 1, 80);
      for (let j = i === 1 ? 0 : 1; j <= n; j++) pts.push(this.view.toScene(a.x + ((b.x - a.x) * j) / n, a.y + ((b.y - a.y) * j) / n, 0.12));
    }
    if (pts.length < 2) return;
    const obj = this.view.fatLine(pts, style.color, style.width, style.dashed);
    obj.userData.sig = sig;
    this.tacticGroup.add(obj); this.lines.set(key, obj);
  }

  makePost() {
    const root = new THREE.Group(), pin = new THREE.Mesh(this.pinGeo, this.solid);
    const label = this.label("", "", "post");
    label.position.set(0, 0.36, 0);
    root.add(pin, label); this.tacticGroup.add(root);
    return { root, pin, label };
  }

  updateTactics(sim) {
    const view = this.view, posts = new Set(), lines = new Set();
    this.states.clear();
    for (const inc of sim.incidents) {
      const s = this.command.state(inc.id);
      if (!s) continue;
      this.states.set(inc.id, s);
      (s.lines ?? []).forEach((line, i) => { const key = `${inc.id}:${i}`; lines.add(key); this.updateLine(key, line); });
      for (const post of s.posts ?? []) {
        const key = `${inc.id}:${post.unitId}`;
        let e = this.posts.get(key);
        if (!e) this.posts.set(key, (e = this.makePost()));
        posts.add(key);
        e.root.position.copy(view.toScene(post.x, post.y, 0.05));
        const dist = view.camera.position.distanceTo(e.root.position);
        e.pin.scale.setScalar(clamp(dist * 0.02, 0.6, 3));
        e.label.position.y = 0.36 * e.pin.scale.y;
        e.label.visible = dist < LABEL_RANGE;
        this.setText(e.label, post.role, `${post.unitId} · poste (hypothèse)`);
      }
    }
    for (const [key, e] of this.posts) if (!posts.has(key)) { this.drop(e.root); this.posts.delete(key); }
    for (const [key, l] of this.lines) if (!lines.has(key)) { this.drop(l); this.lines.delete(key); }
    this.declutter();
  }

  /** Pas d'etiquettes de poste empilees : la premiere garde la place. */
  declutter() {
    const view = this.view, w = view.container.clientWidth, h = view.container.clientHeight, taken = [];
    for (const e of this.posts.values()) {
      if (!e.label.visible) continue;
      this.v.copy(e.root.position); this.v.y += e.label.position.y; this.v.project(view.camera);
      const x = ((this.v.x + 1) / 2) * w, y = ((1 - this.v.y) / 2) * h;
      const box = [x, y - 32, x + Math.max(90, e.label.userData.s.textContent.length * 4.5 + 18), y];
      if (taken.some((b) => box[0] < b[2] && box[2] > b[0] && box[1] < b[3] && box[3] > b[1])) e.label.visible = false;
      else taken.push(box);
    }
  }

  // ---- cycle -----------------------------------------------------------------
  update(fleet, command, sim, now = performance.now()) {
    this.fleet = fleet; this.command = command; this.sim = sim;
    const seen = new Set();
    for (const d of fleet.drones) {
      let e = this.drones.get(d.id);
      if (!e) this.drones.set(d.id, (e = this.makeDrone(d)));
      seen.add(d.id);
      this.updateDrone(d, e, now);
    }
    for (const [id, e] of this.drones) if (!seen.has(id)) { this.drop(e.root); this.drones.delete(id); }
    this.updateTactics(sim);
  }

  clear() {
    for (const m of [this.drones, this.posts]) { m.forEach((e) => this.drop(e.root)); m.clear(); }
    this.lines.forEach((l) => this.drop(l)); this.lines.clear(); this.states.clear();
    this.maskLabels("");
  }

  // ---- retour video ----------------------------------------------------------
  /** Les etiquettes HTML sont au-dessus du canvas : on les decoupe a l'emplacement du retour video. */
  maskLabels(clip) {
    if (clip === this.clip) return;
    this.clip = clip;
    this.view.labels.domElement.style.clipPath = clip;
  }

  /** Place la camera du drone : vers son feu, sinon vers l'avant et le sol. */
  aimFeed(d) {
    const view = this.view, cam = this.feedCamera, here = view.toScene(d.x, d.y, 0);
    const watching = d.incidentId != null && (d.status === "observation" || d.status === "vers le feu");
    const inc = watching ? this.sim.incidents.find((i) => i.id === d.incidentId) : null;
    const center = inc ? this.states.get(inc.id)?.shape?.center ?? inc : null;
    const fx = Math.cos(d.heading), fz = -Math.sin(d.heading);
    const target = center ? view.toScene(center.x, center.y, 0.2) : here.clone().add(new THREE.Vector3(fx * 1.4, 0, fz * 1.4));
    if (!center) target.y = view.toScene(target.x / K, -target.z / K, 0).y;
    let dx = here.x - target.x, dz = here.z - target.z, flat = Math.hypot(dx, dz);
    if (flat < 0.9) { dx = -fx; dz = -fz; here.x = target.x + dx * 0.9; here.z = target.z + dz * 0.9; flat = 0.9; }
    // cadrage : camera un peu plus haute que le drone si besoin, pour voir par-dessus le relief
    const height = Math.max(this.lift(d, 1), Math.min(2.6, flat * 0.5), 0.6);
    const under = view.toScene(here.x / K, -here.z / K, 0).y;
    cam.position.set(here.x, Math.max(under + height, target.y + Math.min(2.6, flat * 0.4)), here.z);
    cam.lookAt(target);
  }

  renderFeed(rect, droneId) {
    const view = this.view, renderer = view.renderer;
    const d = rect && this.sim ? this.fleet.drones.find((q) => q.id === droneId) : null;
    const canvas = d ? renderer.domElement.getBoundingClientRect() : null;
    if (!d || rect.width < 2 || rect.height < 2 || rect.right <= canvas.left || rect.left >= canvas.right || rect.bottom <= canvas.top || rect.top >= canvas.bottom) {
      this.maskLabels("");
      return;
    }
    const left = rect.left - canvas.left, top = rect.top - canvas.top, w = rect.width, h = rect.height;
    const px = (v) => `${Math.round(v)}px`, x0 = px(left), y0 = px(top), x1 = px(left + w), y1 = px(top + h);
    this.maskLabels(`polygon(evenodd, 0 0, 100% 0, 100% 100%, 0 100%, 0 0, ${x0} ${y0}, ${x1} ${y0}, ${x1} ${y1}, ${x0} ${y1}, ${x0} ${y0})`);

    const cam = this.feedCamera;
    cam.aspect = w / h; cam.updateProjectionMatrix();
    this.aimFeed(d);

    // etat modifie le temps du rendu, puis restaure
    const undo = [];
    const set = (obj, key, value) => { const old = obj[key]; obj[key] = value; undo.push(() => { obj[key] = old; }); };
    const rescale = (obj, s) => { const old = obj.scale.x; obj.scale.setScalar(s); undo.push(() => obj.scale.setScalar(old)); };
    set(view.scene.fog, "near", 7); set(view.scene.fog, "far", 55);
    set(view.fireMarks, "visible", false);
    set(view.cursor, "visible", false);
    // une camera ne voit ni traces GPS, ni itineraires, ni lignes tactiques
    set(view.layers.trails.obj, "visible", false);
    set(view.layers.routes.obj, "visible", false);
    for (const line of this.lines.values()) set(line, "visible", false);
    for (const s of view.stations) rescale(s.mesh, 0.8);
    for (const m of view.unitMeshes.values()) rescale(m, 0.8);
    for (const e of this.posts.values()) rescale(e.pin, 0.6);
    for (const [id, e] of this.drones) {
      if (id === droneId) set(e.root, "visible", false);
      else rescale(e.model, 0.7);
    }
    // les flammes et la fumee grossissent selon la distance a la camera : recalculees pour le drone
    const fire = view.effects;
    (fire.eye ||= new THREE.Vector3()).copy(cam.position);
    fire.animate(performance.now() / 1000);

    const viewport = renderer.getViewport(new THREE.Vector4()), scissor = renderer.getScissor(new THREE.Vector4());
    const scissorTest = renderer.getScissorTest(), clear = renderer.getClearColor(new THREE.Color()), alpha = renderer.getClearAlpha();
    try {
      const bottom = canvas.bottom - rect.bottom;       // origine WebGL : en bas a gauche
      renderer.setViewport(left, bottom, w, h);
      renderer.setScissor(left, bottom, w, h);
      renderer.setScissorTest(true);
      renderer.setClearColor(view.scene.fog.color, 1);
      renderer.render(view.scene, cam);
    } finally {
      renderer.setViewport(viewport); renderer.setScissor(scissor); renderer.setScissorTest(scissorTest);
      renderer.setClearColor(clear, alpha);
      fire.eye.copy(view.camera.position);              // la prochaine image principale reprend ses tailles
      undo.reverse().forEach((f) => f());
    }
  }
}
