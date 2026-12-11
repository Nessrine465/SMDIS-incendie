"""Regenere dashboard/data/raw_kpi_response_map.json (carte de la couverture a 20 min).

Raster de temps de trajet (sim/firesim/coverage.py) agrege en blocs 4x4 : moyenne des
cellules combustibles du bloc, position = centre du bloc (blocs partiels en bordure :
centre des cellules existantes). Casernes = world.json "stations".
"""
import json

import numpy as np

from _common import REPO, cli, travel

STEP = 4


def build():
    T = travel()
    R, g = T.raster(), T.grid
    pts, weights = [], []
    for br in range(0, g.ny, STEP):
        h = min(STEP, g.ny - br)
        for bc in range(0, g.nx, STEP):
            w = min(STEP, g.nx - bc)
            blk = R[br:br + h, bc:bc + w]
            ok = np.isfinite(blk)
            if not ok.any():
                continue
            tv = float(blk[ok].mean())
            lon, lat = g.cell_to_lonlat(br + (h - 1) / 2, bc + (w - 1) / 2)
            pts.append({"lat": round(lat, 5), "lon": round(lon, 5), "travel_min": round(tv, 1), "covered": tv <= 20})
            weights.append(int(ok.sum()))
    n_cells = len(T.tmin_cells)
    exact = round(100 * float((T.tmin_cells > 20).sum()) / n_cells, 2)
    from_map = round(100 * sum(not p["covered"] for p in pts) / len(pts), 2)
    report = round(100 - json.loads((REPO / "sim" / "coverage_report.json").read_text())["coverage_pct"]["20"], 2)
    weighted = round(100 * sum(w for p, w in zip(pts, weights) if not p["covered"]) / sum(weights), 2)
    return {
        "grid_points": pts,
        "casernes": [{"lat": s["lat"], "lon": s["lon"]} for s in T.world["stations"]],
        "pct_not_covered_from_map": from_map,
        "n_points": len(pts),
        "note": (f"Raster downsampled {STEP}x{STEP} (avg travel_min per block over burnable cells only); exact per-cell "
                 f"ground truth not-covered@20min = {exact}% ({'matches' if exact == report else 'DIFFERS FROM'} sim/coverage_report.json {report}%). Map-derived "
                 f"(block-average) not-covered = {from_map}% (unweighted over output points) / {weighted}% (area-weighted by "
                 "burnable-cell count per block). Averaging smooths the 20min threshold (blocks straddling the boundary "
                 "get pulled toward their mean), which is the source of any deviation from the exact per-cell figure."),
    }


if __name__ == "__main__":
    cli("raw_kpi_response_map.json", build, __doc__)
