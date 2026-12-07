"""Nettoyage unique des releves de feux DFCI (S01 + S02), selon docs/issues/fires-cleaning-plan.md.

Tous les consommateurs (dashboard, statistiques) lisent les feux par ce module, jamais
directement les shapefiles, pour que tous les chiffres reposent sur la meme base.

Regles (plan, section 1 et 2) :
- cle unique d'un depart = (ID_DDT2A, commune, heure du feu) ; deux lignes qui partagent
  ID_DDT2A mais pas la commune ou l'heure sont des feux distincts ;
- regle de survie quand plusieurs lignes partagent la cle : SOURCE (DDT2A > ONF > OPENDFCI2A >
  PROMETHEE), puis cause renseignee, puis SURFACE > 0, puis premiere ligne du fichier ;
- SURFACE du fichier 1973-1980 en m2 -> divisee par 10 000 ; autres fichiers deja en hectares.

Les contours (1990-2024) suivent la meme cle : les polygones qui la partagent sont les parties
d'un meme feu (geometries unies, surfaces sommees).
"""
from __future__ import annotations

import datetime as dt
import glob

import pandas as pd
import shapefile
import shapely
from pyproj import Transformer
from shapely.geometry import shape
from shapely.ops import unary_union

from .paths import CONTOURS, FIRE_DIR

POINT_FILES = (  # (nom de fichier, periode, unite de SURFACE)
    ("L_DFCI_DEPART_FEUX_1973-1980_P_02A", "S01 1973-1980", "m2"),
    ("L_DFCI_DEPART_FEUX_1981-1989_P_02A", "S01 1981-1989", "ha"),
    ("L_DFCI_DEPART_FEUX_1990-2024_P_02A", "S02 1990-2024", "ha"),
)
SOURCE_RANK = {"DDT2A": 0, "ONF": 1, "OPENDFCI2A": 2, "PROMETHEE": 3, "PROMETHE": 3}
TYPE_FEU_KEY = {"FF": "FORET", "FORET": "FORET", "AFERPU": "AUTRE_VEGETATION",
                "VEGETATION": "AUTRE_VEGETATION", "FV": "AUTRE_VEGETATION"}

CLEANING_REPORT: dict = {}

_cache: dict = {}
_TR = None


def _transformer():
    global _TR
    if _TR is None:
        _TR = Transformer.from_crs(2154, 4326, always_xy=True)
    return _TR


def parse_date(s: str):
    try:
        return dt.date.fromisoformat(s)
    except (TypeError, ValueError):
        return None


def fire_key(rec: dict) -> tuple:
    return (rec["ID_DDT2A"], rec["COMMUNE"], rec["HEURE_FEU"])


def survival_rank(rec: dict, file_order: int) -> tuple:
    cause_known = str(rec.get("CAUSE", "")).strip() not in ("", "0")
    surface_pos = float(rec.get("SURFACE") or 0) > 0
    return (SOURCE_RANK.get(rec.get("SOURCE", ""), len(SOURCE_RANK)), not cause_known, not surface_pos, file_order)


def dedup_points(rows: list[dict]) -> tuple[list[dict], dict]:
    """rows : dicts bruts (champs DBF) avec '_order' (ordre dans le fichier).

    Retourne (lignes retenues, compteurs). Chaque ligne retenue porte '_n_merged' et '_note'.
    """
    groups: dict = {}
    for r in rows:
        groups.setdefault(fire_key(r), []).append(r)
    kept, n_identical, n_survival = [], 0, 0
    for parts in groups.values():
        if len(parts) == 1:
            best, note = parts[0], ""
        else:
            attrs = {tuple(sorted((k, v) for k, v in p.items() if not k.startswith("_"))) for p in parts}
            best = min(parts, key=lambda p: survival_rank(p, p["_order"]))
            if len(attrs) == 1:
                n_identical += 1
                note = f"{len(parts)} lignes identiques fusionnees"
            else:
                n_survival += 1
                note = f"{len(parts)} lignes, retenue par regle de survie (SOURCE={best.get('SOURCE', '')})"
        kept.append({**best, "_n_merged": len(parts), "_note": note})

    by_id: dict = {}
    for k in groups:
        by_id.setdefault(k[0], set()).add(k)
    n_distinct = sum(1 for ks in by_id.values() if len(ks) > 1)
    counts = {"raw_rows": len(rows), "kept": len(kept), "dropped": len(rows) - len(kept),
              "groups_identical": n_identical, "groups_survival_rule": n_survival,
              "id_groups_kept_as_distinct_fires": n_distinct}
    return kept, counts


