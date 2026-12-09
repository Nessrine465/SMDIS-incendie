# Calibration du modèle de propagation sur les feux réels

Code : `sim/firesim/calibrate.py`, `sim/scripts/calibrate.py`, tests `sim/tests/test_calibrate.py`.
Résultats chiffrés complets : `sim/calibration_result.json`. Reproduire (depuis `sim/`) :
`python -m scripts.calibrate fit --fold A|B|all --out f.json` puis `python -m scripts.calibrate report --fits fA.json fB.json fall.json`.

Ce document ne modifie ni `spread.py` ni `fuel.py` : il **propose** des valeurs (voir plus bas) que le coordinateur appliquera ou non.

## 1. Données utilisées

| Donnée | Source | Usage |
|---|---|---|
| Contours de feux 1990-2024 | DDTM 2A, `N_DFCI_CONTOUR_FEUX_1990-2024_S_02A.shp` (Lambert-93, 1380 polygones, champs `SURFACE` ha, `DATE_FEU`, `HEURE_FEU`, `AN_FEU`, `CAUSE`, `ID_DDT2A`) | empreinte brûlée réelle, surface, date |
| Points de départ 1990-2024 | `L_DFCI_DEPART_FEUX_1990-2024_P_02A.shp` (13 191 points) | point d'éclosion |
| Météo quotidienne Météo-France (dép. 20) | `index_weather/s08_q20_previous_rr_t_vent` (RR-T-Vent, 1950-2024) : `FXY` (vent moyen 10 min maximal du jour, 10 m), `DXY` (direction d'où), `TX` | vent du jour de chaque feu |
| Monde simulé | `web/public/data/world.json` (362 x 583 cellules de 200 m : `ny=583`, `nx=362`), combustibles BD Forêt, MNT Copernicus | terrain |

Construction de la table (69 feux) : polygones regroupés par `ID_DDT2A` (les feux multi-parties sont unis, surfaces sommées), filtre 50 ≤ surface ≤ 5000 ha (il n'existe que 72 feux >= 50 ha sur 1990-2024 ; 69 tombent dans la grille ; le plus grand fait 4904 ha). Éclosion : point de départ de même date situé à moins de ~300 m du polygone (67 feux) ; sinon centroïde (2 feux). Rastérisation : centre de cellule dans le polygone (même grille et même projection que `realworld.py`). Si la cellule d'éclosion est non combustible dans le monde, on prend la cellule combustible la plus proche du feu réel.

Disponibilité du vent : pour les 69 feux, au moins une station a un `FXY/DXY` ce jour-là. Vent du feu = moyenne de `FXY` des 3 stations les plus proches (x3,6 en km/h) ; direction = celle de la station la plus proche, +180° (le modèle utilise la direction vers laquelle le vent souffle).

## 2. Méthode d'évaluation

Pour chaque feu, un ensemble de B scénarios (B=6 pour l'ajustement, 12 pour l'évaluation finale) tirés à graine fixe, donc identiques pour tous les jeux de paramètres (comparaison appariée) :

- **vent** : vitesse du jour x lognormale(σ=0,3), direction ± bruit gaussien 35° (le vent d'une station côtière n'est pas le vent sur le feu) ;
- **humidité du combustible fin** : U(0,05 ; 0,12), puis multipliée par `moist_scale` ;
- **durée de propagation** (inconnue) : lognormale de médiane 6 h, σ=0,6, bornée à [1 h ; 12 h]. Horizon de simulation 12 h, pas de 5 min.

Deux mesures séparées, car la durée est inconnue :

1. **Forme (indépendante de la durée)** : on prend les N premières cellules atteintes par le modèle, N = nombre de cellules brulables du feu réel (« surface égalisée »), et on calcule Sørensen et IoU avec l'empreinte réelle (restreinte aux cellules combustibles du monde). Moyenne sur l'ensemble.
2. **Surface** : surface simulée à la durée tirée vs surface déclarée, en log10 du rapport (médiane de l'ensemble).

Score par feu : `J = Sørensen - 0,2 x |log10(rapport de surfaces)|` (poids 0,2 arbitraire : un facteur 10 d'erreur coûte 0,2).

Paramètres ajustés (7) : multiplicateurs de `ros0` pour herbe, maquis, feuillus, conifères ; `k_wind` ; `k_slope` ; multiplicateur d'humidité. Recherche aléatoire (50 tirages uniformes/log-uniformes dans des bornes larges + 30 perturbations locales du meilleur), départ = valeurs actuelles.

**Validation** : 2 plis découpés **par année** (les feux d'une même année partagent la météo : 35 / 34 feux). On ajuste sur un pli, on évalue sur l'autre avec de nouveaux tirages (graine différente, B=12), dans les deux sens ; différence appariée défaut vs ajusté, IC95 % par bootstrap par année (5000 tirages).

## 3. Résultats (69 feux ; 69 évalués hors-échantillon)

| Moyenne sur feux mis de côté | Défaut actuel | Ajusté (validation croisée) |
|---|---|---|
| Sørensen (forme) | 0,368 | 0,361 |
| IoU | 0,247 | 0,243 |
| Sørensen du meilleur des 12 scénarios (« oracle vent ») | 0,562 | 0,554 |
| \|log10 rapport surfaces\| | 1,12 (x13) | 0,61 (x4) |
| biais log10 (sim - réel) | +1,09 | +0,40 |
| part des feux à moins d'un facteur 2 | 6 % | 35 % |
| Score J | 0,145 | 0,239 |

Différences appariées sur feux mis de côté (ajusté - défaut) :

- J : **+0,094**, IC95 % [+0,055 ; +0,129] (75 % des feux améliorés) ;
- erreur de surface : amélioration de **0,51** en log10, IC95 % [0,40 ; 0,62] (88 % des feux) ;
- **forme (Sørensen) : -0,008, IC95 % [-0,033 ; +0,015]** : pas d'amélioration, ni de dégradation significative.

Jeu proposé (ajusté sur les 69 feux ; en échantillon J 0,154 -> 0,250) :

| Paramètre | Actuel | Proposé | Valeurs des plis A / B |
|---|---|---|---|
| ros0 herbe (x) | 1 (12 m/min) | 0,79 (9,4) | 0,70 / 0,71 |
| ros0 maquis (x) | 1 (7) | 0,57 (4,0) | 0,48 / 0,50 |
| ros0 feuillus (x) | 1 (2,5) | 0,54 (1,3) | 0,45 / 0,58 |
| ros0 conifères (x) | 1 (4) | 1,44 (5,8) | 3,06 / 1,97 |
| `K_WIND` | 0,06 | 0,034 | 0,037 / 0,023 |
| `K_SLOPE` | 3,5 | 8,0 (borne haute) | 8,0 / 7,8 |
| multiplicateur d'humidité | 1 | 0,60 | 0,75 / 0,58 |

Utilité de la météo observée (paramètres par défaut, 69 feux) : Sørensen 0,372 avec le vent des stations contre 0,325 avec un vent tiré d'un a priori, soit un gain de forme réel mais modeste.

## 4. Ce que l'on peut et ne peut pas conclure

**On peut conclure**
- Avec les paramètres actuels et la durée supposée, le modèle **surestime fortement** les surfaces : en moyenne x12 (6 % des feux à un facteur 2 près). Réduire `ros0` de l'ordre de 40-50 % (herbe -20 %) ramène l'erreur à ~x4 ; cet effet est significatif hors-échantillon.
- La forme des feux n'est **pas** expliquée mieux par aucun des 7 multiplicateurs : Sørensen ~0,36-0,37 (0,56 si l'on choisit a posteriori le meilleur vent de l'ensemble). Le modèle capte la direction générale quand le vent est connu, mais pas la forme précise.

**On ne peut pas conclure**
- *Les valeurs absolues de `ros0`.* La surface dépend du produit vitesse x durée, et la durée est un a priori (médiane 6 h) et non une donnée : un `ros0` divisé par ~2 est équivalent à une durée moyenne divisée par ~2 (3 h). L'ajustement dit « vitesse x durée supposée 6 h trop grande », pas « le ros du maquis vaut 4 m/min ».
- *Les conifères* (3,06 vs 1,97 selon le pli ; 12 % des cellules combustibles du monde) et *`K_SLOPE`* (collé à la borne 8 dans les deux plis) ne sont pas identifiés : ne pas retenir ces deux valeurs.
- *Un biais résiduel* persiste (+0,4 en log10, soit x2,5) : la pénalité de surface (poids 0,2) est compensée par la forme, et l'ajustement est limité par les bornes et la recherche courte.
- *Le plafond de précision* : les contours sont des polygones finaux (suppression humaine, pare-feux, changement de vent, sautes non modélisées), la grille de 200 m est grossière pour des feux de 50-200 ha (12-50 cellules), et le monde ne reconnait que 4 classes de combustible.

## 5. Hypothèses et limites honnêtes

- **Météo** : `FXY` est un maximum journalier de rafale moyennée sur 10 min, mesuré à des stations (souvent côtières, Ajaccio, Figari, Sartène, etc.) parfois à >30 km du feu ; c'est un proxy biaisé vers le haut du vent à mi-flamme. L'humidité est un a priori (aucune donnée par feu ; `TX`/`RR` sont extraits mais non utilisés). Le multiplicateur d'humidité est **dégénéré** avec `ros0` (les deux mettent à l'échelle la vitesse) : ne pas l'interpréter seul.
- **Durée** : aucune donnée de durée/extinction ; un a priori lognormal. Toute conclusion sur la surface absolue en dépend.
- **Biais de sélection** : seuls les feux ≥ 50 ha sont étudiés, c'est-à-dire ceux qui ont échappé à l'attaque initiale, donc des conditions plus sévères que la moyenne. Ces paramètres ne sont pas valables pour la population de tous les départs de feu, et comme les feux ne sont pas supprimés dans le modèle, le calibrage tend à ce que `ros0` absorbe l'effet de la lutte.
- **Échantillon** : 69 feux dont plusieurs corrélés (même jour : 8-9 août 1994, 23 juillet 2009) ; bootstrap par année pour en tenir compte, mais l'IC reste indicatif. 80 évaluations par recherche : optimum non garanti.
- **Combustible du monde** : BD Forêt rasterisée ; les surfaces non combustibles dans le feu réel (routes, cultures) sont retirées de la cible, sans compensation.
- **Modèle** : calibrer des multiplicateurs ne corrige pas une erreur structurelle (pas de sautes de feu, pas de dépendance à l'heure, formes en exponentielle) ; la limite de ~0,37 en forme y est vraisemblablement liée.

## 6. Recommandation

1. Appliquer **provisoirement** une réduction globale de `ros0` (herbe x0,8 ; maquis x0,55 ; feuillus x0,55 ; conifères inchangés x1) et `K_WIND` ~0,035 ; laisser `K_SLOPE` à sa valeur actuelle tant qu'une calibration dédiée (feux de pente connus) n'existe pas.
2. Ne pas présenter la simulation comme prédictive en forme : le gain de calibration ne porte que sur l'ordre de grandeur des surfaces.
3. Pour progresser : durées d'intervention réelles (SDIS, données PROMETHEE horaires), heure de maîtrise du feu, vent horaire à proximité, évaluation par feu avec isochrones.
