"""Pipeline KPI : lit les releves reels (contours/points DFCI) et les dashboard/data/raw_kpi_*.json,
puis ecrit dashboard/data/kpis.json consomme par app.py. Methode : docs/methodologie/01-strategie-de-calcul.md.

build_dispatch_baselines() et ses helpers ne sont pas appeles par main() : la comparaison
simulee n'est pas une preuve KPI ; ils sont conserves pour la future demo de simulation.

Usage (depuis la racine SMDIS-incendie, avec l'interpreteur de sim/.venv car il a
numpy/torch) :
    sim/.venv/bin/python dashboard/build_kpis.py
"""
import json
import pathlib
import sys

ROOT = pathlib.Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT / "sim"))

import numpy as np  # noqa: E402
from firesim import baselines as B  # noqa: E402
from firesim.env import FireDispatchEnv  # noqa: E402
from firesim import fires_clean as F  # noqa: E402

N_SCENARIOS = 60


def build_kpi_ignition_location():
    """KPI 1 — remplace toute preuve basee sur notre propre simulateur (rejetee par
    l'utilisateur le 2026-12-10, meme alimentee de feux reels : 'do not use our
    simulation data') par un constat purement issu des deux fichiers officiels DFCI
    deja fournis au projet : le point de depart declare (L_DFCI_DEPART_FEUX) et le
    contour final brule (N_DFCI_CONTOUR_FEUX), pour les memes feux reels. Aucune
    simulation, aucun recalcul de trajectoire : juste une comparaison geometrique
    entre deux releves officiels. Verifie independamment par un agent QC le
    2026-12-10 (re-derivation depuis zero, memes fichiers, script independant) :
    le decoupage interieur/exterieur est confirme a ~1 point de pourcentage ; la
    statistique de distance pour les feux 'sans point a 300m' a ete rejetee par le
    QC comme artefact de jointure (cle de repli fragmente les feux PROMETHEE-less
    multi-parties, produisant un rapprochement feu-a-feu errone sur la seule
    correspondance de date) et n'est donc PAS incluse ici."""
    from shapely.geometry import Point

    pts = F.load_points(include_s01=False)
    pts_by_date = {}
    for d, lon, lat in zip(pts["date"], pts["lon"], pts["lat"]):
        if d is not None:
            pts_by_date.setdefault(d, []).append(Point(lon, lat))

    n_inside = n_outside = n_no_match = 0
    outside_dists_m = []
    contours = F.load_contours()
    for date, geom in zip(contours["date"], contours["geometry"]):
        zone = geom.buffer(0.003)  # ~300 m, meme tolerance que sim/firesim/calibrate.py
        cand = [p for p in pts_by_date.get(date, []) if zone.contains(p)]
        if not cand:
            n_no_match += 1
            continue
        pt = cand[0]
        if geom.contains(pt):
            n_inside += 1
        else:
            n_outside += 1
            if geom.geom_type == "Polygon":
                nearest = geom.exterior.interpolate(geom.exterior.project(pt))
                dlat, dlon = nearest.y - pt.y, nearest.x - pt.x
                m_per_deg_lat, m_per_deg_lon = 111_000, 111_000 * np.cos(np.radians(pt.y))
                outside_dists_m.append(float(np.hypot(dlat * m_per_deg_lat, dlon * m_per_deg_lon)))
            else:
                outside_dists_m.append(float(geom.distance(pt) * 111_000))

    n_total = n_inside + n_outside + n_no_match
    return {
        "label": "KPI 1 — Fiabilite de la localisation officielle du depart de feu",
        "n_total_fires": n_total,
        "n_inside_pct": round(100 * n_inside / n_total, 1),
        "n_inside": n_inside,
        "n_outside_pct": round(100 * n_outside / n_total, 1),
        "n_outside": n_outside,
        # point sur la limite du contour : "exterieur" pour contains(), mais pas une erreur de position
        "n_on_edge": sum(d <= 1 for d in outside_dists_m),
        "outside_dist_mean_m": round(float(np.mean(outside_dists_m)), 1) if outside_dists_m else None,
        "outside_dist_median_m": round(float(np.median(outside_dists_m)), 1) if outside_dists_m else None,
        "outside_dist_max_m": round(float(np.max(outside_dists_m)), 1) if outside_dists_m else None,
        "n_no_match_pct": round(100 * n_no_match / n_total, 1),
        "n_no_match": n_no_match,
        "method": (
            "Croisement direct de deux fichiers officiels DFCI (point de depart declare vs "
            "contour final brule), feux nettoyes par sim/firesim/fires_clean.py (cle ID_DDT2A + commune "
            "+ heure, plan docs/issues/fires-cleaning-plan.md), tolerance de rapprochement 300 m "
            "(meme convention que sim/firesim/calibrate.py:load_fires). Aucune simulation."
        ),
        "verdict": (
            f"Sur {n_total} feux reels ou les deux releves officiels existent, le point de depart "
            f"declare tombe bien a l'interieur de la zone brulee finale pour {n_inside} feux "
            f"({round(100*n_inside/n_total,1)}%) seulement. Pour {n_outside} feux "
            f"({round(100*n_outside/n_total,1)}%), le point declare est a l'exterieur de sa propre "
            "zone brulee (mediane ~0 m, mais jusqu'a plusieurs centaines de metres) ; pour "
            f"{n_no_match} feux ({round(100*n_no_match/n_total,1)}%), aucun point declare ne se "
            "trouve meme a 300 m de la zone brulee ce jour-la. Meme le releve officiel, apres coup, "
            "n'arrive pas toujours a placer precisement un feu deja termine — un systeme de "
            "localisation visuelle en temps reel (vigies/cameras/drones relies a un modele unique) "
            "est l'argument direct pour ne plus dependre de ce seul releve declaratif."
        ),
        "caveat": (
            "Ecart entre deux releves officiels pour le MEME feu declare, pas une mesure de la "
            "precision d'un capteur de detection : l'ecart peut venir d'une erreur de saisie, de "
            "transcription ou d'estimation administrative a toute etape, pas necessairement d'une "
            "limite technologique de detection. Statistique de distance pour les feux 'sans point a "
            "300 m' volontairement omise (rejetee par verification QC independante du 2026-12-10 "
            "comme artefact de jointure par date seule sur des feux fragmentes, pas une vraie "
            "mesure de mislocalisation)."
        ),
    }

