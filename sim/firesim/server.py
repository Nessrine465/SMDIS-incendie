"""Petit serveur HTTP (bibliotheque standard) qui execute le modele de propagation.

    POST /api/spread  {lon, lat, wind_kmh, wind_dir_deg, moisture, horizon_min, seed}
        -> {nx, ny, step_min, arrival: [minutes entieres, -1 si jamais atteint], areas_ha: {...}}
    GET  /api/health

Lancer :  .venv/bin/python -m firesim.server [--world chemin/world.json] [--port 8765]
"""
from __future__ import annotations

import argparse
import json
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path

import torch

from . import fuel as fuel_mod
from .geo import Grid
from .spread import SpreadConfig, burned_area_ha, simulate

DEFAULT_WORLD = Path(__file__).resolve().parents[2] / "web" / "public" / "data" / "world.json"
MAX_BODY = 10_000


class World:
    def __init__(self, path: Path):
        d = json.loads(Path(path).read_text(encoding="utf-8"))
        m = d["meta"]
        self.grid = Grid(*m["bbox"], m["nx"], m["ny"], m["cell_m"])
        shape = (m["ny"], m["nx"])
        self.height = torch.tensor(d["heightmap"], dtype=torch.float32).view(shape)
        self.fuel = torch.tensor(d["fuel"], dtype=torch.long).view(shape)
        self.synthetic = bool(m.get("synthetic"))


def run_spread(world: World, req: dict) -> dict:
    g = world.grid
    lon, lat = float(req["lon"]), float(req["lat"])
    r, c = g.lonlat_to_cell(lon, lat)
    if not (0 <= r < g.ny and 0 <= c < g.nx):
        raise ValueError("point hors de l'emprise")
    wind = float(req.get("wind_kmh", 15.0))
    wdir = float(req.get("wind_dir_deg", 90.0))
    moist = float(req.get("moisture", 0.08))
    horizon = float(req.get("horizon_min", 480.0))
    seed = int(req.get("seed", 0))
    if not (0 <= wind <= 120 and 0 <= moist <= 1 and 10 <= horizon <= 2880):
        raise ValueError("parametre hors limites")
    cfg = SpreadConfig(cell_m=g.cell_m, dt_min=5.0, horizon_min=horizon)
    ign = torch.zeros(1, g.ny, g.nx, dtype=torch.bool)
    ign[0, r, c] = True
    arrival = simulate(world.height, world.fuel, ign, wind, wdir, moist, cfg=cfg,
                       generator=torch.Generator().manual_seed(seed))
    a = arrival[0]
    out = torch.where(torch.isinf(a), torch.full_like(a, -1.0), a.ceil()).to(torch.int32)
    areas = {str(t): round(float(burned_area_ha(arrival, t, g.cell_m)[0]), 1)
             for t in (30, 60, 120, 240) if t <= horizon}
    return {"nx": g.nx, "ny": g.ny, "step_min": cfg.dt_min, "ignition": [r, c],
            "arrival": out.flatten().tolist(), "areas_ha": areas,
            "fuel_burn_min": fuel_mod.tables()[1],
            "model_note": "Modèle de propagation non calibré (valeurs de combustible non vérifiées)."}


def make_handler(world: World):
    class H(BaseHTTPRequestHandler):
        def _send(self, code, obj):
            body = json.dumps(obj).encode()
            self.send_response(code)
            self.send_header("Content-Type", "application/json")
            self.send_header("Content-Length", str(len(body)))
            self.send_header("Access-Control-Allow-Origin", "*")
            self.end_headers()
            self.wfile.write(body)

        def do_OPTIONS(self):
            self.send_response(204)
            self.send_header("Access-Control-Allow-Origin", "*")
            self.send_header("Access-Control-Allow-Headers", "Content-Type")
            self.end_headers()

        def do_GET(self):
            if self.path == "/api/health":
                self._send(200, {"ok": True, "synthetic_world": world.synthetic,
                                 "grid": [world.grid.ny, world.grid.nx]})
            else:
                self._send(404, {"error": "inconnu"})

        def do_POST(self):
            if self.path != "/api/spread":
                return self._send(404, {"error": "inconnu"})
            try:
                n = int(self.headers.get("Content-Length", 0))
                if n <= 0 or n > MAX_BODY:
                    raise ValueError("corps invalide")
                req = json.loads(self.rfile.read(n))
                self._send(200, run_spread(world, req))
            except (ValueError, KeyError, TypeError, json.JSONDecodeError) as e:
                self._send(400, {"error": str(e)})

        def log_message(self, fmt, *a):
            pass
    return H


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--world", default=str(DEFAULT_WORLD))
    ap.add_argument("--port", type=int, default=8765)
    args = ap.parse_args()
    world = World(Path(args.world))
    srv = ThreadingHTTPServer(("127.0.0.1", args.port), make_handler(world))
    print(f"serveur de propagation sur http://127.0.0.1:{args.port} (monde synthetique: {world.synthetic})",
          flush=True)
    srv.serve_forever()


if __name__ == "__main__":
    main()
