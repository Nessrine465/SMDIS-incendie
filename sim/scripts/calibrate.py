"""Calibration du modele de propagation sur les feux reels. Usage (depuis sim/) :

    .venv/bin/python -m scripts.calibrate fit --fold A   --out /tmp/fitA.json
    .venv/bin/python -m scripts.calibrate fit --fold B   --out /tmp/fitB.json
    .venv/bin/python -m scripts.calibrate fit --fold all --out /tmp/fitAll.json
    .venv/bin/python -m scripts.calibrate report --fits /tmp/fitA.json /tmp/fitB.json /tmp/fitAll.json

`fit` lance la recherche aleatoire sur un sous-ensemble de feux ; `report` evalue sur les feux
mis de cote (validation croisee 2 plis, decoupage PAR ANNEE) et ecrit calibration_result.json.
"""
from __future__ import annotations

import argparse
import json
import time
from pathlib import Path

import numpy as np
import torch

from firesim import calibrate as C

OUT = Path(__file__).resolve().parents[1] / "calibration_result.json"


def load_all():
    w = C.World()
    fires = C.load_fires(w.grid)
    wx = C.load_station_weather({f.date for f in fires})
    C.attach_weather(fires, wx)
    return w, fires


def split_by_year(fires):
    """Deux plis equilibres en nombre de feux ; tous les feux d'une meme annee dans le meme pli."""
    by_year: dict = {}
    for f in fires:
        by_year.setdefault(f.year, []).append(f)
    folds = {"A": [], "B": []}
    for y, fs in sorted(by_year.items(), key=lambda kv: (-len(kv[1]), kv[0])):
        tgt = "A" if len(folds["A"]) <= len(folds["B"]) else "B"
        folds[tgt].extend(fs)
    return folds


def cluster_bootstrap(diffs, years, n=5000, seed=0):
    """Moyenne et IC95 % d'une difference appariee, bootstrap par annee (feux d'une annee correles)."""
    diffs, years = np.asarray(diffs, float), np.asarray(years)
    uy = np.unique(years)
    sums = {y: (diffs[years == y].sum(), (years == y).sum()) for y in uy}
    rng = np.random.default_rng(seed)
    out = []
    for _ in range(n):
        pick = rng.choice(uy, len(uy))
        out.append(sum(sums[y][0] for y in pick) / sum(sums[y][1] for y in pick))
    return float(diffs.mean()), float(np.quantile(out, 0.025)), float(np.quantile(out, 0.975))


def summarize(res):
    return {"sorensen": float(np.mean([r.sorensen for r in res])),
            "iou": float(np.mean([r.iou for r in res])),
            "sorensen_oracle_best_of_B": float(np.mean([r.sorensen_best for r in res])),
            "abs_log10_area_ratio": float(np.mean([abs(r.log_ratio_med) for r in res])),
            "mean_log10_area_ratio": float(np.mean([r.log_ratio_med for r in res])),
            "frac_area_within_x2": float(np.mean([abs(r.log_ratio_med) <= 0.301 for r in res])),
            "score_J": C.objective(res)}


def cmd_fit(a):
    torch.set_num_threads(a.threads)
    w, fires = load_all()
    folds = split_by_year(fires)
    sel = fires if a.fold == "all" else folds[a.fold]
    print(f"fit pli {a.fold}: {len(sel)} feux", flush=True)
    t = time.time()
    best, s, hist = C.random_search(w, sel, a.n_random, a.n_refine, B=a.B, seed=a.seed,
                                    log=lambda m: print(m, flush=True))
    Path(a.out).write_text(json.dumps({"fold": a.fold, "best": best.to_dict(), "J": s,
                                       "n_fires": len(sel), "seconds": time.time() - t, "hist": hist}))
    print("ok", best.to_dict(), s)


