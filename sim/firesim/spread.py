"""Propagation du feu sur grille, ecrite en operations tensorielles (PyTorch).

Modele : automate cellulaire probabiliste a 8 voisins. Pour chaque cellule source en
feu et chaque direction d, la vitesse de propagation est

    ROS = ros0(combustible) * f_humidite * exp(k_vent * U * cos(angle)) * exp(k_pente * tan(pente))

(forme exponentielle inspiree de Rothermel, pas le modele complet : valeurs des
coefficients non calibrees). La probabilite qu'une cellule voisine s'enflamme pendant
un pas dt est p = 1 - exp(-ROS * dt / distance). Les sources independantes se combinent
par 1 - prod(1 - p).

Le tenseur d'etat a une dimension de lot B : B scenarios (vent, humidite, ignitions
differents) avancent en parallele, ce qui sert a l'entrainement RL.

Conventions : grille [B, H, W], ligne 0 = nord, colonne 0 = ouest. x vers l'est,
y vers le nord. `wind_dir_deg` = direction VERS laquelle le vent souffle, mesuree depuis
le nord dans le sens horaire (0 = vers le nord, 90 = vers l'est).
"""
from __future__ import annotations

import math
from dataclasses import dataclass

import torch

from . import fuel as fuel_mod

# (d_row, d_col) ; ligne +1 = vers le sud. Vecteur est/nord associe pour le vent.
DIRS = [(-1, -1), (-1, 0), (-1, 1), (0, -1), (0, 1), (1, -1), (1, 0), (1, 1)]

K_WIND = 0.034  # par (km/h) : calibre sur 69 feux reels (docs/calibration.md), non verifie
K_SLOPE = 3.5   # sur tan(pente) : non calibre
MAX_FACTOR = 12.0  # borne du facteur vent*pente, evite des vitesses absurdes


@dataclass
class SpreadConfig:
    cell_m: float = 250.0
    dt_min: float = 5.0
    horizon_min: float = 720.0
    k_wind: float = K_WIND
    k_slope: float = K_SLOPE


def _shift(src: torch.Tensor, dr: int, dc: int) -> torch.Tensor:
    """Deplace `src` [B,H,W] de (dr, dc) : out[r+dr, c+dc] = src[r, c], 0 hors grille."""
    out = torch.zeros_like(src)
    H, W = src.shape[-2:]
    rs, re = max(0, -dr), H - max(0, dr)
    cs, ce = max(0, -dc), W - max(0, dc)
    if re <= rs or ce <= cs:
        return out
    out[..., rs + dr:re + dr, cs + dc:ce + dc] = src[..., rs:re, cs:ce]
    return out


def _shifted_height(h: torch.Tensor, dr: int, dc: int) -> torch.Tensor:
    """Hauteur du voisin situe en (r+dr, c+dc), bord replique."""
    padded = torch.nn.functional.pad(h[None, None], (1, 1, 1, 1), mode="replicate")[0, 0]
    H, W = h.shape
    return padded[1 + dr:1 + dr + H, 1 + dc:1 + dc + W]


