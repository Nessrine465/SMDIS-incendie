# 03 — Pipeline de données et nettoyage

Ce document décrit le flux de données tel qu’il existe dans le code : sources brutes, nettoyage, fichiers dérivés, puis utilisateurs (simulateur, visualiseur 3D, tableau de bord). Chaque point renvoie au fichier concerné.

---

## 1. Vue d’ensemble

```mermaid
flowchart LR
  subgraph EXT["Hors dépôt : FIRE_FORCE_DATA/raw/"]
    FP["L_DFCI_DEPART_FEUX_1990-2024_P_02A<br/>(points d’éclosion DFCI)"]
    FC["N_DFCI_CONTOUR_FEUX_1990-2024_S_02A<br/>(contours brûlés DFCI)"]
    WX["Q_20_previous-1950-2024_RR-T-Vent.csv.gz<br/>(Météo-France, quotidien)"]
  end
  subgraph WR["data/world-raw/ (local, exclu de Git)"]
    OSM["osm/corse-latest.osm.pbf"]
    DEM["altitude/*.tif (Copernicus GLO-30)"]
    BDF["bdforet/ (IGN BD FORÊT v2)"]
    COM["communes_2A.geojson (IGN ADMIN EXPRESS)"]
  end
  RES["recherche doctrine et moyens<br/>tactics.json, equipment.json<br/>(hors dépôt)"]

  OSM & DEM & BDF & COM --> BRW["sim/scripts/build_real_world.py<br/>(firesim/realworld.py)"]
  BRW --> WJ["web/public/data/world.json"]
  BW["sim/scripts/build_world.py"] --> WS["web/public/data/world.synthetic.json"]

  WJ --> COV["sim/scripts/coverage_report.py<br/>(firesim/coverage.py)"]
  COV --> CR["sim/coverage_report.json"]
  COV --> CJ["web/public/data/coverage.json<br/>(lu par personne)"]

  PATHS["sim/firesim/paths.py<br/>(FIRE_FORCE_DATA)"] -.-> FP & FC & WX
  FP & FC --> CLEAN["sim/firesim/fires_clean.py<br/>(plan de nettoyage)"]
  WJ & FP & FC & WX --> CAL["sim/scripts/calibrate.py<br/>(firesim/calibrate.py)"]
  CAL --> CRJ["sim/calibration_result.json"]

  RES -. "buildRuntime*() (manuel)" .-> RT["web/public/data/tactics.json<br/>web/public/data/equipment.json"]

  CLEAN & WJ & RT --> GEN["dashboard/scripts/run_all.py<br/>(gen_*.py)"] --> RAW["dashboard/data/raw_kpi_*.json"]
  CLEAN --> BK["dashboard/build_kpis.py"]
  RAW & WJ & RT --> BK
  BK --> KJ["dashboard/data/kpis.json"] --> APP["dashboard/app.py (Streamlit)"]

  WJ & RT --> WEB["web/ (Three.js)"]
  WJ --> SRV["sim/firesim/server.py<br/>/api/spread"] --> WEB
  WS --> ENV["sim/firesim/env.py<br/>(environnement RL)"]
```

Deux mondes sont construits à partir de données ouvertes : un réel et un synthétique. Le monde réel sert à la couverture en temps de trajet, à la calibration, au serveur de propagation et au visualiseur. Le tableau de bord lit les relevés DFCI, nettoyés par un seul module (`sim/firesim/fires_clean.py`). Tous ses fichiers intermédiaires se régénèrent avec `dashboard/scripts/run_all.py` (§7).

---

## 2. Sources brutes

