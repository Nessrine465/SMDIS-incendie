import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import {
  validateTacticsRaw, buildRuntimeTactics, evaluateRule, matchRules, buildContext, windClass, sizeClass, areaAt,
  loadDoctrine, isRuntimeTactics, EXCLUSION_REASONS,
} from "../src/tactics.js";
import { validateEquipmentRaw, buildRuntimeEquipment, applyEquipmentData, FALLBACK_TYPES, EQUIPMENT, speedMps } from "../src/equipment.js";

const research = new URL("../../../resultats-ahmed-mokni/", import.meta.url);
const rawT = JSON.parse(readFileSync(new URL("tactics.json", research)));
const rawE = JSON.parse(readFileSync(new URL("equipment.json", research)));
const runT = JSON.parse(readFileSync(new URL("../public/data/tactics.json", import.meta.url)));
const runE = JSON.parse(readFileSync(new URL("../public/data/equipment.json", import.meta.url)));

test("recherche : schemas valides, aucun doublon", () => {
  assert.deepEqual(validateTacticsRaw(rawT).errors, []);
  assert.deepEqual(validateEquipmentRaw(rawE).errors, []);
  assert.equal(rawT.regles.length, 28);
});

test("validateur : detecte doublon, vocabulaire, statut publie sans source", () => {
  const r = structuredClone(rawT);
  r.regles.push({ ...r.regles[0] });
  r.regles[1].conditions.vent = ["tempete"];
  r.regles[2].source = "aucune";
  const { errors } = validateTacticsRaw(r);
  assert.ok(errors.some((e) => e.includes("en double")));
  assert.ok(errors.some((e) => e.includes("hors vocabulaire")));
  assert.ok(errors.some((e) => e.includes("publié sans source")));
});

test("runtime : rien n'est perdu, exclusions motivees, aucune regle sans source ni douteuse", () => {
  const b = buildRuntimeTactics(rawT);
  assert.equal(b.rules.length + b.excluded.length, 28);
  const ids = b.excluded.map((x) => x.id).sort();
  assert.deepEqual(ids, ["T07", "T08", "T17", "T19", "T23", "T25"]);
  assert.ok(b.excluded.every((x) => x.reason.length > 10));
  assert.ok(b.rules.every((r) => r.source !== "aucune" && r.statut !== "non verifie"));
  assert.ok(b.rules.find((r) => r.id === "T18").caveat);
  assert.deepEqual(runT.rules.map((r) => r.id), b.rules.map((r) => r.id));   // fichier public a jour
  assert.ok(isRuntimeTactics(runT));
  assert.ok(Object.keys(EXCLUSION_REASONS).every((id) => runT.excluded.some((x) => x.id === id)));
});

test("classement : vent, taille, interpolation de surface", () => {
  assert.equal(windClass(5), "faible"); assert.equal(windClass(20), "modere"); assert.equal(windClass(45), "fort");
  assert.equal(windClass(NaN), null);
  assert.equal(sizeClass(0.2), "naissant"); assert.equal(sizeClass(500), "grand");
  assert.equal(areaAt({ areas_ha: { 30: 6, 60: 12 } }, 15), 3);
  assert.equal(areaAt({ areas_ha: { 30: 6, 60: 12 } }, 600), 12);
  assert.equal(areaAt(null, 5), null);
});

test("appariement : T06 (vent fort) s'applique par vent fort, pas par vent faible", () => {
  const t06 = runT.rules.find((r) => r.id === "T06");
  const ctx = (vent) => ({ taille_feu: "moyen", vent, acces: "route", enjeux: null, renforts_delai_min: null });
  assert.equal(evaluateRule(t06, ctx("fort")), "yes");        // enjeux/renforts non contraignants
  assert.equal(evaluateRule(t06, ctx("faible")), "no");
});

test("appariement : condition non evaluable => regle non applicable", () => {
  const t10 = runT.rules.find((r) => r.id === "T10");          // enjeux = habitations seulement
  const ctx = { taille_feu: "moyen", vent: "fort", acces: "route", enjeux: null, renforts_delai_min: null };
  assert.equal(evaluateRule(t10, ctx), "unknown");
  const t05 = runT.rules.find((r) => r.id === "T05");          // renforts < 15 min seulement
  assert.equal(evaluateRule(t05, { ...ctx, taille_feu: "petit", vent: "faible" }), "unknown");
  const { applicable, unknown } = matchRules(runT.rules, ctx);
  assert.ok(!applicable.some((r) => ["T10", "T05", "T09"].includes(r.id)));
  assert.ok(unknown > 0);
  // contexte entierement inconnu : seules les regles sans condition contraignante restent
  const none = matchRules(runT.rules, buildContext({}));
  assert.ok(none.applicable.every((r) => Object.values(r.conditions).every((v, i) => v.length >= [4, 3, 3, 3, 3][i])));
});

test("appariement : le contexte derive du scenario (vent, prevision, acces)", () => {
  const c = buildContext({ windKmh: 40, spread: { areas_ha: { 30: 50, 60: 200 } }, elapsedMin: 35, accessCls: "piste" });
  assert.equal(c.vent, "fort"); assert.equal(c.acces, "piste"); assert.equal(c.taille_feu, "moyen");
  assert.equal(c.enjeux, null);
  assert.equal(buildContext({ windKmh: 5, spread: null, elapsedMin: 1, accessCls: "secondaire" }).acces, "route");
  assert.equal(buildContext({ windKmh: 5, spread: null, elapsedMin: 1 }).taille_feu, null);
});

test("chargement : fetch OK, echec reseau, JSON invalide => repli sans regle", async () => {
  const ok = await loadDoctrine(async () => ({ ok: true, json: async () => runT }));
  assert.ok(ok.loaded); assert.equal(ok.rules.length, runT.rules.length);
  const ko = await loadDoctrine(async () => { throw new Error("hors ligne"); });
  assert.ok(!ko.loaded && ko.rules.length === 0 && ko.error.includes("hors ligne"));
  const http = await loadDoctrine(async () => ({ ok: false, status: 404 }));
  assert.ok(!http.loaded && http.error.includes("404"));
  const bad = await loadDoctrine(async () => ({ ok: true, json: async () => ({ rules: [{}], excluded: [] }) }));
  assert.ok(!bad.loaded);
});

test("equipement : vitesses toujours assumees, valeurs de repli conservees, application et refus", () => {
  const b = buildRuntimeEquipment(rawE);
  assert.ok(b.vehicules.every((v) => v.vitesses_statut === "assumed"));
  assert.ok(Object.values(b.types).every((t) => t.assumed.includes("kmhRoute") && t.assumed.includes("kmhPiste")));
  assert.equal(b.types.CCF.kmhRoute, FALLBACK_TYPES.CCF.kmhRoute);
  assert.deepEqual(runE.types.CCF, b.types.CCF);
  const target = { types: structuredClone(FALLBACK_TYPES), assumed: {} };
  assert.ok(applyEquipmentData(runE, target));
  assert.equal(target.vehicules.length, 6);
  assert.deepEqual(target.assumed.CCF, ["kmhRoute", "kmhPiste", "crew"]);
  assert.ok(!applyEquipmentData({ types: {}, vehicules: "x" }, target));
  assert.ok(speedMps("CCF", "route") > 0 && EQUIPMENT.types.CCF.kmhRoute === 55);
});
