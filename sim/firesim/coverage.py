"""Couverture en temps de trajet des casernes et optimisation de positions mobiles.

MODELE, pas recommandation operationnelle : les vitesses sont des hypotheses de travail
(voir web/src/equipment.js) et les moyens des casernes sont un jeu par defaut non verifie.

Temps d'une cellule = min sur les noeuds routiers proches de
    (temps routier station -> noeud) + (distance cellule -> noeud) / vitesse hors route.
"""
from __future__ import annotations

import json
import math
from pathlib import Path

import numpy as np
from scipy.sparse import coo_matrix
from scipy.sparse.csgraph import dijkstra
from scipy.spatial import cKDTree

from . import fuel as F
from .geo import Grid

# Source unique partagee avec le visualiseur web (CCF, km/h)
RULES = json.loads((Path(__file__).resolve().parents[2] / "web" / "src" / "dispatch_rules.json").read_text())
_S = RULES["ccf_speed_kmh"]
KMH_ROUTE = float(_S["route"])
KMH = {"route": KMH_ROUTE, "secondaire": _S["secondaire_factor"] * KMH_ROUTE, "piste": float(_S["piste"])}
KMH_OFFROAD = 5.0   # jambe hors route a pied, hypothese
KNN = 6


def load_world(path):
    with open(path) as f:
        return json.load(f)


def grid_of(world) -> Grid:
    m = world["meta"]
    b = m["bbox"]
    return Grid(b[0], b[1], b[2], b[3], m["nx"], m["ny"], m["cell_m"])


def node_xy(grid, nodes):
    arr = np.asarray(nodes, dtype=float)
    lon0, lat0 = grid.lon0, grid.lat0
    from .geo import R_EARTH
    x = np.radians(arr[:, 0] - lon0) * R_EARTH * math.cos(math.radians(lat0))
    y = np.radians(arr[:, 1] - lat0) * R_EARTH
    return np.stack([x, y], axis=1)


def build_graph(world, grid=None, kmh=None):
    """Graphe routier non oriente, poids = secondes. Retourne (csr, xy des noeuds)."""
    grid = grid or grid_of(world)
    kmh = kmh or KMH
    xy = node_xy(grid, world["roads"]["nodes"])
    e = np.asarray([(a, b) for a, b, _ in world["roads"]["edges"]], dtype=np.int64)
    sp = np.asarray([kmh[c] for _, _, c in world["roads"]["edges"]], dtype=float) / 3.6
    ok = sp > 0
    e, sp = e[ok], sp[ok]
    d = np.hypot(*(xy[e[:, 0]] - xy[e[:, 1]]).T)
    w = np.maximum(d / sp, 1e-3)
    n = len(xy)
    # arcs paralleles : on garde le minimum
    g2 = coo_matrix((np.r_[w, w], (np.r_[e[:, 0], e[:, 1]], np.r_[e[:, 1], e[:, 0]])), shape=(n, n))
    order = np.lexsort((g2.data, g2.col, g2.row))
    r, c, v = g2.row[order], g2.col[order], g2.data[order]
    first = np.r_[True, (r[1:] != r[:-1]) | (c[1:] != c[:-1])]
    g = coo_matrix((v[first], (r[first], c[first])), shape=(n, n)).tocsr()
    return g, xy


def get_mask(world):
    ny, nx = world["meta"]["ny"], world["meta"]["nx"]
    if "mask" not in world:      # monde synthetique : tout est dans le departement
        return np.ones((ny, nx), dtype=np.uint8)
    return np.asarray(world["mask"]).reshape(ny, nx)


def burnable_mask(world):
    ny, nx = world["meta"]["ny"], world["meta"]["nx"]
    fuel = np.asarray(world["fuel"]).reshape(ny, nx)
    return (fuel > 0) & (get_mask(world) > 0), fuel


def cell_centers(grid, rows, cols):
    x = (np.asarray(cols) + 0.5 - grid.nx / 2) * grid.cell_m
    y = (grid.ny / 2 - np.asarray(rows) - 0.5) * grid.cell_m
    return np.stack([x, y], axis=1)


