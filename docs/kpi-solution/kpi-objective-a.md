# KPI — Objectif A : réduire la part du territoire à plus de 20 min d'une caserne

**Objectif A.** Pour la saison 2027, réduire la part de la surface combustible située à plus de 20 min de trajet de la caserne la plus proche. Deux leviers : (i) pré-positionner des engins selon les prévisions de danger ; (ii) recommander une répartition en temps réel à partir du modèle de propagation. Référence : la situation 2026 (casernes actuelles, dispatch « au plus proche »).

Sources des chiffres : `sim/coverage_report.json` (couverture) et `sim/calibration_result.json` (calibration du modèle de propagation). Aucune valeur n'est recalculée ici. Toutes sont lues dans ces fichiers.

## 1. KPI principal

**Définition.** Part de la surface combustible du département dont le trajet routier vers la caserne la plus proche dépasse 20 minutes.

**Formule** :

```
KPI_A = 100 - coverage_pct["20"]
      = 100 - (surface atteinte en ≤ 20 min / surface combustible totale) × 100
```

`coverage_pct["20"]` et la surface combustible totale (3 739,6 km²) viennent de `coverage_report.json`.

**Valeur de référence (2026, 31 casernes actuelles)** :

```
coverage_pct["20"] = 51,06 %  →  KPI_A(baseline) = 48,94 %
```

Cela représente environ 1 831 km² de surface combustible à plus de 20 min d'une caserne.

**Sens visé.** Faire baisser `KPI_A` sous 48,94 % en 2027. Une baisse mesure une meilleure couverture *avant* le départ de feu. Elle ne garantit pas le temps d'arrivée réel un jour donné : la météo, la disponibilité des moyens et les feux simultanés ne sont pas modélisés.

## 2. KPI secondaires

| # | KPI | Baseline (2026) | Rôle |
|---|---|---|---|
| 1 | Temps médian de trajet vers la caserne la plus proche, sur la surface combustible | 19,7 min (`median_min`) | Complète KPI_A, qui ne regarde qu'un seuil. La moyenne n'est pas dans `coverage_report.json` : la calculer si besoin, ne pas la supposer égale à la médiane. |
| 2 | Couverture aux autres seuils (10/30/45 min) | 16,68 % / 75,73 % / 90,86 % | Vérifie qu'un gain à 20 min ne crée pas une perte à 10 ou 45 min (moyens déplacés plutôt qu'ajoutés). |
| 3 | Délai entre l'alerte et l'arrivée du premier CCF | **Aucune donnée** : aucun relevé horodaté de ce délai n'existe dans le projet | À mesurer dès qu'une politique apprise remplace l'heuristique de dispatch (`sim/firesim/baselines.py`). Sans cette mesure, un gain de KPI_A sur la carte ne dit rien du gain réel. |
| 4 | Sørensen (forme du feu), hors échantillon, modèle calibré | 0,361 (`heldout_fitted_crossfit.sorensen`, contre 0,368 par défaut) | **Verrou qualité** (gate), voir § 4. Ne mesure pas la couverture. Conditionne la confiance dans tout placement fondé sur la *forme* prévue d'un feu. |

## 3. Mesure avant / après

**Ce qui est comparé** :

- **Avant (2026)** : 31 casernes à positions fixes, et politique de dispatch `plus_proche_2` (`nearest` dans `sim/firesim/baselines.py` : 2 CCF depuis la caserne la plus proche). C'est la pratique actuelle « au plus proche », sans prévision ni recommandation. Ne pas la confondre avec `aucun` (`no_dispatch`), `tout_envoyer` (`send_all`) ou `heuristique_web`, qui ne représentent pas la pratique actuelle.
- **Après (proposé)** : casernes et pré-positionnement ajustés selon les prévisions de danger, et dispatch fondé sur le modèle de propagation calibré. Même mécanique de simulation (`sim/firesim/env.py`, `spread.py`).

**Deux volets de mesure** :

1. **Couverture (KPI_A).** Calcul exact sur tout le raster combustible, par Dijkstra multi-sources comme dans `coverage.py`. On compare `100 - coverage_pct["20"]` avant et après. Aucun test statistique : c'est un calcul complet, pas un échantillon. On rapporte un écart en points de pourcentage.
2. **Dispatch simulé (KPI secondaires).** Seuls 69 feux réels existent. Pour comparer des politiques de dispatch, on génère donc des scénarios simulés (allumages tirés sur la grille, météo tirée comme dans `calibrate.py` § 2), en nombre suffisant. La comparaison est **appariée** : mêmes tirages avant et après, comme `paired_diff_heldout` dans `calibration_result.json`. On rapporte l'écart de surface brûlée ou de temps d'arrivée, avec moyenne et IC95 % par bootstrap (5 000 tirages, comme pour la calibration).

**Jeu de test du volet 1** : tout le raster combustible (3 739,6 km², ou le sous-échantillon 1/4 déjà utilisé pour l'export). Les 69 feux servent à calibrer le *modèle de propagation*, pas à tester un *placement de casernes*.

## 4. Verrou qualité du modèle (gate)

La calibration réduit l'erreur de **surface** d'un facteur ~13 à un facteur ~4 (`abs_log10_area_ratio` : 1,12 → 0,61). Le gain est significatif hors échantillon : +0,51, IC95 % [0,40 ; 0,62]. Le Sørensen (qualité de la **forme**) ne bouge pas : 0,368 → 0,361, différence appariée −0,008, IC95 % [−0,033 ; +0,015]. L'intervalle contient zéro : **pas d'amélioration significative de la forme**.

**Conséquence pour l'Objectif A.** Un placement qui dépend de *où* le feu va s'étendre (quel flanc protéger, quelle zone d'abord) utilise la forme prévue. Or le modèle ne la prévoit pas de façon fiable : un Sørensen de ~0,36 fait à peine mieux qu'un recouvrement au hasard. Seule l'**ampleur** est étayée (surface probable, donc nombre d'engins, logique de `heuristique_web`). Tant que le Sørensen hors échantillon ne progresse pas, le KPI 4 reste un **verrou bloquant** : toute recommandation fondée sur la direction ou la forme prévue du feu doit être signalée comme non fiable, même si KPI_A s'améliore.

## 5. Limite statistique

69 feux, dont plusieurs le même jour (voir `docs/calibration.md` § 5), forment un petit échantillon. Il ne permet qu'une différence appariée globale avec IC bootstrap, ce que fait déjà `calibrate.py`. Aucun sous-groupe (combustible, saison, secteur) n'est défendable. Le volet couverture (§ 3.1) n'a pas cette limite, car il ne repose pas sur les feux réels. Le volet qualité du modèle l'a, et c'est lui qui conditionne la confiance dans le dispatch recommandé.