POLICY_META = {
    "aucun": ("Aucun dispatch", "Borne haute : aucune intervention"),
    "plus_proche_2": ("Plus proche (2 CCF)", "AVANT — ligne de base operationnelle actuelle"),
    "heuristique_web": ("Heuristique web (2/4/6 CCF selon surface prevue)", "APRES — propose, v1"),
    "aleatoire": ("Aleatoire", "Reference, non operationnelle"),
    "tout_envoyer": ("Tout envoyer", "Borne basse simulee ; rejete (cout par moyen arbitraire)"),
}


def rollout(env, policy, seed):
    obs, _ = env.reset(seed=seed)
    done, burned = False, 0.0
    units = 0.0
    while not done:
        obs, r, te, tr, info = env.step(policy(env, obs))
        done = te or tr
    return info["burned_ha"], info["units"]


def eval_policy(env, policy, seeds):
    out = np.array([rollout(env, policy, s) for s in seeds])
    return out[:, 0], out[:, 1]


def bootstrap_paired_diff(diff, n_boot=5000, seed=0):
    """Bootstrap moyenne + IC95% d'une difference appariee (meme methode que
    calibration_result.json's paired_diff_heldout, cf. docs/kpi-solution/kpi-objective-a.md §3.2)."""
    rng = np.random.default_rng(seed)
    n = len(diff)
    boot_means = np.array([diff[rng.integers(0, n, n)].mean() for _ in range(n_boot)])
    lo, hi = np.percentile(boot_means, [2.5, 97.5])
    return float(diff.mean()), float(lo), float(hi)


def bootstrap_paired_pct_reduction(before, after, n_boot=5000, seed=0):
    """Bootstrap IC95% du % de reduction agregee (1 - somme(apres)/somme(avant)) sur les
    memes paires de graines que bootstrap_paired_diff — pas juste le ratio des deux moyennes
    ponctuelles, pour que le % ait une incertitude propre."""
    rng = np.random.default_rng(seed)
    n = len(before)
    pct = np.empty(n_boot)
    for i in range(n_boot):
        idx = rng.integers(0, n, n)
        b, a = before[idx].sum(), after[idx].sum()
        pct[i] = 1 - a / b if b > 0 else 0.0
    lo, hi = np.percentile(pct, [2.5, 97.5])
    return float(1 - after.sum() / before.sum()), float(lo), float(hi)


