// Rendu de la couverture : teinte drapee sur le relief, routes et drones HYPOTHETIQUES, vigie reelle.
import * as THREE from "three";
import { COVERAGE } from "./coverage.js";
import { PatrolLayer } from "./patrol-view.js";

/** Couleurs partagees avec la legende du panneau. Mode a un seul critere : both = oui, none = non. */
export const PALETTE = {
  both: "#2e9e5b",     // accessible et vu
  access: "#f2a81d",   // accessible, pas vu
  view: "#7e57c2",     // vu, a plus de 20 min
  none: "#d6402f",     // ni l'un ni l'autre
  road: "#22d3ee",     // route proposee (hypothese)
  drone: "#ffffff",    // guet par drone (hypothese)
  patrol: "#e0218a",   // boucle de patrouille (hypothese)
  approach: "#7a1050", // trajet caserne -> poste de patrouille
  tower: "#16181b",    // vigie reelle
  station: "#1d4ed8",  // vue autour d'une caserne (hypothese)
};
const ALPHA = 178;
const HIDDEN_LAYERS = ["trees", "houses", "water", "drones"];   // pour lire les couleurs (calques du feu : main.js)
const ALL_SHOWN = { patrols: true, drones: true, roads: true };
const rgba = (hex) => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16)).concat(ALPHA);
const MONITOR_HIDDEN = "trees";   // les arbres masqueraient la teinte « zones surveillées » du mode Feu
const fr = (v, d = 1) => v.toLocaleString("fr-FR", { maximumFractionDigits: d });

/** Couleur de chaque valeur de cellule (4 | acces(1) | vue(2)) selon le critere ; 0 = transparent. */
function colorTable(mode) {
  const ok = rgba(PALETTE.both), no = rgba(PALETTE.none);
  if (mode === "acces") return { 4: no, 5: ok, 6: no, 7: ok };
  if (mode === "vue") return { 4: no, 5: no, 6: ok, 7: ok };
  return { 4: no, 5: rgba(PALETTE.access), 6: rgba(PALETTE.view), 7: ok };
}

function discard(obj) {
  obj.traverse((c) => {
    if (c.isCSS2DObject) c.element.remove();
    c.geometry?.dispose();
    c.material?.dispose();
  });
  obj.removeFromParent();
}

export class CoverageView {
  constructor(view) {
    this.view = view;
    this.state = null;    // derniers arguments de show(), pour redessiner
    this.saved = null;    // visibilite des calques masques pendant l'affichage
    this.marks = null;
    this.patrols = null;  // patrouilles et drones animes

    const { nx, ny } = view;
    this.data = new Uint8Array(nx * ny * 4);
    this.tex = new THREE.DataTexture(this.data, nx, ny, THREE.RGBAFormat);
    this.tex.colorSpace = THREE.SRGBColorSpace;
    // categories : pas d'interpolation entre couleurs (ni de lisere sombre au bord)
    this.tex.magFilter = THREE.NearestFilter;
    this.tex.minFilter = THREE.LinearFilter;
    this.mesh = this.drapedMesh(this.tex);

    // les traits et etiquettes ont une altitude figee : redessines apres un changement de relief
    const setExag = view.setExag.bind(view);
    view.setExag = (e) => { setExag(e); if (this.state) this.drawMarks(); };
    // un clic sur un calque pendant l'affichage reste le choix de l'utilisateur a la fermeture
    const setLayer = view.setLayer.bind(view);
    view.setLayer = (key, on) => {
      if (this.saved && key in this.saved) this.saved[key] = on;
      if (this.monitor?.saved !== undefined && key === MONITOR_HIDDEN) this.monitor.saved = on;
      setLayer(key, on);
    };
    this.monitor = null;  // teinte « surveillé / non surveillé » du mode Feu
    addEventListener("resize", () => this.resize());
  }

