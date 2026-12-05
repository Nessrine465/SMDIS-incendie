"""Outils communs aux générateurs des fichiers dashboard/data/raw_kpi_*.json.

Les feux se chargent par deux fonctions seulement : load_fires() pour les points de départ
déclarés, load_contours() pour les contours finaux. Les deux passent par le nettoyage commun.
"""
from __future__ import annotations

import argparse
import json
import math
import sys
import tempfile
from functools import lru_cache
from pathlib import Path

REPO = Path(__file__).resolve().parents[2]
sys.path.insert(0, str(REPO / "sim"))

import numpy as np  # noqa: E402

from firesim import coverage as COV  # noqa: E402
from firesim import paths as P  # noqa: E402

DATA = REPO / "dashboard" / "data"


# ----------------------------------------------------------------------------- feux
# Lecture des feux : sim/firesim/fires_clean.py (plan dans docs/issues/fires-cleaning-plan.md).
# Le jour d'un feu est le champ `date` nettoyé (DATE_FEU), partout.
def _iso(d):
    return d.isoformat() if d is not None else None


@lru_cache(maxsize=None)
def _clean_points():
    from firesim import fires_clean as F

    df = F.load_points(include_s01=False)
    return tuple({"id": r.id_ddt2a, "fire_id": r.fire_id, "date": _iso(r.date), "heure": r.heure,
                  "commune": r.commune, "surface": float(r.area_ha),
                  "type_feu": "FF" if r.type_feu_key == "FORET" else "AUTRE",
                  "mois": r.date.month if r.date is not None else None, "lon": r.lon, "lat": r.lat,
                  "n_rows_merged": int(r.n_rows_merged)}
                 for r in df.itertuples(index=False))


@lru_cache(maxsize=None)
def _raw_point_ids():
    import shapefile

    return tuple(rec["ID_DDT2A"] for rec in shapefile.Reader(str(P.POINTS)).records())


def load_fires() -> list[dict]:
    """Départs de feu 1990-2024 (2A) nettoyés : un élément par feu, en lon/lat."""
    return list(_clean_points())


def raw_point_ids() -> list[str]:
    """ID_DDT2A de chaque ligne brute du fichier de points. Sert seulement à compter les doublons."""
    return list(_raw_point_ids())


@lru_cache(maxsize=None)
def _clean_contours():
    from firesim import fires_clean as F

    df = F.load_contours()
    return tuple({"key": r.fire_id, "date": _iso(r.date), "heure": r.heure, "commune": r.commune,
                  "surface": float(r.area_ha), "geom": r.geometry}
                 for r in df.itertuples(index=False))


def load_contours() -> list[dict]:
    """Contours finaux 1990-2024 (2A) nettoyés : un élément par feu, parties unies, surfaces additionnées."""
    return list(_clean_contours())


# ----------------------------------------------------------------------------- temps de trajet
class Travel:
    """Temps de trajet depuis la caserne la plus proche, sur le graphe routier de world.json.

    Mêmes vitesses et même liaison hors route que sim/firesim/coverage.py.
    """

    def __init__(self):
        self.world = COV.load_world(P.WORLD)
        self.grid = COV.grid_of(self.world)
        self.g, self.xy = COV.build_graph(self.world, self.grid)
        self.tn, _ = COV.station_node_times(self.g, self.world["stations"])
        self.burn, _ = COV.burnable_mask(self.world)
        self.rr, self.cc = np.nonzero(self.burn)
        cxy = COV.cell_centers(self.grid, self.rr, self.cc)
        self.tmin_cells = COV.CellLinker(self.xy, cxy).times(self.tn) / 60.0

    def raster(self) -> np.ndarray:
        """Grille [ny, nx] en minutes. NaN hors des cellules combustibles."""
        full = np.full((self.grid.ny, self.grid.nx), np.nan)
        full[self.rr, self.cc] = self.tmin_cells
        return full

    def at_lonlat(self, lonlat) -> np.ndarray:
        """Minutes jusqu'au point exact, avec liaison hors route depuis ce point."""
        arr = np.asarray(lonlat, dtype=float).reshape(-1, 2)
        pxy = COV.node_xy(self.grid, arr)
        return COV.CellLinker(self.xy, pxy).times(self.tn) / 60.0


_TRAVEL = None


def travel() -> Travel:
    global _TRAVEL
    if _TRAVEL is None:
        _TRAVEL = Travel()
    return _TRAVEL