| Source | Emplacement | Dans Git ? | Utilisée par |
|---|---|---|---|
| Points d’éclosion DFCI 1973–1980, 1981–1989 (S01) et 1990–2024 (S02) | `<FIRE_FORCE_DATA>/raw/fire/ddtm2a-feux-1973-2025/c6bea028-…/L_DFCI_DEPART_FEUX_*_P_02A` | Non | `firesim/fires_clean.py`, `firesim/calibrate.py` (`POINTS`) |
| Contours brûlés DFCI 1990–2024 | `…/3c53a869-…/N_DFCI_CONTOUR_FEUX_1990-2024_S_02A` | Non | `firesim/fires_clean.py`, `firesim/calibrate.py` (`CONTOURS`) |
| INSEE COG 2026 (S10) | `<FIRE_FORCE_DATA>/raw/territory/s10-insee-cog-2026/` | Non | `pipeline/territory/build_dim_territory.py` |
| Météo quotidienne Météo-France (S08 : vent, pluie, température) | `<FIRE_FORCE_DATA>/raw/index_weather/s08_q20_previous_rr_t_vent/Q_20_previous-1950-2024_RR-T-Vent.csv.gz` | Non | `firesim/calibrate.py` (`WEATHER_GZ`), `pipeline/weather/build_station_crosswalk.py` |
| OpenStreetMap, extrait Geofabrik Corse (2026-12-07, ODbL) | `data/world-raw/osm/corse-latest.osm.pbf` | Non (`.git/info/exclude`) | `realworld.py` : routes, pistes, casernes, points d’eau, tours de guet |
| Copernicus DEM GLO-30, 4 dalles | `data/world-raw/altitude/*.tif` | Non | `realworld.py` : altitude moyenne par cellule |
| IGN BD FORÊT v2.0, 2A, millésime 2017-05-10 | `data/world-raw/bdforet/…/FORMATION_VEGETALE.shp` | Non | `realworld.py` : combustible |
| IGN ADMIN EXPRESS, communes 2A | `data/world-raw/communes_2A.geojson` | Non | `realworld.py` : masque du département ; `pipeline/` |
| Recherche doctrine et moyens (Ahmed Mokni) | hors dépôt ; copiée dans `web/public/data/tactics.json`, `equipment.json` | Non | Tests web, fichiers web |

Licences et URL : `data/world-raw/PROVENANCE.md`.

> **Un seul point de configuration pour les données externes.** Les relevés de feux, la météo et le COG INSEE ne sont pas dans le dépôt. Leurs chemins sont définis une fois dans `sim/firesim/paths.py` (`FIRE_DIR`, `CONTOURS`, `POINTS`, `WEATHER_DIR`, `WEATHER_GZ`). Par défaut, ils pointent vers un dossier `data/` frère du dépôt, hors Git. Sur une autre machine, définir `FIRE_FORCE_DATA` vers ce dossier `data/`. `calibrate.py`, `fires_clean.py`, `dashboard/scripts/` et `pipeline/` lisent tous ce module. Seul `sim/calibration_result.json` garde, dans son champ `data`, les chemins de la machine qui a lancé la calibration.

---

## 3. Le dossier `pipeline/`

Deux étapes, toutes deux relançables. Elles utilisent l’interpréteur du simulateur (`sim/.venv/bin/python`), car elles importent `sim/firesim/paths.py`.

### 3.1 `pipeline/weather/build_station_crosswalk.py`

- **Rôle :** rattacher chaque poste Météo-France du département 20 à une commune de Corse-du-Sud. Méthode : test point dans polygone (lancer de rayon), après un filtre par boîte englobante. Un poste hors 2A est marqué `2B_ou_hors_2A`. Des coordonnées illisibles donnent `coordonnees_invalides`.
- **Entrées :** `data/world-raw/communes_2A.geojson` et les fichiers `s08_q20_*/*.csv.gz` sous `WEATHER_DIR`.
- **Sortie :** `data/staging/weather/station_crosswalk.csv` : 252 postes, dont 104 en Corse-du-Sud. La sortie régénérée est identique, octet pour octet, à la version versionnée.
- **Utilisation :** aucun code ne la lit aujourd’hui. Elle servira à l’indice proxy de l’objectif B (`docs/issues/weather-proxy-index.md`).

### 3.2 `pipeline/territory/` : dimension territoire historisée

