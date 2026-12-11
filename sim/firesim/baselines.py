"""Politiques de reference pour FireDispatchEnv. Signature : policy(env, obs) -> action.

Toutes decident au pas 0 (alerte initiale) puis ne font plus rien, sauf `random`.
"""
from __future__ import annotations

import numpy as np
import torch

from .coverage import RULES
from .env import N_LEVELS, FireDispatchEnv
from .spread import burned_area_ha, simulate


def _fill(env: FireDispatchEnv, n_units: int) -> np.ndarray:
    """Envoie n_units CCF depuis les stations les plus proches (par duree), dans la limite du dispo."""
    act = np.zeros(env.K, dtype=int)
    left = n_units
    for k in np.argsort(env.st_eta):
        if left <= 0:
            break
        take = min(left, int(env.avail[k]), N_LEVELS - 1)
        act[k] = take
        left -= take
    return act


def no_dispatch(env, obs):
    return np.zeros(env.K, dtype=int)


def nearest(env, obs):
    """2 CCF depuis la caserne la plus proche (complete par la suivante si elle n'en a qu'un)."""
    return _fill(env, 2) if env.t == 0 else np.zeros(env.K, dtype=int)


def send_all(env, obs):
    return np.minimum(env.avail, N_LEVELS - 1) if env.t == 0 else np.zeros(env.K, dtype=int)


def make_random(seed: int = 0):
    rng = np.random.default_rng(seed)

    def random_policy(env, obs):
        if env.t != 0:
            return np.zeros(env.K, dtype=int)
        m = env.action_masks().reshape(env.K, N_LEVELS)
        return np.array([rng.choice(np.flatnonzero(m[k])) for k in range(env.K)])
    return random_policy


def predicted_area60(env: FireDispatchEnv) -> float:
    """Surface prevue a +60 min SANS intervention (comme le fait l'appli web via le serveur)."""
    ign = torch.zeros(1, env.H, env.W, dtype=torch.bool)
    ign[0, env.ign[0], env.ign[1]] = True
    cfg = type(env.cfg)(cell_m=env.cfg.cell_m, dt_min=5.0, horizon_min=60.0)
    arr = simulate(env.world.height, env.world.fuel, ign, env.wind, env.wdir, env.moist, cfg=cfg,
                   generator=torch.Generator().manual_seed(12345))
    return float(burned_area_ha(arr, 60.0, env.cfg.cell_m)[0])


def ccf_units(area60_ha: float) -> int:
    """Nombre de CCF selon la surface prevue a +60 min (web/src/dispatch_rules.json)."""
    for t in RULES["ccf_units"]["thresholds"]:
        if area60_ha >= t["min_area60_ha"]:
            return t["units"]
    return RULES["ccf_units"]["base"]


def heuristic(env, obs):
    """Regle partagee avec web/src/sim.js (dispatch_rules.json), plafonnee au disponible."""
    if env.t != 0:
        return np.zeros(env.K, dtype=int)
    return _fill(env, ccf_units(predicted_area60(env)))


BASELINES = {
    "aucun": no_dispatch,
    "plus_proche_2": nearest,
    "heuristique_web": heuristic,
    "aleatoire": None,        # instancie par seed dans l'evaluation
    "tout_envoyer": send_all,
}
