// Panneaux de droite : incidents (prevision, posture), moyens engages et drones ; fenetre de vue drone.
// Les cartes sont mises a jour en place, pour que les sections depliees et les clics survivent au rafraichissement.
import { STATUS_LABEL } from "./tactics.js";
import { shortName } from "./scene.js";
import { POSTURES } from "./maneuvers.js";
import { DRONE } from "./drones.js";
import { fireSize } from "./suppression.js";

export const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]));
const srcShort = (s) => esc(String(s).split(/, https?:/)[0].slice(0, 110));
const BADGE = { "alerté": "al", "en route": "en", "sur place": "sur" };
const ORDER = { "sur place": 0, "en route": 1, "alerté": 2 };
const HORIZONS = [["30", "+30 min"], ["60", "+1 h"], ["120", "+2 h"], ["240", "+4 h"]];

// libelles courts pour tenir sur une ligne ; le libelle complet reste en infobulle
const SHORT = { auto: "Auto", directe: "Directe", flanc: "Flanc", appui: "Appui", repli: "Repli" };
const DRONE_BADGE = { "patrouille": "dr-pat", "vers le feu": "dr-feu", "observation": "dr-obs", "retour": "dr-ret", "recharge": "" };

export const isIdle = (u) => u.status === "caserne" || u.status === "patrouille";

/** Etat court d'un feu, pour la carte incident et le repere sur la maquette. */
export function fireStatus(inc, t) {
  if (inc.detectedAt === null) return `Non détecté · ${Math.floor((t - inc.t0) / 60)} min`;
  const f = inc.fight;
  if (f?.extinguishedAt != null) return "Éteint";
  if (f?.containedAt != null) return "Maîtrisé";
  return f?.progress > 0 ? `Maîtrise ${Math.floor(f.progress * 100)} %` : "Détecté";
}

const set = (el, html) => { if (el.dataset.h !== html) { el.dataset.h = html; el.innerHTML = html; } };

