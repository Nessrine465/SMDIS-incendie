import collections

from firesim.geo import grid_from_center
from firesim.world import build_world


def test_geo_roundtrip():
    g = grid_from_center(8.95, 41.85, 192, 192, 290.0)
    for r, c in [(0, 0), (50, 120), (191, 191)]:
        lon, lat = g.cell_to_lonlat(r, c)
        assert g.lonlat_to_cell(lon, lat) == (r, c)


def test_world_contract_and_connectivity():
    w = build_world(seed=7)
    n = w["meta"]["nx"] * w["meta"]["ny"]
    assert len(w["heightmap"]) == n and len(w["fuel"]) == n
    assert w["meta"]["synthetic"] is True
    assert max(w["heightmap"]) > 500 and min(w["heightmap"]) == 0
    nodes, edges = w["roads"]["nodes"], w["roads"]["edges"]
    adj = collections.defaultdict(list)
    for a, b, _ in edges:
        adj[a].append(b)
        adj[b].append(a)
    start = w["stations"][0]["node"]
    seen, stack = {start}, [start]
    while stack:
        for m in adj[stack.pop()]:
            if m not in seen:
                seen.add(m)
                stack.append(m)
    assert all(s["node"] in seen for s in w["stations"]), "caserne isolee du reseau"
    assert len(seen) == len(nodes), "reseau routier non connexe"


def test_world_is_deterministic():
    assert build_world(seed=3)["heightmap"] == build_world(seed=3)["heightmap"]


def test_road_network_covers_burnable_land_and_has_three_levels():
    import numpy as np
    from firesim.geo import Grid
    from firesim.world import coverage_stats
    w = build_world(seed=7)
    m = w["meta"]
    g = Grid(*m["bbox"], m["nx"], m["ny"], m["cell_m"])
    cells = {g.lonlat_to_cell(lo, la) for lo, la, _ in w["roads"]["nodes"]}
    fuel = np.array(w["fuel"]).reshape(m["ny"], m["nx"])
    st = coverage_stats(fuel, cells, m["cell_m"])
    assert st["within_3km"] >= 0.95, st
    assert st["max_km"] <= 5.0, st
    classes = {e[2] for e in w["roads"]["edges"]}
    assert classes == {"route", "secondaire", "piste"}
    assert len(w["stations"]) == 9


def test_other_seeds_also_connected_and_covered():
    import numpy as np
    from firesim.geo import Grid
    from firesim.world import coverage_stats
    for seed in (1, 2):
        w = build_world(seed=seed)
        m = w["meta"]
        g = Grid(*m["bbox"], m["nx"], m["ny"], m["cell_m"])
        cells = {g.lonlat_to_cell(lo, la) for lo, la, _ in w["roads"]["nodes"]}
        fuel = np.array(w["fuel"]).reshape(m["ny"], m["nx"])
        assert coverage_stats(fuel, cells, m["cell_m"])["within_3km"] >= 0.95


def test_real_world_matches_known_facts():
    """Verifie le monde reel contre des faits connus (ignore si le fichier est synthetique)."""
    import json
    from pathlib import Path

    import numpy as np
    p = Path(__file__).resolve().parents[2] / "web" / "public" / "data" / "world.json"
    if not p.exists():
        return
    w = json.loads(p.read_text())
    if w["meta"].get("synthetic"):
        return
    m = w["meta"]
    mask = np.array(w["mask"]).reshape(m["ny"], m["nx"]).astype(bool)
    h = np.array(w["heightmap"]).reshape(m["ny"], m["nx"])
    area = mask.sum() * m["cell_m"] ** 2 / 1e6
    assert abs(area - 4014) / 4014 < 0.03, area           # surface officielle de la Corse-du-Sud
    assert 2000 < h[mask].max() < 2500                    # Monte Renoso / Incudine
    names = " ".join(s["name"] for s in w["stations"])
    for town in ("Ajaccio", "Sartène", "Bonifacio", "Porto-Vecchio"):
        assert town in names, town
    assert len(w["stations"]) >= 20
    # chaque caserne est rattachee au reseau, a moins de 1,5 km
    assert all(s["snap_m"] <= 1500 for s in w["stations"])
    # Ajaccio : station dans la zone attendue
    aj = [s for s in w["stations"] if "Ajaccio" in s["name"]][0]
    assert 41.88 < aj["lat"] < 41.97 and 8.68 < aj["lon"] < 8.82
