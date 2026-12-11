// Briefing d'alerte : à la détection, la maquette passe en noir et blanc et un panneau présente
// la stratégie recommandée, les moyens envoyés et la comparaison des deux scénarios.
import "./briefing.css";

// Délais repris de DETECTION (hypothèses) ; data.note permet de remplacer le texte.
const NOTE = "Hypothèses non calibrées : alerte 2 min après la détection, appel du public à 120 min, "
  + "rythmes d'extinction inventés. Pas pour une décision opérationnelle.";
const WHY_NOT = { directe: "vent fort ou feu déjà trop étendu" };

const number = new Intl.NumberFormat("fr-FR", { maximumFractionDigits: 1 });
const known = (v) => v !== null && v !== undefined && Number.isFinite(v);

function duration(min) {
  const m = Math.round(min);
  return m < 60 ? `${m} min` : `${Math.floor(m / 60)} h ${String(m % 60).padStart(2, "0")}`;
}
function hectares(ha) {
  if (!known(ha)) return "—";
  if (ha > 0 && ha < 0.1) return "< 0,1 ha";
  return `${number.format(ha < 10 ? ha : Math.round(ha))} ha`;
}

const ROWS = [
  { label: "Détecté", text: (r) => (known(r.detectMin) ? duration(r.detectMin) : "—") },
  { label: "Premiers secours", text: (r) => (known(r.arriveMin) ? duration(r.arriveMin) : "—") },
  { label: "Maîtrisé", text: (r) => (known(r.containMin) ? duration(r.containMin) : "non maîtrisé") },
  { label: "Surface brûlée", text: (r) => hectares(r.areaHa) },
];

function el(tag, className, text) {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text !== undefined) node.textContent = text;
  return node;
}

export function createBriefing({ onResume, onPosture } = {}) {
  const root = el("aside", "brief");
  root.hidden = true;
  root.setAttribute("role", "dialog");
  root.setAttribute("aria-labelledby", "briefTitle");

  const head = el("header", "brief-head");
  const kicker = el("p", "brief-kicker", "Alerte · simulation en pause");
  const title = el("h2", "brief-title");
  title.id = "briefTitle";
  const when = el("p", "brief-when");
  const size = el("p", "brief-size");
  head.append(kicker, title, when, size);

  const body = el("div", "brief-body");
  const section = (name) => {
    const s = el("section", "brief-section");
    const h = el("h3", "", name);
    s.append(h);
    body.append(s);
    return [s, h];
  };

  const [strategy, strategyHead] = section("Stratégie recommandée");
  const posture = el("p", "brief-posture");
  const reason = el("p", "brief-reason");
  const options = el("div", "brief-options");
  strategy.append(posture, reason, options);

  const [means] = section("Moyens envoyés");
  const units = el("ul", "brief-units");
  means.append(units);

  const [versus] = section("Comparaison, depuis le départ du feu");
  const table = el("table", "brief-table");
  const headRow = table.createTHead().insertRow();
  headRow.append(el("td"));
  const columns = { sans: el("th", "", "Aujourd'hui"), avec: el("th", "", "Avec notre solution") };
  for (const th of Object.values(columns)) { th.scope = "col"; headRow.append(th); }
  const tbody = table.createTBody();
  const cells = ROWS.map((row) => {
    const tr = tbody.insertRow();
    const th = el("th", "", row.label);
    th.scope = "row";
    const pair = { sans: el("td"), avec: el("td") };
    tr.append(th, pair.sans, pair.avec);
    return pair;
  });
  versus.append(table);

  const foot = el("footer", "brief-foot");
  const resume = el("button", "brief-resume", "Reprendre");
  resume.type = "button";
  resume.addEventListener("click", () => onResume?.());
  const note = el("p", "brief-note");
  foot.append(resume, note);

  root.append(head, body, foot);
  // Les touches tapées dans le panneau ne pilotent ni la caméra ni la simulation.
  root.addEventListener("keydown", (e) => { if (e.key !== "Escape" && e.key !== "Tab") e.stopPropagation(); });
  document.body.append(root);

  let optionsKey = "";
  function renderOptions(list, currentId) {
    const others = list.filter((o) => o.id !== currentId);
    const key = JSON.stringify(others.map((o) => [o.id, o.label, o.allowed, o.why]));
    if (key === optionsKey) return;
    optionsKey = key;
    const focused = options.contains(document.activeElement);
    options.replaceChildren();
    for (const o of others) {
      const b = el("button", "brief-option", o.label);
      b.type = "button";
      b.title = o.description ?? "";
      b.disabled = !o.allowed;
      if (!o.allowed) b.append(el("small", "", `Exclue : ${o.why ?? WHY_NOT[o.id] ?? "conditions non réunies"}`));
      b.addEventListener("click", () => onPosture?.(o.id));
      options.append(b);
    }
    if (focused) resume.focus({ preventScroll: true });
  }

  function update(data) {
    if (!data) return;
    title.textContent = `Feu n°${data.incidentId} détecté`;
    when.textContent = [
      known(data.detectMin) ? `après ${duration(data.detectMin)}` : "",
      data.by ? `par ${data.by}` : "",
    ].filter(Boolean).join(" · ");
    const wind = known(data.windKmh) ? ` · vent ${Math.round(data.windKmh)} km/h` : "";
    size.replaceChildren(el("b", "", hectares(data.areaHa)), ` à la détection${wind}`);

    const chosen = data.posture?.reason?.startsWith("Posture choisie");
    strategyHead.textContent = chosen ? "Stratégie choisie" : "Stratégie recommandée";
    posture.textContent = data.posture?.label ?? "—";
    reason.textContent = data.posture?.reason ?? "";
    renderOptions(data.options ?? [], data.posture?.id);

    const sent = data.units ?? [];
    units.replaceChildren(...sent.map((u) => {
      const li = el("li");
      li.append(el("b", "", u.id), el("span", "", u.from ?? ""),
        el("em", "", !known(u.etaMin) ? "—" : u.etaMin <= 0 ? "sur place" : `${duration(Math.max(1, u.etaMin))}`));
      return li;
    }));
    if (!sent.length) units.append(el("li", "brief-none", "Aucun moyen disponible"));

    for (const side of ["sans", "avec"]) {
      const result = data.compare?.[side];
      columns[side].classList.toggle("on", data.current === side);
      ROWS.forEach((row, i) => {
        const td = cells[i][side];
        td.textContent = result ? row.text(result) : data.compare ? "—" : "calcul…";
        td.classList.toggle("on", data.current === side);
        td.classList.toggle("pending", !data.compare);
      });
    }
    note.textContent = data.note ?? NOTE;
  }

  // La maquette change de hauteur sur téléphone : le rendu 3D se recale sur « resize ».
  function setAlert(on) {
    root.hidden = !on;
    document.body.classList.toggle("alerte", on);
    dispatchEvent(new Event("resize"));
  }

  return {
    show(data) {
      optionsKey = "";
      options.replaceChildren();
      update(data);
      setAlert(true);
      body.scrollTop = 0;
      resume.focus({ preventScroll: true });
    },
    update,
    hide() {
      if (!root.hidden) setAlert(false);
    },
  };
}