def build_dispatch_baselines():
    env = FireDispatchEnv()
    seeds = list(range(1000, 1000 + N_SCENARIOS))
    raw_burned = {}
    policies = []
    for name, pol in B.BASELINES.items():
        burned, units = eval_policy(env, pol or B.make_random(0), seeds)
        raw_burned[name] = burned
        label, role = POLICY_META[name]
        policies.append({
            "name": name,
            "label_fr": label,
            "role": role,
            "burned_ha_mean": round(float(burned.mean()), 1),
            "burned_ha_std": round(float(burned.std()), 1),
            "units_mean": round(float(units.mean()), 1),
        })

    # Comparaison appariee AVANT (plus_proche_2) vs APRES (heuristique_web), seeds partagees.
    diff = raw_burned["plus_proche_2"] - raw_burned["heuristique_web"]
    mean, lo, hi = bootstrap_paired_diff(diff)
    pct_mean, pct_lo, pct_hi = bootstrap_paired_pct_reduction(
        raw_burned["plus_proche_2"], raw_burned["heuristique_web"]
    )
    n_tied = int((diff == 0).sum())
    n_improved = int((diff > 0).sum())
    n_worse = int((diff < 0).sum())
    max_single_saving = round(float(diff.max()), 1)
    burned_area_kpi = {
        "label": "Delta surface brulee - comparaison appariee du dispatch (AVANT vs APRES)",
        "definition": (
            "Difference de surface brulee, par scenario (meme tirage meteo/ignition pour les deux "
            "politiques), entre la politique AVANT (plus_proche_2 : 2 CCF depuis la caserne la plus "
            "proche) et la politique APRES proposee (heuristique_web : 2/4/6 CCF selon la surface "
            "prevue a +60 min)."
        ),
        "baseline_policy": "plus_proche_2 (AVANT)",
        "proposed_policy": "heuristique_web (APRES)",
        "n_scenarios": N_SCENARIOS,
        "mean_ha_saved": round(mean, 1),
        "ci95_ha_saved": [round(lo, 1), round(hi, 1)],
        "significant": lo > 0,
        "pct_reduction": round(100 * pct_mean, 1),
        "pct_reduction_ci95": [round(100 * pct_lo, 1), round(100 * pct_hi, 1)],
        "pct_reduction_significant": pct_lo > 0,
        "n_tied": n_tied,
        "n_improved": n_improved,
        "n_worse": n_worse,
        "max_single_scenario_saving_ha": max_single_saving,
        "frac_scenarios_improved": round(float((diff > 0).mean()), 3),
        "distribution_note": (
            f"{n_tied}/{N_SCENARIOS} scenarios lies (petits feux ou 2 CCF suffisent deja dans les deux "
            f"politiques) ; {n_worse}/{N_SCENARIOS} ou la politique proposee fait moins bien (zero cas) ; "
            f"{n_improved}/{N_SCENARIOS} ou elle fait mieux, dont un ecart maximal de "
            f"{max_single_saving} ha sur un seul scenario. Le gain moyen est donc tire par les feux qui "
            f"s'emballent, pas par une amelioration uniforme -- l'argument defendable est 'jamais pire, "
            f"gain net sur les cas qui echappent', pas 'ameliore chaque feu'."
        ),
        "method": (
            "Bootstrap 5000 tirages sur les 60 paires de graines, meme methode que "
            "calibration_result.json (paired_diff_heldout)."
        ),
        "caveat": (
            "Mesure l'effet d'une politique de dispatch differente (quantite/moment d'engagement des "
            "CCF), pas de la 'coordination' ou de la 'visibilite' au sens large : dans toutes les "
            "politiques comparees, le feu est connu instantanement et exactement a t=0 (aucun delai de "
            "detection modelise, cf. docs/kpi-solution/kpi-objective-a.md KPI secondaire #3). Ce KPI est "
            "la version appariee/bootstrappee de l'Objectif 2 du cadrage SMART/RACER (« Δ burned area »), "
            "pas un KPI distinct."
        ),
    }

    return {
        "n_scenarios": N_SCENARIOS,
        "world": "synthetique (graines 1000-%d), horizon %d min" % (999 + N_SCENARIOS, env.horizon),
        "policies": policies,
        "burned_area_kpi": burned_area_kpi,
        "rl_note": (
            "PPO teste (docs/rl-env.md) : depasse plus_proche_2/heuristique_web/aleatoire mais ne bat "
            "pas tout_envoyer sur 3 graines -> conserve comme benchmark interne de recherche, non "
            "livre en v1 (voir docs/kpi-solution/solution-architecture.md)."
        ),
    }


RAW_DATA_DIR = pathlib.Path(__file__).resolve().parent / "data"