  /** Teinte posee sur le relief (meme geometrie : suit l'exageration), sous la texture du feu (2). */
  drapedMesh(map) {
    const material = new THREE.MeshBasicMaterial({ map, transparent: true, depthWrite: false, toneMapped: false,
      polygonOffset: true, polygonOffsetFactor: -1, polygonOffsetUnits: -1 });
    const mesh = new THREE.Mesh(this.view.terrainGeo, material);
    mesh.renderOrder = 1;
    mesh.visible = false;
    this.view.scene.add(mesh);
    return mesh;
  }

  /**
   * Mode Feu : teinte seule. `cells` = `.cells` d'un resultat de couverture, null pour retirer.
   * « Surveillé » = exactement les cellules que detectionFor compte (valeur & 3) ; l'autre teinte couvre
   * le reste de la vegetation combustible. A retirer avant show() : les deux gerent les calques masques.
   */
  setMonitored(cells) {
    const trees = this.view.layers[MONITOR_HIDDEN]?.obj;
    if (!cells) {
      const m = this.monitor;
      if (!m || m.saved === undefined) return;
      m.mesh.visible = false;
      if (trees) trees.visible = m.saved;
      m.saved = undefined;
      this.view.renderer.shadowMap.needsUpdate = true;
      return;
    }
    if (!this.monitor) {
      const { nx, ny } = this.view, data = new Uint8Array(nx * ny * 4);
      const tex = new THREE.DataTexture(data, nx, ny, THREE.RGBAFormat);
      tex.colorSpace = THREE.SRGBColorSpace;
      tex.magFilter = THREE.NearestFilter; tex.minFilter = THREE.LinearFilter;
      this.monitor = { data, tex, mesh: this.drapedMesh(tex), saved: undefined, cells: null };
    }
    const m = this.monitor;
    if (m.cells !== cells) {
      const yes = rgba(PALETTE.both), no = rgba(PALETTE.none), fuel = this.view.world.fuel;
      m.data.fill(0);
      for (let i = 0; i < cells.length; i++) {
        if (cells[i] & 3) m.data.set(yes, i * 4);
        else if (fuel[i]) m.data.set(no, i * 4);
      }
      m.tex.needsUpdate = true;
      m.cells = cells;
    }
    if (m.saved === undefined) {
      m.saved = trees?.visible ?? true;
      if (trees) trees.visible = false;
      this.view.renderer.shadowMap.needsUpdate = true;
    }
    m.mesh.visible = true;
  }

  /**
   * mode : "acces" | "vue" | "both" ; plan : dessine routes, patrouilles et drones proposes (vue "apres").
   * show : dessins a afficher (les teintes ne changent pas) ; labels : numeros R1, P1… sur la carte.
   */
  show(result, mode, plan = null, { haze = false, stationKm = 0, show = ALL_SHOWN, labels = false } = {}) {
    this.state = { mode, plan, haze, stationKm, show: { ...show }, labels };
    if (!this.saved) {
      this.saved = {};
      for (const key of HIDDEN_LAYERS) {
        const obj = this.view.layers[key]?.obj;
        if (obj) { this.saved[key] = obj.visible; obj.visible = false; }
      }
      document.body.classList.add("coverage-on");   // masque etiquettes de casernes et camera drone
      this.view.renderer.shadowMap.needsUpdate = true;
    }
    const table = colorTable(mode), { cells } = result, d = this.data;
    d.fill(0);
    for (let i = 0; i < cells.length; i++) if (cells[i]) d.set(table[cells[i]], i * 4);
    this.tex.needsUpdate = true;
    this.mesh.visible = true;
    this.drawMarks();
  }

  hide() {
    this.state = null;
    this.mesh.visible = false;
    this.clearMarks();
    document.body.classList.remove("coverage-on");
    if (!this.saved) return;
    for (const [key, on] of Object.entries(this.saved)) this.view.layers[key].obj.visible = on;
    this.saved = null;
    this.view.renderer.shadowMap.needsUpdate = true;
  }

