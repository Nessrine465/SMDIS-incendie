# Faisabilité KPI — Objectif B (seuil de déclenchement du dispositif renforcé)

**Objectif B (commande) :** identifier le niveau de danger Météo-des-forêts au-dessus duquel déclencher
le dispositif renforcé réduit la surface brûlée par jour de feu, validé sur les données historiques.

## 1. Le KPI officiel n'est pas défendable statistiquement aujourd'hui

Le niveau de danger officiel (S06) n'existe que depuis 2024-06-03. Il n'y a qu'**une seule saison**
commune avec les feux : 2024, 119 jours de saison, répartis en 48 jours de niveau 1, 68 de niveau 2,
**3 jours de niveau 3**, 0 jour de niveau 4 observé avec un départ de feu. Tester un seuil de
déclenchement — « au niveau X, le dispositif renforcé réduit la surface brûlée par jour de feu » —
reviendrait à estimer un effet (une réduction de surface) à partir de **n = 3** observations positives.

Pourquoi c'est insuffisant, concrètement :
- **On ne peut pas ajuster un seuil avec 3 points.** Un seuil se choisit en comparant la distribution
  de surface brûlée par jour de feu de part et d'autre de chaque niveau candidat. Avec 3 jours à un
  seul niveau (3), il n'existe qu'une seule coupure testable (niveau 3 vs reste) ; aucune comparaison
  de seuils n'est possible, seulement une anecdote à 3 jours.
- **Le signe peut changer avec une saison de plus.** Avec n = 3, un seul jour atypique (un gros feu
  qui échappe malgré le dispositif renforcé, ou au contraire un jour calme) fait basculer la moyenne
  observée dans l'autre sens. Rien ne garantit que la saison 2025 ou 2026, une fois le niveau officiel
  réintégré, confirme le sens de l'effet mesuré sur 2024 seul.
- **Aucun intervalle de confiance exploitable.** Sur 3 observations, l'incertitude autour de toute
  moyenne ou proportion est trop large pour trancher entre « le niveau 3 change quelque chose » et
  « le niveau 3 ne change rien ».
- Le test déjà fait sur 2024 (S06, voir fiche) — 23–27 % des jours de niveau 1 ont un départ de feu,
  46–43 % au niveau 2, **100 % des 3 jours de niveau 3** — montre une corrélation entre niveau et
  probabilité de départ. C'est un indice utile, mais c'est une **fréquence de départ**, pas une
  **réduction de surface brûlée sous dispositif renforcé** : la commande demande un effet causal d'une
  décision opérationnelle, que 3 jours ne permettent pas d'isoler (aucune de ces données ne dit si le
  dispositif renforcé a seulement été déclenché ces jours-là).

**Conclusion : le KPI ne peut pas être calculé, ni même esquissé, sur le seul niveau officiel.**

## 2. KPI définitif, une fois l'indice proxy construit (34–35 saisons, 1990–2024)

Un autre chantier (`proxy-index`) construit en parallèle un indice de danger **proxy**, à partir de la
météo quotidienne disponible chaque jour de juin à septembre de 1990 à 2024 (S08 : 100 % des jours de
saison couverts sur cette période par au moins un poste de Corse-du-Sud pour chacun des 5 champs
retenus). Ce proxy n'est pas attendu ici dans sa formule — seulement son existence, qui change l'échelle
du problème : 35 saisons au lieu d'1, ~4 270 jours de saison (≈122 jours × 35 ans) au lieu de 119.

**KPI tel qu'il devra être mesuré :**

> Surface brûlée par jour de feu, regroupée par décile de l'indice proxy, comparée **décile(s)
> au-dessus du seuil candidat vs décile(s) en dessous**, sur les saisons 1990–2024.