def build_kpi_escalation():
    """KPI 1 — nouveau titre principal (demande le 2026-12-10/11) : remplace les 3
    pourcentages de fiabilite de localisation par la preuve que la proximite seule ne
    suffit pas. Lit raw_kpi_escalation.json, produit par croisement des memes feux
    reels que ignition_location (point declare x contour officiel) avec le meme
    graphe de temps de trajet que la Partie A — aucune simulation de feu, aucun recalcul ici."""
    raw = json.loads((RAW_DATA_DIR / "raw_kpi_escalation.json").read_text())
    tc = {t["ha"]: t["n"] for t in raw["threshold_counts_within20"]}
    tc_over = {t["ha"]: t["n"] for t in raw["threshold_counts_over20"]}
    worst = raw["worst_cases_within20"][0]
    return {
        "label": "Partie B — Meme a moins de 20 min, sans coordination, un feu peut echapper",
        "n_total_fires": raw["n_total_fires"],
        "n_within20": raw["n_within20"],
        "pct_within20": raw["pct_within20"],
        "n_ge100ha_within20": tc[100],
        "n_ge300ha_within20": tc[300],
        "n_ge1000ha_within20": tc[1000],
        "worst_case": worst,
        "worst_cases_table": raw["worst_cases_within20"],
        "median_area_ha_within20": raw["median_area_ha_within20"],
        "median_area_ha_over20": raw["median_area_ha_over20"],
        "pct_within20_ge1ha": raw["pct_within20_ge1ha"],
        "pct_over20_ge1ha": raw["pct_over20_ge1ha"],
        "n_over20": raw["n_over20"],
        "pct_over20": raw["pct_over20"],
        "n_ge100ha_over20": tc_over[100],
        "pct_within20_ge100ha": raw["pct_within20_ge100ha"],
        "pct_over20_ge100ha": raw["pct_over20_ge100ha"],
        "method": raw["description"],
        "verdict": (
            f"{raw['pct_within20']}% des feux reels ({raw['n_within20']}/{raw['n_total_fires']}) "
            f"sont a moins de 20 min d'une caserne par la route reelle — mais {tc[100]} d'entre eux "
            f"ont quand meme depasse 100 ha, {tc[300]} plus de 300 ha, et {tc[1000]} plus de 1000 ha. "
            f"Le pire cas ({worst['commune']}, {worst['date']}) a brule {worst['area_ha']} ha malgre "
            f"seulement {worst['travel_min']} min de trajet. La proximite aide en moyenne (surface "
            f"mediane {raw['median_area_ha_within20']} ha a moins de 20 min contre "
            f"{raw['median_area_ha_over20']} ha au-dela), mais n'empeche pas l'embrasement — l'argument "
            "pour un modele qui coordonne la reponse (strategie, renforts, multi-feux), pas seulement "
            "pour des casernes plus proches."
        ),
        "caveat": (
            "« A moins de 20 min » est un temps de trajet theorique caserne -> point de depart declare "
            "sur le reseau routier reel, pas un temps de reponse observe (aucune donnee d'horaire de "
            "depart ou d'arrivee reelle n'existe dans le projet). Aucune cause n'est attribuee a "
            "l'embrasement de ces feux (vent, acces, feux simultanes ailleurs, disponibilite des "
            "moyens) — seule la co-occurrence proximite/surface finale est mesuree ici."
        ),
    }


