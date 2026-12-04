// Scene 3D (Three.js). Unite de la scene : 1 = 1 km. x = est, z = -nord, y = altitude.
import * as THREE from "three";
import { OrbitControls } from "three/addons/controls/OrbitControls.js";
import { CSS2DRenderer, CSS2DObject } from "three/addons/renderers/CSS2DRenderer.js";
import { EQUIPMENT } from "./equipment.js";

const K = 0.001;  // m -> unites de scene
function shortName(n) {
  return n.replace(/^Centre d.incendie et de secours (de |d')?/i, "CIS ").replace(/^Centre de secours principal (de |d')?/i, "CSP ")
    .replace(/^Base forestière (de |d')?/i, "BF ").replace("Caserne synthétique", "Caserne");
}
const FUEL_COL = { 0: [0.55, 0.53, 0.5], 1: [0.78, 0.72, 0.38], 2: [0.42, 0.5, 0.27], 3: [0.2, 0.42, 0.24], 4: [0.12, 0.3, 0.22] };

export class Scene3D {
  constructor(container, world, geo, graph) {
    this.world = world; this.geo = geo; this.graph = graph;
    this.exag = 1.5;
    const { nx, ny } = geo;
    this.nx = nx; this.ny = ny; this.hm = Float32Array.from(world.heightmap);

    this.renderer = new THREE.WebGLRenderer({ antialias: true });
    this.renderer.setPixelRatio(Math.min(devicePixelRatio, 2));
    container.appendChild(this.renderer.domElement);
    this.labels = new CSS2DRenderer();
    this.labels.domElement.style.cssText = "position:absolute;inset:0;pointer-events:none";
    container.appendChild(this.labels.domElement);
    this.container = container;

    this.scene = new THREE.Scene();
    this.scene.background = new THREE.Color(0x10151c);
    this.camera = new THREE.PerspectiveCamera(45, 1, 0.1, 1500);
    const ext = Math.max(nx, ny) * geo.cell * K;           // plus grande dimension du monde, en km
    this.camera.position.set(0, ext * 0.9, ext * 0.95);
    this.controls = new OrbitControls(this.camera, this.renderer.domElement);
    this.controls.maxPolarAngle = Math.PI * 0.49;
    this.controls.target.set(0, 0, ext * 0.12);
    this.scene.add(new THREE.HemisphereLight(0xcfe0ff, 0x30281e, 0.75));
    const sun = new THREE.DirectionalLight(0xfff1dd, 1.5);
    sun.position.set(-40, 60, 30);
    this.scene.add(sun);

    this.layers = {};
    this.buildTerrain();
    this.buildFireOverlay();
    this.buildRoads();
    this.buildStations();
    this.buildWater();
    this.unitGroup = new THREE.Group(); this.scene.add(this.unitGroup);
    this.trailGroup = new THREE.Group(); this.scene.add(this.trailGroup);
    this.routeGroup = new THREE.Group(); this.scene.add(this.routeGroup);
    this.fireMarks = new THREE.Group(); this.scene.add(this.fireMarks);
    this.unitMeshes = new Map(); this.trailLines = new Map(); this.routeLines = new Map();
    this.registerLayer("units", "Unités", 0xffffff, this.unitGroup);
    this.registerLayer("trails", "Traces GPS", 0x66d9ef, this.trailGroup);
    this.registerLayer("routes", "Itinéraires suggérés", 0xffd23f, this.routeGroup);
    this.fireTexKey = "";
    this.resize(); addEventListener("resize", () => this.resize());
  }

  registerLayer(key, label, color, obj) { this.layers[key] = { label, color, obj }; }
  setLayer(key, on) { const l = this.layers[key]; if (l?.obj) l.obj.visible = on; }

  // ---- hauteur / conversions -------------------------------------------------
  heightAtXY(x, y) {  // metres -> altitude (m), interpolation bilineaire
    const [r, c] = this.geo.xyToCell(x, y);
    const r0 = Math.max(0, Math.min(this.ny - 2, Math.floor(r))), c0 = Math.max(0, Math.min(this.nx - 2, Math.floor(c)));
    const fr = Math.max(0, Math.min(1, r - r0)), fc = Math.max(0, Math.min(1, c - c0));
    const h = (rr, cc) => this.hm[rr * this.nx + cc];
    return h(r0, c0) * (1 - fr) * (1 - fc) + h(r0, c0 + 1) * (1 - fr) * fc + h(r0 + 1, c0) * fr * (1 - fc) + h(r0 + 1, c0 + 1) * fr * fc;
  }
  toScene(x, y, lift = 0.08) { return new THREE.Vector3(x * K, this.heightAtXY(x, y) * K * this.exag + lift, -y * K); }

  // ---- terrain ---------------------------------------------------------------
  buildTerrain() {
    const { nx, ny } = this, n = nx * ny;
    const pos = new Float32Array(n * 3), uv = new Float32Array(n * 2), idx = [];
    for (let r = 0; r < ny; r++) for (let c = 0; c < nx; c++) {
      const i = r * nx + c, [x, y] = this.geo.cellToXY(r, c);
      pos.set([x * K, this.hm[i] * K * this.exag, -y * K], i * 3);
      uv.set([(c + 0.5) / nx, (r + 0.5) / ny], i * 2);
      if (r < ny - 1 && c < nx - 1) idx.push(i, i + nx, i + 1, i + 1, i + nx, i + nx + 1);
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute("position", new THREE.BufferAttribute(pos, 3));
    g.setAttribute("uv", new THREE.BufferAttribute(uv, 2));
    g.setAttribute("color", new THREE.BufferAttribute(new Float32Array(n * 3), 3));
    g.setIndex(idx);
    this.terrainGeo = g;
    this.colorMode = "fuel";
    this.recolor();
    g.computeVertexNormals();
    this.terrain = new THREE.Mesh(g, new THREE.MeshLambertMaterial({ vertexColors: true }));
    this.scene.add(this.terrain);
    this.registerLayer("terrain", "Terrain", 0x7a8f5a, this.terrain);
  }
  recolor() {
    const col = this.terrainGeo.getAttribute("color");
    for (let i = 0; i < this.nx * this.ny; i++) {
      const h = this.hm[i];
      let c;
      if (this.colorMode === "fuel") {
        c = FUEL_COL[this.world.fuel[i]] ?? FUEL_COL[0];
        if (h <= 0) c = [0.1, 0.22, 0.36];
      } else {
        const t = Math.min(1, h / 1900);
        c = h <= 0 ? [0.1, 0.22, 0.36] : [0.25 + 0.65 * t, 0.3 + 0.55 * t, 0.2 + 0.5 * t];
      }
      col.setXYZ(i, ...c);
    }
    col.needsUpdate = true;
  }
  setColorMode(m) { this.colorMode = m; this.recolor(); }
  setExag(e) {
    this.exag = e;
    const p = this.terrainGeo.getAttribute("position");
    for (let i = 0; i < this.nx * this.ny; i++) p.setY(i, this.hm[i] * K * e);
    p.needsUpdate = true;
    this.terrainGeo.computeVertexNormals();
    this.buildRoads(); this.buildStations(); this.buildWater();
    this.routeLines.forEach((l) => this.routeGroup.remove(l)); this.routeLines.clear();
    this.trailLines.forEach((l) => this.trailGroup.remove(l)); this.trailLines.clear();
    if (this.fireMesh) { this.fireMesh.geometry = this.terrainGeo; }
  }

  // ---- feu : texture lue depuis les resultats du modele --------------------------
  buildFireOverlay() {
    this.fireData = new Uint8Array(this.nx * this.ny * 4);
    this.fireTex = new THREE.DataTexture(this.fireData, this.nx, this.ny, THREE.RGBAFormat);
    this.fireTex.magFilter = THREE.NearestFilter; this.fireTex.minFilter = THREE.NearestFilter;
    this.fireTex.needsUpdate = true;
    const m = new THREE.MeshBasicMaterial({ map: this.fireTex, transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 });
    this.fireMesh = new THREE.Mesh(this.terrainGeo, m);
    this.fireMesh.renderOrder = 2;
    this.scene.add(this.fireMesh);
    this.registerLayer("fire", "Feu (modèle)", 0xff5a1f, this.fireMesh);
  }
  updateFire(sim) {
    const key = sim.incidents.map((i) => `${i.id}:${Math.floor((sim.t - i.t0) / 30)}`).join("|");
    if (key === this.fireTexKey) return;
    this.fireTexKey = key;
    const d = this.fireData; d.fill(0);
    for (const inc of sim.incidents) {
      const sp = inc.spread; if (!sp) continue;
      const min = (sim.t - inc.t0) / 60;
      const burnMin = sp.fuel_burn_min, fuel = this.world.fuel, arr = sp.arrival;
      for (let i = 0; i < arr.length; i++) {
        const a = arr[i]; if (a < 0 || a > min) continue;
        const age = min - a, o = i * 4;
        if (age < burnMin[fuel[i]]) { const hot = age < 15; d[o] = 255; d[o + 1] = hot ? 170 : 85; d[o + 2] = hot ? 40 : 20; d[o + 3] = 235; }
        else { d[o] = 24; d[o + 1] = 20; d[o + 2] = 18; d[o + 3] = 190; }
      }
    }
    this.fireTex.needsUpdate = true;
    // marqueurs de depart de feu
    while (this.fireMarks.children.length < sim.incidents.length) {
      const m = new THREE.Mesh(new THREE.ConeGeometry(0.45, 1.4, 12), new THREE.MeshBasicMaterial({ color: 0xff3b1f }));
      this.fireMarks.add(m);
    }
    sim.incidents.forEach((inc, k) => { const m = this.fireMarks.children[k]; m.position.copy(this.toScene(inc.x, inc.y, 0.9)); m.rotation.x = Math.PI; });
  }

  // ---- reseau routier --------------------------------------------------------
  buildRoads() {
    for (const k of ["roads", "pistes"]) { const o = this.layers[k]?.obj; if (o) { this.scene.remove(o); o.traverse((c) => c.geometry?.dispose()); } }
    const mk = (cls, color, lift) => {
      const pts = [];
      for (const [a, b, c] of this.world.roads.edges) if (cls.includes(c)) {
        const A = this.graph.nodes[a], B = this.graph.nodes[b];
        pts.push(this.toScene(A.x, A.y, lift), this.toScene(B.x, B.y, lift));
      }
      return new THREE.LineSegments(new THREE.BufferGeometry().setFromPoints(pts), new THREE.LineBasicMaterial({ color }));
    };
    const roads = new THREE.Group();
    roads.add(mk(["route"], 0xffffff, 0.07), mk(["secondaire"], 0xb8c4d6, 0.06));
    const pistes = mk(["piste"], 0xd9a066, 0.05);
    for (const [k, o] of [["roads", roads], ["pistes", pistes]]) {
      if (this.layers[k]) o.visible = this.layers[k].obj.visible;
      this.scene.add(o);
    }
    this.registerLayer("roads", "Routes", 0xf2f2f2, roads);
    this.registerLayer("pistes", "Pistes forestières", 0xd9a066, pistes);
  }
  buildStations() {
    const old = this.layers.stations?.obj; if (old) this.scene.remove(old);
    this.stationLabels = [];
    const g = new THREE.Group();
    for (const s of this.world.stations) {
      const [x, y] = this.geo.lonLatToXY(s.lon, s.lat);
      const m = new THREE.Mesh(new THREE.CylinderGeometry(0.35, 0.35, 1.1, 10), new THREE.MeshLambertMaterial({ color: 0xd62828 }));
      m.position.copy(this.toScene(x, y, 0.55)); g.add(m);
      const el = document.createElement("div"); el.className = "label3d"; el.textContent = shortName(s.name);
      const lab = new CSS2DObject(el); lab.position.set(0, 1.1, 0); m.add(lab);
      (this.stationLabels ||= []).push({ el, obj: m });
    }
    if (old) g.visible = old.visible;
    this.scene.add(g); this.registerLayer("stations", "Casernes", 0xd62828, g);
  }
  buildWater() {
    const old = this.layers.water?.obj; if (old) this.scene.remove(old);
    const g = new THREE.Group();
    const geo = new THREE.SphereGeometry(0.22, 8, 8), mat = new THREE.MeshLambertMaterial({ color: 0x3aa0ff });
    for (const w of this.world.water) {
      const [x, y] = this.geo.lonLatToXY(w.lon, w.lat);
      const m = new THREE.Mesh(geo, mat); m.position.copy(this.toScene(x, y, 0.25)); g.add(m);
    }
    if (old) g.visible = old.visible;
    this.scene.add(g); this.registerLayer("water", "Points d'eau", 0x3aa0ff, g);
  }

  // ---- unites ----------------------------------------------------------------
  updateUnits(sim) {
    for (const u of sim.units) {
      let m = this.unitMeshes.get(u.id);
      if (!m) {
        const t = EQUIPMENT.types[u.type];
        m = new THREE.Mesh(new THREE.ConeGeometry(0.28, 0.7, 8), new THREE.MeshLambertMaterial({ color: t.color }));
        this.unitGroup.add(m); this.unitMeshes.set(u.id, m);
      }
      m.position.copy(this.toScene(u.x, u.y, 0.5));
      m.visible = u.status !== "caserne";
      if (u.route && !this.routeLines.has(u.id)) {
        const pts = u.route.pts.map((p) => this.toScene(p.x, p.y, 0.14));
        const l = new THREE.Line(new THREE.BufferGeometry().setFromPoints(pts), new THREE.LineBasicMaterial({ color: 0xffd23f }));
        this.routeGroup.add(l); this.routeLines.set(u.id, l);
      }
      if (u.trail.length > 1) {
        let l = this.trailLines.get(u.id);
        if (l) { this.trailGroup.remove(l); l.geometry.dispose(); }
        l = new THREE.Line(new THREE.BufferGeometry().setFromPoints(u.trail.map(([x, y]) => this.toScene(x, y, 0.22))), new THREE.LineBasicMaterial({ color: 0x66d9ef }));
        this.trailGroup.add(l); this.trailLines.set(u.id, l);
      }
    }
  }
  clearDynamic() {
    for (const grp of [this.unitGroup, this.trailGroup, this.routeGroup]) grp.clear();
    this.unitMeshes.clear(); this.trailLines.clear(); this.routeLines.clear();
    this.fireMarks.clear(); this.fireTexKey = ""; this.fireData.fill(0); this.fireTex.needsUpdate = true;
  }

  // ---- interaction -----------------------------------------------------------
  pickGround(ev) {
    const r = this.renderer.domElement.getBoundingClientRect();
    const ndc = new THREE.Vector2(((ev.clientX - r.left) / r.width) * 2 - 1, -((ev.clientY - r.top) / r.height) * 2 + 1);
    const ray = new THREE.Raycaster(); ray.setFromCamera(ndc, this.camera);
    const hit = ray.intersectObject(this.terrain)[0];
    return hit ? [hit.point.x / K, -hit.point.z / K] : null;
  }
  resize() {
    const w = this.container.clientWidth, h = this.container.clientHeight;
    this.renderer.setSize(w, h); this.labels.setSize(w, h);
    this.camera.aspect = w / h; this.camera.updateProjectionMatrix();
  }
  render() {
    // etiquettes des casernes : visibles seulement quand la camera est assez proche
    const lim = Math.max(this.nx, this.ny) * this.geo.cell * K * 0.4, p = new THREE.Vector3();
    for (const { el, obj } of this.stationLabels || []) { obj.getWorldPosition(p); el.style.display = this.camera.position.distanceTo(p) < lim ? "" : "none"; }
    this.controls.update(); this.renderer.render(this.scene, this.camera); this.labels.render(this.scene, this.camera); }
}
