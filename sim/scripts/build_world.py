"""Genere web/public/data/world.json (monde synthetique)."""
import json
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT))

from firesim.world import build_world  # noqa: E402

out = ROOT.parent / "web" / "public" / "data" / "world.synthetic.json"
seed = int(sys.argv[1]) if len(sys.argv) > 1 else 7
w = build_world(seed=seed)
out.parent.mkdir(parents=True, exist_ok=True)
out.write_text(json.dumps(w, separators=(",", ":")), encoding="utf-8")
print(f"ecrit {out} ({out.stat().st_size / 1e6:.2f} Mo) ; "
      f"{len(w['roads']['nodes'])} noeuds, {len(w['roads']['edges'])} aretes, "
      f"{len(w['stations'])} casernes, {len(w['water'])} points d'eau")