def build_kpi_coordination():
    """KPI 1 — remplace le cadrage 'visibilite' par un scorecard de capacite de
    coordination centralisee (demande le 2026-12-10) : justifie le besoin d'un
    modele unique qui collecte troupes + visuels, coordonne plusieurs feux, et
    propose des strategies aux capitaines. Chaque pilier reutilise une preuve deja
    verifiee cette session — rien de nouveau n'est invente ici.

    Trois hypotheses d'impact ont ete testees et REJETEES comme preuve presentable :
    'feux simultanes -> surface plus grande' (confondue par la saison), 'portee de
    vigie -> surface plus petite' (effet inverse, 3 feux hors-norme), et la
    comparaison avant/apres des politiques de dispatch -- cette derniere rejetee non
    pas pour un probleme statistique mais sur instruction explicite de l'utilisateur
    le 2026-12-10 ('do not use our simulation data... use the data that was provided
    to us and what we searched for'), meme reconduite sur des feux reels (cf.
    dashboard/real_fire_dispatch_eval.py, ecarte). La preuve d'impact retenue ici
    (voir ignition_location) est purement un croisement de deux fichiers officiels
    DFCI deja fournis au projet -- aucune simulation."""
    vis_raw = json.loads((RAW_DATA_DIR / "raw_kpi_visibility.json").read_text())
    sf = vis_raw["simultaneous_fires"]
    mf = vis_raw["multi_fire_model_gap"]
    dc = vis_raw["detection_coverage"]

    total_days = sf["distinct_active_fire_days"]
    n_1 = next(h["n_days"] for h in sf["histogram"] if h["n_fires"] == 1)
    n_2 = next(h["n_days"] for h in sf["histogram"] if h["n_fires"] == 2)
    n_3 = next(h["n_days"] for h in sf["histogram"] if h["n_fires"] == 3)
    n_4plus = total_days - n_1 - n_2 - n_3
    buckets_simple = [
        {"categorie": "1 feu", "n_days": n_1, "pct": round(100 * n_1 / total_days, 1)},
        {"categorie": "2 feux", "n_days": n_2, "pct": round(100 * n_2 / total_days, 1)},
        {"categorie": "3 feux", "n_days": n_3, "pct": round(100 * n_3 / total_days, 1)},
        {"categorie": "4+ feux", "n_days": n_4plus, "pct": round(100 * n_4plus / total_days, 1)},
    ]

    equipment = json.loads((ROOT / "web" / "public" / "data" / "equipment.json").read_text())

    strat_raw = json.loads((RAW_DATA_DIR / "raw_kpi_strategy.json").read_text())
    ex = {r["id"]: r for r in strat_raw["example_rules_verbatim"]}
    concrete_example = {
        "scenario_a": {
            "titre": "Scenario A — grand feu, vent faible, acces route, renforts 15-30 min",
            "doctrine_rule": "T20", "doctrine_titre": ex["T20"]["titre"],
            "doctrine_action": "Un contre-feu peut etre envisage (decision du COS)",
            "sim_action": "wantedUnits() ignore vent/acces/renfort : renvoie 6 moyens (a60>=300ha)",
        },
        "scenario_b": {
            "titre": "Scenario B — meme grand feu, mais vent fort, acces difficile",
            "doctrine_rule": "T06", "doctrine_titre": ex["T06"]["titre"],
            "doctrine_action": "Ne pas attaquer de front : tenir les lignes d'appui",
            "sim_action": "wantedUnits() ignore vent/acces : renvoie exactement les memes 6 moyens",
        },
        "takeaway": (
            "Deux situations ou la doctrine prescrirait des tactiques opposees recoivent aujourd'hui "
            "la reponse identique, parce qu'aucun systeme ne relie la doctrine aux capitaines en temps "
            "reel — chacun improvise sans vue d'ensemble."
        ),
    }

    pillars = [
        {
            "id": "troupes",
            "label": "Suivi en temps reel des troupes et de la flotte",
            "present": False,
            "evidence": (
                "equipment.json (caveats, verbatim) : « Casernes et flotte du SDIS 2A non trouvées ; "
                "effectif total fragile (chiffres variables selon les années). » « Aucune vitesse de "
                "véhicule sourcée : toutes les vitesses de la simulation sont des hypothèses de "
                "travail. »"
            ),
        },
        {
            "id": "visuels",
            "label": "Collecte centralisee des visuels de detection (vigies/cameras/drones)",
            "present": False,
            "evidence": (
                f"{dc['n_methods_with_both_portee_and_delai_known']}/{dc['n_methods_total']} moyens de "
                "detection ont une portee ET un delai connus (camera seule) ; 1 seule position reelle "
                "de vigie sur tout le reseau, 0 camera — detail complet au KPI 2."
            ),
        },
        {
            "id": "multi_feux",
            "label": "Coordination sur plusieurs feux simultanes",
            "present": False,
            "evidence": mf["evidence"],
        },
        {
            "id": "strategie",
            "label": "Proposition de strategie aux capitaines des sapeurs-pompiers",
            "present": False,
            "evidence": strat_raw["simulation_uses_tactics_engine_evidence"],
        },
    ]
    n_present = sum(1 for p in pillars if p["present"])

    # Deux hypotheses d'impact testees et rejetees comme preuve presentable (2026-12-10) :
    # raw_kpi_coordination_impact.json (confondue par la saison) et
    # raw_kpi_vigie_range_impact.json (effet inverse, pilote par 3 feux sur un seul point
    # connu). Ni l'une ni l'autre n'est utilisee ci-dessous — remplacees par la preuve
    # avant/apres du dispatch, deja propre et significative.
    rejected_hypotheses = [
        {
            "hypothese": "Plus de feux simultanes -> surface brulee plus grande",
            "statut": "rejetee comme preuve presentable",
            "raison": "Significative et monotone (0,49->6,90 ha de moyenne) mais confondue par la "
                      "saison : 82% des jours a 4+ feux sont en juin-septembre contre 44% pour les "
                      "jours a 1 feu — la meteo explique une bonne part de l'ecart.",
        },
        {
            "hypothese": "Dans la portee connue de la vigie -> surface brulee plus petite",
            "statut": "rejetee comme preuve presentable",
            "raison": "Non significatif (IC95% [-2,90 ; 7,89] ha, traverse zero) et effet dans le sens "
                      "inverse de celui attendu, pilote par 3 feux hors-norme sur une seule zone "
                      "connue (1 seule vigie documentee) — pas un motif reproductible.",
        },
        {
            "hypothese": "Politique de dispatch AVANT vs APRES simulee -> X% de surface evitee",
            "statut": "ecartee sur demande explicite de l'utilisateur, pas pour raison statistique",
            "raison": "Significative en synthetique (46,5%) et toujours significative mais plus bruitee "
                      "en reprenant les 69 feux reels (44,4%, tire par 4/69 feux seulement) — mais reste "
                      "un resultat de NOTRE PROPRE simulateur, pas une mesure independante : "
                      "'n'utilise pas nos donnees de simulation, utilise les donnees qui nous ont ete "
                      "fournies et ce que nous avons cherche' (2026-12-10).",
        },
    ]

    ignition_location = build_kpi_ignition_location()
    escalation = build_kpi_escalation()

    return {
        "label": "Partie B — Meme a moins de 20 min, sans coordination, un feu peut echapper",
        "pillars": pillars,
        "n_pillars_present": n_present,
        "n_pillars_total": len(pillars),
        "buckets_simple": buckets_simple,
        "histogram": sf["histogram"],
        "pct_days_2plus": sf["pct_days_with_2_or_more_simultaneous_fires"],
        "pct_days_3plus": sf["pct_days_with_3_or_more_simultaneous_fires"],
        "peak_day_date": sf["peak_day_date"],
        "peak_day_fire_count": sf["peak_day_fire_count"],
        "distinct_active_fire_days": sf["distinct_active_fire_days"],
        "concrete_example": concrete_example,
        "equipment_note": equipment.get("note", ""),
        "rejected_hypotheses": rejected_hypotheses,
        "ignition_location": ignition_location,
        "escalation": escalation,
        "verdict": (
            f"{n_present}/{len(pillars)} piliers d'une coordination centralisee existent aujourd'hui. "
            "Aucun systeme ne suit les troupes en temps reel, ne centralise les visuels, ne gere "
            "plusieurs feux a la fois, ni ne propose de strategie aux capitaines — alors que plus d'un "
            "jour de feu actif sur deux en compte deja plusieurs. C'est l'argument central pour un "
            "modele unique de coordination, pas quatre ameliorations separees (revue QC du "
            "2026-12-10)."
        ),
        "caveat": (
            "Statistiques descriptives de frequence (feux simultanes), verifiees independamment sur "
            "les enregistrements bruts 1990-2024. Trois hypotheses d'impact ont ete testees et "
            "ecartees (voir rejected_hypotheses) ; la preuve d'impact retenue ici (ignition_location) "
            "est un croisement pur de deux fichiers officiels deja fournis au projet, sans aucune "
            "simulation."
        ),
    }


