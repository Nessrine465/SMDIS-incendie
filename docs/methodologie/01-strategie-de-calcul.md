# Stratégie de calcul des indicateurs

Ce document explique d'où vient chaque chiffre du dashboard (`dashboard/app.py`). Pour chaque indicateur : la question, les entrées, la méthode, le résultat, le code et les limites. Les chiffres sont recopiés depuis `dashboard/data/kpis.json` (produit par `dashboard/build_kpis.py`) ou depuis le fichier brut cité.

## 0. Vue d'ensemble

| Indicateur affiché | Chiffre clé | Calculé par | Données |
|---|---|---|---|
| KPI 1A : couverture du territoire | 48,94 % du territoire combustible à plus de 20 min | `build_kpis.py:build_kpi_response_speed` (lit `raw_kpi_response.json`) | Réelles : routes OSM, 31 casernes. Vitesses supposées. |
| KPI 1B : escalade malgré la proximité | 40 feux de 100 ha ou plus à moins de 20 min | `build_kpis.py:build_kpi_escalation` (lit `raw_kpi_escalation.json`) | Réelles : relevés DFCI et temps de trajet |
| Localisation du point d'éclosion | 68,2 % / 27,9 % / 3,9 % | `build_kpis.py:build_kpi_ignition_location` (calcul direct) | Réelles : deux couches DFCI |
| Feux simultanés | 55,97 % des jours de feu en comptent 2 ou plus | `build_kpis.py:build_kpi_coordination` (lit `raw_kpi_visibility.json`) | Réelles : points de départ DFCI 1990-2024 |
| Grille de coordination à 4 piliers | 0/4 pilier présent | `build_kpis.py:build_kpi_coordination` | Constat sur le code et les données |
| KPI 2 : détection | 1 vigie / 0 caméra réelles ; 1 moyen documenté sur 6 | `build_kpis.py:build_kpi_visual_coverage` | Réelles (OSM) et une portée tirée de la littérature |

Les feux viennent de deux couches shapefile de la DDTM 2A. Elles sont hors du dépôt, dans le dossier désigné par la variable `FIRE_FORCE_DATA` (§ 8) :

- **Points de départ** : `raw/fire/ddtm2a-feux-1973-2025/c6bea028-59d1-4f05-b385-d0895dc35cc0/L_DFCI_DEPART_FEUX_1990-2024_P_02A.shp`, 13 191 enregistrements.
- **Contours brûlés** : `raw/fire/ddtm2a-feux-1973-2025/3c53a869-0fb8-4bbd-8f68-f8a390022d94/N_DFCI_CONTOUR_FEUX_1990-2024_S_02A.shp`, 1 380 polygones.

Les chemins sont déclarés dans `sim/firesim/paths.py` (constantes `POINTS`, `CONTOURS`).

## 1. Base commune : le temps de trajet caserne → cellule

Les KPI 1A et 1B utilisent le même calcul, dans `sim/firesim/coverage.py`.

1. **Monde** : `web/public/data/world.json`. Grille de 362 × 583 cellules de 200 m, routes OSM, 31 casernes OSM, combustibles BD Forêt. Construit par `sim/scripts/build_real_world.py`.
2. **Graphe routier** (`build_graph`) : graphe non orienté. Le poids d'une arête est son temps de parcours en secondes. Entre deux nœuds, on garde l'arête la plus rapide. Vitesses (`KMH`, lues dans `web/src/dispatch_rules.json`) :
   - route : 55 km/h ;
   - secondaire : 0,8 × 55 = 44 km/h ;
   - piste : 20 km/h.
3. **Temps nœud** (`station_node_times`) : Dijkstra depuis les 31 casernes à la fois. Chaque nœud reçoit le temps minimal et sa caserne la plus proche.
4. **Temps cellule** (`CellLinker`) : chaque cellule est reliée à ses 6 nœuds les plus proches (`KNN = 6`). La fin du trajet se fait hors route à 5 km/h (`KMH_OFFROAD`, hypothèse). Temps de la cellule = min(temps du nœud + trajet hors route).
5. **Territoire retenu** (`burnable_mask`) : les cellules combustibles du département.

