import math

import torch

from firesim import fuel as F
from firesim.spread import SpreadConfig, burned_area_ha, simulate

N = 61
C = N // 2
CFG = SpreadConfig(cell_m=250.0, dt_min=5.0, horizon_min=360.0)


def flat(code=F.MAQUIS):
    return torch.zeros(N, N), torch.full((N, N), code, dtype=torch.long)


def center_ignition(B=1):
    ig = torch.zeros(B, N, N, dtype=torch.bool)
    ig[:, C, C] = True
    return ig


def run(height, fuel, B=1, wind=0.0, wdir=0.0, moist=0.08, seed=0, ig=None, **kw):
    g = torch.Generator().manual_seed(seed)
    return simulate(height, fuel, center_ignition(B) if ig is None else ig,
                    wind, wdir, moist, cfg=CFG, generator=g, **kw)


def extent(arrival, t, axis_dir):
    """Distance maximale atteinte (en cellules) depuis le centre dans la direction donnee."""
    burned = (arrival[0] <= t)
    rs, cs = torch.nonzero(burned, as_tuple=True)
    dr, dc = rs - C, cs - C
    ve, vn = axis_dir
    proj = dc * ve + (-dr) * vn
    return float(proj.max().item())


def test_ignition_cell_has_time_zero():
    h, f = flat()
    a = run(h, f)
    assert a[0, C, C] == 0


def test_fire_spreads_and_is_monotonic():
    h, f = flat()
    a = run(h, f, B=1)
    areas = [burned_area_ha(a, t, CFG.cell_m).item() for t in (30, 60, 120, 240)]
    assert areas[0] > 0
    assert all(x <= y for x, y in zip(areas, areas[1:]))
    assert areas[-1] > areas[0]


def test_no_wind_flat_is_roughly_isotropic():
    h, f = flat()
    a = run(h, f, B=16, seed=1)
    e = torch.tensor([extent(a[i:i + 1], 180, (1, 0)) for i in range(16)]).mean()
    w = torch.tensor([extent(a[i:i + 1], 180, (-1, 0)) for i in range(16)]).mean()
    n = torch.tensor([extent(a[i:i + 1], 180, (0, 1)) for i in range(16)]).mean()
    s = torch.tensor([extent(a[i:i + 1], 180, (0, -1)) for i in range(16)]).mean()
    vals = torch.stack([e, w, n, s])
    assert vals.min() > 0
    assert (vals.max() - vals.min()) / vals.mean() < 0.25


def test_wind_pushes_fire_downwind():
    h, f = flat()
    a = run(h, f, B=8, wind=30.0, wdir=90.0, seed=2)  # vent vers l'est
    east = torch.tensor([extent(a[i:i + 1], 120, (1, 0)) for i in range(8)]).mean()
    west = torch.tensor([extent(a[i:i + 1], 120, (-1, 0)) for i in range(8)]).mean()
    assert east > 1.5 * west


def test_wind_direction_is_respected():
    h, f = flat()
    a = run(h, f, B=8, wind=30.0, wdir=0.0, seed=3)   # vent vers le nord
    north = torch.tensor([extent(a[i:i + 1], 120, (0, 1)) for i in range(8)]).mean()
    south = torch.tensor([extent(a[i:i + 1], 120, (0, -1)) for i in range(8)]).mean()
    assert north > 1.5 * south


def test_uphill_faster_than_downhill():
    h, f = flat()
    # le terrain monte vers l'est : 0.3 de pente (300 m de denivele pour ~1 km)
    cols = torch.arange(N, dtype=torch.float32)
    h = (cols - C).unsqueeze(0).repeat(N, 1) * 75.0
    a = run(h, f, B=8, seed=4)
    east = torch.tensor([extent(a[i:i + 1], 120, (1, 0)) for i in range(8)]).mean()
    west = torch.tensor([extent(a[i:i + 1], 120, (-1, 0)) for i in range(8)]).mean()
    assert east > 1.5 * west


