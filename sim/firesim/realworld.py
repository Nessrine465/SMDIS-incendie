"""Construit le monde REEL de la Corse-du-Sud a partir de donnees ouvertes.

Sources (voir data/world-raw/PROVENANCE.md) :
  - routes, pistes, casernes, points d'eau : OpenStreetMap (extrait Geofabrik, ODbL)
  - altitude : Copernicus DEM GLO-30 (30 m)
  - vegetation : IGN BD FORET v2 (FORMATION_VEGETALE), Lambert-93
  - limites communales : IGN ADMIN EXPRESS (communes_2A.geojson)

Sortie : meme contrat que le monde synthetique (voir world.py), `synthetic: false`.
Les moyens (vehicules) des casernes sont un jeu PAR DEFAUT : OSM ne les contient pas.
"""
from __future__ import annotations

import glob
import json
import math
from collections import Counter, defaultdict
from pathlib import Path

import numpy as np
import rasterio
import rasterio.features
import rasterio.merge
import shapefile
import shapely
from pyproj import Transformer
from rasterio.transform import Affine
from shapely.geometry import shape

from . import fuel as F
from .geo import R_EARTH, Grid, grid_from_center

ROUTE = {"motorway", "motorway_link", "trunk", "trunk_link", "primary", "primary_link",
         "secondary", "secondary_link", "tertiary", "tertiary_link"}
SECOND = {"unclassified", "residential", "living_street", "service"}
PISTE = {"track"}
RANK = {"route": 3, "secondaire": 2, "piste": 1}
WATER_EMERGENCY = {"water_tank", "fire_hydrant", "fire_water_pond", "suction_point"}
DEFAULT_UNITS = ["CCF", "CCF", "VLHR", "VSAV"]


def road_class(tags):
    hw = tags.get("highway")
    if hw is None or tags.get("access") == "no":
        return None
    if hw in ROUTE:
        return "route"
    if hw in SECOND:
        if hw == "service" and tags.get("service") in ("driveway", "parking_aisle", "drive-through"):
            return None
        return "secondaire"
    if hw in PISTE:
        return "piste"
    return None


def fuel_code(g11: str, tfv: str):
    g, t = g11.lower(), tfv.lower()
    if g == "lande":
        return F.MAQUIS
    if g.startswith("formation herbac"):
        return F.GRASS
    if "sans couvert" in g:
        return F.GRASS
    if "conif" in g and "mixte" not in g:
        return F.CONIFER
    if "mixte" in g:
        return F.CONIFER if "conifères prépondérants" in t else F.BROADLEAF
    if "feuillus" in g:
        return F.BROADLEAF
    return None


class Projector:
    def __init__(self, grid: Grid):
        self.g = grid
        self.kx = R_EARTH * math.cos(math.radians(grid.lat0))

    def lonlat_xy(self, lon, lat):
        return (np.radians(lon - self.g.lon0) * self.kx, np.radians(lat - self.g.lat0) * R_EARTH)

    def geom_to_xy(self, geom):
        return shapely.transform(geom, lambda a: np.column_stack(self.lonlat_xy(a[:, 0], a[:, 1])))


def transform_for(grid: Grid, factor=1):
    c = grid.cell_m / factor
    return Affine(c, 0, -grid.nx * grid.cell_m / 2, 0, -c, grid.ny * grid.cell_m / 2)


def grid_for_communes(communes, cell_m):
    lon_min = min(g.bounds[0] for g in communes); lat_min = min(g.bounds[1] for g in communes)
    lon_max = max(g.bounds[2] for g in communes); lat_max = max(g.bounds[3] for g in communes)
    lat0 = (lat_min + lat_max) / 2
    w = math.radians(lon_max - lon_min) * R_EARTH * math.cos(math.radians(lat0))
    h = math.radians(lat_max - lat_min) * R_EARTH
    return grid_from_center((lon_min + lon_max) / 2, lat0, math.ceil(w / cell_m), math.ceil(h / cell_m), cell_m)


def cell_centers_lonlat(grid: Grid):
    rr, cc = np.mgrid[0:grid.ny, 0:grid.nx]
    x = (cc + 0.5 - grid.nx / 2) * grid.cell_m
    y = (grid.ny / 2 - rr - 0.5) * grid.cell_m
    lon = grid.lon0 + np.degrees(x / (R_EARTH * math.cos(math.radians(grid.lat0))))
    lat = grid.lat0 + np.degrees(y / R_EARTH)
    return lon, lat


