import { makeGeo } from "./geo.js";
import { buildGraph } from "./roads.js";
import { Simulation, fmtClock, START_CLOCK_S } from "./sim.js";
import { Scene3D } from "./scene.js";
import { applyEquipmentData, isRuntimeEquipment, EQUIPMENT } from "./equipment.js";
import { loadDoctrine, loadJson, STATUS_LABEL } from "./tactics.js";

const $ = (id) => document.getElementById(id);
const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]));
const srcShort = (s) => esc(String(s).split(/, https?:/)[0].slice(0, 110));

async function fetchSpread(lon, lat, params) {
  try {
    const r = await fetch("/api/spread", {
      method: "POST", headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ lon, lat, ...params, horizon_min: 480, seed: Math.floor(Math.random() * 1e6) }),
    });
    if (!r.ok) throw new Error((await r.json()).error || r.status);
    return await r.json();
  } catch (e) { console.warn("spread indisponible", e); return null; }
}

async function main() {
  const world = await (await fetch("/data/world.json")).json();
  // doctrine et moyens : fichiers d'execution, avec repli code en dur si indisponibles
  const [doctrine, eq] = await Promise.all([loadDoctrine(fetch), loadJson(fetch, "/data/equipment.json", isRuntimeEquipment)]);
  const eqOk = eq.data ? applyEquipmentData(eq.data) : false;
  const geo = makeGeo(world.meta);
  const graph = buildGraph(world.roads, geo);
  const sim = new Simulation(world, graph, geo, 1);
  const view = new Scene3D($("view"), world, geo, graph);
  sim.setDoctrine(doctrine);
  window.__app = { sim, view, world, doctrine };
  $("banner").textContent = world.meta.synthetic
    ? "Simulation pédagogique — monde synthétique, modèles non calibrés. Ne pas utiliser pour une décision opérationnelle."
    : "Simulation pédagogique — relief, routes, végétation et casernes réels de la Corse-du-Sud ; moyens des casernes et modèle de feu NON vérifiés / non calibrés. Pas pour une décision opérationnelle.";   // pour les tests et le debogage

  // ---- panneau Doctrine ----
  const dEl = $("doctrine");
  const nPub = doctrine.rules.filter((r) => r.statut === "publie").length, nInt = doctrine.rules.filter((r) => r.statut === "interprete").length;
  dEl.innerHTML = (doctrine.loaded
    ? `<div><b>${doctrine.rules.length}</b> règles chargées (${nPub} publiées, ${nInt} interprétées) · <b>${doctrine.excluded.length}</b> exclues</div>
       <details><summary>Règles exclues</summary>${doctrine.excluded.map((x) => `<div class="s"><b>${esc(x.id)}</b> ${esc(x.reason)}</div>`).join("")}</details>`
    : `<div class="warn">Doctrine non chargée (${esc(doctrine.error)}) : aucune consigne affichée.</div>`)
    + `<details><summary>Limites des données</summary>${doctrine.caveats.map((c) => `<div class="s">• ${esc(c)}</div>`).join("")}</details>`
    + `<div class="s">Moyens : ${eqOk ? "data/equipment.json chargé" : "repli codé en dur"} ; vitesses = hypothèses (non sourcées).${eqOk && EQUIPMENT.sdis_2a?.effectif_total ? ` Effectif SDIS 2A : ${EQUIPMENT.sdis_2a.effectif_total} (fragile).` : ""}</div>`;

  // ---- couches ----
  const layerDefs = [["terrain", "Terrain"], ["roads", "Routes"], ["pistes", "Pistes forestières"], ["stations", "Casernes"], ["water", "Points d'eau"], ["fire", "Feu (modèle)"], ["units", "Unités"], ["routes", "Itinéraires suggérés"], ["trails", "Traces GPS"]];
  const lay = $("layers");
  for (const [k, label] of layerDefs) {
    const color = "#" + view.layers[k].color.toString(16).padStart(6, "0");
    const el = document.createElement("label"); el.className = "layer";
    el.innerHTML = `<input type="checkbox" checked><span class="sw" style="background:${color}"></span>${label}`;
    el.querySelector("input").onchange = (e) => view.setLayer(k, e.target.checked);
    lay.appendChild(el);
  }
  const fm = document.createElement("label"); fm.className = "layer";
  fm.innerHTML = `<input type="checkbox" checked><span class="sw" style="background:#33693d"></span>Couleur = combustible`;
  fm.querySelector("input").onchange = (e) => view.setColorMode(e.target.checked ? "fuel" : "alt");
  lay.appendChild(fm);

  // ---- parametres du scenario ----
  const bind = (id, out, fmt) => { const e = $(id), o = $(out); const f = () => (o.textContent = fmt(+e.value)); e.oninput = f; f(); return e; };
  const compass = (d) => ["N", "NE", "E", "SE", "S", "SO", "O", "NO"][Math.round(d / 45) % 8];
  const wind = bind("wind", "windV", (v) => `${v} km/h`);
  const wdir = bind("wdir", "wdirV", (v) => `${v}° (${compass(v)})`);
  const moist = bind("moist", "moistV", (v) => `${v} %`);
  const exag = bind("exag", "exagV", (v) => `×${(v / 10).toFixed(1)}`);
  exag.onchange = () => view.setExag(+exag.value / 10);

  // ---- temps ----
  $("play").onclick = () => { sim.running = !sim.running; $("play").textContent = sim.running ? "⏸" : "▶"; };
  document.querySelectorAll("[data-speed]").forEach((b) => b.onclick = () => {
    sim.speed = +b.dataset.speed;
    document.querySelectorAll("[data-speed]").forEach((x) => x.classList.toggle("on", x === b));
  });

  // ---- signalement d'un feu ----
  let armed = false;
  const arm = (on) => { armed = on; $("report").classList.toggle("armed", on); $("hint").textContent = on ? "Cliquez sur le terrain pour placer le départ de feu." : ""; view.renderer.domElement.style.cursor = on ? "crosshair" : ""; };
  $("report").onclick = () => arm(!armed);
  let down = null;
  view.renderer.domElement.addEventListener("pointerdown", (e) => { down = [e.clientX, e.clientY]; });
  view.renderer.domElement.addEventListener("pointerup", async (e) => {
    if (!armed || !down || Math.hypot(e.clientX - down[0], e.clientY - down[1]) > 4) return;   // glisser = rotation de caméra
    const p = view.pickGround(e); if (!p) return;
    const [lon, lat] = geo.xyToLonLat(p[0], p[1]);
    const [r, c] = geo.xyToCell(p[0], p[1]);
    const idx = Math.round(r) * geo.nx + Math.round(c);
    arm(false);
    if (world.heightmap[idx] <= 0 || world.fuel[idx] === 0) { sim.log("warn", "Départ de feu refusé : zone non combustible (mer, roche ou bâti)."); return; }
    const params = { wind_kmh: +wind.value, wind_dir_deg: +wdir.value, moisture: +moist.value / 100 };
    $("hint").textContent = "Calcul de la propagation…";
    const spread = await fetchSpread(lon, lat, params);
    $("hint").textContent = "";
    sim.reportFire(lon, lat, params, spread);
  });
  $("reset").onclick = () => { sim.reset(); sim.onEvent(onEvent); $("logList").innerHTML = ""; view.clearDynamic(); };

  // ---- journal ----
  const onEvent = (ev) => {
    const d = document.createElement("div"); d.className = `ev ${ev.kind}`;
    d.innerHTML = `<span class="t">${ev.clock}</span> ${ev.text}`;
    const l = $("logList"); l.appendChild(d); l.scrollTop = l.scrollHeight;
  };
  sim.onEvent(onEvent);
  sim.log("info", `Simulation prête. Monde ${world.meta.synthetic ? "synthétique" : "réel (Corse-du-Sud)"} chargé : ${world.stations.length} casernes, ${world.water.length} points d'eau, ${world.roads.edges.length} tronçons de route.`);

  // ---- panneau des unites ----
  const badge = { "alerté": "al", "en route": "en", "sur place": "sur" };
  let lastPanel = 0;
  const renderTactics = (u) => {
    const t = sim.tacticsFor(u);
    if (!doctrine.loaded) return `<div class="tac s">Doctrine non chargée : pas de consigne.</div>`;
    const g = t.ground, c = t.context;
    const ctx = `Contexte calculé : vent ${c?.vent ?? "?"}, feu ${c?.taille_feu ?? "?"}, accès ${c?.acces ?? "?"}` +
      (g ? `, combustible classe ${g.fuel}, pente ${g.slopePct.toFixed(0)} %` : "") + ` (seuils hypothétiques).`;
    const rules = t.applicable.map((r) => `<div class="rule ${r.statut === "interprete" ? "interp" : ""}"><div><b>${esc(r.id)}</b> ${esc(r.titre)}
      <span class="badge st-${r.statut === "interprete" ? "int" : "pub"}">${STATUS_LABEL[r.statut]}</span></div>
      <div>${esc(r.consigne)}</div>${r.securite ? `<div class="s">Sécurité : ${esc(r.securite)}</div>` : ""}
      ${r.caveat ? `<div class="s warn">Attention : ${esc(r.caveat)}</div>` : ""}
      <div class="s">Source ${esc(r.id)} : ${srcShort(r.source)}</div></div>`).join("");
    return `<div class="tac"><div class="s">${esc(ctx)}</div>${rules || `<div class="s">Aucune règle applicable avec certitude.</div>`}
      <div class="s">${t.unknown} règle(s) non évaluable(s) (enjeux ou délai des renforts inconnus) : non affichées. Proposition de doctrine, pas un ordre : décision du COS.</div></div>`;
  };
  const renderUnits = () => {
    const act = sim.units.filter((u) => u.status !== "caserne");
    const html = act.map((u) => `<div class="unit"><div class="h"><span>${u.id}</span><span class="badge ${badge[u.status] || ""}">${u.status}</span></div>
      <div class="s">${u.stationName} → feu n°${u.incidentId} · ${u.speedKmh.toFixed(0)} km/h</div>
      <div class="s">GPS ${u.gps.lat.toFixed(5)}, ${u.gps.lon.toFixed(5)}</div>
      <div class="i">${u.instruction}</div>${u.status === "sur place" ? renderTactics(u) : ""}</div>`).join("");
    const idle = sim.units.length - act.length;
    $("units").innerHTML = (html || `<div class="idle">Aucune alerte en cours.</div>`) + `<div class="idle">${idle} moyen(s) disponible(s) en caserne.</div>`;
  };

  // ---- boucle ----
  let prev = performance.now();
  const frame = (now) => {
    const dt = Math.min(0.1, (now - prev) / 1000); prev = now;
    sim.step(dt * sim.speed);
    view.updateFire(sim); view.updateUnits(sim);
    $("clock").textContent = fmtClock(START_CLOCK_S + sim.t);
    $("status").textContent = sim.running ? "" : "(en pause)";
    if (now - lastPanel > 400) { renderUnits(); lastPanel = now; }
    view.render();
    requestAnimationFrame(frame);
  };
  requestAnimationFrame(frame);

  // serveur de propagation : indicateur
  fetch("/api/health").then((r) => r.json()).then(() => sim.log("info", "Serveur de propagation connecté (PyTorch)."))
    .catch(() => sim.log("warn", "Serveur de propagation injoignable : lancez `sim/.venv/bin/python -m firesim.server`. Sans lui, pas de prévision du feu."));
}
main();