def test_non_burnable_never_burns_and_blocks():
    h, f = flat()
    f[:, C + 4] = F.NON_BURNABLE          # mur incombustible a l'est
    a = run(h, f, B=4, wind=40.0, wdir=90.0, seed=5)
    assert torch.isinf(a[:, :, C + 4]).all()
    assert torch.isinf(a[:, :, C + 5:]).all()      # rien au-dela du mur (pas de saut)


def test_high_moisture_stops_spread():
    h, f = flat()
    a = run(h, f, moist=0.5)
    assert torch.isfinite(a).sum() == 1             # seule la cellule d'ignition


def test_more_moisture_burns_less():
    h, f = flat()
    dry = burned_area_ha(run(h, f, B=8, moist=0.05, seed=6), 240, CFG.cell_m).mean()
    wet = burned_area_ha(run(h, f, B=8, moist=0.22, seed=6), 240, CFG.cell_m).mean()
    assert dry > wet


def test_grass_spreads_faster_than_forest():
    h, _ = flat()
    ga = burned_area_ha(run(h, torch.full((N, N), F.GRASS), seed=7), 60, CFG.cell_m)
    fo = burned_area_ha(run(h, torch.full((N, N), F.BROADLEAF), seed=7), 60, CFG.cell_m)
    assert ga.item() > fo.item()


def test_deterministic_for_a_seed_and_differs_across_seeds():
    h, f = flat()
    a1 = run(h, f, wind=15, seed=11)
    a2 = run(h, f, wind=15, seed=11)
    a3 = run(h, f, wind=15, seed=12)
    assert torch.equal(a1, a2)
    assert not torch.equal(a1, a3)


def test_batch_scenarios_are_independent():
    h, f = flat()
    wind = torch.tensor([0.0, 40.0])
    wdir = torch.tensor([90.0, 90.0])
    a = run(h, f, B=2, wind=wind, wdir=wdir, seed=8)
    area = burned_area_ha(a, 120, CFG.cell_m)
    assert a.shape == (2, N, N)
    assert area[1] > area[0]


def test_suppression_mask_blocks_fire():
    h, f = flat()
    sup = torch.zeros(1, N, N, dtype=torch.bool)
    sup[:, :, C + 3] = True
    a = run(h, f, wind=40.0, wdir=90.0, suppress=sup, seed=9)
    assert torch.isinf(a[:, :, C + 3:]).all()


def test_runs_on_realistic_size_quickly():
    import time
    H = W = 192
    h = torch.zeros(H, W)
    f = torch.full((H, W), F.MAQUIS)
    ig = torch.zeros(1, H, W, dtype=torch.bool)
    ig[:, 96, 96] = True
    t0 = time.time()
    simulate(h, f, ig, 20.0, 45.0, 0.1,
             cfg=SpreadConfig(cell_m=290.0, dt_min=5.0, horizon_min=720.0),
             generator=torch.Generator().manual_seed(0))
    assert time.time() - t0 < 20


def test_tensor_burn_probability_matches_formula():
    # une cellule en feu, une voisine a l'est, sans vent ni pente :
    # p(1 pas) = 1 - exp(-ros0 * damp * dt / dist)
    h = torch.zeros(3, 3)
    f = torch.full((3, 3), F.MAQUIS, dtype=torch.long)
    ig = torch.zeros(4000, 3, 3, dtype=torch.bool)
    ig[:, 1, 0] = True
    cfg = SpreadConfig(cell_m=250.0, dt_min=5.0, horizon_min=5.0)
    a = simulate(h, f, ig, 0.0, 0.0, 0.0, cfg=cfg, generator=torch.Generator().manual_seed(0))
    measured = torch.isfinite(a[:, 1, 1]).float().mean().item()
    expected = 1 - math.exp(-F.BY_CODE[F.MAQUIS].ros0 * 5.0 / 250.0)
    assert abs(measured - expected) < 0.03
