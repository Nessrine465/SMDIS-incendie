import math

import numpy as np
from shapely.geometry import box

from firesim import calibrate as C
from firesim import fuel as fuel_mod
from firesim.geo import grid_from_center


def small_grid():
    return grid_from_center(9.0, 41.9, 20, 20, 200.0)  # 4 km x 4 km


def test_rasterize_box_area_and_position():
    g = small_grid()
    # carre de 1 km x 1 km au centre : 5x5 cellules de 200 m
    cx, cy = g.xy_to_lonlat(0, 0)
    x0, y0 = g.xy_to_lonlat(-500, -500)
    x1, y1 = g.xy_to_lonlat(500, 500)
    m = C.rasterize_geom_lonlat(box(x0, y0, x1, y1), g)
    assert m.shape == (20, 20)
    assert 24 <= m.sum() <= 36  # 25 +- effet de bord de cellule
    rr, cc = np.nonzero(m)
    assert abs(rr.mean() - 9.5) < 0.6 and abs(cc.mean() - 9.5) < 0.6


def test_rasterize_orientation_north_is_row0():
    g = small_grid()
    x0, y0 = g.xy_to_lonlat(-300, 1200)   # bande au nord
    x1, y1 = g.xy_to_lonlat(300, 1800)
    m = C.rasterize_geom_lonlat(box(x0, y0, x1, y1), g)
    rr, _ = np.nonzero(m)
    assert rr.max() < 10  # moitie nord = lignes basses


def test_rasterize_outside_is_empty():
    g = small_grid()
    assert C.rasterize_geom_lonlat(box(0, 0, 0.01, 0.01), g).sum() == 0


def test_iou_sorensen():
    a = np.zeros((4, 4), bool); b = np.zeros((4, 4), bool)
    a[:2, :2] = True; b[:2, 1:3] = True      # |A|=4 |B|=4 inter=2 union=6
    assert math.isclose(C.iou(a, b), 2 / 6)
    assert math.isclose(C.sorensen(a, b), 2 * 2 / 8)
    assert C.iou(a, a) == 1.0 and C.sorensen(a, a) == 1.0
    assert C.iou(a, ~a) == 0.0
    z = np.zeros((2, 2), bool)
    assert C.iou(z, z) == 1.0 and C.sorensen(z, z) == 1.0


def test_log_ratio():
    assert math.isclose(C.log10_area_ratio(100, 10), 1.0)
    assert math.isclose(C.log10_area_ratio(10, 100), -1.0)
    assert math.isfinite(C.log10_area_ratio(0, 50))


def test_area_matched_footprint():
    arr = np.full((3, 3), np.inf)
    arr[1, 1] = 0; arr[1, 2] = 5; arr[0, 0] = 10; arr[2, 2] = 15
    fp = C.area_matched_footprint(arr, 3)
    assert fp.sum() == 3 and fp[1, 1] and fp[1, 2] and fp[0, 0] and not fp[2, 2]
    assert C.area_matched_footprint(arr, 10).sum() == 4   # moins de cellules atteintes que demande
    assert C.area_matched_footprint(np.full((2, 2), np.inf), 2).sum() == 0


def test_bootstrap_ci_contains_mean():
    x = np.random.default_rng(0).normal(0.3, 0.1, 40)
    m, lo, hi = C.bootstrap_ci(x)
    assert lo < m < hi and hi - lo < 0.1


def test_scaled_fuel_restores():
    before = fuel_mod.tables()
    with C.scaled_fuel([0.0, 2.0, 1.0, 1.0, 1.0]):
        ros0, _, _ = fuel_mod.tables()
        assert math.isclose(ros0[1], 2 * before[0][1])
    assert fuel_mod.tables() == before


def test_params_default_matches_spread():
    from firesim import spread
    p = C.Params()
    assert p.k_wind == spread.K_WIND and p.k_slope == spread.K_SLOPE and p.ros_scales()[2] == 1.0


def test_scenarios_shapes_and_bounds():
    sc = C.draw_scenarios(None, 8, np.random.default_rng(0), "prior")
    assert sc.wind_kmh.shape == (8,) and (sc.duration_min >= 60).all() and (sc.duration_min <= 720).all()
    assert ((sc.wind_to_deg >= 0) & (sc.wind_to_deg < 360)).all()
