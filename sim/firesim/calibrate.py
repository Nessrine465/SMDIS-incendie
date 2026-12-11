"""Calibration du modele de propagation sur les contours de feux reels (DDTM 2A, 1990-2024).

Fonctions pures (testees dans tests/test_calibrate.py) :
  - rasterize_geom_lonlat : polygone lon/lat -> masque booleen sur la grille du monde
  - iou, sorensen, log10_area_ratio : metriques
  - area_matched_footprint : empreinte simulee = les N premieres cellules atteintes
Fonctions d'E/S et de simulation : load_fires, load_station_weather, evaluate_params, ...

Lire docs/calibration.md pour les hypotheses et les limites.
"""
from __future__ import annotations

import contextlib
import csv
import gzip
import json
import math
from dataclasses import dataclass, field
from pathlib import Path

import numpy as np
import rasterio.features
import shapefile
import shapely
import torch
from pyproj import Transformer
from shapely.geometry import Point, shape
from shapely.ops import unary_union

from . import fuel as fuel_mod
from . import spread
from .geo import Grid
from .realworld import Projector, transform_for

from .paths import CONTOURS, FIRE_DIR, POINTS, WEATHER_GZ, WORLD  # noqa: F401


# ----------------------------------------------------------------------------- fonctions pures
def grid_from_meta(meta: dict) -> Grid:
    b = meta["bbox"]
    return Grid(b[0], b[1], b[2], b[3], meta["nx"], meta["ny"], meta["cell_m"])


def rasterize_geom_lonlat(geom, grid: Grid, proj: Projector | None = None) -> np.ndarray:
    """Masque booleen [ny, nx] des cellules dont le centre est dans `geom` (lon/lat)."""
    proj = proj or Projector(grid)
    g = proj.geom_to_xy(geom)
    out = rasterio.features.rasterize([(g, 1)], out_shape=(grid.ny, grid.nx),
                                      transform=transform_for(grid), fill=0, dtype="uint8")
    return out.astype(bool)


def iou(a: np.ndarray, b: np.ndarray) -> float:
    a, b = np.asarray(a, bool), np.asarray(b, bool)
    u = (a | b).sum()
    return float((a & b).sum() / u) if u else 1.0


def sorensen(a: np.ndarray, b: np.ndarray) -> float:
    a, b = np.asarray(a, bool), np.asarray(b, bool)
    s = a.sum() + b.sum()
    return float(2 * (a & b).sum() / s) if s else 1.0


def log10_area_ratio(sim_ha: float, real_ha: float) -> float:
    """log10(simule / reel), avec plancher pour eviter -inf."""
    return math.log10(max(sim_ha, 1e-3) / max(real_ha, 1e-3))


def area_matched_footprint(arrival: np.ndarray, n_cells: int) -> np.ndarray:
    """Empreinte des `n_cells` premieres cellules atteintes (arrival fini, tri stable).

    Compare la FORME independamment de la duree inconnue. Si moins de n_cells cellules
    sont atteintes, toutes le sont (le manque est alors penalise par l'IoU).
    """
    flat = arrival.ravel()
    reached = np.flatnonzero(np.isfinite(flat))
    out = np.zeros(flat.shape, bool)
    if n_cells <= 0 or reached.size == 0:
        return out.reshape(arrival.shape)
    order = reached[np.argsort(flat[reached], kind="stable")]
    out[order[:n_cells]] = True
    return out.reshape(arrival.shape)


def bootstrap_ci(x, n=4000, seed=0, alpha=0.05):
    """Moyenne et IC bootstrap (percentile) sur les feux."""
    x = np.asarray(x, float)
    rng = np.random.default_rng(seed)
    means = x[rng.integers(0, len(x), size=(n, len(x)))].mean(1)
    return float(x.mean()), float(np.quantile(means, alpha / 2)), float(np.quantile(means, 1 - alpha / 2))


