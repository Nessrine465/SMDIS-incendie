// Scene 3D (Three.js) : maquette eclairee en studio. 1 = 1 km. x = est, z = -nord, y = altitude.
import * as THREE from "three";
import { OrbitControls } from "three/addons/controls/OrbitControls.js";
import { CSS2DRenderer, CSS2DObject } from "three/addons/renderers/CSS2DRenderer.js";
import { Line2 } from "three/addons/lines/Line2.js";
import { LineGeometry } from "three/addons/lines/LineGeometry.js";
import { LineMaterial } from "three/addons/lines/LineMaterial.js";
import { EQUIPMENT } from "./equipment.js";
import { K, applyHeights, buildContext, buildSea, buildTerrainGeometry, terrainColors } from "./terrain.js";
import { stationModel, truckModel, waterTank } from "./models.js";
import { Vegetation } from "./vegetation.js";
import { FireEffects } from "./effects.js";

export function shortName(n) {
  return n.replace(/^Centre d.incendie et de secours (de |d')?/i, "CIS ").replace(/^Centre de secours principal (de |d')?/i, "CSP ")
    .replace(/^Base forestière (de |d')?/i, "BF ").replace("Caserne synthétique", "Caserne");
}
const NORTH_SQUASH = 0.6;
const HOME = { azimuth: 0, polar: 0.5 };   // nord en haut : la forme de l'ile se reconnait

/** Retire un objet et libere ses geometries, materiaux et etiquettes (les materiaux partages sont recharges au besoin). */
function discard(obj) {
  if (!obj) return;
  obj.traverse((c) => {
    if (c.isCSS2DObject) c.element.remove();
    c.geometry?.dispose();
    c.material?.dispose();
    if (c.isInstancedMesh) c.dispose();
  });
  obj.removeFromParent();
}

export class Scene3D {
  constructor(container, world, geo, graph, context) {
    this.world = world; this.geo = geo; this.graph = graph; this.container = container;
    this.context = context;
    this.exag = 2.2;
    this.nx = geo.nx; this.ny = geo.ny; this.hm = Float32Array.from(world.heightmap);

    this.renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true });
    this.renderer.setPixelRatio(Math.min(devicePixelRatio, 1.5));
    this.renderer.toneMapping = THREE.NeutralToneMapping;
    this.renderer.shadowMap.enabled = true;
    this.renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    this.renderer.shadowMap.autoUpdate = false;
    container.appendChild(this.renderer.domElement);
    this.labels = new CSS2DRenderer();
    this.labels.domElement.className = "labels";
    container.appendChild(this.labels.domElement);

    this.scene = new THREE.Scene();
    this.scene.fog = new THREE.Fog(0xe9e7e2, 400, 1100);   // l'horizon se fond dans le ciel
    this.camera = new THREE.PerspectiveCamera(28, 1, 0.5, 2500);
    this.controls = new OrbitControls(this.camera, this.renderer.domElement);
    this.controls.maxPolarAngle = Math.PI * 0.44;
    this.controls.minDistance = 4; this.controls.maxDistance = 900;
    this.controls.enableDamping = true; this.controls.zoomToCursor = true;
    this.controls.addEventListener("start", () => { this.flight = null; });
    this.bindKeys();

    this.scene.add(new THREE.HemisphereLight(0xffffff, 0xc9bfae, 1.9));
    this.sun = new THREE.DirectionalLight(0xfff3e2, 2.1);
    this.sun.castShadow = true;
    this.sun.shadow.mapSize.set(4096, 4096);
    this.sun.shadow.bias = -0.0004; this.sun.shadow.normalBias = 0.03;
    this.scene.add(this.sun, this.sun.target);

    this.layers = {};
    this.buildTerrain();
    this.buildFireOverlay();
    this.buildVegetation();
    this.buildRoads();
    this.buildStations();
    this.buildWater();
    for (const [key, label, color] of [["units", "Unités", 0xd6182b], ["trails", "Traces GPS", 0x16181b], ["routes", "Itinéraires", 0xf05a23]]) {
      const g = new THREE.Group(); this.scene.add(g); this.registerLayer(key, label, color, g);
    }
    this.fireMarks = new THREE.Group(); this.scene.add(this.fireMarks);
    this.unitMeshes = new Map(); this.trailLines = new Map(); this.routeLines = new Map();
    this.fireTexKey = ""; this.burnState = new Map();
    this.cursor = this.ring(0.7, 0x16181b); this.cursor.visible = false; this.scene.add(this.cursor);
    this.resize(); addEventListener("resize", () => this.resize());
    this.overview(true);
  }

  registerLayer(key, label, color, obj) { this.layers[key] = { label, color, obj }; }
  setLayer(key, on) {
    const l = this.layers[key];
    if (l?.obj) l.obj.visible = on;
    this.renderer.shadowMap.needsUpdate = true;
  }

  // ---- hauteur / conversions -------------------------------------------------
  heightAtXY(x, y) {  // metres -> altitude (m), interpolation bilineaire
    const [r, c] = this.geo.xyToCell(x, y);
    const r0 = Math.max(0, Math.min(this.ny - 2, Math.floor(r))), c0 = Math.max(0, Math.min(this.nx - 2, Math.floor(c)));
    const fr = Math.max(0, Math.min(1, r - r0)), fc = Math.max(0, Math.min(1, c - c0));
    const h = (rr, cc) => this.hm[rr * this.nx + cc];
    return h(r0, c0) * (1 - fr) * (1 - fc) + h(r0, c0 + 1) * (1 - fr) * fc + h(r0 + 1, c0) * fr * (1 - fc) + h(r0 + 1, c0 + 1) * fr * fc;
  }
  toScene(x, y, lift = 0.08) { return new THREE.Vector3(x * K, Math.max(0, this.heightAtXY(x, y)) * K * this.exag + lift, -y * K); }

  // ---- terrain ---------------------------------------------------------------
  buildTerrain() {
    const g = this.terrainGeo = buildTerrainGeometry(this.geo, this.hm);
    terrainColors(g, this.hm, this.world.fuel, "fuel");
    applyHeights(g, this.hm, this.exag);
    this.terrain = new THREE.Mesh(g, new THREE.MeshLambertMaterial({ vertexColors: true }));
    this.terrain.receiveShadow = this.terrain.castShadow = true;
    const group = new THREE.Group();
    group.add(this.terrain);
    const ctx = this.ctx = this.contextGrid();
    this.contextMesh = buildContext(this.geo, ctx, this.exag);
    group.add(this.contextMesh);
    this.scene.add(group, buildSea(this.geo, ctx));
    if (ctx.north) {
      const outside = this.callout("Haute-Corse", "Hors zone modélisée", "station");
      outside.position.copy(new THREE.Vector3(8, 5, -(this.ny * this.geo.cell * K) / 2 - 24));
      this.scene.add(outside);
    }
    this.registerLayer("terrain", "Relief", 0x9fae6a, group);
  }
  /** Grille du monde prolongee par le relief de decor (sans decor : la grille du monde seule). */
  contextGrid() {
    const c = this.context;
    // choix de presentation : le decor au nord de l'emprise est raccourci (NORTH_SQUASH), pas a l'echelle
    const full = c?.north ?? 0, north = Math.round(full * NORTH_SQUASH), east = c?.east ?? 0;
    const nx = this.nx + east, ny = this.ny + north, hm = new Float32Array(nx * ny);
    for (let r = 0; r < north; r++) {
      const from = Math.max(0, Math.round(full - (north - r) / NORTH_SQUASH));
      hm.set(c.heights.subarray(from * nx, (from + 1) * nx), r * nx);
    }
    if (c) for (let r = 0; r < this.ny; r++) hm.set(c.heights.subarray((r + full) * nx, (r + full + 1) * nx), (r + north) * nx);
    for (let r = 0; r < this.ny; r++) hm.set(this.hm.subarray(r * this.nx, (r + 1) * this.nx), (r + north) * nx);
    return { nx, ny, north, east, hm };
  }
  setColorMode(m) { terrainColors(this.terrainGeo, this.hm, this.world.fuel, m); }
  setExag(e) {
    this.exag = e;
    applyHeights(this.terrainGeo, this.hm, e);
    discard(this.contextMesh);
    this.contextMesh = buildContext(this.geo, this.ctx, e);
    this.layers.terrain.obj.add(this.contextMesh);
    this.veg.place((x, y) => this.heightAtXY(x, y), e);
    this.buildRoads(); this.buildStations(); this.buildWater();
    for (const [map, grp] of [[this.routeLines, "routes"], [this.trailLines, "trails"]]) {
      map.forEach(discard); map.clear();
    }
    this.fireTexKey = ""; this.renderer.shadowMap.needsUpdate = true;
  }

  buildVegetation() {
    const roadCells = new Set();
    for (const [a] of this.world.roads.edges) {
      const [r, c] = this.geo.xyToCell(this.graph.nodes[a].x, this.graph.nodes[a].y);
      roadCells.add(Math.round(r) * this.nx + Math.round(c));
    }
    this.veg = new Vegetation(this.world, this.geo, roadCells);
    this.veg.place((x, y) => this.heightAtXY(x, y), this.exag);
    this.scene.add(this.veg.plants, this.veg.houses);
    this.registerLayer("trees", "Végétation 3D", 0x4e7c38, this.veg.plants);
    this.registerLayer("houses", "Maisons (déco)", 0xc9694a, this.veg.houses);
  }

  // ---- feu : texture lue depuis les resultats du modele --------------------------
  buildFireOverlay() {
    this.fireData = new Uint8Array(this.nx * this.ny * 4);
    this.fireTex = new THREE.DataTexture(this.fireData, this.nx, this.ny, THREE.RGBAFormat);
    this.fireTex.colorSpace = THREE.SRGBColorSpace;
    this.fireTex.magFilter = this.fireTex.minFilter = THREE.LinearFilter;
    this.fireTex.needsUpdate = true;
    const m = new THREE.MeshBasicMaterial({ map: this.fireTex, transparent: true, depthWrite: false, toneMapped: false, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 });
    this.fireMesh = new THREE.Mesh(this.terrainGeo, m);
    this.fireMesh.renderOrder = 2; this.fireMesh.visible = false;
    this.effects = new FireEffects();
    const g = new THREE.Group(); g.add(this.fireMesh, this.effects.group);
    this.scene.add(g);
    this.registerLayer("fire", "Feu (modèle)", 0xf05a23, g);
  }
  updateFire(sim) {
    const key = sim.incidents.map((i) => `${i.id}:${Math.floor((sim.t - i.t0) / 30)}`).join("|");
    if (key === this.fireTexKey) return;
    this.fireTexKey = key;
    const d = this.fireData; d.fill(0);
    const next = new Map(), flames = [];
    let wind = [0, 0];
    // quand deux feux se recouvrent, la premiere arrivee sur une cellule fait foi
    const reached = new Map();
    for (const inc of sim.incidents) {
      const sp = inc.spread; if (!sp) continue;
      wind = [inc.params.wind_kmh, inc.params.wind_dir_deg];
      const min = (sim.t - inc.t0) / 60, arr = sp.arrival;
      for (let i = 0; i < arr.length; i++) {
        const a = arr[i]; if (a < 0 || a > min) continue;
        const at = inc.t0 + a * 60;
        if (!reached.has(i) || at < reached.get(i).at) reached.set(i, { at, burnMin: sp.fuel_burn_min });
      }
    }
    for (const [i, { at, burnMin }] of reached) {
      const age = (sim.t - at) / 60, o = i * 4;
      if (age < burnMin[this.world.fuel[i]]) {
        d.set(age < 15 ? [255, 168, 36, 235] : [240, 80, 28, 235], o);
        next.set(i, "burning");
        const [x, y] = this.geo.cellToXY(Math.floor(i / this.nx), i % this.nx);
        flames.push(this.toScene(x, y, 0.05));
      } else { d.set([48, 40, 36, 205], o); next.set(i, "burnt"); }
    }
    this.fireTex.needsUpdate = true;
    for (const [i, s] of next) if (this.burnState.get(i) !== s) this.veg.setCell(i, s);
    for (const i of this.burnState.keys()) if (!next.has(i)) this.veg.setCell(i, null);
    this.burnState = next;
    this.effects.set(flames, ...wind);
    this.fireMesh.visible = reached.size > 0;
    // recalculer les ombres coute cher : au plus deux fois par seconde pendant un feu
    const now = performance.now();
    if (now - (this.fireShadowAt ?? 0) > 500) { this.fireShadowAt = now; this.renderer.shadowMap.needsUpdate = true; }
    while (this.fireMarks.children.length < sim.incidents.length) this.fireMarks.add(this.fireMarker(this.fireMarks.children.length + 1));
    sim.incidents.forEach((inc, k) => this.fireMarks.children[k].position.copy(this.toScene(inc.x, inc.y, 0.06)));
  }
  ring(radius, color) {
    const m = new THREE.Mesh(new THREE.RingGeometry(radius * 0.82, radius, 48), new THREE.MeshBasicMaterial({ color, transparent: true, depthTest: false, toneMapped: false }));
    m.rotation.x = -Math.PI / 2; m.renderOrder = 5;
    return m;
  }
  callout(title, sub, cls) {
    const el = document.createElement("div"); el.className = `callout ${cls}`;
    const card = document.createElement("div"), b = document.createElement("b"), s = document.createElement("small");
    b.textContent = title; s.textContent = sub; card.append(b, s); el.append(card);
    const obj = new CSS2DObject(el); obj.center.set(0, 1);
    return obj;
  }
  fireMarker(n) {
    const g = new THREE.Group();
    const lab = this.callout(`Feu n°${n}`, "Départ signalé", "fire");
    g.add(this.ring(0.8, 0xf05a23), lab);
    return g;
  }

  // ---- reseau routier --------------------------------------------------------
  buildRoads() {
    for (const k of ["roads", "pistes"]) discard(this.layers[k]?.obj);
    const mk = (cls, color, lift, opacity) => {
      const pts = [];
      for (const [a, b, c] of this.world.roads.edges) if (cls.includes(c)) {
        const A = this.graph.nodes[a], B = this.graph.nodes[b];
        pts.push(this.toScene(A.x, A.y, lift), this.toScene(B.x, B.y, lift));
      }
      return new THREE.LineSegments(new THREE.BufferGeometry().setFromPoints(pts), new THREE.LineBasicMaterial({ color, transparent: true, opacity, toneMapped: false }));
    };
    const roads = new THREE.Group();
    roads.add(mk(["route"], 0xffffff, 0.05, 0.95), mk(["secondaire"], 0xfdf8ec, 0.045, 0.6));
    const pistes = mk(["piste"], 0xb08a62, 0.035, 0.35);
    for (const [k, o] of [["roads", roads], ["pistes", pistes]]) {
      if (this.layers[k]) o.visible = this.layers[k].obj.visible;
      this.scene.add(o);
    }
    this.registerLayer("roads", "Routes", 0xcfc9bd, roads);
    this.registerLayer("pistes", "Pistes", 0xb08a62, pistes);
  }
  buildStations() {
    const old = this.layers.stations?.obj;
    discard(old);
    const g = new THREE.Group();
    this.stations = this.world.stations.map((s) => {
      const [x, y] = this.geo.lonLatToXY(s.lon, s.lat);
      const m = stationModel(); m.position.copy(this.toScene(x, y, 0.02)); g.add(m);
      const name = shortName(s.name);
      const lab = this.callout(name, `${s.units.length} véhicules`, "station");
      lab.position.set(0, 0.45, 0); m.add(lab);
      // priorite d'affichage des etiquettes : CSP, puis CIS, puis bases forestieres
      return { mesh: m, el: lab.element, width: name.length * 6.4 + 30, rank: name.startsWith("CSP") ? 0 : name.startsWith("CIS") ? 1 : 2 };
    }).sort((a, b) => a.rank - b.rank);
    if (old) g.visible = old.visible;
    this.scene.add(g); this.registerLayer("stations", "Casernes", 0xf05a23, g);
  }
  buildWater() {
    const old = this.layers.water?.obj; discard(old);
    const mesh = new THREE.InstancedMesh(waterTank(), new THREE.MeshLambertMaterial({ vertexColors: true }), this.world.water.length);
    const o = new THREE.Object3D();
    this.world.water.forEach((w, i) => {
      o.position.copy(this.toScene(...this.geo.lonLatToXY(w.lon, w.lat), 0.03));
      o.updateMatrix(); mesh.setMatrixAt(i, o.matrix);
    });
    mesh.castShadow = true;
    if (old) mesh.visible = old.visible;
    this.scene.add(mesh); this.registerLayer("water", "Points d'eau", 0x3d8fe0, mesh);
  }

  // ---- unites ----------------------------------------------------------------
  fatLine(pts, color, width, dashed) {
    const g = new LineGeometry().setPositions(pts.flatMap((p) => [p.x, p.y, p.z]));
    const m = new LineMaterial({ color, linewidth: width, dashed, dashSize: 0.35, gapSize: 0.2, transparent: true, depthTest: false, toneMapped: false });
    m.resolution.set(this.container.clientWidth, this.container.clientHeight);
    const l = new Line2(g, m); l.computeLineDistances(); l.renderOrder = 3;
    return l;
  }
  updateUnits(sim) {
    let slot = 0;
    // engins retires (patrouilles) ou liberes : on enleve leur camion, leur itineraire et leur trace
    const live = new Map(sim.units.map((u) => [u.id, u]));
    for (const [map, gone] of [[this.unitMeshes, (u) => !u], [this.trailLines, (u) => !u?.trail.length], [this.routeLines, (u) => !u?.route]]) {
      for (const [id, obj] of map) if (gone(live.get(id)) || (map === this.routeLines && obj.userData.route !== live.get(id).route)) { discard(obj); map.delete(id); }
    }
    for (const u of sim.units) {
      let m = this.unitMeshes.get(u.id);
      if (u.status === "caserne") { if (m) m.visible = false; continue; }
      if (!m) {
        m = truckModel(EQUIPMENT.types[u.type].color);
        m.castShadow = false;   // la carte d'ombres n'est pas recalculee a chaque image
        this.layers.units.obj.add(m); this.unitMeshes.set(u.id, m);
      }
      const p = this.toScene(u.x, u.y, 0.04);
      const moved = Math.hypot(p.x - (m.userData.x ?? p.x), p.z - (m.userData.z ?? p.z));
      if (moved > 0.005) m.rotation.y = Math.atan2(-(p.z - m.userData.z), p.x - m.userData.x);
      if (moved > 0.005 || m.userData.x === undefined) { m.userData.x = p.x; m.userData.z = p.z; }
      // les vehicules arretes au meme point sont ranges en eventail
      if (u.status !== "en route" && !this.posted?.has(u.id)) { const a = slot++ * 2.1; p.x += Math.cos(a) * 0.45; p.z += Math.sin(a) * 0.45; }
      m.position.copy(p); m.visible = true;
      if (u.route && !this.routeLines.has(u.id)) {
        const l = this.fatLine(u.route.pts.map((q) => this.toScene(q.x, q.y, 0.14)), 0xf05a23, 3, true);
        l.userData.route = u.route;
        this.layers.routes.obj.add(l); this.routeLines.set(u.id, l);
      }
      const last = u.trail.at(-1);
      let l = this.trailLines.get(u.id);
      if (u.trail.length > 1 && l?.userData.last !== last) {
        discard(l);
        l = this.fatLine(u.trail.map(([x, y]) => this.toScene(x, y, 0.16)), 0x6b7480, 1.2, false);
        l.userData.last = last;
        this.layers.trails.obj.add(l); this.trailLines.set(u.id, l);
      }
    }
  }
  clearDynamic() {
    for (const k of ["units", "trails", "routes"]) [...this.layers[k].obj.children].forEach(discard);
    this.unitMeshes.clear(); this.trailLines.clear(); this.routeLines.clear();
    [...this.fireMarks.children].forEach(discard);
    this.fireTexKey = ""; this.fireData.fill(0); this.fireTex.needsUpdate = true; this.fireMesh.visible = false;
    for (const i of this.burnState.keys()) this.veg.setCell(i, null);
    this.burnState.clear(); this.effects.clear(); this.renderer.shadowMap.needsUpdate = true;
  }

  // ---- camera ----------------------------------------------------------------
  flyTo(target, distance, polar, azimuth, instant = false) {
    const offset = new THREE.Vector3().setFromSphericalCoords(distance, polar, azimuth);
    const to = { target, position: target.clone().add(offset) };
    if (instant) { this.controls.target.copy(to.target); this.camera.position.copy(to.position); this.controls.update(); this.renderer.shadowMap.needsUpdate = true; }
    else this.flight = { from: { target: this.controls.target.clone(), position: this.camera.position.clone() }, to, t0: performance.now() };
  }
  overview(instant = false) {
    // cadrer l'ile entiere (decor compris) dans la zone libre entre l'en-tete et la barre du bas
    const { ny, north, east } = this.ctx, k = this.geo.cell * K;
    const target = new THREE.Vector3((east * k) / 2, 0, (-north * k) / 2);
    const fit = Math.max(1, 1.1 / this.camera.aspect);
    this.flyTo(target, ny * k * 2.55 * fit, HOME.polar, HOME.azimuth, instant);
  }
  focus(x, y) { this.flyTo(this.toScene(x, y, 0), 15, 0.86, this.controls.getAzimuthalAngle()); }

  // ---- interaction -----------------------------------------------------------
  /** Point du sol sous le pointeur : marche le long du rayon sur la grille d'altitude (rapide). */
  pickGround(ev) {
    const r = this.renderer.domElement.getBoundingClientRect();
    const ndc = new THREE.Vector2(((ev.clientX - r.left) / r.width) * 2 - 1, -((ev.clientY - r.top) / r.height) * 2 + 1);
    const ray = new THREE.Raycaster(); ray.setFromCamera(ndc, this.camera);
    const { origin: o, direction: v } = ray.ray;
    if (v.y >= 0) return null;
    const w = (this.nx * this.geo.cell * K) / 2, h = (this.ny * this.geo.cell * K) / 2, p = new THREE.Vector3();
    let top = Math.max(0, (o.y - 3 * this.exag) / -v.y), end = o.y / -v.y;
    // on borne la marche a l'emprise de la maquette (rayons rasants)
    for (const [axis, half] of [["x", w], ["z", h]]) {
      if (!v[axis]) continue;
      const a = (-half - o[axis]) / v[axis], b = (half - o[axis]) / v[axis];
      top = Math.max(top, Math.min(a, b)); end = Math.min(end, Math.max(a, b));
    }
    for (let t = top; t <= end + 0.1; t += 0.08) {
      p.copy(o).addScaledVector(v, t);
      if (Math.abs(p.x) >= w || Math.abs(p.z) >= h) continue;
      if (p.y <= Math.max(0, this.heightAtXY(p.x / K, -p.z / K)) * K * this.exag) return [p.x / K, -p.z / K];
    }
    return null;
  }
  setCursor(point) {
    this.cursor.visible = !!point;
    if (point) this.cursor.position.copy(this.toScene(point[0], point[1], 0.1));
  }
  resize() {
    const w = this.container.clientWidth, h = this.container.clientHeight;
    this.renderer.setSize(w, h); this.labels.setSize(w, h);
    this.camera.aspect = w / h;
    // la barre du bas masque une partie de l'ecran : on remonte le centre optique dans la zone libre
    this.camera.setViewOffset(w, h, 0, h * (w > 900 ? 0.1 : 0.12), w, h);
    for (const m of [this.routeLines, this.trailLines]) m?.forEach((l) => l.material.resolution.set(w, h));
  }

  /** Etiquettes sans chevauchement : les casernes les plus importantes d'abord. */
  declutter() {
    const w = this.container.clientWidth, h = this.container.clientHeight, p = new THREE.Vector3(), taken = [];
    const near = this.camera.position.distanceTo(this.controls.target) < 60;
    for (const s of this.stations) {
      s.mesh.getWorldPosition(p).project(this.camera);
      const x = ((p.x + 1) / 2) * w, y = ((1 - p.y) / 2) * h;
      // en vue large on exige plus d'air entre deux etiquettes
      const pad = near ? 0 : 34;
      const box = [x - pad, y - 52 - pad, x + s.width + pad, y - 12 + pad];
      const free = (near || s.rank < 2) && !taken.some((b) => box[0] < b[2] && box[2] > b[0] && box[1] < b[3] && box[3] > b[1]);
      if (free) taken.push(box);
      s.el.classList.toggle("hidden", !free);
    }
  }

  followShadows() {
    const t = this.controls.target, d = this.camera.position.distanceTo(t);
    const key = `${t.x.toFixed(0)}:${t.z.toFixed(0)}:${Math.round(d / 4)}`;
    if (key === this.shadowKey) return;
    this.shadowKey = key;
    const half = Math.min(80, Math.max(8, d * 0.45)), cam = this.sun.shadow.camera;
    this.sun.target.position.copy(half >= 80 ? new THREE.Vector3() : t);
    this.sun.position.copy(this.sun.target.position).add(new THREE.Vector3(-90, 110, -40));
    cam.left = cam.bottom = -half; cam.right = cam.top = half; cam.near = 20; cam.far = 320;
    cam.updateProjectionMatrix();
    this.renderer.shadowMap.needsUpdate = true;
  }

  // Deplacement au clavier : WASD (ZQSD sur un clavier francais) et fleches ; Maj = plus vite.
  bindKeys() {
    this.held = new Set();
    const dir = (e) => ({ KeyW: "up", ArrowUp: "up", KeyS: "down", ArrowDown: "down",
      KeyA: "left", ArrowLeft: "left", KeyD: "right", ArrowRight: "right" }[e.code]
      ?? { w: "up", a: "left" }[e.key?.toLowerCase()]);   // lettres W et A tapees sur AZERTY
    addEventListener("keydown", (e) => {
      this.fast = e.shiftKey;
      const d = dir(e);
      if (!d || e.ctrlKey || e.metaKey || e.altKey) return;
      // les fleches restent aux curseurs et listes quand ils ont le focus
      if (e.target.closest?.(e.code.startsWith("Arrow") ? "input, select, textarea" : "textarea, input[type=text]")) return;
      e.preventDefault();
      this.held.add(`${d}:${e.code}`);
      this.flight = null;
    });
    addEventListener("keyup", (e) => {
      this.fast = e.shiftKey;
      for (const k of this.held) if (k.endsWith(`:${e.code}`)) this.held.delete(k);
    });
    addEventListener("blur", () => this.held.clear());
  }

  moveByKeys(now) {
    const dt = Math.min(0.05, (now - (this.movedAt ?? now)) / 1000);
    this.movedAt = now;
    if (!this.held.size || dt <= 0) return;
    const on = (d) => [...this.held].some((k) => k.startsWith(`${d}:`));
    const ahead = on("up") - on("down"), side = on("right") - on("left");
    const len = Math.hypot(ahead, side);
    if (!len) return;
    const t = this.controls.target, p = this.camera.position;
    const step = (p.distanceTo(t) * (this.fast ? 0.4 : 0.16) * dt) / len, a = this.controls.getAzimuthalAngle();
    const x = t.x + (side * Math.cos(a) - ahead * Math.sin(a)) * step;
    const z = t.z - (side * Math.sin(a) + ahead * Math.cos(a)) * step;
    // on reste au-dessus de l'ile et de ses abords
    const dx = Math.max(-90, Math.min(90, x)) - t.x, dz = Math.max(-190, Math.min(90, z)) - t.z;
    t.x += dx; t.z += dz; p.x += dx; p.z += dz;
  }

  render(now = performance.now()) {
    this.moveByKeys(now);
    if (this.flight) {
      const k = Math.min(1, (now - this.flight.t0) / 1400), e = k < 0.5 ? 4 * k ** 3 : 1 - (-2 * k + 2) ** 3 / 2;
      const { from, to } = this.flight;
      this.controls.target.lerpVectors(from.target, to.target, Math.max(0, e));
      this.camera.position.lerpVectors(from.position, to.position, Math.max(0, e));
      if (k >= 1) this.flight = null;
    }
    // le point vise suit le relief et la camera reste au-dessus du sol (sinon ecran vide en zoomant)
    const ground = (v) => Math.max(0, this.heightAtXY(v.x / K, -v.z / K)) * K * this.exag;
    if (!this.flight) {
      const target = this.controls.target, dy = (ground(target) - target.y) * 0.2;
      target.y += dy; this.camera.position.y += dy;
    }
    this.controls.update();
    this.camera.position.y = Math.max(this.camera.position.y, ground(this.camera.position) + 1.5);
    const dist = this.camera.position.distanceTo(this.controls.target);
    this.camera.near = Math.max(0.2, dist * 0.04); this.camera.updateProjectionMatrix();
    this.scene.fog.near = Math.max(30, dist * 1.5); this.scene.fog.far = Math.max(110, dist * 4.5);
    // les petits objets grossissent un peu avec le recul pour rester lisibles
    const p = new THREE.Vector3();
    const scaleBy = (m, min, max) => m.scale.setScalar(Math.min(max, Math.max(min, this.camera.position.distanceTo(m.getWorldPosition(p)) * 0.022)));
    for (const s of this.stations) scaleBy(s.mesh, 0.8, 3);
    for (const m of this.unitMeshes.values()) scaleBy(m, 0.8, 3.5);
    for (const g of this.fireMarks.children) { const ring = g.children[0], k = (now / 1400) % 1; ring.scale.setScalar(0.6 + k * Math.max(1, dist * 0.02)); ring.material.opacity = 1 - k; }
    this.effects.animate(now / 1000);
    this.declutter();
    this.followShadows();
    this.renderer.render(this.scene, this.camera);
    this.labels.render(this.scene, this.camera);
  }
}
