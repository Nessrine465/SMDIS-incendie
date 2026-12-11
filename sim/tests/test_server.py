import json
import threading
import urllib.request
from http.server import ThreadingHTTPServer
from pathlib import Path

import pytest

from firesim.server import DEFAULT_WORLD, World, make_handler, run_spread

pytestmark = pytest.mark.skipif(not Path(DEFAULT_WORLD).exists(), reason="world.json absent")


def test_run_spread_returns_grid_and_is_inside():
    w = World(DEFAULT_WORLD)
    lon, lat = w.grid.cell_to_lonlat(100, 100)
    out = run_spread(w, {"lon": lon, "lat": lat, "wind_kmh": 20, "wind_dir_deg": 45,
                         "moisture": 0.08, "horizon_min": 120, "seed": 1})
    assert len(out["arrival"]) == w.grid.nx * w.grid.ny
    assert out["arrival"][100 * w.grid.nx + 100] == 0
    assert out["areas_ha"]["60"] <= out["areas_ha"]["120"]


def test_out_of_bounds_and_bad_params_rejected():
    w = World(DEFAULT_WORLD)
    with pytest.raises(ValueError):
        run_spread(w, {"lon": 0.0, "lat": 0.0})
    lon, lat = w.grid.cell_to_lonlat(100, 100)
    with pytest.raises(ValueError):
        run_spread(w, {"lon": lon, "lat": lat, "moisture": 5})


def test_http_roundtrip():
    w = World(DEFAULT_WORLD)
    srv = ThreadingHTTPServer(("127.0.0.1", 0), make_handler(w))
    threading.Thread(target=srv.serve_forever, daemon=True).start()
    port = srv.server_address[1]
    try:
        h = json.load(urllib.request.urlopen(f"http://127.0.0.1:{port}/api/health"))
        assert h["ok"]
        lon, lat = w.grid.cell_to_lonlat(100, 100)
        req = urllib.request.Request(f"http://127.0.0.1:{port}/api/spread",
                                     data=json.dumps({"lon": lon, "lat": lat, "horizon_min": 60}).encode(),
                                     headers={"Content-Type": "application/json"})
        assert json.load(urllib.request.urlopen(req))["nx"] == w.grid.nx
        bad = urllib.request.Request(f"http://127.0.0.1:{port}/api/spread", data=b"{}")
        with pytest.raises(urllib.error.HTTPError) as e:
            urllib.request.urlopen(bad)
        assert e.value.code == 400
    finally:
        srv.shutdown()
