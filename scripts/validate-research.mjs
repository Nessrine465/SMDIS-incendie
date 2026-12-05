// Valide les JSON de recherche (dossier resultats-ahmed-mokni) et produit les copies d'execution
// web/public/data/{tactics,equipment}.json.  Usage : node scripts/validate-research.mjs [dossier_recherche] [--check]
import { readFileSync, writeFileSync } from "node:fs";
import { resolve } from "node:path";
import { validateTacticsRaw, buildRuntimeTactics } from "../src/tactics.js";
import { validateEquipmentRaw, buildRuntimeEquipment } from "../src/equipment.js";

const args = process.argv.slice(2);
const check = args.includes("--check");
const dir = resolve(args.find((a) => !a.startsWith("--")) ?? new URL("../../../resultats-ahmed-mokni", import.meta.url).pathname);
const out = new URL("../public/data/", import.meta.url);

const read = (f) => JSON.parse(readFileSync(resolve(dir, f), "utf8"));
let bad = 0;
const report = (name, { errors, warnings }) => {
  console.log(`${name} : ${errors.length} erreur(s), ${warnings.length} avertissement(s)`);
  errors.forEach((e) => console.log("  ERREUR", e));
  warnings.forEach((w) => console.log("  avert.", w));
  bad += errors.length;
};

const tRaw = read("tactics.json"), eRaw = read("equipment.json");
report("tactics.json", validateTacticsRaw(tRaw));
report("equipment.json", validateEquipmentRaw(eRaw));
if (bad) { console.error("Validation en échec : aucun fichier d'exécution écrit."); process.exit(1); }

const tRun = buildRuntimeTactics(tRaw), eRun = buildRuntimeEquipment(eRaw);
console.log(`Règles gardées : ${tRun.rules.length}, exclues : ${tRun.excluded.length} (${tRun.excluded.map((x) => x.id).join(", ")})`);
if (tRun.rules.length + tRun.excluded.length !== tRaw.regles.length) { console.error("Perte de règles !"); process.exit(1); }
if (!check) {
  writeFileSync(new URL("tactics.json", out), JSON.stringify(tRun, null, 1) + "\n");
  writeFileSync(new URL("equipment.json", out), JSON.stringify(eRun, null, 1) + "\n");
  console.log("Écrit : public/data/tactics.json, public/data/equipment.json");
}