/** fleet, command et selectDrone sont facultatifs : sans eux, les blocs correspondants restent vides ou masques. */
export function createPanels({ sim, doctrine, view, fleet, command, selectDrone, openBriefing }) {
  const $ = (id) => document.getElementById(id);
  const cards = new Map(), fires = new Map(), rows = new Map();
  const postureLabel = (id) => POSTURES.find((p) => p.id === id)?.label ?? id;

  // Hauteurs reelles du bandeau et du dock : le texte de securite peut passer sur plusieurs lignes.
  const root = document.documentElement.style;
  const measure = new ResizeObserver(() => {
    const ban = `${$("banner").offsetHeight}px`, moved = root.getPropertyValue("--ban") !== ban;
    root.setProperty("--ban", ban);
    if ($("dock").offsetHeight) root.setProperty("--dockH", `${$("dock").offsetHeight}px`);   // 0 : masqué en mode Couverture
    if (moved) dispatchEvent(new Event("resize"));
  });
  measure.observe($("banner")); measure.observe($("dock"));
  // le bouton « Réglages » (ecrans etroits) est pilote par main.js : on ne fait que refleter son etat
  $("toggleLeft").addEventListener("click", () => queueMicrotask(() => $("toggleLeft").setAttribute("aria-expanded", $("left").classList.contains("show"))));

  const tactics = (u) => {
    if (!doctrine.loaded) return `<div class="s">Doctrine non chargée : pas de consigne.</div>`;
    const t = sim.tacticsFor(u), g = t.ground, c = t.context;
    const ctx = `Contexte calculé : vent ${c?.vent ?? "?"}, feu ${c?.taille_feu ?? "?"}, accès ${c?.acces ?? "?"}` +
      (g ? `, combustible classe ${g.fuel}, pente ${g.slopePct.toFixed(0)} %` : "") + ` (seuils hypothétiques).`;
    const rules = t.applicable.map((r) => `<div class="rule ${r.statut === "interprete" ? "interp" : ""}"><div><b>${esc(r.id)}</b> ${esc(r.titre)}
      <span class="badge st-${r.statut === "interprete" ? "int" : "pub"}">${STATUS_LABEL[r.statut]}</span></div>
      <div>${esc(r.consigne)}</div>${r.securite ? `<div class="s">Sécurité : ${esc(r.securite)}</div>` : ""}
      ${r.caveat ? `<div class="s warn">Attention : ${esc(r.caveat)}</div>` : ""}
      <div class="s">Source ${esc(r.id)} : ${srcShort(r.source)}</div></div>`).join("");
    return `<div class="s">${esc(ctx)}</div>${rules || `<div class="s">Aucune règle applicable avec certitude.</div>`}
      <div class="s">${t.unknown} règle(s) non évaluable(s) (enjeux ou délai des renforts inconnus) : non affichées. Proposition de doctrine, pas un ordre : décision du COS.</div>`;
  };

  const makeFire = (id) => {
    const el = document.createElement("div"); el.className = "incident";
    el.innerHTML = `<header><h3></h3><span class="when"></span></header>
      <div class="fight"><div class="row"><b></b><button type="button">Recommandation</button></div><div class="prog"><i></i></div></div>
      <div class="s"></div><div></div>
      <div class="posture" hidden><div class="seg" role="group" aria-label="Posture tactique du feu n°${id}"></div>
      <p class="reason" tabindex="0"></p></div>`;
    el.querySelector("h3").textContent = `Feu n°${id}`;
    el.querySelector(".fight button").onclick = () => openBriefing?.(id);
    const seg = el.querySelector(".seg");
    for (const p of [{ id: "auto", label: "Choix automatique", description: "selon la doctrine" }, ...POSTURES]) {
      const btn = document.createElement("button");
      btn.type = "button"; btn.dataset.posture = p.id; btn.textContent = SHORT[p.id] ?? p.label;
      btn.dataset.title = `${p.label} : ${p.description}`;
      btn.setAttribute("aria-label", p.label);
      btn.onclick = () => {
        el.dataset.refused = command?.setPosture(id, p.id) === false ? p.id : "";
        render();
      };
      seg.appendChild(btn);
    }
    return el;
  };

  const updateFire = (el, i, rank, st) => {
    const a = i.spread?.areas_ha, max = a ? Math.max(1, ...Object.values(a)) : 1;
    const hz = a ? HORIZONS.filter(([k]) => a[k] != null) : [];
    const [, fight, wind, forecast] = el.children;
    const unseen = i.detectedAt === null, held = i.fight?.containedAt != null;
    const ha = i.spread ? fireSize(i.spread, (sim.t - i.t0) / 60).areaHa : null;
    const state = `${fireStatus(i, sim.t)}${ha == null ? "" : ` · ${Math.round(ha)} ha`}`;
    const head = fight.querySelector("b");
    if (head.textContent !== state) head.textContent = state;
    fight.classList.toggle("lost", unseen);
    fight.title = unseen ? "Ni vu ni accessible par la couverture pour l'instant (hypothèse)." : "Extinction simulée : cadences hypothétiques.";
    fight.querySelector("button").hidden = unseen;
    fight.querySelector(".prog").hidden = unseen;
    fight.querySelector(".prog i").style.width = `${Math.round((i.fight?.progress ?? 0) * 100)}%`;
    forecast.hidden = unseen || held;
    el.querySelector(".when").textContent = `il y a ${Math.floor((sim.t - i.t0) / 60)} min`;
    wind.textContent = `Vent ${i.params.wind_kmh} km/h, cap ${i.params.wind_dir_deg}°`;
    // le dernier feu a droit au graphique, les precedents tiennent sur une ligne
    set(forecast, !a ? `<div class="s warn">Pas de prévision : serveur de propagation indisponible.</div>`
      : rank ? `<div class="s mono">${hz.map(([k, label]) => `${label} : ${Math.round(a[k])} ha`).join(" · ")}</div>`
      : `<div class="bars">${hz.map(([k, label]) =>
        `<div><div class="col-h"><i style="height:${Math.max(4, Math.sqrt(a[k] / max) * 100)}%"></i></div><b>${Math.round(a[k])} ha</b><small>${label}</small></div>`).join("")}</div>
        <div class="s">Surface prévue par le modèle (non calibré).</div>`);
    const box = el.querySelector(".posture");
    box.hidden = !st || unseen || held;
    if (box.hidden) return;
    for (const btn of box.querySelectorAll("button")) {
      const p = btn.dataset.posture, on = st.chosen === p, no = p !== "auto" && st.allowed?.[p] === false;
      btn.classList.toggle("on", on);
      btn.classList.toggle("eff", st.chosen === "auto" && st.posture === p);
      btn.setAttribute("aria-pressed", on);
      btn.disabled = no;
      btn.title = no ? `${btn.dataset.title} (refusée par la doctrine dans ces conditions)` : btn.dataset.title;
    }
    const refused = el.dataset.refused ? `Posture « ${postureLabel(el.dataset.refused)} » refusée. ` : "";
    const text = `${refused}${st.chosen === "auto" ? "Auto : " : ""}${postureLabel(st.posture)}. ${st.reason ?? ""} (positions et effet sur le feu hypothétiques)`;
    const reason = box.querySelector(".reason");
    if (reason.textContent !== text) reason.textContent = text;
  };

  const incidents = (states) => {
    const box = $("incidents");
    const ids = new Set(sim.incidents.map((i) => i.id));
    for (const [id, el] of fires) if (!ids.has(id)) { el.remove(); fires.delete(id); }
    [...sim.incidents].reverse().forEach((i, rank) => {
      let el = fires.get(i.id);
      if (!el) { el = makeFire(i.id); fires.set(i.id, el); }
      if (box.children[rank] !== el) box.insertBefore(el, box.children[rank] ?? null);
      updateFire(el, i, rank, states.get(i.id));
    });
  };

  const makeCard = (u) => {
    const el = document.createElement("article"); el.className = "unit";
    el.innerHTML = `<div class="h"><b></b><span class="badge"></span><span class="eta"></span><button type="button">Voir</button></div>
      <div class="meta"></div><div class="role"></div><div class="prog"><i></i></div>
      <details><summary>Détail et consignes</summary><div class="s"></div><div class="s"></div><div></div></details>`;
    el.querySelector("b").textContent = u.id;
    el.querySelector("button").setAttribute("aria-label", `Voir ${u.id} sur la maquette`);
    el.querySelector("button").onclick = () => view.focus(u.x, u.y);
    return el;
  };

  const updateCard = (el, u, st) => {
    const post = u.status === "sur place" ? st?.posts?.find((p) => p.unitId === u.id) : null;
    el.querySelector(".role").textContent = post ? `Rôle : ${post.role}` : "";
    const badge = el.querySelector(".h .badge");
    badge.className = `badge ${BADGE[u.status] || ""}`; badge.textContent = u.status;
    const where = el.querySelector(".meta"), num = el.querySelector(".eta");
    where.textContent = `${shortName(u.stationName)} → feu n°${u.incidentId}`;
    const left = u.route ? Math.max(0, u.departAt + u.route.total - sim.t) : 0;
    num.textContent = u.status === "alerté" ? `départ ${Math.ceil(Math.max(0, u.departAt - sim.t) / 60)} min`
      : u.status === "en route" ? `${u.speedKmh.toFixed(0)} km/h · ${Math.ceil(left / 60)} min` : "arrivé";
    const done = u.status === "sur place" ? 1 : u.status === "en route" && u.route.total ? 1 - left / u.route.total : 0;
    el.querySelector(".prog i").style.width = `${(done * 100).toFixed(1)}%`;
    const details = el.querySelector("details");
    if (!details.open) return;
    const [instruction, gps, rules] = details.querySelectorAll(":scope > div");
    instruction.textContent = u.instruction;
    gps.textContent = `GPS ${u.gps.lat.toFixed(5)}, ${u.gps.lon.toFixed(5)} · ${u.speedKmh.toFixed(0)} km/h`;
    set(rules, u.status === "sur place" ? tactics(u) : "");
  };

  // ---- onglets ----
  const tabs = [$("tabUnits"), $("tabDrones")];
  const showTab = (tab) => tabs.forEach((t) => {
    const on = t === tab;
    t.setAttribute("aria-selected", on); t.tabIndex = on ? 0 : -1;
    $(t.getAttribute("aria-controls")).hidden = !on;
  });
  tabs.forEach((t, k) => {
    t.onclick = () => showTab(t);
    t.onkeydown = (e) => {
      if (e.key !== "ArrowLeft" && e.key !== "ArrowRight") return;
      const next = tabs[1 - k]; showTab(next); next.focus();
    };
  });
  if (DRONE) {
    $("droneNote").textContent = `Drones hypothétiques (non sourcés) : ${DRONE.count} appareils, ${DRONE.speedKmh} km/h, ${DRONE.enduranceMin} min d'autonomie. Observation seule, sans effet sur le feu.`;
  }

  // ---- vue drone : ouverte seulement quand l'utilisateur choisit un drone ----
  let picked = null, shown = null;
  const syncFeed = () => {
    const list = fleet?.drones ?? [];
    if (!sim.incidents.length) picked = null;   // la colonne de droite est masquée sans feu
    const d = picked ? list.find((x) => x.id === picked) : null;
    const id = d?.id ?? null;
    $("feedBox").hidden = !d;
    if (d) $("feedTitle").textContent = `${d.id} · ${d.incidentId != null ? `feu n°${d.incidentId}` : d.status}`;
    if (id !== shown) { shown = id; selectDrone?.(id); }
  };
  $("feedClose").onclick = () => { picked = null; render(); };

  const makeRow = (id) => {
    const el = document.createElement("button"); el.type = "button"; el.className = "drone";
    el.innerHTML = `<b></b><span class="badge"></span><span class="batt"><i></i></span><span class="pct"></span><span class="meta"></span>`;
    el.querySelector("b").textContent = id;
    el.title = `Afficher la vue de ${id}`;
    el.onclick = () => { picked = id; render(); };
    return el;
  };

  const drones = () => {
    const list = fleet?.drones ?? [], box = $("drones");
    if (!list.length) {
      rows.clear(); picked = null; syncFeed(); $("droneCount").hidden = true;
      set(box, `<div class="s">Aucun drone dans ce scénario.</div>`); return;
    }
    if (box.dataset.h) { box.innerHTML = ""; delete box.dataset.h; }
    syncFeed();
    for (const d of list) {
      let el = rows.get(d.id);
      if (!el) { el = makeRow(d.id); rows.set(d.id, el); box.appendChild(el); }
      const badge = el.querySelector(".badge"), pct = Math.round(Math.max(0, Math.min(1, d.battery)) * 100);
      badge.className = `badge ${DRONE_BADGE[d.status] ?? ""}`; badge.textContent = d.status;
      el.querySelector(".batt").classList.toggle("low", pct < 25);
      el.querySelector(".batt i").style.width = `${pct}%`;
      el.querySelector(".pct").textContent = `${pct}%`;
      el.querySelector(".meta").textContent = d.incidentId != null ? `Suit le feu n°${d.incidentId}` : `Base : ${shortName(d.base?.name ?? "inconnue")}`;
      el.setAttribute("aria-pressed", d.id === shown);
    }
    const watching = list.filter((d) => d.status === "observation").length;
    $("droneCount").hidden = !watching;
    $("droneCount").textContent = watching;
    $("droneCount").title = `${watching} drone(s) en observation`;
  };

  function render() {
    const states = new Map(sim.incidents.map((i) => [i.id, command?.state(i.id) ?? null]));
    incidents(states);
    drones();
    const act = sim.units.filter((u) => !isIdle(u)).sort((a, b) => ORDER[a.status] - ORDER[b.status]);
    const box = $("units"), ids = new Set(act.map((u) => u.id));
    for (const [id, el] of cards) if (!ids.has(id)) { el.remove(); cards.delete(id); }
    act.forEach((u, k) => {
      let el = cards.get(u.id);
      if (!el) { el = makeCard(u); cards.set(u.id, el); }
      if (box.children[k] !== el) box.insertBefore(el, box.children[k] ?? null);
      updateCard(el, u, states.get(u.incidentId));
    });
    const tally = Object.keys(ORDER).map((s) => [s, act.filter((u) => u.status === s).length]).filter(([, n]) => n);
    $("tally").hidden = !tally.length;
    set($("tally"), tally.map(([s, n]) => `<span class="badge ${BADGE[s]}">${n} ${s}</span>`).join(""));
    const patrols = sim.units.filter((u) => u.status === "patrouille").length;
    $("idle").textContent = `${act.length ? "" : "Aucune alerte en cours. "}${sim.units.length - act.length - patrols} moyens disponibles en caserne${patrols ? `, ${patrols} en patrouille` : ""}.`;
    $("nFires").textContent = sim.incidents.length;
    $("nUnits").textContent = `${act.length} / ${sim.units.length}`;
    $("focus").disabled = !sim.incidents.length;
    // la colonne de droite n'existe qu'avec un feu ; la maquette est alors recadrée (téléphone)
    if (document.body.classList.contains("has-fire") !== !!sim.incidents.length) {
      document.body.classList.toggle("has-fire", !!sim.incidents.length);
      dispatchEvent(new Event("resize"));
    }
  }
  return render;
}
