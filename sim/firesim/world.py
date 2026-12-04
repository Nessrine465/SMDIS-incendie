"""Monde SYNTHETIQUE (terrain, combustible, routes, casernes, eau).

Sert a developper et tester tant que les vraies donnees (Yassine) ne sont pas la.
Le fichier produit suit le meme contrat que les vraies donnees : le remplacer par des
donnees reelles ne doit pas changer le code du site. Tout est marque synthetique.
"""
from __future__ import annotations

import heapq
import math

import numpy as np

from . import fuel as F
from .geo import Grid, grid_from_center

# centre approximatif de la Corse-du-Sud, juste pour placer l'emprise
CENTER_LON, CENTER_LAT = 8.95, 41.85


def make_grid(nx=192, ny=192, cell_m=290.0) -> Grid:
    return grid_from_center(CENTER_LON, CENTER_LAT, nx, ny, cell_m)


def _smooth_noise(rng, ny, nx, scale):
    """Bruit de valeurs lisse, interpolation bilineaire d'une grille grossiere."""
    gy, gx = ny // scale + 2, nx // scale + 2
    coarse = rng.random((gy, gx))
    ys = np.arange(ny) / scale
    xs = np.arange(nx) / scale
    y0, x0 = ys.astype(int), xs.astype(int)
    fy, fx = (ys - y0)[:, None], (xs - x0)[None, :]
    fy, fx = fy * fy * (3 - 2 * fy), fx * fx * (3 - 2 * fx)
    a = coarse[y0][:, x0]
    b = coarse[y0][:, x0 + 1]
    c = coarse[y0 + 1][:, x0]
    d = coarse[y0 + 1][:, x0 + 1]
    return a * (1 - fx) * (1 - fy) + b * fx * (1 - fy) + c * (1 - fx) * fy + d * fx * fy


def heightmap(rng, ny, nx):
    """Relief de type montagne mediterraneenne : dorsale centrale, cotes basses a l'ouest."""
    h = np.zeros((ny, nx))
    amp = 1.0
    for scale, w in [(48, 1.0), (24, 0.55), (12, 0.28), (6, 0.12)]:
        h += _smooth_noise(rng, ny, nx, scale) * w * amp
    h = (h - h.min()) / (h.max() - h.min())
    yy, xx = np.mgrid[0:ny, 0:nx]
    # dorsale diagonale + cote basse a l'ouest
    ridge = np.exp(-(((xx - nx * 0.6) + (yy - ny * 0.35) * 0.4) / (nx * 0.28)) ** 2)
    west = np.clip((xx / nx) * 1.4, 0, 1)
    elev = (0.55 * h + 0.9 * ridge * h + 0.25 * ridge) * (0.35 + 0.65 * west)
    elev = (elev - elev.min()) / (elev.max() - elev.min())
    elev = elev ** 1.3 * 1900.0
    # mer a l'ouest : cellules plates a 0
    sea = (xx < nx * 0.06 + 6 * _smooth_noise(rng, ny, nx, 16))
    elev[sea] = 0.0
    return elev, sea


def slope_deg(h, cell_m):
    gy, gx = np.gradient(h, cell_m)
    return np.degrees(np.arctan(np.hypot(gx, gy)))


def fuel_map(rng, elev, slope, sea):
    ny, nx = elev.shape
    noise = _smooth_noise(rng, ny, nx, 10)
    fuel = np.full(elev.shape, F.MAQUIS, dtype=np.int64)
    fuel[elev > 500] = F.BROADLEAF
    fuel[(elev > 900) & (noise > 0.45)] = F.CONIFER
    fuel[(elev < 250) & (noise > 0.55)] = F.GRASS
    fuel[(elev > 1500)] = F.NON_BURNABLE            # roche nue
    fuel[(slope > 38)] = F.NON_BURNABLE             # falaises
    urban = (elev < 120) & (noise < 0.18)
    fuel[urban] = F.NON_BURNABLE                    # zones baties
    fuel[sea] = F.NON_BURNABLE
    return fuel


RANK = {"route": 3, "secondaire": 2, "piste": 1}


