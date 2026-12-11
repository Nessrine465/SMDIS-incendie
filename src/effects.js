// Flammes et fumee low-poly au-dessus des cellules qui brulent (rendu seul, aucun effet sur le modele).
import * as THREE from "three";

const MAX_FLAMES = 900, PLUMES = 9, PUFFS = 9, SMOKE = PLUMES * PUFFS;
const rand = (i) => { const s = Math.sin(i * 91.7 + 3.1) * 43758.5453; return s - Math.floor(s); };

/** Une langue de feu a facettes : couleur du pied vers la pointe, eclat variable par facette. */
function tongue(radius, height, foot, tip, x, z, lean) {
  const profile = [[0, 0], [0.8, 0.1], [1, 0.28], [0.6, 0.58], [0, 1]].map(([r, y]) => new THREE.Vector2(r * radius, y * height));
  const g = new THREE.LatheGeometry(profile, 5).toNonIndexed();
  const p = g.getAttribute("position"), col = [], a = new THREE.Color(foot), b = new THREE.Color(tip), c = new THREE.Color();
  for (let i = 0; i < p.count; i++) {
    const t = p.getY(i) / height, face = Math.floor(i / 3);
    c.copy(a).lerp(b, Math.min(1, t * 1.25)).multiplyScalar(0.88 + 0.24 * rand(face));
    col.push(c.r, c.g, c.b);
    // la pointe se penche vers l'exterieur
    p.setX(i, p.getX(i) + x + (x ? Math.sign(x) : 1) * lean * t * t);
    p.setZ(i, p.getZ(i) + z + Math.sign(z) * lean * t * t);
  }
  g.setAttribute("color", new THREE.Float32BufferAttribute(col, 3));
  return g;
}

function flameGeometry() {
  const parts = [
    tongue(0.085, 0.46, 0xff8a1c, 0xe0321a, 0, 0, 0.05),
    tongue(0.062, 0.36, 0xffb01f, 0xf05a23, 0.09, 0.04, 0.05),
    tongue(0.058, 0.31, 0xffb01f, 0xf05a23, -0.085, 0.05, 0.05),
    tongue(0.052, 0.4, 0xffa41f, 0xe8431c, -0.01, -0.095, 0.04),
    tongue(0.045, 0.2, 0xfff08a, 0xffb423, 0.035, 0.09, 0.03),
    tongue(0.038, 0.16, 0xfff08a, 0xffb423, -0.075, -0.045, 0.02),
  ];
  const g = new THREE.BufferGeometry();
  for (const name of ["position", "color"]) g.setAttribute(name, new THREE.Float32BufferAttribute(parts.flatMap((q) => Array.from(q.getAttribute(name).array)), 3));
  parts.forEach((q) => q.dispose());
  return g;
}

export class FireEffects {
  constructor() {
    this.group = new THREE.Group();
    this.flames = new THREE.InstancedMesh(flameGeometry(), new THREE.MeshBasicMaterial({ vertexColors: true, toneMapped: false }), MAX_FLAMES);

    // fumee : opacite propre a chaque bouffee (attribut d'instance ajoute au materiau Lambert)
    const puff = new THREE.IcosahedronGeometry(0.2, 1);
    this.alpha = new THREE.InstancedBufferAttribute(new Float32Array(SMOKE), 1);
    puff.setAttribute("puffAlpha", this.alpha);
    const mat = new THREE.MeshLambertMaterial({ color: 0xffffff, emissive: 0x5a5651, transparent: true, depthWrite: false, flatShading: true });
    mat.onBeforeCompile = (sh) => {
      sh.vertexShader = "attribute float puffAlpha;\nvarying float vPuff;\n" + sh.vertexShader.replace("#include <begin_vertex>", "#include <begin_vertex>\nvPuff = puffAlpha;");
      sh.fragmentShader = "varying float vPuff;\n" + sh.fragmentShader.replace("#include <color_fragment>", "#include <color_fragment>\ndiffuseColor.a *= vPuff;");
    };
    this.smoke = new THREE.InstancedMesh(puff, mat, SMOKE);
    this.smoke.renderOrder = 4;
    const young = new THREE.Color(0x8c817a), old = new THREE.Color(0xf1ede7), c = new THREE.Color();
    for (let i = 0; i < SMOKE; i++) this.smoke.setColorAt(i, c.copy(young).lerp(old, 0.5));
    this.tints = [young, old, c];

    this.flames.frustumCulled = this.smoke.frustumCulled = false;
    this.eye = null;   // position de la camera : les flammes grossissent avec le recul
    this.flames.onBeforeRender = (_r, _s, camera) => { (this.eye ||= new THREE.Vector3()).copy(camera.position); };
    this.group.add(this.flames, this.smoke);
    this.cells = []; this.sources = []; this.drift = [0, 0]; this.o = new THREE.Object3D();
    this.clear();
  }