- **`build_dim_territory.py`** construit la dimension commune historisée (type 2) de la Corse-du-Sud. Entrées : COG INSEE 2026 (`v_commune_depuis_1943.csv`, `v_mvt_commune_2026.csv`), dossier `<FIRE_FORCE_DATA>/raw/territory/s10-insee-cog-2026` par défaut. Sorties dans `data/staging/territory/` : `dim_territory.csv`, `crosswalk.csv`, `events.csv`. Deux exécutions donnent des fichiers identiques.
- **Correction :** le script d’origine bouclait sans fin sur le COG actuel. Quatre communes des Yvelines et de l’Essonne changent deux fois de département en 1968–1969, ce qui crée un cycle. Une garde anti-cycle règle le problème. Aucun résultat de Corse-du-Sud ne change (`events.csv` identique).
- **Résultat :** **254 lignes** (124 communes actuelles), contre 251 auparavant. Le script suit désormais les fusions en plusieurs étapes. Il ajoute 3 communes absorbées : Tivolaggio (par Propriano en 1974), Poggio-di-Tallano et Sant’Andréa-di-Tallano (par Sainte-Lucie-de-Tallano en 1965). `crosswalk.csv` porte les colonnes `first_change_date` (ancien `change_date`) et `hops` (nombre d’étapes jusqu’au code actuel).
- **`test_dim_territory.py` : 7 tests** (script Python simple, sans pytest) : clé unique ; périodes sans chevauchement et contiguës (lignée principale) ; une version courante par commune ; communes courantes = communes S11 ; anciens codes présents ; communes absorbées closes la veille de leur fusion.

```bash
sim/.venv/bin/python pipeline/territory/build_dim_territory.py
sim/.venv/bin/python pipeline/territory/test_dim_territory.py      # 7 « OK », code de sortie 0
sim/.venv/bin/python pipeline/weather/build_station_crosswalk.py
```

---

## 4. Nettoyage des relevés de feux (S01 + S02)

### 4.1 Règles du plan

`docs/issues/fires-cleaning-plan.md` fixe ces règles, tirées des fiches S01/S02 et de `docs/modele-cible/04-donnees-concurrentes.md` :

1. **Identifiants non uniques.** `ID_DDT2A` (numéro Prométhée + date) n’est pas une clé. Dans S02, 172 valeurs sont partagées par 816 lignes. La clé retenue est `(ID_DDT2A, code commune, heure du feu)`. Les 172 groupes se répartissent ainsi :
   - 68 groupes de lignes identiques : on garde une ligne ;
   - 77 groupes avec même identifiant, commune et heure, mais des attributs différents : on garde une ligne selon la règle de survie ;
   - 27 groupes avec une commune ou une heure différente : ce sont des feux distincts, on garde toutes les lignes.
2. **Règle de survie**, dans l’ordre : `SOURCE` (`DDT2A` > `ONF` > `OPENDFCI2A` > `PROMETHEE`) ; cause connue avant cause inconnue ; `SURFACE` > 0 avant surface nulle ; enfin première ligne du fichier.
3. **Volumes attendus :** 22 699 lignes brutes (S01 + S02) → 22 080 après déduplication (619 retirées). S02 seul : 13 191 → 12 574.
4. **Unité de surface :** le fichier `L_DFCI_DEPART_FEUX_1973-1980_P_02A` est en m² (rapport médian aux contours ≈ 1/10 000). On divise par 10 000. Les fichiers 1981–1989 et 1990–2024 sont déjà en hectares. La sortie a une colonne `surface_ha` et une colonne `surface_unite_source` pour la traçabilité.

### 4.2 Code : `sim/firesim/fires_clean.py`

Le plan est codé une seule fois, dans `sim/firesim/fires_clean.py`. Tests : `sim/tests/test_fires_clean.py` (tests unitaires sur tables synthétiques, test d’intégration sur les fichiers réels). Fonctions :