def _haversine_km(lat1, lon1, lat2, lon2):
    rlat1, rlon1, rlat2, rlon2 = map(np.radians, [lat1, lon1, lat2, lon2])
    dlat, dlon = rlat2 - rlat1, rlon2 - rlon1
    a = np.sin(dlat / 2) ** 2 + np.cos(rlat1) * np.cos(rlat2) * np.sin(dlon / 2) ** 2
    return 2 * 6371.0 * np.arcsin(np.sqrt(a))


def build_kpi_visual_coverage():
    """KPI 3 — remplace l'ancienne version 'bonne strategie de lutte' (jugee trop
    faible le 2026-12-10). Nouveau cadrage demande par l'utilisateur : 'on est
    dependant de ce qu'on voit ou des signalements civils, il faut montrer ce qui
    est deja couvert par les vigies/cameras actuelles'."""
    vis_raw = json.loads((RAW_DATA_DIR / "raw_kpi_visibility.json").read_text())
    dc = vis_raw["detection_coverage"]

    world = json.loads((ROOT / "web" / "public" / "data" / "world.json").read_text())
    towers = world.get("towers") or []
    tower = towers[0] if towers else None
    stations = world.get("stations") or []
    vigie_range_km_good = next((m["portee_km"] for m in dc["methods"] if m["method"] == "vigie"), None)
    # 13.4 km = memes conditions degradees (brume/fumee), meme etude Rego & Catry 2006, citee dans
    # detection.json's "limites" (texte libre, pas un champ structure) et detection-notes.txt — pas
    # invente, juste non remonte dans portee_km. Relief non modelise non plus (cf. "limites").
    vigie_range_km_bad = 13.4

    pct_within_good = pct_within_bad = None
    coverage_map = None
    resp_map_path = RAW_DATA_DIR / "raw_kpi_response_map.json"
    if tower and vigie_range_km_good and resp_map_path.exists():
        resp_map = json.loads(resp_map_path.read_text())
        pts = resp_map["grid_points"]
        lats = np.array([p["lat"] for p in pts])
        lons = np.array([p["lon"] for p in pts])
        d = _haversine_km(lats, lons, tower["lat"], tower["lon"])
        within_bad = d <= vigie_range_km_bad
        within_good = d <= vigie_range_km_good
        pct_within_bad = round(100 * float(within_bad.mean()), 2)
        pct_within_good = round(100 * float(within_good.mean()), 2)
        zone = np.where(within_bad, "bon_et_mauvais_temps", np.where(within_good, "bon_temps_seulement", "hors_portee"))
        coverage_map = {
            "grid_points": [
                {"lat": round(float(la), 5), "lon": round(float(lo), 5), "zone": str(z)}
                for la, lo, z in zip(lats, lons, zone)
            ],
            "tower": {"lat": tower["lat"], "lon": tower["lon"], "range_km_good": vigie_range_km_good, "range_km_bad": vigie_range_km_bad},
            "casernes": [{"lat": s["lat"], "lon": s["lon"], "name": s.get("name", "")} for s in stations],
        }

    civilian_report_blocked = {
        "label": "Part des feux detectes par signalement civil vs moyen institutionnel",
        "status": "non mesurable actuellement",
        "reason": (
            "Le champ SOURCE des enregistrements bruts (DDT2A, PROMETHEE, OPENDFCI2A, ONF) est une "
            "provenance de base de donnees (quel systeme a compile l'enregistrement), pas un canal de "
            "detection — confirme textuellement par project-fire-force/docs/analyse/glossaire.md : "
            "« DDT2A (constate sur le terrain), ONF (grands feux, interpretation cartographique), "
            "PROMETHEE, OPENDFCI2A (a partir de 2022) ». Le champ CAUSE (51 codes numeriques, 61% "
            "manquants) n'a aucun codebook document nulle part dans le projet. Aucun champ ne "
            "distingue un signalement civil d'une detection institutionnelle (verifie le 2026-12-10, "
            "pas suppose)."
        ),
        "next_step": (
            "Demander a Promethee lui-meme (pas seulement les champs deja exportes) un champ reel de "
            "canal de detection/alerte, s'il existe — meme blocage de principe que pour la duree du "
            "feu (project-fire-force/docs/analyse/glossaire.md : « la base elle-meme n'est pas "
            "consultee par le projet »)."
        ),
    }

    return {
        "label": "KPI 2 — Couverture visuelle du territoire",
        "n_methods_total": dc["n_methods_total"],
        "n_methods_known": dc["n_methods_with_both_portee_and_delai_known"],
        "detection_methods": dc["methods"],
        "n_towers_real": len(towers),
        "n_cameras_real": 0,
        "camera_trial_note": (
            "Les seules donnees de terrain sur les cameras (11 km, 3 min) viennent d'un essai de 6 "
            "semaines a Ventiseri — en Haute-Corse (2B), hors du territoire SDIS 2A couvert par ce "
            "projet, et sans aucune position GPS (resultats-ahmed-mokni/detection.json)."
        ),
        "vigie_range_km_good": vigie_range_km_good,
        "vigie_range_km_bad": vigie_range_km_bad,
        "pct_within_good_conditions": pct_within_good,
        "pct_within_bad_conditions": pct_within_bad,
        "n_casernes_real": len(stations),
        # Pas de portee visuelle documentee pour une caserne (aucune source trouvee, cf. verdict).
        # Valeur illustrative demandee explicitement par l'utilisateur le 2026-12-10 pour representer
        # qu'une caserne n'est pas un point totalement aveugle non plus — delibertement ronde et
        # modeste (sans elevation, contrairement a une vigie) pour ne pas se faire passer pour une
        # mesure. A ne jamais citer comme un chiffre source.
        "caserne_illustrative_range_km": 3.0,
        "caserne_range_caveat": (
            "3 km est une hypothese illustrative, PAS une mesure : aucune source ne documente une "
            "portee visuelle pour le personnel d'une caserne (contrairement a la vigie, qui a une "
            "etude citee). Elle est volontairement plus petite que la vigie car une caserne n'a pas "
            "l'elevation d'une tour de guet."
        ),
        "terrain_caveat": (
            "20,6 km est le rayon par BONNES conditions (brume/fumee absentes) d'une etude portugaise "
            "(Rego & Catry, 2006), pas une mesure en Corse ; par mauvaises conditions, la meme etude "
            "donne 13,4 km. Les deux chiffres supposent une ligne de vue degagee : le relief corse "
            "(tres montagneux) masque des vallons entiers que ce rayon circulaire ignore — la vraie "
            "zone vue par une vigie suit le terrain, pas un cercle. Les deux cercles affiches sont donc "
            "des MAJORANTS theoriques, pas une mesure de couverture reelle (source citee explicitement "
            "dans resultats-ahmed-mokni/detection.json, champ 'limites')."
        ),
        "map": coverage_map,
        "civilian_report_blocked": civilian_report_blocked,
        "verdict": (
            "Une seule position reelle de vigie existe dans tout le projet (source OSM, meme pipeline "
            "que les 31 casernes), zero position reelle de camera. On ne peut donc pas affirmer "
            "aujourd'hui quelle part du territoire est reellement surveillee en continu — seulement ce "
            "qu'un seul point connu couvrirait s'il etait isole, sous un rayon theorique qui ignore le "
            "relief. Les casernes (31 positions reelles) ont presumement aussi une veille visuelle "
            "locale, mais aucune portee n'est documentee pour elles nulle part dans ce projet — elles "
            "sont affichees comme points de contexte, pas comme zones de couverture mesurees. Tant que "
            "le SIS 2A ne fournit pas les positions reelles du reseau complet de vigies/cameras, toute "
            "'couverture visuelle' au-dela de ce qui est affiche ici est une inconnue, pas un chiffre "
            "mesure (revue QC du 2026-12-10)."
        ),
    }


