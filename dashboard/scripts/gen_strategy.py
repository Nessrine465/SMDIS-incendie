"""Regenere dashboard/data/raw_kpi_strategy.json (doctrine tactique vs simulation).

Calcule : nombre de regles, actives/exclues (web/public/data/tactics.json, genere depuis la
recherche par le viewer), motif d'exclusion (EXCLUSION_REASONS de web/src/tactics.js vs
statut/source), exemples verbatim, conditions structurees, et deux constats de code
(le simulateur Python cite-t-il la doctrine ? qui importe tactics.js ?).
Les textes d'explication detailles sont des constats manuels recopies a l'identique.
"""
import json
import re

from _common import REPO, cli

TACTICS = REPO / "web" / "public" / "data" / "tactics.json"
TACTICS_JS = REPO / "web" / "src" / "tactics.js"
EXAMPLES = ("T01", "T06", "T20")
DOCTRINE_RE = re.compile(r"tactic|doctrine|contre.feu|forestage|debroussaillement|br[uû]lage", re.I)

STRUCTURED_DETAIL = (
    "Every rule in tactics.json (all 28, hence all 22 active) carries a 'conditions' object with 5 categorical dimensions "
    "(taille_feu, vent, acces, enjeux, renforts_delai_min), each an array of allowed values from a fixed vocabulary "
    "(DIMENSIONS in tactics.js). This is machine-evaluable: tactics.js:evaluateRule() programmatically matches a computed "
    "context against these arrays. So 0 rules are free-text-only in the conditions sense. However, two of the conditions "
    "dimensions ('enjeux' and 'renforts_delai_min') are HARD-CODED to null/unknown by tactics.js:buildContext() ('ne sont pas "
    "calculables dans la simulation actuelle : toujours null', tactics.js:149-150), so in practice any rule whose "
    "enjeux/renforts conditions are constraining (narrower than the full vocabulary) can never resolve to a certain 'yes' "
    "match today -- it is structurally gated but not fully actionable given current inputs."
)
VIEWER_EVIDENCE = (
    "PARTIAL NUANCE, not a flat zero: web/src/tactics.js is imported by two files, not none. web/src/sim.js:5 imports "
    "{buildContext, matchRules} from tactics.js and web/src/sim.js:59-65 defines Simulation.tacticsFor(u), which builds a "
    "context and matches doctrine rules. BUT this is called only from web/src/main.js:113-126 renderTactics(), which renders "
    "the matched rules as read-only HTML text in the unit side-panel ('Proposition de doctrine, pas un ordre : décision du "
    "COS'). The actual dispatch decision in web/src/sim.js (dispatch() at line ~120, driven by wantedUnits() at line 113-118) "
    "uses a hardcoded heuristic on predicted burned area ('a60 >= 300 ? 6 : a60 >= 100 ? 4 : 2') and is explicitly commented "
    "'REGLE HEURISTIQUE provisoire (a remplacer par tactics.json)' -- i.e. the author's own comment confirms tactics.json does "
    "NOT yet feed the dispatch count/choice even in this client-side toy sim, only the display panel. web/src/main.js:6 also "
    "imports loadDoctrine/loadJson/STATUS_LABEL from tactics.js for the same display purpose. No other web/src file imports "
    "tactics.js."
)


def explicit_exclusions():
    js = TACTICS_JS.read_text()
    block = js.split("export const EXCLUSION_REASONS = {", 1)[1].split("};", 1)[0]
    return set(re.findall(r"\b(T\d{2})\s*:", block))


def sim_doctrine_hits():
    hits = []
    for f in sorted((REPO / "sim").rglob("*.py")):
        if ".venv" in f.parts:
            continue
        for i, line in enumerate(f.read_text().splitlines(), 1):
            if DOCTRINE_RE.search(line):
                hits.append(f"{f.relative_to(REPO)}:{i}")
    return hits


def build():
    t = json.loads(TACTICS.read_text())
    rules, excluded = t["rules"], t["excluded"]
    expl = explicit_exclusions()
    by_expl = sorted(r["id"] for r in excluded if r["id"] in expl)
    by_status = sorted(r["id"] for r in excluded if r["id"] not in expl)
    all_ids = sorted([r["id"] for r in rules] + [r["id"] for r in excluded])
    ex = {r["id"]: r for r in rules}
    hits = sim_doctrine_hits()
    return {
        "source_files": {
            "tactics_json": "web/public/data/tactics.json",
            "tactics_js": "web/src/tactics.js",
            "sim_js": "web/src/sim.js",
            "sim_dir": "sim/",
        },
        "total_rules": len(all_ids),
        "rule_id_range": f"{all_ids[0]}-{all_ids[-1]}",
        "active_rules": len(rules),
        "excluded_rules": len(excluded),
        "exclusion_detail": {
            "excluded_by_explicit_reason_in_tactics_js": by_expl,
            "excluded_by_unverified_or_no_source_status": by_status,
            "note": (
                "tactics.json itself has no 'active' field. Exclusion is computed at runtime in tactics.js "
                "(EXCLUSION_REASONS map + exclusionReason(): any rule with statut === 'non verifie' or source === "
                f"'aucune' is auto-excluded). {len(all_ids)} - {len(excluded)} = {len(rules)} active, matching prior "
                "session's count."
            ),
        },
        "example_rules_verbatim": [
            {k: ex[i][k] for k in ("id", "titre", "conditions", "action", "statut")} for i in EXAMPLES if i in ex
        ],
        "rules_with_structured_condition": sum(isinstance(r.get("conditions"), dict) and len(r["conditions"]) == 5
                                               for r in rules),
        "rules_free_text_only": sum(not isinstance(r.get("conditions"), dict) for r in rules),
        "structured_condition_detail": STRUCTURED_DETAIL,
        "simulation_uses_tactics_engine": bool(hits),
        "simulation_uses_tactics_engine_evidence": (
            "grep -rniE 'tactic|doctrine|contre.feu|forestage|debroussaillement|br[uu]lage' over sim/ (*.py, hors .venv) "
            + (f"returned {len(hits)} matches: {', '.join(hits[:10])}." if hits else
               "returned zero matches. The Python dispatch/outcome simulation that computes burned area "
               "(sim/firesim/env.py, baselines.py) has no import of, or reference to, tactics.json or any doctrine concept.")
        ),
        "viewer_uses_tactics_for_decisions": False,
        "viewer_uses_tactics_for_decisions_evidence": VIEWER_EVIDENCE,
    }


if __name__ == "__main__":
    cli("raw_kpi_strategy.json", build, __doc__)