- `load_points(include_s01=True)` : une ligne par feu (`fire_id`, `id_ddt2a`, `date`, `heure`, `commune`, `insee_com`, `lon`, `lat`, `area_ha`, `surface_unite_source`, `n_rows_merged`, `dedup_note`, …) ;
- `load_contours()` : une ligne par feu 1990–2024. Les parties de polygone sont regroupées par la même clé, les surfaces additionnées, la géométrie en WGS84 (`n_parts`) ;
- `CLEANING_REPORT` : comptes de chaque étape.

Comptes obtenus, conformes au plan :

| Étape | Résultat |
|---|---|
| Points S01 + S02 | 22 699 → **22 080** lignes |
| Points S02 (1990–2024) | 13 191 → **12 574** feux ; 27 groupes gardés comme feux distincts, 77 résolus par la règle de survie |
| Groupes identiques | 71 à la clé composite (les 68 du plan + 3 paires de doublons dans les 27 groupes distincts, vérifiées) |
| Conversion m² → ha (1973–1980) | 3 189 lignes |
| Contours 1990–2024 | 1 380 lignes → **1 376** feux |

La valeur `PROMETHE` (faute de frappe dans la source) est traitée comme `PROMETHEE`.

**Utilisateurs :** `dashboard/build_kpis.py` (fiabilité de localisation de l’éclosion) et tous les scripts de `dashboard/scripts/`, via `_common.py` (point d’entrée unique : `load_fires()` / `load_contours()`). Les jours de feu sont regroupés partout sur le champ `date` nettoyé. Avant ce module, chaque calcul dédupliquait à sa manière. Exemple : déduplication sur `ID_DDT2A` seul, soit 12 547 feux pour les feux simultanés. Les chiffres de KPI concernés sont à jour dans `01-strategie-de-calcul.md`.

`firesim/calibrate.py` (`load_fires`) garde sa propre sélection : feux de 50 à 5 000 ha, point d’éclosion du même jour dans un rayon d’environ 300 m (`buffer(0.003)`), sinon centroïde. Changer cette sélection obligerait à refaire la calibration.

La conversion m² → ha ne concerne que 1973–1980. Aucun KPI actuel n’utilise les fichiers antérieurs à 1990.

---

## 5. Construction du monde réel (`world.json`)

Script : `sim/scripts/build_real_world.py [taille_cellule_m]` (200 m par défaut). Il appelle `build_real_world` (`sim/firesim/realworld.py:277`).

| Étape | Code | Détail |
|---|---|---|
| Grille et masque | `grid_for_communes`, rasterisation des communes | 362 × 583 cellules de 200 m. Cellule hors département = masque 0. |
| Altitude | `sample_dem` | Moyenne par cellule sur les 4 dalles Copernicus (image intégrale). Altitude ≤ 0,5 m = mer. |
| Combustible | `rasterize_fuel`, `fuel_code` | Couche BD Forêt `FORMATION_VEGETALE` rasterisée. Lande → maquis ; formation herbacée et forêt ouverte → herbe ; conifères → conifères ; forêt mixte → conifères si conifères dominants, sinon feuillus ; feuillus → feuillus. Hors BD Forêt (bâti, roche, eau, cultures) = non combustible. Correspondance **non vérifiée** (`PROVENANCE.md`). |
| Routes | `read_osm`, `road_class`, `build_graph` | Classes OSM : `route` (motorway, trunk, primary…), `secondaire` (unclassified, residential, service…), `piste` (track). Tracés simplifiés par Douglas-Peucker (tolérance 30 m), composantes isolées écartées. Résultat : 55 197 nœuds, 58 534 arêtes. |
| Casernes | `_classify_poi` + raccordement | Casernes OSM du département, raccordées au nœud routier le plus proche (rejet au-delà de 1 500 m) : **31 casernes**. Moyens = jeu **par défaut** `["CCF","CCF","VLHR","VSAV"]`, avec `units_assumed: true` (OSM ne contient pas les véhicules). |
| Eau et vigies | `_classify_poi` | 300 points d’eau (réservoirs, poteaux, bassins, points d’aspiration), 1 tour de guet. |