- **Dénominateur / échantillon.** Les départs de feu 1990–2024 (S02) comptent 13 191 lignes brutes
  avant déduplication (règle de déduplication : `docs/modele-cible/04-donnees-concurrentes.md`). En
  2024 seul, 45 des 119 jours de saison ont eu au moins un départ de feu (11 + 31 + 3, d'après le test
  S06 par niveau). En appliquant ce même ratio (~38 % des jours de saison ont un départ) aux ~4 270
  jours de saison 1990–2024, on obtient un ordre de grandeur de **1 500 à 2 000 jours de feu** sur la
  période — à vérifier une fois les dates de S02 agrégées par jour, mais déjà deux à trois ordres de
  grandeur au-dessus de n = 3.
- **Comparaison exacte.** Pour un seuil candidat (ex. décile 8, 9 ou 10 du proxy) : moyenne (ou
  médiane, la distribution de surface étant très asymétrique — voir S02, médiane de surface proche de
  0) de la surface brûlée par jour de feu dans le(s) décile(s) au-dessus du seuil, contre la même
  statistique dans le(s) décile(s) en dessous. Tester plusieurs seuils candidats (ex. décile 7 à 9) et
  choisir celui qui maximise la séparation tout en restant stable (bootstrap sur les saisons, pas sur
  les jours, pour respecter l'autocorrélation météo).
- **Condition bloquante.** Ce KPI ne peut être calculé qu'après livraison du proxy (`proxy-index`) et
  après son calibrage sur la seule vérité disponible : 2024 (voir §3). Sans cette étape, le proxy reste
  une hypothèse non vérifiée, et un seuil tiré d'un proxy non vérifié n'est pas plus défendable que le
  KPI officiel à 3 points.

## 3. KPI de validation restreinte, exécutable dès aujourd'hui (saison 2024 seule)

Un contrôle de cohérence, pas une validation complète, est possible immédiatement, sans attendre les
34 saisons :

> Le proxy classe-t-il les 3 jours de niveau officiel 3 (2024), et plus largement les jours de danger
> officiel élevé, de façon cohérente avec l'activité de feu observée cette même saison ?

- Calculer le proxy sur les 119 jours de saison 2024 (seule saison où le proxy ET le niveau officiel
  ET les feux coexistent).
- Vérifier que les 3 jours de niveau 3 officiel se classent haut dans le proxy (ex. dans son dernier
  décile ou tercile), et que le classement du proxy reproduit grossièrement la hiérarchie déjà connue
  sur 2024 (23–27 % de jours à feu en niveau 1, 46–43 % en niveau 2, 100 % en niveau 3).
- **Ce que ce test prouve, et ce qu'il ne prouve pas.** Il prouve seulement que le proxy n'est pas
  absurde sur l'unique saison de référence connue (cohérence de rang, pas de calibrage d'un seuil
  opérationnel). Il ne prouve rien sur 1990–2023, où il n'y a aucun niveau officiel pour comparer,
  et ne mesure aucun effet du dispositif renforcé. Rapporter ce test comme un **sanity check**, jamais
  comme une validation du KPI final.

## 4. Recommandation go / no-go

**No-go pour ce trimestre, sous la forme actuelle.** Le KPI « réduction de surface brûlée par jour de
feu au-dessus du seuil officiel X » ne peut pas entrer dans le livrable : il n'est pas calculable (n=3,
§1). La version réécrite autour du proxy (§2) est la seule voie statistiquement sérieuse, mais elle a
une dépendance bloquante (le proxy, en cours chez `proxy-index`) et une étape intermédiaire obligatoire
(le sanity check §3) avant tout calibrage de seuil.

**Ce qui peut entrer dans le livrable ce trimestre :**
1. Le sanity check §3 (faisable dès que le proxy existe, sur 2024 seul) — à présenter comme un indice
   de plausibilité, pas comme une validation.
2. La définition formelle du KPI §2, avec son protocole de mesure, présentée comme **prochaine étape**,
   pas comme résultat.

**Ce qui doit être explicitement reporté :** tout seuil de déclenchement chiffré et toute affirmation
d'un effet causal du dispositif renforcé sur la surface brûlée — tant que le proxy n'est pas construit,
calibré sur 2024, et appliqué aux 34–35 saisons 1990–2024.
