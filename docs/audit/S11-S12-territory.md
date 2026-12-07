# Audit S11 (IGN ADMIN EXPRESS) et S12 (occupation du sol)

Lecture seule. Périmètre : sources/fiches/S11-ign-admin-express.md,
sources/fiches/S12-occupation-du-sol.md, pipeline/territory/test_dim_territory.py,
data/world-raw/, data/raw/.

## S11 · IGN ADMIN EXPRESS — Verdict : PARTIELLEMENT ACCESSIBLE

- La fiche déclare le fichier ouvert à
  `data/raw/territory/s11-ign-adminexpress-wfs-2a/communes_2A.geojson`.
  **Ce chemin n'existe pas** dans ce projet (`data/raw/territory/` est entièrement
  absent — cohérent avec le constat déjà fait sur S10).
- `pipeline/territory/test_dim_territory.py` (ligne 8) lit exactement ce même
  chemin absent, en plus de `data/staging/territory/dim_territory.csv` et
  `crosswalk.csv`, également absents (`data/staging/territory/` n'existe pas).
  Le test ne peut donc pas s'exécuter : `FileNotFoundError` dès l'ouverture du
  CSV ligne 6.
- **`data/world-raw/communes_2A.geojson` EST le fichier S11**, pas une source
  distincte ni une copie incohérente. Vérification faite (lecture seule,
  `python3 -I`) :
  - 124 features, propriétés identiques à celles listées par la fiche
    (`code_insee`, `nom_officiel`, `population`, `date_du_recensement`,
    `superficie_cadastrale`, etc.) ;
  - somme de `population` sur les 124 communes = **168 306**, exactement le
    total annoncé par la fiche ;
  - somme de `superficie_cadastrale` = **401 410** (ha), exactement le total
    annoncé par la fiche (4 014 km²) ;
  - 124 codes `code_insee` uniques, premier exemple `2A006` conforme à la
    fiche.
  - `data/world-raw/PROVENANCE.md` confirme explicitement la filiation :
    `communes_2A.geojson` a été « copié de
    `project-fire-force/data/raw/territory/s11-ign-adminexpress-wfs-2a/` ».
  - Confirmation indépendante : le dossier frère
    `project-fire-force/data/raw/territory/s11-ign-adminexpress-wfs-2a/communes_2A.geojson`
    (hors de ce dépôt) existe réellement sur la machine et porte le même nom
    de fichier — c'est la source d'origine (l'« ancien dossier »), jamais
    copiée dans l'arborescence `data/raw/` de ce projet-ci.
- **Pas de duplication incohérente** : il n'y a qu'un seul jeu de données
  communes_2A réel sur la machine. Le problème n'est pas deux copies
  contradictoires, mais un **chemin manquant** dans ce projet (`data/raw/territory/…`
  n'a jamais été recréé ici) alors que le fichier existe ailleurs
  (`data/world-raw/`, et sa source dans `project-fire-force/`).
- Correction nécessaire : soit copier/lier `data/world-raw/communes_2A.geojson`
  vers `data/raw/territory/s11-ign-adminexpress-wfs-2a/communes_2A.geojson`,
  soit mettre à jour le chemin lu par le test. Dans tous les cas, régénérer
  aussi `data/staging/territory/dim_territory.csv` et `crosswalk.csv` (dépendance S10,
  déjà signalée comme manquante).

## S12 · Occupation du sol — Verdict : GAP (source retenue absente)

- La fiche retient **CORINE Land Cover** (`clc_etat_com_n3.csv`, extrait de
  `clc44.zip`) et écarte BD Forêt (archive `bdf2a.7z` jugée tronquée/illisible).
- **Le fichier CORINE retenu n'existe nulle part dans ce projet** : recherche
  `find . -iname '*occupation*' -o -iname '*landcover*' -o -iname '*corine*' -o -iname '*clc*' -o -iname '*bdforet*'`
  (hors node_modules) ne retourne que `sources/fiches/S12-occupation-du-sol.md`
  et le dossier `data/world-raw/bdforet/`.
- **Retournement non documenté dans la fiche** : `data/world-raw/bdforet/`
  contient un jeu BD Forêt v2.0 complet et lisible (shapefile
  `FORMATION_VEGETALE.shp/.dbf/.shx/.prj`, millésime 2017-05-10,
  téléchargé depuis data.geopf.fr). `data/world-raw/PROVENANCE.md` indique
  que ce jeu « remplace l'archive `bdf2a.7z` de l'ancien dossier, corrompue »
  — c'est-à-dire que le problème technique qui avait fait écarter BD Forêt
  dans la fiche S12 a été contourné *après coup*, par un re-téléchargement,
  et que **BD Forêt est la source effectivement utilisée dans le monde de
  simulation**, pas CORINE. La fiche S12 (« Garder CORINE ») n'a pas été mise
  à jour pour refléter ce changement.
- `PROVENANCE.md` indique aussi explicitement que le CORINE de l'« ancien
  dossier » a été examiné et jugé inutilisable pour une carte (« tableau par
  commune, sans polygones ») — une justification inverse de celle de la fiche
  S12, qui préférait CORINE à BD Forêt.
- Confirmation indépendante sur la machine : le CSV CORINE existe bien dans
  le dossier frère `project-fire-force`, sous
  `data/raw/context/clc-commune-44/x/clc_etat_com_n3.csv`, et l'archive
  BD Forêt tronquée d'origine existe aussi, sous
  `data/raw/context/bdforet-v2-2a/bdf2a.7z`
  — mais ni l'un ni l'autre n'a été copié dans ce dépôt. Seule
  la version BD Forêt re-téléchargée (non tronquée) a été intégrée, sous
  `data/world-raw/`, pas sous un chemin `data/raw/landcover/` qui suivrait la
  convention S12.
- Aucun pipeline de staging/dimension pour l'occupation du sol n'a été trouvé
  (pas de `dim_landcover` ou équivalent, pas de script de build).

## Résumé pour recoupement avec S10

- Un seul fichier communes_2A réel existe sur la machine ; sa copie dans ce
  projet est à `data/world-raw/communes_2A.geojson`, pas au chemin attendu par
  le test (`data/raw/territory/s11-ign-adminexpress-wfs-2a/…`). Pas de
  divergence de contenu, divergence de **chemin** seulement.
- S12 est un vrai gap : la source choisie par la fiche (CORINE) est absente du
  projet, et la source présente (BD Forêt) contredit la décision écrite dans
  la fiche sans que celle-ci ait été révisée.
