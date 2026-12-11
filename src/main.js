import { makeGeo } from "./geo.js";
import { buildGraph } from "./roads.js";
import { Simulation, fmtClock, START_CLOCK_S, PATROL_TURNOUT_S, REINFORCE_AFTER_S, REINFORCE_CCF, REINFORCE_MAX } from "./sim.js";
import { Scene3D } from "./scene.js";
import { applyEquipmentData, isRuntimeEquipment, EQUIPMENT } from "./equipment.js";
import { loadDoctrine, loadJson } from "./tactics.js";
import { createPanels, esc, fireStatus, isIdle } from "./panels.js";
import { TacticalCommand, POSTURES } from "./maneuvers.js";
import { DroneFleet } from "./drones.js";
import { OpsView } from "./ops-view.js";
import { simulateSpread } from "./spread.js";
import { CoverageModel } from "./coverage.js";
import { CoverageView } from "./coverage-view.js";
import { createCoveragePanel } from "./coverage-panel.js";
import { detectionFor, DETECTION } from "./detection.js";
import { compareScenarios } from "./compare.js";
import { fireSize } from "./suppression.js";
import { createBriefing } from "./briefing.js";
import { shortName } from "./scene.js";

const $ = (id) => document.getElementById(id);
/** Rappel affiché sous le briefing : les délais et règles de renfort sont tous des hypothèses. */
const HYPOTHESES = `Hypothèses non calibrées : alerte ${DETECTION.alertDelayMin} min après la détection, appel du public à ${DETECTION.publicCallMin} min, `
  + `départ d'une patrouille en ${PATROL_TURNOUT_S / 60} min ; feu non maîtrisé : ${REINFORCE_CCF} CCF de renfort toutes les ${REINFORCE_AFTER_S / 60} min `
  + `(${REINFORCE_MAX} demandes au plus) ; rythmes d'extinction inventés ; comparaison calculée pour ce feu seul, sans les autres incendies. Pas pour une décision opérationnelle.`;

// Serveur Python en developpement ; en ligne (ou s'il est injoignable), meme modele porte dans le navigateur.
async function fetchSpread(lon, lat, params, world, geo) {
  const req = { lon, lat, ...params, horizon_min: 480, seed: Math.floor(Math.random() * 1e6) };
  try {
    if (import.meta.env.PROD) return simulateSpread(world, geo, req);
    const r = await fetch("/api/spread", {
      method: "POST", headers: { "Content-Type": "application/json" },
      body: JSON.stringify(req),
    });
    if (!r.ok) throw new Error((await r.json()).error || r.status);
    return await r.json();
  } catch (e) {
    console.warn("serveur de propagation indisponible, modele du navigateur", e);
    try { return simulateSpread(world, geo, req); } catch (err) { console.warn("spread indisponible", err); return null; }
  }
}

/** Relief de decor (Haute-Corse). Facultatif : sans lui, seule l'emprise du monde est dessinee. */
async function loadContext() {
  try {
    const [meta, bin] = await Promise.all([fetch("/data/context.json"), fetch("/data/context.bin")]);
    if (!meta.ok || !bin.ok) throw new Error("absent");
    const m = await meta.json(), heights = new Int16Array(await bin.arrayBuffer());
    if (heights.length !== m.nx * m.ny) throw new Error("taille incohérente");
    return { ...m, heights };
  } catch (e) { console.warn("décor indisponible", e); return null; }
}

