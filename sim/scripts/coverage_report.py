"""Calcule la couverture en temps de trajet et ecrit web/public/data/coverage.json.

Usage : python scripts/coverage_report.py [--world ../web/public/data/world.json]
"""
import argparse
import json
import pathlib
import sys

sys.path.insert(0, str(pathlib.Path(__file__).resolve().parents[1]))
from firesim import coverage  # noqa: E402

ROOT = pathlib.Path(__file__).resolve().parents[2]


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--world", default=str(ROOT / "web/public/data/world.json"))
    ap.add_argument("--out", default=str(ROOT / "web/public/data/coverage.json"))
    ap.add_argument("--report", default=str(ROOT / "sim/coverage_report.json"))
    ap.add_argument("--time-limit", type=float, default=60.0)
    a = ap.parse_args()
    rep, cj = coverage.analyze(coverage.load_world(a.world), time_limit=a.time_limit)
    pathlib.Path(a.out).write_text(json.dumps(cj, separators=(",", ":")))
    pathlib.Path(a.report).write_text(json.dumps(rep, indent=1, ensure_ascii=False))
    print(json.dumps(rep, indent=1, ensure_ascii=False))


if __name__ == "__main__":
    main()
