// Quand un depart de feu est-il decouvert ? Module pur (ni DOM ni three).
// HYPOTHESE de modele : un feu est decouvert des qu'une cellule en feu est en vue ou accessible
// (couverture de coverage.js : simple distance, sans masquage par le relief ni fumee, de jour comme de nuit).

export const DETECTION = {
  assumed: true,
  alertDelayMin: 2,    // hypothese : delai entre le premier feu en zone couverte et l'alerte
  publicCallMin: 120,  // hypothese : sans couverture, un appel du public finit par signaler le feu
};
const ACCESS = 1, VIEW = 2; // bits de CoverageModel `.cells`

/**
 * spread : prevision du modele ; coverageCells : `.cells` d'un resultat CoverageModel (meme grille que world).
 * Retourne { afterS (secondes apres le depart), by }.
 */
export function detectionFor(spread, coverageCells, world) {
  const arr = spread?.arrival;
  if (!arr) return { afterS: 0, by: "signalement" };
  const n = world.meta.nx * world.meta.ny;
  if (arr.length !== n || coverageCells?.length !== n) throw new Error("detectionFor : grilles incompatibles");
  let first = Infinity, bits = 0;
  for (let i = 0; i < n; i++) {
    const a = arr[i], c = coverageCells[i] & (ACCESS | VIEW);
    if (a < 0 || !c || a > first) continue;
    bits = a < first ? c : bits | c;
    first = a;
  }
  const min = first + DETECTION.alertDelayMin;
  // l'appel du public reste possible : la couverture ne peut jamais retarder la decouverte
  if (!(min < DETECTION.publicCallMin)) return { afterS: DETECTION.publicCallMin * 60, by: "appel du public" };
  return { afterS: min * 60, by: bits & VIEW ? "zone en vue" : "zone accessible ≤ 20 min" };
}
