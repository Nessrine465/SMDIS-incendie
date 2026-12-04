"""Conversions lon/lat <-> metres locaux <-> indices de grille.

Projection equirectangulaire autour du centre de l'emprise. Le meme code existe cote
web (web/src/geo.js) : les deux doivent rester identiques.
Grille : ligne 0 = nord, colonne 0 = ouest, cellules carrees de `cell_m` metres.
"""
import math
from dataclasses import dataclass

R_EARTH = 6371008.8


@dataclass(frozen=True)
class Grid:
    lon_min: float
    lat_min: float
    lon_max: float
    lat_max: float
    nx: int
    ny: int
    cell_m: float

    @property
    def lat0(self):
        return (self.lat_min + self.lat_max) / 2

    @property
    def lon0(self):
        return (self.lon_min + self.lon_max) / 2

    def lonlat_to_xy(self, lon, lat):
        """Metres (est, nord) par rapport au centre."""
        x = math.radians(lon - self.lon0) * R_EARTH * math.cos(math.radians(self.lat0))
        y = math.radians(lat - self.lat0) * R_EARTH
        return x, y

    def xy_to_lonlat(self, x, y):
        lon = self.lon0 + math.degrees(x / (R_EARTH * math.cos(math.radians(self.lat0))))
        lat = self.lat0 + math.degrees(y / R_EARTH)
        return lon, lat

    def xy_to_cell(self, x, y):
        """(ligne, colonne) fractionnaires ; le centre de la grille est en (ny/2, nx/2)."""
        return self.ny / 2 - y / self.cell_m - 0.5, self.nx / 2 + x / self.cell_m - 0.5

    def cell_to_xy(self, r, c):
        return (c + 0.5 - self.nx / 2) * self.cell_m, (self.ny / 2 - r - 0.5) * self.cell_m

    def lonlat_to_cell(self, lon, lat):
        r, c = self.xy_to_cell(*self.lonlat_to_xy(lon, lat))
        return int(round(r)), int(round(c))

    def cell_to_lonlat(self, r, c):
        return self.xy_to_lonlat(*self.cell_to_xy(r, c))

    def to_meta(self):
        return {"bbox": [self.lon_min, self.lat_min, self.lon_max, self.lat_max],
                "nx": self.nx, "ny": self.ny, "cell_m": self.cell_m}


def grid_from_center(lon0, lat0, nx, ny, cell_m):
    half_x = nx * cell_m / 2
    half_y = ny * cell_m / 2
    dlon = math.degrees(half_x / (R_EARTH * math.cos(math.radians(lat0))))
    dlat = math.degrees(half_y / R_EARTH)
    return Grid(lon0 - dlon, lat0 - dlat, lon0 + dlon, lat0 + dlat, nx, ny, cell_m)
