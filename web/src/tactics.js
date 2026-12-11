// Doctrine : chargement, validation et appariement des regles tactiques (fonctions pures, sans DOM).
// Les regles viennent de la recherche d'Ahmed (tactics.json). Elles sont des DONNEES, pas des ordres :
// - "publie" = tire d'un document secondaire (SDIS 42, ODO Ain, ECASC...), pas du SDIS 2A ;
// - "interprete" = deduction de l'auteur, JAMAIS officielle.
// Une regle n'est affichee comme applicable que si TOUTES ses conditions contraignantes sont evaluables
// et satisfaites. Condition non evaluable => regle non affichee.

export const DIMENSIONS = {
  taille_feu: ["naissant", "petit", "moyen", "grand"],
  vent: ["faible", "modere", "fort"],
  acces: ["route", "piste", "difficile"],
  enjeux: ["aucun", "habitations", "infrastructures"],
  renforts_delai_min: ["moins_de_15", "15_a_30", "plus_de_30"],
};
export const STATUTS = ["publie", "interprete", "non verifie"];
export const ACTIONS = ["attaquer", "surveiller", "tenir", "proteger", "couper", "contre_feu", "replier"];

// Seuils de classement : HYPOTHESES DE TRAVAIL, absentes de la recherche, non sourcees.
export const THRESHOLDS = {
  assumed: true,
  note: "Seuils de classement hypothétiques (non sourcés) : à faire valider par un officier FDF.",
  vent_kmh: { faible_max: 15, modere_max: 30 },        // faible < 15 <= modere < 30 <= fort
  taille_ha: { naissant_max: 1, petit_max: 10, moyen_max: 100 }, // sur la prevision du modele (non calibre)
};

// Regles ecartees du runtime. Rien n'est supprime en silence : la raison est conservee.
export const EXCLUSION_REASONS = {
  T07: "Contredit T06 (tête du feu par vent fort) ; consigne jugée douteuse à la relecture croisée.",
  T17: "Consigne douteuse : forestage sans ordre du COS et personnel en avant du feu (contredit T02/T06).",
  T23: "Consigne douteuse : critère végétation absent des conditions, contredit T04/T07/T15.",
  T25: "Consigne douteuse et potentiellement dangereuse (« abritez-vous derrière l'engin » ambigu).",
};
// Avertissements conserves sur des regles gardees.
export const RULE_CAVEATS = {
  T18: "Numéro d'article de la loi 2023-580 non vérifié (lien Légifrance en 403).",
  T10: "T10, T11 et T12 peuvent se déclencher ensemble : aucun ordre de priorité n'est défini.",
  T11: "T10, T11 et T12 peuvent se déclencher ensemble : aucun ordre de priorité n'est défini.",
  T12: "T10, T11 et T12 peuvent se déclencher ensemble : aucun ordre de priorité n'est défini.",
};

/** Controle de schema et de coherence du fichier brut tactics.json. Retourne { errors, warnings }. */
export function validateTacticsRaw(raw) {
  const errors = [], warnings = [];
  if (!raw || !Array.isArray(raw.regles)) return { errors: ["regles absent ou non tableau"], warnings };
  const seen = new Set();
  for (const r of raw.regles) {
    const id = r?.id ?? "?";
    if (!/^T\d{2}$/.test(id)) errors.push(`${id} : identifiant invalide`);
    if (seen.has(id)) errors.push(`${id} : identifiant en double`);
    seen.add(id);
    for (const k of ["titre", "action", "consigne", "justification", "source", "statut"]) {
      if (typeof r[k] !== "string" || !r[k].trim()) errors.push(`${id} : champ ${k} manquant`);
    }
    if (!STATUTS.includes(r.statut)) errors.push(`${id} : statut inconnu « ${r.statut} »`);
    if (!ACTIONS.includes(r.action)) errors.push(`${id} : action inconnue « ${r.action} »`);
    for (const [dim, vals] of Object.entries(DIMENSIONS)) {
      const c = r.conditions?.[dim];
      if (!Array.isArray(c) || !c.length) { errors.push(`${id} : condition ${dim} manquante ou vide`); continue; }
      for (const v of c) if (!vals.includes(v)) errors.push(`${id} : valeur ${dim}=${v} hors vocabulaire`);
      if (new Set(c).size !== c.length) errors.push(`${id} : doublons dans ${dim}`);
    }
    if (r.source === "aucune" && r.statut === "publie") errors.push(`${id} : statut publié sans source`);
    if (r.source === "aucune" && r.statut !== "non verifie") warnings.push(`${id} : sans source mais statut ${r.statut}`);
    if (typeof r.securite !== "string" || !r.securite.trim()) warnings.push(`${id} : champ sécurité vide`);
  }
  for (const id of Object.keys(EXCLUSION_REASONS)) if (!seen.has(id)) warnings.push(`${id} : exclusion déclarée mais règle absente`);
  return { errors, warnings };
}

/** Raison d'exclusion d'une regle du runtime, ou null si elle peut etre affichee. */
export function exclusionReason(r) {
  if (r.source === "aucune" || r.statut === "non verifie") return "Aucune source (statut non vérifié) : ne pas afficher comme consigne.";
  if (r.dangereux === true || r.dangerous === true) return "Marquée dangereuse.";
  return EXCLUSION_REASONS[r.id] ?? null;
}

/** Fabrique le tactics.json d'execution : regles affichables + liste `excluded` avec motif. */
export function buildRuntimeTactics(raw) {
  const rules = [], excluded = [];
  for (const r of raw.regles) {
    const why = exclusionReason(r);
    if (why) { excluded.push({ id: r.id, titre: r.titre, statut: r.statut, source: r.source, reason: why }); continue; }
    const out = { ...r };
    if (RULE_CAVEATS[r.id]) out.caveat = RULE_CAVEATS[r.id];
    rules.push(out);
  }
  return {
    version: raw.version ?? 1,
    thresholds: THRESHOLDS,
    caveats: DOCTRINE_CAVEATS,
    rules, excluded,
  };
}

