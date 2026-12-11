"""Regenere dashboard/data/raw_kpi_response.json (KPI 1A : couverture a 20 min).

- baseline_kpi_a : couverture par seuil, recalculee depuis world.json avec sim/firesim/coverage.py,
  comparee a sim/coverage_report.json.
- travel_time_histogram : cellules combustibles par tranches de 5 min.
- overlay_real_fires_vs_travel_time : points declares BRUTS (non dedupliques, comme le calcul
  d'origine) poses sur la cellule de grille qui les contient ; 8 filtres.
- calibration_result_timing_fields : recherche de champs de temps de reponse dans
  sim/calibration_result.json.
"""
import json
import re

import numpy as np

from _common import REPO, cli, load_fires, travel
from firesim import coverage as COV

FILTERS = [
    ("all records, no filter", lambda p: True),
    ("TYPE_FEU == 'FF' (foret only)", lambda p: p["type_feu"] == "FF"),
    ("SURFACE >= 1 ha", lambda p: p["surface"] >= 1),
    ("TYPE_FEU == 'FF' and SURFACE >= 1 ha", lambda p: p["type_feu"] == "FF" and p["surface"] >= 1),
    ("SURFACE >= 4 ha", lambda p: p["surface"] >= 4),
    ("SURFACE >= 4.5 ha", lambda p: p["surface"] >= 4.5),
    ("SURFACE >= 5 ha", lambda p: p["surface"] >= 5),
    ("TYPE_FEU == 'FF' and SURFACE >= 5 ha", lambda p: p["type_feu"] == "FF" and p["surface"] >= 5),
]
TIMING_RE = re.compile(r"respon|dispatch|delai|delay|detect|arriv|eta|latenc", re.I)


def baseline(T):
    frac = COV.coverage_fractions(T.tmin_cells, (10, 20, 30, 45))
    pct = {str(k): round(100 * v, 2) for k, v in frac.items()}
    over = round(100 - pct["20"], 2)
    rep = json.loads((REPO / "sim" / "coverage_report.json").read_text())
    orig = round(100 - rep["coverage_pct"]["20"], 2)
    return {
        "description": f"Share of burnable territory more than 20 minutes travel time from nearest of the "
                       f"{len(T.world['stations'])} casernes, 2026 network.",
        "n_stations": len(T.world["stations"]),
        "recomputed_coverage_pct_by_threshold_min": pct,
        "pct_territory_over_20min_recomputed": over,
        "pct_territory_over_20min_original_report": orig,
        "match": over == orig,
        "note": ("Independently rebuilt the travel-time raster from world.json using coverage.py's own "
                 "build_graph/CellLinker/station_node_times with the same stations and speed assumptions as "
                 f"coverage_report.json. Recomputed figure {'reproduces' if over == orig else 'DIFFERS FROM'} the "
                 f"project's own {orig}%{' exactly' if over == orig else ''}."),
    }


def histogram(T):
    t = T.tmin_cells
    n = len(t)
    top = int(np.ceil(t.max() / 5) * 5)
    buckets = []
    for b in range(0, top, 5):
        m = (t >= b) & (t < b + 5)
        buckets.append({"bucket_min": b, "bucket_max": b + 5, "pct_of_territory": round(100 * float(m.sum()) / n, 4)})
    return {
        "description": "Full territory (burnable cells only) binned by travel time to nearest caserne, 5-minute "
                       "buckets. Percent of territory area in each bucket.",
        "unit": "pct_of_territory is percent of burnable-cell count (proxy for area, since cells are equal-area)",
        "bucket_width_min": 5,
        "max_observed_min": round(float(t.max()), 2),
        "sum_pct_check": round(sum(b["pct_of_territory"] for b in buckets), 2),
        "pct_over_20min_from_buckets_check": round(100 * float((t > 20).mean()), 2),
        "buckets": buckets,
    }


def overlay(T):
    R = T.raster()
    g = T.grid
    fires = load_fires()
    kept, times = [], []
    for p in fires:
        r, c = g.lonlat_to_cell(p["lon"], p["lat"])
        if 0 <= r < g.ny and 0 <= c < g.nx and np.isfinite(R[r, c]):
            kept.append(p)
            times.append(R[r, c])
    times = np.array(times)
    variants = []
    for name, f in FILTERS:
        m = np.array([f(p) for p in kept])
        variants.append({"filter": name, "matched_fires": int(m.sum()),
                         "pct_over_20min": round(100 * float((times[m] > 20).mean()), 2)})
    closest = min(variants, key=lambda v: abs(v["matched_fires"] - 445))
    lo = min(v["pct_over_20min"] for v in variants)
    hi = max(v["pct_over_20min"] for v in variants)
    return {
        "description": ("445-fire overlay from the prior pass could not be reproduced exactly because the exact filter "
                        f"used to go from the {len(fires)} cleaned 1990-2024 ignition points down to 445 fires was not "
                        "specified; several plausible 'real fire' filters were tried instead and all converge on the "
                        "same qualitative result and a similar magnitude."),
        "cleaned_point_total": len(fires),
        "variants_tested": variants,
        "closest_to_prior_pass_n445": closest,
        "conclusion": (f"For every filter tested, the share of real fires occurring in the >20-min zone is "
                       f"{lo:.1f}-{hi:.1f}% versus {round(100 - 100 * COV.coverage_fractions(T.tmin_cells, (20,))[20], 2)}% "
                       "of land area being in that zone."),
        "caveat": ("This gap may partly reflect under-reporting/under-detection of fires in remote, hard-to-access areas "
                   "(which overlap the >20-min zone) rather than purely lower ignition risk there. Could not be ruled in "
                   "or out with this data alone."),
    }


def calibration_timing():
    calib = json.loads((REPO / "sim" / "calibration_result.json").read_text())
    keys = set()

    def walk(o):
        if isinstance(o, dict):
            for k, v in o.items():
                keys.add(k)
                walk(v)
        elif isinstance(o, list):
            for v in o:
                walk(v)

    walk(calib)
    timing = sorted(k for k in keys if TIMING_RE.search(k))
    return {
        "file": "sim/calibration_result.json",
        "finding": ("No detection-to-dispatch or response-time field exists in this file; it is a fire-SPREAD calibration "
                    f"result. Field names scanned: {len(keys)}; timing-like names found: {timing or 'none'}."),
        "none_exist": not timing,
    }


def build():
    T = travel()
    return {
        "source_files": {
            "world_json": "web/public/data/world.json",
            "coverage_module": "sim/firesim/coverage.py (CellLinker, station_node_times, build_graph, burnable_mask reused as-is)",
            "fire_points": ("project-fire-force/data/raw/fire/ddtm2a-feux-1973-2025/c6bea028-59d1-4f05-b385-d0895dc35cc0/"
                            "L_DFCI_DEPART_FEUX_1990-2024_P_02A.shp"),
            "coverage_report_reference": "sim/coverage_report.json",
            "calibration_reference": "sim/calibration_result.json",
        },
        "baseline_kpi_a": baseline(T),
        "travel_time_histogram": histogram(T),
        "overlay_real_fires_vs_travel_time": overlay(T),
        "calibration_result_timing_fields": calibration_timing(),
    }


if __name__ == "__main__":
    cli("raw_kpi_response.json", build, __doc__)