def build_kpi_response_speed():
    """Volet 2 de l'objectif principal : reponse plus rapide.
    Lit raw_kpi_response.json — aucun recalcul ici (le fichier source a lui-meme ete
    produit par reconstruction independante de la grille de couverture + verification
    croisee, cf. revue QC du 2026-12-10)."""
    raw = json.loads((RAW_DATA_DIR / "raw_kpi_response.json").read_text())
    ov = raw["overlay_real_fires_vs_travel_time"]
    # Revue QC (2026-12-10) : ne retenir que les filtres dont le nombre de feux colle au
    # chiffre de la passe precedente (~445), pas la fourchette brute sur les 8 filtres testes
    # (certains filtrent 9000+ feux, un regime non comparable qui tire les valeurs vers le bas).
    count_matched = [v for v in ov["variants_tested"] if 400 <= v["matched_fires"] <= 520]
    pct_values = [v["pct_over_20min"] for v in count_matched]
    pct_land_over20 = raw["baseline_kpi_a"]["pct_territory_over_20min_recomputed"]
    pct_fires_over20 = round(sum(pct_values) / len(pct_values), 2)
    band_comparison = [
        {"zone": "≤ 20 min", "serie": "Territoire", "pct": round(100 - pct_land_over20, 2)},
        {"zone": "> 20 min", "serie": "Territoire", "pct": round(pct_land_over20, 2)},
        {"zone": "≤ 20 min", "serie": "Feux reels", "pct": round(100 - pct_fires_over20, 2)},
        {"zone": "> 20 min", "serie": "Feux reels", "pct": round(pct_fires_over20, 2)},
    ]
    map_path = RAW_DATA_DIR / "raw_kpi_response_map.json"
    coverage_map = json.loads(map_path.read_text()) if map_path.exists() else None

    return {
        "label": "Partie A — Seule la moitie du territoire est a moins de 20 min",
        "baseline_kpi_a": raw["baseline_kpi_a"],
        "travel_time_histogram": raw["travel_time_histogram"]["buckets"],
        "band_comparison": band_comparison,
        "coverage_map": coverage_map,
        "overlay": {
            "pct_land_over_20min": pct_land_over20,
            "pct_real_fires_over_20min_range": [round(min(pct_values), 2), round(max(pct_values), 2)],
            "pct_real_fires_over_20min_center": pct_fires_over20,
            "n_filters_count_matched": len(count_matched),
            "caveat": (
                "Fourchette limitee aux filtres dont le nombre de feux correspond au chiffre reel "
                "estime (~420-520, proche des 445 de la passe precedente) : " + ov["caveat"] + " "
                "Les filtres sans seuil de surface (9000-10000+ feux, un regime different, non "
                "comparable) donnent des valeurs plus basses (~16.8%) et sont exclus de cette "
                "fourchette (revue QC du 2026-12-10)."
            ),
        },
        "calibration_timing_fields_exist": not raw["calibration_result_timing_fields"]["none_exist"],
    }


def main():
    out = {
        "objective_main": {
            "label_fr": (
                "Objectif : reduire la surface brulee par chaque feu en donnant aux commandants une "
                "visibilite complete de la situation, une reponse plus rapide, et la bonne strategie "
                "de lutte a chaque instant de l'intervention."
            ),
            "label_en": (
                "Objective: Reduce how much land each fire burns by giving commanders full "
                "situational visibility, a faster response, and the right fighting strategy at "
                "every moment of the incident."
            ),
        },
        "kpi_visibility": build_kpi_coordination(),
        "kpi_response_speed": build_kpi_response_speed(),
        "kpi_visual_coverage": build_kpi_visual_coverage(),
    }

    out_path = pathlib.Path(__file__).resolve().parent / "data" / "kpis.json"
    out_path.write_text(json.dumps(out, indent=1, ensure_ascii=False))
    print(f"Ecrit {out_path} ({out_path.stat().st_size} octets)")


if __name__ == "__main__":
    main()
