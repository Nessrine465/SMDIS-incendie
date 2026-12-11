"""Régénère dashboard/data/hypotheses-rejetees/raw_kpi_coordination_impact.json.

Hypothèse rejetée, car confondue avec la saison : les feux des jours à plusieurs feux brûlent-ils plus ?
Feux : départs nettoyés par sim/firesim/fires_clean.py. Jour : champ `date` nettoyé (DATE_FEU).
Bootstrap indépendant sur les deux groupes, 5000 tirages. La seed d'origine n'a pas été conservée :
les bornes des IC peuvent varier un peu.
"""
import collections

import numpy as np

from _common import bootstrap_mean_diff, cli, load_fires, raw_point_ids

DAY = "date"
BUCKETS = [("1 feu", lambda k: k == 1), ("2 feux", lambda k: k == 2), ("3 feux", lambda k: k == 3),
           ("4+ feux", lambda k: k >= 4)]
CONFOUND_METHOD = (
    "Comparaison de la répartition par mois (MOIS_FEU) entre les groupes. Aucune météo quotidienne "
    "(vent, température, sécheresse) ne peut être jointe aux feux avant 2024 : les archives locales "
    "(s06_mdf_archives) commencent en 2024, les feux couvrent 1990-2024. Une jointure météo aurait "
    "faussé plus de 95 % des données."
)
VERDICT = (
    "Tendance réelle, significative et croissante, mais très liée à la saison : les jours à plusieurs feux "
    "tombent surtout de juin à septembre. Elle ne prouve donc pas que le partage des moyens entre feux "
    "simultanés agrandit les feux. Voir docs/methodologie/04-hypotheses-rejetees-et-limites.md."
)


def build():
    raw = raw_point_ids()
    fires = [p for p in load_fires() if p["date"] is not None]
    per_day = collections.Counter(p[DAY] for p in fires)
    groups = {name: [p for p in fires if f(per_day[p[DAY]])] for name, f in BUCKETS}
    surf = {k: np.array([p["surface"] for p in v]) for k, v in groups.items()}
    buckets = [{"categorie": k, "n_fires": len(v), "mean_surface_ha": round(float(v.mean()), 4),
                "median_surface_ha": round(float(np.median(v)), 2), "total_surface_ha": round(float(v.sum()), 2)}
               for k, v in surf.items()]

    def boot(a, b):
        m, lo, hi = bootstrap_mean_diff(a, b, n_boot=5000, seed=0)
        return {"mean_diff_ha": round(m, 4), "ci95": [round(lo, 4), round(hi, 4)], "significant": lo > 0 or hi < 0}

    two_plus = np.concatenate([surf["2 feux"], surf["3 feux"], surf["4+ feux"]])
    months = {k: [p["mois"] for p in v] for k, v in groups.items()}
    month_dist = {k: {"mean_month": round(float(np.mean(v)), 2),
                      "pct_jun_sep": round(100 * float(np.mean([6 <= m <= 9 for m in v])), 1), "n": len(v)}
                  for k, v in months.items()}
    return {
        "metadata": {
            "n_raw_records": len(raw),
            "n_unique_fires": len(fires),
            "n_duplicate_ids_collapsed": len(raw) - len(fires),
            "n_distinct_active_fire_days": len(per_day),
            "n_fires_with_valid_surface": int(sum(np.isfinite(p["surface"]) for p in fires)),
            "n_fires_missing_surface": int(sum(not np.isfinite(p["surface"]) for p in fires)),
        },
        "buckets": buckets,
        "bootstrap_1_vs_4plus": boot(surf["4+ feux"], surf["1 feu"]),
        "bootstrap_1_vs_2plus": boot(two_plus, surf["1 feu"]),
        "confound_check": {
            "method": CONFOUND_METHOD,
            "month_distribution_by_bucket": month_dist,
            "finding": (f"Les feux des jours à un seul feu tombent de juin à septembre dans "
                        f"{month_dist['1 feu']['pct_jun_sep']} % des cas, contre "
                        f"{month_dist['4+ feux']['pct_jun_sep']} % pour les jours à 4 feux ou plus."),
        },
        "verdict": VERDICT,
    }


if __name__ == "__main__":
    cli("hypotheses-rejetees/raw_kpi_coordination_impact.json", build, __doc__)