def sample_dem(dem_dir, grid: Grid):
    """Altitude moyenne par cellule (moyenne sur une boite centree, via image integrale)."""
    files = sorted(glob.glob(str(Path(dem_dir) / "*.tif")))
    srcs = [rasterio.open(f) for f in files]
    pad = 0.01
    bounds = (grid.lon_min - pad, grid.lat_min - pad, grid.lon_max + pad, grid.lat_max + pad)
    arr, tr = rasterio.merge.merge(srcs, bounds=bounds, nodata=0.0)
    for s in srcs:
        s.close()
    a = np.nan_to_num(arr[0].astype(np.float64), nan=0.0)
    a[a < 0] = 0.0
    H, W = a.shape
    lon, lat = cell_centers_lonlat(grid)
    col = ((lon - tr.c) / tr.a).round().astype(int)
    row = ((lat - tr.f) / tr.e).round().astype(int)
    m_per_px_y = abs(tr.e) * math.radians(1) * R_EARTH
    m_per_px_x = abs(tr.a) * math.radians(1) * R_EARTH * math.cos(math.radians(grid.lat0))
    hy = max(1, int(round(grid.cell_m / 2 / m_per_px_y)))
    hx = max(1, int(round(grid.cell_m / 2 / m_per_px_x)))
    ii = np.pad(a.cumsum(0).cumsum(1), ((1, 0), (1, 0)))
    r0, r1 = np.clip(row - hy, 0, H - 1), np.clip(row + hy + 1, 1, H)
    c0, c1 = np.clip(col - hx, 0, W - 1), np.clip(col + hx + 1, 1, W)
    s = ii[r1, c1] - ii[r0, c1] - ii[r1, c0] + ii[r0, c0]
    n = (r1 - r0) * (c1 - c0)
    return (s / np.maximum(n, 1)).astype(np.float32)


def rasterize_fuel(shp_path, grid: Grid, proj: Projector, factor=4):
    tr = Transformer.from_crs(2154, 4326, always_xy=True)
    rd = shapefile.Reader(str(shp_path), encoding="utf-8", encodingErrors="replace")
    shapes, stats = [], Counter()
    for sr in rd.iterShapeRecords():
        rec = sr.record
        code = fuel_code(str(rec["TFV_G11"]), str(rec["TFV"]))
        stats[(str(rec["TFV_G11"]), code)] += 1
        if code is None:
            continue
        geom = shape(sr.shape.__geo_interface__)
        geom = shapely.transform(geom, lambda a: np.column_stack(tr.transform(a[:, 0], a[:, 1])))
        shapes.append((proj.geom_to_xy(geom), int(code)))
    fine = rasterio.features.rasterize(shapes, out_shape=(grid.ny * factor, grid.nx * factor),
                                       transform=transform_for(grid, factor), fill=0, dtype="uint8")
    blocks = fine.reshape(grid.ny, factor, grid.nx, factor).transpose(0, 2, 1, 3).reshape(grid.ny, grid.nx, -1)
    counts = np.stack([(blocks == k).sum(-1) for k in range(1, 5)], axis=-1)    # classes 1..4
    burn = counts.sum(-1)
    fuel = np.where(burn >= 0.4 * factor * factor, counts.argmax(-1) + 1, 0).astype(np.int64)
    return fuel, stats


def _dp(points, tol):
    """Douglas-Peucker sur un tableau (n,2) ; retourne les indices conserves."""
    n = len(points)
    if n <= 2:
        return list(range(n))
    keep = np.zeros(n, bool); keep[0] = keep[-1] = True
    stack = [(0, n - 1)]
    while stack:
        i, j = stack.pop()
        if j <= i + 1:
            continue
        p, a, b = points[i + 1:j], points[i], points[j]
        ab = b - a
        L = np.hypot(*ab)
        d = np.hypot(*(p - a).T) if L == 0 else np.abs(ab[0] * (p[:, 1] - a[1]) - ab[1] * (p[:, 0] - a[0])) / L
        k = int(np.argmax(d))
        if d[k] > tol:
            keep[i + 1 + k] = True
            stack += [(i, i + 1 + k), (i + 1 + k, j)]
    return list(np.nonzero(keep)[0])


