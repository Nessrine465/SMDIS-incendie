"""Emplacements des donnees brutes externes (hors depot).

Les donnees brutes (feux DFCI, meteo) vivent dans le projet voisin project-fire-force.
Definir FIRE_FORCE_DATA pour pointer vers son dossier data/ sur une autre machine.
"""
import os
from pathlib import Path

REPO = Path(__file__).resolve().parents[2]
RAW = Path(os.environ.get("FIRE_FORCE_DATA", REPO.parent.parent / "project-fire-force" / "data")) / "raw"

FIRE_DIR = RAW / "fire" / "ddtm2a-feux-1973-2025"
CONTOURS = FIRE_DIR / "3c53a869-0fb8-4bbd-8f68-f8a390022d94" / "N_DFCI_CONTOUR_FEUX_1990-2024_S_02A"
POINTS = FIRE_DIR / "c6bea028-59d1-4f05-b385-d0895dc35cc0" / "L_DFCI_DEPART_FEUX_1990-2024_P_02A"
WEATHER_DIR = RAW / "index_weather"
WEATHER_GZ = WEATHER_DIR / "s08_q20_previous_rr_t_vent" / "Q_20_previous-1950-2024_RR-T-Vent.csv.gz"
WORLD = REPO / "web" / "public" / "data" / "world.json"