> **Limite commune.** Les vitesses sont des hypothèses, pas des mesures. `equipment.json` indique « Aucune vitesse de véhicule sourcée ». Le résultat est un **temps de trajet théorique**. Ce n'est pas un temps de réponse observé : aucun horaire réel de départ ou d'arrivée n'existe dans les données.

## 2. KPI 1A : couverture du territoire à 20 min

**Question.** Quelle part du territoire combustible est à plus de 20 min de la caserne la plus proche ? Les feux réels y naissent-ils dans la même proportion ?

**Entrées.** `web/public/data/world.json`, `sim/coverage_report.json` (référence), la couche des points de départ DFCI. Résultat dans `dashboard/data/raw_kpi_response.json`. Carte dans `dashboard/data/raw_kpi_response_map.json`.

**Méthode.**
1. Temps cellule (§ 1) pour toutes les cellules combustibles.
2. Part au-delà de 20 min = cellules à plus de 20 min ÷ cellules combustibles. Les cellules ont la même surface : ce compte mesure donc une surface.
3. Histogramme par tranches de 5 min (`travel_time_histogram`).
4. Feux réels : on place les points de départ sur la même grille et on calcule la part née au-delà de 20 min. Huit filtres de « feu réel » sont testés. On retient ceux qui gardent 400 à 520 feux, proches des 445 feux du premier calcul.
5. Carte : grille réduite en blocs de 4 × 4 (6 527 points, moyenne par bloc).

**Résultats** (`kpis.json → kpi_response_speed`).