# ----------------------------------------------------------------------------- donnees
@dataclass
class Fire:
    fid: str
    year: int
    date: str
    hour: str
    commune: str
    area_ha: float          # surface declaree (champ SURFACE, somme des parties)
    ign_lonlat: tuple
    ign_source: str         # "point" | "centroide"
    footprint: np.ndarray = field(repr=False, default=None)  # [ny, nx] bool
    ign_cell: tuple = (0, 0)
    wind_kmh: float | None = None       # vent maxi horaire du jour, stations proches
    wind_to_deg: float | None = None    # direction VERS laquelle le vent souffle
    tx: float | None = None


def _to_lonlat(geom, tr: Transformer):
    return shapely.transform(geom, lambda a: np.column_stack(tr.transform(a[:, 0], a[:, 1])))


def _hhmm(s: str) -> int:
    try:
        h, m = s.split(":")
        return int(h) * 60 + int(m)
    except Exception:
        return 0


def load_fires(grid: Grid, min_ha=50.0, max_ha=5000.0) -> list[Fire]:
    tr = Transformer.from_crs(2154, 4326, always_xy=True)
    proj = Projector(grid)
    pr = shapefile.Reader(str(POINTS))
    pts = []
    for rec, shp in zip(pr.records(), pr.shapes()):
        d = rec.as_dict()
        lon, lat = tr.transform(shp.points[0][0], shp.points[0][1])
        pts.append((d["DATE_FEU"], d["HEURE_FEU"], Point(lon, lat)))
    cr = shapefile.Reader(str(CONTOURS))
    groups: dict = {}
    for i, (rec, shp) in enumerate(zip(cr.records(), cr.shapes())):
        d = rec.as_dict()
        key = d["ID_DDT2A"] if d["PROMETHEE"] not in ("0", "") else f"{d['ID_DDT2A']}#{d['COMMUNE']}#{i}"
        g = _to_lonlat(shape(shp.__geo_interface__).buffer(0), tr)
        groups.setdefault(key, []).append((d, g))
    fires = []
    for key, parts in groups.items():
        d0 = parts[0][0]
        area = sum(p[0]["SURFACE"] for p in parts)
        if not (min_ha <= area <= max_ha):
            continue
        geom = unary_union([p[1] for p in parts])
        c = geom.centroid
        if not (grid.lon_min < c.x < grid.lon_max and grid.lat_min < c.y < grid.lat_max):
            continue
        fp = rasterize_geom_lonlat(geom, grid, proj)
        zone = geom.buffer(0.003)  # ~300 m
        cand = [p for p in pts if p[0] == d0["DATE_FEU"] and zone.contains(p[2])]
        if cand:
            cand.sort(key=lambda p: abs(_hhmm(p[1]) - _hhmm(d0["HEURE_FEU"])))
            ign, src = cand[0][2], "point"
        else:
            ign = c if geom.contains(c) else geom.representative_point()
            src = "centroide"
        r, cc = grid.lonlat_to_cell(ign.x, ign.y)
        if not (0 <= r < grid.ny and 0 <= cc < grid.nx) or fp.sum() == 0:
            continue
        fires.append(Fire(fid=key, year=int(d0["AN_FEU"]), date=d0["DATE_FEU"], hour=d0["HEURE_FEU"],
                          commune=d0["COMMUNE"], area_ha=float(area), ign_lonlat=(ign.x, ign.y),
                          ign_source=src, footprint=fp, ign_cell=(r, cc)))
    fires.sort(key=lambda f: -f.area_ha)
    return fires


