// Panneau du mode « Couverture » : avant / apres en grand, trois chiffres ; reglages et reserves replies.
import "./coverage.css";
import { COVERAGE } from "./coverage.js";
import { PALETTE } from "./coverage-view.js";

const T = COVERAGE.thresholdMin;
const LEASH = COVERAGE.leashMin ?? 3;
const DEBOUNCE_MS = 400;
const STEPS = [["base", "Aujourd'hui"], ["roads", "+ nouvelles routes"], ["patrols", "+ patrouilles"]];
const DEFAULTS = { mode: "both", side: "avant", roads: 8, patrols: 10, drones: 8, radius: COVERAGE.droneRadiusKm, haze: true, caserne: COVERAGE.caserneViewKm };
const METRICS = [["pctAccess", `à ≤ ${T} min`], ["pctView", "en vue"], ["pctBoth", "les deux"]];
const CHIPS = [["patrols", "Patrouilles", PALETTE.patrol], ["drones", "Drones", PALETTE.drone], ["roads", "Routes", PALETTE.road]];
const nf = new Intl.NumberFormat("fr-FR", { maximumFractionDigits: 1, minimumFractionDigits: 1 });
const fr = (v) => nf.format(v);
const esc = (s) => String(s ?? "").replace(/[&<>"]/g, (c) => `&#${c.charCodeAt(0)};`);
const signed = (v) => (v >= 0.05 ? "+" : "") + fr(Math.abs(v) < 0.05 ? 0 : v);
const swatches = (items) => items.map(([key, name]) => `<span style="--c:${PALETTE[key]}">${name}</span>`).join("");

const MARKUP = `
  <div class="seg cov-side" role="group" aria-label="Avant ou après le plan">
    <button type="button" data-side="avant">Avant</button>
    <button type="button" data-side="apres">Après</button>
  </div>
  <progress data-el="progress" max="1" value="0" aria-label="Calcul du plan" hidden></progress>
  <p class="cov-status" data-el="status" role="status"></p>
  <dl class="cov-numbers" data-el="numbers" title="Part de la surface combustible du département"></dl>
  <div class="seg cov-mode" role="group" aria-label="Critère">
    <button type="button" data-mode="acces">Accès</button>
    <button type="button" data-mode="vue">Vue</button>
    <button type="button" data-mode="both">Les deux</button>
  </div>
  <div class="legend" data-el="legend"></div>
  <div class="cov-chips" data-el="chips" role="group" aria-label="Afficher sur la carte" hidden>
    ${CHIPS.map(([k, name, c]) => `<button type="button" data-show="${k}" style="--c:${c}">${name}</button>`).join("")}
  </div>
  <p class="cov-note">Hypothèses, pas une recommandation opérationnelle.</p>

  <details class="cov-more" data-el="more">
    <summary>Détails et réglages</summary>
    <label>Nouvelles routes (hypothèse) <output data-out="roads"></output><input type="range" data-k="roads" min="0" max="15" /></label>
    <label>Patrouilles de pompiers (hypothèse) <output data-out="patrols"></output><input type="range" data-k="patrols" min="0" max="20" /></label>
    <label>Drones de guet (hypothèse) <output data-out="drones"></output><input type="range" data-k="drones" min="0" max="20" /></label>
    <label>Rayon d'un drone (hypothèse) <output data-out="radius"></output><input type="range" data-k="radius" min="2" max="10" /></label>
    <label>Vue autour d'une caserne (hypothèse) <output data-out="caserne"></output><input type="range" data-k="caserne" min="0" max="10" /></label>
    <label class="cov-check"><input type="checkbox" data-k="haze" /> Brume (vigie : ${fr(COVERAGE.vigieHazeKm)} km au lieu de ${fr(COVERAGE.vigieClearKm)} km)</label>
    <button type="button" class="cov-run" data-el="run">Recalculer le plan</button>
    <p class="cov-summary" data-el="summary"></p>

    <table class="cov-table" data-el="steps" hidden>
      <caption>Accès à ≤ ${T} min, étape par étape</caption>
      <tbody data-el="stepRows"></tbody>
    </table>
    <h3 class="cov-h" data-el="roadsTitle" hidden>Routes proposées</h3>
    <ol class="cov-roads" data-el="list" aria-label="Routes proposées (hypothèses)"></ol>
    <h3 class="cov-h" data-el="patrolsTitle" hidden>Patrouilles proposées</h3>
    <ol class="cov-roads cov-patrols" data-el="patrolList" aria-label="Patrouilles proposées (hypothèses)"></ol>

    <h3 class="cov-h">Sur la carte</h3>
    <div class="legend" data-el="marks"></div>
    <ul class="cov-caveats">
      <li>Pourcentages : part de la surface combustible du département.</li>
      <li>Visibilité : distance seule à la vigie, à une caserne (rayon <b>hypothétique</b>) ou au drone, <b>sans masquage par le relief</b> (portées de la vigie : Rego &amp; Catry, 2006).</li>
      <li>Accès : vitesses CCF et jambe hors route de 5 km/h supposées, depuis les casernes ; sans délai de mobilisation.</li>
      <li>Nouvelles routes : <b>hypothèses</b>, tracés rectilignes, sans étude de terrain, foncière ni environnementale.</li>
      <li>Patrouilles et drones : <b>hypothèses</b>. Un véhicule par patrouille, supposé disponible toute la journée et pris sur des parcs de casernes <b>non vérifiés</b>.</li>
      <li>Une patrouille s'éloigne d'au plus ${LEASH} min de son poste (hypothèse) ; les zones comptées restent à ≤ ${T} min de tout point de sa boucle.</li>
      <li>Zones de drones surveillées <b>par rotation, pas en continu</b>. Mouvements à l'écran illustratifs.</li>
      <li>Exploration pédagogique, <b>pas une recommandation opérationnelle</b>.</li>
    </ul>
  </details>`;

export function createCoveragePanel({ model, view, focus, host }) {
  const root = document.createElement("section");
  root.className = "card coverage";
  root.setAttribute("aria-label", "Couverture du département");
  root.innerHTML = MARKUP;
  host.appendChild(root);

  const $ = (sel) => root.querySelector(sel);
  const el = (name) => $(`[data-el=${name}]`);
  const state = { ...DEFAULTS };
  const show = { patrols: true, drones: true, roads: true };
  const baselines = new Map();   // brume + caserne -> resultat « avant »
  // version : invalide un calcul en cours quand les reglages changent
  let plan = null, active = false, busy = false, version = 0, timer = 0, error = "", pending = null;

  const key = () => `${state.haze}:${state.caserne}`;
  const baseline = () => {
    if (!baselines.has(key())) baselines.set(key(), model.baseline({ haze: state.haze, stationKm: state.caserne }));
    return baselines.get(key());
  };

  function draw() {
    if (!active) return;
    try {
      const base = baseline(), after = state.side === "apres" && plan;
      view.show(after ? plan.after : base, state.mode, after ? plan : null,
        { haze: state.haze, stationKm: state.caserne, show, labels: el("more").open });
    } catch (e) { console.error(e); error = `Calcul impossible : ${e.message}`; }
  }

  function numbers() {
    const apres = state.side === "apres";
    const now = apres ? plan?.after : baselines.get(key());
    el("numbers").innerHTML = METRICS.map(([k, name]) => `<div><dt>${name}</dt>
      <dd><b>${now ? fr(now[k]) : "…"}</b>${now ? "<i>%</i>" : ""}</dd>
      <dd class="cov-delta">${apres && plan ? `${signed(plan.after[k] - plan.before[k])} pts` : "&nbsp;"}</dd></div>`).join("");
  }

  function legend() {
    const fills = state.mode === "both"
      ? [["both", "Accès et vue"], ["access", "Accès, pas vu"], ["view", `Vu, > ${T} min`], ["none", "Ni l'un ni l'autre"]]
      : state.mode === "acces" ? [["both", `≤ ${T} min`], ["none", `> ${T} min`]] : [["both", "En vue"], ["none", "Hors vue"]];
    el("legend").innerHTML = swatches(fills);
    el("marks").innerHTML = swatches([["tower", "Vigie réelle"], ["station", "Vue caserne (hypothèse)"], ["road", "Route (hypothèse)"],
      ["patrol", "Boucle de patrouille (hypothèse)"], ["approach", "Trajet caserne → poste"], ["drone", "Drone, orbite et départ (hypothèse)"]]);
  }

  /** « Centre d'incendie et de secours de Piana » -> « Piana » : la colonne est etroite. */
  const shortName = (name) => String(name ?? "")
    .replace(/^Centre d'incendie et de secours (de |d')?/i, "").replace(/^Base forestière (de |d')?/i, "BF ");

  function lists() {
    const steps = plan?.accessSteps;
    el("steps").hidden = !steps;
    el("stepRows").innerHTML = !steps ? "" : STEPS.map(([k, name], i) => `<tr><th scope="row">${name}</th>
      <td>${fr(steps[k])} %</td><td class="cov-delta">${i ? signed(steps[k] - steps[STEPS[i - 1][0]]) : ""}</td></tr>`).join("");
    el("list").innerHTML = (plan?.roads ?? []).map((r, i) =>
      `<li data-road="${i}" tabindex="0" title="Voir la route (pente moyenne ${fr(r.meanGradePct)} %)"><b>R${i + 1}</b><span>${fr(r.lengthKm)} km</span><span>+${fr(r.gainKm2)} km²</span></li>`).join("");
    el("patrolList").innerHTML = (plan?.patrols ?? []).map((p, i) =>
      `<li data-patrol="${i}" tabindex="0" title="Voir la patrouille : depuis ${esc(p.station?.name)}, boucle de ${fr(p.loopKm ?? 0)} km"><b>P${i + 1}</b><span class="cov-name">${esc(shortName(p.station?.name))}</span><span>${Math.round(p.driveMin)} min</span><span>+${Math.round(p.gainKm2)} km²</span></li>`).join("");
    el("roadsTitle").hidden = !plan?.roads.length;
    el("patrolsTitle").hidden = !plan?.patrols?.length;
    el("summary").textContent = plan
      ? `Hypothèses proposées : ${plan.roads.length} route(s), ${plan.patrols?.length ?? 0} patrouille(s), ${plan.drones.length} drone(s).` : "";
  }

  const press = (b, on) => { b.classList.toggle("on", on); b.setAttribute("aria-pressed", on); };

  /** Reporte l'etat sur les controles, les chiffres, la legende et les listes. */
  function render() {
    for (const input of root.querySelectorAll("[data-k]")) {
      if (input.type === "checkbox") input.checked = state[input.dataset.k];
      else input.value = state[input.dataset.k];
    }
    for (const k of ["roads", "patrols", "drones"]) $(`[data-out=${k}]`).textContent = state[k];
    $("[data-out=radius]").textContent = `${state.radius} km`;
    $("[data-out=caserne]").textContent = `${state.caserne} km`;
    for (const attr of ["mode", "side"]) for (const b of root.querySelectorAll(`[data-${attr}]`)) press(b, b.dataset[attr] === state[attr]);
    for (const b of root.querySelectorAll("[data-show]")) press(b, show[b.dataset.show]);
    el("chips").hidden = state.side !== "apres";
    el("progress").hidden = !busy;
    el("status").textContent = error || (busy ? "Calcul du plan…" : "");
    numbers(); legend(); lists();
  }

  const refresh = () => { draw(); render(); };

  /** Un seul calcul a la fois ; reprend tant que les reglages ont change entre-temps. */
  function compute() {
    if (plan) return Promise.resolve();
    return (pending ??= run().finally(() => { pending = null; }));
  }

  async function run() {
    busy = true; error = "";
    while (!plan) {
      const mine = version;
      el("progress").value = 0;
      render();
      try {
        await new Promise((resolve) => setTimeout(resolve, 30));
        const result = await model.plan({
          nRoads: state.roads, nPatrols: state.patrols, nDrones: state.drones, droneRadiusKm: state.radius, haze: state.haze, stationKm: state.caserne,
          onProgress: (p) => { if (mine === version) el("progress").value = p; },
        });
        if (mine !== version) continue;
        plan = result;
        baselines.set(key(), result.before);
      } catch (e) {
        if (mine !== version) continue;
        console.error(e);
        error = `Calcul impossible : ${e.message}`;
        break;
      }
    }
    busy = false;
    refresh();
  }

  /** Laisse l'interface se redessiner avant les calculs (la reference est synchrone). */
  function start(delay = 30) {
    clearTimeout(timer);
    timer = setTimeout(() => {
      if (!active) return;
      refresh();
      compute();
    }, delay);
  }

  function invalidate() {
    version++; plan = null; error = "";
  }

  const goTo = (e) => {
    const li = e.target.closest("li");
    const road = plan?.roads[li?.dataset.road], post = plan?.patrols?.[li?.dataset.patrol]?.post;
    if (!road && !post) return;
    // montrer ce qu'on va voir
    state.side = "apres";
    show[road ? "roads" : "patrols"] = true;
    refresh();
    if (road) focus?.((road.a.x + road.b.x) / 2, (road.a.y + road.b.y) / 2);
    else focus?.(post.x, post.y);
  };
  for (const list of [el("list"), el("patrolList")]) {
    list.addEventListener("click", goTo);
    list.addEventListener("keydown", (e) => { if (e.key === "Enter") goTo(e); });
  }

  root.addEventListener("input", (e) => {
    const k = e.target.dataset.k;
    if (!k) return;
    state[k] = e.target.type === "checkbox" ? e.target.checked : +e.target.value;
    invalidate();
    render();
    start(DEBOUNCE_MS);
  });

  root.addEventListener("click", (e) => {
    const b = e.target.closest("button");
    if (!b) return;
    if (b === el("run")) { invalidate(); render(); return start(); }
    const { mode, side, show: layer } = b.dataset;
    if (mode) state.mode = mode;
    if (side) state.side = side;
    if (layer) show[layer] = !show[layer];
    refresh();
    if (side === "apres" && !plan && error) start();   // nouvel essai apres un echec
  });

  // les numeros R1, P1… ne sont poses sur la carte que quand les listes sont ouvertes
  el("more").addEventListener("toggle", draw);

  function setActive(on) {
    active = !!on;
    root.hidden = !active;
    clearTimeout(timer);
    if (!active) return view.hide();
    render();
    start();
  }

  function reset() {
    invalidate();
    Object.assign(state, DEFAULTS);
    Object.assign(show, { patrols: true, drones: true, roads: true });
    el("more").open = false;
    render();
    if (active) start();
  }

  /** Reference et plan des reglages courants (calcules au besoin) : utilises par le mode « Feu ». */
  async function getResults() {
    await compute();
    if (!plan) throw new Error(error || "plan de couverture indisponible");
    return { before: plan.before, plan };
  }

  root.hidden = true;
  render();
  return { reset, setActive, getResults };
}