class CellLinker:
    """Associe chaque cellule a ses KNN noeuds les plus proches (temps hors route)."""

    def __init__(self, xy_nodes, cells_xy, k=KNN, kmh_off=KMH_OFFROAD):
        k = min(k, len(xy_nodes))
        dist, idx = cKDTree(xy_nodes).query(cells_xy, k=k)
        self.idx = idx.reshape(len(cells_xy), -1)
        self.off_s = dist.reshape(len(cells_xy), -1) / (kmh_off / 3.6)

    def times(self, node_times):
        """node_times : (n_noeuds,) ou (m, n_noeuds) -> secondes par cellule ((m,) x cells)."""
        nt = np.asarray(node_times)
        if nt.ndim == 1:
            return (nt[self.idx] + self.off_s).min(axis=1)
        return np.stack([(row[self.idx] + self.off_s).min(axis=1) for row in nt])


def station_node_times(g, stations):
    """Dijkstra multi-source : (temps min, indice de la caserne la plus proche) par noeud."""
    nodes = [s["node"] for s in stations]
    t, _, src = dijkstra(g, directed=False, indices=nodes, min_only=True, return_predecessors=True)
    return t, src


def coverage_fractions(tmin_min, thresholds=(10, 20, 30, 45)):
    n = len(tmin_min)
    return {int(T): float((tmin_min <= T).sum()) / n for T in thresholds}


def worst_clusters(grid, burn, tmin_min, thr=45.0, top=10):
    """Composantes connexes (4-voisinage) des cellules combustibles a plus de `thr` min."""
    from scipy import ndimage
    full = np.full(burn.shape, -1.0)
    full[burn] = tmin_min
    bad = burn & (full > thr)
    lab, n = ndimage.label(bad)
    out = []
    cell_km2 = (grid.cell_m / 1000) ** 2
    for i in range(1, n + 1):
        rr, cc = np.nonzero(lab == i)
        t = full[rr, cc]
        fin = t[np.isfinite(t)]
        lon, lat = grid.cell_to_lonlat(rr.mean(), cc.mean())
        out.append({"area_km2": round(len(rr) * cell_km2, 1), "cells": int(len(rr)),
                    "lon": round(lon, 4), "lat": round(lat, 4),
                    "mean_min": round(float(fin.mean()), 1) if len(fin) else None,
                    "max_min": round(float(fin.max()), 1) if len(fin) else None,
                    "unreachable": bool(len(fin) < len(t))})
    out.sort(key=lambda d: -d["area_km2"])
    return out[:top]


def sole_provider(grid, stations, per_station_cell_min, burn_count, T):
    """Aire (km2) couverte a T min par UNE seule caserne, par caserne."""
    within = per_station_cell_min <= T          # (S, cells)
    cnt = within.sum(axis=0)
    sole = within & (cnt == 1)
    km2 = (grid.cell_m / 1000) ** 2
    res = [{"id": s["id"], "name": s["name"], "sole_km2": round(float(sole[i].sum() * km2), 1),
            "sole_pct": round(100 * float(sole[i].sum()) / burn_count, 2)} for i, s in enumerate(stations)]
    res.sort(key=lambda d: -d["sole_km2"])
    return res


def risk_weights(fuel_codes):
    ros0, _, _ = F.tables(max(F.BY_CODE) + 1)
    return np.asarray(ros0)[fuel_codes]


def candidate_nodes(xy, mask_cells_fn, grid, step_cells=6, degree=None):
    """Un noeud routier par bloc de step_cells x step_cells (le plus proche du centre du bloc),
    uniquement dans le departement et dans la composante connexe principale (`degree` > 0)."""
    cs = grid.cell_m
    col = np.floor(xy[:, 0] / cs + grid.nx / 2).astype(int)
    row = np.floor(grid.ny / 2 - xy[:, 1] / cs).astype(int)
    ok = (row >= 0) & (row < grid.ny) & (col >= 0) & (col < grid.nx)
    ok &= mask_cells_fn(np.clip(row, 0, grid.ny - 1), np.clip(col, 0, grid.nx - 1))
    if degree is not None:
        ok &= degree > 0
    br, bc = row // step_cells, col // step_cells
    cx = (bc + 0.5) * step_cells; cy = (br + 0.5) * step_cells
    dd = (col + 0.5 - cx) ** 2 + (row + 0.5 - cy) ** 2
    best = {}
    for i in np.nonzero(ok)[0]:
        key = (br[i], bc[i])
        if key not in best or dd[i] < dd[best[key]]:
            best[key] = i
    return np.array(sorted(best.values()), dtype=np.int64)