  clearMarks() {
    if (this.marks) discard(this.marks);
    this.marks = null;
    this.patrols = null;
  }

  /** Anime les patrouilles et les drones (visuel seulement) ; a appeler a chaque image. */
  update(nowMs) {
    this.patrols?.update(nowMs);
  }

  resize() {
    const w = this.view.container.clientWidth, h = this.view.container.clientHeight;
    this.marks?.traverse((c) => c.material?.resolution?.set(w, h));
  }

  drawMarks() {
    this.clearMarks();
    const { mode, plan, haze, stationKm, show, labels } = this.state, v = this.view;
    const g = this.marks = new THREE.Group();

    const rangeM = (haze ? COVERAGE.vigieHazeKm : COVERAGE.vigieClearKm) * 1000;
    for (const t of v.world.towers ?? []) {
      const [x, y] = v.geo.lonLatToXY(t.lon, t.lat);
      if (mode !== "acces") this.ring(g, x, y, rangeM, PALETTE.tower, 1.8);
      this.marker(g, x, y, PALETTE.tower, 0.5);
      this.label(g, x, y, t.name || "Vigie (réelle)", labels && !plan ? `portée ${fr(rangeM / 1000)} km, distance seule` : "");
    }

    if (mode !== "acces" && stationKm > 0) for (const s of v.world.stations) {
      this.ring(g, ...v.geo.lonLatToXY(s.lon, s.lat), stationKm * 1000, PALETTE.station, 1);
    }

    const drones = show.drones ? plan?.drones ?? [] : [];
    for (const d of drones) this.ring(g, d.x, d.y, d.radiusM, PALETTE.drone, 2);
    if (plan) this.patrols = new PatrolLayer(v, g, { patrols: show.patrols ? plan.patrols : [], drones }, PALETTE, labels);

    (show.roads ? plan?.roads : null)?.forEach((road, i) => {
      const pts = this.drape(road.a, road.b, 0.18);
      const casing = v.fatLine(pts, PALETTE.tower, 8, false), dash = v.fatLine(pts, PALETTE.road, 4.5, true);
      casing.renderOrder = 3.8;   // par-dessus les patrouilles
      dash.renderOrder = 4;
      g.add(casing, dash);
      if (labels) this.label(g, (road.a.x + road.b.x) / 2, (road.a.y + road.b.y) / 2, `R${i + 1}`, "");
    });
    v.scene.add(g);
  }

  /** Points le long du segment a-b (metres), poses sur le relief tous les ~200 m. */
  drape(a, b, lift) {
    const n = Math.max(1, Math.ceil(Math.hypot(b.x - a.x, b.y - a.y) / this.view.geo.cell));
    return Array.from({ length: n + 1 }, (_, i) =>
      this.view.toScene(a.x + ((b.x - a.x) * i) / n, a.y + ((b.y - a.y) * i) / n, lift));
  }

  ring(group, x, y, radiusM, color, width) {
    const n = 180;
    const pts = Array.from({ length: n + 1 }, (_, i) => {
      const a = (i / n) * Math.PI * 2;
      return this.view.toScene(x + Math.cos(a) * radiusM, y + Math.sin(a) * radiusM, 0.15);
    });
    group.add(this.view.fatLine(pts, color, width, false));
  }

  marker(group, x, y, color, size) {
    const m = new THREE.Mesh(new THREE.OctahedronGeometry(size),
      new THREE.MeshBasicMaterial({ color, transparent: true, depthTest: false, toneMapped: false }));
    m.position.copy(this.view.toScene(x, y, size + 0.1));
    m.renderOrder = 5;
    group.add(m);
  }

  label(group, x, y, title, sub) {
    const lab = this.view.callout(title, sub, "post");
    lab.position.copy(this.view.toScene(x, y, 0.25));
    group.add(lab);
  }
}