def load_station_weather(dates, path: Path = WEATHER_GZ) -> dict:
    """{AAAAMMJJ: [(lat, lon, FXY m/s, DXY deg-d'ou, TX, nom), ...]} pour les dates demandees."""
    wanted = {d.replace("-", "") for d in dates}
    out: dict = {}
    with gzip.open(path, "rt") as f:
        for row in csv.DictReader(f, delimiter=";"):
            d = row["AAAAMMJJ"]
            if d in wanted and row["FXY"] and row["DXY"]:
                tx = float(row["TX"]) if row["TX"] else float("nan")
                out.setdefault(d, []).append((float(row["LAT"]), float(row["LON"]), float(row["FXY"]),
                                              float(row["DXY"]), tx, row["NOM_USUEL"]))
    return out


def attach_weather(fires: list[Fire], wx: dict, k=3) -> None:
    """Vent du jour = moyenne (vitesse) des k stations les plus proches, direction de la plus proche.

    FXY = maximum quotidien du vent moyen sur 10 min a 10 m : proxy du vent de l'apres-midi
    du feu, plutot ELEVE par rapport au vent a mi-flamme. Direction meteo (d'ou) -> vers ou : +180.
    """
    for f in fires:
        rows = wx.get(f.date.replace("-", ""), [])
        if not rows:
            continue
        lon, lat = f.ign_lonlat
        rows = sorted(rows, key=lambda r: (r[0] - lat) ** 2 + ((r[1] - lon) * math.cos(math.radians(lat))) ** 2)
        near = rows[:k]
        f.wind_kmh = float(np.mean([r[2] for r in near]) * 3.6)
        f.wind_to_deg = (near[0][3] + 180.0) % 360.0
        tx = [r[4] for r in near if not math.isnan(r[4])]
        f.tx = float(np.mean(tx)) if tx else None


# ----------------------------------------------------------------------------- parametres
@dataclass
class Params:
    """Multiplicateurs globaux. Defaut = valeurs actuelles de spread.py / fuel.py."""
    ros_grass: float = 1.0
    ros_maquis: float = 1.0
    ros_broadleaf: float = 1.0
    ros_conifer: float = 1.0
    k_wind: float = spread.K_WIND
    k_slope: float = spread.K_SLOPE
    moist_scale: float = 1.0

    def ros_scales(self):
        return [0.0, self.ros_grass, self.ros_maquis, self.ros_broadleaf, self.ros_conifer]

    def to_dict(self):
        return {k: float(v) for k, v in self.__dict__.items()}


BOUNDS = {"ros_grass": (0.1, 4.0), "ros_maquis": (0.1, 4.0), "ros_broadleaf": (0.1, 6.0),
          "ros_conifer": (0.1, 6.0), "k_wind": (0.01, 0.15), "k_slope": (0.5, 8.0),
          "moist_scale": (0.5, 1.8)}
LOG_PARAMS = {"ros_grass", "ros_maquis", "ros_broadleaf", "ros_conifer"}


def sample_params(rng: np.random.Generator) -> Params:
    kw = {}
    for k, (lo, hi) in BOUNDS.items():
        kw[k] = (float(math.exp(rng.uniform(math.log(lo), math.log(hi)))) if k in LOG_PARAMS
                 else float(rng.uniform(lo, hi)))
    return Params(**kw)


def perturb_params(p: Params, rng: np.random.Generator, scale=0.25) -> Params:
    kw = {}
    for k, v in p.to_dict().items():
        lo, hi = BOUNDS[k]
        kw[k] = float(min(max(v * math.exp(rng.normal(0, scale)), lo), hi))
    return Params(**kw)


@contextlib.contextmanager
def scaled_fuel(scales):
    """Remplace temporairement fuel.tables() (ros0 multiplie par classe) sans toucher fuel.py."""
    orig = fuel_mod.tables

    def patched(n_codes=None):
        ros0, burn, mext = orig(n_codes)
        return [r * (scales[i] if i < len(scales) else 1.0) for i, r in enumerate(ros0)], burn, mext

    fuel_mod.tables = patched
    try:
        yield
    finally:
        fuel_mod.tables = orig


