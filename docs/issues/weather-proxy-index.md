# Proposition : indice de danger proxy à partir de la météo quotidienne

Contexte : la Météo des forêts officielle (S06) n'existe que depuis 2024 (une
seule saison commune avec les feux, 119 jours, dont 3 au niveau 3). La
climatologie quotidienne (S08) existe en Corse-du-Sud chaque jour de juin à
septembre de 1990 à 2024 (34 saisons). L'idée du README (« un indice proxy est
faisable ») est de construire un indice sur ces 34 saisons pour répondre à la
question du seuil de déclenchement sur une base statistique plus large que
3 jours.

## 1. Variables confirmées disponibles (S08)

Confirmé présent, par poste et par jour, en Corse-du-Sud, juin-septembre,
1990-2024 (au moins un poste renseigne chaque jour pour chacun de ces cinq
champs, voir S08 « ce qui compte pour le proxy est la disponibilité par jour ») :

| Champ | Grandeur | Couverture par jour (1990-2024) |
|---|---|---|
| `TX` | température maximale | 100 % (via au moins 1 poste/jour) |
| `RR` | précipitations | 100 % |
| `FFM` | vent moyen | 100 %, mais porté par peu de postes (5 en 1990, 15 en 2024) |
| `UN` | humidité (minimale, à confirmer sur le dictionnaire de champs Météo-France) | 100 %, peu de postes (4 en 1990, 13 en 2024) |
| `UM` | humidité (moyenne, à confirmer) | 100 %, peu de postes |

**Non confirmé présent dans S06/S08, donc non utilisé ici :**
- Pas de `TN` (température minimale) listé dans les champs gardés de S08.
- Pas d'indice de sécheresse des sols, pas d'évapotranspiration, pas de code
  « Drought Code » / « Duff Moisture » — aucune mention dans S06 ou S08.
- Pas de direction du vent (seul `FFM`, vent moyen, est listé).
- L'Indice Forêt-Météo (IFM) réel qui sert de base au niveau officiel (S06,
  « calcul à partir de l'Indice de danger intégré, dérivé de l'IFM ») n'est pas
  une source ouverte ici : on ne peut pas le recalculer, seulement s'en
  inspirer pour la forme de la formule.
- Inconnu : exact dictionnaire de `UN`/`UM` (min vs moyenne) — à vérifier dans
  le fichier descriptif de champs cité par S08 avant implémentation.

Le choix de formule ci-dessous est donc contraint à (température, humidité,
vent, pluie/jours sans pluie) — c'est précisément les quatre entrées d'un FWI
simplifié, donc le format colle à ce qui existe.

## 2. Famille de formule proposée

Un **FWI simplifié à 4 composantes**, dans l'esprit de l'IFM dont dérive le
niveau officiel (pas une reproduction exacte, une approximation à partir des
champs disponibles) :

```
proxy(jour) = w_T * score_T(TX) + w_H * score_H(100 - UN_ou_UM)
            + w_W * score_W(FFM) + w_D * score_D(jours_sans_pluie)
```

- `score_T`, `score_H`, `score_W`, `score_D` : chaque variable brute convertie
  en un score normalisé (par ex. rang percentile ou z-score calculé sur
  l'ensemble 1990-2024, pas sur une seule saison, pour que le score soit
  comparable d'une année à l'autre).
- `jours_sans_pluie` : compteur de jours consécutifs avec `RR` sous un seuil
  (ex. 1 mm), remis à zéro à chaque pluie significative — calculable
  directement depuis `RR`, aucune variable supplémentaire nécessaire.
- `w_T, w_H, w_W, w_D` : poids à calibrer (étape 3), pas fixés a priori ;
  inconnu tant que la calibration n'a pas été faite.
- Valeur par jour = médiane (pas le max, pour limiter l'effet d'un poste
  isolé) des scores sur les postes de Corse-du-Sud qui renseignent le champ
  ce jour-là, comme suggéré par S08.

**Limite à documenter explicitement dans tout résultat** (S08 le signale déjà
pour `FFM`/`UN`/`UM`) : le nombre de postes contribuant à `score_W` et
`score_H` est 3 à 4 fois plus faible en début de période (1990) qu'en fin
(2024). Le proxy est donc probablement plus bruité sur les saisons anciennes,
et toute tendance de long terme doit être examinée avec cette réserve.

## 3. Calibration / validation contre le niveau officiel 2024

Les 119 jours de 2024 (3 au niveau 3, S06) sont la seule vérité terrain
disponible.

- **Faisable avec 119 jours :** ajuster une régression ordinale (ou une
  corrélation de rang, ex. Spearman) entre `proxy(jour)` et `niveau_j1`
  observé, pour vérifier que le proxy va globalement dans le même sens que
  le niveau officiel (ordre faible < modéré < élevé < très élevé). Avec 119
  points, un signal de corrélation monotone ou un AUC pour « niveau ≥ 2 » est
  statistiquement exploitable.
- **Pas faisable avec 3 jours :** calibrer précisément le comportement au
  niveau 3 (« élevé »), ou fixer un seuil numérique de déclenchement sur le
  proxy. Trois jours, probablement issus du même épisode météo (donc pas
  trois observations indépendantes), ne permettent pas d'estimer un seuil
  fiable pour la classe la plus rare — seulement de vérifier que le proxy ne
  classe pas ces 3 jours parmi les plus bas de la distribution (test de
  cohérence, pas une validation).
- **Verdict honnête :** 119/3 suffit pour valider que le proxy *a un sens*
  (corrélation avec le niveau officiel, cohérence sur les jours extrêmes
  connus). Ce n'est pas assez pour valider un *seuil de déclenchement final*
  — ce qui correspond exactement au constat du README justifiant le proxy :
  le seuil opérationnel doit s'appuyer sur les 34 saisons via le proxy, pas
  sur les 3 jours de niveau 3 de 2024.

## 4. Lien avec le KPI de l'objectif B

Objectif B (réduction de la surface brûlée par jour de feu au-dessus du
seuil) a besoin d'une série proxy longue pour être testé sur plus que 3
points. Chaîne proposée :

1. Calculer `proxy(jour)` pour chaque jour de juin-septembre, 1990-2024
   (34 saisons), à partir de S08 seul (pas besoin de S06 pour cette étape).
2. Joindre cette série aux jours de départ de feu et aux surfaces brûlées
   (sources des feux, S01/S02 — non relues pour cette note, donc jointure et
   disponibilité exacte des dates à vérifier séparément).
3. Pour une grille de seuils candidats sur `proxy`, calculer la surface
   brûlée moyenne par jour de feu au-dessus vs en-dessous de chaque seuil, sur
   les 34 saisons — c'est la courbe empirique seuil → KPI que 1 seule saison
   ne pourrait pas produire de façon stable.
4. Choisir le seuil opérationnel comme celui qui maximise (ou satisfait une
   contrainte sur) cette réduction de surface brûlée par jour de feu, avec un
   intervalle de confiance basé sur 34 saisons plutôt que sur 1.
5. Le niveau officiel 2024-2026 (S06) reste la référence de contrôle finale :
   le seuil choisi sur le proxy doit être recoupé avec les 3 jours de niveau
   3 connus (cohérence), sans en dépendre pour sa calibration numérique.

## Inconnues à lever avant implémentation

- Définition exacte de `UN` et `UM` (fichier descriptif de champs cité par
  S08, non relu ici).
- Disponibilité et format exact des dates de départ de feu dans S01/S02 pour
  la jointure de l'étape 4.2 — non vérifié dans cette note.
- Poids `w_T, w_H, w_W, w_D` — à estimer par calibration, pas à deviner.