def cmd_report(a):
    torch.set_num_threads(a.threads)
    w, fires = load_all()
    folds = split_by_year(fires)
    fits = {json.loads(Path(p).read_text())["fold"]: json.loads(Path(p).read_text()) for p in a.fits}
    B = a.B
    default = C.Params()
    held = []  # (fire, res_default, res_fit)
    for tr, te in (("A", "B"), ("B", "A")):
        p = C.Params(**fits[tr]["best"])
        rd = C.evaluate_params(w, folds[te], default, B=B, seed=101)
        rf = C.evaluate_params(w, folds[te], p, B=B, seed=101)
        for f, d, x in zip(folds[te], rd, rf):
            held.append((f, d, x))
    fires_h = [h[0] for h in held]
    rd = [h[1] for h in held]
    rf = [h[2] for h in held]
    years = [f.year for f in fires_h]
    out = {"n_fires": len(fires), "n_heldout": len(held), "B_test": B,
           "heldout_default": summarize(rd), "heldout_fitted_crossfit": summarize(rf)}
    out["paired_diff_heldout"] = {}
    for name, fn in (("score_J", C.fire_score), ("sorensen", lambda r: r.sorensen),
                     ("neg_abs_log10_area_ratio", lambda r: -abs(r.log_ratio_med))):
        d = [fn(y) - fn(x) for x, y in zip(rd, rf)]
        m, lo, hi = cluster_bootstrap(d, years)
        out["paired_diff_heldout"][name] = {"mean": m, "ci95": [lo, hi], "frac_fires_improved": float(np.mean(np.array(d) > 0))}
    # parametres : stabilite entre plis
    out["fits"] = {k: {"params": v["best"], "J_train": v["J"], "n_train": v["n_fires"]} for k, v in fits.items()}
    # evaluation du jeu propose (ajuste sur tous les feux) : EN ECHANTILLON, a ne pas lire comme validation
    if "all" in fits:
        pall = C.Params(**fits["all"]["best"])
        out["proposed_params"] = pall.to_dict()
        out["insample_all_default"] = summarize(C.evaluate_params(w, fires, default, B=B, seed=202))
        out["insample_all_proposed"] = summarize(C.evaluate_params(w, fires, pall, B=B, seed=202))
    # utilite de la meteo observee : vent station vs a priori, parametres par defaut, tous feux
    out["weather_info_default"] = {
        "station": summarize(C.evaluate_params(w, fires, default, B=B, mode="station", seed=303)),
        "prior": summarize(C.evaluate_params(w, fires, default, B=B, mode="prior", seed=303))}
    # detail par feu (defaut vs ajuste, pli de test)
    out["per_fire_heldout"] = [
        {"id": f.fid, "date": f.date, "area_ha": f.area_ha, "ign": f.ign_source,
         "wind_kmh": f.wind_kmh, "default_sorensen": d.sorensen, "fit_sorensen": x.sorensen,
         "default_log10_ratio": d.log_ratio_med, "fit_log10_ratio": x.log_ratio_med, "cover": d.cover}
        for f, d, x in held]
    out["data"] = {"contours": str(C.CONTOURS) + ".shp", "weather": str(C.WEATHER_GZ),
                   "n_fires_with_station_wind": sum(f.wind_kmh is not None for f in fires),
                   "ign_sources": {s: sum(f.ign_source == s for f in fires) for s in ("point", "centroide")},
                   "area_ha_range": [min(f.area_ha for f in fires), max(f.area_ha for f in fires)]}
    out["note"] = ("Parametres PROPOSES (multiplicateurs : ros_* x ros0 de fuel.py, k_wind/k_slope de spread.py, "
                   "moist_scale x humidite). Lire docs/calibration.md : amelioration a juger sur "
                   "paired_diff_heldout, pas sur l'echantillon.")
    OUT.write_text(json.dumps(out, indent=1, ensure_ascii=False))
    print(json.dumps({k: out[k] for k in ("heldout_default", "heldout_fitted_crossfit", "paired_diff_heldout")}, indent=1))


def main(argv=None):
    ap = argparse.ArgumentParser()
    sp = ap.add_subparsers(dest="cmd", required=True)
    f = sp.add_parser("fit")
    f.add_argument("--fold", choices=["A", "B", "all"], required=True)
    f.add_argument("--out", required=True)
    f.add_argument("--n-random", type=int, default=50)
    f.add_argument("--n-refine", type=int, default=30)
    f.add_argument("--B", type=int, default=6)
    f.add_argument("--seed", type=int, default=0)
    f.add_argument("--threads", type=int, default=2)
    r = sp.add_parser("report")
    r.add_argument("--fits", nargs="+", required=True)
    r.add_argument("--B", type=int, default=12)
    r.add_argument("--threads", type=int, default=4)
    a = ap.parse_args(argv)
    {"fit": cmd_fit, "report": cmd_report}[a.cmd](a)


if __name__ == "__main__":
    main()
