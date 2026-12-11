// Extinction simplifiee (pur, sans DOM) : chaque CCF sur place construit des metres de lisiere
// traitee ; la part de lisiere tenue freine d'autant la propagation (le feu a sa propre horloge, en
// retard sur la simulation) ; le feu est maitrise quand la ligne atteint le perimetre, puis noye.
// TOUTES les valeurs ci-dessous sont des HYPOTHESES non sourcees, non calibrees sur des feux reels.
// La ligne n'a pas de position (seule sa longueur compte) et le modele ignore l'eau, la pente et les aeriens.
import { THRESHOLDS } from "./tactics.js";

export const SUPPRESSION = {
  assumed: true,
  note: "Cadences de ligne, effets du vent et du combustible, noyage : hypothèses non sourcées.",
  // hypothese : metres de lisiere traitee par CCF sur place et par heure (vent faible)
  lineMPerCcfHour: { directe: 1100, flanc: 850, appui: 600, repli: 0 },
  directeMaxHa: THRESHOLDS.taille_ha.petit_max, // hypothese : au-dela, le feu n'est plus "petit"
  directeLargeFactor: 0.6,   // hypothese : rendement de l'attaque directe sur un feu non petit
  windCalmKmh: 10,           // hypothese : sans effet jusqu'a ce vent
  windHalvingKmh: 20,        // hypothese : cadence divisee par 2 a calme + 20 km/h, par 3 a + 40
  fuelFactor: [1, 1.2, 0.7, 1, 0.8], // hypothese : non combustible, herbe, maquis, feuillus, coniferes
  refreshMin: 5,             // periode de mise a jour de inc.spread pendant le freinage (affichage)
  perimeterSmoothing: 0.8,   // hypothese : correction du contour en escalier de la grille
  mopUpBaseMin: 8,           // hypothese : noyage, duree incompressible
  mopUpMinCcfPerHa: 3,       // hypothese : noyage, minutes x CCF par hectare brule
};

// arrival[] -> cellules brulees triees par heure d'arrivee, avec cumuls (le feu est relu a chaque pas).
const cache = new WeakMap();

function series(spread, fuel) {
  const arr = spread.arrival;
  const hit = cache.get(arr);
  if (hit && hit.fuel === fuel) return hit;
  const nx = spread.nx, cells = [];
  for (let i = 0; i < arr.length; i++) if (arr[i] >= 0) cells.push(i);
  cells.sort((a, b) => arr[a] - arr[b]);
  const times = [], edges = [], factors = [], burnt = new Set();
  let e = 0, f = 0;
  for (const i of cells) {
    const c = i % nx;
    let shared = 0;
    if (c > 0 && burnt.has(i - 1)) shared++;
    if (c < nx - 1 && burnt.has(i + 1)) shared++;
    if (burnt.has(i - nx)) shared++;
    if (burnt.has(i + nx)) shared++;
    burnt.add(i);
    e += 4 - 2 * shared;
    f += SUPPRESSION.fuelFactor[fuel?.[i]] ?? 1;
    times.push(arr[i]); edges.push(e); factors.push(f);
  }
  const out = { fuel, cells, times, edges, factors };
  cache.set(arr, out);
  return out;
}

/** Nombre de cellules atteintes a la minute donnee. */
function countAt(times, minutes) {
  let lo = 0, hi = times.length;
  while (lo < hi) {
    const mid = (lo + hi) >> 1;
    if (times[mid] <= minutes) lo = mid + 1; else hi = mid;
  }
  return lo;
}

function measure(spread, minutes, cellM, fuel) {
  const s = series(spread, fuel), n = countAt(s.times, minutes);
  if (!n) return { areaHa: 0, perimeterM: 0, fuelFactor: 1 };
  return {
    areaHa: (n * cellM * cellM) / 1e4,
    perimeterM: s.edges[n - 1] * cellM * SUPPRESSION.perimeterSmoothing,
    fuelFactor: s.factors[n - 1] / n,
  };
}

/** Surface et perimetre du feu a `minutes` apres l'allumage. */
export function fireSize(spread, minutes, cellM = 200) {
  if (!spread?.arrival) return { areaHa: 0, perimeterM: 0 };
  const { areaHa, perimeterM } = measure(spread, minutes, cellM, null);
  return { areaHa, perimeterM };
}

/** Metres de ligne par heure pour l'ensemble des CCF. */
function lineRate(nCCF, posture, areaHa, windKmh, fuelFactor) {
  let base = SUPPRESSION.lineMPerCcfHour[posture] ?? 0;
  if (posture === "directe" && areaHa > SUPPRESSION.directeMaxHa) base *= SUPPRESSION.directeLargeFactor;
  const wind = 1 / (1 + Math.max(0, windKmh - SUPPRESSION.windCalmKmh) / SUPPRESSION.windHalvingKmh);
  return nCCF * base * wind * fuelFactor;
}

/**
 * Copie de la prevision telle que le feu freine l'a reellement parcourue. Les cellules atteintes gardent
 * leur heure reelle ; les autres sont repoussees de `lagMin`, ou jamais atteintes si lagMin est null.
 * La prevision d'origine n'est jamais modifiee.
 */