export const DOCTRINE_CAVEATS = [
  "Règles « publié » : tirées de documents secondaires (SDIS 42, ODO Ain, ECASC Valabre, DGSCGC) ; le guide national n'a pas pu être lu.",
  "Aucun ordre d'opérations du SDIS 2A n'a été trouvé : à faire valider par un officier FDF du SDIS 2A.",
  "Règles « interprété » : déductions de l'auteur, non officielles.",
  "Situations non couvertes : pente et relief, engin piégé, saute de vent, largages aériens, lignes HT, victimes, manque d'eau, nuit, perte radio.",
  "Seuils vent / taille de feu : hypothèses non sourcées. Prévision de surface du modèle non calibrée.",
];

/** Validation d'un fichier d'execution deja charge (utile au fetch). */
export function isRuntimeTactics(d) {
  return !!d && Array.isArray(d.rules) && Array.isArray(d.excluded) &&
    d.rules.every((r) => r && typeof r.id === "string" && r.conditions && typeof r.consigne === "string" && STATUTS.includes(r.statut));
}

// ---- classement de l'etat reel du scenario ----
export function windClass(kmh, th = THRESHOLDS) {
  if (!Number.isFinite(kmh)) return null;
  return kmh < th.vent_kmh.faible_max ? "faible" : kmh < th.vent_kmh.modere_max ? "modere" : "fort";
}
export function sizeClass(ha, th = THRESHOLDS) {
  if (!Number.isFinite(ha)) return null;
  const t = th.taille_ha;
  return ha < t.naissant_max ? "naissant" : ha < t.petit_max ? "petit" : ha < t.moyen_max ? "moyen" : "grand";
}
/** Surface prevue (ha) a l'instant `min` (minutes depuis le signalement), interpolation lineaire. null si pas de prevision. */
export function areaAt(spread, min) {
  const a = spread?.areas_ha;
  if (!a) return null;
  const pts = [[0, 0]];
  for (const k of Object.keys(a)) if (Number.isFinite(+k) && Number.isFinite(a[k])) pts.push([+k, a[k]]);
  pts.sort((p, q) => p[0] - q[0]);
  if (pts.length < 2) return null;
  if (min >= pts.at(-1)[0]) return pts.at(-1)[1];
  for (let i = 1; i < pts.length; i++) {
    if (min <= pts[i][0]) { const [x0, y0] = pts[i - 1], [x1, y1] = pts[i]; return y0 + ((y1 - y0) * (min - x0)) / (x1 - x0); }
  }
  return null;
}
/** Acces = classe du dernier troncon parcouru par l'unite ("route" | "piste"), sinon null. "secondaire" -> route. */
export function accessClass(cls) {
  if (cls === "piste") return "piste";
  if (cls === "route" || cls === "secondaire" || cls === "primaire") return "route";
  return null;
}

/**
 * Contexte calcule : { taille_feu, vent, acces, enjeux, renforts_delai_min } avec null = inconnu.
 * enjeux et renforts ne sont pas calculables dans la simulation actuelle : toujours null.
 */
export function buildContext({ windKmh, spread, elapsedMin, accessCls }, th = THRESHOLDS) {
  return {
    taille_feu: sizeClass(areaAt(spread, elapsedMin), th),
    vent: windClass(windKmh, th),
    acces: accessClass(accessCls),
    enjeux: null,
    renforts_delai_min: null,
  };
}

/** "yes" | "no" | "unknown" pour une regle. Dimension non contraignante (toutes valeurs listees) => ignoree. */
export function evaluateRule(rule, ctx) {
  let unknown = false;
  for (const [dim, vals] of Object.entries(DIMENSIONS)) {
    const allowed = rule.conditions[dim];
    if (allowed.length >= vals.length) continue;
    const v = ctx?.[dim];
    if (v == null) { unknown = true; continue; }
    if (!allowed.includes(v)) return "no";
  }
  return unknown ? "unknown" : "yes";
}

/** Regles applicables (conditions toutes evaluees et satisfaites) + nombre de regles non evaluables. */
export function matchRules(rules, ctx) {
  const applicable = [];
  let unknown = 0;
  for (const r of rules) {
    const e = evaluateRule(r, ctx);
    if (e === "yes") applicable.push(r); else if (e === "unknown") unknown++;
  }
  return { applicable, unknown };
}

export const STATUS_LABEL = {
  publie: "Publié (source secondaire)",
  interprete: "Interprété — non officiel",
  "non verifie": "Non vérifié",
};

// ---- chargement ----
export async function loadJson(fetchFn, url, check) {
  try {
    const r = await fetchFn(url);
    if (!r.ok) throw new Error(`HTTP ${r.status}`);
    const d = await r.json();
    if (check && !check(d)) throw new Error("schéma invalide");
    return { data: d, error: null };
  } catch (e) { return { data: null, error: String(e?.message ?? e) }; }
}

/** Charge la doctrine ; en cas d'echec : doctrine vide (aucune regle affichee), avec message. */
export async function loadDoctrine(fetchFn, url = "/data/tactics.json") {
  const { data, error } = await loadJson(fetchFn, url, isRuntimeTactics);
  if (data) return { loaded: true, error: null, ...data };
  return { loaded: false, error, thresholds: THRESHOLDS, caveats: DOCTRINE_CAVEATS, rules: [], excluded: [] };
}