  /** points : positions de scene des cellules en feu ; windDeg : direction VERS laquelle souffle le vent. */
  set(points, windKmh, windDeg) {
    const step = Math.max(1, points.length / MAX_FLAMES);
    this.cells = [];
    for (let i = 0; i < points.length && this.cells.length < MAX_FLAMES; i += step) this.cells.push(points[Math.floor(i)]);
    // quelques panaches bien espaces plutot qu'une bouffee par cellule
    this.sources = [];
    for (let gap = 1.6; gap > 0.2 && this.sources.length < Math.min(PLUMES, this.cells.length); gap /= 2)
      for (const p of this.cells) if (this.sources.length < PLUMES && this.sources.every((q) => p.distanceTo(q) > gap)) this.sources.push(p);
    const a = (windDeg * Math.PI) / 180, v = 0.5 + windKmh / 22;
    this.drift = [Math.sin(a) * v, -Math.cos(a) * v];
  }

  clear() { this.cells = []; this.sources = []; this.flames.count = 0; this.smoke.count = 0; }

  zoom(p, k, max) { return this.eye ? Math.min(max, Math.max(1, this.eye.distanceTo(p) * k)) : 1; }

  animate(time) {
    const n = this.cells.length, m = this.sources.length, o = this.o;
    this.flames.count = n; this.smoke.count = m * PUFFS;
    for (let i = 0; i < n; i++) {
      const flick = Math.sin(time * 9 + i * 2.4) * 0.6 + Math.sin(time * 15.7 + i * 5.1) * 0.4;
      const s = (0.6 + 0.55 * rand(i)) * this.zoom(this.cells[i], 0.022, 5.5);
      o.position.copy(this.cells[i]);
      o.rotation.set(0.08 * Math.sin(time * 5 + i), rand(i + 7) * 6.28 + 0.25 * Math.sin(time * 3 + i), 0.09 * Math.sin(time * 6 + i));
      o.scale.set(s * (1 - 0.08 * flick), s * (1 + 0.22 * flick), s * (1 - 0.08 * flick));
      o.updateMatrix(); this.flames.setMatrixAt(i, o.matrix);
    }
    const [young, old, c] = this.tints, [dx, dz] = this.drift;
    for (let i = 0; i < m * PUFFS; i++) {
      const plume = Math.floor(i / PUFFS), src = this.sources[plume];
      const life = (time * 0.11 + (i % PUFFS) / PUFFS + rand(plume)) % 1;
      const big = this.zoom(src, 0.018, 4.5);
      const sway = (rand(i) - 0.5) * 0.5 * life, along = Math.pow(life, 1.35) * 2.4;
      o.position.set(
        src.x + (dx * along - dz * sway * 0.5) * big,
        src.y + (0.55 + 3 * life - 0.7 * life * life) * big,
        src.z + (dz * along + dx * sway * 0.5) * big);
      o.rotation.set(i, i * 2 + time * 0.3, life * 2);
      // grossit vite puis se resorbe en haut du panache
      o.scale.setScalar(big * (0.35 + 1.05 * Math.sin(Math.PI * Math.min(1, life * 0.85 + 0.04))) * (0.8 + 0.35 * rand(i + 3)));
      o.updateMatrix(); this.smoke.setMatrixAt(i, o.matrix);
      this.smoke.setColorAt(i, c.copy(young).lerp(old, Math.min(1, life * 1.7)));
      this.alpha.setX(i, 0.72 * Math.min(1, life * 7) * Math.pow(1 - life, 0.9));
    }
    this.flames.instanceMatrix.needsUpdate = true; this.smoke.instanceMatrix.needsUpdate = true;
    this.smoke.instanceColor.needsUpdate = true; this.alpha.needsUpdate = true;
  }
}