Le monde **synthétique** (`sim/scripts/build_world.py`, graine 7) produit `world.synthetic.json` avec le même format. Il sert à l’environnement RL (`firesim/env.py:47`) et aux tests.

---

## 6. Fichiers dérivés

### 6.1 Couverture en temps de trajet : `sim/coverage_report.json`

Script : `sim/scripts/coverage_report.py`, qui appelle `analyze` (`firesim/coverage.py:252`).

- **Graphe :** arêtes du monde réel, pondérées par les vitesses supposées d’un camion-citerne feux de forêt (CCF) : route 55 km/h, secondaire 44 km/h (55 × 0,8), piste 20 km/h. Ce sont des **hypothèses**, lues dans `web/src/dispatch_rules.json` (§6.4).
- **Temps d’une cellule combustible :** Dijkstra depuis chaque caserne jusqu’aux nœuds. On garde la meilleure des 6 liaisons nœud → cellule les plus proches, avec la marche hors route à 5 km/h (`KNN = 6`, `KMH_OFFROAD = 5.0`).
- **Résultats :** 3 739,6 km² combustibles, 31 casernes, médiane 19,7 min. Couverture à 10, 20, 30 et 45 min : 16,68 %, **51,06 %**, 75,73 %, 90,86 %. D’où l’indicateur « **48,94 %** du territoire combustible à plus de 20 min ».
- **Optimisation :** positions mobiles optimales pour k = 5, 10 et 20 unités. Méthode gloutonne, puis programme linéaire en nombres entiers (OR-Tools) sur un sous-échantillon de cellules, pondéré par la surface ou par le risque.
- **Seconde sortie :** `web/public/data/coverage.json` (raster grossier). **Aucun code ne la lit.** Elle est gardée pour une future couche « couverture » du visualiseur 3D.

### 6.2 Calibration : `sim/calibration_result.json`

Script : `sim/scripts/calibrate.py fit|report`, qui s’appuie sur `firesim/calibrate.py`.

- **Feux :** contours DFCI réels de 50 à 5 000 ha dans l’emprise du monde, avec un vent de station disponible : **69 feux**. 67 ont un point d’éclosion déclaré, les autres sont placés au centroïde.
- **Méthode :** recherche aléatoire des multiplicateurs de propagation (`ros_*`, `k_wind`, `k_slope`, `moist_scale`). Validation croisée en 2 plis **découpés par année**, évaluation sur les feux mis de côté. Mesures : IoU, Sørensen, log du rapport de surfaces, comparaison appariée par bootstrap (`paired_diff_heldout`).
- **Fichiers intermédiaires :** les résultats de `fit` vont dans `/tmp` (indiqué en tête du script) et sont perdus au redémarrage. Seul `calibration_result.json` est conservé.

### 6.3 Doctrine et moyens pour le web : `web/public/data/tactics.json`, `equipment.json`

Ces deux fichiers sont produits à partir de la recherche d’Ahmed Mokni par `buildRuntimeTactics` (`web/src/tactics.js:78`) et `buildRuntimeEquipment` (`web/src/equipment.js:60`). **Aucun script ne les écrit** : ils ont été générés à la main. `web/tests/tactics.test.js` vérifie qu’ils restent identiques à la sortie de ces fonctions. Sur 28 règles de doctrine, 22 sont actives et 6 sont exclues avec un motif (T07, T08, T17, T19, T23, T25). `equipment.json` contient `casernes: null` et `flotte: []` pour le SDIS 2A : aucune donnée de flotte n’a été trouvée.

### 6.4 Règles partagées web et simulateur : `web/src/dispatch_rules.json`

Une seule source pour deux règles utilisées par le visualiseur et par le simulateur. Elles ne peuvent plus diverger.

- **Nombre de CCF engagés :** 2 de base, 4 si la surface à 60 min atteint 100 ha, 6 si elle atteint 300 ha (`ccf_units`).
- **Vitesses des CCF :** route 55 km/h, secondaire 0,8 × route (44 km/h), piste 20 km/h (`ccf_speed_kmh`).