# ----------------------------------------------------------------------------- monde
class World:
    def __init__(self, path: Path = WORLD):
        w = json.loads(Path(path).read_text())
        self.grid = grid_from_meta(w["meta"])
        shp = (self.grid.ny, self.grid.nx)
        self.height = np.array(w["heightmap"], np.float32).reshape(shp)
        self.fuel = np.array(w["fuel"], np.int64).reshape(shp)
        self.mask = np.array(w["mask"], bool).reshape(shp)


# ----------------------------------------------------------------------------- scenarios
@dataclass
class Scenarios:
    wind_kmh: np.ndarray       # [B]
    wind_to_deg: np.ndarray
    moisture: np.ndarray       # [B] avant moist_scale
    duration_min: np.ndarray   # [B]


def draw_scenarios(fire: Fire | None, B: int, rng: np.random.Generator, mode="station") -> Scenarios:
    """Ensemble meteo + duree.

    mode "station" : vent = vent du jour (stations proches) * lognormal(sigma 0.3), direction +- 35 deg
    (bruit gaussien) ; mode "prior" : vent lognormal(mediane 22 km/h, sigma 0.5), direction 50 % uniforme +
    50 % von Mises(kappa 1.5) centree sur 90 deg (vers l'est).
    Humidite du combustible fin : U(0.05, 0.12). Duree : lognormale mediane 6 h, sigma 0.6, bornee 1-12 h.
    """
    if mode == "station" and fire is not None and fire.wind_kmh is not None:
        spd = fire.wind_kmh * np.exp(rng.normal(0, 0.3, B))
        ang = (fire.wind_to_deg + rng.normal(0, 35.0, B)) % 360.0
    else:
        spd = 22.0 * np.exp(rng.normal(0, 0.5, B))
        unif = rng.uniform(0, 360, B)
        vm = np.degrees(rng.vonmises(math.radians(90.0), 1.5, B)) % 360.0
        ang = np.where(rng.random(B) < 0.5, unif, vm)
    moist = rng.uniform(0.05, 0.12, B)
    dur = np.clip(360.0 * np.exp(rng.normal(0, 0.6, B)), 60.0, 720.0)
    return Scenarios(np.clip(spd, 2.0, 90.0), ang, moist, dur)


# ----------------------------------------------------------------------------- simulation d'un feu
def crop_window(fire: Fire, grid: Grid, margin=25):
    rr, cc = np.nonzero(fire.footprint)
    r0 = min(rr.min(), fire.ign_cell[0]) - margin
    r1 = max(rr.max(), fire.ign_cell[0]) + margin + 1
    c0 = min(cc.min(), fire.ign_cell[1]) - margin
    c1 = max(cc.max(), fire.ign_cell[1]) + margin + 1
    return max(r0, 0), min(r1, grid.ny), max(c0, 0), min(c1, grid.nx)


@dataclass
class FireResult:
    fid: str
    sorensen: float          # moyenne sur l'ensemble, forme a surface egalee
    iou: float
    log_ratio_med: float     # mediane sur l'ensemble de log10(surface simulee a duree D / reelle)
    log_ratio_all: list
    sim_area_ha: list
    cover: float             # part du reel qui est brulable dans le monde (plafond d'IoU)
    sorensen_best: float     # meilleur scenario de l'ensemble (oracle sur le vent)