| Mesure | Valeur |
|---|---|
| Territoire au-delà de 20 min | **48,94 %** (recalcul indépendant identique au rapport d'origine : `match: true`) |
| Couverture cumulée à 10 / 20 / 30 / 45 min | 16,68 % / 51,06 % / 75,73 % / 90,86 % |
| Trajet maximal | 126,79 min |
| Feux réels nés au-delà de 20 min | **20,84 %** (centre), fourchette [20,55 ; 21,13] sur les 2 filtres retenus |
| Carte : part non couverte | 48,34 % (non pondéré) / 49,17 % (pondéré). L'écart avec 48,94 % vient du lissage par bloc. |

Les 8 filtres testés (`raw_kpi_response.json → overlay_real_fires_vs_travel_time.variants_tested`) :

| Filtre | Feux | Au-delà de 20 min |
|---|---|---|
| Aucun filtre | 9 586 | 14,77 % |
| `TYPE_FEU == 'FF'` | 8 622 | 15,19 % |
| `SURFACE >= 1 ha` | 1 377 | 21,86 % |
| `FF` et ≥ 1 ha | 1 374 | 21,91 % |
| ≥ 4 ha | 477 | 20,55 % |
| ≥ 4,5 ha | 407 | 21,13 % |
| ≥ 5 ha | 397 | 21,16 % |
| `FF` et ≥ 5 ha | 397 | 21,16 % |

Les points de départ sont ceux de `sim/firesim/fires_clean.py` (12 574 feux 1990-2024 après nettoyage).

**Code.** Calcul : `sim/firesim/coverage.py` (`build_graph`, `CellLinker`, `station_node_times`, `coverage_fractions`). Mise en forme : `dashboard/build_kpis.py:build_kpi_response_speed`.

**Limites.**
- Le filtre exact du premier calcul (445 feux) n'est pas documenté. Il est remplacé par la série ci-dessus. Les filtres avec seuil de surface donnent tous entre 20,55 % et 21,91 %. Les filtres sans seuil (plus de 8 000 feux) donnent environ 15 % et sont exclus de la fourchette.
- L'écart entre 48,94 % du territoire et environ 20 % des feux peut venir en partie d'un sous-signalement dans les zones isolées. Les données ne permettent ni de le confirmer ni de l'exclure.
- Régénération : `dashboard/scripts/gen_response.py` et `gen_response_map.py` (lancés par `run_all.py`). Le chiffre de 48,94 % se retrouve aussi avec `sim/scripts/coverage_report.py`.

## 3. KPI 1B : escalade malgré la proximité

**Question.** Les feux nés près d'une caserne restent-ils petits ?

**Entrées.** Les deux couches DFCI et le temps de trajet du § 1. Résultat dans `dashboard/data/raw_kpi_escalation.json`.

**Méthode.**
1. Mêmes feux que pour la localisation du point d'éclosion (§ 4) : 1 376 feux avec un contour et un point de départ correspondant.
2. Temps de trajet de la caserne la plus proche au point de départ déclaré, sur le graphe du KPI 1A.
3. Deux zones : 20 min ou moins, et plus de 20 min. Dans chaque zone, on compte les feux dont la surface finale atteint un seuil (1, 4,5, 10, 50, 100, 300, 500 et 1 000 ha). On calcule aussi la surface médiane.

Aucune propagation simulée : seuls la surface finale officielle et le trajet comptent.

**Résultats** (`kpis.json → kpi_visibility.escalation`).

| Mesure | 20 min ou moins | Plus de 20 min |
|---|---|---|
| Feux | 1 215 (88,3 %) | 161 (11,7 %) |
| ≥ 100 ha | **40** (3,29 %) | 7 (4,35 %) |
| ≥ 300 ha | 21 | 4 |
| ≥ 1 000 ha | 8 | 2 |
| Surface médiane | 0,28 ha | 2,04 ha |
| Part ≥ 1 ha | 35,7 % | 61,5 % |

Les cinq plus grands feux nés à 20 min ou moins d'une caserne :

| Date | Commune | Surface | Trajet |
|---|---|---|---|
| 1994-08-12 | Porto-Vecchio | 8 204,1 ha | 18,4 min |
| 1990-08-17 | Zonza | 4 904,0 ha | 8,8 min |
| 2009-07-23 | Fozzano | 3 236,5 ha | 17,3 min |
| 2003-07-15 | Vero | 3 083,8 ha | 2,7 min |
| 1994-08-08 | Bonifacio | 2 947,6 ha | 9,9 min |

**Code.** `dashboard/build_kpis.py:build_kpi_escalation` lit le fichier brut sans recalcul.

**Limites.**
- La proximité réduit la surface médiane, mais n'empêche pas l'embrasement. Aucune cause n'est attribuée (vent, accès, autres feux, moyens disponibles). Seule la co-occurrence est mesurée.
- « À moins de 20 min » est un trajet théorique, pas un délai d'arrivée observé.
- Régénération : `dashboard/scripts/gen_escalation.py`. Il lit les feux nettoyés via `dashboard/scripts/_common.py` → `sim/firesim/fires_clean.py`.

## 4. Localisation du point d'éclosion

**Question.** Le point de départ officiel tombe-t-il dans la zone brûlée du même feu ?

**Entrées.** Les deux couches DFCI (`POINTS`, `CONTOURS` de `sim/firesim/paths.py`), nettoyées par `sim/firesim/fires_clean.py` (`load_points`, `load_contours`).

**Méthode** (calculée à chaque exécution).
1. Points de départ nettoyés : une ligne par feu, clé `ID_DDT2A` + commune + heure, règle de survie du plan de nettoyage. Coordonnées WGS84, indexées par date.
2. Contours regroupés par la même clé. Les parties d'un même feu sont unies (`unary_union`).
3. Rapprochement : un point de départ **de la même date** à moins de 0,003° du contour. Cela fait environ 300 m nord-sud et 240 m est-ouest à cette latitude. C'est la tolérance de `calibrate.py:load_fires`.
4. Classement de chaque feu :
   - point **dans** le contour ;
   - point **hors** du contour, à moins de 300 m ;
   - **aucun** point dans ce rayon.

**Résultats** (`kpis.json → kpi_visibility.ignition_location`).

| Catégorie | Feux | Part |
|---|---|---|
| Point dans son contour | 939 | **68,2 %** |
| Point hors de son contour (≤ 300 m) | 384 | **27,9 %** |
| Aucun point à 300 m | 53 | **3,9 %** |
| Total | 1 376 | 100 % |

Distance au contour des points hors contour : moyenne 24,9 m, médiane 0,0 m, maximum 300,4 m.

Avant le nettoyage commun, chaque calcul dédoublonnait à sa façon : 1 375 feux et 68,4 / 28,1 / 3,6 %. L'écart vient d'un feu d'Ajaccio (2015-08-31), désormais séparé en deux, et de 4 feux dont la règle de survie garde un autre point (voir `04-hypotheses-rejetees-et-limites.md`, « Corrections apportées »).

**Code.** `dashboard/build_kpis.py:build_kpi_ignition_location`.

**Limites.**
- C'est un écart entre deux relevés administratifs du même feu, pas la précision d'un capteur. L'erreur peut venir de la saisie, de la transcription ou d'une estimation.
- Un recalcul indépendant confirme le découpage dans/hors à 1 point près. Il a aussi écarté la distance moyenne des feux sans correspondance : deux feux sans rapport étaient rapprochés sur la seule date. Ce chiffre n'est pas publié.

## 5. Feux simultanés

**Question.** Combien de feux naissent le même jour ?

**Entrée.** La couche des points de départ DFCI (13 191 enregistrements). Résultat dans `dashboard/data/raw_kpi_visibility.json → simultaneous_fires`.

**Méthode.**
1. **Nettoyage commun** (`sim/firesim/fires_clean.py`, plan `docs/issues/fires-cleaning-plan.md`). Un feu par clé (`ID_DDT2A`, commune, heure). Le survivant est choisi par rang de source, puis cause connue, puis surface > 0, puis ordre du fichier. 172 valeurs de `ID_DDT2A` apparaissent sur 2 à 162 lignes chacune (816 lignes). Les lignes au même identifiant mais à commune ou heure différente restent des feux distincts. Résultat : 13 191 → **12 574 feux** (617 doublons retirés).
2. Comptage des feux par date (`DATE_FEU`), puis histogramme du nombre de jours selon le nombre de feux.

**Résultats** (`kpis.json → kpi_visibility`).

| Mesure | Valeur |
|---|---|
| Jours avec au moins un feu | 5 051 |
| Jours avec 2 feux ou plus | **55,97 %** |
| Jours avec 3 feux ou plus | 33,64 % |
| Pic | **31 feux** le 1992-08-29 |
| Répartition 1 / 2 / 3 / 4+ feux | 2 224 / 1 128 / 661 / 1 038 jours (44,0 / 22,3 / 13,1 / 20,6 %) |

**Code.** `dashboard/build_kpis.py:build_kpi_coordination` lit le fichier brut et calcule la répartition. Le graphique est dans l'encart « Détails » de la Partie B (`app.py`).

**Limites.**
- « Même jour » ne veut pas dire « à la même heure » : l'heure n'est pas exploitée.
- Régénération : `dashboard/scripts/gen_visibility.py`. La méthode est aussi décrite dans le champ `dedup_method`.

## 6. Grille de coordination à 4 piliers

**Question.** Les capacités d'une coordination centralisée existent-elles aujourd'hui ?

**Méthode.** Chaque pilier est noté présent ou absent, sur une preuve citée mot pour mot.

| Pilier | Présent | Preuve |
|---|---|---|
| Suivi en temps réel des équipes et des véhicules | non | `web/public/data/equipment.json`, champ `caveats` : « Casernes et flotte du SDIS 2A non trouvées » |
| Collecte centralisée des images de détection | non | 1 moyen de détection sur 6 a une portée **et** un délai connus. 1 vigie réelle, 0 caméra (§ 7). |
| Coordination de plusieurs feux simultanés | non | `sim/firesim/env.py` : l'éclosion est une seule cellule (`self.ign = (int(r), int(c))`). Le modèle ne gère qu'un feu à la fois (`raw_kpi_visibility.json → multi_fire_model_gap`). |
| Proposition de stratégie aux capitaines | non | La recherche de `tactic`, `doctrine`, `contre-feu` dans `sim/` ne renvoie rien. Les 22 règles de doctrine actives (28 au total, 6 exclues, `web/public/data/tactics.json`) sont seulement affichées dans le viewer (`raw_kpi_strategy.json`). |

**Résultat.** **0/4** pilier présent.

**Code.** `dashboard/build_kpis.py:build_kpi_coordination`, liste `pillars`.

**Limites.**
- La grille constate une absence. Elle ne mesure pas un impact.
- Régénération : `dashboard/scripts/gen_strategy.py` recalcule les chiffres et les listes de règles à partir de `tactics.json` et `tactics.js`. Deux textes d'explication, écrits à la main, sont recopiés tels quels.

## 7. KPI 2 : détection et couverture visuelle

**Question.** Quelle part du territoire est surveillée par les moyens de détection connus ?

**Entrées.**
- `dashboard/data/raw_kpi_visibility.json → detection_coverage`, tiré d'une recherche documentaire externe sur les moyens de détection (hors dépôt).
- `web/public/data/world.json` (`towers`, `stations`).
- `dashboard/data/raw_kpi_response_map.json` (6 527 points de grille).

**Méthode.**
1. Inventaire des 6 moyens de détection : portée et délai renseignés ou non.
2. Position de la seule vigie réelle connue (OSM).
3. Distance haversine de chaque point de grille à la vigie (`_haversine_km`). Part des points à moins de 20,6 km (beau temps) et à moins de 13,4 km (brume ou fumée). Les deux rayons viennent de Rego & Catry (2006), étude portugaise.

**Résultats** (`kpis.json → kpi_visual_coverage`).

| Moyen | Portée | Délai |
|---|---|---|
| Vigies | 20,6 km | inconnu |
| Patrouille terrestre | inconnue | inconnu |
| Drones | inconnue | inconnu |
| Caméras IA | 11 km | 3 min |
| Alerte du public (18 / 112) | inconnue | inconnu |
| Satellite (FIRMS, EFFIS) | inconnue | inconnu |

| Mesure | Valeur |
|---|---|
| Moyens avec portée et délai connus | **1 sur 6** (caméra) |
| Positions réelles : vigies / caméras / casernes | **1 / 0** / 31 |
| Points à portée de la vigie, beau temps (20,6 km) | 25,79 % |
| Points à portée de la vigie, brume (13,4 km) | 12,49 % |

**Code.** `dashboard/build_kpis.py:build_kpi_visual_coverage`.

**Limites.**
- Les deux cercles sont des **maximums théoriques**. Un rayon circulaire ignore le relief, qui cache des vallées entières.
- Les chiffres de la caméra (11 km, 3 min) viennent d'un essai de 6 semaines à Ventiseri, en Haute-Corse (2B). Sa position GPS n'est pas connue.
- Le rayon de 3 km autour des casernes sur la carte est une **valeur d'illustration, pas une mesure**. Aucune source ne donne de portée visuelle pour une caserne. Ne pas le citer comme chiffre.
- La part des feux signalés par le public n'est **pas mesurable**. Le champ `SOURCE` indique la base qui a compilé l'enregistrement, pas le canal de détection. Le champ `CAUSE` (51 codes, 61 % vides) n'a pas de dictionnaire de codes.

## 8. Contrôle qualité : la calibration du simulateur

Le simulateur de propagation (`sim/firesim/spread.py`) n'entre dans **aucun** KPI. Sa calibration dit seulement ce qu'il peut montrer dans une démonstration.

**Entrées.**
- 69 feux réels de 50 à 5 000 ha (contours DFCI).
- Météo quotidienne Météo-France S08 (`Q_20_previous-1950-2024_RR-T-Vent.csv.gz`).
- Le monde `world.json`.

Détails : `docs/calibration.md`. Résultats complets : `sim/calibration_result.json`.

**Méthode** (résumé de `docs/calibration.md`).
- 7 paramètres ajustés par recherche aléatoire : 4 multiplicateurs de vitesse selon le combustible, `k_wind`, `k_slope` et un multiplicateur d'humidité.
- Validation croisée en 2 plis découpés **par année** (35 / 34 feux).
- Comparaison appariée sur les feux mis de côté (B = 12 scénarios par feu).
- IC95 % par bootstrap par année (5 000 tirages).
- Deux mesures :
  - **forme** : Sørensen à surface égalisée ;
  - **surface** : |log10 du rapport simulée / réelle|.
- Score par feu : J = Sørensen − 0,2 × |log10 rapport|.

**Résultats** (`calibration_result.json`, `heldout_default` contre `heldout_fitted_crossfit`).

| Mesure (feux mis de côté) | Défaut | Ajusté |
|---|---|---|
| Sørensen (forme) | 0,368 | 0,361 |
| \|log10 rapport de surfaces\| | 1,12 (×13) | 0,61 (×4) |
| Feux à moins d'un facteur 2 | 6 % | 35 % |
| Score J | 0,145 | 0,239 |

Différences appariées (`paired_diff_heldout`) :
- J : +0,094, 75 % des feux améliorés ;
- surface : +0,51 en log10, 88 % des feux améliorés ;
- **forme : −0,008, IC95 % [−0,033 ; +0,015]**, pas d'effet significatif.

**Ce qu'on peut en dire.**
- La calibration corrige la **taille** des feux (erreur de ×13 à ×4), pas leur **forme**.
- Une recommandation fondée sur la forme ou la direction d'un feu n'est pas fiable. Seules les recommandations d'ordre de grandeur (combien de moyens engager) tiennent.
- Les vitesses de propagation absolues ne sont pas identifiables : la durée des feux est une hypothèse (médiane 6 h), pas une donnée.

**Données externes.** Les données brutes sont hors du dépôt. Leurs chemins sont définis une seule fois dans `sim/firesim/paths.py`. Sur une autre machine, il suffit de faire pointer la variable `FIRE_FORCE_DATA` vers le dossier `data/` qui les contient.

## 9. Méthode statistique

- **Bootstrap apparié.** Pour comparer deux variantes, on calcule la différence **sur les mêmes unités** (mêmes feux, mêmes seeds). On rééchantillonne ces différences avec remise. L'IC95 % est donné par les percentiles 2,5 et 97,5.
  - Calibration : 5 000 tirages, par année.
  - Fonctions gardées pour la future simulation : `dashboard/build_kpis.py:bootstrap_paired_diff` et `bootstrap_paired_pct_reduction`, 5 000 tirages, `seed=0`.
- **Seuils fixés à l'avance.** 20 min de trajet (objectif A, `docs/kpi-solution/kpi-objective-a.md`) ; 100, 300 et 1 000 ha pour l'escalade ; 300 m pour le rapprochement point-contour.
- **Plusieurs filtres plutôt qu'un.** Quand un filtre n'est pas documenté (feux « réels » du KPI 1A), on teste plusieurs variantes et on publie la fourchette.

## 10. Hypothèses testées puis écartées

Elles restent visibles dans le dashboard (encart « Détails », `kpis.json → kpi_visibility.rejected_hypotheses`). Les fichiers bruts sont dans `dashboard/data/hypotheses-rejetees/`.

| Hypothèse | Résultat | Raison du rejet |
|---|---|---|
| Plus de feux simultanés → plus de surface brûlée | Effet croissant et significatif (0,49 → 6,87 ha en moyenne) | Confondu avec la saison : 82,2 % des feux des jours à 4 feux ou plus tombent en juin-septembre, contre 43,9 % pour les jours à 1 feu |
| Feu à portée de la vigie → surface plus petite | +1,74 ha, IC95 % [−2,88 ; 8,03], non significatif | Effet inverse de l'attendu, dû à 3 feux hors norme autour d'un seul point connu |
| Dispatch AVANT contre APRÈS simulé → X % de surface évitée | −46,5 % en monde synthétique ; −44,4 % sur les 69 feux réels | Écarté par choix de l'équipe : c'est la sortie de notre propre simulateur, pas une preuve indépendante. Le script est gardé (`dashboard/real_fire_dispatch_eval.py`) pour la future démonstration. |

IC95 % de la troisième ligne : [0,7 % ; 69,2 %] sur les feux réels (`dashboard/data/raw_kpi_real_fire_dispatch.json → pct_reduction_ci95`). Le chiffre synthétique se recalcule avec `dashboard/build_kpis.py:build_dispatch_baselines` ; il n'est pas enregistré dans un fichier.

## 11. Règles de méthode

1. **Un KPI repose sur des données réelles.** Relevés officiels ou sources citées : DFCI, OSM, BD Forêt, Météo-France, CRC Corse, littérature. Jamais la sortie du simulateur, même avec des feux réels en entrée.
2. **La simulation sert seulement à une démonstration signalée comme telle**, avec ses limites (§ 8 : la forme des feux n'est pas fiable).
3. **Pas de chiffre inventé.** Une donnée absente est affichée comme absente (« inconnu », « non mesurable ») ou comme une hypothèse nommée. Exemples : délais de détection, portée d'une caserne, vitesses des véhicules.
4. **Chaque chiffre est recalculé de façon indépendante** avant publication. Un écart est corrigé, ou le chiffre est retiré (exemple : la distance de 58,6 km, retirée au § 4).
5. **On croise les sources** avant de conclure qu'une donnée manque. Le croisement est documenté.
6. **Les rejets restent visibles.** Une hypothèse écartée reste listée avec sa raison (§ 10).

## 12. Reproductibilité

| Fichier | Script dans le dépôt |
|---|---|
| `dashboard/data/kpis.json` | `sim/.venv/bin/python dashboard/build_kpis.py` |
| `sim/coverage_report.json` | `sim/scripts/coverage_report.py` |
| `sim/calibration_result.json` | `sim/scripts/calibrate.py` (données externes via `FIRE_FORCE_DATA`, § 8) |
| `raw_kpi_escalation.json` | `dashboard/scripts/gen_escalation.py` |
| `raw_kpi_visibility.json` | `dashboard/scripts/gen_visibility.py` |
| `raw_kpi_response.json` | `dashboard/scripts/gen_response.py` |
| `raw_kpi_response_map.json` | `dashboard/scripts/gen_response_map.py` |
| `raw_kpi_strategy.json` | `dashboard/scripts/gen_strategy.py` (deux textes écrits à la main, recopiés) |
| `hypotheses-rejetees/raw_kpi_coordination_impact.json` | `dashboard/scripts/gen_coordination_impact.py` |
| `hypotheses-rejetees/raw_kpi_vigie_range_impact.json` | `dashboard/scripts/gen_vigie_range_impact.py` |
| `raw_kpi_real_fire_dispatch.json` | `dashboard/real_fire_dispatch_eval.py` (non utilisé par le dashboard) |

Tout le dashboard se reconstruit depuis les données brutes : `cd dashboard/scripts && python run_all.py --out ../data`, puis `python dashboard/build_kpis.py`. Tous les feux passent par le même nettoyage (`sim/firesim/fires_clean.py`). Les seeds des deux bootstraps archivés n'avaient pas été notées : leurs IC régénérés diffèrent d'environ 0,05 ha, sans changer la conclusion.
