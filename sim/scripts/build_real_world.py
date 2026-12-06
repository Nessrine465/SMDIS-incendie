"""Genere web/public/data/world.json a partir des donnees reelles (data/world-raw/)."""
import json
import sys
import time
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT))
from firesim.realworld import build_real_world  # noqa: E402

RAW = ROOT.parent / "data" / "world-raw"
cell = float(sys.argv[1]) if len(sys.argv) > 1 else 200.0
t0 = time.time()
w = build_real_world(
    RAW / "osm" / "corse-latest.osm.pbf", RAW / "altitude",
    next((RAW / "bdforet").rglob("FORMATION_VEGETALE.shp")), RAW / "communes_2A.geojson", cell_m=cell)
out = ROOT.parent / "web" / "public" / "data" / "world.json"
out.write_text(json.dumps(w, separators=(",", ":")), encoding="utf-8")
print(f"ecrit {out} ({out.stat().st_size / 1e6:.2f} Mo) en {time.time() - t0:.0f} s")