def _read_points() -> list[dict]:
    tr = _transformer()
    rows = []
    for fname, periode, unit in POINT_FILES:
        path = glob.glob(str(FIRE_DIR / "*" / fname) + ".shp")[0]
        rd = shapefile.Reader(path)
        for i, (rec, shp) in enumerate(zip(rd.records(), rd.shapes())):
            d = rec.as_dict()
            if shp.points:
                lon, lat = tr.transform(shp.points[0][0], shp.points[0][1])
            else:
                lon = lat = float("nan")
            d.update(_order=i, _periode=periode, _unit=unit, _lon=lon, _lat=lat)
            rows.append(d)
    return rows


def load_points(include_s01: bool = True) -> pd.DataFrame:
    """Departs de feu nettoyes, une ligne par feu.

    include_s01=False ne garde que S02 (1990-2024), periode des contours et des KPI.
    """
    if "points" not in _cache:
        raw = _read_points()
        report = {}
        frames = []
        for _, periode, _ in POINT_FILES:
            kept, counts = dedup_points([r for r in raw if r["_periode"] == periode])
            report[periode] = counts
            frames.extend(kept)
        report["total"] = {k: sum(report[p][k] for _f, p, _u in POINT_FILES)
                           for k in ("raw_rows", "kept", "dropped")}
        n_m2 = sum(1 for r in frames if r["_unit"] == "m2")
        report["surface_m2_to_ha_rows"] = n_m2
        CLEANING_REPORT["points"] = report
        _cache["points"] = pd.DataFrame({
            "fire_id": ["|".join(fire_key(r)) for r in frames],
            "id_ddt2a": [r["ID_DDT2A"] for r in frames],
            "date": [parse_date(r["DATE_FEU"]) for r in frames],
            "heure": [r["HEURE_FEU"] for r in frames],
            "commune": [r["COMMUNE"] for r in frames],
            "insee_com": [r.get("INSEE_COM") for r in frames],
            "lon": [r["_lon"] for r in frames],
            "lat": [r["_lat"] for r in frames],
            "area_ha": [float(r["SURFACE"] or 0) / (10_000 if r["_unit"] == "m2" else 1) for r in frames],
            "surface_unite_source": [r["_unit"] for r in frames],
            "type_feu_key": [TYPE_FEU_KEY.get(r.get("TYPE_FEU", ""), r.get("TYPE_FEU", "")) for r in frames],
            "cause_key": [r["CAUSE"] if str(r.get("CAUSE", "")).strip() not in ("", "0") else "inconnue"
                          for r in frames],
            "source_key": [r.get("SOURCE") or None for r in frames],
            "periode_origine": [r["_periode"] for r in frames],
            "n_rows_merged": [r["_n_merged"] for r in frames],
            "dedup_note": [r["_note"] for r in frames],
        })
    df = _cache["points"]
    if not include_s01:
        df = df[df["periode_origine"] == "S02 1990-2024"]
    return df.reset_index(drop=True).copy()


def group_contour_parts(recs: list[dict]) -> dict:
    """{cle: [indices]} ; parties d'un meme feu = meme (ID_DDT2A, commune, heure)."""
    groups: dict = {}
    for i, d in enumerate(recs):
        groups.setdefault(fire_key(d), []).append(i)
    return groups


def load_contours() -> pd.DataFrame:
    """Contours 1990-2024 nettoyes, une ligne par feu (geometrie WGS84 lon/lat)."""
    if "contours" not in _cache:
        tr = _transformer()
        rd = shapefile.Reader(str(CONTOURS))
        recs, geoms = [], []
        for rec, shp in zip(rd.records(), rd.shapes()):
            recs.append(rec.as_dict())
            g = shape(shp.__geo_interface__).buffer(0)
            geoms.append(shapely.transform(g, lambda x, y: tr.transform(x, y), interleaved=False))
        groups = group_contour_parts(recs)
        rows = []
        for key, idx in groups.items():
            d0 = recs[idx[0]]
            rows.append({
                "fire_id": "|".join(key), "id_ddt2a": d0["ID_DDT2A"], "date": parse_date(d0["DATE_FEU"]),
                "date_raw": d0["DATE_FEU"], "heure": d0["HEURE_FEU"], "commune": d0["COMMUNE"],
                "area_ha": float(sum(recs[i]["SURFACE"] for i in idx)),
                "geometry": unary_union([geoms[i] for i in idx]), "n_parts": len(idx),
            })
        CLEANING_REPORT["contours"] = {"raw_rows": len(recs), "fires": len(rows),
                                       "multi_part_fires": sum(1 for r in rows if r["n_parts"] > 1)}
        _cache["contours"] = pd.DataFrame(rows)
    return _cache["contours"].copy()
