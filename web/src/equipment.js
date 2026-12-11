// Moyens : jeu de secours code en dur (FALLBACK_TYPES) + donnees chargees depuis /data/equipment.json.
// Les vitesses ne sont sourcees nulle part (recherche : toutes null) : ce sont des HYPOTHESES DE TRAVAIL
// et chaque champ concerne est declare `assumed`.
import RULES from "./dispatch_rules.json" with { type: "json" };

const CCF_KMH = RULES.ccf_speed_kmh;
export const FALLBACK_TYPES = {
  CCF:  { label: "Camion-citerne feux de forêt", color: 0xe5383b, kmhRoute: CCF_KMH.route, kmhPiste: CCF_KMH.piste, crew: 4 },
  VSAV: { label: "Véhicule de secours à personne", color: 0xf1f1f1, kmhRoute: 70, kmhPiste: 0, crew: 3 },
  VLHR: { label: "Véhicule léger hors route (commandement)", color: 0xf4a261, kmhRoute: 65, kmhPiste: 35, crew: 2 },
};
const SPEED_FIELDS = ["kmhRoute", "kmhPiste"];

export const EQUIPMENT = {
  verified: false,
  source: "repli codé en dur",
  note: "Jeu standard documenté, non vérifié : vitesses et rôles sont des hypothèses.",
  // champs hypothetiques (par type) : toujours vitesses ; effectif si non source
  assumed: Object.fromEntries(Object.keys(FALLBACK_TYPES).map((k) => [k, [...SPEED_FIELDS, "crew"]])),
  vehicules: [],        // types de la recherche (CCFL, CCFM...) pour affichage
  sdis_2a: null,
  caveats: [],
  types: structuredClone(FALLBACK_TYPES),
};

/** Nombre de CCF selon la surface prevue a +60 min (dispatch_rules.json). */
export function ccfUnits(area60Ha) {
  const hit = RULES.ccf_units.thresholds.find((t) => area60Ha >= t.min_area60_ha);
  return hit ? hit.units : RULES.ccf_units.base;
}

export function speedMps(type, cls) {
  const t = EQUIPMENT.types[type];
  // routes secondaires : fraction de la vitesse sur route (dispatch_rules.json, hypothese non verifiee)
  const kmh = cls === "piste" ? t.kmhPiste : cls === "secondaire" ? t.kmhRoute * CCF_KMH.secondaire_factor : t.kmhRoute;
  return (kmh * 1000) / 3600;
}

/** Coherence du fichier brut equipment.json (recherche). */
export function validateEquipmentRaw(raw) {
  const errors = [], warnings = [];
  if (!raw || !Array.isArray(raw.vehicules)) return { errors: ["vehicules absent"], warnings };
  const seen = new Set();
  for (const v of raw.vehicules) {
    if (seen.has(v.id)) errors.push(`${v.id} : identifiant en double`);
    seen.add(v.id);
    for (const k of ["equipage", "eau_l", "vitesse_route_kmh", "vitesse_piste_kmh", "pente_max_pct"]) {
      if (v[k] != null && !(typeof v[k] === "number" && v[k] >= 0)) errors.push(`${v.id} : ${k} invalide (${v[k]})`);
    }
    if (v.pente_max_pct > 100) errors.push(`${v.id} : pente > 100 %`);
    if (v.vitesse_route_kmh != null && v.vitesse_piste_kmh != null && v.vitesse_piste_kmh > v.vitesse_route_kmh) errors.push(`${v.id} : vitesse piste > route`);
    if (v.statut === "publie" && v.source === "aucune") errors.push(`${v.id} : publié sans source`);
    if (v.vitesse_route_kmh == null) warnings.push(`${v.id} : vitesse route null (hypothèse de travail utilisée)`);
    if (v.id === "VSAV" && v.eau_l == null) warnings.push("VSAV : eau_l null (0 attendu, à confirmer)");
  }
  const s = raw.sdis_2a;
  if (s && s.effectif_total != null && !(Number.isInteger(s.effectif_total) && s.effectif_total > 0)) errors.push("sdis_2a.effectif_total invalide");
  if (s?.statut === "publie") warnings.push("sdis_2a : statut « publié » discutable (effectif fragile, copie tierce)");
  return { errors, warnings };
}

const EQUIPMENT_CAVEATS = [
  "Aucune vitesse de véhicule sourcée : toutes les vitesses de la simulation sont des hypothèses de travail.",
  "Types de la recherche (CCFL, CCFM, CCFS, CCGC, VLHR, VSAV) : 0 publié, 1 estimé, 5 non vérifiés.",
  "Casernes et flotte du SDIS 2A non trouvées ; effectif total fragile (chiffres variables selon les années).",
];

/** Fabrique le equipment.json d'execution : types de simulation (vitesses `assumed`) + vehicules de la recherche. */
export function buildRuntimeEquipment(raw) {
  const types = {};
  for (const [k, t] of Object.entries(FALLBACK_TYPES)) {
    types[k] = { ...t, assumed: [...SPEED_FIELDS, "crew"] };
  }
  // equipage CCF : repris de la recherche (CCFM/CCFS = 4, statut non verifie/estime) donc toujours marque assume
  return {
    version: raw.version ?? 1,
    note: EQUIPMENT.note,
    caveats: EQUIPMENT_CAVEATS,
    types,
    vehicules: raw.vehicules.map((v) => ({
      id: v.id, nom: v.nom, equipage: v.equipage, eau_l: v.eau_l, praticable_pistes: v.praticable_pistes,
      pente_max_pct: v.pente_max_pct, vitesses_kmh: { route: v.vitesse_route_kmh, piste: v.vitesse_piste_kmh },
      vitesses_statut: "assumed", source: v.source, statut: v.statut,
    })),
    sdis_2a: raw.sdis_2a ?? null,
  };
}

export function isRuntimeEquipment(d) {
  return !!d && d.types && typeof d.types === "object" && Array.isArray(d.vehicules) &&
    Object.values(d.types).every((t) => typeof t.kmhRoute === "number" && typeof t.kmhPiste === "number" && typeof t.crew === "number");
}

/** Applique un equipment.json d'execution. Les types inconnus du monde sont ignores ; le repli reste en cas d'echec. */
export function applyEquipmentData(data, target = EQUIPMENT) {
  if (!isRuntimeEquipment(data)) return false;
  for (const [k, t] of Object.entries(data.types)) {
    const base = target.types[k];
    if (!base) continue;
    for (const f of [...SPEED_FIELDS, "crew"]) if (Number.isFinite(t[f]) && t[f] >= 0) base[f] = t[f];
    target.assumed[k] = Array.isArray(t.assumed) ? [...t.assumed] : [...SPEED_FIELDS, "crew"];
  }
  target.vehicules = data.vehicules;
  target.sdis_2a = data.sdis_2a ?? null;
  target.caveats = data.caveats ?? [];
  target.source = "data/equipment.json";
  return true;
}