async function main() {
  const world = await (await fetch("/data/world.json")).json();
  // doctrine et moyens : fichiers d'execution, avec repli code en dur si indisponibles
  const [doctrine, eq] = await Promise.all([loadDoctrine(fetch), loadJson(fetch, "/data/equipment.json", isRuntimeEquipment)]);
  const eqOk = eq.data ? applyEquipmentData(eq.data) : false;
  const geo = makeGeo(world.meta);
  const graph = buildGraph(world.roads, geo);
  const sim = new Simulation(world, graph, geo, 1);
  const view = new Scene3D($("view"), world, geo, graph, await loadContext());
  sim.setDoctrine(doctrine);
  const command = new TacticalCommand(world, geo, graph);
  const fleet = new DroneFleet(world, geo, 1);
  const ops = new OpsView(view);
  const coverageView = new CoverageView(view);
  const coverage = createCoveragePanel({ model: new CoverageModel(world, geo, graph), view: coverageView, focus: (x, y) => view.focus(x, y), host: $("coverageHost") });
  let feedId = null;   // drone dont la vue est affichée
  // ---- scénario : « Aujourd'hui » (sans drones ni patrouilles) ou « Avec notre solution » ----
  let side = "avec", results = null;   // results : { before, plan } de la couverture
  const shownFleet = { get drones() { return side === "avec" ? fleet.drones : []; } };
  const cases = new Map();             // incidentId -> ce qu'il faut pour le briefing

  /** Avance la simulation, puis les manœuvres et les drones du même temps simulé. */
  // les manœuvres coûtent quelques ms : calculées environ 8 fois par seconde, même en pause
  const MAX_STEP_S = 30;               // pas maximal : on s'arrête au plus près de la détection
  let owed = 0, commandedAt = 0;
  const alerts = [];                     // détections en attente d'un briefing
  /** La posture décidée par le commandement règle la cadence d'extinction. */
  const syncPostures = () => { for (const i of sim.incidents) i.posture = command.state(i.id)?.posture; };
  const manoeuvre = () => { command.step(sim, owed); owed = 0; syncPostures(); };
  const advance = (dtSim, now = Infinity) => {
    let left = dtSim;
    while (left > 1e-6 && sim.running && !alerts.length) {
      const before = sim.t;
      sim.step(Math.min(left, MAX_STEP_S));
      const elapsed = sim.t - before;
      if (!(elapsed > 0)) break;
      left -= elapsed;
      if (side === "avec") fleet.step(sim, elapsed);
      owed += elapsed;
      if (now === Infinity) manoeuvre();
    }
    if (now !== Infinity && now - commandedAt > 120) { manoeuvre(); commandedAt = now; }
    if (alerts.length && !document.body.classList.contains("alerte")) openBriefing(alerts.shift());
  };
  window.__app = { sim, view, world, doctrine, command, fleet, ops, advance, coverage };   // pour les tests et le debogage
  // une seule ligne à l'écran ; le texte complet reste en infobulle
  $("banner").title = world.meta.synthetic
    ? "Simulation pédagogique — monde synthétique, modèles non calibrés. Ne pas utiliser pour une décision opérationnelle."
    : "Simulation pédagogique — relief, routes, végétation et casernes réels de la Corse-du-Sud ; moyens des casernes et modèle de feu NON vérifiés / non calibrés ; Haute-Corse : relief seul, raccourci. Pas pour une décision opérationnelle.";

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
  const lay = $("layers");
  const chip = (label, color, onToggle) => {
    const b = document.createElement("button");
    b.type = "button"; b.textContent = label; b.style.setProperty("--c", color); b.setAttribute("aria-pressed", "true");
    b.onclick = () => { const on = b.getAttribute("aria-pressed") !== "true"; b.setAttribute("aria-pressed", on); onToggle(on); };
    lay.appendChild(b);
  };
  for (const k of ["terrain", "trees", "houses", "roads", "pistes", "stations", "water", "fire", "units", "routes", "trails", "drones", "tactics"]) {
    const l = view.layers[k];
    chip(l.label, "#" + l.color.toString(16).padStart(6, "0"), (on) => view.setLayer(k, on));
  }
  chip("Couleur = combustible", "#8fa35b", (on) => view.setColorMode(on ? "fuel" : "alt"));

  // ---- parametres du scenario ----
  const bind = (id, out, fmt) => { const e = $(id), o = $(out); const f = () => (o.textContent = fmt(+e.value)); e.addEventListener("input", f); f(); return e; };
  const compass = (d) => ["N", "NE", "E", "SE", "S", "SO", "O", "NO"][Math.round(d / 45) % 8];
  const wind = bind("wind", "windV", (v) => `${v} km/h`);
  const wdir = bind("wdir", "wdirV", (v) => { $("needle").style.transform = `rotate(${v}deg)`; return `${compass(v)} · ${v}°`; });
  const moist = bind("moist", "moistV", (v) => `${v} %`);
  const exag = bind("exag", "exagV", (v) => `×${(v / 10).toFixed(1)}`);
  exag.onchange = () => view.setExag(+exag.value / 10);

  // ---- temps ----
  $("play").onclick = () => { sim.running = !sim.running; if (sim.running) closeBriefing(); $("play").textContent = sim.running ? "❚❚" : "▶"; };
  document.querySelectorAll("[data-speed]").forEach((b) => b.onclick = () => {
    sim.speed = +b.dataset.speed;
    document.querySelectorAll("[data-speed]").forEach((x) => x.classList.toggle("on", x === b));
  });

  const syncTransport = () => {
    $("play").textContent = sim.running ? "❚❚" : "▶";
    document.querySelectorAll("[data-speed]").forEach((x) => x.classList.toggle("on", +x.dataset.speed === sim.speed));
  };

  // ---- signalement d'un feu ----
  let armed = false, hintTimer = 0;
  /** Message bref au-dessus de la barre ; ms : effacement automatique. */
  const say = (text, ms) => {
    clearTimeout(hintTimer); $("hint").textContent = text;
    if (ms) hintTimer = setTimeout(() => say(""), ms);
  };
  const arm = (on) => {
    armed = on; $("report").classList.toggle("armed", on);
    $("report").textContent = on ? "Annuler (Échap)" : "Signaler un feu";
    say(on ? "Cliquez sur la maquette pour placer le départ de feu." : "");
    view.renderer.domElement.style.cursor = on ? "crosshair" : "";
    if (!on) view.setCursor(null);
  };
  $("report").onclick = () => arm(!armed);
  addEventListener("keydown", (e) => { if (e.key === "Escape" && armed) arm(false); });
  let down = null, generation = 0;   // generation : ignore une prévision arrivée après une réinitialisation
  view.renderer.domElement.addEventListener("pointermove", (e) => {
    if (!armed) return;
    const p = view.pickGround(e), cells = activeCells();
    view.setCursor(p);
    if (!p || !cells) return;
    const [r, c] = geo.xyToCell(p[0], p[1]), i = Math.round(r) * geo.nx + Math.round(c);
    say(cells[i] & 3 ? "Zone surveillée" : world.fuel[i] && world.heightmap[i] > 0 ? "Zone non surveillée" : "Zone non combustible");
  });
  view.renderer.domElement.addEventListener("pointerdown", (e) => { down = [e.clientX, e.clientY]; });
  view.renderer.domElement.addEventListener("pointerup", async (e) => {
    if (!armed || e.button !== 0 || !down || Math.hypot(e.clientX - down[0], e.clientY - down[1]) > 4) return;   // glisser = rotation de caméra
    const p = view.pickGround(e); if (!p) { say("Hors zone modélisée : cliquez en Corse-du-Sud."); return; }
    const [lon, lat] = geo.xyToLonLat(p[0], p[1]);
    const [r, c] = geo.xyToCell(p[0], p[1]);
    const idx = Math.round(r) * geo.nx + Math.round(c);
    arm(false);
    if (!(world.heightmap[idx] > 0) || !world.fuel[idx]) {
      sim.log("warn", "Départ de feu refusé : zone non combustible (mer, roche ou bâti).");
      say("Zone non combustible : choisissez de la végétation.", 6000);
      return;
    }
    const params = { wind_kmh: +wind.value, wind_dir_deg: +wdir.value, moisture: +moist.value / 100 };
    say("Calcul de la propagation…");
    const asked = generation;
    const [spread, found] = await Promise.all([fetchSpread(lon, lat, params, world, geo), loadCoverage()]);
    if (asked !== generation) return;
    say(found ? "" : "Couverture indisponible : le feu est signalé immédiatement.", found ? 0 : 8000);
    applySide();
    const detection = found ? detectionFor(spread, (side === "avec" ? found.plan.after : found.before).cells, world) : undefined;
    const inc = sim.reportFire(lon, lat, params, spread, detection);
    cases.set(inc.id, { side, by: detection?.by ?? "signalement", lon, lat, params, spread, results: found, compare: null });
    view.focus(p[0], p[1]);
    renderPanels();
  });
  $("reset").onclick = () => { generation++; arm(false); closeBriefing(); cases.clear(); alerts.length = 0; results = null; sim.reset(); command.reset(); owed = 0; fleet.reset(); ops.clear(); coverage.reset(); syncTransport(); sim.onEvent(onEvent); $("logList").innerHTML = ""; view.clearDynamic(); view.overview(); renderPanels(); if (document.body.dataset.mode === "feu") { preparePatrols(); syncZones(); } };
  $("overview").onclick = () => view.overview();
  $("focus").onclick = () => { const i = sim.incidents.at(-1); if (i) view.focus(i.x, i.y); };
  $("toggleLeft").onclick = () => $("left").classList.toggle("show");
  $("logToggle").onclick = () => {
    const open = $("dock").classList.toggle("open");
    $("logToggle").setAttribute("aria-expanded", open); $("logToggle").textContent = open ? "Journal ▾" : "Journal ▴";
    $("logList").scrollTop = $("logList").scrollHeight;
  };

  // ---- modes « Couverture » et « Feu » ----
  const FIRE_LAYERS = ["fire", "units", "routes", "trails", "tactics"];
  const wanted = new Map();   // choix des calques de feu, restauré au retour en mode Feu
  const setMode = (mode) => {
    const was = document.body.dataset.mode, feu = mode === "feu";
    arm(false);
    closeBriefing();
    $("left").classList.remove("show"); $("toggleLeft").setAttribute("aria-expanded", false);
    document.body.dataset.mode = mode;
    document.querySelectorAll("[data-view]").forEach((b) => {
      b.classList.toggle("on", b.dataset.view === mode); b.setAttribute("aria-pressed", b.dataset.view === mode);
    });
    for (const k of FIRE_LAYERS) {
      if (!feu && (was === "feu" || !wanted.has(k))) wanted.set(k, view.layers[k].obj.visible);
      view.setLayer(k, feu && (wanted.get(k) ?? true));
    }
    view.fireMarks.visible = feu;   // repères « Feu n°… », hors calque
    if (!feu && was === "feu") view.overview();   // la couverture se lit sur toute l'île
    if (!feu) syncZones();   // rend les calques avant que la couverture ne les masque à son tour
    coverage.setActive(!feu);
    if (feu) { preparePatrols(); syncZones(); }
    dispatchEvent(new Event("resize"));   // sur téléphone, la hauteur de la maquette change
  };
  document.querySelectorAll("[data-view]").forEach((b) => b.onclick = () => {
    if (b.dataset.view !== document.body.dataset.mode) setMode(b.dataset.view);
  });

  // ---- scénario ----
  const loadCoverage = () => coverage.getResults().then((r) => (results = r)).catch((e) => { console.warn("couverture indisponible", e); return null; });
  /** Pose ou retire les patrouilles selon le scénario choisi (les engins engagés restent). */
  const applySide = () => {
    sim.setPatrols(side === "avec" && results ? results.plan.patrols : []);
    renderPanels();
  };
  const preparePatrols = async () => {
    const asked = generation;
    if (await loadCoverage() && asked === generation && side === "avec") applySide();
  };
  const activeCells = () => results && (side === "avec" ? results.plan.after : results.before).cells;

  // ---- teinte « Zones surveillées » (désactivée par défaut) ----
  let zonesOn = false;
  const syncZones = async () => {
    const wanted = () => zonesOn && document.body.dataset.mode === "feu";
    $("zones").setAttribute("aria-pressed", zonesOn);
    $("zonesLegend").hidden = !wanted();
    if (!wanted()) return coverageView.setMonitored(null);
    if (await loadCoverage() && wanted()) coverageView.setMonitored(activeCells());
  };
  $("zones").onclick = () => { zonesOn = !zonesOn; syncZones(); };
  document.querySelectorAll("[data-scenario]").forEach((b) => b.onclick = () => {
    if (b.dataset.scenario === side) return;
    side = b.dataset.scenario;
    document.querySelectorAll("[data-scenario]").forEach((x) => { x.classList.toggle("on", x === b); x.setAttribute("aria-pressed", x === b); });
    if (side === "sans") { fleet.reset(); applySide(); }
    else { applySide(); preparePatrols(); }
    syncZones();
    if (sim.incidents.length) { $("reset").onclick(); say("Scénario changé : simulation réinitialisée. Replacez le feu.", 6000); }
  });

  // ---- briefing d'alerte ----
  let briefed = null;   // incidentId affiché
  const briefData = (id) => {
    const inc = sim.incidents.find((i) => i.id === id), c = cases.get(id), st = command.state(id);
    // feu éteint : plus de posture ni de moyens engagés, on réaffiche le dernier briefing
    if (!st && c?.last) return { ...c.last, compare: c.compare };
    const detectMin = ((inc.detectedAt ?? inc.t0) - inc.t0) / 60;
    const units = [...new Set(inc.units)].map((u) => sim.units.find((q) => q.id === u)).filter((u) => u?.incidentId === id)
      .map((u) => ({ id: u.id, from: shortName(u.patrol ? u.stationName.replace(/^[^(]*\((.*)\)$/, "$1") : u.stationName), etaMin: u.status === "sur place" ? 0 : u.route ? Math.max(1, u.departAt + u.route.total - sim.t) / 60 : null }))
      .sort((a, b) => a.etaMin - b.etaMin);
    const data = {
      incidentId: id, detectMin, by: c?.by ?? "signalement", windKmh: inc.params.wind_kmh,
      areaHa: c?.spread ? fireSize(c.spread, detectMin, geo.cell).areaHa : null,
      posture: { id: st?.posture, label: POSTURES.find((p) => p.id === st?.posture)?.label, reason: st?.reason },
      options: POSTURES.map((p) => ({ id: p.id, label: p.label, description: p.description, allowed: st?.allowed?.[p.id] !== false })),
      units, compare: c?.compare ?? null, current: c?.side ?? side, note: HYPOTHESES,
    };
    if (c && st) c.last = data;
    return data;
  };
  const compare = (id) => {
    const c = cases.get(id), asked = generation;
    if (!c || c.compare) return;
    // après l'affichage du briefing : le calcul (deux simulations) bloque brièvement la page
    requestAnimationFrame(() => setTimeout(() => {
      if (asked !== generation) return;
      const none = { sans: null, avec: null };
      try {
        c.compare = c.spread && c.results ? compareScenarios({ world, geo, graph, lon: c.lon, lat: c.lat, params: c.params, spread: c.spread, before: c.results.before, plan: c.results.plan, posture: c.posture }) : none;
      } catch (e) { console.error(e); c.compare = none; }
      if (briefed === id) briefing.update(briefData(id));
    }, 0));
  };
  const openBriefing = (id) => {
    const inc = sim.incidents.find((i) => i.id === id);
    if (!inc) return;
    sim.running = false; syncTransport();
    if (document.body.dataset.mode !== "feu") setMode("feu");
    arm(false);
    command.step(sim, 0); syncPostures();
    briefed = id;
    view.focus(inc.x, inc.y);
    renderPanels();
    briefing.show(briefData(id));
    compare(id);
  };
  const closeBriefing = () => { briefed = null; briefing.hide(); };
  const briefing = createBriefing({
    onResume: () => {
      closeBriefing();
      if (alerts.length) return openBriefing(alerts.shift());   // l'alerte suivante avant de reprendre
      sim.running = true; syncTransport();
    },
    onPosture: (posture) => {
      if (briefed === null) return;
      command.setPosture(briefed, posture); syncPostures(); renderPanels();
      const c = cases.get(briefed);
      if (c) { c.posture = posture; c.compare = null; }
      briefing.update(briefData(briefed));
      compare(briefed);
    },
  });

  /** Retire les tracés des engins revenus au repos et les modèles des patrouilles supprimées. */
  const tidyUnits = () => {
    const units = new Map(sim.units.map((u) => [u.id, u]));
    for (const [id, m] of view.unitMeshes) if (!units.has(id)) m.visible = false;
    for (const lines of [view.routeLines, view.trailLines]) for (const [id, line] of lines) {
      const u = units.get(id);
      if (u && !isIdle(u)) continue;
      line.removeFromParent(); line.geometry.dispose(); line.material.dispose(); lines.delete(id);
    }
  };
  const markFires = () => sim.incidents.forEach((inc, k) => {
    const label = view.fireMarks.children[k]?.children[1]?.element.querySelector("small"), text = fireStatus(inc, sim.t);
    if (label && label.textContent !== text) label.textContent = text;
  });

  // ---- journal ----
  const onEvent = (ev) => {
    const d = document.createElement("div"); d.className = `ev ${ev.kind}`;
    d.innerHTML = `<span class="t">${ev.clock}</span><span>${esc(ev.text)}</span>`;
    const l = $("logList"); l.appendChild(d); l.scrollTop = l.scrollHeight;
    // arrêt immédiat ; le briefing s'ouvre dès la fin du pas, une fois les moyens alertés
    if (ev.kind === "detect") { sim.running = false; alerts.push(ev.incidentId); syncTransport(); }
  };
  sim.onEvent(onEvent);
  sim.log("info", `Simulation prête. Monde ${world.meta.synthetic ? "synthétique" : "réel (Corse-du-Sud)"} chargé : ${world.stations.length} casernes, ${world.water.length} points d'eau, ${world.roads.edges.length} tronçons de route.`);

  // ---- panneaux incidents et unites ----
  const renderPanels = createPanels({ sim, doctrine, view, fleet: shownFleet, command, selectDrone: (id) => (feedId = id), openBriefing: (id) => openBriefing(id) });
  let lastPanel = 0;

  renderPanels();
  setMode("couverture");

  // ---- boucle ----
  let prev = performance.now();
  const frame = (now) => {
    const dt = Math.min(0.1, (now - prev) / 1000); prev = now;
    advance(dt * sim.speed, now);
    view.updateFire(sim); // les véhicules qui rejoignent un poste tactique sont dessinés exactement à leur position
    view.posted = new Set(sim.incidents.flatMap((i) => command.state(i.id)?.posts.map((p) => p.unitId) ?? []));
    view.updateUnits(sim);
    tidyUnits();
    markFires();
    $("clock").textContent = fmtClock(START_CLOCK_S + sim.t);
    $("status").textContent = sim.running ? "En cours" : "En pause";
    if (now - lastPanel > 400) { renderPanels(); lastPanel = now; }
    ops.update(shownFleet, command, sim, now);
    coverageView.update(now);
    view.render(now);
    ops.renderFeed($("feed").getClientRects()[0] ?? null, feedId);
    requestAnimationFrame(frame);
  };
  requestAnimationFrame(frame);
  $("loading").hidden = true;

  // serveur de propagation : indicateur
  if (import.meta.env.PROD) sim.log("info", "Propagation du feu calculée dans le navigateur (modèle non calibré).");
  else fetch("/api/health").then((r) => r.json()).then(() => sim.log("info", "Serveur de propagation connecté (PyTorch)."))
    .catch(() => sim.log("warn", "Serveur de propagation injoignable : le modèle du navigateur prend le relais."));
}
main();