def cover_sets(g, linker, cand_nodes, T_s, chunk=64):
    """Matrice booleenne creuse (candidats x cellules) : cellule joignable en <= T_s secondes."""
    from scipy.sparse import csr_matrix, vstack
    blocks = []
    for i in range(0, len(cand_nodes), chunk):
        d = dijkstra(g, directed=False, indices=cand_nodes[i:i + chunk], limit=T_s)
        d = np.where(np.isfinite(d), d, 1e12)
        tt = linker.times(d)
        blocks.append(csr_matrix(tt <= T_s))
    return vstack(blocks).tocsr()


def greedy_cover(cover, weights, covered0, k):
    """Greedy max-couverture. cover : csr (cand x cells) ; retourne (indices, poids gagne)."""
    covered = covered0.copy()
    chosen, gain_tot = [], 0.0
    cov_csc = cover.tocsr()
    for _ in range(k):
        w = weights * (~covered)
        gains = cov_csc @ w
        gains[chosen] = -1
        j = int(np.argmax(gains))
        if gains[j] <= 0:
            break
        chosen.append(j)
        gain_tot += gains[j]
        covered[cov_csc[j].indices] = True
    return chosen, gain_tot


def mip_cover(cover, weights, covered0, k, time_limit=60.0, workers=8):
    """Max-couverture exacte (CP-SAT). Retourne (indices choisis, poids gagne, statut, borne)."""
    from ortools.sat.python import cp_model
    cover = cover.tocsr()
    todo = np.nonzero(~covered0 & (weights > 0))[0]
    covc = cover.tocsc()[:, todo]
    # regroupe les cellules ayant exactement le meme ensemble de candidats
    groups = {}
    for ci in range(len(todo)):
        s = covc.indices[covc.indptr[ci]:covc.indptr[ci + 1]]
        if len(s) == 0:
            continue
        groups.setdefault(tuple(s.tolist()), 0.0)
        groups[tuple(s.tolist())] += float(weights[todo[ci]])
    scale = 1000.0 / max(1e-9, max(groups.values())) if groups else 1.0
    m = cp_model.CpModel()
    x = [m.NewBoolVar(f"x{j}") for j in range(cover.shape[0])]
    m.Add(sum(x) <= k)
    objs = []
    for s, w in groups.items():
        y = m.NewBoolVar("y")
        m.AddBoolOr([x[j] for j in s]).OnlyEnforceIf(y)
        # y => au moins un candidat
        objs.append((y, max(1, int(round(w * scale)))))
    m.Maximize(sum(w * y for y, w in objs))
    sol = cp_model.CpSolver()
    sol.parameters.max_time_in_seconds = time_limit
    sol.parameters.num_workers = workers
    # indice : donner le greedy comme point de depart
    gj, _ = greedy_cover(cover, weights, covered0, k)
    for j in range(len(x)):
        m.AddHint(x[j], 1 if j in gj else 0)
    st = sol.Solve(m)
    if st not in (cp_model.OPTIMAL, cp_model.FEASIBLE):
        return gj, None, sol.StatusName(st), None
    chosen = [j for j in range(len(x)) if sol.Value(x[j])]
    covered = covered0.copy()
    for j in chosen:
        covered[cover[j].indices] = True
    gain = float((weights * (covered & ~covered0)).sum())
    return chosen, gain, sol.StatusName(st), sol.BestObjectiveBound() / scale


