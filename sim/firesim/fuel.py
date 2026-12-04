"""Table des combustibles.

Valeurs de travail, NON VERIFIEES (`verified` reste False : aucune n'a de source citee).
2026-12-07 : ros0 de l'herbe, du maquis et de la foret feuillue recalibres sur 69 feux reels
(DDTM 2A, 1990-2024) : multiplicateurs 0.79 / 0.57 / 0.54 (docs/calibration.md). Gain mesure
sur feux tenus a l'ecart : erreur de surface 1.12 -> 0.61 (log10) ; la FORME du feu n'est pas
amelioree. Vitesse et duree sont confondues (duree supposee, mediane 6 h) : ces valeurs
ne sont pas des vitesses physiques. Coniferes : non identifie, valeur d'origine conservee.
Elles seront remplacees par le tableau de Yassine des qu'il est relu.
"""
from dataclasses import dataclass

NON_BURNABLE, GRASS, MAQUIS, BROADLEAF, CONIFER = 0, 1, 2, 3, 4


@dataclass(frozen=True)
class Fuel:
    code: int
    name: str
    ros0: float          # vitesse de propagation de base, m/min, sans vent ni pente
    burn_min: float      # duree pendant laquelle une cellule enflammee propage, minutes
    moisture_ext: float  # humidite d'extinction (fraction), au-dela le feu ne se propage plus
    verified: bool = False


FUELS = [
    Fuel(NON_BURNABLE, "non combustible (eau, roche, bati)", 0.0, 0.0, 0.0),
    Fuel(GRASS, "herbe", 9.4, 20.0, 0.30),
    Fuel(MAQUIS, "maquis", 4.0, 60.0, 0.30),
    Fuel(BROADLEAF, "foret feuillue", 1.35, 90.0, 0.30),
    Fuel(CONIFER, "foret de coniferes", 4.0, 90.0, 0.28),
]
BY_CODE = {f.code: f for f in FUELS}


def tables(n_codes=None):
    """Retourne trois listes indexees par code : ros0, burn_min, moisture_ext."""
    n = n_codes or (max(BY_CODE) + 1)
    ros0 = [BY_CODE[c].ros0 if c in BY_CODE else 0.0 for c in range(n)]
    burn = [BY_CODE[c].burn_min if c in BY_CODE else 0.0 for c in range(n)]
    mext = [BY_CODE[c].moisture_ext if c in BY_CODE else 0.0 for c in range(n)]
    return ros0, burn, mext