def simulate_fire(world: World, fire: Fire, params: Params, sc: Scenarios, seed: int) -> FireResult:
    g = world.grid
    r0, r1, c0, c1 = crop_window(fire, g)
    h = torch.from_numpy(world.height[r0:r1, c0:c1])
    fu = world.fuel[r0:r1, c0:c1]
    real = fire.footprint[r0:r1, c0:c1] & (fu > 0)
    n_real = int(real.sum())
    B = len(sc.wind_kmh)
    ign = torch.zeros(B, r1 - r0, c1 - c0, dtype=torch.bool)
    ir, ic = fire.ign_cell[0] - r0, fire.ign_cell[1] - c0
    if fu[ir, ic] == 0:  # cellule non brulable : plus proche cellule brulable (de preference dans le reel)
        cand = np.argwhere(real) if n_real else np.argwhere(fu > 0)
        d = ((cand - np.array([ir, ic])) ** 2).sum(1)
        ir, ic = cand[d.argmin()]
    ign[:, ir, ic] = True
    cfg = spread.SpreadConfig(cell_m=g.cell_m, dt_min=5.0, horizon_min=720.0,
                              k_wind=params.k_wind, k_slope=params.k_slope)
    gen = torch.Generator().manual_seed(seed)
    with scaled_fuel(params.ros_scales()):
        arr = spread.simulate(h, torch.from_numpy(fu), ign,
                              torch.tensor(sc.wind_kmh, dtype=torch.float32),
                              torch.tensor(sc.wind_to_deg, dtype=torch.float32),
                              torch.tensor(sc.moisture * params.moist_scale, dtype=torch.float32),
                              cfg, generator=gen)
    arr = arr.numpy()
    sor, io, lr, areas = [], [], [], []
    for b in range(B):
        fp = area_matched_footprint(arr[b], n_real)
        sor.append(sorensen(fp, real))
        io.append(iou(fp, real))
        a = float((arr[b] <= sc.duration_min[b]).sum()) * g.cell_m ** 2 / 1e4
        areas.append(a)
        lr.append(log10_area_ratio(a, fire.area_ha))
    cover = n_real / max(int(fire.footprint[r0:r1, c0:c1].sum()), 1)
    return FireResult(fire.fid, float(np.mean(sor)), float(np.mean(io)), float(np.median(lr)), lr, areas,
                      cover, float(np.max(sor)))


def evaluate_params(world: World, fires: list[Fire], params: Params, B=6, mode="station", seed=0,
                    scen_cache: dict | None = None) -> list[FireResult]:
    """Scenarios fixes par feu : memes tirages pour tous les jeux de parametres (comparaison appariee)."""
    out = []
    for i, f in enumerate(fires):
        key = (f.fid, B, mode, seed)
        if scen_cache is not None and key in scen_cache:
            sc = scen_cache[key]
        else:
            sc = draw_scenarios(f, B, np.random.default_rng(1000 * seed + i + 7), mode)
            if scen_cache is not None:
                scen_cache[key] = sc
        out.append(simulate_fire(world, f, params, sc, seed=seed * 7919 + i))
    return out


AREA_WEIGHT = 0.2


def fire_score(r: FireResult) -> float:
    """Score par feu : Sorensen (forme) - 0.2 * |log10 du rapport de surfaces|."""
    return r.sorensen - AREA_WEIGHT * abs(r.log_ratio_med)


def objective(results: list[FireResult]) -> float:
    return float(np.mean([fire_score(r) for r in results]))


def random_search(world, fires, n_random=40, n_refine=20, B=6, seed=0, mode="station", log=print):
    rng = np.random.default_rng(seed)
    cache: dict = {}
    base = Params()
    best, best_s = base, objective(evaluate_params(world, fires, base, B, mode, scen_cache=cache))
    log(f"  defaut J={best_s:.4f}")
    hist = [(base.to_dict(), best_s)]
    for i in range(n_random):
        p = sample_params(rng)
        s = objective(evaluate_params(world, fires, p, B, mode, scen_cache=cache))
        hist.append((p.to_dict(), s))
        if s > best_s:
            best, best_s = p, s
            log(f"  rand {i}: J={s:.4f}")
    for i in range(n_refine):
        p = perturb_params(best, rng, scale=0.2 if i < n_refine // 2 else 0.1)
        s = objective(evaluate_params(world, fires, p, B, mode, scen_cache=cache))
        hist.append((p.to_dict(), s))
        if s > best_s:
            best, best_s = p, s
            log(f"  refine {i}: J={s:.4f}")
    return best, best_s, hist
