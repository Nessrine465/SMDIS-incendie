"""Environnement Gymnasium de dispatch de moyens (CCF) sur le modele de propagation.

HYPOTHESES DU SIMULATEUR (non verifiees, a ne pas presenter comme des faits) :
  * Seuls les CCF comptent (VSAV / VLHR ignores). Un moyen engage ne revient pas a la caserne.
  * Trajet = Dijkstra sur le reseau routier, vitesses CCF de web/src/equipment.js
    (route 55 km/h, secondaire 80 % de la route, piste 20 km/h) + delai de depart 5 min.
  * Point d'engagement = noeud routier le plus proche de l'allumage.
  * SUPPRESSION (hypothese de simulation, non calibree) : a chaque pas de 10 min, chaque moyen
    arrive choisit la cellule en feu la plus proche de son noeud d'engagement et traite un
    disque de rayon R_UNIT_M (300 m) autour : les cellules en feu du disque sont eteintes et les
    cellules non brulees du disque sont bloquees (ligne d'arret cumulative). Deux moyens ne
    visent pas la meme zone. Aucune source ne donne cette capacite : c'est un parametre libre.
  * Propagation par morceaux : spread.simulate est rappele a chaque pas avec, comme allumage, les
    cellules encore en feu. Approximation : une cellule re-allumee brule a nouveau jusqu'a la fin
    du pas (leger sur-estimation de la propagation, <= 10 min par cellule et par pas).

Observation (float32, taille fixe 11 + 3*K) : vent/30, sin/cos direction, humidite, ligne et
colonne d'allumage normalisees, combustible/4, altitude/2000, temps ecoule/horizon,
log1p(ha brules)/8, moyens engages/8, puis par station parmi les K plus proches (par duree de
trajet) : duree de trajet+depart /120 (3 si injoignable), CCF disponibles/3, caserne valide.

Action : MultiDiscrete([N_LEVELS]*K) = nombre de CCF (0..3) a envoyer depuis chacune des K stations
les plus proches ; masque `action_masks()` (compatible MaskablePPO) = niveau <= disponibles.
Une decision toutes les STEP_MIN minutes (0 = envoyer rien).

Recompense : -(hectares brules supplementaires) a chaque pas (somme = -surface finale), moins
COST_UNIT_HA par moyen envoye, moins LATE_HA_PER_MIN par minute au-dela de LATE_AFTER_MIN
pour l'arrivee de chaque moyen (retard d'arrivee).
"""
from __future__ import annotations

import heapq
import json
import math
from pathlib import Path

import gymnasium as gym
import numpy as np
import torch
from gymnasium import spaces

from . import fuel as fuel_mod
from .geo import Grid
from .spread import SpreadConfig, simulate

ROOT = Path(__file__).resolve().parents[2]
SYNTHETIC_WORLD = ROOT / "web" / "public" / "data" / "world.synthetic.json"
REAL_WORLD = ROOT / "web" / "public" / "data" / "world.json"

TURNOUT_MIN = 5.0
KMH_CCF = {"route": 55.0, "secondaire": 55.0 * 0.8, "piste": 20.0}   # equipment.js, non verifie
R_UNIT_M = 300.0
STEP_MIN = 10.0
HORIZON_MIN = 240.0
N_LEVELS = 4
COST_UNIT_HA = 2.0
LATE_AFTER_MIN = 30.0
LATE_HA_PER_MIN = 0.2