def _dijkstra(cost, src, targets):
    """Plus court chemin de `src` vers l'une des cellules de `targets` (ensemble). 8 voisins."""
    ny, nx = cost.shape
    dist = np.full((ny, nx), np.inf)
    prev = {}
    dist[src] = 0.0
    pq = [(0.0, src)]
    end = None
    while pq:
        d, (r, c) = heapq.heappop(pq)
        if d > dist[r, c]:
            continue
        if (r, c) in targets:
            end = (r, c)
            break
        for dr in (-1, 0, 1):
            for dc in (-1, 0, 1):
                if dr == 0 and dc == 0:
                    continue
                rr, cc = r + dr, c + dc
                if 0 <= rr < ny and 0 <= cc < nx:
                    nd = d + math.hypot(dr, dc) * 0.5 * (cost[r, c] + cost[rr, cc])
                    if nd < dist[rr, cc]:
                        dist[rr, cc] = nd
                        prev[(rr, cc)] = (r, c)
                        heapq.heappush(pq, (nd, (rr, cc)))
    if end is None:
        return None
    path = [end]
    while path[-1] != src:
        path.append(prev[path[-1]])
    return path[::-1]


def distance_to_network(cells, shape):
    """Distance (en cellules) de chaque cellule au reseau, Dijkstra multi-sources."""
    ny, nx = shape
    d = np.full(shape, np.inf)
    pq = []
    for (r, c) in cells:
        d[r, c] = 0.0
        pq.append((0.0, r, c))
    heapq.heapify(pq)
    while pq:
        dd, r, c = heapq.heappop(pq)
        if dd > d[r, c]:
            continue
        for dr in (-1, 0, 1):
            for dc in (-1, 0, 1):
                rr, cc = r + dr, c + dc
                if (dr or dc) and 0 <= rr < ny and 0 <= cc < nx:
                    nd = dd + math.hypot(dr, dc)
                    if nd < d[rr, cc]:
                        d[rr, cc] = nd
                        heapq.heappush(pq, (nd, rr, cc))
    return d


def coverage_stats(fuel, cells, cell_m):
    """Distance (km) des cellules combustibles au reseau routier/pistes le plus proche."""
    d = distance_to_network(cells, fuel.shape) * cell_m / 1000.0
    b = d[fuel > 0]
    return {"median_km": float(np.median(b)), "p90_km": float(np.percentile(b, 90)),
            "max_km": float(b.max()), "within_3km": float((b <= 3.0).mean()),
            "within_5km": float((b <= 5.0).mean())}


def build_roads(rng, elev, slope, sea, fuel, grid: Grid, n_towns=16, n_stations=9,
                target_km=3.0, max_tracks=140):
    """Reseau en trois niveaux : routes principales, routes secondaires, pistes forestieres.

    Les chemins reutilisent le reseau existant (cout reduit) : les jonctions apparaissent
    naturellement. Les pistes sont creees la ou le territoire combustible est le plus loin
    d'un acces, jusqu'a ce que tout soit a `target_km` d'un acces (ou `max_tracks` atteint).
    """
    ny, nx = elev.shape
    cell_m = grid.cell_m
    base = 1.0 + (slope / 8.0) ** 2
    base[sea] = 1e4
    base[elev > 1400] += 30
    cells = {}          # (r,c) -> classe

    def effective(prefer=0.3):
        c = base.copy()
        for p in cells:
            c[p] = base[p] * prefer
        return c

    def add(path, cls):
        for p in path:
            if RANK[cls] > RANK.get(cells.get(p), 0):
                cells[p] = cls
        for a, b in zip(path, path[1:]):
            edges.add((a, b) if a < b else (b, a))
    edges = set()

    # localites : cellules basses, plates, non marines, espacees
    towns, tries = [], 0
    while len(towns) < n_towns and tries < 20000:
        tries += 1
        r, c = int(rng.integers(6, ny - 6)), int(rng.integers(10, nx - 6))
        if sea[r, c] or elev[r, c] > 800 or slope[r, c] > 14:
            continue
        if all(math.hypot(r - a, c - b) > 20 for a, b in towns):
            towns.append((r, c))
    dist = lambda i, j: math.hypot(towns[i][0] - towns[j][0], towns[i][1] - towns[j][1])

    # 1) routes principales : arbre couvrant des n_stations premieres localites + 2 boucles
    main = list(range(min(n_stations, len(towns))))
    links, in_tree = [], {main[0]}
    while len(in_tree) < len(main):
        _, i, j = min((dist(i, j), i, j) for i in in_tree for j in main if j not in in_tree)
        links.append((i, j))
        in_tree.add(j)
    extra = sorted((dist(i, j), i, j) for i in main for j in main
                   if i < j and (i, j) not in links and (j, i) not in links)[:3]
    links += [(i, j) for _, i, j in extra]
    for i, j in links:
        path = _dijkstra(effective(), towns[i], {towns[j]})
        add(path, "route")

    # 2) routes secondaires : chaque autre localite se raccorde au reseau, puis a un 2e point
    for i in range(len(main), len(towns)):
        net = {p for p in cells}
        path = _dijkstra(effective(0.4), towns[i], net)
        add(path, "secondaire")
    for i in range(len(towns)):                       # boucles : relie les localites proches
        near = sorted((dist(i, j), j) for j in range(len(towns)) if j != i)[:1]
        for _, j in near:
            if dist(i, j) < 45 and rng.random() < 0.6:
                path = _dijkstra(effective(0.6), towns[i], {towns[j]})
                if path and len(path) > 2:
                    add(path, "secondaire")

    # 3) pistes : on va vers le point combustible le plus eloigne de tout acces
    burn = fuel > 0
    target_cells = target_km * 1000.0 / cell_m
    for _ in range(max_tracks):
        d = distance_to_network(cells.keys(), elev.shape)
        d = np.where(burn & (slope < 32), d, 0)
        far = np.unravel_index(int(np.argmax(d)), d.shape)
        if d[far] <= target_cells:
            break
        net = set(cells)
        path = _dijkstra(effective(0.35), far, net)
        if path is None or len(path) < 2:
            break
        # une piste ne fait pas plus de ~12 km : on garde le bout cote reseau si trop long
        path = path[::-1][: int(12000 / cell_m * 1.5)][::-1] if len(path) > 12000 / cell_m * 1.5 else path
        add(path, "piste")
    return towns, cells, edges