def read_osm(pbf, grid: Grid, proj: Projector):
    import osmium
    fp = osmium.FileProcessor(str(pbf)).with_locations().with_filter(
        osmium.filter.KeyFilter("highway", "emergency", "amenity", "man_made"))
    ways, stations, water, towers = [], [], [], []
    for o in fp:
        tags = {t.k: t.v for t in o.tags}
        if o.is_way():
            cls = road_class(tags)
            pts = []
            try:
                for n in o.nodes:
                    if n.location.valid():
                        pts.append((n.ref, n.lon, n.lat))
            except Exception:
                continue
            if cls and len(pts) >= 2:
                ways.append((cls, pts))
            elif pts:
                lon = sum(p[1] for p in pts) / len(pts); lat = sum(p[2] for p in pts) / len(pts)
                _classify_poi(tags, lon, lat, stations, water, towers)
        elif o.is_node() and o.location.valid():
            _classify_poi(tags, o.location.lon, o.location.lat, stations, water, towers)
    return ways, stations, water, towers


def _classify_poi(tags, lon, lat, stations, water, towers):
    if tags.get("amenity") == "fire_station":
        stations.append({"name": tags.get("name") or "Centre de secours (sans nom)", "lon": lon, "lat": lat})
    em = tags.get("emergency")
    if em in WATER_EMERGENCY:
        water.append({"type": em, "lon": lon, "lat": lat})
    elif tags.get("man_made") == "water_tower":
        water.append({"type": "water_tower", "lon": lon, "lat": lat})
    if em == "lookout" or (tags.get("man_made") == "tower" and tags.get("tower:type") == "observation"):
        towers.append({"name": tags.get("name", ""), "lon": lon, "lat": lat})


def build_graph(ways, proj: Projector, mask, grid: Grid, tol_m=30.0):
    """Graphe simplifie : jonctions et extremites conservees, courbes simplifiees (tol_m)."""
    use = Counter()
    for _, pts in ways:
        for ref, _, _ in pts:
            use[ref] += 1
    coords, edges = {}, {}      # id -> (lon, lat) ; (a,b) -> classe
    fake = -1
    for cls, pts in ways:
        refs = [p[0] for p in pts]
        xy = np.column_stack(proj.lonlat_xy(np.array([p[1] for p in pts]), np.array([p[2] for p in pts])))
        key = [0] + [i for i in range(1, len(pts) - 1) if use[refs[i]] > 1] + [len(pts) - 1]
        out_ids = []
        for a, b in zip(key, key[1:]):
            keep = _dp(xy[a:b + 1], tol_m)
            for k in keep:
                i = a + k
                if i in (a, b):
                    nid = refs[i]
                else:
                    nid = fake; fake -= 1
                coords[nid] = (pts[i][1], pts[i][2])
                if not out_ids or out_ids[-1] != nid:
                    out_ids.append(nid)
        for u, v in zip(out_ids, out_ids[1:]):
            if u == v:
                continue
            k = (u, v) if u < v else (v, u)
            if RANK[cls] > RANK.get(edges.get(k), 0):
                edges[k] = cls
    # garde les aretes dans le departement (milieu dans le masque)
    kept = {}
    for (u, v), cls in edges.items():
        lon = (coords[u][0] + coords[v][0]) / 2; lat = (coords[u][1] + coords[v][1]) / 2
        r, c = grid.lonlat_to_cell(lon, lat)
        if 0 <= r < grid.ny and 0 <= c < grid.nx and mask[r, c]:
            kept[(u, v)] = cls
    # plus grande composante connexe
    adj = defaultdict(list)
    for (u, v) in kept:
        adj[u].append(v); adj[v].append(u)
    seen, best = set(), []
    for s in adj:
        if s in seen:
            continue
        comp, stack = [], [s]; seen.add(s)
        while stack:
            x = stack.pop(); comp.append(x)
            for y in adj[x]:
                if y not in seen:
                    seen.add(y); stack.append(y)
        if len(comp) > len(best):
            best = comp
    keep_nodes = set(best)
    dropped = len(adj) - len(keep_nodes)
    kept = {k: c for k, c in kept.items() if k[0] in keep_nodes}
    return coords, kept, dropped


