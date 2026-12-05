"""Regenere dashboard/data/hypotheses-rejetees/raw_kpi_vigie_range_impact.json.

Hypothese rejetee : les feux dans la portee de l'unique tour de guet connue (world.json "towers")
brulent-ils moins ? Portees 13,4 km (mauvais temps) / 20,6 km (bon temps), Rego & Catry 2006 via
resultats-ahmed-mokni/detection.json. Feux = points declares dedupliques par ID_DDT2A.
Distances haversine. La graine du bootstrap d'origine n'a pas ete consignee.
"""
import numpy as np

from _common import bootstrap_mean_diff, cli, haversine_km, load_fires, travel

R_POOR, R_GOOD = 13.4, 20.6
VERDICT = (
    "NOT dashboard-worthy as evidence for 'better visual coverage reduces burned area': with exactly ONE real tower "
    "position, 'within range' vs 'out of range' is 'near this one spot' vs 'everywhere else'; the bootstrap CI of the "
    "mean difference decides significance and medians are compared to check outlier dominance. See "
    "docs/methodologie/04-hypotheses-rejetees-et-limites.md."
)


def build():
    world = travel().world
    tower = world["towers"][0]
    fires = load_fires()
    lat = np.array([p["lat"] for p in fires])
    lon = np.array([p["lon"] for p in fires])
    surf = np.array([p["surface"] for p in fires])
    d_tower = haversine_km(lat, lon, tower["lat"], tower["lon"])
    st = world["stations"]
    d_cas = np.min([haversine_km(lat, lon, s["lat"], s["lon"]) for s in st], axis=0)

    masks = {"bon_et_mauvais_temps": d_tower <= R_POOR,
             "bon_temps_seulement": (d_tower > R_POOR) & (d_tower <= R_GOOD),
             "hors_portee": d_tower > R_GOOD}
    groups = [{"categorie": k, "n_fires": int(m.sum()), "mean_surface_ha": round(float(surf[m].mean()), 3),
               "median_surface_ha": round(float(np.median(surf[m])), 2),
               "mean_dist_to_caserne_km": round(float(d_cas[m].mean()), 3)} for k, m in masks.items()]
    win, out = masks["bon_et_mauvais_temps"], masks["hors_portee"]
    m, lo, hi = bootstrap_mean_diff(surf[win], surf[out], n_boot=5000, seed=0)
    top3 = np.sort(surf[win])[-3:][::-1]
    share = round(100 * float(top3.sum() / surf[win].sum()), 1)
    dist = {k: g["mean_dist_to_caserne_km"] for k, g in zip(masks, groups)}
    return {
        "groups": groups,
        "bootstrap_within_vs_outside": {"mean_diff_ha": round(m, 3), "ci95": [round(lo, 3), round(hi, 3)],
                                        "significant": lo > 0 or hi < 0},
        "sample_size_warning": {
            "warning": bool(win.sum() < 30),
            "text": (f"{int(win.sum())} real fires fall within the single tower's {R_POOR}km poor-visibility radius (out "
                     f"of {len(fires)} deduplicated fires total). The 3 largest fires in the within-range group alone "
                     f"({[int(round(x)) for x in top3]} ha) account for {share}% of all burned hectares in that group."),
        },
        "confound_check": {
            "mean_dist_to_caserne_km_within_13_4": dist["bon_et_mauvais_temps"],
            "mean_dist_to_caserne_km_mid_13_4_to_20_6": dist["bon_temps_seulement"],
            "mean_dist_to_caserne_km_outside_20_6": dist["hors_portee"],
            "confound_present": dist["bon_et_mauvais_temps"] < dist["hors_portee"],
        },
        "verdict": VERDICT,
        "methodology_note": (
            f"Single real tower position (lat={tower['lat']}, lon={tower['lon']}) from world.json 'towers'. Visual range "
            f"thresholds ({R_POOR}km poor / {R_GOOD}km good conditions) from Rego & Catry 2006 as cited in "
            "resultats-ahmed-mokni/detection.json. Fires: deduplicated by ID_DDT2A from L_DFCI_DEPART_FEUX_1990-2024_P_02A.shp "
            "(Lambert-93 EPSG:2154, reprojected to lon/lat with pyproj, consistent with sim/firesim/calibrate.py "
            f"load_fires()). Distances are haversine, km. Caserne-distance proxy uses the {len(st)} real station positions in "
            f"world.json 'stations', nearest-of-{len(st)} haversine km."
        ),
    }


if __name__ == "__main__":
    cli("hypotheses-rejetees/raw_kpi_vigie_range_impact.json", build, __doc__)
