import itertools
import json
import pathlib

import numpy as np
from scipy.sparse import csr_matrix

from firesim import coverage as C
from firesim.geo import grid_from_center

ROOT = pathlib.Path(__file__).resolve().parents[2]


def tiny_world():
    """Ligne de 5 noeuds espaces de 1 km (colonnes 0..4, ligne 1) ; arete 2-3 en piste."""
    grid = grid_from_center(9.0, 42.0, 5, 3, 1000.0)
    nodes = [[*grid.cell_to_lonlat(1, c), 0.0] for c in range(5)]
    edges = [[0, 1, "route"], [1, 2, "route"], [2, 3, "piste"], [3, 4, "secondaire"]]
    return {"meta": {**grid.to_meta()}, "fuel": [2] * 15, "mask": [1] * 15,
            "roads": {"nodes": nodes, "edges": edges},
            "stations": [{"id": "S1", "name": "a", "node": 0}]}, grid


def test_dijkstra_known_times():
    w, grid = tiny_world()
    g, xy = C.build_graph(w, grid)
    t, src = C.station_node_times(g, w["stations"])
    r, p, s = 1000 / (55 / 3.6), 1000 / (20 / 3.6), 1000 / (44 / 3.6)
    assert np.allclose(t, [0, r, 2 * r, 2 * r + p, 2 * r + p + s], rtol=2e-3)


def test_multi_source_takes_min():
    w, grid = tiny_world()
    g, _ = C.build_graph(w, grid)
    t, src = C.station_node_times(g, [{"node": 0}, {"node": 4}])
    s = 1000 / (44 / 3.6)
    assert abs(t[3] - s) < 0.5 and src[3] == 4 and src[1] == 0


def test_offroad_leg_and_fractions():
    w, grid = tiny_world()
    g, xy = C.build_graph(w, grid)
    t, _ = C.station_node_times(g, w["stations"])
    # cellule (0, 0) : 1 km au nord du noeud 0 -> 0 + 1000 m a 5 km/h = 720 s
    link = C.CellLinker(xy, C.cell_centers(grid, [0], [0]), k=1)
    assert abs(link.times(t)[0] - 720) < 1
    tm = np.array([5.0, 15.0, 25.0, 50.0])
    assert C.coverage_fractions(tm, (10, 20, 30, 45)) == {10: .25, 20: .5, 30: .75, 45: .75}


def test_mip_matches_brute_force():
    rng = np.random.default_rng(3)
    nc, ncell, k = 9, 30, 3
    dense = rng.random((nc, ncell)) < 0.2
    w = rng.integers(1, 6, ncell).astype(float)
    cov0 = rng.random(ncell) < 0.1
    cover = csr_matrix(dense)
    best = max(w[(dense[list(s)].any(axis=0)) & ~cov0].sum() for s in itertools.combinations(range(nc), k))
    chosen, gain, status, _ = C.mip_cover(cover, w, cov0, k, time_limit=20, workers=1)
    assert status == "OPTIMAL" and len(chosen) <= k
    assert abs(gain - best) < 1e-9
    gj, gg = C.greedy_cover(cover, w, cov0, k)
    assert gg <= best + 1e-9


def test_synthetic_world_sanity():
    w = json.load(open(ROOT / "web/public/data/world.synthetic.json"))
    rep, cj = C.analyze(w, ks=(3,), time_limit=10, log=lambda *a: None)
    cp = rep["coverage_pct"]
    assert 0 <= cp["10"] <= cp["20"] <= cp["30"] <= cp["45"] <= 100
    run = rep["optimization"]["runs"][0]
    assert run["mip"]["risk_pct"] >= rep["optimization"]["baseline"]["risk_pct"]
    assert len(cj["minutes"]) == cj["meta"]["rows"] * cj["meta"]["cols"]


def test_shared_dispatch_rules_unchanged():
    from firesim import baselines as B
    assert C.KMH == {"route": 55.0, "secondaire": 44.0, "piste": 20.0}
    assert [B.ccf_units(a) for a in (0, 99.9, 100, 299, 300)] == [2, 2, 4, 4, 6]
