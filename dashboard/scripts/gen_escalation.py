"""Régénère dashboard/data/raw_kpi_escalation.json (KPI 1B : escalade malgré la proximité).

Pour chaque contour de feu, le point d'éclosion est le premier point déclaré du même jour
à moins d'environ 300 m du contour (buffer de 0,003°). Sinon, c'est le centroïde du contour,
ou un point intérieur si le centroïde tombe dehors. Le temps de trajet part de la caserne
la plus proche, sur le graphe routier (sim/firesim/coverage.py). Aucune simulation.
"""
import numpy as np

from _common import cli, load_contours, load_fires, travel

THRESHOLDS = (1, 4.5, 10, 50, 100, 300, 500, 1000)
DESCRIPTION = (
    "Mêmes feux réels que le KPI de localisation : point de départ déclaré et contour final officiels (DFCI). "
    "Chaque feu est croisé avec le temps de trajet réel depuis la caserne la plus proche, sur le même graphe "
    "routier que la couverture à 20 min. Aucune simulation : seuls la surface finale officielle et le trajet "
    "réel sont utilisés."
)


def ignition_points():
    pts_by_date = {}
    for p in load_fires():
        from shapely.geometry import Point
        pts_by_date.setdefault(p["date"], []).append(Point(p["lon"], p["lat"]))
    rows = []
    for f in load_contours():
        geom = f["geom"]
        zone = geom.buffer(0.003)
        cand = [p for p in pts_by_date.get(f["date"], []) if zone.contains(p)]
        if cand:
            ign = cand[0]
        else:
            c = geom.centroid
            ign = c if geom.contains(c) else geom.representative_point()
        rows.append({"date": f["date"], "commune": f["commune"], "area_ha": f["surface"], "lon": ign.x, "lat": ign.y})
    return rows


def build():
    rows = ignition_points()
    t = travel().at_lonlat([[r["lon"], r["lat"]] for r in rows])
    area = np.array([r["area_ha"] for r in rows])
    w = t <= 20
    n, nw, no = len(rows), int(w.sum()), int((~w).sum())

    def worst(mask, k):
        idx = [i for i in np.argsort(-area) if mask[i]]
        cut = [i for i in idx if area[i] >= 100][:k] if k else idx
        return [{"date": rows[i]["date"], "commune": rows[i]["commune"], "area_ha": round(float(area[i]), 1),
                 "travel_min": round(float(t[i]), 1)} for i in cut]

    return {
        "description": DESCRIPTION,
        "n_total_fires": n,
        "n_within20": nw,
        "pct_within20": round(100 * nw / n, 1),
        "n_over20": no,
        "pct_over20": round(100 * no / n, 1),
        "threshold_counts_within20": [{"ha": h, "n": int((area[w] >= h).sum())} for h in THRESHOLDS],
        "threshold_counts_over20": [{"ha": h, "n": int((area[~w] >= h).sum())} for h in THRESHOLDS],
        "worst_cases_within20": worst(w, 10),
        "worst_cases_over20": worst(~w, 7),
        "median_area_ha_within20": round(float(np.median(area[w])), 3),
        "median_area_ha_over20": round(float(np.median(area[~w])), 3),
        "pct_within20_ge1ha": round(100 * float((area[w] >= 1).mean()), 1),
        "pct_over20_ge1ha": round(100 * float((area[~w] >= 1).mean()), 1),
        "pct_within20_ge100ha": round(100 * float((area[w] >= 100).mean()), 2),
        "pct_over20_ge100ha": round(100 * float((area[~w] >= 100).mean()), 2),
    }


if __name__ == "__main__":
    cli("raw_kpi_escalation.json", build, __doc__)
