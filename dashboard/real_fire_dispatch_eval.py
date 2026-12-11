"""Compare les politiques de dispatch (AVANT vs APRES) sur des feux REELS, pas la grille
synthetique (cf. build_kpis.py's build_dispatch_baselines(), qui utilise FireDispatchEnv()
par defaut = world.synthetic.json + ignition/meteo tirees uniformement au hasard).

Reutilise, sans les modifier :
  - firesim.calibrate.load_fires / load_station_weather / attach_weather : 69 feux reels
    (DDTM 2A, 50-5000 ha) avec ignition, date et vent reels.
  - firesim.calibrate.calibration_result.json's proposed_params : parametres de propagation
    calibres sur ces memes 69 feux (docs/calibration.md).
  - firesim.calibrate.scaled_fuel : monkeypatch de fuel.tables() pour les ros_scales.
  - firesim.baselines.BASELINES["plus_proche_2"] / ["heuristique_web"] : les deux politiques
    deja comparees par le dashboard.
  - firesim.env.FireDispatchEnv(world=REAL_WORLD) : meme grille que calibrate.py (WORLD
    pointe deja vers web/public/data/world.json, verifie) -> les ign_cell de load_fires()
    tombent directement sur la bonne grille, pas de reprojection lon/lat necessaire.

Limite technique (expliquee dans method_notes du JSON de sortie) : SpreadConfig.k_wind et
.k_slope sont des defauts de dataclass figes au moment de la definition de la classe (verifie
empiriquement) : muter spread.K_WIND/K_SLOPE ou SpreadConfig.k_wind/k_slope APRES import n'a
aucun effet sur les instances crees ensuite sans argument explicite. On ne peut donc pas
"reutiliser exactement" le mecanisme suggere au sens litteral (mutation de module) sans editer
env.py/baselines.py (interdit) : a la place, k_wind/k_slope calibres sont poses directement sur
l'instance env.cfg (qui pilote bien la dynamique reelle de simulate() dans env.step()), ce qui
est fonctionnellement equivalent pour la surface brulee. La seule consequence residuelle est que
l'heuristique "heuristique_web" recalcule sa propre prevision a +60 min via une INSTANCE FRAICHE
de SpreadConfig (baselines.py:predicted_area60), qui prend alors les defauts de classe (k_wind
0.034, k_slope 3.5) au lieu des valeurs calibrees -- cela n'affecte que le NOMBRE DE MOYENS que
la politique choisit d'envoyer, pas la physique reelle du feu simulee ensuite.

Usage : sim/.venv/bin/python dashboard/real_fire_dispatch_eval.py
"""
from __future__ import annotations

import json
import pathlib
import sys

ROOT = pathlib.Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT / "sim"))

import numpy as np  # noqa: E402
import torch  # noqa: E402
from firesim import baselines as B  # noqa: E402
from firesim import calibrate as C  # noqa: E402
from firesim import spread  # noqa: E402
from firesim.env import REAL_WORLD, FireDispatchEnv  # noqa: E402

MIN_HA, MAX_HA = 50.0, 5000.0
MOISTURE_SEED = 42  # tirage U(0.05, 0.12), meme convention que calibrate.draw_scenarios()


def bootstrap_paired_diff(diff, n_boot=5000, seed=0):
    """Copie fidele de build_kpis.bootstrap_paired_diff (meme methode, pour coherence)."""
    rng = np.random.default_rng(seed)
    n = len(diff)
    boot_means = np.array([diff[rng.integers(0, n, n)].mean() for _ in range(n_boot)])
    lo, hi = np.percentile(boot_means, [2.5, 97.5])
    return float(diff.mean()), float(lo), float(hi)


def bootstrap_paired_pct_reduction(before, after, n_boot=5000, seed=0):
    """Copie fidele de build_kpis.bootstrap_paired_pct_reduction."""
    rng = np.random.default_rng(seed)
    n = len(before)
    pct = np.empty(n_boot)
    for i in range(n_boot):
        idx = rng.integers(0, n, n)
        b, a = before[idx].sum(), after[idx].sum()
        pct[i] = 1 - a / b if b > 0 else 0.0
    lo, hi = np.percentile(pct, [2.5, 97.5])
    return float(1 - after.sum() / before.sum()), float(lo), float(hi)


def nearest_burnable_cell(fuel: torch.Tensor, r: int, c: int):
    """Si (r, c) tombe sur une cellule non combustible (route/eau/bati), prend la cellule
    combustible la plus proche -- meme idee que calibrate.simulate_fire's snapping, car
    FireDispatchEnv.reset() n'a pas ce garde-fou et on ne doit pas editer env.py."""
    fu = fuel.numpy()
    if fu[r, c] > 0:
        return r, c
    cand = np.argwhere(fu > 0)
    d = (cand[:, 0] - r) ** 2 + (cand[:, 1] - c) ** 2
    rr, cc = cand[d.argmin()]
    return int(rr), int(cc)


