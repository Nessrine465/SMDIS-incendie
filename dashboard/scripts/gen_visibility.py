"""Regenere dashboard/data/raw_kpi_visibility.json.

- simultaneous_fires : departs nettoyes par sim/firesim/fires_clean.py, comptes par jour (`date` nettoye).
- detection_coverage : resultats de recherche detection.json (portee/delai connus ou non).
- multi_fire_model_gap : constat de lecture de code (texte manuel), verifie ici par
  recherche des lignes citees dans sim/firesim/env.py ; le texte n'est pas regenerable.
"""
import collections
import json

from _common import REPO, cli, load_fires, raw_point_ids

DETECTION = REPO.parent / "resultats-ahmed-mokni" / "detection.json"
POINTS_REL = ("project-fire-force/data/raw/fire/ddtm2a-feux-1973-2025/"
              "c6bea028-59d1-4f05-b385-d0895dc35cc0/L_DFCI_DEPART_FEUX_1990-2024_P_02A.shp")

# Constat manuel (lecture de code, 2026-12-10), non calculable ; recopie a l'identique.
MULTI_FIRE_EVIDENCE = (
    "sim/firesim/env.py:150-154 (reset()): ignition is drawn as a single cell -- 'r, c = burnable[rng.integers(len(burnable))]' "
    "then 'self.ign = (int(r), int(c))' (a single (row,col) tuple, not a list). env.py:165-172: the K nearest stations are "
    "computed from ETA to this one ignition's road node ('self.node = w.nearest_node(*self.ign)'); env.py:184-194 (_obs()): "
    "the observation encodes exactly one ignition location/fuel/height and one travel-time per station -- observation_space "
    "shape is fixed at (11 + 3*K,) with no slot for a second incident. baselines.py: every non-random policy (no_dispatch, "
    "nearest, send_all, heuristic) calls _fill(env, n) exactly once at env.t==0 to allocate CCF from the K stations to THIS "
    "single env/ignition; there is no code path in env.py or baselines.py that holds state for, or dispatches across, more "
    "than one simultaneous active fire."
)


def simultaneous():
    raw = raw_point_ids()
    fires = load_fires()
    ids = collections.Counter(raw)
    dup_ids = {k: v for k, v in ids.items() if v > 1}
    per_day = collections.Counter(p["date"] for p in fires if p["date"] is not None)
    hist = collections.Counter(per_day.values())
    n_days = len(per_day)
    peak_day, peak_n = max(per_day.items(), key=lambda kv: (kv[1], kv[0]))
    return {
        "source_file": POINTS_REL,
        "raw_record_count": len(raw),
        "unique_fire_count_after_cleaning": len(fires),
        "duplicate_records_removed": len(raw) - len(fires),
        "dedup_method": (
            "shared cleaning (sim/firesim/fires_clean.py, docs/issues/fires-cleaning-plan.md): one fire per "
            "(ID_DDT2A, COMMUNE, HEURE_FEU); survivor by SOURCE rank, then known cause, then SURFACE > 0, then file order. "
            f"{len(dup_ids)} ID_DDT2A values appear on 2 to {max(dup_ids.values())} raw rows each "
            f"({sum(dup_ids.values())} rows); rows sharing an ID but not the commune or hour stay distinct fires. "
            "Fire day = cleaned DATE_FEU."
        ),
        "distinct_active_fire_days": n_days,
        "pct_days_with_2_or_more_simultaneous_fires": round(100 * sum(v for k, v in hist.items() if k >= 2) / n_days, 2),
        "pct_days_with_3_or_more_simultaneous_fires": round(100 * sum(v for k, v in hist.items() if k >= 3) / n_days, 2),
        "peak_day_date": peak_day,
        "peak_day_fire_count": peak_n,
        "histogram": [{"n_fires": k, "n_days": hist[k]} for k in sorted(hist)],
    }


def detection():
    moyens = json.loads(DETECTION.read_text())["moyens"]
    methods = [{"method": m["id"], "nom": m["nom"], "portee_km": m["portee_km"],
                "delai_detection_min": m["delai_detection_min"],
                "both_known": m["portee_km"] is not None and m["delai_detection_min"] is not None} for m in moyens]
    n_both = sum(m["both_known"] for m in methods)
    return {"methods": methods, "n_methods_total": len(methods),
            "n_methods_with_both_portee_and_delai_known": n_both,
            "n_methods_with_at_least_one_null": len(methods) - n_both}


def multi_fire_gap():
    env = (REPO / "sim" / "firesim" / "env.py").read_text()
    single = "self.ign = (int(r), int(c))" in env
    return {"models_multi_fire": not single, "evidence": MULTI_FIRE_EVIDENCE}


def build():
    return {"simultaneous_fires": simultaneous(), "detection_coverage": detection(),
            "multi_fire_model_gap": multi_fire_gap()}


if __name__ == "__main__":
    cli("raw_kpi_visibility.json", build, __doc__)