Lecteurs : `web/src/equipment.js` (vitesses, `ccfUnits()`), `web/src/sim.js` (`wantedUnits`), `sim/firesim/coverage.py` (`KMH`, `RULES`) et `sim/firesim/baselines.py` (`ccf_units()`). Le fichier est dans `web/src/` (import JSON statique, compatible Node, Vite dev et build). Un test de non-régression par langage fige les valeurs. Ce sont des hypothèses de travail, non sourcées.

---

## 7. Tableau de bord

```
dashboard/build_kpis.py  ──►  dashboard/data/kpis.json  ──►  dashboard/app.py (Streamlit)
```

- `app.py` ne lit **que** `kpis.json` (`app.py:43`).
- `build_kpis.py` lit :
  - les relevés DFCI nettoyés par `firesim/fires_clean.py`, pour la fiabilité de localisation de l’éclosion (recalculée à chaque exécution) ;
  - `web/public/data/world.json` et `web/public/data/equipment.json` ;
  - les fichiers `dashboard/data/raw_kpi_*.json`, produits par `dashboard/scripts/run_all.py`.
- Les fonctions de comparaison des politiques de dispatch (`build_dispatch_baselines`, `rollout`, `eval_policy`) restent dans le fichier mais ne sont **plus appelées**. Elles sont réservées à la future simulation avant/après. `build_kpis.py` tourne donc en 2 s environ, sans relancer 60 scénarios.

### 7.1 Scripts des fichiers `raw_kpi_*.json` : `dashboard/scripts/`

Les scripts d’origine n’avaient pas été conservés. Ils sont réécrits : un script par fichier (`gen_<nom>.py`), tous lancés par `run_all.py`. Toute lecture de feux passe par `_common.py`, puis `firesim/fires_clean.py`. Par défaut, `run_all.py` écrit dans un dossier temporaire et compare chaque nombre aux fichiers existants. L’option `--out ../data` écrase les fichiers du tableau de bord.

| Fichier | Script | Contenu | Lu par `build_kpis.py` ? |
|---|---|---|---|
| `raw_kpi_escalation.json` | `gen_escalation.py` | Feux réels × temps de trajet : part à ≤ 20 min, feux ≥ 100/300/1 000 ha | Oui (`build_kpi_escalation`) |
| `raw_kpi_visibility.json` | `gen_visibility.py` | Feux simultanés, couverture de détection, absence de modèle multi-feux | Oui |
| `raw_kpi_strategy.json` | `gen_strategy.py` | Inventaire des 28 règles de doctrine ; la simulation n’appelle pas le moteur tactique | Oui (`build_kpi_coordination`) |
| `raw_kpi_response.json` | `gen_response.py` | Histogramme des temps de trajet, superposition feux réels / couverture | Oui (`build_kpi_response_speed`) |
| `raw_kpi_response_map.json` | `gen_response_map.py` | Carte de couverture sous-échantillonnée 4 × 4 | Oui |
| `hypotheses-rejetees/raw_kpi_coordination_impact.json` | `gen_coordination_impact.py` | Simultanéité × surface brûlée : rejetée, confondue par la saison | Non (archive) |
| `hypotheses-rejetees/raw_kpi_vigie_range_impact.json` | `gen_vigie_range_impact.py` | Portée de la vigie × surface brûlée : rejetée, non significative | Non (archive) |

Limites : deux longs textes explicatifs (`raw_kpi_visibility.json`, `raw_kpi_strategy.json`) sont rédigés à la main et recopiés tels quels. Le script vérifie seulement que la ligne de code citée existe encore. Les intervalles de confiance par bootstrap des deux archives diffèrent de 0,05 à 0,07 de l’original, car la graine d’origine n’avait pas été notée. La significativité ne change pas.