def analyze(world, thresholds=(10, 20, 30, 45), T_opt=20, ks=(5, 10, 20), sample_step=2,
            cand_step=6, time_limit=60.0, kmh=None, kmh_off=KMH_OFFROAD, raster_step=4, log=print):
    """Pipeline complet. Retourne (rapport, coverage_json)."""
    grid = grid_of(world)
    g, xy = build_graph(world, grid, kmh)
    burn, fuel = burnable_mask(world)
    rr, cc = np.nonzero(burn)
    cxy = cell_centers(grid, rr, cc)
    linker = CellLinker(xy, cxy, kmh_off=kmh_off)
    stations = world["stations"]
    n_burn = len(rr)
    km2 = (grid.cell_m / 1000) ** 2

    tn, _ = station_node_times(g, stations)
    tmin = linker.times(tn) / 60.0
    frac = coverage_fractions(tmin, thresholds)
    log("couverture", frac)
    per_st = linker.times(dijkstra(g, directed=False, indices=[s["node"] for s in stations])) / 60.0
    rep = {"burnable_km2": round(n_burn * km2, 1), "n_stations": len(stations),
           "kmh": kmh or KMH, "kmh_offroad": kmh_off,
           "coverage_pct": {str(T): round(100 * v, 2) for T, v in frac.items()},
           "unreachable_pct": round(100 * float((~np.isfinite(tmin) | (tmin > 1e6)).mean()), 2),
           "median_min": round(float(np.median(tmin)), 1),
           "worst_clusters_gt45": worst_clusters(grid, burn, tmin, 45.0),
           "sole_provider_20": sole_provider(grid, stations, per_st, n_burn, 20)[:8],
           "sole_provider_30": sole_provider(grid, stations, per_st, n_burn, 30)[:8]}

    # --- optimisation sur un sous-echantillon de cellules
    sel = ((rr % sample_step == 0) & (cc % sample_step == 0))
    sub_linker = CellLinker(xy, cxy[sel], kmh_off=kmh_off)
    ros = risk_weights(fuel[rr, cc])[sel].astype(float)
    area_w = np.ones(sel.sum())
    deg = np.asarray((g != 0).sum(axis=1)).ravel()
    deg_main = deg
    # composante principale du graphe
    from scipy.sparse.csgraph import connected_components
    _, lab = connected_components(g, directed=False)
    main = lab == np.bincount(lab).argmax()
    cand = candidate_nodes(xy, lambda r, c: (get_mask(world)[r, c] > 0),
                           grid, cand_step, degree=(deg_main * main))
    log("candidats", len(cand))
    T_s = T_opt * 60.0
    cover = cover_sets(g, sub_linker, cand, T_s)
    t0 = sub_linker.times(tn)
    covered0 = t0 <= T_s
    opt = {"T_min": T_opt, "n_candidates": int(len(cand)), "sample_cells": int(sel.sum()), "runs": []}

    def pct(mask_cov, w):
        return round(100 * float((w * mask_cov).sum() / w.sum()), 2)

    base = {"area_pct": pct(covered0, area_w), "risk_pct": pct(covered0, ros)}
    opt["baseline"] = base
    for k in ks:
        for name, w in (("risque", ros), ("surface", area_w)):
            gj, _ = greedy_cover(cover, w, covered0, k)
            mj, _, status, bound = mip_cover(cover, w, covered0, k, time_limit)
            def eval_set(js):
                c = covered0.copy()
                for j in js:
                    c[cover[j].indices] = True
                return {"area_pct": pct(c, area_w), "risk_pct": pct(c, ros)}
            run = {"k": k, "objective": name, "greedy": eval_set(gj), "mip": eval_set(mj),
                   "mip_status": status,
                   "mip_bound_gain_pct": None if bound is None else round(100 * bound / w.sum(), 2),
                   "positions": [dict(zip(("lon", "lat"), (round(world["roads"]["nodes"][cand[j]][0], 5),
                                                          round(world["roads"]["nodes"][cand[j]][1], 5)))) | {"node": int(cand[j])}
                                 for j in mj]}
            opt["runs"].append(run)
            log("opt", k, name, base, run["greedy"], run["mip"], status)
    rep["optimization"] = opt

    # --- export raster grossier
    st = raster_step
    full = np.full((grid.ny, grid.nx), -1.0)
    full[rr, cc] = np.minimum(tmin, 180.0)
    coarse = full[::st, ::st]
    rast = np.where(coarse < 0, -1, np.rint(coarse)).astype(int)
    pos_k = max(ks)
    pos = [r for r in opt["runs"] if r["k"] == pos_k and r["objective"] == "risque"][0]["positions"] if opt["runs"] else []
    cj = {"meta": {**grid.to_meta(), "step": st, "rows": int(rast.shape[0]), "cols": int(rast.shape[1]),
                   "note": "Modele a vitesses supposees (CCF route 55 km/h, secondaire x0.8, piste 20, hors route 5 km/h) - non operationnel.",
                   "nodata": -1, "cap_min": 180, "synthetic": bool(world["meta"].get("synthetic"))},
          "minutes": rast.ravel().tolist(),
          "suggested": {"T_min": T_opt, "k": pos_k, "objective": "risque", "positions": pos},
          "coverage_pct": rep["coverage_pct"]}
    return rep, cj
