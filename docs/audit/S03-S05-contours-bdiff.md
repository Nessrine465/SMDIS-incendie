# Audit S03 (DDTM 2A, contours de feux) et S05 (BDIFF)

Lecture seule. Vérifié le 2026-12-08.

## S03 · DDTM 2A, contours de feux

**Fichiers annoncés par la fiche** (`sources/fiches/S03-ddtm2a-contours-de-feux.md`) :
`N_DFCI_CONTOUR_FEUX_1990-2024_S_02A.dbf` (+ shp/shx/prj/cpg), et les lots
1981-1989 et 1949-1980 du même type.

**Dans ce dépôt** : aucun. La recherche
`find . -iname '*contour*' -o -iname '*bdiff*' -o -iname '*perimeter*'`
(hors node_modules) ne retourne que les deux fiches markdown elles-mêmes — pas
de shapefile/dbf, et `data/world-raw/` ne contient que BD Forêt, altitude,
OSM et le geojson des communes, rien lié aux contours de feux.

**Chemin réellement lu par `sim/firesim/calibrate.py`** (ligne 35) : le module
importe `CONTOURS`, `FIRE_DIR`, `POINTS` et `WEATHER_GZ` depuis
`sim/firesim/paths.py`. Ce fichier résout le dossier de données brutes via la
variable d'environnement `FIRE_FORCE_DATA` (repli par défaut : un dossier
`project-fire-force/data` voisin de ce dépôt sur la même machine).

Ce dossier de données brutes reste **hors de ce dépôt**, par construction
(voir `README.md`, section sur les chemins externes). Vérifié : sur cette
machine, sans `FIRE_FORCE_DATA` défini, le repli par défaut pointe vers un
dossier `project-fire-force` qui existe réellement et contient bien les
fichiers `.shp/.dbf/.shx/.prj` attendus pour CONTOURS et POINTS, ainsi que le
csv.gz météo. La calibration des 69 feux (`docs/calibration.md`) **s'exécute
donc correctement sur cette machine**, mais :

- Sans `FIRE_FORCE_DATA` défini, le repli par défaut suppose un dossier
  `project-fire-force` voisin de ce dépôt. Sur une autre machine, un autre
  poste de l'équipe ou en intégration continue, sans ce dossier ni la
  variable définie, `calibrate.py` ne peut pas se relancer — aucune donnée
  source n'a été rapatriée dans ce dépôt. `README.md` documente la variable
  `FIRE_FORCE_DATA`, mais `docs/calibration.md` ne la mentionne pas et
  n'indique pas comment reproduire l'entrée.
- Il n'y a donc pas de garantie que les fichiers utilisés par `calibrate.py`
  soient identiques à ceux ouverts pour remplir la fiche S03 (même nom de
  fichier, mais aucun hachage ni date de copie ne relie les deux).

**Bilan S03** : **PARTIELLEMENT ACCESSIBLE**. Les données existent et sont
lisibles via `FIRE_FORCE_DATA`, mais restent hors de ce dépôt par
construction ; `docs/calibration.md` ne permet pas à lui seul de reproduire
la calibration des 69 feux sans ce dossier externe. C'est un vrai risque de
reproductibilité pour un résultat central (la calibration du modèle de
propagation que tout le monde utilise).

## S05 · BDIFF

**Fichiers annoncés / cherchés** : aucun — la fiche
(`sources/fiches/S05-bdiff.md`, ligne 3) dit explicitement « Aucun fichier de
données n'existe à télécharger ». Confirmé par la recherche : aucun fichier
bdiff dans le dépôt.

**Raison de l'écart documentée** (fiche S05, section Décision) :
1. Aucune donnée téléchargeable sans compte nominatif sur le portail.
2. Couverture catalogue 2006–2022, alors que l'indice officiel (S06) commence
   en 2024 — aucun jour commun, donc inutile pour Q-FA/Q-MF/Q-CMP.
3. S02 contient déjà les feux jusqu'en 2024 et reprend BDIFF depuis 2023
   (cohérent avec la fiche S03, ligne 8 : « Depuis 2023, alimenté par la
   BDIFF »).

Cette raison est reprise et cohérente dans `README.md` (ligne 45 : « BDIFF et
BD Forêt examinées et écartées, avec la raison ») et dans
`docs/modele-cible/04-donnees-concurrentes.md` (ligne 40 : « BDIFF (S05) n'est
pas disponible (voir sa fiche), donc aucune réconciliation par commune n'est
faite »). Les trois raisons sont vérifiables indépendamment (dates de
couverture du catalogue, mention légale nécessitant un compte) et ne
contiennent aucun chiffre inventé — le seul chiffre (couverture 2006-2022) est
attribué explicitement au catalogue data.gouv.fr, pas interprété.

**Bilan S05** : **GAP documenté et justifié** — ce n'est pas un trou non
assumé : la fiche, le README et le modèle cible s'accordent sur une décision
d'écarter la source, avec une raison vérifiable et sans donnée manquante
dissimulée.

## Résumé

| Source | Verdict | Point clé |
|---|---|---|
| S03 | PARTIELLEMENT ACCESSIBLE | Données réelles existent et sont lues par `calibrate.py`, mais via le dossier externe résolu par `FIRE_FORCE_DATA` (`sim/firesim/paths.py`) — la calibration des 69 feux n'est pas reproductible depuis ce dépôt seul |
| S05 | GAP (assumé) | Écartée à raison, raison documentée et cohérente entre fiche/README/modèle cible, aucun chiffre inventé |