class FireWorld:
    """Monde charge depuis un world*.json : terrain, combustible, routes, casernes."""

    def __init__(self, path):
        d = json.loads(Path(path).read_text(encoding="utf-8"))
        m = d["meta"]
        self.grid = Grid(*m["bbox"], m["nx"], m["ny"], m["cell_m"])
        shape = (m["ny"], m["nx"])
        self.height = torch.tensor(d["heightmap"], dtype=torch.float32).view(shape)
        self.fuel = torch.tensor(d["fuel"], dtype=torch.long).view(shape)
        ros0 = torch.tensor(fuel_mod.tables()[0])
        self.burnable = ros0[self.fuel] > 0
        self.burn_min = torch.tensor(fuel_mod.tables()[1])[self.fuel]
        nodes = d["roads"]["nodes"]
        self.n_nodes = len(nodes)
        xy = np.array([self.grid.lonlat_to_xy(n[0], n[1]) for n in nodes])
        self.node_xy = xy
        adj = [[] for _ in nodes]
        for a, b, cls in d["roads"]["edges"]:
            length = float(np.hypot(*(xy[a] - xy[b])))
            sec = length / (KMH_CCF.get(cls, 20.0) * 1000 / 60.0)    # minutes
            adj[a].append((b, sec))
            adj[b].append((a, sec))
        self.adj = adj
        self.stations = d["stations"]
        self.n_ccf = np.array([s["units"].count("CCF") for s in self.stations])
        self.station_node = np.array([s["node"] for s in self.stations])
        self._cache: dict[int, np.ndarray] = {}

    def travel_times(self, station_idx: int) -> np.ndarray:
        """Minutes de trajet CCF depuis une caserne vers tous les noeuds (mis en cache)."""
        if station_idx in self._cache:
            return self._cache[station_idx]
        dist = np.full(self.n_nodes, np.inf)
        src = int(self.station_node[station_idx])
        dist[src] = 0.0
        pq = [(0.0, src)]
        while pq:
            dd, u = heapq.heappop(pq)
            if dd > dist[u]:
                continue
            for v, w in self.adj[u]:
                nd = dd + w
                if nd < dist[v]:
                    dist[v] = nd
                    heapq.heappush(pq, (nd, v))
        self._cache[station_idx] = dist
        return dist

    def nearest_node(self, r: int, c: int) -> int:
        x, y = self.grid.cell_to_xy(r, c)
        return int(np.argmin((self.node_xy[:, 0] - x) ** 2 + (self.node_xy[:, 1] - y) ** 2))


_WORLDS: dict[str, FireWorld] = {}


def load_world(path=SYNTHETIC_WORLD) -> FireWorld:
    key = str(Path(path).resolve())
    if key not in _WORLDS:
        _WORLDS[key] = FireWorld(path)
    return _WORLDS[key]