function publish(forecast, s, fight, minutes, lagMin, cellM) {
  const arrival = forecast.arrival.slice(), cellHa = (cellM * cellM) / 1e4;
  const at = [...fight.times];
  for (let k = fight.times.length; k < s.cells.length; k++) {
    const a = lagMin === null ? -1 : Math.ceil(s.times[k] + lagMin);
    arrival[s.cells[k]] = a;
    if (a >= 0) at.push(a);
  }
  for (let k = 0; k < fight.times.length; k++) arrival[s.cells[k]] = fight.times[k];
  const out = { ...forecast, arrival };
  if (forecast.areas_ha) {
    // at est croissant
    out.areas_ha = Object.fromEntries(Object.entries(forecast.areas_ha).map(([key, v]) => {
      const reached = countAt(at, Number(key)) * cellHa;
      return [key, Number(key) > minutes || lagMin !== null ? Math.min(v, reached) : v];
    }));
  }
  return out;
}

/**
 * Avance la lutte d'un incident de `dt` secondes ; `t` = temps simule (s) en fin de pas.
 * Retourne "contained", "extinguished" (une seule fois chacun) ou null.
 * Sans prevision, le feu est assimile a une cellule. Le noyage ne depend pas de la posture.
 * inc.fight.mopUpS = duree de noyage restante (s) estimee avec les CCF presents.
 */
export function stepSuppression(inc, { nCCF = 0, posture = null, t, dt, world }) {
  const fight = (inc.fight ??= {
    builtM: 0, perimeterM: 0, progress: 0, containedAt: null, extinguishedAt: null, mopUpS: null, mopDone: 0,
    delayMin: 0, times: [], publishedAt: null, publishedDelay: 0,
  });
  if (fight.extinguishedAt !== null) return null;
  const minutes = (t - inc.t0) / 60;
  const cellM = world?.meta?.cell_m ?? 200;
  const fuel = world?.fuel ?? null;
  const single = { areaHa: (cellM * cellM) / 1e4, perimeterM: 4 * cellM * SUPPRESSION.perimeterSmoothing, fuelFactor: 1 };

  if (fight.containedAt === null) {
    const forecast = inc.forecast ?? inc.spread;
    const modeFor = (areaHa) => posture ?? (areaHa <= SUPPRESSION.directeMaxHa ? "directe" : "flanc");
    const sizeAt = (m) => (forecast?.arrival ? measure(forecast, m, cellM, fuel) : single);
    const rateFor = (size) => (nCCF > 0
      ? lineRate(nCCF, modeFor(size.areaHa), size.areaHa, inc.params?.wind_kmh ?? 0, size.fuelFactor) : 0);

    // freinage : la part de lisiere deja tenue (au pas precedent) retarde d'autant le feu
    const brake = rateFor(sizeAt(minutes - dt / 60 - fight.delayMin)) > 0 ? fight.progress : 0;
    fight.delayMin += (brake * dt) / 60;
    const fireMin = minutes - fight.delayMin;
    const size = sizeAt(fireMin);

    fight.perimeterM = size.perimeterM;
    fight.builtM += (rateFor(size) * dt) / 3600;
    fight.progress = size.perimeterM > 0 ? Math.min(1, fight.builtM / size.perimeterM) : 0;
    const contained = nCCF > 0 && size.perimeterM > 0 && fight.builtM >= size.perimeterM;

    if (forecast?.arrival) {
      const s = series(forecast, fuel);
      for (let k = fight.times.length; k < s.cells.length && s.times[k] <= fireMin; k++) {
        const real = Math.ceil(Math.min(minutes, s.times[k] + fight.delayMin));
        fight.times.push(Math.max(real, fight.times[k - 1] ?? 0));
      }
      const due = fight.delayMin > fight.publishedDelay
        && (fight.publishedAt === null || minutes - fight.publishedAt >= SUPPRESSION.refreshMin);
      if (contained || due) {
        inc.forecast = forecast;
        inc.spread = publish(forecast, s, fight, minutes,
          contained ? null : fight.delayMin + brake * SUPPRESSION.refreshMin, cellM);
        fight.publishedAt = minutes;
        fight.publishedDelay = fight.delayMin;
      }
    }
    if (!contained) return null;
    fight.containedAt = t;
    fight.progress = 1;
    fight.mopUpS = (SUPPRESSION.mopUpBaseMin + (SUPPRESSION.mopUpMinCcfPerHa * size.areaHa) / nCCF) * 60;
    return "contained";
  }

  const size = inc.spread?.arrival ? measure(inc.spread, minutes, cellM, fuel) : single;
  if (!(nCCF > 0)) return null;
  const totalS = (SUPPRESSION.mopUpBaseMin + (SUPPRESSION.mopUpMinCcfPerHa * size.areaHa) / nCCF) * 60;
  fight.mopDone += dt / totalS;
  fight.mopUpS = Math.max(0, 1 - fight.mopDone) * totalS;
  if (fight.mopDone < 1 - 1e-9) return null;
  fight.extinguishedAt = t;
  fight.mopUpS = 0;
  if (inc.spread) {
    // arrival est recopie aussi : les formes mises en cache sont indexees sur ce tableau.
    inc.spread = {
      ...inc.spread,
      arrival: inc.spread.arrival?.slice(),
      fuel_burn_min: (inc.spread.fuel_burn_min ?? []).map(() => 0),
    };
  }
  return "extinguished";
}