def main():
    calib = json.loads((ROOT / "sim" / "calibration_result.json").read_text())
    params = calib["proposed_params"]
    ros_scales = [0.0, params["ros_grass"], params["ros_maquis"], params["ros_broadleaf"],
                  params["ros_conifer"]]

    # 1) feux reels + vent reel (meme grille que FireDispatchEnv(world=REAL_WORLD) : WORLD de
    # calibrate.py EST deja web/public/data/world.json, verifie ci-dessous).
    assert C.WORLD == REAL_WORLD, f"grille calibrate.py ({C.WORLD}) != REAL_WORLD ({REAL_WORLD})"
    world_meta = json.loads(REAL_WORLD.read_text())["meta"]
    grid = C.grid_from_meta(world_meta)
    fires = C.load_fires(grid, min_ha=MIN_HA, max_ha=MAX_HA)
    wx = C.load_station_weather([f.date for f in fires])
    C.attach_weather(fires, wx)

    n_total = len(fires)
    used = [f for f in fires if f.wind_kmh is not None]
    n_excluded_no_wind = n_total - len(used)

    # 2) humidite : AUCUNE mesure historique dans ce projet (confirme : calibrate.draw_scenarios
    # tire aussi U(0.05, 0.12) pendant la calibration elle-meme). Tirage fixe, deterministe,
    # meme convention, pour que la comparaison AVANT/APRES reste reproductible.
    moist_rng = np.random.default_rng(MOISTURE_SEED)
    base_moist = moist_rng.uniform(0.05, 0.12, len(used))

    # 3) parametres de propagation calibres (ros_scales via scaled_fuel ; k_wind/k_slope poses
    # sur l'instance env.cfg -- cf. docstring du module pour la limite technique).
    env = FireDispatchEnv(world=REAL_WORLD)
    env.cfg.k_wind = float(params["k_wind"])
    env.cfg.k_slope = float(params["k_slope"])

    per_fire = []
    burned_before, burned_after = [], []

    with C.scaled_fuel(ros_scales):
        for i, f in enumerate(used):
            r, c = f.ign_cell
            r, c = nearest_burnable_cell(env.world.fuel, r, c)
            moist = float(base_moist[i] * params["moist_scale"])
            opts = {
                "ignition": (r, c),
                "wind_kmh": float(f.wind_kmh),
                "wind_dir_deg": float(f.wind_to_deg),
                "moisture": moist,
            }
            seed = 7_000_000 + i  # meme graine pour les deux politiques sur un feu donne (apparie)

            obs, info = env.reset(seed=seed, options=opts)
            done = False
            while not done:
                a = B.BASELINES["plus_proche_2"](env, obs)
                obs, _, te, tr, info = env.step(a)
                done = te or tr
            ha_before = info["burned_ha"]

            obs, info = env.reset(seed=seed, options=opts)
            done = False
            while not done:
                a = B.BASELINES["heuristique_web"](env, obs)
                obs, _, te, tr, info = env.step(a)
                done = te or tr
            ha_after = info["burned_ha"]

            burned_before.append(ha_before)
            burned_after.append(ha_after)
            per_fire.append({
                "fid": f.fid,
                "area_ha_real": round(f.area_ha, 1),
                "burned_ha_before": round(ha_before, 1),
                "burned_ha_after": round(ha_after, 1),
            })

    before = np.array(burned_before)
    after = np.array(burned_after)
    diff = before - after

    mean, lo, hi = bootstrap_paired_diff(diff)
    pct_mean, pct_lo, pct_hi = bootstrap_paired_pct_reduction(before, after)
    n_tied = int((diff == 0).sum())
    n_improved = int((diff > 0).sum())
    n_worse = int((diff < 0).sum())
    max_saving = round(float(diff.max()), 1) if len(diff) else 0.0

    out = {
        "n_real_fires_used": len(used),
        "n_excluded_no_wind": n_excluded_no_wind,
        "n_total_real_fires_50_5000ha": n_total,
        "method_notes": (
            "Feux reels (DDTM 2A, 1990-2024, 50-5000 ha) via firesim.calibrate.load_fires sur la "
            "grille de web/public/data/world.json (meme grille que FireDispatchEnv(world=REAL_WORLD) "
            "-- verifie que calibrate.WORLD pointe exactement vers ce fichier, donc les ign_cell "
            "sont deja sur la bonne grille, aucune reprojection lon/lat necessaire). Vent reel par "
            "feu (station la plus proche a la date du feu, load_station_weather + attach_weather) : "
            f"{n_total - n_excluded_no_wind}/{n_total} feux ont un vent de station reel et sont "
            f"retenus ici ; {n_excluded_no_wind} sans vent sont EXCLUS (pas de valeur par defaut "
            "substituee, pour garder la preuve propre). Humidite : aucune mesure historique "
            "n'existe dans ce projet pour aucun feu (calibrate.draw_scenarios tire aussi U(0.05, "
            "0.12) pendant la calibration elle-meme -- hypothese de modelisation deja acceptee "
            "partout dans ce projet, pas une nouvelle lacune introduite ici) : tirage U(0.05, 0.12) "
            "par feu, graine fixe (reproductible), puis multiplie par moist_scale calibre. "
            "Appariement : chaque feu reel est joue UNE fois par politique, avec la MEME graine "
            "pour les deux politiques (ignition, vent, humidite, generateur de suppression "
            "identiques) -- paire strictement controlee, la seule difference etant la decision de "
            "dispatch. Pas d'ensemble/moyenne multi-graines par feu : avec seulement 1 vent reel "
            "mesure par feu, une moyenne sur un ensemble de vents simules aurait noye le signal "
            "reel dans du bruit simule ; la variance est plutot absorbee par le bootstrap sur les "
            "feux (5000 tirages, paire = un feu). Parametres de propagation : ros_scales par classe "
            "de combustible, k_wind et k_slope sont ceux de calibration_result.json's "
            "proposed_params (calibres sur ces memes 69 feux). Limite technique verifiee "
            "empiriquement : SpreadConfig.k_wind/.k_slope sont des defauts de dataclass figes a "
            "l'import, donc muter le module spread ou la classe apres coup ne change RIEN aux "
            "instances creees sans argument explicite -- k_wind/k_slope calibres sont donc poses "
            "directement sur l'instance env.cfg (qui pilote bien env.step(), donc la surface "
            "brulee reelle), mais la propre prevision a +60 min de heuristique_web "
            "(baselines.predicted_area60) construit une INSTANCE FRAICHE de SpreadConfig et retombe "
            "donc sur les defauts de classe (k_wind=0.034, proche du calibre 0.034 ; k_slope=3.5 "
            "au lieu de 8.0 calibre) -- cela biaise seulement le NOMBRE DE MOYENS que la politique "
            "choisit d'envoyer, pas la physique reelle simulee ensuite. ros_scales (fuel.tables(), "
            "monkeypatch de fonction) n'a pas cette limite et s'applique correctement partout, y "
            "compris dans cette prevision interne."
        ),
        "mean_ha_saved": round(mean, 1),
        "ci95_ha_saved": [round(lo, 1), round(hi, 1)],
        "significant": lo > 0,
        "pct_reduction": round(100 * pct_mean, 1),
        "pct_reduction_ci95": [round(100 * pct_lo, 1), round(100 * pct_hi, 1)],
        "pct_reduction_significant": pct_lo > 0,
        "per_fire": per_fire,
        "n_tied": n_tied,
        "n_improved": n_improved,
        "n_worse": n_worse,
        "max_single_fire_saving_ha": max_saving,
        "distribution_note": (
            f"{n_tied}/{len(used)} feux lies ; {n_worse}/{len(used)} ou la politique proposee fait "
            f"moins bien ; {n_improved}/{len(used)} ou elle fait mieux, dont un ecart maximal de "
            f"{max_saving} ha sur un seul feu. "
            + ("Gain tire par quelques feux qui s'emballent, pas uniforme sur l'ensemble."
               if n_improved and n_improved < len(used) // 2
               else "Gain relativement reparti sur l'ensemble des feux, pas seulement quelques cas "
                    "extremes.")
        ),
        "calibrated_params_used": {
            "ros_grass": params["ros_grass"], "ros_maquis": params["ros_maquis"],
            "ros_broadleaf": params["ros_broadleaf"], "ros_conifer": params["ros_conifer"],
            "k_wind": params["k_wind"], "k_slope": params["k_slope"],
            "moist_scale": params["moist_scale"],
        },
        "caveat": (
            "Ignition (position+date), localisation et vent sont REELS pour chaque feu retenu "
            "(station meteo la plus proche a la date exacte) ; terrain, routes et casernes sont "
            "ceux du monde reel (web/public/data/world.json). La physique de propagation (ros par "
            "combustible, k_wind, k_slope) est CALIBREE sur ces memes 69 feux, pas une mesure "
            "directe. L'humidite du combustible et toute la mecanique de suppression/extinction "
            "(rayon d'action des moyens, duree d'engagement) restent des hypotheses de modelisation, "
            "non mesurees -- comme pour la comparaison synthetique existante. La prevision interne "
            "de heuristique_web (nombre de moyens a envoyer) n'utilise pas le k_slope calibre (voir "
            "method_notes) ; seule la dynamique reelle simulee en beneficie."
        ),
    }

    out_path = ROOT / "dashboard" / "data" / "raw_kpi_real_fire_dispatch.json"
    out_path.write_text(json.dumps(out, indent=1, ensure_ascii=False))
    print(f"Ecrit {out_path} ({out_path.stat().st_size} octets)")
    print(f"n_real_fires_used={len(used)} n_excluded_no_wind={n_excluded_no_wind}")
    print(f"mean_ha_saved={out['mean_ha_saved']} ci95={out['ci95_ha_saved']} significant={out['significant']}")
    print(f"pct_reduction={out['pct_reduction']}% ci95={out['pct_reduction_ci95']} "
          f"significant={out['pct_reduction_significant']}")


if __name__ == "__main__":
    main()