Un huitième fichier, `raw_kpi_real_fire_dispatch.json`, **a** son script dans le dépôt (`dashboard/real_fire_dispatch_eval.py`). Le tableau de bord ne le lit pas : c’est un résultat de simulation, écarté comme preuve et gardé pour la démonstration avant/après.

---

## 8. Récapitulatif : fichier, producteur, lecteur, reproductibilité

| Fichier | Produit par | Lu par | Reproductible ? |
|---|---|---|---|
| `web/public/data/world.json` | `sim/scripts/build_real_world.py` | `coverage.py`, `calibrate.py`, `server.py`, `env.py` (`REAL_WORLD`), `build_kpis.py`, `web/src/main.js` | **Oui**, si `data/world-raw/` est présent (non versionné, voir `PROVENANCE.md`) |
| `web/public/data/world.synthetic.json` | `sim/scripts/build_world.py` | `firesim/env.py`, tests sim | **Oui** (graine fixe) |
| `sim/coverage_report.json` | `sim/scripts/coverage_report.py` | Référence des KPI (chiffres repris dans `raw_kpi_response*.json`) | **Oui**, à partir de `world.json` |
| `web/public/data/coverage.json` | `sim/scripts/coverage_report.py` | **Personne** | Oui, mais inutilisé |
| `sim/calibration_result.json` | `sim/scripts/calibrate.py report` | `docs/calibration.md`, référence KPI | **Oui**, si `FIRE_FORCE_DATA` pointe vers les données ; fichiers `fit` intermédiaires dans `/tmp` |
| `web/public/data/tactics.json`, `equipment.json` | `buildRuntimeTactics` / `buildRuntimeEquipment` (manuel) | `web/src/tactics.js`, `web/src/equipment.js`, `build_kpis.py` | **Partiellement** : les fonctions existent, aucun script ne les appelle ; dépend d'une recherche externe, hors dépôt |
| `data/staging/weather/station_crosswalk.csv` | `pipeline/weather/build_station_crosswalk.py` | **Personne** (réservé à l’objectif B) | **Oui** (sortie identique à la version versionnée) |
| `data/staging/territory/dim_territory.csv`, `crosswalk.csv`, `events.csv` | `pipeline/territory/build_dim_territory.py` | `pipeline/territory/test_dim_territory.py` | **Oui** (déterministe) |
| Table des feux nettoyée (en mémoire) | `sim/firesim/fires_clean.py` | `build_kpis.py`, `dashboard/scripts/` | **Oui** |
| `dashboard/data/raw_kpi_escalation.json` | `dashboard/scripts/gen_escalation.py` | `build_kpis.py` | **Oui** |
| `dashboard/data/raw_kpi_visibility.json` | `dashboard/scripts/gen_visibility.py` | `build_kpis.py` | **Oui** (texte de preuve multi-feux recopié) |
| `dashboard/data/raw_kpi_strategy.json` | `dashboard/scripts/gen_strategy.py` | `build_kpis.py` | **Oui** (deux textes explicatifs recopiés) |
| `dashboard/data/raw_kpi_response.json` | `dashboard/scripts/gen_response.py` | `build_kpis.py` | **Oui** |
| `dashboard/data/raw_kpi_response_map.json` | `dashboard/scripts/gen_response_map.py` | `build_kpis.py` | **Oui** |
| `dashboard/data/hypotheses-rejetees/raw_kpi_coordination_impact.json` | `dashboard/scripts/gen_coordination_impact.py` | Personne (archive) | **Oui** (IC à ±0,07 près, graine d’origine inconnue) |
| `dashboard/data/hypotheses-rejetees/raw_kpi_vigie_range_impact.json` | `dashboard/scripts/gen_vigie_range_impact.py` | Personne (archive) | **Oui** (IC à ±0,07 près, graine d’origine inconnue) |
| `dashboard/data/raw_kpi_real_fire_dispatch.json` | `dashboard/real_fire_dispatch_eval.py` | Personne (réservé à la simulation) | Oui (dépend de `calibrate.py` et de `FIRE_FORCE_DATA`) |
| `dashboard/data/kpis.json` | `dashboard/build_kpis.py` | `dashboard/app.py` | **Oui**, si les données externes sont accessibles (`FIRE_FORCE_DATA`) |