def build_real_world(osm_pbf, dem_dir, bdforet_shp, communes_geojson, cell_m=200.0, tol_m=30.0, log=print):
    cj = json.loads(Path(communes_geojson).read_text(encoding="utf-8"))
    communes = [shape(f["geometry"]) for f in cj["features"]]
    grid = grid_for_communes(communes, cell_m)
    proj = Projector(grid)
    log(f"grille {grid.ny}x{grid.nx} cellules de {cell_m:.0f} m")
    mask = rasterio.features.rasterize([(proj.geom_to_xy(g), 1) for g in communes],
                                       out_shape=(grid.ny, grid.nx), transform=transform_for(grid),
                                       fill=0, dtype="uint8").astype(bool)
    log(f"departement : {mask.sum()} cellules ({mask.sum() * cell_m ** 2 / 1e6:.0f} km2)")
    elev = sample_dem(dem_dir, grid)
    sea = elev <= 0.5
    log(f"altitude : max {elev.max():.0f} m, mer {sea.sum()} cellules")
    fuel, _ = rasterize_fuel(bdforet_shp, grid, proj)
    fuel[~mask] = 0
    fuel[sea] = 0
    log("combustible (cellules) : " + ", ".join(f"{F.BY_CODE[k].name}={int((fuel == k).sum())}" for k in range(5)))
    ways, stations_raw, water_raw, towers_raw = read_osm(osm_pbf, grid, proj)
    log(f"OSM : {len(ways)} voies, {len(stations_raw)} casernes, {len(water_raw)} points d'eau, {len(towers_raw)} tours")
    coords, edges, dropped = build_graph(ways, proj, mask, grid, tol_m)
    ids = {n: i for i, n in enumerate(sorted({x for e in edges for x in e}))}
    nodes = []
    for n in sorted(ids, key=ids.get):
        lon, lat = coords[n]
        r, c = grid.lonlat_to_cell(lon, lat)
        r, c = min(max(r, 0), grid.ny - 1), min(max(c, 0), grid.nx - 1)
        nodes.append([round(lon, 6), round(lat, 6), round(float(elev[r, c]), 1)])
    edge_list = [[ids[u], ids[v], cls] for (u, v), cls in sorted(edges.items())]
    log(f"graphe : {len(nodes)} noeuds, {len(edge_list)} aretes ({dropped} noeuds ecartes : composantes isolees)")

    nxy = np.array([proj.lonlat_xy(n[0], n[1]) for n in nodes]).T

    def inside(p):
        r, c = grid.lonlat_to_cell(p["lon"], p["lat"])
        return 0 <= r < grid.ny and 0 <= c < grid.nx and mask[r, c]

    stations = []
    for s in filter(inside, stations_raw):
        x, y = proj.lonlat_xy(s["lon"], s["lat"])
        d = np.hypot(nxy[0] - x, nxy[1] - y); k = int(np.argmin(d))
        if d[k] > 1500:
            continue
        stations.append({"id": f"S{len(stations) + 1}", "name": s["name"], "lon": round(s["lon"], 6),
                         "lat": round(s["lat"], 6), "node": k, "snap_m": round(float(d[k])),
                         "units": list(DEFAULT_UNITS), "units_assumed": True})
    water = [{"id": f"W{i + 1}", "type": w["type"], "lon": round(w["lon"], 6), "lat": round(w["lat"], 6)}
             for i, w in enumerate(filter(inside, water_raw))]
    towers = [dict(t, lon=round(t["lon"], 6), lat=round(t["lat"], 6)) for t in filter(inside, towers_raw)]
    log(f"dans le departement : {len(stations)} casernes raccordees, {len(water)} points d'eau, {len(towers)} tours")
    return {
        "meta": {**grid.to_meta(), "synthetic": False,
                 "sources": ["OpenStreetMap (Geofabrik, ODbL)", "Copernicus DEM GLO-30", "IGN BD FORET v2", "IGN ADMIN EXPRESS"],
                 "note": "Donnees reelles. Moyens des casernes : jeu par defaut non verifie (OSM ne les contient pas)."},
        "heightmap": [round(float(v), 1) for v in np.where(sea, 0.0, np.maximum(elev, 1.0)).ravel()],
        "fuel": [int(v) for v in fuel.ravel()],
        "mask": [int(v) for v in mask.ravel()],
        "roads": {"nodes": nodes, "edges": edge_list},
        "stations": stations, "water": water, "towers": towers,
    }