# ----------------------------------------------------------------------------- utilitaires
def haversine_km(lat1, lon1, lat2, lon2):
    lat1, lon1, lat2, lon2 = map(np.radians, (lat1, lon1, lat2, lon2))
    a = np.sin((lat2 - lat1) / 2) ** 2 + np.cos(lat1) * np.cos(lat2) * np.sin((lon2 - lon1) / 2) ** 2
    return 6371.0088 * 2 * np.arcsin(np.sqrt(a))


def bootstrap_mean_diff(a, b, n_boot=5000, seed=0):
    """IC 95 % de mean(a) - mean(b), par bootstrap indépendant sur chaque groupe."""
    rng = np.random.default_rng(seed)
    a, b = np.asarray(a, float), np.asarray(b, float)
    d = np.array([rng.choice(a, len(a)).mean() - rng.choice(b, len(b)).mean() for _ in range(n_boot)])
    lo, hi = np.percentile(d, [2.5, 97.5])
    return float(a.mean() - b.mean()), float(lo), float(hi)


def write_json(out_dir: Path, rel: str, obj) -> Path:
    p = Path(out_dir) / rel
    p.parent.mkdir(parents=True, exist_ok=True)
    p.write_text(json.dumps(obj, indent=1, ensure_ascii=False))
    return p


# ----------------------------------------------------------------------------- comparaison
def compare(new, old, rel_tol=0.0, abs_tol=0.0):
    """Compare deux JSON en profondeur. Renvoie des compteurs et la liste des écarts."""
    stats = {"num_equal": 0, "num_close": 0, "num_diff": 0, "text_equal": 0, "text_diff": 0,
             "missing_in_new": 0, "extra_in_new": 0}
    diffs = []

    def walk(a, b, path):
        if isinstance(b, dict):
            if not isinstance(a, dict):
                stats["missing_in_new"] += 1
                diffs.append((path, "type", None, None))
                return
            for k in b:
                if k not in a:
                    stats["missing_in_new"] += 1
                    diffs.append((f"{path}.{k}", "absent", None, None))
                else:
                    walk(a[k], b[k], f"{path}.{k}")
            for k in a:
                if k not in b:
                    stats["extra_in_new"] += 1
            return
        if isinstance(b, list):
            if not isinstance(a, list) or len(a) != len(b):
                stats["num_diff"] += 1
                diffs.append((path, "longueur", len(a) if isinstance(a, list) else None, len(b)))
                return
            for i, (x, y) in enumerate(zip(a, b)):
                walk(x, y, f"{path}[{i}]")
            return
        if isinstance(b, bool) or b is None or isinstance(b, str):
            key = "text" if isinstance(b, str) else "num"
            if a == b:
                stats[f"{key}_equal"] += 1
            else:
                stats[f"{key}_diff"] += 1
                diffs.append((path, key, str(a)[:80], str(b)[:80]))
            return
        if isinstance(b, (int, float)) and isinstance(a, (int, float)) and not isinstance(a, bool):
            if a == b:
                stats["num_equal"] += 1
            elif math.isclose(a, b, rel_tol=rel_tol, abs_tol=abs_tol):
                stats["num_close"] += 1
                diffs.append((path, "proche", a, b))
            else:
                stats["num_diff"] += 1
                diffs.append((path, "num", a, b))
            return
        stats["num_diff"] += 1
        diffs.append((path, "type", str(a)[:40], str(b)[:40]))

    walk(new, old, "$")
    return stats, diffs


def cli(rel: str, build, doc: str):
    """Options communes : --out DIR (par défaut un dossier temporaire), --compare (écart avec le fichier existant)."""
    ap = argparse.ArgumentParser(description=doc)
    ap.add_argument("--out", type=Path, default=None, help="dossier de sortie (par défaut : temporaire)")
    ap.add_argument("--compare", action="store_true", help="comparer au fichier existant de dashboard/data")
    a = ap.parse_args()
    out_dir = a.out or Path(tempfile.mkdtemp(prefix="raw_kpi_"))
    obj = build()
    p = write_json(out_dir, rel, obj)
    print(f"écrit {p}")
    if a.compare:
        report_compare(rel, obj)
    return obj


def report_compare(rel: str, obj, rel_tol=1e-3, abs_tol=0.051):
    old = json.loads((DATA / rel).read_text())
    stats, diffs = compare(obj, old, rel_tol=rel_tol, abs_tol=abs_tol)
    print(f"[{rel}] {stats}")
    for d in diffs[:25]:
        print("   ", d)
    if len(diffs) > 25:
        print(f"    ... {len(diffs) - 25} écarts de plus")
    return stats, diffs