def simulate(
    height: torch.Tensor,            # [H, W] metres
    fuel: torch.Tensor,              # [H, W] int, codes de fuel.py
    ignition: torch.Tensor,          # [B, H, W] bool, cellules allumees a t=0
    wind_kmh: torch.Tensor | float,  # [B] ou scalaire
    wind_dir_deg: torch.Tensor | float,
    moisture: torch.Tensor | float,  # [B] ou scalaire, fraction (0.08 = 8 %)
    cfg: SpreadConfig | None = None,
    generator: torch.Generator | None = None,
    suppress: torch.Tensor | None = None,  # [B, H, W] bool, cellules ou le feu est stoppe
) -> torch.Tensor:
    """Retourne le temps d'arrivee du feu [B, H, W] en minutes (inf si jamais atteint)."""
    cfg = cfg or SpreadConfig()
    dev = ignition.device
    B, H, W = ignition.shape
    height = height.to(dev, torch.float32)
    fuel = fuel.to(dev).long()

    def as_batch(x):
        t = torch.as_tensor(x, dtype=torch.float32, device=dev)
        return t.expand(B).clone() if t.dim() == 0 else t

    wind = as_batch(wind_kmh)
    wdir = as_batch(wind_dir_deg) * math.pi / 180.0
    moist = as_batch(moisture)
    # vecteur unitaire vers lequel le vent souffle, en (est, nord)
    w_e, w_n = torch.sin(wdir), torch.cos(wdir)

    ros0_l, burn_l, mext_l = fuel_mod.tables()
    ros0 = torch.tensor(ros0_l, device=dev)[fuel]       # [H, W]
    burn = torch.tensor(burn_l, device=dev)[fuel]
    mext = torch.tensor(mext_l, device=dev)[fuel]
    burnable = ros0 > 0

    # amortissement par l'humidite : lineaire jusqu'a l'humidite d'extinction
    damp = (1.0 - moist.view(B, 1, 1) / mext.clamp(min=1e-6).unsqueeze(0)).clamp(0.0, 1.0)
    base = ros0.unsqueeze(0) * damp                      # [B, H, W]

    # facteurs directionnels precalcules : (dist, vent[B], pente[H,W]) par direction
    dir_terms = []
    for dr, dc in DIRS:
        dist = cfg.cell_m * math.hypot(dr, dc)
        d_e, d_n = dc / math.hypot(dr, dc), -dr / math.hypot(dr, dc)
        cos_a = w_e * d_e + w_n * d_n                    # [B]
        f_wind = torch.exp(cfg.k_wind * wind * cos_a).view(B, 1, 1)
        dh = _shifted_height(height, dr, dc) - height    # montee de la source vers la cible
        tan_s = dh / dist
        f_slope = torch.exp(cfg.k_slope * tan_s).unsqueeze(0)
        factor = (f_wind * f_slope).clamp(max=MAX_FACTOR)
        dir_terms.append((dr, dc, dist, factor))

    inf = torch.tensor(float("inf"), device=dev)
    arrival = torch.where(ignition, torch.zeros((), device=dev), inf).expand(B, H, W).clone()
    n_steps = int(math.ceil(cfg.horizon_min / cfg.dt_min))
    blocked = ~burnable.unsqueeze(0).expand(B, H, W)
    if suppress is not None:
        blocked = blocked | suppress.to(dev)

    for step in range(n_steps):
        t = step * cfg.dt_min
        burning = (arrival <= t) & (t < arrival + burn.unsqueeze(0))
        if not burning.any():
            break
        unburnt = torch.isinf(arrival) & ~blocked
        # proba de ne pas s'enflammer = produit des (1 - p) sur les sources voisines
        survive = torch.ones_like(base)
        src_active = burning.float()
        for dr, dc, dist, factor in dir_terms:
            # source (r,c) -> cible (r+dr,c+dc). Le facteur vent*pente est defini cote source :
            # on le decale vers la cible ; ros0 et humidite sont ceux de la cible.
            src_shift = _shift(src_active, dr, dc)
            f_shift = _shift(factor.expand(B, H, W).contiguous(), dr, dc)
            ros = base * f_shift
            p = 1.0 - torch.exp(-ros * cfg.dt_min / dist)
            survive = survive * (1.0 - p * src_shift)
        p_ign = (1.0 - survive) * unburnt
        draw = torch.rand(p_ign.shape, generator=generator, device=dev)
        new = draw < p_ign
        arrival = torch.where(new, torch.full_like(arrival, t + cfg.dt_min), arrival)
    return arrival


def burned_area_ha(arrival: torch.Tensor, t_min: float, cell_m: float) -> torch.Tensor:
    """Surface atteinte avant t_min, en hectares, par scenario [B]."""
    return (arrival <= t_min).flatten(1).sum(1).float() * (cell_m ** 2) / 1e4