---

## 9. Comment reproduire

Toutes les commandes partent de la racine du dépôt. Les environnements Python et `node_modules` ne sont pas versionnés : il faut les recréer.

### 9.1 Prérequis hors dépôt

- `data/world-raw/` : à télécharger selon `data/world-raw/PROVENANCE.md` (OSM Geofabrik, Copernicus GLO-30, BD FORÊT 2A, ADMIN EXPRESS).
- Données brutes externes : relevés DFCI, météo S08, COG INSEE. Chemin par défaut : un dossier `data/` frère du dépôt, hors Git. Sinon : `export FIRE_FORCE_DATA=/chemin/vers/data` (lu par `sim/firesim/paths.py`). Nécessaire pour la calibration, le nettoyage des feux, les scripts du tableau de bord et `pipeline/`.
- Le dossier de recherche doctrine et moyens, à côté du dépôt : nécessaire pour les tests web (`web/tests/tactics.test.js:9`).

### 9.2 Simulateur (Python)

```bash
cd sim
python3 -m venv .venv
.venv/bin/pip install -r requirements.txt
.venv/bin/python -m pytest -q                              # 59 tests
.venv/bin/python scripts/build_world.py                    # monde synthétique
.venv/bin/python scripts/build_real_world.py 200           # monde réel (cellules de 200 m)
.venv/bin/python scripts/coverage_report.py                # → sim/coverage_report.json
.venv/bin/python -m scripts.calibrate fit --fold A   --out /tmp/fitA.json
.venv/bin/python -m scripts.calibrate fit --fold B   --out /tmp/fitB.json
.venv/bin/python -m scripts.calibrate fit --fold all --out /tmp/fitAll.json
.venv/bin/python -m scripts.calibrate report --fits /tmp/fitA.json /tmp/fitB.json /tmp/fitAll.json
cd ..
```

### 9.3 Tableau de bord

```bash
# 1. Régénérer les fichiers intermédiaires depuis les données brutes (interpréteur du simulateur)
cd dashboard/scripts
../../sim/.venv/bin/python run_all.py                      # dossier temporaire + comparaison
../../sim/.venv/bin/python run_all.py --out ../data        # écrase dashboard/data/ après vérification
cd ../..

# 2. Générer kpis.json
sim/.venv/bin/python dashboard/build_kpis.py

# 3. Environnement léger du tableau de bord
cd dashboard
python3 -m venv .venv
.venv/bin/pip install -r requirements.txt                  # streamlit, pandas, altair, pydeck
.venv/bin/streamlit run app.py
```

### 9.4 Visualiseur 3D et serveur de propagation

```bash
cd web && npm install && npm test && cd ..                 # tests Node (node --test)
./start-sim.sh                                             # serveur PyTorch + Vite, http://127.0.0.1:5173
```

`start-sim.sh` lance `sim/.venv/bin/python -m firesim.server` (port 8765, routes `/api/health` et `/api/spread`) et `npm run dev` dans `web/`. Les deux environnements doivent donc exister.

### 9.5 Pipeline

```bash
sim/.venv/bin/python pipeline/territory/build_dim_territory.py
sim/.venv/bin/python pipeline/territory/test_dim_territory.py
sim/.venv/bin/python pipeline/weather/build_station_crosswalk.py
```

### 9.6 Limites restantes

- Les données brutes restent hors dépôt (`FIRE_FORCE_DATA`, `data/world-raw/`, recherche doctrine et moyens). Il faut les télécharger ou y avoir accès.
- `web/public/data/tactics.json` et `equipment.json` viennent de fonctions existantes (`buildRuntimeTactics`, `buildRuntimeEquipment`), mais aucun script ne les appelle (§6.3).
- Deux textes explicatifs des fichiers `raw_kpi_*` sont recopiés, pas recalculés (§7.1).
