"""Régénère tous les fichiers dashboard/data/raw_kpi_*.json et les compare aux versions existantes.

Usage (depuis dashboard/scripts, avec l'interpréteur de sim/.venv) :
    python run_all.py                    # écrit dans un dossier temporaire et compare
    python run_all.py --out ../data      # remplace les fichiers du dashboard
"""
import argparse
import tempfile
from pathlib import Path

import gen_coordination_impact
import gen_escalation
import gen_response
import gen_response_map
import gen_strategy
import gen_vigie_range_impact
import gen_visibility
from _common import report_compare, write_json

GENERATORS = [
    ("raw_kpi_escalation.json", gen_escalation),
    ("raw_kpi_visibility.json", gen_visibility),
    ("raw_kpi_strategy.json", gen_strategy),
    ("raw_kpi_response.json", gen_response),
    ("raw_kpi_response_map.json", gen_response_map),
    ("hypotheses-rejetees/raw_kpi_coordination_impact.json", gen_coordination_impact),
    ("hypotheses-rejetees/raw_kpi_vigie_range_impact.json", gen_vigie_range_impact),
]


def main():
    ap = argparse.ArgumentParser(description=__doc__)
    ap.add_argument("--out", type=Path, default=None)
    ap.add_argument("--no-compare", action="store_true")
    a = ap.parse_args()
    out = a.out or Path(tempfile.mkdtemp(prefix="raw_kpi_"))
    summary = []
    for rel, mod in GENERATORS:
        obj = mod.build()
        if not a.no_compare:
            stats, _ = report_compare(rel, obj)
            summary.append((rel, stats))
        print("écrit", write_json(out, rel, obj))
    if summary:
        print("\nRésumé (nombres égaux / proches / différents ; textes égaux / différents) :")
        for rel, s in summary:
            print(f"  {rel:55s} {s['num_equal']:6d} {s['num_close']:3d} {s['num_diff']:3d} ; "
                  f"{s['text_equal']:3d} {s['text_diff']:3d}")


if __name__ == "__main__":
    main()