class FireDispatchEnv(gym.Env):
    metadata = {"render_modes": []}

    def __init__(self, world: FireWorld | str | Path | None = None, k_stations: int = 4,
                 horizon_min: float = HORIZON_MIN, step_min: float = STEP_MIN):
        if world is None:
            world = SYNTHETIC_WORLD
        self.world = world if isinstance(world, FireWorld) else load_world(world)
        self.K = k_stations
        self.horizon = horizon_min
        self.step_min = step_min
        w = self.world
        self.cfg = SpreadConfig(cell_m=w.grid.cell_m, dt_min=5.0, horizon_min=step_min)
        self.H, self.W = w.grid.ny, w.grid.nx
        self.action_space = spaces.MultiDiscrete([N_LEVELS] * self.K)
        self.observation_space = spaces.Box(-1.0, 4.0, shape=(11 + 3 * self.K,), dtype=np.float32)
        self._yy, self._xx = np.mgrid[0:self.H, 0:self.W]

    # ---------------------------------------------------------------- scenario
    def reset(self, *, seed=None, options=None):
        super().reset(seed=seed)
        rng = self.np_random
        w = self.world
        opts = options or {}
        burnable = np.argwhere(w.burnable.numpy())
        if "ignition" in opts:
            r, c = opts["ignition"]
        else:
            r, c = burnable[rng.integers(len(burnable))]
        self.ign = (int(r), int(c))
        self.wind = float(opts.get("wind_kmh", rng.uniform(5.0, 40.0)))
        self.wdir = float(opts.get("wind_dir_deg", rng.uniform(0.0, 360.0)))
        self.moist = float(opts.get("moisture", rng.uniform(0.04, 0.14)))
        self.gen = torch.Generator().manual_seed(int(rng.integers(2**31 - 1)))
        self.arrival = torch.full((self.H, self.W), float("inf"))
        self.arrival[self.ign] = 0.0
        self.out = torch.zeros(self.H, self.W, dtype=torch.bool)       # eteintes par les moyens
        self.block = torch.zeros(self.H, self.W, dtype=torch.bool)     # lignes d'arret
        self.t = 0.0
        self.units: list[dict] = []        # {"arrive": minute d'arrivee}
        self.node = w.nearest_node(*self.ign)
        # K stations les plus proches par duree de trajet vers le point d'engagement
        eta = np.array([w.travel_times(i)[self.node] for i in range(len(w.stations))])
        order = np.argsort(eta)[: self.K]
        self.st_idx = np.full(self.K, -1)
        self.st_eta = np.full(self.K, np.inf)
        self.st_idx[: len(order)] = order
        self.st_eta[: len(order)] = eta[order] + TURNOUT_MIN
        self.avail = np.array([w.n_ccf[i] if i >= 0 else 0 for i in self.st_idx], dtype=int)
        self.avail[~np.isfinite(self.st_eta)] = 0
        self.burned_ha = self._burned_ha()
        return self._obs(), {"burned_ha": self.burned_ha, "ignition": self.ign}

    def _burned_ha(self) -> float:
        return float(torch.isfinite(self.arrival).sum()) * self.world.grid.cell_m ** 2 / 1e4

    def _burning(self) -> torch.Tensor:
        return (self.arrival <= self.t) & (self.t < self.arrival + self.world.burn_min) & ~self.out

    def _obs(self) -> np.ndarray:
        w = self.world
        r, c = self.ign
        o = [self.wind / 30.0, math.sin(math.radians(self.wdir)), math.cos(math.radians(self.wdir)),
             self.moist * 5.0, r / self.H, c / self.W, float(w.fuel[r, c]) / 4.0,
             float(w.height[r, c]) / 2000.0, self.t / self.horizon,
             math.log1p(self.burned_ha) / 8.0, len(self.units) / 8.0]
        for k in range(self.K):
            fin = np.isfinite(self.st_eta[k])
            o += [min(self.st_eta[k] / 120.0, 3.0) if fin else 3.0, self.avail[k] / 3.0, float(fin)]
        return np.array(o, dtype=np.float32)

    def action_masks(self) -> np.ndarray:
        """Masque plat [K*N_LEVELS] bool (format MaskablePPO) ; le niveau 0 est toujours valide."""
        m = np.zeros((self.K, N_LEVELS), dtype=bool)
        for k in range(self.K):
            m[k, : min(N_LEVELS - 1, int(self.avail[k])) + 1] = True
        return m.reshape(-1)

    # ---------------------------------------------------------------- dynamique
    def _suppress(self):
        """Applique la suppression des moyens arrives (voir hypotheses en tete de module)."""
        engaged = sum(1 for u in self.units if u["arrive"] <= self.t)
        if not engaged:
            return
        burning = self._burning()
        if not burning.any():
            return
        pts = torch.nonzero(burning).numpy()
        rad = R_UNIT_M / self.world.grid.cell_m
        nr, nc = self.world.grid.xy_to_cell(*self.world.node_xy[self.node])
        d2 = (pts[:, 0] - nr) ** 2 + (pts[:, 1] - nc) ** 2
        alive = np.ones(len(pts), dtype=bool)
        for _ in range(engaged):
            if not alive.any():
                break
            i = int(np.argmin(np.where(alive, d2, np.inf)))
            r0, c0 = pts[i]
            disk = (self._yy - r0) ** 2 + (self._xx - c0) ** 2 <= rad ** 2
            disk_t = torch.from_numpy(disk)
            self.out |= burning & disk_t
            self.block |= disk_t
            alive &= ((pts[:, 0] - r0) ** 2 + (pts[:, 1] - c0) ** 2) > rad ** 2

    def step(self, action):
        action = np.asarray(action, dtype=int).reshape(-1)
        if action.shape != (self.K,) or (action < 0).any() or (action >= N_LEVELS).any():
            raise ValueError("action invalide")
        mask = self.action_masks().reshape(self.K, N_LEVELS)
        cost = 0.0
        for k, n in enumerate(action):
            if n and not mask[k, n]:
                n = int(self.avail[k])           # clamp : jamais plus que le disponible
            for _ in range(int(n)):
                arrive = self.t + self.st_eta[k]
                self.units.append({"arrive": float(arrive)})
                cost += COST_UNIT_HA + LATE_HA_PER_MIN * max(0.0, self.st_eta[k] - LATE_AFTER_MIN)
            self.avail[k] -= int(n)
        before = self.burned_ha
        self._suppress()
        burning = self._burning()
        if burning.any():
            seed = burning & ~self.block
            sub = simulate(self.world.height, self.world.fuel, seed[None], self.wind, self.wdir,
                           self.moist, cfg=self.cfg, generator=self.gen,
                           suppress=(self.block | self.out)[None])[0]
            new = torch.isfinite(sub) & (sub > 0) & torch.isinf(self.arrival)
            self.arrival = torch.where(new, self.t + sub, self.arrival)
        self.t += self.step_min
        self.burned_ha = self._burned_ha()
        fire_out = not self._burning().any()
        terminated = bool(fire_out)
        truncated = (not terminated) and self.t >= self.horizon
        reward = -(self.burned_ha - before) - cost
        info = {"burned_ha": self.burned_ha, "units": len(self.units), "t": self.t}
        return self._obs(), float(reward), terminated, truncated, info