def build_world(seed=7, nx=192, ny=192, cell_m=290.0):
    rng = np.random.default_rng(seed)
    grid = make_grid(nx, ny, cell_m)
    elev, sea = heightmap(rng, ny, nx)
    slope = slope_deg(elev, cell_m)
    fuel = fuel_map(rng, elev, slope, sea)
    towns, cells, edges = build_roads(rng, elev, slope, sea, fuel, grid)
    # une route ne traverse pas du "non combustible" au sens du feu, mais reste praticable :
    # rien a faire ici, le combustible n'influence pas le graphe routier.

    node_ids = {p: i for i, p in enumerate(sorted(cells))}
    nodes = []
    for p in sorted(cells):
        lon, lat = grid.cell_to_lonlat(*p)
        nodes.append([round(lon, 6), round(lat, 6), round(float(elev[p]), 1)])
    edge_list = []
    for a, b in sorted(edges):
        cls = min(cells[a], cells[b], key=lambda k: RANK[k])
        edge_list.append([node_ids[a], node_ids[b], cls])

    stations = []
    kinds = [["CCF", "CCF", "VSAV", "VLHR"], ["CCF", "VSAV"], ["CCF", "CCF", "VSAV"]]
    for i, (r, c) in enumerate(towns[:9]):
        lon, lat = grid.cell_to_lonlat(r, c)
        stations.append({
            "id": f"S{i + 1}", "name": f"Caserne synthétique {i + 1}",
            "lon": round(lon, 6), "lat": round(lat, 6),
            "node": node_ids.get((r, c)),
            "units": kinds[i % len(kinds)],
        })
    # points d'eau : proches des routes, altitude basse a moyenne
    route_pts = [p for p, k in cells.items() if k in ("route", "piste")]
    water = []
    for i in range(22):
        p = route_pts[int(rng.integers(len(route_pts)))]
        lon, lat = grid.cell_to_lonlat(*p)
        water.append({"id": f"W{i + 1}", "lon": round(lon, 6), "lat": round(lat, 6),
                      "type": "citerne" if i % 3 else "point d'eau naturel"})

    return {
        "meta": {**grid.to_meta(), "synthetic": True, "seed": seed,
                 "note": "Monde synthétique de développement : aucune donnée réelle."},
        "heightmap": [round(float(v), 1) for v in elev.ravel()],
        "fuel": [int(v) for v in fuel.ravel()],
        "roads": {"nodes": nodes, "edges": edge_list},
        "stations": stations,
        "water": water,
    }
